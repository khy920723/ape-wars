-- ============================================================================
-- D-107 (2026-12-30): 프로필 캐릭터 6종 저장
-- - users(프로필 테이블)에 avatar_key 컬럼 추가: 기본 'bull', 6종만 허용
--     bull(황소 개미) · bear(하락장 곰) · cat(고양이) · dog(시바견) · rabbit(토끼) · frog(개구리)
-- - set_my_avatar(p_avatar_key text) returns users
--     auth.uid() → current_user_id() 본인 행만 갱신. authenticated 실행 허용.
-- ============================================================================

alter table users
  add column if not exists avatar_key text not null default 'bull';

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'users_avatar_key_check'
       and conrelid = 'users'::regclass
  ) then
    alter table users
      add constraint users_avatar_key_check
      check (avatar_key in ('bull', 'bear', 'cat', 'dog', 'rabbit', 'frog'));
  end if;
end $$;

create or replace function set_my_avatar(p_avatar_key text)
returns users
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_user_id();
  v_key text := btrim(coalesce(p_avatar_key, ''));
  v_user users;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_authenticated';
  end if;
  if v_key not in ('bull', 'bear', 'cat', 'dog', 'rabbit', 'frog') then
    raise exception using errcode = 'P0001', message = 'err.db.bad_avatar';
  end if;
  update users u
     set avatar_key = v_key
   where u.id = v_uid
  returning * into v_user;
  if v_user.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.no_profile';
  end if;
  return v_user;
end $$;

revoke all on function set_my_avatar(text) from public, anon;
grant execute on function set_my_avatar(text) to authenticated, service_role;
