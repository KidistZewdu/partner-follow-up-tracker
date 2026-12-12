import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { openAsBlob } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { hashPassword, initialize, openData, workspace } from './database.mjs';
import { pilotServer } from './server.mjs';
import { backup } from './recovery.mjs';

test('shared pilot saves an auditor-visible change, rejects stale writes and restores the database',async () => {
  const scratch = await mkdtemp(join(tmpdir(),'partner-pilot-test-'));
  const original = join(scratch,'primary');
  const auth = 'fictional-test-password';
  const hash = await hashPassword(auth);
  const accounts = [
    {username:'editor',displayName:'Test editor',role:'editor',hash},
    {username:'reviewer',displayName:'Test reviewer',role:'reviewer',hash},
  ];
  const data = await openData(original);
  const server = pilotServer(data.db);
  try {
    await initialize(data.db,() => accounts);
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    const origin = 'http://127.0.0.1:' + server.address().port;
    assert.deepEqual(await (await fetch(origin + '/health')).json(), {status:'ready'});
    const send = (method,path,{sid,body}={}) => fetch(origin + '/api/' + path,{
      method,
      headers:{Origin:origin,...(sid ? {Cookie:sid} : {}),...(body ? {'Content-Type':'application/json'} : {})},
      body:body && JSON.stringify(body),
    });
    assert.equal((await send('GET','workspace')).status,401);
    for (const role of ['editor','reviewer']) {
      const response = await send('POST','session',{body:{username:role,password:auth}});
      assert.equal(response.status,200);
      assert.equal((await response.json()).user.role,role);
      const raw = response.headers.get('set-cookie');
      assert.match(raw,/HttpOnly/);
      assert.match(raw,/SameSite=Strict/);
      accounts.find(account=>account.role===role).sid = raw.split(';')[0];
    }
    const editor = accounts[0].sid;
    const reviewer = accounts[1].sid;
    const initial = await (await send('GET','workspace',{sid:editor})).json();
    assert.equal(initial.actions.length,11);
    const first = {...initial.actions[0],status:'Complete',completed:'2026-12-11'};
    assert.equal((await send('PATCH','actions/ACT-001',{sid:reviewer,body:first})).status,403);
    const competing = await Promise.all([
      send('PATCH','actions/ACT-001',{sid:editor,body:first}),
      send('PATCH','actions/ACT-001',{sid:editor,body:{...first,update:'Competing edit'}}),
    ]);
    assert.deepEqual(competing.map(response=>response.status).sort(),[200,409]);
    const create = {...initial.actions[0],action:'Confirm toolkit availability',requestId:'43b7683f-57c8-4142-a853-a5749f748e26'};
    assert.equal((await send('POST','actions',{sid:editor,body:create})).status,200);
    assert.equal((await send('POST','actions',{sid:editor,body:create})).status,200);
    const shared = await (await send('GET','workspace',{sid:reviewer})).json();
    assert.equal(shared.actions.length,12);
    assert.equal(shared.actions[0].status,'Complete');
    assert.equal(shared.actions[0].version,2);
    assert.equal(shared.history.length,2);
    assert.equal(shared.history[1].actor,'Test editor');
    assert.equal(shared.history[1].before.status,'Waiting on partner');
    assert.equal(shared.history[1].after.status,'Complete');

    assert.equal((await send('DELETE','session',{sid:editor})).status,204);
    assert.equal((await send('GET','workspace',{sid:editor})).status,401);
    const snapshot = await workspace(data.db);
    const archive = join(scratch,'backup.tar.gz');
    await backup(data.db,archive);
    await assert.rejects(backup(data.db,archive),{code:'EEXIST'});
    const destination = join(scratch,'recovered');
    const recovered = await openData(destination,{loadDataDir:await openAsBlob(archive)});
    try { assert.deepEqual(await workspace(recovered.db),snapshot); }
    finally { await recovered.close(); }
    await assert.rejects(openData(destination,{loadDataDir:await openAsBlob(archive)}),{code:'EEXIST'});
  } finally {
    await new Promise(resolve => server.close(resolve));
    await data.close();
  }
  const reopened = await openData(original);
  try {
    await initialize(reopened.db);
    assert.equal((await workspace(reopened.db)).actions[0].status,'Complete');
    assert.equal((await reopened.db.query('SELECT version FROM schema_version')).rows[0].version,1);
  }
  finally { await reopened.close(); }
});
