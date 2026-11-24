// npm run dev → Node server (auto-restart on change) + Vite (hot reload) together.
// Open http://localhost:5173 — Vite proxies /api and /ws to the server on :3030.
import { spawn } from 'node:child_process';

const run = (cmd, args, tag) => {
  const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' });
  const out = (d) => process.stdout.write(d.toString().replace(/^(?=.)/gm, `${tag} `));
  p.stdout.on('data', out);
  p.stderr.on('data', out);
  return p;
};

const procs = [
  run('node', ['--watch', 'src/server/index.ts'], '\x1b[32m[server]\x1b[0m'),
  run('npx', ['vite'], '\x1b[36m[web]\x1b[0m'),
];
const stop = () => { for (const p of procs) p.kill(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
