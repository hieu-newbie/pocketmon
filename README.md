# PocketMon 3D — Quái Vật Thế Giới (PWA — v1.2.0)

Game nhập vai đấu quái vật 3D + 2D chạy trực tiếp trên trình duyệt và cài đặt như ứng dụng gốc (PWA) trên Android, iOS Safari & PC Desktop.

## Tính năng nổi bật (v1.2.0 Foundation Overhaul)
- **Hệ sinh thái dữ liệu thống nhất (`GAME_REGISTRY`)**: **68 loài quái** (28 mốc tiến hóa), **78 chiêu thức**, **6 hệ chính**, **33 vật phẩm**, **6 vùng đất 3D** với **18 Huấn luyện viên & 6 Thủ Lĩnh** nối liền bằng **Cầu Vượt Biển 3D**, đội hình chiến đấu chiến thuật tối đa **3 Pokémon** và tính năng **Bán Pokémon nhận vàng**.
- **Tự động nhận diện PC / Mobile & Đồ họa 4 mức (Low / Medium / High / Ultra)**: Tự động ẩn Joystick ảo, hiện thanh phím tắt PC (`WASD`, `Shift`, `Space/F`, `M`, `C`, Battle `[1]–[4]`) và mở khóa 60 FPS trên Desktop; trên Mobile tối ưu pin 45 FPS & cảm ứng mượt mà. Hỗ trợ Frustum Culling, LOD theo mức đồ họa và tự khôi phục ngữ cảnh WebGL (`webglcontextlost`).
- **🌐 Quầy Chơi Chung LAN & Online P2P (2–4 Máy Xuyên Nền Tảng)**: WebRTC (`PeerJS` + cụm STUN/TURN xuyên NAT 4G/Wi-Fi, fallback `BroadcastChannel`), Mã phòng `PKM-XXX`, Săn Boss Hợp Cảnh và PvP 2v2.
- **Lưu trữ 3 tầng chống mất dữ liệu (`IndexedDB` + `localStorage` + `Supabase Cloud`)**: Gói Save tinh gọn giảm >75% dung lượng, pipeline `SaveMigrator` tương thích ngược Save cũ, Xuất/Nhập Mã Base64 + file `.json` kiểm tra checksum, cảnh báo trước khi ghi đè và hộp thoại giải quyết xung đột Cloud ↔ Máy.
