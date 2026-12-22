// tools/serve.py on a free port, as the server of an app folder that is empty: for the tests that need it.
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const skip = spawnSync('python3', ['-c', 'import sys; sys.exit(sys.version_info < (3, 10))']).status === 0 ? false : 'needs python3';

export async function serve() {
  const app = realpathSync(mkdtempSync(join(tmpdir(), 'u404-'))), script = join(app, 'tools', 'serve.py');
  mkdirSync(join(app, 'tools')); writeFileSync(join(app, 'index.html'), 'the app');
  for (const file of ['serve.py', 'newsroom.py', 'facts.json']) copyFileSync(fileURLToPath(new URL(`../tools/${file}`, import.meta.url)), join(app, 'tools', file));
  let child = null;
  const start = async (port = 0) => {
    child = spawn('python3', ['-u', script, String(port)], { stdio: ['ignore', 'pipe', 'ignore'] });
    return new Promise((resolve, reject) => {
      child.stdout.on('data', d => { const m = /localhost:(\d+)/.exec(d); if (m) resolve(+m[1]); });
      child.on('exit', () => reject(new Error('the server did not start')));
    });
  };
  const halt = () => new Promise(done => { child.on('exit', done); child.kill(); });
  const port = await start();
  return { port, app, folder: join(app, 'projects'), halt, start: () => start(port), stop: async () => { await halt(); rmSync(app, { recursive: true, force: true }); } };
}
