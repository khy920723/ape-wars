/**
 * BO 세션 쿠키 서명/검증 (서버 전용, D-062).
 * - 쿠키: HttpOnly · Secure · SameSite, 만료 시각 없음(브라우저를 닫으면 사라지는 세션 쿠키)
 * - 서명 키: ADMIN_SESSION_SECRET(없으면 ADMIN_PASSWORD로 대체). 값은 서버 환경 변수에만 둔다.
 */
import crypto from 'node:crypto';

export const ADMIN_COOKIE = 'apewars_admin';
export const ADMIN_LOGIN_MAX_FAIL = 5;
export const ADMIN_LOGIN_BLOCK_MINUTES = 15;

export interface AdminSessionPayload {
  actor: string;
  loggedInAt: string;
}

function getSigningSecret(): string | null {
  return process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_PASSWORD || null;
}

function b64url(buf: Buffer | string): string {
  const b = typeof buf === 'string' ? Buffer.from(buf, 'utf8') : buf;
  return b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function sign(payloadB64: string, secret: string): string {
  return b64url(crypto.createHmac('sha256', secret).update(payloadB64).digest());
}

export function createAdminSessionToken(payload: AdminSessionPayload): string | null {
  const secret = getSigningSecret();
  if (!secret) return null;
  const payloadB64 = b64url(JSON.stringify(payload));
  return `${payloadB64}.${sign(payloadB64, secret)}`;
}

export function verifyAdminSessionToken(token: string | undefined | null): AdminSessionPayload | null {
  if (!token) return null;
  const secret = getSigningSecret();
  if (!secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expected = sign(payloadB64, secret);
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const json = JSON.parse(
      Buffer.from(payloadB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'),
    ) as AdminSessionPayload;
    if (!json || typeof json.actor !== 'string' || typeof json.loggedInAt !== 'string') return null;
    return json;
  } catch {
    return null;
  }
}

export function safeEqualString(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hb = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}
