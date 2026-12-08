/* ==========================================================================
   CẤU HÌNH KẾT NỐI SUPABASE (GMAIL OTP & CLOUD SAVE)
   --------------------------------------------------------------------------
   HƯỚNG DẪN THIẾT LẬP NHANH (3 BƯỚC — CHỈ LÀM 1 LẦN):
   1. Tạo dự án miễn phí tại https://supabase.com -> vào Project Settings -> API:
      - Dán "Project URL" vào hằng số SUPABASE_URL bên dưới.
      - Dán "anon public" / Publishable key vào SUPABASE_ANON_KEY bên dưới.
      (Tuyệt đối KHÔNG dùng service_role key ở phía trình duyệt!)
   2. Vào SQL Editor trên Supabase Dashboard -> mở file `supabase_setup.sql`
      trong dự án này, dán toàn bộ và bấm RUN để tạo bảng `player_saves` + RLS.
   3. Vào Authentication -> Email Templates -> Magic Link (hoặc Email OTP):
      - Đảm bảo nội dung email có mã 6 chữ số `{{ .Token }}`, ví dụ:
        "Mã xác thực đăng nhập Pokémon 3D của bạn là: {{ .Token }}"
   ========================================================================== */

const SUPABASE_URL = "https://dsuvgtepsxyilofwpmvx.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_v2y8etAmQrZids0MsBZyLQ_fBHklh75";

window.SUPABASE_CONFIG = {
  SUPABASE_URL,
  SUPABASE_ANON_KEY
};
