import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { dataPath, hashPassword, initialize, openData, PilotError, saveAction, verifyPassword, workspace } from './database.mjs';

const assets = new Map([
  ['/', ['index.html','text/html']],
  ['/styles.css',['styles.css','text/css']],
  ['/app.mjs',['app.mjs','text/javascript']],
  ['/logic.mjs',['logic.mjs','text/javascript']],
]);
const sessionName = 'partner_pilot_session';
const sessionAge = 8 * 60 * 60 * 1000;
const loginWindow = 60 * 1000;
const dummyHash = '0'.repeat(32) + ':' + '0'.repeat(128);
const digest = token => createHash('sha256').update(token).digest('hex');

function json(response, code, body) {
  response.writeHead(code,{'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify(body));
}

async function readJson(request) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new PilotError(415,'Use the tracker form to send changes.');
  }
  if (Number(request.headers['content-length']) > 8192) throw new PilotError(413,'The action is too large.');
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > 8192) throw new PilotError(413,'The action is too large.');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {
    // Invalid input is reported as a form error.
  }
  throw new PilotError(400,'The form could not be read.');
}

function cookie(token, age) {
  return sessionName + '=' + token + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + age;
}

export function pilotServer(db) {
  const sessions = new Map();
  let attempts = [];
  const server = createServer(async (request,response) => {
    response.setHeader('X-Content-Type-Options','nosniff');
    response.setHeader('X-Frame-Options','DENY');
    response.setHeader('Referrer-Policy','no-referrer');
    response.setHeader('Cache-Control','no-store');
    try {
      const host = '127.0.0.1:' + server.address().port;
      if (request.headers.host !== host) throw new PilotError(400,'Use the local preview address.');
      const method = request.method;
      const pathname = new URL(request.url,'http://' + host).pathname;
      if (pathname === '/health' && method === 'GET') {
        try {
          const ready = await db.query('SELECT 1 FROM initialization WHERE id=1');
          if (ready.rows.length === 1) { json(response,200,{status:'ready'}); return; }
        } catch {
          // Report readiness without returning database details.
        }
        json(response,503,{status:'unavailable'});
        return;
      }
      if (!pathname.startsWith('/api/')) {
        const asset = assets.get(pathname);
        if (!asset) throw new PilotError(404,'That page could not be found.');
        if (method !== 'GET' && method !== 'HEAD') throw new PilotError(405,'Use the tracker form to send changes.');
        const [file,type] = asset;
        const data = await readFile(new URL('public/' + file,import.meta.url));
        response.writeHead(200,{'Content-Type':type + '; charset=utf-8','Content-Length':data.length});
        response.end(method === 'HEAD' ? undefined : data);
        return;
      }
      if (method !== 'GET' && request.headers.origin !== 'http://' + host) {
        throw new PilotError(403,'Open the tracker directly before making changes.');
      }
      const now = Date.now();
      for (const [key,current] of sessions) {
        if (current.until <= now) sessions.delete(key);
      }
      const rawToken = request.headers.cookie?.split('; ').find(value => value.startsWith(sessionName + '='))?.slice(sessionName.length + 1);
      const tokenKey = rawToken ? digest(rawToken) : undefined;
      if (pathname === '/api/session' && method === 'POST') {
        attempts = attempts.filter(time => now - time < loginWindow);
        if (attempts.length >= 12) throw new PilotError(429,'Too many sign-in attempts. Wait a minute and try again.');
        attempts.push(now);
        const {username,password} = await readJson(request);
        if (typeof username !== 'string' || username.length > 64 || typeof password !== 'string' || password.length > 128) {
          throw new PilotError(401,'The username or password is incorrect.');
        }
        const found = await db.query('SELECT id, display_name AS name, role, password_hash FROM staff WHERE username=$1',[username.trim().toLowerCase()]);
        const staff = found.rows[0];
        if (!(await verifyPassword(password,staff?.password_hash ?? dummyHash)) || !staff) {
          throw new PilotError(401,'The username or password is incorrect.');
        }
        const token = randomBytes(32).toString('base64url');
        const user = { id:staff.id, name:staff.name, role:staff.role };
        if (tokenKey) sessions.delete(tokenKey);
        sessions.set(digest(token),{user,until:Date.now()+sessionAge});
        response.setHeader('Set-Cookie',cookie(token,sessionAge/1000));
        json(response,200,{user,...await workspace(db)});
        return;
      }
      if (pathname === '/api/session' && method === 'DELETE') {
        if (tokenKey) sessions.delete(tokenKey);
        response.setHeader('Set-Cookie',cookie('',0));
        response.writeHead(204).end();
        return;
      }
      const user = sessions.get(tokenKey)?.user;
      if (!user) throw new PilotError(401,'Sign in to open the shared tracker.');
      if (pathname === '/api/workspace' && method === 'GET') {
        json(response,200,{user,...await workspace(db)});
        return;
      }
      const updated = /^\/api\/actions\/ACT-(\d{1,10})$/.exec(pathname);
      if ((pathname === '/api/actions' && method === 'POST') || (updated && method === 'PATCH')) {
        if (user.role !== 'editor') throw new PilotError(403,'Only editors can save actions.');
        const id = updated ? Number(updated[1]) : undefined;
        if (id !== undefined && (id < 1 || id > 2147483647)) throw new PilotError(404,'This action could not be found.');
        await saveAction(db,user,await readJson(request),id);
        json(response,200,{user,...await workspace(db)});
        return;
      }
      throw new PilotError(404,'That page could not be found.');
    } catch (error) {
      if (error instanceof PilotError) json(response,error.status,{error:error.message});
      else {
        console.error('Pilot request failed:',error.code ?? error.name);
        json(response,500,{error:'The tracker could not complete the request. Try again.'});
      }
    }
  });
  return server;
}

async function demoAccounts(directory) {
  const file = directory + '-demo-access.json';
  let accounts;
  try { accounts = JSON.parse(await readFile(file,'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    accounts = [
      { username:'editor', displayName:'Demo editor', role:'editor' },
      { username:'reviewer', displayName:'Demo reviewer', role:'reviewer' },
    ].map(account => ({...account,password:randomBytes(18).toString('base64url')}));
    await writeFile(file,JSON.stringify(accounts,null,2) + '\n',{flag:'wx',mode:0o600});
  }
  return Promise.all(accounts.map(async ({password,...account}) => ({...account,hash:await hashPassword(password)})));
}

async function main() {
  const directory = dataPath();
  const data = await openData(directory);
  try {
    await initialize(data.db,process.argv.includes('--demo') ? () => demoAccounts(directory) : undefined);
    const server = pilotServer(data.db);
    const port = Number(process.env.PARTNER_PILOT_PORT ?? 4193);
    await new Promise((resolve,reject) => {
      server.once('error',reject);
      server.listen(port,'127.0.0.1',resolve);
    });
    process.once('SIGINT',() => server.close(async () => { await data.close(); }));
    process.once('SIGTERM',() => server.close(async () => { await data.close(); }));
    console.log('Shared pilot: http://127.0.0.1:' + server.address().port + '/');
  } catch (error) {
    await data.close();
    throw error;
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
