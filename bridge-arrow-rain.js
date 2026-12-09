/* ==========================================================================
   CẦU MƯA TÊN ENDGAME (MAP 6 -> MAP 7+ ARROW RAIN TRAP ENGINE v1.8.0)
   - Kích hoạt tự động trên cầu nối Màn 6 -> 7 và các cầu Màn 7+ (7->8, 8->9, 9->10)
   - Mũi tên 3D lao xuống từ hai bên & trên cao; né bằng lạng lách & Shift Boost
   - Giảm sát thương theo Giáp Xe & hồi khiên năng lượng cho xe Plasma / Aegis
   - Khi Car HP <= 0: nổ khói hỏng xe, dịch chuyển an toàn về Màn 6, bảo toàn 100% tài sản
   ========================================================================== */
(function () {
  "use strict";

  let active = false;
  let announcedThisBridge = false;
  let spawnTimer = 0;
  let flashTimer = 0;
  let handlingDestroy = false;
  let shakeOffset = 0;
  const arrows = []; // { mesh, vx, vy, vz, life, dmg, hit }

  function B() {
    return window.ARROW_RAIN_BRIDGE || {};
  }

  function ensureDom() {
    if (document.getElementById("bridge-arrow-rain-hud")) return;
    const div = document.createElement("div");
    div.innerHTML = `
      <div id="bar-hit-flash"></div>
      <div id="bridge-arrow-rain-hud" role="status" aria-live="polite">
        <div class="bar-warn-title">⚠️ CẢNH BÁO: KHU VỰC MƯA TÊN PHÒNG THỦ!</div>
        <div class="bar-warn-sub" id="bar-warn-sub">Lạng lách Trái/Phải &amp; giữ Shift tăng tốc để né mưa tên!</div>
        <div class="bar-hp-header">
          <span id="bar-car-name">🚗 Độ Bền Xe</span>
          <span id="bar-car-hp-text">100 / 100 HP</span>
        </div>
        <div class="bar-hp-track"><div class="bar-hp-fill" id="bar-car-hp-fill"></div></div>
        <div class="bar-armor-row">
          <span id="bar-car-armor-text">🛡️ Kháng tên: 0%</span>
          <span id="bar-car-regen-text"></span>
        </div>
      </div>
    `;
    document.body.appendChild(div);
  }

  // V2.3.1: Fixed Object Pool for Bridge Arrow Rain (zero runtime Mesh/Geometry allocation or dispose)
  const ARROW_POOL_SIZE = 44;
  let arrowPool = [];
  let arrowPoolScene = null;
  let sharedArrowGeo = null;

  function ensureArrowPool(canh) {
    if (typeof THREE === "undefined" || !canh) return;
    if (arrowPoolScene === canh && arrowPool.length === ARROW_POOL_SIZE) return;
    arrowPool = [];
    arrowPoolScene = canh;
    if (!sharedArrowGeo) {
      sharedArrowGeo = {
        shaftGeo: new THREE.CylinderGeometry(0.055, 0.055, 2.35, 6),
        headGeo: new THREE.ConeGeometry(0.16, 0.55, 6),
        fletchGeo: new THREE.BoxGeometry(0.28, 0.04, 0.45),
        shaftMat: new THREE.MeshBasicMaterial({ color: 0xfef08a }),
        headMat: new THREE.MeshBasicMaterial({ color: 0xef4444 }),
        fletchMat: new THREE.MeshBasicMaterial({ color: 0xf97316 })
      };
    }
    for (let i = 0; i < ARROW_POOL_SIZE; i++) {
      const g = new THREE.Group();
      const shaft = new THREE.Mesh(sharedArrowGeo.shaftGeo, sharedArrowGeo.shaftMat);
      shaft.rotation.x = Math.PI / 2;
      const head = new THREE.Mesh(sharedArrowGeo.headGeo, sharedArrowGeo.headMat);
      head.rotation.x = Math.PI / 2;
      head.position.z = 1.32;
      const fletch = new THREE.Mesh(sharedArrowGeo.fletchGeo, sharedArrowGeo.fletchMat);
      fletch.position.z = -1.02;
      g.add(shaft, head, fletch);
      g.visible = false;
      g.userData = { noZoneCull: true };
      canh.add(g);
      arrowPool.push({ mesh: g, active: false, vx: 0, vy: 0, vz: 0, life: 0, dmg: 0, hit: false });
    }
  }

  function acquirePooledArrow(canh) {
    ensureArrowPool(canh);
    for (let i = 0; i < arrowPool.length; i++) {
      if (!arrowPool[i].active) {
        arrowPool[i].active = true;
        arrowPool[i].mesh.visible = true;
        return arrowPool[i];
      }
    }
    return null;
  }

  function releasePooledArrow(a) {
    if (!a) return;
    a.active = false;
    if (a.mesh) a.mesh.visible = false;
  }

  function clearAllArrows() {
    while (arrows.length > 0) {
      releasePooledArrow(arrows.pop());
    }
    for (let i = 0; i < arrowPool.length; i++) {
      releasePooledArrow(arrowPool[i]);
    }
    const hud = document.getElementById("bridge-arrow-rain-hud");
    if (hud) hud.classList.remove("active");
    const fl = document.getElementById("bar-hit-flash");
    if (fl) fl.classList.remove("hit");
    active = false;
    announcedThisBridge = false;
    spawnTimer = 0;
    shakeOffset = 0;
  }

  function triggerHitFlash() {
    const fl = document.getElementById("bar-hit-flash");
    if (fl) fl.classList.add("hit");
    flashTimer = 0.22;
    shakeOffset = 0.42;
  }

  function updateHud(carData, carState, soNow, soDich) {
    ensureDom();
    const hud = document.getElementById("bridge-arrow-rain-hud");
    if (!hud) return;
    hud.classList.add("active");

    const maxHp = Math.max(1, (typeof window.EXPANSION_V190 !== 'undefined' && carData.id) ? window.EXPANSION_V190.getEffectiveMaxHp(carData.id) : (carData.doBenToiDa || 100));
    const curHp = Math.max(0, Math.round(carState.doBen || 0));
    const pct = Math.max(0, Math.min(100, Math.round((curHp / maxHp) * 100)));

    const subEl = document.getElementById("bar-warn-sub");
    const nameEl = document.getElementById("bar-car-name");
    const hpTxt = document.getElementById("bar-car-hp-text");
    const hpFill = document.getElementById("bar-car-hp-fill");
    const armorTxt = document.getElementById("bar-car-armor-text");
    const regenTxt = document.getElementById("bar-car-regen-text");

    if (subEl) subEl.textContent = `Cầu Màn ${soNow} → Màn ${soDich} • Lạng lách & giữ Shift tăng tốc né tên!`;
    if (nameEl) nameEl.textContent = `${carData.emoji || "🚗"} ${carData.ten}`;
    if (hpTxt) hpTxt.textContent = `${curHp} / ${maxHp} HP (${pct}%)`;
    if (hpFill) {
      hpFill.style.width = `${pct}%`;
      hpFill.style.backgroundColor = pct > 55 ? "#22d3ee" : (pct >= 25 ? "#f59e0b" : "#ef4444");
    }
    const drPct = Math.round(((typeof window.EXPANSION_V190 !== 'undefined' && carData.id) ? window.EXPANSION_V190.getEffectiveArmorPct(carData.id) : (carData.giamSatThuongTen || 0)) * 100);
    if (armorTxt) armorTxt.textContent = `🛡️ Kháng tên: -${drPct}% • ⚡ Boost ×${carData.heSoBoost || 1.3}`;
    if (regenTxt) {
      regenTxt.textContent = (carData.hoiKhienMoiGiay || 0) > 0
        ? `💠 Khiên hồi +${carData.hoiKhienMoiGiay} HP/s`
        : "";
    }
  }

  function spawnVolley(px, py, pz, laBac, tier) {
    const canh = B().getScene ? B().getScene() : null;
    if (!canh) return;

    // Càng lên màn cao số mũi tên mỗi đợt & tốc độ bay càng tăng
    const count = Math.min(4, 1 + Math.floor((tier + 1) / 2) + (Math.random() < 0.45 ? 1 : 0));
    const forwardDir = laBac ? -1 : 1;
    const speed = 28 + tier * 5.2;
    const rawDmg = 24 + tier * 10; // Màn 6->7 (tier 1): 34 raw dmg; Màn 9->10 (tier 4): 64 raw dmg

    for (let i = 0; i < count; i++) {
      if (arrows.length >= 42) break;
      const slot = acquirePooledArrow(canh);
      if (!slot) break;
      const mesh = slot.mesh;

      const fromLeft = Math.random() < 0.5;
      // Điểm đích rải trên mặt cầu quanh làn xe (có độ lệch để người chơi lạng lách né được)
      const targetX = Math.max(-5.2, Math.min(5.2, px + (Math.random() - 0.5) * 8.4));
      const targetZ = pz + forwardDir * (5.5 + Math.random() * 14.0);
      const targetY = py + 0.55;

      const startX = (fromLeft ? -1 : 1) * (10.5 + Math.random() * 6.5);
      const startY = py + 13.5 + Math.random() * 7.5;
      const startZ = targetZ + forwardDir * (4.0 + Math.random() * 5.0);

      const dx = targetX - startX;
      const dy = targetY - startY;
      const dz = targetZ - startZ;
      const dist = Math.max(0.01, Math.hypot(dx, dy, dz));
      const vx = (dx / dist) * speed;
      const vy = (dy / dist) * speed;
      const vz = (dz / dist) * speed;

      mesh.position.set(startX, startY, startZ);
      mesh.lookAt(targetX, targetY, targetZ);
      slot.vx = vx; slot.vy = vy; slot.vz = vz;
      slot.life = 2.2; slot.dmg = rawDmg; slot.hit = false;

      arrows.push(slot);
    }
  }

  async function handleCarDestroyed(carData, carState) {
    if (handlingDestroy) return;
    handlingDestroy = true;

    const st = B().getState ? B().getState() : null;
    if (!st) { handlingDestroy = false; return; }

    // Hiệu ứng nổ khói hỏng động cơ tại vị trí xe
    const px = st.viTri3D.x, pz = st.viTri3D.z;
    const py = B().layDoCaoDiaHinh ? B().layDoCaoDiaHinh(px, pz) : 0;
    if (typeof B().banHatXe3DV99 === "function") {
      for (let i = 0; i < 24; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 2.0 + Math.random() * 5.5;
        B().banHatXe3DV99(px, py + 0.9, pz, {
          color: i % 2 === 0 ? 0xf97316 : 0x334155,
          vx: Math.cos(ang) * spd,
          vy: 2.2 + Math.random() * 4.2,
          vz: Math.sin(ang) * spd,
          scale0: 0.75,
          scale1: 1.55,
          life: 0.85,
          gravity: 1.2
        });
      }
    }

    // Duy nhất chỉ trạng thái xe bị hỏng (doBen = 0), bảo toàn 100% Pokémon, Vàng, BP, Tinh Thể, Túi đồ!
    carState.doBen = 0;
    st.xeHoi.dangLaiXe = false;
    st.xeHoi.viTriDau = null;

    clearAllArrows();
    if (typeof B().stopBridgeAmbience === "function") B().stopBridgeAmbience();
    if (typeof B().stopCarEngine === "function") B().stopCarEngine();
    if (typeof B().capNhatHudTienDoCauBien === "function") B().capNhatHudTienDoCauBien(null);
    if (typeof B().capNhatMoHinhXeDangLai3D === "function") B().capNhatMoHinhXeDangLai3D();
    if (typeof B().capNhatUiXeHoi === "function") B().capNhatUiXeHoi();
    if (typeof B().phatAmThanh === "function") B().phatAmThanh("thua");

    if (typeof B().hienThongBaoNoi === "function") {
      const salvage = (typeof window.EXPANSION_V190 !== "undefined") ? window.EXPANSION_V190.awardCraftingDrop("car_wreck") : null;
      const salvageTxt = salvage && salvage.scrap ? ` (Nhặt được +${salvage.scrap} 🔩 Mảnh Thép Vụn từ xác xe!)` : "";
      B().hienThongBaoNoi("💥 Xe đã bị bắn hỏng! Bạn được đưa quay lại Màn 6 để sửa chữa hoặc nâng cấp xe xịn hơn." + salvageTxt, "canh_bao");
    }

    // Dịch chuyển an toàn về Màn 6 (Đảo Thiên Đường — dinh_may)
    const map6 = B().DU_LIEU_BAN_DO && B().DU_LIEU_BAN_DO.dinh_may;
    const safePos = (map6 && map6.diemHoiSuc) ? { ...map6.diemHoiSuc } : { x: 10, z: 22, goc: Math.PI };
    if (typeof B().save === "function") B().save("xe_hong_cau_ten");

    setTimeout(async () => {
      try {
        if (typeof B().chuyenSangBanDo3D === "function" && map6) {
          await B().chuyenSangBanDo3D("dinh_may", safePos);
        }
      } catch (e) {}
      handlingDestroy = false;
    }, 650);
  }

  function update(dt, infoCau) {
    if (flashTimer > 0) {
      flashTimer -= dt;
      if (flashTimer <= 0) {
        const fl = document.getElementById("bar-hit-flash");
        if (fl) fl.classList.remove("hit");
      }
    }
    if (shakeOffset > 0) {
      shakeOffset = Math.max(0, shakeOffset - dt * 1.9);
    }

    const st = B().getState ? B().getState() : null;
    if (!st || !infoCau || !infoCau.cau || handlingDestroy) {
      if (active || arrows.length > 0) clearAllArrows();
      return;
    }

    const bdNow = B().layBanDoHienTai ? B().layBanDoHienTai() : null;
    const dichId = infoCau.cau.denBanDo || infoCau.cau.dich;
    const bdDich = (B().DU_LIEU_BAN_DO && dichId) ? B().DU_LIEU_BAN_DO[dichId] : null;
    const soNow = (bdNow && bdNow.soThuTu) || 1;
    const soDich = (bdDich && bdDich.soThuTu) || (soNow + (infoCau.laBac ? 1 : -1));
    const maxMap = Math.max(soNow, soDich);

    // Từ Màn 1 đến Màn 6 cầu hoàn toàn bình thường; kích hoạt Mưa Tên từ cầu Màn 6 -> 7 và các cầu Màn 7+
    const xh = st.xeHoi;
    const dangLai = Boolean(xh && xh.dangLaiXe && xh.activeCarId && xh.soHuu && xh.soHuu[xh.activeCarId]);
    if (maxMap < 7 || !dangLai) {
      if (active || arrows.length > 0) clearAllArrows();
      return;
    }

    const carData = B().DU_LIEU_XE_HOI && B().DU_LIEU_XE_HOI[xh.activeCarId];
    const carState = xh.soHuu[xh.activeCarId];
    if (!carData || !carState) return;

    active = true;
    const tier = Math.max(1, maxMap - 6); // 1 = Map 6->7, 2 = 7->8, 3 = 8->9, 4 = 9->10

    if (!announcedThisBridge) {
      announcedThisBridge = true;
      if (typeof B().phatAmThanh === "function") B().phatAmThanh("bat_that_bai");
      if (typeof B().hienThongBaoNoi === "function") {
        B().hienThongBaoNoi(`⚠️ CẢNH BÁO: KHU VỰC MƯA TÊN PHÒNG THỦ! (Cầu Màn ${soNow} → Màn ${soDich})`, "canh_bao");
      }
    }

    // Khiên năng lượng tự hồi nhẹ (Siêu Xe Plasma Cấp 8 & Thần Xa Aegis Cấp 10)
      const effMaxHpV190 = (typeof window.EXPANSION_V190 !== 'undefined' && carData.id) ? window.EXPANSION_V190.getEffectiveMaxHp(carData.id) : carData.doBenToiDa;
      if ((carData.hoiKhienMoiGiay || 0) > 0 && carState.doBen > 0 && carState.doBen < effMaxHpV190) {
        carState.doBen = Math.min(effMaxHpV190, carState.doBen + carData.hoiKhienMoiGiay * dt);
    }

    const px = st.viTri3D.x;
    const pz = st.viTri3D.z;
    const py = B().layDoCaoDiaHinh ? B().layDoCaoDiaHinh(px, pz) : 0;

    // Nhịp bắn mũi tên dày dần theo cấp màn
    const interval = Math.max(0.13, 0.28 - tier * 0.036);
    spawnTimer += dt;
    if (spawnTimer >= interval) {
      spawnTimer = 0;
      spawnVolley(px, py, pz, Boolean(infoCau.laBac), tier);
    }

    const canh = B().getScene ? B().getScene() : null;
    for (let i = arrows.length - 1; i >= 0; i--) {
      const a = arrows[i];
      a.life -= dt;
      a.mesh.position.x += a.vx * dt;
      a.mesh.position.y += a.vy * dt;
      a.mesh.position.z += a.vz * dt;

      // Kiểm tra va chạm trúng xe (Hitbox thân xe 4 chỗ)
      if (!a.hit && a.mesh.position.y <= py + 2.35 && a.mesh.position.y >= py - 0.5) {
        if (Math.abs(a.mesh.position.x - px) < 1.85 && Math.abs(a.mesh.position.z - pz) < 2.65) {
          a.hit = true;
          const dr = Math.min(0.80, Math.max(0, (typeof window.EXPANSION_V190 !== 'undefined' && carData.id) ? window.EXPANSION_V190.getEffectiveArmorPct(carData.id) : (carData.giamSatThuongTen || 0)));
          const actualDmg = Math.max(4, Math.round(a.dmg * (1 - dr)));
          carState.doBen = Math.max(0, (carState.doBen || 0) - actualDmg);

          triggerHitFlash();
          if (typeof B().phatAmThanh === "function") B().phatAmThanh("danh_trung");
          if (typeof B().banHatXe3DV99 === "function") {
            for (let k = 0; k < 6; k++) {
              B().banHatXe3DV99(a.mesh.position.x, a.mesh.position.y + 0.3, a.mesh.position.z, {
                color: k % 2 === 0 ? 0xfacc15 : 0xef4444,
                vx: (Math.random() - 0.5) * 6,
                vy: 1.5 + Math.random() * 3,
                vz: (Math.random() - 0.5) * 6,
                scale0: 0.4,
                scale1: 0.1,
                life: 0.35,
                gravity: 4.5
              });
            }
          }
          if (typeof B().capNhatUiXeHoi === "function") B().capNhatUiXeHoi();
          if (carState.doBen <= 0) {
            updateHud(carData, carState, soNow, soDich);
            handleCarDestroyed(carData, carState);
            return;
          }
        }
      }

      if (a.hit || a.life <= 0 || a.mesh.position.y < py - 2.0) {
        releasePooledArrow(a);
        arrows.splice(i, 1);
      }
    }

    updateHud(carData, carState, soNow, soDich);
  }

  function getCameraShakeOffset() {
    if (shakeOffset <= 0.001) return { x: 0, y: 0 };
    return {
      x: (Math.random() - 0.5) * shakeOffset,
      y: (Math.random() - 0.5) * shakeOffset
    };
  }

  window.BRIDGE_ARROW_RAIN = {
    update,
    clearAllArrows,
    isActive: () => active,
    getCameraShakeOffset
  };
})();
