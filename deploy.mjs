import { execFileSync } from 'node:child_process';
import { existsSync, watch } from 'node:fs';
import { mkdir, readFile, readdir, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { zipSync, unzipSync } from 'fflate';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const [action = 'deploy', ...args] = process.argv.slice(2);
const config = existsSync('deploy.local.json') ? JSON.parse(await readFile('deploy.local.json', 'utf8')) : {};
const files = ['manifest.json', 'main.js', 'styles.css'];
const PLUGIN_ID = 'bible-study-companion';
const PLUGIN_NAME = 'Bible Study Companion';
const BUILD_DIR = 'dist';

const flags = new Map();
for (let i = 0; i < args.length; i += 2) {
  const flag = args[i], value = args[i + 1];
  if ((flag !== '--vault' && !(action === 'rollback' && flag === '--file')) ||
      flags.has(flag) || !value || value.startsWith('--')) throw Error('Invalid parameter: ' + flag);
  flags.set(flag, value);
}

const rawVault = flags.get('--vault') ?? config.vault ?? 'Notes';
if (!rawVault || !['update', 'dev', 'rollback', 'deploy'].includes(action))
  throw Error('Missing action or vault.');

const looksLikePath = rawVault.includes('/') || rawVault.includes('\\') || rawVault.startsWith('~');
const expandedVault = rawVault.startsWith('~/') ? join(homedir(), rawVault.slice(2)) : rawVault;
const vault = await realpath(
  looksLikePath ? expandedVault : (config.vaults?.[rawVault] ?? join(homedir(), 'Documents', rawVault)),
);
const name = looksLikePath ? vault.split(/[\\/]/).filter(Boolean).at(-1) ?? rawVault : rawVault;
const settings = await realpath(join(vault, '.obsidian'));
const target = join(settings, 'plugins', PLUGIN_ID);
const hash = createHash('sha256').update(vault).digest('hex').slice(0, 10);
const releases = join('releases', hash);
const reload = config.reload ?? true;
const automatic = action === 'dev';

const cli = (...params) => execFileSync(config.cli || 'obsidian', ['vault=' + name, ...params],
  { encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const errorText = error => {
  const stderr = error?.stderr?.toString().trim();
  return (stderr || error?.message || String(error)).split(/\r?\n/)[0];
};

class VaultMismatch extends Error {}

const cliState = () => {
  try {
    const result = cli('eval', 'code=JSON.stringify([app.vault.adapter.basePath,app.vault.configDir])');
    const [path, dir] = JSON.parse(result.replace(/^=>\s*/, ''));
    if (resolve(path) !== resolve(vault) || dir !== '.obsidian')
      throw new VaultMismatch('CLI and target vault do not match.');
    return { available: true };
  } catch (error) {
    if (error instanceof VaultMismatch) throw error;
    return { available: false, error: errorText(error) };
  }
};

const obsidianRunning = () => {
  try {
    if (process.platform === 'win32')
      return /\bobsidian\.exe\b/i.test(execFileSync('tasklist', { encoding: 'utf8', timeout: 5000 }));
    const out = execFileSync('ps', ['-A', '-o', 'comm='], { encoding: 'utf8', timeout: 5000 });
    return out.split(/\r?\n/).some(line => /(?:^|\/)obsidian$/i.test(line.trim()));
  } catch {
    return false;
  }
};

const reloadViaUri = () => {
  if (!obsidianRunning()) return false;
  try {
    const url = `obsidian://${PLUGIN_ID}-reload?vault=${encodeURIComponent(name)}`;
    const command = config.open || (process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open');
    const params = process.platform === 'win32' && !config.open ? ['/c', 'start', '', url] : [url];
    execFileSync(command, params, { stdio: 'ignore', timeout: 10000 });
    return true;
  } catch {
    return false;
  }
};

const run = (...cmd) => execFileSync(process.execPath, cmd, { stdio: 'inherit' });

async function readFiles(dir) {
  const values = {};
  for (const f of files) values[f] = await readFile(join(dir, f));
  return values;
}

function validate(values) {
  const manifest = JSON.parse(Buffer.from(values['manifest.json']).toString());
  if (manifest.id !== PLUGIN_ID || typeof manifest.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(manifest.version) || files.some(f => !values[f]?.length))
    throw Error(`Invalid ${PLUGIN_NAME} package.`);
  return manifest.version;
}

async function install(values, written = []) {
  const tag = '.' + randomUUID();
  await mkdir(target, { recursive: true });
  try {
    for (const f of files) await writeFile(join(target, f + tag), values[f], { flag: 'wx' });
    for (const f of [...files].reverse()) {
      await rename(join(target, f + tag), join(target, f));
      written.push(f);
    }
  } finally {
    for (const f of files) await unlink(join(target, f + tag)).catch(() => {});
  }
}

async function update() {
  let down;
  const probe = () => {
    if (!(reload || automatic)) return { available: true };
    if (down) return down;
    const state = cliState();
    if (!state.available) down = state;
    return state;
  };

  let next;
  if (action === 'rollback') {
    const list = (await readdir(releases)).filter(f => f.endsWith('.zip')).sort();
    const file = flags.get('--file') ?? list.at(-1);
    if (!file || !list.includes(file)) throw Error('No matching backup available.');
    next = unzipSync(await readFile(join(releases, file)));
  } else {
    if (config.check !== false) {
      run('node_modules/typescript/bin/tsc', '--noEmit', '--skipLibCheck');
      run('node_modules/typescript/bin/tsc', '--noEmit', '--skipLibCheck', '-p', 'tsconfig.test.json');
    }
    if (config.test !== false) {
      execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'test:only'], { stdio: 'inherit' });
    }
    run('esbuild.config.mjs', 'production');
    next = await readFiles(BUILD_DIR);
  }

  const version = validate(next);
  const existing = files.filter(f => existsSync(join(target, f)));
  if (existing.length && existing.length !== files.length)
    throw Error('Incomplete installation. Check the target first: ' + target);
  const old = existing.length ? await readFiles(target) : null;
  const unchanged = old && files.every(f => old[f].equals(next[f]));
  if (unchanged && (automatic || !reload)) {
    console.log('No changes in the package.');
    return true;
  }

  if (old && !unchanged && config.backup !== false) {
    const previous = validate(old);
    await mkdir(releases, { recursive: true });
    const path = join(releases, new Date().toISOString().replace(/:/g, '-') + `-${PLUGIN_ID}-${previous}.zip`);
    await writeFile(path, zipSync(old), { flag: 'wx' });
    console.log('Backup:', path);
  }

  const written = [];
  let attemptedReload = false, reloadMode = 'manual', cliWarning = '';
  const reloadPlugin = () => {
    const result = cli('plugin:reload', `id=${PLUGIN_ID}`);
    if (/not enabled/i.test(result)) return false;
    if (!new RegExp(`Reloaded:\\s*${PLUGIN_ID}`, 'i').test(result)) throw Error(result || 'Reload failed.');
    return true;
  };

  try {
    if (!unchanged) await install(next, written);
    if (reload) {
      const state = probe();
      if (state.available) {
        attemptedReload = true;
        reloadMode = reloadPlugin() ? 'cli' : 'disabled';
      } else {
        cliWarning = state.error;
        reloadMode = reloadViaUri() ? 'uri' : 'manual';
      }
    }
  } catch (error) {
    if (written.length && old) {
      await install(old);
      if (attemptedReload) {
        try {
          if (probe().available) reloadPlugin();
        } catch (recovery) {
          console.error('Files restored. Please reload the plugin manually.', recovery.message);
        }
      }
    } else {
      for (const f of written.reverse()) await unlink(join(target, f));
    }
    throw error;
  }

  if (reloadMode === 'uri') {
    console.warn('Obsidian CLI unavailable (' + cliWarning + '). Reload requested via URI.');
  } else if (reloadMode === 'manual' && reload) {
    console.warn('Could not contact Obsidian' + (cliWarning ? ' (' + cliWarning + ')' : '') + '. Reload manually or restart Obsidian.');
  }
  console.log(PLUGIN_NAME, version, '→', target,
    reloadMode === 'cli' ? '(reloaded)'
      : reloadMode === 'disabled' ? '(installed — enable plugin in Obsidian)'
      : reloadMode === 'uri' ? '(reload requested)'
      : '(reload manually)');
  return true;
}

if (automatic) {
  let pending, running = false, dirty = false;
  function queue(delay = 450) {
    if (running) { dirty = true; return; }
    clearTimeout(pending);
    pending = setTimeout(async () => {
      running = true;
      try { await update(); }
      catch (error) { console.error(error.message); }
      finally {
        running = false;
        if (dirty) queue(450);
        dirty = false;
      }
    }, delay);
  }
  watch('src', { recursive: true }, () => queue());
  watch('.', (_, file) => { if (['manifest.json', 'esbuild.config.mjs'].includes(file)) queue(); });
  console.log('Watching changes for', name, '· Ctrl+C stops.');
  queue();
} else {
  await update();
}
