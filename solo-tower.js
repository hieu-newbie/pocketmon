/* ==========================================================================
   THÁP CHẾ ĐỘ SOLO (SOLO CHALLENGE TOWER — ZZZ ENDGAME ENGINE v1.7.0)
   - Xoay vòng Chủ đề Tuần tự động theo ISO Week (getWeekNumber)
   - Đội hình 3 Pokémon từ Đội hình / Kho PC + gắn nhanh Held Item
   - Survival Carryover (giữ nguyên HP/PP, không tự hồi giữa tầng)
   - Thẻ cường hóa Resonia chọn 1/3 sau mỗi tầng
   - Độ khó tăng tiến (Tầng 15+ chuẩn Map 7+ Cực Khó, Boss Tinh Anh mỗi 5 tầng)
   ========================================================================== */
(function () {
  "use strict";

  const TOWER_POS_DONG_CO = { x: 15.5, z: -20.5 };
  const TOWER_WARP_POS = { x: 15.5, z: -16.2, goc: Math.PI };

  // ---------- 1. TÍNH TUẦN THỰC TẾ (ISO WEEK) & XOAY VÒNG CHỦ ĐỀ TUẦN ----------
  function getWeekNumber(dateInput) {
    const d = dateInput ? new Date(dateInput) : new Date();
    const utc = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const dayNum = utc.getUTCDay() || 7;
    utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
    const year = utc.getUTCFullYear();
    const weekStr = String(weekNo).padStart(2, "0");
    return {
      year,
      week: weekNo,
      weekId: `${year}-W${weekStr}`
    };
  }

  function getWeeklyResetCountdownText() {
    const now = new Date();
    const day = now.getDay(); // 0=CN, 1=T2..6=T7
    const daysUntilNextMon = day === 0 ? 1 : (8 - day);
    const nextMon = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysUntilNextMon, 0, 0, 0, 0);
    const diffMs = Math.max(0, nextMon.getTime() - now.getTime());
    const d = Math.floor(diffMs / 86400000);
    const h = Math.floor((diffMs % 86400000) / 3600000);
    return `Làm mới sau ${d} ngày ${h} giờ`;
  }

  const WEEKLY_THEMES = [
    {
      id: "bao_lua",
      icon: "🔥",
      ten: "Tuần Bão Lửa",
      moTa: "Chiêu thức hệ Lửa gây +35% sát thương cho cả hai phe. Quái hệ Cỏ chịu áp lực cực lớn!",
      goiY: "Ưu tiên Pokémon hệ Lửa làm chủ lực kết hợp Ngọc Hỏa Diễm & 1 con hệ Nước để chống phản đòn.",
      preferredTypes: ["lua", "nuoc", "dat"],
      recommendedItems: ["ngoc_lua", "muscle_band", "leftovers"],
      modifiers: { typeBoost: { lua: 1.35 } }
    },
    {
      id: "ap_luc_toc_do",
      icon: "⚡",
      ten: "Tuần Áp Lực Siêu Tốc",
      moTa: "Quái địch nhận +25% Tốc độ & +10% Tỷ lệ Chí mạng. Chiêu hệ Điện của người chơi được +25% sát thương!",
      goiY: "Mang Pokémon Tốc Biến hệ Điện (Ngọc Lôi Điện) kèm 1 Đỡ Đòn cầm Dây Đai Sinh Tồn / Trái Thừa.",
      preferredTypes: ["dien", "dat", "nuoc"],
      recommendedItems: ["ngoc_dien", "focus_sash", "leftovers"],
      modifiers: { enemySpeedMult: 1.25, enemyCritBonus: 0.10, playerTypeBoost: { dien: 1.25 } }
    },
    {
      id: "thu_thach_tinh_anh",
      icon: "🛡️",
      ten: "Tuần Thử Thách Tinh Anh",
      moTa: "Quái địch tự hồi 5% HP tối đa vào cuối mỗi lượt! Chiêu hệ Đất & Cỏ của bạn tăng +25% sát thương.",
      goiY: "Cần sát thương dồn mạnh để vượt tốc độ hồi máu của địch — ưu tiên hệ Đất/Cỏ + Muscle Band.",
      preferredTypes: ["dat", "co", "lua"],
      recommendedItems: ["muscle_band", "ngoc_co", "leftovers"],
      modifiers: { enemyEndTurnHealPct: 0.05, playerTypeBoost: { dat: 1.25, co: 1.25 } }
    },
    {
      id: "dai_hong_thuy",
      icon: "🌊",
      ten: "Tuần Đại Hồng Thủy",
      moTa: "Chiêu thức hệ Nước tăng +35% sát thương. Đòn đánh của người chơi tích thêm +8 Thanh Nộ mỗi lượt!",
      goiY: "Xây đội hình xoay quanh chủ lực hệ Nước cầm Ngọc Thủy Triều kết hợp Pokémon hệ Cỏ/Điện khắc chế ngược.",
      preferredTypes: ["nuoc", "dien", "co"],
      recommendedItems: ["ngoc_nuoc", "muscle_band", "leftovers"],
      modifiers: { typeBoost: { nuoc: 1.35 }, playerRageBonus: 8 }
    },
    {
      id: "rung_gai_sinh_ton",
      icon: "🌿",
      ten: "Tuần Rừng Gai Sinh Tồn",
      moTa: "Chiêu hệ Cỏ tăng +35% sát thương; mỗi khi đổi Pokémon ra sân, Pokémon vào sân tự hồi 8% HP tối đa!",
      goiY: "Tận dụng cơ chế Đổi sân (Switch) liên tục để hồi máu miễn phí + chủ lực hệ Cỏ cầm Ngọc Thảo Mộc.",
      preferredTypes: ["co", "lua", "dat"],
      recommendedItems: ["ngoc_co", "leftovers", "focus_sash"],
      modifiers: { typeBoost: { co: 1.35 }, switchInHealPct: 0.08 }
    },
    {
      id: "cuong_no_chi_mang",
      icon: "💥",
      ten: "Tuần Cuồng Nộ Chí Mạng",
      moTa: "Tỷ lệ Chí mạng tăng +15% và Sát thương Chí mạng +20% cho cả hai phe — giao tranh sinh tử chớp nhoáng!",
      goiY: "Ưu tiên Pokémon Tốc độ cao & Dây Đai Sinh Tồn (Focus Sash) để tránh bị sốc sát thương Chí mạng.",
      preferredTypes: ["dien", "lua", "thuong"],
      recommendedItems: ["focus_sash", "muscle_band", "leftovers"],
      modifiers: { globalCritBonus: 0.15, critDamageBonus: 0.20 }
    }
  ];

  const WEEKLY_MILESTONES = [
    { floor: 5,  gold: 1500,  bp: 80,   crystals: 1 },
    { floor: 10, gold: 3000,  bp: 150,  crystals: 2 },
    { floor: 15, gold: 5000,  bp: 240,  crystals: 3 },
    { floor: 20, gold: 8000,  bp: 350,  crystals: 4 },
    { floor: 30, gold: 12000, bp: 500,  crystals: 6 },
    { floor: 50, gold: 25000, bp: 1000, crystals: 10 }
  ];

  const ZZZ_BADGES = [
    { floor: 10, icon: "🥉", name: "Chiến Binh Mô Phỏng", req: "Vượt Tầng 10" },
    { floor: 25, icon: "🥈", name: "Thợ Săn Tinh Anh",    req: "Vượt Tầng 25" },
    { floor: 50, icon: "👑", name: "Huyền Thoại Tháp Solo", req: "Vượt Tầng 50" }
  ];

  // ---------- 2. DANH SÁCH THẺ CƯỜNG HÓA RESONIA (CHỌN 1/3 SAU MỖI TẦNG) ----------
  const RESONIA_POOL = [
    {
      id: "res_heal_25",
      icon: "💚",
      tag: "Hồi Phục",
      ten: "Hồi Phục Chiến Thuật",
      moTa: "Hồi ngay 25% HP tối đa cho cả 3 Pokémon còn sống trong đội hình.",
      apply: (run) => {
        run.squad.forEach(q => {
          if (q && q.hpHienTai > 0) {
            const h = Math.max(1, Math.round(q.hpToiDa * 0.25));
            q.hpHienTai = Math.min(q.hpToiDa, q.hpHienTai + h);
          }
        });
      }
    },
    {
      id: "res_lifesteal_12",
      icon: "🩸",
      tag: "Hút Máu",
      ten: "Huyết Ấn Cộng Hưởng",
      moTa: "Cả 3 Pokémon hút 12% sát thương gây ra thành HP trong suốt phiên leo (tối đa 36%).",
      apply: (run) => {
        run.buffs.lifestealPct = Math.min(0.36, (run.buffs.lifestealPct || 0) + 0.12);
      }
    },
    {
      id: "res_switch_assist",
      icon: "⚡",
      tag: "Đổi Sân ZZZ",
      ten: "Xung Kích Đổi Sân",
      moTa: "Mỗi khi đổi Pokémon ra sân, nhận +25% Tốc độ & +25% Tỷ lệ Chí mạng trong 2 lượt!",
      apply: (run) => {
        run.buffs.switchAssistStacks = Math.min(3, (run.buffs.switchAssistStacks || 0) + 1);
      }
    },
    {
      id: "res_pp_3",
      icon: "🔋",
      tag: "Năng Lượng",
      ten: "Nạp Năng Lượng Toàn Đội",
      moTa: "Hồi phục +3 PP cho toàn bộ chiêu thức của cả 3 Pokémon ngay lập tức.",
      apply: (run, bridge) => {
        const chieuDb = bridge.DU_LIEU_CHIEU || {};
        run.squad.forEach(q => {
          if (!q || !q.pp || !Array.isArray(q.chieu)) return;
          q.chieu.forEach(cid => {
            const maxPp = (chieuDb[cid] && chieuDb[cid].ppToiDa) || 15;
            q.pp[cid] = Math.min(maxPp, (q.pp[cid] || 0) + 3);
          });
        });
      }
    },
    {
      id: "res_dmg_reduce_20",
      icon: "🛡️",
      tag: "Phòng Thủ",
      ten: "Khiên Phản Lực Aegis",
      moTa: "Giảm 20% sát thương nhận vào cho cả 3 Pokémon (cộng dồn tối đa 45%).",
      apply: (run) => {
        run.buffs.dmgReducePct = Math.min(0.45, (run.buffs.dmgReducePct || 0) + 0.20);
      }
    },
    {
      id: "res_atk_15",
      icon: "🔥",
      tag: "Tấn Công",
      ten: "Bùng Nổ Sát Thương",
      moTa: "Tăng +15% sát thương đầu ra cho toàn bộ chiêu thức của cả 3 Pokémon.",
      apply: (run) => {
        run.buffs.dmgBoostPct = Math.min(0.75, (run.buffs.dmgBoostPct || 0) + 0.15);
      }
    },
    {
      id: "res_revive_50",
      icon: "✨",
      tag: "Cứu Nguy",
      ten: "Tia Sáng Hồi Sinh",
      moTa: "Hồi sinh 1 Pokémon đã gục với 50% HP (nếu cả 3 còn sống: hồi 35% HP cho con thấp máu nhất).",
      apply: (run) => {
        const dead = run.squad.find(q => q && q.hpHienTai <= 0);
        if (dead) {
          dead.hpHienTai = Math.max(1, Math.round(dead.hpToiDa * 0.50));
          dead.trangThai = null;
        } else {
          const alive = run.squad.filter(q => q && q.hpHienTai > 0).sort((a, b) => (a.hpHienTai / a.hpToiDa) - (b.hpHienTai / b.hpToiDa));
          if (alive[0]) {
            alive[0].hpHienTai = Math.min(alive[0].hpToiDa, alive[0].hpHienTai + Math.max(1, Math.round(alive[0].hpToiDa * 0.35)));
          }
        }
      }
    },
    {
      id: "res_crit_15",
      icon: "💥",
      tag: "Chí Mạng",
      ten: "Ma Trận Chí Mạng",
      moTa: "Tăng +15% Tỷ lệ Chí mạng và +15% Sát thương Chí mạng cho cả 3 Pokémon.",
      apply: (run) => {
        run.buffs.critBonus = Math.min(0.45, (run.buffs.critBonus || 0) + 0.15);
        run.buffs.critDmgBonus = Math.min(0.45, (run.buffs.critDmgBonus || 0) + 0.15);
      }
    },
    {
      id: "res_speed_18",
      icon: "💨",
      tag: "Tốc Độ",
      ten: "Tăng Tốc Lượng Tử",
      moTa: "Tăng +18% Tốc độ chiến đấu cho cả 3 Pokémon để luôn giành quyền ra đòn trước.",
      apply: (run) => {
        run.buffs.speedBoostPct = Math.min(0.54, (run.buffs.speedBoostPct || 0) + 0.18);
      }
    },
    {
      id: "res_regen_5",
      icon: "🌟",
      tag: "Sinh Tồn",
      ten: "Hào Quang Tái Tạo",
      moTa: "Giải sạch trạng thái bất lợi cho cả 3 Pokémon & hồi 5% HP vào cuối mỗi lượt đánh.",
      apply: (run) => {
        run.squad.forEach(q => {
          if (q) { q.trangThai = null; q.soLuotChoang = 0; q.soLuotNgu = 0; }
        });
        run.buffs.endTurnRegenPct = Math.min(0.15, (run.buffs.endTurnRegenPct || 0) + 0.05);
      }
    }
  ];

  // ---------- 3. TRẠNG THÁI PHIÊN LEO THÁP & ĐỘI HÌNH CHỌN ----------
  let selectedRefs = []; // Mảng tối đa 3 object { source: "party"|"pc", index: number }
  let activeTab = "lobby"; // "lobby" | "squad" | "milestones"
  let activeRun = null; // null khi không leo tháp; object khi đang leo

  function B() {
    return window.SOLO_TOWER_BRIDGE || {};
  }

  function getState() {
    const b = B();
    return typeof b.getState === "function" ? b.getState() : null;
  }

  function getWeeklyInfo() {
    const wk = getWeekNumber();
    const idx = Math.abs((wk.year * 53 + wk.week) % WEEKLY_THEMES.length);
    return {
      ...wk,
      theme: WEEKLY_THEMES[idx],
      countdown: getWeeklyResetCountdownText()
    };
  }

  function ensureWeeklySync(saveIfChanged) {
    const st = getState();
    if (!st) return getWeeklyInfo();
    const info = getWeeklyInfo();
    let changed = false;
    if (typeof st.soloTowerBestFloor !== "number" || isNaN(st.soloTowerBestFloor)) {
      st.soloTowerBestFloor = 0; changed = true;
    }
    if (typeof st.soloTowerWeeklyFloor !== "number" || isNaN(st.soloTowerWeeklyFloor)) {
      st.soloTowerWeeklyFloor = 0; changed = true;
    }
    if (!Array.isArray(st.claimedWeeklyMilestones)) {
      st.claimedWeeklyMilestones = []; changed = true;
    }
    if (st.soloTowerWeekId !== info.weekId) {
      st.soloTowerWeekId = info.weekId;
      st.soloTowerWeeklyFloor = 0;
      st.claimedWeeklyMilestones = [];
      changed = true;
    }
    if (changed && saveIfChanged && typeof B().save === "function") {
      B().save("solo_tower_week_sync");
    }
    updateHudBadge();
    return info;
  }

  function hasClaimableMilestones() {
    const st = getState();
    if (!st) return false;
    const wkFloor = st.soloTowerWeeklyFloor || 0;
    const claimed = Array.isArray(st.claimedWeeklyMilestones) ? st.claimedWeeklyMilestones : [];
    return WEEKLY_MILESTONES.some(m => wkFloor >= m.floor && !claimed.includes(m.floor));
  }

  function updateHudBadge() {
    const btn = document.getElementById("nut-thap-solo-hud");
    if (btn) btn.classList.toggle("has-claimable", hasClaimableMilestones());
  }

  function getRosterList() {
    const st = getState();
    if (!st) return [];
    const list = [];
    (st.doiHinh || []).forEach((q, idx) => {
      if (q && !q.isEgg) list.push({ source: "party", index: idx, mon: q });
    });
    (st.pcStorage || []).forEach((q, idx) => {
      if (q && !q.isEgg) list.push({ source: "pc", index: idx, mon: q });
    });
    return list;
  }

  function resolveRef(ref) {
    const st = getState();
    if (!st || !ref) return null;
    const arr = ref.source === "party" ? (st.doiHinh || []) : (st.pcStorage || []);
    const mon = arr[ref.index];
    return (mon && !mon.isEgg) ? mon : null;
  }

  function ensureDefaultSelection() {
    // Lọc các ref còn hợp lệ
    selectedRefs = selectedRefs.filter(r => Boolean(resolveRef(r)));
    // Loại bỏ trùng lặp
    const seen = new Set();
    selectedRefs = selectedRefs.filter(r => {
      const k = `${r.source}:${r.index}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (selectedRefs.length === 0) {
      const roster = getRosterList();
      selectedRefs = roster.slice(0, 3).map(it => ({ source: it.source, index: it.index }));
    }
  }

  function cloneMonForTower(q) {
    const copy = JSON.parse(JSON.stringify(q));
    // Khởi đầu phiên leo ở Tầng 1 với trạng thái sung sức 100% HP & PP, sau đó giữ nguyên giữa các tầng!
    copy.hpHienTai = copy.hpToiDa;
    copy.trangThai = null;
    copy.soLuotChoang = 0;
    copy.soLuotNgu = 0;
    copy.bacTc = 0;
    copy.bacPt = 0;
    copy.no = 0;
    copy.daDungFocusSash = false;
    copy._soloSwitchBoostTurns = 0;
    const chieuDb = B().DU_LIEU_CHIEU || {};
    copy.pp = {};
    (copy.chieu || []).forEach(cid => {
      copy.pp[cid] = (chieuDb[cid] && chieuDb[cid].ppToiDa) || 15;
    });
    return copy;
  }

  // ---------- 4. DOM INJECTION (LOBBY, PICKER, HELD ITEM, RESONIA, SUMMARY, BATTLE HUD) ----------
  function ensureDom() {
    if (document.getElementById("solo-tower-lobby-modal")) return;

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div id="solo-tower-battle-hud">
        <span class="st-bhud-floor" id="st-bhud-floor">🗼 Tầng 1</span>
        <span id="st-bhud-theme">• Chủ đề Tuần</span>
        <span class="st-bhud-buffs" id="st-bhud-buffs"></span>
      </div>

      <div id="solo-tower-lobby-modal" class="st-overlay st-hidden" role="dialog" aria-modal="true">
        <div class="st-panel">
          <div class="st-header">
            <div class="st-title-wrap">
              <h2 class="st-title">🗼 THÁP CHẾ ĐỘ SOLO</h2>
              <div class="st-subtitle">SOLO CHALLENGE TOWER • ĐỘI HÌNH 3 POKÉMON (ZZZ ENDGAME)</div>
            </div>
            <button type="button" class="st-close-btn" id="st-lobby-close" aria-label="Đóng">✕</button>
          </div>
          <div class="st-tabs">
            <button type="button" class="st-tab-btn active" data-st-tab="lobby">🗼 Sảnh &amp; Tuần Này</button>
            <button type="button" class="st-tab-btn" data-st-tab="squad">⚡ Đội Hình 3 Pokémon</button>
            <button type="button" class="st-tab-btn" data-st-tab="milestones">🎁 Mốc Thưởng Tuần</button>
          </div>
          <div class="st-body" id="st-lobby-body"></div>
          <div class="st-footer-cta">
            <button type="button" class="st-ai-hint-btn" id="st-ask-ai-btn">🤖 Hỏi AI Đội Hình Tuần Này</button>
            <button type="button" class="st-launch-btn" id="st-start-run-btn">⚔️ BẮT ĐẦU LEO THÁP (TẦNG 1)</button>
          </div>
        </div>
      </div>

      <div id="solo-tower-picker-modal" class="st-overlay st-hidden" role="dialog" aria-modal="true">
        <div class="st-panel" style="width:min(680px,100%);">
          <div class="st-header">
            <div class="st-title-wrap">
              <h2 class="st-title" id="st-picker-title">⚡ Chọn Pokémon cho Vị Trí</h2>
              <div class="st-subtitle">Chọn từ Đội hình chính hoặc Kho PC</div>
            </div>
            <button type="button" class="st-close-btn" id="st-picker-close">✕</button>
          </div>
          <div class="st-body">
            <div class="st-picker-list" id="st-picker-list"></div>
          </div>
        </div>
      </div>

      <div id="solo-tower-resonia-modal" class="st-overlay st-hidden" role="dialog" aria-modal="true">
        <div class="st-panel" style="width:min(780px,100%);">
          <div class="st-header">
            <div class="st-title-wrap">
              <h2 class="st-title" id="st-resonia-title">⚡ VƯỢT TẦNG THÀNH CÔNG!</h2>
              <div class="st-subtitle" id="st-resonia-sub">CHỌN 1 TRONG 3 THẺ CƯỜNG HÓA RESONIA CHO CẢ 3 POKÉMON</div>
            </div>
          </div>
          <div class="st-body">
            <div id="st-resonia-reward-banner" style="font-size:12.5px;font-weight:800;color:#86efac;background:rgba(22,163,74,0.18);border:1px solid rgba(34,197,94,0.45);border-radius:10px;padding:8px 12px;"></div>
            <div class="st-squad-status-strip" id="st-resonia-squad-strip"></div>
            <div id="st-resonia-active-buffs" style="font-size:11.5px;color:#67e8f9;font-weight:700;"></div>
            <div class="st-resonia-grid" id="st-resonia-cards"></div>
          </div>
          <div class="st-footer-cta" style="justify-content:space-between;">
            <span style="font-size:11.5px;color:#94a3b8;font-weight:700;">⚠️ Không tự hồi HP/PP giữa các tầng — chọn thẻ thật khôn ngoan!</span>
            <button type="button" class="st-mini-btn danger" id="st-resonia-retreat" style="padding:8px 14px;">🏳️ Rút lui &amp; Lưu kỷ lục</button>
          </div>
        </div>
      </div>

      <div id="solo-tower-summary-modal" class="st-overlay st-hidden" role="dialog" aria-modal="true">
        <div class="st-panel" style="width:min(520px,100%);">
          <div class="st-header">
            <div class="st-title-wrap">
              <h2 class="st-title" id="st-summary-title">🗼 KẾT THÚC PHIÊN LEO THÁP</h2>
              <div class="st-subtitle">TỔNG KẾT THÁP CHẾ ĐỘ SOLO</div>
            </div>
          </div>
          <div class="st-body" id="st-summary-body"></div>
          <div class="st-footer-cta">
            <button type="button" class="st-ai-hint-btn" id="st-summary-to-lobby">🗼 Về Sảnh Tháp</button>
            <button type="button" class="st-launch-btn" id="st-summary-to-world">🗺️ Quay Về Bản Đồ</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(wrap);

    // Bind static events
    document.getElementById("st-lobby-close").onclick = closeLobby;
    document.getElementById("st-picker-close").onclick = () => {
      document.getElementById("solo-tower-picker-modal").classList.add("st-hidden");
    };
    document.querySelectorAll("[data-st-tab]").forEach(btn => {
      btn.onclick = () => {
        activeTab = btn.getAttribute("data-st-tab") || "lobby";
        safeSfx("bam_nut");
        renderLobby();
      };
    });
    document.getElementById("st-start-run-btn").onclick = startSoloRun;
    document.getElementById("st-ask-ai-btn").onclick = () => {
      safeSfx("bam_nut");
      closeLobby();
      if (window.AI_GUIDE && typeof window.AI_GUIDE.open === "function") {
        window.AI_GUIDE.open();
        if (typeof window.AI_GUIDE.ask === "function") {
          window.AI_GUIDE.ask("Gợi ý đội hình 3 Pokémon leo Tháp Chế Độ Solo tuần này");
        }
      }
    };
    document.getElementById("st-resonia-retreat").onclick = () => {
      safeSfx("bam_nut");
      finishSoloRun(true);
    };
    document.getElementById("st-summary-to-lobby").onclick = () => {
      safeSfx("bam_nut");
      document.getElementById("solo-tower-summary-modal").classList.add("st-hidden");
      openLobby();
    };
    document.getElementById("st-summary-to-world").onclick = () => {
      safeSfx("bam_nut");
      document.getElementById("solo-tower-summary-modal").classList.add("st-hidden");
      if (typeof B().moManBanDo === "function") B().moManBanDo();
      else if (typeof B().tiepTucVongLap3D === "function") B().tiepTucVongLap3D();
    };
  }

  function safeSfx(name) {
    try { if (typeof B().phatAmThanh === "function") B().phatAmThanh(name); } catch (e) {}
  }

  function toast(msg) {
    try { if (typeof B().hienThongBaoNoi === "function") B().hienThongBaoNoi(msg); } catch (e) {}
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  // ---------- 5. RENDER SẢNH THÁP (LOBBY, 3-SLOT SQUAD, MILESTONES) ----------
  function openLobby(defaultTab) {
    ensureDom();
    ensureWeeklySync(true);
    ensureDefaultSelection();
    if (defaultTab) activeTab = defaultTab;
    if (typeof B().tamDungVongLap3D === "function") B().tamDungVongLap3D();
    renderLobby();
    document.getElementById("solo-tower-lobby-modal").classList.remove("st-hidden");
  }

  function closeLobby() {
    safeSfx("bam_nut");
    const m = document.getElementById("solo-tower-lobby-modal");
    if (m) m.classList.add("st-hidden");
    const pm = document.getElementById("solo-tower-picker-modal");
    if (pm) pm.classList.add("st-hidden");
    if (window.MEMORY_GUARD_V245) window.MEMORY_GUARD_V245.cleanupTransientScene("exit_solo_tower");
    if (!activeRun && typeof B().tiepTucVongLap3D === "function") {
      B().tiepTucVongLap3D();
    }
  }

  function renderLobby() {
    const st = getState();
    if (!st) return;
    const info = ensureWeeklySync(false);
    const body = document.getElementById("st-lobby-body");
    if (!body) return;

    document.querySelectorAll("[data-st-tab]").forEach(btn => {
      btn.classList.toggle("active", btn.getAttribute("data-st-tab") === activeTab);
    });

    const wkFloor = st.soloTowerWeeklyFloor || 0;
    const bestFloor = st.soloTowerBestFloor || 0;
    const claimed = Array.isArray(st.claimedWeeklyMilestones) ? st.claimedWeeklyMilestones : [];
    const heDb = B().DU_LIEU_HE || {};
    const vpDb = B().DU_LIEU_VAT_PHAM || {};

    if (activeTab === "lobby") {
      const claimCount = WEEKLY_MILESTONES.filter(m => wkFloor >= m.floor && !claimed.includes(m.floor)).length;
      body.innerHTML = `
        <div class="st-weekly-card">
          <div class="st-weekly-top">
            <span class="st-week-pill">📅 ${esc(info.weekId)} • CHỦ ĐỀ TUẦN NÀY</span>
            <span class="st-week-countdown">⏳ ${esc(info.countdown)}</span>
          </div>
          <div class="st-weekly-name">${info.theme.icon} ${esc(info.theme.ten)}</div>
          <div class="st-weekly-desc">${esc(info.theme.moTa)}</div>
          <div class="st-weekly-tip">💡 Mẹo chiến thuật: ${esc(info.theme.goiY)}</div>
        </div>

        <div class="st-stats-grid">
          <div class="st-stat-box">
            <span class="st-stat-label">🏆 Tầng Cao Nhất Tuần Này</span>
            <span class="st-stat-val">Tầng ${wkFloor}</span>
          </div>
          <div class="st-stat-box">
            <span class="st-stat-label">👑 Kỷ Lục Mọi Thời Đại</span>
            <span class="st-stat-val" style="color:#22d3ee;">Tầng ${bestFloor}</span>
          </div>
        </div>

        <div>
          <div class="st-section-title" style="margin-bottom:8px;">🏅 Huy Hiệu Tháp Solo (ZZZ Milestones)</div>
          <div class="st-badges-row">
            ${ZZZ_BADGES.map(b => {
              const unlocked = bestFloor >= b.floor;
              return `
                <div class="st-badge-item ${unlocked ? "unlocked" : ""}">
                  <div class="st-badge-icon">${b.icon}</div>
                  <div class="st-badge-name">${esc(b.name)}</div>
                  <div class="st-badge-req">${unlocked ? "✅ Đã mở khóa" : `🔒 ${esc(b.req)}`}</div>
                </div>
              `;
            }).join("")}
          </div>
        </div>

        <div style="border-radius:12px;padding:11px 13px;background:rgba(30,41,59,0.55);border:1px solid rgba(148,163,184,0.2);font-size:12px;color:#cbd5e1;line-height:1.5;">
          <strong style="color:#facc15;">📜 Luật Chế Độ Solo (3 Pokémon):</strong>
          Chọn tối đa <b>3 Pokémon</b> từ Đội hình/Kho PC. <b>Không hồi HP/PP tự động</b> giữa các tầng (Pokémon gục 0 HP không thể ra sân trừ khi chọn thẻ Hồi sinh). Thắng mỗi tầng chọn <b>1 trong 3 thẻ Buff Resonia</b>. Từ <b>Tầng 15+</b> độ khó đạt chuẩn Map 7+ (AI ưu tiên khắc hệ), cứ <b>5 tầng</b> gặp <b>Boss Tinh Anh</b>!
          ${claimCount > 0 ? `<div style="margin-top:6px;color:#fde047;font-weight:900;">🎁 Bạn đang có ${claimCount} mốc thưởng tuần chưa nhận ở tab Mốc Thưởng Tuần!</div>` : ""}
        </div>
      `;
    } else if (activeTab === "squad") {
      ensureDefaultSelection();
      let slotsHtml = "";
      for (let i = 0; i < 3; i++) {
        const ref = selectedRefs[i];
        const q = ref ? resolveRef(ref) : null;
        if (!q) {
          slotsHtml += `
            <div class="st-slot-card empty" data-st-pick-slot="${i}">
              <div style="font-size:26px;">➕</div>
              <div style="font-size:12px;font-weight:800;color:#94a3b8;">Chọn Pokémon Vị trí ${i + 1}</div>
            </div>
          `;
        } else {
          const heInfo = heDb[q.he] || { ten: q.he, mau: "#94a3b8" };
          const hi = q.heldItem && vpDb[q.heldItem] ? vpDb[q.heldItem] : null;
          const svg = typeof B().laySvgQuai === "function" ? B().laySvgQuai(q.id, q.saoThucTinh || 0) : "";
          slotsHtml += `
            <div class="st-slot-card">
              <span class="st-slot-num">SLOT ${i + 1}</span>
              <div class="st-slot-top">
                <div class="st-mon-avatar">${svg || esc(q.emoji || "🐾")}</div>
                <div class="st-mon-info">
                  <div class="st-mon-name">${q.laAnhKim || q.isShiny ? "✨ " : ""}${esc(q.ten)}</div>
                  <div class="st-mon-meta">Lv.${q.cap} • <span style="color:${heInfo.mau};font-weight:900;">${esc(heInfo.ten)}</span> • HP ${q.hpToiDa}</div>
                </div>
              </div>
              <div class="st-held-row">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${hi ? `${hi.emoji} <b>${esc(hi.ten)}</b>` : "<i>Chưa gắn trang bị</i>"}</span>
                <button type="button" class="st-mini-btn" style="flex:0 0 auto;padding:4px 8px;" data-st-equip-slot="${i}">🎒 Ngọc</button>
              </div>
              <div class="st-slot-actions">
                <button type="button" class="st-mini-btn" data-st-pick-slot="${i}">🔄 Đổi con</button>
                ${selectedRefs.length > 1 ? `<button type="button" class="st-mini-btn danger" data-st-remove-slot="${i}">✕</button>` : ""}
              </div>
            </div>
          `;
        }
      }
      body.innerHTML = `
        <div class="st-squad-header">
          <div class="st-section-title">⚡ Đội Hình 3 Pokémon Ra Trận (${selectedRefs.length}/3)</div>
          <span style="font-size:11.5px;color:#67e8f9;font-weight:700;">Trong trận tự do bấm Đổi Quái (Switch) để né khắc hệ &amp; kích hoạt Buff!</span>
        </div>
        <div class="st-squad-grid">${slotsHtml}</div>
        <div style="font-size:11.5px;color:#94a3b8;line-height:1.45;">
          💡 <b>An toàn tuyệt đối:</b> Đội hình 3 Pokémon vào Tháp được sao chép độc lập với 100% HP/PP khởi đầu ở Tầng 1. Trang bị Held Item gắn ở đây sẽ cập nhật trực tiếp lên Pokémon thật của bạn.
        </div>
      `;

      body.querySelectorAll("[data-st-pick-slot]").forEach(el => {
        el.onclick = () => {
          safeSfx("bam_nut");
          openRosterPicker(Number(el.getAttribute("data-st-pick-slot")));
        };
      });
      body.querySelectorAll("[data-st-remove-slot]").forEach(el => {
        el.onclick = () => {
          safeSfx("bam_nut");
          const idx = Number(el.getAttribute("data-st-remove-slot"));
          if (selectedRefs.length > 1) {
            selectedRefs.splice(idx, 1);
            renderLobby();
          }
        };
      });
      body.querySelectorAll("[data-st-equip-slot]").forEach(el => {
        el.onclick = () => {
          safeSfx("bam_nut");
          const idx = Number(el.getAttribute("data-st-equip-slot"));
          const q = resolveRef(selectedRefs[idx]);
          if (q) openQuickHeldItemPicker(q);
        };
      });
    } else if (activeTab === "milestones") {
      body.innerHTML = `
        <div class="st-squad-header">
          <div class="st-section-title">🎁 Bảng Mốc Thưởng Tuần (${esc(info.weekId)})</div>
          <span style="font-size:11.5px;color:#facc15;font-weight:800;">Tầng tuần hiện tại: Tầng ${wkFloor} • ⏳ ${esc(info.countdown)}</span>
        </div>
        <div class="st-milestone-list">
          ${WEEKLY_MILESTONES.map(ms => {
            const isClaimed = claimed.includes(ms.floor);
            const isReady = wkFloor >= ms.floor && !isClaimed;
            const cls = isClaimed ? "claimed" : (isReady ? "claimable" : "");
            return `
              <div class="st-milestone-row ${cls}">
                <div class="st-ms-floor">Tầng ${ms.floor}</div>
                <div class="st-ms-rewards">
                  <span>🪙 +${ms.gold.toLocaleString("vi-VN")} Vàng</span>
                  <span>💠 +${ms.bp} BP</span>
                  <span style="color:#67e8f9;">💎 +${ms.crystals} Tinh Thể Tiến Hóa</span>
                </div>
                <button type="button" class="st-ms-btn ${isClaimed ? "done" : (isReady ? "ready" : "locked")}" ${isReady ? `data-st-claim="${ms.floor}"` : "disabled"}>
                  ${isClaimed ? "✅ Đã nhận" : (isReady ? "🎁 Nhận thưởng" : `🔒 Tầng ${ms.floor}`)}
                </button>
              </div>
            `;
          }).join("")}
        </div>
      `;
      body.querySelectorAll("[data-st-claim]").forEach(btn => {
        btn.onclick = () => claimWeeklyMilestone(Number(btn.getAttribute("data-st-claim")));
      });
    }

    const launchBtn = document.getElementById("st-start-run-btn");
    if (launchBtn) {
      launchBtn.disabled = selectedRefs.length === 0;
      launchBtn.textContent = selectedRefs.length > 0
        ? `⚔️ BẮT ĐẦU LEO THÁP (${selectedRefs.length}/3 POKÉMON)`
        : "⚠️ Chọn ít nhất 1 Pokémon để vào Tháp";
    }
  }

  function claimWeeklyMilestone(floor) {
    const st = getState();
    if (!st) return;
    ensureWeeklySync(false);
    const ms = WEEKLY_MILESTONES.find(m => m.floor === floor);
    if (!ms) return;
    if ((st.soloTowerWeeklyFloor || 0) < floor) return;
    if (st.claimedWeeklyMilestones.includes(floor)) return;

    st.claimedWeeklyMilestones.push(floor);
    st.vang = (st.vang || 0) + ms.gold;
    st.battlePoints = (st.battlePoints || 0) + ms.bp;
    if (!st.tuiDo) st.tuiDo = {};
    st.tuiDo.tinh_the_tien_hoa = (st.tuiDo.tinh_the_tien_hoa || 0) + ms.crystals;

    safeSfx("len_cap");
    toast(`🎁 Nhận mốc Tầng ${floor}: +${ms.gold.toLocaleString("vi-VN")} Vàng, +${ms.bp} BP, +${ms.crystals} 💎 Tinh Thể Tiến Hóa!`);
    if (typeof B().capNhatThanhTrangThaiBanDo === "function") B().capNhatThanhTrangThaiBanDo();
    if (typeof B().save === "function") B().save("solo_tower_milestone");
    updateHudBadge();
    renderLobby();
  }

  function openRosterPicker(slotIndex) {
    const modal = document.getElementById("solo-tower-picker-modal");
    const title = document.getElementById("st-picker-title");
    const listEl = document.getElementById("st-picker-list");
    if (!modal || !listEl) return;

    const heDb = B().DU_LIEU_HE || {};
    const vpDb = B().DU_LIEU_VAT_PHAM || {};
    const roster = getRosterList();
    if (title) title.textContent = `⚡ Chọn Pokémon cho Vị Trí ${slotIndex + 1}`;

    listEl.innerHTML = "";
    roster.forEach(item => {
      const q = item.mon;
      const isChosenIdx = selectedRefs.findIndex(r => r.source === item.source && r.index === item.index);
      const heInfo = heDb[q.he] || { ten: q.he, mau: "#94a3b8" };
      const hi = q.heldItem && vpDb[q.heldItem] ? vpDb[q.heldItem] : null;
      const svg = typeof B().laySvgQuai === "function" ? B().laySvgQuai(q.id, q.saoThucTinh || 0) : "";

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "st-picker-item" + (isChosenIdx !== -1 ? " selected" : "");
      btn.innerHTML = `
        <div class="st-mon-avatar" style="width:38px;height:38px;">${svg || esc(q.emoji || "🐾")}</div>
        <div style="min-width:0;flex:1;">
          <div style="font-size:12.5px;font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
            ${q.laAnhKim || q.isShiny ? "✨ " : ""}${esc(q.ten)}
            ${isChosenIdx !== -1 ? `<span style="color:#facc15;font-size:10px;">(Slot ${isChosenIdx + 1})</span>` : ""}
          </div>
          <div style="font-size:11px;color:#94a3b8;">
            Lv.${q.cap} • <span style="color:${heInfo.mau};font-weight:800;">${esc(heInfo.ten)}</span> • ${item.source === "party" ? "Đội hình" : "Kho PC"}
            ${hi ? `• ${hi.emoji}` : ""}
          </div>
        </div>
      `;
      btn.onclick = () => {
        safeSfx("bam_nut");
        if (isChosenIdx !== -1 && isChosenIdx !== slotIndex) {
          // Hoán đổi vị trí nếu đã nằm ở slot khác
          const tmp = selectedRefs[slotIndex];
          selectedRefs[slotIndex] = selectedRefs[isChosenIdx];
          if (tmp) selectedRefs[isChosenIdx] = tmp;
          else selectedRefs.splice(isChosenIdx, 1);
        } else {
          selectedRefs[slotIndex] = { source: item.source, index: item.index };
        }
        modal.classList.add("st-hidden");
        renderLobby();
      };
      listEl.appendChild(btn);
    });
    modal.classList.remove("st-hidden");
  }

  function openQuickHeldItemPicker(quai) {
    const st = getState();
    const vpDb = B().DU_LIEU_VAT_PHAM || {};
    const modal = document.getElementById("solo-tower-picker-modal");
    const title = document.getElementById("st-picker-title");
    const listEl = document.getElementById("st-picker-list");
    if (!st || !modal || !listEl) return;

    if (title) title.textContent = `🎒 Gắn Trang Bị cho ${quai.ten}`;
    listEl.innerHTML = "";

    // Nút tháo trang bị nếu đang cầm
    if (quai.heldItem && vpDb[quai.heldItem]) {
      const cur = vpDb[quai.heldItem];
      const unequipBtn = document.createElement("button");
      unequipBtn.type = "button";
      unequipBtn.className = "st-picker-item selected";
      unequipBtn.innerHTML = `
        <div style="font-size:24px;">${cur.emoji}</div>
        <div style="flex:1;">
          <div style="font-size:12.5px;font-weight:900;color:#fca5a5;">Tháo ${esc(cur.ten)}</div>
          <div style="font-size:11px;color:#cbd5e1;">Trả lại về Túi đồ</div>
        </div>
      `;
      unequipBtn.onclick = () => {
        st.tuiDo[quai.heldItem] = (st.tuiDo[quai.heldItem] || 0) + 1;
        quai.heldItem = null;
        safeSfx("bam_nut");
        toast(`Đã tháo trang bị của ${quai.ten}!`);
        if (typeof B().save === "function") B().save("solo_tower_unequip");
        modal.classList.add("st-hidden");
        renderLobby();
      };
      listEl.appendChild(unequipBtn);
    }

    const ownedItems = Object.keys(vpDb).filter(id => vpDb[id].loai === "trang_bi" && (st.tuiDo[id] || 0) > 0);
    if (ownedItems.length === 0) {
      const empty = document.createElement("div");
      empty.style.cssText = "grid-column:1/-1;text-align:center;padding:14px;color:#94a3b8;font-size:12.5px;";
      empty.textContent = "Bạn chưa có thêm Trang bị cầm tay nào trong Túi. Hãy mua tại PokéMart hoặc Cửa hàng BP!";
      listEl.appendChild(empty);
    } else {
      ownedItems.forEach(idVp => {
        const vp = vpDb[idVp];
        const qty = st.tuiDo[idVp] || 0;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "st-picker-item";
        btn.innerHTML = `
          <div style="font-size:24px;">${vp.emoji}</div>
          <div style="flex:1;min-width:0;">
            <div style="font-size:12.5px;font-weight:900;">${esc(vp.ten)} <span style="color:#facc15;">(x${qty})</span></div>
            <div style="font-size:10.5px;color:#94a3b8;line-height:1.35;">${esc(vp.moTa)}</div>
          </div>
        `;
        btn.onclick = () => {
          if (quai.heldItem && vpDb[quai.heldItem]) {
            st.tuiDo[quai.heldItem] = (st.tuiDo[quai.heldItem] || 0) + 1;
          }
          st.tuiDo[idVp] = Math.max(0, (st.tuiDo[idVp] || 1) - 1);
          quai.heldItem = idVp;
          safeSfx("ting");
          toast(`🎒 Đã gắn ${vp.emoji} ${vp.ten} cho ${quai.ten}!`);
          if (typeof B().save === "function") B().save("solo_tower_equip");
          modal.classList.add("st-hidden");
          renderLobby();
        };
        listEl.appendChild(btn);
      });
    }
    modal.classList.remove("st-hidden");
  }

  // ---------- 6. BẮT ĐẦU PHIÊN LEO THÁP & TẠO ĐỘI HÌNH ĐỊCH THEO TẦNG ----------
  async function startSoloRun() {
    const st = getState();
    if (!st) return;
    ensureWeeklySync(false);
    ensureDefaultSelection();
    const realSquad = selectedRefs.map(resolveRef).filter(Boolean).slice(0, 3);
    if (realSquad.length === 0) {
      toast("⚠️ Bạn cần chọn ít nhất 1 Pokémon để vào Tháp Chế Độ Solo!");
      return;
    }

    safeSfx("bam_nut");
    document.getElementById("solo-tower-lobby-modal").classList.add("st-hidden");

    const info = getWeeklyInfo();
    const squadClones = realSquad.map(cloneMonForTower);
    activeRun = {
      active: true,
      floor: 1,
      floorsCleared: 0,
      weekId: info.weekId,
      weeklyTheme: info.theme,
      originalDoiHinh: st.doiHinh, // Giữ nguyên tham chiếu gốc để khôi phục an toàn
      squad: squadClones,
      buffs: {
        lifestealPct: 0,
        switchAssistStacks: 0,
        dmgReducePct: 0,
        dmgBoostPct: 0,
        critBonus: 0,
        critDmgBonus: 0,
        speedBoostPct: 0,
        endTurnRegenPct: 0
      },
      pickedResonia: [],
      totalGoldEarned: 0,
      totalBpEarned: 0
    };

    // Gán đội hình 3 Pokémon bản sao vào TRANG_THAI.doiHinh trong thời gian leo tháp
    st.doiHinh = activeRun.squad;
    await launchFloorBattle(1);
  }

  function buildFloorEnemyTeam(floor) {
    const quaiDb = B().DU_LIEU_QUAI || {};
    const allIds = Object.keys(quaiDb).filter(id => quaiDb[id]);
    const bossPool = allIds.filter(id => ["hiem", "su_thi", "cuc_hiem", "huyen_thoai"].includes(quaiDb[id].doHiem));
    const isBoss = (floor % 5 === 0);
    const pool = (isBoss && bossPool.length >= 3) ? bossPool : allIds;

    let baseLevel;
    let statScale;
    let count;
    if (floor <= 4) {
      baseLevel = 24 + floor * 3;
      statScale = 1.0 + floor * 0.04;
      count = 2;
    } else if (floor <= 14) {
      baseLevel = 34 + (floor - 4) * 3;
      statScale = 1.18 + (floor - 5) * 0.05;
      count = (floor >= 8 || isBoss) ? 3 : 2;
    } else {
      // Tầng 15+: Ngưỡng cực khó chuẩn Map 7+ Endgame!
      baseLevel = Math.min(120, 64 + (floor - 15) * 3);
      statScale = 1.68 + (floor - 15) * 0.065;
      count = 3;
    }

    const team = [];
    for (let i = 0; i < count; i++) {
      const id = pool[Math.floor(Math.random() * pool.length)];
      const isLeadBoss = isBoss && i === count - 1;
      team.push({
        id,
        cap: Math.min(120, baseLevel + i + (isLeadBoss ? 4 : 0)),
        soloStatScale: isLeadBoss ? (statScale * 1.24) : statScale,
        soloBossHpBonus: isLeadBoss ? 1.30 : 1.0
      });
    }
    return { team, isBoss };
  }

  function updateBattleHud() {
    const el = document.getElementById("solo-tower-battle-hud");
    if (!el) return;
    if (!activeRun || !activeRun.active) {
      el.classList.remove("active");
      return;
    }
    const isBoss = (activeRun.floor % 5 === 0);
    const flEl = document.getElementById("st-bhud-floor");
    const thEl = document.getElementById("st-bhud-theme");
    const bfEl = document.getElementById("st-bhud-buffs");
    if (flEl) flEl.textContent = isBoss ? `👑 BOSS TẦNG ${activeRun.floor}` : `🗼 Tầng ${activeRun.floor}`;
    if (thEl) thEl.textContent = `• ${activeRun.weeklyTheme.icon} ${activeRun.weeklyTheme.ten}`;
    if (bfEl) {
      const n = activeRun.pickedResonia.length;
      bfEl.textContent = n > 0 ? `• ⚡ ${n} Resonia` : "";
    }
    el.classList.add("active");
  }

  async function launchFloorBattle(floor) {
    const st = getState();
    if (!st || !activeRun) return;
    activeRun.floor = floor;

    // Đảm bảo con dẫn đầu còn sống (không tự hồi con gục!)
    if (activeRun.squad[0] && activeRun.squad[0].hpHienTai <= 0) {
      const aliveIdx = activeRun.squad.findIndex(q => q && q.hpHienTai > 0);
      if (aliveIdx === -1) {
        onSquadDefeat();
        return;
      }
      const tmp = activeRun.squad[0];
      activeRun.squad[0] = activeRun.squad[aliveIdx];
      activeRun.squad[aliveIdx] = tmp;
    }
    st.doiHinh = activeRun.squad;

    const { team, isBoss } = buildFloorEnemyTeam(floor);
    st.laTranThapSolo = true;
    st.laTranThap = false;
    st.hlvDangDau = {
      id: `solo_tower_f${floor}_${Date.now()}`,
      ten: isBoss ? `👑 BOSS TINH ANH — Tầng ${floor}` : `🗼 Giả Lập Solo — Tầng ${floor}`,
      doiHinh: team,
      thuongVang: 0,
      laSoloTower: true,
      laBossSolo: isBoss,
      thoaiThua: `Xuất sắc! Đã chinh phục Tầng ${floor} Tháp Chế Độ Solo!`
    };

    updateBattleHud();
    if (typeof B().hieuUngGapQuai === "function") await B().hieuUngGapQuai();
    if (typeof B().batDauTranChien === "function") await B().batDauTranChien("hlv");
    if (isBoss && typeof B().batNhacBoss === "function") B().batNhacBoss();
  }

  // ---------- 7. HOOK CHIẾN ĐẤU (CHỦ ĐỀ TUẦN + THẺ RESONIA + AI TẦNG 15+) ----------
  function isRunning() {
    return Boolean(activeRun && activeRun.active);
  }

  function shouldUseSmartEndgameAI() {
    if (!isRunning()) return false;
    return activeRun.floor >= 15 || (activeRun.floor % 5 === 0);
  }

  function getOriginalPartyForSave() {
    if (activeRun && Array.isArray(activeRun.originalDoiHinh)) {
      return activeRun.originalDoiHinh;
    }
    return null;
  }

  function getDamageMultiplier(attacker, defender, move, isPlayerAttack) {
    if (!isRunning()) return 1.0;
    let mult = 1.0;
    const mod = (activeRun.weeklyTheme && activeRun.weeklyTheme.modifiers) || {};
    const mvType = (move && move.he) || "thuong";

    // Hiệu ứng Môi Trường Tuần
    if (mod.typeBoost && mod.typeBoost[mvType]) {
      mult *= mod.typeBoost[mvType];
    }
    if (isPlayerAttack && mod.playerTypeBoost && mod.playerTypeBoost[mvType]) {
      mult *= mod.playerTypeBoost[mvType];
    }

    // Thẻ cường hóa Resonia
    if (isPlayerAttack) {
      if (activeRun.buffs.dmgBoostPct > 0) mult *= (1 + activeRun.buffs.dmgBoostPct);
    } else {
      if (activeRun.buffs.dmgReducePct > 0) mult *= Math.max(0.55, 1 - activeRun.buffs.dmgReducePct);
    }
    return mult;
  }

  function getCritBonus(attacker, isPlayerAttack) {
    if (!isRunning()) return { rateBonus: 0, dmgBonus: 0 };
    const mod = (activeRun.weeklyTheme && activeRun.weeklyTheme.modifiers) || {};
    let rateBonus = mod.globalCritBonus || 0;
    let dmgBonus = mod.critDamageBonus || 0;

    if (isPlayerAttack) {
      rateBonus += (activeRun.buffs.critBonus || 0);
      dmgBonus += (activeRun.buffs.critDmgBonus || 0);
      if (attacker && (attacker._soloSwitchBoostTurns || 0) > 0 && (activeRun.buffs.switchAssistStacks || 0) > 0) {
        rateBonus += 0.25 * activeRun.buffs.switchAssistStacks;
      }
    } else {
      rateBonus += (mod.enemyCritBonus || 0);
      if (activeRun.floor >= 15) rateBonus += 0.08;
    }
    return { rateBonus, dmgBonus };
  }

  function getSpeedMultiplier(mon, isEnemy) {
    if (!isRunning()) return 1.0;
    let mult = 1.0;
    const mod = (activeRun.weeklyTheme && activeRun.weeklyTheme.modifiers) || {};
    if (isEnemy) {
      if (mod.enemySpeedMult) mult *= mod.enemySpeedMult;
    } else {
      if (activeRun.buffs.speedBoostPct > 0) mult *= (1 + activeRun.buffs.speedBoostPct);
      if (mon && (mon._soloSwitchBoostTurns || 0) > 0 && (activeRun.buffs.switchAssistStacks || 0) > 0) {
        mult *= (1 + 0.25 * activeRun.buffs.switchAssistStacks);
      }
    }
    return mult;
  }

  function onAfterPlayerDamage(attacker, damageDealt) {
    if (!isRunning() || !attacker || damageDealt <= 0) return;
    const ls = activeRun.buffs.lifestealPct || 0;
    if (ls > 0 && attacker.hpHienTai > 0 && attacker.hpHienTai < attacker.hpToiDa) {
      const heal = Math.max(1, Math.round(damageDealt * ls));
      attacker.hpHienTai = Math.min(attacker.hpToiDa, attacker.hpHienTai + heal);
      if (typeof B().hienSoBay === "function") B().hienSoBay(false, `+${heal}🩸`, "hoi-mau");
    }
    const mod = (activeRun.weeklyTheme && activeRun.weeklyTheme.modifiers) || {};
    if (mod.playerRageBonus && attacker.hpHienTai > 0) {
      attacker.no = Math.min(100, (attacker.no || 0) + mod.playerRageBonus);
    }
  }

  function onPlayerSwitchIn(incomingMon) {
    if (!isRunning() || !incomingMon) return;
    const mod = (activeRun.weeklyTheme && activeRun.weeklyTheme.modifiers) || {};
    if (mod.switchInHealPct && incomingMon.hpHienTai > 0 && incomingMon.hpHienTai < incomingMon.hpToiDa) {
      const h = Math.max(1, Math.round(incomingMon.hpToiDa * mod.switchInHealPct));
      incomingMon.hpHienTai = Math.min(incomingMon.hpToiDa, incomingMon.hpHienTai + h);
      if (typeof B().hienSoBay === "function") B().hienSoBay(false, `+${h}🌿`, "hoi-mau");
      toast(`🌿 Tuần Rừng Gai: ${incomingMon.ten} hồi +${h} HP khi đổi sân!`);
    }
    if ((activeRun.buffs.switchAssistStacks || 0) > 0) {
      incomingMon._soloSwitchBoostTurns = 2;
      const pct = 25 * activeRun.buffs.switchAssistStacks;
      toast(`⚡ Xung Kích Đổi Sân: ${incomingMon.ten} nhận +${pct}% Tốc độ & Chí mạng (2 lượt)!`);
    }
  }

  function onEndOfTurn(mon, isEnemy) {
    if (!isRunning() || !mon || mon.hpHienTai <= 0) return;
    const mod = (activeRun.weeklyTheme && activeRun.weeklyTheme.modifiers) || {};
    if (isEnemy) {
      if (mod.enemyEndTurnHealPct && mon.hpHienTai < mon.hpToiDa) {
        const h = Math.max(1, Math.round(mon.hpToiDa * mod.enemyEndTurnHealPct));
        mon.hpHienTai = Math.min(mon.hpToiDa, mon.hpHienTai + h);
        if (typeof B().hienSoBay === "function") B().hienSoBay(true, `+${h}🛡️`, "hoi-mau");
        if (typeof B().capNhatGiaoDienTranDau === "function") B().capNhatGiaoDienTranDau();
      }
    } else {
      if ((mon._soloSwitchBoostTurns || 0) > 0) {
        mon._soloSwitchBoostTurns -= 1;
      }
      if ((activeRun.buffs.endTurnRegenPct || 0) > 0 && mon.hpHienTai < mon.hpToiDa) {
        const h = Math.max(1, Math.round(mon.hpToiDa * activeRun.buffs.endTurnRegenPct));
        mon.hpHienTai = Math.min(mon.hpToiDa, mon.hpHienTai + h);
        if (typeof B().hienSoBay === "function") B().hienSoBay(false, `+${h}🌟`, "hoi-mau");
        if (typeof B().capNhatGiaoDienTranDau === "function") B().capNhatGiaoDienTranDau();
      }
    }
  }

  // ---------- 8. SAU KHI THẮNG TẦNG -> CHỌN 1/3 THẺ RESONIA (KHÔNG TỰ HỒI) ----------
  function onFloorVictory() {
    const st = getState();
    if (!st || !activeRun) return;

    const floor = activeRun.floor;
    const isBoss = (floor % 5 === 0);
    const bpGain = isBoss ? Math.round((18 + floor * 4) * 2.5) : (15 + floor * 3);
    const goldGain = isBoss ? (250 + floor * 60) : (100 + floor * 25);

    st.battlePoints = (st.battlePoints || 0) + bpGain;
    st.vang = (st.vang || 0) + goldGain;
    activeRun.totalBpEarned += bpGain;
    activeRun.totalGoldEarned += goldGain;
    activeRun.floorsCleared = floor;

    ensureWeeklySync(false);
    if (floor > (st.soloTowerWeeklyFloor || 0)) st.soloTowerWeeklyFloor = floor;
    if (floor > (st.soloTowerBestFloor || 0)) st.soloTowerBestFloor = floor;

    st.battleState = "VICTORY";
    if (typeof B().tatNhacBoss === "function") B().tatNhacBoss();
    if (typeof B().save === "function") B().save("solo_tower_floor_clear");
    updateHudBadge();

    // Hiển thị bảng chọn 1 trong 3 thẻ Resonia ngay lập tức!
    showResoniaSelection(floor, isBoss, bpGain, goldGain);
  }

  function pickThreeResoniaCards() {
    const hasDead = activeRun && activeRun.squad.some(q => q && q.hpHienTai <= 0);
    const pool = [...RESONIA_POOL];
    const picked = [];
    // Nếu có Pokémon đã gục, đảm bảo thẻ Hồi Sinh có tỷ lệ cao xuất hiện (75%)
    if (hasDead && Math.random() < 0.75) {
      const idxRev = pool.findIndex(c => c.id === "res_revive_50");
      if (idxRev !== -1) picked.push(pool.splice(idxRev, 1)[0]);
    }
    while (picked.length < 3 && pool.length > 0) {
      const r = Math.floor(Math.random() * pool.length);
      picked.push(pool.splice(r, 1)[0]);
    }
    return picked;
  }

  function showResoniaSelection(floor, isBoss, bpGain, goldGain) {
    ensureDom();
    const modal = document.getElementById("solo-tower-resonia-modal");
    const titleEl = document.getElementById("st-resonia-title");
    const subEl = document.getElementById("st-resonia-sub");
    const rewEl = document.getElementById("st-resonia-reward-banner");
    const stripEl = document.getElementById("st-resonia-squad-strip");
    const activeEl = document.getElementById("st-resonia-active-buffs");
    const cardsEl = document.getElementById("st-resonia-cards");

    if (titleEl) titleEl.textContent = isBoss ? `👑 ĐÃ HẠ BOSS TINH ANH TẦNG ${floor}!` : `⚡ VƯỢT QUA TẦNG ${floor}!`;
    if (subEl) subEl.textContent = `CHỌN 1 TRONG 3 THẺ RESONIA ĐỂ TIẾN LÊN TẦNG ${floor + 1}`;
    if (rewEl) rewEl.textContent = `🎁 Thưởng Tầng ${floor}: +${goldGain.toLocaleString("vi-VN")} 🪙 Vàng • +${bpGain} 💠 BP${isBoss ? " (Thưởng Boss ×2.5!)" : ""}`;

    if (stripEl) {
      stripEl.innerHTML = activeRun.squad.map(q => {
        const pct = Math.max(0, Math.min(100, Math.round((q.hpHienTai / Math.max(1, q.hpToiDa)) * 100)));
        const col = pct > 50 ? "#22c55e" : pct >= 20 ? "#eab308" : "#ef4444";
        const totalPp = (q.chieu || []).reduce((s, cid) => s + ((q.pp && q.pp[cid]) || 0), 0);
        return `
          <div class="st-mini-hp-card ${q.hpHienTai <= 0 ? "fainted" : ""}">
            <div style="font-weight:900;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(q.ten)} ${q.hpHienTai <= 0 ? "💀" : ""}</div>
            <div style="font-size:10.5px;color:#cbd5e1;">HP ${q.hpHienTai}/${q.hpToiDa} • PP ${totalPp}</div>
            <div class="st-hp-track"><div class="st-hp-fill" style="width:${pct}%;background:${col};"></div></div>
          </div>
        `;
      }).join("");
    }

    if (activeEl) {
      const buffsSummary = [];
      const bf = activeRun.buffs;
      if (bf.dmgBoostPct > 0) buffsSummary.push(`🔥 +${Math.round(bf.dmgBoostPct * 100)}% ST`);
      if (bf.dmgReducePct > 0) buffsSummary.push(`🛡️ -${Math.round(bf.dmgReducePct * 100)}% ST nhận`);
      if (bf.lifestealPct > 0) buffsSummary.push(`🩸 Hút ${Math.round(bf.lifestealPct * 100)}% HP`);
      if (bf.switchAssistStacks > 0) buffsSummary.push(`⚡ Đổi sân +${25 * bf.switchAssistStacks}% TĐ/CM`);
      if (bf.critBonus > 0) buffsSummary.push(`💥 +${Math.round(bf.critBonus * 100)}% CM`);
      if (bf.speedBoostPct > 0) buffsSummary.push(`💨 +${Math.round(bf.speedBoostPct * 100)}% TĐ`);
      if (bf.endTurnRegenPct > 0) buffsSummary.push(`🌟 Hồi ${Math.round(bf.endTurnRegenPct * 100)}%/lượt`);
      activeEl.textContent = buffsSummary.length ? `Buff đang kích hoạt: ${buffsSummary.join("  •  ")}` : "Chưa có thẻ Buff cộng dồn nào — hãy chọn thẻ đầu tiên!";
    }

    const cards = pickThreeResoniaCards();
    if (cardsEl) {
      cardsEl.innerHTML = "";
      cards.forEach(card => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "st-resonia-card";
        btn.innerHTML = `
          <div class="st-resonia-icon">${card.icon}</div>
          <span class="st-resonia-tag">${esc(card.tag)}</span>
          <div class="st-resonia-title">${esc(card.ten)}</div>
          <div class="st-resonia-desc">${esc(card.moTa)}</div>
          <div class="st-resonia-pick">⚡ Chọn &amp; Leo Tầng ${floor + 1}</div>
        `;
        btn.onclick = async () => {
          safeSfx("len_cap");
          card.apply(activeRun, B());
          activeRun.pickedResonia.push(card.ten);
          modal.classList.add("st-hidden");
          toast(`${card.icon} Đã nhận thẻ: ${card.ten}!`);
          await launchFloorBattle(floor + 1);
        };
        cardsEl.appendChild(btn);
      });
    }
    modal.classList.remove("st-hidden");
  }

  // ---------- 9. KẾT THÚC PHIÊN LEO (THUA CẢ 3 CON HOẶC RÚT LUI AN TOÀN) ----------
  function onSquadDefeat() {
    finishSoloRun(false);
  }

  function finishSoloRun(isRetreat) {
    const st = getState();
    const runSnap = activeRun ? { ...activeRun } : null;

    // Khôi phục đội hình gốc an toàn tuyệt đối
    if (st && activeRun && Array.isArray(activeRun.originalDoiHinh)) {
      st.doiHinh = activeRun.originalDoiHinh;
    }
    if (st) {
      st.laTranThapSolo = false;
      st.laTranHlv = false;
      st.hlvDangDau = null;
    }
    activeRun = null;
    updateBattleHud();
    if (typeof B().tatNhacBoss === "function") B().tatNhacBoss();
    if (typeof B().capNhatMauQuaiDiTheo === "function") B().capNhatMauQuaiDiTheo();
    if (typeof B().capNhatThanhTrangThaiBanDo === "function") B().capNhatThanhTrangThaiBanDo();
    if (typeof B().save === "function") B().save("solo_tower_end");

    const resModal = document.getElementById("solo-tower-resonia-modal");
    if (resModal) resModal.classList.add("st-hidden");

    // Ẩn màn hình chiến đấu nếu đang mở
    const manCD = document.getElementById("man-chien-dau");
    if (manCD) manCD.classList.add("an");
    const manBD = document.getElementById("man-ban-do");
    if (manBD) manBD.classList.remove("an");

    if (!runSnap) {
      if (typeof B().tiepTucVongLap3D === "function") B().tiepTucVongLap3D();
      return;
    }

    ensureDom();
    const sumModal = document.getElementById("solo-tower-summary-modal");
    const titleEl = document.getElementById("st-summary-title");
    const bodyEl = document.getElementById("st-summary-body");
    if (titleEl) {
      titleEl.textContent = isRetreat ? "🏳️ RÚT LUI AN TOÀN — ĐÃ LƯU KỶ LỤC!" : "💥 ĐỘI HÌNH 3 POKÉMON ĐÃ GỤC NGÃ!";
    }
    const wkFloor = (st && st.soloTowerWeeklyFloor) || 0;
    const bestFloor = (st && st.soloTowerBestFloor) || 0;
    if (bodyEl) {
      bodyEl.innerHTML = `
        <div class="st-stats-grid">
          <div class="st-stat-box">
            <span class="st-stat-label">🗼 Tầng Đã Vượt Phiên Này</span>
            <span class="st-stat-val">Tầng ${runSnap.floorsCleared}</span>
          </div>
          <div class="st-stat-box">
            <span class="st-stat-label">👑 Kỷ Lục Tuần / Mọi Thời Đại</span>
            <span class="st-stat-val" style="color:#22d3ee;font-size:18px;">T${wkFloor} / T${bestFloor}</span>
          </div>
        </div>
        <div style="border-radius:12px;padding:12px;background:rgba(30,41,59,0.65);border:1px solid rgba(148,163,184,0.22);font-size:13px;line-height:1.55;">
          <div>🎁 <b>Tổng thưởng nhận được:</b> <span style="color:#facc15;">+${runSnap.totalGoldEarned.toLocaleString("vi-VN")} 🪙 Vàng</span> • <span style="color:#67e8f9;">+${runSnap.totalBpEarned} 💠 BP</span></div>
          <div>⚡ <b>Thẻ Resonia đã tích lũy:</b> ${runSnap.pickedResonia.length} thẻ</div>
          <div style="margin-top:6px;color:#86efac;font-size:12px;">✅ Đội hình gốc ngoài thế giới của bạn đã được khôi phục nguyên vẹn 100%!</div>
          ${hasClaimableMilestones() ? `<div style="margin-top:6px;color:#fde047;font-weight:900;">🎉 Bạn có Mốc Thưởng Tuần mới đủ điều kiện nhận tại Sảnh Tháp!</div>` : ""}
        </div>
      `;
    }
    if (sumModal) sumModal.classList.remove("st-hidden");
    updateHudBadge();
  }

  // ---------- 10. DỊCH CHUYỂN NHANH TỚI THÁP CHẾ ĐỘ SOLO ----------
  async function teleportToTowerAndOpen() {
    const st = getState();
    if (!st) return;
    safeSfx("bam_nut");
    // Đóng các modal bản đồ / menu drawer nếu đang mở
    ["modal-ban-do-the-gioi", "menu-drawer-ban-do"].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.classList.add("an");
    });
    if (st.banDoHienTai !== "dong_co" && typeof B().chuyenSangBanDo3D === "function") {
      await B().chuyenSangBanDo3D("dong_co", { ...TOWER_WARP_POS });
    } else if (st.viTri3D) {
      st.viTri3D.x = TOWER_WARP_POS.x;
      st.viTri3D.z = TOWER_WARP_POS.z;
      st.viTri3D.goc = TOWER_WARP_POS.goc;
    }
    toast("🗼 Đã dịch chuyển nhanh tới Tháp Chế Độ Solo!");
    setTimeout(() => openLobby("lobby"), 220);
  }

  // ---------- 11. XUẤT API CÔNG KHAI CHO index.html & ai-guide.js ----------
  window.SOLO_TOWER = {
    TOWER_POS: TOWER_POS_DONG_CO,
    WEEKLY_THEMES,
    WEEKLY_MILESTONES,
    ZZZ_BADGES,
    RESONIA_POOL,
    getWeekNumber,
    getWeeklyInfo,
    ensureWeeklySync,
    hasClaimableMilestones,
    updateHudBadge,
    openLobby,
    closeLobby,
    teleportToTowerAndOpen,
    isRunning,
    shouldUseSmartEndgameAI,
    getOriginalPartyForSave,
    getDamageMultiplier,
    getCritBonus,
    getSpeedMultiplier,
    onAfterPlayerDamage,
    onPlayerSwitchIn,
    onEndOfTurn,
    onFloorVictory,
    onSquadDefeat,
    finishSoloRun
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      ensureDom();
      setTimeout(() => ensureWeeklySync(false), 800);
    });
  } else {
    ensureDom();
    setTimeout(() => ensureWeeklySync(false), 800);
  }
})();
