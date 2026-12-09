/* ==========================================================================
   POKÉMON 3D PWA — STYLE, BUDDY & SYNTH-RADIO ENGINE v2.3.0
   1. Trainer Wardrobe (Headwear, 8 Jacket Colors, Backpack, Sunglasses) + P2P Sync
   2. Buddy Pokémon Follow System (Shiny/Gen Aura, Car Passenger Seat, Auto-Pickup & Bond)
   3. 4-Channel Web Audio API Car Synth-Radio (0KB External Audio, Key R)
   4. Garage Neon Underglow & Glowing Drift Smoke Trails (60 FPS Pooled)
   ========================================================================== */
(function () {
  "use strict";

  function B() {
    return window.STYLE_BUDDY_RADIO_BRIDGE || {};
  }

  // =========================================================================
  // 1. CATALOGS: WARDROBE, NEON UNDERGLOW, DRIFT TRAILS, RADIO STATIONS
  // =========================================================================
  const HEADWEAR_LIST = [
    { id: "cap", name: "🧢 Mũ Lưỡi Trai", desc: "Phong cách Huấn Luyện Viên cổ điển", gold: 0, bp: 0 },
    { id: "cowboy", name: "🤠 Mũ Cao Bồi", desc: "Vành rộng bụi bặm vượt thảo nguyên", gold: 1800, bp: 40 },
    { id: "slick_hair", name: "💇 Tóc Vuốt Ngược", desc: "Kiểu tóc dựng bóng bẩy chuẩn Anime", gold: 2400, bp: 55 },
    { id: "racing_visor", name: "🏎️ Mũ Đua Siêu Xe", desc: "Mũ nửa đầu kèm kính chắn gió thể thao", gold: 3200, bp: 75 }
  ];

  const JACKET_COLORS = [
    { id: "#2563eb", name: "Xanh Đại Dương", gold: 0, bp: 0 },
    { id: "#dc2626", name: "Đỏ Rực Lửa", gold: 800, bp: 18 },
    { id: "#10b981", name: "Xanh Ngọc Lục", gold: 800, bp: 18 },
    { id: "#7c3aed", name: "Tím Vũ Trụ", gold: 1000, bp: 22 },
    { id: "#f59e0b", name: "Vàng Hoàng Kim", gold: 1200, bp: 26 },
    { id: "#ec4899", name: "Hồng Neon", gold: 1200, bp: 26 },
    { id: "#0f172a", name: "Đen Bóng Đêm", gold: 1500, bp: 30 },
    { id: "#06b6d4", name: "Xanh Băng Giá", gold: 1500, bp: 30 }
  ];

  const BACKPACK_LIST = [
    { id: "classic", name: "🎒 Balo Cơ Bản", desc: "Gọn nhẹ cho mọi hành trình", gold: 0, bp: 0 },
    { id: "explorer", name: "🏕️ Balo Phiêu Lưu", desc: "Kèm cuộn túi ngủ & túi phụ dã ngoại", gold: 2000, bp: 45 },
    { id: "cyber_pack", name: "⚡ Balo Cyber Neon", desc: "Vỏ giáp công nghệ phát sáng viền xanh", gold: 2800, bp: 65 }
  ];

  const GLASSES_LIST = [
    { id: "none", name: "👁️ Không Kính", desc: "Giữ trọn ánh mắt gốc", gold: 0, bp: 0 },
    { id: "shades_dark", name: "🕶️ Kính Râm Phi Công", desc: "Tròng đen gọng bạc cực ngầu", gold: 1400, bp: 35 },
    { id: "shades_neon", name: "🥽 Kính Cyber Neon", desc: "Kính visor phát sáng xanh tím tương lai", gold: 2200, bp: 50 }
  ];

  const NEON_LIST = [
    { id: "none", name: "Tắt Đèn Gầm", hex: "#334155", gold: 0, bp: 0, desc: "Ánh sáng nguyên bản" },
    { id: "cyan", name: "💎 Xanh Ngọc", hex: "#06b6d4", gold: 1500, bp: 35, desc: "Phản chiếu xanh ngọc mát mắt" },
    { id: "purple", name: "🌌 Tím Không Gian", hex: "#a855f7", gold: 1800, bp: 40, desc: "Sắc tím huyền ảo như Thế Giới Gương" },
    { id: "red", name: "🔥 Đỏ Lửa", hex: "#ef4444", gold: 1800, bp: 40, desc: "Ánh đỏ rực chuẩn siêu xe đường phố" },
    { id: "rainbow", name: "🌈 Cầu Vồng RGB", hex: "linear-gradient(90deg,#ef4444,#facc15,#10b981,#38bdf8,#a855f7)", gold: 3000, bp: 65, desc: "Tự động chuyển màu RGB liên tục 60FPS" }
  ];

  const DRIFT_LIST = [
    { id: "none", name: "Khói Thường", hex: "#94a3b8", gold: 0, bp: 0, desc: "Không phát sáng khi bẻ lái" },
    { id: "neon_cyan", name: "💨 Drift Xanh Ngọc", hex: "#22d3ee", gold: 1400, bp: 30, desc: "Vệt khói xanh phát sáng khi Drift/Boost" },
    { id: "neon_purple", name: "💨 Drift Tím Plasma", hex: "#c084fc", gold: 1800, bp: 40, desc: "Vệt khói tím năng lượng cực chất" },
    { id: "neon_fire", name: "🔥 Drift Đỏ Rực", hex: "#fb923c", gold: 1800, bp: 40, desc: "Tia khói lửa bùng cháy sau bánh xe" },
    { id: "neon_rainbow", name: "🌈 Drift Cầu Vồng", hex: "linear-gradient(90deg,#f43f5e,#f59e0b,#10b981,#3b82f6,#a855f7)", gold: 2800, bp: 60, desc: "Vệt khói 7 sắc cầu vồng mỗi lần bẻ lái" }
  ];

  const RADIO_STATIONS = [
    { id: 0, name: "1. Chill Bờ Biển (Lo-fi)", short: "Chill Bờ Biển", bpm: 84, wave: "triangle", bassWave: "sine" },
    { id: 1, name: "2. Cao Tốc Rượt Đuổi (Synthwave)", short: "Cao Tốc Rượt Đuổi", bpm: 132, wave: "sawtooth", bassWave: "sawtooth" },
    { id: 2, name: "3. Chiến Đấu Hào Hùng (8-bit)", short: "Chiến Đấu 8-bit", bpm: 144, wave: "square", bassWave: "triangle" },
    { id: 3, name: "4. Tắt Radio", short: "Tắt Radio", bpm: 0, wave: "sine", bassWave: "sine" }
  ];

  // =========================================================================
  // 2. STATE MANAGEMENT (PERSISTED IN TRANG_THAI.styleV230 & JSON SAVE)
  // =========================================================================
  function ensureState() {
    const st = B().getState ? B().getState() : (typeof window.TRANG_THAI !== "undefined" ? window.TRANG_THAI : null);
    if (!st) return null;
    if (!st.styleV230 || typeof st.styleV230 !== "object") {
      st.styleV230 = {
        unlockedHead: ["cap"],
        unlockedJacket: ["#2563eb"],
        unlockedBackpack: ["classic"],
        unlockedGlasses: ["none"],
        equipped: {
          headwear: "cap",
          jacketColor: (st.nhanVat && st.nhanVat.mauAo) || "#2563eb",
          backpack: "classic",
          glasses: "none"
        },
        buddyUid: null,
        buddyIdx: 0,
        radioStation: 3, // default off until player switches on or picks a station
        unlockedNeon: ["none"],
        unlockedDrift: ["none"],
        carNeon: "none",
        carDrift: "none",
        buddyPickupsTotal: 0
      };
    }
    const sv = st.styleV230;
    if (!Array.isArray(sv.unlockedHead)) sv.unlockedHead = ["cap"];
    if (!Array.isArray(sv.unlockedJacket)) sv.unlockedJacket = ["#2563eb"];
    if (!Array.isArray(sv.unlockedBackpack)) sv.unlockedBackpack = ["classic"];
    if (!Array.isArray(sv.unlockedGlasses)) sv.unlockedGlasses = ["none"];
    if (!sv.equipped) sv.equipped = { headwear: "cap", jacketColor: "#2563eb", backpack: "classic", glasses: "none" };
    if (!Array.isArray(sv.unlockedNeon)) sv.unlockedNeon = ["none"];
    if (!Array.isArray(sv.unlockedDrift)) sv.unlockedDrift = ["none"];
    if (typeof sv.radioStation !== "number") sv.radioStation = 3;
    if (!sv.carNeon) sv.carNeon = "none";
    if (!sv.carDrift) sv.carDrift = "none";

    // Mirror equipped style into TRANG_THAI.nhanVat for automatic P2P sync!
    if (st.nhanVat && typeof st.nhanVat === "object") {
      st.nhanVat.styleV230 = Object.assign({}, sv.equipped);
      if (sv.equipped.jacketColor) st.nhanVat.mauAo = sv.equipped.jacketColor;
    }
    return sv;
  }

  function saveAll(reason) {
    ensureState();
    if (B().save) B().save(reason || "style_buddy_radio_v230");
  }

  function notify(msg, type) {
    if (B().hienThongBaoNoi) B().hienThongBaoNoi(msg, type);
  }

  function playSfx(name) {
    if (B().phatAmThanh) B().phatAmThanh(name);
  }

  // =========================================================================
  // 3. 3D TRAINER WARDROBE VISUALS + P2P SYNC
  // =========================================================================
  function applyStyleToCharMesh(nhom, cfg) {
    if (typeof THREE === "undefined" || !nhom || !nhom.userData) return;
    const svLocal = ensureState();
    const eq = (cfg && cfg.styleV230) || (svLocal && svLocal.equipped);
    if (!eq) return;

    const coThe = nhom.userData.coThe;
    const dauG = nhom.userData.dauG;
    if (!coThe || !dauG) return;

    // Remove previous v230 overlay group if re-applied
    const oldHead = dauG.getObjectByName("v230_head_style");
    if (oldHead) dauG.remove(oldHead);
    const oldBody = coThe.getObjectByName("v230_body_style");
    if (oldBody) coThe.remove(oldBody);

    const headWrap = new THREE.Group();
    headWrap.name = "v230_head_style";
    const bodyWrap = new THREE.Group();
    bodyWrap.name = "v230_body_style";

    // A) Headwear / Hair customization
    if (eq.headwear === "cowboy") {
      const matCowboy = new THREE.MeshToonMaterial({ color: 0x92400e });
      const matBand = new THREE.MeshToonMaterial({ color: 0xfacc15 });
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.78, 0.055, 20), matCowboy);
      brim.position.set(0, 0.78, 0);
      brim.scale.set(1.06, 1, 1.15);
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.44, 0.34, 16), matCowboy);
      crown.position.set(0, 0.96, 0);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.445, 0.445, 0.07, 16), matBand);
      band.position.set(0, 0.83, 0);
      const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.10, 0.06), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
      buckle.position.set(0, 0.83, 0.44);
      headWrap.add(brim, crown, band, buckle);
    } else if (eq.headwear === "slick_hair") {
      // Hide default cap-like meshes high on head if any & add sleek anime swept-back spikes
      dauG.children.forEach((ch) => {
        if (ch.isMesh && ch.position.y >= 0.49 && ch.position.y <= 0.98 && ch !== nhom.userData.dauMesh) {
          if (ch.geometry && (ch.geometry.type === "BoxGeometry" || ch.position.y >= 0.65)) {
            ch.visible = false;
          }
        }
      });
      const hairCol = (cfg && cfg.mauToc) ? new THREE.Color(cfg.mauToc) : new THREE.Color(0x1e293b);
      const matHair = new THREE.MeshToonMaterial({ color: hairCol });
      const matHi = new THREE.MeshToonMaterial({ color: hairCol.clone().lerp(new THREE.Color(0x38bdf8), 0.35) });
      for (let i = -2; i <= 2; i++) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.48, 8), i === 0 ? matHi : matHair);
        spike.position.set(i * 0.14, 0.84 - Math.abs(i) * 0.04, -0.08 - Math.abs(i) * 0.04);
        spike.rotation.x = -0.68;
        spike.rotation.z = -i * 0.18;
        headWrap.add(spike);
      }
      const crest = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 8), matHair);
      crest.position.set(0, 0.88, 0.18);
      crest.rotation.x = -0.92;
      headWrap.add(crest);
    } else if (eq.headwear === "racing_visor") {
      const matHelm = new THREE.MeshToonMaterial({ color: 0x0f172a });
      const matStripe = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
      const matVisor = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.78 });
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.50, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56), matHelm);
      dome.position.set(0, 0.50, 0);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.10, 0.84), matStripe);
      stripe.position.set(0, 0.96, 0);
      const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.47, 0.47, 0.18, 16, 1, true, -Math.PI * 0.35, Math.PI * 0.7), matVisor);
      visor.position.set(0, 0.62, 0.05);
      headWrap.add(dome, stripe, visor);
    }

    // B) Sunglasses
    if (eq.glasses === "shades_dark" || eq.glasses === "shades_neon") {
      const isNeon = eq.glasses === "shades_neon";
      const matLens = isNeon
        ? new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.88 })
        : new THREE.MeshToonMaterial({ color: 0x0f172a });
      const matFrame = new THREE.MeshBasicMaterial({ color: isNeon ? 0xe879f9 : 0xe2e8f0 });
      if (isNeon) {
        const visorBar = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.16, 0.08), matLens);
        visorBar.position.set(0, 0.44, 0.44);
        const topRim = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.035, 0.09), matFrame);
        topRim.position.set(0, 0.52, 0.44);
        headWrap.add(visorBar, topRim);
      } else {
        const lensL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.06), matLens);
        lensL.position.set(-0.16, 0.43, 0.44);
        const lensR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.06), matLens);
        lensR.position.set(0.16, 0.43, 0.44);
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.035, 0.06), matFrame);
        bridge.position.set(0, 0.46, 0.45);
        const frameTop = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.025, 0.06), matFrame);
        frameTop.position.set(0, 0.51, 0.45);
        headWrap.add(lensL, lensR, bridge, frameTop);
      }
    }

    // C) Adventure / Cyber Backpack extras
    if (eq.backpack === "explorer") {
      const matRoll = new THREE.MeshToonMaterial({ color: 0xf97316 });
      const matStrap = new THREE.MeshToonMaterial({ color: 0x78350f });
      const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.54, 12), matRoll);
      roll.rotation.z = Math.PI / 2;
      roll.position.set(0, 1.24, -0.32);
      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.20, 0.12), matStrap);
      pocket.position.set(0, 0.86, -0.44);
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
      lantern.position.set(0.24, 0.82, -0.36);
      bodyWrap.add(roll, pocket, lantern);
    } else if (eq.backpack === "cyber_pack") {
      const matCore = new THREE.MeshToonMaterial({ color: 0x0f172a });
      const matGlow = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
      const shell = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.52, 0.24), matCore);
      shell.position.set(0, 0.96, -0.34);
      const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.40, 0.12), matGlow);
      wingL.position.set(-0.24, 0.98, -0.38);
      const wingR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.40, 0.12), matGlow);
      wingR.position.set(0.24, 0.98, -0.38);
      const coreRing = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.025, 8, 16), new THREE.MeshBasicMaterial({ color: 0xe879f9 }));
      coreRing.position.set(0, 0.98, -0.47);
      bodyWrap.add(shell, wingL, wingR, coreRing);
    }

    dauG.add(headWrap);
    coThe.add(bodyWrap);
  }

  function broadcastStyleP2P() {
    const sv = ensureState();
    if (!sv) return;
    try {
      if (window.LAN_MP && typeof window.LAN_MP.broadcastCustom === "function") {
        window.LAN_MP.broadcastCustom("style_v230_update", {
          styleV230: Object.assign({}, sv.equipped),
          mauAo: sv.equipped.jacketColor
        });
      }
    } catch (_) {}
  }

  // =========================================================================
  // 4. BUDDY POKÉMON FOLLOW SYSTEM (AURA, CAR PASSENGER SEAT, AUTO-PICKUP, BOND)
  // =========================================================================
  function getSelectedBuddy() {
    const st = B().getState ? B().getState() : null;
    const sv = ensureState();
    if (!st || !Array.isArray(st.doiHinh)) return null;
    const team = st.doiHinh.filter((q) => q && !q.isEgg && q.id);
    if (team.length === 0) return null;
    if (sv && sv.buddyUid) {
      const found = team.find((q) => (q.uid && q.uid === sv.buddyUid));
      if (found) return found;
    }
    const idx = (sv && typeof sv.buddyIdx === "number" && team[sv.buddyIdx]) ? sv.buddyIdx : 0;
    return team[idx] || team[0];
  }

  function applyBuddyAura3D(mesh, mon) {
    if (typeof THREE === "undefined" || !mesh || !mon) return;
    const oldAura = mesh.getObjectByName("v230_buddy_aura");
    if (oldAura) mesh.remove(oldAura);

    const isShiny = Boolean(mon.isShiny || mon.shiny);
    const isGen = Boolean(mon.genTraits || mon.isHybrid || mon.laiTao || (mon.gen && mon.gen.hybrid));
    if (!isShiny && !isGen) return;

    const auraGroup = new THREE.Group();
    auraGroup.name = "v230_buddy_aura";

    if (isShiny) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.55, 0.72, 24),
        new THREE.MeshBasicMaterial({ color: 0xfde047, side: THREE.DoubleSide, transparent: true, opacity: 0.65, depthWrite: false })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.06;
      auraGroup.add(ring);

      for (let i = 0; i < 4; i++) {
        const star = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.085, 0),
          new THREE.MeshBasicMaterial({ color: 0xfef08a })
        );
        const a = (i * Math.PI) / 2;
        star.position.set(Math.cos(a) * 0.62, 0.65 + (i % 2) * 0.25, Math.sin(a) * 0.62);
        auraGroup.add(star);
      }
    }

    if (isGen) {
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.68, 0.035, 8, 28),
        new THREE.MeshBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 0.75 })
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 0.55;
      auraGroup.add(halo);
    }

    mesh.add(auraGroup);
  }

  // Position Buddy Pokémon inside the front passenger seat of any of the 10 cars
  function positionBuddyInCar(TG3D, TRANG_THAI, yNV, dt) {
    if (!TG3D || !TG3D.nhomQuaiDiTheo || !TRANG_THAI || !TRANG_THAI.viTri3D) return false;
    const isDriving = Boolean(TRANG_THAI.xeHoi && TRANG_THAI.xeHoi.dangLaiXe && TRANG_THAI.xeHoi.activeCarId && TG3D.xeDangLai3D);
    if (!isDriving) {
      // Restore normal walking scale
      if (TG3D.nhomQuaiDiTheo.userData && TG3D.nhomQuaiDiTheo.userData.v230InCar) {
        TG3D.nhomQuaiDiTheo.scale.set(1.20, 1.20, 1.20);
        TG3D.nhomQuaiDiTheo.userData.v230InCar = false;
      }
      return false;
    }

    const px = TRANG_THAI.viTri3D.x;
    const pz = TRANG_THAI.viTri3D.z;
    const yaw = TRANG_THAI.viTri3D.goc || 0;
    // Front-right passenger seat offset in local car coords (scaled by 1.20 because nhomNhanVat has scale 1.20)
    const localRight = 0.82;
    const localForward = 0.22;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    // Right vector for heading (sinY, cosY) is (-cosY, sinY) or (cosY, -sinY); passenger sits right of driver
    const worldX = px + cosY * localRight + sinY * localForward;
    const worldZ = pz - sinY * localRight + cosY * localForward;
    const bob = Math.sin((TG3D.thoiGianChay || 0) * 8) * 0.03;

    TG3D.nhomQuaiDiTheo.position.set(worldX, yNV + 0.72 + bob, worldZ);
    TG3D.nhomQuaiDiTheo.rotation.y = yaw;
    TG3D.nhomQuaiDiTheo.scale.set(0.76, 0.76, 0.76);
    if (!TG3D.nhomQuaiDiTheo.userData) TG3D.nhomQuaiDiTheo.userData = {};
    TG3D.nhomQuaiDiTheo.userData.v230InCar = true;

    if (TG3D.viTriQuaiDiTheo) {
      TG3D.viTriQuaiDiTheo.x = worldX;
      TG3D.viTriQuaiDiTheo.z = worldZ;
    }
    return true;
  }

  // Buddy Auto-Pickup & Active Bond Growth
  let _buddyForageTimer = 0;
  let _buddyBondTimer = 0;
  let _buddyDashTarget = null;
  let _buddyDashTimer = 0;

  function tickBuddySmart(dt, TG3D, st) {
    if (!st || st.manHienTai !== "ban_do" || document.hidden) return;
    const buddy = getSelectedBuddy();
    if (!buddy || !TG3D || !TG3D.nhomQuaiDiTheo) return;

    // Spin aura gently
    const aura = TG3D.nhomQuaiDiTheo.getObjectByName("v230_buddy_aura");
    if (aura) aura.rotation.y += dt * 1.4;

    const isDriving = Boolean(st.xeHoi && st.xeHoi.dangLaiXe && st.xeHoi.activeCarId);

    // Passive Bond growth (active online only, +1 every 45s)
    _buddyBondTimer += dt;
    if (_buddyBondTimer >= 45) {
      _buddyBondTimer = 0;
      if (typeof buddy.bond !== "number") buddy.bond = 0;
      buddy.bond = Math.min(100, buddy.bond + 1);
      if (st.sandboxV200 && typeof st.sandboxV200.bondPoints === "number") {
        st.sandboxV200.bondPoints += 1;
      }
      saveAll("buddy_bond_v230");
    }

    // Walking auto-pickup nearby loose Gold / Berries
    if (!isDriving) {
      _buddyForageTimer += dt;
      if (_buddyDashTimer > 0 && _buddyDashTarget) {
        _buddyDashTimer -= dt;
        TG3D.nhomQuaiDiTheo.position.x += (_buddyDashTarget.x - TG3D.nhomQuaiDiTheo.position.x) * Math.min(1, dt * 7);
        TG3D.nhomQuaiDiTheo.position.z += (_buddyDashTarget.z - TG3D.nhomQuaiDiTheo.position.z) * Math.min(1, dt * 7);
        if (_buddyDashTimer <= 0) _buddyDashTarget = null;
      }

      if (_buddyForageTimer >= 16) {
        _buddyForageTimer = 0;
        const sv = ensureState();
        const px = st.viTri3D ? st.viTri3D.x : 0;
        const pz = st.viTri3D ? st.viTri3D.z : 0;
        const ang = Math.random() * Math.PI * 2;
        _buddyDashTarget = { x: px + Math.cos(ang) * 2.8, z: pz + Math.sin(ang) * 2.8 };
        _buddyDashTimer = 1.4;

        const bName = buddy.tenRieng || buddy.ten || "Bạn Đồng Hành";
        if (Math.random() < 0.55) {
          const goldGain = 20 + Math.floor(Math.random() * 35);
          st.vang = (st.vang || 0) + goldGain;
          notify(`🐾 ${bName} vừa chạy lại nhặt hộ +${goldGain} 🪙 Vàng rơi trên đường!`, "thanh_cong");
        } else {
          if (!st.sandboxV200) st.sandboxV200 = {};
          if (!st.sandboxV200.ingredients) st.sandboxV200.ingredients = { berry: 0, mushroom: 0, honey: 0, fish: 0 };
          st.sandboxV200.ingredients.berry = (st.sandboxV200.ingredients.berry || 0) + 1;
          notify(`🐾 ${bName} vừa nhặt hộ 1 🍓 Quả Mọng Berry bên vệ đường!`, "thanh_cong");
        }
        if (sv) sv.buddyPickupsTotal = (sv.buddyPickupsTotal || 0) + 1;
        playSfx("nhat_do");
        if (B().capNhatThanhTrangThaiBanDo) B().capNhatThanhTrangThaiBanDo();
        saveAll("buddy_pickup_v230");
      }
    }
  }

  // =========================================================================
  // 5. 4-CHANNEL WEB AUDIO API CAR SYNTH-RADIO (0KB EXTERNAL AUDIO, KEY R)
  // =========================================================================
  // V2.3.3: Singleton AudioContext (shared with AudioEngine) + strict OscillatorNode cleanup
  const RadioSynth = {
    ctx: null,
    masterGain: null,
    timer: null,
    step: 0,
    activeStation: 3,
    isPlaying: false,
    activeNodes: new Set(),

    // Musical patterns (MIDI note numbers, 0 = rest)
    patterns: {
      // Station 0: Chill Bờ Biển (Lo-fi Synth — Cmaj7 / Am7 / Fmaj7 / G6)
      0: {
        lead: [72, 0, 76, 79, 0, 76, 74, 0, 72, 0, 69, 72, 0, 74, 71, 0],
        bass: [48, 0, 0, 0, 45, 0, 0, 0, 41, 0, 0, 0, 43, 0, 0, 0],
        arp:  [60, 64, 67, 71, 57, 60, 64, 67, 53, 57, 60, 64, 55, 59, 62, 64]
      },
      // Station 1: Cao Tốc Rượt Đuổi (Synthwave — A minor driving 16ths)
      1: {
        lead: [69, 0, 72, 76, 79, 0, 76, 72, 74, 0, 76, 79, 81, 0, 79, 76],
        bass: [45, 45, 45, 45, 41, 41, 41, 41, 48, 48, 48, 48, 43, 43, 43, 43],
        arp:  [57, 60, 64, 69, 53, 57, 60, 65, 60, 64, 67, 72, 55, 59, 62, 67]
      },
      // Station 2: Chiến Đấu Hào Hùng (8-bit Adventure — D minor heroic)
      2: {
        lead: [74, 74, 77, 81, 0, 79, 77, 76, 74, 76, 77, 81, 86, 0, 81, 0],
        bass: [50, 0, 50, 53, 55, 0, 53, 50, 46, 0, 46, 50, 48, 0, 52, 0],
        arp:  [62, 65, 69, 74, 67, 70, 74, 79, 58, 62, 65, 70, 60, 64, 67, 72]
      }
    },

    midiToFreq(m) {
      return 440 * Math.pow(2, (m - 69) / 12);
    },

    ensureCtx() {
      // Reuse the single global AudioContext from AudioEngine whenever available
      const shared = (window.AudioEngine && typeof window.AudioEngine.getSharedContext === "function")
        ? window.AudioEngine.getSharedContext()
        : null;
      if (shared && this.ctx !== shared) {
        this.ctx = shared;
        try { if (this.masterGain) this.masterGain.disconnect(); } catch (_) {}
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.14;
        this.masterGain.connect(this.ctx.destination);
      } else if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        this.ctx = new AC();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.14;
        this.masterGain.connect(this.ctx.destination);
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return true;
    },

    disposeAllNodes() {
      this.activeNodes.forEach((entry) => {
        try { entry.osc.onended = null; } catch (_) {}
        try { entry.osc.stop(); } catch (_) {}
        try { entry.osc.disconnect(); } catch (_) {}
        try { if (entry.filt) entry.filt.disconnect(); } catch (_) {}
        try { entry.gain.disconnect(); } catch (_) {}
      });
      this.activeNodes.clear();
    },

    playNote(freq, wave, dur, vol, filterFreq) {
      if (!this.ctx || !this.masterGain || !freq || !this.isPlaying) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      let filt = null;
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(vol, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      if (filterFreq) {
        filt = this.ctx.createBiquadFilter();
        filt.type = "lowpass";
        filt.frequency.setValueAtTime(filterFreq, now);
        osc.connect(filt);
        filt.connect(gain);
      } else {
        osc.connect(gain);
      }
      gain.connect(this.masterGain);

      const entry = { osc, gain, filt };
      this.activeNodes.add(entry);
      osc.onended = () => {
        try { osc.disconnect(); } catch (_) {}
        try { if (filt) filt.disconnect(); } catch (_) {}
        try { gain.disconnect(); } catch (_) {}
        this.activeNodes.delete(entry);
      };

      osc.start(now);
      osc.stop(now + dur + 0.02);
    },

    start(stationIdx) {
      this.stop(false);
      this.activeStation = stationIdx;
      if (stationIdx === 3 || !RADIO_STATIONS[stationIdx]) {
        this.isPlaying = false;
        updateRadioHud();
        // Restore map BGM if game sound enabled
        if (B().batNhacNenBanDo) B().batNhacNenBanDo();
        return;
      }
      if (!this.ensureCtx()) return;

      // Pause map BGM so Car Radio plays cleanly without clashing
      if (window.AudioEngine && typeof window.AudioEngine.stopBgm === "function") {
        try { window.AudioEngine.stopBgm(); } catch (_) {}
      }

      const stCfg = RADIO_STATIONS[stationIdx];
      const pat = this.patterns[stationIdx];
      const stepMs = Math.round((60 / stCfg.bpm / 2) * 1000); // 8th-note steps
      this.step = 0;
      this.isPlaying = true;
      updateRadioHud();

      this.timer = setInterval(() => {
        if (document.hidden || !this.isPlaying) return;
        const st = B().getState ? B().getState() : null;
        if (!st || !st.xeHoi || !st.xeHoi.dangLaiXe || st.manHienTai !== "ban_do") {
          this.stop(false);
          return;
        }
        const i = this.step % 16;
        const leadM = pat.lead[i];
        const bassM = pat.bass[i];
        const arpM = pat.arp[i];

        const durSec = (stepMs / 1000) * 0.88;
        if (leadM) this.playNote(this.midiToFreq(leadM), stCfg.wave, durSec, 0.34, stationIdx === 0 ? 1100 : (stationIdx === 1 ? 1800 : 2800));
        if (bassM) this.playNote(this.midiToFreq(bassM), stCfg.bassWave, durSec * 1.15, 0.28, 650);
        if (arpM)  this.playNote(this.midiToFreq(arpM), "sine", durSec * 0.72, 0.16, 1500);
        this.step++;
      }, stepMs);
    },

    stop(restoreBgm) {
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
      this.isPlaying = false;
      this.disposeAllNodes();
      updateRadioHud();
      if (restoreBgm && B().batNhacNenBanDo) {
        B().batNhacNenBanDo();
      }
    }
  };

  function cycleRadioStation() {
    const st = B().getState ? B().getState() : null;
    if (!st || !st.xeHoi || !st.xeHoi.dangLaiXe) {
      notify("🚗 Hãy lên lái một trong 10 siêu xe để bật Đài Radio!", "canh_bao");
      return;
    }
    const sv = ensureState();
    sv.radioStation = ((sv.radioStation || 0) + 1) % RADIO_STATIONS.length;
    const stInfo = RADIO_STATIONS[sv.radioStation];
    RadioSynth.start(sv.radioStation);
    notify(`📻 Car Radio: ${stInfo.name}`, "thanh_cong");
    saveAll("radio_station_v230");
  }

  function ensureRadioHudEl() {
    let el = document.getElementById("car-radio-hud-v230");
    if (el) return el;
    el = document.createElement("div");
    el.id = "car-radio-hud-v230";
    el.className = "an";
    el.innerHTML = `
      <div class="v230-radio-eq" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
      <div class="v230-radio-info">
        <span class="v230-radio-label">📻 CAR RADIO • PHÍM R</span>
        <span class="v230-radio-station" id="v230-radio-station-name">4. Tắt Radio</span>
      </div>
      <button type="button" class="v230-radio-btn" id="v230-radio-next-btn">Chuyển ⏭</button>
    `;
    document.body.appendChild(el);
    const btn = document.getElementById("v230-radio-next-btn");
    if (btn) btn.onclick = () => cycleRadioStation();
    return el;
  }

  function updateRadioHud() {
    const el = ensureRadioHudEl();
    const st = B().getState ? B().getState() : null;
    const sv = ensureState();
    const isDriving = Boolean(st && st.manHienTai === "ban_do" && st.xeHoi && st.xeHoi.dangLaiXe && st.xeHoi.activeCarId);
    el.classList.toggle("an", !isDriving);
    if (!isDriving) return;
    const idx = sv ? sv.radioStation : 3;
    const info = RADIO_STATIONS[idx] || RADIO_STATIONS[3];
    const nameEl = document.getElementById("v230-radio-station-name");
    if (nameEl) nameEl.textContent = info.short;
    el.classList.toggle("playing", RadioSynth.isPlaying && idx !== 3);
  }

  // =========================================================================
  // 6. NEON UNDERGLOW & GLOWING DRIFT SMOKE TRAILS (60 FPS POOLED)
  // =========================================================================
  let _neonGlowTex = null;
  function getNeonGlowTexture() {
    if (_neonGlowTex || typeof THREE === "undefined") return _neonGlowTex;
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext("2d");
    const grd = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
    grd.addColorStop(0, "rgba(255,255,255,0.95)");
    grd.addColorStop(0.45, "rgba(255,255,255,0.52)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 128, 128);
    _neonGlowTex = new THREE.CanvasTexture(c);
    return _neonGlowTex;
  }

  function neonHexToInt(id, t) {
    if (id === "cyan" || id === "neon_cyan") return 0x06b6d4;
    if (id === "purple" || id === "neon_purple") return 0xa855f7;
    if (id === "red" || id === "neon_fire") return 0xef4444;
    if (id === "rainbow" || id === "neon_rainbow") {
      const col = new THREE.Color().setHSL(((t || 0) * 0.28) % 1, 0.95, 0.56);
      return col.getHex();
    }
    return 0x06b6d4;
  }

  // V2.3.1: Fixed Reusable Neon Underglow Rig Pool (zero recreation when switching cars or colors)
  let _pooledNeonRig = null;
  function getPooledNeonRig() {
    if (_pooledNeonRig || typeof THREE === "undefined") return _pooledNeonRig;
    const neonGroup = new THREE.Group();
    neonGroup.name = "v230_car_neon";
    const matGlow = new THREE.MeshBasicMaterial({
      map: getNeonGlowTexture(),
      color: 0x06b6d4,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const underPlane = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 6.4), matGlow);
    underPlane.rotation.x = -Math.PI / 2;
    underPlane.position.set(0, 0.09, 0);
    const matStrip = new THREE.MeshBasicMaterial({ color: 0x06b6d4 });
    const stripGeo = new THREE.BoxGeometry(0.10, 0.08, 3.6);
    const stripL = new THREE.Mesh(stripGeo, matStrip);
    stripL.position.set(-1.46, 0.34, 0);
    const stripR = new THREE.Mesh(stripGeo, matStrip);
    stripR.position.set(1.46, 0.34, 0);
    neonGroup.add(underPlane, stripL, stripR);
    neonGroup.visible = false;
    neonGroup.userData = { matGlow, matStrip, mode: "none", noZoneCull: true };
    _pooledNeonRig = neonGroup;
    return _pooledNeonRig;
  }

  function applyNeonToCarMesh(carMesh) {
    if (typeof THREE === "undefined" || !carMesh) return;
    const rig = getPooledNeonRig();
    if (!rig) return;
    const sv = ensureState();
    if (!sv || !sv.carNeon || sv.carNeon === "none") {
      rig.visible = false;
      rig.userData.mode = "none";
      return;
    }
    const colInt = neonHexToInt(sv.carNeon, 0);
    rig.userData.matGlow.color.setHex(colInt);
    rig.userData.matStrip.color.setHex(colInt);
    rig.userData.mode = sv.carNeon;
    if (rig.parent !== carMesh) carMesh.add(rig);
    rig.visible = true;
  }

  // Pooled Drift Smoke Puffs (max 32 meshes reused, zero GC stutter)
  const DRIFT_POOL = [];
  let _driftPoolScene = null;
  let _driftPoolIdx = 0;
  let _lastCarYaw = 0;
  let _lastCarX = 0;
  let _lastCarZ = 0;
  let _driftSpawnAccum = 0;
  let _wasDriving = false;

  function ensureDriftPool(scene) {
    if (!scene || typeof THREE === "undefined") return;
    if (_driftPoolScene === scene && DRIFT_POOL.length > 0) return;
    DRIFT_POOL.length = 0;
    _driftPoolScene = scene;
    const geo = new THREE.SphereGeometry(0.32, 7, 6);
    for (let i = 0; i < 32; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      scene.add(m);
      DRIFT_POOL.push({ mesh: m, mat: mat, life: 0, maxLife: 0.55, vx: 0, vy: 0, vz: 0 });
    }
  }

  function spawnDriftPuff(x, y, z, colorHex) {
    if (DRIFT_POOL.length === 0) return;
    const p = DRIFT_POOL[_driftPoolIdx % DRIFT_POOL.length];
    _driftPoolIdx++;
    p.life = p.maxLife;
    p.mesh.visible = true;
    p.mesh.position.set(x, y, z);
    p.mesh.scale.set(0.65, 0.65, 0.65);
    p.mat.color.setHex(colorHex);
    p.mat.opacity = 0.72;
    p.vx = (Math.random() - 0.5) * 0.9;
    p.vy = 0.65 + Math.random() * 0.55;
    p.vz = (Math.random() - 0.5) * 0.9;
  }

  function tickCarNeonAndDrift(dt, TG3D, st) {
    if (!TG3D || !TG3D.scene || !st) return;
    const isDriving = Boolean(st.manHienTai === "ban_do" && st.xeHoi && st.xeHoi.dangLaiXe && st.xeHoi.activeCarId && TG3D.xeDangLai3D);

    // Handle Radio auto-start/stop when entering or leaving car
    if (isDriving !== _wasDriving) {
      _wasDriving = isDriving;
      const sv = ensureState();
      if (isDriving) {
        applyNeonToCarMesh(TG3D.xeDangLai3D);
        if (sv && sv.radioStation !== 3) {
          RadioSynth.start(sv.radioStation);
        } else {
          updateRadioHud();
        }
      } else {
        if (RadioSynth.isPlaying) RadioSynth.stop(true);
        else updateRadioHud();
      }
    }

    const t = TG3D.thoiGianChay || performance.now() * 0.001;

    // Update rainbow neon animation if active
    if (isDriving && TG3D.xeDangLai3D) {
      let neonG = TG3D.xeDangLai3D.getObjectByName("v230_car_neon");
      const sv = ensureState();
      if (sv && sv.carNeon !== "none" && !neonG) {
        applyNeonToCarMesh(TG3D.xeDangLai3D);
        neonG = TG3D.xeDangLai3D.getObjectByName("v230_car_neon");
      }
      if (neonG && neonG.userData && neonG.userData.mode === "rainbow") {
        const hex = neonHexToInt("rainbow", t);
        neonG.userData.matGlow.color.setHex(hex);
        neonG.userData.matStrip.color.setHex(hex);
      }

      // Drift / Boost glowing smoke trail
      if (sv && sv.carDrift && sv.carDrift !== "none" && st.viTri3D) {
        ensureDriftPool(TG3D.scene);
        const px = st.viTri3D.x;
        const pz = st.viTri3D.z;
        const yaw = st.viTri3D.goc || 0;
        const distMoved = Math.hypot(px - _lastCarX, pz - _lastCarZ);
        let dYaw = Math.abs(yaw - _lastCarYaw);
        if (dYaw > Math.PI) dYaw = Math.abs(dYaw - Math.PI * 2);
        const speed = dt > 0.001 ? distMoved / dt : 0;
        const isBoosting = Boolean(st.xeHoi && (st.xeHoi.dangBoost || (st.xeHoi.boostConLai && st.xeHoi.boostConLai > 0)));
        const isDrifting = speed > 4.5 && (dYaw > 0.025 || isBoosting);

        _lastCarX = px;
        _lastCarZ = pz;
        _lastCarYaw = yaw;

        if (isDrifting) {
          _driftSpawnAccum += dt;
          if (_driftSpawnAccum >= 0.045) {
            _driftSpawnAccum = 0;
            const yGround = B().layDoCaoDiaHinh ? B().layDoCaoDiaHinh(px, pz) : 0;
            const sinY = Math.sin(yaw);
            const cosY = Math.cos(yaw);
            const backX = px - sinY * 2.2;
            const backZ = pz - cosY * 2.2;
            const col = neonHexToInt(sv.carDrift, t);
            // Left and right rear tires
            spawnDriftPuff(backX - cosY * 1.15, yGround + 0.35, backZ + sinY * 1.15, col);
            spawnDriftPuff(backX + cosY * 1.15, yGround + 0.35, backZ - sinY * 1.15, col);
          }
        }
      }
    }

    // Update active drift puffs
    for (let i = 0; i < DRIFT_POOL.length; i++) {
      const p = DRIFT_POOL[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      const ratio = p.life / p.maxLife;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const sc = 0.65 + (1 - ratio) * 1.35;
      p.mesh.scale.set(sc, sc, sc);
      p.mat.opacity = ratio * 0.65;
    }
  }

  // =========================================================================
  // 7. STUDIO MODAL UI (TAB 1: WARDROBE, TAB 2: BUDDY FOLLOW)
  // =========================================================================
  let _studioTab = "wardrobe";

  function ensureStudioModal() {
    let modal = document.getElementById("modal-style-buddy-v230");
    if (modal) return modal;
    modal = document.createElement("div");
    modal.id = "modal-style-buddy-v230";
    modal.className = "an";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.innerHTML = `
      <div class="v230-studio-card">
        <div class="v230-studio-header">
          <button type="button" class="v230-close-btn" id="v230-studio-close" aria-label="Đóng">✕</button>
          <h2>🧥 Thời Trang Huấn Luyện Viên &amp; 🐾 Bạn Đồng Hành</h2>
          <div class="v230-studio-sub" id="v230-studio-currency">🪙 0 Vàng • 💠 0 BP • 🌐 Đồng bộ P2P trực tiếp</div>
        </div>
        <div class="v230-tabs">
          <button type="button" class="v230-tab-btn active" id="v230-tab-wardrobe">🧥 Tủ Đồ Thời Trang</button>
          <button type="button" class="v230-tab-btn" id="v230-tab-buddy">🐾 Pokémon Đồng Hành</button>
        </div>
        <div class="v230-studio-body" id="v230-studio-body"></div>
      </div>
    `;
    document.body.appendChild(modal);
    document.getElementById("v230-studio-close").onclick = () => closeStudio();
    modal.addEventListener("click", (e) => { if (e.target === modal) closeStudio(); });
    document.getElementById("v230-tab-wardrobe").onclick = () => { _studioTab = "wardrobe"; renderStudio(); };
    document.getElementById("v230-tab-buddy").onclick = () => { _studioTab = "buddy"; renderStudio(); };
    return modal;
  }

  function openStudio(tab) {
    ensureState();
    _studioTab = tab || "wardrobe";
    const modal = ensureStudioModal();
    modal.classList.remove("an");
    if (window.MEMORY_GUARD_V245) {
      const scope = window.MEMORY_GUARD_V245.createScope("studio_modal_v230");
      window.addEventListener("keydown", (ev) => { if (ev.key === "Escape") closeStudio(); }, { signal: scope.signal });
    }
    renderStudio();
    playSfx("bam_nut");
  }

  function closeStudio() {
    const modal = document.getElementById("modal-style-buddy-v230");
    if (modal) modal.classList.add("an");
    if (window.MEMORY_GUARD_V245) window.MEMORY_GUARD_V245.abortScope("studio_modal_v230");
  }

  function buyOrEquipWardrobe(category, item, currency) {
    const st = B().getState ? B().getState() : null;
    const sv = ensureState();
    if (!st || !sv) return;

    const unlockMap = {
      headwear: "unlockedHead",
      jacketColor: "unlockedJacket",
      backpack: "unlockedBackpack",
      glasses: "unlockedGlasses"
    };
    const key = unlockMap[category];
    const unlocked = sv[key];

    if (!unlocked.includes(item.id)) {
      if (currency === "bp") {
        if ((st.battlePoints || 0) < item.bp) {
          notify(`❌ Cần ${item.bp} 💠 BP để mở khóa ${item.name}!`, "canh_bao");
          playSfx("bat_that_bai");
          return;
        }
        st.battlePoints -= item.bp;
      } else {
        if ((st.vang || 0) < item.gold) {
          notify(`❌ Cần ${item.gold.toLocaleString()} 🪙 Vàng để mở khóa ${item.name}!`, "canh_bao");
          playSfx("bat_that_bai");
          return;
        }
        st.vang -= item.gold;
      }
      unlocked.push(item.id);
      notify(`✨ Đã mở khóa & mặc ngay: ${item.name}!`, "thanh_cong");
      playSfx("tien_hoa");
    } else {
      playSfx("bam_nut");
    }

    sv.equipped[category] = item.id;
    if (st.nhanVat) {
      st.nhanVat.styleV230 = Object.assign({}, sv.equipped);
      if (category === "jacketColor") st.nhanVat.mauAo = item.id;
    }

    if (B().capNhatMoHinhNv3D) B().capNhatMoHinhNv3D();
    if (B().capNhatThanhTrangThaiBanDo) B().capNhatThanhTrangThaiBanDo();
    broadcastStyleP2P();
    saveAll("wardrobe_equip_v230");
    renderStudio();
  }

  function renderStudio() {
    const st = B().getState ? B().getState() : null;
    const sv = ensureState();
    if (!st || !sv) return;

    const curEl = document.getElementById("v230-studio-currency");
    if (curEl) {
      curEl.innerHTML = `<span>🪙 <b>${(st.vang || 0).toLocaleString()}</b> Vàng</span><span>💠 <b>${st.battlePoints || 0}</b> BP</span><span>🌐 Tự động đồng bộ P2P/LAN</span>`;
    }
    document.getElementById("v230-tab-wardrobe")?.classList.toggle("active", _studioTab === "wardrobe");
    document.getElementById("v230-tab-buddy")?.classList.toggle("active", _studioTab === "buddy");

    const body = document.getElementById("v230-studio-body");
    if (!body) return;
    body.innerHTML = "";

    if (_studioTab === "wardrobe") {
      const buildSection = (title, items, category, unlockedArr, isColor) => {
        const sec = document.createElement("div");
        sec.className = "v230-section";
        sec.innerHTML = `<div class="v230-section-title"><span>${title}</span></div>`;
        const grid = document.createElement("div");
        grid.className = isColor ? "v230-swatch-grid" : "v230-item-grid";

        items.forEach((it) => {
          const isOwned = unlockedArr.includes(it.id);
          const isEq = sv.equipped[category] === it.id;
          const card = document.createElement("div");
          card.className = "v230-item-card" + (isEq ? " equipped" : "");

          if (isColor) {
            card.innerHTML = `
              <div class="v230-swatch-row">
                <span class="v230-swatch-dot" style="background:${it.id};"></span>
                <span class="v230-item-name">${it.name}</span>
              </div>
            `;
          } else {
            card.innerHTML = `
              <div class="v230-item-name">${it.name}</div>
              <div class="v230-item-desc">${it.desc}</div>
            `;
          }

          const row = document.createElement("div");
          row.className = "v230-btn-row";
          if (isEq) {
            row.innerHTML = `<button type="button" class="v230-btn equipped-btn">✅ Đang mặc</button>`;
          } else if (isOwned) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "v230-btn";
            btn.textContent = "Mặc ngay";
            btn.onclick = () => buyOrEquipWardrobe(category, it, "free");
            row.appendChild(btn);
          } else {
            const btnG = document.createElement("button");
            btnG.type = "button";
            btnG.className = "v230-btn gold";
            btnG.textContent = `🪙 ${it.gold.toLocaleString()}`;
            btnG.onclick = () => buyOrEquipWardrobe(category, it, "gold");
            row.appendChild(btnG);

            if (it.bp > 0) {
              const btnB = document.createElement("button");
              btnB.type = "button";
              btnB.className = "v230-btn bp";
              btnB.textContent = `💠 ${it.bp}`;
              btnB.onclick = () => buyOrEquipWardrobe(category, it, "bp");
              row.appendChild(btnB);
            }
          }
          card.appendChild(row);
          grid.appendChild(card);
        });
        sec.appendChild(grid);
        return sec;
      };

      body.appendChild(buildSection("🎩 Kiểu Tóc & Mũ 3D", HEADWEAR_LIST, "headwear", sv.unlockedHead, false));
      body.appendChild(buildSection("🧥 Màu Áo Khoác (8 Phối Màu Cá Tính)", JACKET_COLORS, "jacketColor", sv.unlockedJacket, true));
      body.appendChild(buildSection("🎒 Balo Phiêu Lưu", BACKPACK_LIST, "backpack", sv.unlockedBackpack, false));
      body.appendChild(buildSection("🕶️ Kính Râm Thời Trang", GLASSES_LIST, "glasses", sv.unlockedGlasses, false));
    } else {
      // TAB 2: BUDDY FOLLOW SYSTEM
      const info = document.createElement("div");
      info.className = "v230-neon-banner";
      info.innerHTML = `
        <strong>🐾 Cơ chế Bạn Đồng Hành Thông Minh:</strong><br/>
        • Pokémon được chọn sẽ chạy lon ton sau lưng bạn ngoài bản đồ (giữ nguyên hào quang <b>✨ Shiny</b> &amp; <b>🧬 Lai Tạo Gen</b>).<br/>
        • Khi lái 1 trong 10 siêu xe 4 chỗ, Bạn Đồng Hành tự động nhảy lên ngồi <b>ghế phụ bên cạnh</b>!<br/>
        • Khi đi bộ, nó tự chạy nhặt hộ <b>🪙 Vàng lẻ / 🍓 Quả Mọng Berry</b> gần đó và tăng điểm <b>❤️ Thân Thiết (Bond)</b> theo thời gian chơi. (Đã nhặt hộ: <b>${sv.buddyPickupsTotal || 0}</b> lần)
      `;
      body.appendChild(info);

      const team = Array.isArray(st.doiHinh) ? st.doiHinh.filter((q) => q && !q.isEgg && q.id) : [];
      const curBuddy = getSelectedBuddy();
      const grid = document.createElement("div");
      grid.className = "v230-buddy-grid";

      team.forEach((mon, idx) => {
        const isAct = curBuddy && ((mon.uid && curBuddy.uid === mon.uid) || (!mon.uid && curBuddy === mon));
        const isShiny = Boolean(mon.isShiny || mon.shiny);
        const isGen = Boolean(mon.genTraits || mon.isHybrid || mon.laiTao);
        const card = document.createElement("div");
        card.className = "v230-buddy-card" + (isAct ? " active" : "");
        card.innerHTML = `
          <div class="v230-item-name">${mon.tenRieng || mon.ten || mon.id} <span style="color:#fde047;">Lv.${mon.cap || 1}</span></div>
          <div class="v230-badge-row">
            ${isShiny ? '<span class="v230-badge shiny">✨ Shiny</span>' : ''}
            ${isGen ? '<span class="v230-badge gen">🧬 Lai Gen</span>' : ''}
            <span class="v230-badge bond">❤️ Thân Thiết: ${mon.bond || 0}</span>
          </div>
        `;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "v230-btn" + (isAct ? " equipped-btn" : "");
        btn.textContent = isAct ? "⭐ Đang Đồng Hành" : "🐾 Chọn Đồng Hành";
        if (!isAct) {
          btn.onclick = () => {
            sv.buddyUid = mon.uid || null;
            sv.buddyIdx = idx;
            const tg = B().getTG3D ? B().getTG3D() : null;
            if (tg) tg.idQuaiDiTheoHienTai = null; // force rebuild 3D follower
            if (B().capNhatMauQuaiDiTheo) B().capNhatMauQuaiDiTheo();
            notify(`🐾 ${mon.tenRieng || mon.ten || mon.id} đã trở thành Bạn Đồng Hành của bạn!`, "thanh_cong");
            playSfx("bam_nut");
            saveAll("buddy_select_v230");
            renderStudio();
          };
        }
        card.appendChild(btn);
        grid.appendChild(card);
      });

      if (team.length === 0) {
        grid.innerHTML = `<div style="color:#94a3b8;padding:12px;">Chưa có Pokémon nào trong đội hình để chọn làm Bạn Đồng Hành.</div>`;
      }
      body.appendChild(grid);
    }
  }

  // =========================================================================
  // 8. GARAGE TAB 4: NEON UNDERGLOW & DRIFT SMOKE TUNING
  // =========================================================================
  function buyOrEquipCarFx(kind, item, currency) {
    const st = B().getState ? B().getState() : null;
    const sv = ensureState();
    if (!st || !sv) return;

    const unlockKey = kind === "neon" ? "unlockedNeon" : "unlockedDrift";
    const activeKey = kind === "neon" ? "carNeon" : "carDrift";
    const unlocked = sv[unlockKey];

    if (!unlocked.includes(item.id)) {
      if (currency === "bp") {
        if ((st.battlePoints || 0) < item.bp) {
          notify(`❌ Cần ${item.bp} 💠 BP để mở khóa ${item.name}!`, "canh_bao");
          playSfx("bat_that_bai");
          return;
        }
        st.battlePoints -= item.bp;
      } else {
        if ((st.vang || 0) < item.gold) {
          notify(`❌ Cần ${item.gold.toLocaleString()} 🪙 Vàng để mở khóa ${item.name}!`, "canh_bao");
          playSfx("bat_that_bai");
          return;
        }
        st.vang -= item.gold;
      }
      unlocked.push(item.id);
      notify(`🌈 Đã lắp đặt thành công: ${item.name} cho toàn bộ 10 siêu xe!`, "thanh_cong");
      playSfx("tien_hoa");
    } else {
      playSfx("bam_nut");
    }

    sv[activeKey] = item.id;
    const tg = B().getTG3D ? B().getTG3D() : null;
    if (tg && tg.xeDangLai3D) applyNeonToCarMesh(tg.xeDangLai3D);
    if (B().capNhatThanhTrangThaiBanDo) B().capNhatThanhTrangThaiBanDo();
    saveAll("car_neon_drift_v230");

    const elNd = document.getElementById("noi-dung-gara-xe");
    if (elNd) renderNeonGarageTab(elNd);
  }

  function renderNeonGarageTab(container) {
    if (!container) return;
    const st = B().getState ? B().getState() : null;
    const sv = ensureState();
    if (!st || !sv) return;

    container.innerHTML = "";
    const wrap = document.createElement("div");
    wrap.className = "v230-neon-wrap";
    wrap.innerHTML = `
      <div class="v230-neon-banner">
        <strong>🌈 Độ Ngoại Thất Siêu Xe (Áp dụng cho cả 10 mẫu xe):</strong><br/>
        • <b>Đèn Gầm Neon:</b> Phản chiếu ánh sáng rực rỡ xuống mặt đường &amp; nẹp hông xe ở 60FPS.<br/>
        • <b>Vệt Khói Drift:</b> Phun tia khói phát sáng từ 2 bánh sau mỗi khi bẻ lái gấp hoặc bật <b>Boost</b>.<br/>
        • <b>📻 Car Synth-Radio (0KB):</b> Khi lên lái xe, bấm phím <b>R</b> để đổi 4 kênh nhạc tổng hợp!
      </div>
    `;

    const buildGroup = (title, list, kind, unlockedArr, activeVal) => {
      const sec = document.createElement("div");
      sec.className = "v230-section";
      sec.innerHTML = `<div class="v230-section-title"><span>${title}</span></div>`;
      const grid = document.createElement("div");
      grid.className = "v230-neon-grid";

      list.forEach((it) => {
        const owned = unlockedArr.includes(it.id);
        const eq = activeVal === it.id;
        const card = document.createElement("div");
        card.className = "v230-item-card" + (eq ? " equipped" : "");
        card.innerHTML = `
          <div class="v230-swatch-row">
            <span class="v230-swatch-dot" style="background:${it.hex};"></span>
            <span class="v230-item-name">${it.name}</span>
          </div>
          <div class="v230-item-desc">${it.desc}</div>
        `;
        const row = document.createElement("div");
        row.className = "v230-btn-row";
        if (eq) {
          row.innerHTML = `<button type="button" class="v230-btn equipped-btn">✅ Đang lắp</button>`;
        } else if (owned) {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "v230-btn";
          b.textContent = "Lắp ngay";
          b.onclick = () => buyOrEquipCarFx(kind, it, "free");
          row.appendChild(b);
        } else {
          const bG = document.createElement("button");
          bG.type = "button";
          bG.className = "v230-btn gold";
          bG.textContent = `🪙 ${it.gold.toLocaleString()}`;
          bG.onclick = () => buyOrEquipCarFx(kind, it, "gold");
          row.appendChild(bG);
          if (it.bp > 0) {
            const bB = document.createElement("button");
            bB.type = "button";
            bB.className = "v230-btn bp";
            bB.textContent = `💠 ${it.bp}`;
            bB.onclick = () => buyOrEquipCarFx(kind, it, "bp");
            row.appendChild(bB);
          }
        }
        card.appendChild(row);
        grid.appendChild(card);
      });
      sec.appendChild(grid);
      return sec;
    };

    wrap.appendChild(buildGroup("💡 Đèn Gầm Neon Phản Chiếu Mặt Đường", NEON_LIST, "neon", sv.unlockedNeon, sv.carNeon));
    wrap.appendChild(buildGroup("💨 Vệt Khói Drift Phát Sáng", DRIFT_LIST, "drift", sv.unlockedDrift, sv.carDrift));
    container.appendChild(wrap);
  }

  // =========================================================================
  // 9. KEYBOARD SHORTCUT (R FOR RADIO), VISIBILITY PAUSE & LIGHTWEIGHT LOOP
  // =========================================================================
  window.addEventListener("keydown", (e) => {
    if (!e || e.repeat) return;
    if (typeof window.isUserTypingInInputV235 === "function" ? window.isUserTypingInInputV235(e) : (e.target && /INPUT|TEXTAREA|SELECT/i.test(e.target.tagName || ""))) return;
    if (e.key === "r" || e.key === "R") {
      const st = B().getState ? B().getState() : null;
      if (st && st.manHienTai === "ban_do" && st.xeHoi && st.xeHoi.dangLaiXe) {
        e.preventDefault();
        cycleRadioStation();
      }
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && RadioSynth.isPlaying) {
      RadioSynth.stop(false);
    } else if (!document.hidden) {
      const st = B().getState ? B().getState() : null;
      const sv = ensureState();
      if (st && st.manHienTai === "ban_do" && st.xeHoi && st.xeHoi.dangLaiXe && sv && sv.radioStation !== 3) {
        RadioSynth.start(sv.radioStation);
      }
    }
  });

  // Main per-frame lightweight tick (called from RAF or self-timed safely)
  let _lastTickMs = performance.now();
  function mainTickLoop() {
    const now = performance.now();
    const dt = Math.min(0.08, Math.max(0.001, (now - _lastTickMs) / 1000));
    _lastTickMs = now;
    try {
      const st = B().getState ? B().getState() : null;
      const tg = B().getTG3D ? B().getTG3D() : null;
      if (st && tg) {
        tickCarNeonAndDrift(dt, tg, st);
        tickBuddySmart(dt, tg, st);
      }
    } catch (_) {}
    requestAnimationFrame(mainTickLoop);
  }
  requestAnimationFrame(mainTickLoop);

  // =========================================================================
  // 10. PUBLIC API
  // =========================================================================
  window.STYLE_BUDDY_RADIO_V230 = {
    VERSION: "2.3.0",
    ensureState,
    openStudio,
    closeStudio,
    applyStyleToCharMesh,
    getSelectedBuddy,
    applyBuddyAura3D,
    positionBuddyInCar,
    cycleRadioStation,
    applyNeonToCarMesh,
    renderNeonGarageTab,
    getRadioStations: () => RADIO_STATIONS,
    getCurrentRadioName: () => {
      const sv = ensureState();
      const idx = sv ? sv.radioStation : 3;
      return (RADIO_STATIONS[idx] || RADIO_STATIONS[3]).name;
    }
  };
})();
