/* ==========================================================================
   POKÉMON 3D PWA — v2.1.0 ENGINE
   1. Biệt Thự Nông Trại (6 ô đất Active Online Only + 3 Bục Trưng Bày Xe + Tủ Cúp/Ảnh)
   2. Bách Khoa Sống PokéDex (Phím K, thẻ Glassmorphism, Đặc quyền 25/50/75/100%, Sơn Hoàng Kim)
   ========================================================================== */
(function () {
  "use strict";

  function B() {
    return window.VILLA_POKEDEX_BRIDGE || {};
  }

  const SEEDS = {
    hat_berry: {
      id: "hat_berry",
      ten: "🍓 Hạt Quả Mọng Berry",
      price: 120,
      growSec: 60,
      rewardItem: "qua_mong_berry",
      rewardQty: 3,
      rewardLabel: "+3 🍓 Quả Mọng Berry"
    },
    hat_nam: {
      id: "hat_nam",
      ten: "🍄 Bào Tử Nấm Phát Sáng",
      price: 250,
      growSec: 110,
      rewardItem: "nam_phat_sang",
      rewardQty: 2,
      rewardLabel: "+2 🍄 Nấm Phát Sáng"
    },
    hat_thao_duoc: {
      id: "hat_thao_duoc",
      ten: "🌿 Hạt Thảo Dược Hiếm",
      price: 450,
      growSec: 180,
      rewardItem: "thao_duoc_hiem",
      rewardQty: 2,
      bonusItem: "mat_ong_rung",
      bonusQty: 1,
      rewardLabel: "+2 🌿 Thảo Dược Hiếm & +1 🍯 Mật Ong"
    }
  };

  let villaTab = "farm"; // "farm" | "showcase" | "gallery"
  let dexFilter = "all"; // "all" | "caught" | "missing" | "shiny" | "gene"
  let farmGroup3D = null;
  let showcaseGroup3D = null;

  function ensureVillaState() {
    const st = B().getState ? B().getState() : null;
    if (!st) return { farmPlots: [null, null, null, null, null, null], showcaseCars: [null, null, null], goldChromeEnabled: false };
    if (!st.villaV210 || typeof st.villaV210 !== "object") {
      st.villaV210 = { farmPlots: [null, null, null, null, null, null], showcaseCars: [null, null, null], goldChromeEnabled: false };
    }
    const v = st.villaV210;
    if (!Array.isArray(v.farmPlots) || v.farmPlots.length !== 6) {
      const old = Array.isArray(v.farmPlots) ? v.farmPlots : [];
      v.farmPlots = [0, 1, 2, 3, 4, 5].map(i => old[i] || null);
    }
    if (!Array.isArray(v.showcaseCars) || v.showcaseCars.length !== 3) {
      const old = Array.isArray(v.showcaseCars) ? v.showcaseCars : [];
      v.showcaseCars = [old[0] || null, old[1] || null, old[2] || null];
    }
    if (!st.tuiDo) st.tuiDo = {};
    return v;
  }

  // =========================================================================
  // 2. LIVING POKÉDEX & MASTERY PERKS (25% / 50% / 75% / 100%)
  // =========================================================================
  function getAllSpeciesIds() {
    const db = B().DU_LIEU_QUAI || {};
    return Object.keys(db);
  }

  function getCollectedSets() {
    const st = B().getState ? B().getState() : null;
    const seen = new Set((st && st.soSuuTap && Array.isArray(st.soSuuTap.daGap)) ? st.soSuuTap.daGap : []);
    const caught = new Set((st && st.soSuuTap && Array.isArray(st.soSuuTap.daBat)) ? st.soSuuTap.daBat : []);
    const shiny = new Set();
    const mutant = new Set();

    const pools = [
      (st && Array.isArray(st.doiHinh)) ? st.doiHinh : [],
      (st && Array.isArray(st.pcStorage)) ? st.pcStorage : [],
      (st && st.trainingCamp && Array.isArray(st.trainingCamp.slots)) ? st.trainingCamp.slots : []
    ];
    pools.forEach(list => {
      list.forEach(q => {
        if (!q || !q.id) return;
        seen.add(q.id);
        caught.add(q.id);
        if (q.isShiny || q.laAnhKim) shiny.add(q.id);
        if (q.mutantGene) mutant.add(q.id);
      });
    });
    return { seen, caught, shiny, mutant };
  }

  function getDexProgress() {
    const allIds = getAllSpeciesIds();
    const total = Math.max(1, allIds.length);
    const { seen, caught, shiny, mutant } = getCollectedSets();
    const caughtCount = allIds.filter(id => caught.has(id)).length;
    const pct = Math.min(100, Math.floor((caughtCount / total) * 100));
    return {
      total,
      caughtCount,
      seenCount: allIds.filter(id => seen.has(id)).length,
      shinyCount: shiny.size,
      mutantCount: mutant.size,
      pct,
      perk25: pct >= 25,
      perk50: pct >= 50,
      perk75: pct >= 75,
      perk100: pct >= 100
    };
  }

  function getCarDiscountMult() {
    return getDexProgress().perk25 ? 0.85 : 1.0; // Mốc 25%: Giảm 15% mua & sửa xe
  }

  function getFarmSpeedMult() {
    return getDexProgress().perk50 ? 1.20 : 1.0; // Mốc 50%: +20% tốc độ cây trồng
  }

  function getBattleGoldMult() {
    return getDexProgress().perk50 ? 1.15 : 1.0; // Mốc 50%: +15% Vàng sau trận
  }

  function getShinyRateMult() {
    return getDexProgress().perk75 ? 1.50 : 1.0; // Mốc 75%: x1.5 tỷ lệ Shiny
  }

  function isGoldChromeActive() {
    const v = ensureVillaState();
    return getDexProgress().perk100 && v.goldChromeEnabled !== false;
  }

  function getPlayerMasterTitle() {
    return getDexProgress().perk100 ? "👑 Bậc Thầy PokéDex" : "";
  }

  function findSpeciesHabitats(speciesId) {
    const banDoDb = B().DU_LIEU_BAN_DO || {};
    const quaiDb = B().DU_LIEU_QUAI || {};
    const sp = quaiDb[speciesId];
    if (!sp) return ["Mọi vùng đất"];
    const maps = [];
    Object.values(banDoDb).forEach(bd => {
      if (bd && Array.isArray(bd.heUaThich) && bd.heUaThich.includes(sp.he)) {
        maps.push(bd.ten || bd.id);
      }
    });
    return maps.length ? maps.slice(0, 2) : ["Đồng Cỏ / Bụi Cỏ"];
  }

  function getMissingSpeciesRecommendations(limit = 4) {
    const allIds = getAllSpeciesIds();
    const quaiDb = B().DU_LIEU_QUAI || {};
    const { caught } = getCollectedSets();
    return allIds
      .filter(id => !caught.has(id) && quaiDb[id])
      .slice(0, limit)
      .map(id => ({
        id,
        ten: quaiDb[id].ten,
        he: quaiDb[id].he,
        maps: findSpeciesHabitats(id)
      }));
  }

  // --- POKÉDEX MODAL UI (PHÍM K) ---
  function ensureDexModal() {
    if (document.getElementById("v210-dex-modal")) return;
    const el = document.createElement("div");
    el.id = "v210-dex-modal";
    el.className = "v210-backdrop";
    el.innerHTML = `<div class="v210-card" id="v210-dex-body"></div>`;
    el.addEventListener("click", (e) => { if (e.target === el) closePokedex(); });
    document.body.appendChild(el);
  }

  // V2.3.2: Pre-computed PokéDex Search Index (no repeated normalize('NFD') per keystroke)
  let dexSearchQuery = "";
  let _dexIndexCache = null;
  let _dexIndexCount = -1;

  function normDexFast(str) {
    return String(str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function getDexSearchIndex() {
    const quaiDb = B().DU_LIEU_QUAI || {};
    const heDb = B().DU_LIEU_HE || {};
    const allIds = getAllSpeciesIds();
    if (_dexIndexCache && _dexIndexCount === allIds.length) return _dexIndexCache;
    const map = Object.create(null);
    for (let i = 0; i < allIds.length; i++) {
      const id = allIds[i];
      const sp = quaiDb[id] || {};
      const heInfo = heDb[sp.he] || { ten: sp.he || "Thường" };
      const habitatsStr = findSpeciesHabitats(id).join(", ");
      map[id] = {
        id,
        habitatsStr,
        normKey: normDexFast((sp.ten || id) + " " + id.replace(/_/g, " ") + " " + (heInfo.ten || "") + " " + habitatsStr)
      };
    }
    _dexIndexCache = map;
    _dexIndexCount = allIds.length;
    return map;
  }

  // Pre-warm PokéDex search index on startup when idle
  if (typeof requestIdleCallback === "function") {
    requestIdleCallback(() => { try { getDexSearchIndex(); } catch (_) {} });
  } else {
    setTimeout(() => { try { getDexSearchIndex(); } catch (_) {} }, 600);
  }

  function renderPokedex() {
    ensureDexModal();
    const body = document.getElementById("v210-dex-body");
    if (!body) return;
    const prog = getDexProgress();
    const { seen, caught, shiny, mutant } = getCollectedSets();
    const quaiDb = B().DU_LIEU_QUAI || {};
    const heDb = B().DU_LIEU_HE || {};
    const v = ensureVillaState();
    const allIds = getAllSpeciesIds();

    const dexIdx = getDexSearchIndex();
    const qNorm = dexSearchQuery ? normDexFast(dexSearchQuery) : "";

    const filtered = allIds.filter(id => {
      if (dexFilter === "caught" && !caught.has(id)) return false;
      if (dexFilter === "missing" && caught.has(id)) return false;
      if (dexFilter === "shiny" && !shiny.has(id)) return false;
      if (dexFilter === "gene" && !mutant.has(id)) return false;
      if (qNorm) {
        const rec = dexIdx[id];
        if (!rec || rec.normKey.indexOf(qNorm) === -1) return false;
      }
      return true;
    });

    const cardsHtml = filtered.map((id, idx) => {
      const sp = quaiDb[id];
      const isCaught = caught.has(id);
      const isSeen = seen.has(id);
      const isSh = shiny.has(id);
      const isMu = mutant.has(id);
      const heInfo = heDb[sp.he] || { ten: sp.he || "Thường", emoji: "⭐" };
      const habitats = (dexIdx[id] && dexIdx[id].habitatsStr) || "";

      if (!isSeen && !isCaught) {
        return `
          <div class="v210-dex-card unseen">
            <div style="font-weight:900;font-size:12px;">#${String(idx + 1).padStart(2, "0")} ???</div>
            <div style="font-size:22px;text-align:center;margin:4px 0;">❓</div>
            <div style="font-size:10px;color:#94a3b8;text-align:center;">Chưa từng gặp</div>
          </div>`;
      }

      return `
        <div class="v210-dex-card ${isCaught ? "caught" : ""}">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>${heInfo.emoji || "⭐"} ${sp.ten}</strong>
            <span style="font-size:10px;color:${isCaught ? "#4ade80" : "#fbbf24"};">${isCaught ? "✅ Đã bắt" : "👁️ Đã gặp"}</span>
          </div>
          <div style="font-size:10px;color:#7dd3fc;">Hệ: ${heInfo.ten} • ${habitats}</div>
          ${isCaught ? `<div style="font-size:10px;color:#cbd5e1;">HP ${sp.hpGoc || 45} • TC ${sp.tanCongGoc || 14} • PT ${sp.phongThuGoc || 12} • TĐ ${sp.tocDoGoc || 12}</div>` : `<div style="font-size:10px;color:#94a3b8;">Bắt để mở khóa chỉ số gốc</div>`}
          <div class="v210-dex-badges">
            ${isSh ? `<span class="v210-badge-shiny">✨ Đã bắt Shiny</span>` : ""}
            ${isMu ? `<span class="v210-badge-gene">🧬 Đã Lai Tạo Gen</span>` : ""}
          </div>
        </div>`;
    }).join("");

    body.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
        <h3 style="margin:0;color:#38bdf8;font-size:16.5px;">📖 Bách Khoa Sống PokéDex (${prog.caughtCount}/${prog.total} • ${prog.pct}%)</h3>
        ${prog.perk100 ? `<button type="button" class="nut-vang" id="v210-toggle-gold" style="padding:4px 10px;font-size:11px;">${v.goldChromeEnabled !== false ? "👑 Sơn Hoàng Kim: BẬT" : "👑 Sơn Hoàng Kim: TẮT"}</button>` : ""}
      </div>
      <div class="v210-bar" style="height:10px;margin-bottom:10px;"><div class="v210-bar-fill" style="width:${prog.pct}%;"></div></div>
      <div class="v210-perk-row">
        <div class="v210-perk ${prog.perk25 ? "unlocked" : ""}"><strong>25% ${prog.perk25 ? "✅" : "🔒"}</strong><br>-15% giá mua &amp; sửa 10 xe</div>
        <div class="v210-perk ${prog.perk50 ? "unlocked" : ""}"><strong>50% ${prog.perk50 ? "✅" : "🔒"}</strong><br>+20% tốc vườn &amp; +15% Vàng</div>
        <div class="v210-perk ${prog.perk75 ? "unlocked" : ""}"><strong>75% ${prog.perk75 ? "✅" : "🔒"}</strong><br>×1.5 Shiny &amp; Tinh Thể</div>
        <div class="v210-perk ${prog.perk100 ? "unlocked" : ""}"><strong>100% ${prog.perk100 ? "✅" : "🔒"}</strong><br>Sơn Hoàng Kim &amp; 👑 Danh Hiệu</div>
      </div>
      <div style="margin-bottom:8px;">
        <input type="text" id="v210-dex-search" value="${dexSearchQuery.replace(/"/g, "&quot;")}" placeholder="🔍 Tìm nhanh Pokémon theo tên, hệ, bản đồ (không dấu < 1ms)..." style="width:100%;box-sizing:border-box;padding:8px 12px;border-radius:10px;border:1px solid rgba(56,189,248,0.4);background:rgba(15,23,42,0.8);color:#f8fafc;font-size:13px;outline:none;" />
      </div>
      <div class="v210-tabs" style="margin-bottom:8px;">
        <button type="button" class="v210-tab ${dexFilter === "all" ? "active" : ""}" data-df="all">Tất cả (${prog.total})</button>
        <button type="button" class="v210-tab ${dexFilter === "caught" ? "active" : ""}" data-df="caught">Đã bắt (${prog.caughtCount})</button>
        <button type="button" class="v210-tab ${dexFilter === "missing" ? "active" : ""}" data-df="missing">Còn thiếu (${prog.total - prog.caughtCount})</button>
        <button type="button" class="v210-tab ${dexFilter === "shiny" ? "active" : ""}" data-df="shiny">✨ Shiny (${prog.shinyCount})</button>
        <button type="button" class="v210-tab ${dexFilter === "gene" ? "active" : ""}" data-df="gene">🧬 Gen (${prog.mutantCount})</button>
      </div>
      <div class="v210-dex-grid">${cardsHtml || `<div style="grid-column:1/-1;text-align:center;color:#94a3b8;padding:16px;">Không có loài nào trong bộ lọc này.</div>`}</div>
      <div style="display:flex;justify-content:flex-end;margin-top:12px;">
        <button type="button" class="nut-phu-lon" id="v210-dex-close" style="padding:8px 18px;">Đóng (K)</button>
      </div>
    `;

    const searchEl = document.getElementById("v210-dex-search");
    if (searchEl) {
      searchEl.oninput = (ev) => {
        dexSearchQuery = ev.target.value || "";
        const caret = ev.target.selectionStart;
        renderPokedex();
        const nextInput = document.getElementById("v210-dex-search");
        if (nextInput) {
          nextInput.focus();
          try { nextInput.setSelectionRange(caret, caret); } catch (_) {}
        }
      };
    }
    body.querySelectorAll("[data-df]").forEach(btn => {
      btn.onclick = () => { dexFilter = btn.getAttribute("data-df"); renderPokedex(); };
    });
    const gBtn = document.getElementById("v210-toggle-gold");
    if (gBtn) gBtn.onclick = () => {
      v.goldChromeEnabled = v.goldChromeEnabled === false ? true : false;
      if (B().capNhatMoHinhXeDangLai3D) B().capNhatMoHinhXeDangLai3D();
      if (B().save) B().save("toggle_gold_chrome");
      renderPokedex();
    };
    document.getElementById("v210-dex-close").onclick = () => closePokedex();
  }

  function openPokedex() {
    if (B().tamDungVongLap3D) B().tamDungVongLap3D();
    ensureDexModal();
    renderPokedex();
    document.getElementById("v210-dex-modal").classList.add("show");
  }

  function closePokedex() {
    const m = document.getElementById("v210-dex-modal");
    if (m) m.classList.remove("show");
    if (B().tiepTucVongLap3D) B().tiepTucVongLap3D();
  }

  // =========================================================================
  // 1. MY VILLA, 6-PLOT BERRY FARM (ACTIVE ONLINE ONLY) & 3D SHOWCASE
  // =========================================================================
  function getRipePlotCount() {
    const v = ensureVillaState();
    return v.farmPlots.filter(p => p && p.elapsedSec >= p.growSec).length;
  }

  function tickFarmActiveOnline() {
    if (document.hidden || document.visibilityState !== "visible") return;
    const st = B().getState ? B().getState() : null;
    if (!st || !st.doiHinh || st.doiHinh.length === 0) return;

    // Update Master Title HUD if 100% PokéDex
    let mHud = document.getElementById("v210-master-title-hud");
    if (!mHud) {
      mHud = document.createElement("div");
      mHud.id = "v210-master-title-hud";
      mHud.textContent = "👑 Bậc Thầy PokéDex";
      document.body.appendChild(mHud);
    }
    mHud.classList.toggle("show", getDexProgress().perk100 && st.manHienTai === "ban_do");

    const v = ensureVillaState();
    const speed = getFarmSpeedMult();
    let changed = false;
    v.farmPlots.forEach(p => {
      if (!p || p.elapsedSec >= p.growSec) return;
      p.elapsedSec = Math.min(p.growSec, p.elapsedSec + speed);
      changed = true;
    });
    if (changed) {
      const m = document.getElementById("v210-villa-modal");
      if (m && m.classList.contains("show") && villaTab === "farm") {
        renderVillaModal();
      }
    }
  }

  function ensureVillaModal() {
    if (document.getElementById("v210-villa-modal")) return;
    const el = document.createElement("div");
    el.id = "v210-villa-modal";
    el.className = "v210-backdrop";
    el.innerHTML = `<div class="v210-card" id="v210-villa-body"></div>`;
    el.addEventListener("click", (e) => { if (e.target === el) closeVillaModal(); });
    document.body.appendChild(el);
  }

  function renderVillaModal() {
    ensureVillaModal();
    const body = document.getElementById("v210-villa-body");
    const st = B().getState ? B().getState() : null;
    if (!body || !st) return;
    const v = ensureVillaState();
    const td = st.tuiDo || {};
    const gold = st.vang || 0;
    const speedBonusPct = getDexProgress().perk50 ? 20 : 0;

    let contentHtml = "";

    if (villaTab === "farm") {
      const plotsHtml = v.farmPlots.map((p, idx) => {
        if (!p) {
          return `
            <div class="v210-plot">
              <div style="font-size:20px;">🟫</div>
              <div style="font-size:11px;font-weight:700;color:#94a3b8;">Ô Đất #${idx + 1} (Trống)</div>
              <div style="display:flex;flex-direction:column;gap:4px;">
                ${Object.values(SEEDS).map(sd => `<button type="button" class="nut-chinh" data-plant="${idx}:${sd.id}" style="padding:4px 6px;font-size:10px;" ${gold < sd.price ? "disabled" : ""}>Gieo ${sd.ten.split(" ")[0]} (${sd.price}G)</button>`).join("")}
              </div>
            </div>`;
        }
        const sd = SEEDS[p.seedId] || SEEDS.hat_berry;
        const ripe = p.elapsedSec >= p.growSec;
        const pct = Math.min(100, Math.round((p.elapsedSec / p.growSec) * 100));
        const rem = Math.max(0, Math.ceil((p.growSec - p.elapsedSec) / getFarmSpeedMult()));
        return `
          <div class="v210-plot ${ripe ? "ripe" : "growing"}">
            <div style="font-size:22px;">${ripe ? sd.ten.split(" ")[0] : "🌱"}</div>
            <div style="font-size:11px;font-weight:800;color:${ripe ? "#fde047" : "#6ee7b7"};">${sd.ten}</div>
            <div class="v210-bar"><div class="v210-bar-fill" style="width:${pct}%;"></div></div>
            <div style="font-size:10px;color:#cbd5e1;">${ripe ? "✨ ĐÃ CHÍN!" : `Còn ~${rem}s (trực tuyến)`}</div>
            <button type="button" class="${ripe ? "nut-vang" : "nut-phu"}" data-harvest="${idx}" style="padding:5px;font-size:11px;" ${ripe ? "" : "disabled"}>${ripe ? "🧺 Thu hoạch" : "⏳ Đang lớn..."}</button>
          </div>`;
      }).join("");

      const bCount = td.qua_mong_berry || 0;
      const nCount = td.nam_phat_sang || 0;
      const hCount = td.thao_duoc_hiem || 0;

      contentHtml = `
        <div style="font-size:11.5px;color:#cbd5e1;margin-bottom:8px;">
          ⏱️ <strong>Chỉ phát triển khi đang mở game</strong> (tự tạm dừng khi ẩn tab)${speedBonusPct ? ` • <strong style="color:#4ade80;">PokéDex 50%: +${speedBonusPct}% tốc độ!</strong>` : ""} • Vàng: <strong style="color:#fde047;">${gold.toLocaleString("vi-VN")}G</strong>
        </div>
        <div class="v210-farm-grid">${plotsHtml}</div>
        <div style="padding:10px;border-radius:12px;background:rgba(15,23,42,0.85);border:1px solid rgba(52,211,153,0.4);font-size:11.5px;">
          <div style="font-weight:800;color:#6ee7b7;margin-bottom:6px;">⚗️ Chế Tạo Thuốc Miễn Phí Từ Nông Sản (🍓 ${bCount} • 🍄 ${nCount} • 🌿 ${hCount}):</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="nut-chinh" id="v210-craft-hp" style="flex:1;padding:6px;font-size:11px;" ${bCount < 2 ? "disabled" : ""}>🧪 2 🍓 Berry → +1 Thuốc Lớn HP</button>
            <button type="button" class="nut-chinh" id="v210-craft-pp" style="flex:1;padding:6px;font-size:11px;" ${nCount < 2 && hCount < 1 ? "disabled" : ""}>💧 2 🍄 / 1 🌿 → +1 Bình Hồi PP</button>
          </div>
        </div>`;
    } else if (villaTab === "showcase") {
      const xeDb = B().DU_LIEU_XE_HOI || {};
      const owned = Object.keys((st.xeHoi && st.xeHoi.soHuu) || {}).filter(id => xeDb[id]);
      const slotsHtml = v.showcaseCars.map((cid, idx) => {
        const d = cid ? xeDb[cid] : null;
        return `
          <div class="v210-showcase-slot">
            <div style="font-weight:800;color:#fde047;margin-bottom:4px;">🏆 Bục Trưng Bày #${idx + 1}</div>
            <div style="font-size:20px;margin:4px 0;">${d ? d.emoji : "🚘"}</div>
            <div style="font-size:11px;margin-bottom:6px;">${d ? d.ten : "(Trống)"}</div>
            <select data-sc-slot="${idx}" style="width:100%;padding:4px;border-radius:8px;background:#0f172a;color:#f8fafc;border:1px solid #38bdf8;font-size:11px;">
              <option value="">-- Bỏ trống --</option>
              ${owned.map(oid => `<option value="${oid}" ${oid === cid ? "selected" : ""}>${xeDb[oid].emoji} ${xeDb[oid].ten}</option>`).join("")}
            </select>
          </div>`;
      }).join("");
      contentHtml = `
        <div style="font-size:11.5px;color:#cbd5e1;margin-bottom:8px;">
          Chọn tối đa <strong>3 chiếc siêu xe</strong> trưng bày trên 3 bục 3D phát sáng trước sân Biệt Thự để ngắm và khoe với bạn bè P2P!${isGoldChromeActive() ? " <strong style='color:#fde047;'>(Đang phủ Sơn Hoàng Kim 100% PokéDex!)</strong>" : ""}
        </div>
        <div class="v210-showcase-grid">${slotsHtml}</div>`;
    } else {
      const soloBest = st.soloTowerBestFloor || 0;
      const soloWeek = st.soloTowerWeeklyFloor || 0;
      const photos = (st.sandboxV200 && Array.isArray(st.sandboxV200.savedPhotos)) ? st.sandboxV200.savedPhotos : [];
      const prog = getDexProgress();
      contentHtml = `
        <div style="padding:10px;border-radius:12px;background:rgba(15,23,42,0.85);border:1px solid rgba(250,204,21,0.4);margin-bottom:10px;font-size:12px;">
          <div style="font-weight:900;color:#fde047;margin-bottom:4px;">🏆 Kệ Huy Hiệu Biệt Thự</div>
          <div>• 🗼 <strong>Tháp Chế Độ Solo:</strong> Kỷ lục Tầng <b>${soloBest}</b> (Tuần này: Tầng <b>${soloWeek}</b>) ${soloBest >= 50 ? "🌟 Huy Hiệu Truyền Thuyết" : soloBest >= 25 ? "💎 Huy Hiệu Kim Cương" : soloBest >= 10 ? "🥇 Huy Hiệu Vàng" : ""}</div>
          <div>• 📖 <strong>PokéDex:</strong> ${prog.caughtCount}/${prog.total} loài (<b>${prog.pct}%</b>) ${prog.perk100 ? "👑 <b>Bậc Thầy PokéDex</b>" : ""}</div>
        </div>
        <div style="font-weight:800;color:#7dd3fc;font-size:12.5px;">🖼️ Tường Ảnh Kỷ Niệm PokéSnap (${photos.length}/6):</div>
        <div class="v210-photo-wall">
          ${photos.length === 0 ? `<div style="grid-column:1/-1;font-size:11.5px;color:#94a3b8;padding:12px 0;">Chưa có ảnh nào — bấm phím <b>P</b> hoặc nút <b>📸</b> ngoài bản đồ để chụp ảnh treo tường!</div>` : photos.map(ph => `
            <div class="v210-photo-tile">
              <img src="${ph.thumb}" alt="PokéSnap" />
              <div style="padding:2px 4px;color:#fde047;font-weight:700;">⭐ ${ph.score}/100 • ${ph.date || ""}</div>
            </div>`).join("")}
        </div>`;
    }

    body.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <h3 style="margin:0;color:#4ade80;font-size:16.5px;">🏡 Biệt Thự Nông Trại &amp; Sân Trưng Bày</h3>
        <span style="font-size:11px;color:#6ee7b7;font-weight:800;">🟢 Trực tuyến</span>
      </div>
      <div class="v210-tabs">
        <button type="button" class="v210-tab ${villaTab === "farm" ? "active" : ""}" data-vt="farm">🌱 Vườn 6 Ô Đất</button>
        <button type="button" class="v210-tab ${villaTab === "showcase" ? "active" : ""}" data-vt="showcase">🚘 3 Bục Siêu Xe</button>
        <button type="button" class="v210-tab ${villaTab === "gallery" ? "active" : ""}" data-vt="gallery">🖼️ Kệ Huy Hiệu &amp; Ảnh</button>
      </div>
      ${contentHtml}
      <div style="display:flex;justify-content:flex-end;margin-top:12px;">
        <button type="button" class="nut-phu-lon" id="v210-villa-close" style="padding:8px 18px;">Đóng</button>
      </div>
    `;

    body.querySelectorAll("[data-vt]").forEach(btn => {
      btn.onclick = () => { villaTab = btn.getAttribute("data-vt"); renderVillaModal(); };
    });
    body.querySelectorAll("[data-plant]").forEach(btn => {
      btn.onclick = () => {
        const [idxStr, sid] = btn.getAttribute("data-plant").split(":");
        const idx = Number(idxStr);
        const sd = SEEDS[sid];
        if (!sd || st.vang < sd.price) return;
        st.vang -= sd.price;
        v.farmPlots[idx] = { seedId: sid, elapsedSec: 0, growSec: sd.growSec };
        if (B().phatAmThanh) B().phatAmThanh("bam_nut");
        if (B().capNhatThanhTrangThaiBanDo) B().capNhatThanhTrangThaiBanDo();
        if (B().save) B().save("villa_farm_plant");
        renderVillaModal();
      };
    });
    body.querySelectorAll("[data-harvest]").forEach(btn => {
      btn.onclick = () => {
        const idx = Number(btn.getAttribute("data-harvest"));
        const p = v.farmPlots[idx];
        if (!p || p.elapsedSec < p.growSec) return;
        const sd = SEEDS[p.seedId] || SEEDS.hat_berry;
        st.tuiDo[sd.rewardItem] = (st.tuiDo[sd.rewardItem] || 0) + sd.rewardQty;
        if (sd.bonusItem) st.tuiDo[sd.bonusItem] = (st.tuiDo[sd.bonusItem] || 0) + (sd.bonusQty || 1);
        v.farmPlots[idx] = null;
        if (B().phatAmThanh) B().phatAmThanh("hoi_mau");
        if (B().hienThongBaoNoi) B().hienThongBaoNoi(`🧺 Thu hoạch thành công: ${sd.rewardLabel}!`);
        if (B().save) B().save("villa_farm_harvest");
        renderVillaModal();
      };
    });
    const cHp = document.getElementById("v210-craft-hp");
    if (cHp) cHp.onclick = () => {
      if ((st.tuiDo.qua_mong_berry || 0) < 2) return;
      st.tuiDo.qua_mong_berry -= 2;
      st.tuiDo.thuoc_lon = (st.tuiDo.thuoc_lon || 0) + 1;
      if (B().phatAmThanh) B().phatAmThanh("hoi_mau");
      if (B().hienThongBaoNoi) B().hienThongBaoNoi("🧪 Chế tạo miễn phí +1 Thuốc Lớn hồi HP từ Quả Mọng!");
      if (B().save) B().save("villa_craft_hp");
      renderVillaModal();
    };
    const cPp = document.getElementById("v210-craft-pp");
    if (cPp) cPp.onclick = () => {
      if ((st.tuiDo.thao_duoc_hiem || 0) >= 1) st.tuiDo.thao_duoc_hiem -= 1;
      else if ((st.tuiDo.nam_phat_sang || 0) >= 2) st.tuiDo.nam_phat_sang -= 2;
      else return;
      st.tuiDo.thuoc_hoi_pp = (st.tuiDo.thuoc_hoi_pp || 0) + 1;
      if (B().phatAmThanh) B().phatAmThanh("hoi_mau");
      if (B().hienThongBaoNoi) B().hienThongBaoNoi("💧 Chế tạo miễn phí +1 Bình Hồi PP từ Dược Thảo!");
      if (B().save) B().save("villa_craft_pp");
      renderVillaModal();
    };
    body.querySelectorAll("[data-sc-slot]").forEach(sel => {
      sel.onchange = () => {
        const idx = Number(sel.getAttribute("data-sc-slot"));
        v.showcaseCars[idx] = sel.value || null;
        if (B().save) B().save("villa_showcase");
        rebuildVillaShowcase3D();
        renderVillaModal();
      };
    });
    document.getElementById("v210-villa-close").onclick = () => closeVillaModal();
  }

  function openVillaModal(tab) {
    if (tab) villaTab = tab;
    if (B().tamDungVongLap3D) B().tamDungVongLap3D();
    ensureVillaModal();
    renderVillaModal();
    document.getElementById("v210-villa-modal").classList.add("show");
  }

  function closeVillaModal() {
    const m = document.getElementById("v210-villa-modal");
    if (m) m.classList.remove("show");
    if (B().tiepTucVongLap3D) B().tiepTucVongLap3D();
  }

  // --- 3D FARM PLOTS & 3D CAR SHOWCASE PEDESTALS ON DONG_CO ---
  function buildVillaOutdoor3D(scene, homeX, homeZ) {
    if (!scene || typeof THREE === "undefined") return;
    // 6 ô đất 3D bên trái sân Biệt Thự
    const fg = new THREE.Group();
    const baseY = B().layDoCaoDiaHinh ? B().layDoCaoDiaHinh(homeX - 10, homeZ - 3) : 0;
    fg.position.set(homeX - 10, baseY, homeZ - 3);
    for (let i = 0; i < 6; i++) {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const plot = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 0.22, 2.1),
        new THREE.MeshLambertMaterial({ color: 0x78350f })
      );
      plot.position.set((col - 1) * 2.5, 0.11, (row - 0.5) * 2.5);
      const sprout = new THREE.Mesh(
        new THREE.ConeGeometry(0.45, 0.9, 6),
        new THREE.MeshLambertMaterial({ color: 0x22c55e })
      );
      sprout.position.set((col - 1) * 2.5, 0.65, (row - 0.5) * 2.5);
      fg.add(plot, sprout);
    }
    scene.add(fg);
    farmGroup3D = fg;

    rebuildVillaShowcase3D(scene, homeX, homeZ);
  }

  function rebuildVillaShowcase3D(sceneArg, homeXArg, homeZArg) {
    const scene = sceneArg || (B().getScene ? B().getScene() : null);
    if (!scene || typeof THREE === "undefined") return;
    if (showcaseGroup3D) scene.remove(showcaseGroup3D);
    const homeX = homeXArg !== undefined ? homeXArg : 0;
    const homeZ = homeZArg !== undefined ? homeZArg : 38;
    const v = ensureVillaState();
    const g = new THREE.Group();

    [-7.5, 0, 7.5].forEach((dx, idx) => {
      const px = homeX + dx;
      const pz = homeZ - 11.5;
      const py = B().layDoCaoDiaHinh ? B().layDoCaoDiaHinh(px, pz) : 0;
      const ped = new THREE.Mesh(
        new THREE.CylinderGeometry(2.8, 3.1, 0.35, 18),
        new THREE.MeshLambertMaterial({ color: 0x1e293b })
      );
      ped.position.set(px, py + 0.17, pz);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(2.7, 3.05, 24),
        new THREE.MeshBasicMaterial({ color: isGoldChromeActive() ? 0xfacc15 : 0x38bdf8, side: THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(px, py + 0.36, pz);
      g.add(ped, ring);

      const cid = v.showcaseCars[idx];
      if (cid && B().taoMoHinhXe3D) {
        const carM = B().taoMoHinhXe3D(cid, { laTrungBay: true });
        if (carM) {
          carM.position.set(px, py + 0.36, pz);
          carM.scale.set(0.85, 0.85, 0.85);
          carM.rotation.y = Math.PI * 0.18 * (idx - 1);
          g.add(carM);
        }
      }
    });
    scene.add(g);
    showcaseGroup3D = g;
  }

  // Keyboard shortcut 'K' for Living PokéDex
  window.addEventListener("keydown", (e) => {
    if (e.key === "k" || e.key === "K") {
      if (typeof window.isUserTypingInInputV235 === "function" ? window.isUserTypingInInputV235(e) : (e.target && /INPUT|TEXTAREA|SELECT/i.test(e.target.tagName || ""))) return;
      const m = document.getElementById("v210-dex-modal");
      if (m && m.classList.contains("show")) closePokedex();
      else openPokedex();
    }
  });

  // V2.3.2: Subscribe to Single Master Active Timer (freezes instantly when tab hidden)
  if (window.MASTER_ACTIVE_TIMER_V232) {
    window.MASTER_ACTIVE_TIMER_V232.subscribe("villa_farm", () => tickFarmActiveOnline());
  } else {
    setInterval(() => { tickFarmActiveOnline(); }, 1000);
  }

  window.VILLA_POKEDEX_V210 = {
    SEEDS,
    ensureVillaState,
    getDexProgress,
    getCarDiscountMult,
    getFarmSpeedMult,
    getBattleGoldMult,
    getShinyRateMult,
    isGoldChromeActive,
    getPlayerMasterTitle,
    getMissingSpeciesRecommendations,
    getRipePlotCount,
    openPokedex,
    closePokedex,
    openVillaModal,
    closeVillaModal,
    buildVillaOutdoor3D,
    rebuildVillaShowcase3D
  };
})();
