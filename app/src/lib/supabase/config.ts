/**
 * D-096: 단일 데이터 계층 분기.
 * NEXT_PUBLIC_SUPABASE_URL·NEXT_PUBLIC_SUPABASE_ANON_KEY가 모두 있으면 실제 Supabase,
 * 비어 있으면 하드코딩 폴백(예시 데이터)으로 자동 전환한다.
 * 공개(NEXT_PUBLIC_) 값만 검사한다 — 비밀 키는 절대 여기서 읽지 않는다.
 */
export function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return Boolean(url && anonKey && String(url).startsWith('http'));
}

/**
 * 프로젝트 URL만 남긴다. 대시보드의 REST/RESTful 엔드포인트(.../rest/v1/)나
 * 끝 슬래시가 붙어 들어와도 supabase-js가 /rest/v1/rest/v1/... 로 요청하지 않게 한다.
 * (PGRST125 "Invalid path specified in request URL" 방지)
 */
export function normalizeSupabaseUrl(raw: string): string {
  const trimmed = raw.trim();
  try {
    const u = new URL(trimmed);
    let path = u.pathname.replace(/\/+$/, '');
    for (;;) {
      const next = path.replace(/\/(rest|auth|storage|realtime|functions)\/v1$/i, '');
      if (next === path) break;
      path = next.replace(/\/+$/, '');
    }
    return `${u.origin}${path}`;
  } catch {
    return trimmed.replace(/\/+$/, '');
  }
}

export function getSupabaseUrl(): string | null {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!raw) return null;
  const normalized = normalizeSupabaseUrl(raw);
  return normalized || null;
}

export function getSupabaseAnonKey(): string | null {
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return key && key.trim() ? key.trim() : null;
}
