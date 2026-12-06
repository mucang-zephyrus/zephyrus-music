const FORMAT = 'zephyrus-config';
const VERSION = 1;
const encoder = new TextEncoder();
const authenticatedHeader = encoder.encode(`${FORMAT}:${VERSION}`);
export const MAX_BACKUP_FILE_BYTES = 12 * 1024 * 1024;

function encode(bytes: Uint8Array) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decode(encoded: unknown) {
  if (typeof encoded !== 'string' || !/^[A-Za-z0-9_-]+$/.test(encoded)) {
    throw new Error('Invalid base64url');
  }
  return Uint8Array.from(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')), (c) =>
    c.charCodeAt(0)
  );
}

export async function encryptBackup(payload: unknown) {
  const rawKey = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['encrypt']);
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: authenticatedHeader },
    key,
    encoder.encode(JSON.stringify(payload))
  );
  const content = JSON.stringify({
    format: FORMAT,
    version: VERSION,
    iv: encode(iv),
    data: encode(new Uint8Array(data))
  });
  if (content.length > MAX_BACKUP_FILE_BYTES) throw new Error('Backup too large');
  return { content, recoveryKey: encode(rawKey) };
}

export async function decryptBackup(content: string, recoveryKey: string): Promise<unknown> {
  if (content.length > MAX_BACKUP_FILE_BYTES) throw new Error('Backup too large');
  const envelope = JSON.parse(content);
  if (envelope?.format !== FORMAT) throw new Error('Unrecognized backup file');
  if (envelope.version !== VERSION) throw new Error('Unsupported backup version');
  const iv = decode(envelope.iv);
  const rawKey = decode(recoveryKey.trim());
  if (iv.length !== 12 || rawKey.length !== 32 || encode(rawKey) !== recoveryKey.trim()) {
    throw new Error('Invalid backup or recovery key');
  }
  const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['decrypt']);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: authenticatedHeader },
    key,
    decode(envelope.data)
  );
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decrypted));
}
