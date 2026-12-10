/* ============================================================================
 * OFFLINE SMART POKÉGUIDE ASSISTANT (ai-guide.js) — v1.5.1
 * 100% Cục Bộ • Không API Key • Không gọi mạng ngoài • Glassmorphism HUD
 * Tính năng v1.5.1:
 *  - Trả lời thẳng trọng tâm từ dòng 1, súc tích dễ đọc trên màn hình nhỏ
 *  - Vietnamese NLP + chuẩn hóa viết tắt/từ lóng + Fuzzy Matcher (lệch 1–2 ký tự)
 *  - Trí nhớ ngữ cảnh đa lượt (lastPokemon, lastItem, lastTopic, lastOpponentType)
 *  - So sánh 2 Pokémon 1v1, Giả lập kèo trong trận (In-Battle Advisor), Soi Túi Đồ
 *  - Quick Chips động theo tình huống & Mini-Game Đố Vui kiếm +50 Vàng (anti-spam)
 * ============================================================================ */
(function () {
  "use strict";

  const QUIZ_REWARD_GOLD = 50;
  const QUIZ_COOLDOWN_MS = 45000; // 45s chống farm spam

  let isOpen = false;
  let initialized = false;
  let welcomed = false;
  let activeQuiz = null;
  let quizCooldownUntil = 0;

  // Trí nhớ ngữ cảnh đa lượt trong phiên chat
  const conversationState = {
    lastPokemon: null,       // { id, data }
    lastItem: null,          // { id, data }
    lastTopic: null,         // "pokemon" | "team" | "type" | "resource" | "vehicle" | "house" | "p2p" | "shiny" | "save" | "battle" | "inventory" | "quiz"
    lastType: null,          // "lua" | "nuoc" | ...
    lastOpponentType: null   // hệ đối thủ gần nhất trong trận
  };

  // ---------- 1. CHUẨN HÓA NGÔN NGỮ TIẾNG VIỆT, TỪ LÓNG & FUZZY MATCHER ----------
  const SLANG_MAP = {
    atk: "cong",
    def: "thu",
    spd: "toc",
    speed: "toc",
    mau: "hp",
    dmg: "sat thuong",
    dame: "sat thuong",
    sm: "sat thuong",
    ev: "tien hoa",
    evo: "tien hoa",
    tt: "tinh the",
    gold: "vang",
    coin: "vang",
    car: "xe hoi",
    cb: "cau bien",
    pkb: "bong",
    ball: "bong",
    inv: "tui do",
    bag: "tui do",
    item: "trang bi",
    eq: "trang bi",
    vs: "vs"
  };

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

  function expandSlang(qNorm) {
    if (!qNorm) return "";
    return qNorm
      .split(" ")
      .map(tok => SLANG_MAP[tok] || tok)
      .join(" ");
  }

  function escHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    const al = a.length, bl = b.length;
    if (!al) return bl;
    if (!bl) return al;
    if (Math.abs(al - bl) > 2) return 99;
    let prev = new Array(bl + 1);
    let curr = new Array(bl + 1);
    for (let j = 0; j <= bl; j++) prev[j] = j;
    for (let i = 1; i <= al; i++) {
      curr[0] = i;
      let rowMin = i;
      for (let j = 1; j <= bl; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
        curr[j] = val;
        if (val < rowMin) rowMin = val;
      }
      if (rowMin > 2) return 99;
      const tmp = prev; prev = curr; curr = tmp;
    }
    return prev[bl];
  }

  const STOP_PHRASES = new Set([
    "cho toi", "xem bang", "he gi", "so gi", "so he", "con nao", "la gi", "o dau",
    "lam sao", "cach nao", "doi hinh", "tui do", "cua hang", "bao nhieu", "so sanh",
    "tien hoa", "tinh the", "khac he", "bang khac", "nha cua", "cau bien", "dua xe",
    "ma save", "do vui", "trao doi", "co manh", "co on", "on chua", "nen dung", "nen mua"
  ]);

  function findFuzzyEntities(qNorm, dbObj, limit = 2) {
    if (!qNorm || !dbObj) return [];
    const tokens = qNorm.split(" ").filter(Boolean);
    const entries = Object.keys(dbObj).map(id => {
      const data = dbObj[id];
      const tenNorm = normVi(data && data.ten ? data.ten : id);
      const idNorm = normVi(id.replace(/_/g, " "));
      const tenNoSpace = tenNorm.replace(/\s+/g, "");
      const wordsCount = tenNorm.split(" ").filter(Boolean).length;
      return { id, data, tenNorm, idNorm, tenNoSpace, wordsCount };
    }).filter(e => e.tenNorm.length >= 3);

    // Ưu tiên tên dài trước
    entries.sort((a, b) => b.tenNorm.length - a.tenNorm.length);

    const hits = [];
    const usedIds = new Set();

    // Bước 1: Khớp chính xác (substring / word boundary)
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (usedIds.has(e.id)) continue;
      const esc = e.tenNorm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const reExact = new RegExp(`(?:^|\\s)${esc}(?:$|\\s)`);
      const pos = qNorm.indexOf(e.tenNorm);
      if (reExact.test(qNorm) || (e.idNorm.length >= 4 && new RegExp(`(?:^|\\s)${e.idNorm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|\\s)`).test(qNorm))) {
        usedIds.add(e.id);
        hits.push({ id: e.id, data: e.data, dist: 0, pos: pos >= 0 ? pos : 999, len: e.tenNorm.length, exact: true });
      }
    }

    // Bước 2: Tìm kiếm mờ (Fuzzy Levenshtein lệch 1–2 ký tự trên n-gram) nếu chưa đủ số lượng
    if (hits.length < limit) {
      const ngrams = [];
      for (let len = 1; len <= Math.min(4, tokens.length); len++) {
        for (let i = 0; i <= tokens.length - len; i++) {
          const phrase = tokens.slice(i, i + len).join(" ");
          if (phrase.length < 4 || STOP_PHRASES.has(phrase)) continue;
          ngrams.push({ phrase, noSpace: phrase.replace(/\s+/g, ""), pos: i, wc: len });
        }
      }
      const fuzzyCandidates = [];
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        if (usedIds.has(e.id)) continue;
        let bestDist = 99, bestPos = 999;
        const maxAllowed = e.tenNoSpace.length >= 7 ? 2 : 1;
        for (let g = 0; g < ngrams.length; g++) {
          const ng = ngrams[g];
          if (Math.abs(ng.wc - e.wordsCount) > 1) continue;
          const d1 = levenshtein(ng.phrase, e.tenNorm);
          const d2 = levenshtein(ng.noSpace, e.tenNoSpace);
          const d = Math.min(d1, d2);
          const maxLen = Math.max(ng.noSpace.length, e.tenNoSpace.length);
          const sim = 1 - d / Math.max(1, maxLen);
          if (d <= maxAllowed && sim >= 0.72 && d < bestDist) {
            bestDist = d;
            bestPos = ng.pos;
          }
        }
        if (bestDist <= 2) {
          fuzzyCandidates.push({ id: e.id, data: e.data, dist: bestDist, pos: bestPos, len: e.tenNorm.length, exact: false });
        }
      }
      fuzzyCandidates.sort((a, b) => (a.dist - b.dist) || (b.len - a.len) || (a.pos - b.pos));
      for (let i = 0; i < fuzzyCandidates.length && hits.length < limit; i++) {
        const c = fuzzyCandidates[i];
        if (usedIds.has(c.id)) continue;
        // Tránh 2 ứng viên fuzzy đè cùng vị trí token
        if (hits.some(h => !h.exact && Math.abs(h.pos - c.pos) === 0)) continue;
        usedIds.add(c.id);
        hits.push(c);
      }
    }

    // Sắp theo thứ tự xuất hiện tự nhiên trong câu (rất quan trọng cho "A vs B")
    hits.sort((a, b) => (a.pos - b.pos) || (a.dist - b.dist));
    return hits.slice(0, limit);
  }

  // ---------- 2. TRUY CẬP DỮ LIỆU THẬT CỦA GAME ----------
  function getCtx() {
    const b = window.POKEGUIDE_DATA || {};
    const state = b.getState ? b.getState() : (typeof TRANG_THAI !== "undefined" ? TRANG_THAI : null);
    const activeDuel = (typeof window.LAN_MP !== "undefined" && typeof window.LAN_MP.getActiveDuelState === "function")
      ? window.LAN_MP.getActiveDuelState()
      : null;
    return {
      quaiDb: b.DU_LIEU_QUAI || (typeof DU_LIEU_QUAI !== "undefined" ? DU_LIEU_QUAI : {}),
      heDb: b.DU_LIEU_HE || (typeof DU_LIEU_HE !== "undefined" ? DU_LIEU_HE : {}),
      khacChe: b.BANG_KHAC_CHE || (typeof BANG_KHAC_CHE !== "undefined" ? BANG_KHAC_CHE : {}),
      chieuDb: b.DU_LIEU_CHIEU || (typeof DU_LIEU_CHIEU !== "undefined" ? DU_LIEU_CHIEU : {}),
      tienHoaDb: b.DU_LIEU_TIEN_HOA || (typeof DU_LIEU_TIEN_HOA !== "undefined" ? DU_LIEU_TIEN_HOA : {}),
      vatPhamDb: b.DU_LIEU_VAT_PHAM || (typeof DU_LIEU_VAT_PHAM !== "undefined" ? DU_LIEU_VAT_PHAM : {}),
      banDoDb: b.DU_LIEU_BAN_DO || (typeof DU_LIEU_BAN_DO !== "undefined" ? DU_LIEU_BAN_DO : {}),
      thuTuBanDo: b.THU_TU_BAN_DO || (typeof THU_TU_BAN_DO !== "undefined" ? THU_TU_BAN_DO : []),
      xeDb: b.DU_LIEU_XE_HOI || (typeof DU_LIEU_XE_HOI !== "undefined" ? DU_LIEU_XE_HOI : {}),
      nhaDb: b.DU_LIEU_NHA_CUA_TOI || (typeof DU_LIEU_NHA_CUA_TOI !== "undefined" ? DU_LIEU_NHA_CUA_TOI : {}),
      capMaxCoBan: b.CAP_TOI_DA_CO_BAN || 100,
      capMaxDotPha: b.CAP_TOI_DA_DOT_PHA || 120,
      layTranCap: b.layTranCapQuaiV160 || (() => 100),
      soloTowerApi: b.SOLO_TOWER_API || null,
      getActiveMon: b.getActiveMon || (() => (state && Array.isArray(state.doiHinh) ? state.doiHinh.find(q => q && !q.isEgg && q.hpHienTai > 0) || state.doiHinh[0] : null)),
      getNearBridge: b.getNearBridge || (() => (typeof window.BRIDGE_RACE_V140 !== "undefined" ? window.BRIDGE_RACE_V140.nearCau : null)),
      addQuizGold: b.addQuizGold || null,
      activeDuel: (activeDuel && !activeDuel.finished) ? activeDuel : null,
      state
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
    const h = heDb && heDb[heKey];
    return h ? `${h.icon} ${h.ten}` : String(heKey || "Thường");
  }

  function getMult(atkType, defType, khacChe) {
    return (khacChe && khacChe[atkType] && typeof khacChe[atkType][defType] === "number")
      ? khacChe[atkType][defType]
      : 1;
  }

  function getWeaknessesOf(defType, khacChe) {
    const res = [];
    Object.keys(khacChe || {}).forEach(atk => {
      if (khacChe[atk] && khacChe[atk][defType] > 1.05) res.push(atk);
    });
    return res;
  }

  function getStrengthsOf(atkType, khacChe) {
    const res = [];
    const row = (khacChe && khacChe[atkType]) || {};
    Object.keys(row).forEach(def => {
      if (row[def] > 1.05) res.push(def);
    });
    return res;
  }

  function getResistsOf(defType, khacChe) {
    const res = [];
    Object.keys(khacChe || {}).forEach(atk => {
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

  function getBestGemForType(heKey) {
    const map = {
      lua: { id: "ngoc_lua", ten: "Ngọc Hỏa Diễm", gia: "1.800🪙" },
      nuoc: { id: "ngoc_nuoc", ten: "Ngọc Thủy Triều", gia: "1.800🪙" },
      co: { id: "ngoc_co", ten: "Ngọc Thảo Mộc", gia: "1.800🪙" },
      dien: { id: "ngoc_dien", ten: "Ngọc Lôi Điện", gia: "1.800🪙" }
    };
    return map[heKey] || { id: "muscle_band", ten: "Băng Đô Sức Mạnh", gia: "2.800🪙" };
  }

  // ---------- 3. CÁC BỘ TRẢ LỜI TRỌNG TÂM & TÍNH TOÁN CHIẾN THUẬT ----------

  // 3A. Tra cứu Pokémon (trả lời thẳng đúng câu hỏi con: sợ gì / chỉ số / tiến hóa / đeo đồ gì / tổng quan)
  function buildPokemonAnswer(found, qExp, ctx) {
    const { id, data: m } = found;
    const { heDb, khacChe, tienHoaDb, quaiDb, vatPhamDb, state } = ctx;
    conversationState.lastPokemon = { id, data: m };
    conversationState.lastType = m.he;
    conversationState.lastTopic = "pokemon";

    const weak = getWeaknessesOf(m.he, khacChe);
    const strong = getStrengthsOf(m.he, khacChe);
    const resist = getResistsOf(m.he, khacChe);
    const bst = (m.hp || 0) + (m.tanCong || 0) + (m.phongThu || 0) + (m.tocDo || 0);
    const evo = tienHoaDb[id];
    const gem = getBestGemForType(m.he);

    const askWeak = /\b(so gi|so he|yeu gi|khac che no|bi khac|so nao|he nao khac)\b/.test(qExp);
    const askStrong = /\b(khac gi|khac he nao|danh manh|manh voi)\b/.test(qExp);
    const askStats = /\b(chi so|hp|cong|thu|toc|stat|suc manh|tong chi so)\b/.test(qExp);
    const askEvo = /\b(tien hoa|cap may|len dang|evo)\b/.test(qExp);
    const askEquip = /\b(deo|ngoc|trang bi|cam do|item|hop do|mua do)\b/.test(qExp);

    const lines = [];

    // Dòng 1: ĐI THẲNG VÀO ĐÁP ÁN TRỌNG TÂM CÂU HỎI
    if (askWeak && !askStats && !askEvo && !askEquip) {
      lines.push(`⚠️ <strong>${escHtml(m.ten)}</strong> (${escHtml(fmtHe(m.he, heDb))}) sợ: ${weak.length ? weak.map(t => `<b>${escHtml(fmtHe(t, heDb))} (1.5×)</b>`).join(", ") : "<b>Không bị hệ nào khắc</b>"}.`);
      if (resist.length) lines.push(`• 🛡️ Kháng tốt (0.5×): ${resist.map(t => escHtml(fmtHe(t, heDb))).join(", ")}.`);
    } else if (askStrong && !askWeak && !askStats) {
      lines.push(`⚔️ <strong>${escHtml(m.ten)}</strong> (${escHtml(fmtHe(m.he, heDb))}) khắc mạnh: ${strong.length ? strong.map(t => `<b>${escHtml(fmtHe(t, heDb))} (1.5×)</b>`).join(", ") : "<b>Đánh cân bằng 1× mọi hệ</b>"}.`);
      if (weak.length) lines.push(`• ⚠️ Cần tránh: ${weak.map(t => escHtml(fmtHe(t, heDb))).join(", ")} (1.5×).`);
    } else if (askEvo && !askWeak && !askStats) {
      if (evo && quaiDb[evo.thanhId]) {
        lines.push(`🧬 <strong>${escHtml(m.ten)}</strong> tiến hóa thành <b>${escHtml(quaiDb[evo.thanhId].ten)}</b> ở <b>Lv.${evo.capCan}</b> (hoặc dùng <b>Đá Tiến Hóa</b>).`);
      } else {
        const preId = Object.keys(tienHoaDb).find(k => tienHoaDb[k] && tienHoaDb[k].thanhId === id);
        lines.push(preId && quaiDb[preId]
          ? `🧬 <strong>${escHtml(m.ten)}</strong> đã ở dạng tiến hóa cao (từ <b>${escHtml(quaiDb[preId].ten)}</b> Lv.${tienHoaDb[preId].capCan}) — hãy Thức Tỉnh ở <b>Lv.50+</b>.`
          : `🧬 <strong>${escHtml(m.ten)}</strong> không có mốc tiến hóa cấp tiếp theo — hãy tập trung tăng cấp & Thức Tỉnh.`);
      }
    } else if (askEquip) {
      const hasInBag = Boolean(state && state.tuiDo && (state.tuiDo[gem.id] || 0) > 0);
      lines.push(`🎒 Đồ hợp nhất cho <strong>${escHtml(m.ten)}</strong> (${escHtml(fmtHe(m.he, heDb))}): <b>${escHtml(gem.ten)}</b> ${hasInBag ? "(✅ <b>Đang có sẵn trong Túi!</b>)" : `(${gem.gia} tại Cửa Hàng)`}.`);
      lines.push(`• 🥊 Dự phòng: <b>Băng Đô Sức Mạnh</b> (+15% ST) hoặc <b>Dây Đai Sinh Tồn</b> (trụ 1 HP chống Boss).`);
      if ((m.hp || 0) >= 62 || (m.phongThu || 0) >= 28) {
        lines.push(`• 🍎 Chỉ số phòng thủ cao → rất hợp đeo <b>Trái Thừa (Leftovers)</b> hồi máu mỗi lượt.`);
      }
    } else if (askStats && !askWeak) {
      lines.push(`📊 <strong>${escHtml(m.emoji || "🐾")} ${escHtml(m.ten)}</strong> (${escHtml(fmtHe(m.he, heDb))}): HP <b>${m.hp}</b> • Công <b>${m.tanCong}</b> • Thủ <b>${m.phongThu}</b> • Tốc <b>${m.tocDo}</b> (Tổng <b>${bst}</b>).`);
      if (m.noiTai && m.noiTai.ten) lines.push(`• ✨ Nội tại <b>${escHtml(m.noiTai.ten)}</b>: ${escHtml(m.noiTai.moTa || "")}`);
    } else {
      // Tổng quan súc tích (khi hỏi chung "Con X hệ gì, sợ hệ nào?")
      lines.push(`<strong>${escHtml(m.emoji || "🐾")} ${escHtml(m.ten)}</strong> — Hệ <b>${escHtml(fmtHe(m.he, heDb))}</b> • Sợ: ${weak.length ? weak.map(t => `<b>${escHtml(fmtHe(t, heDb))} (1.5×)</b>`).join(", ") : "<b>Không</b>"}.`);
      lines.push(`• 📊 Chỉ số gốc: HP <b>${m.hp}</b> | Công <b>${m.tanCong}</b> | Thủ <b>${m.phongThu}</b> | Tốc <b>${m.tocDo}</b> (Tổng <b>${bst}</b>).`);
      lines.push(`• ⚔️ Khắc mạnh (1.5×): ${strong.length ? strong.map(t => escHtml(fmtHe(t, heDb))).join(", ") : "Cân bằng 1×"}${evo && quaiDb[evo.thanhId] ? ` • 🧬 Tiến hóa: <b>${escHtml(quaiDb[evo.thanhId].ten)}</b> (Lv.${evo.capCan})` : ""}.`);
    }

    // Gợi ý đối chiếu đội hình thật (1 dòng ngắn gọn)
    if (state && Array.isArray(state.doiHinh) && state.doiHinh.length) {
      const own = state.doiHinh.find(q => q && q.id === id);
      if (own && !askWeak) {
        const held = (own.heldItem && vatPhamDb[own.heldItem]) ? vatPhamDb[own.heldItem].ten : "Chưa đeo đồ";
        lines.push(`• 🎒 Đội bạn: <b>Lv.${own.cap}</b> (HP ${own.hpHienTai}/${own.hpToiDa} • ${escHtml(held)}).`);
      }
      if (weak.length && (askWeak || (!askEvo && !askEquip && !askStats))) {
        const teamCounters = state.doiHinh.filter(q => q && !q.isEgg && weak.includes(q.he));
        if (teamCounters.length) {
          lines.push(`• 💡 Đội bạn khắc chế tốt bằng: <b>${teamCounters.map(c => `${escHtml(c.ten)} Lv.${c.cap}`).join(", ")}</b>.`);
        } else {
          const pcCounters = (state.pcStorage || []).filter(q => q && !q.isEgg && weak.includes(q.he)).slice(0, 2);
          if (pcCounters.length) lines.push(`• 💻 Lấy từ Kho PC: <b>${pcCounters.map(c => `${escHtml(c.ten)} Lv.${c.cap}`).join(", ")}</b> khắc hệ 1.5×.`);
        }
      }
    }

    const otherLead = (state && Array.isArray(state.doiHinh))
      ? state.doiHinh.find(q => q && !q.isEgg && q.id !== id)
      : null;
    const chips = [
      { label: `⚠️ Nó sợ hệ gì?`, query: `Nó sợ hệ gì?` },
      { label: `🎒 Đeo đồ nào hợp?`, query: `Đeo ngọc nào hợp cho nó?` }
    ];
    if (otherLead) chips.push({ label: `⚔️ So với ${otherLead.ten}`, query: `So với ${otherLead.ten}` });

    return { html: lines.join("<br>"), chips };
  }

  // 3B. So sánh 2 Pokémon 1v1 ([A] vs [B])
  function buildCompareAnswer(mA, mB, ctx) {
    const { heDb, khacChe } = ctx;
    const a = mA.data, b = mB.data;
    conversationState.lastPokemon = mA;
    conversationState.lastTopic = "pokemon";

    const bstA = (a.hp || 0) + (a.tanCong || 0) + (a.phongThu || 0) + (a.tocDo || 0);
    const bstB = (b.hp || 0) + (b.tanCong || 0) + (b.phongThu || 0) + (b.tocDo || 0);
    const multAB = getMult(a.he, b.he, khacChe);
    const multBA = getMult(b.he, a.he, khacChe);

    const scoreA = (a.tanCong || 20) * multAB * 1.45 + (a.hp || 50) * 0.55 + (a.phongThu || 20) * 0.45 + (a.tocDo || 20) * 0.65;
    const scoreB = (b.tanCong || 20) * multBA * 1.45 + (b.hp || 50) * 0.55 + (b.phongThu || 20) * 0.45 + (b.tocDo || 20) * 0.65;
    const diff = Math.abs(scoreA - scoreB);
    const verdict = diff < 4
      ? `⚖️ Kèo 1v1 cân sức giữa <b>${escHtml(a.ten)}</b> và <b>${escHtml(b.ten)}</b> (phụ thuộc cấp độ & chiêu thức)!`
      : (scoreA > scoreB
          ? `🏆 Kèo 1v1: <b>${escHtml(a.ten)}</b> chiếm ưu thế thắng <b>${escHtml(b.ten)}</b>!`
          : `🏆 Kèo 1v1: <b>${escHtml(b.ten)}</b> chiếm ưu thế thắng <b>${escHtml(a.ten)}</b>!`);

    const cmp = (va, vb) => va > vb ? `<b>${va}</b> vs ${vb}` : (vb > va ? `${va} vs <b>${vb}</b>` : `${va} vs ${vb}`);
    const lines = [
      verdict,
      `• <b>Hệ &amp; Khắc chế:</b> ${escHtml(a.ten)} (${escHtml(fmtHe(a.he, heDb))}) đánh <b>${multAB}×</b> • ${escHtml(b.ten)} (${escHtml(fmtHe(b.he, heDb))}) đánh <b>${multBA}×</b>`,
      `• <b>HP:</b> ${cmp(a.hp, b.hp)} | <b>Công:</b> ${cmp(a.tanCong, b.tanCong)}`,
      `• <b>Thủ:</b> ${cmp(a.phongThu, b.phongThu)} | <b>Tốc:</b> ${cmp(a.tocDo, b.tocDo)}`,
      `• <b>Tổng chỉ số:</b> ${cmp(bstA, bstB)} (${a.tocDo >= b.tocDo ? escHtml(a.ten) : escHtml(b.ten)} ra đòn trước).`
    ];
    return {
      html: lines.join("<br>"),
      chips: [
        { label: `🎒 Đồ hợp ${a.ten}`, query: `Đeo ngọc nào hợp cho ${a.ten}?` },
        { label: `🎒 Đồ hợp ${b.ten}`, query: `Đeo ngọc nào hợp cho ${b.ten}?` }
      ]
    };
  }

  // 3C. Giả lập kèo đấu trong trận (In-Battle Advisor: Wild/Boss/Trainer + PvP 3v3)
  function getActiveBattleContext(ctx) {
    const st = ctx.state;
    if (ctx.activeDuel && Array.isArray(ctx.activeDuel.oppTeam)) {
      const opp = ctx.activeDuel.oppTeam[ctx.activeDuel.oppIdx || 0];
      const activeMe = ctx.activeDuel.myTeam[ctx.activeDuel.myIdx || 0];
      if (opp && activeMe) {
        return { mode: "pvp", opp, activeMe, party: ctx.activeDuel.myTeam };
      }
    }
    if (st && st.manHienTai === "chien_dau" && st.quaiDoiThu) {
      const opp = st.quaiDoiThu;
      const activeMe = ctx.getActiveMon ? ctx.getActiveMon() : (st.doiHinh && st.doiHinh[0]);
      return { mode: st.laTranThuLinh ? "boss" : "wild", opp, activeMe, party: st.doiHinh || [] };
    }
    return null;
  }

  function buildInBattleAdvisorAnswer(ctx) {
    const battle = getActiveBattleContext(ctx);
    const { heDb, khacChe, chieuDb, vatPhamDb } = ctx;
    conversationState.lastTopic = "battle";
    if (!battle) {
      return {
        html: `⚔️ Bạn hiện không ở trong trận chiến. Hãy vào trận (quái hoang dã, Boss hoặc PvP 3v3) rồi bấm <b>🤖 AI</b> để tôi tính chiêu mạnh nhất theo thời gian thực!`,
        chips: [
          { label: "🛡️ Phân tích đội hình", query: "Đội hình tôi ổn chưa?" },
          { label: "🔥 Bảng khắc hệ", query: "Bảng khắc hệ" }
        ]
      };
    }

    const opp = battle.opp;
    const oppType = opp.he || "thuong";
    conversationState.lastOpponentType = oppType;
    if (opp.id && ctx.quaiDb[opp.id]) conversationState.lastPokemon = { id: opp.id, data: ctx.quaiDb[opp.id] };

    const evaluateMon = (mon) => {
      const moves = (Array.isArray(mon.chieu) && mon.chieu.length) ? mon.chieu : ["can"];
      let best = null;
      const heldId = mon.heldItem || null;
      const heldCfg = heldId ? vatPhamDb[heldId] : null;
      const atkStat = Number(mon.tanCong || mon.tc || 25);

      moves.forEach(mvId => {
        const mv = chieuDb[mvId];
        if (!mv) return;
        const pwr = Number(mv.sucManh) || 0;
        if (pwr <= 0) return;
        const ppLeft = (mon.pp && typeof mon.pp[mvId] === "number") ? mon.pp[mvId] : 10;
        if (ppLeft <= 0) return;
        const mult = getMult(mv.he, oppType, khacChe);
        const stab = (mv.he === mon.he) ? 1.15 : 1.0;
        let itemMult = 1.0;
        if (heldId === "muscle_band") itemMult = 1.15;
        else if (heldCfg && heldCfg.tangHe && heldCfg.tangHe === mv.he) itemMult = 1.2;
        const score = Math.round(pwr * mult * stab * itemMult * (atkStat / 25));
        if (!best || score > best.score) {
          best = { mvId, mv, mult, stab, itemMult, score, heldTen: heldCfg ? heldCfg.ten : null };
        }
      });
      const defRisk = getMult(oppType, mon.he || "thuong", khacChe);
      return { mon, best, defRisk };
    };

    const living = battle.party.filter(m => m && !m.isEgg && ((m.hpHienTai ?? m.hp ?? 1) > 0));
    const evals = living.map(evaluateMon).filter(x => x.best);
    evals.sort((a, b) => (b.best.score / Math.max(0.8, b.defRisk)) - (a.best.score / Math.max(0.8, a.defRisk)));

    const activeEval = evals.find(e => e.mon === battle.activeMe || (battle.activeMe && e.mon.id === battle.activeMe.id && e.mon.cap === battle.activeMe.cap && e.mon.hpHienTai === battle.activeMe.hpHienTai)) || evals[0];
    const bestOverall = evals[0];
    const lines = [];

    if (!bestOverall) {
      lines.push(`⚠️ Đội hình không còn chiêu tấn công còn PP — hãy dùng <b>Thuốc hồi máu</b> hoặc đổi Pokémon!`);
    } else if (activeEval && bestOverall === activeEval) {
      const b = activeEval.best;
      lines.push(`⚔️ <b>Tung ngay [${escHtml(b.mv.ten)}]</b> (${escHtml(fmtHe(b.mv.he, heDb))} • <b>${b.mult}× ST</b>${b.itemMult > 1 ? ` + ${escHtml(b.heldTen)}` : ""}) lên <b>${escHtml(opp.ten)}</b>!`);
      if (activeEval.defRisk > 1.05) {
        lines.push(`• ⚠️ Cảnh báo: <b>${escHtml(activeEval.mon.ten)}</b> bị ${escHtml(opp.ten)} khắc hệ <b>1.5×</b> — cân nhắc Phòng thủ hoặc hồi máu.`);
      } else {
        lines.push(`• ✅ Kèo thuận lợi: <b>${escHtml(activeEval.mon.ten)}</b> chỉ nhận <b>${activeEval.defRisk}×</b> từ hệ ${escHtml(fmtHe(oppType, heDb))}.`);
      }
    } else {
      const b = bestOverall.best;
      lines.push(`🔄 <b>Đổi sang ${escHtml(bestOverall.mon.ten)}</b> rồi tung <b>[${escHtml(b.mv.ten)}]</b> (${b.mult}× ST • điểm sát thương <b>${b.score}</b>)!`);
      if (activeEval) {
        lines.push(`• ⚡ Nếu giữ <b>${escHtml(activeEval.mon.ten)}</b> trên sân: dùng <b>[${escHtml(activeEval.best.mv.ten)}]</b> (${activeEval.best.mult}× ST • điểm ${activeEval.best.score}).`);
      }
    }

    const oppWeak = getWeaknessesOf(oppType, khacChe);
    lines.push(`• 🎯 Điểm yếu của <b>${escHtml(opp.ten)}</b> (${escHtml(fmtHe(oppType, heDb))}): ${oppWeak.length ? oppWeak.map(t => `<b>${escHtml(fmtHe(t, heDb))}</b>`).join(", ") : "Không có"}.`);

    return {
      html: lines.join("<br>"),
      chips: [
        { label: `🔍 Chi tiết ${opp.ten}`, query: `Con ${opp.ten} chỉ số bao nhiêu?` },
        { label: "🎒 Soi túi đồ", query: "Soi túi đồ tối ưu trang bị" }
      ]
    };
  }

  // 3D. Soi Túi Đồ & Tối Ưu Trang Bị Tự Động
  function buildInventoryOptimizerAnswer(ctx) {
    const { state, vatPhamDb, heDb, tienHoaDb, quaiDb } = ctx;
    conversationState.lastTopic = "inventory";
    if (!state || !Array.isArray(state.doiHinh) || !state.doiHinh.length) {
      return { html: "🎒 Vào game trước để tôi quét Túi Đồ và Đội Hình thật của bạn nhé!", chips: [] };
    }

    const bag = state.tuiDo || {};
    const nl = state.nguyenLieu || {};
    const party = state.doiHinh.filter(q => q && !q.isEgg);
    const lines = [];
    const recs = [];

    // 1) Tìm vật phẩm trang bị đang có sẵn trong túi (chưa gắn)
    const equipKeys = Object.keys(vatPhamDb).filter(k => vatPhamDb[k].loai === "trang_bi" && (bag[k] || 0) > 0);
    equipKeys.forEach(itemId => {
      const item = vatPhamDb[itemId];
      const qty = bag[itemId];
      let target = null;
      if (item.tangHe) {
        target = party.find(q => q.he === item.tangHe && !q.heldItem) || party.find(q => q.he === item.tangHe);
      } else if (itemId === "exp_share") {
        target = [...party].sort((a, b) => a.cap - b.cap)[0];
      } else if (itemId === "muscle_band") {
        target = [...party].sort((a, b) => (b.tanCong || 0) - (a.tanCong || 0))[0];
      } else if (itemId === "leftovers") {
        target = [...party].sort((a, b) => (b.hpToiDa || 0) - (a.hpToiDa || 0))[0];
      } else {
        target = party.find(q => !q.heldItem) || party[0];
      }
      if (target) {
        recs.push(`• ${item.emoji} <b>${escHtml(item.ten)} (×${qty} sẵn trong túi)</b> → gắn cho <b>${escHtml(target.ten)}</b> (Lv.${target.cap}).`);
      }
    });

    // 2) Vật phẩm nâng cấp sức mạnh có sẵn trong túi (Đá Tiến Hóa, Kẹo Tăng Cấp, Đá Thức Tỉnh, Vé Gacha)
    if ((bag.da_tien_hoa || 0) > 0) {
      const evoMon = party.find(q => tienHoaDb[q.id] && quaiDb[tienHoaDb[q.id].thanhId]);
      recs.push(evoMon
        ? `• 💠 <b>Đá Tiến Hóa (×${bag.da_tien_hoa})</b> → dùng ngay để tiến hóa <b>${escHtml(evoMon.ten)}</b> lên <b>${escHtml(quaiDb[tienHoaDb[evoMon.id].thanhId].ten)}</b>!`
        : `• 💠 Bạn đang giữ <b>×${bag.da_tien_hoa} Đá Tiến Hóa</b> — để dành cho Pokémon chưa đạt bậc cuối.`);
    }
    if ((bag.rare_candy || 0) > 0) {
      const top = [...party].sort((a, b) => b.cap - a.cap)[0];
      recs.push(`• 🍬 <b>Kẹo Tăng Cấp (×${bag.rare_candy})</b> → dùng cho <b>${escHtml(top.ten)}</b> vượt mốc cấp/tiến hóa nhanh.`);
    }
    if ((nl.tinhThachThucTinh || 0) > 0) {
      recs.push(`• 🌠 <b>Tinh Thạch Thức Tỉnh (×${nl.tinhThachThucTinh})</b> → mang tới <b>Đền Thức Tỉnh</b> nâng sao ★ kỹ năng!`);
    }
    if ((bag.ve_gacha || 0) > 0) {
      recs.push(`• 🎟️ <b>Vé Quay Gacha (×${bag.ve_gacha})</b> → ghé <b>Trạm Gacha</b> quay x1 miễn phí!`);
    }

    if (recs.length > 0) {
      lines.push(`🎒 <strong>Tìm thấy ${recs.length} món tối ưu sẵn trong Túi Đồ:</strong>`, ...recs);
    } else {
      lines.push(`🎒 <strong>Túi hiện chưa có trang bị cầm tay trống</strong> (Đang có <b>${(state.vang || 0).toLocaleString("vi-VN")} 🪙</b>):`);
    }

    // Gợi ý mua thêm 1-2 món Cửa Hàng tối ưu nhất cho đội hình hiện tại
    const emptySlotMon = party.find(q => !q.heldItem);
    if (emptySlotMon) {
      const gem = getBestGemForType(emptySlotMon.he);
      if (!(bag[gem.id] > 0)) {
        lines.push(`• 🏪 Nên mua <b>${escHtml(gem.ten)} (${gem.gia})</b> đeo cho <b>${escHtml(emptySlotMon.ten)}</b> (${escHtml(fmtHe(emptySlotMon.he, heDb))}).`);
      }
      if (!(bag.focus_sash > 0) && (state.vang || 0) >= 2000) {
        lines.push(`• 🎗️ Có đủ Vàng mua <b>Dây Đai Sinh Tồn (2.000🪙)</b> để trụ 1 HP đánh Boss.`);
      }
    }

    return {
      html: lines.join("<br>"),
      chips: [
        { label: "🛡️ Phân tích đội hình", query: "Đội hình tôi ổn chưa?" },
        { label: "💰 Cách kiếm Vàng & Tinh thể", query: "Làm sao kiếm Vàng và Tinh thể?" }
      ]
    };
  }

  // 3E. Phân tích đội hình thực tế (ngắn gọn, đi thẳng vào đánh giá & hành động)
  function buildTeamAnalysisAnswer(ctx) {
    const { state, heDb, khacChe, tienHoaDb, quaiDb, vatPhamDb } = ctx;
    conversationState.lastTopic = "team";
    if (!state || !Array.isArray(state.doiHinh) || !state.doiHinh.length) {
      return { html: "🎒 Chưa có Pokémon trong đội hình — hãy bắt đầu hành trình chọn starter trước nhé!", chips: [] };
    }

    const party = state.doiHinh.filter(q => q && !q.isEgg);
    const pc = (state.pcStorage || []).filter(q => q && !q.isEgg);
    const weakCount = {};
    let evoBest = null;
    const bag = state.tuiDo || {};

    party.forEach(q => {
      getWeaknessesOf(q.he, khacChe).forEach(w => { weakCount[w] = (weakCount[w] || 0) + 1; });
      const ev = tienHoaDb[q.id];
      if (ev && quaiDb[ev.thanhId]) {
        const thieu = Math.max(0, ev.capCan - q.cap);
        if (!evoBest || thieu < evoBest.thieu) evoBest = { q, target: quaiDb[ev.thanhId].ten, capCan: ev.capCan, thieu };
      }
    });

    const bigWeak = Object.entries(weakCount).filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]);
    const headline = bigWeak.length
      ? `⚠️ <strong>Đội hình (${party.length}/3) bị hở hệ ${escHtml(fmtHe(bigWeak[0][0], heDb))}</strong> (${bigWeak[0][1]}/${party.length} con cùng sợ).`
      : (party.length < 3
          ? `📌 <strong>Đội hình mới có ${party.length}/3 Pokémon</strong> — nên bổ sung đủ 3 hệ khác nhau!`
          : `✅ <strong>Đội hình 3/3 khá cân bằng</strong>, không bị trùng điểm yếu hệ lớn!`);

    const lines = [headline];
    party.forEach((q, i) => {
      const held = (q.heldItem && vatPhamDb[q.heldItem]) ? vatPhamDb[q.heldItem].ten : "Trống đồ";
      lines.push(`${i + 1}. <b>${q.laAnhKim ? "✨ " : ""}${escHtml(q.ten)}</b> Lv.${q.cap} (${escHtml(fmtHe(q.he, heDb))}) — ${escHtml(held)}`);
    });

    if (bigWeak.length) {
      const counters = getWeaknessesOf(bigWeak[0][0], khacChe);
      const pcPick = pc.find(m => counters.includes(m.he));
      lines.push(pcPick
        ? `• 💻 Vá lỗ hổng ngay: Đổi <b>${escHtml(pcPick.ten)}</b> (Lv.${pcPick.cap}) từ Kho PC vào đội.`
        : `• 💡 Bắt thêm 1 con hệ <b>${counters.map(t => escHtml(fmtHe(t, heDb))).join("/")}</b> để cân bằng.`);
    }
    if (evoBest) {
      lines.push(evoBest.thieu === 0
        ? `• 🧬 <b>${escHtml(evoBest.q.ten)}</b> đã đủ cấp tiến hóa <b>${escHtml(evoBest.target)}</b>!`
        : `• 🧬 Ưu tiên luyện <b>${escHtml(evoBest.q.ten)}</b> (còn <b>${evoBest.thieu} cấp</b> lên <b>${escHtml(evoBest.target)}</b>).`);
    }

    const emptyMon = party.find(q => !q.heldItem);
    if (emptyMon) {
      const gem = getBestGemForType(emptyMon.he);
      const inBag = (bag[gem.id] || 0) > 0;
      lines.push(inBag
        ? `• 🎒 Gắn ngay <b>${escHtml(gem.ten)}</b> có sẵn trong túi cho <b>${escHtml(emptyMon.ten)}</b>!`
        : `• 🏪 Gợi ý Cửa Hàng (${(state.vang || 0).toLocaleString("vi-VN")}🪙): mua <b>${escHtml(gem.ten)} (${gem.gia})</b> cho <b>${escHtml(emptyMon.ten)}</b>.`);
    }

    return {
      html: lines.join("<br>"),
      chips: [
        { label: "🎒 Soi túi đồ tối ưu", query: "Soi túi đồ tối ưu trang bị" },
        { label: "🎯 Đố vui kiếm Vàng", query: "Đố vui" }
      ]
    };
  }

  // 3F. Tra cứu Vật phẩm cụ thể (Fuzzy Item Lookup)
  function buildItemAnswer(foundItem, ctx) {
    const { id, data: it } = foundItem;
    conversationState.lastItem = { id, data: it };
    conversationState.lastTopic = "inventory";
    const qty = (ctx.state && ctx.state.tuiDo && ctx.state.tuiDo[id]) || 0;
    const priceStr = it.gia > 0 ? `<b>${it.gia.toLocaleString("vi-VN")} 🪙</b> (Cửa Hàng)` : (it.giaBp > 0 ? `<b>${it.giaBp} 💠 BP</b> (Tháp Chiến Đấu)` : "Nhận từ sự kiện / Rương / Đua Cầu Biển");
    return {
      html: [
        `${it.emoji || "🎒"} <strong>${escHtml(it.ten)}</strong> — ${escHtml(it.moTa || "")}`,
        `• 💰 Nguồn/Giá: ${priceStr} • Trong túi bạn: <b>×${qty}</b>.`
      ].join("<br>"),
      chips: [
        { label: "🎒 Soi túi đồ tối ưu", query: "Soi túi đồ tối ưu trang bị" },
        { label: "💰 Cách cày Vàng & BP", query: "Cách cày Vàng và BP" }
      ]
    };
  }

  // 3G. Bảng khắc hệ (trọng tâm 1 hệ hoặc toàn bộ)
  function buildTypeChartAnswer(qExp, ctx, forcedType) {
    const { heDb, khacChe } = ctx;
    conversationState.lastTopic = "type";
    const typeAliases = [
      { key: "lua", words: ["lua", "hoa", "fire"] },
      { key: "nuoc", words: ["nuoc", "thuy", "water", "he bang"] },
      { key: "co", words: ["co", "la", "thao", "moc", "grass"] },
      { key: "dien", words: ["dien", "set", "loi", "electric"] },
      { key: "dat", words: ["dat", "da", "nham", "ground", "rock"] },
      { key: "thuong", words: ["thuong", "normal"] }
    ];
    let targetType = forcedType || null;
    if (!targetType && !/\b(bang khac he|bang he|toan bo)\b/.test(qExp)) {
      for (let i = 0; i < typeAliases.length; i++) {
        const ta = typeAliases[i];
        if (ta.words.some(w => new RegExp(`(?:^|\\s)${w}(?:$|\\s)`).test(qExp))) {
          targetType = ta.key;
          break;
        }
      }
    }

    if (targetType && khacChe[targetType]) {
      conversationState.lastType = targetType;
      const weak = getWeaknessesOf(targetType, khacChe);
      const strong = getStrengthsOf(targetType, khacChe);
      const resist = getResistsOf(targetType, khacChe);
      const askWeakOnly = /\b(so gi|so he|yeu gi|bi khac)\b/.test(qExp) && !/\b(khac gi|khac he nao)\b/.test(qExp);
      const askStrongOnly = /\b(khac gi|khac he nao|danh manh)\b/.test(qExp) && !/\b(so gi|so he|yeu gi)\b/.test(qExp);
      if (askWeakOnly) {
        return {
          html: `⚠️ Hệ <b>${escHtml(fmtHe(targetType, heDb))}</b> sợ: ${weak.length ? weak.map(t => `<b>${escHtml(fmtHe(t, heDb))} (1.5×)</b>`).join(", ") : "<b>Không bị hệ nào khắc</b>"}.<br>• 🛡️ Kháng tốt (0.5×): ${resist.length ? resist.map(t => escHtml(fmtHe(t, heDb))).join(", ") : "Không có"}.`,
          chips: [{ label: "🔥 Toàn bộ bảng khắc hệ", query: "Bảng khắc hệ" }, { label: "🎯 Đố vui kiếm Vàng", query: "Đố vui" }]
        };
      }
      if (askStrongOnly) {
        return {
          html: `⚔️ Hệ <b>${escHtml(fmtHe(targetType, heDb))}</b> khắc mạnh: ${strong.length ? strong.map(t => `<b>${escHtml(fmtHe(t, heDb))} (1.5×)</b>`).join(", ") : "<b>Đánh cân bằng 1×</b>"}.<br>• ⚠️ Cần né: ${weak.length ? weak.map(t => escHtml(fmtHe(t, heDb))).join(", ") : "Không"}.`,
          chips: [{ label: "🔥 Toàn bộ bảng khắc hệ", query: "Bảng khắc hệ" }]
        };
      }
      return {
        html: [
          `⚖️ <strong>Hệ ${escHtml(fmtHe(targetType, heDb))}</strong>: Khắc <b>${strong.length ? strong.map(t => escHtml(fmtHe(t, heDb))).join(", ") : "1×"}</b> (1.5×) • Sợ <b>${weak.length ? weak.map(t => escHtml(fmtHe(t, heDb))).join(", ") : "Không"}</b> (1.5×).`,
          `• 🛡️ Kháng tốt (0.5×): ${resist.length ? resist.map(t => escHtml(fmtHe(t, heDb))).join(", ") : "Không"}.`
        ].join("<br>"),
        chips: [{ label: "🔥 Toàn bộ bảng khắc hệ", query: "Bảng khắc hệ" }, { label: "🛡️ Đội hình tôi ổn chưa?", query: "Đội hình tôi ổn chưa?" }]
      };
    }

    const rows = ["lua", "nuoc", "co", "dien", "dat", "thuong"].map(t => {
      const st = getStrengthsOf(t, khacChe);
      const wk = getWeaknessesOf(t, khacChe);
      return `• <b>${escHtml(fmtHe(t, heDb))}</b>: Khắc ${st.length ? st.map(x => escHtml(fmtHe(x, heDb))).join(", ") : "—"} | Sợ ${wk.length ? wk.map(x => escHtml(fmtHe(x, heDb))).join(", ") : "Không"}`;
    });
    return {
      html: `⚖️ <strong>Bảng Khắc Hệ (1.5× ST / 0.5× Kháng):</strong><br>${rows.join("<br>")}`,
      chips: [{ label: "🛡️ Phân tích đội hình", query: "Đội hình tôi ổn chưa?" }, { label: "🎯 Đố vui kiếm Vàng", query: "Đố vui" }]
    };
  }

  // 3H. Tài nguyên (phân tách rõ: Tinh thể / Vàng / BP để trả lời thẳng đúng cái người chơi hỏi!)
  function buildResourceAnswer(qExp, ctx) {
    conversationState.lastTopic = "resource";
    const st = ctx.state || {};
    const vang = (st.vang || 0).toLocaleString("vi-VN");
    const bp = (st.battlePoints || 0).toLocaleString("vi-VN");

    const askCrystal = /\b(tinh the|da tien hoa|thuc tinh|manh linh hon|tinh thach)\b/.test(qExp) && !/\b(vang|bp)\b/.test(qExp);
    const askBpOnly = /\b(bp|battle point|thap chien dau)\b/.test(qExp) && !/\b(vang|tinh the)\b/.test(qExp);

    if (askCrystal) {
      return {
        html: [
          `💎 <strong>Cách kiếm Tinh Thể / Đá Tiến Hóa &amp; Thức Tỉnh:</strong>`,
          `• <b>Rương kho báu &amp; Thủ Lĩnh Map:</b> Rớt <b>Đá Tiến Hóa</b>, <b>Mảnh Linh Hồn</b> &amp; <b>Tinh Thạch Hệ</b>.`,
          `• <b>Tháp Chiến Đấu (250 💠 BP):</b> Đổi trực tiếp <b>Đá Thức Tỉnh</b> cho Pokémon Lv.50+.`,
          `• <b>Đền Thức Tỉnh mỗi Map:</b> Gom đủ Tinh Thạch Hệ + Tinh Thạch Thức Tỉnh để nâng ★1–★5.`
        ].join("<br>"),
        chips: [{ label: "💠 Cách cày BP nhanh", query: "Cách cày BP nhanh?" }, { label: "🎒 Soi túi đồ", query: "Soi túi đồ tối ưu trang bị" }]
      };
    }

    if (askBpOnly) {
      return {
        html: [
          `💠 <strong>Cách kiếm BP nhanh nhất</strong> (Hiện có <b>${bp} BP</b>):`,
          `• <b>🏰 Tháp Chiến Đấu (Đồng Cỏ):</b> Leo tầng thắng liên tiếp nhận lượng BP lớn nhất.`,
          `• <b>⚔️ Đấu PvP 3v3 P2P:</b> Mỗi trận thắng nhận ngay <b>+80 💠 BP</b> + 450 🪙 Vàng.`,
          `• 🎁 Dùng BP đổi <b>Đá Thức Tỉnh (250 BP)</b>, <b>Master Ball (500 BP)</b>, <b>Thuốc Shiny (800 BP)</b>.`
        ].join("<br>"),
        chips: [{ label: "🤝 Hướng dẫn PvP 3v3", query: "Hướng dẫn PvP 3v3" }, { label: "🎯 Đố vui kiếm Vàng", query: "Đố vui" }]
      };
    }

    return {
      html: [
        `💰 <strong>Cách cày Vàng, BP &amp; Tinh Thể nhanh</strong> (Hiện có <b>${vang} 🪙</b> • <b>${bp} 💠 BP</b>):`,
        `• <b>Vàng:</b> Săn <b>Zombie Đêm (19:00–05:00)</b>, <b>Đua Xe Cầu Biển (+300~450🪙 + 1 🎟️ Vé Gacha)</b>, thắng <b>PvP 3v3 (+450🪙)</b>, <b>Bán nhanh Common</b> trong Kho PC &amp; chơi <b>🎯 Đố vui (+50🪙)</b>.`,
        `• <b>BP:</b> Leo <b>🏰 Tháp Chiến Đấu</b> &amp; thắng <b>PvP 3v3 (+80 BP)</b>.`,
        `• <b>Tinh Thể / Đá Tiến Hóa:</b> Mở rương, hạ Thủ Lĩnh Map &amp; đổi BP tại Tháp Chiến Đấu.`
      ].join("<br>"),
      chips: [
        { label: "🎯 Đố vui +50 Vàng", query: "Đố vui" },
        { label: "🚗 Đua Xe Cầu Biển", query: "Mẹo phá kỷ lục Đua Xe Cầu Biển" }
      ]
    };
  }

  function buildVehicleRaceAnswer(qExp, ctx) {
    conversationState.lastTopic = "vehicle";
    const st = ctx.state || {};
    const nh = st.nhaCuaToi || {};
    const xh = st.xeHoi || {};
    const owned = xh.soHuu ? Object.keys(xh.soHuu).length : 0;
    const bestStr = formatMs(nh.raceBestMs);

    if (/\b(ky luc|meo|dua xe|finish|pha ky luc)\b/.test(qExp)) {
      return {
        html: [
          `🏁 <strong>Mẹo phá kỷ lục Đua Xe Cầu Biển 3D</strong>${bestStr ? ` (Kỷ lục hiện tại: <b>${bestStr}</b>)` : ""}:`,
          `• <b>Giữ phím Shift (Tăng tốc)</b> ngay khoảnh khắc đèn chuyển xanh <b>GO!</b> để kích hoạt +28% tốc độ &amp; nhạc Boost.`,
          `• <b>Chạy thẳng làn giữa</b> tránh va lan can gây giảm đà tốc độ trên 108m cầu.`,
          `• <b>Nâng cấp xe tại Showroom:</b> Xe cao cấp có hệ số tốc độ cao hơn hẳn giúp hạ kỷ lục dưới 6 giây &amp; nhận <b>+300~450🪙 + 1 🎟️ Vé Gacha</b>!`
        ].join("<br>"),
        chips: [{ label: "🏠 Xem Tủ Cúp Nhà", query: "Hướng dẫn Nhà Của Tôi" }, { label: "💰 Cách cày Vàng", query: "Cách cày Vàng nhanh?" }]
      };
    }

    return {
      html: [
        `🚗 <strong>Xe 4 Chỗ &amp; Cầu Vượt Biển 3D</strong> (Sở hữu <b>${owned}/4 xe</b>${bestStr ? ` • Kỷ lục: <b>${bestStr}</b>` : ""}):`,
        `• <b>Lái xe:</b> Mua ở <b>Showroom Xe Hơi</b> → bấm <b>F</b> lên/xuống (xe đậu độc lập tại chỗ), <b>Shift</b> tăng tốc, <b>C</b> bấm còi.`,
        `• <b>Qua Cầu sang Map mới:</b> Cần <b>hạ Boss Map hiện tại</b> + <b>đang lái xe</b> để mở rào chắn và chạy hết 120m cầu.`,
        `• <b>🏁 Đua Cầu Biển:</b> Đỗ xe đầu cầu bấm <b>"🏁 Bắt đầu Đua Xe Cầu Biển"</b> (3-2-1-GO!) kiếm <b>Vàng + 🎟️ Vé Quay Gacha</b>.`
      ].join("<br>"),
      chips: [{ label: "🏁 Mẹo phá kỷ lục Đua Xe?", query: "Mẹo phá kỷ lục Đua Xe Cầu Biển" }]
    };
  }

  function buildHouseAnswer(ctx) {
    conversationState.lastTopic = "house";
    const st = ctx.state || {};
    const nh = st.nhaCuaToi || { cap: 1, statues: [] };
    const lv = Math.max(1, Math.min(5, nh.cap || 1));
    const nextCfg = ctx.nhaDb[lv + 1];
    const maxSt = lv >= 3 ? 6 : (lv === 2 ? 4 : 3);
    const placed = Array.isArray(nh.statues) ? nh.statues.filter(Boolean).length : 0;
    return {
      html: [
        `🏠 <strong>Nhà Của Tôi — Cấp ${lv}/5</strong> (Tượng 3D: <b>${placed}/${maxSt}</b>):`,
        `• <b>🛏️ Giường Nghỉ Ngơi:</b> Hồi <b>100% HP &amp; PP miễn phí</b> ngay ngoài hiên hoặc trong tab An Toàn.`,
        `• <b>🗿 Bệ Tượng 3D:</b> Trưng bày 3–6 Pokémon đã bắt (bản <b>✨ Shiny</b> tự phát hào quang vàng 3D).`,
        `• <b>🏆 Tủ Cúp &amp; Nâng cấp:</b> ${nextCfg ? `Cấp ${lv + 1} cần <b>${nextCfg.gia.toLocaleString("vi-VN")} 🪙</b>.` : "Đã đạt tối đa <b>Cấp 5</b>!"}`
      ].join("<br>"),
      chips: [{ label: "💰 Cách cày Vàng", query: "Cách cày Vàng nhanh?" }, { label: "💾 Xuất Mã Save", query: "Cách sao lưu Mã Save JSON" }]
    };
  }

  function buildP2PAnswer() {
    conversationState.lastTopic = "p2p";
    return {
      html: [
        `🌐 <strong>Đấu PvP 3v3 &amp; Trao Đổi Pokémon P2P:</strong>`,
        `• <b>Vào phòng:</b> Tới <b>Quầy Chơi Chung LAN &amp; Online</b> → tạo phòng <code>PKM-XXX</code> hoặc gửi Link Mời (Wi-Fi ↔ 4G/5G).`,
        `• <b>🤝 Tương tác gần (≤ 5m)</b> hoặc bấm <b>🤝 PvP/Trade</b> trên HUD:`,
        `  1. <b>⚔️ PvP 3v3:</b> Đấu 3 Pokémon đầu đội hình — thắng nhận <b>+450 🪙 &amp; +80 💠 BP</b>.`,
        `  2. <b>🔄 Trade P2P:</b> Cả 2 chọn quái từ Đội/Kho PC → bấm <b>✅ Xác nhận Trao Đổi</b>, tự cập nhật Sổ Quái &amp; lưu ngay.`
      ].join("<br>"),
      chips: [{ label: "🛡️ Đội hình tôi ổn chưa?", query: "Đội hình tôi ổn chưa?" }]
    };
  }

  function buildShinyAnswer(ctx) {
    conversationState.lastTopic = "shiny";
    const shinyCnt = (ctx.state && ctx.state.soSuuTap && Array.isArray(ctx.state.soSuuTap.anhKim)) ? ctx.state.soSuuTap.anhKim.length : 0;
    const isWind = Boolean(ctx.state && ctx.state.suKienNgauNhien && ctx.state.suKienNgauNhien.id === "gio_anh_kim" && Date.now() < (ctx.state.suKienNgauNhien.hetHan || 0));
    return {
      html: [
        `✨ <strong>Cách săn Pokémon Shiny nhanh nhất</strong> (Đã có <b>${shinyCnt} loài</b>${isWind ? " • 🌟 <b>Cơn Gió Ánh Kim ĐANG BẬT ×2!</b>" : ""}):`,
        `• <b>Tận dụng sự kiện Cơn Gió Ánh Kim (×2 tỷ lệ Shiny)</b> + tìm bụi cỏ/nước hiếm (quái Cực Hiếm tới <b>15% Shiny</b>).`,
        `• <b>Bắt chắc tay:</b> Rút máu về đỏ, gây <b>Ngủ/Tê liệt</b> rồi ném <b>Bóng Sử Thi (×2.5)</b> / <b>Huyền Thoại (×4.0)</b> / <b>Master Ball (100%)</b>.`,
        `• <b>Đảm bảo 100%:</b> Đổi <b>Thuốc Đột Biến Shiny (800 💠 BP)</b> tại Tháp Chiến Đấu.`
      ].join("<br>"),
      chips: [{ label: "💠 Cách kiếm BP nhanh", query: "Cách cày BP nhanh?" }]
    };
  }

  function buildSaveAnswer() {
    conversationState.lastTopic = "save";
    return {
      html: [
        `💾 <strong>Lưu Game Cục Bộ &amp; Mã Save JSON:</strong>`,
        `• <b>Trên 1 máy:</b> Game tự lưu ngầm tức thì vào <b>IndexedDB + localStorage</b> (3 Slot).`,
        `• <b>Chuyển máy / Dự phòng:</b> Vào <b>Cài đặt (⚙️)</b> hoặc <b>Nhà Của Tôi</b> → bấm <b>📋 Xuất Mã</b> (chuỗi Base64) hoặc <b>📥 Tải file .json</b>.`,
        `• <b>Khôi phục:</b> Dán mã bấm <b>📥 Nhập Mã</b> hoặc <b>📂 Nạp file .json</b> (tự kiểm tra checksum chống lỗi).`
      ].join("<br>"),
      chips: [{ label: "🏠 Nhà Của Tôi", query: "Hướng dẫn Nhà Của Tôi" }]
    };
  }

  // 3I. V160: Tư vấn Endgame Màn 7–10, Qua Map Mới & Trần Cấp Độ Lv.100 / Lv.120
  function buildEndgameMapAnswer(qExp, ctx) {
    conversationState.lastTopic = "endgame";
    const { banDoDb, thuTuBanDo, state, heDb, khacChe, capMaxCoBan, capMaxDotPha } = ctx;
    const party = (state && Array.isArray(state.doiHinh)) ? state.doiHinh.filter(q => q && !q.isEgg) : [];
    const avgLv = party.length ? Math.round(party.reduce((s, q) => s + (q.cap || 1), 0) / party.length) : 1;
    const maxLv = party.length ? Math.max(...party.map(q => q.cap || 1)) : 1;
    const noItemCnt = party.filter(q => !q.heldItem).length;

    // Kiểm tra câu hỏi về Trần cấp độ tối đa
    if (/\b(cap toi da|max level|tran cap|cap 100|cap 120|lv 100|lv 120|dot pha cap)\b/.test(qExp) && !/\b(man 7|man 8|man 9|man 10|map 7|map 8|map 9|map 10|map moi)\b/.test(qExp)) {
      return {
        html: [
          `⭐ <strong>Trần Cấp Độ Tối Đa: Lv.${capMaxCoBan} (Cơ bản) &amp; Lv.${capMaxDotPha} (Đột Phá)!</strong>`,
          `• 🧬 Pokémon đã <b>Tiến Hóa</b>, <b>Thức Tỉnh (★1+)</b> hoặc <b>Huyền Thoại</b> tự mở trần <b>Lv.${capMaxDotPha}</b>.`,
          `• 🔔 <b>Chuông Chia EXP (Exp. Share)</b> chia 50% EXP cho đồng đội dự bị mượt tới tận Lv.${capMaxDotPha}.`,
          `• 📊 Cấp cao nhất đội bạn hiện tại: <b>Lv.${maxLv}</b> — cày <b>Màn 7–10</b> nhận EXP gấp <b>2×–3.2×</b>!`
        ].join("<br>"),
        chips: [{ label: "🔥 Màn 7 đánh sao?", query: "Màn 7 đánh sao?" }, { label: "🛡️ Phân tích đội hình", query: "Đội hình tôi ổn chưa?" }]
      };
    }

    // Xác định số màn người chơi hỏi (Màn 7 / 8 / 9 / 10 hoặc màn hiện tại/tiếp theo)
    const numMatch = /\b(?:man|map|khu)\s*(10|[1-9])\b/.exec(qExp);
    let targetStt = numMatch ? Number(numMatch[1]) : null;
    if (!targetStt) {
      const curBd = state && state.banDoHienTai ? banDoDb[state.banDoHienTai] : null;
      const curStt = (curBd && curBd.soThuTu) || 1;
      targetStt = curStt >= 7 ? curStt : 7;
    }
    const targetId = (thuTuBanDo && thuTuBanDo[targetStt - 1]) || Object.keys(banDoDb).find(k => banDoDb[k] && banDoDb[k].soThuTu === targetStt);
    const bd = targetId ? banDoDb[targetId] : null;

    if (!bd) {
      return {
        html: `🗺️ Hiện có <b>10 Vùng Đất</b> (Màn 1–6 cơ bản &amp; <b>Màn 7–10 Endgame Cực Khó</b>). Hạ Boss từng màn và lái xe qua Cầu Vượt Biển để mở màn tiếp theo!`,
        chips: [{ label: "🔥 Màn 7 đánh sao?", query: "Màn 7 đánh sao?" }]
      };
    }

    const recLv = bd.capKhuyenNghi || 65;
    const isReady = avgLv >= recLv - 5;
    const boss = bd.thuLinh || {};
    const bossWeak = boss.heChinh ? getWeaknessesOf(boss.heChinh, khacChe) : [];
    const teamHasCounter = party.some(q => bossWeak.includes(q.he));

    const lines = [
      `${bd.soThuTu >= 7 ? "🔥" : "🗺️"} <strong>Màn ${bd.soThuTu}: ${escHtml(bd.ten)}</strong> (Quái Lv.${bd.khoangCap[0]}–${bd.khoangCap[1]} • Khuyến nghị <b>Lv.${recLv}+</b>).`,
      isReady
        ? `• ✅ <b>Đội bạn (TB Lv.${avgLv}):</b> Đủ cấp khiêu chiến!`
        : `• ⚠️ <b>Cảnh báo cấp độ:</b> Đội bạn TB <b>Lv.${avgLv}</b> (thiếu <b>${recLv - avgLv} cấp</b> so với Màn ${bd.soThuTu}) — nên luyện thêm trước khi gặp Boss!`,
      `• 👹 <b>Boss ${escHtml(boss.ten || "Khu vực")}:</b> Ưu tiên khắc hệ <b>${escHtml(boss.heKhacGoiY || bossWeak.map(t => fmtHe(t, heDb)).join(", "))}</b>${teamHasCounter ? " (✅ Đội bạn ĐÃ có hệ khắc!)" : " (⚠️ Đội bạn CHƯA có hệ khắc!)"}.`
    ];
    if (bd.soThuTu >= 7) {
      lines.push(`• 🧠 <b>Cơ chế Endgame Cực Khó:</b> Quái chỉ số Tinh Anh, AI ưu tiên chiêu khắc hệ <b>×2.0 ST</b>, tự hồi máu &amp; chí mạng cao → ${noItemCnt > 0 ? `<b>${noItemCnt} con chưa đeo đồ</b>, hãy gắn ngay <b>Dây Đai Sinh Tồn / Trái Thừa / Ngọc Hệ</b>!` : "tận dụng tốt Held Items & nút Phòng thủ [G]!"}`);
      lines.push(`• 🎁 <b>Thưởng khủng:</b> Vàng &amp; EXP gấp <b>2×–3.5×</b> + tỷ lệ rơi <b>Tinh Thạch Thức Tỉnh &amp; Đá Tiến Hóa</b> cực cao!`);
    } else {
      lines.push(`• 🚗 <b>Qua map mới:</b> Hạ Boss Màn ${bd.soThuTu} và lái xe 4 chỗ chạy qua Cầu Vượt Biển 3D phía Bắc!`);
    }

    return {
      html: lines.join("<br>"),
      chips: [
        { label: "🎒 Soi túi đồ tối ưu", query: "Soi túi đồ tối ưu trang bị" },
        { label: "⭐ Trần cấp Lv.120", query: "Cấp tối đa bao nhiêu?" },
        { label: `🔥 Màn ${Math.min(10, Math.max(7, bd.soThuTu + 1))} đánh sao?`, query: `Màn ${Math.min(10, Math.max(7, bd.soThuTu + 1))} đánh sao?` }
      ]
    };
  }

  // ---------- 4. MINI-GAME ĐỐ VUI POKÉMON KIẾM +50 VÀNG ----------
  function pickRandom(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function shuffleArr(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  function startQuiz(ctx) {
    const { quaiDb, heDb, khacChe } = ctx;
    conversationState.lastTopic = "quiz";
    const ids = Object.keys(quaiDb).filter(id => quaiDb[id] && quaiDb[id].ten && quaiDb[id].he);
    if (ids.length < 4) {
      return { html: "⚠️ Chưa đủ dữ liệu Pokémon để tạo câu đố!", chips: [] };
    }

    const qType = Math.floor(Math.random() * 4);
    const quizId = "qz_" + Date.now() + "_" + Math.floor(Math.random() * 999);
    let questionHtml = "";
    let options = []; // [{ label, correct }]
    let explain = "";

    if (qType === 0) {
      // Đoán hệ Pokémon
      const mon = quaiDb[pickRandom(ids)];
      const allTypes = Object.keys(heDb);
      const wrongTypes = shuffleArr(allTypes.filter(t => t !== mon.he)).slice(0, 3);
      options = shuffleArr([mon.he, ...wrongTypes]).map(t => ({ label: fmtHe(t, heDb), correct: t === mon.he }));
      questionHtml = `🎯 <strong>Đố Vui (+${QUIZ_REWARD_GOLD} 🪙):</strong> Pokémon <b>${escHtml(mon.emoji || "🐾")} ${escHtml(mon.ten)}</b> thuộc hệ nào?`;
      explain = `${mon.ten} thuộc hệ ${fmtHe(mon.he, heDb)}.`;
    } else if (qType === 1) {
      // Đoán chỉ số cao nhất
      const mon = quaiDb[pickRandom(ids)];
      const statList = [
        { k: "HP", v: mon.hp || 0 },
        { k: "Tấn Công", v: mon.tanCong || 0 },
        { k: "Phòng Thủ", v: mon.phongThu || 0 },
        { k: "Tốc Độ", v: mon.tocDo || 0 }
      ];
      const maxVal = Math.max(...statList.map(s => s.v));
      options = statList.map(s => ({ label: s.k, correct: s.v === maxVal }));
      const bestNames = statList.filter(s => s.v === maxVal).map(s => `${s.k} (${s.v})`).join("/");
      questionHtml = `🎯 <strong>Đố Vui (+${QUIZ_REWARD_GOLD} 🪙):</strong> Chỉ số gốc nào <b>CAO NHẤT</b> của <b>${escHtml(mon.ten)}</b>?`;
      explain = `${mon.ten} cao nhất ở ${bestNames} (HP ${mon.hp}, Công ${mon.tanCong}, Thủ ${mon.phongThu}, Tốc ${mon.tocDo}).`;
    } else if (qType === 2) {
      // Đoán hệ khắc chế
      const nonNormalIds = ids.filter(id => getWeaknessesOf(quaiDb[id].he, khacChe).length > 0);
      const mon = quaiDb[pickRandom(nonNormalIds.length ? nonNormalIds : ids)];
      const weaks = getWeaknessesOf(mon.he, khacChe);
      const ansType = weaks[0];
      const wrongTypes = shuffleArr(Object.keys(heDb).filter(t => !weaks.includes(t))).slice(0, 3);
      options = shuffleArr([ansType, ...wrongTypes]).map(t => ({ label: fmtHe(t, heDb), correct: t === ansType }));
      questionHtml = `🎯 <strong>Đố Vui (+${QUIZ_REWARD_GOLD} 🪙):</strong> Đòn hệ nào gây <b>1.5× sát thương</b> lên <b>${escHtml(mon.ten)}</b> (${escHtml(fmtHe(mon.he, heDb))})?`;
      explain = `${mon.ten} (${fmtHe(mon.he, heDb)}) sợ: ${weaks.map(t => fmtHe(t, heDb)).join(", ")}.`;
    } else {
      // So sánh tổng chỉ số 2 Pokémon có chênh lệch rõ
      let a = quaiDb[pickRandom(ids)], b = quaiDb[pickRandom(ids)];
      for (let tries = 0; tries < 10; tries++) {
        const cand = quaiDb[pickRandom(ids)];
        const bstA = (a.hp + a.tanCong + a.phongThu + a.tocDo);
        const bstC = (cand.hp + cand.tanCong + cand.phongThu + cand.tocDo);
        if (cand !== a && Math.abs(bstA - bstC) >= 15) { b = cand; break; }
      }
      const bstA = a.hp + a.tanCong + a.phongThu + a.tocDo;
      const bstB = b.hp + b.tanCong + b.phongThu + b.tocDo;
      const aWins = bstA >= bstB;
      options = [
        { label: `${a.emoji || "🐾"} ${a.ten}`, correct: aWins },
        { label: `${b.emoji || "🐾"} ${b.ten}`, correct: !aWins }
      ];
      questionHtml = `🎯 <strong>Đố Vui (+${QUIZ_REWARD_GOLD} 🪙):</strong> Con nào có <b>tổng chỉ số gốc cao hơn</b>?`;
      explain = `${a.ten} (${bstA}) vs ${b.ten} (${bstB}).`;
    }

    activeQuiz = { id: quizId, options, explain, answered: false };
    return { html: questionHtml, quiz: activeQuiz };
  }

  function handleQuizAnswer(quizId, optIdx) {
    if (!activeQuiz || activeQuiz.id !== quizId || activeQuiz.answered) return;
    activeQuiz.answered = true;
    const chosen = activeQuiz.options[optIdx];
    const explain = activeQuiz.explain;

    // Khóa các nút đáp án cũ
    document.querySelectorAll(`[data-quiz-id="${quizId}"]`).forEach((btn, idx) => {
      btn.disabled = true;
      if (activeQuiz.options[idx] && activeQuiz.options[idx].correct) btn.classList.add("correct");
      else if (idx === optIdx) btn.classList.add("wrong");
    });

    if (chosen && chosen.correct) {
      const now = Date.now();
      const ctx = getCtx();
      if (now >= quizCooldownUntil) {
        quizCooldownUntil = now + QUIZ_COOLDOWN_MS;
        if (ctx.addQuizGold) ctx.addQuizGold(QUIZ_REWARD_GOLD);
        safeSfx("ting");
        appendMessage(
          "bot",
          `✅ <strong>Chính xác! +${QUIZ_REWARD_GOLD} 🪙 Vàng</strong> đã cộng vào tài khoản!<br>• 💡 ${escHtml(explain)}`,
          [{ label: "🎯 Câu đố tiếp theo", query: "Đố vui" }]
        );
      } else {
        const waitSec = Math.max(1, Math.ceil((quizCooldownUntil - now) / 1000));
        safeSfx("ting");
        appendMessage(
          "bot",
          `✅ <strong>Chính xác!</strong> (${escHtml(explain)})<br>• ⏳ Thưởng +${QUIZ_REWARD_GOLD}🪙 hồi sau <b>${waitSec} giây</b> (chống spam).`,
          [{ label: "🎯 Chơi tiếp", query: "Đố vui" }]
        );
      }
    } else {
      safeSfx("bat_that_bai");
      appendMessage(
        "bot",
        `❌ <strong>Chưa đúng!</strong> Đáp án: <b>${escHtml(explain)}</b>`,
        [{ label: "🎯 Thử câu đố khác", query: "Đố vui" }]
      );
    }
    refreshDynamicQuickChips();
  }

  // ---------- 5. BỘ ĐỊNH TUYẾN Ý ĐỊNH THÔNG MINH (MULTI-TURN + FUZZY + DIRECT) ----------
  function answerQuestion(rawText) {
    const ctx = getCtx();
    const qRawNorm = normVi(rawText);
    const qExp = expandSlang(qRawNorm);
    if (!qExp) {
      return {
        html: "💡 Nhập tên Pokémon, lệnh so sánh (<code>A vs B</code>) hoặc chọn nút gợi ý nhanh bên dưới.",
        chips: buildDynamicQuickChips(ctx).slice(0, 3)
      };
    }

    // 1. Mini-game Đố vui kiếm Vàng
    if (/\b(do vui|quiz|cau do|kiem vang quiz)\b/.test(qExp)) {
      return startQuiz(ctx);
    }

    // 2. Tư vấn kèo đấu trực tiếp trong trận (In-Battle Advisor — không bắt nhầm câu hỏi Màn 7+ hoặc Tháp Solo)
    if (/\b(danh con nay|dung chieu gi|chieu nao manh|keo dau|trong tran|danh sao|doi thu nay)\b/.test(qExp) && !/\b(man|map|khu)\s*(10|[1-9])\b/.test(qExp) && !/\b(thap|solo|resonia|leo thap)\b/.test(qExp)) {
      return buildInBattleAdvisorAnswer(ctx);
    }

    // 3. Phát hiện lệnh so sánh 2 Pokémon ([A] vs [B] hoặc "so sánh A và B" hoặc "so với B")
    const isCompare = /\b(vs|so sanh|so voi|hay hon|manh hon|dau voi)\b/.test(qExp);
    const matchedMons = findFuzzyEntities(qRawNorm, ctx.quaiDb, 2);
    if (isCompare) {
      if (matchedMons.length >= 2) {
        return buildCompareAnswer(matchedMons[0], matchedMons[1], ctx);
      }
      if (matchedMons.length === 1 && conversationState.lastPokemon && conversationState.lastPokemon.id !== matchedMons[0].id) {
        return buildCompareAnswer(conversationState.lastPokemon, matchedMons[0], ctx);
      }
    }

    // 4. Hỏi nối tiếp đa lượt bằng đại từ ("nó", "con đó", "hệ đó", "còn cách nào khác?")
    const refersLastMon = /\b(no|con do|con nay|em no|em nay|con kia)\b/.test(qRawNorm);
    const refersLastType = /\b(he do|he nay)\b/.test(qRawNorm);
    if (refersLastMon && matchedMons.length === 0 && conversationState.lastPokemon) {
      return buildPokemonAnswer(conversationState.lastPokemon, qExp, ctx);
    }
    if (refersLastType && conversationState.lastType) {
      return buildTypeChartAnswer(qExp, ctx, conversationState.lastType);
    }
    if (/\b(con cach nao khac|them meo|cach khac)\b/.test(qRawNorm) && conversationState.lastTopic) {
      const t = conversationState.lastTopic;
      if (t === "resource") return buildResourceAnswer("vang bp tinh the", ctx);
      if (t === "vehicle") return buildVehicleRaceAnswer("ky luc dua xe", ctx);
      if (t === "shiny") return buildShinyAnswer(ctx);
      if (t === "team" || t === "inventory") return buildInventoryOptimizerAnswer(ctx);
      if (t === "house") return buildHouseAnswer(ctx);
    }

    // 5. Nếu câu hỏi nhắc tên Pokémon cụ thể (exact hoặc fuzzy lệch 1-2 ký tự)
    if (matchedMons.length >= 1) {
      // Nếu là câu hỏi "so sánh" vô tình khớp 1 con đã giống lastPokemon → trả chi tiết con đó
      return buildPokemonAnswer(matchedMons[0], qExp, ctx);
    }

    // 6. Tra cứu Vật phẩm cụ thể (fuzzy trên DU_LIEU_VAT_PHAM — tránh khớp khi hỏi chung về túi đồ/cửa hàng)
    const isGeneralBagOrTeam = /\b(tui do|toi uu|doi hinh|team|on chua|phan tich|cua hang)\b/.test(qExp);
    if (!isGeneralBagOrTeam) {
      const matchedItems = findFuzzyEntities(qRawNorm, ctx.vatPhamDb, 1);
      if (matchedItems.length >= 1) {
        return buildItemAnswer(matchedItems[0], ctx);
      }
    }

    // 7. Soi Túi Đồ & Tối ưu trang bị tự động
    if (/\b(tui do|soi tui|toi uu trang bi|do trong tui|trang bi nao)\b/.test(qExp)) {
      return buildInventoryOptimizerAnswer(ctx);
    }

    // 8. Bảng khắc hệ / Hỏi riêng 1 hệ
    if (/\b(khac he|bang he|so gi|so he|yeu gi|khac gi|he lua|he nuoc|he co|he dien|he dat|he thuong|lua so|nuoc so|co so|dien so|dat so)\b/.test(qExp)) {
      return buildTypeChartAnswer(qExp, ctx, null);
    }

    // 9. Phân tích & tư vấn đội hình thực tế
    if (/\b(doi hinh|team|on chua|nen nang|nang con nao|tu van|mua do|cua hang|shop|manh chua|phan tich)\b/.test(qExp)) {
      return buildTeamAnalysisAnswer(ctx);
    }

    // 10. Mã Save / File JSON
    if (/\b(save|luu game|ma save|xuat ma|nhap ma|json|chuyen may|sao luu|khoi phuc)\b/.test(qExp)) {
      return buildSaveAnswer();
    }

    // 10C. V170: Tháp Chế Độ Solo, Resonia Buffs, Chủ Đề Tuần & Mẹo chọn đội 3 Pokémon
    if (/\b(thap solo|thap che do solo|leo thap|resonia|buff thap|chu de tuan|huy hieu thap|thap chien dau)\b/.test(qExp)) {
      return buildSoloTowerAnswer(ctx);
    }

    // 10B. V160: Endgame Màn 7–10, Qua Map Mới & Trần Cấp Lv.100/120
    if (/\b(endgame|man 7|man 8|man 9|man 10|map 7|map 8|map 9|map 10|khu 7|khu 8|khu 9|khu 10|map moi|qua map|mo map|cap toi da|max level|tran cap|cap 100|cap 120|lv 100|lv 120|vuc tham|thanh dia|dinh bang)\b/.test(qExp)) {
      return buildEndgameMapAnswer(qExp, ctx);
    }

    // 11. Chủ đề game cụ thể (tách bạch để trả lời thẳng trọng tâm)
    if (/\b(pvp|trao doi|trade|p2p|lan|choi chung|thach dau|ban be)\b/.test(qExp)) {
      return buildP2PAnswer();
    }
    if (/\b(xe hoi|o to|lai xe|showroom|gara|cau vuot bien|dua xe|cau bien|finish|ky luc dua|pha ky luc)\b/.test(qExp)) {
      return buildVehicleRaceAnswer(qExp, ctx);
    }
    if (/\b(nha cua toi|nang cap nha|tuong|be tuong|tu cup|huy hieu|giuong|nghi ngoi|safe house)\b/.test(qExp)) {
      return buildHouseAnswer(ctx);
    }
    if (/\b(shiny|anh kim|bat quai|pokeball|bong|gacha|bao hiem|pity|bat pokemon)\b/.test(qExp)) {
      return buildShinyAnswer(ctx);
    }
    if (/\b(vang|tien|bp|battle point|thap chien dau|tien hoa|tinh the|da tien hoa|thuc tinh|manh linh hon|tinh thach|cay|farm|zombie|kiem)\b/.test(qExp)) {
      return buildResourceAnswer(qExp, ctx);
    }

    // 12. Chào hỏi ngắn gọn
    if (/^(xin chao|chao|hello|hi|alo|hey)$/.test(qRawNorm)) {
      const lead = (ctx.state && Array.isArray(ctx.state.doiHinh) && ctx.state.doiHinh[0]) ? ctx.state.doiHinh[0].ten : "Hồ Lửa";
      return {
        html: `🤖 Sẵn sàng hỗ trợ! Bạn có thể hỏi thẳng tên Pokémon (vd: <b>"${escHtml(lead)} sợ gì?"</b>), gõ <b>A vs B</b> để so kèo hoặc chọn nhanh bên dưới:`,
        chips: buildDynamicQuickChips(ctx).slice(0, 4)
      };
    }

    // 13. Fallback súc tích kèm 4 gợi ý liên quan nhất
    const sampleMon = (ctx.state && Array.isArray(ctx.state.doiHinh) && ctx.state.doiHinh[0]) ? ctx.state.doiHinh[0].ten : "Hồ Lửa";
    return {
      html: `🤔 Chưa khớp từ khóa <i>"${escHtml(rawText)}"</i>. Bạn có thể hỏi tên Pokémon, gõ <code>${escHtml(sampleMon)} vs Rùa Suối</code> hoặc bấm chủ đề gần nhất:`,
      chips: [
        { label: `🔍 ${sampleMon} sợ gì?`, query: `Con ${sampleMon} sợ hệ gì?` },
        { label: "🎒 Soi túi đồ", query: "Soi túi đồ tối ưu trang bị" },
        { label: "🛡️ Phân tích đội hình", query: "Đội hình tôi ổn chưa?" },
        { label: "🎯 Đố vui +50🪙", query: "Đố vui" }
      ]
    };
  }

  function buildSoloTowerAnswer(ctx) {
    conversationState.lastTopic = "solo_tower";
    const st = ctx.state || {};
    const api = ctx.soloTowerApi;
    const theme = (api && typeof api.getWeeklyTheme === "function") ? api.getWeeklyTheme() : { emoji: "🔥", ten: "Chủ đề xoay vòng theo tuần", moTa: "Tăng sức mạnh hệ tương ứng toàn tháp" };
    const kyLuc = Math.max(st.bestTowerFloor || 0, st.highestTowerFloor || 0);
    const ownedPool = [...(st.doiHinh || []), ...(st.pcStorage || [])].filter(q => q && !q.isEgg);
    const top3 = [...ownedPool].sort((a, b) => (b.cap || 1) - (a.cap || 1)).slice(0, 3);
    const goiY3 = top3.length >= 3
      ? top3.map(q => `<b>${escHtml(q.ten)}</b> (Lv.${q.cap} ${fmtHe(q.he, ctx.heDb)})`).join(", ")
      : `Bạn mới có <b>${ownedPool.length}/3</b> Pokémon — hãy bắt thêm cho đủ 3 con trước khi vào tháp`;
    const badgeCnt = Array.isArray(st.soloTowerBadges) ? st.soloTowerBadges.length : 0;

    return {
      html:
        `🗼 <strong>Tháp Chế Độ Solo — Mẹo Leo Tầng &amp; Phối Resonia Buffs</strong> (Kỷ lục: <b>Tầng ${kyLuc}</b> • Huy hiệu: <b>${badgeCnt}/4</b>)<br>` +
        `• <strong>Chủ đề tuần hiện tại:</strong> ${theme.emoji} <b>${escHtml(theme.ten)}</b> — ${escHtml(theme.moTa)}.<br>` +
        `• <strong>Đội hình 3 Pokémon đề xuất (từ kho của bạn):</strong> ${goiY3}. Nên xếp <b>1 Đỡ Đòn/Hỗ Trợ</b> + <b>2 Chủ Lực khác hệ</b> (ưu tiên hệ trùng Chủ đề tuần) và đeo sẵn <i>Trái Thừa</i> / <i>Dây Đai Sinh Tồn</i>.<br>` +
        `• <strong>Combo Resonia sống sót (Không tự hồi HP/PP):</strong> Ưu tiên <b>💚 Hồi Phục Nhanh (+25% HP/tầng)</b> + <b>🔋 Tiết Kiệm Năng Lượng (+2 PP)</b> ở 5 tầng đầu, sau đó cộng dồn <b>🔥 Cường Hóa Nguyên Tố (+20%)</b> hoặc <b>🛡️ Giáp Phản Đòn (-15% ST)</b> trước Boss Tầng 5, 10, 20, 30!<br>` +
        `• <strong>Phần thưởng &amp; An toàn:</strong> Có thể bấm <b>🏳️ Rút lui</b> bất cứ lúc nào để nhận trọn Vàng, 💠 BP, Tinh Thể Tiến Hóa &amp; Huy Hiệu (Đồng T5 → Bạc T10 → Vàng T20 → Huyền Thoại T30).`,
      chips: [
        { label: "🎒 Soi túi đồ trước khi leo", query: "Soi túi đồ tối ưu trang bị" },
        { label: "🛡️ Phân tích đội hình", query: "Đội hình tôi ổn chưa?" },
        { label: "🔥 Bảng khắc hệ", query: "Bảng khắc hệ" }
      ]
    };
  }

  // ---------- 6. QUICK CHIPS ĐỘNG THEO TÌNH HUỐNG THỜI GIAN THỰC ----------
  function buildDynamicQuickChips(ctx) {
    const c = ctx || getCtx();
    const st = c.state || {};
    const chips = [];

    // Đang trong trận chiến (Wild/Boss/PvP) -> ưu tiên chip tư vấn chiêu!
    if (getActiveBattleContext(c)) {
      chips.push({ label: "⚔️ Đánh con này dùng chiêu gì?", query: "Đánh con này dùng chiêu gì?" });
    }
    // Đang có sự kiện Cơn Gió Ánh Kim -> ưu tiên chip săn Shiny!
    const isShinyWind = Boolean(st.suKienNgauNhien && st.suKienNgauNhien.id === "gio_anh_kim" && Date.now() < (st.suKienNgauNhien.hetHan || 0));
    if (isShinyWind) {
      chips.push({ label: "✨ Cách săn Shiny nhanh nhất?", query: "Cách săn Shiny nhanh nhất?" });
    }
    // Đang trong Tháp Solo -> hiện chip Mẹo phối thẻ Resonia!
    if (st.laTranThap && st.soloTowerRun && st.soloTowerRun.active) {
      chips.push({ label: "🗼 Mẹo Resonia Tháp Solo", query: "Mẹo chọn đội hình 3 người và phối Resonia Tháp Solo" });
    }
    // Đang ở vùng Endgame Màn 7–10 -> hiện chip hướng dẫn sống sót Endgame!
    const curMapObj = (st.banDoHienTai && c.banDoDb && c.banDoDb[st.banDoHienTai]) ? c.banDoDb[st.banDoHienTai] : null;
    if (curMapObj && (curMapObj.soThuTu || 1) >= 7) {
      chips.push({ label: `🔥 Mẹo Màn ${curMapObj.soThuTu} (Endgame)`, query: `Màn ${curMapObj.soThuTu} đánh sao?` });
    }
    // Đang ở gần Cầu Vượt Biển hoặc đang lái xe -> hiện chip Mẹo Đua Xe!
    const driving = Boolean(st.xeHoi && st.xeHoi.dangLaiXe && st.xeHoi.activeCarId);
    if (driving || (c.getNearBridge && c.getNearBridge())) {
      chips.push({ label: "🏁 Mẹo phá kỷ lục Đua Xe?", query: "Mẹo phá kỷ lục Đua Xe Cầu Biển" });
    }

    // Luôn đảm bảo các chip chiến thuật cốt lõi & Đố vui kiếm Vàng
    const defaults = [
      { label: "🛡️ Đội hình tôi ổn chưa?", query: "Đội hình tôi ổn chưa?" },
      { label: "🎒 Soi túi đồ tối ưu", query: "Soi túi đồ tối ưu trang bị" },
      { label: "🔥 Bảng khắc hệ", query: "Bảng khắc hệ" },
      { label: "💰 Cày Vàng & Tinh thể", query: "Cách cày Vàng, BP và Tinh thể?" },
      { label: "🎯 Đố vui kiếm Vàng", query: "Đố vui" }
    ];
    defaults.forEach(d => {
      if (chips.length < 5 && !chips.some(x => x.label === d.label)) chips.push(d);
    });
    // Đảm bảo nút Đố vui kiếm Vàng luôn có mặt trong thanh Quick Chips
    if (!chips.some(x => x.query === "Đố vui")) {
      chips[chips.length - 1] = { label: "🎯 Đố vui kiếm Vàng", query: "Đố vui" };
    }
    return chips;
  }

  function refreshDynamicQuickChips() {
    const quickbar = document.getElementById("ai-guide-quickbar");
    if (!quickbar) return;
    const chips = buildDynamicQuickChips(getCtx());
    quickbar.innerHTML = "";
    chips.forEach(c => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ai-chip-btn" + (c.query === "Đố vui" ? " quiz-chip" : "");
      btn.textContent = c.label;
      btn.onclick = () => ask(c.query);
      quickbar.appendChild(btn);
    });
  }

  // ---------- 7. GIAO DIỆN GLASSMORPHISM & GẮN SỰ KIỆN ----------
  function injectStylesAndDom() {
    if (document.getElementById("ai-guide-drawer")) return;

    const style = document.createElement("style");
    style.id = "ai-guide-style-v151";
    style.textContent = `
      .nut-ai-hud-v150 {
        background: linear-gradient(135deg, rgba(14, 165, 233, 0.88), rgba(124, 58, 237, 0.88)) !important;
        border: 1.5px solid rgba(125, 211, 252, 0.85) !important;
        color: #ffffff !important;
        box-shadow: 0 4px 14px rgba(56, 189, 248, 0.35);
      }
      .nut-ai-hud-v150:hover { filter: brightness(1.1); box-shadow: 0 6px 18px rgba(124, 58, 237, 0.48); }
      #ai-guide-drawer {
        position: fixed;
        top: 66px;
        right: 12px;
        bottom: 16px;
        width: min(382px, calc(100vw - 24px));
        max-height: min(620px, calc(100dvh - 82px));
        z-index: 160;
        display: flex;
        flex-direction: column;
        border-radius: 20px;
        background: linear-gradient(160deg, rgba(15, 23, 42, 0.88), rgba(17, 24, 39, 0.92));
        backdrop-filter: blur(16px) saturate(150%);
        -webkit-backdrop-filter: blur(16px) saturate(150%);
        border: 1.5px solid rgba(125, 211, 252, 0.45);
        box-shadow: 0 18px 48px rgba(2, 6, 23, 0.68), inset 0 1px 0 rgba(255, 255, 255, 0.14);
        color: #f8fafc;
        overflow: hidden;
        pointer-events: auto;
      }
      #ai-guide-drawer.an { display: none !important; }
      .ai-guide-header {
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 11px 14px;
        background: linear-gradient(135deg, rgba(14, 165, 233, 0.28), rgba(124, 58, 237, 0.25));
        border-bottom: 1px solid rgba(148, 163, 184, 0.24);
      }
      .ai-guide-title-wrap { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
      .ai-guide-title { font-size: 14px; font-weight: 900; color: #e0f2fe; display: flex; align-items: center; gap: 6px; }
      .ai-guide-sub { font-size: 10.5px; color: #86efac; font-weight: 700; }
      .ai-guide-close {
        width: 32px; height: 32px; border-radius: 10px;
        border: 1px solid rgba(148, 163, 184, 0.35);
        background: rgba(15, 23, 42, 0.65); color: #e2e8f0;
        font-size: 15px; font-weight: 800; cursor: pointer; flex-shrink: 0;
      }
      .ai-guide-close:hover { background: rgba(239, 68, 68, 0.35); border-color: rgba(248, 113, 113, 0.7); }
      .ai-guide-messages {
        flex: 1; min-height: 0; overflow-y: auto;
        padding: 11px 12px; display: flex; flex-direction: column; gap: 9px; scroll-behavior: smooth;
      }
      .ai-msg {
        max-width: 95%; padding: 9px 11px; border-radius: 14px;
        font-size: 12.2px; line-height: 1.48; word-wrap: break-word;
      }
      .ai-msg.bot {
        align-self: flex-start; background: rgba(30, 41, 59, 0.85);
        border: 1px solid rgba(56, 189, 248, 0.32); color: #f1f5f9; border-bottom-left-radius: 4px;
      }
      .ai-msg.user {
        align-self: flex-end;
        background: linear-gradient(135deg, rgba(2, 132, 199, 0.92), rgba(109, 40, 217, 0.92));
        border: 1px solid rgba(125, 211, 252, 0.5); color: #ffffff; font-weight: 700; border-bottom-right-radius: 4px;
      }
      .ai-msg code {
        background: rgba(15, 23, 42, 0.78); padding: 1px 5px; border-radius: 5px; color: #fde047; font-size: 11px;
      }
      .ai-inline-chips { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 8px; }
      .ai-chip-btn {
        padding: 5px 9px; border-radius: 999px;
        border: 1px solid rgba(125, 211, 252, 0.45);
        background: rgba(14, 165, 233, 0.16); color: #bae6fd;
        font-size: 11px; font-weight: 800; cursor: pointer; white-space: nowrap;
        transition: background 0.15s ease, transform 0.12s ease;
      }
      .ai-chip-btn.quiz-chip {
        border-color: rgba(250, 204, 21, 0.72);
        background: rgba(234, 179, 8, 0.2);
        color: #fef08a;
      }
      .ai-chip-btn:hover { background: rgba(56, 189, 248, 0.3); color: #ffffff; }
      .ai-chip-btn:active { transform: scale(0.96); }
      .ai-quiz-grid {
        display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 8px;
      }
      .ai-quiz-opt-btn {
        padding: 7px 8px; border-radius: 10px;
        border: 1.5px solid rgba(125, 211, 252, 0.45);
        background: rgba(15, 23, 42, 0.85); color: #f8fafc;
        font-size: 11.5px; font-weight: 800; cursor: pointer; text-align: center;
      }
      .ai-quiz-opt-btn:hover:not(:disabled) { border-color: #fde047; background: rgba(30, 41, 59, 0.95); }
      .ai-quiz-opt-btn.correct { border-color: #4ade80; background: rgba(22, 163, 74, 0.38); color: #bbf7d0; }
      .ai-quiz-opt-btn.wrong { border-color: #f87171; background: rgba(220, 38, 38, 0.36); color: #fecaca; }
      .ai-quiz-opt-btn:disabled { cursor: default; opacity: 0.92; }
      .ai-guide-quickbar {
        flex-shrink: 0; display: flex; gap: 5px; overflow-x: auto;
        padding: 7px 10px 6px; border-top: 1px solid rgba(148, 163, 184, 0.18);
        background: rgba(15, 23, 42, 0.48); scrollbar-width: thin;
      }
      .ai-guide-input-row {
        flex-shrink: 0; display: flex; gap: 7px; padding: 9px 10px 10px;
        background: rgba(2, 6, 23, 0.55); border-top: 1px solid rgba(148, 163, 184, 0.2);
      }
      #ai-guide-input {
        flex: 1; min-width: 0; padding: 9px 12px; border-radius: 12px;
        border: 1.5px solid rgba(56, 189, 248, 0.45); background: rgba(15, 23, 42, 0.9);
        color: #ffffff; font-size: 12.5px; outline: none;
      }
      #ai-guide-input:focus { border-color: #38bdf8; box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.25); }
      #ai-guide-send {
        flex-shrink: 0; padding: 0 15px; border-radius: 12px; border: none;
        background: linear-gradient(135deg, #0284c7, #7c3aed); color: #ffffff;
        font-weight: 900; font-size: 12.5px; cursor: pointer;
      }
      #ai-guide-send:hover { filter: brightness(1.1); }
      @media (max-width: 640px) {
        #ai-guide-drawer {
          top: 56px; right: 8px; left: 8px; width: auto; bottom: 10px;
          max-height: calc(100dvh - 66px);
        }
      }
    `;
    document.head.appendChild(style);

    const drawerHtml = `
      <aside id="ai-guide-drawer" class="an" role="dialog" aria-label="Giáo Sư AI Trợ Lý Game">
        <div class="ai-guide-header">
          <div class="ai-guide-title-wrap">
            <div class="ai-guide-title">🤖 Giáo Sư AI (Trợ Lý Game)</div>
            <div class="ai-guide-sub">⚡ Offline 100% • Nhớ ngữ cảnh • So kèo &amp; Đố vui</div>
          </div>
          <button type="button" id="ai-guide-close" class="ai-guide-close" aria-label="Đóng Trợ Lý AI">✕</button>
        </div>
        <div id="ai-guide-messages" class="ai-guide-messages" aria-live="polite"></div>
        <div id="ai-guide-quickbar" class="ai-guide-quickbar" aria-label="Câu hỏi gợi ý nhanh"></div>
        <form id="ai-guide-form" class="ai-guide-input-row" autocomplete="off">
          <input type="text" id="ai-guide-input" maxlength="140" placeholder="Hỏi tên quái, A vs B, soi túi đồ, đố vui..." aria-label="Nhập câu hỏi cho Giáo Sư AI" />
          <button type="submit" id="ai-guide-send">Gửi</button>
        </form>
      </aside>
    `;
    document.body.insertAdjacentHTML("beforeend", drawerHtml);

    refreshDynamicQuickChips();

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

  function appendMessage(role, htmlContent, chips, quizObj) {
    const box = document.getElementById("ai-guide-messages");
    if (!box) return;
    const msg = document.createElement("div");
    msg.className = "ai-msg " + (role === "user" ? "user" : "bot");
    msg.innerHTML = htmlContent;

    if (quizObj && Array.isArray(quizObj.options)) {
      const grid = document.createElement("div");
      grid.className = "ai-quiz-grid";
      quizObj.options.forEach((opt, idx) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "ai-quiz-opt-btn";
        b.setAttribute("data-quiz-id", quizObj.id);
        b.setAttribute("data-quiz-opt", String(idx));
        b.textContent = opt.label;
        b.onclick = () => handleQuizAnswer(quizObj.id, idx);
        grid.appendChild(b);
      });
      msg.appendChild(grid);
    }

    if (Array.isArray(chips) && chips.length) {
      const wrap = document.createElement("div");
      wrap.className = "ai-inline-chips";
      chips.forEach(ch => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "ai-chip-btn" + (ch.query === "Đố vui" ? " quiz-chip" : "");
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
    const partyCnt = Array.isArray(st.doiHinh) ? st.doiHinh.filter(q => q && !q.isEgg).length : 0;
    const leadName = (partyCnt > 0 && st.doiHinh[0]) ? st.doiHinh[0].ten : "Hồ Lửa";
    appendMessage(
      "bot",
      `🤖 <strong>Giáo Sư AI sẵn sàng</strong> (Đội hình <b>${partyCnt}/3</b> • <b>${(st.vang || 0).toLocaleString("vi-VN")} 🪙</b>).<br>` +
      `• Gõ tên quái (kể cả không dấu), so kèo <code>${escHtml(leadName)} vs Rùa Suối</code>, hỏi nối tiếp bằng <i>"nó"</i> hoặc bấm <b>🎯 Đố vui kiếm Vàng</b>!`
    );
  }

  function ask(text) {
    injectStylesAndDom();
    ensureWelcome();
    safeSfx("bam_nut");
    appendMessage("user", escHtml(text));
    const res = answerQuestion(text);
    appendMessage("bot", res.html, res.chips, res.quiz || null);
    refreshDynamicQuickChips();
    return res;
  }

  function open() {
    injectStylesAndDom();
    ensureWelcome();
    refreshDynamicQuickChips();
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
    if (hudBtn) hudBtn.onclick = () => toggle();
    const battleBtn = document.getElementById("nut-hoi-ai-tran");
    if (battleBtn) battleBtn.onclick = () => toggle();
  }

  window.AIGuide = {
    init,
    open,
    close,
    toggle,
    ask,
    isOpen: () => isOpen,
    answerQuestion,
    getConversationState: () => ({ ...conversationState }),
    refreshDynamicQuickChips
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
