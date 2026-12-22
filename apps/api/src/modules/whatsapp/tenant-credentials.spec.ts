import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encryptAccessToken, decryptAccessToken } from './tenant-credentials';
const key = randomBytes(32).toString('hex');
const identity = {business:'business-a', phone:'12345', waba:'56789'};
test('tenant credentials use random authenticated ciphertext and reject swapped records', () => {
  const first = encryptAccessToken(key,identity,'mock-token');
  const second = encryptAccessToken(key,identity,'mock-token');
  assert.notEqual(first, second);
  assert(!first.includes('mock-token'));
  assert.equal(decryptAccessToken(key,identity,first),'mock-token');
  assert.throws(() => decryptAccessToken(key,{...identity,business:'business-b'},first));
  assert.throws(() => decryptAccessToken(key,{...identity,phone:'99999'},first));
  assert.throws(() => decryptAccessToken(key,{...identity,waba:'99999'},first));
  assert.throws(() => decryptAccessToken(randomBytes(32).toString('hex'),identity,first));
  assert.throws(() => decryptAccessToken(key,identity,first.replace(/\.[^.]+$/,'.AAAA')));
});
