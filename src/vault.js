import { Wallet } from 'ethers';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const iterations = 600000;
function encode(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}
function decode(text) {
  return Uint8Array.from(atob(text), c => c.charCodeAt(0));
}
export function validateVault(v) {
  if (!v || v.version !== 1 || v.kdf !== 'PBKDF2-SHA256' ||
      v.iterations !== iterations || typeof v.salt !== 'string' ||
      typeof v.iv !== 'string' || typeof v.ciphertext !== 'string' ||
      v.ciphertext.length > 512 || decode(v.salt).length !== 16 ||
      decode(v.iv).length !== 12 || decode(v.ciphertext).length !== 82) {
    throw new Error('Неверный формат контейнера');
  }
  return v;
}
async function derive(password, salt) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
  );
}
export async function seal(privateKey, password) {
  if (password.length < 12) throw new Error('Пароль должен содержать минимум 12 символов');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await derive(password, salt);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(privateKey));
  return { version: 1, kdf: 'PBKDF2-SHA256', iterations, salt: encode(salt), iv: encode(iv), ciphertext: encode(ciphertext) };
}
export async function unseal(v, password) {
  validateVault(v);
  const key = await derive(password, decode(v.salt));
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(v.iv) }, key, decode(v.ciphertext));
    return new Wallet(decoder.decode(plain));
  } catch {
    throw new Error('Неверный пароль или повреждённый контейнер');
  }
}
export function newWallet() { return Wallet.createRandom(); }
