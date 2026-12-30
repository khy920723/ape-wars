import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_COOKIE, verifyAdminSessionToken } from '@/lib/admin/session';
import { adminUnauthorizedResponse } from '@/lib/admin/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const session = verifyAdminSessionToken(req.cookies.get(ADMIN_COOKIE)?.value);
  if (!session) {
    // D-115: 쿠키 없음·30분 만료·위조 → 401 + Max-Age=0 만료 쿠키 정리
    return adminUnauthorizedResponse();
  }
  return NextResponse.json({ ok: true, session });
}
