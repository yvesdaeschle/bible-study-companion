import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { zipSync } from 'fflate';

const PLUGIN_ID = 'bible-study-companion';
const BUILD_DIR = 'dist';

const files = {};
for (const name of ['main.js', 'manifest.json', 'styles.css']) {
  files[`${PLUGIN_ID}/${name}`] = await readFile(join(BUILD_DIR, name));
}
const { id, version } = JSON.parse(Buffer.from(files[`${PLUGIN_ID}/manifest.json`]).toString());
if (id !== PLUGIN_ID || typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version))
  throw Error('Invalid plugin ID or manifest version.');

await mkdir('releases', { recursive: true });
const target = `releases/${PLUGIN_ID}-${version}.zip`;
const temp = `${target}.${process.pid}.tmp`;
try {
  await writeFile(temp, zipSync(files));
  await rename(temp, target);
} finally {
  await unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error; });
}

function compareSemver(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

// Keep newer builds when packaging an older checkout. Never descend into vault backups.
for (const entry of await readdir('releases', { withFileTypes: true })) {
  const match = new RegExp(`^${PLUGIN_ID}-(\\d+\\.\\d+\\.\\d+)\\.zip$`).exec(entry.name);
  if (entry.isFile() && match && compareSemver(match[1], version) < 0)
    await unlink(join('releases', entry.name));
}
console.log(target);
