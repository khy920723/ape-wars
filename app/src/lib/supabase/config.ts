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
