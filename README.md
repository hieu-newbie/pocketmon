# PocketMon 3D — Quái Vật Thế Giới (PWA — v1.4.0)

Game nhập vai đấu quái vật 3D + 2D kết hợp **Hệ sinh thái Online (Supabase)**, chạy trực tiếp trên trình duyệt và cài đặt như ứng dụng gốc (PWA) trên Android, iOS Safari & PC Desktop — giữ nguyên 100% khả năng chơi Offline.

## Tính năng nổi bật (v1.4.0 Online Ecosystem)
- **🔐 Tài Khoản, Hồ Sơ & Cloud Save v2 (`cloud-sync.js`, `online-ecosystem.js`)**: Đăng ký/Đăng nhập bằng **Email + Mật khẩu** (mã hóa phía máy chủ) hoặc **Mã OTP Gmail**, Hồ sơ HLV có **Avatar, Tên hiển thị, ID duy nhất `PM-XXXXXX`**, tự động đồng bộ đa thiết bị kèm **tối đa 5 mốc sao lưu Cloud Backup Snapshots** có thể khôi phục 1 chạm.
- **👥 Bạn Bè, ⚔️ PvP Xếp Hạng 1v1/2v2 & 🔄 Trao Đổi Nguyên Tử**: Tìm & kết bạn theo mã `PM-XXXXXX`; phòng đấu PvP 1v1/2v2 **xác thực 100% trên Server** (đọc đội hình thật từ `player_saves`, tính sát thương/Phòng thủ & cộng trừ Elo tự động); trao đổi quái vật qua quy trình **Đề nghị → Xem trước 2 bên → Xác nhận kép → Hoán đổi nguyên tử chống nhân bản**.
- **🏆 Bảng Xếp Hạng Theo Mùa & 🎪 Sự Kiện Điều Khiển Từ Database**: BXH mùa xác thực từ server (Elo, tỷ lệ thắng, danh hiệu) và hệ thống sự kiện/nhiệm vụ Hằng ngày – Hằng tuần – Theo mùa quản lý trực tiếp trong Database (`seasonal_events`, `event_quests`) mà không cần sửa mã nguồn game. Xem chi tiết kiến trúc, API & hướng dẫn triển khai tại `docs/PHASE3_ONLINE_ARCHITECTURE.md`.
- **Nền tảng Gameplay & Hiệu năng (v1.2.0 – v1.3.0)**: **68 loài quái** chia **5 vai trò chiến đấu**, nút **🛡️ Phòng thủ (`[G]`)**, **6 Thủ Lĩnh 3 giai đoạn AI thích ứng**, AI quái thế giới mở 4 tính cách, cốt truyện **8 chương 6 vùng đất**, **12 Điểm Kỳ Quan**, nhạc nền + âm thanh môi trường riêng từng vùng, chế độ **PC/Mobile tự động** và **4 mức đồ họa Low–Ultra**.
