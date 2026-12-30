import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_COOKIE, verifyAdminSessionToken } from '@/lib/admin/session';
import { adminUnauthorizedResponse } from '@/lib/admin/http';
import { getSupabaseServiceClient, isServerSupabaseConfigured } from '@/lib/supabase/server';
import { parseDbError } from '@/lib/supabase/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function errKey(code: string | null, fallback = 'failed'): string {
  if (!code) return fallback;
  return code.startsWith('err.db.') ? code.slice('err.db.'.length) : code;
}

export async function POST(req: NextRequest) {
  const session = verifyAdminSessionToken(req.cookies.get(ADMIN_COOKIE)?.value);
  if (!session) {
    // D-115: 쿠키 없음·30분 만료·위조 → 401 + Max-Age=0 만료 쿠키 정리
    return adminUnauthorizedResponse();
  }
  if (!isServerSupabaseConfigured()) {
    return NextResponse.json({ ok: false, error: 'not_configured' }, { status: 503 });
  }
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  const action = typeof body.action === 'string' ? body.action : '';
  const actor = session.actor || 'admin';
  const sb = getSupabaseServiceClient();

  if (action === 'toggle_league_creation') {
    if (typeof body.allow !== 'boolean') {
      return NextResponse.json({ ok: false, error: 'bad_request' }, { status: 400 });
    }
    // admin_set_league_creation(p_allow boolean, p_actor text default 'admin') returns app_settings
    const { error } = await sb.rpc('admin_set_league_creation', { p_allow: body.allow, p_actor: actor });
    if (error) return NextResponse.json({ ok: false, error: errKey(parseDbError(error).code) }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  if (action === 'stock_suspend') {
    const stockId = typeof body.stockId === 'string' ? body.stockId : '';
    if (!stockId || typeof body.suspended !== 'boolean') {
      return NextResponse.json({ ok: false, error: 'bad_request' }, { status: 400 });
    }
    // admin_set_suspend(p_stock_id uuid, p_suspended boolean, p_actor text default 'admin', p_reason text default null) returns stocks
    const { error } = await sb.rpc('admin_set_suspend', {
      p_stock_id: stockId,
      p_suspended: body.suspended,
      p_actor: actor,
      p_reason: typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : null,
    });
    if (error) return NextResponse.json({ ok: false, error: errKey(parseDbError(error).code) }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  if (action === 'force_close') {
    const leagueId = typeof body.leagueId === 'string' ? body.leagueId : '';
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!leagueId || !reason) {
      return NextResponse.json({ ok: false, error: 'reason_required' }, { status: 400 });
    }
    // admin_force_close(p_league_id uuid, p_reason text, p_actor text default 'admin') returns leagues
    const { error } = await sb.rpc('admin_force_close', {
      p_league_id: leagueId,
      p_reason: reason,
      p_actor: actor,
    });
    if (error) return NextResponse.json({ ok: false, error: errKey(parseDbError(error).code) }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  if (action === 'delete_league') {
    const leagueId = typeof body.leagueId === 'string' ? body.leagueId : '';
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!leagueId || !reason) {
      return NextResponse.json({ ok: false, error: 'reason_required' }, { status: 400 });
    }
    // admin_delete_league(p_league_id uuid, p_reason text, p_actor text default 'admin') returns jsonb
    const { error } = await sb.rpc('admin_delete_league', {
      p_league_id: leagueId,
      p_reason: reason,
      p_actor: actor,
    });
    if (error) return NextResponse.json({ ok: false, error: errKey(parseDbError(error).code) }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  if (action === 'card_probabilities') {
    const items = Array.isArray(body.items) ? body.items : null;
    if (!items) return NextResponse.json({ ok: false, error: 'bad_request' }, { status: 400 });
    // admin_save_card_probabilities(p_items jsonb, p_actor text default 'admin') returns setof card_types
    const { error } = await sb.rpc('admin_save_card_probabilities', { p_items: items, p_actor: actor });
    if (error) return NextResponse.json({ ok: false, error: errKey(parseDbError(error).code) }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ ok: false, error: 'unknown_action' }, { status: 400 });
}
