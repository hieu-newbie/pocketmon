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
    vs: "vs",
    up: "nang cap",
    skill: "chieu",
    skills: "chieu",
    dex: "pokedex",
    pkdex: "pokedex",
    farm: "vuon",
    camp: "cam trai",
    cook: "nau an",
    mirror: "guong",
    rift: "guong",
    tower: "thap",
    wb: "boss the gioi",
    neon: "den neon",
    radio: "radio xe",
    buddy: "dong hanh"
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

  // V2.3.2: Pre-computed Entity Search Index & Startup Pre-warmer
  const _precomputedDbIndexV232 = new WeakMap();
  function prewarmAiSearchIndexV232() {
    try {
      const ctx = typeof getCtx === "function" ? getCtx() : null;
      if (!ctx) return;
      [ctx.quaiDb, ctx.chieuDb, ctx.itemDb, ctx.equipDb, ctx.banDoDb, ctx.heDb].forEach((dbObj) => {
        if (!dbObj || typeof dbObj !== "object" || _precomputedDbIndexV232.has(dbObj)) return;
        const entries = Object.keys(dbObj).map(id => {
          const data = dbObj[id];
          const tenNorm = normVi(data && data.ten ? data.ten : id);
          const idNorm = normVi(id.replace(/_/g, " "));
          const tenNoSpace = tenNorm.replace(/\s+/g, "");
          const wordsCount = tenNorm.split(" ").filter(Boolean).length;
          return { id, data, tenNorm, idNorm, tenNoSpace, wordsCount };
        }).filter(e => e.tenNorm.length >= 3);
        entries.sort((a, b) => b.tenNorm.length - a.tenNorm.length);
        _precomputedDbIndexV232.set(dbObj, entries);
      });
    } catch (_) {}
  }
  if (typeof requestIdleCallback === "function") {
    requestIdleCallback(prewarmAiSearchIndexV232);
  } else {
    setTimeout(prewarmAiSearchIndexV232, 300);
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
    // V2.3.2: Pre-computed Search Index (cached per dbObj, zero repeated normalize('NFD') per query -> < 5ms)
    let entries = _precomputedDbIndexV232.get(dbObj);
    if (!entries) {
      entries = Object.keys(dbObj).map(id => {
        const data = dbObj[id];
        const tenNorm = normVi(data && data.ten ? data.ten : id);
        const idNorm = normVi(id.replace(/_/g, " "));
        const tenNoSpace = tenNorm.replace(/\s+/g, "");
        const wordsCount = tenNorm.split(" ").filter(Boolean).length;
        return { id, data, tenNorm, idNorm, tenNoSpace, wordsCount };
      }).filter(e => e.tenNorm.length >= 3);
      entries.sort((a, b) => b.tenNorm.length - a.tenNorm.length);
      _precomputedDbIndexV232.set(dbObj, entries);
    }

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
        `• <b>💎 Tinh Thể Tiến Hóa &amp; BP:</b> Chinh phục <b>🗼 Tháp Chế Độ Solo</b> (Mốc Thưởng Tuần Tầng 5–50), mở rương, hạ Thủ Lĩnh Map &amp; đổi BP.`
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
    const xeDb = ctx.xeDb || {};
    const allCars = Object.values(xeDb).sort((a, b) => (a.cap || 0) - (b.cap || 0));
    const totalCars = allCars.length || 10;
    const ownedIds = xh.soHuu ? Object.keys(xh.soHuu).filter(id => xeDb[id]) : [];
    const owned = ownedIds.length;
    const gold = st.vang || 0;
    const bp = st.battlePoints || 0;
    const activeId = xh.activeCarId || ownedIds[0] || null;
    const activeCar = activeId ? xeDb[activeId] : null;
    const activeSt = activeId && xh.soHuu ? xh.soHuu[activeId] : null;
    const bestStr = formatMs(nh.raceBestMs);

    if (/\b(ky luc|meo|dua xe|finish|pha ky luc)\b/.test(qExp) && !/\b(mua xe|chon xe|mua ten|qua man 7|qua cau|giap|10 xe)\b/.test(qExp)) {
      return {
        html: [
          `🏁 <strong>Mẹo phá kỷ lục Đua Xe Cầu Biển 3D</strong>${bestStr ? ` (Kỷ lục hiện tại: <b>${bestStr}</b>)` : ""}:`,
          `• <b>Giữ phím Shift (Boost)</b> ngay khoảnh khắc đèn chuyển xanh <b>GO!</b> để kích hoạt tốc độ Boost theo cấp xe (lên tới <b>×2.15</b> ở Thần Xa Aegis).`,
          `• <b>Chạy thẳng làn giữa</b> tránh va lan can gây giảm đà tốc độ trên 108m cầu.`,
          `• <b>Đề xuất xe đua:</b> 💨 <b>Siêu Xe Lướt Gió (Cấp 6)</b>, ⚡ <b>Plasma (Cấp 8)</b> hoặc 👑 <b>Thần Xa Aegis (Cấp 10)</b> phá kỷ lục cực dễ!`
        ].join("<br>"),
        chips: [{ label: "🏹 Cách qua Cầu Mưa Tên Màn 7?", query: "Làm sao qua Màn 7? Nên mua xe nào?" }, { label: "💰 Cách cày Vàng", query: "Cách cày Vàng nhanh?" }]
      };
    }

    // Tư vấn mua xe thông minh dựa trên xe hiện có & Vàng thực tế của người chơi (v1.8.0)
    const bestOwnedCar = ownedIds.map(id => xeDb[id]).sort((a, b) => (b.cap || 0) - (a.cap || 0))[0] || null;
    const bestCap = bestOwnedCar ? (bestOwnedCar.cap || 1) : 0;
    const affordableBetter = allCars.filter(c => !xh.soHuu?.[c.id] && (c.giaVang <= gold || (c.giaBp > 0 && c.giaBp <= bp)));
    const topAffordable = affordableBetter.length ? affordableBetter[affordableBetter.length - 1] : null;
    const nextGoal = allCars.find(c => (c.cap || 0) >= Math.max(5, bestCap + 1) && !xh.soHuu?.[c.id]);

    const curSummary = activeCar
      ? `${activeCar.emoji} <b>${activeCar.ten}</b> (Cấp ${activeCar.cap} • Giáp <b>${Math.round(activeSt ? activeSt.doBen : activeCar.doBenToiDa)}/${activeCar.doBenToiDa} HP</b>${activeCar.giamSatThuongTen ? ` • Kháng tên <b>-${Math.round(activeCar.giamSatThuongTen * 100)}%</b>` : ""})`
      : `<b>Chưa trang bị xe</b> (vào Showroom nhận miễn phí 🛻 <b>Xe Khởi Đầu Cấp 1</b>)`;

    let advice = "";
    if (bestCap >= 8) {
      advice = `✅ Xe <b>${bestOwnedCar.ten} (Cấp ${bestOwnedCar.cap})</b> của bạn đã cực mạnh (có khiên tự hồi &amp; giáp khủng), đủ sức chinh phục <b>Cầu Mưa Tên Màn 7→10</b>!`;
    } else if (bestCap >= 5) {
      advice = `✅ <b>${bestOwnedCar.ten} (Cấp ${bestOwnedCar.cap})</b> đủ giáp vượt <b>Cầu Màn 6→7</b> nếu lạng lách &amp; giữ <b>Shift Boost</b>. Để lên cầu Màn 8→10 nhàn hơn, hãy tích Vàng lên <b>Cấp 7–10</b>.`;
    } else if (topAffordable && topAffordable.cap >= 5) {
      advice = `💡 Bạn đang có <b>${gold.toLocaleString("vi-VN")} 🪙</b> — đủ mua ngay ${topAffordable.emoji} <b>${topAffordable.ten} (Cấp ${topAffordable.cap} • ${topAffordable.doBenToiDa} HP • -${Math.round((topAffordable.giamSatThuongTen || 0) * 100)}% tên)</b> để vượt Cầu Mưa Tên Màn 6→7 an toàn!`;
    } else if (topAffordable) {
      advice = `💡 Với <b>${gold.toLocaleString("vi-VN")} 🪙</b>, bạn có thể nâng trước lên ${topAffordable.emoji} <b>${topAffordable.ten} (Cấp ${topAffordable.cap})</b>; để vượt Cầu Mưa Tên Màn 6→7 an toàn nhất nên nhắm mốc <b>Cấp 5 — 🛡️ Xe SUV Hộ Vệ (16.000🪙, 520 HP, -20% tên)</b>!`;
    } else if (nextGoal) {
      const thieu = Math.max(0, nextGoal.giaVang - gold);
      advice = `🎯 Mục tiêu vượt cầu Màn 6→7: tích thêm <b>${thieu.toLocaleString("vi-VN")} 🪙</b> để mua ${nextGoal.emoji} <b>${nextGoal.ten} (Cấp ${nextGoal.cap} • ${nextGoal.doBenToiDa} HP)</b> (hiện bạn có ${gold.toLocaleString("vi-VN")}🪙).`;
    }

    const lines = [
      `🚗 <strong>Hệ Thống 10 Siêu Xe 4 Chỗ &amp; Cầu Mưa Tên Màn 6→7+</strong> (Sở hữu <b>${owned}/${totalCars} xe</b> • Vàng: <b>${gold.toLocaleString("vi-VN")}🪙</b>):`,
      `• <b>Xe đang chọn:</b> ${curSummary}.`,
      `• <b>⚠️ Cầu Mưa Tên (Màn 6→7 trở đi):</b> Cầu Màn 1–6 bình thường; từ cầu nối <b>Màn 6→7, 7→8, 8→9, 9→10</b> sẽ có mưa tên 3D dày đặc bắn xuống! Lạng lách Trái/Phải + giữ <b>Shift Boost</b> để né. Nếu <b>Car HP = 0</b>, xe hỏng và bạn được đưa về <b>Màn 6</b> (<b>bảo toàn 100% Pokémon, Vàng, BP &amp; túi đồ</b> — chỉ cần sửa/đổi xe tại Gara).`,
      `• <b>📊 Phân khúc 10 mẫu xe:</b> Cấp 1–2 (100–180 HP, đi map thường) → Cấp 3–4 (280–380 HP, -10% tên / Turbo né nhanh) → <b>Cấp 5–6 (520–680 HP, -20% tên / Siêu Boost ×1.85 — chuẩn qua Màn 7)</b> → Cấp 7–8 (880–1150 HP, -30~35% tên, Plasma hồi +14 HP/s) → <b>Cấp 9–10 (1500–2000 HP, -45~60% tên, Aegis tối thượng)</b>.`
    ];
    if (advice) lines.push(`• ${advice}`);

    return {
      html: lines.join("<br>"),
      chips: [
        { label: "🏁 Mẹo phá kỷ lục Đua Xe?", query: "Mẹo phá kỷ lục Đua Xe Cầu Biển" },
        { label: "💰 Cách cày Vàng mua xe", query: "Cách cày Vàng nhanh?" },
        { label: "🔥 Màn 7 đánh sao?", query: "Màn 7 đánh sao?" }
      ]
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

  // ---------- V170: TƯ VẤN THÁP CHẾ ĐỘ SOLO (CHỦ ĐỀ TUẦN + GỢI Ý BỘ 3 POKÉMON & NGỌC) ----------




  // =========================================================================
  // V2.5.0: SMART FUZZY INTENT ENGINE (LEVENSHTEIN) & LIVE STATE INSPECTOR
  // Runs 100% locally in < 5ms — zero external API, zero FPS impact
  // =========================================================================
  function levenshteinFastV250(a, b, maxDist) {
    if (a === b) return 0;
    const la = a.length, lb = b.length;
    if (Math.abs(la - lb) > maxDist) return maxDist + 1;
    let prev = new Array(lb + 1);
    let curr = new Array(lb + 1);
    for (let j = 0; j <= lb; j++) prev[j] = j;
    for (let i = 1; i <= la; i++) {
      curr[0] = i;
      let rowMin = curr[0];
      const ca = a.charCodeAt(i - 1);
      for (let j = 1; j <= lb; j++) {
        const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
        curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
        if (curr[j] < rowMin) rowMin = curr[j];
      }
      if (rowMin > maxDist) return maxDist + 1;
      const tmp = prev; prev = curr; curr = tmp;
    }
    return prev[lb];
  }

  const FUZZY_INTENTS_V250 = [
    { id: "battle_live", phrases: ["nen dung chieu nao", "dung chieu gi", "danh con nay", "chieu nao manh", "danh sao", "doi pokemon nao", "khac he"], tokens: ["chieu", "danh", "khac", "skill", "tran", "keo"] },
    { id: "car_bridge_live", phrases: ["qua cau", "mua xe", "nang cap xe", "xe nay qua cau", "cau mua ten", "6 7", "7 8", "8 9", "9 10", "sua xe", "giap gam"], tokens: ["xe", "cau", "giap", "gara", "nitro", "thep"] },
    { id: "progress_live", phrases: ["lam gi tiep", "nen lam gi", "huong di", "con thieu", "pokedex con thieu", "thu hoach", "vuon", "trai huan luyen", "cay cuoc"], tokens: ["pokedex", "vuon", "trai", "cay", "thieu", "hoach", "tien"] },
    { id: "solo_tower", phrases: ["thap solo", "leo thap", "che do solo", "thap tuan"], tokens: ["thap", "solo", "zzz"] },
    { id: "mirror_world", phrases: ["the gioi guong", "vet nut", "da khong gian", "dao nguoc"], tokens: ["guong", "mirror", "rift"] },
    { id: "world_boss", phrases: ["boss the gioi", "thoi tiet", "san boss"], tokens: ["boss", "thoi", "tiet"] },
    { id: "camping_cook", phrases: ["cam trai", "nau an", "mon an", "than thiet"], tokens: ["nau", "cam", "buff", "sup", "tra"] },
    { id: "gene_lab", phrases: ["lai tao", "lai gen", "phong thi nghiem", "dot bien"], tokens: ["gen", "lai", "dot"] }
  ];

  function detectFuzzyIntentV250(qExp) {
    if (!qExp) return null;
    const qTokens = qExp.split(" ").filter(t => t.length >= 2);
    let bestId = null, bestScore = 0;

    for (let i = 0; i < FUZZY_INTENTS_V250.length; i++) {
      const rule = FUZZY_INTENTS_V250[i];
      let score = 0;
      for (let p = 0; p < rule.phrases.length; p++) {
        if (qExp.indexOf(rule.phrases[p]) !== -1) score += 5;
      }
      for (let t = 0; t < rule.tokens.length; t++) {
        const kw = rule.tokens[t];
        for (let k = 0; k < qTokens.length; k++) {
          const qt = qTokens[k];
          if (qt === kw) { score += 2.5; break; }
          if (kw.length >= 4 && qt.length >= 4 && levenshteinFastV250(qt, kw, 1) <= 1) {
            score += 1.8;
            break;
          }
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestId = rule.id;
      }
    }
    return bestScore >= 3.5 ? bestId : null;
  }

  // LIVE INSPECTOR 1: BATTLE TACTICS (Enemy + Team + Weather +20% + Mirror World Inversion!)
  function buildLiveBattleTacticsV250(ctx) {
    const battle = getActiveBattleContext(ctx);
    const st = ctx.state || {};
    const inMirror = Boolean(window.MIRROR_FIREWORKS_V220 && window.MIRROR_FIREWORKS_V220.isInMirrorWorld && window.MIRROR_FIREWORKS_V220.isInMirrorWorld());
    const weather = (window.EXPANSION_V190 && typeof window.EXPANSION_V190.getCurrentWeather === "function") ? window.EXPANSION_V190.getCurrentWeather() : null;
    const weatherId = weather ? (weather.id || weather) : "";
    const weatherBonusType = weatherId === "nang_gat" ? "lua" : weatherId === "mua_bao" ? "nuoc" : weatherId === "bao_sam" ? "dien" : weatherId === "bao_tuyet" ? "bang" : "";

    if (!battle || !battle.enemy) {
      return {
        html: [
          `⚔️ <strong>Tư Vấn Chiến Thuật Trực Tiếp (v2.5.0):</strong>`,
          `• Hiện bạn chưa ở trong trận đấu. Khi gặp quái hoang, Boss Màn, Boss Thế Giới hoặc vào Tháp Solo, hãy bấm <b>⚔️ Nên dùng chiêu nào?</b> để AI quét trực tiếp địch và chỉ đích danh chiêu mạnh nhất!`,
          inMirror ? `• 🌀 <b>Cảnh báo Thế Giới Gương đang BẬT:</b> Toàn bộ bảng khắc hệ đang <b>ĐẢO NGƯỢC</b> (Lửa khắc Nước, Nước khắc Cỏ, Cỏ khắc Lửa, Điện khắc Đất)!` : `• 🌦️ <b>Mẹo Thời Tiết:</b> Chiêu trùng hệ với thời tiết hiện tại được cộng thêm <b>+20% sát thương</b>.`
        ].join("<br/>"),
        chips: buildDynamicQuickChips(ctx).slice(0, 4)
      };
    }

    const enemy = battle.enemy;
    const eData = ctx.quaiDb[enemy.id] || {};
    const eType = enemy.he || eData.he || "thuong";
    const eName = enemy.tenRieng || enemy.ten || eData.ten || enemy.id;
    const team = Array.isArray(st.doiHinh) ? st.doiHinh.filter(q => q && !q.isEgg && (q.hp == null || q.hp > 0)) : [];

    let bestPick = null;
    team.forEach((mon) => {
      const mData = ctx.quaiDb[mon.id] || {};
      const mType = mon.he || mData.he || "thuong";
      const moves = Array.isArray(mon.chieu) ? mon.chieu : (Array.isArray(mData.chieu) ? mData.chieu : []);
      moves.forEach((mvRef) => {
        const mvId = typeof mvRef === "string" ? mvRef : (mvRef && mvRef.id);
        const mv = (typeof mvRef === "object" && mvRef && mvRef.ten) ? mvRef : (ctx.chieuDb[mvId] || null);
        if (!mv) return;
        const pwr = Number(mv.sucManh || mv.power || 45);
        if (pwr <= 0) return;
        const mvType = mv.he || mType;
        let mult = (ctx.khacChe && ctx.khacChe[mvType] && ctx.khacChe[mvType][eType]) ? ctx.khacChe[mvType][eType] : 1.0;
        if (inMirror && window.MIRROR_FIREWORKS_V220 && typeof window.MIRROR_FIREWORKS_V220.invertTypeMultiplier === "function") {
          mult = window.MIRROR_FIREWORKS_V220.invertTypeMultiplier(mult);
        }
        const stab = (mvType === mType) ? 1.2 : 1.0;
        const wMult = (weatherBonusType && mvType === weatherBonusType) ? 1.2 : 1.0;
        const score = pwr * mult * stab * wMult * (1 + (mon.cap || 1) * 0.015);
        if (!bestPick || score > bestPick.score) {
          bestPick = { mon, mName: mon.tenRieng || mon.ten || mData.ten || mon.id, mvName: mv.ten || mvId, mvType, mult, wMult, score };
        }
      });
    });

    const lines = [
      `⚔️ <strong>Phân Tích Trận Đấu Trực Tiếp — Địch: ${eName} (Lv.${enemy.cap || 1} • Hệ ${eType.toUpperCase()})</strong>`
    ];
    if (inMirror) lines.push(`• 🌀 <b>THẾ GIỚI GƯƠNG ĐANG BẬT:</b> AI đã tự động <b>ĐẢO NGƯỢC Bảng Khắc Hệ</b> cho bạn!`);
    if (weatherBonusType) lines.push(`• 🌦️ <b>Thời tiết đang tăng +20% sát thương</b> cho chiêu hệ <b>${weatherBonusType.toUpperCase()}</b>!`);

    if (bestPick) {
      const effLabel = bestPick.mult > 1.05 ? `🔥 Siêu Khắc Chế (×${bestPick.mult.toFixed(2)})` : (bestPick.mult < 0.95 ? `⚠️ Kém hiệu quả (×${bestPick.mult.toFixed(2)})` : `⚖️ Trung tính (×1.0)`);
      lines.push(`• 🏆 <b>Gợi ý tối ưu nhất ngay lúc này:</b> Tung <b>${bestPick.mName} (Lv.${bestPick.mon.cap || 1})</b> và bấm chiêu <b>【${bestPick.mvName}】</b>!`);
      lines.push(`• 📊 <b>Hiệu quả:</b> ${effLabel}${bestPick.wMult > 1 ? " + 🌦️ +20% Thời Tiết" : ""}.`);
    } else {
      lines.push(`• 💡 Ưu tiên tung Pokémon có chỉ số Tốc/Công cao nhất trong đội hình và dùng chiêu sát thương chủ lực!`);
    }

    return {
      html: lines.join("<br/>"),
      chips: buildDynamicQuickChips(ctx).slice(0, 4)
    };
  }

  // LIVE INSPECTOR 2: CAR & BRIDGE 6->7+ READINESS AUDITOR
  function buildLiveCarBridgeAuditV250(ctx) {
    const st = ctx.state || {};
    const xh = st.xeHoi || {};
    const carDb = (window.ARROW_RAIN_BRIDGE && window.ARROW_RAIN_BRIDGE.DU_LIEU_XE_HOI) || (typeof DU_LIEU_XE_HOI !== "undefined" ? DU_LIEU_XE_HOI : {});
    const activeId = xh.activeCarId || "xe_skibidi";
    const carInfo = carDb[activeId] || { ten: "Xe Khởi Đầu", gia: 0, doBenMax: 100 };
    const owned = (xh.soHuu && xh.soHuu[activeId]) ? xh.soHuu[activeId] : { doBen: carInfo.doBenMax || 100 };
    const maxHp = (window.EXPANSION_V190 && window.EXPANSION_V190.getEffectiveMaxHp) ? window.EXPANSION_V190.getEffectiveMaxHp(activeId) : (carInfo.doBenMax || 100);
    const curHp = Math.round(owned.doBen != null ? owned.doBen : maxHp);
    const armorPct = (window.EXPANSION_V190 && window.EXPANSION_V190.getEffectiveArmorPct) ? Math.round(window.EXPANSION_V190.getEffectiveArmorPct(activeId) * 100) : Math.round((carInfo.giamSatThuongTen || 0) * 100);
    const tuning = (window.EXPANSION_V190 && window.EXPANSION_V190.getCarTuning) ? window.EXPANSION_V190.getCarTuning(activeId) : { armorLv: 0, nitroLv: 0 };
    const gold = Math.floor(st.vang || 0);
    const scrap = Math.floor((st.tuiDo && st.tuiDo.manh_thep) || 0);

    const curMapObj = (st.banDoHienTai && ctx.banDoDb && ctx.banDoDb[st.banDoHienTai]) ? ctx.banDoDb[st.banDoHienTai] : { soThuTu: 1 };
    const mapNum = curMapObj.soThuTu || 1;
    const nextBridge = mapNum >= 9 ? "Cầu 9→10" : mapNum >= 8 ? "Cầu 8→9" : mapNum >= 7 ? "Cầu 7→8" : "Cầu Mưa Tên 6→7";
    const reqHp = mapNum >= 9 ? 1150 : mapNum >= 8 ? 880 : mapNum >= 7 ? 520 : 280;

    const ready = curHp >= reqHp;
    const repairCost = Math.max(0, Math.round((maxHp - curHp) * 1.5));
    const nextCarCandidate = Object.values(carDb).find(c => c && (c.doBenMax || 0) >= reqHp && (!xh.soHuu || !xh.soHuu[c.id]));

    const lines = [
      `🚗 <strong>Kiểm Định Siêu Xe &amp; Vượt ${nextBridge} (Trực Tiếp):</strong>`,
      `• <b>Xe đang trang bị:</b> <b>${carInfo.ten}</b> — Độ bền: <b>${curHp}/${maxHp} HP</b> • Kháng tên: <b>${armorPct}%</b> (Giáp Gầm Lv.${tuning.armorLv || 0}, Nitro Lv.${tuning.nitroLv || 0}).`,
      `• <b>Tài sản hiện có:</b> 🪙 <b>${gold.toLocaleString()} Vàng</b> • 🔩 <b>${scrap} Mảnh Thép Vụn</b>.`,
      ready
        ? `• ✅ <b>ĐÁNH GIÁ: ĐỦ SỨC VƯỢT ${nextBridge}!</b> Nhớ giữ <b>Boost (Shift)</b> và lạng lách tránh mũi tên đỏ.`
        : `• ⚠️ <b>CẢNH BÁO: NGUY CƠ NỔ XE TRÊN ${nextBridge}!</b> Cần tối thiểu <b>~${reqHp} HP</b> để qua cầu an toàn.`
    ];
    if (!ready) {
      if (curHp < maxHp) {
        lines.push(`• 🔧 <b>Sửa đầy giáp hiện tại:</b> Tốn khoảng <b>${repairCost.toLocaleString()} 🪙 Vàng</b> tại Gara${gold >= repairCost ? " (bạn đủ Vàng sửa ngay!)" : ` (cần thêm ${(repairCost - gold).toLocaleString()} Vàng)`}.`);
      }
      if (nextCarCandidate) {
        const diffG = Math.max(0, (nextCarCandidate.gia || 0) - gold);
        lines.push(`• 🚘 <b>Gợi ý nâng cấp:</b> Mua <b>${nextCarCandidate.ten}</b> (${nextCarCandidate.doBenMax} HP, giá ${(nextCarCandidate.gia || 0).toLocaleString()} 🪙)${diffG === 0 ? " — <b>Bạn đã đủ Vàng mua ngay tại Showroom!</b>" : ` — Cần cày thêm <b>${diffG.toLocaleString()} 🪙 Vàng</b>.`}`);
      }
      lines.push(`• 🛡️ <b>Mẹo rẻ hơn:</b> Vào <b>Gara → ⚙️ Độ Phụ Tùng</b> lắp thêm <b>Giáp Gầm Chống Tên</b> bằng Mảnh Thép Vụn (+80 đến +450 HP)!`);
    }

    return {
      html: lines.join("<br/>"),
      chips: buildDynamicQuickChips(ctx).slice(0, 4)
    };
  }

  // LIVE INSPECTOR 3: PROGRESS, POKÉDEX MISSING BY MAP & FARM/CAMP HARVEST CHECK
  function buildLiveProgressAndNextStepV250(ctx) {
    const st = ctx.state || {};
    const lines = [`📋 <strong>Báo Cáo Tiến Độ &amp; Hướng Đi Tối Ưu Ngay Lúc Này:</strong>`];

    // 1. Check Villa Farm ripe crops
    let ripeFarm = 0, growingFarm = 0;
    const plots = (st.villaV210 && Array.isArray(st.villaV210.plots)) ? st.villaV210.plots : [];
    plots.forEach(pl => {
      if (pl && pl.seedId) {
        if ((pl.remainingSec || 0) <= 0) ripeFarm++;
        else growingFarm++;
      }
    });
    if (ripeFarm > 0) {
      lines.push(`• 🌾 <b>Vườn Biệt Thự:</b> Có <b>${ripeFarm} ô cây ĐÃ CHÍN</b>! Hãy về Biệt Thự thu hoạch ngay để nấu ăn &amp; chế thuốc miễn phí.`);
    } else if (growingFarm > 0) {
      lines.push(`• 🌱 <b>Vườn Biệt Thự:</b> Đang trồng ${growingFarm}/6 ô (đồng hồ chạy trực tuyến).`);
    } else {
      lines.push(`• 🌱 <b>Vườn Biệt Thự:</b> Đang trống 6/6 ô — hãy gieo Hạt Giống Berry/Nấm để tận dụng thời gian chơi!`);
    }

    // 2. Check Training Camp
    const camp = (st.expansionV190 && st.expansionV190.trainingCamp) ? st.expansionV190.trainingCamp : null;
    if (camp && Array.isArray(camp.slots)) {
      const busy = camp.slots.filter(sl => sl && sl.monUid);
      const readyExp = busy.reduce((sum, sl) => sum + Math.floor(sl.storedExp || 0), 0);
      if (readyExp > 0) {
        lines.push(`• 🏋️ <b>Trại Huấn Luyện:</b> Có <b>+${readyExp.toLocaleString()} EXP</b> tích lũy sẵn sàng nhận cho ${busy.length} Pokémon!`);
      } else if (busy.length === 0) {
        lines.push(`• 🏋️ <b>Trại Huấn Luyện:</b> Đang trống — gửi Pokémon dự bị vào để nhận EXP tự động khi bạn đang chơi!`);
      }
    }

    // 3. Scan PokéDex progress & missing species by current Map
    if (window.VILLA_POKEDEX_V210 && typeof window.VILLA_POKEDEX_V210.getDexProgress === "function") {
      const prog = window.VILLA_POKEDEX_V210.getDexProgress();
      const caughtSet = new Set(Array.isArray(st.boSuuTap) ? st.boSuuTap : []);
      if (Array.isArray(st.doiHinh)) st.doiHinh.forEach(q => { if (q && q.id) caughtSet.add(q.id); });
      const curMap = (st.banDoHienTai && ctx.banDoDb && ctx.banDoDb[st.banDoHienTai]) ? ctx.banDoDb[st.banDoHienTai] : null;
      const missingHere = [];
      if (curMap && Array.isArray(curMap.quaiHoang)) {
        curMap.quaiHoang.forEach(qid => {
          const id = typeof qid === "string" ? qid : (qid && qid.id);
          if (id && !caughtSet.has(id) && ctx.quaiDb[id]) missingHere.push(ctx.quaiDb[id].ten || id);
        });
      }
      lines.push(`• 📖 <b>PokéDex:</b> Đã bắt <b>${prog.caughtCount}/${prog.total} (${prog.pct}%)</b>.`);
      if (missingHere.length > 0) {
        lines.push(`• 🔍 <b>Còn thiếu ngay tại ${curMap.ten}:</b> ${missingHere.slice(0, 5).join(", ")}${missingHere.length > 5 ? ` (+${missingHere.length - 5} loài)` : ""}.`);
      } else if (curMap) {
        lines.push(`• ✅ Bạn đã bắt đủ toàn bộ quái hoang tại <b>${curMap.ten}</b> — hãy tiến sang Map kế tiếp hoặc bấm <b>K</b> xem các Map còn thiếu!`);
      }
    }

    return {
      html: lines.join("<br/>"),
      chips: buildDynamicQuickChips(ctx).slice(0, 4)
    };
  }

  function buildV230StyleBuddyRadioAnswer(qExp, ctx) {
    const sbr = (typeof window.STYLE_BUDDY_RADIO_V230 !== "undefined") ? window.STYLE_BUDDY_RADIO_V230 : null;
    const radioNow = sbr ? sbr.getCurrentRadioName() : "4. Tắt Radio";
    const buddy = sbr ? sbr.getSelectedBuddy() : null;
    const buddyName = buddy ? (buddy.tenRieng || buddy.ten || buddy.id) : "Pokémon đầu đội hình";

    if (/\b(radio|dai phat thanh|nhac xe|phim r|kenh|synth|neon|den gam|drift|khoi xe|khoi drift)\b/.test(qExp)) {
      return {
        html: [
          `📻 <strong>Đài Radio 4 Kênh (Phím R) &amp; Độ Đèn Neon / Drift Siêu Xe (v2.3.0):</strong>`,
          `• <b>Car Synth-Radio (0KB Web Audio API):</b> Khi ngồi vào ghế lái bất kỳ chiếc nào trong 10 siêu xe, bấm phím <b>R</b> (hoặc nút trên thanh Radio góc HUD) để đổi 4 kênh: <i>1. Chill Bờ Biển (Lo-fi)</i>, <i>2. Cao Tốc Rượt Đuổi (Synthwave)</i>, <i>3. Chiến Đấu Hào Hùng (8-bit)</i>, <i>4. Tắt Radio</i>. (Hiện tại: <b>${radioNow}</b>)`,
          `• <b>Độ Đèn Gầm Neon &amp; Vệt Khói Drift:</b> Vào <b>Gara Xe → tab 🌈 Neon &amp; Drift</b> (hoặc Menu → 📻 Radio &amp; Đèn Neon) để lắp <b>Đèn Gầm Neon</b> (Xanh ngọc, Tím không gian, Đỏ lửa, Cầu vồng RGB) và <b>Vệt Khói Drift</b> phát sáng mỗi khi bẻ lái gấp hoặc bật Boost!`
        ].join("<br/>"),
        suggestions: ["Mở Tủ Đồ Thời Trang", "Cách chọn Pokémon Đồng Hành", "Cách độ phụ tùng xe"]
      };
    }

    if (/\b(dong hanh|buddy|di theo|ghe phu|nhat do|nhat vang|nhat ho)\b/.test(qExp)) {
      return {
        html: [
          `🐾 <strong>Hệ Thống Pokémon Đồng Hành Thông Minh (v2.3.0):</strong>`,
          `• <b>Cách chọn:</b> Bấm nút <b>🧥</b> trên HUD (hoặc <b>Menu → 🧥 Tủ Đồ &amp; Đồng Hành → tab 🐾 Pokémon Đồng Hành</b>) để chọn bất kỳ Pokémon nào trong đội hình. (Đang chọn: <b>${buddyName}</b>)`,
          `• <b>Hiệu ứng &amp; Tương tác:</b> Giữ nguyên hào quang <b>✨ Shiny</b> &amp; <b>🧬 Lai Tạo Gen</b>; tự động nhảy lên <b>ghế phụ bên cạnh</b> khi bạn lái 10 siêu xe 4 chỗ; khi đi bộ sẽ tự chạy nhặt hộ <b>🪙 Vàng lẻ / 🍓 Quả Mọng Berry</b> và tăng điểm <b>❤️ Thân Thiết (Bond)</b> theo thời gian chơi!`
        ].join("<br/>"),
        suggestions: ["Mở Tủ Đồ Thời Trang", "Cách bật Radio xe (Phím R)", "Cách nấu ăn tăng Thân Thiết"]
      };
    }

    return {
      html: [
        `🧥 <strong>Tủ Đồ Thời Trang Huấn Luyện Viên (v2.3.0):</strong>`,
        `• <b>Cách mở:</b> Bấm nút <b>🧥</b> ngay trên HUD hoặc vào <b>Menu → 🧥 Tủ Đồ &amp; Đồng Hành</b>.`,
        `• <b>Tùy biến 3D &amp; Đồng bộ P2P/LAN:</b> Mua bằng <b>🪙 Vàng</b> hoặc <b>💠 BP</b> để đổi <b>Mũ Lưỡi Trai / Mũ Cao Bồi / Tóc Vuốt Ngược / Mũ Đua</b>, <b>8 màu Áo Khoác</b>, <b>Balo Phiêu Lưu / Cyber</b> và <b>Kính Râm</b> — diện mạo mới đồng bộ trực tiếp sang màn hình bạn bè khi chơi chung P2P!`
      ].join("<br/>"),
      suggestions: ["Cách chọn Pokémon Đồng Hành", "Cách bật Radio xe (Phím R)", "Độ Đèn Neon & Khói Drift"]
    };
  }

    function buildV220MirrorFireworksAnswer(qExp, ctx) {
    const mf = (typeof window.MIRROR_FIREWORKS_V220 !== "undefined") ? window.MIRROR_FIREWORKS_V220 : null;
    const inMirror = mf ? mf.isInMirrorWorld() : false;
    const st = ctx.state || {};
    const stones = st.tuiDo?.da_khong_gian || 0;

    if (/\b(phao hoa|xuong phao hoa|le hoi|phim g|pokeball|sao bang|rong lua)\b/.test(qExp)) {
      return {
        html: [
          `🎆 <strong>Xưởng Pháo Hoa Nghệ Thuật &amp; Lễ Hội Trên Biển (Phím G / nút 🎆):</strong>`,
          `• <b>Công thức chế tạo (Menu → 🎆 Xưởng Pháo Hoa):</b> <b>1 🍓 Berry + 1 🍄 Nấm Phát Sáng + 200🪙</b> = 2 quả Pháo Hoa tùy chọn <b>4 Màu</b> (Đỏ Rực, Xanh Băng, Vàng Kim, Cầu Vồng) × <b>4 Hình Dáng</b> (PokéBall, Trái Tim, Sao Băng, Rồng Lửa).`,
          `• <b>Bắn từ Siêu Xe &amp; Đồng bộ P2P:</b> Bấm phím <b>G</b> (đẹp nhất trên Cầu Vượt Biển ban đêm!) để bắn pháo hoa phản chiếu mặt biển &amp; chia sẻ trực tiếp cho bạn bè trong phòng P2P.`,
          `• <b>✨ Buff Lễ Hội 60 giây:</b> Tăng ngay <b>+20% tỷ lệ bắt Pokémon</b> và <b>+15% tỷ lệ gặp quái Hiếm</b>!`
        ].join("<br>"),
        chips: [{ label: "🌀 Luật Thế Giới Gương", query: "Thế Giới Gương khắc hệ thế nào?" }, { label: "📖 Tiến độ PokéDex", query: "Tiến độ PokéDex của tôi?" }]
      };
    }

    return {
      html: [
        `🌀 <strong>Thế Giới Gương &amp; Rối Loạn Không Gian${inMirror ? " (⚠️ BẠN ĐANG Ở TRONG THẾ GIỚI GƯƠNG!)" : ""}:</strong>`,
        `• <b>🔄 Đảo Chiều Bảng Khắc Hệ (LUẬT NGƯỢC):</b> Trong Thế Giới Gương, <b>🔥 Lửa khắc 💧 Nước</b>, <b>💧 Nước khắc 🌿 Cỏ</b>, <b>🌿 Cỏ khắc 🔥 Lửa</b>, <b>⚡ Điện khắc 🪨 Đất</b>!`,
        `• <b>Quy luật cổng:</b> Xuất hiện mỗi <b>12–15 phút</b> chơi trực tuyến, duy trì <b>5 phút</b> (tự tạm dừng khi ẩn tab, có nút Thoát Sớm), giảm <b>30% trọng lực</b> giúp xe &amp; nhân vật bật cao hơn.`,
        `• <b>Phần thưởng (🌌 Đá Không Gian hiện có: ${stones}):</b> Quái dị biến âm bản thưởng <b>2× EXP</b> &amp; rơi <b>🌌 Đá Không Gian</b> (1 Đá = +10 Công/Thủ/Tốc vĩnh viễn; 2 Đá = 1 💎 Tinh Thể Tiến Hóa)!`
      ].join("<br>"),
      chips: [{ label: "🎆 Công thức Pháo Hoa", query: "Cách chế tạo và bắn Pháo Hoa?" }, { label: "📖 Tiến độ PokéDex", query: "Tiến độ PokéDex của tôi?" }]
    };
  }

  function buildV210VillaPokedexAnswer(qExp, ctx) {
    const vp = (typeof window.VILLA_POKEDEX_V210 !== "undefined") ? window.VILLA_POKEDEX_V210 : null;
    const prog = vp ? vp.getDexProgress() : { caughtCount: 0, total: 1, pct: 0 };
    const ripe = vp ? vp.getRipePlotCount() : 0;

    if (/\b(biet thu|vuon|trong trot|hat giong|thu hoach|trung bay xe|ke huy hieu|farm|berry farm)\b/.test(qExp)) {
      return {
        html: [
          `🏡 <strong>Biệt Thự Nông Trại &amp; Sân Trưng Bày 3 Siêu Xe:</strong>`,
          ripe > 0
            ? `🧺 <b>NHẮC NHỞ THU HOẠCH:</b> Bạn đang có <b>${ripe} ô đất đã chín quả</b> ngoài Vườn Biệt Thự! Hãy mở <b>Menu → 🏡 Biệt Thự &amp; Vườn</b> để thu hoạch ngay!`
            : `🌱 <b>Vườn 6 Ô Đất (Active Online Only):</b> Gieo Hạt Berry (60s), Nấm Phát Sáng (110s), Thảo Dược Hiếm (180s) — chỉ lớn khi đang mở game (tự dừng khi ẩn tab) để nấu ăn &amp; chế tạo Thuốc HP / Bình Hồi PP miễn phí.`,
          `• <b>🚘 3 Bục Trưng Bày Xe:</b> Đặt 3 siêu xe tâm đắc trước sân Biệt Thự khoe với bạn bè P2P (phủ <b>Sơn Hoàng Kim Gold Chrome</b> khi đạt 100% PokéDex!).`,
          `• <b>🖼️ Kệ Huy Hiệu &amp; Ảnh:</b> Tự động trưng bày Huy Hiệu Tháp Solo &amp; ảnh kỷ niệm PokéSnap.`
        ].join("<br>"),
        chips: [{ label: "📖 Tiến độ PokéDex & loài thiếu", query: "Tiến độ PokéDex của tôi? Còn thiếu con nào?" }, { label: "⛺ Công thức nấu ăn", query: "Công thức nấu ăn dã ngoại?" }]
      };
    }

    const nextMilestone = prog.pct < 25 ? 25 : prog.pct < 50 ? 50 : prog.pct < 75 ? 75 : 100;
    const missing = vp ? vp.getMissingSpeciesRecommendations(4) : [];
    const missLines = missing.length
      ? missing.map(m => `• <b>${m.ten}</b> (Hệ ${m.he}) → tìm tại: <b>${m.maps.join(", ")}</b>`).join("<br>")
      : `🎉 Bạn đã sưu tầm trọn vẹn <b>100% PokéDex</b> — mở khóa <b>Sơn Hoàng Kim Gold Chrome</b> &amp; danh hiệu <b>👑 Bậc Thầy PokéDex</b>!`;

    return {
      html: [
        `📖 <strong>Bách Khoa Sống PokéDex (Phím K): ${prog.caughtCount}/${prog.total} loài (${prog.pct}%)</strong>${ripe > 0 ? ` • 🧺 <b>${ripe} ô vườn đã chín!</b>` : ""}`,
        `• <b>Mốc Đặc Quyền tiếp theo (${nextMilestone}%):</b> 25% (-15% mua/sửa 10 xe) • 50% (+20% tốc vườn &amp; +15% Vàng) • 75% (×1.5 Shiny &amp; Tinh Thể) • 100% (Sơn Hoàng Kim &amp; 👑 Bậc Thầy PokéDex).`,
        `• <b>Gợi ý loài còn thiếu để bắt ngay:</b><br>${missLines}`
      ].join("<br>"),
      chips: [{ label: "🏡 Xem Vườn Biệt Thự", query: "Vườn Biệt Thự có cây nào chín chưa?" }, { label: "🚗 Nên mua xe nào?", query: "Làm sao qua Màn 7? Nên mua xe nào?" }]
    };
  }

  function buildV200SandboxAnswer(qExp, ctx) {
    const st = ctx.state || {};
    const sb = (typeof window.SANDBOX_V200 !== "undefined") ? window.SANDBOX_V200.ensureSandboxState() : (st.sandboxV200 || {});

    if (/\b(cam trai|nau an|nau nuong|sup cay|tra thao moc|banh ngot|than thiet|bond|berry|nam phat sang|mat ong|ca tuoi)\b/.test(qExp)) {
      const td = st.tuiDo || {};
      return {
        html: [
          `⛺ <strong>Cắm Trại &amp; Nấu Ăn Dã Ngoại (Bấm ⛺ trên HUD khi đi bộ):</strong>`,
          `• <b>Nguyên liệu hiện có:</b> 🍓 Berry: <b>${td.qua_mong_berry || 0}</b> • 🍄 Nấm: <b>${td.nam_phat_sang || 0}</b> • 🍯 Mật Ong: <b>${td.mat_ong_rung || 0}</b> • 🐟 Cá Tươi: <b>${td.ca_tuoi || 0}</b>.`,
          `• <b>3 Công thức Buff 10 phút:</b> 🌶️ <b>Súp Cay</b> (2 Berry + 1 Nấm → +25% Chí mạng), 🍵 <b>Trà Thảo Mộc</b> (2 Berry + 1 Mật Ong → hồi 10% HP sau mỗi trận), 🍰 <b>Bánh Ngọt Ánh Sao</b> (1 Mật Ong + 1 Cá + 1 Nấm → ×1.5 quái Hiếm/Shiny).`,
          `• <b>❤️ Thân Thiết (80+):</b> Khuấy trúng vùng Xanh-Vàng cộng <b>+15 ❤️</b>; mốc 80+ giúp Pokémon tự <b>né Chí mạng</b> hoặc <b>gồng mình trụ lại 1 HP</b>!`
        ].join("<br>"),
        chips: [{ label: "📸 Mẹo săn ảnh PokéSnap", query: "Mẹo hoàn thành nhiệm vụ chụp ảnh PokéSnap?" }, { label: "🧬 Tư vấn ghép Gen Đột Biến", query: "Nên ghép nội tại Gen nào?" }]
      };
    }

    if (/\b(chup anh|nhiep anh|pokesnap|photo|san anh|bo loc|phim p)\b/.test(qExp)) {
      const done = (sb.completedPhotos || []).length;
      return {
        html: [
          `📸 <strong>Chế Độ Nhiếp Ảnh PokéSnap (Phím P hoặc nút 📸 trên HUD):</strong>`,
          `• <b>Tiến độ Nhiệm Vụ Giáo Sư:</b> Đã hoàn thành <b>${done}/5 thử thách</b> • Ảnh kỷ niệm đã lưu: <b>${(sb.savedPhotos || []).length}</b>.`,
          `• <b>Tính năng:</b> Tạm dừng thế giới, xoay camera 360°, chỉnh góc nghiêng/zoom, chọn 3 bộ lọc (<b>Anime Tươi Sáng / Hoàng Hôn / Cổ Điển</b>) và tải thẳng file <b>.png</b> về máy!`,
          `• <b>Mẹo săn điểm:</b> Đưa chủ thể (xe 4 chỗ, lửa trại, Cầu Vượt Biển, Tháp Solo hoặc Shiny) vào chính giữa khung hình trước khi bấm <b>📷 CHỤP &amp; TẢI .PNG</b> để nhận <b>500–800🪙 + 60–100 BP</b>!`
        ].join("<br>"),
        chips: [{ label: "🏎️ Rượt Xe Trộm & Bóng Đá Xe", query: "Cách chơi Rượt Đuổi Xe Trộm và Bóng Đá Xe Hơi?" }, { label: "⛺ Công thức nấu ăn", query: "Công thức nấu ăn dã ngoại?" }]
      };
    }

    if (/\b(ruot duoi|xe trom|bong da xe|car soccer|dau truong toc do|khien nang luong)\b/.test(qExp)) {
      return {
        html: [
          `🏎️ <strong>Đấu Trường Tốc Độ (Menu → 🚨 Rượt Xe Trộm / ⚽ Bóng Đá Xe Hơi):</strong>`,
          `• <b>🚨 Rượt Đuổi Xe Trộm Báu Vật:</b> Tự xuất hiện định kỳ khi lái xe hoặc bật thủ công. Giữ <b>Shift Boost</b> húc liên tiếp phá vỡ <b>100% Khiên Năng Lượng</b> để cướp <b>2.500–4.500🪙, 3–5 🔩 Mảnh Thép Vụn &amp; 1 💎 Tinh Thể</b>!`,
          `• <b>⚽ Bóng Đá Xe Hơi (Thắng: ${sb.soccerWins || 0}):</b> Lái xe húc quả bóng khổng lồ vào khung thành <b>ĐỎ</b> trước AI (ghi 3 bàn trước thắng ngay <b>+1.500🪙 &amp; +2 🔩 Mảnh Thép</b>)!`
        ].join("<br>"),
        chips: [{ label: "🧬 Tư vấn ghép Gen Đột Biến", query: "Nên ghép nội tại Gen nào?" }, { label: "⚙️ Độ phụ tùng xe", query: "Cách độ phụ tùng xe?" }]
      };
    }

    // 4. Phòng Thí Nghiệm Lai Tạo & Biến Dị Gen
    return {
      html: [
        `🧬 <strong>Phòng Thí Nghiệm Lai Tạo &amp; Biến Dị Gen (Menu → 🧬 Phòng Thí Nghiệm Gen):</strong>`,
        `• <b>Cách ghép:</b> Chọn <b>1 Pokémon Chính</b> (Đội hình) + <b>1 Pokémon Nguyên Liệu</b> (Kho PC) + <b>1 💎 Tinh Thể Tiến Hóa</b> để gắn Nội Tại Đột Biến &amp; nhãn <b>[Đột Biến]</b> lưu vĩnh viễn tên bạn trong JSON Save.`,
        `• <b>Gợi ý ghép tối ưu:</b> Quái chủ lực hệ <b>Lửa/Nước</b> ghép nguyên liệu hệ <b>Điện</b> (⚡ <b>Tốc Độ Sấm Sét</b>: +25% Tốc &amp; +10% Chí mạng); quái đánh lâu dài ghép hệ <b>Cỏ</b> (🌿 <b>Hấp Thụ Sinh Mệnh</b>: hút 15% máu) hoặc hệ <b>Đất</b> (🪨 <b>Giáp Đá Cổ Đại</b>: -18% ST nhận vào)!`
      ].join("<br>"),
      chips: [{ label: "⛺ Công thức nấu ăn", query: "Công thức nấu ăn dã ngoại?" }, { label: "📸 Săn ảnh PokéSnap", query: "Mẹo hoàn thành nhiệm vụ chụp ảnh PokéSnap?" }]
    };
  }

  function buildV190FeatureAnswer(qExp, ctx) {
    const st = ctx.state || {};
    const exp = (typeof window.EXPANSION_V190 !== "undefined") ? window.EXPANSION_V190 : null;
    const scrap = st.tuiDo?.manh_thep_vun || 0;
    const cores = st.tuiDo?.loi_nang_luong || 0;

    // 1. Thời tiết chiến đấu hiện tại
    if (/\b(thoi tiet|troi mua|nang gat|suong mu|ban dem|buff thoi tiet|chieu nao duoc buff)\b/.test(qExp)) {
      const wSum = exp ? exp.getActiveWeatherSummary() : "Đang đồng bộ thời tiết trên HUD.";
      return {
        html: [
          `🌦️ <strong>Hiệu Ứng Thời Tiết Chiến Đấu Hiện Tại:</strong>`,
          `• <b>Đang kích hoạt:</b> ${wSum}`,
          `• <b>🌧️ Trời Mưa / Bão:</b> Chiêu hệ <b>Nước &amp; Điện +20% ST</b> (chiêu <b>Điện đánh trúng 100%</b>, bỏ qua né tránh!); chiêu <b>Lửa -15% ST</b>.`,
          `• <b>☀️ Nắng Gắt:</b> Chiêu hệ <b>Lửa &amp; Cỏ +20% ST</b>; chiêu <b>Nước -15% ST</b>.`,
          `• <b>🌫️ Sương Mù / 🌙 Ban Đêm:</b> Chiêu hệ <b>Bóng Tối / Ma +20% ST</b> &amp; tăng <b>+15% tỷ lệ Chí mạng</b>.`
        ].join("<br>"),
        chips: [{ label: "🔥 Trạng thái Boss Thế Giới", query: "Boss Thế Giới xuất hiện ở đâu?" }, { label: "⚙️ Độ phụ tùng xe", query: "Cách độ phụ tùng xe?" }]
      };
    }

    // 2. Boss Thế Giới Khổng Lồ
    if (/\b(boss the gioi|world boss|boss khong lo|boss 15 phut)\b/.test(qExp)) {
      const wb = exp ? exp.getWorldBossStatus() : { active: false, remainingSec: 900 };
      const statusLine = wb.active && wb.boss
        ? `🔥 <b>ĐANG XUẤT HIỆN:</b> ${wb.boss.name} (<b>Lv.${wb.boss.lv}</b>) tại <b>${wb.boss.mapName}</b>! Bấm nút <b>⚡ Tới Boss</b> trên banner đỏ để dịch chuyển ngay!`
        : `⏳ Chưa xuất hiện — còn khoảng <b>${Math.ceil((wb.remainingSec || 0) / 60)} phút</b> chơi trực tuyến nữa sẽ xuất hiện ngẫu nhiên từ Map 6+.`;
      return {
        html: [
          `🔥 <strong>Sự Kiện Boss Thế Giới Khổng Lồ (2.5× 3D • Lv.95–120+):</strong>`,
          `• ${statusLine}`,
          `• <b>Quy luật:</b> Cứ mỗi <b>15 phút</b> bạn hoạt động trong game, một Boss Thế Giới phóng to <b>2.5×</b> phát hào quang sẽ xuất hiện ngẫu nhiên từ <b>Map 6 trở lên</b>.`,
          `• <b>Phần thưởng khủng:</b> <b>10.000–15.000 🪙 Vàng</b>, <b>2–3 💎 Tinh Thể Tiến Hóa</b>, <b>3–5 ⚡ Lõi Năng Lượng</b> &amp; <b>5 🔩 Mảnh Thép Vụn</b> chế tạo phụ tùng xe!`
        ].join("<br>"),
        chips: [{ label: "🌦️ Thời tiết hiện tại buff gì?", query: "Thời tiết hiện tại buff chiêu gì?" }, { label: "⚙️ Độ phụ tùng xe", query: "Cách độ phụ tùng xe?" }]
      };
    }

    // 3. Trại Huấn Luyện Tự Động (Active Online Only)
    if (/\b(trai huan luyen|huan luyen tu dong|gui pokemon|camp|online only)\b/.test(qExp)) {
      const camp = exp ? exp.ensureCampState() : (st.trainingCamp || { slots: [null, null], pendingGold: 0, pendingCrystals: 0 });
      const activeCount = (camp.slots || []).filter(Boolean).length;
      return {
        html: [
          `🏕️ <strong>Trại Huấn Luyện Tự Động (Chỉ Hoạt Động Khi Đang Mở Game):</strong>`,
          `• <b>Vị trí:</b> Nằm ngay cạnh <b>🏠 Nhà Của Tôi</b> (Đồng Cỏ) hoặc mở nhanh trong <b>Menu → 🏕️ Trại Huấn Luyện</b>.`,
          `• <b>Trạng thái hiện tại:</b> Đang huấn luyện <b>${activeCount}/2 Pokémon dự bị</b> • Kho chờ thu hoạch: <b>${(camp.pendingGold || 0).toLocaleString("vi-VN")}🪙</b> &amp; <b>${camp.pendingCrystals || 0} 💠 Mảnh Đá</b>.`,
          `• <b>Quy tắc trực tuyến:</b> Bộ đếm <b>tự tạm dừng ngay khi ẩn tab / đóng trình duyệt</b> (không tính offline). Mỗi <b>30 giây</b> đang chơi, 2 Pokémon nhận EXP theo cấp &amp; nhặt thêm Vàng lẻ / Mảnh Tinh Thể!`
        ].join("<br>"),
        chips: [{ label: "⚙️ Độ phụ tùng xe", query: "Cách độ phụ tùng xe?" }, { label: "🔥 Boss Thế Giới", query: "Boss Thế Giới xuất hiện ở đâu?" }]
      };
    }

    // 4. Độ Xe & Chế Tạo Phụ Tùng
    const xh = st.xeHoi || {};
    const curCar = xh.activeCarId && ctx.xeDb ? ctx.xeDb[xh.activeCarId] : null;
    const t = (exp && curCar) ? exp.getCarTuning(curCar.id) : { armor: 0, nitro: 0, radar: 0 };
    return {
      html: [
        `⚙️ <strong>Hệ Thống Độ Xe &amp; Chế Tạo Phụ Tùng (Gara → Tab ⚙️ Độ Phụ Tùng):</strong>`,
        `• <b>Nguyên liệu của bạn:</b> 🔩 <b>${scrap} Mảnh Thép Vụn</b> • ⚡ <b>${cores} Lõi Năng Lượng</b> (rơi từ quái Map 7+, thắng Đua Cầu Biển, Boss Thế Giới hoặc nhặt từ xác xe hỏng).`,
        curCar ? `• <b>Xe đang chọn (${curCar.emoji} ${curCar.ten}):</b> Giáp Gầm Lv.${t.armor}/5 • Nitro Lv.${t.nitro}/5 • Radar Lv.${t.radar}/3.` : `• Chọn bất kỳ chiếc xe nào trong 10 mẫu xe ở Gara để độ 3 khe phụ tùng!`,
        `• <b>3 Khe Phụ Tùng:</b> 🛡️ <b>Giáp Gầm Chống Tên</b> (+80→+450 HP &amp; +5%→+15% kháng tên), 🔥 <b>Động Cơ Nitro</b> (-30% hồi Boost &amp; +6%→+28% tốc vượt cầu), 📡 <b>Radar Kho Báu</b> (chỉ hướng rương ẩn khi lái xe).`
      ].join("<br>"),
      chips: [{ label: "🚗 Nên mua xe nào qua Màn 7?", query: "Làm sao qua Màn 7? Nên mua xe nào?" }, { label: "🔥 Boss Thế Giới", query: "Boss Thế Giới xuất hiện ở đâu?" }]
    };
  }

  function buildSoloTowerAnswer(ctx) {
    conversationState.lastTopic = "solo_tower";
    const st = ctx.state || {};
    const vpDb = ctx.vatPhamDb || {};
    const heDb = ctx.heDb || {};
    const quaiDb = ctx.quaiDb || {};
    const soloApi = (typeof window.SOLO_TOWER !== "undefined") ? window.SOLO_TOWER : null;
    const wkInfo = soloApi && typeof soloApi.getWeeklyInfo === "function"
      ? soloApi.getWeeklyInfo()
      : {
          weekId: "Tuần hiện tại",
          countdown: "",
          theme: {
            icon: "🔥",
            ten: "Tuần Bão Lửa",
            moTa: "Chiêu hệ Lửa +35% sát thương.",
            goiY: "Ưu tiên Pokémon hệ Lửa kèm Ngọc Hỏa Diễm.",
            preferredTypes: ["lua", "nuoc", "dat"],
            recommendedItems: ["ngoc_lua", "muscle_band", "leftovers"]
          }
        };
    const theme = wkInfo.theme;
    const wkFloor = st.soloTowerWeeklyFloor || 0;
    const bestFloor = st.soloTowerBestFloor || 0;
    const claimed = Array.isArray(st.claimedWeeklyMilestones) ? st.claimedWeeklyMilestones : [];
    const milestones = soloApi && Array.isArray(soloApi.WEEKLY_MILESTONES) ? soloApi.WEEKLY_MILESTONES : [];
    const unclaimed = milestones.filter(m => wkFloor >= m.floor && !claimed.includes(m.floor));

    // Gom toàn bộ Pokémon hiện có của người chơi (Đội hình + Kho PC, bỏ qua Trứng)
    const roster = [];
    (st.doiHinh || []).forEach(q => { if (q && !q.isEgg) roster.push({ mon: q, where: "Đội hình" }); });
    (st.pcStorage || []).forEach(q => { if (q && !q.isEgg) roster.push({ mon: q, where: "Kho PC" }); });

    const prefTypes = Array.isArray(theme.preferredTypes) ? theme.preferredTypes : ["lua", "nuoc", "co"];
    const rarityScore = { huyen_thoai: 32, cuc_hiem: 24, su_thi: 16, hiem: 10, thuong: 4 };

    function scoreMonForWeek(q) {
      const db = quaiDb[q.id] || {};
      const he = q.he || db.he || "thuong";
      let sc = (Number(q.cap) || 1) * 1.4 + (Number(q.saoThucTinh) || 0) * 12 + (rarityScore[q.doHiem || db.doHiem] || 4);
      if (he === prefTypes[0]) sc += 48;
      else if (he === prefTypes[1]) sc += 30;
      else if (he === prefTypes[2]) sc += 18;
      if (q.isAwakened) sc += 14;
      if (q.heldItem) sc += 6;
      return sc;
    }

    function recommendItemForMon(q, slotIdx) {
      const bag = st.tuiDo || {};
      const he = q.he || (quaiDb[q.id] && quaiDb[q.id].he) || "thuong";
      const typeGem = getBestGemForType(he);
      const candidates = [];
      if (typeGem && typeGem.id) candidates.push(typeGem.id);
      if (Array.isArray(theme.recommendedItems)) theme.recommendedItems.forEach(id => { if (!candidates.includes(id)) candidates.push(id); });
      ["muscle_band", "focus_sash", "leftovers"].forEach(id => { if (!candidates.includes(id)) candidates.push(id); });

      // Nếu Pokémon đang cầm trang bị nằm trong danh sách tối ưu -> giữ nguyên!
      if (q.heldItem && candidates.includes(q.heldItem) && vpDb[q.heldItem]) {
        return { item: vpDb[q.heldItem], status: "đang cầm ✅" };
      }
      // Ưu tiên trang bị đang có sẵn trong Túi đồ
      const inBag = candidates.find(id => (bag[id] || 0) > 0 && vpDb[id]);
      if (inBag) {
        return { item: vpDb[inBag], status: `có sẵn x${bag[inBag]} trong Túi 🎒` };
      }
      // Fallback: đề xuất mua
      const bestId = candidates[slotIdx % candidates.length] || "muscle_band";
      return { item: vpDb[bestId] || { emoji: "🥊", ten: "Băng Đô Sức Mạnh (Muscle Band)" }, status: "nên mua ở Shop/BP" };
    }

    // Chọn ra bộ 3 tối ưu (ưu tiên đa dạng hệ để linh hoạt đổi sân ZZZ)
    const scored = roster.map(it => ({ ...it, score: scoreMonForWeek(it.mon) })).sort((a, b) => b.score - a.score);
    const top3 = [];
    const usedTypes = new Set();
    for (const cand of scored) {
      if (top3.length >= 3) break;
      const he = cand.mon.he || "thuong";
      if (!usedTypes.has(he) || top3.length === 0) {
        top3.push(cand);
        usedTypes.add(he);
      }
    }
    for (const cand of scored) {
      if (top3.length >= 3) break;
      if (!top3.includes(cand)) top3.push(cand);
    }

    let squadHtml = "";
    if (top3.length === 0) {
      squadHtml = `<li>Chưa tìm thấy Pokémon trong đội hình — hãy bắt thêm Pokémon ở Đồng Cỏ rồi quay lại nhé!</li>`;
    } else {
      squadHtml = top3.map((it, idx) => {
        const q = it.mon;
        const he = fmtHe(q.he || "thuong", heDb);
        const rec = recommendItemForMon(q, idx);
        const roleTag = idx === 0 ? "Chủ lực hưởng Buff Tuần" : (idx === 1 ? "Hỗ trợ khắc hệ / Đổi sân" : "Đỡ đòn / Sinh tồn");
        return `<li><b>Slot ${idx + 1}: ${escHtml(q.ten)}</b> (Lv.${q.cap} • ${he} • <i>${it.where}</i>)<br/>` +
          `<span style="color:#67e8f9;">↳ Vai trò:</span> ${roleTag} • <span style="color:#fde047;">Ngọc/Trang bị:</span> <b>${rec.item.emoji} ${escHtml(rec.item.ten)}</b> <i>(${rec.status})</i></li>`;
      }).join("");
    }

    const html = `
      <div class="ai-card-title">🗼 TƯ VẤN THÁP CHẾ ĐỘ SOLO — ${escHtml(wkInfo.weekId)}</div>
      <div class="ai-section">
        <b>${theme.icon} Chủ đề Tuần Này: ${escHtml(theme.ten)}</b><br/>
        • ${escHtml(theme.moTa)}<br/>
        • 📊 Tiến độ của bạn: <b>Tuần này Tầng ${wkFloor}</b> • <b>Kỷ lục: Tầng ${bestFloor}</b>${unclaimed.length > 0 ? ` • <b style="color:#fde047;">🎁 ${unclaimed.length} mốc thưởng chưa nhận!</b>` : ""}
      </div>
      <div class="ai-section">
        <b>⚡ Bộ 3 Pokémon + Ngọc Trang Bị Tối Ưu Nhất Từ Kho Của Bạn:</b>
        <ul style="margin:5px 0 0 16px;padding:0;line-height:1.5;">${squadHtml}</ul>
      </div>
      <div class="ai-section">
        <b>💡 Mẹo Leo Tầng 15+ &amp; Boss Tinh Anh (Mỗi 5 Tầng):</b><br/>
        • Vì <b>không tự hồi HP/PP giữa các tầng</b>, hãy ưu tiên thẻ Resonia <b>🩸 Huyết Ấn Hút 12% HP</b>, <b>🛡️ Khiên Giảm 20% ST</b> và <b>⚡ Xung Kích Đổi Sân</b>.<br/>
        • Khi thấy địch sắp tung chiêu khắc hệ, bấm <b>Đổi Quái (Switch)</b> sang con kháng hệ để vừa né đòn vừa kích hoạt Buff Đổi Sân!<br/>
        • Bấm nút <b>🗼</b> trên thanh HUD để dịch chuyển thẳng tới Sảnh Tháp &amp; nhận <b>💎 Tinh Thể Tiến Hóa</b>!
      </div>
    `;
    return {
      html,
      chips: [
        { label: "🎒 Soi túi đồ tối ưu", query: "Soi túi đồ tối ưu trang bị" },
        { label: "🔥 Bảng khắc hệ", query: "Bảng khắc hệ" },
        { label: "💰 Cày Vàng & Tinh thể", query: "Cách cày Vàng, BP và Tinh thể?" }
      ]
    };
  }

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

    // 2-V250. Smart Fuzzy Intent + Live State Inspector (< 5ms)
    const fuzzyIntent = detectFuzzyIntentV250(qExp);
    if ((fuzzyIntent === "battle_live" || /\b(danh con nay|dung chieu gi|nen dung chieu nao|chieu nao manh|keo dau|trong tran|danh sao|doi thu nay|doi pokemon nao)\b/.test(qExp)) && !/\b(man|map|khu)\s*(10|[1-9])\b/.test(qExp)) {
      return buildLiveBattleTacticsV250(ctx);
    }
    if (fuzzyIntent === "car_bridge_live" && /\b(qua cau|noi khong|du suc|6 7|7 8|8 9|9 10|nang cap xe|up xe|mua xe|sua xe|cau mua ten)\b/.test(qExp)) {
      return buildLiveCarBridgeAuditV250(ctx);
    }
    if (fuzzyIntent === "progress_live" && /\b(lam gi tiep|nen lam gi|huong di|con thieu|thu hoach|co do chin|tien do)\b/.test(qExp)) {
      return buildLiveProgressAndNextStepV250(ctx);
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

    // 4B. V170: Tư vấn Tháp Chế Độ Solo (Chủ đề Tuần + Gợi ý Bộ 3 Pokémon & Ngọc trang bị)
    if (/\b(thap solo|che do solo|solo tower|thap che do solo|chu de tuan|leo thap solo|resonia|thap tuan|zzz|tinh the tien hoa)\b/.test(qExp)) {
      return buildSoloTowerAnswer(ctx);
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

    // 10-V220: Thế Giới Gương (ưu tiên đảo chiều khắc hệ khi đang trong Thế Giới Gương!) & Xưởng Pháo Hoa
    if (/\b(the gioi guong|mirror world|roi loan khong gian|vet nut|da khong gian|phao hoa|xuong phao hoa|le hoi|phim g)\b/.test(qExp) || (typeof window.MIRROR_FIREWORKS_V220 !== "undefined" && window.MIRROR_FIREWORKS_V220.isInMirrorWorld() && /\b(khac he|bang he|so gi|yeu gi|he lua|he nuoc|he co|he dien|he dat)\b/.test(qExp))) {
      return buildV220MirrorFireworksAnswer(qExp, ctx);
    }

    // 10-V230: Thời Trang, Bạn Đồng Hành, Car Radio (R) & Neon/Drift
    if (/\b(thoi trang|tu do|mu cao boi|toc vuot|ao khoac|balo|kinh ram|dong hanh|buddy|ghe phu|nhat ho|radio|dai phat thanh|phim r|synth|neon|den gam|drift|khoi drift)\b/.test(qExp)) {
      return buildV230StyleBuddyRadioAnswer(qExp, ctx);
    }

    // 10-V210: Biệt Thự Nông Trại & Bách Khoa Sống PokéDex
    if (/\b(pokedex|so tay|bach khoa|suu tam|con thieu|dac quyen|son hoang kim|gold chrome|biet thu|vuon|trong trot|hat giong|thu hoach|trung bay xe|ke huy hieu|phim k)\b/.test(qExp)) {
      return buildV210VillaPokedexAnswer(qExp, ctx);
    }

    // 10-V200: Cắm Trại & Nấu Ăn, Nhiếp Ảnh PokéSnap, Rượt Xe Trộm / Bóng Đá Xe & Phòng Thí Nghiệm Gen
    if (/\b(cam trai|nau an|nau nuong|sup cay|tra thao moc|banh ngot|chup anh|nhiep anh|pokesnap|photo|san anh|ruot duoi|xe trom|bong da xe|car soccer|lai tao|bien di|dot bien|phong thi nghiem gen|ghep gen|noi tai gen)\b/.test(qExp)) {
      return buildV200SandboxAnswer(qExp, ctx);
    }

    // 10-V190: Độ phụ tùng xe, Boss Thế Giới, Thời tiết chiến đấu & Trại Huấn Luyện
    if (/\b(do xe|phu tung|manh thep|loi nang luong|giap gam|nitro|radar|boss the gioi|world boss|boss khong lo|thoi tiet|troi mua|nang gat|suong mu|trai huan luyen|huan luyen tu dong|gui pokemon)\b/.test(qExp)) {
      return buildV190FeatureAnswer(qExp, ctx);
    }

    // 10A. V180: Ưu tiên tư vấn 10 Siêu Xe & Cầu Mưa Tên khi hỏi mua xe / cách qua cầu Màn 7
    if (/\b(mua xe|nen mua xe|chon xe|mua ten|cau mua ten|10 xe|sieu xe|sua xe|giap xe|aegis|plasma|titan|suv ho ve|luot gio|thiet giap|lam sao qua man 7|cach qua man 7|qua cau man 7)\b/.test(qExp)) {
      return buildVehicleRaceAnswer(qExp, ctx);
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

  // ---------- 6. QUICK CHIPS ĐỘNG THEO TÌNH HUỐNG THỜI GIAN THỰC ----------
  function buildDynamicQuickChips(ctx) {
    const c = ctx || getCtx();
    const st = c.state || {};

    // V2.5.0 Context-Aware 1-Tap Quick Action Chips (Battle / Driving / Overworld)
    if (getActiveBattleContext(c)) {
      return [
        { label: "⚔️ Nên dùng chiêu nào?", query: "Nên dùng chiêu nào?" },
        { label: "🔄 Đổi Pokémon nào?", query: "Đổi Pokémon nào khắc hệ?" },
        { label: "🌀 Thế Giới Gương / Thời tiết", query: "Thế Giới Gương ảnh hưởng gì?" }
      ];
    }
    if (Boolean(st.xeHoi && st.xeHoi.dangLaiXe && st.xeHoi.activeCarId)) {
      return [
        { label: "🚗 Xe này qua cầu 6→7+ nổi không?", query: "Xe này qua cầu 6 7 nổi không?" },
        { label: "⚙️ Độ Giáp & Đèn Neon", query: "Độ đèn neon và phụ tùng xe" },
        { label: "📻 Đài Radio Xe (R)", query: "Cách bật Radio xe phím R" },
        { label: "📋 Làm gì tiếp theo?", query: "Tôi nên làm gì tiếp theo?" }
      ];
    }
    return [
      { label: "📋 Tôi nên làm gì tiếp theo?", query: "Tôi nên làm gì tiếp theo?" },
      { label: "🔍 PokéDex còn thiếu con gì?", query: "PokéDex còn thiếu con gì?" },
      { label: "🚗 Xe qua cầu 6→7+ nổi không?", query: "Xe này qua cầu 6 7 nổi không?" },
      { label: "🗼 Tháp Solo tuần này", query: "Tháp Solo tuần này đánh sao?" }
    ];
  }

  function _legacyUnusedBuildDynamicQuickChips(ctx) {
    const c = ctx || getCtx();
    const st = c.state || {};
    const chips = [];
    if (getActiveBattleContext(c)) {
      chips.push({ label: "⚔️ Đánh con này dùng chiêu gì?", query: "Đánh con này dùng chiêu gì?" });
    }
    // Đang có sự kiện Cơn Gió Ánh Kim -> ưu tiên chip săn Shiny!
    const isShinyWind = Boolean(st.suKienNgauNhien && st.suKienNgauNhien.id === "gio_anh_kim" && Date.now() < (st.suKienNgauNhien.hetHan || 0));
    if (isShinyWind) {
      chips.push({ label: "✨ Cách săn Shiny nhanh nhất?", query: "Cách săn Shiny nhanh nhất?" });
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
      { label: "🚗 Nên mua xe nào qua Màn 7?", query: "Làm sao qua Màn 7? Nên mua xe nào?" },
      { label: "🗼 Gợi ý Tháp Solo tuần này", query: "Gợi ý đội hình 3 Pokémon leo Tháp Chế Độ Solo tuần này" },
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
