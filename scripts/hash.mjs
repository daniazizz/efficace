// Calcule l'empreinte d'un mot de passe (même format que l'API).
import { webcrypto as crypto } from 'node:crypto';
const pw = process.argv[2];
const b64 = (u) => Buffer.from(u).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
console.log(`pbkdf2$100000$${b64(salt)}$${b64(new Uint8Array(bits))}`);
