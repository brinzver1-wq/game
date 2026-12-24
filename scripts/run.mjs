// Starts the app and the two demo shops together.   node scripts/run.mjs dev|build|start [--phone] [--no-shops]
import { spawn } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { root, setup } from './setup.mjs';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 18)) { console.error(`Node 22.18 or newer is needed, this is ${process.versions.node}.`); process.exit(1); }
const mode = process.argv[2] ?? 'dev', flags = process.argv.slice(3);
setup(); process.loadEnvFile(path.join(root, '.env'));
const env = { ...process.env, BODYID_ROOT: root, NEXT_TELEMETRY_DISABLED: '1' };
for (const k of Object.keys(env)) if (env[k] === '') delete env[k];
if (flags.includes('--phone')) {
  // Use the address of this computer in the local network, so a phone on the same Wi-Fi can open the app and the shops.
  const ip = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address;
  if (!ip) { console.error('No local network address found.'); process.exit(1); }
  Object.assign(env, { APP_URL: `http://${ip}:3000`, DEMO_NORRVIK_URL: `http://${ip}:4001`, DEMO_KIOSK_URL: `http://${ip}:4002` });
}
const port = new URL(env.APP_URL ?? 'http://localhost:3000').port || '3000', next = path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), children = [];
// Trying a production build on your own computer keeps using http and the local database.
if (mode === 'start' && !(env.APP_URL ?? '').startsWith('https://')) env.BODYID_ALLOW_DEV_SECRETS = '1';
const run = (args, cwd) => { const c = spawn(process.execPath, args, { cwd, env, stdio: 'inherit' }); children.push(c); c.on('exit', (code) => { for (const o of children) if (o !== c) o.kill(); process.exitCode = code ?? 0; }); };
run([next, mode, ...(mode === 'build' ? [] : ['-p', port, ...(flags.includes('--phone') ? ['-H', '0.0.0.0'] : [])])], path.join(root, 'apps', 'web'));
if (mode !== 'build' && env.BODYID_DEMO !== '0' && !flags.includes('--no-shops')) run([path.join(root, 'apps', 'stores', 'src', 'server.ts')], root);
if (mode !== 'build') console.log(`\n  BODY ID   ${env.APP_URL ?? 'http://localhost:3000'}\n  Norrvik   ${env.DEMO_NORRVIK_URL ?? 'http://localhost:4001'}\n  Kiosk 66  ${env.DEMO_KIOSK_URL ?? 'http://localhost:4002'}\n`);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { for (const c of children) c.kill(s); });
