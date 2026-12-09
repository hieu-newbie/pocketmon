/* ==========================================================================
   POKÉMON 3D PWA — v2.2.0 ENGINE
   1. Thế Giới Gương & Rối Loạn Không Gian (Mirror World & Anomaly Rifts)
      - Cổng không gian tím xuất hiện mỗi 12-15 phút trực tuyến
      - 5 phút khám phá (tạm dừng khi ẩn tab), trọng lực -30%, đảo chiều khắc hệ, 2x EXP, Đá Không Gian
   2. Xưởng Pháo Hoa Nghệ Thuật & Lễ Hội Trên Biển (Fireworks Workshop & Sky Show)
      - Phối 4 màu x 4 hình dáng (PokéBall, Trái Tim, Sao Băng, Rồng Lửa)
      - Phím G bắn nhanh (3D Particle System + phản chiếu mặt biển + đồng bộ P2P) + Buff Lễ Hội 60s
   ========================================================================== */
(function () {
  "use strict";

  function B() {
    return window.MIRROR_FIREWORKS_BRIDGE || {};
  }

  function ensureMirrorState() {
    const st = B().getState ? B().getState() : null;
    if (!st) return { fireworks: [], equippedIdx: 0, mirrorVisits: 0, mirrorWins: 0, spaceStonesUsed: 0 };
    if (!st.mirrorV220 || typeof st.mirrorV220 !== "object") {
      st.mirrorV220 = { fireworks: [], equippedIdx: 0, mirrorVisits: 0, mirrorWins: 0, spaceStonesUsed: 0 };
    }
    if (!Array.isArray(st.mirrorV220.fireworks)) st.mirrorV220.fireworks = [];
    if (!st.tuiDo) st.tuiDo = {};
    return st.mirrorV220;
  }

  // =========================================================================
  // 1. MIRROR WORLD & ANOMALY RIFTS
  // =========================================================================
  const MIRROR_DURATION_SEC = 300; // 5 phút chơi thực tế
  let riftCooldownTarget = 720 + Math.floor(Math.random() * 181); // 12-15 phút (720-900s)
  let riftActiveTimerSec = 0;
  let riftPortal = null; // { mapId, x, z, mesh }
  let inMirrorWorld = false;
  let mirrorTimeLeftSec = 0;

  function ensureMirrorDom() {
    if (!document.getElementById("v220-mirror-vignette")) {
      const vig = document.createElement("div");
      vig.id = "v220-mirror-vignette";
      document.body.appendChild(vig);
    }
    if (!document.getElementById("v220-mirror-hud")) {
      const hud = document.createElement("div");
      hud.id = "v220-mirror-hud";
      hud.innerHTML = `
        <div style="flex:1;min-width:0;">
          <div id="v220-mh-title" style="font-weight:900;color:#e9d5ff;">🌀 RỐI LOẠN KHÔNG GIAN!</div>
          <div id="v220-mh-sub" style="font-size:11px;color:#d8b4fe;"></div>
        </div>
        <button type="button" class="v220-mh-btn" id="v220-mh-action">🌀 Vào Cổng</button>
      `;
      document.body.appendChild(hud);
    }
  }

  function clearRiftMesh() {
    const scene = B().getScene ? B().getScene() : null;
    if (riftPortal && riftPortal.mesh && scene) scene.remove(riftPortal.mesh);
    if (riftPortal) riftPortal.mesh = null;
  }

  function spawnAnomalyRift() {
    const bd = B().layBanDoHienTai ? B().layBanDoHienTai() : null;
    const st = B().getState ? B().getState() : null;
    if (!bd || !st) return;
    clearRiftMesh();
    const rx = (st.viTri3D ? st.viTri3D.x : 0) + (Math.random() > 0.5 ? 9 : -9);
    const rz = (st.viTri3D ? st.viTri3D.z : 0) - 8;
    riftPortal = { mapId: bd.id, x: rx, z: rz, mesh: null };
    riftActiveTimerSec = 0;
    riftCooldownTarget = 720 + Math.floor(Math.random() * 181);
    syncRiftMesh();
    updateMirrorHud();
    if (B().phatAmThanh) B().phatAmThanh("canh_bao");
    if (B().hienThongBaoNoi) B().hienThongBaoNoi("🌀 RỐI LOẠN KHÔNG GIAN XUẤT HIỆN! Bước vào Vết Nứt Tím để tiến vào Thế Giới Gương (2× EXP & Đá Không Gian)!");
  }

  function syncRiftMesh() {
    const scene = B().getScene ? B().getScene() : null;
    const bd = B().layBanDoHienTai ? B().layBanDoHienTai() : null;
    if (!scene || !bd || typeof THREE === "undefined" || !riftPortal || inMirrorWorld) {
      clearRiftMesh();
      return;
    }
    if (riftPortal.mapId !== bd.id) {
      clearRiftMesh();
      return;
    }
    if (riftPortal.mesh) return;

    const g = new THREE.Group();
    const ry = B().layDoCaoDiaHinh ? B().layDoCaoDiaHinh(riftPortal.x, riftPortal.z) : 0;
    g.position.set(riftPortal.x, ry + 2.2, riftPortal.z);

    const outer = new THREE.Mesh(
      new THREE.TorusGeometry(2.0, 0.22, 10, 28),
      new THREE.MeshBasicMaterial({ color: 0xa855f7 })
    );
    const inner = new THREE.Mesh(
      new THREE.CircleGeometry(1.85, 24),
      new THREE.MeshBasicMaterial({ color: 0x3b0764, side: THREE.DoubleSide, transparent: true, opacity: 0.78 })
    );
    g.add(outer, inner);
    scene.add(g);
    riftPortal.mesh = g;
  }

  function enterMirrorWorld() {
    clearRiftMesh();
    riftPortal = null;
    inMirrorWorld = true;
    mirrorTimeLeftSec = MIRROR_DURATION_SEC;
    ensureMirrorState().mirrorVisits += 1;
    ensureMirrorDom();
    document.getElementById("v220-mirror-vignette")?.classList.add("show");
    document.body.classList.add("v220-in-mirror");
    updateMirrorHud();
    if (B().phatAmThanh) B().phatAmThanh("len_cap");
    if (B().hienThongBaoNoi) B().hienThongBaoNoi("🪞 ĐÃ TIẾN VÀO THẾ GIỚI GƯƠNG (5 phút)! Bảng khắc hệ ĐẢO NGƯỢC hoàn toàn • Trọng lực -30% • 2× EXP & rơi 🌌 Đá Không Gian!");
    if (B().save) B().save("enter_mirror_world");
  }

  function exitMirrorWorld(early) {
    if (!inMirrorWorld) return;
    inMirrorWorld = false;
    mirrorTimeLeftSec = 0;
    document.getElementById("v220-mirror-vignette")?.classList.remove("show");
    document.body.classList.remove("v220-in-mirror");
    if (window.MEMORY_GUARD_V245) window.MEMORY_GUARD_V245.cleanupTransientScene("exit_mirror_world");
    updateMirrorHud();
    if (B().hienThongBaoNoi) B().hienThongBaoNoi(early ? "🚪 Bạn đã rời khỏi Thế Giới Gương trở về thực tại." : "⏳ Hết 5 phút Thế Giới Gương — Cổng không gian đã khép lại!");
  }

  function updateMirrorHud() {
    ensureMirrorDom();
    const hud = document.getElementById("v220-mirror-hud");
    const tEl = document.getElementById("v220-mh-title");
    const sEl = document.getElementById("v220-mh-sub");
    const btn = document.getElementById("v220-mh-action");
    const st = B().getState ? B().getState() : null;
    if (!hud || !st) return;

    if (inMirrorWorld) {
      const mm = Math.floor(mirrorTimeLeftSec / 60);
      const ss = String(mirrorTimeLeftSec % 60).padStart(2, "0");
      hud.classList.add("show");
      tEl.textContent = `🪞 THẾ GIỚI GƯƠNG (${mm}:${ss})`;
      sEl.textContent = "Đảo chiều khắc hệ • Trọng lực -30% • 2× EXP & rơi 🌌 Đá Không Gian";
      btn.textContent = "🚪 Thoát Sớm";
      btn.onclick = () => exitMirrorWorld(true);
    } else if (riftPortal && st.manHienTai === "ban_do") {
      hud.classList.add("show");
      tEl.textContent = "🌀 RỐI LOẠN KHÔNG GIAN XUẤT HIỆN!";
      sEl.textContent = "Vết nứt tím đang xoay tròn trên bản đồ — bấm để tiến vào Thế Giới Gương (5 phút)!";
      btn.textContent = "🌀 Vào Cổng";
      btn.onclick = () => enterMirrorWorld();
    } else {
      hud.classList.remove("show");
    }
  }

  function invertTypeMultiplier(normalMult) {
    if (!inMirrorWorld) return normalMult;
    if (normalMult > 1.05) return 0.55; // Khắc hệ -> Kém hiệu quả
    if (normalMult < 0.95) return 1.75; // Kém hiệu quả -> Khắc hệ mạnh!
    return 1.0;
  }

  function onMirrorBattleVictory() {
    if (!inMirrorWorld) return null;
    const st = B().getState ? B().getState() : null;
    if (!st) return null;
    ensureMirrorState().mirrorWins += 1;
    const droppedStone = Math.random() < 0.48;
    if (droppedStone) {
      st.tuiDo.da_khong_gian = (st.tuiDo.da_khong_gian || 0) + 1;
    }
    return { doubleExp: true, droppedStone };
  }

  // =========================================================================
  // 2. FIREWORKS WORKSHOP & SKY SHOW (THREE.JS PARTICLE SYSTEM + P2P)
  // =========================================================================
  const FW_COLORS = [
    { id: "red",     label: "🔴 Đỏ Rực",   hex: 0xef4444 },
    { id: "ice",     label: "🔵 Xanh Băng", hex: 0x38bdf8 },
    { id: "gold",    label: "🟡 Vàng Kim",  hex: 0xfacc15 },
    { id: "rainbow", label: "🌈 Cầu Vồng",  hex: 0xec4899 }
  ];
  const FW_SHAPES = [
    { id: "pokeball", label: "🔴 PokéBall" },
    { id: "heart",    label: "💖 Trái Tim" },
    { id: "meteor",   label: "🌠 Sao Băng" },
    { id: "dragon",   label: "🐉 Rồng Lửa" }
  ];

  let craftColor = "gold";
  let craftShape = "pokeball";
  let festivalBuffSec = 0;
  const activeBursts = []; // { points, velocities, life, maxLife, reflRing }

  function buildShapeVelocities(shapeId, count) {
    const vels = [];
    for (let i = 0; i < count; i++) {
      const t = (i / count) * Math.PI * 2;
      let vx = 0, vy = 0, vz = 0;
      if (shapeId === "heart") {
        vx = 0.62 * (16 * Math.pow(Math.sin(t), 3));
        vy = 0.62 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
        vz = (Math.random() - 0.5) * 2.2;
      } else if (shapeId === "pokeball") {
        if (i < count * 0.72) {
          vx = Math.cos(t) * 10; vy = Math.sin(t) * 10; vz = (Math.random() - 0.5) * 1.8;
        } else if (i < count * 0.88) {
          const r = ((i / count) - 0.72) / 0.16 * 20 - 10;
          vx = r; vy = 0; vz = (Math.random() - 0.5) * 1.2;
        } else {
          vx = Math.cos(t * 6) * 2.4; vy = Math.sin(t * 6) * 2.4; vz = (Math.random() - 0.5) * 1.2;
        }
      } else if (shapeId === "dragon") {
        const s = (i / count) * 4 * Math.PI;
        vx = (i / count - 0.5) * 22;
        vy = Math.sin(s) * 6.5 + (Math.random() - 0.5) * 2.0;
        vz = Math.cos(s) * 4.5;
      } else {
        // meteor shower
        const phi = Math.acos(2 * Math.random() - 1);
        const theta = Math.random() * Math.PI * 2;
        const spd = 8 + Math.random() * 8;
        vx = Math.sin(phi) * Math.cos(theta) * spd;
        vy = Math.cos(phi) * spd + 3;
        vz = Math.sin(phi) * Math.sin(theta) * spd;
      }
      vels.push(vx, vy, vz);
    }
    return vels;
  }

  // V2.3.1: Fixed Object Pool for Fireworks (8 bursts x 90 particles + reflection rings, zero runtime alloc/dispose)
  const FW_POOL_SIZE = 8;
  const FW_PARTICLE_COUNT = 90;
  let fwPool = [];
  let fwPoolScene = null;
  let sharedFwRingGeo = null;
  const _tmpFwCol = (typeof THREE !== "undefined") ? new THREE.Color() : null;

  function ensureFireworkPool(scene) {
    if (!scene || typeof THREE === "undefined") return;
    if (fwPoolScene === scene && fwPool.length === FW_POOL_SIZE) return;
    fwPool = [];
    fwPoolScene = scene;
    if (!sharedFwRingGeo) sharedFwRingGeo = new THREE.RingGeometry(1.5, 6.8, 24);
    for (let k = 0; k < FW_POOL_SIZE; k++) {
      const positions = new Float32Array(FW_PARTICLE_COUNT * 3);
      const colors = new Float32Array(FW_PARTICLE_COUNT * 3);
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      const mat = new THREE.PointsMaterial({ size: 0.72, vertexColors: true, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
      const points = new THREE.Points(geom, mat);
      points.visible = false;
      points.frustumCulled = false;
      points.userData = { noZoneCull: true };
      scene.add(points);

      const reflRing = new THREE.Mesh(
        sharedFwRingGeo,
        new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      reflRing.rotation.x = -Math.PI / 2;
      reflRing.visible = false;
      reflRing.userData = { noZoneCull: true };
      scene.add(reflRing);

      fwPool.push({ points, reflRing, vels: null, life: 0, maxLife: 2.3, active: false });
    }
  }

  function spawnFirework3D(colorId, shapeId, originX, originY, originZ, fromRemote) {
    const scene = B().getScene ? B().getScene() : null;
    if (!scene || typeof THREE === "undefined") return;
    ensureFireworkPool(scene);

    // Pick first inactive slot, or recycle the oldest active burst
    let slot = fwPool.find(b => !b.active);
    if (!slot) {
      slot = fwPool.reduce((minB, cur) => (cur.life < minB.life ? cur : minB), fwPool[0]);
      const idxOld = activeBursts.indexOf(slot);
      if (idxOld !== -1) activeBursts.splice(idxOld, 1);
    }

    const count = FW_PARTICLE_COUNT;
    const posAttr = slot.points.geometry.attributes.position;
    const colAttr = slot.points.geometry.attributes.color;
    const positions = posAttr.array;
    const colors = colAttr.array;
    const cObj = FW_COLORS.find(c => c.id === colorId) || FW_COLORS[2];
    const tmpCol = _tmpFwCol || new THREE.Color();
    const rainbowPalette = [0xef4444, 0xf97316, 0xfacc15, 0x22c55e, 0x38bdf8, 0xc084fc];

    for (let i = 0; i < count; i++) {
      positions[i * 3] = originX;
      positions[i * 3 + 1] = originY + 14;
      positions[i * 3 + 2] = originZ;
      tmpCol.setHex(colorId === "rainbow" ? rainbowPalette[i % rainbowPalette.length] : cObj.hex);
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;

    slot.points.material.opacity = 1;
    slot.points.visible = true;

    slot.reflRing.material.color.setHex(cObj.hex);
    slot.reflRing.material.opacity = 0.42;
    slot.reflRing.scale.set(1, 1, 1);
    slot.reflRing.position.set(originX, originY + 0.15, originZ);
    slot.reflRing.visible = true;

    slot.vels = buildShapeVelocities(shapeId, count);
    slot.life = 2.3;
    slot.maxLife = 2.3;
    slot.active = true;
    activeBursts.push(slot);

    if (!fromRemote && B().phatAmThanh) B().phatAmThanh("len_cap");
  }

  function launchEquippedFirework() {
    const st = B().getState ? B().getState() : null;
    if (!st || st.manHienTai !== "ban_do") return;
    const ms = ensureMirrorState();
    let fw = ms.fireworks[ms.equippedIdx] || ms.fireworks[0];
    if (!fw) {
      // Nếu chưa chế tạo, bắn 1 quả pháo hoa lễ hội cơ bản miễn phí để trải nghiệm + mở xưởng
      fw = { color: craftColor, shape: craftShape, freeDemo: true };
    } else {
      fw.qty = Math.max(0, (fw.qty || 1) - 1);
      if (fw.qty <= 0) ms.fireworks.splice(ms.fireworks.indexOf(fw), 1);
    }

    const px = st.viTri3D.x;
    const pz = st.viTri3D.z;
    const py = B().layDoCaoDiaHinh ? B().layDoCaoDiaHinh(px, pz) : 0;
    spawnFirework3D(fw.color, fw.shape, px, py, pz, false);

    // Gửi đồng bộ qua WebRTC P2P nếu đang chơi chung
    if (typeof window.LAN_MP !== "undefined" && typeof window.LAN_MP.broadcastCustom === "function") {
      try { window.LAN_MP.broadcastCustom({ type: "v220_firework", color: fw.color, shape: fw.shape, x: px, y: py, z: pz }); } catch (e) {}
    }

    // Kích hoạt Buff Lễ Hội 60 giây (+20% tỷ lệ bắt, +15% quái Hiếm)
    festivalBuffSec = 60;
    updateFestivalHud();
    if (B().hienThongBaoNoi) B().hienThongBaoNoi("🎆 PHÁO HOA RỰC SÁNG BẦU TRỜI! Buff Lễ Hội 60s: +20% tỷ lệ bắt Pokémon & +15% quái Hiếm!");
    if (B().save) B().save("launch_firework_v220");
  }

  function updateFestivalHud() {
    let hud = document.getElementById("v220-festival-hud");
    if (!hud) {
      hud = document.createElement("div");
      hud.id = "v220-festival-hud";
      document.body.appendChild(hud);
    }
    if (festivalBuffSec <= 0) {
      hud.classList.remove("show");
      return;
    }
    hud.textContent = `🎆 Lễ Hội Pháo Hoa (${festivalBuffSec}s): +20% Bắt • +15% Hiếm`;
    hud.classList.add("show");
  }

  function update3DFrame(dt) {
    // Rotate Anomaly Rift portal
    if (riftPortal && riftPortal.mesh) {
      riftPortal.mesh.rotation.z += dt * 1.9;
      riftPortal.mesh.rotation.y += dt * 0.9;
    }

    // Update Three.js Firework Particles (60FPS lightweight)
    const scene = B().getScene ? B().getScene() : null;
    for (let i = activeBursts.length - 1; i >= 0; i--) {
      const b = activeBursts[i];
      b.life -= dt;
      if (b.life <= 0) {
        b.active = false;
        b.points.visible = false;
        b.reflRing.visible = false;
        activeBursts.splice(i, 1);
        continue;
      }
      const posAttr = b.points.geometry.attributes.position;
      const arr = posAttr.array;
      for (let p = 0; p < arr.length; p += 3) {
        arr[p] += b.vels[p] * dt;
        arr[p + 1] += b.vels[p + 1] * dt;
        arr[p + 2] += b.vels[p + 2] * dt;
        b.vels[p + 1] -= 4.2 * dt; // Trọng lực nhẹ rơi lấp lánh
      }
      posAttr.needsUpdate = true;
      const alpha = Math.max(0, b.life / b.maxLife);
      b.points.material.opacity = alpha;
      b.reflRing.material.opacity = alpha * 0.42;
      b.reflRing.scale.setScalar(1 + (1 - alpha) * 0.6);
    }
  }

  // --- WORKSHOP & MIRROR WORLD MODAL ---
  function ensureWorkshopModal() {
    if (document.getElementById("v220-workshop-modal")) return;
    const el = document.createElement("div");
    el.id = "v220-workshop-modal";
    el.className = "v220-backdrop";
    el.innerHTML = `<div class="v220-card" id="v220-workshop-body"></div>`;
    el.addEventListener("click", (e) => { if (e.target === el) closeWorkshopModal(); });
    document.body.appendChild(el);
  }

  function renderWorkshopModal() {
    ensureWorkshopModal();
    const body = document.getElementById("v220-workshop-body");
    const st = B().getState ? B().getState() : null;
    if (!body || !st) return;
    const ms = ensureMirrorState();
    const td = st.tuiDo || {};
    const berry = td.qua_mong_berry || 0;
    const shroom = td.nam_phat_sang || 0;
    const stones = td.da_khong_gian || 0;
    const gold = st.vang || 0;
    const canCraft = berry >= 1 && shroom >= 1 && gold >= 200;

    const invHtml = ms.fireworks.length === 0
      ? `<div style="font-size:11.5px;color:#94a3b8;">Kho pháo hoa đang trống — phối màu &amp; hình dáng bên trên để chế tạo! (Bấm phím <b>G</b> ngoài bản đồ để bắn ngay).</div>`
      : ms.fireworks.map((fw, idx) => {
          const cObj = FW_COLORS.find(c => c.id === fw.color) || FW_COLORS[0];
          const sObj = FW_SHAPES.find(s => s.id === fw.shape) || FW_SHAPES[0];
          return `
            <div class="v220-fw-row">
              <span>${cObj.label} • <strong>${sObj.label}</strong> (×${fw.qty || 1})</span>
              <button type="button" class="${ms.equippedIdx === idx ? "nut-vang" : "nut-phu"}" data-eq-fw="${idx}" style="padding:4px 10px;font-size:11px;">${ms.equippedIdx === idx ? "✅ Đang nạp (G)" : "Nạp bắn"}</button>
            </div>`;
        }).join("");

    body.innerHTML = `
      <h3 style="margin:0 0 8px;color:#fde047;font-size:16.5px;">🎆 Xưởng Pháo Hoa Nghệ Thuật &amp; 🌀 Thế Giới Gương</h3>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;font-size:11.5px;">
        <span style="padding:3px 9px;border-radius:999px;background:rgba(15,23,42,0.85);border:1px solid #475569;">🍓 Berry: <b>${berry}</b></span>
        <span style="padding:3px 9px;border-radius:999px;background:rgba(15,23,42,0.85);border:1px solid #475569;">🍄 Nấm: <b>${shroom}</b></span>
        <span style="padding:3px 9px;border-radius:999px;background:rgba(15,23,42,0.85);border:1px solid #a855f7;">🌌 Đá Không Gian: <b>${stones}</b></span>
        <span style="padding:3px 9px;border-radius:999px;background:rgba(15,23,42,0.85);border:1px solid #facc15;">🪙 ${gold.toLocaleString("vi-VN")}G</span>
      </div>

      <div style="font-size:12px;font-weight:800;color:#7dd3fc;">1. Chọn Màu Sắc Phát Sáng:</div>
      <div class="v220-opt-row">
        ${FW_COLORS.map(c => `<button type="button" class="v220-opt-btn ${craftColor === c.id ? "active" : ""}" data-fw-col="${c.id}">${c.label}</button>`).join("")}
      </div>
      <div style="font-size:12px;font-weight:800;color:#f472b6;">2. Chọn Hình Dáng Nổ Trên Trời:</div>
      <div class="v220-opt-row">
        ${FW_SHAPES.map(s => `<button type="button" class="v220-opt-btn ${craftShape === s.id ? "active" : ""}" data-fw-shp="${s.id}">${s.label}</button>`).join("")}
      </div>
      <button type="button" class="nut-chinh" id="v220-craft-fw" style="width:100%;padding:8px;font-size:12px;" ${!canCraft ? "disabled" : ""}>⚒️ Chế Tạo 2 Quả Pháo Hoa (1 🍓 Berry + 1 🍄 Nấm + 200🪙)</button>
      <div class="v220-fw-inv">${invHtml}</div>

      <div style="margin-top:12px;padding:10px;border-radius:12px;background:rgba(88,28,135,0.35);border:1px solid #c084fc;font-size:11.5px;">
        <div style="font-weight:900;color:#e9d5ff;margin-bottom:4px;">🌌 Đổi Đá Không Gian (Thế Giới Gương — Đã thăm: ${ms.mirrorVisits} lần):</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
          <button type="button" class="nut-vang" id="v220-use-stone-boost" style="flex:1;padding:6px;font-size:11px;" ${stones < 1 ? "disabled" : ""}>⚡ 1 🌌 Đá → +10 Công/Thủ/Tốc cho Quái Đầu Đội</button>
          <button type="button" class="nut-phu" id="v220-use-stone-crys" style="flex:1;padding:6px;font-size:11px;" ${stones < 2 ? "disabled" : ""}>💎 2 🌌 Đá → +1 Tinh Thể Tiến Hóa</button>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;gap:8px;margin-top:12px;">
        <button type="button" class="nut-chinh" id="v220-launch-now" style="padding:7px 14px;font-size:12px;">🎆 Bắn Pháo Hoa Ngay (G)</button>
        <button type="button" class="nut-phu-lon" id="v220-close-ws" style="padding:7px 18px;">Đóng</button>
      </div>
    `;

    body.querySelectorAll("[data-fw-col]").forEach(b => { b.onclick = () => { craftColor = b.getAttribute("data-fw-col"); renderWorkshopModal(); }; });
    body.querySelectorAll("[data-fw-shp]").forEach(b => { b.onclick = () => { craftShape = b.getAttribute("data-fw-shp"); renderWorkshopModal(); }; });
    body.querySelectorAll("[data-eq-fw]").forEach(b => { b.onclick = () => { ms.equippedIdx = Number(b.getAttribute("data-eq-fw")); renderWorkshopModal(); }; });

    document.getElementById("v220-craft-fw").onclick = () => {
      if (!canCraft) return;
      st.tuiDo.qua_mong_berry -= 1;
      st.tuiDo.nam_phat_sang -= 1;
      st.vang -= 200;
      const existing = ms.fireworks.find(f => f.color === craftColor && f.shape === craftShape);
      if (existing) existing.qty = (existing.qty || 1) + 2;
      else ms.fireworks.push({ color: craftColor, shape: craftShape, qty: 2 });
      if (B().phatAmThanh) B().phatAmThanh("len_cap");
      if (B().capNhatThanhTrangThaiBanDo) B().capNhatThanhTrangThaiBanDo();
      if (B().save) B().save("craft_firework_v220");
      renderWorkshopModal();
    };

    document.getElementById("v220-use-stone-boost").onclick = () => {
      if ((st.tuiDo.da_khong_gian || 0) < 1) return;
      const lead = (st.doiHinh || []).find(q => q && !q.isEgg);
      if (!lead) return;
      st.tuiDo.da_khong_gian -= 1;
      lead.tanCong = (lead.tanCong || 20) + 10;
      lead.phongThu = (lead.phongThu || 20) + 10;
      lead.tocDo = (lead.tocDo || 20) + 10;
      ms.spaceStonesUsed += 1;
      if (B().phatAmThanh) B().phatAmThanh("len_cap");
      if (B().hienThongBaoNoi) B().hienThongBaoNoi(`🌌 Đột phá không gian! ${lead.ten} nhận vĩnh viễn +10 Công / Thủ / Tốc!`);
      if (B().save) B().save("space_stone_boost");
      renderWorkshopModal();
    };

    document.getElementById("v220-use-stone-crys").onclick = () => {
      if ((st.tuiDo.da_khong_gian || 0) < 2) return;
      st.tuiDo.da_khong_gian -= 2;
      st.tuiDo.tinh_the_tien_hoa = (st.tuiDo.tinh_the_tien_hoa || 0) + 1;
      ms.spaceStonesUsed += 2;
      if (B().phatAmThanh) B().phatAmThanh("len_cap");
      if (B().hienThongBaoNoi) B().hienThongBaoNoi("💎 Đã đổi 2 Đá Không Gian lấy +1 Tinh Thể Tiến Hóa!");
      if (B().save) B().save("space_stone_crystal");
      renderWorkshopModal();
    };

    document.getElementById("v220-launch-now").onclick = () => { closeWorkshopModal(); launchEquippedFirework(); };
    document.getElementById("v220-close-ws").onclick = () => closeWorkshopModal();
  }

  function openWorkshopModal() {
    if (B().tamDungVongLap3D) B().tamDungVongLap3D();
    ensureWorkshopModal();
    renderWorkshopModal();
    document.getElementById("v220-workshop-modal").classList.add("show");
  }

  function closeWorkshopModal() {
    const m = document.getElementById("v220-workshop-modal");
    if (m) m.classList.remove("show");
    if (B().tiepTucVongLap3D) B().tiepTucVongLap3D();
  }

  // Keyboard shortcut 'G' for quick firework launch
  window.addEventListener("keydown", (e) => {
    if (e.key === "g" || e.key === "G") {
      if (typeof window.isUserTypingInInputV235 === "function" ? window.isUserTypingInInputV235(e) : (e.target && /INPUT|TEXTAREA|SELECT/i.test(e.target.tagName || ""))) return;
      launchEquippedFirework();
    }
  });

  // V2.3.2: Subscribe Thế Giới Gương & Buff Lễ Hội to Single Master Active Timer
  function tickMirrorAndFestivalV232() {
    if (document.hidden || document.visibilityState !== "visible") return;
    const st = B().getState ? B().getState() : null;
    if (!st || !st.doiHinh || st.doiHinh.length === 0) return;

    if (inMirrorWorld) {
      mirrorTimeLeftSec = Math.max(0, mirrorTimeLeftSec - 1);
      updateMirrorHud();
      if (mirrorTimeLeftSec <= 0) exitMirrorWorld(false);
    } else if (!riftPortal) {
      riftActiveTimerSec += 1;
      if (riftActiveTimerSec >= riftCooldownTarget) {
        spawnAnomalyRift();
      }
    }

    if (festivalBuffSec > 0) {
      festivalBuffSec = Math.max(0, festivalBuffSec - 1);
      updateFestivalHud();
    }
  }
  if (window.MASTER_ACTIVE_TIMER_V232) {
    window.MASTER_ACTIVE_TIMER_V232.subscribe("mirror_rift", tickMirrorAndFestivalV232);
  } else {
    setInterval(tickMirrorAndFestivalV232, 1000);
  }

  window.MIRROR_FIREWORKS_V220 = {
    ensureMirrorState,
    // Mirror World
    isInMirrorWorld: () => inMirrorWorld,
    getMirrorTimeLeft: () => mirrorTimeLeftSec,
    getGravityMult: () => (inMirrorWorld ? 0.70 : 1.0),
    getExpMult: () => (inMirrorWorld ? 2.0 : 1.0),
    invertTypeMultiplier,
    spawnAnomalyRift,
    syncRiftMesh,
    enterMirrorWorld,
    exitMirrorWorld,
    onMirrorBattleVictory,
    // Fireworks
    launchEquippedFirework,
    spawnFirework3D,
    openWorkshopModal,
    closeWorkshopModal,
    update3DFrame,
    getFestivalCatchBonus: () => (festivalBuffSec > 0 ? 0.20 : 0),
    getFestivalRareBonus: () => (festivalBuffSec > 0 ? 1.15 : 1.0)
  };
})();
