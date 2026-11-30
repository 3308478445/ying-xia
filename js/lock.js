/* ==========================================================================
   密码锁 · 只在本机校验
   说明：密码用于锁住界面，文件本身没有被加密；忘记密码无法找回。
   ========================================================================== */

const LOCK_KEY = 'yingxia.lock';
const FAIL_KEY = 'yingxia.lockFails';
const AUTO_KEY = 'yingxia.lockAuto';

export const PIN_LENGTH = 4;
const ITERATIONS = 800;

const encoder = new TextEncoder();

function rotr(value, bits) {
  return ((value >>> bits) | (value << (32 - bits))) >>> 0;
}

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/* 内置 SHA-256：局域网 http 地址下没有 crypto.subtle，不能依赖它 */
function sha256(bytes) {
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);

  const length = bytes.length;
  const padded = new Uint8Array(Math.ceil((length + 9) / 64) * 64);
  padded.set(bytes);
  padded[length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor((length * 8) / 0x100000000));
  view.setUint32(padded.length - 4, (length * 8) >>> 0);

  const w = new Uint32Array(64);

  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4);

    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = H[0];
    let b = H[1];
    let c = H[2];
    let d = H[3];
    let e = H[4];
    let f = H[5];
    let g = H[6];
    let h = H[7];

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) outView.setUint32(i * 4, H[i]);
  return out;
}

function toHex(bytes) {
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function fromHex(hex) {
  const out = new Uint8Array(Math.floor(hex.length / 2));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.substr(i * 2, 2), 16);
  }
  return out;
}

function randomSalt() {
  const salt = new Uint8Array(16);
  if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
    window.crypto.getRandomValues(salt);
    return salt;
  }
  for (let i = 0; i < salt.length; i += 1) salt[i] = Math.floor(Math.random() * 256);
  return salt;
}

/* 加盐迭代哈希：纯 JS，局域网 http 下也能用 */
function hashPin(pin, salt, iterations = ITERATIONS) {
  const pinBytes = encoder.encode(pin);
  let digest = new Uint8Array(salt.length + pinBytes.length);
  digest.set(salt);
  digest.set(pinBytes, salt.length);

  for (let i = 0; i < iterations; i += 1) {
    digest = sha256(digest);
    digest = sha256(digest);
  }
  return toHex(digest);
}

function readJSON(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? value : null;
  } catch (err) {
    return null;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err) {
    return false;
  }
}

export function hasPasscode() {
  const record = readJSON(LOCK_KEY);
  return Boolean(record && record.salt && record.hash);
}

export function createPasscode(pin) {
  const salt = randomSalt();
  const record = {
    version: 1,
    salt: toHex(salt),
    hash: hashPin(pin, salt),
    createdAt: Date.now(),
  };
  if (!writeJSON(LOCK_KEY, record)) {
    throw new Error('无法保存密码，请检查浏览器存储权限');
  }
  resetAttempts();
  return true;
}

export function verifyPasscode(pin) {
  const record = readJSON(LOCK_KEY);
  if (!record || !record.salt || !record.hash) return false;
  const candidate = hashPin(pin, fromHex(record.salt));
  if (candidate.length !== record.hash.length) return false;

  // 固定时间比较，避免通过耗时推测
  let diff = 0;
  for (let i = 0; i < candidate.length; i += 1) {
    diff |= candidate.charCodeAt(i) ^ record.hash.charCodeAt(i);
  }
  return diff === 0;
}

export function removePasscode() {
  try {
    localStorage.removeItem(LOCK_KEY);
  } catch (err) { /* 忽略 */ }
  resetAttempts();
}

export function passcodeCreatedAt() {
  const record = readJSON(LOCK_KEY);
  return record && Number(record.createdAt) ? Number(record.createdAt) : 0;
}

/* ------------------------------------------------------------ 错误次数限制 */

const MAX_FREE_TRIES = 5;
const BLOCK_MS = 30 * 1000;

export function attemptState() {
  const record = readJSON(FAIL_KEY) || {};
  const until = Number(record.until) || 0;
  return {
    count: Number(record.count) || 0,
    until,
    remainingMs: Math.max(0, until - Date.now()),
  };
}

export function registerFailure() {
  const current = attemptState();
  const count = current.count + 1;
  const blocked = count >= MAX_FREE_TRIES;
  const until = blocked ? Date.now() + BLOCK_MS : 0;
  writeJSON(FAIL_KEY, { count: blocked ? 0 : count, until });
  return {
    count,
    blocked,
    remainingMs: blocked ? BLOCK_MS : 0,
    triesLeft: blocked ? 0 : Math.max(0, MAX_FREE_TRIES - count),
  };
}

export function resetAttempts() {
  try {
    localStorage.removeItem(FAIL_KEY);
  } catch (err) { /* 忽略 */ }
}

/* ------------------------------------------------------------ 自动锁定偏好 */

export function autoLockEnabled() {
  try {
    return localStorage.getItem(AUTO_KEY) !== '0';
  } catch (err) {
    return true;
  }
}

export function setAutoLock(enabled) {
  try {
    localStorage.setItem(AUTO_KEY, enabled ? '1' : '0');
  } catch (err) { /* 忽略 */ }
}
