import { NextResponse } from 'next/server';
import { ADMIN_COOKIE, ADMIN_COOKIE_BASE_OPTIONS } from './session';

/**
 * D-115: BO 세션 검증 실패(없음·만료·위조) 응답.
 * 401과 함께 Max-Age=0으로 브라우저에 남은 만료 쿠키를 지운다.
 */
export function adminUnauthorizedResponse(): NextResponse {
  const res = NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  res.cookies.set(ADMIN_COOKIE, '', { ...ADMIN_COOKIE_BASE_OPTIONS, maxAge: 0 });
  return res;
}
