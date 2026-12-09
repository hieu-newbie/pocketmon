/* ==========================================================================
   POCKETMON 3D — PHASE 3 ONLINE ECOSYSTEM (online-ecosystem.js v1.4.0)
   Modular Architecture:
     1. Auth & Player Profile (Avatar, Display Name, Unique PM-XXXXXX ID, Stats)
     2. Cloud Save v2 Snapshots & Restore UI
     3. Friends System (Search, Send/Accept/Reject Requests)
     4. Server-Authoritative PvP 1v1 & 2v2 Lobby, Turn Combat & Match History
     5. Atomic Anti-Duplication Monster Trading (Offer -> Preview -> Dual Confirm)
     6. Server-Verified Seasonal Ranking Leaderboard
     7. DB-Driven Seasonal Events, Daily/Weekly Quests & Claims
   Principles:
     - Zero mock/fake online results: every action talks directly to Supabase RPC/tables
       and clearly surfaces offline/setup state while keeping offline single-player 100% intact.
     - Zero secrets or service_role keys in frontend.
   ========================================================================== */

(function () {
  "use strict";

  const AVATARS = [
    { id: "trainer_fire",    emoji: "🔥", label: "Hỏa Sư" },
    { id: "trainer_water",   emoji: "💧", label: "Thủy Sư" },
    { id: "trainer_grass",   emoji: "🌿", label: "Mộc Sư" },
    { id: "trainer_volt",    emoji: "⚡", label: "Lôi Sư" },
    { id: "trainer_earth",   emoji: "🪨", label: "Thổ Sư" },
    { id: "trainer_crown",   emoji: "👑", label: "Vô Địch" },
    { id: "trainer_star",    emoji: "🌟", label: "Tinh Tú" },
    { id: "trainer_dragon",  emoji: "🐉", label: "Long Kỵ" }
  ];

  const state = {
    activeTab: "profile", // "profile" | "friends" | "pvp" | "trade" | "ranking" | "events"
    profile: null,
    backups: [],
    friends: [],
    friendSearchResults: [],
    pvpMatches: [],
    activeMatch: null,
    pvpPollTimer: null,
    trades: [],
    tradeHistory: [],
    rankings: [],
    events: [],
    eventQuests: [],
    eventClaims: [],
    lastError: "",
    busy: false
  };

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  function toast(msg) {
    if (typeof window.hienThongBaoNoi === "function") window.hienThongBaoNoi(msg);
  }
  function sfx(id) {
    if (typeof window.phatAmThanh === "function") window.phatAmThanh(id);
  }
  function avatarEmoji(id) {
    const f = AVATARS.find(a => a.id === id);
    return f ? f.emoji : "🧢";
  }
  function getClient() {
    return (window.CloudSync && typeof window.CloudSync.getClient === "function")
      ? window.CloudSync.getClient()
      : null;
  }
  function getUser() {
    return (window.CloudSync && typeof window.CloudSync.getUser === "function")
      ? window.CloudSync.getUser()
      : null;
  }
  function isOnlineReady() {
    return Boolean(getClient() && getUser() && (typeof navigator === "undefined" || navigator.onLine !== false));
  }
  function getSpeciesName(speciesId) {
    if (typeof window.DU_LIEU_QUAI !== "undefined" && window.DU_LIEU_QUAI && window.DU_LIEU_QUAI[speciesId]) {
      return window.DU_LIEU_QUAI[speciesId].ten;
    }
    return String(speciesId || "Pokémon");
  }
  function formatTime(iso) {
    if (!iso) return "—";
    try { return new Date(iso).toLocaleString("vi-VN", { hour12: false, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }); }
    catch (_) { return String(iso); }
  }
  function friendlyRpcError(err) {
    const raw = String((err && (err.message || err.details)) || err || "Lỗi không xác định");
    if (/relation .* does not exist|function .* does not exist|Could not find the (?:function|table)/i.test(raw)) {
      return "Máy chủ Supabase chưa chạy migration Phase 3 (`supabase_setup.sql`). Hãy chạy SQL trong Supabase Dashboard để mở khóa đầy đủ tính năng Online!";
    }
    if (/RATE_LIMITED/i.test(raw)) return "⏳ Bạn thao tác quá nhanh, vui lòng thử lại sau vài giây.";
    if (/UNAUTHORIZED/i.test(raw)) return "🔐 Vui lòng đăng nhập tài khoản Online trước.";
    if (/NO_CLOUD_SAVE/i.test(raw)) return "☁️ Hãy bấm 'Đồng bộ ngay' để đẩy đội hình lên Cloud Save trước!";
    if (/ALREADY_CLAIMED/i.test(raw)) return "✅ Bạn đã nhận phần thưởng nhiệm vụ này trong chu kỳ hiện tại.";
    if (/OWNERSHIP_MISMATCH/i.test(raw)) return "🛡️ Server từ chối giao dịch: Pokémon đã thay đổi để chống nhân bản!";
    if (/DUPLICATE_ACTIVE_TRADE/i.test(raw)) return "⚠️ Pokémon này đang nằm trong một giao dịch đang mở.";
    if (/CANNOT_TRADE_LAST_PARTY_MON/i.test(raw)) return "⚠️ Phải giữ ít nhất 1 Pokémon trong đội hình ra trận (hãy chọn từ Kho PC).";
    return raw;
  }

  function getLocalPlayerMetrics() {
    const st = (typeof window.TRANG_THAI !== "undefined") ? window.TRANG_THAI : null;
    if (!st) return { name: "Huấn luyện viên", level: 1, wins: 0, catches: 0, bosses: 0, badges: 0, landmarks: 0 };
    const leadLvl = Array.isArray(st.doiHinh) && st.doiHinh.length
      ? st.doiHinh.reduce((m, q) => Math.max(m, Number(q && q.cap) || 1), 1)
      : 1;
    return {
      name: (st.nhanVat && st.nhanVat.ten) ? st.nhanVat.ten : "Huấn luyện viên",
      level: leadLvl,
      wins: Number(st.thongKe && st.thongKe.soTranThang) || 0,
      catches: Number(st.thongKe && st.thongKe.soQuaiBat) || 0,
      bosses: Array.isArray(st.thuLinhDaHa) ? st.thuLinhDaHa.length : 0,
      badges: Array.isArray(st.huyHieuDaNhan) ? st.huyHieuDaNhan.length : 0,
      landmarks: Array.isArray(st.diemKhamPhaDaMo) ? st.diemKhamPhaDaMo.length : 0
    };
  }

  // ==================== 1. PROFILE & CLOUD BACKUPS ====================
  async function syncProfile(customName, customAvatar) {
    const client = getClient(), user = getUser();
    if (!client || !user) return null;
    const m = getLocalPlayerMetrics();
    try {
      const { data, error } = await client.rpc("profile_ensure_and_sync", {
        p_display_name: customName || (state.profile ? state.profile.display_name : m.name),
        p_avatar_id: customAvatar || (state.profile ? state.profile.avatar_id : "trainer_fire"),
        p_trainer_level: m.level,
        p_stats: { wins: m.wins, catches: m.catches, bosses: m.bosses, badges: m.badges, landmarks: m.landmarks }
      });
      if (error) throw error;
      state.profile = data;
      state.lastError = "";
      return data;
    } catch (e) {
      state.lastError = friendlyRpcError(e);
      return null;
    }
  }

  async function loadProfileAndBackups() {
    await syncProfile();
    if (window.CloudSync && typeof window.CloudSync.listCloudBackups === "function") {
      const res = await window.CloudSync.listCloudBackups();
      state.backups = res.ok ? res.items : [];
    }
  }

  // ==================== 2. FRIENDS ====================
  async function loadFriends() {
    const client = getClient(), user = getUser();
    if (!client || !user) return;
    try {
      const { data, error } = await client
        .from("friendships")
        .select("id, requester_id, addressee_id, status, created_at")
        .or(`requester_id.eq.${user.id},addressee_id.eq.${user.id}`)
        .neq("status", "rejected")
        .order("created_at", { ascending: false });
      if (error) throw error;
      const rows = data || [];
      const otherIds = [...new Set(rows.map(r => (r.requester_id === user.id ? r.addressee_id : r.requester_id)))];
      let profMap = {};
      if (otherIds.length > 0) {
        const { data: profs } = await client
          .from("player_profiles")
          .select("user_id, player_code, display_name, avatar_id, trainer_level, pvp_rating, title")
          .in("user_id", otherIds);
        (profs || []).forEach(p => { profMap[p.user_id] = p; });
      }
      state.friends = rows.map(r => {
        const otherId = r.requester_id === user.id ? r.addressee_id : r.requester_id;
        return {
          ...r,
          isIncoming: r.addressee_id === user.id && r.status === "pending",
          other: profMap[otherId] || { user_id: otherId, player_code: "PM-????", display_name: "HLV", avatar_id: "trainer_fire", trainer_level: 1, pvp_rating: 1000 }
        };
      });
      state.lastError = "";
    } catch (e) {
      state.lastError = friendlyRpcError(e);
    }
  }

  async function searchPlayers(query) {
    const client = getClient(), user = getUser();
    if (!client || !user) return;
    const q = String(query || "").trim();
    if (q.length < 2) { state.friendSearchResults = []; renderHubBody(); return; }
    try {
      const { data, error } = await client
        .from("player_profiles")
        .select("user_id, player_code, display_name, avatar_id, trainer_level, pvp_rating, title")
        .or(`player_code.ilike.%${q}%,display_name.ilike.%${q}%`)
        .neq("user_id", user.id)
        .limit(10);
      if (error) throw error;
      state.friendSearchResults = data || [];
      state.lastError = "";
    } catch (e) {
      state.lastError = friendlyRpcError(e);
    }
    renderHubBody();
  }

  async function sendFriendRequest(playerCode) {
    const client = getClient(); if (!client) return;
    try {
      const { data, error } = await client.rpc("friend_send_request", { p_target_code: playerCode });
      if (error) throw error;
      sfx("ting");
      toast(data && data.status === "already_friends" ? "👥 Hai bạn đã là bạn bè!" : `📨 Đã gửi lời mời kết bạn tới ${playerCode}!`);
      await loadFriends();
    } catch (e) {
      toast("❌ " + friendlyRpcError(e));
    }
    renderHubBody();
  }

  async function respondFriend(friendshipId, action) {
    const client = getClient(); if (!client) return;
    try {
      const { error } = await client.rpc("friend_respond", { p_friendship_id: friendshipId, p_action: action });
      if (error) throw error;
      sfx("bam_nut");
      toast(action === "accept" ? "✅ Đã chấp nhận kết bạn!" : action === "remove" ? "🗑️ Đã hủy kết bạn." : "Đã từ chối lời mời.");
      await loadFriends();
    } catch (e) {
      toast("❌ " + friendlyRpcError(e));
    }
    renderHubBody();
  }

  // ==================== 3. SERVER-AUTHORITATIVE PVP (1v1 & 2v2) ====================
  function stopPvpPolling() {
    if (state.pvpPollTimer) { clearInterval(state.pvpPollTimer); state.pvpPollTimer = null; }
  }

  async function loadPvpMatches() {
    const client = getClient(), user = getUser();
    if (!client || !user) return;
    try {
      const { data, error } = await client
        .from("pvp_matches")
        .select("*")
        .or(`status.eq.waiting,host_id.eq.${user.id},guest_id.eq.${user.id}`)
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      state.pvpMatches = data || [];
      const myActive = state.pvpMatches.find(m => (m.host_id === user.id || m.guest_id === user.id) && (m.status === "waiting" || m.status === "active"));
      state.activeMatch = myActive || (state.activeMatch ? state.pvpMatches.find(m => m.id === state.activeMatch.id) || null : null);
      state.lastError = "";
      if (state.activeMatch && (state.activeMatch.status === "waiting" || state.activeMatch.status === "active")) {
        if (!state.pvpPollTimer) {
          state.pvpPollTimer = setInterval(async () => {
            const modal = document.getElementById("modal-online-hub");
            if (!modal || modal.classList.contains("an") || state.activeTab !== "pvp") { stopPvpPolling(); return; }
            await loadPvpMatches();
            renderHubBody();
          }, 2500);
        }
      } else {
        stopPvpPolling();
      }
    } catch (e) {
      state.lastError = friendlyRpcError(e);
    }
  }

  async function createPvpLobby(mode, inviteCode) {
    const client = getClient(); if (!client) return;
    if (window.CloudSync && typeof window.CloudSync.pushToCloudNow === "function") {
      await window.CloudSync.pushToCloudNow();
    }
    try {
      const { data, error } = await client.rpc("pvp_create_lobby", {
        p_mode: mode === "2v2" ? "2v2" : "1v1",
        p_invite_code: inviteCode ? String(inviteCode).trim() : null
      });
      if (error) throw error;
      state.activeMatch = data;
      sfx("ting");
      toast(`⚔️ Đã mở phòng PvP ${data.room_code} (${data.mode})!`);
      await loadPvpMatches();
    } catch (e) {
      toast("❌ " + friendlyRpcError(e));
    }
    renderHubBody();
  }

  async function joinPvpLobby(roomCode) {
    const client = getClient(); if (!client) return;
    if (window.CloudSync && typeof window.CloudSync.pushToCloudNow === "function") {
      await window.CloudSync.pushToCloudNow();
    }
    try {
      const { data, error } = await client.rpc("pvp_join_lobby", { p_room_code: String(roomCode || "").trim() });
      if (error) throw error;
      state.activeMatch = data;
      sfx("gap_quai");
      toast(`🔥 Đã vào phòng ${data.room_code}! Trận đấu xác thực Server bắt đầu!`);
      await loadPvpMatches();
    } catch (e) {
      toast("❌ " + friendlyRpcError(e));
    }
    renderHubBody();
  }

  async function submitPvpAction(matchId, actionType, moveSlot) {
    const client = getClient(); if (!client) return;
    try {
      const { data, error } = await client.rpc("pvp_submit_action", {
        p_match_id: matchId,
        p_action_type: actionType,
        p_move_slot: Number(moveSlot) || 0
      });
      if (error) throw error;
      state.activeMatch = data;
      sfx(actionType === "guard" ? "am_khien" : "danh_trung");
      if (data && data.status === "completed") {
        await syncProfile();
      }
      await loadPvpMatches();
    } catch (e) {
      toast("❌ " + friendlyRpcError(e));
    }
    renderHubBody();
  }

  async function forfeitPvpMatch(matchId) {
    const client = getClient(); if (!client) return;
    try {
      const { data, error } = await client.rpc("pvp_forfeit_match", { p_match_id: matchId });
      if (error) throw error;
      state.activeMatch = data;
      await syncProfile();
      await loadPvpMatches();
      toast("🏳️ Đã kết thúc/hủy phòng PvP.");
    } catch (e) {
      toast("❌ " + friendlyRpcError(e));
    }
    renderHubBody();
  }

  // ==================== 4. ATOMIC ANTI-DUPLICATION MONSTER TRADING ====================
  async function loadTrades() {
    const client = getClient(), user = getUser();
    if (!client || !user) return;
    try {
      const [{ data: tr, error: e1 }, { data: hist, error: e2 }] = await Promise.all([
        client.from("monster_trades").select("*").or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`).order("created_at", { ascending: false }).limit(15),
        client.from("trade_history").select("*").or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`).order("executed_at", { ascending: false }).limit(15)
      ]);
      if (e1) throw e1;
      if (e2) throw e2;
      state.trades = tr || [];
      state.tradeHistory = hist || [];
      state.lastError = "";
    } catch (e) {
      state.lastError = friendlyRpcError(e);
    }
  }

  function getMyTradeableMonsters() {
    const st = (typeof window.TRANG_THAI !== "undefined") ? window.TRANG_THAI : null;
    if (!st) return [];
    const list = [];
    if (Array.isArray(st.pcStorage)) {
      st.pcStorage.forEach((q, idx) => {
        if (q && !q.isEgg) list.push({ source: "pc", index: idx, label: `[Kho PC #${idx + 1}] ${q.laAnhKim ? "✨ " : ""}${q.ten} (Lv.${q.cap})` });
      });
    }
    if (Array.isArray(st.doiHinh) && st.doiHinh.length > 1) {
      st.doiHinh.forEach((q, idx) => {
        if (q && !q.isEgg) list.push({ source: "party", index: idx, label: `[Đội #${idx + 1}] ${q.laAnhKim ? "✨ " : ""}${q.ten} (Lv.${q.cap})` });
      });
    }
    return list;
  }

  async function createTradeOffer(targetCode, encodedChoice) {
    const client = getClient(); if (!client) return;
    const [source, idxStr] = String(encodedChoice || "").split(":");
    const index = parseInt(idxStr, 10);
    if (!source || Number.isNaN(index)) { toast("⚠️ Vui lòng chọn 1 Pokémon để trao đổi!"); return; }
    if (window.CloudSync && typeof window.CloudSync.pushToCloudNow === "function") {
      await window.CloudSync.pushToCloudNow();
    }
    try {
      const { error } = await client.rpc("trade_create_offer", {
        p_target_code: String(targetCode || "").trim(),
        p_source: source,
        p_index: index
      });
      if (error) throw error;
      sfx("ting");
      toast(`🔄 Đã gửi đề nghị trao đổi tới ${targetCode}!`);
      await loadTrades();
    } catch (e) {
      toast("❌ " + friendlyRpcError(e));
    }
    renderHubBody();
  }

  async function counterTradeOffer(tradeId, encodedChoice) {
    const client = getClient(); if (!client) return;
    const [source, idxStr] = String(encodedChoice || "").split(":");
    const index = parseInt(idxStr, 10);
    if (!source || Number.isNaN(index)) { toast("⚠️ Vui lòng chọn Pokémon bạn muốn trao đổi lại!"); return; }
    if (window.CloudSync && typeof window.CloudSync.pushToCloudNow === "function") {
      await window.CloudSync.pushToCloudNow();
    }
    try {
      const { error } = await client.rpc("trade_counter_offer", {
        p_trade_id: tradeId,
        p_source: source,
        p_index: index
      });
      if (error) throw error;
      sfx("ting");
      toast("👀 Đã đưa Pokémon lên bàn xem trước! Cả 2 bên bấm Xác nhận để hoán đổi nguyên tử.");
      await loadTrades();
    } catch (e) {
      toast("❌ " + friendlyRpcError(e));
    }
    renderHubBody();
  }

  async function confirmTrade(tradeId) {
    const client = getClient(); if (!client) return;
    try {
      const { data, error } = await client.rpc("trade_confirm", { p_trade_id: tradeId });
      if (error) throw error;
      if (data && data.status === "completed") {
        if (window.CloudSync && typeof window.CloudSync.pullFromCloudNow === "function") {
          await window.CloudSync.pullFromCloudNow();
        }
        sfx("len_cap");
        toast("🎉 Trao đổi thành công! Pokémon mới đã được chuyển an toàn vào Kho PC.");
      } else {
        sfx("ting");
        toast("✅ Bạn đã xác nhận! Đang chờ đối tác xác nhận để hoàn tất giao dịch.");
      }
      await loadTrades();
    } catch (e) {
      toast("❌ " + friendlyRpcError(e));
    }
    renderHubBody();
  }

  async function cancelTrade(tradeId) {
    const client = getClient(); if (!client) return;
    try {
      const { error } = await client.rpc("trade_cancel", { p_trade_id: tradeId });
      if (error) throw error;
      sfx("bam_nut");
      toast("Đã hủy / từ chối giao dịch.");
      await loadTrades();
    } catch (e) {
      toast("❌ " + friendlyRpcError(e));
    }
    renderHubBody();
  }

  // ==================== 5. SEASONAL RANKING ====================
  async function loadRankings() {
    const client = getClient(), user = getUser();
    if (!client || !user) return;
    try {
      const { data, error } = await client
        .from("seasonal_rankings_view")
        .select("*")
        .order("season_rank", { ascending: true })
        .limit(50);
      if (error) throw error;
      state.rankings = data || [];
      state.lastError = "";
    } catch (e) {
      state.lastError = friendlyRpcError(e);
    }
  }

  // ==================== 6. DB-DRIVEN SEASONAL EVENTS ====================
  async function loadSeasonalEvents() {
    const client = getClient(), user = getUser();
    if (!client) return;
    try {
      const { data: evs, error: e1 } = await client
        .from("seasonal_events")
        .select("*")
        .eq("is_active", true)
        .order("starts_at", { ascending: false });
      if (e1) throw e1;
      state.events = evs || [];
      const evIds = state.events.map(x => x.id);
      if (evIds.length > 0) {
        const { data: qs, error: e2 } = await client
          .from("event_quests")
          .select("*")
          .in("event_id", evIds)
          .order("sort_order", { ascending: true });
        if (e2) throw e2;
        state.eventQuests = qs || [];
      } else {
        state.eventQuests = [];
      }
      if (user) {
        const { data: cls } = await client.from("player_event_claims").select("quest_id, period_key, claimed_at").eq("user_id", user.id);
        state.eventClaims = cls || [];
      } else {
        state.eventClaims = [];
      }
      state.lastError = "";
    } catch (e) {
      state.lastError = friendlyRpcError(e);
    }
  }

  function getEventQuestProgress(q) {
    const m = getLocalPlayerMetrics();
    const pvpPlayed = state.profile ? ((state.profile.pvp_wins || 0) + (state.profile.pvp_losses || 0)) : 0;
    if (q.metric_key === "wins") return m.wins;
    if (q.metric_key === "catches") return m.catches;
    if (q.metric_key === "bosses") return m.bosses;
    if (q.metric_key === "pvp_played") return pvpPlayed;
    if (q.metric_key === "landmarks") return m.landmarks;
    return 0;
  }

  function isQuestClaimedCurrentPeriod(q) {
    const now = new Date();
    const y = now.getUTCFullYear();
    const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(now.getUTCDate()).padStart(2, "0");
    const todayKey = `${y}-${mm}-${dd}`;
    return state.eventClaims.some(c => {
      if (c.quest_id !== q.id) return false;
      if (q.cadence === "daily") return c.period_key === todayKey;
      if (q.cadence === "seasonal") return c.period_key === "season";
      return true;
    });
  }

  async function claimEventQuest(questId) {
    const client = getClient(); if (!client) return;
    try {
      const { data, error } = await client.rpc("event_claim_quest", { p_quest_id: questId });
      if (error) throw error;
      // Áp dụng phần thưởng đã được server xác thực vào save hiện tại và đồng bộ ngay
      if (typeof window.TRANG_THAI !== "undefined" && data) {
        if (data.reward_gold > 0) window.TRANG_THAI.vang = (window.TRANG_THAI.vang || 0) + Number(data.reward_gold);
        if (data.reward_bp > 0) window.TRANG_THAI.battlePoints = (window.TRANG_THAI.battlePoints || 0) + Number(data.reward_bp);
        if (data.reward_item_id && window.TRANG_THAI.tuiDo) {
          window.TRANG_THAI.tuiDo[data.reward_item_id] = (window.TRANG_THAI.tuiDo[data.reward_item_id] || 0) + 1;
        }
        if (data.reward_monster_id && typeof window.taoQuai === "function" && typeof window.themPokemonVaoDoiHoacKhoPc === "function") {
          const evMon = window.taoQuai(data.reward_monster_id, 15, true);
          window.themPokemonVaoDoiHoacKhoPc(evMon);
        }
        if (typeof window.capNhatThanhTrangThaiBanDo === "function") window.capNhatThanhTrangThaiBanDo();
        if (typeof window.luuGame === "function") window.luuGame(true);
      }
      if (window.CloudSync && typeof window.CloudSync.pushToCloudNow === "function") {
        await window.CloudSync.pushToCloudNow();
      }
      sfx("len_cap");
      toast(`🎉 Nhận thưởng Sự kiện thành công! +${data.reward_gold || 0}🪙${data.reward_bp ? ` +${data.reward_bp} BP` : ""}`);
      await loadSeasonalEvents();
    } catch (e) {
      toast("❌ " + friendlyRpcError(e));
    }
    renderHubBody();
  }

  // ==================== UI SHELL & RENDERERS ====================
  function ensureModal() {
    if (document.getElementById("modal-online-hub")) return;
    document.body.insertAdjacentHTML("beforeend", `
      <div id="modal-online-hub" class="lop-phu-modal an" role="dialog" aria-modal="true" aria-label="Trung tâm Hệ sinh thái Online PocketMon">
        <div class="hop-modal">
          <div class="thanh-keo-modal"></div>
          <button type="button" class="nut-x-modal" id="btn-close-online-hub" aria-label="Đóng">✕</button>
          <div class="pm-hub-head">
            <h2 class="pm-hub-title">🌐 Trung Tâm Online PocketMon</h2>
            <span id="pm-hub-status-pill" class="pm-hub-status-pill">👤 Chơi Khách (Offline)</span>
          </div>
          <div class="pm-hub-tabs" role="tablist">
            <button type="button" class="pm-hub-tab active" data-pm-tab="profile">👤 Hồ sơ</button>
            <button type="button" class="pm-hub-tab" data-pm-tab="friends">👥 Bạn bè</button>
            <button type="button" class="pm-hub-tab" data-pm-tab="pvp">⚔️ PvP</button>
            <button type="button" class="pm-hub-tab" data-pm-tab="trade">🔄 Trao đổi</button>
            <button type="button" class="pm-hub-tab" data-pm-tab="ranking">🏆 Xếp hạng</button>
            <button type="button" class="pm-hub-tab" data-pm-tab="events">🎪 Sự kiện</button>
          </div>
          <div id="pm-hub-body" class="pm-hub-body"></div>
        </div>
      </div>
    `);
    document.getElementById("btn-close-online-hub").onclick = closeHub;
    document.querySelectorAll("[data-pm-tab]").forEach(btn => {
      btn.onclick = () => switchTab(btn.dataset.pmTab);
    });
  }

  function renderAuthGate(featureName) {
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    return `
      <div class="pm-alert ${offline ? "err" : "info"}">
        <strong>${offline ? "📴 Đang ở chế độ Offline" : "🔐 Yêu cầu Tài khoản Online"}</strong><br/>
        ${offline
          ? "Thiết bị hiện không có kết nối mạng. Bạn vẫn có thể tiếp tục chơi đơn và lưu cục bộ bình thường — các tính năng Online sẽ tự mở lại khi có mạng."
          : `Tính năng <strong>${esc(featureName)}</strong> được xác thực trực tiếp trên máy chủ Supabase (chống gian lận, chống nhân bản). Hãy đăng nhập hoặc đăng ký tài khoản để sử dụng!`}
      </div>
      ${!offline ? `<button type="button" class="pm-btn primary" id="pm-btn-open-auth-gate">🔓 Đăng nhập / Đăng ký Tài khoản</button>` : ""}
    `;
  }

  function renderProfileTab() {
    const user = getUser();
    if (!user) return renderAuthGate("Hồ sơ & Cloud Save v2");
    const p = state.profile;
    const m = getLocalPlayerMetrics();
    const cs = window.CloudSync && window.CloudSync.state ? window.CloudSync.state : {};
    const errHtml = state.lastError ? `<div class="pm-alert err">⚠️ ${esc(state.lastError)}</div>` : "";
    const syncErrHtml = cs.lastSyncError ? `<div class="pm-alert err">⚠️ Lỗi đồng bộ gần nhất: ${esc(cs.lastSyncError)} (Bản cục bộ vẫn an toàn)</div>` : "";

    return `
      ${errHtml}${syncErrHtml}
      <div class="pm-card">
        <div class="pm-card-head">
          <span class="pm-card-title">${avatarEmoji(p && p.avatar_id)} ${esc((p && p.display_name) || m.name)}</span>
          <span style="font-size:11px;color:#fde047;font-weight:900;">ID: <code id="pm-my-code">${esc((p && p.player_code) || "Đang đồng bộ...")}</code>
            <button type="button" class="pm-btn sm" id="pm-btn-copy-id">📋 Copy ID</button>
          </span>
        </div>
        <div style="font-size:11.5px;color:#94a3b8;">Email: <strong style="color:#e2e8f0;">${esc(user.email)}</strong> • Danh hiệu: <strong style="color:#7dd3fc;">${esc((p && p.title) || "Tân Thủ PocketMon")}</strong></div>
        <div class="pm-stat-grid">
          <div class="pm-stat-box"><span>Điểm PvP (Elo)</span><strong>${p ? p.pvp_rating : 1000}</strong></div>
          <div class="pm-stat-box"><span>Thắng / Thua PvP</span><strong>${p ? `${p.pvp_wins}W / ${p.pvp_losses}L` : "0W / 0L"}</strong></div>
          <div class="pm-stat-box"><span>Cấp HLV</span><strong>Lv.${p ? p.trainer_level : m.level}</strong></div>
          <div class="pm-stat-box"><span>Phiên bản Save</span><strong>v${cs.saveVersion || 1}</strong></div>
        </div>
        <div class="pm-row" style="margin-top:4px;">
          <input type="text" id="pm-inp-display-name" class="pm-input" maxlength="24" value="${esc((p && p.display_name) || m.name)}" placeholder="Tên hiển thị Online..." />
          <button type="button" class="pm-btn primary" id="pm-btn-save-profile">💾 Cập nhật Hồ sơ</button>
        </div>
        <div class="pm-avatar-grid">
          ${AVATARS.map(a => `<button type="button" class="pm-avatar-opt ${(p && p.avatar_id === a.id) ? "selected" : ""}" data-pm-avatar="${a.id}" title="${a.label}">${a.emoji}</button>`).join("")}
        </div>
      </div>

      <div class="pm-card">
        <div class="pm-card-head">
          <span class="pm-card-title">☁️ Cloud Save v2 &amp; Điểm Sao Lưu (Snapshots)</span>
          <div class="pm-row">
            <button type="button" class="pm-btn primary sm" id="pm-btn-sync-now">🔄 Đồng bộ ngay</button>
            <button type="button" class="pm-btn success sm" id="pm-btn-create-backup">📸 Tạo bản sao lưu</button>
          </div>
        </div>
        <div style="font-size:11.5px;color:#cbd5e1;">Hệ thống tự động giữ tối đa 5 mốc sao lưu gần nhất trên Đám mây để bạn khôi phục bất kỳ lúc nào.</div>
        <div class="pm-list">
          ${state.backups.length === 0
            ? `<div style="font-size:11.5px;color:#94a3b8;">Chưa có bản sao lưu mốc nào. Bấm "📸 Tạo bản sao lưu" để chốt mốc an toàn!</div>`
            : state.backups.map(b => `
              <div class="pm-item">
                <div><strong>Save v${b.save_version}</strong> <span style="font-size:11px;color:#94a3b8;">(${esc(b.reason)}) • ${formatTime(b.created_at)}</span></div>
                <button type="button" class="pm-btn warn sm" data-pm-restore-backup="${b.id}">⏪ Khôi phục</button>
              </div>
            `).join("")}
        </div>
      </div>
    `;
  }

  function renderFriendsTab() {
    const user = getUser();
    if (!user) return renderAuthGate("Bạn bè & Mời đấu");
    const errHtml = state.lastError ? `<div class="pm-alert err">⚠️ ${esc(state.lastError)}</div>` : "";
    const accepted = state.friends.filter(f => f.status === "accepted");
    const pendingIn = state.friends.filter(f => f.isIncoming);
    const pendingOut = state.friends.filter(f => f.status === "pending" && !f.isIncoming);

    return `
      ${errHtml}
      <div class="pm-card">
        <div class="pm-card-title">🔍 Tìm kiếm &amp; Kết bạn (theo ID PM-XXXXXX hoặc Tên)</div>
        <div class="pm-row">
          <input type="text" id="pm-inp-friend-search" class="pm-input" placeholder="Nhập ID (vd: PM-A1B2C3) hoặc tên HLV..." />
          <button type="button" class="pm-btn primary" id="pm-btn-friend-search">🔍 Tìm</button>
        </div>
        ${state.friendSearchResults.length > 0 ? `
          <div class="pm-list">
            ${state.friendSearchResults.map(u => `
              <div class="pm-item">
                <div><strong>${avatarEmoji(u.avatar_id)} ${esc(u.display_name)}</strong> <span style="font-size:11px;color:#7dd3fc;">(${esc(u.player_code)}) • Lv.${u.trainer_level} • ${u.pvp_rating} Elo</span></div>
                <button type="button" class="pm-btn success sm" data-pm-add-friend="${esc(u.player_code)}">➕ Kết bạn</button>
              </div>
            `).join("")}
          </div>
        ` : ""}
      </div>

      ${pendingIn.length > 0 ? `
        <div class="pm-card">
          <div class="pm-card-title">📩 Lời mời kết bạn chờ duyệt (${pendingIn.length})</div>
          <div class="pm-list">
            ${pendingIn.map(f => `
              <div class="pm-item">
                <div><strong>${avatarEmoji(f.other.avatar_id)} ${esc(f.other.display_name)}</strong> <span style="font-size:11px;color:#94a3b8;">(${esc(f.other.player_code)})</span></div>
                <div class="pm-row">
                  <button type="button" class="pm-btn success sm" data-pm-friend-act="accept" data-pm-fid="${f.id}">✅ Chấp nhận</button>
                  <button type="button" class="pm-btn danger sm" data-pm-friend-act="reject" data-pm-fid="${f.id}">✕ Từ chối</button>
                </div>
              </div>
            `).join("")}
          </div>
        </div>
      ` : ""}

      <div class="pm-card">
        <div class="pm-card-title">👥 Danh sách Bạn bè (${accepted.length}) ${pendingOut.length ? `• Đang chờ: ${pendingOut.length}` : ""}</div>
        <div class="pm-list">
          ${accepted.length === 0
            ? `<div style="font-size:12px;color:#94a3b8;">Chưa có bạn bè nào. Hãy chia sẻ mã ID ở tab Hồ sơ hoặc tìm mã PM-XXXXXX của bạn bè!</div>`
            : accepted.map(f => `
              <div class="pm-item">
                <div><strong>${avatarEmoji(f.other.avatar_id)} ${esc(f.other.display_name)}</strong> <span style="font-size:11px;color:#94a3b8;">(${esc(f.other.player_code)}) • ${f.other.pvp_rating} Elo</span></div>
                <div class="pm-row">
                  <button type="button" class="pm-btn primary sm" data-pm-invite-pvp="${esc(f.other.player_code)}">⚔️ Mời PvP</button>
                  <button type="button" class="pm-btn warn sm" data-pm-quick-trade="${esc(f.other.player_code)}">🔄 Trao đổi</button>
                  <button type="button" class="pm-btn danger sm" data-pm-friend-act="remove" data-pm-fid="${f.id}">Xóa</button>
                </div>
              </div>
            `).join("")}
        </div>
      </div>
    `;
  }

  function renderPvpTab() {
    const user = getUser();
    if (!user) return renderAuthGate("Đấu trường PvP Xếp Hạng (Server-Authoritative)");
    const errHtml = state.lastError ? `<div class="pm-alert err">⚠️ ${esc(state.lastError)}</div>` : "";
    const m = state.activeMatch;
    const waitingRooms = state.pvpMatches.filter(x => x.status === "waiting" && x.host_id !== user.id);
    const history = state.pvpMatches.filter(x => x.status === "completed" && (x.host_id === user.id || x.guest_id === user.id)).slice(0, 8);

    let activeHtml = "";
    if (m && (m.status === "waiting" || m.status === "active")) {
      const amHost = m.host_id === user.id;
      const myTeam = (amHost ? m.host_team : m.guest_team) || [];
      const oppTeam = (amHost ? m.guest_team : m.host_team) || [];
      const myIdx = amHost ? (m.host_active_idx || 0) : (m.guest_active_idx || 0);
      const oppIdx = amHost ? (m.guest_active_idx || 0) : (m.host_active_idx || 0);
      const myMon = myTeam[myIdx] || null;
      const oppMon = oppTeam[oppIdx] || null;

      activeHtml = `
        <div class="pm-card" style="border-color:rgba(250,204,21,0.65);">
          <div class="pm-card-head">
            <span class="pm-card-title">⚔️ Phòng ${esc(m.room_code)} (${esc(m.mode)}) • ${m.status === "waiting" ? "⏳ Đang chờ đối thủ..." : `🔥 Lượt ${m.turn_no}`}</span>
            <button type="button" class="pm-btn danger sm" id="pm-btn-pvp-forfeit">${m.status === "waiting" ? "✕ Hủy phòng" : "🏳️ Đầu hàng"}</button>
          </div>
          ${m.status === "waiting" ? `<div class="pm-alert info">Gửi mã phòng <strong>${esc(m.room_code)}</strong> cho bạn bè hoặc chờ người chơi khác bấm Tham gia!</div>` : `
            <div class="pm-pvp-arena">
              <div class="pm-pvp-side">
                <strong style="color:#86efac;">🛡️ Phe Bạn (${myTeam.filter(x => x.hp > 0).length}/${myTeam.length})</strong>
                ${myMon ? `<div>${esc(getSpeciesName(myMon.speciesId))} Lv.${myMon.level} • HP ${myMon.hp}/${myMon.maxHp}</div>
                  <div class="pm-hp-bar"><div class="pm-hp-fill" style="width:${Math.max(0, Math.round((myMon.hp / Math.max(1, myMon.maxHp)) * 100))}%;"></div></div>` : ""}
              </div>
              <div class="pm-pvp-side" style="border-color:rgba(248,113,113,0.45);">
                <strong style="color:#fca5a5;">🔥 Đối Thủ (${oppTeam.filter(x => x.hp > 0).length}/${oppTeam.length})</strong>
                ${oppMon ? `<div>${esc(getSpeciesName(oppMon.speciesId))} Lv.${oppMon.level} • HP ${oppMon.hp}/${oppMon.maxHp}</div>
                  <div class="pm-hp-bar"><div class="pm-hp-fill" style="background:linear-gradient(90deg,#ef4444,#f97316);width:${Math.max(0, Math.round((oppMon.hp / Math.max(1, oppMon.maxHp)) * 100))}%;"></div></div>` : ""}
              </div>
            </div>
            <div class="pm-row">
              <button type="button" class="pm-btn danger" data-pm-pvp-act="attack" data-pm-slot="0">⚔️ Tấn công nhanh</button>
              <button type="button" class="pm-btn warn" data-pm-pvp-act="attack" data-pm-slot="2">💥 Đòn Mạnh</button>
              <button type="button" class="pm-btn primary" data-pm-pvp-act="guard" data-pm-slot="0">🛡️ Phòng thủ (-55% ST)</button>
              ${myTeam.length > 1 ? `<button type="button" class="pm-btn" data-pm-pvp-act="switch" data-pm-slot="${(myIdx + 1) % myTeam.length}">🔄 Đổi quái</button>` : ""}
            </div>
          `}
          <div class="pm-log-box">${(m.battle_log || []).slice(-8).map(l => `<div>${esc(l)}</div>`).join("")}</div>
        </div>
      `;
    }

    return `
      ${errHtml}${activeHtml}
      <div class="pm-card">
        <div class="pm-card-title">🏟️ Phòng Chờ PvP Xếp Hạng (Xác Thực 100% Trên Server)</div>
        <div class="pm-row">
          <select id="pm-pvp-mode" class="pm-select" style="max-width:160px;">
            <option value="1v1">⚔️ PvP 1v1 (Đội 3 con)</option>
            <option value="2v2">👥 Đấu Đội 2v2 (2 con)</option>
          </select>
          <input type="text" id="pm-pvp-invite-code" class="pm-input" placeholder="ID bạn bè (để trống = Mở công khai)" />
          <button type="button" class="pm-btn success" id="pm-btn-pvp-create">➕ Tạo Phòng</button>
        </div>
        <div class="pm-row">
          <input type="text" id="pm-pvp-join-code" class="pm-input" placeholder="Nhập mã phòng (vd: PVP-9A2F1)..." />
          <button type="button" class="pm-btn primary" id="pm-btn-pvp-join">🚀 Vào Phòng</button>
          <button type="button" class="pm-btn" id="pm-btn-pvp-refresh">🔄 Làm mới</button>
        </div>
        ${waitingRooms.length > 0 ? `
          <div class="pm-list">
            ${waitingRooms.map(r => `
              <div class="pm-item">
                <div><strong>${esc(r.room_code)}</strong> • Chế độ <strong>${esc(r.mode)}</strong> • ${formatTime(r.created_at)}</div>
                <button type="button" class="pm-btn primary sm" data-pm-join-room="${esc(r.room_code)}">⚔️ Tham gia</button>
              </div>
            `).join("")}
          </div>
        ` : `<div style="font-size:11.5px;color:#94a3b8;">Hiện chưa có phòng công khai nào đang chờ. Hãy bấm Tạo Phòng và gửi mã cho bạn bè!</div>`}
      </div>

      <div class="pm-card">
        <div class="pm-card-title">📜 Lịch Sử Trận Đấu PvP (${history.length})</div>
        <div class="pm-list">
          ${history.length === 0
            ? `<div style="font-size:11.5px;color:#94a3b8;">Chưa có trận đấu PvP nào hoàn tất.</div>`
            : history.map(h => {
              const won = h.winner_id === user.id;
              return `<div class="pm-item"><div><strong>${won ? "🏆 THẮNG" : "💔 THUA"}</strong> • ${esc(h.room_code)} (${esc(h.mode)}) • ${formatTime(h.completed_at)}</div><strong style="color:${won ? "#4ade80" : "#f87171"};">${won ? `+${h.elo_delta}` : `-${Math.round(h.elo_delta * 0.75)}`} Elo</strong></div>`;
            }).join("")}
        </div>
      </div>
    `;
  }

  function renderTradeTab() {
    const user = getUser();
    if (!user) return renderAuthGate("Trao Đổi Quái Vật An Toàn (Atomic Swap)");
    const errHtml = state.lastError ? `<div class="pm-alert err">⚠️ ${esc(state.lastError)}</div>` : "";
    const myMons = getMyTradeableMonsters();
    const openTrades = state.trades.filter(t => t.status === "pending" || t.status === "preview");

    const monSummary = (m) => {
      if (!m) return "<em>Chưa chọn</em>";
      const sp = m.i || m.id || "ho_lua";
      const lv = m.l || m.cap || 1;
      const sh = (m.s === 1 || m.isShiny || m.laAnhKim) ? "✨ " : "";
      return `<strong>${sh}${esc(getSpeciesName(sp))}</strong> (Lv.${lv})`;
    };

    return `
      ${errHtml}
      <div class="pm-card">
        <div class="pm-card-title">🔄 Tạo Đề Nghị Trao Đổi (Chống Nhân Bản &amp; Mất Quái)</div>
        <div style="font-size:11.5px;color:#cbd5e1;">Server sẽ xác thực quyền sở hữu từ Cloud Save của cả 2 bên và hoán đổi trong <strong>1 giao dịch nguyên tử</strong> sau khi cả 2 xác nhận.</div>
        <div class="pm-row">
          <input type="text" id="pm-trade-target-code" class="pm-input" placeholder="ID người nhận (vd: PM-A1B2C3)" />
          <select id="pm-trade-my-mon" class="pm-select">
            ${myMons.length === 0
              ? `<option value="">(Cần có Pokémon trong Kho PC hoặc >1 con trong đội)</option>`
              : myMons.map(x => `<option value="${x.source}:${x.index}">${esc(x.label)}</option>`).join("")}
          </select>
          <button type="button" class="pm-btn success" id="pm-btn-trade-send" ${myMons.length === 0 ? "disabled" : ""}>📨 Gửi Đề Nghị</button>
        </div>
      </div>

      <div class="pm-card">
        <div class="pm-card-head">
          <span class="pm-card-title">🤝 Giao Dịch Đang Mở (${openTrades.length})</span>
          <button type="button" class="pm-btn sm" id="pm-btn-trade-refresh">🔄 Tải lại</button>
        </div>
        <div class="pm-list">
          ${openTrades.length === 0
            ? `<div style="font-size:11.5px;color:#94a3b8;">Không có yêu cầu trao đổi nào đang mở.</div>`
            : openTrades.map(t => {
              const amSender = t.sender_id === user.id;
              const myConfirmed = amSender ? t.sender_confirmed : t.receiver_confirmed;
              return `
                <div class="pm-item" style="flex-direction:column;align-items:stretch;">
                  <div class="pm-card-head">
                    <span><strong>${amSender ? "📤 Bạn gửi" : "📥 Bạn nhận"}</strong> • Trạng thái: <strong style="color:#fde047;">${t.status === "pending" ? "Chờ đối tác chọn quái" : "Xem trước 2 bên"}</strong></span>
                    <button type="button" class="pm-btn danger sm" data-pm-trade-cancel="${t.id}">✕ Hủy</button>
                  </div>
                  <div style="font-size:12px;color:#e2e8f0;">Bên gửi: ${monSummary(t.sender_monster)} ⇄ Bên nhận: ${monSummary(t.receiver_monster)}</div>
                  ${(!amSender && t.status === "pending") ? `
                    <div class="pm-row">
                      <select class="pm-select" data-pm-counter-sel="${t.id}">
                        ${myMons.map(x => `<option value="${x.source}:${x.index}">${esc(x.label)}</option>`).join("")}
                      </select>
                      <button type="button" class="pm-btn primary sm" data-pm-trade-counter="${t.id}" ${myMons.length === 0 ? "disabled" : ""}>👀 Đưa lên Xem trước</button>
                    </div>
                  ` : ""}
                  ${t.status === "preview" ? `
                    <div class="pm-row" style="justify-content:space-between;">
                      <span style="font-size:11px;color:#94a3b8;">Xác nhận: Gửi ${t.sender_confirmed ? "✅" : "⏳"} • Nhận ${t.receiver_confirmed ? "✅" : "⏳"}</span>
                      <button type="button" class="pm-btn success sm" data-pm-trade-confirm="${t.id}" ${myConfirmed ? "disabled" : ""}>${myConfirmed ? "✅ Đã xác nhận (chờ đối tác)" : "✅ Xác nhận Hoán Đổi"}</button>
                    </div>
                  ` : ""}
                </div>
              `;
            }).join("")}
        </div>
      </div>

      <div class="pm-card">
        <div class="pm-card-title">📜 Lịch Sử Giao Dịch (${state.tradeHistory.length})</div>
        <div class="pm-list">
          ${state.tradeHistory.length === 0
            ? `<div style="font-size:11.5px;color:#94a3b8;">Chưa có giao dịch hoàn tất nào.</div>`
            : state.tradeHistory.map(h => `<div class="pm-item"><div>${monSummary(h.sender_monster)} ⇄ ${monSummary(h.receiver_monster)}</div><span style="font-size:11px;color:#94a3b8;">${formatTime(h.executed_at)}</span></div>`).join("")}
        </div>
      </div>
    `;
  }

  function renderRankingTab() {
    const user = getUser();
    if (!user) return renderAuthGate("Bảng Xếp Hạng Theo Mùa");
    const errHtml = state.lastError ? `<div class="pm-alert err">⚠️ ${esc(state.lastError)}</div>` : "";
    return `
      ${errHtml}
      <div class="pm-card">
        <div class="pm-card-head">
          <span class="pm-card-title">🏆 Bảng Xếp Hạng Mùa 1 (S1_2026 • Xác Thực Server)</span>
          <button type="button" class="pm-btn sm" id="pm-btn-rank-refresh">🔄 Cập nhật</button>
        </div>
        <div class="pm-list">
          ${state.rankings.length === 0
            ? `<div style="font-size:12px;color:#94a3b8;">Chưa có dữ liệu xếp hạng. Hãy đồng bộ Hồ sơ và tham gia trận PvP đầu tiên!</div>`
            : state.rankings.map(r => {
              const medal = r.season_rank === 1 ? "🥇" : r.season_rank === 2 ? "🥈" : r.season_rank === 3 ? "🥉" : `#${r.season_rank}`;
              const isMe = r.user_id === user.id;
              return `
                <div class="pm-item" style="${isMe ? "border-color:#facc15;background:rgba(250,204,21,0.12);" : ""}">
                  <div>
                    <strong style="color:#fde047;margin-right:6px;">${medal}</strong>
                    <strong>${avatarEmoji(r.avatar_id)} ${esc(r.display_name)}</strong>
                    <span style="font-size:11px;color:#94a3b8;"> (${esc(r.player_code)}) • Lv.${r.trainer_level} • ${esc(r.title)}</span>
                  </div>
                  <div style="text-align:right;font-size:11.5px;">
                    <strong style="color:#7dd3fc;">${r.pvp_rating} Elo</strong>
                    <div style="color:#94a3b8;">${r.pvp_wins}W-${r.pvp_losses}L (${r.win_rate_pct}%)</div>
                  </div>
                </div>
              `;
            }).join("")}
        </div>
      </div>
    `;
  }

  function renderEventsTab() {
    const user = getUser();
    const errHtml = state.lastError ? `<div class="pm-alert err">⚠️ ${esc(state.lastError)}</div>` : "";
    if (state.events.length === 0) {
      return `
        ${errHtml}
        <div class="pm-alert info">
          <strong>🎪 Sự Kiện &amp; Nội Dung Theo Mùa (Quản lý trực tiếp từ Database)</strong><br/>
          ${state.lastError ? "Chưa tải được dữ liệu sự kiện từ Supabase." : "Hiện chưa có sự kiện mùa nào đang diễn ra. Quản trị viên có thể thêm sự kiện mới trực tiếp vào bảng <code>seasonal_events</code> &amp; <code>event_quests</code> mà không cần sửa mã nguồn game!"}
        </div>
      `;
    }
    return `
      ${errHtml}
      ${state.events.map(ev => {
        const qs = state.eventQuests.filter(q => q.event_id === ev.id);
        return `
          <div class="pm-event-banner">
            <div class="pm-card-head">
              <strong style="font-size:15px;color:#fef08a;">${esc(ev.title)}</strong>
              <span style="font-size:11px;color:#fde68a;font-weight:800;">⏳ Hết hạn: ${formatTime(ev.ends_at)}</span>
            </div>
            <div style="font-size:12px;color:#e2e8f0;line-height:1.45;">${esc(ev.description)}</div>
            <div style="font-size:11.5px;color:#7dd3fc;font-weight:800;">🐉 Quái nổi bật Mùa: ${esc(getSpeciesName(ev.featured_monster_id))}</div>
          </div>
          <div class="pm-card">
            <div class="pm-card-title">📋 Nhiệm Vụ Sự Kiện (Hằng ngày / Hằng tuần / Theo mùa)</div>
            <div class="pm-list">
              ${qs.map(q => {
                const prog = getEventQuestProgress(q);
                const claimed = isQuestClaimedCurrentPeriod(q);
                const canClaim = Boolean(user) && !claimed && prog >= q.target_value;
                const badge = q.cadence === "daily" ? "📅 Hằng ngày" : q.cadence === "weekly" ? "🗓️ Hằng tuần" : "👑 Theo mùa";
                return `
                  <div class="pm-item">
                    <div>
                      <div><span style="font-size:10px;padding:1px 6px;border-radius:999px;background:rgba(56,189,248,0.2);color:#7dd3fc;margin-right:5px;">${badge}</span><strong>${esc(q.title)}</strong></div>
                      <div style="font-size:11.5px;color:#cbd5e1;">${esc(q.description)} (${Math.min(prog, q.target_value)}/${q.target_value})</div>
                      <div style="font-size:11px;color:#fde047;">Thưởng: +${q.reward_gold}🪙${q.reward_bp ? ` • +${q.reward_bp} BP` : ""}${q.reward_monster_id ? ` • ✨ ${esc(getSpeciesName(q.reward_monster_id))}` : ""}</div>
                    </div>
                    <button type="button" class="pm-btn ${canClaim ? "success" : ""} sm" data-pm-claim-quest="${esc(q.id)}" ${canClaim ? "" : "disabled"}>${claimed ? "✅ Đã nhận" : !user ? "🔐 Đăng nhập" : prog >= q.target_value ? "🎁 Nhận" : "Đang làm"}</button>
                  </div>
                `;
              }).join("")}
            </div>
          </div>
        `;
      }).join("")}
    `;
  }

  function renderHubBody() {
    const body = document.getElementById("pm-hub-body");
    const statusPill = document.getElementById("pm-hub-status-pill");
    if (!body) return;

    const user = getUser();
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    if (statusPill) {
      statusPill.className = "pm-hub-status-pill " + (offline ? "offline" : user ? "online" : "");
      statusPill.textContent = offline ? "📴 Offline (Chơi đơn an toàn)" : user ? `🟢 Online • ${state.profile ? state.profile.player_code : user.email}` : "👤 Chơi Khách (Chưa đăng nhập)";
    }

    document.querySelectorAll("[data-pm-tab]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.pmTab === state.activeTab);
    });

    if (state.activeTab === "profile") body.innerHTML = renderProfileTab();
    else if (state.activeTab === "friends") body.innerHTML = renderFriendsTab();
    else if (state.activeTab === "pvp") body.innerHTML = renderPvpTab();
    else if (state.activeTab === "trade") body.innerHTML = renderTradeTab();
    else if (state.activeTab === "ranking") body.innerHTML = renderRankingTab();
    else body.innerHTML = renderEventsTab();

    bindBodyEvents(body);
  }

  function bindBodyEvents(body) {
    const bAuth = body.querySelector("#pm-btn-open-auth-gate");
    if (bAuth) bAuth.onclick = () => { closeHub(); window.CloudSync && window.CloudSync.openAuthModal(); };

    // Profile events
    const bCopy = body.querySelector("#pm-btn-copy-id");
    if (bCopy) bCopy.onclick = () => {
      const code = state.profile && state.profile.player_code;
      if (code && navigator.clipboard) navigator.clipboard.writeText(code).catch(() => {});
      sfx("ting"); toast(`📋 Đã sao chép ID người chơi: ${code || ""}`);
    };
    const bSaveProf = body.querySelector("#pm-btn-save-profile");
    if (bSaveProf) bSaveProf.onclick = async () => {
      const inp = body.querySelector("#pm-inp-display-name");
      const name = inp ? inp.value.trim() : "";
      const res = await syncProfile(name || null, null);
      if (res) { sfx("ting"); toast("✅ Đã cập nhật Hồ sơ Online!"); }
      renderHubBody();
    };
    body.querySelectorAll("[data-pm-avatar]").forEach(btn => {
      btn.onclick = async () => {
        const res = await syncProfile(null, btn.dataset.pmAvatar);
        if (res) { sfx("bam_nut"); toast("✅ Đã đổi Avatar!"); }
        renderHubBody();
      };
    });
    const bSync = body.querySelector("#pm-btn-sync-now");
    if (bSync) bSync.onclick = async () => {
      if (window.CloudSync) {
        const ok = await window.CloudSync.pushToCloudNow();
        if (ok) { sfx("ting"); toast("☁️ Đồng bộ Cloud Save thành công!"); }
        await loadProfileAndBackups(); renderHubBody();
      }
    };
    const bBak = body.querySelector("#pm-btn-create-backup");
    if (bBak) bBak.onclick = async () => {
      if (window.CloudSync) {
        const res = await window.CloudSync.createCloudBackup("manual_hub");
        if (res.ok) { sfx("len_cap"); toast("📸 Đã tạo bản sao lưu Cloud thành công!"); }
        else toast("❌ " + friendlyRpcError(res.error));
        await loadProfileAndBackups(); renderHubBody();
      }
    };
    body.querySelectorAll("[data-pm-restore-backup]").forEach(btn => {
      btn.onclick = async () => {
        if (!window.CloudSync) return;
        const res = await window.CloudSync.restoreCloudBackup(btn.dataset.pmRestoreBackup);
        if (res.ok) { sfx("len_cap"); toast(`⏪ Đã khôi phục bản sao lưu v${res.version}!`); }
        else toast("❌ " + friendlyRpcError(res.error));
        renderHubBody();
      };
    });

    // Friends events
    const bSearch = body.querySelector("#pm-btn-friend-search");
    const inpSearch = body.querySelector("#pm-inp-friend-search");
    if (bSearch && inpSearch) {
      bSearch.onclick = () => searchPlayers(inpSearch.value);
      inpSearch.onkeydown = (e) => { if (e.key === "Enter") searchPlayers(inpSearch.value); };
    }
    body.querySelectorAll("[data-pm-add-friend]").forEach(btn => {
      btn.onclick = () => sendFriendRequest(btn.dataset.pmAddFriend);
    });
    body.querySelectorAll("[data-pm-friend-act]").forEach(btn => {
      btn.onclick = () => respondFriend(btn.dataset.pmFid, btn.dataset.pmFriendAct);
    });
    body.querySelectorAll("[data-pm-invite-pvp]").forEach(btn => {
      btn.onclick = async () => {
        await switchTab("pvp");
        const inp = document.getElementById("pm-pvp-invite-code");
        if (inp) inp.value = btn.dataset.pmInvitePvp;
        toast(`⚔️ Đã điền ID ${btn.dataset.pmInvitePvp} — bấm Tạo Phòng để mời đấu!`);
      };
    });
    body.querySelectorAll("[data-pm-quick-trade]").forEach(btn => {
      btn.onclick = async () => {
        await switchTab("trade");
        const inp = document.getElementById("pm-trade-target-code");
        if (inp) inp.value = btn.dataset.pmQuickTrade;
        toast(`🔄 Đã điền ID ${btn.dataset.pmQuickTrade} — chọn Pokémon và gửi đề nghị!`);
      };
    });

    // PvP events
    const bPvpCreate = body.querySelector("#pm-btn-pvp-create");
    if (bPvpCreate) bPvpCreate.onclick = () => {
      const mode = (body.querySelector("#pm-pvp-mode") || {}).value || "1v1";
      const inv = (body.querySelector("#pm-pvp-invite-code") || {}).value || "";
      createPvpLobby(mode, inv);
    };
    const bPvpJoin = body.querySelector("#pm-btn-pvp-join");
    if (bPvpJoin) bPvpJoin.onclick = () => joinPvpLobby((body.querySelector("#pm-pvp-join-code") || {}).value || "");
    const bPvpRef = body.querySelector("#pm-btn-pvp-refresh");
    if (bPvpRef) bPvpRef.onclick = async () => { await loadPvpMatches(); renderHubBody(); };
    body.querySelectorAll("[data-pm-join-room]").forEach(btn => {
      btn.onclick = () => joinPvpLobby(btn.dataset.pmJoinRoom);
    });
    body.querySelectorAll("[data-pm-pvp-act]").forEach(btn => {
      btn.onclick = () => { if (state.activeMatch) submitPvpAction(state.activeMatch.id, btn.dataset.pmPvpAct, btn.dataset.pmSlot); };
    });
    const bForfeit = body.querySelector("#pm-btn-pvp-forfeit");
    if (bForfeit && state.activeMatch) bForfeit.onclick = () => forfeitPvpMatch(state.activeMatch.id);

    // Trade events
    const bTradeSend = body.querySelector("#pm-btn-trade-send");
    if (bTradeSend) bTradeSend.onclick = () => {
      createTradeOffer((body.querySelector("#pm-trade-target-code") || {}).value || "", (body.querySelector("#pm-trade-my-mon") || {}).value || "");
    };
    const bTradeRef = body.querySelector("#pm-btn-trade-refresh");
    if (bTradeRef) bTradeRef.onclick = async () => { await loadTrades(); renderHubBody(); };
    body.querySelectorAll("[data-pm-trade-counter]").forEach(btn => {
      btn.onclick = () => {
        const sel = body.querySelector(`[data-pm-counter-sel="${btn.dataset.pmTradeCounter}"]`);
        counterTradeOffer(btn.dataset.pmTradeCounter, sel ? sel.value : "");
      };
    });
    body.querySelectorAll("[data-pm-trade-confirm]").forEach(btn => {
      btn.onclick = () => confirmTrade(btn.dataset.pmTradeConfirm);
    });
    body.querySelectorAll("[data-pm-trade-cancel]").forEach(btn => {
      btn.onclick = () => cancelTrade(btn.dataset.pmTradeCancel);
    });

    // Ranking & Events
    const bRankRef = body.querySelector("#pm-btn-rank-refresh");
    if (bRankRef) bRankRef.onclick = async () => { await loadRankings(); renderHubBody(); };
    body.querySelectorAll("[data-pm-claim-quest]").forEach(btn => {
      btn.onclick = () => claimEventQuest(btn.dataset.pmClaimQuest);
    });
  }

  async function switchTab(tab) {
    state.activeTab = tab || "profile";
    state.lastError = "";
    stopPvpPolling();
    renderHubBody();
    if (tab === "profile" && isOnlineReady()) await loadProfileAndBackups();
    else if (tab === "friends" && isOnlineReady()) await loadFriends();
    else if (tab === "pvp" && isOnlineReady()) await loadPvpMatches();
    else if (tab === "trade" && isOnlineReady()) await loadTrades();
    else if (tab === "ranking" && isOnlineReady()) await loadRankings();
    else if (tab === "events") await loadSeasonalEvents();
    renderHubBody();
  }

  async function openHub(tab = "profile") {
    ensureModal();
    if (typeof window.tamDungVongLap3D === "function") window.tamDungVongLap3D();
    document.getElementById("modal-menu")?.classList.add("an");
    document.getElementById("modal-online-hub")?.classList.remove("an");
    await switchTab(tab);
  }

  function closeHub() {
    stopPvpPolling();
    document.getElementById("modal-online-hub")?.classList.add("an");
    if (typeof window.TRANG_THAI !== "undefined" && window.TRANG_THAI.manHienTai === "ban_do" && typeof window.batVongLap3D === "function") {
      window.batVongLap3D();
    }
  }

  function wireTriggerButtons() {
    const bDrawer = document.getElementById("nut-mo-online-hub-drawer");
    if (bDrawer) bDrawer.onclick = () => { sfx("bam_nut"); openHub("profile"); };
    const bStart = document.getElementById("nut-mo-online-hub-start");
    if (bStart) bStart.onclick = () => { sfx("bam_nut"); openHub("events"); };
  }

  window.OnlineEcosystem = {
    version: "1.4.0",
    AVATARS,
    state,
    openHub,
    closeHub,
    switchTab,
    syncProfile,
    onAuthChanged: async (user) => {
      if (user) { await syncProfile(); }
      else { state.profile = null; state.backups = []; state.friends = []; state.pvpMatches = []; state.trades = []; state.rankings = []; }
      const m = document.getElementById("modal-online-hub");
      if (m && !m.classList.contains("an")) renderHubBody();
    },
    onCloudSynced: async () => {
      if (getUser()) await syncProfile();
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => { ensureModal(); wireTriggerButtons(); });
  } else {
    ensureModal(); wireTriggerButtons();
  }
})();
