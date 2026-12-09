/* ==========================================================================
   POKÉMON 3D PWA — CROSS-DEVICE & PUBLIC CO-OP ENGINE v2.4.0
   1. Auto Laptop (PC) vs Mobile Touch UI + Thermal/FPS Device Auto-Balancer
   2. Auto-Join ?room=XXXX Invite Links & 1-Click Copy Invite Link
   3. Nearby Co-op Friend Quick Interactions (3v3 Battle, Car Soccer, Villa Showcase)
   4. 1-Click "🔄 Cập Nhật Phiên Bản Mới" Service Worker Cache Purge
   ========================================================================== */
(function () {
  "use strict";

  const PROFILE_OVERRIDE_KEY = "pokemon_3d_user_gfx_override_v240";

  function detectMobileTouch() {
    const hasTouch = (typeof navigator !== "undefined" && navigator.maxTouchPoints > 0);
    const coarse = (typeof window !== "undefined" && window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
    const smallScreen = (typeof window !== "undefined" && window.innerWidth <= 820);
    return Boolean(hasTouch || coarse || smallScreen);
  }

  // =========================================================================
  // 1. AUTO DEVICE MODE & THERMAL/FPS BALANCING
  // =========================================================================
  function applyDeviceUiMode() {
    const isMobile = detectMobileTouch();
    document.body.classList.toggle("v240-mobile-mode", isMobile);
    document.body.classList.toggle("v240-desktop-mode", !isMobile);

    const pad = ensureMobileQuickPad();
    const st = typeof window.TRANG_THAI !== "undefined" ? window.TRANG_THAI : null;
    const onMap = Boolean(st && st.manHienTai === "ban_do");
    pad.classList.toggle("an", !isMobile || !onMap);
  }

  function applyAutoThermalGraphicsProfile() {
    // Respect manual user overrides in Settings
    try {
      if (localStorage.getItem(PROFILE_OVERRIDE_KEY) === "1") return;
    } catch (_) {}

    const tg = typeof window.TG3D !== "undefined" ? window.TG3D : null;
    if (!tg || !tg.renderer) return;
    const isMobile = detectMobileTouch();

    if (isMobile) {
      // Mát Máy & Tiết Kiệm Pin: pixelRatio 1.0, tắt bóng đổ nặng
      try {
        tg.renderer.setPixelRatio(1.0);
        if (tg.renderer.shadowMap) {
          tg.renderer.shadowMap.enabled = false;
        }
      } catch (_) {}
    } else {
      // Laptop / PC: Cân Bằng 60FPS (pixelRatio <= 1.5)
      try {
        const pr = Math.min(window.devicePixelRatio || 1, 1.5);
        tg.renderer.setPixelRatio(pr);
      } catch (_) {}
    }
  }

  // =========================================================================
  // 2. ERGONOMIC MOBILE TOUCH QUICK-ACTION PAD
  // =========================================================================
  function ensureMobileQuickPad() {
    let pad = document.getElementById("v240-mobile-quick-pad");
    if (pad) return pad;
    pad = document.createElement("div");
    pad.id = "v240-mobile-quick-pad";
    pad.className = "an";
    pad.innerHTML = `
      <button type="button" class="v240-touch-btn" id="v240-btn-fw" aria-label="Pháo hoa"><span class="v240-touch-ic">🎆</span><span class="v240-touch-lb">Pháo Hoa</span></button>
      <button type="button" class="v240-touch-btn" id="v240-btn-radio" aria-label="Radio xe"><span class="v240-touch-ic">📻</span><span class="v240-touch-lb">Radio</span></button>
      <button type="button" class="v240-touch-btn" id="v240-btn-dex" aria-label="PokéDex"><span class="v240-touch-ic">📖</span><span class="v240-touch-lb">Dex</span></button>
      <button type="button" class="v240-touch-btn primary" id="v240-btn-act" aria-label="Tương tác hoặc Lên xe"><span class="v240-touch-ic">🚗</span><span class="v240-touch-lb">Tương tác / Xe</span></button>
      <button type="button" class="v240-touch-btn boost" id="v240-btn-boost" aria-label="Tăng tốc Boost"><span class="v240-touch-ic">⚡</span><span class="v240-touch-lb">Boost</span></button>
    `;
    document.body.appendChild(pad);

    document.getElementById("v240-btn-fw").onclick = () => {
      if (window.MIRROR_FIREWORKS_V220 && window.MIRROR_FIREWORKS_V220.launchEquippedFirework) {
        window.MIRROR_FIREWORKS_V220.launchEquippedFirework();
      }
    };
    document.getElementById("v240-btn-radio").onclick = () => {
      if (window.STYLE_BUDDY_RADIO_V230 && window.STYLE_BUDDY_RADIO_V230.cycleRadioStation) {
        window.STYLE_BUDDY_RADIO_V230.cycleRadioStation();
      }
    };
    document.getElementById("v240-btn-dex").onclick = () => {
      if (window.VILLA_POKEDEX_V210 && window.VILLA_POKEDEX_V210.openPokedex) {
        window.VILLA_POKEDEX_V210.openPokedex();
      }
    };
    document.getElementById("v240-btn-act").onclick = () => {
      const interactBtn = document.getElementById("nut-tuong-tac");
      if (interactBtn && !interactBtn.classList.contains("an")) {
        interactBtn.click();
        return;
      }
      const carBtn = document.getElementById("nut-len-xuong-xe-3d") || document.getElementById("nut-xe-hoi-hud");
      if (carBtn) carBtn.click();
    };

    const boostBtn = document.getElementById("v240-btn-boost");
    const setBoostKey = (down) => {
      if (typeof window.TG3D !== "undefined" && window.TG3D && window.TG3D.phimBam) {
        window.TG3D.phimBam.ShiftLeft = down;
      }
    };
    boostBtn.addEventListener("pointerdown", () => setBoostKey(true));
    boostBtn.addEventListener("pointerup", () => setBoostKey(false));
    boostBtn.addEventListener("pointercancel", () => setBoostKey(false));
    boostBtn.addEventListener("pointerleave", () => setBoostKey(false));
    return pad;
  }

  // =========================================================================
  // 3. AUTO-JOIN ?room=XXXX INVITE LINK ON STARTUP
  // =========================================================================
  let _autoJoinAttempted = false;
  function checkAutoJoinRoomParam() {
    if (_autoJoinAttempted) return;
    try {
      const params = new URLSearchParams(window.location.search || "");
      const rawRoom = params.get("room");
      if (!rawRoom) return;
      _autoJoinAttempted = true;

      let tries = 0;
      const waiter = setInterval(() => {
        tries++;
        if (tries > 40) { clearInterval(waiter); return; }
        if (window.LAN_MP && typeof window.LAN_MP.joinRoom === "function") {
          clearInterval(waiter);
          const code = window.LAN_MP.normalizeRoomCode ? window.LAN_MP.normalizeRoomCode(rawRoom) : rawRoom.trim().toUpperCase();
          if (!code) return;
          const inp = document.getElementById("lan-join-code-input");
          if (inp) inp.value = code;
          if (typeof window.hienThongBaoNoi === "function") {
            window.hienThongBaoNoi(`🔗 Đang tự động kết nối vào phòng chơi chung ${code}...`, "thanh_cong");
          }
          setTimeout(() => {
            try { window.LAN_MP.joinRoom(code); } catch (_) {}
          }, 600);
        }
      }, 350);
    } catch (_) {}
  }

  // =========================================================================
  // 4. NEARBY CO-OP FRIEND QUICK INTERACTION & VILLA/SUPERCAR SHOWCASE
  // =========================================================================
  let _selectedFriendId = null;

  function ensureFriendInteractBar() {
    let bar = document.getElementById("v240-friend-interact-bar");
    if (bar) return bar;
    bar = document.createElement("div");
    bar.id = "v240-friend-interact-bar";
    bar.className = "an";
    bar.innerHTML = `
      <span class="v240-friend-name" id="v240-friend-label">👤 Bạn Chơi</span>
      <button type="button" class="v240-friend-act-btn" id="v240-inv-3v3">⚔️ Đấu 3v3</button>
      <button type="button" class="v240-friend-act-btn" id="v240-inv-soccer">⚽ Bóng Đá Xe</button>
      <button type="button" class="v240-friend-act-btn" id="v240-view-villa">🏡 Xem Biệt Thự</button>
    `;
    document.body.appendChild(bar);

    document.getElementById("v240-inv-3v3").onclick = () => sendFriendAction("battle_3v3");
    document.getElementById("v240-inv-soccer").onclick = () => sendFriendAction("car_soccer");
    document.getElementById("v240-view-villa").onclick = () => openFriendVillaShowcase();
    return bar;
  }

  function getNearestFriend() {
    if (!window.LAN_MP || typeof window.LAN_MP.getRemoteEntities !== "function") return null;
    const st = typeof window.TRANG_THAI !== "undefined" ? window.TRANG_THAI : null;
    if (!st || !st.viTri3D || st.manHienTai !== "ban_do") return null;
    const list = window.LAN_MP.getRemoteEntities() || [];
    let best = null, bestD = 9.5;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || typeof e.x !== "number") continue;
      const d = Math.hypot(e.x - st.viTri3D.x, e.z - st.viTri3D.z);
      if (d < bestD) { bestD = d; best = e; }
    }
    return best;
  }

  function sendFriendAction(actionType) {
    const fr = getNearestFriend();
    if (!fr) return;
    const name = (fr.member && fr.member.name) || "Bạn Chơi";
    if (window.LAN_MP && typeof window.LAN_MP.broadcastCustom === "function") {
      const st = typeof window.TRANG_THAI !== "undefined" ? window.TRANG_THAI : null;
      const myName = (st && st.nhanVat && st.nhanVat.ten) || "Huấn Luyện Viên";
      window.LAN_MP.broadcastCustom("coop_invite_v240", {
        targetId: fr.id,
        fromName: myName,
        action: actionType
      });
    }
    if (actionType === "battle_3v3") {
      if (typeof window.hienThongBaoNoi === "function") window.hienThongBaoNoi(`⚔️ Đã gửi lời mời Đấu Pokémon Giao Hữu 3v3 tới ${name}!`, "thanh_cong");
    } else if (actionType === "car_soccer") {
      if (typeof window.hienThongBaoNoi === "function") window.hienThongBaoNoi(`⚽ Đã gửi lời mời Đá Bóng Xe Hơi tới ${name}!`, "thanh_cong");
      if (window.SANDBOX_V200 && typeof window.SANDBOX_V200.startCarSoccer === "function") {
        window.SANDBOX_V200.startCarSoccer();
      }
    }
  }

  function openFriendVillaShowcase() {
    const fr = getNearestFriend();
    if (!fr) return;
    let modal = document.getElementById("modal-friend-showcase-v240");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "modal-friend-showcase-v240";
      modal.className = "an";
      modal.addEventListener("click", (e) => { if (e.target === modal) modal.classList.add("an"); });
      document.body.appendChild(modal);
    }
    const m = fr.member || {};
    const team = Array.isArray(m.team) ? m.team : [];
    const carLabel = fr.carId || "Xe Khởi Đầu";
    const neonLabel = fr.carNeon && fr.carNeon !== "none" ? fr.carNeon.toUpperCase() : "Nguyên bản";
    const titleLabel = fr.title || "Huấn Luyện Viên";
    modal.innerHTML = `
      <div class="v240-showcase-card">
        <button type="button" class="v230-close-btn" id="v240-showcase-close" aria-label="Đóng">✕</button>
        <h3 style="margin:0 34px 6px 0;color:#fde047;">🏡 Biệt Thự &amp; Siêu Xe của ${m.name || "Bạn Chơi"}</h3>
        <div style="font-size:0.8rem;color:#7dd3fc;margin-bottom:10px;">🏅 Danh hiệu: <b>${titleLabel}</b> • 🌐 Kết nối P2P trực tiếp</div>
        <div style="background:rgba(30,41,59,0.75);border-radius:12px;padding:10px;margin-bottom:10px;border:1px solid rgba(148,163,184,0.25);">
          <div style="font-weight:800;color:#38bdf8;margin-bottom:4px;">🚘 Siêu Xe Đang Trưng Bày / Lái</div>
          <div style="font-size:0.82rem;">• Mẫu xe: <b>${carLabel}</b> &nbsp;|&nbsp; Đèn Gầm Neon: <b>${neonLabel}</b></div>
        </div>
        <div style="background:rgba(30,41,59,0.75);border-radius:12px;padding:10px;border:1px solid rgba(148,163,184,0.25);">
          <div style="font-weight:800;color:#f472b6;margin-bottom:6px;">🐾 Đội Hình &amp; Bạn Đồng Hành (${team.length})</div>
          ${team.length ? team.map(q => `<div style="font-size:0.8rem;padding:3px 0;">• <b>${q.ten || q.id}</b> (Lv.${q.cap || 1}) ${q.isShiny ? "✨ Shiny" : ""}</div>`).join("") : '<div style="font-size:0.8rem;color:#94a3b8;">Đang đồng bộ đội hình...</div>'}
        </div>
      </div>
    `;
    modal.classList.remove("an");
    document.getElementById("v240-showcase-close").onclick = () => modal.classList.add("an");
  }

  function handleIncomingInvite(payload) {
    if (!payload) return;
    const from = payload.fromName || "Bạn Chơi";
    if (payload.action === "battle_3v3") {
      if (typeof window.hienThongBaoNoi === "function") {
        window.hienThongBaoNoi(`⚔️ ${from} mời bạn Đấu Pokémon Giao Hữu 3v3! Mở Quầy LAN để vào trận.`, "thanh_cong");
      }
    } else if (payload.action === "car_soccer") {
      if (typeof window.hienThongBaoNoi === "function") {
        window.hienThongBaoNoi(`⚽ ${from} mời bạn Đá Bóng Xe Hơi!`, "thanh_cong");
      }
    }
  }

  // =========================================================================
  // 5. 1-CLICK "🔄 CẬP NHẬT PHIÊN BẢN MỚI" IN SETTINGS MODAL
  // =========================================================================
  async function forceRefreshAppVersion() {
    try {
      if ("serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(r => r.unregister()));
      }
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
    } catch (_) {}
    const base = window.location.origin + window.location.pathname;
    window.location.replace(base + "?refresh=" + Date.now());
  }

  function injectUpdateCacheButton() {
    const modal = document.getElementById("modal-cai-dat");
    if (!modal || document.getElementById("btn-v240-refresh-cache")) return;
    const container = modal.querySelector(".hop-modal") || modal;
    const box = document.createElement("div");
    box.className = "v240-update-cache-box";
    box.innerHTML = `
      <div style="font-size:0.78rem;color:#cbd5e1;line-height:1.35;">
        <strong>🚀 Phiên bản hiện tại: v2.4.5 Final Release (Cross-Device &amp; Public Co-op)</strong><br/>
        Xóa sạch bộ nhớ đệm Service Worker cũ chỉ với 1 chạm để tải ngay bản cập nhật mới nhất từ GitHub Pages (giữ nguyên 100% Save JSON).
      </div>
      <button type="button" id="btn-v240-refresh-cache" class="v240-update-cache-btn">🔄 Cập Nhật Phiên Bản Mới</button>
    `;
    container.appendChild(box);
    document.getElementById("btn-v240-refresh-cache").onclick = () => {
      if (typeof window.hienThongBaoNoi === "function") {
        window.hienThongBaoNoi("🔄 Đang xóa cache cũ và tải phiên bản mới nhất...", "thanh_cong");
      }
      setTimeout(forceRefreshAppVersion, 350);
    };

    // Track manual graphics overrides in Settings so auto-profile never fights the user
    ["cd-chat-luong", "cd-fps", "cd-bong-do"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener("click", () => {
          try { localStorage.setItem(PROFILE_OVERRIDE_KEY, "1"); } catch (_) {}
        });
      }
    });
  }

  // =========================================================================
  // 6. INIT & LIGHTWEIGHT POLLING
  // =========================================================================
  function initV240() {
    applyDeviceUiMode();
    injectUpdateCacheButton();
    checkAutoJoinRoomParam();
    setTimeout(applyAutoThermalGraphicsProfile, 1200);
  }

  window.addEventListener("resize", applyDeviceUiMode);
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initV240);
  } else {
    initV240();
  }

  setInterval(() => {
    if (document.hidden) return;
    applyDeviceUiMode();
    const fr = getNearestFriend();
    const bar = ensureFriendInteractBar();
    if (fr) {
      _selectedFriendId = fr.id;
      const lbl = document.getElementById("v240-friend-label");
      if (lbl) lbl.textContent = `👤 ${(fr.member && fr.member.name) || "Bạn Chơi"}`;
      bar.classList.remove("an");
    } else {
      _selectedFriendId = null;
      bar.classList.add("an");
    }
  }, 600);

  window.CROSS_DEVICE_COOP_V240 = {
    VERSION: "2.4.5",
    detectMobileTouch,
    applyDeviceUiMode,
    applyAutoThermalGraphicsProfile,
    forceRefreshAppVersion,
    handleIncomingInvite,
    openFriendVillaShowcase
  };
})();
