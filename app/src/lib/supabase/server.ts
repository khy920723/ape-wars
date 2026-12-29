/**
 * 서버 전용 Supabase 클라이언트(service_role).
 * app/api/* 라우트 핸들러에서만 import 한다. 클라이언트 컴포넌트에서 import하면 빌드/런타임 가드로 막는다.
 * SUPABASE_SERVICE_ROLE_KEY 는 NEXT_PUBLIC_ 접두사를 붙이지 않으며 번들에 노출되지 않는다.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export function isServerSupabaseConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

let serviceClient: SupabaseClient | null = null;

export function getSupabaseServiceClient(): SupabaseClient {
  if (typeof window !== 'undefined') {
    throw new Error('getSupabaseServiceClient is server-only');
  }
  if (!isServerSupabaseConfigured()) {
    throw new Error('Server Supabase is not configured');
  }
  if (!serviceClient) {
    serviceClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL as string,
      process.env.SUPABASE_SERVICE_ROLE_KEY as string,
      {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        db: { schema: 'public' },
      },
    );
  }
  return serviceClient;
}

/**
 * 요청 헤더로 넘어온 사용자(익명 로그인) 액세스 토큰으로 공개 키 클라이언트를 만들어 신원을 확인한다.
 * service_role 은 사용하지 않는다.
 */
export async function getUserIdFromAccessToken(accessToken: string): Promise<string | null> {
  if (!accessToken || typeof window !== 'undefined') return null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return null;
  const client = createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
  const { data, error } = await client.rpc('current_user_id');
  if (error) return null;
  return typeof data === 'string' ? data : null;
}
