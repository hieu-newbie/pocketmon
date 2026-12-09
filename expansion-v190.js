/* ==========================================================================
   POKÉMON 3D PWA — EXPANSION v1.9.0 ENGINE
   1. Hệ Thống Độ Xe & Chế Tạo Phụ Tùng (Car Tuning & Crafting + Treasure Radar)
   2. Sự Kiện Boss Thế Giới Khổng Lồ (15 phút hoạt động, 2.5x 3D) & Thời Tiết Động
   3. Trại Huấn Luyện Tự Động (Active Online Only — tạm dừng ngay khi ẩn tab)
   ========================================================================== */
(function () {
  "use strict";

  function B() {
    return window.EXPANSION_V190_BRIDGE || {};
  }

  // =========================================================================
  // 1. CAR TUNING & CRAFTING DATA
  // =========================================================================
  const ARMOR_TIERS = [
    { lv: 0, hp: 0,   resist: 0,    scrap: 0,  core: 0, gold: 0 },
    { lv: 1, hp: 80,  resist: 0.05, scrap: 3,  core: 0, gold: 1500 },
    { lv: 2, hp: 160, resist: 0.08, scrap: 6,  core: 0, gold: 3200 },
    { lv: 3, hp: 250, resist: 0.10, scrap: 10, core: 1, gold: 6000 },
    { lv: 4, hp: 350, resist: 0.12, scrap: 15, core: 2, gold: 11000 },
    { lv: 5, hp: 450, resist: 0.15, scrap: 22, core: 4, gold: 18000 }
  ];

  const NITRO_TIERS = [
    { lv: 0, bridgeSpeedBonus: 0,    cdReduction: 0,    scrap: 0,  core: 0, gold: 0 },
    { lv: 1, bridgeSpeedBonus: 0.06, cdReduction: 0.30, scrap: 3,  core: 0, gold: 1800 },
    { lv: 2, bridgeSpeedBonus: 0.11, cdReduction: 0.30, scrap: 6,  core: 1, gold: 3800 },
    { lv: 3, bridgeSpeedBonus: 0.16, cdReduction: 0.30, scrap: 10, core: 2, gold: 7200 },
    { lv: 4, bridgeSpeedBonus: 0.22, cdReduction: 0.30, scrap: 16, core: 3, gold: 12500 },
    { lv: 5, bridgeSpeedBonus: 0.28, cdReduction: 0.30, scrap: 24, core: 5, gold: 20000 }
  ];

  const RADAR_TIERS = [
    { lv: 0, range: 0,    label: "Chưa lắp",       scrap: 0,  core: 0, gold: 0 },
    { lv: 1, range: 45,   label: "Phạm vi 45m",    scrap: 4,  core: 0, gold: 2500 },
    { lv: 2, range: 85,   label: "Phạm vi 85m",    scrap: 9,  core: 1, gold: 6500 },
    { lv: 3, range: 9999, label: "Toàn bản đồ 3D", scrap: 15, core: 3, gold: 14000 }
  ];

  let selectedTuneCarId = null;
  let radarAccum = 0;

  function ensureTuningState() {
    const st = B().getState ? B().getState() : null;
    if (!st) return {};
    if (!st.carTuning || typeof st.carTuning !== "object") st.carTuning = {};
    if (!st.tuiDo || typeof st.tuiDo !== "object") st.tuiDo = {};
    return st.carTuning;
  }

  function getCarTuning(carId) {
    const map = ensureTuningState();
    if (!carId) return { armor: 0, nitro: 0, radar: 0 };
    if (!map[carId]) map[carId] = { armor: 0, nitro: 0, radar: 0 };
    const t = map[carId];
    t.armor = Math.max(0, Math.min(5, Math.floor(Number(t.armor) || 0)));
    t.nitro = Math.max(0, Math.min(5, Math.floor(Number(t.nitro) || 0)));
    t.radar = Math.max(0, Math.min(3, Math.floor(Number(t.radar) || 0)));
    return t;
  }

  function getBonusHp(carId) {
    const t = getCarTuning(carId);
    return (ARMOR_TIERS[t.armor] || ARMOR_TIERS[0]).hp;
  }

  function getEffectiveMaxHp(carId) {
    const db = B().DU_LIEU_XE_HOI || {};
    const base = (db[carId] && db[carId].doBenToiDa) || 100;
    return base + getBonusHp(carId);
  }

  function getBonusArmorPct(carId) {
    const t = getCarTuning(carId);
    return (ARMOR_TIERS[t.armor] || ARMOR_TIERS[0]).resist;
  }

  function getEffectiveArmorPct(carId) {
    const db = B().DU_LIEU_XE_HOI || {};
    const base = (db[carId] && db[carId].giamSatThuongTen) || 0;
    return Math.min(0.80, base + getBonusArmorPct(carId));
  }

  function getNitroBridgeSpeedMult(carId) {
    const t = getCarTuning(carId);
    return 1 + (NITRO_TIERS[t.nitro] || NITRO_TIERS[0]).bridgeSpeedBonus;
  }

  function getNitroBoostCooldownMult(carId) {
    const t = getCarTuning(carId);
    return t.nitro > 0 ? 0.70 : 1.0; // Giảm 30% thời gian hồi Boost
  }

  function getRadarLevel(carId) {
    return getCarTuning(carId).radar;
  }

  function awardCraftingDrop(source) {
    const st = B().getState ? B().getState() : null;
    if (!st) return null;
    if (!st.tuiDo) st.tuiDo = {};
    let scrap = 0, core = 0;
    if (source === "map7_elite") {
      scrap = 1 + Math.floor(Math.random() * 3); // 1-3 Mảnh Thép Vụn
      if (Math.random() < 0.35) core = 1;
    } else if (source === "bridge_race") {
      scrap = 2;
      core = 1;
    } else if (source === "car_wreck") {
      scrap = 2 + Math.floor(Math.random() * 3); // 2-4 Mảnh Thép Vụn nhặt từ xác xe
    } else if (source === "world_boss") {
      scrap = 5;
      core = 3 + Math.floor(Math.random() * 3); // 3-5 Lõi Năng Lượng
    }
    if (scrap > 0) st.tuiDo.manh_thep_vun = (st.tuiDo.manh_thep_vun || 0) + scrap;
    if (core > 0) st.tuiDo.loi_nang_luong = (st.tuiDo.loi_nang_luong || 0) + core;
    return { scrap, core };
  }

  function renderTuningTab(container) {
    if (!container) return;
    const st = B().getState ? B().getState() : null;
    const xeDb = B().DU_LIEU_XE_HOI || {};
    if (!st) return;
    const xh = st.xeHoi || { soHuu: {} };
    const ownedIds = Object.keys(xh.soHuu || {}).filter(id => xeDb[id]);
    const scrap = st.tuiDo?.manh_thep_vun || 0;
    const cores = st.tuiDo?.loi_nang_luong || 0;
    const gold = st.vang || 0;

    let html = `
      <div class="v190-mat-bar">
        <span class="v190-mat-pill">🔩 Mảnh Thép Vụn: <strong style="color:#fbbf24;">${scrap}</strong></span>
        <span class="v190-mat-pill">⚡ Lõi Năng Lượng: <strong style="color:#38bdf8;">${cores}</strong></span>
        <span class="v190-mat-pill">🪙 Vàng: <strong style="color:#fde047;">${gold.toLocaleString("vi-VN")}G</strong></span>
      </div>`;

    if (ownedIds.length === 0) {
      container.innerHTML = html + `<div class="mo-ta-vat-pham" style="text-align:center;padding:14px;">Bạn chưa sở hữu xe nào. Hãy vào tab <strong>🚘 Showroom Mua Xe</strong> nhận miễn phí 🛻 Xe Khởi Đầu trước nhé!</div>`;
      return;
    }

    if (!selectedTuneCarId || !xh.soHuu[selectedTuneCarId]) {
      selectedTuneCarId = (xh.activeCarId && xh.soHuu[xh.activeCarId]) ? xh.activeCarId : ownedIds[0];
    }

    html += `<div class="v190-tune-car-select">` + ownedIds.map(id => {
      const d = xeDb[id];
      return `<button type="button" class="v190-tune-car-btn ${id === selectedTuneCarId ? "active" : ""}" data-tune-car="${id}">${d.emoji} ${d.ten}</button>`;
    }).join("") + `</div>`;

    const dCar = xeDb[selectedTuneCarId];
    const t = getCarTuning(selectedTuneCarId);
    const armCur = ARMOR_TIERS[t.armor];
    const armNxt = ARMOR_TIERS[t.armor + 1] || null;
    const nitCur = NITRO_TIERS[t.nitro];
    const nitNxt = NITRO_TIERS[t.nitro + 1] || null;
    const radCur = RADAR_TIERS[t.radar];
    const radNxt = RADAR_TIERS[t.radar + 1] || null;

    function costStr(nxt) {
      if (!nxt) return "";
      const parts = [];
      if (nxt.scrap) parts.push(`🔩 ${nxt.scrap}`);
      if (nxt.core) parts.push(`⚡ ${nxt.core}`);
      if (nxt.gold) parts.push(`🪙 ${nxt.gold.toLocaleString("vi-VN")}G`);
      return parts.join(" + ");
    }
    function canAfford(nxt) {
      return nxt && scrap >= nxt.scrap && cores >= nxt.core && gold >= nxt.gold;
    }

    html += `
      <div class="v190-part-card">
        <div class="v190-part-head">
          <span class="v190-part-title">🛡️ 1. Giáp Gầm Chống Tên</span>
          <span class="v190-part-lv">Cấp ${t.armor}/5</span>
        </div>
        <div class="v190-part-desc">Gia cố gầm thép chống mưa tên cầu Màn 6→7+. Tổng giáp hiện tại: <strong>${getEffectiveMaxHp(selectedTuneCarId)} HP</strong> (Kháng tên <strong>-${Math.round(getEffectiveArmorPct(selectedTuneCarId) * 100)}%</strong>).</div>
        <div class="v190-part-stat">Hiện tại: +${armCur.hp} HP • +${Math.round(armCur.resist * 100)}% kháng bẫy cầu${armNxt ? ` → Cấp ${armNxt.lv}: +${armNxt.hp} HP, +${Math.round(armNxt.resist * 100)}%` : " (ĐÃ TỐI ĐA)"}</div>
        <button type="button" class="nut-chinh" data-upgrade-part="armor" style="padding:7px;font-size:11.5px;" ${!canAfford(armNxt) ? "disabled" : ""}>
          ${armNxt ? `⚒️ Chế tạo Cấp ${armNxt.lv} (${costStr(armNxt)})` : "✅ Đã đạt Cấp Tối Đa (5/5)"}
        </button>
      </div>

      <div class="v190-part-card">
        <div class="v190-part-head">
          <span class="v190-part-title">🔥 2. Động Cơ Tăng Áp Nitro</span>
          <span class="v190-part-lv">Cấp ${t.nitro}/5</span>
        </div>
        <div class="v190-part-desc">Giảm 30% thời gian hồi Boost và đẩy tốc độ tối đa vượt cầu mưa tên nhanh hơn hẳn.</div>
        <div class="v190-part-stat">Hiện tại: ${t.nitro > 0 ? "-30% hồi Boost • " : ""}+${Math.round(nitCur.bridgeSpeedBonus * 100)}% tốc vượt cầu${nitNxt ? ` → Cấp ${nitNxt.lv}: +${Math.round(nitNxt.bridgeSpeedBonus * 100)}% tốc` : " (ĐÃ TỐI ĐA)"}</div>
        <button type="button" class="nut-chinh" data-upgrade-part="nitro" style="padding:7px;font-size:11.5px;" ${!canAfford(nitNxt) ? "disabled" : ""}>
          ${nitNxt ? `⚒️ Chế tạo Cấp ${nitNxt.lv} (${costStr(nitNxt)})` : "✅ Đã đạt Cấp Tối Đa (5/5)"}
        </button>
      </div>

      <div class="v190-part-card">
        <div class="v190-part-head">
          <span class="v190-part-title">📡 3. Radar Quét Kho Báu</span>
          <span class="v190-part-lv">Cấp ${t.radar}/3</span>
        </div>
        <div class="v190-part-desc">Khi đang lái ${dCar.emoji} <strong>${dCar.ten}</strong>, tự động phát sóng chỉ hướng rương Vàng / Tinh Thể chưa mở gần nhất trên bản đồ.</div>
        <div class="v190-part-stat">Hiện tại: ${radCur.label}${radNxt ? ` → Cấp ${radNxt.lv}: ${radNxt.label}` : " (ĐÃ TỐI ĐA)"}</div>
        <button type="button" class="nut-chinh" data-upgrade-part="radar" style="padding:7px;font-size:11.5px;" ${!canAfford(radNxt) ? "disabled" : ""}>
          ${radNxt ? `⚒️ Chế tạo Cấp ${radNxt.lv} (${costStr(radNxt)})` : "✅ Đã đạt Cấp Tối Đa (3/3)"}
        </button>
      </div>
      <div style="font-size:11px;color:#94a3b8;text-align:center;margin-top:4px;">💡 Kiếm 🔩 Mảnh Thép Vụn &amp; ⚡ Lõi Năng Lượng từ quái tinh anh Map 7+, thắng Đua Cầu Biển, Boss Thế Giới hoặc nhặt từ xác xe hỏng.</div>
    `;

    container.innerHTML = html;

    container.querySelectorAll("[data-tune-car]").forEach(btn => {
      btn.onclick = () => {
        selectedTuneCarId = btn.getAttribute("data-tune-car");
        if (B().phatAmThanh) B().phatAmThanh("bam_nut");
        renderTuningTab(container);
      };
    });

    container.querySelectorAll("[data-upgrade-part]").forEach(btn => {
      btn.onclick = () => {
        const part = btn.getAttribute("data-upgrade-part");
        const curT = getCarTuning(selectedTuneCarId);
        const tiers = part === "armor" ? ARMOR_TIERS : part === "nitro" ? NITRO_TIERS : RADAR_TIERS;
        const nxt = tiers[curT[part] + 1];
        if (!nxt || !canAfford(nxt)) return;
        st.tuiDo.manh_thep_vun = Math.max(0, (st.tuiDo.manh_thep_vun || 0) - nxt.scrap);
        st.tuiDo.loi_nang_luong = Math.max(0, (st.tuiDo.loi_nang_luong || 0) - nxt.core);
        st.vang = Math.max(0, (st.vang || 0) - nxt.gold);
        const oldMax = getEffectiveMaxHp(selectedTuneCarId);
        curT[part] = nxt.lv;
        if (part === "armor" && xh.soHuu[selectedTuneCarId]) {
          const added = getEffectiveMaxHp(selectedTuneCarId) - oldMax;
          xh.soHuu[selectedTuneCarId].doBen = Math.min(getEffectiveMaxHp(selectedTuneCarId), (xh.soHuu[selectedTuneCarId].doBen || 0) + added);
        }
        if (B().phatAmThanh) B().phatAmThanh("len_cap");
        if (B().hienThongBaoNoi) B().hienThongBaoNoi(`⚙️ Đã lắp phụ tùng Cấp ${nxt.lv} cho ${dCar.emoji} ${dCar.ten}!`);
        if (B().capNhatThanhTrangThaiBanDo) B().capNhatThanhTrangThaiBanDo();
        if (B().capNhatUiXeHoi) B().capNhatUiXeHoi();
        if (B().save) B().save("do_xe_v190");
        renderTuningTab(container);
      };
    });
  }

  function ensureRadarDom() {
    if (document.getElementById("v190-radar-hud")) return;
    const el = document.createElement("div");
    el.id = "v190-radar-hud";
    el.innerHTML = `<span id="v190-radar-arrow">🧭</span><span id="v190-radar-text">Radar Kho Báu</span>`;
    document.body.appendChild(el);
  }

  function updateRadarHud(dt) {
    radarAccum += dt;
    if (radarAccum < 0.12) return; // ~8Hz for zero FPS overhead
    radarAccum = 0;
    ensureRadarDom();
    const hud = document.getElementById("v190-radar-hud");
    if (!hud) return;

    const st = B().getState ? B().getState() : null;
    const xh = st && st.xeHoi;
    if (!st || st.manHienTai !== "ban_do" || !xh || !xh.dangLaiXe || !xh.activeCarId) {
      hud.classList.remove("show");
      return;
    }
    const radLv = getRadarLevel(xh.activeCarId);
    if (radLv <= 0) {
      hud.classList.remove("show");
      return;
    }
    const bd = B().layBanDoHienTai ? B().layBanDoHienTai() : null;
    const chests = (bd && Array.isArray(bd.ruongKhoBau)) ? bd.ruongKhoBau : [];
    const openedMap = (st.ruongDaMoTheoMap && bd && st.ruongDaMoTheoMap[bd.id]) || [];
    const isOpened = (cid) => Array.isArray(openedMap) ? openedMap.includes(cid) : Boolean(openedMap && openedMap[cid]);
    const maxRange = (RADAR_TIERS[radLv] || RADAR_TIERS[1]).range;
    const px = st.viTri3D ? st.viTri3D.x : 0;
    const pz = st.viTri3D ? st.viTri3D.z : 0;

    let nearest = null;
    let bestD = Infinity;
    for (let i = 0; i < chests.length; i++) {
      const c = chests[i];
      if (!c || isOpened(c.id)) continue;
      const d = Math.hypot(c.x - px, c.z - pz);
      if (d <= maxRange && d < bestD) {
        bestD = d;
        nearest = c;
      }
    }

    if (!nearest) {
      hud.classList.remove("show");
      return;
    }

    hud.classList.add("show");
    const camYaw = B().getCameraYaw ? B().getCameraYaw() : 0;
    const angWorld = Math.atan2(nearest.x - px, nearest.z - pz);
    const relDeg = Math.round(((camYaw - angWorld) * 180) / Math.PI + 180);
    const arrowEl = document.getElementById("v190-radar-arrow");
    const textEl = document.getElementById("v190-radar-text");
    if (arrowEl) {
      arrowEl.textContent = "⬆️";
      arrowEl.style.transform = `rotate(${relDeg}deg)`;
    }
    if (textEl) {
      textEl.textContent = `📡 Radar Cấp ${radLv}: Rương Kho Báu cách ${Math.round(bestD)}m`;
    }
  }

  // =========================================================================
  // 2. WORLD BOSS (15 MIN ACTIVE PLAY, 2.5X 3D MODEL) & DYNAMIC WEATHER
  // =========================================================================
  const WORLD_BOSS_INTERVAL_SEC = 900; // 15 phút hoạt động
  const WORLD_BOSS_MAPS = [
    { id: "dinh_may", name: "Map 6: Đảo Thiên Đường", x: 0, z: -8, lv: 95 },
    { id: "hem_nui_dung_nham_eg", name: "Map 7: Hẻm Núi Dung Nham Endgame", x: 2, z: -10, lv: 102 },
    { id: "dinh_bang_vinh_cuu_eg", name: "Map 8: Đỉnh Băng Vĩnh Cửu", x: -3, z: -9, lv: 108 },
    { id: "vuc_tham_bong_dem_eg", name: "Map 9: Vực Thẳm Bóng Đêm", x: 0, z: -11, lv: 114 },
    { id: "thanh_dia_huyen_thoai_eg", name: "Map 10: Thánh Địa Huyền Thoại", x: 0, z: -10, lv: 120 }
  ];
  const WORLD_BOSS_SPECIES = ["rong_lua", "than_set", "ho_nham", "long_vuong", "phuong_hoang_bang"];

  let worldBossActive = null; // { speciesId, name, lv, mapId, mapName, x, z, defeated }
  let worldBossActiveTimerSec = 0; // Đếm giây người chơi đang hoạt động (0..900)
  let worldBossMesh3D = null;
  let worldBossMeshMapId = null;

  function ensureWorldBossDom() {
    if (document.getElementById("v190-world-boss-hud")) return;
    const el = document.createElement("div");
    el.id = "v190-world-boss-hud";
    el.innerHTML = `
      <div class="v190-wb-info">
        <div class="v190-wb-title" id="v190-wb-title">🔥 BOSS THẾ GIỚI XUẤT HIỆN!</div>
        <div class="v190-wb-sub" id="v190-wb-sub">Đang xác định tọa độ...</div>
      </div>
      <button type="button" class="v190-wb-btn" id="v190-wb-tp">⚡ Tới Boss</button>
    `;
    document.body.appendChild(el);
    document.getElementById("v190-wb-tp").onclick = () => teleportToWorldBoss();
  }

  function spawnWorldBoss(forceNow) {
    const quaiDb = B().DU_LIEU_QUAI || {};
    const banDoDb = B().DU_LIEU_BAN_DO || {};
    const validMaps = WORLD_BOSS_MAPS.filter(m => banDoDb[m.id]);
    if (!validMaps.length) return null;
    const chosenMap = validMaps[Math.floor(Math.random() * validMaps.length)];
    const validSpecies = WORLD_BOSS_SPECIES.filter(id => quaiDb[id]);
    const speciesId = validSpecies.length ? validSpecies[Math.floor(Math.random() * validSpecies.length)] : Object.keys(quaiDb)[0];
    const sp = quaiDb[speciesId] || { ten: "Thần Thú Cổ Đại" };

    worldBossActive = {
      speciesId,
      name: `🔥 Boss Thế Giới: ${sp.ten}`,
      lv: chosenMap.lv,
      mapId: chosenMap.id,
      mapName: chosenMap.name,
      x: chosenMap.x,
      z: chosenMap.z
    };
    worldBossActiveTimerSec = 0;
    updateWorldBossBanner();
    syncWorldBossMeshOnCurrentMap();
    if (B().phatAmThanh) B().phatAmThanh("canh_bao");
    if (B().hienThongBaoNoi) {
      B().hienThongBaoNoi(`🔥 BOSS THẾ GIỚI XUẤT HIỆN! ${sp.ten} (Lv.${chosenMap.lv}) tại ${chosenMap.name}!`);
    }
    return worldBossActive;
  }

  function updateWorldBossBanner() {
    ensureWorldBossDom();
    const hud = document.getElementById("v190-world-boss-hud");
    const st = B().getState ? B().getState() : null;
    if (!hud) return;
    if (!worldBossActive || !st || st.manHienTai !== "ban_do") {
      hud.classList.remove("show");
      return;
    }
    hud.classList.add("show");
    const tEl = document.getElementById("v190-wb-title");
    const sEl = document.getElementById("v190-wb-sub");
    if (tEl) tEl.textContent = `🔥 BOSS THẾ GIỚI XUẤT HIỆN! (Lv.${worldBossActive.lv})`;
    if (sEl) sEl.textContent = `${worldBossActive.name.replace("🔥 Boss Thế Giới: ", "")} • ${worldBossActive.mapName}`;
  }

  function clearWorldBossMesh() {
    const scene = B().getScene ? B().getScene() : null;
    if (worldBossMesh3D && scene) {
      scene.remove(worldBossMesh3D);
    }
    worldBossMesh3D = null;
    worldBossMeshMapId = null;
  }

  function syncWorldBossMeshOnCurrentMap() {
    const scene = B().getScene ? B().getScene() : null;
    const bd = B().layBanDoHienTai ? B().layBanDoHienTai() : null;
    if (!scene || !bd || typeof THREE === "undefined") return;
    if (!worldBossActive || worldBossActive.mapId !== bd.id) {
      clearWorldBossMesh();
      return;
    }
    if (worldBossMesh3D && worldBossMeshMapId === bd.id) return;
    clearWorldBossMesh();

    const g = new THREE.Group();
    const yG = B().layDoCaoDiaHinh ? B().layDoCaoDiaHinh(worldBossActive.x, worldBossActive.z) : 0;
    g.position.set(worldBossActive.x, yG, worldBossActive.z);

    // Mô hình Boss Thế Giới 3D phóng to 2.5x + Hào quang rực rỡ + Cột ánh sáng định vị
    let bossBody = null;
    if (B().taoMoHinhQuai3D) {
      try { bossBody = B().taoMoHinhQuai3D(worldBossActive.speciesId); } catch (e) {}
    }
    if (!bossBody) {
      bossBody = new THREE.Mesh(
        new THREE.DodecahedronGeometry(1.1, 1),
        new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xb91c1c, emissiveIntensity: 0.6 })
      );
      bossBody.position.y = 1.4;
    }
    bossBody.scale.set(2.5, 2.5, 2.5);
    g.add(bossBody);

    const ringOuter = new THREE.Mesh(
      new THREE.RingGeometry(3.4, 4.3, 32),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide, transparent: true, opacity: 0.72, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    ringOuter.rotation.x = -Math.PI / 2;
    ringOuter.position.y = 0.14;

    const ringInner = new THREE.Mesh(
      new THREE.RingGeometry(1.8, 2.7, 28),
      new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0.65, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    ringInner.rotation.x = -Math.PI / 2;
    ringInner.position.y = 0.18;

    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 1.45, 22, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    beacon.position.y = 11;

    g.add(ringOuter, ringInner, beacon);
    g.userData = { bossBody, ringOuter, ringInner, beacon, t: 0 };
    scene.add(g);
    worldBossMesh3D = g;
    worldBossMeshMapId = bd.id;
  }

  function updateWorldBoss3D(dt) {
    if (!worldBossMesh3D || !worldBossMesh3D.userData) return;
    const ud = worldBossMesh3D.userData;
    ud.t += dt;
    if (ud.ringOuter) ud.ringOuter.rotation.z += dt * 1.4;
    if (ud.ringInner) ud.ringInner.rotation.z -= dt * 2.1;
    if (ud.bossBody) ud.bossBody.position.y = Math.sin(ud.t * 2.4) * 0.28;
  }

  function teleportToWorldBoss() {
    if (!worldBossActive) return;
    const target = { x: worldBossActive.x, z: worldBossActive.z + 6.5 };
    if (B().chuyenSangBanDo3D) {
      B().chuyenSangBanDo3D(worldBossActive.mapId, target);
      setTimeout(() => syncWorldBossMeshOnCurrentMap(), 500);
    }
  }

  function startWorldBossBattle() {
    if (!worldBossActive) return;
    const st = B().getState ? B().getState() : null;
    if (!st || !B().taoQuai || !B().batDauTranChien) return;
    const bossMon = B().taoQuai(worldBossActive.speciesId, worldBossActive.lv, { laBoss: true });
    if (!bossMon) return;
    bossMon.ten = `🔥 ${bossMon.ten} (Boss Thế Giới)`;
    bossMon.hpToiDa = Math.round((bossMon.hpToiDa || 500) * 2.15);
    bossMon.hpHienTai = bossMon.hpToiDa;
    bossMon.tanCong = Math.round((bossMon.tanCong || 80) * 1.25);
    bossMon.phongThu = Math.round((bossMon.phongThu || 70) * 1.2);
    bossMon.laWorldBoss = true;
    st.laTranWorldBoss = true;
    st.laTranThuLinh = true;
    st.laTranHlv = false;
    st.quaiDoiThu = bossMon;
    if (B().hieuUngGapQuai) B().hieuUngGapQuai();
    B().batDauTranChien("world_boss");
  }

  function onWorldBossDefeated() {
    const st = B().getState ? B().getState() : null;
    if (!st) return "";
    const goldReward = 10000 + Math.floor(Math.random() * 5001); // 10.000 - 15.000 Vàng
    const crystalReward = 2 + Math.floor(Math.random() * 2); // 2 - 3 Tinh Thể Tiến Hóa
    st.vang = (st.vang || 0) + goldReward;
    if (!st.tuiDo) st.tuiDo = {};
    st.tuiDo.tinh_the_tien_hoa = (st.tuiDo.tinh_the_tien_hoa || 0) + crystalReward;
    const drop = awardCraftingDrop("world_boss") || { scrap: 5, core: 4 };
    st.laTranWorldBoss = false;
    worldBossActive = null;
    worldBossActiveTimerSec = 0;
    clearWorldBossMesh();
    updateWorldBossBanner();
    if (B().save) B().save("world_boss_victory");
    return `🔥 HẠ GỤC BOSS THẾ GIỚI! Nhận +${goldReward.toLocaleString("vi-VN")}🪙, +${crystalReward} 💎 Tinh Thể Tiến Hóa, +${drop.core} ⚡ Lõi Năng Lượng & +${drop.scrap} 🔩 Mảnh Thép Vụn!`;
  }

  function checkWorldBossInteract(bd, x, z, xet) {
    if (!worldBossActive || !bd || worldBossActive.mapId !== bd.id) return;
    xet("world_boss", `🔥 Khiêu chiến ${worldBossActive.name} (Lv.${worldBossActive.lv})`, worldBossActive, worldBossActive.x, worldBossActive.z, 6.2);
  }

  function getWorldBossStatus() {
    if (worldBossActive) {
      return { active: true, boss: worldBossActive, remainingSec: 0 };
    }
    return { active: false, boss: null, remainingSec: Math.max(0, WORLD_BOSS_INTERVAL_SEC - worldBossActiveTimerSec) };
  }

  // --- DYNAMIC WEATHER COMBAT ENGINE ---
  function getWeatherCombatMods(heChieu, chieu) {
    const tt = B().layThoiTietHienTai ? B().layThoiTietHienTai() : { id: "nang_gat", ten: "Nắng" };
    const isNight = B().dangLaBanDem ? B().dangLaBanDem() : false;
    const id = tt.id || "";
    const moveType = (chieu && chieu.type) || "";
    const isDarkOrGhost = ["ma", "bong_toi", "tam_linh"].includes(moveType) || ["ma", "bong_toi"].includes(heChieu) || Boolean(chieu && /bong|ma|dem|am anh/i.test(chieu.ten || ""));

    let dmgMult = 1.0;
    let critBonus = 0;
    let sureHit = false;
    let label = "";

    // 1. Trời Mưa / Bão: Nước & Điện +20% (Điện 100% trúng, bỏ qua né), Lửa -15%
    if (id === "mua_rao" || id === "mua" || id === "bao_tuyet") {
      if (heChieu === "nuoc") { dmgMult = 1.20; label = "🌧️ Mưa +20% Nước"; }
      else if (heChieu === "dien") { dmgMult = 1.20; sureHit = true; label = "⛈️ Mưa/Bão +20% Điện (Trúng 100%)"; }
      else if (heChieu === "lua") { dmgMult = 0.85; label = "🌧️ Mưa -15% Lửa"; }
    }
    // 2. Nắng Gắt: Lửa & Cỏ +20%, Nước -15%
    else if (id === "nang_gat" || id === "nang") {
      if (heChieu === "lua" || heChieu === "co") { dmgMult = 1.20; label = "☀️ Nắng Gắt +20% Lửa/Cỏ"; }
      else if (heChieu === "nuoc") { dmgMult = 0.85; label = "☀️ Nắng Gắt -15% Nước"; }
    }

    // 3. Sương Mù / Ban Đêm: Bóng Tối / Ma +20% & +15% Chí mạng
    if (id === "suong_mu" || isNight) {
      if (isDarkOrGhost || (id === "suong_mu" && heChieu === "dat")) {
        dmgMult = Math.max(dmgMult, 1.20);
        critBonus += 0.15;
        label = isNight ? "🌙 Ban Đêm +20% Bóng Tối/Ma & +15% Chí mạng" : "🌫️ Sương Mù +20% Bóng Tối/Ma & +15% Chí mạng";
      }
    }

    return { dmgMult, critBonus, sureHit, label, weatherId: id, isNight };
  }

  function getActiveWeatherSummary() {
    const tt = B().layThoiTietHienTai ? B().layThoiTietHienTai() : { id: "nang_gat", ten: "Nắng Gắt" };
    const isNight = B().dangLaBanDem ? B().dangLaBanDem() : false;
    const id = tt.id || "";
    const parts = [];
    if (id === "mua_rao" || id === "mua" || id === "bao_tuyet") {
      parts.push("🌧️ Mưa/Bão: Nước & Điện +20% ST (Điện trúng 100%), Lửa -15%");
    } else if (id === "nang_gat" || id === "nang") {
      parts.push("☀️ Nắng Gắt: Lửa & Cỏ +20% ST, Nước -15%");
    }
    if (id === "suong_mu" || isNight) {
      parts.push(`${isNight ? "🌙 Ban Đêm" : "🌫️ Sương Mù"}: Bóng Tối/Ma +20% ST & +15% Chí mạng`);
    }
    if (!parts.length) {
      parts.push(`🌤️ ${tt.ten || "Quang đãng"}: Không có hiệu ứng thời tiết đặc biệt`);
    }
    return parts.join(" • ");
  }

  function updateBattleWeatherPill() {
    let pill = document.getElementById("v190-battle-weather-pill");
    if (!pill) {
      pill = document.createElement("div");
      pill.id = "v190-battle-weather-pill";
      document.body.appendChild(pill);
    }
    const st = B().getState ? B().getState() : null;
    if (!st || st.manHienTai !== "chien_dau") {
      pill.classList.remove("show");
      return;
    }
    pill.textContent = getActiveWeatherSummary();
    pill.classList.add("show");
  }

  // =========================================================================
  // 3. ACTIVE ONLINE-ONLY TRAINING CAMP (🏕️ TRẠI HUẤN LUYỆN)
  // =========================================================================
  const CAMP_CYCLE_SEC = 30; // Mỗi 30 giây đang mở game
  let campPickerSlot = -1;

  function ensureCampState() {
    const st = B().getState ? B().getState() : null;
    if (!st) return { slots: [null, null], cycleSec: 0, pendingGold: 0, pendingCrystals: 0, totalExpGained: 0 };
    if (!st.trainingCamp || typeof st.trainingCamp !== "object") {
      st.trainingCamp = { slots: [null, null], cycleSec: 0, pendingGold: 0, pendingCrystals: 0, totalExpGained: 0 };
    }
    if (!Array.isArray(st.trainingCamp.slots) || st.trainingCamp.slots.length !== 2) {
      const old = Array.isArray(st.trainingCamp.slots) ? st.trainingCamp.slots : [];
      st.trainingCamp.slots = [old[0] || null, old[1] || null];
    }
    st.trainingCamp.cycleSec = Math.max(0, Math.min(CAMP_CYCLE_SEC - 1, Math.floor(Number(st.trainingCamp.cycleSec) || 0)));
    st.trainingCamp.pendingGold = Math.max(0, Math.floor(Number(st.trainingCamp.pendingGold) || 0));
    st.trainingCamp.pendingCrystals = Math.max(0, Math.floor(Number(st.trainingCamp.pendingCrystals) || 0));
    st.trainingCamp.totalExpGained = Math.max(0, Math.floor(Number(st.trainingCamp.totalExpGained) || 0));
    return st.trainingCamp;
  }

  function isGameActivelyVisible() {
    return !document.hidden && document.visibilityState === "visible";
  }

  function tickActiveOnlineSystems() {
    // Tuyệt đối chỉ chạy khi tab game đang mở trực tiếp (Active Online Only)
    if (!isGameActivelyVisible()) {
      updateCampModalLiveUi();
      return;
    }
    const st = B().getState ? B().getState() : null;
    if (!st || !st.doiHinh || st.doiHinh.length === 0) return;

    // A. World Boss 15-minute active play timer
    if (!worldBossActive) {
      worldBossActiveTimerSec += 1;
      if (worldBossActiveTimerSec >= WORLD_BOSS_INTERVAL_SEC) {
        spawnWorldBoss(false);
      }
    }

    // B. Training Camp 30-second active cycle
    const camp = ensureCampState();
    const activeSlots = camp.slots.filter(Boolean);
    if (activeSlots.length > 0) {
      camp.cycleSec += 1;
      if (camp.cycleSec >= CAMP_CYCLE_SEC) {
        camp.cycleSec = 0;
        let expTotal = 0;
        camp.slots.forEach(mon => {
          if (!mon) return;
          const cap = Math.max(1, Number(mon.cap) || 1);
          const expGain = Math.round(32 + cap * 14);
          expTotal += expGain;
          const maxCap = B().layCapToiDa ? B().layCapToiDa(mon) : 100;
          mon.kinhNghiem = (mon.kinhNghiem || 0) + expGain;
          // Lên cấp trực tiếp ngay trong trại
          let canLen = Math.max(25, Math.floor(20 + cap * 12 + cap * cap * 0.45));
          while (mon.cap < maxCap && mon.kinhNghiem >= canLen) {
            mon.kinhNghiem -= canLen;
            mon.cap += 1;
            if (B().tinhLaiChiSoQuai) B().tinhLaiChiSoQuai(mon);
            canLen = Math.max(25, Math.floor(20 + mon.cap * 12 + mon.cap * mon.cap * 0.45));
          }
          // Tỷ lệ nhặt thêm Vàng lẻ hoặc Mảnh Tinh Thể
          if (Math.random() < 0.70) {
            camp.pendingGold += 25 + Math.floor(Math.random() * 55);
          }
          if (Math.random() < 0.25) {
            camp.pendingCrystals += 1;
          }
        });
        camp.totalExpGained += expTotal;
        if (B().save) B().save("training_camp_tick");
      }
    }
    updateCampModalLiveUi();
  }

  function ensureCampModalDom() {
    if (document.getElementById("v190-camp-modal")) return;
    const wrap = document.createElement("div");
    wrap.id = "v190-camp-modal";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.innerHTML = `<div class="v190-camp-box" id="v190-camp-box"></div>`;
    wrap.addEventListener("click", (e) => {
      if (e.target === wrap) closeTrainingCamp();
    });
    document.body.appendChild(wrap);
  }

  function renderTrainingCampModal() {
    ensureCampModalDom();
    const box = document.getElementById("v190-camp-box");
    const st = B().getState ? B().getState() : null;
    if (!box || !st) return;
    const camp = ensureCampState();
    const online = isGameActivelyVisible();
    const pct = Math.round((camp.cycleSec / CAMP_CYCLE_SEC) * 100);
    const quaiDb = B().DU_LIEU_QUAI || {};
    const pcList = Array.isArray(st.pcStorage) ? st.pcStorage : [];

    const slotHtml = camp.slots.map((mon, idx) => {
      if (!mon) {
        return `
          <div class="v190-camp-slot">
            <div style="font-size:24px;opacity:.6;">🏕️</div>
            <div style="font-size:12px;font-weight:700;color:#94a3b8;">Ô Huấn Luyện #${idx + 1} (Trống)</div>
            <button type="button" class="nut-chinh" data-camp-pick="${idx}" style="width:100%;padding:6px;font-size:11.5px;">➕ Gửi Pokémon dự bị</button>
          </div>`;
      }
      const sp = quaiDb[mon.id] || { ten: mon.ten || mon.id, emoji: "⭐" };
      return `
        <div class="v190-camp-slot filled">
          <div style="font-size:22px;">${mon.isShiny ? "✨" : "🔥"} <strong>${mon.ten || sp.ten}</strong></div>
          <div style="font-size:12px;color:#6ee7b7;font-weight:800;">Lv.${mon.cap} • EXP: ${mon.kinhNghiem || 0}</div>
          <button type="button" class="nut-phu" data-camp-withdraw="${idx}" style="width:100%;padding:6px;font-size:11.5px;">📤 Rút về Kho PC</button>
        </div>`;
    }).join("");

    let pickerHtml = "";
    if (campPickerSlot >= 0) {
      const candidates = pcList.map((m, i) => ({ m, i })).filter(x => x.m && !x.m.isEgg);
      pickerHtml = `<div style="margin-top:8px;font-size:12px;font-weight:800;color:#7dd3fc;">Chọn Pokémon từ Kho PC gửi vào Ô #${campPickerSlot + 1}:</div>`;
      if (candidates.length === 0) {
        pickerHtml += `<div style="font-size:11.5px;color:#94a3b8;padding:8px 0;">Kho PC đang trống! Hãy bắt thêm Pokémon dự bị để gửi vào Trại Huấn Luyện.</div>`;
      } else {
        pickerHtml += `<div class="v190-camp-picker">` + candidates.slice(0, 30).map(({ m, i }) => {
          const sp = quaiDb[m.id] || { ten: m.ten || m.id };
          return `<button type="button" class="v190-camp-pick-btn" data-camp-assign="${i}">${m.isShiny ? "✨ " : ""}${m.ten || sp.ten} (Lv.${m.cap})</button>`;
        }).join("") + `</div>`;
      }
    }

    const hasRewards = camp.pendingGold > 0 || camp.pendingCrystals > 0;
    box.innerHTML = `
      <div class="v190-camp-header">
        <h3 style="margin:0;color:#6ee7b7;font-size:16px;">🏕️ Trại Huấn Luyện Tự Động</h3>
        <span id="v190-camp-status-pill" class="v190-camp-status ${online ? "" : "paused"}">${online ? "🟢 Đang chạy trực tuyến" : "⏸️ Tạm dừng"}</span>
      </div>
      <div class="v190-camp-rule">
        ⏱️ <strong>Chỉ hoạt động khi bạn đang trực tiếp mở game</strong> (tự động tạm dừng ngay khi ẩn tab / tắt trình duyệt, không tính thời gian offline). Cứ mỗi <strong>30 giây</strong>, Pokémon trong trại tự nhận EXP theo cấp &amp; có tỷ lệ nhặt Vàng lẻ hoặc Mảnh Đá Tiến Hóa!
      </div>
      <div class="v190-camp-slots">${slotHtml}</div>
      <div style="margin-bottom:10px;">
        <div style="display:flex;justify-content:space-between;font-size:11.5px;color:#cbd5e1;margin-bottom:4px;">
          <span>⏳ Chu kỳ huấn luyện 30s</span>
          <span id="v190-camp-cycle-text">${camp.cycleSec}s / ${CAMP_CYCLE_SEC}s (Tổng EXP: +${camp.totalExpGained.toLocaleString("vi-VN")})</span>
        </div>
        <div class="v190-camp-bar-track"><div id="v190-camp-bar-fill" class="v190-camp-bar-fill" style="width:${pct}%;"></div></div>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:9px 11px;border-radius:12px;background:rgba(15,23,42,0.8);border:1px solid rgba(250,204,21,0.35);margin-bottom:10px;">
        <div style="font-size:12px;">
          🎁 <strong>Kho Thu Hoạch:</strong> 🪙 <strong>${camp.pendingGold.toLocaleString("vi-VN")}G</strong> • 💠 <strong>${camp.pendingCrystals} Mảnh Đá</strong>
        </div>
        <button type="button" class="nut-vang" id="v190-camp-harvest" style="padding:6px 12px;font-size:11.5px;" ${!hasRewards ? "disabled" : ""}>🎁 Thu hoạch</button>
      </div>
      ${pickerHtml}
      <div style="display:flex;justify-content:flex-end;margin-top:12px;">
        <button type="button" class="nut-phu-lon" id="v190-camp-close" style="padding:8px 18px;">Đóng</button>
      </div>
    `;

    box.querySelectorAll("[data-camp-pick]").forEach(btn => {
      btn.onclick = () => {
        campPickerSlot = Number(btn.getAttribute("data-camp-pick"));
        renderTrainingCampModal();
      };
    });
    box.querySelectorAll("[data-camp-assign]").forEach(btn => {
      btn.onclick = () => {
        const pcIdx = Number(btn.getAttribute("data-camp-assign"));
        if (campPickerSlot < 0 || !pcList[pcIdx]) return;
        const [mon] = pcList.splice(pcIdx, 1);
        camp.slots[campPickerSlot] = mon;
        campPickerSlot = -1;
        if (B().phatAmThanh) B().phatAmThanh("bam_nut");
        if (B().hienThongBaoNoi) B().hienThongBaoNoi(`🏕️ Đã gửi ${mon.ten} vào Trại Huấn Luyện!`);
        if (B().save) B().save("training_camp_assign");
        renderTrainingCampModal();
      };
    });
    box.querySelectorAll("[data-camp-withdraw]").forEach(btn => {
      btn.onclick = () => {
        const sIdx = Number(btn.getAttribute("data-camp-withdraw"));
        const mon = camp.slots[sIdx];
        if (!mon) return;
        camp.slots[sIdx] = null;
        if (!Array.isArray(st.pcStorage)) st.pcStorage = [];
        st.pcStorage.push(mon);
        if (B().phatAmThanh) B().phatAmThanh("bam_nut");
        if (B().hienThongBaoNoi) B().hienThongBaoNoi(`📤 Đã rút ${mon.ten} (Lv.${mon.cap}) về Kho PC!`);
        if (B().save) B().save("training_camp_withdraw");
        renderTrainingCampModal();
      };
    });
    const hBtn = document.getElementById("v190-camp-harvest");
    if (hBtn) hBtn.onclick = () => {
      if (camp.pendingGold <= 0 && camp.pendingCrystals <= 0) return;
      const g = camp.pendingGold, c = camp.pendingCrystals;
      st.vang = (st.vang || 0) + g;
      if (c > 0) {
        if (!st.nguyenLieu) st.nguyenLieu = {};
        st.nguyenLieu.manh_da_tien_hoa = (st.nguyenLieu.manh_da_tien_hoa || 0) + c;
      }
      camp.pendingGold = 0;
      camp.pendingCrystals = 0;
      if (B().phatAmThanh) B().phatAmThanh("hoi_mau");
      if (B().hienThongBaoNoi) B().hienThongBaoNoi(`🎁 Thu hoạch Trại Huấn Luyện: +${g.toLocaleString("vi-VN")}🪙${c > 0 ? ` & +${c} 💠 Mảnh Đá Tiến Hóa` : ""}!`);
      if (B().capNhatThanhTrangThaiBanDo) B().capNhatThanhTrangThaiBanDo();
      if (B().save) B().save("training_camp_harvest");
      renderTrainingCampModal();
    };
    const cBtn = document.getElementById("v190-camp-close");
    if (cBtn) cBtn.onclick = () => closeTrainingCamp();
  }

  function updateCampModalLiveUi() {
    const modal = document.getElementById("v190-camp-modal");
    if (!modal || !modal.classList.contains("show")) return;
    const camp = ensureCampState();
    const online = isGameActivelyVisible();
    const pill = document.getElementById("v190-camp-status-pill");
    if (pill) {
      pill.textContent = online ? "🟢 Đang chạy trực tuyến" : "⏸️ Tạm dừng";
      pill.classList.toggle("paused", !online);
    }
    const bar = document.getElementById("v190-camp-bar-fill");
    if (bar) bar.style.width = `${Math.round((camp.cycleSec / CAMP_CYCLE_SEC) * 100)}%`;
    const txt = document.getElementById("v190-camp-cycle-text");
    if (txt) txt.textContent = `${camp.cycleSec}s / ${CAMP_CYCLE_SEC}s (Tổng EXP: +${camp.totalExpGained.toLocaleString("vi-VN")})`;
  }

  function openTrainingCamp() {
    campPickerSlot = -1;
    if (B().tamDungVongLap3D) B().tamDungVongLap3D();
    ensureCampModalDom();
    renderTrainingCampModal();
    document.getElementById("v190-camp-modal").classList.add("show");
  }

  function closeTrainingCamp() {
    const m = document.getElementById("v190-camp-modal");
    if (m) m.classList.remove("show");
    if (B().tiepTucVongLap3D) B().tiepTucVongLap3D();
  }

  function buildTrainingCamp3D(scene, anchorX, anchorZ) {
    if (!scene || typeof THREE === "undefined") return null;
    const g = new THREE.Group();
    const yG = B().layDoCaoDiaHinh ? B().layDoCaoDiaHinh(anchorX, anchorZ) : 0;
    g.position.set(anchorX, yG, anchorZ);

    // Lều Trại Huấn Luyện (Tent) + Lửa trại phát sáng + Biển hiệu
    const tent = new THREE.Mesh(
      new THREE.ConeGeometry(2.4, 2.6, 4),
      new THREE.MeshLambertMaterial({ color: 0x10b981 })
    );
    tent.rotation.y = Math.PI / 4;
    tent.position.set(0, 1.3, 0);

    const fireRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.65, 0.78, 0.22, 10),
      new THREE.MeshLambertMaterial({ color: 0x64748b })
    );
    fireRing.position.set(0, 0.11, 2.7);

    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.42, 0.95, 7),
      new THREE.MeshBasicMaterial({ color: 0xf97316 })
    );
    flame.position.set(0, 0.62, 2.7);

    const campAura = new THREE.Mesh(
      new THREE.RingGeometry(2.6, 3.1, 24),
      new THREE.MeshBasicMaterial({ color: 0x34d399, side: THREE.DoubleSide, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    campAura.rotation.x = -Math.PI / 2;
    campAura.position.y = 0.08;

    g.add(tent, fireRing, flame, campAura);
    scene.add(g);
    return g;
  }

  // =========================================================================
  // LIFECYCLE: VISIBILITY PAUSE & 1-SECOND ACTIVE ONLINE HEARTBEAT
  // =========================================================================
  document.addEventListener("visibilitychange", () => {
    updateCampModalLiveUi();
  });

  // V2.3.2: Subscribe Trại Huấn Luyện & Boss Thế Giới to Single Master Active Timer
  if (window.MASTER_ACTIVE_TIMER_V232) {
    window.MASTER_ACTIVE_TIMER_V232.subscribe("expansion_camp_boss", () => tickActiveOnlineSystems());
  } else {
    setInterval(() => { tickActiveOnlineSystems(); }, 1000);
  }

  window.EXPANSION_V190 = {
    // Car Tuning
    ARMOR_TIERS,
    NITRO_TIERS,
    RADAR_TIERS,
    getCarTuning,
    getBonusHp,
    getEffectiveMaxHp,
    getBonusArmorPct,
    getEffectiveArmorPct,
    getNitroBridgeSpeedMult,
    getNitroBoostCooldownMult,
    getRadarLevel,
    awardCraftingDrop,
    renderTuningTab,
    updateRadarHud,
    // World Boss & Weather
    spawnWorldBoss,
    getWorldBossStatus,
    syncWorldBossMeshOnCurrentMap,
    updateWorldBoss3D,
    updateWorldBossBanner,
    teleportToWorldBoss,
    startWorldBossBattle,
    onWorldBossDefeated,
    checkWorldBossInteract,
    getWeatherCombatMods,
    getActiveWeatherSummary,
    updateBattleWeatherPill,
    // Training Camp
    ensureCampState,
    openTrainingCamp,
    closeTrainingCamp,
    buildTrainingCamp3D,
    isGameActivelyVisible
  };
})();
