/* ==========================================================================
   V125: LOCAL-ONLY SAVE COMPATIBILITY STUB (NO CLOUD AUTH / NO SUPABASE SYNC)
   - Đã gỡ bỏ hoàn toàn Đăng nhập Gmail OTP & Đồng bộ Đám mây (Cloud Sync).
   - Game lưu 100% cục bộ vào IndexedDB + localStorage (3 Slot) và chuyển máy
     qua Mã Save (Base64 / JSON) & File .json.
   - Không gửi bất kỳ request mạng nào đến Supabase, không hiển thị lỗi đồng bộ.
   ========================================================================== */

(function () {
  "use strict";

  const state = {
    client: null,
    configured: false,
    user: null,
    mode: "local",
    syncStatus: "local",
    lastSyncError: "",
    lastSyncedAt: 0,
    isApplyingCloud: false,
    isBusy: false
  };

  const noop = () => {};
  const resolveFalse = async () => false;
  const resolveNull = async () => null;
  const resolveEmptyList = async () => ({ ok: false, data: [] });

  window.CloudSync = {
    version: "1.2.5-local",
    enabled: false,
    state,
    init: resolveFalse,
    getClient: () => null,
    getUser: () => null,
    isAuthenticated: () => false,
    getSession: resolveNull,
    signInWithOtp: resolveFalse,
    verifyOtp: resolveFalse,
    signOut: resolveFalse,
    syncToCloud: resolveFalse,
    scheduleCloudSave: noop,
    pushToCloudNow: resolveFalse,
    pullFromCloudNow: resolveFalse,
    listCloudBackups: resolveEmptyList,
    createCloudBackup: resolveNull,
    restoreCloudBackup: resolveFalse,
    openAuthModal: () => {
      if (typeof hienThongBaoNoi === "function") {
        hienThongBaoNoi("💾 Game lưu tự động trên máy! Hãy dùng Xuất/Nhập Mã Save hoặc File .json để sao lưu & chuyển máy.");
      }
    },
    closeAuthModal: noop,
    renderStartCard: noop,
    renderHudPill: noop,
    renderDrawerBar: noop,
    renderSettingsRow: noop,
    renderAll: noop
  };
})();
