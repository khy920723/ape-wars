/**
 * 브라우저(공개 키 anon) Supabase 클라이언트 싱글톤.
 * RLS가 켜진 상태에서 읽기와 DB 함수(RPC)만 사용한다. service_role 키는 여기 들어오지 않는다.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isSupabaseConfigured } from './config';

let browserClient: SupabaseClient | null = null;

export const AUTH_STORAGE_KEY = 'apewars.auth.v1';

export function getSupabaseBrowserClient(): SupabaseClient {
  if (typeof window === 'undefined') {
    throw new Error('getSupabaseBrowserClient must be called in the browser');
  }
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase is not configured');
  }
  if (!browserClient) {
    browserClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL as string,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string,
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
          storageKey: AUTH_STORAGE_KEY,
        },
        db: { schema: 'public' },
      },
    );
  }
  return browserClient;
}
