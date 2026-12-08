# Quái Vật Thế Giới 3D (PWA — v1.0-release)

Game nhập vai đấu quái vật 3D + 2D chạy trực tiếp trên trình duyệt và cài đặt như ứng dụng gốc (PWA) trên Android, iOS Safari & PC.

## Tính năng nổi bật
- **🌐 Quầy Chơi Chung LAN & Online P2P (2–4 Máy Xuyên Nền Tảng)**: Kết nối trực tiếp qua WebRTC (`PeerJS` + cụm STUN/TURN Google/Metered OpenRelay xuyên NAT 4G/Internet, kèm fallback `BroadcastChannel`), Mã phòng 6 ký tự (`PKM-XXX`), Link mời tự động (`?room=PKM-XXX`), Lobby 4 ô có mô hình 3D xoay & đo Ping thực tế, chế độ **🤝 Đồng đội Săn Boss Hợp Cảnh** / **Zombie đêm** và **⚔️ Đấu Đội PvP 2v2 / Hỗn Chiến**, hỗ trợ thêm Máy (AI) và Chat nhanh / Emoji.
- **Thế giới mở 6 vùng đất 3D**: Xe hơi 4 cấp độ vượt cầu biển nối 6 Map, Nhà Của Bạn (Safe House) nâng cấp 5 cấp, Săn Zombie ban đêm (19:00–06:00), Trạm Quay Thú Cưng (Gacha) độc lập từng Map, Bụi cỏ/rong nước, 4 cấp Bóng, Thức Tỉnh Lv.100.
- **PWA toàn màn hình & chơi Offline (`v1.0-release`)**: Đầy đủ `manifest.json`, `sw.js` tự động làm mới cache & xóa cache cũ, bộ icon chuẩn Android/iOS.
- **Lưu kép an toàn (`localStorage` + `IndexedDB`)**: Tự động nén dữ liệu và đồng bộ 3 ô lưu cục bộ, hỗ trợ Xuất/Nhập mã lưu chuyển thiết bị.
