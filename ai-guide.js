/* ============================================================================
 * OFFLINE SMART POKÉGUIDE ASSISTANT (ai-guide.js) — v1.5.0
 * 100% Cục Bộ • Không API Key • Không gọi mạng ngoài • Glassmorphism HUD
 * Đọc trực tiếp dữ liệu thật từ game (DU_LIEU_QUAI, BANG_KHAC_CHE, DU_LIEU_VAT_PHAM,
 * DU_LIEU_TIEN_HOA, DU_LIEU_BAN_DO, DU_LIEU_XE_HOI, DU_LIEU_NHA_CUA_TOI, TRANG_THAI)
 * ============================================================================ */
(function () {
  "use strict";

  const QUICK_CHIPS = [
    { label: "🛡️ Đội hình tôi ổn chưa?", query: "Đội hình tôi ổn chưa? Nên nâng con nào và mua đồ gì?" },
    { label: "🔥 Bảng khắc hệ", query: "Cho tôi xem bảng khắc hệ chi tiết" },
    { label: "💰 Cày Vàng & BP", query: "Cách cày Vàng, BP và Tinh thể tiến hóa nhanh nhất?" },
    { label: "🚗 Xe & Đua Cầu Biển", query: "Hướng dẫn lái xe 4 chỗ qua Cầu Vượt Biển và Đua Xe Cầu Biển" },
    { label: "✨ Săn Shiny & Bắt quái", query: "Cách săn quái Shiny và bắt Pokémon hiệu quả?" }
  ];

  const FALLBACK_CHIPS = [
    { label: "🛡️ Phân tích đội hình", query: "Đội hình tôi ổn chưa?" },
    { label: "🔥 Lửa sợ hệ nào?", query: "Hệ Lửa sợ hệ nào và khắc hệ gì?" },
    { label: "🏠 Nhà Của Tôi & Tượng 3D", query: "Hướng dẫn nâng cấp Nhà Của Tôi và đặt tượng 3D" },
    { label: "💾 Xuất/Nhập Mã Save", query: "Cách sao lưu bằng Mã Save và file JSON" }
  ];

  let isOpen = false;
  let initialized = false;
  let welcomed = false;

  // ---------- TIỆN ÍCH CHUẨN HÓA TIẾNG VIỆT & TRUY CẬP DỮ LIỆU GAME ----------
  function normVi(str) {
    return String(str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/[^a-z0-9\s_]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function escHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getCtx() {
    const b = window.POKEGUIDE_DATA || {};
    return {
      quaiDb: b.DU_LIEU_QUAI || (typeof DU_LIEU_QUAI !== "undefined" ? DU_LIEU_QUAI : {}),
      heDb: b.DU_LIEU_HE || (typeof DU_LIEU_HE !== "undefined" ? DU_LIEU_HE : {}),
      khacChe: b.BANG_KHAC_CHE || (typeof BANG_KHAC_CHE !== "undefined" ? BANG_KHAC_CHE : {}),
      tienHoaDb: b.DU_LIEU_TIEN_HOA || (typeof DU_LIEU_TIEN_HOA !== "undefined" ? DU_LIEU_TIEN_HOA : {}),
      vatPhamDb: b.DU_LIEU_VAT_PHAM || (typeof DU_LIEU_VAT_PHAM !== "undefined" ? DU_LIEU_VAT_PHAM : {}),
      banDoDb: b.DU_LIEU_BAN_DO || (typeof DU_LIEU_BAN_DO !== "undefined" ? DU_LIEU_BAN_DO : {}),
      xeDb: b.DU_LIEU_XE_HOI || (typeof DU_LIEU_XE_HOI !== "undefined" ? DU_LIEU_XE_HOI : {}),
      nhaDb: b.DU_LIEU_NHA_CUA_TOI || (typeof DU_LIEU_NHA_CUA_TOI !== "undefined" ? DU_LIEU_NHA_CUA_TOI : {}),
      state: b.getState ? b.getState() : (typeof TRANG_THAI !== "undefined" ? TRANG_THAI : null)
    };
  }

  function safeSfx(name) {
    try {
      if (typeof window.AudioEngine !== "undefined" && typeof window.AudioEngine.playSfx === "function") {
        window.AudioEngine.playSfx(name);
      } else if (typeof phatAmThanh === "function") {
        phatAmThanh(name);
      }
    } catch (_) {}
  }

  function fmtHe(heKey, heDb) {
    const h = heDb[heKey];
    return h ? `${h.icon} ${h.ten}` : String(heKey || "Thường");
  }

  function getWeaknessesOf(defType, khacChe) {
    const res = [];
    Object.keys(khacChe).forEach(atk => {
      if (khacChe[atk] && khacChe[atk][defType] > 1.05) res.push(atk);
    });
    return res;
  }

  function getStrengthsOf(atkType, khacChe) {
    const res = [];
    const row = khacChe[atkType] || {};
    Object.keys(row).forEach(def => {
      if (row[def] > 1.05) res.push(def);
    });
    return res;
  }

  function getResistsOf(defType, khacChe) {
    const res = [];
    Object.keys(khacChe).forEach(atk => {
      if (khacChe[atk] && khacChe[atk][defType] < 0.95) res.push(atk);
    });
    return res;
  }

  function formatMs(ms) {
    if (!(typeof ms === "number" && ms > 0)) return null;
    const totalCs = Math.floor(ms / 10);
    const cs = totalCs % 100;
    const totalSec = Math.floor(totalCs / 100);
    const sec = totalSec % 60;
    const min = Math.floor(totalSec / 60);
    return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
  }

  // ---------- 1) TRA CỨU POKÉMON CỤ THỂ ----------
  function findMentionedPokemon(qNorm, quaiDb) {
    const entries = Object.keys(quaiDb).map(id => {
      const m = quaiDb[id];
      return {
        id,
        data: m,
        tenNorm: normVi(m.ten),
        idNorm: normVi(id.replace(/_/g, " "))
      };
    });
    // Ưu tiên tên dài hơn trước để không nhận nhầm tên con bậc 1 với bậc 2/3
    entries.sort((a, b) => b.tenNorm.length - a.tenNorm.length);
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (!e.tenNorm) continue;
      const reTen = new RegExp(`(?:^|\\s)${e.tenNorm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|\\s)`);
      if (reTen.test(qNorm) || qNorm.includes(e.tenNorm) || (e.idNorm.length >= 4 && qNorm.includes(e.idNorm))) {
        return e;
      }
    }
    return null;
  }

  function buildPokemonAnswer(found, ctx) {
    const { id, data: m } = found;
    const { heDb, khacChe, tienHoaDb, quaiDb, state } = ctx;
    const weak = getWeaknessesOf(m.he, khacChe);
    const strong = getStrengthsOf(m.he, khacChe);
    const resist = getResistsOf(m.he, khacChe);
    const rareMap = { thuong: "Thường", hiem: "Hiếm", cuc_hiem: "Cực hiếm", sieu_hiem: "Siêu hiếm", huyen_thoai: "Huyền thoại" };

    const lines = [
      `<strong>${escHtml(m.emoji || "🐾")} ${escHtml(m.ten)}</strong> — Hệ <strong>${escHtml(fmtHe(m.he, heDb))}</strong> (${escHtml(rareMap[m.doHiem] || m.doHiem || "Thường")})`,
      `📊 <strong>Chỉ số gốc:</strong> HP <b>${m.hp}</b> • Công <b>${m.tanCong}</b> • Thủ <b>${m.phongThu}</b> • Tốc <b>${m.tocDo}</b>`,
    ];

    if (m.noiTai && m.noiTai.ten) {
      lines.push(`✨ <strong>Nội tại (${escHtml(m.noiTai.ten)}):</strong> ${escHtml(m.noiTai.moTa || "")}`);
    }

    lines.push(
      `⚠️ <strong>Sợ hệ (nhận 1.5× ST):</strong> ${weak.length ? weak.map(t => `<b>${escHtml(fmtHe(t, heDb))}</b>`).join(", ") : "Không bị khắc hệ nào"}`,
      `⚔️ <strong>Khắc chế mạnh (gây 1.5× ST):</strong> ${strong.length ? strong.map(t => `<b>${escHtml(fmtHe(t, heDb))}</b>`).join(", ") : "Đánh cân bằng 1×"}`
    );
    if (resist.length) {
      lines.push(`🛡️ <strong>Kháng tốt (chỉ nhận 0.5× ST):</strong> ${resist.map(t => escHtml(fmtHe(t, heDb))).join(", ")}`);
    }

    // Tiến hóa
    const evo = tienHoaDb[id];
    if (evo && quaiDb[evo.thanhId]) {
      lines.push(`🧬 <strong>Tiến hóa:</strong> Lên <b>${escHtml(quaiDb[evo.thanhId].ten)}</b> ở <b>Lv.${evo.capCan}</b> (hoặc dùng Đá Tiến Hóa).`);
    } else {
      const preId = Object.keys(tienHoaDb).find(k => tienHoaDb[k] && tienHoaDb[k].thanhId === id);
      if (preId && quaiDb[preId]) {
        lines.push(`🧬 <strong>Dạng tiến hóa cao</strong> từ <b>${escHtml(quaiDb[preId].ten)}</b> (mốc Lv.${tienHoaDb[preId].capCan}).`);
      }
    }

    // Kiểm tra đội hình thực tế của người chơi
    if (state && Array.isArray(state.doiHinh) && state.doiHinh.length) {
      const ownedInParty = state.doiHinh.filter(q => q && q.id === id);
      if (ownedInParty.length) {
        const q = ownedInParty[0];
        const heldName = (q.heldItem && ctx.vatPhamDb[q.heldItem]) ? ctx.vatPhamDb[q.heldItem].ten : "Chưa đeo đồ";
        lines.push(`🎒 <strong>Trong đội của bạn:</strong> ${q.laAnhKim ? "✨ Shiny " : ""}${escHtml(q.ten)} đang ở <b>Lv.${q.cap}</b> (HP ${q.hpHienTai}/${q.hpToiDa} • Trang bị: ${escHtml(heldName)}).`);
      }
      const counters = state.doiHinh.filter(q => q && !q.isEgg && weak.includes(q.he));
      if (counters.length) {
        lines.push(`💡 <strong>Khắc tinh trong đội bạn:</strong> Hãy tung <b>${counters.map(c => `${escHtml(c.ten)} (Lv.${c.cap})`).join(", ")}</b> ra để áp đảo ${escHtml(m.ten)}!`);
      } else if (weak.length) {
        const pcCounters = (state.pcStorage || []).filter(q => q && !q.isEgg && weak.includes(q.he)).slice(0, 2);
        if (pcCounters.length) {
          lines.push(`💻 <strong>Gợi ý từ Kho PC:</strong> Bạn đang có <b>${pcCounters.map(c => `${escHtml(c.ten)} Lv.${c.cap}`).join(", ")}</b> khắc chế tốt ${escHtml(m.ten)}!`);
        } else {
          lines.push(`💡 <strong>Mẹo:</strong> Đội hình hiện tại chưa có hệ ${weak.map(t => escHtml(fmtHe(t, heDb))).join("/")} để khắc chế ${escHtml(m.ten)} — hãy thu phục thêm một con hệ này!`);
        }
      }
    }

    return {
      html: lines.join("<br>"),
      chips: [
        { label: "🛡️ Phân tích đội hình", query: "Đội hình tôi ổn chưa?" },
        { label: "🔥 Bảng khắc hệ", query: "Bảng khắc hệ" }
      ]
    };
  }

  // ---------- 2) PHÂN TÍCH ĐỘI HÌNH THỰC TẾ ----------
  function buildTeamAnalysisAnswer(ctx) {
    const { state, heDb, khacChe, tienHoaDb, quaiDb, vatPhamDb } = ctx;
    if (!state || !Array.isArray(state.doiHinh) || state.doiHinh.length === 0) {
      return {
        html: "🎒 Bạn chưa bắt đầu hành trình hoặc chưa có Pokémon trong đội. Hãy vào game chọn Pokémon khởi đầu để tôi phân tích đội hình thật của bạn nhé!",
        chips: QUICK_CHIPS.slice(1, 4)
      };
    }

    const party = state.doiHinh.filter(q => q && !q.isEgg);
    const pc = Array.isArray(state.pcStorage) ? state.pcStorage.filter(q => q && !q.isEgg) : [];
    const lines = [`🛡️ <strong>Phân Tích Đội Hình Ra Trận (${party.length}/3 Pokémon)</strong>`];

    const weakCount = {};
    const typesInParty = new Set();
    let minLv = 999, maxLv = 0;
    let lowestMon = null;
    const evoCandidates = [];
    const awakenCandidates = [];
    const noItemMons = [];

    party.forEach((q, idx) => {
      typesInParty.add(q.he);
      if (q.cap < minLv) { minLv = q.cap; lowestMon = q; }
      if (q.cap > maxLv) maxLv = q.cap;
      const held = q.heldItem && vatPhamDb[q.heldItem] ? vatPhamDb[q.heldItem].ten : null;
      if (!held) noItemMons.push(q);
      const evo = tienHoaDb[q.id];
      if (evo && quaiDb[evo.thanhId]) {
        evoCandidates.push({ q, target: quaiDb[evo.thanhId].ten, capCan: evo.capCan, thieu: Math.max(0, evo.capCan - q.cap) });
      }
      if (q.cap >= 45 && !q.isAwakened) awakenCandidates.push(q);

      getWeaknessesOf(q.he, khacChe).forEach(w => {
        weakCount[w] = (weakCount[w] || 0) + 1;
      });

      lines.push(
        `${idx + 1}. <b>${q.laAnhKim ? "✨ " : ""}${escHtml(q.ten)}</b> (Lv.${q.cap} • ${escHtml(fmtHe(q.he, heDb))}) — ${held ? `🎒 ${escHtml(held)}` : "<i>Chưa đeo trang bị</i>"}`
      );
    });

    // Đánh giá lỗ hổng khắc hệ
    const bigWeaknesses = Object.entries(weakCount).filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]);
    if (bigWeaknesses.length > 0) {
      const wTxt = bigWeaknesses.map(([t, c]) => `<b>${escHtml(fmtHe(t, heDb))}</b> (${c}/${party.length} con bị khắc)`).join(", ");
      lines.push(`⚠️ <strong>Lỗ hổng đội hình:</strong> Đội bạn đang cùng sợ ${wTxt}!`);
      const needCounter = bigWeaknesses[0][0];
      const bestCounterTypes = getWeaknessesOf(needCounter, khacChe);
      if (bestCounterTypes.length) {
        const pcMatch = pc.find(m => bestCounterTypes.includes(m.he));
        if (pcMatch) {
          lines.push(`💻 <strong>Gợi ý đổi Kho PC:</strong> Đưa <b>${escHtml(pcMatch.ten)}</b> (Lv.${pcMatch.cap} • ${escHtml(fmtHe(pcMatch.he, heDb))}) vào đội để vá lỗ hổng ngay!`);
        } else {
          lines.push(`💡 <strong>Khuyên dùng:</strong> Hãy thu phục thêm Pokémon hệ <b>${bestCounterTypes.map(t => escHtml(fmtHe(t, heDb))).join(" hoặc ")}</b> để cân bằng.`);
        }
      }
    } else if (party.length >= 3 && typesInParty.size >= 3) {
      lines.push(`✅ <strong>Cân bằng hệ tuyệt vời!</strong> 3 Pokémon mang 3 hệ khác nhau, không bị chung điểm yếu lớn.`);
    } else if (party.length < 3) {
      lines.push(`📌 Đội hình mới có <b>${party.length}/3</b> chỗ — hãy thu phục thêm Pokémon (hoặc lấy từ Kho PC) để đủ bộ 3 chiến thuật!`);
    }

    // Gợi ý tiến hóa / nâng cấp
    if (evoCandidates.length) {
      evoCandidates.sort((a, b) => a.thieu - b.thieu);
      const top = evoCandidates[0];
      lines.push(top.thieu <= 0
        ? `🧬 <strong>Ưu tiên tiến hóa ngay:</strong> <b>${escHtml(top.q.ten)}</b> đã đủ mốc lên <b>${escHtml(top.target)}</b>! Hãy luyện thêm 1 trận hoặc dùng <b>Đá Tiến Hóa / Tinh Thể Tiến Hóa</b>.`
        : `🧬 <strong>Nên ưu tiên nâng:</strong> <b>${escHtml(top.q.ten)}</b> chỉ còn cách <b>${top.thieu} cấp</b> nữa là tiến hóa lên <b>${escHtml(top.target)}</b> (Lv.${top.capCan})!`);
    } else if (awakenCandidates.length) {
      lines.push(`🌠 <strong>Thức Tỉnh:</strong> <b>${escHtml(awakenCandidates[0].ten)}</b> đã gần/đủ Lv.50 — hãy tới <b>Đền Thức Tỉnh</b> dùng Tinh Thạch Thức Tỉnh để mở khóa sức mạnh tối thượng!`);
    }

    // Gợi ý mua đồ trong Cửa Hàng
    const shopHints = [];
    const lead = party[0];
    const ngocMap = { lua: "Ngọc Hỏa Diễm (1.800🪙)", nuoc: "Ngọc Thủy Triều (1.800🪙)", co: "Ngọc Thảo Mộc (1.800🪙)", dien: "Ngọc Lôi Điện (1.800🪙)" };
    if (lead && !lead.heldItem && ngocMap[lead.he]) {
      shopHints.push(`<b>${ngocMap[lead.he]}</b> (+20% ST hệ cho ${escHtml(lead.ten)})`);
    }
    if (maxLv - minLv >= 4 && lowestMon) {
      shopHints.push(`<b>Chuông Chia EXP / Exp. Share (3.000🪙)</b> đeo cho <b>${escHtml(lowestMon.ten)}</b> bắt kịp cấp`);
    }
    if (noItemMons.length > 0) {
      shopHints.push(`<b>Dây Đai Sinh Tồn / Focus Sash (2.000🪙)</b> chống sốc sát thương Boss hoặc <b>Trái Thừa / Leftovers (2.500🪙)</b> hồi máu mỗi lượt`);
    }
    if (shopHints.length) {
      lines.push(`🏪 <strong>Gợi ý mua tại Cửa Hàng</strong> (Bạn đang có <b>${(state.vang || 0).toLocaleString("vi-VN")} 🪙</b>): ${shopHints.join("; ")}.`);
    }

    return {
      html: lines.join("<br>"),
      chips: [
        { label: "💰 Cách cày Vàng & BP", query: "Cách cày Vàng và BP nhanh?" },
        { label: "🔥 Bảng khắc hệ", query: "Bảng khắc hệ" },
        { label: "✨ Cách săn Shiny", query: "Cách bắt quái Shiny?" }
      ]
    };
  }

  // ---------- 3) HỎI ĐÁP BẢNG KHẮC HỆ ----------
  function buildTypeChartAnswer(qNorm, ctx) {
    const { heDb, khacChe } = ctx;
    const typeAliases = [
      { key: "lua", words: ["lua", "hoa", "fire"] },
      { key: "nuoc", words: ["nuoc", "thuy", "water", "he bang"] },
      { key: "co", words: ["co", "la", "thao", "moc", "grass"] },
      { key: "dien", words: ["dien", "set", "loi", "electric"] },
      { key: "dat", words: ["dat", "da", "nham", "ground", "rock"] },
      { key: "thuong", words: ["thuong", "normal"] }
    ];
    let targetType = null;
    if (!/\b(bang khac he|bang he|toan bo)\b/.test(qNorm)) {
      for (let i = 0; i < typeAliases.length; i++) {
        const ta = typeAliases[i];
        if (ta.words.some(w => new RegExp(`(?:^|\\s)${w}(?:$|\\s)`).test(qNorm))) {
          targetType = ta.key;
          break;
        }
      }
    }

    if (targetType && khacChe[targetType]) {
      const weak = getWeaknessesOf(targetType, khacChe);
      const strong = getStrengthsOf(targetType, khacChe);
      const resist = getResistsOf(targetType, khacChe);
      return {
        html: [
          `⚖️ <strong>Chi Tiết Hệ ${escHtml(fmtHe(targetType, heDb))}</strong>`,
          `• ⚔️ <strong>Khắc mạnh (1.5× ST):</strong> ${strong.length ? strong.map(t => `<b>${escHtml(fmtHe(t, heDb))}</b>`).join(", ") : "Đánh cân bằng 1× với mọi hệ"}`,
          `• ⚠️ <strong>Sợ hệ (nhận 1.5× ST):</strong> ${weak.length ? weak.map(t => `<b>${escHtml(fmtHe(t, heDb))}</b>`).join(", ") : "Không bị khắc hệ nào"}`,
          `• 🛡️ <strong>Kháng tốt (nhận 0.5× ST):</strong> ${resist.length ? resist.map(t => escHtml(fmtHe(t, heDb))).join(", ") : "Không có"}`,
          `💡 <i>Mẹo: Chiêu cùng hệ với Pokémon ra đòn còn được cộng thêm thưởng cùng hệ (STAB)!</i>`
        ].join("<br>"),
        chips: [
          { label: "🔥 Toàn bộ bảng khắc hệ", query: "Xem toàn bộ bảng khắc hệ" },
          { label: "🛡️ Phân tích đội hình", query: "Đội hình tôi ổn chưa?" }
        ]
      };
    }

    const rows = ["lua", "nuoc", "co", "dien", "dat", "thuong"].map(t => {
      const st = getStrengthsOf(t, khacChe);
      const wk = getWeaknessesOf(t, khacChe);
      return `• <b>${escHtml(fmtHe(t, heDb))}</b>: Khắc ${st.length ? st.map(x => escHtml(fmtHe(x, heDb))).join(", ") : "—"} | Sợ ${wk.length ? wk.map(x => escHtml(fmtHe(x, heDb))).join(", ") : "Không"}`;
    });
    return {
      html: `⚖️ <strong>Bảng Khắc Hệ Chuẩn (Sát thương 1.5× / Kháng 0.5×)</strong><br>${rows.join("<br>")}<br>💡 <i>Bạn có thể hỏi riêng từng hệ như "Lửa sợ gì?" hoặc hỏi trực tiếp tên Pokémon!</i>`,
      chips: [
        { label: "🛡️ Đội hình tôi ổn chưa?", query: "Đội hình tôi ổn chưa?" },
        { label: "✨ Mẹo săn Shiny", query: "Cách săn quái Shiny?" }
      ]
    };
  }

  // ---------- 4) TÀI NGUYÊN, XE HƠI, ĐUA CẦU BIỂN, NHÀ, P2P, SAVE ----------
  function buildResourceAnswer(ctx) {
    const st = ctx.state || {};
    const vang = (st.vang || 0).toLocaleString("vi-VN");
    const bp = (st.battlePoints || 0).toLocaleString("vi-VN");
    return {
      html: [
        `💰 <strong>Cẩm Nang Cày Vàng, BP &amp; Tinh Thể Tiến Hóa</strong>`,
        `📊 Hiện bạn có: <b>${vang} 🪙 Vàng</b> • <b>${bp} 💠 BP</b>`,
        `• <b>Kiếm Vàng nhanh:</b> Đấu <b>Huấn Luyện Viên</b> trên bản đồ, săn <b>Zombie Ban Đêm (19:00–05:00)</b>, thắng <b>PvP 3v3 P2P (+450 🪙)</b>, hoàn thành <b>Đua Xe Cầu Biển (+300~450 🪙 + 1 🎟️ Vé Gacha)</b>, đeo <b>Bùa May Mắn (x2 Vàng)</b> hoặc vào <b>Kho PC → 🧹 Bán nhanh Common</b>!`,
        `• <b>Kiếm BP (Battle Points):</b> Chinh phục <b>🏰 Tháp Chiến Đấu</b> tại Đồng Cỏ và thắng <b>PvP 3v3 P2P (+80 BP)</b>. Dùng BP đổi Master Ball, Kẹo Tăng Cấp, Đá Thức Tỉnh & Thuốc Đột Biến Shiny.`,
        `• <b>Tiến Hóa & Thức Tỉnh:</b> Mở rương kho báu, săn Thủ Lĩnh & Đền Thức Tỉnh ở mỗi Map để gom <b>Mảnh Linh Hồn, Tinh Thạch Hệ, Đá Tiến Hóa & Tinh Thể Thức Tỉnh</b>!`
      ].join("<br>"),
      chips: [
        { label: "🚗 Xe hơi & Đua Cầu Biển", query: "Hướng dẫn xe hơi và Đua Xe Cầu Biển" },
        { label: "🏠 Nhà Của Tôi", query: "Hướng dẫn Nhà Của Tôi" },
        { label: "🛡️ Đội hình tôi ổn chưa?", query: "Đội hình tôi ổn chưa?" }
      ]
    };
  }

  function buildVehicleRaceAnswer(ctx) {
    const st = ctx.state || {};
    const xh = st.xeHoi || {};
    const ownedCount = xh.soHuu ? Object.keys(xh.soHuu).length : 0;
    const nh = st.nhaCuaToi || {};
    const bestStr = formatMs(nh.raceBestMs);
    const bossCnt = Array.isArray(st.thuLinhDaHa) ? st.thuLinhDaHa.length : 0;
    return {
      html: [
        `🚗 <strong>Xe Hơi 4 Chỗ Mui Trần &amp; Đua Xe Cầu Vượt Biển 3D</strong>`,
        `📊 Tiến độ của bạn: Đang sở hữu <b>${ownedCount}/4 xe</b> • Đã hạ <b>${bossCnt}/6 Boss</b>${bestStr ? ` • 🏁 Kỷ lục Đua Cầu: <b>${bestStr}</b>` : ""}`,
        `• <b>Mua &amp; Lái Xe:</b> Ghé <b>🚘 Showroom Xe Hơi</b> (Đồng Cỏ) mua xe 4 chỗ. Bấm <b>F</b> (hoặc nút Lên/Xuống xe) để lái; giữ <b>Shift</b> tăng tốc, bấm <b>C</b> bấm còi. Khi xuống xe, xe đậu độc lập tại chỗ để bạn quay lại lái tiếp!`,
        `• <b>Qua Cầu Vượt Biển sang Map mới:</b> Cần <b>hạ Boss Map hiện tại</b> VÀ <b>ngồi lái xe</b> để mở rào chắn năng lượng, sau đó tự lái xe xuyên 120m cầu vượt biển tới cổng đích.`,
        `• <b>🏁 Đua Xe Cầu Biển:</b> Ngồi trên xe tới đầu Cầu Vượt Biển và bấm <b>"🏁 Bắt đầu Đua Xe Cầu Biển"</b> để đếm ngược <b>3-2-1-GO!</b>, bấm giờ <code>00:00.00</code>, cán vạch <b>🏁 FINISH</b> nổ pháo hoa và nhận <b>Vàng + 🎟️ Vé Quay Gacha</b>!`
      ].join("<br>"),
      chips: [
        { label: "🏠 Nhà Của Tôi & Tủ Cúp", query: "Hướng dẫn Nhà Của Tôi" },
        { label: "🤝 Chơi chung P2P", query: "Hướng dẫn PvP 3v3 và Trao Đổi P2P" }
      ]
    };
  }

  function buildHouseAnswer(ctx) {
    const st = ctx.state || {};
    const nh = st.nhaCuaToi || { cap: 1, statues: [] };
    const lv = Math.max(1, Math.min(5, nh.cap || 1));
    const curCfg = ctx.nhaDb[lv] || { ten: "Nhà Gỗ Nhỏ Khởi Đầu", bieuTuong: "🛖" };
    const nextCfg = ctx.nhaDb[lv + 1];
    const maxStatues = lv >= 3 ? 6 : (lv === 2 ? 4 : 3);
    const placed = Array.isArray(nh.statues) ? nh.statues.filter(Boolean).length : 0;
    return {
      html: [
        `🏠 <strong>Nhà Của Tôi (Safe House &amp; Trưng Bày 3D)</strong>`,
        `📊 Nhà hiện tại: <b>${curCfg.bieuTuong} Cấp ${lv}/5 — ${escHtml(curCfg.ten)}</b> (Tượng 3D: <b>${placed}/${maxStatues}</b>)`,
        `• <b>🛏️ Giường Nghỉ Ngơi Miễn Phí:</b> Tương tác giường ngay sân nhà hoặc trong tab An Toàn để hồi <b>100% HP &amp; PP</b> miễn phí + ngủ qua đêm tua sang 06:00 sáng.`,
        `• <b>🗿 Bệ Tượng 3D (3–6 bệ):</b> Vào tab <b>🗿 Tượng 3D</b> đặt tượng Pokémon đã thu phục ra trước sân; bản <b>✨ Shiny</b> tự phát vòng hào quang vàng lấp lánh!`,
        `• <b>🏆 Tủ Cúp &amp; Huy Hiệu:</b> Lưu giữ danh hiệu Đua Xe Cầu Biển, Sổ Quái, PvP P2P, Thợ Săn Shiny và Thủ Lĩnh.`,
        nextCfg
          ? `🔨 <b>Nâng cấp tiếp (Cấp ${lv + 1}):</b> Cần <b>${nextCfg.gia.toLocaleString("vi-VN")} 🪙 Vàng</b> — mở khóa <i>${escHtml(nextCfg.ten)}</i>!`
          : `👑 Bạn đã nâng cấp đạt <b>Dinh Thự Pháo Đài Tối Thượng Cấp 5</b>!`
      ].join("<br>"),
      chips: [
        { label: "💰 Cách cày Vàng", query: "Cách cày Vàng nhanh?" },
        { label: "💾 Xuất/Nhập Mã Save", query: "Cách lưu và chuyển dữ liệu Mã Save JSON" }
      ]
    };
  }

  function buildP2PAnswer() {
    return {
      html: [
        `🌐 <strong>Phòng Chơi Chung P2P — PvP 3v3 &amp; Trao Đổi Pokémon</strong>`,
        `• <b>Vào phòng:</b> Đi tới <b>🌐 Quầy Chơi Chung LAN &amp; Online</b> (mái vòm xanh có chảo vệ tinh giữa quảng trường) → Tạo phòng lấy mã <code>PKM-XXX</code> hoặc gửi Link Mời chơi xuyên mạng Wi-Fi ↔ 4G/5G (hỗ trợ cả thêm Máy AI).`,
        `• <b>🤝 Tương tác gần (≤ 5m):</b> Tiến sát bạn chơi (hoặc bấm nút <b>🤝 PvP/Trade</b> trên thanh LAN HUD) để chọn:`,
        `  1. <b>⚔️ Thách Đấu PvP 3v3:</b> Đấu tay đôi theo lượt bằng 3 Pokémon đầu đội hình, đầy đủ khắc hệ, VFX nguyên tố &amp; Camera Shake — thắng nhận <b>+450 🪙 &amp; +80 💠 BP</b>!`,
        `  2. <b>🔄 Trao Đổi Pokémon:</b> Chọn 1 con từ Đội hình hoặc Kho PC, cả 2 bấm <b>✅ Xác nhận Trao Đổi</b> để hoán đổi trực tiếp, tự cập nhật Sổ Quái và lưu máy ngay!`
      ].join("<br>"),
      chips: [
        { label: "🛡️ Đội hình tôi ổn chưa?", query: "Đội hình tôi ổn chưa?" },
        { label: "🚗 Đua Xe Cầu Biển", query: "Hướng dẫn Đua Xe Cầu Biển" }
      ]
    };
  }

  function buildShinyCatchAnswer(ctx) {
    const st = ctx.state || {};
    const shinyCnt = (st.soSuuTap && Array.isArray(st.soSuuTap.anhKim)) ? st.soSuuTap.anhKim.length : 0;
    return {
      html: [
        `✨ <strong>Bí Kíp Săn Pokémon Shiny (Ánh Kim) &amp; Thu Phục</strong>`,
        `📊 Bộ sưu tập Shiny của bạn: <b>${shinyCnt} loài</b>`,
        `• <b>Tỷ lệ gặp Shiny:</b> Quái thường <b>1%</b>, quái hệ Nước <b>3%</b>, quái Hiếm <b>4%</b>, Cực Hiếm tới <b>15%</b>! Đặc biệt sự kiện ngẫu nhiên <b>✨ Cơn Gió Ánh Kim</b> sẽ <b>nhân đôi (×2)</b> tỷ lệ gặp Shiny kèm nhạc nền lấp lánh.`,
        `• <b>Bắt dễ trúng:</b> Đánh tụt máu quái xuống vùng đỏ/vàng, gây trạng thái <b>Ngủ / Tê liệt</b> rồi ném <b>Bóng Phổ Thông (×1.5)</b>, <b>Bóng Sử Thi (×2.5)</b>, <b>Bóng Huyền Thoại (×4.0)</b> hoặc <b>Master Ball (100%)</b>.`,
        `• <b>Thuốc Đột Biến Shiny:</b> Tích đủ <b>800 BP</b> tại Tháp Chiến Đấu/PvP để đổi Thuốc Đột Biến biến bất kỳ Pokémon yêu thích nào thành bản Shiny vĩnh viễn!`
      ].join("<br>"),
      chips: [
        { label: "🏠 Đặt tượng Shiny 3D", query: "Hướng dẫn Nhà Của Tôi và tượng 3D" },
        { label: "💰 Cách kiếm BP", query: "Cách cày BP nhanh?" }
      ]
    };
  }

  function buildSaveAnswer() {
    return {
      html: [
        `💾 <strong>Lưu Trữ Cục Bộ &amp; Xuất / Nhập Mã Save JSON</strong>`,
        `• <b>Tự động lưu 100% trên máy:</b> Khi chơi trên cùng 1 thiết bị, game tự lưu ngầm vào <b>IndexedDB + localStorage</b> (3 Slot độc lập) ngay sau mỗi sự kiện quan trọng — không cần đăng nhập hay OTP.`,
        `• <b>Chuyển sang máy khác / Sao lưu:</b> Mở <b>Cài đặt (⚙️)</b> hoặc <b>Nhà Của Tôi</b> → bấm <b>📋 Xuất Mã</b> (tạo chuỗi Base64 gọn nhẹ có checksum tự copy) hoặc <b>📥 Tải file .json</b> gửi qua Zalo/Messenger.`,
        `• <b>Khôi phục:</b> Dán chuỗi mã rồi bấm <b>📥 Nhập Mã</b> hoặc bấm <b>📂 Nạp file .json</b> — game tự kiểm tra toàn vẹn dữ liệu và khôi phục nguyên vẹn đội hình, Kho PC, xe 4 chỗ, tượng 3D Nhà Của Tôi và kỷ lục Đua Cầu Biển!`
      ].join("<br>"),
      chips: [
        { label: "🏠 Nhà Của Tôi", query: "Hướng dẫn Nhà Của Tôi" },
        { label: "🛡️ Phân tích đội hình", query: "Đội hình tôi ổn chưa?" }
      ]
    };
  }

  // ---------- BỘ ĐỊNH TUYẾN Ý ĐỊNH THÔNG MINH (100% LOCAL) ----------
  function answerQuestion(rawText) {
    const ctx = getCtx();
    const qNorm = normVi(rawText);
    if (!qNorm) {
      return {
        html: "🤖 Hãy nhập câu hỏi hoặc bấm nhanh một trong các nút gợi ý phía dưới để tôi hỗ trợ ngay nhé!",
        chips: QUICK_CHIPS.slice(0, 4)
      };
    }

    // 1. Chào hỏi nhanh
    if (/^(xin chao|chao|hello|hi|alo|helo|hey)$/.test(qNorm)) {
      const name = (ctx.state && ctx.state.nhanVat && ctx.state.nhanVat.ten) ? ctx.state.nhanVat.ten : "Huấn Luyện Viên";
      return {
        html: `👋 Chào <b>${escHtml(name)}</b>! Tôi là <b>Giáo Sư AI</b> hoạt động 100% cục bộ. Bạn muốn tra cứu Pokémon nào, phân tích đội hình hiện tại hay tìm mẹo cày Vàng / Đua Cầu Biển?`,
        chips: QUICK_CHIPS.slice(0, 4)
      };
    }

    // 2. Tra cứu tên Pokémon cụ thể (ưu tiên cao nhất nếu câu hỏi nêu rõ tên 1 loài!)
    const foundMon = findMentionedPokemon(qNorm, ctx.quaiDb);
    if (foundMon) {
      return buildPokemonAnswer(foundMon, ctx);
    }

    // 3. Bảng khắc hệ / Sợ hệ gì / Khắc hệ gì (ưu tiên trước để không bị trùng từ khóa phụ)
    if (/\b(khac he|bang he|so gi|so he|yeu gi|khac gi|he lua|he nuoc|he co|he dien|he dat|he thuong|lua so|nuoc so|co so|dien so|dat so)\b/.test(qNorm)) {
      return buildTypeChartAnswer(qNorm, ctx);
    }

    // 4. Phân tích & tư vấn đội hình thực tế
    if (/\b(doi hinh|team|on chua|nen nang|nang con nao|tu van|mua do|trang bi|cua hang|shop|cam tay|nen dung con|manh chua|phan tich)\b/.test(qNorm)) {
      return buildTeamAnalysisAnswer(ctx);
    }

    // 5. Lưu trữ / Mã Save / File JSON
    if (/\b(save|luu game|ma save|xuat ma|nhap ma|json|chuyen may|sao luu|khoi phuc|mat du lieu)\b/.test(qNorm)) {
      return buildSaveAnswer();
    }

    // 6. Hỗ trợ câu hỏi gộp nhiều chủ đề (Shiny / Nhà Của Tôi / P2P / Xe & Cầu Biển / Tài nguyên)
    const matchedParts = [];
    const matchedChips = [];
    if (/\b(shiny|anh kim|bat quai|pokeball|bong|gacha|bao hiem|pity|bat pokemon)\b/.test(qNorm)) {
      const r = buildShinyCatchAnswer(ctx); matchedParts.push(r.html); matchedChips.push(...(r.chips || []));
    }
    if (/\b(nha cua toi|nang cap nha|tuong|be tuong|tu cup|huy hieu|giuong|nghi ngoi|safe house)\b/.test(qNorm)) {
      const r = buildHouseAnswer(ctx); matchedParts.push(r.html); matchedChips.push(...(r.chips || []));
    }
    if (/\b(pvp|trao doi|trade|p2p|lan|choi chung|thach dau|phong|ban be|multiplayer)\b/.test(qNorm)) {
      const r = buildP2PAnswer(); matchedParts.push(r.html); matchedChips.push(...(r.chips || []));
    }
    if (/\b(xe hoi|o to|lai xe|showroom|gara|cau vuot bien|dua xe|cau bien|finish|ky luc dua|ve gacha)\b/.test(qNorm)) {
      const r = buildVehicleRaceAnswer(ctx); matchedParts.push(r.html); matchedChips.push(...(r.chips || []));
    }
    if (/\b(vang|tien|bp|battle point|thap chien dau|tien hoa|tinh the|da tien hoa|thuc tinh|cay|farm|zombie|kiem)\b/.test(qNorm)) {
      const r = buildResourceAnswer(ctx); matchedParts.push(r.html); matchedChips.push(...(r.chips || []));
    }
    if (matchedParts.length > 0) {
      const uniqChips = [];
      const seen = new Set();
      matchedChips.forEach(c => { if (c && !seen.has(c.label)) { seen.add(c.label); uniqChips.push(c); } });
      return { html: matchedParts.join("<br><br>"), chips: uniqChips.slice(0, 3) };
    }

    // 11. Fallback lịch sự + gợi ý chủ đề gần nhất (không bao giờ cụt hội thoại)
    const sampleMon = (ctx.state && Array.isArray(ctx.state.doiHinh) && ctx.state.doiHinh[0]) ? ctx.state.doiHinh[0].ten : "Hồ Lửa";
    return {
      html: `🤔 Tôi chưa nhận diện rõ câu hỏi <i>"${escHtml(rawText)}"</i>, nhưng bạn có thể hỏi tên bất kỳ Pokémon nào (ví dụ: <b>"Con ${escHtml(sampleMon)} hệ gì, sợ hệ nào?"</b>) hoặc chọn nhanh 1 chủ đề dưới đây nhé!`,
      chips: [
        { label: `🔍 Hỏi về ${sampleMon}`, query: `Con ${sampleMon} hệ gì, sợ hệ nào?` },
        ...FALLBACK_CHIPS.slice(0, 3)
      ]
    };
  }

  // ---------- GIAO DIỆN GLASSMORPHISM & TƯƠNG TÁC ----------
  function injectStylesAndDom() {
    if (document.getElementById("ai-guide-drawer")) return;

    const style = document.createElement("style");
    style.id = "ai-guide-style-v150";
    style.textContent = `
      .nut-ai-hud-v150 {
        background: linear-gradient(135deg, rgba(14, 165, 233, 0.88), rgba(124, 58, 237, 0.88)) !important;
        border: 1.5px solid rgba(125, 211, 252, 0.85) !important;
        color: #ffffff !important;
        box-shadow: 0 4px 14px rgba(56, 189, 248, 0.35);
      }
      .nut-ai-hud-v150:hover {
        filter: brightness(1.1);
        box-shadow: 0 6px 18px rgba(124, 58, 237, 0.48);
      }
      #ai-guide-drawer {
        position: fixed;
        top: 66px;
        right: 12px;
        bottom: 16px;
        width: min(378px, calc(100vw - 24px));
        max-height: min(620px, calc(100dvh - 82px));
        z-index: 140;
        display: flex;
        flex-direction: column;
        border-radius: 20px;
        background: linear-gradient(160deg, rgba(15, 23, 42, 0.86), rgba(17, 24, 39, 0.90));
        backdrop-filter: blur(16px) saturate(150%);
        -webkit-backdrop-filter: blur(16px) saturate(150%);
        border: 1.5px solid rgba(125, 211, 252, 0.45);
        box-shadow: 0 18px 48px rgba(2, 6, 23, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.14);
        color: #f8fafc;
        overflow: hidden;
        pointer-events: auto;
        transform-origin: top right;
        transition: opacity 0.2s ease, transform 0.2s ease;
      }
      #ai-guide-drawer.an {
        display: none !important;
      }
      .ai-guide-header {
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 11px 14px;
        background: linear-gradient(135deg, rgba(14, 165, 233, 0.26), rgba(124, 58, 237, 0.24));
        border-bottom: 1px solid rgba(148, 163, 184, 0.24);
      }
      .ai-guide-title-wrap {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .ai-guide-title {
        font-size: 14px;
        font-weight: 900;
        color: #e0f2fe;
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .ai-guide-sub {
        font-size: 10.5px;
        color: #86efac;
        font-weight: 700;
      }
      .ai-guide-close {
        width: 32px;
        height: 32px;
        border-radius: 10px;
        border: 1px solid rgba(148, 163, 184, 0.35);
        background: rgba(15, 23, 42, 0.65);
        color: #e2e8f0;
        font-size: 15px;
        font-weight: 800;
        cursor: pointer;
        flex-shrink: 0;
      }
      .ai-guide-close:hover {
        background: rgba(239, 68, 68, 0.35);
        border-color: rgba(248, 113, 113, 0.7);
      }
      .ai-guide-messages {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        padding: 11px 12px;
        display: flex;
        flex-direction: column;
        gap: 9px;
        scroll-behavior: smooth;
      }
      .ai-msg {
        max-width: 94%;
        padding: 9px 11px;
        border-radius: 14px;
        font-size: 12.2px;
        line-height: 1.48;
        word-wrap: break-word;
      }
      .ai-msg.bot {
        align-self: flex-start;
        background: rgba(30, 41, 59, 0.82);
        border: 1px solid rgba(56, 189, 248, 0.3);
        color: #f1f5f9;
        border-bottom-left-radius: 4px;
      }
      .ai-msg.user {
        align-self: flex-end;
        background: linear-gradient(135deg, rgba(2, 132, 199, 0.92), rgba(109, 40, 217, 0.92));
        border: 1px solid rgba(125, 211, 252, 0.5);
        color: #ffffff;
        font-weight: 700;
        border-bottom-right-radius: 4px;
      }
      .ai-msg code {
        background: rgba(15, 23, 42, 0.75);
        padding: 1px 5px;
        border-radius: 5px;
        color: #fde047;
        font-size: 11px;
      }
      .ai-inline-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
        margin-top: 8px;
      }
      .ai-chip-btn {
        padding: 5px 9px;
        border-radius: 999px;
        border: 1px solid rgba(125, 211, 252, 0.45);
        background: rgba(14, 165, 233, 0.16);
        color: #bae6fd;
        font-size: 11px;
        font-weight: 800;
        cursor: pointer;
        transition: background 0.15s ease, transform 0.12s ease;
        white-space: nowrap;
      }
      .ai-chip-btn:hover {
        background: rgba(56, 189, 248, 0.3);
        color: #ffffff;
      }
      .ai-chip-btn:active {
        transform: scale(0.96);
      }
      .ai-guide-quickbar {
        flex-shrink: 0;
        display: flex;
        gap: 5px;
        overflow-x: auto;
        padding: 7px 10px 6px;
        border-top: 1px solid rgba(148, 163, 184, 0.18);
        background: rgba(15, 23, 42, 0.48);
        scrollbar-width: thin;
      }
      .ai-guide-input-row {
        flex-shrink: 0;
        display: flex;
        gap: 7px;
        padding: 9px 10px 10px;
        background: rgba(2, 6, 23, 0.55);
        border-top: 1px solid rgba(148, 163, 184, 0.2);
      }
      #ai-guide-input {
        flex: 1;
        min-width: 0;
        padding: 9px 12px;
        border-radius: 12px;
        border: 1.5px solid rgba(56, 189, 248, 0.45);
        background: rgba(15, 23, 42, 0.9);
        color: #ffffff;
        font-size: 12.5px;
        outline: none;
      }
      #ai-guide-input:focus {
        border-color: #38bdf8;
        box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.25);
      }
      #ai-guide-send {
        flex-shrink: 0;
        padding: 0 15px;
        border-radius: 12px;
        border: none;
        background: linear-gradient(135deg, #0284c7, #7c3aed);
        color: #ffffff;
        font-weight: 900;
        font-size: 12.5px;
        cursor: pointer;
      }
      #ai-guide-send:hover { filter: brightness(1.1); }
      @media (max-width: 640px) {
        #ai-guide-drawer {
          top: 58px;
          right: 8px;
          left: 8px;
          width: auto;
          bottom: 10px;
          max-height: calc(100dvh - 68px);
        }
      }
    `;
    document.head.appendChild(style);

    const drawerHtml = `
      <aside id="ai-guide-drawer" class="an" role="dialog" aria-label="Giáo Sư AI Trợ Lý Game">
        <div class="ai-guide-header">
          <div class="ai-guide-title-wrap">
            <div class="ai-guide-title">🤖 Giáo Sư AI (Trợ Lý Game)</div>
            <div class="ai-guide-sub">⚡ Cục bộ 100% • Đọc dữ liệu đội hình thật • Phím H</div>
          </div>
          <button type="button" id="ai-guide-close" class="ai-guide-close" aria-label="Đóng Trợ Lý AI">✕</button>
        </div>
        <div id="ai-guide-messages" class="ai-guide-messages" aria-live="polite"></div>
        <div id="ai-guide-quickbar" class="ai-guide-quickbar" aria-label="Câu hỏi gợi ý nhanh"></div>
        <form id="ai-guide-form" class="ai-guide-input-row" autocomplete="off">
          <input type="text" id="ai-guide-input" maxlength="140" placeholder="Hỏi tên Pokémon, đội hình, khắc hệ..." aria-label="Nhập câu hỏi cho Giáo Sư AI" />
          <button type="submit" id="ai-guide-send">Gửi</button>
        </form>
      </aside>
    `;
    document.body.insertAdjacentHTML("beforeend", drawerHtml);

    const quickbar = document.getElementById("ai-guide-quickbar");
    if (quickbar) {
      QUICK_CHIPS.forEach(c => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ai-chip-btn";
        btn.textContent = c.label;
        btn.onclick = () => ask(c.query);
        quickbar.appendChild(btn);
      });
    }

    const closeBtn = document.getElementById("ai-guide-close");
    if (closeBtn) closeBtn.onclick = () => close();

    const form = document.getElementById("ai-guide-form");
    const inp = document.getElementById("ai-guide-input");
    if (form) {
      form.onsubmit = (ev) => {
        ev.preventDefault();
        if (!inp) return;
        const text = inp.value.trim();
        if (!text) return;
        inp.value = "";
        ask(text);
      };
    }

    // Chặn tuyệt đối phím WASD/Space/F/M/H lọt xuống game khi đang gõ trong ô chat AI
    if (inp) {
      const stopKeyLeak = (ev) => {
        if (ev.key === "Escape") {
          ev.stopPropagation();
          close();
          return;
        }
        ev.stopPropagation();
      };
      inp.addEventListener("keydown", stopKeyLeak);
      inp.addEventListener("keyup", stopKeyLeak);
      inp.addEventListener("focus", () => {
        if (typeof window.TG3D !== "undefined" && window.TG3D && window.TG3D.phimBam) {
          window.TG3D.phimBam = {};
        }
      });
    }
  }

  function appendMessage(role, htmlContent, chips) {
    const box = document.getElementById("ai-guide-messages");
    if (!box) return;
    const msg = document.createElement("div");
    msg.className = "ai-msg " + (role === "user" ? "user" : "bot");
    msg.innerHTML = htmlContent;
    if (Array.isArray(chips) && chips.length) {
      const wrap = document.createElement("div");
      wrap.className = "ai-inline-chips";
      chips.forEach(ch => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "ai-chip-btn";
        b.textContent = ch.label;
        b.onclick = () => ask(ch.query);
        wrap.appendChild(b);
      });
      msg.appendChild(wrap);
    }
    box.appendChild(msg);
    box.scrollTop = box.scrollHeight;
  }

  function ensureWelcome() {
    if (welcomed) return;
    welcomed = true;
    const ctx = getCtx();
    const st = ctx.state || {};
    const trainer = (st.nhanVat && st.nhanVat.ten) ? st.nhanVat.ten : "Huấn Luyện Viên";
    const mapObj = (st.banDoHienTai && ctx.banDoDb[st.banDoHienTai]) ? ctx.banDoDb[st.banDoHienTai] : null;
    const partyCnt = Array.isArray(st.doiHinh) ? st.doiHinh.filter(q => q && !q.isEgg).length : 0;
    const leadName = (partyCnt > 0 && st.doiHinh[0]) ? st.doiHinh[0].ten : "Hồ Lửa";
    appendMessage(
      "bot",
      `👋 Xin chào <b>${escHtml(trainer)}</b>! Tôi là <b>Giáo Sư AI</b> (chạy 100% cục bộ, không cần mạng).<br>` +
      `📍 Bạn đang ở <b>${escHtml(mapObj ? mapObj.ten : "Đồng Cỏ Khởi Đầu")}</b> với <b>${partyCnt}/3 Pokémon</b> ra trận.<br>` +
      `💡 Hãy bấm 1 nút gợi ý nhanh hoặc thử hỏi: <i>"Con ${escHtml(leadName)} hệ gì, sợ hệ nào?"</i>`
    );
  }

  function ask(text) {
    injectStylesAndDom();
    ensureWelcome();
    safeSfx("bam_nut");
    appendMessage("user", escHtml(text));
    const res = answerQuestion(text);
    appendMessage("bot", res.html, res.chips);
    return res;
  }

  function open() {
    injectStylesAndDom();
    ensureWelcome();
    isOpen = true;
    const drawer = document.getElementById("ai-guide-drawer");
    if (drawer) drawer.classList.remove("an");
    safeSfx("bam_nut");
    if (typeof window.TG3D !== "undefined" && window.TG3D && window.TG3D.phimBam) {
      window.TG3D.phimBam = {};
    }
  }

  function close() {
    isOpen = false;
    const inp = document.getElementById("ai-guide-input");
    if (inp) inp.blur();
    const drawer = document.getElementById("ai-guide-drawer");
    if (drawer) drawer.classList.add("an");
    safeSfx("bam_nut");
  }

  function toggle() {
    if (isOpen) close();
    else open();
  }

  function init() {
    if (initialized) return;
    initialized = true;
    injectStylesAndDom();
    const hudBtn = document.getElementById("nut-hoi-ai-hud");
    if (hudBtn) {
      hudBtn.onclick = () => toggle();
    }
  }

  window.AIGuide = {
    init,
    open,
    close,
    toggle,
    ask,
    isOpen: () => isOpen,
    answerQuestion
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
