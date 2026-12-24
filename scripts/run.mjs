// Starts the app and the two demo shops together.   node scripts/run.mjs dev|build|start [--phone] [--no-shops]
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { root, setup } from './setup.mjs';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 18)) { console.error(`Node 22.18 or newer is needed, this is ${process.versions.node}.`); process.exit(1); }
const mode = process.argv[2] ?? 'dev', flags = process.argv.slice(3);
// A host or container passes the settings itself. New random secrets would then be a mistake: they are gone with the next version, and stored photos with them.
if (mode !== 'build' && !process.env.APP_URL) setup();
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
const env = { ...process.env, BODYID_ROOT: root, NEXT_TELEMETRY_DISABLED: '1' };
for (const k of Object.keys(env)) if (env[k] === '') delete env[k];
const phone = flags.includes('--phone');
if (phone) {
  // Use the address of this computer in the local network, so a phone on the same Wi-Fi can open the app and the shops.
  const ip = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address;
  if (!ip) { console.error('No local network address found.'); process.exit(1); }
  Object.assign(env, { APP_URL: `http://${ip}:3000`, DEMO_NORRVIK_URL: `http://${ip}:4001`, DEMO_KIOSK_URL: `http://${ip}:4002` });
}
const online = (env.APP_URL ?? '').startsWith('https://'), shops = mode !== 'build' && env.BODYID_DEMO !== '0' && !flags.includes('--no-shops');
const port = (online && env.PORT) || new URL(env.APP_URL ?? 'http://localhost:3000').port || '3000', next = path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), children = [];
const weak = ['BETTER_AUTH_SECRET', 'BODYID_ENCRYPTION_KEY'].filter((k) => (env[k] ?? '').length < 32);
if (mode === 'start' && online && weak.length) { console.error(`Set ${weak.join(' and ')} to at least 32 random characters before going online.`); process.exit(1); }
// Trying a production build on your own computer keeps using http and the local database.
if (mode === 'start' && !online) env.BODYID_ALLOW_DEV_SECRETS = '1';
// Without https only this computer can connect: test emails with password links can be read here. `--phone` opens it to your Wi-Fi.
if (!online) env.BODYID_HOST = phone ? '0.0.0.0' : env.BODYID_HOST ?? 'localhost';
const run = (args, cwd) => { const c = spawn(process.execPath, args, { cwd, env, stdio: 'inherit' }); children.push(c); c.on('exit', (code) => { for (const o of children) if (o !== c) o.kill(); process.exitCode = code ?? 0; }); };
run([next, mode, ...(mode === 'build' ? [] : ['-p', port, ...(env.BODYID_HOST ? ['-H', env.BODYID_HOST] : [])])], path.join(root, 'apps', 'web'));
if (shops) run([path.join(root, 'apps', 'stores', 'src', 'server.ts')], root);
if (mode !== 'build') console.log(`\n  BODY ID   ${env.APP_URL ?? 'http://localhost:3000'}\n${shops ? `  Norrvik   ${env.DEMO_NORRVIK_URL ?? 'http://localhost:4001'}\n  Kiosk 66  ${env.DEMO_KIOSK_URL ?? 'http://localhost:4002'}\n` : ''}`);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { for (const c of children) c.kill(s); });
