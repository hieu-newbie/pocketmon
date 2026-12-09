/* ==========================================================================
   V97: SUPABASE GMAIL OTP AUTHENTICATION & TWO-WAY CLOUD SAVE (CLOUD SYNC)
   - Đăng nhập / Khôi phục bằng Gmail qua mã OTP 6 chữ số (signInWithOtp / verifyOtp)
   - Chế độ Chơi Khách (Guest) lưu cục bộ IndexedDB + localStorage, hỗ trợ liên kết & gộp sau
   - Tự động tải/khôi phục bản lưu từ bảng `player_saves` (RLS theo auth.uid())
   - Debounced Cloud Auto-Save (3 giây) + trạng thái HUD `☁️ Đã đồng bộ Gmail` + Đăng xuất sạch
   ========================================================================== */

(function () {
  "use strict";

  const CLOUD_TABLE = "player_saves";
  const CLOUD_SAVE_DEBOUNCE_MS = 3000;
  const OTP_RESEND_SECONDS = 60;
  const GUEST_PREF_KEY = "qv3d_cloud_guest_collapsed_v1";

  const state = {
    client: null,
    configured: false,
    user: null,          // { id, email }
    mode: "guest",       // "guest" | "authenticated"
    authTab: "gmail",    // "gmail" | "guest" (cho card màn Start)
    authMethod: "password", // "password" | "otp"
    passwordMode: "signin", // "signin" | "signup"
    step: "email",       // "email" | "otp"
    pendingEmail: "",
    resendRemaining: 0,
    resendTimer: null,
    syncStatus: "idle",  // "idle" | "syncing" | "synced" | "offline" | "error"
    lastSyncError: "",
    lastSyncedAt: 0,
    saveVersion: 1,
    saveDebounceTimer: null,
    isApplyingCloud: false,
    isBusy: false,
    _inFlightSignInUid: null,
    authMessage: { text: "", tone: "" },
    pendingGuestLinkSnapshot: null, // Snapshot dữ liệu Guest cục bộ khi người chơi bấm Liên kết Gmail
    pendingMergeCloudData: null,
    pendingConflictLocalBundle: null,
    pendingConflictCloudBundle: null,
    pendingConflictMeta: null
  };

  // ==================== TIỆN ÍCH AN TOÀN ====================
  function safeToast(msg) {
    if (typeof hienThongBaoNoi === "function") hienThongBaoNoi(msg);
  }
  function safeSfx(id) {
    if (typeof phatAmThanh === "function") phatAmThanh(id);
  }
  function escHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function isConfiguredUrlKey(url, key) {
    if (!url || !key) return false;
    if (typeof url !== "string" || typeof key !== "string") return false;
    if (url.includes("YOUR_PROJECT_REF") || key.includes("YOUR_SUPABASE_ANON_KEY")) return false;
    return /^https?:\/\/.+/.test(url.trim()) && key.trim().length >= 20;
  }

  function initSupabaseClient() {
    if (state.client) return state.client;
    const cfg = window.SUPABASE_CONFIG || {
      SUPABASE_URL: typeof SUPABASE_URL !== "undefined" ? SUPABASE_URL : "",
      SUPABASE_ANON_KEY: typeof SUPABASE_ANON_KEY !== "undefined" ? SUPABASE_ANON_KEY : ""
    };
    state.configured = isConfiguredUrlKey(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    if (!state.configured) return null;
    if (typeof window.supabase !== "undefined" && typeof window.supabase.createClient === "function") {
      try {
        state.client = window.supabase.createClient(cfg.SUPABASE_URL.trim(), cfg.SUPABASE_ANON_KEY.trim(), {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true
          }
        });
        return state.client;
      } catch (e) {
        console.warn("[CloudSync] Lỗi khởi tạo Supabase Client:", e);
        return null;
      }
    }
    return null;
  }

  function gmailAccountIdForUser(userId) {
    const clean = String(userId || "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 12);
    return "GMAIL-" + (clean || "USER");
  }

  function validateEmail(raw) {
    const email = String(raw || "").trim().toLowerCase();
    const ok = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
    return { email, ok, isGmail: email.endsWith("@gmail.com") };
  }

  function formatSyncTime(ts) {
    if (!ts) return "Chưa đồng bộ";
    try {
      return new Date(ts).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    } catch (_) {
      return "Vừa xong";
    }
  }

  // ==================== ĐÓNG GÓI & KHÔI PHỤC DỮ LIỆU CLOUD ====================
  function hasAnyLocalSaveData() {
    if (typeof StorageManager === "undefined") return false;
    try {
      if (typeof khoaAutoSave === "function" && StorageManager.readKeySync(khoaAutoSave())) return true;
      for (const s of [1, 2, 3]) {
        if (typeof khoaSlot === "function" && StorageManager.readKeySync(khoaSlot(s))) return true;
      }
      if (typeof TRANG_THAI !== "undefined" && Array.isArray(TRANG_THAI.doiHinh) && TRANG_THAI.doiHinh.length > 0) return true;
    } catch (_) {}
    return false;
  }

  function captureCurrentAccountBundle() {
    if (typeof StorageManager === "undefined") return null;
    const bundle = {
      schemaVersion: 1,
      exportedAt: Date.now(),
      lastSlot: 1,
      autosave: null,
      slots: {},
      meta: null,
      settings: null
    };
    try {
      // Nếu đang trong game -> cập nhật snapshot tươi nhất trước khi đóng gói
      if (
        typeof TRANG_THAI !== "undefined" &&
        Array.isArray(TRANG_THAI.doiHinh) &&
        TRANG_THAI.doiHinh.length > 0 &&
        typeof taoDuLieuLuuHienTai === "function"
      ) {
        const curSlot = TRANG_THAI.oLuuHienTai || 1;
        const freshPayload = { ...taoDuLieuLuuHienTai(), oLuuHienTai: curSlot };
        const packedFresh = StorageManager.packSave(freshPayload);
        bundle.autosave = packedFresh;
        bundle.slots[String(curSlot)] = packedFresh;
        bundle.lastSlot = curSlot;
      }

      if (!bundle.autosave && typeof khoaAutoSave === "function") {
        bundle.autosave = StorageManager.readKeySync(khoaAutoSave()) || null;
      }
      [1, 2, 3].forEach(s => {
        if (!bundle.slots[String(s)] && typeof khoaSlot === "function") {
          const val = StorageManager.readKeySync(khoaSlot(s));
          if (val) bundle.slots[String(s)] = val;
        }
      });
      if (typeof khoaOGanNhat === "function") {
        const ls = Number(localStorage.getItem(khoaOGanNhat()));
        if ([1, 2, 3].includes(ls)) bundle.lastSlot = ls;
      }
      if (typeof StorageManager.readMetaIndex === "function") {
        bundle.meta = StorageManager.readMetaIndex();
      }
      if (typeof CAI_DAT !== "undefined") {
        bundle.settings = { ...CAI_DAT };
      }
    } catch (e) {
      console.warn("[CloudSync] Lỗi đóng gói bản lưu:", e);
    }
    return bundle;
  }

  function bundleHasProgress(bundle) {
    if (!bundle || typeof bundle !== "object") return false;
    if (typeof bundle.autosave === "string" && bundle.autosave.length > 10) return true;
    if (bundle.slots && typeof bundle.slots === "object") {
      return ["1", "2", "3"].some(k => typeof bundle.slots[k] === "string" && bundle.slots[k].length > 10);
    }
    return false;
  }

  function formatPlayTimeShort(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    if (s < 60) return `${s} giây`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m} phút`;
    const h = Math.floor(m / 60);
    const remM = m % 60;
    return remM > 0 ? `${h}g ${remM}p` : `${h} giờ`;
  }

  function inspectBundleMetrics(bundle, fallbackUpdatedAtIso) {
    const out = {
      hasSave: false,
      updatedAt: 0,
      saveVersion: 0,
      level: 1,
      totalPlayTime: 0,
      gold: 0,
      partyCount: 0,
      pcCount: 0,
      mapsUnlocked: 1,
      trainerName: "Huấn luyện viên",
      score: 0,
      isBlank: true
    };
    if (!bundle || typeof bundle !== "object") return out;
    const candidates = [];
    if (typeof bundle.autosave === "string" && bundle.autosave.length > 10) candidates.push(bundle.autosave);
    if (bundle.slots && typeof bundle.slots === "object") {
      ["1", "2", "3"].forEach(k => {
        if (typeof bundle.slots[k] === "string" && bundle.slots[k].length > 10) candidates.push(bundle.slots[k]);
      });
    }
    let bestInfo = null;
    for (let i = 0; i < candidates.length; i++) {
      const info = (typeof StorageManager !== "undefined" && typeof StorageManager.inspectRawSave === "function")
        ? StorageManager.inspectRawSave(candidates[i])
        : null;
      if (info) {
        out.hasSave = true;
        if (!info.isBlank) out.isBlank = false;
        if (
          !bestInfo ||
          (!info.isBlank && bestInfo.isBlank) ||
          (info.isBlank === bestInfo.isBlank && (
            info.saveVersion > bestInfo.saveVersion ||
            (info.saveVersion === bestInfo.saveVersion && info.updatedAt > bestInfo.updatedAt) ||
            (info.saveVersion === bestInfo.saveVersion && info.updatedAt === bestInfo.updatedAt && info.score > bestInfo.score)
          ))
        ) {
          bestInfo = info;
        }
      }
    }
    if (bestInfo) {
      out.updatedAt = bestInfo.updatedAt || 0;
      out.saveVersion = bestInfo.saveVersion || 0;
      out.level = bestInfo.level || 1;
      out.totalPlayTime = bestInfo.totalPlayTime || 0;
      out.gold = bestInfo.gold || 0;
      out.trainerName = bestInfo.trainerName || "Huấn luyện viên";
      out.score = bestInfo.score || 0;
      if (bestInfo.hl) {
        out.partyCount = Array.isArray(bestInfo.hl.doiHinh) ? bestInfo.hl.doiHinh.length : 0;
        out.pcCount = Array.isArray(bestInfo.hl.pcStorage) ? bestInfo.hl.pcStorage.length : 0;
        out.mapsUnlocked = Math.max(1, Number(bestInfo.hl.unlockedMapCount) || (Array.isArray(bestInfo.hl.banDoDaMo) ? bestInfo.hl.banDoDaMo.length : 1));
      }
    }
    const expTs = Number(bundle.exportedAt) || 0;
    const isoTs = fallbackUpdatedAtIso ? (new Date(fallbackUpdatedAtIso).getTime() || 0) : 0;
    if (!out.updatedAt) out.updatedAt = Math.max(expTs, isoTs);
    return out;
  }

  // V117: Kiểm tra 2 bản lưu Đám mây và Trên Máy có thực sự khác biệt tiến độ/phiên bản không (tránh ghi đè âm thầm)
  function hasSaveConflict(localM, cloudM) {
    if (!localM || !cloudM) return false;
    if (!localM.hasSave || !cloudM.hasSave) return false;
    if (localM.isBlank || cloudM.isBlank) return false;
    const sameCore =
      localM.saveVersion === cloudM.saveVersion &&
      localM.level === cloudM.level &&
      localM.gold === cloudM.gold &&
      localM.score === cloudM.score &&
      Math.abs(localM.totalPlayTime - cloudM.totalPlayTime) < 15 &&
      Math.abs(localM.updatedAt - cloudM.updatedAt) <= 5000;
    return !sameCore;
  }

  function applyBundleToActiveNamespace(bundle) {
    if (!bundle || typeof bundle !== "object" || typeof StorageManager === "undefined") return false;
    state.isApplyingCloud = true;
    let restoredAny = false;
    let bestSaveObj = null;
    let bestSlot = Number(bundle.lastSlot) || 1;

    try {
      const prevSilent = true;
      // Ghi tất cả 3 Save Slots vào đúng namespace hiện tại (IndexedDB + cache nhẹ)
      [1, 2, 3].forEach(s => {
        const raw = bundle.slots && bundle.slots[String(s)];
        if (typeof raw === "string" && raw.length > 10 && typeof khoaSlot === "function") {
          let parsedObj = null;
          try {
            const p = StorageManager.parseSafe(raw);
            parsedObj = (typeof xacThucVaChuanHoaDuLieuLuu === "function") ? xacThucVaChuanHoaDuLieuLuu(p) : p;
          } catch (_) {}
          StorageManager.writeDual(khoaSlot(s), raw, khoaSlot(s) + "_bak", parsedObj, s);
          if (parsedObj) {
            restoredAny = true;
            if (s === bestSlot || !bestSaveObj) {
              bestSaveObj = parsedObj;
              if (!bestSlot) bestSlot = s;
            }
          }
        }
      });

      // Ghi autosave chính
      if (typeof bundle.autosave === "string" && bundle.autosave.length > 10 && typeof khoaAutoSave === "function") {
        let parsedAuto = null;
        try {
          const p = StorageManager.parseSafe(bundle.autosave);
          parsedAuto = (typeof xacThucVaChuanHoaDuLieuLuu === "function") ? xacThucVaChuanHoaDuLieuLuu(p) : p;
          if (parsedAuto && p && p.oLuuHienTai) bestSlot = Number(p.oLuuHienTai) || bestSlot;
        } catch (_) {}
        StorageManager.writeDual(khoaAutoSave(), bundle.autosave, khoaAutoSaveBak(), parsedAuto, bestSlot);
        if (parsedAuto) {
          bestSaveObj = parsedAuto;
          restoredAny = true;
        }
      }

      if ([1, 2, 3].includes(bestSlot) && typeof khoaOGanNhat === "function") {
        try { localStorage.setItem(khoaOGanNhat(), String(bestSlot)); } catch (_) {}
      }

      if (bundle.settings && typeof CAI_DAT !== "undefined") {
        Object.assign(CAI_DAT, bundle.settings);
        if (typeof luuCaiDat === "function") luuCaiDat();
        if (typeof apDungCaiDatNgay === "function") apDungCaiDatNgay(false);
      }

      if (bestSaveObj && typeof apDungDuLieuLuuVaoGame === "function") {
        apDungDuLieuLuuVaoGame(bestSaveObj, bestSlot);
        if (bestSaveObj.nhanVat && bestSaveObj.nhanVat.ten && typeof window.AccountManager !== "undefined") {
          window.AccountManager.setTrainerName(bestSaveObj.nhanVat.ten, true);
        }
      }

      if (typeof capNhatMenuChinh === "function") capNhatMenuChinh();
      if (typeof capNhatThongTinNutTiepTucV65 === "function") capNhatThongTinNutTiepTucV65();
      if (typeof capNhatKhuTaiKhoanCaiDat === "function") capNhatKhuTaiKhoanCaiDat();

      if (restoredAny && bestSaveObj && typeof TRANG_THAI !== "undefined") {
        if (TRANG_THAI.manHienTai === "ban_do") {
          if (typeof dungBanDo3D === "function") dungBanDo3D(TRANG_THAI.banDoHienTai);
          if (typeof capNhatThanhTrangThaiBanDo === "function") capNhatThanhTrangThaiBanDo();
          if (typeof capNhatUiXeHoi === "function") capNhatUiXeHoi();
        }
      }
      void prevSilent;
    } catch (e) {
      console.warn("[CloudSync] Lỗi áp dụng bản lưu Cloud:", e);
    } finally {
      state.isApplyingCloud = false;
    }
    return restoredAny;
  }

  function switchActiveAccountInPlace(targetAccountId, trainerLabel) {
    if (typeof window.AccountManager === "undefined") return;
    const list = window.AccountManager.listAccounts();
    if (!list.some(a => a.id === targetAccountId)) {
      // Đăng ký namespace riêng cho tài khoản Gmail vào registry cục bộ
      try {
        const regKey = "qv3d_accounts_registry_v1";
        const reg = JSON.parse(localStorage.getItem(regKey) || '{"defaultAccountId":"","accounts":[]}');
        if (!Array.isArray(reg.accounts)) reg.accounts = [];
        if (!reg.accounts.some(a => a.id === targetAccountId)) {
          reg.accounts.push({
            id: targetAccountId,
            label: "Gmail Cloud",
            trainerName: trainerLabel || "Huấn luyện viên",
            createdAt: Date.now()
          });
          localStorage.setItem(regKey, JSON.stringify(reg));
        }
      } catch (_) {}
    }
    window.AccountManager.switchAccount(targetAccountId, { noReload: true, forceReload: false });
  }

  // ==================== ĐỒNG BỘ HAI CHIỀU VỚI SUPABASE ====================
  async function pushToCloudNow(overrideBundle) {
    if (!state.client || !state.user || state.isApplyingCloud) return false;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      state.syncStatus = "offline";
      renderAllCloudUi();
      return false;
    }
    const payload = overrideBundle || captureCurrentAccountBundle();
    if (!payload) return false;

    state.syncStatus = "syncing";
    renderAllCloudUi();
    try {
      const nowIso = new Date().toISOString();
      const { data: upData, error } = await state.client
        .from(CLOUD_TABLE)
        .upsert(
          {
            user_id: state.user.id,
            email: state.user.email,
            save_data: payload,
            updated_at: nowIso
          },
          { onConflict: "user_id" }
        )
        .select("save_version, updated_at")
        .maybeSingle();
      if (error) throw error;
      state.syncStatus = "synced";
      state.lastSyncError = "";
      state.lastSyncedAt = Date.now();
      if (upData && upData.save_version) state.saveVersion = Number(upData.save_version) || state.saveVersion;
      renderAllCloudUi();
      if (window.OnlineEcosystem && typeof window.OnlineEcosystem.onCloudSynced === "function") {
        window.OnlineEcosystem.onCloudSynced(state.user, payload);
      }
      return true;
    } catch (e) {
      console.warn("[CloudSync] Lỗi đồng bộ lên Supabase (giữ nguyên bản lưu cục bộ):", e);
      state.syncStatus = (typeof navigator !== "undefined" && !navigator.onLine) ? "offline" : "error";
      state.lastSyncError = (e && e.message) ? String(e.message) : "Không thể kết nối máy chủ Cloud";
      renderAllCloudUi();
      if (state.syncStatus === "error") {
        safeToast("⚠️ Đồng bộ Đám mây tạm thời thất bại (tiến trình vẫn an toàn trên máy). Bạn có thể thử lại trong Hồ sơ Online.");
      }
      return false;
    }
  }

  async function pullFromCloudNow() {
    if (!state.client || !state.user) return false;
    try {
      const { data, error } = await state.client
        .from(CLOUD_TABLE)
        .select("save_data, save_version, updated_at")
        .eq("user_id", state.user.id)
        .maybeSingle();
      if (error) throw error;
      if (data && data.save_data && bundleHasProgress(data.save_data)) {
        applyBundleToActiveNamespace(data.save_data);
        state.saveVersion = Number(data.save_version) || state.saveVersion;
        state.lastSyncedAt = data.updated_at ? new Date(data.updated_at).getTime() : Date.now();
        state.syncStatus = "synced";
        state.lastSyncError = "";
        renderAllCloudUi();
        return true;
      }
      return false;
    } catch (e) {
      console.warn("[CloudSync] Lỗi tải lại bản lưu Cloud:", e);
      return false;
    }
  }

  async function createCloudBackup(reason = "manual") {
    if (!state.client || !state.user) return { ok: false, error: "Chưa đăng nhập tài khoản." };
    await pushToCloudNow();
    try {
      const { data, error } = await state.client.rpc("save_create_backup_snapshot", { p_reason: String(reason || "manual") });
      if (error) throw error;
      return { ok: true, id: data };
    } catch (e) {
      return { ok: false, error: (e && e.message) ? e.message : "Chưa chạy SQL Phase 3 trên Supabase." };
    }
  }

  async function listCloudBackups() {
    if (!state.client || !state.user) return { ok: false, items: [], error: "Chưa đăng nhập tài khoản." };
    try {
      const { data, error } = await state.client
        .from("player_save_backups")
        .select("id, save_version, reason, created_at")
        .eq("user_id", state.user.id)
        .order("created_at", { ascending: false })
        .limit(5);
      if (error) throw error;
      return { ok: true, items: data || [] };
    } catch (e) {
      return { ok: false, items: [], error: (e && e.message) ? e.message : "Bảng backup chưa sẵn sàng." };
    }
  }

  async function restoreCloudBackup(backupId) {
    if (!state.client || !state.user || !backupId) return { ok: false, error: "Thiếu thông tin bản sao lưu." };
    try {
      const { data, error } = await state.client
        .from("player_save_backups")
        .select("id, save_version, save_data")
        .eq("id", backupId)
        .eq("user_id", state.user.id)
        .maybeSingle();
      if (error) throw error;
      if (!data || !data.save_data) return { ok: false, error: "Không tìm thấy bản sao lưu này." };
      applyBundleToActiveNamespace(data.save_data);
      await pushToCloudNow(data.save_data);
      return { ok: true, version: data.save_version };
    } catch (e) {
      return { ok: false, error: (e && e.message) ? e.message : "Không thể khôi phục bản sao lưu." };
    }
  }

  // ==================== ĐĂNG KÝ / ĐĂNG NHẬP EMAIL + MẬT KHẨU (SUPABASE AUTH) ====================
  async function signUpWithPassword(rawEmail, rawPassword, rawDisplayName) {
    if (state.isBusy) return;
    const { email, ok } = validateEmail(rawEmail);
    const pwd = String(rawPassword || "");
    const displayName = String(rawDisplayName || "").trim().slice(0, 24);
    if (!ok) {
      setAuthMessage("❌ Vui lòng nhập địa chỉ Email hợp lệ.", "error");
      safeSfx("bat_that_bai"); return;
    }
    if (pwd.length < 6) {
      setAuthMessage("❌ Mật khẩu phải có ít nhất 6 ký tự (được mã hóa bảo mật trên máy chủ Supabase).", "error");
      safeSfx("bat_that_bai"); return;
    }
    const client = initSupabaseClient();
    if (!client) {
      setAuthMessage("⚠️ Chưa cấu hình Supabase trong supabase-config.js.", "warn");
      return;
    }
    state.isBusy = true;
    setAuthMessage("🔐 Đang tạo tài khoản an toàn...", "");
    renderAllCloudUi();
    try {
      const guestSnap = hasAnyLocalSaveData() ? captureCurrentAccountBundle() : null;
      const { data, error } = await client.auth.signUp({
        email,
        password: pwd,
        options: displayName ? { data: { display_name_hint: displayName } } : undefined
      });
      if (error) throw error;
      if (data && data.session && data.user) {
        state.pendingEmail = email;
        safeSfx("len_cap");
        setAuthMessage("✅ Đăng ký & đăng nhập thành công!", "ok");
        await handleSignedInUser(data.user, {
          fromLogin: true,
          allowMergePrompt: Boolean(guestSnap),
          guestBundleSnapshot: guestSnap
        });
      } else {
        state.pendingEmail = email;
        safeSfx("ting");
        setAuthMessage(`📩 Đã tạo tài khoản ${email}! Vui lòng kiểm tra hộp thư xác nhận Email rồi bấm Đăng nhập.`, "ok");
      }
    } catch (e) {
      const m = (e && e.message) ? e.message : "Không thể đăng ký tài khoản.";
      setAuthMessage("❌ Lỗi đăng ký: " + m, "error");
      safeSfx("bat_that_bai");
    } finally {
      state.isBusy = false;
      renderAllCloudUi();
    }
  }

  async function signInWithPassword(rawEmail, rawPassword) {
    if (state.isBusy) return;
    const { email, ok } = validateEmail(rawEmail);
    const pwd = String(rawPassword || "");
    if (!ok) {
      setAuthMessage("❌ Vui lòng nhập địa chỉ Email hợp lệ.", "error");
      safeSfx("bat_that_bai"); return;
    }
    if (pwd.length < 6) {
      setAuthMessage("❌ Vui lòng nhập mật khẩu (tối thiểu 6 ký tự).", "error");
      safeSfx("bat_that_bai"); return;
    }
    const client = initSupabaseClient();
    if (!client) {
      setAuthMessage("⚠️ Chưa cấu hình Supabase trong supabase-config.js.", "warn");
      return;
    }
    state.isBusy = true;
    setAuthMessage("🔐 Đang xác thực tài khoản...", "");
    renderAllCloudUi();
    try {
      const guestSnap = hasAnyLocalSaveData() ? captureCurrentAccountBundle() : null;
      const { data, error } = await client.auth.signInWithPassword({ email, password: pwd });
      if (error) throw error;
      if (data && data.user) {
        state.pendingEmail = email;
        safeSfx("len_cap");
        setAuthMessage("✅ Đăng nhập thành công!", "ok");
        await handleSignedInUser(data.user, {
          fromLogin: true,
          allowMergePrompt: Boolean(guestSnap),
          guestBundleSnapshot: guestSnap
        });
      }
    } catch (e) {
      const m = (e && e.message) ? e.message : "Sai email hoặc mật khẩu.";
      setAuthMessage("❌ Đăng nhập thất bại: " + m, "error");
      safeSfx("bat_that_bai");
    } finally {
      state.isBusy = false;
      renderAllCloudUi();
    }
  }

  function scheduleCloudSave() {
    if (state.isApplyingCloud || !state.client || !state.user || state.mode !== "authenticated") return;
    if (state.saveDebounceTimer) clearTimeout(state.saveDebounceTimer);
    state.syncStatus = "syncing";
    renderAllCloudUi();
    state.saveDebounceTimer = setTimeout(() => {
      state.saveDebounceTimer = null;
      pushToCloudNow();
    }, CLOUD_SAVE_DEBOUNCE_MS);
  }

  async function handleSignedInUser(user, opts = {}) {
    if (!user || !user.id) return;
    if (state._inFlightSignInUid === user.id) return;
    state._inFlightSignInUid = user.id;
    state.user = { id: user.id, email: user.email || "" };
    state.mode = "authenticated";
    state.step = "email";
    state.syncStatus = "syncing";
    clearResendCountdown();

    // Chụp bản lưu Khách cục bộ trước khi chuyển sang namespace riêng của Gmail
    const guestBundle = opts.guestBundleSnapshot || (opts.allowMergePrompt && hasAnyLocalSaveData() ? captureCurrentAccountBundle() : null);
    const gmailAccId = gmailAccountIdForUser(user.id);
    const emailPrefix = (user.email || "HLV").split("@")[0].slice(0, 14);
    switchActiveAccountInPlace(gmailAccId, emailPrefix);
    if (typeof StorageManager !== "undefined" && typeof StorageManager.hydrateAccountFromIDB === "function") {
      await StorageManager.hydrateAccountFromIDB();
    }

    renderAllCloudUi();
    closeCloudAuthModal();
    if (window.OnlineEcosystem && typeof window.OnlineEcosystem.onAuthChanged === "function") {
      try { window.OnlineEcosystem.onAuthChanged(state.user); } catch (_) {}
    }

    try {
      const { data, error } = await state.client
        .from(CLOUD_TABLE)
        .select("save_data, updated_at")
        .eq("user_id", user.id)
        .maybeSingle();

      if (error) throw error;

      const cloudData = data && data.save_data ? data.save_data : null;
      const cloudHasSave = bundleHasProgress(cloudData);
      const guestHasSave = bundleHasProgress(guestBundle);

      // Trường hợp 1: Người chơi vừa liên kết Gmail từ chế độ Khách có sẵn dữ liệu cục bộ
      if (opts.fromLogin && guestHasSave) {
        state.pendingGuestLinkSnapshot = guestBundle;
        state.pendingMergeCloudData = cloudHasSave ? cloudData : null;
        openMergeModal(user.email, cloudHasSave);
        return;
      }

      // Trường hợp 2: Tài khoản Gmail ĐÃ TỪNG CHƠI trước đó -> so sánh saveVersion, level, totalPlayTime & updatedAt cục bộ vs Cloud!
      const localAfterHydrate = captureCurrentAccountBundle();
      const localM = inspectBundleMetrics(localAfterHydrate, null);
      const cloudM = inspectBundleMetrics(cloudData, data && data.updated_at);

      if (cloudHasSave) {
        // V117: Bảo vệ chống ghi đè tiến độ cao bằng tiến độ thấp — nếu cả Đám mây và Máy đều có tiến độ thật và khác nhau, hiện hộp thoại để người chơi tự chọn!
        if (hasSaveConflict(localM, cloudM)) {
          openCloudConflictModal(user.email, localM, cloudM, localAfterHydrate, cloudData);
          return;
        }
        // Không bao giờ để bản Đám mây trống Lv.1 đè lên bản cục bộ đã có tiến độ thực tế
        if (localM.hasSave && !localM.isBlank && cloudM.isBlank) {
          await pushToCloudNow(localAfterHydrate);
          renderAllCloudUi();
          return;
        }
        applyBundleToActiveNamespace(cloudData);
        state.syncStatus = "synced";
        state.lastSyncedAt = data.updated_at ? new Date(data.updated_at).getTime() : Date.now();
        renderAllCloudUi();
        if (typeof TRANG_THAI !== "undefined" && TRANG_THAI.doiHinh.length > 0 && typeof chuyenMan === "function") {
          if (TRANG_THAI.manHienTai !== "ban_do" || opts.fromLogin) {
            chuyenMan("ban_do");
          }
          if (typeof capNhatThanhTrangThaiBanDo === "function") capNhatThanhTrangThaiBanDo();
          if (typeof capNhatUiXeHoi === "function") capNhatUiXeHoi();
        }
        if (opts.fromLogin) {
          safeSfx("len_cap");
          safeToast(`🎉 Đã khôi phục dữ liệu tài khoản ${user.email}!`);
        }
        return;
      }

      // Trường hợp 3: Tài khoản Gmail chưa có bản ghi Cloud -> chỉ đẩy bản cục bộ nếu có, tuyệt đối không đẩy bản rỗng đè
      const initBundle = localM.hasSave ? localAfterHydrate : {
        schemaVersion: 1,
        exportedAt: Date.now(),
        lastSlot: 1,
        autosave: null,
        slots: {},
        meta: null
      };
      await pushToCloudNow(initBundle);
      if (opts.fromLogin) {
        safeSfx("ting");
        safeToast(`☁️ Chào mừng ${user.email}! Đã khởi tạo kho lưu Đám mây thành công.`);
      }
    } catch (e) {
      console.warn("[CloudSync] Lỗi truy vấn player_saves:", e);
      state.syncStatus = "error";
      renderAllCloudUi();
      if (opts.fromLogin) {
        safeToast("⚠️ Đã đăng nhập Gmail nhưng chưa đọc được bảng player_saves (kiểm tra supabase_setup.sql).");
      }
    } finally {
      state._inFlightSignInUid = null;
    }
  }

  // ==================== LUỒNG GỬI & XÁC NHẬN MÃ OTP 6 CHỮ SỐ ====================
  function startResendCountdown() {
    clearResendCountdown();
    state.resendRemaining = OTP_RESEND_SECONDS;
    updateResendButtons();
    state.resendTimer = setInterval(() => {
      state.resendRemaining = Math.max(0, state.resendRemaining - 1);
      updateResendButtons();
      if (state.resendRemaining <= 0) clearResendCountdown();
    }, 1000);
  }

  function clearResendCountdown() {
    if (state.resendTimer) {
      clearInterval(state.resendTimer);
      state.resendTimer = null;
    }
    state.resendRemaining = 0;
  }

  function updateResendButtons() {
    document.querySelectorAll("[data-cloud-resend]").forEach(btn => {
      if (state.resendRemaining > 0) {
        btn.disabled = true;
        btn.textContent = `⏳ Gửi lại mã (${state.resendRemaining}s)`;
      } else {
        btn.disabled = false;
        btn.textContent = "🔄 Gửi lại mã";
      }
    });
  }

  function setAuthMessage(text, tone = "") {
    state.authMessage = { text: text || "", tone: tone || "" };
    document.querySelectorAll("[data-cloud-msg]").forEach(el => {
      if (!text) {
        el.classList.add("an");
        el.textContent = "";
      } else {
        el.classList.remove("an", "error", "ok", "warn");
        if (tone) el.classList.add(tone);
        el.textContent = text;
      }
    });
  }

  async function sendOtp(rawEmail) {
    if (state.isBusy) return;
    const { email, ok } = validateEmail(rawEmail);
    if (!ok) {
      setAuthMessage("❌ Vui lòng nhập địa chỉ Gmail hợp lệ (ví dụ: tenban@gmail.com).", "error");
      safeSfx("bat_that_bai");
      return;
    }

    const client = initSupabaseClient();
    if (!client) {
      setAuthMessage(
        "⚠️ Chưa cấu hình Supabase! Hãy dán SUPABASE_URL và SUPABASE_ANON_KEY vào file supabase-config.js (và chạy supabase_setup.sql) để gửi mã OTP thật tới Gmail.",
        "warn"
      );
      safeSfx("bat_that_bai");
      return;
    }

    state.isBusy = true;
    setAuthMessage("📩 Đang gửi mã xác thực 6 số tới " + email + "...", "");
    renderAllCloudUi();

    try {
      const redirectUrl = (typeof window !== "undefined" && window.location && window.location.origin && window.location.origin !== "null")
        ? (window.location.origin + window.location.pathname)
        : undefined;
      const { error } = await client.auth.signInWithOtp({
        email: email,
        options: {
          shouldCreateUser: true,
          ...(redirectUrl ? { emailRedirectTo: redirectUrl } : {})
        }
      });
      if (error) throw error;

      state.pendingEmail = email;
      state.step = "otp";
      startResendCountdown();
      safeSfx("ting");
      setAuthMessage(`✅ Đã gửi tới ${email}! Nhập mã OTP 6 số (hoặc bấm trực tiếp nút "Sign in" trong Gmail nếu chưa gắn SMTP).`, "ok");
    } catch (e) {
      const errMsg = (e && e.message) ? e.message : "Không thể gửi mã xác thực.";
      setAuthMessage("❌ Lỗi gửi mã OTP: " + errMsg, "error");
      safeSfx("bat_that_bai");
    } finally {
      state.isBusy = false;
      renderAllCloudUi();
      if (state.step === "otp") {
        setTimeout(() => {
          const inp = document.querySelector("#modal-cloud-auth:not(.an) [data-cloud-otp-input]") ||
            document.querySelector("#cloud-start-card [data-cloud-otp-input]");
          if (inp) inp.focus();
        }, 80);
      }
    }
  }

  async function verifyOtp(rawToken) {
    if (state.isBusy) return;
    const rawStr = String(rawToken || "").trim();
    let isMagicUrl = false;
    let isSessionHash = false;
    let hashAccessToken = "";
    let hashRefreshToken = "";
    let tokenHash = "";
    let magicType = "magiclink";
    if (/^https?:\/\//i.test(rawStr) || rawStr.includes("token=") || rawStr.includes("access_token=")) {
      try {
        const u = new URL(rawStr);
        const t = u.searchParams.get("token") || u.searchParams.get("token_hash") || "";
        const tp = u.searchParams.get("type") || "magiclink";
        if (t && t.length >= 16) {
          isMagicUrl = true;
          tokenHash = t;
          magicType = tp === "signup" ? "signup" : (tp === "email" ? "email" : "magiclink");
        } else if (u.hash && u.hash.includes("access_token=")) {
          const hp = new URLSearchParams(u.hash.replace(/^#/, ""));
          const at = hp.get("access_token") || "";
          const rt = hp.get("refresh_token") || "";
          if (at && rt) {
            isSessionHash = true;
            hashAccessToken = at;
            hashRefreshToken = rt;
          }
        }
      } catch (_) {}
    }

    const token = rawStr.replace(/\D/g, "").slice(0, 8);
    if (!isMagicUrl && !isSessionHash && (token.length < 6 || token.length > 8)) {
      setAuthMessage("❌ Vui lòng nhập mã xác thực 6–8 số (hoặc dán nguyên link 'Sign in' từ Gmail).", "error");
      safeSfx("bat_that_bai");
      return;
    }
    const email = state.pendingEmail;
    if (!isMagicUrl && !isSessionHash && !email) {
      state.step = "email";
      renderAllCloudUi();
      return;
    }

    const client = initSupabaseClient();
    if (!client) {
      setAuthMessage("⚠️ Supabase chưa được cấu hình trong supabase-config.js.", "warn");
      return;
    }

    // Chụp bản lưu Khách cục bộ trước khi verifyOtp nếu đang ở chế độ Khách
    const guestSnap = (state.mode === "guest" && hasAnyLocalSaveData()) ? captureCurrentAccountBundle() : null;

    state.isBusy = true;
    setAuthMessage((isMagicUrl || isSessionHash) ? "🔐 Đang xác thực liên kết đăng nhập Gmail..." : "🔐 Đang xác thực mã OTP 6 số...", "");
    renderAllCloudUi();

    try {
      let authRes;
      if (isSessionHash) {
        authRes = await client.auth.setSession({ access_token: hashAccessToken, refresh_token: hashRefreshToken });
      } else {
        const verifyPayload = isMagicUrl
          ? { token_hash: tokenHash, type: magicType }
          : { email: email, token: token, type: "email" };
        authRes = await client.auth.verifyOtp(verifyPayload);
      }
      const { data, error } = authRes;
      if (error) throw error;
      if (!data || !data.user) throw new Error("Không nhận được thông tin phiên đăng nhập.");

      state.isBusy = false;
      setAuthMessage("", "");
      await handleSignedInUser(data.user, {
        fromLogin: true,
        allowMergePrompt: Boolean(guestSnap),
        guestBundleSnapshot: guestSnap
      });
    } catch (e) {
      state.isBusy = false;
      const errMsg = (e && e.message) ? e.message : "Mã OTP hoặc liên kết không đúng / đã hết hạn.";
      setAuthMessage("❌ Xác thực thất bại: " + errMsg, "error");
      safeSfx("bat_that_bai");
      renderAllCloudUi();
    }
  }

  async function signOut() {
    if (state.isBusy) return;
    state.isBusy = true;
    try {
      // Đẩy bản lưu cuối cùng lên Cloud trước khi đăng xuất (nếu có mạng)
      if (state.saveDebounceTimer) {
        clearTimeout(state.saveDebounceTimer);
        state.saveDebounceTimer = null;
        await pushToCloudNow();
      }
      if (state.client) {
        try { await state.client.auth.signOut(); } catch (_) {}
      }
      // Dọn sạch dữ liệu tạm của tài khoản Gmail vừa đăng xuất trên máy hiện tại để không lẫn với người dùng kế tiếp
      if (typeof xoaToanBoDuLieuCucBo === "function") {
        xoaToanBoDuLieuCucBo();
      }
      state.user = null;
      state.mode = "guest";
      state.step = "email";
      state.pendingEmail = "";
      state.syncStatus = "idle";
      state.lastSyncedAt = 0;
      clearResendCountdown();

      // Trở về hồ sơ Khách mặc định sạch của thiết bị & về màn hình Start
      if (typeof window.AccountManager !== "undefined") {
        window.AccountManager.switchAccount(window.AccountManager.getDeviceDefaultId(), { noReload: true });
      }
      if (typeof StorageManager !== "undefined" && typeof StorageManager.hydrateAccountFromIDB === "function") {
        await StorageManager.hydrateAccountFromIDB();
      }
      if (typeof TRANG_THAI !== "undefined") {
        TRANG_THAI.doiHinh = [];
      }
      if (typeof dongTatCaModal === "function") dongTatCaModal();
      if (typeof chuyenMan === "function") chuyenMan("menu_chinh");
      if (typeof capNhatMenuChinh === "function") capNhatMenuChinh();
      if (typeof capNhatKhuTaiKhoanCaiDat === "function") capNhatKhuTaiKhoanCaiDat();
      if (window.OnlineEcosystem && typeof window.OnlineEcosystem.onAuthChanged === "function") {
        try { window.OnlineEcosystem.onAuthChanged(null); } catch (_) {}
      }
      safeSfx("bam_nut");
      safeToast("🚪 Đã đăng xuất Gmail & dọn sạch phiên trên máy này!");
    } finally {
      state.isBusy = false;
      renderAllCloudUi();
    }
  }

  // ==================== HỘP THOẠI GỘP DỮ LIỆU KHÁCH -> GMAIL ====================
  function openMergeModal(email, cloudHasSave) {
    ensureCloudModals();
    const modal = document.getElementById("modal-cloud-merge");
    const desc = document.getElementById("cloud-merge-desc");
    const btnCloud = document.getElementById("btn-cloud-merge-use-cloud");
    const btnPush = document.getElementById("btn-cloud-merge-push");
    if (!modal || !desc) return;

    const localM = inspectBundleMetrics(state.pendingGuestLinkSnapshot, null);
    const cloudM = cloudHasSave ? inspectBundleMetrics(state.pendingMergeCloudData, null) : null;

    if (cloudHasSave && cloudM) {
      desc.innerHTML =
        `Tài khoản <strong>${escHtml(email)}</strong> đã có sẵn dữ liệu trên Đám mây, đồng thời máy này cũng có dữ liệu <strong>Chơi Khách</strong>.<br><br>` +
        `• <strong>☁️ Đám mây:</strong> ${escHtml(cloudM.trainerName)} — <strong>Lv.${cloudM.level}</strong> • 🪙 ${cloudM.gold} • ⏱️ ${formatPlayTimeShort(cloudM.totalPlayTime)} • v${cloudM.saveVersion}<br>` +
        `• <strong>📱 Trên máy:</strong> ${escHtml(localM.trainerName)} — <strong>Lv.${localM.level}</strong> • 🪙 ${localM.gold} • ⏱️ ${formatPlayTimeShort(localM.totalPlayTime)} • v${localM.saveVersion}<br><br>` +
        `Vui lòng chọn bản lưu bạn muốn giữ lại:`;
      if (btnPush) btnPush.textContent = `📱 Bản lưu Trên Máy (Lv.${localM.level}) → Gộp lên Gmail`;
      if (btnCloud) btnCloud.textContent = `☁️ Bản lưu Đám mây (Lv.${cloudM.level})`;
    } else {
      desc.innerHTML =
        `Máy này đang có tiến trình <strong>Chơi Khách cục bộ</strong> (${escHtml(localM.trainerName)} — <strong>Lv.${localM.level}</strong>, 🪙 ${localM.gold}).<br><br>` +
        `Bạn có muốn <strong>gộp toàn bộ dữ liệu cục bộ</strong> (3 ô Save, Pokémon, xe hơi, nhà riêng, vàng) lên tài khoản <strong>${escHtml(email)}</strong> ngay bây giờ không?`;
      if (btnPush) btnPush.textContent = `📱 Gộp Bản lưu Trên Máy (Lv.${localM.level}) lên Gmail`;
      if (btnCloud) btnCloud.textContent = "✨ Không gộp (Bắt đầu mới trên Gmail)";
    }
    modal.classList.remove("an");
  }

  // ==================== V117: HỘP THOẠI GIẢI QUYẾT XUNG ĐỘT CLOUD VS MÁY (KHÔNG GHI ĐÈ ÂM THẦM) ====================
  function openCloudConflictModal(email, localM, cloudM, localBundle, cloudBundle) {
    ensureCloudModals();
    const modal = document.getElementById("modal-cloud-conflict");
    const desc = document.getElementById("cloud-conflict-desc");
    const btnCloud = document.getElementById("btn-cloud-conflict-use-cloud");
    const btnLocal = document.getElementById("btn-cloud-conflict-use-local");
    if (!modal || !desc || !btnCloud || !btnLocal) return;

    const lM = localM || inspectBundleMetrics(localBundle, null);
    const cM = cloudM || inspectBundleMetrics(cloudBundle, null);
    state.pendingConflictLocalBundle = localBundle || null;
    state.pendingConflictCloudBundle = cloudBundle || null;
    state.pendingConflictMeta = { email: email || (state.user && state.user.email) || "", localM: lM, cloudM: cM };

    const cloudRank = cM.level * 100000 + cM.saveVersion * 1000 + cM.totalPlayTime + cM.score;
    const localRank = lM.level * 100000 + lM.saveVersion * 1000 + lM.totalPlayTime + lM.score;
    const cloudRec = cloudRank >= localRank;

    desc.innerHTML =
      `Phát hiện <strong>Bản lưu Đám mây</strong>${email ? ` (${escHtml(email)})` : ""} và <strong>Bản lưu Trên Máy</strong> có tiến độ hoặc phiên bản khác nhau.<br>` +
      `Để tránh ghi đè mất tiến độ, hãy chọn bản lưu bạn muốn tiếp tục chơi:`;

    btnCloud.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;width:100%;">
        <strong style="font-size:13.5px;">☁️ Bản lưu Đám mây (Lv.${cM.level})</strong>
        ${cloudRec ? '<span style="font-size:10px;font-weight:900;background:#059669;color:#fff;padding:2px 6px;border-radius:999px;">⭐ Tiến độ cao hơn</span>' : ""}
      </div>
      <div style="font-size:11px;opacity:0.92;margin-top:3px;text-align:left;line-height:1.35;">
        👤 ${escHtml(cM.trainerName)} • 🪙 ${cM.gold} • ⏱️ ${formatPlayTimeShort(cM.totalPlayTime)} • v${cM.saveVersion} • ${formatSyncTime(cM.updatedAt)}
      </div>
    `;

    btnLocal.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;width:100%;">
        <strong style="font-size:13.5px;">📱 Bản lưu Trên Máy (Lv.${lM.level})</strong>
        ${!cloudRec ? '<span style="font-size:10px;font-weight:900;background:#059669;color:#fff;padding:2px 6px;border-radius:999px;">⭐ Tiến độ cao hơn</span>' : ""}
      </div>
      <div style="font-size:11px;opacity:0.92;margin-top:3px;text-align:left;line-height:1.35;">
        👤 ${escHtml(lM.trainerName)} • 🪙 ${lM.gold} • ⏱️ ${formatPlayTimeShort(lM.totalPlayTime)} • v${lM.saveVersion} • ${formatSyncTime(lM.updatedAt)}
      </div>
    `;

    if (typeof tamDungVongLap3D === "function") tamDungVongLap3D();
    modal.classList.remove("an");
  }

  async function resolveCloudConflict(choice) {
    const modal = document.getElementById("modal-cloud-conflict");
    if (modal) modal.classList.add("an");

    const localBundle = state.pendingConflictLocalBundle;
    const cloudBundle = state.pendingConflictCloudBundle;
    const meta = state.pendingConflictMeta || {};
    state.pendingConflictLocalBundle = null;
    state.pendingConflictCloudBundle = null;
    state.pendingConflictMeta = null;

    if (choice === "cloud" && cloudBundle) {
      applyBundleToActiveNamespace(cloudBundle);
      state.syncStatus = "synced";
      state.lastSyncedAt = Date.now();
      renderAllCloudUi();
      safeSfx("len_cap");
      const lv = (meta.cloudM && meta.cloudM.level) || 1;
      safeToast(`☁️ Đã nạp Bản lưu Đám mây (Lv.${lv}) thành công!`);
      if (typeof TRANG_THAI !== "undefined" && TRANG_THAI.doiHinh.length > 0 && typeof chuyenMan === "function") {
        if (TRANG_THAI.manHienTai !== "ban_do") chuyenMan("ban_do");
        else if (typeof batVongLap3D === "function") batVongLap3D();
      }
      return "cloud";
    }

    if (localBundle) {
      applyBundleToActiveNamespace(localBundle);
      if (state.client && state.user) {
        await pushToCloudNow(localBundle);
      }
      renderAllCloudUi();
      safeSfx("len_cap");
      const lv = (meta.localM && meta.localM.level) || 1;
      safeToast(`📱 Đã giữ Bản lưu Trên Máy (Lv.${lv}) & đồng bộ an toàn!`);
      if (typeof TRANG_THAI !== "undefined" && TRANG_THAI.doiHinh.length > 0 && typeof chuyenMan === "function") {
        if (TRANG_THAI.manHienTai !== "ban_do") chuyenMan("ban_do");
        else if (typeof batVongLap3D === "function") batVongLap3D();
      }
      return "local";
    }
    return null;
  }

  async function resolveGuestMerge(mergeLocalToGmail) {
    const modal = document.getElementById("modal-cloud-merge");
    if (modal) modal.classList.add("an");
    if (!state.user) return;

    const guestBundle = state.pendingGuestLinkSnapshot;
    const cloudData = state.pendingMergeCloudData;
    state.pendingGuestLinkSnapshot = null;
    state.pendingMergeCloudData = null;

    if (mergeLocalToGmail && guestBundle) {
      applyBundleToActiveNamespace(guestBundle);
      await pushToCloudNow(guestBundle);
      safeSfx("len_cap");
      safeToast(`☁️ Đã gộp dữ liệu cục bộ lên tài khoản ${state.user.email}!`);
      if (typeof TRANG_THAI !== "undefined" && TRANG_THAI.doiHinh.length > 0 && typeof chuyenMan === "function") {
        chuyenMan("ban_do");
      }
    } else if (cloudData) {
      applyBundleToActiveNamespace(cloudData);
      state.syncStatus = "synced";
      state.lastSyncedAt = Date.now();
      renderAllCloudUi();
      safeSfx("len_cap");
      safeToast(`🎉 Đã khôi phục dữ liệu tài khoản ${state.user.email}!`);
      if (typeof TRANG_THAI !== "undefined" && TRANG_THAI.doiHinh.length > 0 && typeof chuyenMan === "function") {
        chuyenMan("ban_do");
      }
    } else {
      const fresh = { schemaVersion: 1, exportedAt: Date.now(), lastSlot: 1, autosave: null, slots: {}, meta: null };
      await pushToCloudNow(fresh);
      if (typeof TRANG_THAI !== "undefined") TRANG_THAI.doiHinh = [];
      if (typeof chuyenMan === "function") chuyenMan("menu_chinh");
      safeSfx("ting");
      safeToast(`☁️ Đã tạo hồ sơ mới cho tài khoản ${state.user.email}!`);
    }
  }

  // ==================== RENDER GIAO DIỆN (START CARD, MODAL, HUD, DRAWER, SETTINGS) ====================
  function buildAuthFormMarkup(scopeId) {
    const msgObj = state.authMessage || { text: "", tone: "" };
    const msgCls = msgObj.text ? `cloud-msg ${msgObj.tone}` : "cloud-msg an";
    const msgHtml = `<div class="${msgCls}" data-cloud-msg="${scopeId}">${escHtml(msgObj.text)}</div>`;
    const methodTabs = `
      <div style="display:flex;gap:5px;margin-bottom:7px;">
        <button type="button" class="cloud-btn compact ${state.authMethod === "password" ? "primary" : ""}" data-cloud-method="password" style="flex:1;font-size:11px;">🔐 Mật khẩu</button>
        <button type="button" class="cloud-btn compact ${state.authMethod === "otp" ? "primary" : ""}" data-cloud-method="otp" style="flex:1;font-size:11px;">📩 Mã OTP Gmail</button>
      </div>
    `;
    if (state.authMethod === "password") {
      const isSignUp = state.passwordMode === "signup";
      return `
        <div class="cloud-form-box">
          ${methodTabs}
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${isSignUp ? `<input type="text" maxlength="24" class="cloud-input" data-cloud-name-input="${scopeId}" placeholder="Tên hiển thị HLV (vd: AshVN)" aria-label="Tên hiển thị HLV" />` : ""}
            <input type="email" inputmode="email" autocomplete="email" class="cloud-input"
              data-cloud-email-input="${scopeId}" value="${escHtml(state.pendingEmail)}"
              placeholder="Email tài khoản (vd: hlv@gmail.com)" aria-label="Email tài khoản" />
            <input type="password" autocomplete="${isSignUp ? "new-password" : "current-password"}" minlength="6" class="cloud-input"
              data-cloud-pwd-input="${scopeId}" placeholder="Mật khẩu (tối thiểu 6 ký tự)" aria-label="Mật khẩu" />
            <div class="cloud-signed-actions">
              <button type="button" class="cloud-btn ${isSignUp ? "success" : "primary"}" data-cloud-pwd-submit="${scopeId}" ${state.isBusy ? "disabled" : ""}>${isSignUp ? "✨ Tạo tài khoản" : "🔓 Đăng nhập"}</button>
              <button type="button" class="cloud-btn" data-cloud-toggle-pwd-mode="${scopeId}" ${state.isBusy ? "disabled" : ""}>${isSignUp ? "Đã có TK? Đăng nhập" : "Chưa có TK? Đăng ký"}</button>
            </div>
          </div>
          ${msgHtml}
        </div>
      `;
    }
    if (state.step === "otp") {
      return `
        <div class="cloud-form-box">
          ${methodTabs}
          <div class="cloud-otp-meta">
            <span>📩 Mã 6 số gửi tới <strong>${escHtml(state.pendingEmail)}</strong></span>
            <button type="button" class="cloud-link-btn" data-cloud-change-email="${scopeId}">✏️ Đổi Gmail</button>
          </div>
          <input type="text" autocomplete="one-time-code" maxlength="2048"
            class="cloud-input otp" data-cloud-otp-input="${scopeId}" placeholder="Nhập mã 6 số hoặc dán link Sign in" aria-label="Nhập mã xác thực 6-8 số hoặc link Sign in" />
          <div class="cloud-signed-actions">
            <button type="button" class="cloud-btn success" data-cloud-verify="${scopeId}" ${state.isBusy ? "disabled" : ""}>✅ Xác nhận đăng nhập</button>
            <button type="button" class="cloud-btn" data-cloud-resend="${scopeId}" ${state.resendRemaining > 0 || state.isBusy ? "disabled" : ""}>${state.resendRemaining > 0 ? `⏳ Gửi lại mã (${state.resendRemaining}s)` : "🔄 Gửi lại mã"}</button>
          </div>
          ${msgHtml}
        </div>
      `;
    }
    return `
      <div class="cloud-form-box">
        ${methodTabs}
        <div class="cloud-input-row">
          <input type="email" inputmode="email" autocomplete="email" class="cloud-input"
            data-cloud-email-input="${scopeId}" value="${escHtml(state.pendingEmail)}"
            placeholder="Nhập Gmail (vd: hlv@gmail.com)" aria-label="Địa chỉ Gmail" />
          <button type="button" class="cloud-btn primary" data-cloud-send="${scopeId}" ${state.isBusy ? "disabled" : ""}>📩 Gửi mã xác thực</button>
        </div>
        ${msgHtml}
      </div>
    `;
  }

  function getStatusPillMeta() {
    if (state.mode !== "authenticated" || !state.user) {
      return { text: "👤 Chơi Khách", cls: "" };
    }
    if (state.syncStatus === "syncing") return { text: "☁️ Đang đồng bộ...", cls: "syncing" };
    if (state.syncStatus === "offline") return { text: "📴 Cục bộ (chờ mạng)", cls: "offline" };
    if (state.syncStatus === "error") return { text: "⚠️ Lỗi Cloud (đã lưu máy)", cls: "offline" };
    return { text: "☁️ Đã đồng bộ Gmail", cls: "synced" };
  }

  function bindAuthContainerEvents(rootEl) {
    if (!rootEl) return;

    const btnTabGmail = rootEl.querySelector("[data-cloud-tab='gmail']");
    if (btnTabGmail) {
      btnTabGmail.onclick = () => {
        safeSfx("bam_nut");
        state.authTab = "gmail";
        state.authMessage = { text: "", tone: "" };
        try { sessionStorage.removeItem(GUEST_PREF_KEY); } catch (_) {}
        renderStartCard();
        setTimeout(() => {
          const inp = rootEl.querySelector("[data-cloud-email-input], [data-cloud-otp-input]");
          if (inp) inp.focus();
        }, 60);
      };
    }

    const btnTabGuest = rootEl.querySelector("[data-cloud-tab='guest']");
    if (btnTabGuest) {
      btnTabGuest.onclick = () => {
        safeSfx("bam_nut");
        state.authTab = "guest";
        state.step = "email";
        state.authMessage = { text: "", tone: "" };
        try { sessionStorage.setItem(GUEST_PREF_KEY, "1"); } catch (_) {}
        renderStartCard();
        safeToast("👤 Đang dùng chế độ Chơi Khách (lưu cục bộ trên máy). Bạn có thể liên kết Gmail bất cứ lúc nào!");
      };
    }

    rootEl.querySelectorAll("[data-cloud-method]").forEach(btn => {
      btn.onclick = () => {
        safeSfx("bam_nut");
        state.authMethod = btn.dataset.cloudMethod === "otp" ? "otp" : "password";
        state.authMessage = { text: "", tone: "" };
        renderAllCloudUi();
      };
    });

    const btnTogglePwdMode = rootEl.querySelector("[data-cloud-toggle-pwd-mode]");
    if (btnTogglePwdMode) {
      btnTogglePwdMode.onclick = () => {
        safeSfx("bam_nut");
        state.passwordMode = state.passwordMode === "signup" ? "signin" : "signup";
        state.authMessage = { text: "", tone: "" };
        renderAllCloudUi();
      };
    }

    const btnPwdSubmit = rootEl.querySelector("[data-cloud-pwd-submit]");
    const inpPwd = rootEl.querySelector("[data-cloud-pwd-input]");
    const inpName = rootEl.querySelector("[data-cloud-name-input]");
    const inpEmailAny = rootEl.querySelector("[data-cloud-email-input]");
    if (btnPwdSubmit && inpPwd && inpEmailAny) {
      const doPwdAction = () => {
        safeSfx("bam_nut");
        if (state.passwordMode === "signup") {
          signUpWithPassword(inpEmailAny.value, inpPwd.value, inpName ? inpName.value : "");
        } else {
          signInWithPassword(inpEmailAny.value, inpPwd.value);
        }
      };
      btnPwdSubmit.onclick = doPwdAction;
      inpPwd.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); doPwdAction(); } };
    }

    const btnSend = rootEl.querySelector("[data-cloud-send]");
    const inpEmail = rootEl.querySelector("[data-cloud-email-input]");
    if (btnSend && inpEmail) {
      btnSend.onclick = () => {
        safeSfx("bam_nut");
        sendOtp(inpEmail.value);
      };
      inpEmail.onkeydown = (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          sendOtp(inpEmail.value);
        }
      };
    }

    const btnVerify = rootEl.querySelector("[data-cloud-verify]");
    const inpOtp = rootEl.querySelector("[data-cloud-otp-input]");
    if (btnVerify && inpOtp) {
      inpOtp.oninput = () => {
        const v = inpOtp.value.trim();
        if (!/^https?:\/\//i.test(v) && !v.includes("token=")) {
          inpOtp.value = v.replace(/\D/g, "").slice(0, 8);
        }
      };
      btnVerify.onclick = () => {
        safeSfx("bam_nut");
        verifyOtp(inpOtp.value);
      };
      inpOtp.onkeydown = (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          verifyOtp(inpOtp.value);
        }
      };
    }

    const btnResend = rootEl.querySelector("[data-cloud-resend]");
    if (btnResend) {
      btnResend.onclick = () => {
        if (state.resendRemaining > 0) return;
        safeSfx("bam_nut");
        sendOtp(state.pendingEmail);
      };
    }

    const btnChangeEmail = rootEl.querySelector("[data-cloud-change-email]");
    if (btnChangeEmail) {
      btnChangeEmail.onclick = () => {
        safeSfx("bam_nut");
        state.step = "email";
        state.authMessage = { text: "", tone: "" };
        clearResendCountdown();
        renderAllCloudUi();
      };
    }

    const btnSyncNow = rootEl.querySelector("[data-cloud-sync-now]");
    if (btnSyncNow) {
      btnSyncNow.onclick = async () => {
        safeSfx("bam_nut");
        const ok = await pushToCloudNow();
        if (ok) safeToast("☁️ Đã đồng bộ dữ liệu lên Gmail thành công!");
      };
    }

    const btnLogout = rootEl.querySelector("[data-cloud-logout]");
    if (btnLogout) {
      btnLogout.onclick = () => {
        safeSfx("bam_nut");
        if (typeof moHopXacNhan === "function") {
          moHopXacNhan(
            "🚪 Đăng xuất Gmail?",
            "Dữ liệu đã được lưu trên Đám mây. Đăng xuất sẽ dọn phiên làm việc trên máy này để tài khoản khác đăng nhập an toàn.",
            () => {
              document.getElementById("modal-xac-nhan")?.classList.add("an");
              signOut();
            }
          );
        } else {
          signOut();
        }
      };
    }
  }

  function renderStartCard() {
    const card = document.getElementById("cloud-start-card");
    if (!card) return;
    const pill = getStatusPillMeta();
    card.classList.toggle("is-synced", state.mode === "authenticated");

    if (state.mode === "authenticated" && state.user) {
      card.innerHTML = `
        <div class="cloud-card-head">
          <span class="cloud-card-title">☁️ Tài khoản Đám Mây</span>
          <span class="cloud-status-pill ${pill.cls}">${pill.text}</span>
        </div>
        <div class="cloud-signed-box">
          <div class="cloud-signed-email">📧 ${escHtml(state.user.email)}</div>
          <div class="cloud-signed-sub">Đồng bộ gần nhất: ${formatSyncTime(state.lastSyncedAt)} • Lưu kép Cloud + IndexedDB</div>
          <div class="cloud-signed-actions">
            <button type="button" class="cloud-btn primary compact" data-cloud-sync-now="start">🔄 Đồng bộ ngay</button>
            <button type="button" class="cloud-btn danger compact" data-cloud-logout="start">🚪 Đăng xuất</button>
          </div>
        </div>
      `;
    } else if (state.authTab === "guest") {
      card.innerHTML = `
        <div class="cloud-card-head">
          <span class="cloud-card-title">👤 Chế độ Chơi Khách (Lưu cục bộ)</span>
          <span class="cloud-status-pill">${pill.text}</span>
        </div>
        <div class="cloud-guest-compact">
          <span>Dữ liệu lưu an toàn trên máy này. Liên kết Gmail để đồng bộ nhiều thiết bị.</span>
          <button type="button" class="cloud-btn primary compact" data-cloud-tab="gmail" style="white-space:nowrap;">📧 Đăng nhập Gmail</button>
        </div>
      `;
    } else {
      card.innerHTML = `
        <div class="cloud-card-head">
          <span class="cloud-card-title">☁️ Tài khoản &amp; Lưu Đám Mây</span>
          <span class="cloud-status-pill">${pill.text}</span>
        </div>
        <div class="cloud-mode-switch" role="tablist" aria-label="Chọn chế độ tài khoản">
          <button type="button" class="cloud-btn primary" data-cloud-tab="gmail" role="tab" aria-selected="true">📧 Đăng nhập / Khôi phục Gmail</button>
          <button type="button" class="cloud-btn guest" data-cloud-tab="guest" role="tab" aria-selected="false">👤 Chơi Khách</button>
        </div>
        ${buildAuthFormMarkup("start")}
      `;
    }
    bindAuthContainerEvents(card);
  }

  function renderModalAuthBody() {
    const body = document.getElementById("cloud-modal-auth-body");
    if (!body) return;
    if (state.mode === "authenticated" && state.user) {
      const pill = getStatusPillMeta();
      body.innerHTML = `
        <div class="cloud-signed-box">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
            <span class="cloud-signed-email">📧 ${escHtml(state.user.email)}</span>
            <span class="cloud-status-pill ${pill.cls}">${pill.text}</span>
          </div>
          <div class="cloud-signed-sub">Đồng bộ gần nhất: ${formatSyncTime(state.lastSyncedAt)}</div>
          <div class="cloud-signed-actions" style="margin-top:4px;">
            <button type="button" class="cloud-btn primary" data-cloud-sync-now="modal">🔄 Đồng bộ ngay</button>
            <button type="button" class="cloud-btn danger" data-cloud-logout="modal">🚪 Đăng xuất</button>
          </div>
        </div>
      `;
    } else {
      body.innerHTML = `
        <div style="font-size:12px;color:#cbd5e1;line-height:1.45;margin-bottom:8px;">
          Nhập <strong>Gmail</strong> để nhận mã OTP 6 chữ số. Tiến trình chơi Khách cục bộ của bạn sẽ được hỏi xác nhận gộp lên Đám mây sau khi xác thực!
        </div>
        ${buildAuthFormMarkup("modal")}
      `;
    }
    bindAuthContainerEvents(body);
  }

  function renderHudAndDrawerStatus() {
    const pill = getStatusPillMeta();
    // 1) Chip nhỏ ngay trên HUD bản đồ 3D
    const hudPill = document.getElementById("cloud-hud-pill");
    if (hudPill) {
      if (state.mode === "authenticated" && state.user) {
        hudPill.classList.remove("an", "syncing", "offline");
        if (pill.cls === "syncing") hudPill.classList.add("syncing");
        else if (pill.cls === "offline") hudPill.classList.add("offline");
        hudPill.textContent = pill.text;
        hudPill.title = `Gmail: ${state.user.email} • Đồng bộ: ${formatSyncTime(state.lastSyncedAt)}`;
      } else {
        hudPill.classList.add("an");
      }
    }

    // 2) Thanh Cloud trong Drawer (#modal-menu)
    const drBar = document.getElementById("cloud-drawer-bar");
    if (drBar) {
      drBar.classList.toggle("synced", state.mode === "authenticated");
      if (state.mode === "authenticated" && state.user) {
        drBar.innerHTML = `
          <div style="min-width:0;flex:1;">
            <div style="font-weight:900;color:#6ee7b7;">${pill.text}</div>
            <div style="font-size:10.5px;color:#cbd5e1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escHtml(state.user.email)}</div>
          </div>
          <button type="button" class="cloud-btn danger compact" data-cloud-logout="drawer">🚪 Đăng xuất</button>
        `;
      } else {
        drBar.innerHTML = `
          <div style="min-width:0;flex:1;">
            <div style="font-weight:800;color:#e2e8f0;">👤 Đang chơi Khách</div>
            <div style="font-size:10.5px;color:#94a3b8;">Liên kết Gmail để sao lưu Đám mây</div>
          </div>
          <button type="button" class="cloud-btn primary compact" id="btn-cloud-open-from-drawer">📧 Liên kết Gmail</button>
        `;
        const bOpen = drBar.querySelector("#btn-cloud-open-from-drawer");
        if (bOpen) {
          bOpen.onclick = () => {
            safeSfx("bam_nut");
            document.getElementById("modal-menu")?.classList.add("an");
            openCloudAuthModal();
          };
        }
      }
      bindAuthContainerEvents(drBar);
    }

    // 3) Thanh trạng thái Cloud ngay trong Cài đặt (#cd-cloud-row)
    const cdCloud = document.getElementById("cd-cloud-row");
    if (cdCloud) {
      if (state.mode === "authenticated" && state.user) {
        cdCloud.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
            <span style="font-size:12px;color:#a7f3d0;font-weight:800;">${pill.text} • ${escHtml(state.user.email)}</span>
            <button type="button" class="cloud-btn danger compact" data-cloud-logout="settings">🚪 Đăng xuất</button>
          </div>
        `;
      } else {
        cdCloud.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
            <span style="font-size:12px;color:#cbd5e1;">Chưa liên kết Gmail (Chơi Khách)</span>
            <button type="button" class="cloud-btn primary compact" id="btn-cloud-open-from-cd">📧 Liên kết Gmail</button>
          </div>
        `;
        const bOpenCd = cdCloud.querySelector("#btn-cloud-open-from-cd");
        if (bOpenCd) {
          bOpenCd.onclick = () => {
            safeSfx("bam_nut");
            document.getElementById("modal-cai-dat")?.classList.add("an");
            openCloudAuthModal();
          };
        }
      }
      bindAuthContainerEvents(cdCloud);
    }
  }

  function renderAllCloudUi() {
    renderStartCard();
    renderModalAuthBody();
    renderHudAndDrawerStatus();
  }

  // ==================== MODAL LIÊN KẾT GMAIL & GỘP DỮ LIỆU ====================
  function ensureCloudModals() {
    if (!document.getElementById("modal-cloud-auth")) {
      document.body.insertAdjacentHTML("beforeend", `
        <div id="modal-cloud-auth" class="lop-phu-modal an" role="dialog" aria-modal="true" aria-label="Đăng nhập Gmail Cloud Save">
          <div class="hop-modal">
            <div class="thanh-keo-modal"></div>
            <button type="button" class="nut-x-modal" data-dong-modal="modal-cloud-auth" aria-label="Đóng">✕</button>
            <h2 style="color:#7dd3fc;margin-bottom:6px;font-size:17px;">☁️ Đăng nhập / Liên kết Gmail</h2>
            <div id="cloud-modal-auth-body"></div>
          </div>
        </div>
        <div id="modal-cloud-merge" class="lop-phu-modal an" role="dialog" aria-modal="true" aria-label="Xác nhận gộp dữ liệu Khách lên Gmail">
          <div class="hop-modal">
            <div class="thanh-keo-modal"></div>
            <h2 style="color:#fde047;margin-bottom:8px;font-size:17px;">☁️ Đồng bộ Dữ liệu Cục bộ</h2>
            <div id="cloud-merge-desc" style="font-size:13px;color:#e2e8f0;line-height:1.5;margin-bottom:12px;"></div>
            <div style="display:flex;flex-direction:column;gap:8px;">
              <button type="button" id="btn-cloud-merge-push" class="cloud-btn success">☁️ Gộp dữ liệu Khách lên Gmail này</button>
              <button type="button" id="btn-cloud-merge-use-cloud" class="cloud-btn">📥 Dùng dữ liệu Đám mây của Gmail</button>
            </div>
          </div>
        </div>
        <div id="modal-cloud-conflict" class="lop-phu-modal an" role="dialog" aria-modal="true" aria-label="Chọn bản lưu Đám mây hay Trên Máy">
          <div class="hop-modal">
            <div class="thanh-keo-modal"></div>
            <h2 style="color:#fde047;margin-bottom:8px;font-size:17px;">⚖️ Chọn Bản Lưu Muốn Giữ Lại</h2>
            <div id="cloud-conflict-desc" style="font-size:12.5px;color:#e2e8f0;line-height:1.5;margin-bottom:12px;"></div>
            <div style="display:flex;flex-direction:column;gap:9px;">
              <button type="button" id="btn-cloud-conflict-use-cloud" class="cloud-btn primary" style="display:flex;flex-direction:column;align-items:flex-start;padding:10px 12px;text-align:left;"></button>
              <button type="button" id="btn-cloud-conflict-use-local" class="cloud-btn success" style="display:flex;flex-direction:column;align-items:flex-start;padding:10px 12px;text-align:left;"></button>
            </div>
          </div>
        </div>
      `);
      const bPush = document.getElementById("btn-cloud-merge-push");
      const bCloud = document.getElementById("btn-cloud-merge-use-cloud");
      const bConfCloud = document.getElementById("btn-cloud-conflict-use-cloud");
      const bConfLocal = document.getElementById("btn-cloud-conflict-use-local");
      if (bPush) bPush.onclick = () => { safeSfx("bam_nut"); resolveGuestMerge(true); };
      if (bCloud) bCloud.onclick = () => { safeSfx("bam_nut"); resolveGuestMerge(false); };
      if (bConfCloud) bConfCloud.onclick = () => { safeSfx("bam_nut"); resolveCloudConflict("cloud"); };
      if (bConfLocal) bConfLocal.onclick = () => { safeSfx("bam_nut"); resolveCloudConflict("local"); };
    }
  }

  function openCloudAuthModal() {
    ensureCloudModals();
    if (typeof tamDungVongLap3D === "function") tamDungVongLap3D();
    renderModalAuthBody();
    document.getElementById("modal-cloud-auth")?.classList.remove("an");
    setTimeout(() => {
      const inp = document.querySelector("#modal-cloud-auth [data-cloud-email-input], #modal-cloud-auth [data-cloud-otp-input]");
      if (inp) inp.focus();
    }, 80);
  }

  function closeCloudAuthModal() {
    document.getElementById("modal-cloud-auth")?.classList.add("an");
  }

  // ==================== CHỐNG CHE KHUẤT BỞI BÀN PHÍM ẢO MOBILE ====================
  function setupMobileKeyboardGuard() {
    const updateKbPadding = () => {
      if (!window.visualViewport) return;
      const kbHeight = Math.max(0, Math.round(window.innerHeight - window.visualViewport.height));
      const pad = kbHeight > 90 ? Math.min(kbHeight + 24, 340) : 0;
      document.documentElement.style.setProperty("--cloud-kb-pad", pad + "px");
    };
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", updateKbPadding);
      window.visualViewport.addEventListener("scroll", updateKbPadding);
    }
    document.addEventListener("focusin", ev => {
      const el = ev.target;
      if (!el || !(el.matches && el.matches(".cloud-input"))) return;
      setTimeout(() => {
        updateKbPadding();
        try { el.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (_) {}
      }, 180);
    });
    document.addEventListener("focusout", () => {
      setTimeout(() => {
        const active = document.activeElement;
        if (!active || !active.matches || !active.matches(".cloud-input")) {
          document.documentElement.style.setProperty("--cloud-kb-pad", "0px");
        }
      }, 160);
    });
  }

  // ==================== KHỞI TẠO MODULE ====================
  async function initCloudSync() {
    ensureCloudModals();
    setupMobileKeyboardGuard();

    // Boot Lock: Chờ StorageManager hoàn tất đọc kiểm tra IndexedDB + localStorage trước khi đồng bộ Cloud
    if (typeof window.StorageManager !== "undefined" && typeof window.StorageManager.ready === "function") {
      try { await window.StorageManager.ready(); } catch (_) {}
    }

    // Khôi phục trạng thái thu gọn Khách nếu người chơi đã chọn Chơi Khách trong tab này
    try {
      if (sessionStorage.getItem(GUEST_PREF_KEY) === "1") state.authTab = "guest";
    } catch (_) {}

    // Click HUD Cloud Pill -> mở modal tài khoản Cloud
    const hudPill = document.getElementById("cloud-hud-pill");
    if (hudPill) {
      hudPill.onclick = () => {
        safeSfx("bam_nut");
        openCloudAuthModal();
      };
    }

    // Tự đồng bộ lại khi mạng có lại
    window.addEventListener("online", () => {
      if (state.mode === "authenticated" && state.user) {
        pushToCloudNow();
      }
    });

    // Giữ nguyên toàn bộ tính năng Atomic Save của StorageManager.save() và nối thêm scheduleCloudSave()
    if (typeof window.StorageManager !== "undefined" && !window.StorageManager._cloudWrapped) {
      const origSave = typeof window.StorageManager.save === "function" ? window.StorageManager.save : null;
      window.StorageManager._cloudWrapped = true;
      window.StorageManager.save = function (lyDo, opts) {
        const ok = origSave
          ? origSave.call(window.StorageManager, lyDo, opts)
          : ((typeof autoSaveGame === "function") ? autoSaveGame(lyDo || "cloud_save") : false);
        if (!(opts && opts.skipCloud)) scheduleCloudSave();
        return ok;
      };
    }

    renderAllCloudUi();

    // Khôi phục phiên đăng nhập Supabase (hỗ trợ cả OTP 6 số lẫn Magic Link quay về game)
    const client = initSupabaseClient();
    if (client) {
      const cameFromMagicLink = typeof window !== "undefined" &&
        ((window.location.hash && window.location.hash.includes("access_token=")) ||
         (window.location.search && window.location.search.includes("code=")));

      if (typeof client.auth.onAuthStateChange === "function") {
        client.auth.onAuthStateChange((event, session) => {
          if (event === "SIGNED_IN" && session && session.user && (!state.user || state.user.id !== session.user.id)) {
            const guestSnap = (state.mode === "guest" && hasAnyLocalSaveData()) ? captureCurrentAccountBundle() : null;
            handleSignedInUser(session.user, {
              fromLogin: true,
              allowMergePrompt: Boolean(guestSnap),
              guestBundleSnapshot: guestSnap
            });
            if (cameFromMagicLink) {
              try { history.replaceState(null, "", window.location.pathname); } catch (_) {}
            }
          }
        });
      }

      try {
        const { data } = await client.auth.getSession();
        if (data && data.session && data.session.user && (!state.user || state.user.id !== data.session.user.id)) {
          const guestSnap = cameFromMagicLink && hasAnyLocalSaveData() ? captureCurrentAccountBundle() : null;
          await handleSignedInUser(data.session.user, {
            fromLogin: cameFromMagicLink,
            allowMergePrompt: Boolean(guestSnap),
            guestBundleSnapshot: guestSnap
          });
          if (cameFromMagicLink) {
            try { history.replaceState(null, "", window.location.pathname); } catch (_) {}
          }
        }
      } catch (e) {
        console.warn("[CloudSync] Không thể kiểm tra session Supabase:", e);
      }
    }
  }

    // Expose public API
  window.CloudSync = {
    state,
    CLOUD_TABLE,
    CLOUD_SAVE_DEBOUNCE_MS,
    OTP_RESEND_SECONDS,
    init: initCloudSync,
    getClient: () => initSupabaseClient(),
    getUser: () => state.user,
    isAuthenticated: () => state.mode === "authenticated" && Boolean(state.user),
    signUpWithPassword,
    signInWithPassword,
    sendOtp,
    verifyOtp,
    signOut,
    pushToCloudNow,
    pullFromCloudNow,
    createCloudBackup,
    listCloudBackups,
    restoreCloudBackup,
    scheduleCloudSave,
    openAuthModal: openCloudAuthModal,
    closeAuthModal: closeCloudAuthModal,
    renderAll: renderAllCloudUi,
    captureCurrentAccountBundle,
    applyBundleToActiveNamespace,
    inspectBundleMetrics,
    hasSaveConflict,
    openConflictModal: openCloudConflictModal,
    resolveConflict: resolveCloudConflict
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initCloudSync);
  } else {
    initCloudSync();
  }
})();
