const crypto = require('crypto');

const SESSION_COOKIE = 'kp_session';
const DEVICE_COOKIE = 'kp_device';

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, key] = stored.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function setCookie(res, name, value, opts = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'SameSite=Lax'];
  if (opts.httpOnly !== false) parts.push('HttpOnly');
  if (opts.maxAge) parts.push(`Max-Age=${opts.maxAge}`);
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', [parts.join('; ')]);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, parts.join('; ')]);
  } else {
    res.setHeader('Set-Cookie', [existing, parts.join('; ')]);
  }
}

function clearCookie(res, name) {
  setCookie(res, name, '', { maxAge: 0 });
}

function ensureDeviceId(req, res) {
  const cookies = parseCookies(req);
  if (cookies[DEVICE_COOKIE] && /^[a-zA-Z0-9_-]{8,64}$/.test(cookies[DEVICE_COOKIE])) {
    return cookies[DEVICE_COOKIE];
  }
  const deviceId = crypto.randomBytes(16).toString('hex');
  // 400-day browser device cookie for single-device TV locking
  setCookie(res, DEVICE_COOKIE, deviceId, { maxAge: 400 * 24 * 60 * 60, httpOnly: false });
  return deviceId;
}

function createToken() {
  return crypto.randomBytes(24).toString('hex');
}

module.exports = {
  SESSION_COOKIE,
  DEVICE_COOKIE,
  hashPassword,
  verifyPassword,
  parseCookies,
  setCookie,
  clearCookie,
  ensureDeviceId,
  createToken,
};
