import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export interface TenantChannel {
  phone: string;
  business: string;
  accessToken?: string;
}
type Identity = { business: string; phone: string; waba: string };
const aad = ({business,phone,waba}: Identity) => Buffer.from(JSON.stringify([business,phone,waba]));
function keyFromHex(key: string): Buffer {
  if (!/^[0-9a-f]{64}$/i.test(key)) throw new Error('Invalid WhatsApp encryption key');
  return Buffer.from(key, 'hex');
}
/** Encrypt tokens using per-record nonce and tenant-bound authenticated data. */
export function encryptAccessToken(key: string, identity: Identity, token: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFromHex(key), nonce);
  cipher.setAAD(aad(identity));
  const ciphertext = Buffer.concat([cipher.update(token,'utf8'),cipher.final()]);
  return ['v1',nonce.toString('base64url'),cipher.getAuthTag().toString('base64url'),ciphertext.toString('base64url')].join('.');
}
export function decryptAccessToken(key: string, identity: Identity, value: string): string {
  const [version,nonce,tag,ciphertext,...rest] = value.split('.');
  if (version !== 'v1' || rest.length || !nonce || !tag || !ciphertext) throw new Error('Invalid encrypted WhatsApp credential');
  const decipher = createDecipheriv('aes-256-gcm', keyFromHex(key), Buffer.from(nonce,'base64url'), {authTagLength:16});
  decipher.setAAD(aad(identity));
  decipher.setAuthTag(Buffer.from(tag,'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext,'base64url')),decipher.final()]).toString('utf8');
}
