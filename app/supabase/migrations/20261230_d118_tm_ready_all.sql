-- D-118 타임머신 Ready 기준 변경: 봇 자동 준비 완료 + 사람은 버튼을 누르면 남은 시간·매매 여부와 관계없이 준비.
-- - need = 리그 참가자 전체(사람 + 봇)
-- - ready = is_bot=true 참가자(자동 준비) + 현재 seq의 tm_ready 행이 있는 사람
-- - ready >= need 이면 bot_cards·bot_trades·settle_cards 뒤 다음 가상일을 지금 시작한다(마지막 날이면 자동 마감).
-- 테이블·컬럼·RLS 변경 없음(함수 2개 교체, 재실행 안전).

create or replace function tm_ready(p_league_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := current_user_id();
  v_l leagues;
  v_member league_members;
  v_seq integer;
  v_bas_dt date;
  v_need integer := 0;
  v_ready integer := 0;
  v_all_done boolean := false;
  v_advanced boolean := false;
  v_next_base timestamptz;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;
  select * into v_member from league_members lm
   where lm.league_id = p_league_id and lm.user_id = v_uid;
  if v_member.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.not_in_league';
  end if;

  select * into v_l from leagues l where l.id = p_league_id for update;
  if v_l.id is null then
    raise exception using errcode = 'P0001', message = 'err.db.league_not_found';
  end if;
  if v_l.league_type <> 'time_machine' then
    raise exception using errcode = 'P0001', message = 'err.db.bad_league_type';
  end if;
  if v_l.started_at is null or v_l.closed_at is not null then
    raise exception using errcode = 'P0001', message = 'err.db.card_unavailable';
  end if;

  v_seq := floor(extract(epoch from now() - v_l.started_at) / (v_l.tm_day_minutes * 60))::int + 1;
  if v_seq < 1 or v_seq > v_l.tm_trading_days then
    raise exception using errcode = 'P0001', message = 'err.db.card_unavailable';
  end if;
  select d.bas_dt into v_bas_dt from tm_days d where d.league_id = v_l.id and d.seq = v_seq::smallint;

  insert into tm_ready (league_id, seq, member_id, member_ready_at)
  values (v_l.id, v_seq::smallint, v_member.id, now())
  on conflict (league_id, seq, member_id) do update set member_ready_at = now();

  -- D-118: need = 사람 + 봇 전체, ready = 봇(자동 준비) + 준비 완료 버튼을 누른 사람(tm_ready 행)
  select count(*) into v_need
    from league_members lm
   where lm.league_id = v_l.id;

  select count(*) into v_ready
    from league_members lm
    join users u on u.id = lm.user_id
    left join tm_ready tr on tr.league_id = v_l.id and tr.seq = v_seq::smallint
                        and tr.member_id = lm.id and tr.member_ready_at is not null
   where lm.league_id = v_l.id
     and (u.is_bot or tr.member_id is not null);

  v_all_done := (v_need > 0 and v_ready >= v_need);

  if v_all_done then
    -- 남은 봇 카드·매매와 이 가상일 카드 정산을 마감한다
    begin
      perform bot_cards(v_l.id);
    exception when others then
      if sqlerrm not like 'err.db.%' then raise; end if;
    end;
    begin
      perform bot_trades(v_l.id, v_bas_dt, 'visit');
    exception when others then
      if sqlerrm not like 'err.db.%' then raise; end if;
    end;
    begin
      perform settle_cards(v_l.id, v_bas_dt);
    exception when others then
      if sqlerrm not like 'err.db.%' then raise; end if;
    end;

    if v_seq + 1 > v_l.tm_trading_days then
      update leagues l set closed_at = now(), closed_reason = 'auto' where l.id = v_l.id;
      v_advanced := true;
    else
      -- 다음 가상일이 '지금' 시작하도록 시작 시각을 옮긴다(새 하루는 전체 길이를 그대로 쓴다)
      v_next_base := now() - make_interval(secs => v_seq * v_l.tm_day_minutes * 60);
      update leagues l set started_at = v_next_base where l.id = v_l.id;
      perform advance_tm(v_l.id);
      v_advanced := true;
    end if;
  end if;

  return jsonb_build_object('seq', v_seq, 'need', v_need, 'ready', v_ready,
                            'all_done', v_all_done, 'advanced', v_advanced);
end $$;

create or replace function tm_ready_status(p_league_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_l leagues;
  v_seq integer;
  v_bas_dt date;
  v_need integer := 0;
  v_ready integer := 0;
begin
  select * into v_l from leagues l where l.id = p_league_id;
  if v_l.id is null or v_l.league_type <> 'time_machine' or v_l.started_at is null then
    return jsonb_build_object('active', false);
  end if;
  v_seq := floor(extract(epoch from now() - v_l.started_at) / (v_l.tm_day_minutes * 60))::int + 1;
  select d.bas_dt into v_bas_dt from tm_days d where d.league_id = v_l.id and d.seq = v_seq::smallint;

  -- D-118: need = 사람 + 봇 전체, ready = 봇(자동 준비) + 준비 완료 버튼을 누른 사람(tm_ready 행)
  select count(*) into v_need
    from league_members lm
   where lm.league_id = v_l.id;

  select count(*) into v_ready
    from league_members lm
    join users u on u.id = lm.user_id
    left join tm_ready tr on tr.league_id = v_l.id and tr.seq = v_seq::smallint
                        and tr.member_id = lm.id and tr.member_ready_at is not null
   where lm.league_id = v_l.id
     and (u.is_bot or tr.member_id is not null);

  return jsonb_build_object(
    'active', (v_l.closed_at is null and v_seq between 1 and v_l.tm_trading_days),
    'seq', v_seq,
    'baseDate', v_bas_dt,
    'need', v_need,
    'ready', v_ready,
    'allDone', (v_need > 0 and v_ready >= v_need),
    'startedAt', v_l.started_at
  );
end $$;

revoke all on function tm_ready(uuid) from public, anon;
grant execute on function tm_ready(uuid) to authenticated;
revoke all on function tm_ready_status(uuid) from public, anon;
grant execute on function tm_ready_status(uuid) to authenticated;
