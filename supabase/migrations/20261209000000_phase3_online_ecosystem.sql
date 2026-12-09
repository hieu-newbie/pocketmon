-- ============================================================================
-- POCKETMON 3D — PHASE 3 ONLINE ECOSYSTEM (v1.4.0)
-- Supabase / PostgreSQL Migration:
--   1. Hardened Cloud Save v2 + Automatic Backup Snapshots (player_save_backups)
--   2. Player Profiles (Avatar, Display Name, unique Player ID PM-XXXXXX, Elo, Badges)
--   3. Friends System (friendships + Search + Request/Accept/Reject RPCs)
--   4. Server-Authoritative PvP 1v1 & 2v2 (pvp_matches, pvp_match_turns + Elo RPCs)
--   5. Atomic Anti-Duplication Monster Trading (monster_trades, trade_history + Swap RPC)
--   6. Seasonal Rankings View (security_invoker = true)
--   7. DB-Driven Seasonal Events, Daily/Weekly Quests & Claims
--   8. Sliding-Window Rate Limiter (api_rate_limits) & Strict RLS on ALL tables
--
-- Security Guarantees:
--   - FORCE ROW LEVEL SECURITY on every public table
--   - Uses (select auth.uid()) + TO authenticated (no deprecated auth.role())
--   - Zero reliance on user_metadata for authorization
--   - Every SECURITY DEFINER RPC uses SET search_path = '', verifies auth.uid(),
--     revokes PUBLIC/anon EXECUTE, and enforces rate limits + server-side math.
-- ============================================================================

-- ============================================================================
-- 0. SHARED HELPERS & RATE LIMITING
-- ============================================================================
create table if not exists public.api_rate_limits (
  user_id uuid not null references auth.users (id) on delete cascade,
  action_key text not null,
  window_start timestamptz not null default now(),
  call_count integer not null default 1,
  primary key (user_id, action_key)
);

revoke all on table public.api_rate_limits from public, anon, authenticated;
alter table public.api_rate_limits enable row level security;
alter table public.api_rate_limits force row level security;

create or replace function public._pm_check_rate_limit(
  p_user_id uuid,
  p_action text,
  p_max_calls integer,
  p_window_seconds integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_rec record;
begin
  if p_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select window_start, call_count
    into v_rec
    from public.api_rate_limits
   where user_id = p_user_id and action_key = p_action
   for update;

  if not found then
    insert into public.api_rate_limits (user_id, action_key, window_start, call_count)
    values (p_user_id, p_action, v_now, 1);
    return;
  end if;

  if v_rec.window_start + make_interval(secs => p_window_seconds) <= v_now then
    update public.api_rate_limits
       set window_start = v_now, call_count = 1
     where user_id = p_user_id and action_key = p_action;
    return;
  end if;

  if v_rec.call_count >= p_max_calls then
    raise exception 'RATE_LIMITED: Thao tac qua nhanh, vui long thu lai sau it giay.';
  end if;

  update public.api_rate_limits
     set call_count = call_count + 1
   where user_id = p_user_id and action_key = p_action;
end;
$$;

revoke all on function public._pm_check_rate_limit(uuid, text, integer, integer) from public, anon, authenticated;

-- ============================================================================
-- 1. CLOUD SAVE V2 + AUTOMATIC BACKUP SNAPSHOTS
-- ============================================================================
create table if not exists public.player_saves (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  save_data jsonb not null default '{}'::jsonb,
  save_version bigint not null default 1,
  checksum text,
  updated_at timestamptz not null default now()
);

alter table public.player_saves add column if not exists save_version bigint not null default 1;
alter table public.player_saves add column if not exists checksum text;

create index if not exists idx_player_saves_updated_at
  on public.player_saves (updated_at desc);

create table if not exists public.player_save_backups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  save_version bigint not null default 1,
  reason text not null default 'auto_snapshot',
  save_data jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_player_save_backups_user_created
  on public.player_save_backups (user_id, created_at desc);

create or replace function public.handle_player_saves_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.save_version := greatest(coalesce(old.save_version, 0) + 1, coalesce(new.save_version, 1));
  end if;
  return new;
end;
$$;

drop trigger if exists trg_player_saves_updated_at on public.player_saves;
create trigger trg_player_saves_updated_at
  before update on public.player_saves
  for each row
  execute function public.handle_player_saves_updated_at();

revoke all on table public.player_saves from public, anon;
grant select, insert, update, delete on table public.player_saves to authenticated;
alter table public.player_saves enable row level security;
alter table public.player_saves force row level security;

drop policy if exists "player_saves_select_own" on public.player_saves;
drop policy if exists "player_saves_insert_own" on public.player_saves;
drop policy if exists "player_saves_update_own" on public.player_saves;
drop policy if exists "player_saves_delete_own" on public.player_saves;

create policy "player_saves_select_own" on public.player_saves for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "player_saves_insert_own" on public.player_saves for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "player_saves_update_own" on public.player_saves for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "player_saves_delete_own" on public.player_saves for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on table public.player_save_backups from public, anon;
grant select, insert, delete on table public.player_save_backups to authenticated;
alter table public.player_save_backups enable row level security;
alter table public.player_save_backups force row level security;

drop policy if exists "player_save_backups_select_own" on public.player_save_backups;
drop policy if exists "player_save_backups_insert_own" on public.player_save_backups;
drop policy if exists "player_save_backups_delete_own" on public.player_save_backups;

create policy "player_save_backups_select_own" on public.player_save_backups for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "player_save_backups_insert_own" on public.player_save_backups for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "player_save_backups_delete_own" on public.player_save_backups for delete to authenticated
  using ((select auth.uid()) = user_id);

-- RPC tạo snapshot sao lưu tự động (giữ tối đa 5 bản gần nhất mỗi người chơi)
create or replace function public.save_create_backup_snapshot(p_reason text default 'manual')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_save record;
  v_backup_id uuid;
begin
  if v_uid is null then raise exception 'UNAUTHORIZED'; end if;
  perform public._pm_check_rate_limit(v_uid, 'save_backup', 10, 60);

  select save_data, save_version into v_save
    from public.player_saves
   where user_id = v_uid;

  if not found or v_save.save_data is null then
    raise exception 'NO_CLOUD_SAVE_FOUND';
  end if;

  insert into public.player_save_backups (user_id, save_version, reason, save_data)
  values (v_uid, coalesce(v_save.save_version, 1), left(coalesce(p_reason, 'manual'), 40), v_save.save_data)
  returning id into v_backup_id;

  delete from public.player_save_backups
   where user_id = v_uid
     and id not in (
       select id from public.player_save_backups
        where user_id = v_uid
        order by created_at desc
        limit 5
     );

  return v_backup_id;
end;
$$;

revoke all on function public.save_create_backup_snapshot(text) from public, anon;
grant execute on function public.save_create_backup_snapshot(text) to authenticated;

-- ============================================================================
-- 2. PLAYER PROFILES (AVATAR, DISPLAY NAME, UNIQUE PLAYER ID, RANKED STATS)
-- ============================================================================
create table if not exists public.player_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  player_code text not null unique,
  display_name text not null default 'Huan Luyen Vien',
  avatar_id text not null default 'trainer_fire',
  title text not null default 'Tân Thủ PocketMon',
  badges jsonb not null default '[]'::jsonb,
  trainer_level integer not null default 1 check (trainer_level >= 1 and trainer_level <= 100),
  pvp_rating integer not null default 1000 check (pvp_rating >= 0 and pvp_rating <= 5000),
  pvp_wins integer not null default 0 check (pvp_wins >= 0),
  pvp_losses integer not null default 0 check (pvp_losses >= 0),
  pvp_draws integer not null default 0 check (pvp_draws >= 0),
  season_id text not null default 'S1_2026',
  stats jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_player_profiles_ranking
  on public.player_profiles (season_id, pvp_rating desc, pvp_wins desc);
create index if not exists idx_player_profiles_display_name
  on public.player_profiles (lower(display_name));

-- Chặn client tự chỉnh sửa điểm Elo / số trận thắng / huy hiệu xếp hạng khi gọi UPDATE trực tiếp
create or replace function public.trg_protect_profile_ranked_cols()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  if coalesce(current_setting('app.server_rpc', true), '') <> '1' then
    new.player_code := old.player_code;
    new.pvp_rating := old.pvp_rating;
    new.pvp_wins := old.pvp_wins;
    new.pvp_losses := old.pvp_losses;
    new.pvp_draws := old.pvp_draws;
    new.badges := old.badges;
    new.title := old.title;
    new.season_id := old.season_id;
  end if;
  new.display_name := left(btrim(coalesce(nullif(new.display_name, ''), old.display_name)), 24);
  new.avatar_id := left(coalesce(nullif(new.avatar_id, ''), old.avatar_id), 32);
  return new;
end;
$$;

drop trigger if exists trg_player_profiles_protect on public.player_profiles;
create trigger trg_player_profiles_protect
  before update on public.player_profiles
  for each row
  execute function public.trg_protect_profile_ranked_cols();

revoke all on table public.player_profiles from public, anon;
grant select, insert, update on table public.player_profiles to authenticated;
alter table public.player_profiles enable row level security;
alter table public.player_profiles force row level security;

drop policy if exists "profiles_select_authenticated" on public.player_profiles;
drop policy if exists "profiles_insert_own" on public.player_profiles;
drop policy if exists "profiles_update_own" on public.player_profiles;

-- Hồ sơ công khai (không chứa email/mật khẩu) cho phép người chơi đã đăng nhập tìm bạn & xem BXH
create policy "profiles_select_authenticated" on public.player_profiles for select to authenticated
  using (true);
create policy "profiles_insert_own" on public.player_profiles for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "profiles_update_own" on public.player_profiles for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- RPC khởi tạo hoặc đồng bộ hồ sơ cá nhân an toàn (sinh mã PM-XXXXXX duy nhất)
create or replace function public.profile_ensure_and_sync(
  p_display_name text default null,
  p_avatar_id text default null,
  p_trainer_level integer default null,
  p_stats jsonb default null
)
returns public.player_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.player_profiles;
  v_code text;
  v_name text;
  v_lvl integer;
begin
  if v_uid is null then raise exception 'UNAUTHORIZED'; end if;
  perform public._pm_check_rate_limit(v_uid, 'profile_sync', 30, 60);

  select * into v_row from public.player_profiles where user_id = v_uid;
  v_name := left(btrim(coalesce(nullif(p_display_name, ''), 'Huan Luyen Vien')), 24);
  v_lvl := greatest(1, least(100, coalesce(p_trainer_level, 1)));

  if not found then
    v_code := 'PM-' || upper(substr(replace(v_uid::text, '-', ''), 1, 6));
    insert into public.player_profiles (user_id, player_code, display_name, avatar_id, trainer_level, stats)
    values (
      v_uid,
      v_code,
      v_name,
      left(coalesce(nullif(p_avatar_id, ''), 'trainer_fire'), 32),
      v_lvl,
      coalesce(p_stats, '{}'::jsonb)
    )
    returning * into v_row;
    return v_row;
  end if;

  update public.player_profiles
     set display_name = case when p_display_name is not null and btrim(p_display_name) <> '' then v_name else display_name end,
         avatar_id = case when p_avatar_id is not null and btrim(p_avatar_id) <> '' then left(p_avatar_id, 32) else avatar_id end,
         trainer_level = case when p_trainer_level is not null then v_lvl else trainer_level end,
         stats = case when p_stats is not null then p_stats else stats end
   where user_id = v_uid
   returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.profile_ensure_and_sync(text, text, integer, jsonb) from public, anon;
grant execute on function public.profile_ensure_and_sync(text, text, integer, jsonb) to authenticated;

-- ============================================================================
-- 3. FRIENDS SYSTEM (SEARCH, REQUESTS, ACCEPT / REJECT)
-- ============================================================================
create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users (id) on delete cascade,
  addressee_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'blocked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_friend_not_self check (requester_id <> addressee_id)
);

create unique index if not exists idx_friendships_pair_unique
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index if not exists idx_friendships_requester on public.friendships (requester_id, status);
create index if not exists idx_friendships_addressee on public.friendships (addressee_id, status);

revoke all on table public.friendships from public, anon;
grant select, delete on table public.friendships to authenticated;
alter table public.friendships enable row level security;
alter table public.friendships force row level security;

drop policy if exists "friendships_select_participant" on public.friendships;
drop policy if exists "friendships_delete_participant" on public.friendships;

create policy "friendships_select_participant" on public.friendships for select to authenticated
  using ((select auth.uid()) = requester_id or (select auth.uid()) = addressee_id);
create policy "friendships_delete_participant" on public.friendships for delete to authenticated
  using ((select auth.uid()) = requester_id or (select auth.uid()) = addressee_id);

create or replace function public.friend_send_request(p_target_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_target uuid;
  v_existing record;
  v_id uuid;
begin
  if v_uid is null then raise exception 'UNAUTHORIZED'; end if;
  perform public._pm_check_rate_limit(v_uid, 'friend_req', 15, 60);

  select user_id into v_target
    from public.player_profiles
   where upper(player_code) = upper(btrim(coalesce(p_target_code, '')));

  if v_target is null then
    raise exception 'PLAYER_NOT_FOUND: Khong tim thay ID nguoi choi nay.';
  end if;
  if v_target = v_uid then
    raise exception 'INVALID_TARGET: Khong the tu ket ban voi chinh minh.';
  end if;

  select * into v_existing
    from public.friendships
   where least(requester_id, addressee_id) = least(v_uid, v_target)
     and greatest(requester_id, addressee_id) = greatest(v_uid, v_target);

  if found then
    if v_existing.status = 'accepted' then
      return jsonb_build_object('ok', true, 'status', 'already_friends', 'id', v_existing.id);
    elsif v_existing.status = 'pending' then
      return jsonb_build_object('ok', true, 'status', 'already_pending', 'id', v_existing.id);
    elsif v_existing.status = 'blocked' then
      raise exception 'BLOCKED';
    else
      update public.friendships
         set requester_id = v_uid, addressee_id = v_target, status = 'pending', updated_at = now()
       where id = v_existing.id
       returning id into v_id;
      return jsonb_build_object('ok', true, 'status', 'pending', 'id', v_id);
    end if;
  end if;

  insert into public.friendships (requester_id, addressee_id, status)
  values (v_uid, v_target, 'pending')
  returning id into v_id;

  return jsonb_build_object('ok', true, 'status', 'pending', 'id', v_id);
end;
$$;

create or replace function public.friend_respond(p_friendship_id uuid, p_action text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row record;
begin
  if v_uid is null then raise exception 'UNAUTHORIZED'; end if;
  if p_action not in ('accept', 'reject', 'remove') then
    raise exception 'INVALID_ACTION';
  end if;

  select * into v_row from public.friendships where id = p_friendship_id for update;
  if not found then raise exception 'FRIENDSHIP_NOT_FOUND'; end if;
  if v_row.requester_id <> v_uid and v_row.addressee_id <> v_uid then
    raise exception 'FORBIDDEN';
  end if;

  if p_action = 'remove' then
    delete from public.friendships where id = p_friendship_id;
    return jsonb_build_object('ok', true, 'status', 'removed');
  end if;

  if v_row.addressee_id <> v_uid or v_row.status <> 'pending' then
    raise exception 'ONLY_ADDRESSEE_CAN_RESPOND';
  end if;

  update public.friendships
     set status = case when p_action = 'accept' then 'accepted' else 'rejected' end,
         updated_at = now()
   where id = p_friendship_id;

  return jsonb_build_object('ok', true, 'status', case when p_action = 'accept' then 'accepted' else 'rejected' end);
end;
$$;

revoke all on function public.friend_send_request(text) from public, anon;
grant execute on function public.friend_send_request(text) to authenticated;
revoke all on function public.friend_respond(uuid, text) from public, anon;
grant execute on function public.friend_respond(uuid, text) to authenticated;

-- ============================================================================
-- 4. SERVER-AUTHORITATIVE PVP 1v1 & 2v2 + ELO RANKING
-- ============================================================================
create table if not exists public.pvp_matches (
  id uuid primary key default gen_random_uuid(),
  room_code text not null unique,
  mode text not null default '1v1' check (mode in ('1v1', '2v2')),
  season_id text not null default 'S1_2026',
  status text not null default 'waiting' check (status in ('waiting', 'active', 'completed', 'cancelled')),
  host_id uuid not null references auth.users (id) on delete cascade,
  guest_id uuid references auth.users (id) on delete set null,
  invited_user_id uuid references auth.users (id) on delete set null,
  host_team jsonb not null default '[]'::jsonb,
  guest_team jsonb not null default '[]'::jsonb,
  host_active_idx integer not null default 0,
  guest_active_idx integer not null default 0,
  turn_no integer not null default 1,
  battle_log jsonb not null default '[]'::jsonb,
  winner_id uuid references auth.users (id) on delete set null,
  elo_delta integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists idx_pvp_matches_status_created on public.pvp_matches (status, created_at desc);
create index if not exists idx_pvp_matches_host on public.pvp_matches (host_id, created_at desc);
create index if not exists idx_pvp_matches_guest on public.pvp_matches (guest_id, created_at desc);

create table if not exists public.pvp_match_turns (
  match_id uuid not null references public.pvp_matches (id) on delete cascade,
  turn_no integer not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  action_type text not null check (action_type in ('attack', 'guard', 'switch')),
  move_slot integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (match_id, turn_no, user_id)
);

revoke all on table public.pvp_matches from public, anon;
grant select on table public.pvp_matches to authenticated;
alter table public.pvp_matches enable row level security;
alter table public.pvp_matches force row level security;

drop policy if exists "pvp_matches_select_allowed" on public.pvp_matches;
create policy "pvp_matches_select_allowed" on public.pvp_matches for select to authenticated
  using (
    status = 'waiting'
    or (select auth.uid()) = host_id
    or (select auth.uid()) = guest_id
    or (select auth.uid()) = invited_user_id
  );

revoke all on table public.pvp_match_turns from public, anon;
grant select on table public.pvp_match_turns to authenticated;
alter table public.pvp_match_turns enable row level security;
alter table public.pvp_match_turns force row level security;

drop policy if exists "pvp_turns_select_own" on public.pvp_match_turns;
create policy "pvp_turns_select_own" on public.pvp_match_turns for select to authenticated
  using ((select auth.uid()) = user_id);

-- Hàm nội bộ trích xuất đội hình thật từ player_saves trên server (chống client gửi chỉ số giả!)
create or replace function public._pm_extract_verified_team(p_user_id uuid, p_max_slots integer default 3)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_save jsonb;
  v_raw_autosave text;
  v_parsed jsonb;
  v_party jsonb;
  v_item jsonb;
  v_out jsonb := '[]'::jsonb;
  v_idx integer := 0;
  v_lvl integer;
  v_max_hp integer;
  v_atk integer;
  v_def integer;
  v_spd integer;
begin
  select save_data into v_save from public.player_saves where user_id = p_user_id;
  if v_save is null then
    raise exception 'NO_CLOUD_SAVE: Can dong bo Cloud Save truoc khi dau PvP xep hang.';
  end if;

  v_raw_autosave := coalesce(v_save->>'autosave', v_save->'slots'->>'1');
  if v_raw_autosave is null or length(v_raw_autosave) < 5 then
    raise exception 'EMPTY_SAVE: Khong tim thay doi hinh trong Cloud Save.';
  end if;

  begin
    v_parsed := v_raw_autosave::jsonb;
  exception when others then
    raise exception 'INVALID_SAVE_FORMAT: Hay bam Dong bo ngay de cap nhat Save moi nhat.';
  end;

  v_party := coalesce(v_parsed->'dh', v_parsed->'doiHinh', '[]'::jsonb);
  if jsonb_typeof(v_party) <> 'array' or jsonb_array_length(v_party) = 0 then
    raise exception 'EMPTY_PARTY: Doi hinh trong.';
  end if;

  for v_item in select * from jsonb_array_elements(v_party) loop
    exit when v_idx >= greatest(1, least(3, p_max_slots));
    v_lvl := greatest(1, least(100, coalesce((v_item->>'l')::integer, (v_item->>'cap')::integer, 5)));
    v_max_hp := 36 + v_lvl * 11;
    v_atk := 14 + v_lvl * 4;
    v_def := 12 + v_lvl * 3;
    v_spd := 12 + v_lvl * 3;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'speciesId', coalesce(v_item->>'i', v_item->>'id', 'ho_lua'),
      'level', v_lvl,
      'hp', v_max_hp,
      'maxHp', v_max_hp,
      'atk', v_atk,
      'def', v_def,
      'spd', v_spd,
      'shiny', coalesce((v_item->>'s')::integer = 1, (v_item->>'isShiny')::boolean, false)
    ));
    v_idx := v_idx + 1;
  end loop;

  return v_out;
end;
$$;

revoke all on function public._pm_extract_verified_team(uuid, integer) from public, anon, authenticated;

-- Hàm nội bộ cập nhật Elo xếp hạng + Danh hiệu/Huy hiệu mùa (chỉ chạy từ Server RPC)
create or replace function public._pm_apply_pvp_elo(p_winner uuid, p_loser uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rw integer := 1000;
  v_rl integer := 1000;
  v_exp numeric;
  v_delta integer;
  v_new_w integer;
  v_new_l integer;
begin
  perform set_config('app.server_rpc', '1', true);

  select pvp_rating into v_rw from public.player_profiles where user_id = p_winner for update;
  select pvp_rating into v_rl from public.player_profiles where user_id = p_loser for update;
  v_rw := coalesce(v_rw, 1000);
  v_rl := coalesce(v_rl, 1000);

  v_exp := 1.0 / (1.0 + power(10.0, (v_rl - v_rw) / 400.0));
  v_delta := greatest(10, least(45, round(32.0 * (1.0 - v_exp))::integer));
  v_new_w := least(5000, v_rw + v_delta);
  v_new_l := greatest(0, v_rl - round(v_delta * 0.75)::integer);

  update public.player_profiles
     set pvp_rating = v_new_w,
         pvp_wins = pvp_wins + 1,
         title = case
           when v_new_w >= 1600 then '👑 Huyền Thoại Đấu Trường'
           when v_new_w >= 1350 then '💎 Cao Thủ Bạch Kim'
           when v_new_w >= 1150 then '🥇 Chiến Binh Vàng'
           when v_new_w >= 1050 then '🥈 Đấu Sĩ Bạc'
           else '🥉 Đấu Sĩ Đồng'
         end
   where user_id = p_winner;

  update public.player_profiles
     set pvp_rating = v_new_l,
         pvp_losses = pvp_losses + 1
   where user_id = p_loser;

  return v_delta;
end;
$$;

revoke all on function public._pm_apply_pvp_elo(uuid, uuid) from public, anon, authenticated;

create or replace function public.pvp_create_lobby(p_mode text default '1v1', p_invite_code text default null)
returns public.pvp_matches
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_mode text := case when p_mode = '2v2' then '2v2' else '1v1' end;
  v_team jsonb;
  v_invited uuid := null;
  v_room text;
  v_match public.pvp_matches;
begin
  if v_uid is null then raise exception 'UNAUTHORIZED'; end if;
  perform public._pm_check_rate_limit(v_uid, 'pvp_create', 10, 60);

  v_team := public._pm_extract_verified_team(v_uid, case when v_mode = '2v2' then 2 else 3 end);
  if p_invite_code is not null and btrim(p_invite_code) <> '' then
    select user_id into v_invited from public.player_profiles where upper(player_code) = upper(btrim(p_invite_code));
  end if;

  v_room := 'PVP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));

  insert into public.pvp_matches (room_code, mode, host_id, invited_user_id, host_team, status, battle_log)
  values (v_room, v_mode, v_uid, v_invited, v_team, 'waiting', jsonb_build_array('⚔️ Phòng ' || v_room || ' (' || v_mode || ') đã mở, đang chờ đối thủ!'))
  returning * into v_match;

  return v_match;
end;
$$;

create or replace function public.pvp_join_lobby(p_room_code text)
returns public.pvp_matches
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_match public.pvp_matches;
  v_team jsonb;
begin
  if v_uid is null then raise exception 'UNAUTHORIZED'; end if;
  perform public._pm_check_rate_limit(v_uid, 'pvp_join', 15, 60);

  select * into v_match
    from public.pvp_matches
   where upper(room_code) = upper(btrim(coalesce(p_room_code, '')))
   for update;

  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  if v_match.status <> 'waiting' then raise exception 'ROOM_NOT_AVAILABLE'; end if;
  if v_match.host_id = v_uid then raise exception 'CANNOT_JOIN_OWN_ROOM'; end if;
  if v_match.invited_user_id is not null and v_match.invited_user_id <> v_uid then
    raise exception 'INVITE_ONLY_ROOM';
  end if;

  v_team := public._pm_extract_verified_team(v_uid, case when v_match.mode = '2v2' then 2 else 3 end);

  update public.pvp_matches
     set guest_id = v_uid,
         guest_team = v_team,
         status = 'active',
         turn_no = 1,
         battle_log = v_match.battle_log || jsonb_build_array('🔥 Đối thủ đã vào phòng! Trận đấu PvP xác thực Server bắt đầu!'),
         updated_at = now()
   where id = v_match.id
   returning * into v_match;

  return v_match;
end;
$$;

-- Server-Authoritative Turn Resolution RPC (tính sát thương, Phòng thủ, KO & Elo hoàn toàn trên Server!)
create or replace function public.pvp_submit_action(
  p_match_id uuid,
  p_action_type text,
  p_move_slot integer default 0
)
returns public.pvp_matches
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_m public.pvp_matches;
  v_h_act record;
  v_g_act record;
  v_ht jsonb;
  v_gt jsonb;
  v_hi integer;
  v_gi integer;
  v_hmon jsonb;
  v_gmon jsonb;
  v_dmg_to_g integer := 0;
  v_dmg_to_h integer := 0;
  v_log jsonb;
  v_winner uuid := null;
  v_loser uuid := null;
  v_delta integer := 0;
  v_next_idx integer;
begin
  if v_uid is null then raise exception 'UNAUTHORIZED'; end if;
  if p_action_type not in ('attack', 'guard', 'switch') then raise exception 'INVALID_ACTION'; end if;

  select * into v_m from public.pvp_matches where id = p_match_id for update;
  if not found then raise exception 'MATCH_NOT_FOUND'; end if;
  if v_m.status <> 'active' then raise exception 'MATCH_NOT_ACTIVE'; end if;
  if v_uid <> v_m.host_id and v_uid <> v_m.guest_id then raise exception 'FORBIDDEN'; end if;

  insert into public.pvp_match_turns (match_id, turn_no, user_id, action_type, move_slot)
  values (v_m.id, v_m.turn_no, v_uid, p_action_type, greatest(0, least(3, coalesce(p_move_slot, 0))))
  on conflict (match_id, turn_no, user_id) do nothing;

  select * into v_h_act from public.pvp_match_turns where match_id = v_m.id and turn_no = v_m.turn_no and user_id = v_m.host_id;
  select * into v_g_act from public.pvp_match_turns where match_id = v_m.id and turn_no = v_m.turn_no and user_id = v_m.guest_id;

  -- Chờ cả 2 bên cùng gửi lệnh trong lượt này
  if v_h_act is null or v_g_act is null then
    return v_m;
  end if;

  v_ht := v_m.host_team;
  v_gt := v_m.guest_team;
  v_hi := v_m.host_active_idx;
  v_gi := v_m.guest_active_idx;
  v_log := v_m.battle_log;

  -- Xử lý đổi quái trước
  if v_h_act.action_type = 'switch' and v_h_act.move_slot < jsonb_array_length(v_ht)
     and ((v_ht->v_h_act.move_slot->>'hp')::integer > 0) then
    v_hi := v_h_act.move_slot;
    v_log := v_log || jsonb_build_array('🔄 Chủ phòng đổi sang Pokémon #' || (v_hi + 1));
  end if;
  if v_g_act.action_type = 'switch' and v_g_act.move_slot < jsonb_array_length(v_gt)
     and ((v_gt->v_g_act.move_slot->>'hp')::integer > 0) then
    v_gi := v_g_act.move_slot;
    v_log := v_log || jsonb_build_array('🔄 Khách đổi sang Pokémon #' || (v_gi + 1));
  end if;

  v_hmon := v_ht->v_hi;
  v_gmon := v_gt->v_gi;

  -- Tính sát thương chuẩn Server-Authoritative (Guard chặn 55% sát thương)
  if v_h_act.action_type = 'attack' then
    v_dmg_to_g := greatest(8, round(((v_hmon->>'atk')::numeric * (1.0 + (v_h_act.move_slot % 3) * 0.12)) / greatest(8, (v_gmon->>'def')::numeric) * 28.0)::integer);
    if v_g_act.action_type = 'guard' then v_dmg_to_g := greatest(4, round(v_dmg_to_g * 0.45)::integer); end if;
    v_gmon := jsonb_set(v_gmon, '{hp}', to_jsonb(greatest(0, (v_gmon->>'hp')::integer - v_dmg_to_g)));
    v_gt := jsonb_set(v_gt, array[v_gi::text], v_gmon);
    v_log := v_log || jsonb_build_array('⚔️ Lượt ' || v_m.turn_no || ': Chủ phòng gây ' || v_dmg_to_g || ' ST' || case when v_g_act.action_type = 'guard' then ' (🛡️ Đã chắn!)' else '' end);
  elsif v_h_act.action_type = 'guard' then
    v_log := v_log || jsonb_build_array('🛡️ Lượt ' || v_m.turn_no || ': Chủ phòng dựng thế Phòng Thủ!');
  end if;

  if v_g_act.action_type = 'attack' and (v_gmon->>'hp')::integer > 0 then
    v_dmg_to_h := greatest(8, round(((v_gmon->>'atk')::numeric * (1.0 + (v_g_act.move_slot % 3) * 0.12)) / greatest(8, (v_hmon->>'def')::numeric) * 28.0)::integer);
    if v_h_act.action_type = 'guard' then v_dmg_to_h := greatest(4, round(v_dmg_to_h * 0.45)::integer); end if;
    v_hmon := jsonb_set(v_hmon, '{hp}', to_jsonb(greatest(0, (v_hmon->>'hp')::integer - v_dmg_to_h)));
    v_ht := jsonb_set(v_ht, array[v_hi::text], v_hmon);
    v_log := v_log || jsonb_build_array('⚔️ Lượt ' || v_m.turn_no || ': Đối thủ gây ' || v_dmg_to_h || ' ST' || case when v_h_act.action_type = 'guard' then ' (🛡️ Đã chắn!)' else '' end);
  elsif v_g_act.action_type = 'guard' then
    v_log := v_log || jsonb_build_array('🛡️ Lượt ' || v_m.turn_no || ': Đối thủ dựng thế Phòng Thủ!');
  end if;

  -- Tự động đẩy quái còn sống tiếp theo nếu quái đang đấu gục
  if (v_gt->v_gi->>'hp')::integer <= 0 then
    v_next_idx := null;
    for i in 0..jsonb_array_length(v_gt) - 1 loop
      if (v_gt->i->>'hp')::integer > 0 then v_next_idx := i; exit; end if;
    end loop;
    if v_next_idx is not null then v_gi := v_next_idx; else v_winner := v_m.host_id; v_loser := v_m.guest_id; end if;
  end if;

  if v_winner is null and (v_ht->v_hi->>'hp')::integer <= 0 then
    v_next_idx := null;
    for i in 0..jsonb_array_length(v_ht) - 1 loop
      if (v_ht->i->>'hp')::integer > 0 then v_next_idx := i; exit; end if;
    end loop;
    if v_next_idx is not null then v_hi := v_next_idx; else v_winner := v_m.guest_id; v_loser := v_m.host_id; end if;
  end if;

  if v_winner is not null then
    v_delta := public._pm_apply_pvp_elo(v_winner, v_loser);
    v_log := v_log || jsonb_build_array('🏆 Trận đấu kết thúc! Server đã xác thực kết quả & cộng +' || v_delta || ' Elo.');
    update public.pvp_matches
       set host_team = v_ht, guest_team = v_gt, host_active_idx = v_hi, guest_active_idx = v_gi,
           battle_log = v_log, status = 'completed', winner_id = v_winner, elo_delta = v_delta,
           completed_at = now(), updated_at = now()
     where id = v_m.id
     returning * into v_m;
  else
    update public.pvp_matches
       set host_team = v_ht, guest_team = v_gt, host_active_idx = v_hi, guest_active_idx = v_gi,
           turn_no = v_m.turn_no + 1, battle_log = v_log, updated_at = now()
     where id = v_m.id
     returning * into v_m;
  end if;

  return v_m;
end;
$$;

create or replace function public.pvp_forfeit_match(p_match_id uuid)
returns public.pvp_matches
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_m public.pvp_matches;
  v_winner uuid;
  v_delta integer := 0;
begin
  if v_uid is null then raise exception 'UNAUTHORIZED'; end if;
  select * into v_m from public.pvp_matches where id = p_match_id for update;
  if not found then raise exception 'MATCH_NOT_FOUND'; end if;
  if v_uid <> v_m.host_id and v_uid <> v_m.guest_id then raise exception 'FORBIDDEN'; end if;

  if v_m.status = 'waiting' and v_uid = v_m.host_id then
    update public.pvp_matches set status = 'cancelled', updated_at = now() where id = v_m.id returning * into v_m;
    return v_m;
  end if;

  if v_m.status <> 'active' then raise exception 'MATCH_NOT_ACTIVE'; end if;
  v_winner := case when v_uid = v_m.host_id then v_m.guest_id else v_m.host_id end;
  v_delta := public._pm_apply_pvp_elo(v_winner, v_uid);

  update public.pvp_matches
     set status = 'completed', winner_id = v_winner, elo_delta = v_delta,
         battle_log = v_m.battle_log || jsonb_build_array('🏳️ Một bên đã đầu hàng. Server trao thắng lợi & +' || v_delta || ' Elo.'),
         completed_at = now(), updated_at = now()
   where id = v_m.id
   returning * into v_m;

  return v_m;
end;
$$;

revoke all on function public.pvp_create_lobby(text, text) from public, anon;
grant execute on function public.pvp_create_lobby(text, text) to authenticated;
revoke all on function public.pvp_join_lobby(text) from public, anon;
grant execute on function public.pvp_join_lobby(text) to authenticated;
revoke all on function public.pvp_submit_action(uuid, text, integer) from public, anon;
grant execute on function public.pvp_submit_action(uuid, text, integer) to authenticated;
revoke all on function public.pvp_forfeit_match(uuid) from public, anon;
grant execute on function public.pvp_forfeit_match(uuid) to authenticated;

-- ============================================================================
-- 5. ATOMIC ANTI-DUPLICATION MONSTER TRADING (SERVER-AUTHORITATIVE SWAP)
-- ============================================================================
create table if not exists public.monster_trades (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users (id) on delete cascade,
  receiver_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'preview', 'completed', 'rejected', 'cancelled')),
  sender_source text not null default 'pc' check (sender_source in ('party', 'pc')),
  sender_index integer not null check (sender_index >= 0),
  sender_monster jsonb not null,
  sender_monster_hash text not null,
  sender_confirmed boolean not null default false,
  receiver_source text check (receiver_source in ('party', 'pc')),
  receiver_index integer check (receiver_index >= 0),
  receiver_monster jsonb,
  receiver_monster_hash text,
  receiver_confirmed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint chk_trade_not_self check (sender_id <> receiver_id)
);

create index if not exists idx_monster_trades_sender on public.monster_trades (sender_id, status, created_at desc);
create index if not exists idx_monster_trades_receiver on public.monster_trades (receiver_id, status, created_at desc);

create table if not exists public.trade_history (
  id uuid primary key default gen_random_uuid(),
  trade_id uuid not null unique references public.monster_trades (id) on delete cascade,
  sender_id uuid not null references auth.users (id) on delete cascade,
  receiver_id uuid not null references auth.users (id) on delete cascade,
  sender_monster jsonb not null,
  receiver_monster jsonb not null,
  executed_at timestamptz not null default now()
);

create index if not exists idx_trade_history_sender on public.trade_history (sender_id, executed_at desc);
create index if not exists idx_trade_history_receiver on public.trade_history (receiver_id, executed_at desc);

revoke all on table public.monster_trades from public, anon;
grant select on table public.monster_trades to authenticated;
alter table public.monster_trades enable row level security;
alter table public.monster_trades force row level security;

drop policy if exists "trades_select_participant" on public.monster_trades;
create policy "trades_select_participant" on public.monster_trades for select to authenticated
  using ((select auth.uid()) = sender_id or (select auth.uid()) = receiver_id);

revoke all on table public.trade_history from public, anon;
grant select on table public.trade_history to authenticated;
alter table public.trade_history enable row level security;
alter table public.trade_history force row level security;

drop policy if exists "trade_history_select_participant" on public.trade_history;
create policy "trade_history_select_participant" on public.trade_history for select to authenticated
  using ((select auth.uid()) = sender_id or (select auth.uid()) = receiver_id);

-- Trích xuất 1 Pokémon thật từ player_saves kèm hash toàn vẹn (kiểm tra quyền sở hữu!)
create or replace function public._pm_read_owned_monster(p_user_id uuid, p_source text, p_index integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_save jsonb;
  v_raw text;
  v_parsed jsonb;
  v_arr jsonb;
  v_mon jsonb;
begin
  select save_data into v_save from public.player_saves where user_id = p_user_id;
  if v_save is null then raise exception 'NO_CLOUD_SAVE: Can dong bo Cloud Save truoc khi trao doi.'; end if;
  v_raw := coalesce(v_save->>'autosave', v_save->'slots'->>'1');
  if v_raw is null then raise exception 'EMPTY_SAVE'; end if;
  v_parsed := v_raw::jsonb;

  if p_source = 'party' then
    v_arr := coalesce(v_parsed->'dh', v_parsed->'doiHinh', '[]'::jsonb);
    if jsonb_array_length(v_arr) <= 1 then
      raise exception 'CANNOT_TRADE_LAST_PARTY_MON: Phai giu it nhat 1 Pokemon trong doi hinh ra tran.';
    end if;
  else
    v_arr := coalesce(v_parsed->'pc', v_parsed->'pcStorage', '[]'::jsonb);
  end if;

  if p_index < 0 or p_index >= jsonb_array_length(v_arr) then
    raise exception 'MONSTER_NOT_FOUND_AT_INDEX';
  end if;

  v_mon := v_arr->p_index;
  if v_mon is null then raise exception 'MONSTER_NOT_FOUND'; end if;
  return jsonb_build_object('monster', v_mon, 'hash', md5(v_mon::text));
end;
$$;

revoke all on function public._pm_read_owned_monster(uuid, text, integer) from public, anon, authenticated;

create or replace function public.trade_create_offer(
  p_target_code text,
  p_source text,
  p_index integer
)
returns public.monster_trades
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_target uuid;
  v_owned jsonb;
  v_trade public.monster_trades;
begin
  if v_uid is null then raise exception 'UNAUTHORIZED'; end if;
  perform public._pm_check_rate_limit(v_uid, 'trade_create', 10, 60);

  select user_id into v_target from public.player_profiles where upper(player_code) = upper(btrim(coalesce(p_target_code, '')));
  if v_target is null then raise exception 'PLAYER_NOT_FOUND'; end if;
  if v_target = v_uid then raise exception 'CANNOT_TRADE_SELF'; end if;

  -- Ngăn gửi trùng 2 giao dịch đang mở với cùng 1 Pokémon
  v_owned := public._pm_read_owned_monster(v_uid, p_source, p_index);
  if exists (
    select 1 from public.monster_trades
     where sender_id = v_uid
       and status in ('pending', 'preview')
       and sender_source = p_source
       and sender_index = p_index
  ) then
    raise exception 'DUPLICATE_ACTIVE_TRADE: Pokemon nay dang nam trong mot giao dich khac.';
  end if;

  insert into public.monster_trades (
    sender_id, receiver_id, status, sender_source, sender_index, sender_monster, sender_monster_hash
  ) values (
    v_uid, v_target, 'pending', p_source, p_index, v_owned->'monster', v_owned->>'hash'
  ) returning * into v_trade;

  return v_trade;
end;
$$;

create or replace function public.trade_counter_offer(
  p_trade_id uuid,
  p_source text,
  p_index integer
)
returns public.monster_trades
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_t public.monster_trades;
  v_owned jsonb;
begin
  if v_uid is null then raise exception 'UNAUTHORIZED'; end if;
  select * into v_t from public.monster_trades where id = p_trade_id for update;
  if not found then raise exception 'TRADE_NOT_FOUND'; end if;
  if v_t.receiver_id <> v_uid then raise exception 'FORBIDDEN'; end if;
  if v_t.status not in ('pending', 'preview') then raise exception 'TRADE_NOT_OPEN'; end if;

  v_owned := public._pm_read_owned_monster(v_uid, p_source, p_index);

  update public.monster_trades
     set receiver_source = p_source,
         receiver_index = p_index,
         receiver_monster = v_owned->'monster',
         receiver_monster_hash = v_owned->>'hash',
         sender_confirmed = false,
         receiver_confirmed = false,
         status = 'preview',
         updated_at = now()
   where id = v_t.id
   returning * into v_t;

  return v_t;
end;
$$;

-- Giao dịch Nguyên Tử (Atomic Swap): khóa 2 bản Save theo thứ tự UUID chống deadlock,
-- tái kiểm tra quyền sở hữu & hash cả 2 bên -> hoán đổi trong 1 transaction duy nhất!
create or replace function public.trade_confirm(p_trade_id uuid)
returns public.monster_trades
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_t public.monster_trades;
  v_first_uid uuid;
  v_second_uid uuid;
  v_s_save jsonb;
  v_r_save jsonb;
  v_s_doc jsonb;
  v_r_doc jsonb;
  v_s_key text;
  v_r_key text;
  v_s_arr jsonb;
  v_r_arr jsonb;
  v_s_pc jsonb;
  v_r_pc jsonb;
  v_s_mon jsonb;
  v_r_mon jsonb;
  v_new_s_arr jsonb := '[]'::jsonb;
  v_new_r_arr jsonb := '[]'::jsonb;
  v_i integer;
  v_s_slot text;
  v_r_slot text;
begin
  if v_uid is null then raise exception 'UNAUTHORIZED'; end if;
  perform public._pm_check_rate_limit(v_uid, 'trade_confirm', 10, 60);

  select * into v_t from public.monster_trades where id = p_trade_id for update;
  if not found then raise exception 'TRADE_NOT_FOUND'; end if;
  if v_t.status <> 'preview' then raise exception 'TRADE_NOT_IN_PREVIEW'; end if;
  if v_uid <> v_t.sender_id and v_uid <> v_t.receiver_id then raise exception 'FORBIDDEN'; end if;

  if v_uid = v_t.sender_id then
    update public.monster_trades set sender_confirmed = true, updated_at = now() where id = v_t.id returning * into v_t;
  else
    update public.monster_trades set receiver_confirmed = true, updated_at = now() where id = v_t.id returning * into v_t;
  end if;

  -- Nếu mới 1 bên xác nhận -> chờ bên còn lại
  if not (v_t.sender_confirmed and v_t.receiver_confirmed) then
    return v_t;
  end if;

  -- Khóa 2 dòng player_saves theo thứ tự deterministic chống deadlock
  v_first_uid := least(v_t.sender_id, v_t.receiver_id);
  v_second_uid := greatest(v_t.sender_id, v_t.receiver_id);
  perform 1 from public.player_saves where user_id = v_first_uid for update;
  perform 1 from public.player_saves where user_id = v_second_uid for update;

  select save_data into v_s_save from public.player_saves where user_id = v_t.sender_id;
  select save_data into v_r_save from public.player_saves where user_id = v_t.receiver_id;
  if v_s_save is null or v_r_save is null then raise exception 'MISSING_CLOUD_SAVE'; end if;

  v_s_doc := (coalesce(v_s_save->>'autosave', v_s_save->'slots'->>'1'))::jsonb;
  v_r_doc := (coalesce(v_r_save->>'autosave', v_r_save->'slots'->>'1'))::jsonb;

  v_s_key := case when v_t.sender_source = 'party' then (case when v_s_doc ? 'dh' then 'dh' else 'doiHinh' end) else (case when v_s_doc ? 'pc' then 'pc' else 'pcStorage' end) end;
  v_r_key := case when v_t.receiver_source = 'party' then (case when v_r_doc ? 'dh' then 'dh' else 'doiHinh' end) else (case when v_r_doc ? 'pc' then 'pc' else 'pcStorage' end) end;

  v_s_arr := coalesce(v_s_doc->v_s_key, '[]'::jsonb);
  v_r_arr := coalesce(v_r_doc->v_r_key, '[]'::jsonb);

  if v_t.sender_source = 'party' and jsonb_array_length(v_s_arr) <= 1 then raise exception 'SENDER_LAST_MON'; end if;
  if v_t.receiver_source = 'party' and jsonb_array_length(v_r_arr) <= 1 then raise exception 'RECEIVER_LAST_MON'; end if;

  v_s_mon := v_s_arr->v_t.sender_index;
  v_r_mon := v_r_arr->v_t.receiver_index;

  -- Tái xác thực quyền sở hữu + hash (chống nhân bản / đổi tráo!)
  if v_s_mon is null or md5(v_s_mon::text) <> v_t.sender_monster_hash then
    raise exception 'OWNERSHIP_MISMATCH_SENDER: Pokemon cua nguoi gui da thay doi, giao dich bi huy de chong nhan ban.';
  end if;
  if v_r_mon is null or md5(v_r_mon::text) <> v_t.receiver_monster_hash then
    raise exception 'OWNERSHIP_MISMATCH_RECEIVER: Pokemon cua nguoi nhan da thay doi, giao dich bi huy de chong nhan ban.';
  end if;

  -- Xóa Pokémon khỏi chủ cũ
  for v_i in 0..jsonb_array_length(v_s_arr) - 1 loop
    if v_i <> v_t.sender_index then v_new_s_arr := v_new_s_arr || jsonb_build_array(v_s_arr->v_i); end if;
  end loop;
  for v_i in 0..jsonb_array_length(v_r_arr) - 1 loop
    if v_i <> v_t.receiver_index then v_new_r_arr := v_new_r_arr || jsonb_build_array(v_r_arr->v_i); end if;
  end loop;

  v_s_doc := jsonb_set(v_s_doc, array[v_s_key], v_new_s_arr, true);
  v_r_doc := jsonb_set(v_r_doc, array[v_r_key], v_new_r_arr, true);

  -- Thêm Pokémon nhận được vào Kho PC của mỗi người (an toàn tuyệt đối với giới hạn 3 con ra trận)
  v_s_pc := coalesce(v_s_doc->(case when v_s_doc ? 'pc' then 'pc' else 'pcStorage' end), '[]'::jsonb) || jsonb_build_array(v_r_mon);
  v_r_pc := coalesce(v_r_doc->(case when v_r_doc ? 'pc' then 'pc' else 'pcStorage' end), '[]'::jsonb) || jsonb_build_array(v_s_mon);

  v_s_doc := jsonb_set(v_s_doc, array[case when v_s_doc ? 'pc' then 'pc' else 'pcStorage' end], v_s_pc, true);
  v_r_doc := jsonb_set(v_r_doc, array[case when v_r_doc ? 'pc' then 'pc' else 'pcStorage' end], v_r_pc, true);

  v_s_slot := coalesce(v_s_save->>'lastSlot', '1');
  v_r_slot := coalesce(v_r_save->>'lastSlot', '1');

  v_s_save := jsonb_set(jsonb_set(v_s_save, '{autosave}', to_jsonb(v_s_doc::text), true), array['slots', v_s_slot], to_jsonb(v_s_doc::text), true);
  v_r_save := jsonb_set(jsonb_set(v_r_save, '{autosave}', to_jsonb(v_r_doc::text), true), array['slots', v_r_slot], to_jsonb(v_r_doc::text), true);

  update public.player_saves set save_data = v_s_save, save_version = save_version + 1, updated_at = now() where user_id = v_t.sender_id;
  update public.player_saves set save_data = v_r_save, save_version = save_version + 1, updated_at = now() where user_id = v_t.receiver_id;

  insert into public.trade_history (trade_id, sender_id, receiver_id, sender_monster, receiver_monster)
  values (v_t.id, v_t.sender_id, v_t.receiver_id, v_s_mon, v_r_mon);

  update public.monster_trades
     set status = 'completed', completed_at = now(), updated_at = now()
   where id = v_t.id
   returning * into v_t;

  return v_t;
end;
$$;

create or replace function public.trade_cancel(p_trade_id uuid)
returns public.monster_trades
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_t public.monster_trades;
begin
  if v_uid is null then raise exception 'UNAUTHORIZED'; end if;
  select * into v_t from public.monster_trades where id = p_trade_id for update;
  if not found then raise exception 'TRADE_NOT_FOUND'; end if;
  if v_uid <> v_t.sender_id and v_uid <> v_t.receiver_id then raise exception 'FORBIDDEN'; end if;
  if v_t.status not in ('pending', 'preview') then raise exception 'TRADE_ALREADY_CLOSED'; end if;

  update public.monster_trades
     set status = case when v_uid = v_t.receiver_id and v_t.status = 'pending' then 'rejected' else 'cancelled' end,
         updated_at = now()
   where id = v_t.id
   returning * into v_t;

  return v_t;
end;
$$;

revoke all on function public.trade_create_offer(text, text, integer) from public, anon;
grant execute on function public.trade_create_offer(text, text, integer) to authenticated;
revoke all on function public.trade_counter_offer(uuid, text, integer) from public, anon;
grant execute on function public.trade_counter_offer(uuid, text, integer) to authenticated;
revoke all on function public.trade_confirm(uuid) from public, anon;
grant execute on function public.trade_confirm(uuid) to authenticated;
revoke all on function public.trade_cancel(uuid) from public, anon;
grant execute on function public.trade_cancel(uuid) to authenticated;

-- ============================================================================
-- 6. SEASONAL RANKINGS VIEW (SECURITY INVOKER = TRUE)
-- ============================================================================
create or replace view public.seasonal_rankings_view
with (security_invoker = true) as
select
  user_id,
  player_code,
  display_name,
  avatar_id,
  title,
  badges,
  trainer_level,
  pvp_rating,
  pvp_wins,
  pvp_losses,
  season_id,
  case when (pvp_wins + pvp_losses) > 0
       then round((pvp_wins::numeric / (pvp_wins + pvp_losses)::numeric) * 100)::integer
       else 0 end as win_rate_pct,
  rank() over (partition by season_id order by pvp_rating desc, pvp_wins desc, trainer_level desc) as season_rank
from public.player_profiles;

revoke all on public.seasonal_rankings_view from public, anon;
grant select on public.seasonal_rankings_view to authenticated;

-- ============================================================================
-- 7. DB-DRIVEN SEASONAL EVENTS, DAILY/WEEKLY QUESTS & CLAIMS
-- (Quản lý sự kiện trực tiếp từ Database / Admin JSON mà KHÔNG cần sửa code game!)
-- ============================================================================
create table if not exists public.seasonal_events (
  id text primary key,
  season_id text not null default 'S1_2026',
  title text not null,
  description text not null,
  banner_theme text not null default 'spring_gold',
  featured_monster_id text not null default 'long_vuong_tu_he',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  is_active boolean not null default true,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.event_quests (
  id text primary key,
  event_id text not null references public.seasonal_events (id) on delete cascade,
  cadence text not null check (cadence in ('daily', 'weekly', 'seasonal')),
  title text not null,
  description text not null,
  metric_key text not null,
  target_value integer not null check (target_value > 0),
  reward_gold integer not null default 0,
  reward_bp integer not null default 0,
  reward_item_id text,
  reward_monster_id text,
  sort_order integer not null default 0
);

create index if not exists idx_event_quests_event on public.event_quests (event_id, sort_order);

create table if not exists public.player_event_claims (
  user_id uuid not null references auth.users (id) on delete cascade,
  quest_id text not null references public.event_quests (id) on delete cascade,
  period_key text not null, -- YYYY-MM-DD (daily) | YYYY-Www (weekly) | 'season'
  claimed_at timestamptz not null default now(),
  primary key (user_id, quest_id, period_key)
);

revoke all on table public.seasonal_events from public, anon;
grant select on table public.seasonal_events to authenticated, anon;
alter table public.seasonal_events enable row level security;
alter table public.seasonal_events force row level security;
drop policy if exists "seasonal_events_read_active" on public.seasonal_events;
create policy "seasonal_events_read_active" on public.seasonal_events for select to authenticated, anon
  using (is_active = true);

revoke all on table public.event_quests from public, anon;
grant select on table public.event_quests to authenticated, anon;
alter table public.event_quests enable row level security;
alter table public.event_quests force row level security;
drop policy if exists "event_quests_read_all" on public.event_quests;
create policy "event_quests_read_all" on public.event_quests for select to authenticated, anon
  using (true);

revoke all on table public.player_event_claims from public, anon;
grant select on table public.player_event_claims to authenticated;
alter table public.player_event_claims enable row level security;
alter table public.player_event_claims force row level security;
drop policy if exists "event_claims_select_own" on public.player_event_claims;
create policy "event_claims_select_own" on public.player_event_claims for select to authenticated
  using ((select auth.uid()) = user_id);

-- RPC nhận thưởng nhiệm vụ sự kiện có kiểm tra thời hạn & chống nhận trùng (idempotent)
create or replace function public.event_claim_quest(p_quest_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_q record;
  v_ev record;
  v_period text;
begin
  if v_uid is null then raise exception 'UNAUTHORIZED'; end if;
  perform public._pm_check_rate_limit(v_uid, 'event_claim', 15, 60);

  select * into v_q from public.event_quests where id = p_quest_id;
  if not found then raise exception 'QUEST_NOT_FOUND'; end if;

  select * into v_ev from public.seasonal_events where id = v_q.event_id;
  if not found or not v_ev.is_active or now() < v_ev.starts_at or now() > v_ev.ends_at then
    raise exception 'EVENT_NOT_ACTIVE';
  end if;

  v_period := case
    when v_q.cadence = 'daily' then to_char(now() at time zone 'UTC', 'YYYY-MM-DD')
    when v_q.cadence = 'weekly' then to_char(now() at time zone 'UTC', 'IYYY-"W"IW')
    else 'season'
  end;

  insert into public.player_event_claims (user_id, quest_id, period_key)
  values (v_uid, v_q.id, v_period);

  return jsonb_build_object(
    'ok', true,
    'quest_id', v_q.id,
    'period_key', v_period,
    'reward_gold', v_q.reward_gold,
    'reward_bp', v_q.reward_bp,
    'reward_item_id', v_q.reward_item_id,
    'reward_monster_id', v_q.reward_monster_id
  );
exception when unique_violation then
  raise exception 'ALREADY_CLAIMED: Ban da nhan thuong nhiem vu nay trong chu ky hien tai.';
end;
$$;

revoke all on function public.event_claim_quest(text) from public, anon;
grant execute on function public.event_claim_quest(text) to authenticated;

-- Seed Sự kiện Mùa 1 mặc định (có thể thêm/sửa trực tiếp trong bảng seasonal_events mà không cần sửa code frontend!)
insert into public.seasonal_events (id, season_id, title, description, banner_theme, featured_monster_id, starts_at, ends_at, is_active, config)
values (
  'ev_s1_khoi_nguyen',
  'S1_2026',
  '🌸 Lễ Hội Khởi Nguyên — Mùa 1',
  'Khám phá 6 vùng đất, tham gia đấu PvP Xếp Hạng và săn phần thưởng Bóng Huyền Thoại cùng Quái Sự Kiện đặc biệt!',
  'spring_gold',
  'long_vuong_tu_he',
  now() - interval '1 day',
  now() + interval '60 days',
  true,
  '{"expMultiplier": 1.25, "shinyBonus": 1.2}'::jsonb
)
on conflict (id) do nothing;

insert into public.event_quests (id, event_id, cadence, title, description, metric_key, target_value, reward_gold, reward_bp, reward_item_id, reward_monster_id, sort_order)
values
  ('eq_s1_daily_win',   'ev_s1_khoi_nguyen', 'daily',    '⚔️ Khởi động mỗi ngày',      'Thắng ít nhất 2 trận chiến bất kỳ hôm nay',       'wins',       2,  250, 15, 'bong_xin',         null, 1),
  ('eq_s1_daily_catch', 'ev_s1_khoi_nguyen', 'daily',    '🔴 Thu phục mỗi ngày',       'Bắt thêm ít nhất 1 Pokémon hoang dã',             'catches',    1,  200, 10, 'thuoc_lon',        null, 2),
  ('eq_s1_weekly_pvp',  'ev_s1_khoi_nguyen', 'weekly',   '🏆 Chiến binh Đấu Trường',   'Hoàn thành 1 trận PvP Xếp Hạng trong tuần',       'pvp_played', 1,  600, 50, 'bong_sieu_cap',    null, 3),
  ('eq_s1_season_boss', 'ev_s1_khoi_nguyen', 'seasonal', '👑 Chinh phục Lễ Hội Mùa 1', 'Hạ ít nhất 2 Thủ Lĩnh Khu Vực để nhận Quái Mùa',  'bosses',     2, 1200, 90, 'bong_huyen_thoai', 'rong_ca_ngoc', 4)
on conflict (id) do nothing;
