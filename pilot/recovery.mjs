import { openAsBlob } from 'node:fs';
import { access, link, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { dataPath, openData, workspace } from './database.mjs';

export async function backup(db, filename) {
  const archive = await db.dumpDataDir('gzip');
  const temporary = filename + '.' + randomUUID() + '.partial';
  try {
    await writeFile(temporary,new Uint8Array(await archive.arrayBuffer()),{flag:'wx',mode:0o600,flush:true});
    await link(temporary,filename);
  } finally {
    try { await unlink(temporary); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

async function run() {
  const [command, filename] = process.argv.slice(2);
  if (!filename || !['backup','restore'].includes(command)) {
    throw new Error('Use npm run recover -- backup <archive> or npm run recover -- restore <archive>.');
  }
  const directory = dataPath();
  let data;
  try {
    if (command === 'backup') {
      await access(directory);
      data = await openData(directory);
      await workspace(data.db);
      await backup(data.db,filename);
      console.log('Backup saved.');
    } else {
      data = await openData(directory,{loadDataDir:await openAsBlob(filename)});
      const restored = await workspace(data.db);
      console.log('Restored ' + restored.actions.length + ' actions and verified that the history can be read.');
    }
  } finally {
    if (data) await data.close();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  run().catch(error => { console.error(error.message); process.exitCode = 1; });
}
