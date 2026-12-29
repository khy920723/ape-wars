import { NextRequest, NextResponse } from 'next/server';
import { ImageResponse } from 'next/og';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  getSupabaseServiceClient,
  getUserIdFromAccessToken,
  isServerSupabaseConfigured,
} from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * 결과 공유 카드(03 §13, F23): 1080×1920 PNG.
 * 로그인한 사용자가 그 리그의 참가자이고 리그가 마감됐을 때만 만든다.
 * 담는 것: 서비스 이름·리그 이름·테마·기간·내 순위/전체 인원·내 수익률·상위 3명(봇 표시)·고지문.
 * 담지 않는 것: 초대 코드·보유 종목·주문 내역·사용자 id 등 내부 값.
 */

const NO_STORE = 'private, no-store, max-age=0';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CREAM = '#FDF6E3';
const NAVY = '#1B243B';
const GOLD = '#F5C542';
const UP = '#D33A2C';
const DOWN = '#2F6BFF';
const MUTED = '#7A6A4F';

interface LeagueRow {
  id: string;
  name: string;
  league_type: 'live' | 'time_machine';
  start_date: string | null;
  end_date: string | null;
  tm_start_date: string | null;
  tm_trading_days: number | null;
  tm_day_minutes: number | null;
  started_at: string | null;
  closed_at: string | null;
  theme_id: string;
}

interface RankingRow {
  member_id: string;
  user_id: string;
  nickname: string;
  is_bot: boolean;
  pos: number;
  return_pct: number | string | null;
}

interface Standing {
  memberId: string;
  nickname: string;
  isBot: boolean;
  ret: number;
  origPos: number;
  pos: number;
}

function jsonError(status: number, error: string) {
  return NextResponse.json({ ok: false, error }, { status, headers: { 'Cache-Control': NO_STORE } });
}

function kstTodayIso(): string {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

/** R1 기준 마감 여부(마감된 리그만 공유 카드를 만든다) */
function isLeagueClosed(l: LeagueRow): boolean {
  if (l.closed_at) return true;
  if (l.league_type === 'live') {
    if (!l.start_date || !l.end_date) return false;
    return kstTodayIso() > l.end_date;
  }
  if (!l.started_at) return false;
  const mins = l.tm_day_minutes ?? 5;
  const seq = Math.floor((Date.now() - Date.parse(l.started_at)) / (mins * 60000)) + 1;
  return seq > (l.tm_trading_days ?? 0);
}

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function fmtDate(d: string | null | undefined): string {
  return d ? d.replace(/-/g, '.') : '';
}

function fmtPct(n: number): string {
  return `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
}

function retColor(n: number): string {
  if (n > 0) return UP;
  if (n < 0) return DOWN;
  return NAVY;
}

async function loadFonts() {
  const dir = path.join(process.cwd(), 'public', 'fonts');
  const [regular, bold] = await Promise.all([
    readFile(path.join(dir, 'Galmuri11.woff')),
    readFile(path.join(dir, 'Galmuri11-Bold.woff')),
  ]);
  return [
    { name: 'Galmuri11', data: regular, weight: 400 as const, style: 'normal' as const },
    { name: 'Galmuri11', data: bold, weight: 700 as const, style: 'normal' as const },
  ];
}

function ResultCard({
  leagueName,
  themeName,
  periodLine,
  myPos,
  total,
  myReturn,
  top3,
}: {
  leagueName: string;
  themeName: string;
  periodLine: string;
  myPos: number;
  total: number;
  myReturn: number;
  top3: Standing[];
}) {
  const medal = ['#F5C542', '#C9CFD8', '#D99A5B'];
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        backgroundColor: CREAM,
        color: NAVY,
        fontFamily: 'Galmuri11',
        padding: '72px 64px',
        border: `16px solid ${NAVY}`,
      }}
    >
      {/* 머리말 */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            backgroundColor: NAVY,
            color: GOLD,
            fontSize: 34,
            fontWeight: 700,
            padding: '14px 30px',
            border: `4px solid ${GOLD}`,
          }}
        >
          APE WARS · 개미대전
        </div>
        <div style={{ fontSize: 30, color: MUTED, marginTop: 22, fontWeight: 700 }}>
          리그 최종 결과
        </div>
      </div>

      {/* 리그 정보 */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          backgroundColor: '#FFFFFF',
          border: `8px solid ${NAVY}`,
          padding: '44px 40px',
        }}
      >
        <div
          style={{
            fontSize: 72,
            fontWeight: 700,
            lineHeight: 1.15,
            textAlign: 'center',
            wordBreak: 'break-word',
          }}
        >
          {leagueName}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', marginTop: 28 }}>
          <div
            style={{
              display: 'flex',
              backgroundColor: GOLD,
              border: `4px solid ${NAVY}`,
              fontSize: 32,
              fontWeight: 700,
              padding: '10px 22px',
              marginRight: 16,
            }}
          >
            {themeName}
          </div>
          <div style={{ display: 'flex', fontSize: 32, fontWeight: 700, color: MUTED }}>
            {periodLine}
          </div>
        </div>
      </div>

      {/* 내 결과 */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: NAVY,
          color: CREAM,
          border: `8px solid ${GOLD}`,
          padding: '44px 48px',
        }}
      >
        <div style={{ display: 'flex', fontSize: 34, fontWeight: 700, color: GOLD }}>내 결과</div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            marginTop: 26,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: 30, color: '#C8CCD8' }}>내 순위</div>
            <div style={{ display: 'flex', alignItems: 'flex-end', marginTop: 8 }}>
              <div style={{ display: 'flex', fontSize: 118, fontWeight: 700, color: GOLD, lineHeight: 1 }}>
                {myPos}
              </div>
              <div style={{ display: 'flex', fontSize: 46, fontWeight: 700, marginLeft: 10, marginBottom: 10 }}>
                위 / {total}명
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
            <div style={{ display: 'flex', fontSize: 30, color: '#C8CCD8' }}>내 수익률</div>
            <div
              style={{
                display: 'flex',
                fontSize: 84,
                fontWeight: 700,
                marginTop: 8,
                color: myReturn > 0 ? '#FF8A7A' : myReturn < 0 ? '#8FB2FF' : CREAM,
                lineHeight: 1.1,
              }}
            >
              {fmtPct(myReturn)}
            </div>
          </div>
        </div>
      </div>

      {/* 상위 3명 */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: '#FFFFFF',
          border: `8px solid ${NAVY}`,
          padding: '40px 40px 28px',
        }}
      >
        <div style={{ display: 'flex', fontSize: 38, fontWeight: 700, marginBottom: 24 }}>
          TOP 3
        </div>
        {top3.map((s) => (
          <div
            key={s.memberId}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderTop: `4px solid ${NAVY}`,
              padding: '24px 0',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', flex: 1 }}>
              <div
                style={{
                  display: 'flex',
                  width: 72,
                  height: 72,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: medal[s.pos - 1] ?? GOLD,
                  border: `4px solid ${NAVY}`,
                  fontSize: 40,
                  fontWeight: 700,
                  marginRight: 22,
                }}
              >
                {s.pos}
              </div>
              <div
                style={{
                  display: 'flex',
                  fontSize: 48,
                  fontWeight: 700,
                  maxWidth: 430,
                  overflow: 'hidden',
                }}
              >
                {s.nickname}
              </div>
              {s.isBot ? (
                <div
                  style={{
                    display: 'flex',
                    backgroundColor: NAVY,
                    color: GOLD,
                    fontSize: 26,
                    fontWeight: 700,
                    padding: '6px 14px',
                    marginLeft: 16,
                  }}
                >
                  봇
                </div>
              ) : null}
            </div>
            <div
              style={{
                display: 'flex',
                fontSize: 50,
                fontWeight: 700,
                color: retColor(s.ret),
              }}
            >
              {fmtPct(s.ret)}
            </div>
          </div>
        ))}
      </div>

      {/* 고지문 */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          color: MUTED,
          fontSize: 28,
          fontWeight: 700,
          lineHeight: 1.5,
        }}
      >
        <div style={{ display: 'flex' }}>가상 자금으로 하는 모의투자 결과입니다.</div>
        <div style={{ display: 'flex' }}>실제 투자 권유가 아닙니다.</div>
      </div>
    </div>
  );
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ leagueId: string }> }) {
  const { leagueId } = await ctx.params;

  // 형식이 리그 id(uuid)가 아니면 DB를 부르지 않고 없는 리그로 답한다
  if (!UUID_RE.test(leagueId)) return jsonError(404, 'not_found');

  const auth = req.headers.get('authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return jsonError(401, 'unauthorized');

  if (!isServerSupabaseConfigured()) return jsonError(503, 'not_configured');

  const uid = await getUserIdFromAccessToken(token);
  if (!uid) return jsonError(401, 'unauthorized');

  const sb = getSupabaseServiceClient();

  const { data: leagueData, error: leagueErr } = await sb
    .from('leagues')
    .select(
      'id,name,league_type,start_date,end_date,tm_start_date,tm_trading_days,tm_day_minutes,started_at,closed_at,theme_id',
    )
    .eq('id', leagueId)
    .maybeSingle();
  if (leagueErr) return jsonError(500, 'db_error');
  if (!leagueData) return jsonError(404, 'not_found');
  const league = leagueData as LeagueRow;

  // 참가자만 만들 수 있다
  const { data: myMember, error: memberErr } = await sb
    .from('league_members')
    .select('id')
    .eq('league_id', league.id)
    .eq('user_id', uid)
    .maybeSingle();
  if (memberErr) return jsonError(500, 'db_error');
  if (!myMember) return jsonError(403, 'forbidden');

  // 마감된 리그만
  if (!isLeagueClosed(league)) return jsonError(409, 'not_closed');

  const [themeRes, rankingRes, membersRes, tmDaysRes] = await Promise.all([
    sb.from('themes').select('name').eq('id', league.theme_id).maybeSingle(),
    sb.rpc('league_ranking', { p_league_id: league.id }),
    sb.from('league_members').select('id,final_return').eq('league_id', league.id),
    league.league_type === 'time_machine'
      ? sb.from('tm_days').select('bas_dt').eq('league_id', league.id).order('seq', { ascending: true })
      : Promise.resolve({ data: [] as Array<{ bas_dt: string }>, error: null }),
  ]);
  if (rankingRes.error) return jsonError(500, 'ranking_failed');

  const rows = (rankingRes.data ?? []) as RankingRow[];
  if (rows.length === 0) return jsonError(500, 'ranking_failed');

  const themeName = (themeRes.data as { name?: string } | null)?.name ?? '';
  const finalById = new Map<string, number>();
  for (const m of (membersRes.data ?? []) as Array<{ id: string; final_return: number | string | null }>) {
    if (m.final_return != null) finalById.set(m.id, toNum(m.final_return));
  }

  // 리그장·운영자 마감(R10)은 고정한 final_return, 자동 마감(R1·D-054)은 조회 계산값을 쓴다
  const entries = rows.map((r) => {
    const frozen = league.closed_at ? finalById.get(r.member_id) : undefined;
    return {
      memberId: r.member_id,
      nickname: String(r.nickname ?? ''),
      isBot: Boolean(r.is_bot),
      ret: round2(frozen ?? toNum(r.return_pct)),
      origPos: toNum(r.pos),
      pos: 0,
    };
  });
  entries.sort((a, b) => b.ret - a.ret || a.origPos - b.origPos);
  const standings: Standing[] = entries.map((e, i) => ({ ...e, pos: i + 1 }));

  const mine = standings.find((s) => s.memberId === (myMember as { id: string }).id);
  if (!mine) return jsonError(500, 'ranking_failed');

  // 기간: 일반은 시작·종료일, 타임머신은 가상 거래일 첫날~마지막 날
  let periodLine = '';
  if (league.league_type === 'time_machine') {
    const days = ((tmDaysRes.data ?? []) as Array<{ bas_dt: string }>).map((d) => d.bas_dt);
    const first = days[0] ?? league.tm_start_date;
    const last = days[days.length - 1] ?? league.tm_start_date;
    periodLine = `가상 ${fmtDate(first)} – ${fmtDate(last)}`;
  } else {
    periodLine = `${fmtDate(league.start_date)} – ${fmtDate(league.end_date)}`;
  }

  try {
    const fonts = await loadFonts();
    return new ImageResponse(
      <ResultCard
        leagueName={league.name}
        themeName={themeName}
        periodLine={periodLine}
        myPos={mine.pos}
        total={standings.length}
        myReturn={mine.ret}
        top3={standings.slice(0, 3)}
      />,
      {
        width: 1080,
        height: 1920,
        fonts,
        headers: { 'Cache-Control': NO_STORE },
      },
    );
  } catch {
    return jsonError(500, 'image_failed');
  }
}
