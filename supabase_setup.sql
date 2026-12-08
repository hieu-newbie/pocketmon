-- ============================================================================
-- SUPABASE CLOUD SAVE SETUP — QUÁI VẬT THẾ GIỚI 3D (POKÉMON 3D PWA)
-- Chạy 1 lần trong Supabase Dashboard -> SQL Editor -> New Query -> Run
-- ============================================================================

-- 1. Tạo bảng player_saves lưu toàn bộ dữ liệu game đã nén/tối ưu theo từng Gmail
create table if not exists public.player_saves (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  save_data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

comment on table public.player_saves is
  'Lưu trữ Cloud Save cho người chơi đăng nhập Gmail OTP (3 Save Slots, đội hình Pokémon, Thức tỉnh, xe hơi, nhà 5 cấp, Gacha pity, vàng, 6 bản đồ).';

-- 2. Chỉ mục tối ưu truy vấn thời gian đồng bộ (user_id đã có sẵn PRIMARY KEY index)
create index if not exists idx_player_saves_updated_at
  on public.player_saves (updated_at desc);

-- 3. Trigger tự động cập nhật cột updated_at mỗi khi UPSERT/UPDATE (SECURITY INVOKER an toàn)
create or replace function public.handle_player_saves_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_player_saves_updated_at on public.player_saves;
create trigger trg_player_saves_updated_at
  before update on public.player_saves
  for each row
  execute function public.handle_player_saves_updated_at();

-- 4. Cấp quyền truy cập Data API tối thiểu: chỉ role `authenticated` được phép đọc/ghi, thu hồi quyền `anon`
revoke all on table public.player_saves from public, anon;
grant select, insert, update, delete on table public.player_saves to authenticated;

-- 5. Bật và bắt buộc Row Level Security (RLS) — mỗi Gmail CHỈ đọc/ghi đúng dòng của mình
alter table public.player_saves enable row level security;
alter table public.player_saves force row level security;

-- Xóa policy cũ nếu chạy lại script
drop policy if exists "player_saves_select_own" on public.player_saves;
drop policy if exists "player_saves_insert_own" on public.player_saves;
drop policy if exists "player_saves_update_own" on public.player_saves;
drop policy if exists "player_saves_delete_own" on public.player_saves;

-- SELECT: chỉ đọc được bản lưu có user_id khớp auth.uid() (bọc SELECT để Postgres cache hiệu năng cao)
create policy "player_saves_select_own"
  on public.player_saves
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- INSERT: chỉ tạo được bản lưu cho chính user_id của mình
create policy "player_saves_insert_own"
  on public.player_saves
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

-- UPDATE: bắt buộc có cả USING và WITH CHECK để không ai đổi được user_id sang người khác
create policy "player_saves_update_own"
  on public.player_saves
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- DELETE: chỉ xóa được bản lưu của chính mình
create policy "player_saves_delete_own"
  on public.player_saves
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ============================================================================
-- LƯU Ý CẤU HÌNH EMAIL OTP 6 CHỮ SỐ TRÊN SUPABASE DASHBOARD:
-- Vào Authentication -> Email Templates -> Magic Link và đảm bảo nội dung có:
--   Mã xác thực 6 chữ số của bạn là: <strong>{{ .Token }}</strong>
-- ============================================================================
