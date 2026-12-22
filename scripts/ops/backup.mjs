import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream, constants } from 'node:fs';
import { chmod, link, mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';

const MAGIC = Buffer.from('WABK1');
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + IV_BYTES;
export function keyFromEnv(value) {
  const key = Buffer.from(value ?? '', 'base64');
  if (key.length !== 32 || key.toString('base64') !== value) throw new Error('Set OPS_BACKUP_KEY to a canonical base64-encoded 32-byte key.');
  return key;
}

export async function encryptFile(input, output, key) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const header = Buffer.concat([MAGIC, iv]);
  cipher.setAAD(header);
  const handle = await open(output, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
  try {
    await handle.writeFile(header);
    await pipeline(createReadStream(input), cipher, createWriteStream(output, { flags: 'a', mode: 0o600 }));
    await handle.write(cipher.getAuthTag(), 0, TAG_BYTES, (await handle.stat()).size);
    await handle.sync();
  } finally { await handle.close(); }
}

export async function decryptFile(input, output, key) {
  const handle = await open(input, 'r');
  let header, tag, size;
  try {
    size = (await handle.stat()).size;
    if (size < HEADER_BYTES + TAG_BYTES) throw new Error('Invalid encrypted backup');
    header = Buffer.alloc(HEADER_BYTES);
    tag = Buffer.alloc(TAG_BYTES);
    await handle.read(header, 0, HEADER_BYTES, 0);
    await handle.read(tag, 0, TAG_BYTES, size - TAG_BYTES);
    if (!header.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('Invalid encrypted backup');
  } finally { await handle.close(); }
  const decipher = createDecipheriv('aes-256-gcm', key, header.subarray(MAGIC.length));
  decipher.setAAD(header);
  decipher.setAuthTag(tag);
  // The caller uses a private temporary directory; a failed tag never reaches pg_restore.
  const target = await open(output, 'wx', 0o600);
  await target.close();
  try {
    await pipeline(createReadStream(input, { start: HEADER_BYTES, end: size - TAG_BYTES - 1 }),
      decipher, createWriteStream(output, { flags: 'r+' }));
    const completed = await open(output, 'r+');
    try { await completed.sync(); } finally { await completed.close(); }
  } catch (error) {
    await rm(output, { force: true });
    throw error;
  }
}

function run(command, args, env, capture = false) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, { env, stdio: ['ignore', capture ? 'pipe' : 'ignore', 'ignore'] });
    let output = '';
    if (capture) child.stdout.on('data', data => {
      output += data;
      if (output.length > 10000) child.kill();
    });
    child.on('error', () => reject(new Error(command + ' unavailable')));
    child.on('close', code => code === 0 ? resolveRun(output.trim()) : reject(new Error(command + ' failed')));
  });
}

function pgEnvironment(env) {
  // libpq service/host/db/password env vars avoid putting credentials in process arguments.
  if (!env.PGSERVICE && !(env.PGHOST && env.PGDATABASE && env.PGUSER)) {
    throw new Error('Explicitly configure a libpq service or PGHOST, PGDATABASE, PGUSER before running.');
  }
  return { ...Object.fromEntries(Object.entries(env).filter(([key]) => key.startsWith('PG') ||
    ['PATH','HOME','SYSTEMROOT','LANG','LC_ALL'].includes(key))), PGCONNECT_TIMEOUT: '5' };
}

async function main([command, filename], env = process.env) {
  if (!['backup','restore','verify'].includes(command) || !filename) throw new Error('Usage: backup.mjs backup|verify|restore path.wabk');
  const key = keyFromEnv(env.OPS_BACKUP_KEY);
  const file = resolve(filename);
  const folder = await mkdtemp(join(command === 'backup' ? dirname(file) : tmpdir(), '.wa-backup-'));
  await chmod(folder, 0o700);
  const dump = join(folder, 'app.dump');
  const encrypted = join(folder, 'app.wabk');
  try {
    if (command === 'backup') {
      const pg = pgEnvironment(env);
      await run('pg_dump', ['--format=custom','--schema=app','--no-owner','--file',dump], pg);
      await run('pg_restore', ['--list',dump], pg);
      await encryptFile(dump, encrypted, key);
      // Atomic no-overwrite publication on the same filesystem.
      await link(encrypted, file);
      console.log('Encrypted app-schema backup created.');
    } else {
      await decryptFile(file, dump, key);
      await run('pg_restore', ['--list',dump], { PATH: env.PATH, LANG: env.LANG });
      if (command === 'verify') { console.log('Backup authentication and archive listing passed.'); return; }
      const pg = pgEnvironment(env);
      if (env.OPS_RESTORE_CONFIRM !== 'RESTORE_INTO_EMPTY_DATABASE' || !/^[A-Za-z0-9_-]{1,63}$/.test(env.OPS_EXPECTED_DATABASE ?? '')) {
        throw new Error('Restore requires explicit empty target confirmation and expected database name.');
      }
      const checked = await run('psql', ['-X','-A','-t','-v','ON_ERROR_STOP=1','-c',
        "SELECT current_database() || ':' || (to_regnamespace('app') IS NULL)::text"], pg, true);
      if (checked !== env.OPS_EXPECTED_DATABASE + ':true') throw new Error('Target database mismatch or app schema already exists');
      await run('pg_restore', ['--dbname',env.OPS_EXPECTED_DATABASE,'--single-transaction','--exit-on-error','--no-owner',dump], pg);
      console.log('App schema restored into the explicitly selected empty target.');
    }
  } finally { await rm(folder, { recursive: true, force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
