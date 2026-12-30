/**
 * BO 세션 쿠키 서명/검증 (서버 전용, D-062·D-115).
 * - 쿠키: HttpOnly · Secure · SameSite=lax, Max-Age=1800 (로그인 후 30분 자동 만료, D-115)
 * - 서명 키: ADMIN_SESSION_SECRET(없으면 ADMIN_PASSWORD로 대체). 값은 서버 환경 변수에만 둔다.
 * - 검증: loggedInAt 기준 30분이 지나거나 1분 넘게 미래 시각이면 null (D-115). 연장(슬라이딩) 없음.
 */
import crypto from 'node:crypto';

export const ADMIN_COOKIE = 'apewars_admin';
/** 쿠키 Max-Age(초) — 로그인 후 30분 (D-115) */
export const ADMIN_SESSION_MAX_AGE_SEC = 30 * 60;
/** 세션 유효 시간 — 로그인 후 30분 (D-115) */
export const ADMIN_SESSION_MAX_AGE_MS = 30 * 60 * 1000;
/** 시계 오차 허용 — 1분 넘게 미래인 loggedInAt은 거부 (D-115) */
export const ADMIN_SESSION_CLOCK_SKEW_MS = 60 * 1000;
export const ADMIN_LOGIN_MAX_FAIL = 5;
export const ADMIN_LOGIN_BLOCK_MINUTES = 15;

/** BO 세션 쿠키 공통 옵션 (D-062·D-115). 만료는 maxAge로 붙인다(로그인 1800초, 로그아웃·401 정리 0초). */
export const ADMIN_COOKIE_BASE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax' as const,
  path: '/',
};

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

export function verifyAdminSessionToken(
  token: string | undefined | null,
  nowMs: number = Date.now(),
): AdminSessionPayload | null {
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
    // D-115: 로그인 시각 기준 30분 만료 · 1분 넘게 미래 시각이면 거부
    const loggedInMs = Date.parse(json.loggedInAt);
    if (!Number.isFinite(loggedInMs)) return null;
    if (loggedInMs - nowMs > ADMIN_SESSION_CLOCK_SKEW_MS) return null;
    if (nowMs - loggedInMs > ADMIN_SESSION_MAX_AGE_MS) return null;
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
