#!/usr/bin/env node
//==== Password-based file encryption with git-friendly (text, deterministic) output ====
//==== Usage: node scripts/crypt.mjs <encrypt|decrypt> <input> [output] ====
//==== Password comes from the CRYPT_PASSWORD env var, or is prompted for ====

import { createCipheriv, createDecipheriv, createHmac, scryptSync } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';

const VERSION = 1;
const SALT_LEN = 16;
const TAG_LEN = 16;
const KEY_LEN = 32;
const IV_LEN = 12;
const LINE_WIDTH = 64;
const BEGIN = '-----BEGIN ENCRYPTED FILE-----';
const END = '-----END ENCRYPTED FILE-----';

//==== Derives the AES key and IV from the password and salt using scrypt ====
function deriveKeyAndIv(password, salt) {
  const out = scryptSync(password, salt, KEY_LEN + IV_LEN, { N: 2 ** 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
  return { key: out.subarray(0, KEY_LEN), iv: out.subarray(KEY_LEN) };
}

//==== Encrypts a buffer into a PEM-like armored text block; same input and password always give the same output ====
export function encrypt(plain, password) {
  //==== Salt is an HMAC of the content, so it is stable for unchanged files and unique per content ====
  //==== That makes the key+IV unique per content, so the fixed derived IV is never reused with another plaintext ====
  const salt = createHmac('sha256', password).update(plain).digest().subarray(0, SALT_LEN);
  const { key, iv } = deriveKeyAndIv(password, salt);

  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from([VERSION]));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();

  const payload = Buffer.concat([Buffer.from([VERSION]), salt, tag, body]).toString('base64');
  const lines = payload.match(new RegExp(`.{1,${LINE_WIDTH}}`, 'g')) ?? [];
  return [BEGIN, ...lines, END, ''].join('\n');
}

//==== Decrypts armored text produced by encrypt(); throws on a wrong password or tampered data ====
export function decrypt(armored, password) {
  const lines = armored.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines[0] !== BEGIN || lines[lines.length - 1] !== END) {
    throw new Error('Not an encrypted file (missing BEGIN/END markers).');
  }
  const payload = Buffer.from(lines.slice(1, -1).join(''), 'base64');
  if (payload.length < 1 + SALT_LEN + TAG_LEN) throw new Error('Encrypted file is truncated.');
  if (payload[0] !== VERSION) throw new Error(`Unsupported format version ${payload[0]}.`);

  const salt = payload.subarray(1, 1 + SALT_LEN);
  const tag = payload.subarray(1 + SALT_LEN, 1 + SALT_LEN + TAG_LEN);
  const body = payload.subarray(1 + SALT_LEN + TAG_LEN);
  const { key, iv } = deriveKeyAndIv(password, salt);

  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from([VERSION]));
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(body), decipher.final()]);
  } catch {
    throw new Error('Decryption failed: wrong password or the file was modified.');
  }
}

//==== Asks each question in turn on stderr and reads the answers from stdin without echoing them ====
async function promptHidden(questions) {
  const silent = new Writable({ write: (_chunk, _enc, cb) => cb() });
  const rl = createInterface({ input: process.stdin, output: silent, terminal: true });
  const lines = rl[Symbol.asyncIterator]();
  const answers = [];
  try {
    for (const question of questions) {
      process.stderr.write(question);
      const { value, done } = await lines.next();
      process.stderr.write('\n');
      if (done) throw new Error('No password provided.');
      answers.push(value);
    }
  } finally {
    rl.close();
  }
  return answers;
}

//==== Gets the password from CRYPT_PASSWORD or an interactive prompt (asked twice when encrypting) ====
async function getPassword(confirm) {
  if (process.env.CRYPT_PASSWORD) return process.env.CRYPT_PASSWORD;
  const [password, again] = await promptHidden(confirm ? ['Password: ', 'Confirm password: '] : ['Password: ']);
  if (!password) throw new Error('Password must not be empty.');
  if (confirm && again !== password) throw new Error('Passwords do not match.');
  return password;
}

//==== Command line entry point ====
async function main() {
  const [command, input, output] = process.argv.slice(2);
  if (!['encrypt', 'decrypt'].includes(command) || !input) {
    console.error('Usage: node scripts/crypt.mjs <encrypt|decrypt> <input> [output]');
    process.exit(1);
  }

  const password = await getPassword(command === 'encrypt');
  const data = readFileSync(input);

  if (command === 'encrypt') {
    const out = output ?? `${input}.enc`;
    writeFileSync(out, encrypt(data, password));
    console.error(`Encrypted ${input} -> ${out}`);
  } else {
    const out = output ?? (input.endsWith('.enc') ? input.slice(0, -4) : `${input}.dec`);
    writeFileSync(out, decrypt(data.toString('utf8'), password));
    console.error(`Decrypted ${input} -> ${out}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  });
}
