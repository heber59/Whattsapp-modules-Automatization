import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from './monitor.mjs';
import { keyFromEnv, encryptFile, decryptFile } from './backup.mjs';

test('monitor returns attention for unhealthy database/API, stale worker or backlog', () => {
  const now = 1800000000000;
  const good = { health: true, heartbeat: String(now - 10000), backlog: { inbound_stalled: 0, outbound_stalled: 0, outbound_attention: 0, notifications_stalled: 0, notifications_attention: 0 }, now };
  assert.equal(evaluate(good).status, 'ok');
  assert.equal(evaluate({ ...good, health: false }).status, 'attention');
  assert.equal(evaluate({ ...good, heartbeat: String(now - 60000) }).worker, 'unavailable');
  assert.equal(evaluate({ ...good, backlog: null }).status, 'attention');
  assert.equal(evaluate({ ...good, backlog: { inbound_stalled: 1 } }).status, 'attention');
});

test('backup requires exact key, round-trips, refuses overwrite and rejects tampering', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wa-ops-test-'));
  try {
    const raw = randomBytes(100000), key = randomBytes(32), input = join(dir,'plain');
    const output = join(dir,'backup'), decrypted = join(dir,'restored'), tampered = join(dir,'tamper');
    assert.throws(() => keyFromEnv('abc'));
    assert.deepEqual(keyFromEnv(key.toString('base64')), key);
    await writeFile(input, raw);
    await encryptFile(input, output, key);
    await assert.rejects(() => encryptFile(input, output, key));
    await decryptFile(output, decrypted, key);
    assert.deepEqual(await readFile(decrypted), raw);
    await assert.rejects(() => decryptFile(output, decrypted, key));
    assert.deepEqual(await readFile(decrypted), raw);
    await assert.rejects(() => decryptFile(output, join(dir,'wrong-key'), randomBytes(32)));
    const data = await readFile(output);
    data[30] ^= 1;
    await writeFile(tampered, data);
    await assert.rejects(() => decryptFile(tampered, join(dir,'failed'), key));
  } finally { await rm(dir, { recursive: true, force: true }); }
});
