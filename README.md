# Quái Vật Thế Giới 3D (PWA)

Game nhập vai đấu quái vật theo lượt 3D + 2D chạy trực tiếp trên trình duyệt và cài đặt như ứng dụng gốc (PWA) trên Android & iOS.

## Tính năng nổi bật
- **PWA toàn màn hình & chơi Offline**: Có sẵn `manifest.json`, `sw.js` (Service Worker cache sẵn tài nguyên + Three.js), bộ icon `icons/icon-192.png`, `icons/icon-512.png`, `icons/apple-touch-icon.png`.
- **Nút "📲 Cài đặt game" trong game**: Hỗ trợ cài trực tiếp trên Android/Chrome (`beforeinstallprompt`), hướng dẫn 2 bước trực quan cho iOS Safari, và tự ẩn khi đang mở ở chế độ `standalone`.
- **Tự động lưu cục bộ (`pokemon_local_save_v1`)**: Mỗi thiết bị tự lưu tiến trình riêng trong `localStorage`, mở game là chơi tiếp ngay tại vị trí cũ.
