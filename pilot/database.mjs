import { randomBytes, scrypt as deriveKey, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rmdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';
import { PGlite } from '@electric-sql/pglite';
import { checkAction, sampleActions } from './public/logic.mjs';

const scrypt = promisify(deriveKey);
const scryptOptions = { N:32768, r:8, p:3, maxmem:64 * 1024 * 1024 };
const schema = await readFile(new URL('./schema.sql',import.meta.url),'utf8');
export const dataPath = () => resolve(process.env.PARTNER_PILOT_DATA ?? '.pilot-data');

export class PilotError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const digest = await scrypt(password,salt,64,scryptOptions);
  return salt.toString('hex') + ':' + digest.toString('hex');
}

export async function verifyPassword(password, hash) {
  const [salt,digest] = hash.split(':').map(value => Buffer.from(value,'hex'));
  const candidate = await scrypt(password,salt,64,scryptOptions);
  return digest.length === candidate.length && timingSafeEqual(digest,candidate);
}

export async function openData(directory, options = {}) {
  const path = resolve(directory);
  const lock = path + '.lock';
  await mkdir(dirname(path),{recursive:true});
  try { await mkdir(lock); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error('The pilot data folder is already in use.');
    throw error;
  }
  let db;
  try {
    if (options.loadDataDir) await mkdir(path);
    db = await PGlite.create(path, options);
    return { db, async close() { await db.close(); await rmdir(lock); } };
  } catch (error) {
    if (db) await db.close();
    await rmdir(lock);
    throw error;
  }
}

const projection = `
  'ACT-' || CASE WHEN id < 1000 THEN lpad(id::text,3,'0') ELSE id::text END AS id,
  workstream, partner, action, owner, logged::text, due::text, status,
  coalesce(completed::text,'') AS completed, note AS update, version
`;
const insertFields = 'workstream, partner, action, owner, logged, due, status, completed, note';
const actionParams = row => [
  row.workstream,row.partner,row.action,row.owner,row.logged,row.due,row.status,row.completed || null,row.update,
];

export async function initialize(db, getAccounts) {
  await db.transaction(async tx => {
    await tx.exec('CREATE TABLE IF NOT EXISTS schema_version (id integer PRIMARY KEY CHECK (id = 1), version integer NOT NULL)');
    const installed = (await tx.query('SELECT version FROM schema_version WHERE id = 1')).rows[0];
    if (installed?.version > 1) throw new Error('This database needs a newer version of the pilot.');
    if (!installed) {
      await tx.exec(schema);
      await tx.query('INSERT INTO schema_version VALUES (1,1)');
    }
    const marker = await tx.query('INSERT INTO initialization VALUES (1) ON CONFLICT DO NOTHING RETURNING id');
    if (!marker.rows.length) return;
    const accounts = await getAccounts?.();
    if (!accounts?.length) throw new Error('Initialize with npm start -- --demo to create the fictional pilot.');
    for (const account of accounts) {
      await tx.query('INSERT INTO staff (username, display_name, role, password_hash) VALUES ($1,$2,$3,$4)',
        [account.username,account.displayName,account.role,account.hash]);
    }
    for (const row of sampleActions()) {
      await tx.query(`INSERT INTO actions (${insertFields}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,actionParams(row));
    }
  });
}

export async function workspace(db) {
  return db.transaction(async tx => {
    const actions = await tx.query(`SELECT ${projection} FROM actions ORDER BY actions.id`);
    const history = await tx.query(`SELECT e.id,e.occurred_at, s.display_name AS actor,
      e.before_record AS before, e.after_record AS after
      FROM action_history e JOIN staff s ON e.actor_id=s.id ORDER BY e.id DESC LIMIT 40`);
    return { actions:actions.rows, history:history.rows };
  });
}

function validate(body) {
  const sizes = {workstream:40,partner:100,action:160,owner:80,logged:10,due:10,status:24,completed:10,update:420};
  const row = {};
  for (const [field,limit] of Object.entries(sizes)) {
    const value = body?.[field];
    if (typeof value !== 'string' || value.length > limit || value.includes('\0')) {
      throw new PilotError(422,'Check the action fields and their lengths.');
    }
    row[field] = value.trim();
  }
  if (row.status !== 'Complete') row.completed = '';
  const error = checkAction(row);
  if (error) throw new PilotError(422,error);
  return row;
}

export async function saveAction(db, actor, body, id) {
  if (actor.role !== 'editor') throw new PilotError(403,'Only editors can save actions.');
  const row = validate(body);
  return db.transaction(async tx => {
    let before = null;
    let result;
    if (id === undefined) {
      if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(body.requestId ?? '')) {
        throw new PilotError(422,'Open the add action form and try again.');
      }
      result = await tx.query(`INSERT INTO actions (${insertFields},create_key,created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (create_key) DO NOTHING
        RETURNING actions.id AS row_id, ${projection}`,[...actionParams(row),body.requestId,actor.id]);
      if (!result.rows.length) {
        const saved = await tx.query('SELECT id FROM actions WHERE create_key=$1 AND created_by=$2',[body.requestId,actor.id]);
        if (!saved.rows.length) throw new PilotError(409,'This request could not be repeated. Open the action log.');
        return;
      }
    } else {
      if (!Number.isSafeInteger(body.version) || body.version < 1) throw new PilotError(422,'Open the latest version of this action.');
      const previous = await tx.query(`SELECT ${projection} FROM actions WHERE actions.id=$1`,[id]);
      before = previous.rows[0];
      if (!before) throw new PilotError(404,'This action could not be found.');
      result = await tx.query(`UPDATE actions SET
        (workstream,partner,action,owner,logged,due,status,completed,note,version) =
        ($1,$2,$3,$4,$5,$6,$7,$8,$9,version+1)
        WHERE actions.id=$10 AND version=$11 RETURNING actions.id AS row_id, ${projection}`,
      [...actionParams(row),id,body.version]);
      if (!result.rows.length) throw new PilotError(409,'Someone saved a newer version. Copy your changes, close this form and refresh the actions before editing again.');
    }
    const { row_id, ...after } = result.rows[0];
    await tx.query('INSERT INTO action_history (action_id,actor_id,version,before_record,after_record) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb)',
      [row_id,actor.id,after.version,before === null ? null : JSON.stringify(before),JSON.stringify(after)]);
  });
}
