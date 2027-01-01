import crypto from 'node:crypto';

const COOKIE_NAME = 'logviewer_session';

/**
 * Hashes a password with scrypt using a random salt ("scrypt:<saltHex>:<hashHex>").
 * @param {string} password
 * @returns {string}
 */
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

/**
 * Verifies a plaintext password against a configured user record.
 * Supports both "scrypt:<salt>:<hash>" and plaintext config passwords using timing-safe checks.
 * @param {string} password
 * @param {object} user
 * @returns {boolean}
 */
export function verifyUserPassword(password, user) {
  if (typeof password !== 'string' || !user) return false;

  if (user.passwordHash && user.passwordHash.startsWith('scrypt:')) {
    const parts = user.passwordHash.split(':');
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }

  if (typeof user.password === 'string') {
    const a = crypto.createHash('sha256').update(password, 'utf8').digest();
    const b = crypto.createHash('sha256').update(user.password, 'utf8').digest();
    return crypto.timingSafeEqual(a, b);
  }

  return false;
}

/**
 * Creates a signed session token (base64url payload + HMAC-SHA256 signature).
 * @param {object} user
 * @param {string} secret
 * @param {number} ttlSeconds
 * @returns {string}
 */
export function createSessionToken(user, secret, ttlSeconds = 86400) {
  const payload = {
    sub: user.username,
    displayName: user.displayName,
    role: user.role,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

/**
 * Verifies a signed session token and returns the session payload, or null if invalid/expired.
 * @param {string} token
 * @param {string} secret
 * @returns {object | null}
 */
export function verifySessionToken(token, secret) {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;

  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!sig) return null;

  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload.sub || !payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

/**
 * Parses cookies from an incoming HTTP request.
 * @param {import('node:http').IncomingMessage} req
 * @returns {Record<string, string>}
 */
export function parseCookies(req) {
  const header = req.headers['cookie'];
  const out = {};
  if (!header || typeof header !== 'string') return out;
  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

/**
 * Extracts and verifies the authenticated session from a request.
 * @param {import('node:http').IncomingMessage} req
 * @param {object} config
 * @returns {object | null}
 */
export function getAuthenticatedUser(req, config) {
  const cookies = parseCookies(req);
  const token = cookies[COOKIE_NAME];
  const session = verifySessionToken(token, config.sessionSecret);
  if (!session) return null;

  const configuredUser = config.usersByUsername.get(session.sub);
  if (!configuredUser) return null;

  return {
    username: configuredUser.username,
    displayName: configuredUser.displayName,
    role: configuredUser.role,
  };
}

/**
 * Builds the Set-Cookie header string for login.
 * @param {string} token
 * @param {number} ttlSeconds
 * @returns {string}
 */
export function buildSessionCookie(token, ttlSeconds) {
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${ttlSeconds}`;
}

/**
 * Builds the Set-Cookie header string to clear the session cookie.
 * @returns {string}
 */
export function buildLogoutCookie() {
  return `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}

