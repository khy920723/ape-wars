import { NextRequest, NextResponse } from 'next/server';
import {
  getSupabaseServiceClient,
  getUserIdFromAccessToken,
  isServerSupabaseConfigured,
} from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 리그 랭킹(수익률·순위) — league_ranking 은 service_role 전용이라 서버에서 대신 호출한다.
 * 요청자의 익명 로그인 액세스 토큰으로 신원을 확인하고, 그 리그 참가자일 때만 돌려준다.
 */
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const auth = req.headers.get('authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });

  const uid = await getUserIdFromAccessToken(token);
  if (!uid) return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });

  if (!isServerSupabaseConfigured()) {
    return NextResponse.json({ ok: false, error: 'not_configured' }, { status: 503 });
  }
  const sb = getSupabaseServiceClient();
  const { data: member } = await sb
    .from('league_members')
    .select('id')
    .eq('league_id', id)
    .eq('user_id', uid)
    .maybeSingle();
  if (!member) return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });

  // league_ranking(p_league_id uuid) returns table(member_id, user_id, nickname, is_bot, pos, return_pct)
  const { data, error } = await sb.rpc('league_ranking', { p_league_id: id });
  if (error) {
    return NextResponse.json({ ok: false, error: 'failed' }, { status: 500 });
  }
  return NextResponse.json({ ok: true, ranking: data ?? [] });
}
