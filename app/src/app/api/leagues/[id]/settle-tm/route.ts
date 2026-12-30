import { NextRequest, NextResponse } from 'next/server';
import {
  getSupabaseServiceClient,
  getUserIdFromAccessToken,
  isServerSupabaseConfigured,
} from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * D-108 보완: 타임머신 가상일 1/3 시점 카드 일괄 정산 트리거.
 * 참가자 화면이 카드 하루 마감(가상일 시작 + 길이/3)을 넘긴 뒤 이 라우트를 불러
 * 서버(service_role)가 settle_due_cards를 즉시 실행한다. 정산 시각 전이거나 이미 정산한
 * 카드 하루는 settle_due_cards/settle_cards가 건너뛴다(멱등).
 */
export async function POST(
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

  const { data: league } = await sb
    .from('leagues')
    .select('id, league_type, closed_at')
    .eq('id', id)
    .maybeSingle();
  if (!league) return NextResponse.json({ ok: false, error: 'not_found' }, { status: 404 });
  if (league.league_type !== 'time_machine' || league.closed_at) {
    return NextResponse.json({ ok: true, skipped: 'not_time_machine_active' });
  }

  const { data, error } = await sb.rpc('settle_due_cards', { p_limit: 200 });
  if (error) return NextResponse.json({ ok: false, error: 'failed' }, { status: 500 });
  return NextResponse.json({ ok: true, result: data ?? {} });
}
