import crypto from 'node:crypto';
const SESSION_SECRET = process.env.SHOZOR_SECRET || 'shozoor-platform-secret-key-change-in-prod-2026';
const SESSION_COOKIE = 'shozoor_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
/**
 * Hash a password using scrypt with a random 16-byte salt.
 */
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}
/**
 * Verify a plaintext password against a stored salt:hash string.
 */
export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(String(password), salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}
/**
 * Normalize international phone number to E.164-like format (+<country><local>).
 */
export function normalizePhone(countryCode, phoneNumber) {
  const cleanCode = String(countryCode || '').replace(/[^\d]/g, '');
  let cleanNum = String(phoneNumber || '').replace(/[^\d]/g, '');
  // Strip leading trunk zeros when country code is provided (e.g. 010... -> 10... for +20)
  cleanNum = cleanNum.replace(/^0+/, '');
  if (!cleanCode || cleanCode.length > 4) return null;
  if (!cleanNum || cleanNum.length < 5 || cleanNum.length > 14) return null;
  return `+${cleanCode}${cleanNum}`;
}

/**
 * Sign a session payload into a compact HMAC-SHA256 token.
 */
export function createSessionToken(user) {
  const payload = {
    uid: user.id,
    role: user.role,
    exp: Date.now() + SESSION_TTL_MS
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

/**
 * Verify and decode a session token.
 */
export function verifySessionToken(token) {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload.uid || !payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * Parse cookies from HTTP request headers.
 */
export function parseCookies(req) {
  const header = req.headers.cookie || '';
  const result = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) result[key] = decodeURIComponent(val);
  }
  return result;
}

export function getSessionFromRequest(req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  return verifySessionToken(token);
}

export function buildSessionCookie(token, maxAgeSeconds = 7 * 24 * 60 * 60) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export function clearSessionCookie() {
  return `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`;
}
