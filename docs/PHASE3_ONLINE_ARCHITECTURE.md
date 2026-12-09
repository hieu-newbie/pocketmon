# PocketMon 3D — Phase 3 Online Ecosystem Architecture & Operations Guide (v1.4.0)

## 1. Kiến Trúc Hệ Thống & Tách Biệt Module

PocketMon v1.4.0 sử dụng kiến trúc **Offline-First Static PWA Frontend + Supabase Backend-as-a-Service (PostgreSQL + GoTrue Auth + Row Level Security + Server-Authoritative PL/pgSQL RPCs)**:

```mermaid
flowchart LR
  FE["Frontend PWA (index.html, cloud-sync.js, online-ecosystem.js, lan-multiplayer.js)"]
  IDB["Local Storage Tier (IndexedDB + localStorage)"]
  AUTH["Supabase Auth (GoTrue: Email+Password & Gmail OTP)"]
  DB["PostgreSQL + Force RLS"]
  RPC["Server-Authoritative RPCs (PvP Engine, Atomic Trade Swap, Elo, Event Claims, Rate Limiter)"]

  FE <--> IDB
  FE <--> AUTH
  FE <--> DB
  FE <--> RPC
  RPC <--> DB
```

### Tách biệt mã nguồn theo chức năng
| Module | Tệp chịu trách nhiệm | Vai trò |
|---|---|---|
| **Core Game Engine & 3D/2D RPG** | `index.html` | Gameplay, 68 loài quái, 5 vai trò, 6 bản đồ, Boss 3 giai đoạn, Audio, Local Save 3 tầng |
| **Authentication & Cloud Save v2** | `supabase-config.js`, `cloud-sync.js`, `cloud-sync.css` | Đăng ký/Đăng nhập Mật khẩu & OTP, quản lý phiên, Auto-Sync, Conflict Resolution, Backup Snapshots |
| **Online Ecosystem Hub** | `online-ecosystem.js`, `online-ecosystem.css` | Hồ sơ người chơi (`PM-XXXXXX`), Bạn bè, PvP 1v1/2v2 Server-Authoritative, Trao đổi nguyên tử, Xếp hạng mùa, Sự kiện mùa |
| **LAN / WebRTC Co-op** | `lan-multiplayer.js`, `lan-multiplayer.css` | Chơi chung phòng LAN/P2P trực tiếp |
| **Backend Schema & Server Logic** | `supabase/migrations/20261209000000_phase3_online_ecosystem.sql` (đồng bộ `supabase_setup.sql`) | 12 bảng/view, RLS bắt buộc, Rate Limiter và 14 RPC xác thực phía máy chủ |

---

## 2. Database Schema & Bảo Mật RLS

Tất cả các bảng trong `public` đều kích hoạt **`ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`**, thu hồi toàn bộ quyền từ `PUBLIC` và `anon` (trừ đọc công khai sự kiện đang hoạt động `seasonal_events`/`event_quests`), và dùng **`TO authenticated` + `(select auth.uid())`**:

| Bảng / View | Mục đích | Quyền Client (RLS) |
|---|---|---|
| `public.player_saves` | Cloud Save chính + `save_version` + `checksum` | Chỉ chủ sở hữu (`user_id = auth.uid()`) |
| `public.player_save_backups` | Lưu tối đa 5 mốc sao lưu gần nhất mỗi tài khoản | Chỉ chủ sở hữu (`user_id = auth.uid()`) |
| `public.player_profiles` | ID `PM-XXXXXX`, tên hiển thị, Avatar, Elo, thắng/thua, danh hiệu | `SELECT` cho `authenticated`; `UPDATE` chỉ chủ sở hữu & **trigger chặn client sửa `pvp_rating`, `pvp_wins`, `pvp_losses`, `badges`, `title`** |
| `public.friendships` | Quan hệ bạn bè (`pending`, `accepted`, `rejected`, `blocked`) | Chỉ 2 người tham gia (`requester_id` hoặc `addressee_id`) |
| `public.pvp_matches` | Phòng chờ, đội hình xác thực từ server, nhật ký, người thắng, `elo_delta` | Client chỉ `SELECT`; mọi thao tác ghi bắt buộc qua RPC |
| `public.pvp_match_turns` | Lệnh từng lượt (`attack`, `guard`, `switch`) | Client chỉ `SELECT` lượt của mình; ghi qua `pvp_submit_action` |
| `public.monster_trades` | Giao dịch đang mở (`pending` → `preview` → `completed`) | Chỉ `sender_id` hoặc `receiver_id` xem; ghi qua RPC |
| `public.trade_history` | Biên lai giao dịch bất biến sau khi hoán đổi thành công | Chỉ `sender_id` hoặc `receiver_id` đọc |
| `public.seasonal_rankings_view` | View `WITH (security_invoker = true)` tính `season_rank` & `win_rate_pct` | Chỉ đọc (`SELECT`) cho `authenticated` |
| `public.seasonal_events` / `event_quests` | Cấu hình sự kiện giới hạn thời gian & nhiệm vụ Ngày/Tuần/Mùa | Đọc công khai sự kiện `is_active = true`; quản trị cập nhật trực tiếp DB |
| `public.player_event_claims` | Chống nhận thưởng trùng theo chu kỳ (`YYYY-MM-DD`, `YYYY-Www`, `season`) | Chủ sở hữu đọc; ghi độc quyền qua `event_claim_quest` |
| `public.api_rate_limits` | Giới hạn tần suất theo cửa sổ trượt (`_pm_check_rate_limit`) | Thu hồi toàn bộ quyền client (`REVOKE ALL`) |

---

## 3. Danh Sách API / RPC Phía Server

| RPC (`supabase.rpc(...)`) | Chức năng & Cơ chế Chống Gian Lận | Rate Limit |
|---|---|---|
| `save_create_backup_snapshot(p_reason)` | Chốt mốc sao lưu từ `player_saves`, tự giữ 5 bản mới nhất | 10 lần / 60s |
| `profile_ensure_and_sync(p_display_name, p_avatar_id, p_trainer_level, p_stats)` | Sinh ID `PM-XXXXXX` duy nhất, cập nhật Avatar & Tên (không cho sửa Elo) | 30 lần / 60s |
| `friend_send_request(p_target_code)` | Gửi lời mời kết bạn theo mã `PM-XXXXXX`, chặn tự kết bạn & trùng cặp | 15 lần / 60s |
| `friend_respond(p_friendship_id, p_action)` | Chấp nhận (`accept`), từ chối (`reject`), hủy (`remove`) | — |
| `pvp_create_lobby(p_mode, p_invite_code)` | Tạo phòng `1v1`/`2v2`, **đọc & xác thực đội hình thật từ `player_saves` trên Server** | 10 lần / 60s |
| `pvp_join_lobby(p_room_code)` | Tham gia phòng (kiểm tra lời mời riêng tư) & tải đội hình thật trên Server | 15 lần / 60s |
| `pvp_submit_action(p_match_id, p_action_type, p_move_slot)` | **Tính sát thương, Guard (-55% ST), đổi quái, KO & cập nhật Elo (`K=32`) hoàn toàn trên Server** | — |
| `pvp_forfeit_match(p_match_id)` | Hủy phòng chờ hoặc đầu hàng trận đang đấu (cộng Elo cho đối thủ) | — |
| `trade_create_offer(p_target_code, p_source, p_index)` | Đọc Pokémon thật từ `player_saves`, tạo hash MD5, chặn gửi trùng | 10 lần / 60s |
| `trade_counter_offer(p_trade_id, p_source, p_index)` | Đối tác chọn Pokémon trao đổi lại & mở màn Xem trước 2 bên | — |
| `trade_confirm(p_trade_id)` | Xác nhận 2 chiều; khi đủ 2 bên, **khóa 2 dòng `player_saves` theo thứ tự UUID (`FOR UPDATE`), tái kiểm tra hash chống nhân bản, hoán đổi nguyên tử trong 1 transaction duy nhất** | 10 lần / 60s |
| `trade_cancel(p_trade_id)` | Hủy / từ chối giao dịch chưa hoàn tất | — |
| `event_claim_quest(p_quest_id)` | Kiểm tra sự kiện còn hạn & khóa duy nhất `(user_id, quest_id, period_key)` chống nhận trùng | 15 lần / 60s |

---

## 4. Hướng Dẫn Cấu Hình, Triển Khai & Quản Lý Sự Kiện Mùa

### A. Triển khai Backend trên Supabase (3 phút)
1. Mở **Supabase Dashboard** của dự án → **SQL Editor** → **New Query**.
2. Dán toàn bộ nội dung file `supabase_setup.sql` (hoặc `supabase/migrations/20261209000000_phase3_online_ecosystem.sql`) và bấm **Run**.
3. Trong **Authentication → Providers → Email**: bật **Email** (hỗ trợ cả Đăng ký/Đăng nhập Mật khẩu lẫn OTP).
4. Xác nhận `supabase-config.js` CHỈ chứa `SUPABASE_URL` và `SUPABASE_ANON_KEY` (Publishable Key — **tuyệt đối không đưa `service_role` key vào frontend**).

### B. Quản Lý Sự Kiện Theo Mùa (Không Cần Sửa Mã Nguồn Game)
Để ra mắt một sự kiện mới (ví dụ Mùa Hè / Trung Thu / Tết), quản trị viên chỉ cần chạy 1 câu lệnh `INSERT` trong **Supabase Table Editor / SQL Editor**:
```sql
INSERT INTO public.seasonal_events (id, season_id, title, description, featured_monster_id, starts_at, ends_at, is_active)
VALUES ('ev_s2_hoa_diem', 'S2_2026', '🔥 Lễ Hội Hỏa Diệm — Mùa 2', 'Săn quái hệ Lửa và tranh tài PvP Mùa 2!', 'cuu_vi_hoa', now(), now() + interval '30 days', true);

INSERT INTO public.event_quests (id, event_id, cadence, title, description, metric_key, target_value, reward_gold, reward_bp, reward_item_id, sort_order)
VALUES ('eq_s2_daily_1', 'ev_s2_hoa_diem', 'daily', '🔥 Thử lửa mỗi ngày', 'Thắng 3 trận chiến', 'wins', 3, 300, 20, 'bong_sieu_cap', 1);
```
Tất cả người chơi sẽ thấy ngay sự kiện mới trong tab **🎪 Sự kiện** mà **không cần build lại hay deploy lại frontend**.

---

## 5. Kiểm Thử Bảo Mật & Đánh Giá Chi Phí Vận Hành

### Kiểm thử bảo mật đã áp dụng
- **Không lộ khóa bí mật:** Quét toàn bộ repo xác nhận `0` chuỗi `service_role` hoặc `JWT secret`.
- **Không lưu mật khẩu văn bản thuần:** Mọi luồng `signUp` / `signInWithPassword` đi trực tiếp qua Supabase Auth GoTrue (bcrypt/argon2 server-side); trình duyệt chỉ giữ JWT access/refresh token chuẩn của SDK.
- **Chống BOLA/IDOR & Client Spoofing:** Mọi bảng bật `FORCE ROW LEVEL SECURITY`; cột `pvp_rating`, `pvp_wins`, `badges` bị khóa bởi trigger chống sửa trực tiếp; kết quả PvP và hoán đổi Pokémon chạy 100% trong transaction server.
- **Chơi Offline an toàn:** Khi mất mạng hoặc chưa chạy SQL Phase 3, game hiển thị thông báo trung thực (không tạo dữ liệu giả) và toàn bộ chế độ chơi đơn + Save cục bộ `IndexedDB/localStorage` vẫn hoạt động 100%.

### Đánh giá chi phí vận hành (Ước tính thực tế)
| Quy mô người chơi | Gói đề xuất | Chi phí / tháng | Ghi chú |
|---|---|---|---|
| **0 – 10.000 MAU** (Giai đoạn ra mắt) | **GitHub Pages + Supabase Free** | **\$0 / tháng** | 50.000 MAU Auth, 500 MB DB, 5 GB egress đủ cho hàng nghìn bản Save gọn (~2–4 KB/Save) |
| **10.000 – 100.000 MAU** (Tăng trưởng) | **Cloudflare Pages / Vercel + Supabase Pro** | **~\$25 / tháng** | 100.000 MAU Auth, 8 GB DB, Point-in-Time Recovery, Daily Backups tự động |
| **> 100.000 MAU** (Mở rộng) | **Supabase Pro + Compute Add-on (Small/Medium)** | **\$60 – \$150 / tháng** | Tách Realtime/PvP worker riêng nếu lượng trận PvP đồng thời vượt 2.000 CCU |
