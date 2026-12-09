/* ==========================================================================
   POKÉMON 3D PWA — CREATIVE SANDBOX & EXPANSION v2.0.0 ENGINE
   1. Cắm Trại & Nấu Ăn Dã Ngoại (Camping, Cooking Mini-Game, Bond Level)
   2. Chế Độ Nhiếp Ảnh & Săn Khoảnh Khắc (PokéSnap Photo Mode + Challenges)
   3. Đấu Trường Tốc Độ (Rượt Đuổi Xe Trộm Báu Vật & Bóng Đá Xe Hơi)
   4. Phòng Thí Nghiệm Lai Tạo & Biến Dị Gen (Gene Fusion & Mutant Variants)
   ========================================================================== */
(function () {
  "use strict";

  function B() {
    return window.SANDBOX_V200_BRIDGE || {};
  }

  // V2.3.5: Separate localStorage store for PokéSnap image blobs (keeps Save JSON ultra-lean!)
  const POKESNAP_LOCAL_KEY_V235 = "pokemon_3d_pokesnap_thumbs_v235";
  function loadPhotoThumbsLocalV235() {
    try {
      const raw = localStorage.getItem(POKESNAP_LOCAL_KEY_V235);
      return raw ? JSON.parse(raw) : {};
    } catch (_) { return {}; }
  }
  function savePhotoThumbLocalV235(id, dataUrl) {
    if (!id || !dataUrl) return;
    try {
      const map = loadPhotoThumbsLocalV235();
      map[id] = dataUrl;
      const keys = Object.keys(map);
      while (keys.length > 8) {
        const oldest = keys.shift();
        delete map[oldest];
      }
      localStorage.setItem(POKESNAP_LOCAL_KEY_V235, JSON.stringify(map));
    } catch (_) {
      // Safe fallback on QuotaExceededError: keep Save JSON untouched
    }
  }
  function getPhotoThumbLocalV235(id) {
    const map = loadPhotoThumbsLocalV235();
    return map[id] || null;
  }

  function ensureSandboxState() {
    const st = B().getState ? B().getState() : null;
    if (!st) return { activeMealBuff: null, completedPhotos: [], savedPhotos: [], chaseWins: 0, soccerWins: 0, geneFusions: 0 };
    if (!st.sandboxV200 || typeof st.sandboxV200 !== "object") {
      st.sandboxV200 = { activeMealBuff: null, completedPhotos: [], savedPhotos: [], chaseWins: 0, soccerWins: 0, geneFusions: 0 };
    }
    const sb = st.sandboxV200;
    if (!Array.isArray(sb.completedPhotos)) sb.completedPhotos = [];
    if (!Array.isArray(sb.savedPhotos)) sb.savedPhotos = [];
    // V2.3.5: Auto-migrate legacy base64 thumbs out of Save JSON into separate localStorage gallery
    for (let i = 0; i < sb.savedPhotos.length; i++) {
      const ph = sb.savedPhotos[i];
      if (ph && ph.thumb && typeof ph.thumb === "string") {
        savePhotoThumbLocalV235(ph.id, ph.thumb);
        delete ph.thumb;
      }
      if (ph && ph.dataUrl) delete ph.dataUrl;
    }
    if (!st.tuiDo) st.tuiDo = {};
    return sb;
  }

  // =========================================================================
  // 1. CẮM TRẠI & NẤU ĂN DÃ NGOẠI (CAMPING & COOKING MINI-GAME)
  // =========================================================================
  const RECIPES = [
    {
      id: "sup_cay",
      ten: "🌶️ Súp Cay Hỏa Diễm",
      buffDesc: "+25% Tỷ lệ Chí Mạng trong 10 phút",
      durationSec: 600,
      cost: { qua_mong_berry: 2, nam_phat_sang: 1 }
    },
    {
      id: "tra_thao_moc",
      ten: "🍵 Trà Thảo Mộc Dịu Mát",
      buffDesc: "Tự hồi 10% HP toàn đội sau mỗi trận trong 10 phút",
      durationSec: 600,
      cost: { qua_mong_berry: 2, mat_ong_rung: 1 }
    },
    {
      id: "banh_ngot_sao",
      ten: "🍰 Bánh Ngọt Ánh Sao",
      buffDesc: "×1.5 tỷ lệ gặp quái Hiếm / Shiny trong 10 phút",
      durationSec: 600,
      cost: { mat_ong_rung: 1, ca_tuoi: 1, nam_phat_sang: 1 }
    }
  ];

  let campGroup3D = null;
  let campActive = false;
  let stirRaf = 0;
  let stirRecipeId = null;
  let stirPos = 0;
  let stirDir = 1;
  let forageAccum = 0;

  function clearCamp3D() {
    const scene = B().getScene ? B().getScene() : null;
    if (campGroup3D && scene) scene.remove(campGroup3D);
    campGroup3D = null;
    campActive = false;
  }

  function setupCampHere() {
    const st = B().getState ? B().getState() : null;
    if (!st || st.manHienTai !== "ban_do") return;
    if (st.xeHoi && st.xeHoi.dangLaiXe) {
      if (B().hienThongBaoNoi) B().hienThongBaoNoi("⛺ Hãy xuống xe (phím F) trước khi Dựng Trại Dã Ngoại nhé!");
      return;
    }
    const scene = B().getScene ? B().getScene() : null;
    if (!scene || typeof THREE === "undefined") return;
    clearCamp3D();

    const px = st.viTri3D.x;
    const pz = st.viTri3D.z;
    const py = B().layDoCaoDiaHinh ? B().layDoCaoDiaHinh(px, pz) : 0;

    const g = new THREE.Group();
    g.position.set(px, py, pz);

    // Lều dã ngoại ấm áp + Lửa trại + Nồi nấu canh
    const tent = new THREE.Mesh(
      new THREE.ConeGeometry(2.1, 2.3, 4),
      new THREE.MeshLambertMaterial({ color: 0xf97316 })
    );
    tent.rotation.y = Math.PI / 4;
    tent.position.set(-2.6, 1.15, -1.8);

    const fireBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.7, 0.85, 0.2, 10),
      new THREE.MeshLambertMaterial({ color: 0x57534e })
    );
    fireBase.position.set(0, 0.1, 0);

    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.45, 0.95, 7),
      new THREE.MeshBasicMaterial({ color: 0xfb923c })
    );
    flame.position.set(0, 0.58, 0);

    const pot = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 10, 8),
      new THREE.MeshLambertMaterial({ color: 0x1e293b })
    );
    pot.position.set(0, 0.95, 0);

    g.add(tent, fireBase, flame, pot);

    // Triệu hồi toàn bộ đội hình Pokémon quây quần quanh lửa trại
    const party = (st.doiHinh || []).filter(q => q && !q.isEgg).slice(0, 6);
    party.forEach((mon, idx) => {
      const ang = (idx / Math.max(1, party.length)) * Math.PI * 2;
      const rad = 2.45;
      let m3d = null;
      if (B().taoMoHinhQuai3D) {
        try { m3d = B().taoMoHinhQuai3D(mon.id); } catch (e) {}
      }
      if (!m3d) {
        m3d = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), new THREE.MeshLambertMaterial({ color: 0x38bdf8 }));
        m3d.position.y = 0.5;
      }
      m3d.position.set(Math.cos(ang) * rad, 0.1, Math.sin(ang) * rad);
      m3d.lookAt(0, 0.4, 0);
      g.add(m3d);
    });

    scene.add(g);
    campGroup3D = g;
    campActive = true;
    if (B().phatAmThanh) B().phatAmThanh("hoi_mau");
    if (B().hienThongBaoNoi) B().hienThongBaoNoi("⛺ Đã dựng trại & triệu hồi đội hình quây quần quanh lửa trại!");
    openCookingModal();
  }

  function updateForaging(dt, isMovingOnFoot) {
    if (!isMovingOnFoot) return;
    forageAccum += dt;
    if (forageAccum < 14) return; // Throttled passive foraging
    forageAccum = 0;
    const st = B().getState ? B().getState() : null;
    if (!st || !st.tuiDo) return;
    if (Math.random() > 0.42) return;
    const pool = [
      { id: "qua_mong_berry", label: "🍓 Quả Mọng Berry" },
      { id: "nam_phat_sang", label: "🍄 Nấm Phát Sáng" },
      { id: "mat_ong_rung", label: "🍯 Mật Ong Rừng" },
      { id: "ca_tuoi", label: "🐟 Cá Tươi" }
    ];
    const pick = pool[Math.floor(Math.random() * pool.length)];
    st.tuiDo[pick.id] = (st.tuiDo[pick.id] || 0) + 1;
    if (B().hienThongBaoNoi) B().hienThongBaoNoi(`🌿 Nhặt được +1 ${pick.label} dã ngoại!`);
  }

  function ensureCookingModal() {
    if (document.getElementById("v200-camp-cook-modal")) return;
    const el = document.createElement("div");
    el.id = "v200-camp-cook-modal";
    el.className = "v200-modal-backdrop";
    el.innerHTML = `<div class="v200-modal-card" id="v200-camp-cook-body"></div>`;
    el.addEventListener("click", (e) => { if (e.target === el) closeCookingModal(); });
    document.body.appendChild(el);
  }

  function stopStirLoop() {
    if (stirRaf) cancelAnimationFrame(stirRaf);
    stirRaf = 0;
    stirRecipeId = null;
  }

  function startStirMiniGame(recipeId) {
    stopStirLoop();
    stirRecipeId = recipeId;
    stirPos = 5;
    stirDir = 1;
    renderCookingModal();
    function step() {
      if (!stirRecipeId) return;
      stirPos += stirDir * 2.1;
      if (stirPos >= 96) { stirPos = 96; stirDir = -1; }
      else if (stirPos <= 2) { stirPos = 2; stirDir = 1; }
      const needle = document.getElementById("v200-stir-needle");
      if (needle) needle.style.left = stirPos + "%";
      stirRaf = requestAnimationFrame(step);
    }
    stirRaf = requestAnimationFrame(step);
  }

  function finishStirMiniGame() {
    if (!stirRecipeId) return;
    const recipe = RECIPES.find(r => r.id === stirRecipeId);
    const hitPos = stirPos;
    stopStirLoop();
    const st = B().getState ? B().getState() : null;
    if (!recipe || !st) return;

    // Deduct ingredients
    Object.entries(recipe.cost).forEach(([k, v]) => {
      st.tuiDo[k] = Math.max(0, (st.tuiDo[k] || 0) - v);
    });

    const isPerfect = hitPos >= 38 && hitPos <= 62;
    const bondGain = isPerfect ? 15 : 8;
    (st.doiHinh || []).forEach(q => {
      if (q && !q.isEgg) q.friendship = Math.min(100, (Number(q.friendship) || 20) + bondGain);
    });

    const sb = ensureSandboxState();
    sb.activeMealBuff = {
      id: recipe.id,
      ten: recipe.ten,
      desc: recipe.buffDesc,
      remainingSec: recipe.durationSec,
      perfect: isPerfect
    };

    if (B().phatAmThanh) B().phatAmThanh("len_cap");
    if (B().hienThongBaoNoi) {
      B().hienThongBaoNoi(`${isPerfect ? "🌟 NẤU HOÀN HẢO!" : "🍲 Nấu thành công!"} ${recipe.ten} (10 phút) • Cả đội +${bondGain} ❤️ Thân Thiết!`);
    }
    updateMealBuffHud();
    if (B().save) B().save("cooking_v200");
    renderCookingModal();
  }

  function renderCookingModal() {
    ensureCookingModal();
    const body = document.getElementById("v200-camp-cook-body");
    const st = B().getState ? B().getState() : null;
    if (!body || !st) return;
    const sb = ensureSandboxState();
    const td = st.tuiDo || {};
    const b1 = td.qua_mong_berry || 0, b2 = td.nam_phat_sang || 0, b3 = td.mat_ong_rung || 0, b4 = td.ca_tuoi || 0;

    const activeStr = sb.activeMealBuff && sb.activeMealBuff.remainingSec > 0
      ? `<div style="padding:8px 10px;border-radius:10px;background:rgba(124,45,18,0.55);border:1px solid #fb923c;margin-bottom:10px;font-size:12px;">🍲 <strong>Đang kích hoạt:</strong> ${sb.activeMealBuff.ten} — ${sb.activeMealBuff.desc} (còn <strong>${Math.ceil(sb.activeMealBuff.remainingSec / 60)} phút</strong>)</div>`
      : "";

    const recipesHtml = RECIPES.map(r => {
      const ok = Object.entries(r.cost).every(([k, v]) => (td[k] || 0) >= v);
      const costLabels = { qua_mong_berry: "🍓 Berry", nam_phat_sang: "🍄 Nấm", mat_ong_rung: "🍯 Mật Ong", ca_tuoi: "🐟 Cá Tươi" };
      const costTxt = Object.entries(r.cost).map(([k, v]) => `${costLabels[k]} ×${v}`).join(" + ");
      return `
        <div class="v200-recipe-card">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>${r.ten}</strong>
            <span style="font-size:11px;color:#fde047;">${costTxt}</span>
          </div>
          <div style="font-size:11.5px;color:#cbd5e1;margin:4px 0;">${r.buffDesc} • Tăng ❤️ Thân Thiết toàn đội</div>
          <button type="button" class="nut-chinh" data-cook-id="${r.id}" style="width:100%;padding:6px;font-size:11.5px;" ${!ok || stirRecipeId ? "disabled" : ""}>🔥 Nấu Món Này</button>
        </div>`;
    }).join("");

    const stirHtml = stirRecipeId ? `
      <div class="v200-stir-box">
        <div style="font-weight:900;color:#fde047;font-size:13px;">🥄 MINI-GAME KHUẤY NỒI CANH!</div>
        <div style="font-size:11.5px;color:#fed7aa;">Bấm <strong>KHUẤY NGAY!</strong> khi vạch trắng đi vào vùng Xanh-Vàng để nấu Hoàn Hảo (+15 ❤️ Thân Thiết)!</div>
        <div class="v200-stir-track">
          <div class="v200-stir-zone"></div>
          <div class="v200-stir-needle" id="v200-stir-needle"></div>
        </div>
        <button type="button" class="nut-vang" id="v200-stir-hit" style="width:100%;padding:9px;font-size:13px;font-weight:900;">🥄 KHUẤY NGAY!</button>
      </div>` : "";

    body.innerHTML = `
      <div class="v200-head">
        <h3 class="v200-title" style="color:#fb923c;">⛺ Cắm Trại &amp; Nấu Ăn Dã Ngoại</h3>
        <button type="button" class="nut-phu" id="v200-gather-btn" style="padding:5px 10px;font-size:11px;">🌿 Hái nguyên liệu quanh trại</button>
      </div>
      <div class="v200-pill-row">
        <span class="v200-pill">🍓 Berry: <strong>${b1}</strong></span>
        <span class="v200-pill">🍄 Nấm: <strong>${b2}</strong></span>
        <span class="v200-pill">🍯 Mật Ong: <strong>${b3}</strong></span>
        <span class="v200-pill">🐟 Cá Tươi: <strong>${b4}</strong></span>
      </div>
      ${activeStr}
      ${stirHtml}
      ${recipesHtml}
      <div style="font-size:11px;color:#94a3b8;margin-top:6px;">❤️ Khi Thân Thiết đạt <b>80+</b>, Pokémon có thể tự <b>né đòn Chí mạng</b> hoặc <b>gồng mình trụ lại 1 HP</b> vì bạn trong trận!</div>
      <div style="display:flex;justify-content:space-between;gap:8px;margin-top:12px;">
        <button type="button" class="nut-phu" id="v200-pack-camp" style="padding:7px 12px;font-size:11.5px;">🎒 Thu dọn trại</button>
        <button type="button" class="nut-phu-lon" id="v200-close-cook" style="padding:7px 18px;">Đóng</button>
      </div>
    `;

    body.querySelectorAll("[data-cook-id]").forEach(btn => {
      btn.onclick = () => startStirMiniGame(btn.getAttribute("data-cook-id"));
    });
    const hitBtn = document.getElementById("v200-stir-hit");
    if (hitBtn) hitBtn.onclick = () => finishStirMiniGame();
    const gBtn = document.getElementById("v200-gather-btn");
    if (gBtn) gBtn.onclick = () => {
      const ids = ["qua_mong_berry", "nam_phat_sang", "mat_ong_rung", "ca_tuoi"];
      const r1 = ids[Math.floor(Math.random() * ids.length)];
      const r2 = ids[Math.floor(Math.random() * ids.length)];
      st.tuiDo[r1] = (st.tuiDo[r1] || 0) + 1;
      st.tuiDo[r2] = (st.tuiDo[r2] || 0) + 1;
      if (B().phatAmThanh) B().phatAmThanh("bam_nut");
      if (B().hienThongBaoNoi) B().hienThongBaoNoi("🌿 Đã thu thập nguyên liệu dã ngoại quanh trại!");
      renderCookingModal();
    };
    document.getElementById("v200-pack-camp").onclick = () => { clearCamp3D(); closeCookingModal(); };
    document.getElementById("v200-close-cook").onclick = () => closeCookingModal();
  }

  function openCookingModal() {
    if (B().tamDungVongLap3D) B().tamDungVongLap3D();
    ensureCookingModal();
    renderCookingModal();
    document.getElementById("v200-camp-cook-modal").classList.add("show");
  }

  function closeCookingModal() {
    stopStirLoop();
    const m = document.getElementById("v200-camp-cook-modal");
    if (m) m.classList.remove("show");
    if (B().tiepTucVongLap3D) B().tiepTucVongLap3D();
  }

  function updateMealBuffHud() {
    let hud = document.getElementById("v200-meal-buff-hud");
    if (!hud) {
      hud = document.createElement("div");
      hud.id = "v200-meal-buff-hud";
      document.body.appendChild(hud);
    }
    const sb = ensureSandboxState();
    const b = sb.activeMealBuff;
    if (!b || b.remainingSec <= 0) {
      hud.classList.remove("show");
      return;
    }
    const mm = Math.floor(b.remainingSec / 60);
    const ss = String(b.remainingSec % 60).padStart(2, "0");
    hud.textContent = `${b.ten} (${mm}:${ss})`;
    hud.classList.add("show");
  }

  function getMealCritBonus() {
    const sb = ensureSandboxState();
    return (sb.activeMealBuff && sb.activeMealBuff.id === "sup_cay" && sb.activeMealBuff.remainingSec > 0) ? 0.25 : 0;
  }

  function getMealRareShinyMult() {
    const sb = ensureSandboxState();
    return (sb.activeMealBuff && sb.activeMealBuff.id === "banh_ngot_sao" && sb.activeMealBuff.remainingSec > 0) ? 1.5 : 1.0;
  }

  function onAfterBattleMealHeal() {
    const sb = ensureSandboxState();
    const st = B().getState ? B().getState() : null;
    if (!st || !sb.activeMealBuff || sb.activeMealBuff.id !== "tra_thao_moc" || sb.activeMealBuff.remainingSec <= 0) return;
    (st.doiHinh || []).forEach(q => {
      if (q && !q.isEgg && q.hpHienTai > 0 && q.hpHienTai < q.hpToiDa) {
        q.hpHienTai = Math.min(q.hpToiDa, q.hpHienTai + Math.max(1, Math.round(q.hpToiDa * 0.10)));
      }
    });
  }

  function tryBondEndure1Hp(mon) {
    if (!mon || mon.isEgg || mon.daDungBondEndureV200) return false;
    const bond = Number(mon.friendship) || 20;
    if (bond < 80) return false;
    if (Math.random() < (bond >= 95 ? 0.30 : 0.20)) {
      mon.daDungBondEndureV200 = true;
      mon.hpHienTai = 1;
      return true;
    }
    return false;
  }

  function tryBondDodgeCrit(mon) {
    if (!mon || mon.isEgg) return false;
    const bond = Number(mon.friendship) || 20;
    return bond >= 80 && Math.random() < 0.35;
  }

  // =========================================================================
  // 2. CHẾ ĐỘ NHIẾP ẢNH & SĂN KHOẢNH KHẮC (POKÉSNAP PHOTO MODE)
  // =========================================================================
  const PHOTO_CHALLENGES = [
    { id: "snap_bridge", title: "Chụp một con quái hoặc khoảnh khắc gần Cầu Vượt Biển", gold: 500, bp: 60 },
    { id: "snap_shiny",  title: "Chụp một Pokémon Ánh Kim (Shiny) hoặc đội hình thân thiết", gold: 800, bp: 100 },
    { id: "snap_car",    title: "Chụp cả đội hình ngồi trên xe 4 chỗ", gold: 600, bp: 80 },
    { id: "snap_camp",   title: "Chụp khoảnh khắc Cắm Trại quanh lửa trại ấm áp", gold: 550, bp: 70 },
    { id: "snap_tower",  title: "Chụp 🗼 Tháp Chế Độ Solo hoặc 🏠 Nhà Của Tôi", gold: 500, bp: 60 }
  ];

  const PHOTO_FILTERS = {
    anime:   { label: "✨ Anime Tươi Sáng", css: "contrast(1.12) saturate(1.32) brightness(1.05)" },
    sunset:  { label: "🌅 Hoàng Hôn",       css: "sepia(0.32) saturate(1.45) hue-rotate(-14deg) brightness(1.02)" },
    classic: { label: "🎞️ Cổ Điển",         css: "sepia(0.55) contrast(1.08) brightness(0.95)" }
  };

  let photoModeActive = false;
  let photoYaw = 0, photoPitch = 0.35, photoZoom = 8.5;
  let photoFilter = "anime";

  function ensurePhotoOverlay() {
    if (document.getElementById("v200-photo-overlay")) return;
    const ov = document.createElement("div");
    ov.id = "v200-photo-overlay";
    ov.innerHTML = `
      <div class="v200-photo-frame"></div>
      <div class="v200-photo-topbar">
        <span>📸 POKÉSNAP PHOTO MODE</span>
        <span id="v200-photo-challenge-count" style="color:#fde047;">0/5 Nhiệm vụ</span>
      </div>
      <div class="v200-photo-controls">
        <div class="v200-photo-sliders">
          <label>Xoay 360°<input type="range" id="v200-ph-yaw" min="-314" max="314" value="0" /></label>
          <label>Góc Nghiêng<input type="range" id="v200-ph-pitch" min="8" max="125" value="35" /></label>
          <label>Thu Phóng<input type="range" id="v200-ph-zoom" min="35" max="180" value="85" /></label>
        </div>
        <div class="v200-photo-actions">
          <button type="button" class="v200-filter-btn active" data-ph-filter="anime">✨ Anime Tươi Sáng</button>
          <button type="button" class="v200-filter-btn" data-ph-filter="sunset">🌅 Hoàng Hôn</button>
          <button type="button" class="v200-filter-btn" data-ph-filter="classic">🎞️ Cổ Điển</button>
          <button type="button" class="nut-vang" id="v200-ph-snap" style="padding:6px 14px;font-size:12px;font-weight:900;">📷 CHỤP &amp; TẢI .PNG</button>
          <button type="button" class="nut-phu" id="v200-ph-quests" style="padding:6px 10px;font-size:11.5px;">📋 Nhiệm vụ Giáo Sư</button>
          <button type="button" class="nut-phu" id="v200-ph-exit" style="padding:6px 10px;font-size:11.5px;">✖ Thoát (P)</button>
        </div>
      </div>
    `;
    document.body.appendChild(ov);

    const syncCam = () => {
      photoYaw = Number(document.getElementById("v200-ph-yaw").value) / 100;
      photoPitch = Number(document.getElementById("v200-ph-pitch").value) / 100;
      photoZoom = Number(document.getElementById("v200-ph-zoom").value) / 10;
      renderPhotoCameraFrame();
    };
    document.getElementById("v200-ph-yaw").oninput = syncCam;
    document.getElementById("v200-ph-pitch").oninput = syncCam;
    document.getElementById("v200-ph-zoom").oninput = syncCam;

    ov.querySelectorAll("[data-ph-filter]").forEach(btn => {
      btn.onclick = () => {
        photoFilter = btn.getAttribute("data-ph-filter");
        ov.querySelectorAll("[data-ph-filter]").forEach(b => b.classList.toggle("active", b === btn));
        const cvs = B().getRendererDom ? B().getRendererDom() : null;
        if (cvs) cvs.style.filter = (PHOTO_FILTERS[photoFilter] || PHOTO_FILTERS.anime).css;
      };
    });

    document.getElementById("v200-ph-snap").onclick = () => captureAndEvaluatePhoto();
    document.getElementById("v200-ph-quests").onclick = () => showPhotoChallengesAlert();
    document.getElementById("v200-ph-exit").onclick = () => closePhotoMode();
  }

  function renderPhotoCameraFrame() {
    const st = B().getState ? B().getState() : null;
    const cam = B().getCamera ? B().getCamera() : null;
    const renderer = B().getRenderer ? B().getRenderer() : null;
    const scene = B().getScene ? B().getScene() : null;
    if (!st || !cam || !renderer || !scene) return;
    const tx = st.viTri3D.x;
    const tz = st.viTri3D.z;
    const ty = (B().layDoCaoDiaHinh ? B().layDoCaoDiaHinh(tx, tz) : 0) + 1.4;
    cam.position.set(
      tx + photoZoom * Math.sin(photoYaw) * Math.cos(photoPitch),
      ty + photoZoom * Math.sin(photoPitch),
      tz + photoZoom * Math.cos(photoYaw) * Math.cos(photoPitch)
    );
    cam.lookAt(tx, ty, tz);
    renderer.render(scene, cam);
  }

  function openPhotoMode() {
    const st = B().getState ? B().getState() : null;
    if (!st || st.manHienTai !== "ban_do") return;
    if (photoModeActive) { closePhotoMode(); return; }
    photoModeActive = true;
    if (B().tamDungVongLap3D) B().tamDungVongLap3D();
    ensurePhotoOverlay();
    const sb = ensureSandboxState();
    const cntEl = document.getElementById("v200-photo-challenge-count");
    if (cntEl) cntEl.textContent = `${sb.completedPhotos.length}/${PHOTO_CHALLENGES.length} Nhiệm vụ`;

    // Ẩn tạm HUD bản đồ để chụp ảnh sạch
    const hudWrap = document.getElementById("lop-giao-dien-ban-do");
    if (hudWrap) hudWrap.style.visibility = "hidden";
    const cvs = B().getRendererDom ? B().getRendererDom() : null;
    if (cvs) cvs.style.filter = (PHOTO_FILTERS[photoFilter] || PHOTO_FILTERS.anime).css;

    document.getElementById("v200-photo-overlay").classList.add("show");
    renderPhotoCameraFrame();
  }

  function closePhotoMode() {
    if (!photoModeActive) return;
    photoModeActive = false;
    const ov = document.getElementById("v200-photo-overlay");
    if (ov) ov.classList.remove("show");
    const hudWrap = document.getElementById("lop-giao-dien-ban-do");
    if (hudWrap) hudWrap.style.visibility = "";
    const cvs = B().getRendererDom ? B().getRendererDom() : null;
    if (cvs) cvs.style.filter = "";
    if (B().tiepTucVongLap3D) B().tiepTucVongLap3D();
  }

  function evaluatePhotoChallenges() {
    const st = B().getState ? B().getState() : null;
    const cam = B().getCamera ? B().getCamera() : null;
    if (!st || !cam || typeof THREE === "undefined") return [];
    const sb = ensureSandboxState();
    const frustum = new THREE.Frustum();
    const projScreenMatrix = new THREE.Matrix4();
    cam.updateMatrixWorld();
    projScreenMatrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projScreenMatrix);

    const px = st.viTri3D.x, pz = st.viTri3D.z;
    const py = B().layDoCaoDiaHinh ? B().layDoCaoDiaHinh(px, pz) : 0;
    const inView = (x, y, z) => frustum.containsPoint(new THREE.Vector3(x, y, z));
    const hits = [];

    // 1. Gần Cầu Vượt Biển (z < -16)
    if (!sb.completedPhotos.includes("snap_bridge") && pz < -14 && inView(px, py + 1.2, pz)) {
      hits.push(PHOTO_CHALLENGES[0]);
    }
    // 2. Có Shiny trong đội hình hoặc đội hình thân thiết (>=60)
    const hasShinyOrBond = (st.doiHinh || []).some(q => q && (q.isShiny || q.laAnhKim || (q.friendship || 0) >= 60));
    if (!sb.completedPhotos.includes("snap_shiny") && hasShinyOrBond && inView(px, py + 1.0, pz)) {
      hits.push(PHOTO_CHALLENGES[1]);
    }
    // 3. Cả đội hình ngồi trên xe 4 chỗ
    if (!sb.completedPhotos.includes("snap_car") && st.xeHoi && st.xeHoi.dangLaiXe && inView(px, py + 1.2, pz)) {
      hits.push(PHOTO_CHALLENGES[2]);
    }
    // 4. Khoảnh khắc Cắm Trại quanh lửa trại
    if (!sb.completedPhotos.includes("snap_camp") && campActive && campGroup3D && inView(campGroup3D.position.x, campGroup3D.position.y + 1, campGroup3D.position.z)) {
      hits.push(PHOTO_CHALLENGES[3]);
    }
    // 5. Tháp Chế Độ Solo hoặc Nhà Của Tôi
    const nearTower = Math.hypot(px - 15.5, pz - (-20.5)) < 18 && inView(15.5, 3, -20.5);
    const nearHome = Math.hypot(px - 0, pz - 38) < 18 && inView(0, 3, 38);
    if (!sb.completedPhotos.includes("snap_tower") && (nearTower || nearHome)) {
      hits.push(PHOTO_CHALLENGES[4]);
    }
    return hits;
  }

  function captureAndEvaluatePhoto() {
    renderPhotoCameraFrame();
    const srcCvs = B().getRendererDom ? B().getRendererDom() : null;
    if (!srcCvs) return;

    // Xuất ảnh .png có áp bộ lọc màu
    const out = document.createElement("canvas");
    out.width = srcCvs.width || 1280;
    out.height = srcCvs.height || 720;
    const ctx = out.getContext("2d");
    ctx.filter = (PHOTO_FILTERS[photoFilter] || PHOTO_FILTERS.anime).css;
    ctx.drawImage(srcCvs, 0, 0, out.width, out.height);
    ctx.filter = "none";

    // Tải file .png về máy
    const dataUrl = out.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `pokesnap_${Date.now()}.png`;
    a.click();

    // Lưu Ảnh Kỷ Niệm thu nhỏ vào JSON Save (treo tường Nhà Của Tôi)
    const sb = ensureSandboxState();
    const st = B().getState ? B().getState() : null;
    const thumb = document.createElement("canvas");
    thumb.width = 240;
    thumb.height = 135;
    thumb.getContext("2d").drawImage(out, 0, 0, 240, 135);
    const score = 78 + Math.floor(Math.random() * 23);
    const photoId = "ph_" + Date.now();
    savePhotoThumbLocalV235(photoId, thumb.toDataURL("image/jpeg", 0.55));
    // V2.3.5: Only lightweight metadata is stored in Save JSON (zero base64 bloat)
    sb.savedPhotos.unshift({
      id: photoId,
      score,
      filter: photoFilter,
      date: new Date().toLocaleDateString("vi-VN")
    });
    sb.savedPhotos = sb.savedPhotos.slice(0, 6);

    // Chấm điểm Nhiệm vụ Săn Ảnh của Giáo Sư
    const matched = evaluatePhotoChallenges();
    let msg = `📸 Đã chụp & tải ảnh PokéSnap (.png) — Điểm khung hình: ${score}/100!`;
    if (matched.length > 0 && st) {
      let gSum = 0, bpSum = 0;
      matched.forEach(ch => {
        sb.completedPhotos.push(ch.id);
        gSum += ch.gold;
        bpSum += ch.bp;
      });
      st.vang = (st.vang || 0) + gSum;
      st.battlePoints = (st.battlePoints || 0) + bpSum;
      msg = `🏆 HOÀN THÀNH ${matched.length} NHIỆM VỤ SĂN ẢNH! +${gSum}🪙 & +${bpSum} BP (Đã lưu Ảnh Kỷ Niệm vào Nhà Của Tôi)!`;
      if (B().capNhatThanhTrangThaiBanDo) B().capNhatThanhTrangThaiBanDo();
    }
    const cntEl = document.getElementById("v200-photo-challenge-count");
    if (cntEl) cntEl.textContent = `${sb.completedPhotos.length}/${PHOTO_CHALLENGES.length} Nhiệm vụ`;
    if (B().phatAmThanh) B().phatAmThanh("len_cap");
    if (B().hienThongBaoNoi) B().hienThongBaoNoi(msg);
    if (B().save) B().save("pokesnap_v200");
  }

  function showPhotoChallengesAlert() {
    const sb = ensureSandboxState();
    const lines = PHOTO_CHALLENGES.map(c => `${sb.completedPhotos.includes(c.id) ? "✅" : "⬜"} ${c.title} (+${c.gold}🪙, +${c.bp} BP)`);
    if (B().hienThongBaoNoi) B().hienThongBaoNoi("📋 Nhiệm Vụ Săn Ảnh: " + lines.join(" | "));
  }

  // =========================================================================
  // 3. ĐẤU TRƯỜNG TỐC ĐỘ: RƯỢT ĐUỔI XE TRỘM & BÓNG ĐÁ XE HƠI
  // =========================================================================
  let chaseState = null; // { mesh, shieldHp, maxShield, x, z, vz, timer, ramCd }
  let chaseAutoTimer = 0;
  let soccerState = null; // { group, ball, aiCar, ballVx, ballVz, scoreP, scoreAI, timeLeft, originX, originZ }

  function ensureActionHud() {
    if (document.getElementById("v200-action-hud")) return;
    const el = document.createElement("div");
    el.id = "v200-action-hud";
    el.innerHTML = `
      <div id="v200-act-title" style="font-weight:900;color:#fde047;">🏎️ ĐẤU TRƯỜNG TỐC ĐỘ</div>
      <div id="v200-act-sub" style="font-size:11.5px;color:#e0f2fe;"></div>
      <div class="v200-shield-track" id="v200-act-bar-wrap"><div class="v200-shield-fill" id="v200-act-bar"></div></div>
    `;
    document.body.appendChild(el);
  }

  function startHighwayChase() {
    const st = B().getState ? B().getState() : null;
    const scene = B().getScene ? B().getScene() : null;
    if (!st || !scene || typeof THREE === "undefined") return;
    stopHighwayChase();
    stopCarSoccer();

    const g = new THREE.Group();
    const van = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 1.5, 4.6),
      new THREE.MeshLambertMaterial({ color: 0x1e1b4b })
    );
    van.position.y = 0.95;
    const chest = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.7, 0.8),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 })
    );
    chest.position.set(0, 2.0, -0.8);
    const shield = new THREE.Mesh(
      new THREE.SphereGeometry(2.9, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.34, wireframe: true })
    );
    shield.position.y = 1.3;
    g.add(van, chest, shield);

    const startX = st.viTri3D.x;
    const startZ = st.viTri3D.z - 10;
    g.position.set(startX, (B().layDoCaoDiaHinh ? B().layDoCaoDiaHinh(startX, startZ) : 0), startZ);
    scene.add(g);

    chaseState = { mesh: g, shieldMesh: shield, shieldHp: 100, maxShield: 100, x: startX, z: startZ, angle: 0, timeLeft: 45, ramCd: 0 };
    if (B().phatAmThanh) B().phatAmThanh("canh_bao");
    if (B().hienThongBaoNoi) B().hienThongBaoNoi("🚨 XE TRỘM BÁU VẬT XUẤT HIỆN! Lái xe giữ Shift Boost húc vỡ khiên năng lượng trước khi chúng tẩu thoát!");
  }

  function stopHighwayChase() {
    const scene = B().getScene ? B().getScene() : null;
    if (chaseState && chaseState.mesh && scene) scene.remove(chaseState.mesh);
    chaseState = null;
    const hud = document.getElementById("v200-action-hud");
    if (hud && !soccerState) hud.classList.remove("show");
  }

  function startCarSoccer() {
    const st = B().getState ? B().getState() : null;
    const scene = B().getScene ? B().getScene() : null;
    if (!st || !scene || typeof THREE === "undefined") return;
    stopHighwayChase();
    stopCarSoccer();

    const ox = st.viTri3D.x;
    const oz = st.viTri3D.z - 6;
    const oy = B().layDoCaoDiaHinh ? B().layDoCaoDiaHinh(ox, oz) : 0;

    const g = new THREE.Group();
    g.position.set(ox, oy, oz);

    // Sân bóng mini ven biển (24m x 36m) + 2 khung thành phát sáng
    const pitch = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 36),
      new THREE.MeshLambertMaterial({ color: 0x16a34a })
    );
    pitch.rotation.x = -Math.PI / 2;
    pitch.position.y = 0.08;
    const goalBlue = new THREE.Mesh(new THREE.BoxGeometry(8, 3.2, 0.5), new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55 }));
    goalBlue.position.set(0, 1.6, 18);
    const goalRed = new THREE.Mesh(new THREE.BoxGeometry(8, 3.2, 0.5), new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.55 }));
    goalRed.position.set(0, 1.6, -18);

    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(1.45, 16, 12),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0x38bdf8, emissiveIntensity: 0.35 })
    );
    ball.position.set(0, 1.45, 0);

    const aiCar = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 1.1, 4.0),
      new THREE.MeshLambertMaterial({ color: 0xef4444 })
    );
    aiCar.position.set(0, 0.65, -13);

    g.add(pitch, goalBlue, goalRed, ball, aiCar);
    scene.add(g);

    soccerState = { group: g, ball, aiCar, ballVx: 0, ballVz: 0, scoreP: 0, scoreAI: 0, timeLeft: 90, ox, oz };
    if (B().phatAmThanh) B().phatAmThanh("len_cap");
    if (B().hienThongBaoNoi) B().hienThongBaoNoi("⚽ BÓNG ĐÁ XE HƠI BẮT ĐẦU! Lái xe húc bóng vào khung thành ĐỎ (phía trước) — ai ghi 3 bàn trước sẽ thắng!");
  }

  function stopCarSoccer() {
    const scene = B().getScene ? B().getScene() : null;
    if (soccerState && soccerState.group && scene) scene.remove(soccerState.group);
    soccerState = null;
    const hud = document.getElementById("v200-action-hud");
    if (hud && !chaseState) hud.classList.remove("show");
  }

  function updateCarActionEvents(dt) {
    const st = B().getState ? B().getState() : null;
    if (!st || st.manHienTai !== "ban_do") return;
    ensureActionHud();
    const hud = document.getElementById("v200-action-hud");
    const titleEl = document.getElementById("v200-act-title");
    const subEl = document.getElementById("v200-act-sub");
    const barWrap = document.getElementById("v200-act-bar-wrap");
    const barEl = document.getElementById("v200-act-bar");

    // Auto-spawn Highway Chase every 4 min while driving
    if (!chaseState && !soccerState && st.xeHoi && st.xeHoi.dangLaiXe) {
      chaseAutoTimer += dt;
      if (chaseAutoTimer >= 240) {
        chaseAutoTimer = 0;
        startHighwayChase();
      }
    }

    // A. Highway Chase Loop
    if (chaseState) {
      chaseState.timeLeft -= dt;
      chaseState.ramCd = Math.max(0, chaseState.ramCd - dt);
      chaseState.angle += dt * 0.42;
      // Xe trộm chạy vòng quanh trục đường cao tốc
      const targetX = Math.sin(chaseState.angle) * 16;
      const targetZ = Math.cos(chaseState.angle) * 16;
      chaseState.x += (targetX - chaseState.x) * Math.min(1, dt * 1.4);
      chaseState.z += (targetZ - chaseState.z) * Math.min(1, dt * 1.4);
      const yC = B().layDoCaoDiaHinh ? B().layDoCaoDiaHinh(chaseState.x, chaseState.z) : 0;
      chaseState.mesh.position.set(chaseState.x, yC, chaseState.z);
      chaseState.mesh.rotation.y = Math.atan2(targetX - chaseState.x, targetZ - chaseState.z);

      const dist = Math.hypot(st.viTri3D.x - chaseState.x, st.viTri3D.z - chaseState.z);
      if (dist < 4.2 && chaseState.ramCd <= 0 && st.xeHoi && st.xeHoi.dangLaiXe) {
        chaseState.ramCd = 0.65;
        chaseState.shieldHp = Math.max(0, chaseState.shieldHp - 34);
        if (B().phatAmThanh) B().phatAmThanh("danh_trung");
        if (B().hienThongBaoNoi) B().hienThongBaoNoi(`💥 HÚC TRÚNG XE TRỘM! Khiên năng lượng còn ${chaseState.shieldHp}%`);
      }

      if (hud) {
        hud.classList.add("show");
        titleEl.textContent = "🚨 RƯỢT ĐUỔI XE TRỘM BÁU VẬT";
        subEl.textContent = `Khiên xe trộm: ${chaseState.shieldHp}% • Còn ${Math.max(0, Math.ceil(chaseState.timeLeft))}s — Húc vỡ khiên!`;
        barWrap.style.display = "block";
        barEl.style.width = `${chaseState.shieldHp}%`;
      }

      if (chaseState.shieldHp <= 0) {
        const gold = 2500 + Math.floor(Math.random() * 2000);
        const scrap = 3 + Math.floor(Math.random() * 3);
        st.vang = (st.vang || 0) + gold;
        st.tuiDo.manh_thep_vun = (st.tuiDo.manh_thep_vun || 0) + scrap;
        st.tuiDo.tinh_the_tien_hoa = (st.tuiDo.tinh_the_tien_hoa || 0) + 1;
        ensureSandboxState().chaseWins += 1;
        stopHighwayChase();
        if (B().phatAmThanh) B().phatAmThanh("len_cap");
        if (B().hienThongBaoNoi) B().hienThongBaoNoi(`🏆 ĐÃ CƯỚP LẠI BÁU VẬT! +${gold.toLocaleString("vi-VN")}🪙, +${scrap} 🔩 Mảnh Thép Vụn & +1 💎 Tinh Thể Tiến Hóa!`);
        if (B().capNhatThanhTrangThaiBanDo) B().capNhatThanhTrangThaiBanDo();
        if (B().save) B().save("highway_chase_win");
      } else if (chaseState.timeLeft <= 0) {
        stopHighwayChase();
        if (B().hienThongBaoNoi) B().hienThongBaoNoi("💨 Xe trộm đã chạy thoát qua cổng cao tốc! Hãy chờ đợt rượt đuổi tiếp theo.");
      }
    }

    // B. Mini Car Soccer Loop
    if (soccerState) {
      soccerState.timeLeft -= dt;
      const b = soccerState.ball;
      const ai = soccerState.aiCar;

      // Va chạm giữa xe người chơi và bóng
      const relPx = st.viTri3D.x - soccerState.ox;
      const relPz = st.viTri3D.z - soccerState.oz;
      const dP = Math.hypot(b.position.x - relPx, b.position.z - relPz);
      if (dP < 3.2) {
        const nx = (b.position.x - relPx) / Math.max(0.1, dP);
        const nz = (b.position.z - relPz) / Math.max(0.1, dP);
        soccerState.ballVx = nx * 16;
        soccerState.ballVz = nz * 16;
        if (B().phatAmThanh) B().phatAmThanh("bam_nut");
      }

      // AI car đuổi theo bóng đẩy về khung thành xanh (+Z)
      const dxAi = b.position.x - ai.position.x;
      const dzAi = (b.position.z - 1.5) - ai.position.z;
      const dAi = Math.hypot(dxAi, dzAi);
      if (dAi > 0.2) {
        ai.position.x += (dxAi / dAi) * 7.2 * dt;
        ai.position.z += (dzAi / dAi) * 7.2 * dt;
      }
      if (Math.hypot(b.position.x - ai.position.x, b.position.z - ai.position.z) < 2.9) {
        soccerState.ballVx = (b.position.x - ai.position.x) * 4.5;
        soccerState.ballVz = 12;
      }

      // Vật lý bóng + bật tường biên
      b.position.x += soccerState.ballVx * dt;
      b.position.z += soccerState.ballVz * dt;
      soccerState.ballVx *= Math.pow(0.45, dt);
      soccerState.ballVz *= Math.pow(0.45, dt);
      if (b.position.x > 10.5 || b.position.x < -10.5) {
        b.position.x = Math.max(-10.5, Math.min(10.5, b.position.x));
        soccerState.ballVx *= -0.8;
      }

      // Kiểm tra ghi bàn
      if (b.position.z <= -17.2 && Math.abs(b.position.x) < 4.5) {
        soccerState.scoreP += 1;
        b.position.set(0, 1.45, 0); soccerState.ballVx = 0; soccerState.ballVz = 0;
        if (B().phatAmThanh) B().phatAmThanh("len_cap");
        if (B().hienThongBaoNoi) B().hienThongBaoNoi(`⚽ VÀO!!! Tỷ số: Bạn ${soccerState.scoreP} - ${soccerState.scoreAI} AI`);
      } else if (b.position.z >= 17.2 && Math.abs(b.position.x) < 4.5) {
        soccerState.scoreAI += 1;
        b.position.set(0, 1.45, 0); soccerState.ballVx = 0; soccerState.ballVz = 0;
        if (B().hienThongBaoNoi) B().hienThongBaoNoi(`🥅 AI ghi bàn! Tỷ số: Bạn ${soccerState.scoreP} - ${soccerState.scoreAI} AI`);
      } else if (Math.abs(b.position.z) > 17.2) {
        b.position.z = Math.sign(b.position.z) * 17.2;
        soccerState.ballVz *= -0.8;
      }

      if (hud) {
        hud.classList.add("show");
        titleEl.textContent = `⚽ BÓNG ĐÁ XE HƠI • BẠN ${soccerState.scoreP} - ${soccerState.scoreAI} AI`;
        subEl.textContent = `Còn ${Math.max(0, Math.ceil(soccerState.timeLeft))}s • Đẩy bóng vào khung thành ĐỎ (3 bàn thắng ngay!)`;
        barWrap.style.display = "none";
      }

      if (soccerState.scoreP >= 3 || soccerState.scoreAI >= 3 || soccerState.timeLeft <= 0) {
        const won = soccerState.scoreP > soccerState.scoreAI;
        stopCarSoccer();
        if (won) {
          st.vang = (st.vang || 0) + 1500;
          st.tuiDo.manh_thep_vun = (st.tuiDo.manh_thep_vun || 0) + 2;
          ensureSandboxState().soccerWins += 1;
          if (B().hienThongBaoNoi) B().hienThongBaoNoi("🏆 CHIẾN THẮNG BÓNG ĐÁ XE HƠI! Nhận +1.500🪙 & +2 🔩 Mảnh Thép Vụn!");
          if (B().capNhatThanhTrangThaiBanDo) B().capNhatThanhTrangThaiBanDo();
          if (B().save) B().save("car_soccer_win");
        } else {
          if (B().hienThongBaoNoi) B().hienThongBaoNoi("⚽ Kết thúc trận Bóng Đá Xe Hơi! Thử tái đấu để nhận thưởng Vàng nhé.");
        }
      }
    }
  }

  // =========================================================================
  // 4. PHÒNG THÍ NGHIỆM LAI TẠO & BIẾN DỊ GEN (GENE FUSION & MUTANT VARIANTS)
  // =========================================================================
  const MUTANT_GENES = {
    lua:    { id: "gene_lua",    name: "Hỏa Diễm Cuồng Nộ",  element: "lua",    color: 0xf97316, desc: "+15% Sát thương tấn công & hiệu ứng hào quang Lửa" },
    nuoc:   { id: "gene_nuoc",   name: "Thủy Giáp Hồi Sinh", element: "nuoc",   color: 0x38bdf8, desc: "Hồi 6% HP tối đa sau mỗi đòn đánh trúng" },
    co:     { id: "gene_co",     name: "Hấp Thụ Sinh Mệnh",  element: "co",     color: 0x22c55e, desc: "Hút 15% sát thương gây ra thành HP" },
    dien:   { id: "gene_dien",   name: "Tốc Độ Sấm Sét",     element: "dien",   color: 0xfacc15, desc: "+25% Tốc độ & +10% Tỷ lệ Chí mạng" },
    dat:    { id: "gene_dat",    name: "Giáp Đá Cổ Đại",     element: "dat",    color: 0xd97706, desc: "Giảm 18% sát thương nhận vào từ mọi đòn đánh" },
    thuong: { id: "gene_thuong", name: "Thiên Phú Toàn Năng", element: "thuong", color: 0xc084fc, desc: "+12% Sát thương & giảm 8% sát thương nhận vào" }
  };

  let genePrimaryIdx = 0;
  let geneDonorIdx = -1;

  function ensureGeneLabModal() {
    if (document.getElementById("v200-gene-modal")) return;
    const el = document.createElement("div");
    el.id = "v200-gene-modal";
    el.className = "v200-modal-backdrop";
    el.innerHTML = `<div class="v200-modal-card" id="v200-gene-body"></div>`;
    el.addEventListener("click", (e) => { if (e.target === el) closeGeneLab(); });
    document.body.appendChild(el);
  }

  function renderGeneLab() {
    ensureGeneLabModal();
    const body = document.getElementById("v200-gene-body");
    const st = B().getState ? B().getState() : null;
    if (!body || !st) return;
    const party = (st.doiHinh || []).filter(q => q && !q.isEgg);
    const pc = (st.pcStorage || []).filter(q => q && !q.isEgg);
    const crystals = st.tuiDo?.tinh_the_tien_hoa || 0;
    const quaiDb = B().DU_LIEU_QUAI || {};

    if (genePrimaryIdx >= party.length) genePrimaryIdx = 0;
    if (geneDonorIdx >= pc.length) geneDonorIdx = pc.length > 0 ? 0 : -1;

    const pMon = party[genePrimaryIdx] || null;
    const dMon = geneDonorIdx >= 0 ? pc[geneDonorIdx] : null;
    const previewGene = dMon ? (MUTANT_GENES[dMon.he] || MUTANT_GENES.thuong) : null;
    const canFuse = Boolean(pMon && dMon && crystals >= 1);

    body.innerHTML = `
      <div class="v200-head">
        <h3 class="v200-title" style="color:#c084fc;">🧬 Phòng Thí Nghiệm Lai Tạo &amp; Biến Dị Gen</h3>
        <span class="v200-pill">💎 Tinh Thể: <strong style="color:#38bdf8;">${crystals}</strong></span>
      </div>
      <div style="font-size:11.5px;color:#cbd5e1;margin-bottom:10px;">
        Kết hợp <b>1 Pokémon Chính</b> (Đội hình) + <b>1 Pokémon Nguyên Liệu</b> (Kho PC) + <b>1 💎 Tinh Thể Tiến Hóa</b> để trích xuất Nội Tại Nguyên Tố Đột Biến, gắn nhãn <b>[Đột Biến]</b> &amp; hào quang kép 3D vĩnh viễn!
      </div>
      <div class="v200-gene-grid">
        <div class="v200-gene-slot">
          <div style="font-weight:800;color:#7dd3fc;">1. Pokémon Chính (Đội hình)</div>
          <div class="v200-gene-list">
            ${party.map((m, i) => `
              <button type="button" class="v200-gene-item ${i === genePrimaryIdx ? "selected" : ""}" data-gp="${i}">
                ${m.ten} (Lv.${m.cap}) ${m.mutantGene ? `<span class="v200-mutant-badge">[Đột Biến]</span>` : ""}
              </button>`).join("")}
          </div>
        </div>
        <div class="v200-gene-slot">
          <div style="font-weight:800;color:#f472b6;">2. Nguyên Liệu Gen (Kho PC)</div>
          <div class="v200-gene-list">
            ${pc.length === 0 ? `<div style="font-size:11px;color:#94a3b8;">Kho PC đang trống — hãy bắt thêm Pokémon!</div>` : pc.slice(0, 25).map((m, i) => {
              const gInfo = MUTANT_GENES[m.he] || MUTANT_GENES.thuong;
              return `<button type="button" class="v200-gene-item ${i === geneDonorIdx ? "selected" : ""}" data-gd="${i}">
                ${m.ten} (Hệ ${m.he}) → ${gInfo.name}
              </button>`;
            }).join("")}
          </div>
        </div>
      </div>
      <div style="padding:10px;border-radius:12px;background:rgba(88,28,135,0.35);border:1px solid rgba(192,132,252,0.5);margin-bottom:10px;font-size:12px;">
        ${previewGene && pMon
          ? `🧪 <strong>Xem trước Lai Tạo:</strong> <b>${pMon.ten} [Đột Biến]</b> sẽ nhận Nội Tại <strong style="color:#fde047;">${previewGene.name}</strong> (${previewGene.desc}) • Nhà lai tạo: <b>${(st.nhanVat && st.nhanVat.ten) || "HLV"}</b>`
          : `Chọn 1 Pokémon Chính &amp; 1 Pokémon Nguyên Liệu để xem trước Nội Tại Đột Biến.`}
      </div>
      <div style="display:flex;gap:8px;justify-content:space-between;">
        <button type="button" class="nut-chinh" id="v200-do-fuse" style="flex:1;padding:9px;font-size:12.5px;" ${!canFuse ? "disabled" : ""}>🧬 TIẾN HÀNH LAI TẠO GEN (1 💎 Tinh Thể)</button>
        <button type="button" class="nut-phu-lon" id="v200-close-gene" style="padding:9px 16px;">Đóng</button>
      </div>
    `;

    body.querySelectorAll("[data-gp]").forEach(btn => {
      btn.onclick = () => { genePrimaryIdx = Number(btn.getAttribute("data-gp")); renderGeneLab(); };
    });
    body.querySelectorAll("[data-gd]").forEach(btn => {
      btn.onclick = () => { geneDonorIdx = Number(btn.getAttribute("data-gd")); renderGeneLab(); };
    });
    document.getElementById("v200-do-fuse").onclick = () => {
      if (!canFuse) return;
      st.tuiDo.tinh_the_tien_hoa = Math.max(0, (st.tuiDo.tinh_the_tien_hoa || 0) - 1);
      // Remove donor from pcStorage
      const realDonorIdx = st.pcStorage.indexOf(dMon);
      if (realDonorIdx !== -1) st.pcStorage.splice(realDonorIdx, 1);
      const breederName = (st.nhanVat && st.nhanVat.ten) || "HLV";
      pMon.mutantGene = {
        id: previewGene.id,
        name: previewGene.name,
        element: previewGene.element,
        color: previewGene.color,
        breederName,
        createdAt: Date.now()
      };
      if (!String(pMon.ten || "").includes("[Đột Biến]")) {
        pMon.ten = `${pMon.ten} [Đột Biến]`;
      }
      ensureSandboxState().geneFusions += 1;
      if (B().phatAmThanh) B().phatAmThanh("len_cap");
      if (B().hienThongBaoNoi) B().hienThongBaoNoi(`🧬 LAI TẠO THÀNH CÔNG! ${pMon.ten} đã sở hữu Gen ${previewGene.name} (Nhà lai tạo: ${breederName})!`);
      if (B().save) B().save("gene_fusion_v200");
      renderGeneLab();
    };
    document.getElementById("v200-close-gene").onclick = () => closeGeneLab();
  }

  function openGeneLab() {
    if (B().tamDungVongLap3D) B().tamDungVongLap3D();
    ensureGeneLabModal();
    renderGeneLab();
    document.getElementById("v200-gene-modal").classList.add("show");
  }

  function closeGeneLab() {
    const m = document.getElementById("v200-gene-modal");
    if (m) m.classList.remove("show");
    if (B().tiepTucVongLap3D) B().tiepTucVongLap3D();
  }

  function getMutantCombatMods(attacker, defender) {
    let dmgMult = 1.0, critBonus = 0, speedMult = 1.0, lifesteal = 0, selfHealPct = 0;
    if (attacker && attacker.mutantGene) {
      const g = attacker.mutantGene.id;
      if (g === "gene_lua") dmgMult *= 1.15;
      else if (g === "gene_thuong") dmgMult *= 1.12;
      else if (g === "gene_dien") { critBonus += 0.10; speedMult *= 1.25; }
      else if (g === "gene_co") lifesteal = 0.15;
      else if (g === "gene_nuoc") selfHealPct = 0.06;
    }
    if (defender && defender.mutantGene) {
      const dg = defender.mutantGene.id;
      if (dg === "gene_dat") dmgMult *= 0.82;
      else if (dg === "gene_thuong") dmgMult *= 0.92;
    }
    return { dmgMult, critBonus, speedMult, lifesteal, selfHealPct };
  }

  // =========================================================================
  // GLOBAL KEYBOARD SHORTCUT ('P' FOR POKÉSNAP) & 1-SECOND ACTIVE TICK
  // =========================================================================
  window.addEventListener("keydown", (e) => {
    if (e.key === "p" || e.key === "P") {
      if (typeof window.isUserTypingInInputV235 === "function" ? window.isUserTypingInInputV235(e) : (e.target && /INPUT|TEXTAREA|SELECT/i.test(e.target.tagName || ""))) return;
      openPhotoMode();
    }
  });

  // V2.3.2: Subscribe Buff Nấu Ăn Dã Ngoại to Single Master Active Timer
  function tickSandboxMealBuffV232() {
    if (document.hidden || document.visibilityState !== "visible") return;
    const sb = ensureSandboxState();
    if (sb.activeMealBuff && sb.activeMealBuff.remainingSec > 0) {
      sb.activeMealBuff.remainingSec = Math.max(0, sb.activeMealBuff.remainingSec - 1);
      updateMealBuffHud();
    }
  }
  if (window.MASTER_ACTIVE_TIMER_V232) {
    window.MASTER_ACTIVE_TIMER_V232.subscribe("sandbox_meal", tickSandboxMealBuffV232);
  } else {
    setInterval(tickSandboxMealBuffV232, 1000);
  }

  window.SANDBOX_V200 = {
    RECIPES,
    PHOTO_CHALLENGES,
    MUTANT_GENES,
    ensureSandboxState,
    // 1. Camping & Cooking
    setupCampHere,
    clearCamp3D,
    openCookingModal,
    updateForaging,
    updateMealBuffHud,
    getMealCritBonus,
    getMealRareShinyMult,
    onAfterBattleMealHeal,
    tryBondEndure1Hp,
    tryBondDodgeCrit,
    // 2. Photo Mode
    openPhotoMode,
    closePhotoMode,
    isPhotoModeActive: () => photoModeActive,
    // 3. Car Action Events
    startHighwayChase,
    stopHighwayChase,
    startCarSoccer,
    stopCarSoccer,
    updateCarActionEvents,
    // 4. Gene Fusion Lab
    openGeneLab,
    closeGeneLab,
    getMutantCombatMods
  };
})();
