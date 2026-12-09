/* ==========================================================================
   V95: QUẦY CHƠI CHUNG LAN & KẾT NỐI TỪ XA (2–4 MÁY XUYÊN NỀN TẢNG)
   - Công trình 3D "🌐 Quầy Chơi Chung LAN & Online" (mái vòm + ăng-ten vệ tinh)
   - WebRTC (PeerJS qua CDN + Google/Metered STUN/TURN xuyên NAT 4G/Internet) + BroadcastChannel Fallback
   - Mã phòng 6 ký tự (PKM-XXX) + Nút Sao chép Mã & Link Mời Từ Xa (?room=PKM-XXX tự động vào phòng)
   - Phòng chờ 4 Slots với mô hình 3D thu nhỏ, hiển thị Ping (📶 LAN / 🌍 Từ xa • Ping XXms)
   - Network Smoothing 15–20Hz (lerp tọa độ x,y,z + góc xoay) cho 2–4 người chơi & Pokémon đi theo
   - Đồng bộ Boss Hợp Cảnh, Zombie đêm, PvP 2v2/Hỗn Chiến, Chat Emoji & dọn dẹp .dispose() an toàn
   ========================================================================== */

(function () {
  "use strict";

  const LAN_KIOSK_POS = { x: 5.4, z: 24.2 };
  const LAN_RETURN_POS = { x: 2.2, z: 25.2, goc: Math.PI * 0.4 };
  const PEER_PREFIX = "qv3d-online-room-";
  const DISCOVERY_CHANNEL = "qv3d_lan_discovery_v1";
  const POS_SEND_INTERVAL_MS = 50; // V2.3.3: Exact 20Hz (50ms) delta-checked P2P sync // 15 Hz tối ưu băng thông 4G/Wi-Fi & pin, kết hợp nội suy lerp mượt 60FPS (chỉ gửi khi di chuyển)

  // Danh sách STUN/TURN công cộng xuyên NAT 4G/5G/Wi-Fi (Google STUN + Cloudflare STUN + Metered OpenRelay UDP/TCP/TLS)
  // V2.4.2: Multi-network STUN/TURN failover + 5-second Auto-Reconnect window
  const MAX_RECONNECT_ATTEMPTS = 3;
  const RECONNECT_WINDOW_MS_V242 = 5000;
  const WEBRTC_ICE_SERVERS = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" },
    { urls: "stun:stun2.l.google.com:19302" },
    { urls: "stun:stun3.l.google.com:19302" },
    { urls: "stun:stun4.l.google.com:19302" },
    { urls: "stun:stun.relay.metered.ca:80" },
    { urls: "stun:openrelay.metered.ca:80" },
    {
      urls: "turn:openrelay.metered.ca:80",
      username: "openrelayproject",
      credential: "openrelayproject"
    },
    {
      urls: "turn:openrelay.metered.ca:80?transport=tcp",
      username: "openrelayproject",
      credential: "openrelayproject"
    },
    {
      urls: "turn:openrelay.metered.ca:443",
      username: "openrelayproject",
      credential: "openrelayproject"
    },
    {
      urls: "turn:openrelay.metered.ca:443?transport=tcp",
      username: "openrelayproject",
      credential: "openrelayproject"
    },
    {
      urls: "turns:openrelay.metered.ca:443?transport=tcp",
      username: "openrelayproject",
      credential: "openrelayproject"
    }
  ];

  const PEER_OPTIONS = {
    debug: 0,
    config: {
      iceServers: WEBRTC_ICE_SERVERS,
      iceTransportPolicy: "all",
      bundlePolicy: "max-bundle",
      iceCandidatePoolSize: 8
    }
  };

  const LAN_MAPS = [
    { id: "dong_co",     ten: "🌿 Map 1: Đồng Cỏ Khởi Đầu",    bossId: "than_moc_vuong",    bossName: "🌿 Thần Mộc Vương Hợp Cảnh", capBoss: 12 },
    { id: "nui_lua_ruc", ten: "🌋 Map 2: Hẻm Núi Dung Nham",   bossId: "phuong_hoang_diem", bossName: "🔥 Phượng Hoàng Dung Nham",  capBoss: 24 },
    { id: "rung_suong",  ten: "🌫️ Map 3: Rừng Sương Mù",       bossId: "loi_ho",            bossName: "⚡ Lôi Hổ Bão Tố",           capBoss: 36 },
    { id: "dinh_tuyet",  ten: "❄️ Map 4: Đỉnh Tuyết Vĩnh Cửu", bossId: "huyen_vu_thuy",     bossName: "🌊 Huyền Vũ Băng Hải",       capBoss: 50 },
    { id: "sa_mac_lua",  ten: "🏜️ Map 5: Sa Mạc Tàn Tích Cổ",  bossId: "cuu_vi_hoa",        bossName: "🦊 Cửu Vĩ Hỏa Thần",         capBoss: 66 },
    { id: "dinh_may",    ten: "🌌 Map 6: Đảo Thiên Đường",      bossId: "long_vuong_tu_he",  bossName: "👑 Long Vương Tứ Hệ",        capBoss: 82 }
  ];

  const QUICK_EMOJIS = ["👋", "🔥", "⚔️", "💪", "🎉", "😂", "🆘", "❤️"];
  const QUICK_PHRASES = [
    "Tấn công Boss!",
    "Đợi mình với!",
    "Hay quá!",
    "Hồi máu đi!",
    "Sẵn sàng!"
  ];

  const AI_PRESETS = [
    { name: "AI Minh Khôi", gt: "nam", toc: "nhon_nang_dong", mauToc: "#111827", mauAo: "#dc2626", mauDa: "#f5be92", mauMu: "#ef4444", tp: "co_dien" },
    { name: "AI Linh Chi",  gt: "nu",  toc: "buoc_duoi_ngua", mauToc: "#b45309", mauAo: "#ec4899", mauDa: "#fde2c8", mauMu: "#8b5cf6", tp: "tham_hiem" },
    { name: "AI Hoàng Vũ",  gt: "nam", toc: "toc_dung",       mauToc: "#6366f1", mauAo: "#16a34a", mauDa: "#e0a370", mauMu: "#10b981", tp: "ninja_bong_dem" },
    { name: "AI Thảo My",   gt: "nu",  toc: "buoc_hai_ben",   mauToc: "#eab308", mauAo: "#9333ea", mauDa: "#fde2c8", mauMu: "#f59e0b", tp: "cao_thu_rong" }
  ];

  // ==================== TRẠNG THÁI CHUNG ====================
  const myId = "p_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);

  const state = {
    phase: "idle", // "idle" | "lobby" | "coop" | "pvp"
    isHost: false,
    roomCode: "",
    transport: "none", // "none" | "bc" | "webrtc" | "dual"
    peerReady: false,

    // Room config & slots (4 slots: index 0..3)
    mode: "coop", // "coop" | "pvp"
    pvpFormat: "2v2", // "2v2" | "ffa"
    mapId: "dong_co",
    slots: [null, null, null, null],

    // Network objects
    peer: null,
    hostConn: null, // client -> host PeerJS DataConnection
    clientConns: new Map(), // host: peerId -> { via: 'peer'|'bc', conn, lastSeen, connType, pingMs }
    roomBC: null,
    discoveryBC: null,
    nearbyRooms: new Map(), // code -> { code, hostName, count, mapId, ts }
    pendingInviteCode: "",
    joinTimer: null,
    heartbeatInterval: null,
    discoveryInterval: null,
    lastHostPing: 0,
    lastPosSent: 0,
    lastSentPosSnap: null,
    posPacketsSent: 0,
    preSessionMapId: null,
    preSessionPos: null,
    pingSeq: 0,
    myPingMs: 0,
    myConnType: "direct", // "lan" | "direct" | "relay"
    reconnecting: false,
    reconnectAttempts: 0,
    reconnectTimer: null,
    reconnectTimeoutTimer: null,
    iceGraceTimer: null,
    hostPeerReconnectAttempts: 0,
    manualLeaving: false,

    // 3D objects
    kioskGroup: null,
    kioskDish: null,
    kioskWaves: [],
    kioskBeacon: null,
    lanWorldGroup: null,
    remoteEntities: new Map(), // id -> { charGroup, limbs, followerGroup, nameSprite, chatSprite, chatUntil, tx, ty, tz, tgoc, walking, running, fx, fz, leadId, aiTimer }
    raidBoss: null, // { id, speciesId, name, cap, hp, hpMax, wave, x, z, alive, contributions: {}, mesh, hpSprite, lastAttackTs }
    coopZombies: [], // [{ id, x, z, goc, hp, hpMax, isBoss, alive, mesh, hpSprite }]
    localAttackReadyAt: 0,
    aiRaidInterval: null,
    raidLogs: [],

    // Chat
    lobbyChat: [],
    ingameChatOpen: false,

    // PvP match state (authoritative on Host, synced to Clients)
    pvp: null,
    pvpTargetId: null,
    pvpTimerInterval: null,

    // V140: Direct Proximity Interaction, PvP 3v3 Duel & P2P Trading
    interactTarget: null,
    pendingInvite: null,
    duel3v3: null,
    trade: null,

    // Lobby 3D preview
    previewRenderer: null,
    previewScene: null,
    previewCamera: null,
    previewMeshes: [null, null, null, null],
    previewKeys: ["", "", "", ""],
    previewRaf: null,
    previewAngle: 0.35
  };

  // ==================== TIỆN ÍCH AN TOÀN ====================
  function detectPlatform() {
    const ua = navigator.userAgent || "";
    const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (isIOS) return { id: "ios", label: "🍎 iPhone Safari", short: "🍎 iPhone" };
    if (/Android/i.test(ua)) return { id: "android", label: "📱 Android", short: "📱 Android" };
    return { id: "pc", label: "💻 PC", short: "💻 PC" };
  }

  const MY_PLATFORM = detectPlatform();

  function escHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function safeSfx(name) {
    try { if (typeof phatAmThanh === "function") phatAmThanh(name); } catch (_) {}
  }

  function safeToast(msg) {
    try { if (typeof hienThongBaoNoi === "function") hienThongBaoNoi(msg); } catch (_) {}
  }

  function safeSave(reason) {
    try {
      if (typeof autoSaveGame === "function") autoSaveGame(reason || "lan_mp");
      else if (typeof luuGame === "function") luuGame(true);
    } catch (_) {}
  }

  function getSharedTextureSet() {
    const s = new Set();
    try { if (typeof BONG_MEM_TEX !== "undefined" && BONG_MEM_TEX) s.add(BONG_MEM_TEX); } catch (_) {}
    try { if (typeof DAT_TEX_3D !== "undefined" && DAT_TEX_3D) s.add(DAT_TEX_3D); } catch (_) {}
    try { if (typeof GODRAY_TEX_3D !== "undefined" && GODRAY_TEX_3D) s.add(GODRAY_TEX_3D); } catch (_) {}
    try { if (typeof MAI_RUA_TEX !== "undefined" && MAI_RUA_TEX) s.add(MAI_RUA_TEX); } catch (_) {}
    try { if (typeof NGOI_MAI_TEX !== "undefined" && NGOI_MAI_TEX) s.add(NGOI_MAI_TEX); } catch (_) {}
    try { if (typeof TOON_GRADIENT_TEX !== "undefined" && TOON_GRADIENT_TEX) s.add(TOON_GRADIENT_TEX); } catch (_) {}
    try {
      if (typeof CACHE_TEX_VAN_GO !== "undefined" && CACHE_TEX_VAN_GO) {
        Object.values(CACHE_TEX_VAN_GO).forEach(t => { if (t) s.add(t); });
      }
    } catch (_) {}
    return s;
  }

  function disposeObject3D(root) {
    if (!root) return;
    const shared = getSharedTextureSet();
    try {
      if (root.parent) root.parent.remove(root);
      root.traverse(function (obj) {
        if (obj.geometry && typeof obj.geometry.dispose === "function") {
          obj.geometry.dispose();
        }
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach(function (m) {
            if (!m) return;
            ["map", "emissiveMap", "normalMap", "roughnessMap", "alphaMap"].forEach(function (k) {
              const t = m[k];
              if (t && typeof t.dispose === "function" && !shared.has(t)) {
                t.dispose();
              }
            });
            if (typeof m.dispose === "function") m.dispose();
          });
        }
      });
    } catch (_) {}
  }

  function serializeMon(q) {
    if (!q || !q.id) return null;
    const dl = (typeof DU_LIEU_QUAI !== "undefined" && DU_LIEU_QUAI[q.id]) ? DU_LIEU_QUAI[q.id] : {};
    const chieu = Array.isArray(q.chieu) && q.chieu.length ? q.chieu.slice(0, 4) : (dl.chieu ? dl.chieu.slice(0, 4) : ["huc"]);
    const pp = {};
    chieu.forEach(cid => {
      const cm = (typeof DU_LIEU_CHIEU !== "undefined" && DU_LIEU_CHIEU[cid]) ? DU_LIEU_CHIEU[cid] : null;
      pp[cid] = (q.pp && typeof q.pp[cid] === "number") ? q.pp[cid] : (cm ? (cm.ppToiDa || 15) : 15);
    });
    return {
      id: q.id,
      ten: q.ten || dl.ten || q.id,
      emoji: q.emoji || dl.emoji || "🐾",
      he: q.he || dl.he || "thuong",
      cap: Math.max(1, Math.floor(Number(q.cap) || 1)),
      hpToiDa: Math.max(20, Math.floor(Number(q.hpToiDa) || 60)),
      hpHienTai: Math.max(0, Math.floor(Number(q.hpHienTai != null ? q.hpHienTai : q.hpToiDa) || 60)),
      tanCong: Math.max(5, Math.floor(Number(q.tanCong) || 15)),
      phongThu: Math.max(5, Math.floor(Number(q.phongThu) || 12)),
      tocDo: Math.max(5, Math.floor(Number(q.tocDo) || 12)),
      chieu: chieu,
      pp: pp,
      isShiny: Boolean(q.isShiny || q.laAnhKim),
      laAnhKim: Boolean(q.laAnhKim || q.isShiny),
      isAwakened: Boolean(q.isAwakened),
      saoThucTinh: Number(q.saoThucTinh) || 0,
      kyNangThucTinh: Array.isArray(q.kyNangThucTinh) ? q.kyNangThucTinh.slice(0, 3) : [],
      heldItem: q.heldItem || null,
      friendship: Number(q.friendship) || 20,
      trangThai: null
    };
  }

  function getLocalAccountId() {
    try {
      if (typeof window.AccountManager !== "undefined" && typeof window.AccountManager.getAccountId === "function") {
        return window.AccountManager.getAccountId();
      }
    } catch (_) {}
    return myId;
  }

  function buildMyProfile() {
    const nv = (typeof chuanHoaNhanVat === "function" && typeof TRANG_THAI !== "undefined")
      ? chuanHoaNhanVat(TRANG_THAI.nhanVat)
      : { gioiTinh: "nam", kieuToc: "ngan_gon", mauToc: "#3b2314", mauAo: "#2563eb", mauDa: "#f5be92", mauMu: "#ef4444", mauBalo: "#d97706", kieuTrangPhuc: "co_dien", ten: "Huấn luyện viên" };
    const rawTeam = (typeof TRANG_THAI !== "undefined" && Array.isArray(TRANG_THAI.doiHinh))
      ? TRANG_THAI.doiHinh.filter(q => q && !q.isEgg && q.id)
      : [];
    const team = rawTeam.slice(0, 3).map(serializeMon).filter(Boolean);
    if (team.length === 0 && typeof taoQuai === "function") {
      team.push(serializeMon(taoQuai("ho_lua", 5)));
    }
    const lead = team.find(q => q.hpHienTai > 0) || team[0];
    const dangMac = (typeof TRANG_THAI !== "undefined" && TRANG_THAI.tuDo && TRANG_THAI.tuDo.dangMac)
      ? { ...TRANG_THAI.tuDo.dangMac }
      : {};
    const accId = getLocalAccountId();
    const trainerName = nv.ten || "Huấn luyện viên";
    return {
      id: myId,
      accountId: accId,
      trainerName: trainerName,
      deviceType: MY_PLATFORM.short,
      isAI: false,
      name: trainerName,
      platform: MY_PLATFORM,
      nhanVat: nv,
      dangMac: dangMac,
      lead: lead,
      team: team
    };
  }

  function buildAiProfile(slotIdx) {
    const preset = AI_PRESETS[(slotIdx + Math.floor(Math.random() * AI_PRESETS.length)) % AI_PRESETS.length];
    const usedNames = new Set(state.slots.filter(Boolean).map(s => s.name));
    let aiName = preset.name;
    let k = 2;
    while (usedNames.has(aiName)) { aiName = preset.name + " " + k++; }

    // Match average level of human players in lobby
    const humans = state.slots.filter(s => s && !s.isAI && s.lead);
    const avgCap = humans.length
      ? Math.max(5, Math.round(humans.reduce((acc, s) => acc + (s.lead.cap || 5), 0) / humans.length))
      : 10;

    const pool = ["ho_lua", "rua_suoi", "mam_xanh", "chop_meo", "cao_dem", "hoa_tuoc", "son_vuong", "loi_ho", "huyen_vu_thuy", "hoa_ho_vuong"]
      .filter(id => typeof DU_LIEU_QUAI !== "undefined" && DU_LIEU_QUAI[id]);
    const aiTeam = [];
    for (let i = 0; i < 3; i++) {
      const sp = pool[(slotIdx * 3 + i + Math.floor(Math.random() * pool.length)) % pool.length] || "ho_lua";
      const cap = Math.max(3, Math.min(95, avgCap + (i - 1)));
      if (typeof taoQuai === "function") {
        aiTeam.push(serializeMon(taoQuai(sp, cap, Math.random() < 0.08)));
      }
    }
    const nv = (typeof chuanHoaNhanVat === "function") ? chuanHoaNhanVat({
      gioiTinh: preset.gt,
      kieuToc: preset.toc,
      mauToc: preset.mauToc,
      mauAo: preset.mauAo,
      mauDa: preset.mauDa,
      mauMu: preset.mauMu,
      kieuTrangPhuc: preset.tp,
      ten: aiName
    }) : { gioiTinh: preset.gt, ten: aiName, mauAo: preset.mauAo };

    return {
      id: "ai_" + slotIdx + "_" + Date.now().toString(36),
      isAI: true,
      name: aiName,
      platform: { id: "ai", label: "🤖 Máy (AI)", short: "🤖 AI" },
      nhanVat: nv,
      dangMac: {},
      lead: aiTeam[0],
      team: aiTeam,
      teamSide: slotIdx % 2 === 0 ? "red" : "blue"
    };
  }

  // ==================== DỰNG CÔNG TRÌNH 3D "🌐 QUẦY CHƠI CHUNG LAN" ====================
  function createSignCanvasTexture(mainText, subText, bg1, bg2, borderHex) {
    const cv = document.createElement("canvas");
    cv.width = 512;
    cv.height = 144;
    const ctx = cv.getContext("2d");
    const grad = ctx.createLinearGradient(0, 0, 512, 144);
    grad.addColorStop(0, bg1 || "#0c4a6e");
    grad.addColorStop(1, bg2 || "#1e1b4b");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 144);
    ctx.strokeStyle = borderHex || "#38bdf8";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 502, 134);
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 2;
    ctx.strokeRect(14, 14, 484, 116);
    ctx.fillStyle = "#fef08a";
    ctx.font = "900 32px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(mainText, 256, 54);
    ctx.fillStyle = "#bae6fd";
    ctx.font = "700 22px sans-serif";
    ctx.fillText(subText, 256, 102);
    const tex = new THREE.CanvasTexture(cv);
    tex.needsUpdate = true;
    return tex;
  }

  function buildLanKiosk3D(bd, nhom) {
    if (typeof THREE === "undefined" || !nhom) return;
    const kx = LAN_KIOSK_POS.x;
    const kz = LAN_KIOSK_POS.z;
    const ky = (typeof layDoCaoDiaHinh === "function") ? layDoCaoDiaHinh(kx, kz) : 0;

    const g = new THREE.Group();
    const batBong = (typeof TRANG_THAI !== "undefined" && TRANG_THAI.chatLuongDoHoa !== "thap");

    // 1) Bệ lục giác / bát giác hiện đại với viền neon phát sáng
    const beDuoi = new THREE.Mesh(
      new THREE.CylinderGeometry(2.45, 2.75, 0.34, 8),
      taoVatLieuToon(0x1e293b)
    );
    beDuoi.position.y = 0.17;
    beDuoi.receiveShadow = true;
    const vienNeonBe = new THREE.Mesh(
      new THREE.TorusGeometry(2.5, 0.075, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    vienNeonBe.rotation.x = Math.PI / 2;
    vienNeonBe.position.y = 0.35;

    // 2) Quầy giao dịch vòng cung mặt trước + 2 màn hình tín hiệu hologram
    const quayThan = new THREE.Mesh(
      new THREE.BoxGeometry(3.1, 1.12, 1.25),
      taoVatLieuToon(0x0f172a)
    );
    quayThan.position.set(0, 0.88, 0.45);
    quayThan.castShadow = batBong;
    const matQuay = new THREE.Mesh(
      new THREE.BoxGeometry(3.3, 0.16, 1.45),
      taoVatLieuToon(0x38bdf8, { emissive: 0x0284c7, emissiveIntensity: 0.45 })
    );
    matQuay.position.set(0, 1.48, 0.45);
    const daiLedQuay = new THREE.Mesh(
      new THREE.BoxGeometry(2.9, 0.14, 0.08),
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc })
    );
    daiLedQuay.position.set(0, 0.95, 1.09);

    [-0.95, 0.95].forEach(xo => {
      const man = new THREE.Mesh(
        new THREE.BoxGeometry(0.68, 0.46, 0.06),
        new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.85 })
      );
      man.position.set(xo, 1.85, 0.62);
      man.rotation.y = xo < 0 ? 0.28 : -0.28;
      g.add(man);
    });

    // 3) 4 trụ đỡ kim loại sáng + Mái vòm phát sáng trong suốt
    const matTru = taoVatLieuToon(0xe2e8f0);
    [[-1.65, -1.2], [1.65, -1.2], [-1.65, 1.15], [1.65, 1.15]].forEach(([px, pz]) => {
      const tru = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 2.95, 8), matTru);
      tru.position.set(px, 1.82, pz);
      tru.castShadow = batBong;
      g.add(tru);
    });

    const vanhMai = new THREE.Mesh(
      new THREE.TorusGeometry(2.25, 0.14, 10, 24),
      new THREE.MeshLambertMaterial({ color: 0x0ea5e9, emissive: 0x38bdf8, emissiveIntensity: 0.85 })
    );
    vanhMai.rotation.x = Math.PI / 2;
    vanhMai.position.y = 3.25;

    const maiVom = new THREE.Mesh(
      new THREE.SphereGeometry(2.22, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      new THREE.MeshLambertMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.65,
        transparent: true,
        opacity: 0.72
      })
    );
    maiVom.position.y = 3.25;

    // 4) Ăng-ten vệ tinh tín hiệu trên đỉnh mái vòm + Chảo parabol quay quét + Đèn phát sáng + 3 vòng sóng lan tỏa
    const cotAnten = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.12, 1.9, 8), matTru);
    cotAnten.position.y = 6.2;

    const nhomChaoVeTinh = new THREE.Group();
    nhomChaoVeTinh.position.y = 6.35;
    const chaoParabol = new THREE.Mesh(
      new THREE.SphereGeometry(0.88, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.42),
      new THREE.MeshLambertMaterial({ color: 0xe0f2fe, emissive: 0x0284c7, emissiveIntensity: 0.45, side: THREE.DoubleSide })
    );
    chaoParabol.rotation.x = Math.PI * 0.72;
    const thanhThu = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.82, 6), matTru);
    thanhThu.position.set(0, 0.38, 0.32);
    thanhThu.rotation.x = 0.65;
    const dauThu = new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    dauThu.position.set(0, 0.68, 0.56);
    nhomChaoVeTinh.add(chaoParabol, thanhThu, dauThu);

    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 12, 10),
      new THREE.MeshLambertMaterial({ color: 0xfef08a, emissive: 0x38bdf8, emissiveIntensity: 1.25 })
    );
    beacon.position.y = 7.35;
    beacon.userData = { pha: 0.8 };
    if (typeof TG3D !== "undefined" && Array.isArray(TG3D.dsDenNhay)) TG3D.dsDenNhay.push(beacon);

    state.kioskWaves = [];
    for (let wi = 0; wi < 3; wi++) {
      const wave = new THREE.Mesh(
        new THREE.RingGeometry(0.35, 0.48, 22),
        new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false })
      );
      wave.rotation.x = -Math.PI / 2;
      wave.position.y = 7.35;
      wave.userData = { phase: wi / 3 };
      g.add(wave);
      state.kioskWaves.push(wave);
    }

    // 5) Biển hiệu lớn cực rõ ràng phía trước
    const texBien = createSignCanvasTexture("🌐 QUẦY CHƠI CHUNG LAN & ONLINE", "2–4 Máy • LAN & Internet 4G P2P", "#0369a1", "#1e1b4b", "#38bdf8");
    const bien = new THREE.Mesh(
      new THREE.BoxGeometry(4.65, 1.2, 0.18),
      new THREE.MeshBasicMaterial({ map: texBien })
    );
    bien.position.set(0, 3.85, 1.92);

    // 6) NPC lễ tân đứng sau quầy vẫy tay
    if (typeof taoNpcChiTiet3D === "function") {
      const npcLan = taoNpcChiTiet3D(0x0ea5e9, "npc", "vay_tay");
      npcLan.position.set(0, 0.34, -0.55);
      g.add(npcLan);
    }

    // 7) Vòng tương tác phát sáng an toàn phía trước cửa quầy
    const vongTT = (typeof taoVongTuongTac3D === "function")
      ? taoVongTuongTac3D(1.55, 2.0, 0x38bdf8, 2.35)
      : new THREE.Mesh(new THREE.RingGeometry(1.55, 2.0, 22), new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide }));

    g.add(beDuoi, vienNeonBe, quayThan, matQuay, daiLedQuay, vanhMai, maiVom, cotAnten, nhomChaoVeTinh, beacon, bien, vongTT);
    g.position.set(kx, ky, kz);
    g.rotation.y = -0.38; // Hướng nhẹ về phía trung tâm đường & điểm xuất phát (0, 26)
    nhom.add(g);

    state.kioskGroup = g;
    state.kioskDish = nhomChaoVeTinh;
    state.kioskBeacon = beacon;

    // Va chạm gọn trong lõi quầy (r = 1.85) để không bao giờ bị kẹt khi đứng tương tác phía trước!
    if (typeof TG3D !== "undefined" && Array.isArray(TG3D.vatCanTron)) {
      TG3D.vatCanTron.push({ x: kx, z: kz, r: 1.85 });
    }
  }

  // ==================== 3D SPRITE TÊN, CHAT BUBBLE, MÔ HÌNH NGƯỜI CHƠI & QUÁI ĐI THEO ====================
  function createNameplateSprite(name, subTag, accentHex) {
    const cv = document.createElement("canvas");
    cv.width = 384;
    cv.height = 96;
    const ctx = cv.getContext("2d");
    ctx.clearRect(0, 0, 384, 96);
    ctx.fillStyle = "rgba(15, 23, 42, 0.84)";
    roundRect(ctx, 18, 14, 348, 68, 24);
    ctx.fill();
    ctx.strokeStyle = accentHex || "#38bdf8";
    ctx.lineWidth = 5;
    roundRect(ctx, 18, 14, 348, 68, 24);
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.font = "900 27px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(name || "HLV").slice(0, 16), 192, 40);

    ctx.fillStyle = "#7dd3fc";
    ctx.font = "700 18px sans-serif";
    ctx.fillText(String(subTag || ""), 192, 66);

    const tex = new THREE.CanvasTexture(cv);
    tex.needsUpdate = true;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sp.scale.set(2.55, 0.64, 1);
    return sp;
  }

  function createChatBubbleSprite(text) {
    const cv = document.createElement("canvas");
    cv.width = 420;
    cv.height = 104;
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
    roundRect(ctx, 16, 12, 388, 68, 22);
    ctx.fill();
    ctx.strokeStyle = "#0284c7";
    ctx.lineWidth = 5;
    roundRect(ctx, 16, 12, 388, 68, 22);
    ctx.stroke();
    // Little pointer triangle
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(196, 80); ctx.lineTo(224, 80); ctx.lineTo(210, 96); ctx.closePath(); ctx.fill();

    ctx.fillStyle = "#0f172a";
    ctx.font = "900 28px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(text || "").slice(0, 22), 210, 46);

    const tex = new THREE.CanvasTexture(cv);
    tex.needsUpdate = true;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sp.scale.set(2.9, 0.72, 1);
    return sp;
  }

  function createHpBarSprite(title, hp, hpMax, barColor) {
    const cv = document.createElement("canvas");
    cv.width = 420;
    cv.height = 110;
    const ctx = cv.getContext("2d");
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthTest: false }));
    sp.scale.set(3.6, 0.94, 1);
    sp.userData = { cv, ctx };
    updateHpBarSprite(sp, title, hp, hpMax, barColor);
    return sp;
  }

  function updateHpBarSprite(sp, title, hp, hpMax, barColor) {
    if (!sp || !sp.userData || !sp.userData.ctx) return;
    const { cv, ctx } = sp.userData;
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
    roundRect(ctx, 12, 10, 396, 90, 20);
    ctx.fill();
    ctx.strokeStyle = barColor || "#ef4444";
    ctx.lineWidth = 5;
    roundRect(ctx, 12, 10, 396, 90, 20);
    ctx.stroke();

    ctx.fillStyle = "#fef08a";
    ctx.font = "900 24px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(String(title || "BOSS").slice(0, 24), 210, 38);

    const pct = Math.max(0, Math.min(1, hp / Math.max(1, hpMax)));
    ctx.fillStyle = "#1e293b";
    roundRect(ctx, 32, 54, 356, 20, 10);
    ctx.fill();
    ctx.fillStyle = pct > 0.5 ? (barColor || "#ef4444") : (pct > 0.25 ? "#f59e0b" : "#dc2626");
    if (pct > 0) {
      roundRect(ctx, 32, 54, Math.max(12, 356 * pct), 20, 10);
      ctx.fill();
    }
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 17px sans-serif";
    ctx.fillText(`${Math.max(0, Math.ceil(hp))} / ${Math.ceil(hpMax)} HP`, 210, 91);

    if (sp.material && sp.material.map) sp.material.map.needsUpdate = true;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // Wrapper an toàn KHÔNG ghi đè TG3D.duoiQuaiDiTheo của người chơi cục bộ
  function createSafeFollowerMesh(idQuai, isShiny, isAwakened) {
    if (typeof THREE === "undefined") return new THREE.Group();
    let savedTail = null, savedWL = null, savedWR = null;
    if (typeof TG3D !== "undefined") {
      savedTail = TG3D.duoiQuaiDiTheo;
      savedWL = TG3D.canhQuaiTrai;
      savedWR = TG3D.canhQuaiPhai;
    }
    let mesh;
    try {
      if (typeof taoQuaiDiTheo3D === "function") {
        mesh = taoQuaiDiTheo3D(idQuai || "ho_lua");
        mesh.userData.tail = (typeof TG3D !== "undefined") ? TG3D.duoiQuaiDiTheo : null;
        mesh.userData.wingL = (typeof TG3D !== "undefined") ? TG3D.canhQuaiTrai : null;
        mesh.userData.wingR = (typeof TG3D !== "undefined") ? TG3D.canhQuaiPhai : null;
      } else {
        mesh = new THREE.Group();
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), new THREE.MeshLambertMaterial({ color: 0x38bdf8 }));
        ball.position.y = 0.5;
        mesh.add(ball);
      }
    } finally {
      if (typeof TG3D !== "undefined") {
        TG3D.duoiQuaiDiTheo = savedTail;
        TG3D.canhQuaiTrai = savedWL;
        TG3D.canhQuaiPhai = savedWR;
      }
    }
    if (isShiny) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.55, 0.72, 18),
        new THREE.MeshBasicMaterial({ color: 0xfde047, side: THREE.DoubleSide, transparent: true, opacity: 0.75, depthWrite: false })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.06;
      mesh.add(ring);
    }
    if (isAwakened) {
      const ringA = new THREE.Mesh(
        new THREE.RingGeometry(0.72, 0.92, 20),
        new THREE.MeshBasicMaterial({ color: 0xc084fc, side: THREE.DoubleSide, transparent: true, opacity: 0.72, depthWrite: false })
      );
      ringA.rotation.x = -Math.PI / 2;
      ringA.position.y = 0.08;
      mesh.add(ringA);
    }
    mesh.scale.set(1.18, 1.18, 1.18);
    return mesh;
  }

  function extractCharacterLimbs(charGroup) {
    const res = { coThe: null, cT: null, cP: null, tT: null, tP: null };
    if (!charGroup || !charGroup.userData) return res;
    const coThe = charGroup.userData.coThe;
    res.coThe = coThe;
    if (!coThe || !Array.isArray(coThe.children)) return res;
    const legs = [];
    const arms = [];
    coThe.children.forEach(ch => {
      if (ch && ch.isGroup) {
        if (Math.abs(ch.position.y - 0.60) < 0.05) legs.push(ch);
        else if (Math.abs(ch.position.y - 1.15) < 0.05) arms.push(ch);
      }
    });
    if (legs.length >= 2) { res.cT = legs[0]; res.cP = legs[1]; }
    if (arms.length >= 2) { res.tT = arms[0]; res.tP = arms[1]; }
    return res;
  }

  function ensureLanWorldGroup() {
    if (typeof TG3D === "undefined" || !TG3D.scene || typeof THREE === "undefined") return null;
    if (!state.lanWorldGroup || state.lanWorldGroup.parent !== TG3D.scene) {
      state.lanWorldGroup = new THREE.Group();
      state.lanWorldGroup.name = "LAN_MULTIPLAYER_WORLD";
      TG3D.scene.add(state.lanWorldGroup);
    }
    return state.lanWorldGroup;
  }

  function spawnOrUpdateRemoteEntity(member, slotIdx) {
    if (!member || member.id === myId) return;
    const world = ensureLanWorldGroup();
    if (!world) return;
    if (state.remoteEntities.has(member.id)) {
      const existing = state.remoteEntities.get(member.id);
      existing.member = member;
      existing.slotIdx = slotIdx;
      return existing;
    }

    const sx = LAN_RETURN_POS.x + (slotIdx - 1) * 1.45;
    const sz = LAN_RETURN_POS.z + (slotIdx % 2) * 1.1;
    const sy = (typeof layDoCaoDiaHinh === "function") ? layDoCaoDiaHinh(sx, sz) : 0;

    const charGroup = (typeof taoNhomNhanVat3D === "function")
      ? taoNhomNhanVat3D(member.nhanVat, true, member.dangMac || {})
      : new THREE.Group();
    charGroup.scale.set(1.20, 1.20, 1.20);
    charGroup.position.set(sx, sy, sz);

    const rolePrefix = slotIdx === 0 ? "👑 " : (member.isAI ? "🤖 " : "🎮 ");
    const accent = slotIdx === 0 ? "#facc15" : (member.isAI ? "#c084fc" : "#38bdf8");
    const nameSprite = createNameplateSprite(rolePrefix + member.name, (member.platform && member.platform.short) || "LAN", accent);
    nameSprite.position.set(0, 2.55, 0);
    charGroup.add(nameSprite);

    const leadId = (member.lead && member.lead.id) || "ho_lua";
    const followerGroup = createSafeFollowerMesh(leadId, Boolean(member.lead && member.lead.isShiny), Boolean(member.lead && member.lead.isAwakened));
    followerGroup.position.set(sx - 1.6, sy, sz + 1.5);

    world.add(charGroup, followerGroup);

    const ent = {
      id: member.id,
      member: member,
      slotIdx: slotIdx,
      charGroup: charGroup,
      limbs: extractCharacterLimbs(charGroup),
      followerGroup: followerGroup,
      nameSprite: nameSprite,
      chatSprite: null,
      chatUntil: 0,
      tx: sx, ty: sy, tz: sz, tgoc: Math.PI,
      vx: 0, vz: 0, lastNetTs: performance.now(),
      x: sx, y: sy, z: sz, goc: Math.PI,
      fx: sx - 1.6, fz: sz + 1.5,
      walking: false, running: false,
      leadId: leadId,
      aiAttackTimer: 2.0 + slotIdx * 0.7,
      aiMovePhase: slotIdx * 1.9
    };
    state.remoteEntities.set(member.id, ent);
    return ent;
  }

  function removeRemoteEntity(id) {
    const ent = state.remoteEntities.get(id);
    if (!ent) return;
    if (ent.chatSprite) disposeObject3D(ent.chatSprite);
    if (ent.charGroup) disposeObject3D(ent.charGroup);
    if (ent.followerGroup) disposeObject3D(ent.followerGroup);
    state.remoteEntities.delete(id);
    state.disposedEntityCount = (state.disposedEntityCount || 0) + 1;
  }

  function clearAllLanWorldMeshes() {
    Array.from(state.remoteEntities.keys()).forEach(removeRemoteEntity);
    if (typeof TG3D !== "undefined" && TG3D._lanLocalBubble) {
      disposeObject3D(TG3D._lanLocalBubble);
      TG3D._lanLocalBubble = null;
    }
    if (state.raidBoss && state.raidBoss.mesh) {
      disposeObject3D(state.raidBoss.mesh);
      state.raidBoss.mesh = null;
    }
    state.raidBoss = null;
    state.coopZombies.forEach(z => { if (z.mesh) disposeObject3D(z.mesh); });
    state.coopZombies = [];
    if (state.lanWorldGroup) {
      disposeObject3D(state.lanWorldGroup);
      state.lanWorldGroup = null;
    }
  }

  function show3DChatBubble(senderId, text) {
    if (senderId === myId) {
      // Show above local player briefly if in 3D world
      if (typeof TG3D !== "undefined" && TG3D.nhomNhanVat && typeof THREE !== "undefined") {
        if (TG3D._lanLocalBubble) { disposeObject3D(TG3D._lanLocalBubble); TG3D._lanLocalBubble = null; }
        const sp = createChatBubbleSprite(text);
        sp.position.set(0, 3.1, 0);
        TG3D.nhomNhanVat.add(sp);
        TG3D._lanLocalBubble = sp;
        setTimeout(() => {
          if (TG3D._lanLocalBubble === sp) {
            disposeObject3D(sp);
            TG3D._lanLocalBubble = null;
          }
        }, 4200);
      }
      return;
    }
    const ent = state.remoteEntities.get(senderId);
    if (!ent || !ent.charGroup) return;
    if (ent.chatSprite) {
      disposeObject3D(ent.chatSprite);
      ent.chatSprite = null;
    }
    const sp = createChatBubbleSprite(text);
    sp.position.set(0, 3.25, 0);
    ent.charGroup.add(sp);
    ent.chatSprite = sp;
    ent.chatUntil = performance.now() + 4200;
  }

  // ==================== TRÙM BOSS HỢP CẢNH & ZOMBIE HỢP CẢNH ====================
  function spawnRaidBoss3D(bossData) {
    const world = ensureLanWorldGroup();
    if (!world || !bossData) return;
    if (state.raidBoss && state.raidBoss.mesh) {
      disposeObject3D(state.raidBoss.mesh);
      state.raidBoss.mesh = null;
    }
    const g = new THREE.Group();
    const model = createSafeFollowerMesh(bossData.speciesId, true, true);
    model.scale.set(2.35, 2.35, 2.35);
    g.add(model);

    const aura = new THREE.Mesh(
      new THREE.RingGeometry(2.1, 2.85, 28),
      new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0.72, depthWrite: false })
    );
    aura.rotation.x = -Math.PI / 2;
    aura.position.y = 0.12;
    g.add(aura);

    const hpSp = createHpBarSprite(`👹 ${bossData.name} (Đợt ${bossData.wave})`, bossData.hp, bossData.hpMax, "#ef4444");
    hpSp.position.set(0, 4.35, 0);
    g.add(hpSp);

    const by = (typeof layDoCaoDiaHinh === "function") ? layDoCaoDiaHinh(bossData.x, bossData.z) : 0;
    g.position.set(bossData.x, by, bossData.z);
    world.add(g);

    bossData.mesh = g;
    bossData.aura = aura;
    bossData.hpSprite = hpSp;
    state.raidBoss = bossData;
    updateIngameHud();
  }

  function hostInitRaidBoss(wave) {
    const mapCfg = LAN_MAPS.find(m => m.id === state.mapId) || LAN_MAPS[0];
    const activeCount = Math.max(1, state.slots.filter(Boolean).length);
    const avgCap = Math.max(
      mapCfg.capBoss,
      Math.round(state.slots.filter(Boolean).reduce((s, m) => s + ((m.lead && m.lead.cap) || 10), 0) / activeCount) + (wave - 1) * 4
    );
    const baseMon = (typeof taoQuai === "function") ? taoQuai(mapCfg.bossId, Math.min(99, avgCap), true) : { hpToiDa: 180, tanCong: 25, phongThu: 20, he: "lua" };
    const hpMax = Math.round(Math.max(260, (baseMon.hpToiDa || 180) * (1.8 + 0.9 * activeCount) * (1 + (wave - 1) * 0.35)));
    const boss = {
      id: "raid_" + Date.now(),
      speciesId: mapCfg.bossId,
      name: mapCfg.bossName,
      he: baseMon.he || "lua",
      cap: Math.min(99, avgCap),
      tanCong: Math.round((baseMon.tanCong || 25) * 1.15),
      phongThu: Math.round((baseMon.phongThu || 20) * 1.0),
      hp: hpMax,
      hpMax: hpMax,
      wave: wave,
      x: 0,
      z: -12,
      alive: true,
      contributions: {}
    };
    spawnRaidBoss3D(boss);
    broadcastToAll({ type: "boss_sync", boss: stripBossMesh(boss) });
  }

  function stripBossMesh(b) {
    if (!b) return null;
    return {
      id: b.id, speciesId: b.speciesId, name: b.name, he: b.he, cap: b.cap,
      tanCong: b.tanCong, phongThu: b.phongThu, hp: b.hp, hpMax: b.hpMax,
      wave: b.wave, x: b.x, z: b.z, alive: b.alive, contributions: b.contributions || {}
    };
  }

  function syncCoopZombiesFromHost(list) {
    const world = ensureLanWorldGroup();
    if (!world || !Array.isArray(list)) return;
    const incomingIds = new Set(list.map(z => z.id));
    // Dispose removed zombies
    state.coopZombies = state.coopZombies.filter(z => {
      if (!incomingIds.has(z.id) || !z.alive) {
        if (z.mesh) disposeObject3D(z.mesh);
        return false;
      }
      return true;
    });
    list.forEach(zd => {
      if (!zd.alive) return;
      let local = state.coopZombies.find(item => item.id === zd.id);
      if (!local) {
        const zMesh = (typeof taoMeshZombie3DV89 === "function") ? taoMeshZombie3DV89(zd.isBoss) : new THREE.Group();
        const hpSp = createHpBarSprite(zd.isBoss ? "🧟 Chúa Tể Zombie LAN" : "🧟 Zombie Đêm LAN", zd.hp, zd.hpMax, "#22c55e");
        hpSp.scale.set(2.3, 0.62, 1);
        hpSp.position.set(0, zd.isBoss ? 3.2 : 2.7, 0);
        zMesh.add(hpSp);
        const zy = (typeof layDoCaoDiaHinh === "function") ? layDoCaoDiaHinh(zd.x, zd.z) : 0;
        zMesh.position.set(zd.x, zy, zd.z);
        world.add(zMesh);
        local = { ...zd, mesh: zMesh, hpSprite: hpSp };
        state.coopZombies.push(local);
      } else {
        local.x = zd.x; local.z = zd.z; local.goc = zd.goc;
        local.hp = zd.hp; local.hpMax = zd.hpMax; local.alive = zd.alive;
        if (local.hpSprite) updateHpBarSprite(local.hpSprite, local.isBoss ? "🧟 Chúa Tể Zombie LAN" : "🧟 Zombie Đêm LAN", local.hp, local.hpMax, "#22c55e");
      }
    });
  }

  function hostSpawnNightZombiesIfNeeded() {
    if (!state.isHost || state.phase !== "coop") return;
    const isNight = (typeof dangLaBanDemV89 === "function") ? dangLaBanDemV89() : false;
    if (!isNight) {
      if (state.coopZombies.length > 0) {
        state.coopZombies.forEach(z => { if (z.mesh) disposeObject3D(z.mesh); });
        state.coopZombies = [];
        broadcastToAll({ type: "zombies_sync", list: [] });
      }
      return;
    }
    if (state.coopZombies.length >= 4) return;
    const activeCount = Math.max(1, state.slots.filter(Boolean).length);
    const list = state.coopZombies.map(z => ({ id: z.id, x: z.x, z: z.z, goc: z.goc, hp: z.hp, hpMax: z.hpMax, isBoss: z.isBoss, alive: z.alive }));
    while (list.length < 4) {
      const idx = list.length;
      const isBoss = idx === 0;
      const ang = (idx / 4) * Math.PI * 2 + 0.5;
      const dist = 14 + idx * 4;
      const hpMax = (isBoss ? 220 : 120) * activeCount;
      list.push({
        id: "cz_" + Date.now() + "_" + idx,
        x: Math.cos(ang) * dist,
        z: 4 + Math.sin(ang) * dist,
        goc: 0,
        hp: hpMax,
        hpMax: hpMax,
        isBoss: isBoss,
        alive: true
      });
    }
    syncCoopZombiesFromHost(list);
    broadcastToAll({ type: "zombies_sync", list: list });
  }

  // ==================== LỚP MẠNG P2P (PEERJS + BROADCASTCHANNEL FALLBACK) ====================
  function initDiscoveryChannel() {
    if (typeof BroadcastChannel === "undefined" || state.discoveryBC) return;
    try {
      state.discoveryBC = new BroadcastChannel(DISCOVERY_CHANNEL);
      state.discoveryBC.onmessage = function (ev) {
        const msg = ev.data;
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "room_announce" && msg.code && msg.hostId !== myId) {
          state.nearbyRooms.set(msg.code, {
            code: msg.code,
            hostName: msg.hostName,
            count: msg.count,
            mapId: msg.mapId,
            ts: Date.now()
          });
          renderNearbyRooms();
        } else if (msg.type === "room_closed" && msg.code) {
          state.nearbyRooms.delete(msg.code);
          renderNearbyRooms();
        } else if (msg.type === "discover_req" && state.isHost && state.phase === "lobby" && state.roomCode) {
          announceRoomToDiscovery();
        }
      };
    } catch (_) {}
  }

  function announceRoomToDiscovery() {
    if (!state.discoveryBC || !state.isHost || !state.roomCode || state.phase !== "lobby") return;
    const hostSlot = state.slots[0];
    try {
      state.discoveryBC.postMessage({
        type: "room_announce",
        code: state.roomCode,
        hostId: myId,
        hostName: hostSlot ? hostSlot.name : "Chủ phòng",
        count: state.slots.filter(Boolean).length,
        mapId: state.mapId
      });
    } catch (_) {}
  }

  function sendToPeer(peerId, payload) {
    if (!state.isHost) return;
    const entry = state.clientConns.get(peerId);
    if (!entry) return;
    if (entry.via === "peer" && entry.conn && entry.conn.open) {
      try { entry.conn.send(payload); } catch (_) {}
    } else if (entry.via === "bc" && state.roomBC) {
      try { state.roomBC.postMessage({ ...payload, _to: peerId, _from: myId }); } catch (_) {}
    }
  }

  function broadcastToAll(payload, excludeId) {
    if (!state.isHost) return;
    let sentBC = false;
    state.clientConns.forEach((entry, pid) => {
      if (pid === excludeId) return;
      if (entry.via === "peer" && entry.conn && entry.conn.open) {
        try { entry.conn.send(payload); } catch (_) {}
      } else if (entry.via === "bc") {
        sentBC = true;
      }
    });
    if (sentBC && state.roomBC) {
      try { state.roomBC.postMessage({ ...payload, _to: "ALL", _exclude: excludeId || null, _from: myId }); } catch (_) {}
    }
  }

  function sendToHost(payload) {
    if (state.isHost) return;
    if (state.transport === "webrtc" && state.hostConn && state.hostConn.open) {
      try { state.hostConn.send({ ...payload, _from: myId }); } catch (_) {}
    } else if (state.roomBC) {
      try { state.roomBC.postMessage({ ...payload, _to: "HOST", _from: myId }); } catch (_) {}
    }
  }

  function closeNetworkTransport(notifyPeers) {
    if (notifyPeers) {
      if (state.isHost) {
        broadcastToAll({ type: "room_closed", reason: "Chủ phòng đã đóng phòng LAN." });
        if (state.discoveryBC && state.roomCode) {
          try { state.discoveryBC.postMessage({ type: "room_closed", code: state.roomCode }); } catch (_) {}
        }
      } else {
        sendToHost({ type: "leave", peerId: myId });
      }
    }
    if (state.joinTimer) { clearTimeout(state.joinTimer); state.joinTimer = null; }
    if (state.reconnectTimer) { clearTimeout(state.reconnectTimer); state.reconnectTimer = null; }
    if (state.reconnectTimeoutTimer) { clearTimeout(state.reconnectTimeoutTimer); state.reconnectTimeoutTimer = null; }
    if (state.iceGraceTimer) { clearTimeout(state.iceGraceTimer); state.iceGraceTimer = null; }
    if (state.heartbeatInterval) { clearInterval(state.heartbeatInterval); state.heartbeatInterval = null; }
    if (state.discoveryInterval) { clearInterval(state.discoveryInterval); state.discoveryInterval = null; }
    if (state.pvpTimerInterval) { clearInterval(state.pvpTimerInterval); state.pvpTimerInterval = null; }
    if (state.aiRaidInterval) { clearInterval(state.aiRaidInterval); state.aiRaidInterval = null; }

    state.clientConns.forEach(entry => {
      try { if (entry.conn) entry.conn.close(); } catch (_) {}
    });
    state.clientConns.clear();
    try { if (state.hostConn) state.hostConn.close(); } catch (_) {}
    state.hostConn = null;
    try { if (state.peer && !state.peer.destroyed) state.peer.destroy(); } catch (_) {}
    state.peer = null;
    try { if (state.roomBC) state.roomBC.close(); } catch (_) {}
    state.roomBC = null;

    state.peerReady = false;
    state.transport = "none";
    state.reconnecting = false;
    state.reconnectAttempts = 0;
    state.hostPeerReconnectAttempts = 0;
  }

  // V2.4.0: Short 4-character uppercase room code (excludes ambiguous 0/O/1/I)
  function generateRoomCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let out = "";
    for (let i = 0; i < 4; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  function normalizeRoomCode(raw) {
    let s = String(raw || "").trim();
    if (!s) return "";
    // Trích xuất tham số ?room=... nếu người dùng dán nguyên Link Mời Từ Xa
    if (s.includes("room=")) {
      try {
        const u = new URL(s.startsWith("http") ? s : ("https://x.local/" + s.replace(/^\/+/, "")));
        const r = u.searchParams.get("room");
        if (r) s = r;
      } catch (_) {
        const m = s.match(/[?&]room=([A-Za-z0-9-]+)/i);
        if (m && m[1]) s = m[1];
      }
    }
    const clean = s.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (/^[A-Z0-9]{4}$/.test(clean)) {
      return clean;
    }
    if (/^[A-Z]{3}\d{3}$/.test(clean)) {
      return clean.slice(0, 3) + "-" + clean.slice(3);
    }
    if (/^\d{3}$/.test(clean)) {
      return "PKM-" + clean;
    }
    if (/^[A-Z0-9]{6}$/.test(clean)) {
      return clean.slice(0, 3) + "-" + clean.slice(3);
    }
    return "";
  }

  function buildInviteUrl(code) {
    const c = normalizeRoomCode(code || state.roomCode);
    if (!c) return window.location.href;
    const base = window.location.origin + window.location.pathname;
    return `${base}?room=${encodeURIComponent(c)}`;
  }

  function formatConnBadge(slot, isHostSlot) {
    if (!slot) return { text: "", cls: "" };
    if (slot.isAI) return { text: "🤖 Máy (AI)", cls: "ai" };
    if (slot.id === myId && state.reconnecting) {
      return { text: `🔄 Khôi phục (${state.reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})`, cls: "warn" };
    }
    if (isHostSlot) {
      const anyRelay = state.slots.some((s, idx) => idx > 0 && s && !s.isAI && s.connType === "relay");
      if (state.reconnecting) {
        return { text: `🔄 Khôi phục (${state.hostPeerReconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})`, cls: "warn" };
      }
      if (anyRelay) return { text: "🟡 Chủ phòng • Relay • 0ms", cls: "relay" };
      if (state.transport === "dual" || state.transport === "webrtc") {
        return { text: "🟢 Trực tiếp P2P • 0ms", cls: "direct" };
      }
      return { text: "🟢 Trực tiếp LAN • 0ms", cls: "direct" };
    }
    const isRelay = slot.connType === "relay";
    const isLan = slot.connType === "lan";
    const fallbackMs = isRelay ? 65 : (isLan ? 4 : 32);
    const ms = Math.max(1, Math.round(Number(slot.pingMs) || fallbackMs));
    const qualityCls = ms >= 210 ? "bad" : (isRelay ? "relay" : (ms >= 110 ? "warn" : "direct"));
    if (isRelay) {
      return { text: `🟡 Relay • ${ms}ms`, cls: qualityCls };
    }
    if (isLan) {
      return { text: `🟢 P2P LAN • ${ms}ms`, cls: qualityCls };
    }
    return { text: `🟢 Trực tiếp P2P • ${ms}ms`, cls: qualityCls };
  }

  function getRoomSignalSummary() {
    if (state.reconnecting) {
      const curTry = state.isHost ? Math.max(1, state.hostPeerReconnectAttempts) : Math.max(1, state.reconnectAttempts);
      return {
        mode: "reconnecting",
        cls: "reconnecting",
        label: `🔄 Đang khôi phục kết nối phòng... (Lần ${curTry}/${MAX_RECONNECT_ATTEMPTS})`,
        shortLabel: `🔄 Khôi phục (${curTry}/${MAX_RECONNECT_ATTEMPTS})`
      };
    }
    if (state.isHost) {
      const peers = state.slots.filter((s, idx) => idx > 0 && s && !s.isAI);
      const relayPeers = peers.filter(s => s.connType === "relay");
      const avgMs = peers.length ? Math.max(1, Math.round(peers.reduce((acc, s) => acc + (Number(s.pingMs) || 12), 0) / peers.length)) : 0;
      if (relayPeers.length > 0) {
        return {
          mode: "relay",
          cls: "relay",
          label: `🟡 Kết nối qua trạm chuyển tiếp Relay • Ping ${avgMs}ms`,
          shortLabel: `🟡 Relay • ${avgMs}ms`
        };
      }
      if (state.transport === "dual" || state.transport === "webrtc") {
        const pingTxt = peers.length ? ` • Ping ${avgMs}ms` : " • STUN/TURN sẵn sàng";
        return {
          mode: "direct",
          cls: "",
          label: `🟢 Kết nối trực tiếp P2P${pingTxt}`,
          shortLabel: peers.length ? `🟢 P2P • ${avgMs}ms` : "🟢 P2P sẵn sàng"
        };
      }
      return {
        mode: "lan",
        cls: "local",
        label: "🟢 Kết nối trực tiếp P2P (LAN cục bộ)",
        shortLabel: "🟢 P2P LAN"
      };
    }
    const ms = Math.max(1, Math.round(Number(state.myPingMs) || (state.myConnType === "relay" ? 65 : (state.myConnType === "lan" ? 4 : 32))));
    if (state.myConnType === "relay") {
      return {
        mode: "relay",
        cls: "relay",
        label: `🟡 Kết nối qua trạm chuyển tiếp Relay • Ping ${ms}ms`,
        shortLabel: `🟡 Relay • ${ms}ms`
      };
    }
    return {
      mode: state.myConnType === "lan" ? "lan" : "direct",
      cls: "",
      label: `🟢 Kết nối trực tiếp P2P • Ping ${ms}ms`,
      shortLabel: `🟢 P2P • ${ms}ms`
    };
  }

  function probeWebRtcConnType(conn, onDetected) {
    const runProbe = () => {
      try {
        const pc = conn && conn.peerConnection;
        if (!pc || typeof pc.getStats !== "function") return;
        pc.getStats(null).then(stats => {
          let activePair = null;
          stats.forEach(rep => {
            if (rep.type === "candidate-pair" && (rep.state === "succeeded" || rep.selected || rep.nominated)) {
              if (!activePair || rep.nominated || rep.selected) activePair = rep;
            }
          });
          if (!activePair) return;
          const localCand = stats.get(activePair.localCandidateId);
          const remoteCand = stats.get(activePair.remoteCandidateId);
          const lType = localCand ? String(localCand.candidateType || "").toLowerCase() : "";
          const rType = remoteCand ? String(remoteCand.candidateType || "").toLowerCase() : "";
          if (lType === "relay" || rType === "relay") {
            onDetected("relay");
          } else if (lType === "host" && rType === "host") {
            onDetected("lan");
          } else {
            onDetected("direct");
          }
        }).catch(() => {});
      } catch (_) {}
    };
    runProbe();
    setTimeout(runProbe, 1600);
  }

  function attachHostPeerJs(code, attempt) {
    if (!state.isHost || state.roomCode !== code || state.peer || typeof window.Peer !== "function") return;
    try {
      const peer = new window.Peer(PEER_PREFIX + code, PEER_OPTIONS);
      state.peer = peer;
      peer.on("open", function () {
        if (state.peer !== peer) return;
        const wasRecovering = state.reconnecting && state.hostPeerReconnectAttempts > 0;
        state.peerReady = true;
        state.transport = "dual";
        state.reconnecting = false;
        state.hostPeerReconnectAttempts = 0;
        if (wasRecovering) safeToast("🟢 Đã khôi phục tín hiệu phòng P2P thành công!");
        if (state.phase === "lobby") renderLobbyModal();
        else if (state.phase === "coop") updateIngameHud();
      });
      peer.on("disconnected", function () {
        if (state.peer !== peer || state.manualLeaving || !state.isHost || state.phase === "idle" || peer.destroyed) return;
        if (state.hostPeerReconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
          state.hostPeerReconnectAttempts += 1;
          state.reconnecting = true;
          safeToast(`🔄 Đang khôi phục tín hiệu phòng P2P... (Lần ${state.hostPeerReconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})`);
          if (state.phase === "lobby") renderLobbyModal();
          else if (state.phase === "coop") updateIngameHud();
          if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
          state.reconnectTimer = setTimeout(() => {
            state.reconnectTimer = null;
            if (state.peer === peer && !peer.destroyed && peer.disconnected && !state.manualLeaving) {
              try { peer.reconnect(); } catch (_) {}
            }
          }, 1800);
        } else {
          state.reconnecting = false;
          state.peerReady = false;
          safeToast("⚠️ Mất tín hiệu máy chủ PeerJS — phòng vẫn duy trì kết nối LAN cục bộ.");
          if (state.phase === "lobby") renderLobbyModal();
          else if (state.phase === "coop") updateIngameHud();
        }
      });
      peer.on("connection", function (conn) {
        if (state.peer !== peer) return;
        const bindIceMonitor = () => {
          try {
            const pc = conn.peerConnection;
            if (!pc) return;
            pc.oniceconnectionstatechange = function () {
              if (pc.iceConnectionState === "failed" || pc.iceConnectionState === "closed") {
                for (const [pid, entry] of state.clientConns.entries()) {
                  if (entry.conn === conn) { handleMemberDisconnect(pid); break; }
                }
              } else if (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed") {
                probeWebRtcConnType(conn, cType => {
                  for (const [pid, entry] of state.clientConns.entries()) {
                    if (entry.conn === conn) {
                      entry.connType = cType;
                      const sl = state.slots.find(x => x && x.id === pid);
                      if (sl) sl.connType = cType;
                      refreshLivePingBadges();
                      break;
                    }
                  }
                });
              }
            };
          } catch (_) {}
        };
        bindIceMonitor();
        conn.on("open", bindIceMonitor);
        conn.on("data", function (data) {
          if (!data || typeof data !== "object") return;
          handleHostReceive(data._from || conn.peer, data, "peer", conn);
        });
        conn.on("close", function () {
          for (const [pid, entry] of state.clientConns.entries()) {
            if (entry.conn === conn) {
              handleMemberDisconnect(pid);
              break;
            }
          }
        });
        conn.on("error", function () {
          for (const [pid, entry] of state.clientConns.entries()) {
            if (entry.conn === conn) {
              handleMemberDisconnect(pid);
              break;
            }
          }
        });
      });
      peer.on("error", function (err) {
        if (state.peer !== peer) return;
        if (err && err.type === "unavailable-id" && attempt < 3 && state.phase === "lobby") {
          createRoom(attempt + 1);
          return;
        }
        state.peerReady = false;
        if (state.transport !== "dual") state.transport = "bc";
        if (state.phase === "lobby") renderLobbyModal();
      });
    } catch (_) {
      state.transport = "bc";
    }
  }

  function createRoom(retryCount) {
    const attempt = retryCount || 0;
    state.manualLeaving = false;
    closeNetworkTransport(false);

    const code = generateRoomCode();
    state.isHost = true;
    state.roomCode = code;
    state.phase = "lobby";
    state.mode = "coop";
    state.pvpFormat = "2v2";
    state.mapId = (typeof TRANG_THAI !== "undefined" && LAN_MAPS.some(m => m.id === TRANG_THAI.banDoHienTai))
      ? TRANG_THAI.banDoHienTai
      : "dong_co";

    const myProf = buildMyProfile();
    myProf.teamSide = "red";
    myProf.connType = "host";
    myProf.pingMs = 0;
    state.slots = [myProf, null, null, null];
    state.lobbyChat = [{ name: "Hệ thống", text: `Phòng ${code} đã tạo! Gửi Mã phòng hoặc Link Mời Từ Xa cho bạn bè.` }];
    state.transport = "bc";
    state.peerReady = false;
    state.myConnType = "lan";
    state.myPingMs = 0;

    // 1) BroadcastChannel local/offline fallback (luôn sẵn sàng tức thì cho 2 tab cùng trình duyệt)
    if (typeof BroadcastChannel !== "undefined") {
      try {
        state.roomBC = new BroadcastChannel("qv3d_lan_room_" + code);
        state.roomBC.onmessage = function (ev) {
          const msg = ev.data;
          if (!msg || typeof msg !== "object" || msg._from === myId) return;
          if (msg._to && msg._to !== "HOST" && msg._to !== "ALL") return;
          handleHostReceive(msg._from, msg, "bc", null);
        };
      } catch (_) {}
    }

    // 2) PeerJS WebRTC P2P + STUN/TURN (chơi LAN & từ xa qua Internet/4G xuyên thiết bị)
    if (typeof window.Peer === "function") {
      attachHostPeerJs(code, attempt);
    } else {
      const peerScript = document.getElementById("peerjs-cdn-script");
      if (peerScript) {
        peerScript.addEventListener("load", () => attachHostPeerJs(code, attempt), { once: true });
      }
    }

    // Heartbeat, đo Ping thực tế & discovery loop
    announceRoomToDiscovery();
    state.discoveryInterval = setInterval(announceRoomToDiscovery, 2200);
    state.heartbeatInterval = setInterval(function () {
      if (!state.isHost) return;
      const nowWall = Date.now();
      const nowPerf = performance.now();
      state.pingSeq += 1;
      const pingMap = {};
      state.slots.forEach(s => {
        if (s) pingMap[s.id] = { connType: s.connType || "lan", pingMs: s.pingMs || 0 };
      });
      broadcastToAll({ type: "ping", pingSeq: state.pingSeq, sentAt: nowPerf, ts: nowWall, pings: pingMap });
      for (const [pid, entry] of state.clientConns.entries()) {
        if (nowWall - entry.lastSeen > 9500) {
          handleMemberDisconnect(pid);
        }
      }
    }, 1500);

    openLobbyModal();
  }

  function bindClientWebRtcConnection(conn, myProf, isRejoin, onAckReady) {
    state.hostConn = conn;
    conn.on("open", function () {
      try {
        const pc = conn.peerConnection;
        if (pc) {
          pc.oniceconnectionstatechange = function () {
            if (state.hostConn !== conn || state.manualLeaving || state.phase === "idle") return;
            const st = pc.iceConnectionState;
            if (st === "connected" || st === "completed") {
              if (state.iceGraceTimer) { clearTimeout(state.iceGraceTimer); state.iceGraceTimer = null; }
              probeWebRtcConnType(conn, cType => {
                state.myConnType = cType;
                const meSlot = state.slots.find(x => x && x.id === myId);
                if (meSlot) meSlot.connType = cType;
                refreshLivePingBadges();
              });
            } else if (st === "disconnected") {
              if (state.iceGraceTimer) clearTimeout(state.iceGraceTimer);
              state.iceGraceTimer = setTimeout(() => {
                state.iceGraceTimer = null;
                if (state.hostConn === conn && (pc.iceConnectionState === "disconnected" || pc.iceConnectionState === "failed")) {
                  attemptClientReconnect("📡 Tín hiệu 4G/Wi-Fi bị gián đoạn!");
                }
              }, 2400);
            } else if (st === "failed" || st === "closed") {
              if (state.iceGraceTimer) { clearTimeout(state.iceGraceTimer); state.iceGraceTimer = null; }
              attemptClientReconnect("📡 Kết nối P2P từ xa bị rớt (ICE mất tín hiệu)!");
            }
          };
        }
      } catch (_) {}
      conn.send({ type: "join_req", rejoin: Boolean(isRejoin), profile: myProf, _from: myId });
    });
    conn.on("data", function (data) {
      if (!data || typeof data !== "object") return;
      if (data.type === "join_ack" && typeof onAckReady === "function") onAckReady("webrtc");
      handleClientReceive(data);
    });
    conn.on("close", function () {
      if (state.hostConn !== conn || state.manualLeaving || state.phase === "idle" || state.transport !== "webrtc") return;
      attemptClientReconnect("📡 Mất kết nối với Chủ phòng!");
    });
    conn.on("error", function () {
      if (state.hostConn !== conn || state.manualLeaving || state.phase === "idle" || state.transport !== "webrtc") return;
      attemptClientReconnect("📡 Kết nối P2P từ xa bị gián đoạn!");
    });
  }

  function attemptClientReconnect(reason) {
    if (state.isHost || state.manualLeaving || state.phase === "idle" || !state.roomCode) return;
    if (state.reconnecting) return;

    if (state.iceGraceTimer) { clearTimeout(state.iceGraceTimer); state.iceGraceTimer = null; }
    if (state.reconnectTimer) { clearTimeout(state.reconnectTimer); state.reconnectTimer = null; }
    if (state.reconnectTimeoutTimer) { clearTimeout(state.reconnectTimeoutTimer); state.reconnectTimeoutTimer = null; }

    state.reconnectAttempts += 1;
    if (state.reconnectAttempts > MAX_RECONNECT_ATTEMPTS) {
      state.reconnecting = false;
      leaveRoom((reason ? reason + " " : "") + `Không thể khôi phục sau ${MAX_RECONNECT_ATTEMPTS} lần thử — đã đưa bạn về trước Quầy Chơi Chung.`);
      return;
    }

    state.reconnecting = true;
    const tryNo = state.reconnectAttempts;
    const code = state.roomCode;
    safeToast(`🔄 Đang khôi phục kết nối phòng ${code}... (Lần ${tryNo}/${MAX_RECONNECT_ATTEMPTS})`);
    refreshLivePingBadges();
    if (state.phase === "lobby") renderLobbyModal();

    // Đóng kết nối WebRTC cũ nhưng GIỮ NGUYÊN phòng, cảnh 3D và trạng thái trận
    try { if (state.hostConn) state.hostConn.close(); } catch (_) {}
    state.hostConn = null;
    try { if (state.peer && !state.peer.destroyed) state.peer.destroy(); } catch (_) {}
    state.peer = null;

    const backoffMs = 1400 + (tryNo - 1) * 1000;
    state.reconnectTimer = setTimeout(() => {
      state.reconnectTimer = null;
      if (state.manualLeaving || state.phase === "idle" || state.roomCode !== code) return;

      const myProf = buildMyProfile();
      let recovered = false;
      const markRecovered = (via) => {
        if (recovered) return;
        recovered = true;
        state.transport = via;
        state.reconnecting = false;
        state.reconnectAttempts = 0;
        state.lastHostPing = Date.now();
        if (state.reconnectTimeoutTimer) { clearTimeout(state.reconnectTimeoutTimer); state.reconnectTimeoutTimer = null; }
      };

      // Thử gửi rejoin qua BroadcastChannel nếu cùng trình duyệt
      if (state.roomBC) {
        try { state.roomBC.postMessage({ type: "join_req", rejoin: true, profile: myProf, _to: "HOST", _from: myId }); } catch (_) {}
      }

      // Khởi tạo PeerJS STUN/TURN mới để nối lại xuyên NAT 4G/Wi-Fi
      if (typeof window.Peer === "function") {
        try {
          const peer = new window.Peer(undefined, PEER_OPTIONS);
          state.peer = peer;
          peer.on("open", function () {
            if (recovered || state.peer !== peer || state.manualLeaving || state.phase === "idle") return;
            const conn = peer.connect(PEER_PREFIX + code, { reliable: true });
            bindClientWebRtcConnection(conn, myProf, true, markRecovered);
          });
          peer.on("error", function () {
            // Hết hạn reconnectTimeoutTimer bên dưới sẽ tự thử lần kế tiếp
          });
        } catch (_) {}
      }

      state.reconnectTimeoutTimer = setTimeout(() => {
        state.reconnectTimeoutTimer = null;
        if (state.reconnecting && !recovered && !state.manualLeaving && state.phase !== "idle") {
          state.reconnecting = false;
          attemptClientReconnect(reason);
        }
      }, 6500);
    }, Math.min(backoffMs, Math.round(RECONNECT_WINDOW_MS_V242 / MAX_RECONNECT_ATTEMPTS)));
  }

  function joinRoom(rawInput) {
    const code = normalizeRoomCode(rawInput);
    if (!code) {
      safeSfx("bat_that_bai");
      safeToast("⚠️ Mã phòng không hợp lệ! Hãy nhập dạng PKM-842 hoặc dán Link Mời Từ Xa.");
      return;
    }

    state.manualLeaving = false;
    closeNetworkTransport(false);
    state.isHost = false;
    state.roomCode = code;
    state.lastHostPing = Date.now();
    state.myPingMs = 0;

    const statusEl = document.getElementById("lan-join-status");
    if (statusEl) {
      statusEl.textContent = `⏳ Đang kết nối tới phòng ${code} (LAN & Internet P2P STUN/TURN)...`;
      statusEl.classList.remove("an");
    }

    const myProf = buildMyProfile();
    let connected = false;

    const onConnected = (via) => {
      if (connected) return;
      connected = true;
      state.transport = via;
      state.myConnType = (via === "bc") ? "lan" : "direct";
      state.reconnecting = false;
      state.reconnectAttempts = 0;
      if (state.joinTimer) { clearTimeout(state.joinTimer); state.joinTimer = null; }
      if (statusEl) statusEl.classList.add("an");
    };

    // 1) Thử BroadcastChannel trước (< 50ms nếu 2 tab cùng trình duyệt / offline)
    if (typeof BroadcastChannel !== "undefined") {
      try {
        state.roomBC = new BroadcastChannel("qv3d_lan_room_" + code);
        state.roomBC.onmessage = function (ev) {
          const msg = ev.data;
          if (!msg || typeof msg !== "object" || msg._from === myId) return;
          if (msg._to && msg._to !== myId && msg._to !== "ALL") return;
          if (msg._exclude === myId) return;
          if (msg.type === "join_ack") onConnected("bc");
          handleClientReceive(msg);
        };
        state.roomBC.postMessage({ type: "join_req", profile: myProf, _to: "HOST", _from: myId });
      } catch (_) {}
    }

    // 2) Nếu sau 420ms chưa có phản hồi cùng trình duyệt -> Kết nối WebRTC P2P STUN/TURN qua Internet/4G
    const peerDelayTimer = setTimeout(function () {
      if (connected) return;
      if (typeof window.Peer !== "function") {
        if (statusEl) {
          statusEl.textContent = `⏳ Đang chờ mạng PeerJS để kết nối từ xa tới ${code}...`;
        }
        return;
      }
      try {
        const peer = new window.Peer(undefined, PEER_OPTIONS);
        state.peer = peer;
        peer.on("open", function () {
          if (connected || state.peer !== peer) return;
          if (statusEl) {
            statusEl.textContent = `🌍 Đang xuyên NAT (STUN/TURN) vào phòng ${code}...`;
          }
          const conn = peer.connect(PEER_PREFIX + code, { reliable: true });
          bindClientWebRtcConnection(conn, myProf, false, onConnected);
        });
        peer.on("error", function () {
          // Timeout timer below will report cleanly
        });
      } catch (_) {}
    }, 420);

    // Timeout chung 12 giây (đủ thời gian xuyên NAT STUN/TURN trên 4G/5G)
    state.joinTimer = setTimeout(function () {
      clearTimeout(peerDelayTimer);
      if (!connected) {
        closeNetworkTransport(false);
        state.roomCode = "";
        if (statusEl) {
          statusEl.textContent = `❌ Không tìm thấy phòng ${code}. Hãy kiểm tra lại Mã phòng hoặc kết nối mạng!`;
          statusEl.classList.remove("an");
        }
        safeSfx("bat_that_bai");
      }
    }, 12000);

    // Client heartbeat monitor (tự động khôi phục 3 lần khi 4G/Wi-Fi chập chờn thay vì đá văng ngay)
    state.heartbeatInterval = setInterval(function () {
      if (state.isHost || state.phase === "idle" || state.manualLeaving) return;
      if (!state.reconnecting) {
        sendToHost({ type: "keepalive", ts: Date.now() });
        if (Date.now() - state.lastHostPing > 9500) {
          attemptClientReconnect("📡 Chủ phòng không phản hồi hoặc mạng 4G/Wi-Fi chập chờn!");
        }
      }
    }, 2000);
  }

  // ==================== XỬ LÝ GÓI TIN HOST & CLIENT ====================
  function getLobbySyncPayload() {
    return {
      type: "lobby_sync",
      roomCode: state.roomCode,
      mode: state.mode,
      pvpFormat: state.pvpFormat,
      mapId: state.mapId,
      phase: state.phase,
      slots: state.slots,
      chat: state.lobbyChat.slice(-15)
    };
  }

  function handleHostReceive(senderId, msg, via, conn) {
    if (!state.isHost || !senderId || !msg) return;

    if (msg.type === "join_req") {
      const isRejoin = Boolean(msg.rejoin);
      const allowInCoop = isRejoin && state.phase === "coop";
      if (state.phase !== "lobby" && !allowInCoop) {
        const rejectPayload = { type: "join_rejected", reason: "Phòng này đang trong trận, không thể vào giữa chừng!" };
        if (via === "peer" && conn && conn.open) { try { conn.send(rejectPayload); } catch (_) {} }
        else if (state.roomBC) { try { state.roomBC.postMessage({ ...rejectPayload, _to: senderId, _from: myId }); } catch (_) {} }
        return;
      }

      // Kiểm tra đã ở trong phòng chưa
      let slotIdx = state.slots.findIndex(s => s && s.id === senderId);
      if (slotIdx === -1) {
        slotIdx = state.slots.findIndex(s => s === null);
      }
      if (slotIdx === -1) {
        const fullPayload = { type: "join_rejected", reason: "Phòng đã đủ 4/4 người chơi!" };
        if (via === "peer" && conn && conn.open) { try { conn.send(fullPayload); } catch (_) {} }
        else if (state.roomBC) { try { state.roomBC.postMessage({ ...fullPayload, _to: senderId, _from: myId }); } catch (_) {} }
        return;
      }

      const prof = msg.profile || {};
      prof.id = senderId;
      prof.accountId = prof.accountId || senderId;
      prof.trainerName = prof.trainerName || prof.name || "Huấn luyện viên";
      prof.name = prof.trainerName;
      prof.deviceType = prof.deviceType || (prof.platform && prof.platform.short) || "PC";
      prof.isAI = false;
      prof.teamSide = slotIdx % 2 === 0 ? "red" : "blue";
      const initConnType = (via === "bc") ? "lan" : "direct";
      const initPing = (via === "bc") ? 3 : 32;
      prof.connType = initConnType;
      prof.pingMs = initPing;
      state.slots[slotIdx] = prof;
      state.clientConns.set(senderId, { via: via, conn: conn, lastSeen: Date.now(), connType: initConnType, pingMs: initPing });

      if (via === "peer" && conn) {
        probeWebRtcConnType(conn, cType => {
          const e = state.clientConns.get(senderId);
          if (e) e.connType = cType;
          const sl = state.slots.find(x => x && x.id === senderId);
          if (sl) sl.connType = cType;
          refreshLivePingBadges();
        });
      }

      const ackPayload = {
        type: "join_ack",
        rejoined: isRejoin,
        phase: state.phase,
        slotIndex: slotIdx,
        lobby: getLobbySyncPayload()
      };
      if (allowInCoop) {
        ackPayload.coopSnapshot = {
          mode: "coop",
          mapId: state.mapId,
          slots: state.slots,
          boss: state.raidBoss ? stripBossMesh(state.raidBoss) : null,
          zombies: state.coopZombies.map(z => ({ id: z.id, x: z.x, z: z.z, goc: z.goc, hp: z.hp, hpMax: z.hpMax, isBoss: z.isBoss, alive: z.alive }))
        };
      }
      sendToPeer(senderId, ackPayload);
      const connLabel = initConnType === "relay" ? "🟡 Relay" : (initConnType === "lan" ? "🟢 P2P LAN" : "🟢 Trực tiếp P2P");
      if (allowInCoop) {
        safeToast(`🟢 ${prof.name} đã khôi phục kết nối vào phiên Hợp Cảnh!`);
        broadcastToAll({ type: "lobby_sync", ...getLobbySyncPayload() });
        updateIngameHud();
      } else {
        pushLobbyChat("Hệ thống", isRejoin
          ? `🔄 ${prof.name} (${connLabel}) đã khôi phục kết nối thành công!`
          : `👋 ${prof.name} (${connLabel} • ${(prof.platform && prof.platform.short) || "PC"}) đã vào Slot ${slotIdx + 1}!`);
        broadcastToAll(getLobbySyncPayload());
        renderLobbyModal();
        announceRoomToDiscovery();
      }
      safeSfx("ting");
      return;
    }

    // Update lastSeen
    const entry = state.clientConns.get(senderId);
    if (entry) entry.lastSeen = Date.now();

    if (msg.type === "keepalive") return;

    if (msg.type === "pong") {
      if (entry && typeof msg.echoSentAt === "number") {
        const rtt = Math.max(1, Math.min(999, Math.round(performance.now() - msg.echoSentAt)));
        entry.pingMs = rtt;
        const sl = state.slots.find(x => x && x.id === senderId);
        if (sl) {
          sl.pingMs = rtt;
          sl.connType = entry.connType || (entry.via === "bc" ? "lan" : "direct");
        }
        refreshLivePingBadges();
      }
      return;
    }

    if (msg.type === "leave") {
      handleMemberDisconnect(senderId);
      return;
    }

    if (msg.type === "chat") {
      const slot = state.slots.find(s => s && s.id === senderId);
      const sName = slot ? slot.name : "Người chơi";
      const text = String(msg.text || "").slice(0, 48);
      if (!text) return;
      broadcastToAll({ type: "chat_broadcast", senderId, name: sName, text });
      onReceiveChatMessage(senderId, sName, text);
      return;
    }

    if (msg.type === "pos" && state.phase === "coop") {
      applyRemotePos(senderId, msg);
      broadcastToAll({ ...msg, type: "pos_broadcast", senderId }, senderId);
      return;
    }

    if (msg.type === "boss_hit" && state.phase === "coop") {
      hostProcessBossHit(senderId, msg);
      return;
    }

    if (msg.type === "zombie_hit" && state.phase === "coop") {
      hostProcessZombieHit(senderId, msg);
      return;
    }

    if (msg.type === "pvp_action" && state.phase === "pvp") {
      hostProcessPvpAction(senderId, msg.action);
      return;
    }

    // V140: Chuyển tiếp gói tin P2P trực tiếp (PvP 3v3 / Trade) & Đồng bộ Đua Xe Cầu Biển
    if (msg.type === "p2p_direct_relay" && msg.targetId && msg.inner) {
      const inner = { ...msg.inner, fromId: senderId };
      if (msg.targetId === myId) {
        handleDirectP2PPacketV140(senderId, inner);
      } else {
        sendToPeer(msg.targetId, { type: "p2p_direct_deliver", fromId: senderId, inner });
      }
      return;
    }
    if (msg.type === "bridge_race_start") {
      broadcastToAll({ type: "bridge_race_start", mapId: msg.mapId, dir: msg.dir, starterName: msg.starterName }, senderId);
      onReceiveBridgeRaceStartV140(msg);
      return;
    }
    if (msg.type === "bridge_race_finish") {
      broadcastToAll({ type: "bridge_race_finish", name: msg.name, elapsedMs: msg.elapsedMs }, senderId);
      onReceiveBridgeRaceFinishV140(msg);
      return;
    }
  }

  function handleMemberDisconnect(peerId) {
    if (!state.isHost) return;
    const idx = state.slots.findIndex(s => s && s.id === peerId);
    const removed = idx >= 0 ? state.slots[idx] : null;
    const entry = state.clientConns.get(peerId);
    if (entry) {
      try { if (entry.conn) entry.conn.close(); } catch (_) {}
      state.clientConns.delete(peerId);
    }

    if (state.phase === "lobby") {
      if (idx >= 0) state.slots[idx] = null;
      if (removed) pushLobbyChat("Hệ thống", `📡 ${removed.name} đã rời phòng.`);
      broadcastToAll(getLobbySyncPayload());
      renderLobbyModal();
      announceRoomToDiscovery();
    } else if (state.phase === "coop") {
      if (idx >= 0) state.slots[idx] = null;
      removeRemoteEntity(peerId);
      const notice = removed ? `📡 ${removed.name} đã rời phiên chơi chung.` : "📡 Một thành viên đã ngắt kết nối.";
      safeToast(notice);
      broadcastToAll({ type: "member_left", peerId, name: removed ? removed.name : "Thành viên", slots: state.slots });
      updateIngameHud();
    } else if (state.phase === "pvp") {
      // Nếu đang PvP: chuyển slot đó thành AI hoặc đánh dấu rút lui để KHÔNG treo lượt!
      if (state.pvp && state.pvp.combatants) {
        const c = state.pvp.combatants.find(x => x.id === peerId);
        if (c) {
          c.disconnected = true;
          c.isAI = true;
          c.name = c.name + " (AI)";
          if (!c.ready && c.alive) {
            c.action = pickSmartPvpAiAction(c);
            c.ready = true;
          }
          broadcastToAll({ type: "pvp_sync", pvp: serializePvpState(), toast: `📡 ${removed ? removed.name : "Người chơi"} mất kết nối — AI tạm tiếp quản để trận không bị gián đoạn!` });
          renderPvpModal();
          checkPvpTurnReady();
        }
      }
      if (idx >= 0) state.slots[idx] = null;
    }
  }

  function handleClientReceive(msg) {
    if (state.isHost || !msg) return;
    state.lastHostPing = Date.now();

    if (msg.type === "ping") {
      sendToHost({ type: "pong", pingSeq: msg.pingSeq, echoSentAt: msg.sentAt, ts: Date.now() });
      if (msg.pings && typeof msg.pings === "object") {
        state.slots.forEach(s => {
          if (s && msg.pings[s.id]) {
            s.pingMs = msg.pings[s.id].pingMs;
            s.connType = msg.pings[s.id].connType;
            if (s.id === myId) {
              state.myPingMs = s.pingMs;
              state.myConnType = s.connType;
            }
          }
        });
        refreshLivePingBadges();
      }
      return;
    }
    if (msg.type === "join_rejected") {
      const reason = msg.reason || "Không thể vào phòng!";
      if (state.reconnecting || state.phase !== "idle") {
        leaveRoom("❌ " + reason);
        return;
      }
      closeNetworkTransport(false);
      state.roomCode = "";
      const statusEl = document.getElementById("lan-join-status");
      if (statusEl) { statusEl.textContent = "❌ " + reason; statusEl.classList.remove("an"); }
      safeSfx("bat_that_bai");
      return;
    }
    if (msg.type === "join_ack") {
      state.reconnecting = false;
      state.reconnectAttempts = 0;
      if (state.reconnectTimer) { clearTimeout(state.reconnectTimer); state.reconnectTimer = null; }
      if (state.reconnectTimeoutTimer) { clearTimeout(state.reconnectTimeoutTimer); state.reconnectTimeoutTimer = null; }
      if (msg.rejoined) {
        if (msg.lobby) applyLobbySync(msg.lobby);
        if (msg.phase === "coop" && msg.coopSnapshot) {
          if (Array.isArray(msg.coopSnapshot.slots)) state.slots = msg.coopSnapshot.slots;
          if (state.phase === "coop") {
            if (msg.coopSnapshot.boss) applyBossSyncFromHost(msg.coopSnapshot.boss, null);
            if (Array.isArray(msg.coopSnapshot.zombies)) syncCoopZombiesFromHost(msg.coopSnapshot.zombies);
            updateIngameHud();
          } else {
            enterCoopSession(msg.coopSnapshot.boss, msg.coopSnapshot.zombies || []);
          }
        } else if (state.phase === "lobby") {
          renderLobbyModal();
        }
        safeToast(`🟢 Đã khôi phục kết nối phòng ${state.roomCode} thành công!`);
        safeSfx("ting");
        return;
      }
      state.phase = "lobby";
      if (msg.lobby) applyLobbySync(msg.lobby);
      openLobbyModal();
      safeSfx("ting");
      return;
    }
    if (msg.type === "kicked") {
      leaveRoom("🚫 Bạn đã bị Chủ phòng mời ra khỏi phòng.");
      return;
    }
    if (msg.type === "room_closed") {
      leaveRoom(msg.reason || "📡 Chủ phòng đã đóng phòng LAN.");
      return;
    }
    if (msg.type === "lobby_sync") {
      applyLobbySync(msg);
      return;
    }
    if (msg.type === "chat_broadcast") {
      onReceiveChatMessage(msg.senderId, msg.name, msg.text);
      return;
    }
    if (msg.type === "session_start") {
      state.mode = msg.mode;
      state.pvpFormat = msg.pvpFormat || "2v2";
      state.mapId = msg.mapId || "dong_co";
      state.slots = msg.slots || state.slots;
      if (msg.mode === "coop") {
        enterCoopSession(msg.boss, msg.zombies || []);
      } else {
        enterPvpSession(msg.pvp);
      }
      return;
    }
    if (msg.type === "pos_broadcast" && state.phase === "coop") {
      applyRemotePos(msg.senderId, msg);
      return;
    }
    if (msg.type === "custom_v230") {
      if (state.isHost && msg.peerId && msg.peerId !== myId && typeof broadcastToAll === "function") {
        broadcastToAll(msg, msg.peerId);
      }
      if (msg.event === "fireworks_v220" && msg.payload && window.MIRROR_FIREWORKS_V220 && window.MIRROR_FIREWORKS_V220.spawnFirework3D) {
        window.MIRROR_FIREWORKS_V220.spawnFirework3D(msg.payload.color, msg.payload.shape, msg.payload.x, msg.payload.y, msg.payload.z, true);
      } else if (msg.event === "coop_invite_v240" && msg.payload && window.CROSS_DEVICE_COOP_V240) {
        if (!msg.payload.targetId || msg.payload.targetId === myId) {
          window.CROSS_DEVICE_COOP_V240.handleIncomingInvite(msg.payload);
        }
      } else if (msg.event === "style_v230_update" && msg.peerId && msg.payload) {
        const ent = state.remoteEntities.get(msg.peerId);
        if (ent && ent.member) {
          if (!ent.member.nhanVat) ent.member.nhanVat = {};
          ent.member.nhanVat.styleV230 = msg.payload.styleV230 || null;
          if (msg.payload.mauAo) ent.member.nhanVat.mauAo = msg.payload.mauAo;
          if (ent.charGroup && window.STYLE_BUDDY_RADIO_V230) {
            window.STYLE_BUDDY_RADIO_V230.applyStyleToCharMesh(ent.charGroup, ent.member.nhanVat);
          }
        }
      }
      return;
    }
    if (msg.type === "member_left" && state.phase === "coop") {
      if (Array.isArray(msg.slots)) state.slots = msg.slots;
      removeRemoteEntity(msg.peerId);
      safeToast(`📡 ${msg.name || "Thành viên"} đã rời phòng LAN.`);
      updateIngameHud();
      return;
    }
    if (msg.type === "boss_sync" && state.phase === "coop") {
      applyBossSyncFromHost(msg.boss, msg.logLine);
      return;
    }
    if (msg.type === "raid_victory" && state.phase === "coop") {
      onRaidVictory(msg);
      return;
    }
    if (msg.type === "zombies_sync" && state.phase === "coop") {
      syncCoopZombiesFromHost(msg.list || []);
      return;
    }
    if (msg.type === "zombie_reward" && state.phase === "coop") {
      grantLocalReward(msg.gold, msg.exp, msg.label || "🧟 Hạ Zombie Hợp Cảnh!");
      return;
    }
    if (msg.type === "pvp_sync" && state.phase === "pvp") {
      state.pvp = msg.pvp;
      if (msg.toast) safeToast(msg.toast);
      renderPvpModal();
      return;
    }
    if (msg.type === "pvp_turn_result" && state.phase === "pvp") {
      animatePvpTurnResult(msg.events || [], msg.pvp, msg.winnerInfo);
      return;
    }
    if (msg.type === "p2p_direct_deliver" && msg.inner) {
      handleDirectP2PPacketV140(msg.fromId || msg.inner.fromId, msg.inner);
      return;
    }
    if (msg.type === "bridge_race_start") {
      onReceiveBridgeRaceStartV140(msg);
      return;
    }
    if (msg.type === "bridge_race_finish") {
      onReceiveBridgeRaceFinishV140(msg);
      return;
    }
  }

  function applyLobbySync(data) {
    state.mode = data.mode || "coop";
    state.pvpFormat = data.pvpFormat || "2v2";
    state.mapId = data.mapId || "dong_co";
    if (Array.isArray(data.slots)) state.slots = data.slots;
    if (Array.isArray(data.chat)) state.lobbyChat = data.chat;
    if (state.phase === "lobby") renderLobbyModal();
  }

  // ==================== ĐỒNG BỘ CO-OP BOSS & KHÁM PHÁ 3D ====================
  async function startSessionAsHost() {
    if (!state.isHost || state.phase !== "lobby") return;
    const occupied = state.slots.filter(Boolean);
    if (occupied.length < 2) {
      safeSfx("bat_that_bai");
      safeToast("⚠️ Cần ít nhất 2 thành viên! Hãy mời thêm bạn hoặc bấm '➕ Thêm Máy (AI)'.");
      return;
    }
    if (state.discoveryInterval) { clearInterval(state.discoveryInterval); state.discoveryInterval = null; }
    if (state.discoveryBC && state.roomCode) {
      try { state.discoveryBC.postMessage({ type: "room_closed", code: state.roomCode }); } catch (_) {}
    }

    if (state.mode === "coop") {
      await enterCoopSession(null, []);
      hostInitRaidBoss(1);
      hostSpawnNightZombiesIfNeeded();
      broadcastToAll({
        type: "session_start",
        mode: "coop",
        mapId: state.mapId,
        slots: state.slots,
        boss: stripBossMesh(state.raidBoss),
        zombies: state.coopZombies.map(z => ({ id: z.id, x: z.x, z: z.z, goc: z.goc, hp: z.hp, hpMax: z.hpMax, isBoss: z.isBoss, alive: z.alive }))
      });
    } else {
      const pvpData = hostCreatePvpMatch();
      broadcastToAll({
        type: "session_start",
        mode: "pvp",
        pvpFormat: state.pvpFormat,
        mapId: state.mapId,
        slots: state.slots,
        pvp: pvpData
      });
      enterPvpSession(pvpData);
    }
  }

  async function enterCoopSession(initialBoss, initialZombies) {
    stopLobbyPreview();
    hideAllLanModals();
    state.phase = "coop";
    state.raidLogs = ["🤝 Cả đội đã xuất phát từ Quầy Chơi Chung LAN!"];

    const myIdx = Math.max(0, state.slots.findIndex(s => s && s.id === myId));
    const spawnPos = {
      x: LAN_RETURN_POS.x + (myIdx - 1) * 1.15,
      z: LAN_RETURN_POS.z + (myIdx % 2) * 0.9,
      goc: Math.PI
    };

    if (typeof TRANG_THAI !== "undefined") {
      // Lưu lại map & vị trí cá nhân trước khi vào Co-op để tiến độ map của Host KHÔNG ghi đè file save máy Khách
      state.preSessionMapId = TRANG_THAI.banDoHienTai || "dong_co";
      state.preSessionPos = TRANG_THAI.viTri3D ? { ...TRANG_THAI.viTri3D } : { ...LAN_RETURN_POS };
      if (TRANG_THAI.banDoHienTai !== state.mapId && typeof chuyenSangBanDo3D === "function") {
        await chuyenSangBanDo3D(state.mapId, spawnPos, { tamThoiCoop: true });
      } else {
        TRANG_THAI.viTri3D.x = spawnPos.x;
        TRANG_THAI.viTri3D.z = spawnPos.z;
        TRANG_THAI.viTri3D.goc = spawnPos.goc;
      }
    }

    clearAllLanWorldMeshes();
    state.slots.forEach((m, idx) => {
      if (m && m.id !== myId) spawnOrUpdateRemoteEntity(m, idx);
    });
    if (initialBoss) spawnRaidBoss3D(initialBoss);
    if (Array.isArray(initialZombies) && initialZombies.length) syncCoopZombiesFromHost(initialZombies);

    const hud = document.getElementById("lan-ingame-hud");
    if (hud) hud.classList.remove("an");
    updateIngameHud();

    if (state.isHost) {
      if (state.aiRaidInterval) clearInterval(state.aiRaidInterval);
      state.aiRaidInterval = setInterval(function () {
        if (!state.isHost || state.phase !== "coop" || !state.raidBoss || !state.raidBoss.alive) return;
        const bossModalOpen = !document.getElementById("modal-lan-boss")?.classList.contains("an");
        const nearBoss = (typeof TRANG_THAI !== "undefined" && TRANG_THAI.viTri3D)
          ? Math.hypot(TRANG_THAI.viTri3D.x - state.raidBoss.x, TRANG_THAI.viTri3D.z - state.raidBoss.z) < 22
          : false;
        if (!bossModalOpen && !nearBoss) return;
        state.slots.forEach(s => {
          if (s && s.isAI && state.raidBoss && state.raidBoss.alive && Math.random() < 0.65) {
            const aiLead = s.lead || { ten: "Pokémon", cap: 10, tanCong: 18 };
            const dmg = Math.max(18, Math.round((aiLead.tanCong || 18) * 1.45 + (aiLead.cap || 10) * 1.6));
            hostProcessBossHit(s.id, {
              dmg, moveName: "Hợp Kích AI", monName: aiLead.ten,
              effective: 1, crit: Math.random() < 0.15, attackerName: s.name
            });
          }
        });
      }, 3200);
    }

    if (typeof batVongLap3D === "function") batVongLap3D();
    safeSfx("len_cap");
    safeToast(`🌐 Bắt đầu Co-op phòng ${state.roomCode}! Hãy hợp lực tiêu diệt Trùm Boss Hợp Cảnh!`);
  }

  function applyRemotePos(senderId, msg) {
    let ent = state.remoteEntities.get(senderId);
    if (!ent) {
      const idx = state.slots.findIndex(s => s && s.id === senderId);
      if (idx >= 0) ent = spawnOrUpdateRemoteEntity(state.slots[idx], idx);
    }
    if (!ent) return;
    if (typeof msg.x === "number") ent.tx = msg.x;
    if (typeof msg.z === "number") ent.tz = msg.z;
    if (typeof msg.y === "number") ent.ty = msg.y;
    if (typeof msg.goc === "number") ent.tgoc = msg.goc;
    ent.vx = (typeof msg.vx === "number") ? msg.vx : 0;
    ent.vz = (typeof msg.vz === "number") ? msg.vz : 0;
    ent.lastNetTs = performance.now();
    ent.walking = Boolean(msg.walking);
    ent.running = Boolean(msg.running);
    ent.carDriving = Boolean(msg.carDriving && msg.carId);
    const nextCarId = ent.carDriving ? String(msg.carId) : "";
    if (ent.charGroup && nextCarId !== (ent.carId || "")) {
      ent.carId = nextCarId;
      if (ent.remoteCarMesh) {
        try { ent.charGroup.remove(ent.remoteCarMesh); } catch (_) {}
        disposeObject3D(ent.remoteCarMesh);
        ent.remoteCarMesh = null;
      }
      if (ent.carDriving && nextCarId && typeof taoMoHinhXe3D === "function") {
        const cm = taoMoHinhXe3D(nextCarId, { laTrungBay: true });
        if (cm) {
          ent.charGroup.add(cm);
          ent.remoteCarMesh = cm;
        }
      }
    }
    if (ent.remoteCarMesh) ent.remoteCarMesh.visible = ent.carDriving;
    if (typeof msg.carNeon === "string") ent.carNeon = msg.carNeon;
    if (typeof msg.title === "string") ent.title = msg.title;
    if (msg.leadId && msg.leadId !== ent.leadId && state.lanWorldGroup) {
      ent.leadId = msg.leadId;
      if (ent.followerGroup) disposeObject3D(ent.followerGroup);
      ent.followerGroup = createSafeFollowerMesh(msg.leadId, false, false);
      ent.followerGroup.position.set(ent.fx, ent.ty || 0, ent.fz);
      state.lanWorldGroup.add(ent.followerGroup);
    }
  }

  function applyBossSyncFromHost(bossData, logLine) {
    if (!bossData) return;
    if (logLine) {
      state.raidLogs.push(logLine);
      if (state.raidLogs.length > 24) state.raidLogs.shift();
    }
    if (!state.raidBoss || state.raidBoss.id !== bossData.id) {
      spawnRaidBoss3D(bossData);
    } else {
      state.raidBoss.hp = bossData.hp;
      state.raidBoss.hpMax = bossData.hpMax;
      state.raidBoss.alive = bossData.alive;
      state.raidBoss.contributions = bossData.contributions || state.raidBoss.contributions;
      if (state.raidBoss.hpSprite) {
        updateHpBarSprite(state.raidBoss.hpSprite, `👹 ${state.raidBoss.name} (Đợt ${state.raidBoss.wave})`, state.raidBoss.hp, state.raidBoss.hpMax, "#ef4444");
      }
      if (state.raidBoss.mesh) {
        state.raidBoss.mesh.visible = Boolean(bossData.alive);
        if (typeof banHat3D === "function" && bossData.alive) {
          banHat3D("sao", state.raidBoss.x, 2.2, state.raidBoss.z, 10);
        }
      }
    }
    updateIngameHud();
    if (!document.getElementById("modal-lan-boss")?.classList.contains("an")) {
      renderRaidBossModal();
    }
  }

  function hostProcessBossHit(attackerId, hitMsg) {
    if (!state.isHost || !state.raidBoss || !state.raidBoss.alive) return;
    const dmg = Math.max(1, Math.min(9999, Math.round(Number(hitMsg.dmg) || 10)));
    const attackerSlot = state.slots.find(s => s && s.id === attackerId);
    const aName = attackerSlot ? attackerSlot.name : (hitMsg.attackerName || "Đồng đội");
    state.raidBoss.hp = Math.max(0, state.raidBoss.hp - dmg);
    state.raidBoss.contributions[attackerId] = (state.raidBoss.contributions[attackerId] || 0) + dmg;

    const effTag = hitMsg.effective > 1 ? " 💥Khắc hệ!" : (hitMsg.crit ? " ⚡Chí mạng!" : "");
    const logLine = `⚔️ ${aName} (${hitMsg.monName || "Pokémon"}) tung ${hitMsg.moveName || "Đòn đánh"} gây ${dmg} ST!${effTag}`;
    state.raidLogs.push(logLine);
    if (state.raidLogs.length > 24) state.raidLogs.shift();

    if (state.raidBoss.hpSprite) {
      updateHpBarSprite(state.raidBoss.hpSprite, `👹 ${state.raidBoss.name} (Đợt ${state.raidBoss.wave})`, state.raidBoss.hp, state.raidBoss.hpMax, "#ef4444");
    }
    if (typeof banHat3D === "function") {
      banHat3D("lua", state.raidBoss.x, 2.2, state.raidBoss.z, 14);
    }

    if (state.raidBoss.hp <= 0) {
      state.raidBoss.alive = false;
      if (state.raidBoss.mesh) state.raidBoss.mesh.visible = false;
      const activeCount = Math.max(1, state.slots.filter(Boolean).length);
      const totalGold = (280 + state.raidBoss.cap * 18) * state.raidBoss.wave;
      const totalExp = (95 + state.raidBoss.cap * 14) * state.raidBoss.wave;
      const goldEach = Math.max(120, Math.round(totalGold / activeCount) + 60);
      const expEach = Math.max(60, Math.round(totalExp / activeCount) + 35);
      const victoryPayload = {
        type: "raid_victory",
        bossName: state.raidBoss.name,
        wave: state.raidBoss.wave,
        goldEach: goldEach,
        expEach: expEach,
        contributions: state.raidBoss.contributions,
        killerName: aName
      };
      broadcastToAll({ type: "boss_sync", boss: stripBossMesh(state.raidBoss), logLine });
      broadcastToAll(victoryPayload);
      onRaidVictory(victoryPayload);
    } else {
      broadcastToAll({ type: "boss_sync", boss: stripBossMesh(state.raidBoss), logLine });
      updateIngameHud();
      if (!document.getElementById("modal-lan-boss")?.classList.contains("an")) {
        renderRaidBossModal();
      }
    }
  }

  function hostProcessZombieHit(attackerId, hitMsg) {
    if (!state.isHost || state.phase !== "coop") return;
    const z = state.coopZombies.find(item => item.id === hitMsg.zombieId && item.alive);
    if (!z) return;
    const dmg = Math.max(1, Math.round(Number(hitMsg.dmg) || 25));
    z.hp = Math.max(0, z.hp - dmg);
    if (z.hp <= 0) {
      z.alive = false;
      if (z.mesh) disposeObject3D(z.mesh);
      const gold = z.isBoss ? 220 : 95;
      const exp = z.isBoss ? 120 : 55;
      const lbl = z.isBoss ? "🧟 Cả đội hạ Chúa Tể Zombie Đêm!" : "🧟 Cả đội hạ Zombie Ban Đêm!";
      broadcastToAll({ type: "zombie_reward", gold, exp, label: lbl });
      grantLocalReward(gold, exp, lbl);
    } else if (z.hpSprite) {
      updateHpBarSprite(z.hpSprite, z.isBoss ? "🧟 Chúa Tể Zombie LAN" : "🧟 Zombie Đêm LAN", z.hp, z.hpMax, "#22c55e");
    }
    state.coopZombies = state.coopZombies.filter(item => item.alive);
    broadcastToAll({
      type: "zombies_sync",
      list: state.coopZombies.map(item => ({ id: item.id, x: item.x, z: item.z, goc: item.goc, hp: item.hp, hpMax: item.hpMax, isBoss: item.isBoss, alive: item.alive }))
    });
  }

  function grantLocalReward(gold, exp, bannerText) {
    if (typeof TRANG_THAI === "undefined") return;
    const gAdd = Math.max(0, Math.round(Number(gold) || 0));
    const eAdd = Math.max(0, Math.round(Number(exp) || 0));
    TRANG_THAI.vang = (TRANG_THAI.vang || 0) + gAdd;

    let lvUpMsg = "";
    const lead = (typeof layQuaiDangDau === "function") ? layQuaiDangDau() : (TRANG_THAI.doiHinh && TRANG_THAI.doiHinh[0]);
    if (lead && eAdd > 0) {
      lead.kinhNghiem = (lead.kinhNghiem || 0) + eAdd;
      let leveled = false;
      const capMax = (typeof CAP_TOI_DA !== "undefined") ? CAP_TOI_DA : 100;
      while (lead.cap < capMax && typeof tinhExpCanLenCap === "function" && lead.kinhNghiem >= tinhExpCanLenCap(lead.cap)) {
        lead.kinhNghiem -= tinhExpCanLenCap(lead.cap);
        lead.cap += 1;
        leveled = true;
        if (typeof capNhatChiSoTheoCap === "function") capNhatChiSoTheoCap(lead);
      }
      if (leveled) lvUpMsg = ` • ⭐ ${lead.ten} lên Lv.${lead.cap}!`;
    }

    if (typeof capNhatThanhTrangThaiBanDo === "function") capNhatThanhTrangThaiBanDo();
    safeSfx("len_cap");
    safeSave("lan_coop_reward");
    safeToast(`${bannerText} +${gAdd}🪙 Vàng • +${eAdd} EXP${lvUpMsg}`);
  }

  function onRaidVictory(info) {
    state.raidLogs.push(`🏆 ${info.bossName} (Đợt ${info.wave}) đã bị tiêu diệt bởi ${info.killerName}! Chia thưởng +${info.goldEach}🪙 & +${info.expEach} EXP!`);
    grantLocalReward(info.goldEach, info.expEach, `🏆 Hạ ${info.bossName}!`);
    updateIngameHud();
    if (!document.getElementById("modal-lan-boss")?.classList.contains("an")) {
      renderRaidBossModal();
    }
  }

  function localStrikeRaidBoss(moveId) {
    if (state.phase !== "coop" || !state.raidBoss || !state.raidBoss.alive) return;
    if (performance.now() < state.localAttackReadyAt) return;
    const lead = (typeof layQuaiDangDau === "function") ? layQuaiDangDau() : null;
    if (!lead || lead.hpHienTai <= 0) {
      safeToast("⚠️ Pokémon dẫn đầu đã kiệt sức! Hãy hồi máu tại Trạm Hồi Sức.");
      return;
    }
    const chieu = (typeof DU_LIEU_CHIEU !== "undefined" && DU_LIEU_CHIEU[moveId]) ? DU_LIEU_CHIEU[moveId] : { ten: "Tấn công", he: lead.he || "thuong", sucManh: 50 };
    const bossFakeMon = {
      id: state.raidBoss.speciesId,
      he: state.raidBoss.he || "lua",
      cap: state.raidBoss.cap,
      hpToiDa: Math.max(120, Math.round(state.raidBoss.hpMax * 0.35)),
      hpHienTai: state.raidBoss.hp,
      phongThu: state.raidBoss.phongThu || 18
    };
    const kq = (typeof tinhSatThuong === "function")
      ? tinhSatThuong(lead, bossFakeMon, chieu, { boQuaHeSoDoKho: true })
      : { satThuong: 45, heSoKhacHe: 1, laChiMang: false };
    const dmg = Math.max(12, Math.round(kq.satThuong || 35));

    state.localAttackReadyAt = performance.now() + 1150;
    setTimeout(() => {
      if (!document.getElementById("modal-lan-boss")?.classList.contains("an")) renderRaidBossModal();
    }, 1180);
    safeSfx("danh_thuong");

    const payload = {
      type: "boss_hit",
      dmg: dmg,
      moveName: chieu.ten || "Tấn công",
      monName: lead.ten,
      effective: kq.heSoKhacHe || 1,
      crit: Boolean(kq.laChiMang),
      attackerName: (TRANG_THAI && TRANG_THAI.nhanVat && TRANG_THAI.nhanVat.ten) || "HLV"
    };

    if (state.isHost) hostProcessBossHit(myId, payload);
    else sendToHost(payload);

    // Boss phản đòn nhẹ lên Pokémon dẫn đầu (không bao giờ làm hỏng save nếu giữ tối thiểu 1 HP hoặc cho đổi quái)
    const counterDmg = Math.max(3, Math.round((lead.hpToiDa || 60) * 0.08));
    lead.hpHienTai = Math.max(1, lead.hpHienTai - counterDmg);
    if (typeof capNhatThanhTrangThaiBanDo === "function") capNhatThanhTrangThaiBanDo();
    renderRaidBossModal();
  }

  function localStrikeCoopZombie(zObj) {
    if (state.phase !== "coop" || !zObj || !zObj.alive) return;
    const lead = (typeof layQuaiDangDau === "function") ? layQuaiDangDau() : null;
    const dmg = lead ? Math.max(35, Math.round((lead.tanCong || 20) * 2.4 + (lead.cap || 5) * 3)) : 40;
    safeSfx("danh_thuong");
    if (typeof banHat3D === "function") banHat3D("lua", zObj.x, 1.3, zObj.z, 14);
    const payload = { type: "zombie_hit", zombieId: zObj.id, dmg: dmg };
    if (state.isHost) hostProcessZombieHit(myId, payload);
    else sendToHost(payload);
    safeToast(`⚔️ ${lead ? lead.ten : "Pokémon"} đánh Zombie gây ${dmg} ST!`);
  }

  // ==================== ĐẤU ĐỘI PVP 2v2 / HỖN CHIẾN ====================
  function cloneTeamForPvp(team) {
    return (team || []).slice(0, 6).map(q => {
      const c = serializeMon(q);
      if (c) c.hpHienTai = c.hpToiDa; // PvP công bằng: hồi đầy máu bản sao thi đấu (không làm hao HP file save!)
      return c;
    }).filter(Boolean);
  }

  function hostCreatePvpMatch() {
    const activeSlots = state.slots.map((s, i) => s ? { s, i } : null).filter(Boolean);
    const combatants = activeSlots.map(({ s, i }) => {
      const teamCopy = cloneTeamForPvp(s.team);
      return {
        id: s.id,
        slotIdx: i,
        name: s.name,
        isAI: Boolean(s.isAI),
        platformShort: (s.platform && s.platform.short) || "LAN",
        teamSide: state.pvpFormat === "2v2" ? (s.teamSide || (i % 2 === 0 ? "red" : "blue")) : ("p" + i),
        team: teamCopy,
        activeIdx: 0,
        alive: teamCopy.length > 0,
        ready: false,
        action: null,
        disconnected: false
      };
    });
    // Đảm bảo chế độ 2v2 có ít nhất 1 Đỏ và 1 Xanh
    if (state.pvpFormat === "2v2") {
      const hasRed = combatants.some(c => c.teamSide === "red");
      const hasBlue = combatants.some(c => c.teamSide === "blue");
      if (!hasRed && combatants[0]) combatants[0].teamSide = "red";
      if (!hasBlue && combatants[combatants.length - 1]) combatants[combatants.length - 1].teamSide = "blue";
    }

    const pvp = {
      format: state.pvpFormat,
      turn: 1,
      resolving: false,
      finished: false,
      winnerText: "",
      deadlineTs: Date.now() + 20000,
      logs: [`⚔️ Trận ${state.pvpFormat === "2v2" ? "Đấu Đội 2v2 (Đỏ vs Xanh)" : "Hỗn Chiến Vòng Tròn"} bắt đầu! Chọn mục tiêu & chiêu thức!`],
      combatants: combatants
    };
    state.pvp = pvp;
    hostAutoSubmitAiPvpActions();
    return serializePvpState();
  }

  function serializePvpState() {
    if (!state.pvp) return null;
    return {
      format: state.pvp.format,
      turn: state.pvp.turn,
      resolving: state.pvp.resolving,
      finished: state.pvp.finished,
      winnerText: state.pvp.winnerText,
      deadlineTs: state.pvp.deadlineTs,
      logs: state.pvp.logs.slice(-18),
      combatants: state.pvp.combatants.map(c => ({
        id: c.id, slotIdx: c.slotIdx, name: c.name, isAI: c.isAI,
        platformShort: c.platformShort, teamSide: c.teamSide,
        team: c.team, activeIdx: c.activeIdx, alive: c.alive,
        ready: c.ready, disconnected: c.disconnected
      }))
    };
  }

  function isEnemyCombatant(me, other) {
    if (!me || !other || me.id === other.id) return false;
    if (state.pvp && state.pvp.format === "2v2") return me.teamSide !== other.teamSide;
    return true;
  }

  function pickSmartPvpAiAction(c) {
    const myMon = c.team[c.activeIdx];
    const enemies = state.pvp.combatants.filter(o => o.alive && isEnemyCombatant(c, o));
    if (!myMon || enemies.length === 0) return { kind: "move", moveId: "huc", targetId: null };
    const target = enemies[Math.floor(Math.random() * enemies.length)];
    const targetMon = target.team[target.activeIdx];
    let moveId = (myMon.chieu && myMon.chieu[0]) || "huc";
    if (typeof chonChieuAutoThongMinh === "function" && targetMon) {
      try { moveId = chonChieuAutoThongMinh(myMon, targetMon) || moveId; } catch (_) {}
    }
    return { kind: "move", moveId, targetId: target.id };
  }

  function hostAutoSubmitAiPvpActions() {
    if (!state.isHost || !state.pvp || state.pvp.finished) return;
    state.pvp.combatants.forEach(c => {
      if (c.alive && c.isAI && !c.ready) {
        c.action = pickSmartPvpAiAction(c);
        c.ready = true;
      }
    });
  }

  function hostProcessPvpAction(senderId, action) {
    if (!state.isHost || !state.pvp || state.pvp.finished || state.pvp.resolving) return;
    const c = state.pvp.combatants.find(x => x.id === senderId);
    if (!c || !c.alive || c.ready) return;
    c.action = action;
    c.ready = true;
    broadcastToAll({ type: "pvp_sync", pvp: serializePvpState() });
    renderPvpModal();
    checkPvpTurnReady();
  }

  function checkPvpTurnReady() {
    if (!state.isHost || !state.pvp || state.pvp.finished || state.pvp.resolving) return;
    const aliveList = state.pvp.combatants.filter(c => c.alive);
    if (aliveList.every(c => c.ready)) {
      hostResolvePvpTurn();
    }
  }

  function hostResolvePvpTurn() {
    if (!state.isHost || !state.pvp || state.pvp.resolving || state.pvp.finished) return;
    state.pvp.resolving = true;
    const events = [];

    // 1) Xử lý đổi Pokémon trước
    state.pvp.combatants.forEach(c => {
      if (c.alive && c.action && c.action.kind === "switch") {
        const newIdx = Number(c.action.switchIdx);
        if (c.team[newIdx] && c.team[newIdx].hpHienTai > 0 && newIdx !== c.activeIdx) {
          c.activeIdx = newIdx;
          const line = `🔄 ${c.name} đổi sang ${c.team[newIdx].ten} (Lv.${c.team[newIdx].cap})!`;
          events.push({ text: line, sfx: "bam_nut" });
          state.pvp.logs.push(line);
        }
      }
    });

    // 2) Sắp xếp thứ tự tấn công theo Tốc độ
    const attackers = state.pvp.combatants
      .filter(c => c.alive && c.action && c.action.kind === "move")
      .map(c => {
        const mon = c.team[c.activeIdx];
        const spd = (mon && typeof tocDoThucTe === "function") ? tocDoThucTe(mon) : ((mon && mon.tocDo) || 10);
        return { c, spd: spd + Math.random() * 0.5 };
      })
      .sort((a, b) => b.spd - a.spd);

    for (const item of attackers) {
      const atk = item.c;
      if (!atk.alive) continue;
      const atkMon = atk.team[atk.activeIdx];
      if (!atkMon || atkMon.hpHienTai <= 0) continue;

      let target = state.pvp.combatants.find(x => x.id === atk.action.targetId && x.alive && isEnemyCombatant(atk, x));
      if (!target) {
        const pool = state.pvp.combatants.filter(x => x.alive && isEnemyCombatant(atk, x));
        if (pool.length === 0) break;
        target = pool[Math.floor(Math.random() * pool.length)];
      }
      const defMon = target.team[target.activeIdx];
      if (!defMon || defMon.hpHienTai <= 0) continue;

      const moveId = atk.action.moveId || (atkMon.chieu && atkMon.chieu[0]) || "huc";
      const chieu = (typeof DU_LIEU_CHIEU !== "undefined" && DU_LIEU_CHIEU[moveId]) ? DU_LIEU_CHIEU[moveId] : { ten: "Tấn công", he: atkMon.he || "thuong", sucManh: 45 };

      if ((chieu.sucManh || 0) <= 0) {
        // Chiêu hỗ trợ / hồi máu
        const heal = Math.round(atkMon.hpToiDa * 0.35);
        atkMon.hpHienTai = Math.min(atkMon.hpToiDa, atkMon.hpHienTai + heal);
        const line = `💚 ${atk.name} (${atkMon.ten}) dùng ${chieu.ten} hồi +${heal} HP!`;
        events.push({ text: line, sfx: "hoi_mau" });
        state.pvp.logs.push(line);
      } else {
        const kq = (typeof tinhSatThuong === "function")
          ? tinhSatThuong(atkMon, defMon, chieu, { boQuaHeSoDoKho: true })
          : { satThuong: 25, heSoKhacHe: 1, laChiMang: false };
        const dmg = Math.max(5, Math.round(kq.satThuong || 20));
        defMon.hpHienTai = Math.max(0, defMon.hpHienTai - dmg);
        const eff = kq.heSoKhacHe > 1 ? " 💥Khắc hệ!" : (kq.heSoKhacHe < 1 ? " 🛡️Kháng hệ" : "");
        const crit = kq.laChiMang ? " ⚡Chí mạng!" : "";
        const line = `⚔️ ${atk.name} (${atkMon.ten}) dùng ${chieu.ten} ➔ ${target.name} (${defMon.ten}) -${dmg} HP!${eff}${crit}`;
        events.push({ text: line, targetId: target.id, sfx: kq.heSoKhacHe > 1 ? "danh_khac_he" : "danh_thuong" });
        state.pvp.logs.push(line);

        if (defMon.hpHienTai <= 0) {
          const faintLine = `💫 ${defMon.ten} của ${target.name} đã gục ngã!`;
          events.push({ text: faintLine, targetId: target.id, sfx: "guc_nga" });
          state.pvp.logs.push(faintLine);
          const nextIdx = target.team.findIndex(m => m && m.hpHienTai > 0);
          if (nextIdx >= 0) {
            target.activeIdx = nextIdx;
            const swLine = `➡️ ${target.name} tung ra ${target.team[nextIdx].ten} (Lv.${target.team[nextIdx].cap})!`;
            events.push({ text: swLine, sfx: "bam_nut" });
            state.pvp.logs.push(swLine);
          } else {
            target.alive = false;
            const outLine = `🏳️ ${target.name} đã hết Pokémon chiến đấu!`;
            events.push({ text: outLine, sfx: "guc_nga" });
            state.pvp.logs.push(outLine);
          }
        }
      }
    }

    // 3) Kiểm tra thắng thua
    const aliveList = state.pvp.combatants.filter(c => c.alive);
    let winnerInfo = null;
    if (state.pvp.format === "2v2") {
      const redAlive = aliveList.some(c => c.teamSide === "red");
      const blueAlive = aliveList.some(c => c.teamSide === "blue");
      if (!redAlive || !blueAlive) {
        state.pvp.finished = true;
        const winSide = redAlive ? "red" : (blueAlive ? "blue" : "draw");
        state.pvp.winnerText = winSide === "red" ? "🏆 ĐỘI ĐỎ 🔴 CHIẾN THẮNG!" : (winSide === "blue" ? "🏆 ĐỘI XANH 🔵 CHIẾN THẮNG!" : "🤝 TRẬN ĐẤU HÒA!");
        winnerInfo = { winSide, winnerText: state.pvp.winnerText };
      }
    } else {
      if (aliveList.length <= 1) {
        state.pvp.finished = true;
        const champ = aliveList[0];
        state.pvp.winnerText = champ ? `🏆 ${champ.name} VÔ ĐỊCH HỖN CHIẾN!` : "🤝 HÒA CẢ LÀNG!";
        winnerInfo = { winnerId: champ ? champ.id : null, winnerText: state.pvp.winnerText };
      }
    }

    // Reset lượt mới nếu chưa xong
    state.pvp.resolving = false;
    if (!state.pvp.finished) {
      state.pvp.turn += 1;
      state.pvp.deadlineTs = Date.now() + 20000;
      state.pvp.combatants.forEach(c => { c.ready = false; c.action = null; });
      hostAutoSubmitAiPvpActions();
    }

    const snap = serializePvpState();
    broadcastToAll({ type: "pvp_turn_result", events, pvp: snap, winnerInfo });
    animatePvpTurnResult(events, snap, winnerInfo);
  }

  function enterPvpSession(pvpData) {
    stopLobbyPreview();
    hideAllLanModals();
    if (typeof tamDungVongLap3D === "function") tamDungVongLap3D();
    state.phase = "pvp";
    state.pvp = pvpData;
    state.pvpTargetId = null;

    const modal = document.getElementById("modal-lan-pvp");
    if (modal) modal.classList.remove("an");
    renderPvpModal();

    if (state.pvpTimerInterval) clearInterval(state.pvpTimerInterval);
    state.pvpTimerInterval = setInterval(function () {
      if (state.phase !== "pvp" || !state.pvp || state.pvp.finished) return;
      const rem = Math.max(0, Math.ceil((state.pvp.deadlineTs - Date.now()) / 1000));
      const elT = document.getElementById("lan-pvp-timer");
      if (elT) elT.textContent = `⏱️ ${rem}s`;
      if (state.isHost && rem <= 0 && !state.pvp.resolving) {
        // Tự động chọn lệnh cho người quá giờ để không kẹt trận
        state.pvp.combatants.forEach(c => {
          if (c.alive && !c.ready) {
            c.action = pickSmartPvpAiAction(c);
            c.ready = true;
          }
        });
        hostResolvePvpTurn();
      }
    }, 500);
    safeSfx("gap_quai");
  }

  async function animatePvpTurnResult(events, newPvp, winnerInfo) {
    for (const ev of events) {
      if (ev.sfx) safeSfx(ev.sfx);
      if (ev.targetId) {
        const card = document.querySelector(`[data-pvp-cid="${ev.targetId}"]`);
        if (card) {
          card.classList.remove("hit-shake");
          void card.offsetWidth;
          card.classList.add("hit-shake");
        }
      }
      await new Promise(r => setTimeout(r, 260));
    }
    state.pvp = newPvp;
    renderPvpModal();

    if (winnerInfo && newPvp.finished) {
      const me = newPvp.combatants.find(c => c.id === myId);
      const iWon = me && (
        (newPvp.format === "2v2" && me.teamSide === winnerInfo.winSide) ||
        (newPvp.format === "ffa" && me.id === winnerInfo.winnerId)
      );
      const gold = iWon ? 350 : 120;
      const bp = iWon ? 30 : 10;
      if (typeof TRANG_THAI !== "undefined") {
        TRANG_THAI.vang = (TRANG_THAI.vang || 0) + gold;
        TRANG_THAI.battlePoints = (TRANG_THAI.battlePoints || 0) + bp;
        if (typeof capNhatThanhTrangThaiBanDo === "function") capNhatThanhTrangThaiBanDo();
      }
      safeSave("lan_pvp_reward");
      safeToast(`${winnerInfo.winnerText} +${gold}🪙 Vàng • +${bp} BP`);
    }
  }

  // ==================== CHAT NHANH & BIỂU CẢM EMOJI ====================
  function pushLobbyChat(name, text) {
    state.lobbyChat.push({ name, text });
    if (state.lobbyChat.length > 20) state.lobbyChat.shift();
  }

  function sendChat(rawText) {
    const text = String(rawText || "").trim().slice(0, 48);
    if (!text || state.phase === "idle") return;
    const mySlot = state.slots.find(s => s && s.id === myId);
    const myName = mySlot ? mySlot.name : ((typeof TRANG_THAI !== "undefined" && TRANG_THAI.nhanVat && TRANG_THAI.nhanVat.ten) || "HLV");

    if (state.isHost) {
      broadcastToAll({ type: "chat_broadcast", senderId: myId, name: myName, text });
      onReceiveChatMessage(myId, myName, text);
    } else {
      sendToHost({ type: "chat", text });
    }
  }

  function onReceiveChatMessage(senderId, name, text) {
    safeSfx("ting");
    pushLobbyChat(name, text);

    if (state.phase === "lobby") {
      renderLobbyChat();
      return;
    }

    if (state.phase === "coop") {
      show3DChatBubble(senderId, text);
      const feed = document.getElementById("lan-chat-feed");
      if (feed) {
        const div = document.createElement("div");
        div.className = "lan-chat-toast";
        div.textContent = `💬 ${name}: ${text}`;
        feed.appendChild(div);
        while (feed.children.length > 4) feed.removeChild(feed.firstChild);
        setTimeout(() => { if (div.parentNode) div.remove(); }, 5000);
      }
    } else if (state.phase === "pvp" && state.pvp) {
      state.pvp.logs.push(`💬 ${name}: ${text}`);
      renderPvpModal();
    }
  }

  // ==================== RỜI PHÒNG & DỌN DẸP AN TOÀN ====================
  function leaveRoom(reasonMsg) {
    const wasActive = state.phase !== "idle" || Boolean(state.roomCode);
    state.manualLeaving = true;
    closeNetworkTransport(true);
    stopLobbyPreview();
    clearAllLanWorldMeshes();
    hideAllLanModals();

    const hud = document.getElementById("lan-ingame-hud");
    if (hud) hud.classList.add("an");
    const drawer = document.getElementById("lan-chat-drawer");
    if (drawer) drawer.classList.add("an");

    state.phase = "idle";
    state.isHost = false;
    state.roomCode = "";
    state.slots = [null, null, null, null];
    state.pvp = null;
    state.interactTarget = null;
    state.pendingInvite = null;
    state.duel3v3 = null;
    state.trade = null;
    state.lobbyChat = [];
    state.raidLogs = [];
    state.ingameChatOpen = false;
    state.lastSentPosSnap = null;
    state.myPingMs = 0;
    state.manualLeaving = false;

    const prevMap = state.preSessionMapId;
    const prevPos = state.preSessionPos;
    state.preSessionMapId = null;
    state.preSessionPos = null;

    // Đưa người chơi trở về ĐÚNG TRƯỚC CỬA Quầy Chơi Chung LAN an toàn (giữ nguyên map cá nhân của từng máy)
    if (wasActive && typeof TRANG_THAI !== "undefined" && TRANG_THAI.viTri3D) {
      const targetPos = (prevMap && prevMap !== "dong_co" && prevPos) ? prevPos : LAN_RETURN_POS;
      if (prevMap && TRANG_THAI.banDoHienTai !== prevMap && typeof chuyenSangBanDo3D === "function") {
        chuyenSangBanDo3D(prevMap, targetPos, { tamThoiCoop: true });
      } else {
        TRANG_THAI.viTri3D.x = targetPos.x;
        TRANG_THAI.viTri3D.z = targetPos.z;
        TRANG_THAI.viTri3D.goc = targetPos.goc;
        if (typeof TG3D !== "undefined" && TG3D.nhomNhanVat && typeof layDoCaoDiaHinh === "function") {
          TG3D.nhomNhanVat.position.set(targetPos.x, layDoCaoDiaHinh(targetPos.x, targetPos.z), targetPos.z);
          TG3D.nhomNhanVat.rotation.y = targetPos.goc;
        }
      }
      safeSave("lan_leave");
    }

    if (typeof TRANG_THAI !== "undefined" && TRANG_THAI.manHienTai === "ban_do" && typeof batVongLap3D === "function") {
      batVongLap3D();
    }

    if (reasonMsg) safeToast(reasonMsg);
    else if (wasActive) safeToast("🌐 Đã rời phòng LAN và trở lại trước Quầy Chơi Chung!");
  }

  // ==================== XEM TRƯỚC MÔ HÌNH 3D THU NHỎ TRONG 4 Ô LOBBY ====================
  function startLobbyPreview() {
    if (typeof THREE === "undefined") return;
    if (!state.previewRenderer) {
      try {
        const r = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
        r.setSize(120, 96);
        r.setPixelRatio(1);
        const s = new THREE.Scene();
        const c = new THREE.PerspectiveCamera(36, 120 / 96, 0.1, 20);
        c.position.set(0, 1.35, 3.85);
        c.lookAt(0, 1.02, 0);
        s.add(new THREE.HemisphereLight(0xe0f2fe, 0x334155, 0.95));
        const dl = new THREE.DirectionalLight(0xffffff, 1.15);
        dl.position.set(3, 5, 4);
        s.add(dl);
        state.previewRenderer = r;
        state.previewScene = s;
        state.previewCamera = c;
      } catch (_) {
        return;
      }
    }
    if (state.previewRaf) return;
    let lastPreviewMs = 0;
    const loop = function (now) {
      if (state.phase !== "lobby" || !state.previewRenderer) {
        state.previewRaf = null;
        return;
      }
      state.previewRaf = requestAnimationFrame(loop);
      if (document.hidden) return;
      if (lastPreviewMs && (now - lastPreviewMs) < 33) return; // Khóa 30 FPS cho preview phòng chờ để mát máy
      lastPreviewMs = now;
      state.previewAngle += 0.036;

      for (let i = 0; i < 4; i++) {
        const slot = state.slots[i];
        const cv = document.getElementById("lan-slot-3d-cv-" + i);
        if (!slot || !cv) continue;
        const key = JSON.stringify([slot.id, slot.nhanVat]);
        if (state.previewKeys[i] !== key) {
          if (state.previewMeshes[i]) disposeObject3D(state.previewMeshes[i]);
          state.previewMeshes[i] = (typeof taoNhomNhanVat3D === "function")
            ? taoNhomNhanVat3D(slot.nhanVat, true, slot.dangMac || {})
            : new THREE.Group();
          state.previewKeys[i] = key;
        }
        const mesh = state.previewMeshes[i];
        if (!mesh) continue;
        mesh.rotation.y = state.previewAngle + i * 0.7;
        state.previewScene.add(mesh);
        state.previewRenderer.render(state.previewScene, state.previewCamera);
        state.previewScene.remove(mesh);

        const ctx2d = cv.getContext("2d");
        if (ctx2d) {
          ctx2d.clearRect(0, 0, cv.width, cv.height);
          ctx2d.drawImage(state.previewRenderer.domElement, 0, 0, cv.width, cv.height);
        }
      }
    };
    state.previewRaf = requestAnimationFrame(loop);
  }

  function stopLobbyPreview() {
    if (state.previewRaf) { cancelAnimationFrame(state.previewRaf); state.previewRaf = null; }
    for (let i = 0; i < 4; i++) {
      if (state.previewMeshes[i]) { disposeObject3D(state.previewMeshes[i]); state.previewMeshes[i] = null; }
      state.previewKeys[i] = "";
    }
    if (state.previewRenderer) {
      try { state.previewRenderer.dispose(); } catch (_) {}
      state.previewRenderer = null;
    }
    state.previewScene = null;
    state.previewCamera = null;
  }

  // ==================== GIAO DIỆN HTML INJECTION & RENDER ====================
  function hideAllLanModals() {
    ["modal-lan-hub", "modal-lan-lobby", "modal-lan-boss", "modal-lan-pvp", "modal-lan-player-menu", "modal-lan-p2p-invite", "modal-lan-duel-3v3", "modal-lan-trade"].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.classList.add("an");
    });
  }

  function injectLanDom() {
    if (document.getElementById("modal-lan-hub")) return;

    const modalsHtml = `
      <!-- V95: MODAL CHỌN TẠO PHÒNG / VÀO PHÒNG TẠI QUẦY CHƠI CHUNG LAN & ONLINE -->
      <div id="modal-lan-hub" class="lop-phu-modal an" role="dialog" aria-modal="true" aria-label="Quầy Chơi Chung LAN và Online">
        <div class="hop-modal" style="max-width:455px;max-height:92dvh;overflow-y:auto;">
          <div class="thanh-keo-modal"></div>
          <button type="button" id="btn-lan-hub-close" class="nut-x-modal" aria-label="Đóng">✕</button>
          <div style="text-align:center;margin-bottom:8px;">
            <span class="lan-header-badge">🌐 WebRTC STUN/TURN • LAN &amp; Internet 4G</span>
            <h2 style="color:#7dd3fc;margin:6px 0 2px;">🌐 Quầy Chơi Chung LAN &amp; Online</h2>
            <div style="font-size:12px;color:#94a3b8;">Kết nối 2–4 máy Android, iPhone Safari &amp; PC — dùng chính nhân vật &amp; đội hình Save</div>
          </div>
          <div id="lan-hub-profile" class="lan-profile-strip"></div>
          <div class="lan-rename-row">
            <input type="text" id="input-lan-trainer-name" class="lan-rename-input" maxlength="16" placeholder="Đổi tên Huấn Luyện Viên..." aria-label="Tên Huấn Luyện Viên" autocomplete="off" />
            <button type="button" id="btn-lan-save-trainer-name" class="lan-mini-btn" style="background:#0284c7;border-color:#38bdf8;padding:7px 11px;white-space:nowrap;">✏️ Đổi tên HLV</button>
          </div>

          <div class="lan-hub-card">
            <div class="lan-hub-card-title">🏠 Tạo Phòng (Chủ Phòng)</div>
            <div class="lan-hub-card-desc">Tạo tự động <strong>Mã Phòng 6 ký tự (PKM-XXX)</strong> kèm <strong>Link Mời Từ Xa</strong> để bạn bè bấm vào là tự động kết nối ngay!</div>
            <button type="button" id="btn-lan-create-room" class="nut-chinh-lon" style="width:100%;background:linear-gradient(135deg,#0284c7,#2563eb);">🚀 Tạo Phòng LAN &amp; Online (Mã PKM-XXX)</button>
          </div>

          <div class="lan-hub-card join-card">
            <div class="lan-hub-card-title">🔑 Vào Phòng (Nhập Mã / Dán Link)</div>
            <div class="lan-hub-card-desc">Nhập mã phòng (ví dụ <strong>PKM-842</strong>) hoặc dán nguyên <strong>Link Mời Từ Xa</strong> (<code>?room=PKM-...</code>) để tham gia cùng Wi-Fi hoặc qua 4G/Internet.</div>
            <div class="lan-code-input-row">
              <input type="text" id="input-lan-room-code" class="lan-code-input" maxlength="180" placeholder="PKM-842 hoặc dán Link..." aria-label="Mã phòng hoặc Link mời" autocomplete="off" />
              <button type="button" id="btn-lan-join-room" class="nut-vang" style="padding:0 16px;font-weight:900;white-space:nowrap;">Vào Phòng</button>
            </div>
            <div id="lan-join-status" class="an" style="margin-top:8px;font-size:12px;font-weight:800;color:#fde047;"></div>
            <div id="lan-nearby-rooms" class="lan-nearby-box an"></div>
          </div>
        </div>
      </div>

      <!-- V95: MODAL PHÒNG CHỜ LAN & ONLINE 4 SLOTS -->
      <div id="modal-lan-lobby" class="lop-phu-modal an" role="dialog" aria-modal="true" aria-label="Phòng Chờ 2 đến 4 Người Chơi">
        <div class="hop-modal" style="max-width:475px;max-height:88dvh;overflow-y:auto;">
          <div class="thanh-keo-modal"></div>
          <button type="button" id="btn-lan-lobby-close-x" class="nut-x-modal" aria-label="Đóng">✕</button>
          <h2 style="color:#7dd3fc;margin-bottom:6px;font-size:17px;">🌐 Phòng Chờ LAN &amp; Online (2–4 Máy)</h2>
          <div class="lan-room-code-bar">
            <div>
              <div style="font-size:10.5px;color:#bae6fd;font-weight:800;">MÃ PHÒNG 4 KÝ TỰ</div>
              <div id="lan-lobby-code" class="lan-room-code-digits">PKM-000</div>
            </div>
            <div style="display:flex;flex-direction:column;align-items:flex-end;gap:5px;">
              <span id="lan-lobby-transport" class="lan-transport-tag">🌍 WebRTC LAN &amp; Online</span>
              <div class="lan-copy-btn-row">
                <button type="button" id="btn-lan-copy-code" class="lan-mini-btn">📋 Sao chép Mã</button>
                <button type="button" id="btn-lan-copy-link" class="lan-mini-btn invite">🔗 Copy Link Mời Chơi Chung Từ Xa</button>
              </div>
            </div>
          </div>

          <div id="lan-slots-grid" class="lan-slots-grid"></div>

          <div class="lan-settings-box">
            <div>
              <div class="lan-setting-label">🎮 CHẾ ĐỘ CHƠI</div>
              <div class="lan-mode-tabs">
                <button type="button" id="btn-lan-mode-coop" class="lan-mode-btn active">🤝 Đồng đội Săn Boss</button>
                <button type="button" id="btn-lan-mode-pvp" class="lan-mode-btn">⚔️ Đấu Đội 2v2 / Hỗn Chiến</button>
              </div>
            </div>
            <div id="lan-pvp-submode-wrap" class="an">
              <div class="lan-setting-label">🏆 THỂ THỨC PVP</div>
              <div class="lan-mode-tabs">
                <button type="button" id="btn-lan-pvp-2v2" class="lan-mode-btn active">🔴 Đỏ vs 🔵 Xanh (2v2)</button>
                <button type="button" id="btn-lan-pvp-ffa" class="lan-mode-btn">🔥 Hỗn Chiến Vòng Tròn</button>
              </div>
            </div>
            <div>
              <div class="lan-setting-label">🗺️ BẢN ĐỒ XUẤT PHÁT</div>
              <select id="select-lan-map" class="lan-select"></select>
            </div>
          </div>

          <div id="lan-lobby-chat-log" class="lan-lobby-chat-log"></div>
          <div class="lan-emoji-row" id="lan-lobby-emoji-row"></div>

          <div class="hang-hai-nut" style="margin-top:6px;">
            <button type="button" id="btn-lan-leave-lobby" class="nut-nguy-hiem">🚪 Rời Phòng</button>
            <button type="button" id="btn-lan-start-match" class="nut-chinh" style="background:linear-gradient(135deg,#10b981,#059669);font-weight:900;">🚀 BẮT ĐẦU</button>
          </div>
          <div id="lan-client-wait-hint" class="an" style="font-size:12px;color:#fde047;font-weight:800;margin-top:6px;">⏳ Đang chờ Chủ phòng bấm BẮT ĐẦU...</div>
        </div>
      </div>

      <!-- V93: MODAL ĐÁNH TRÙM BOSS HỢP CẢNH (CO-OP RAID) -->
      <div id="modal-lan-boss" class="lop-phu-modal an" role="dialog" aria-modal="true" aria-label="Săn Trùm Boss Hợp Cảnh">
        <div class="hop-modal" style="max-width:455px;max-height:92dvh;overflow-y:auto;">
          <div class="thanh-keo-modal"></div>
          <button type="button" id="btn-lan-boss-close" class="nut-x-modal" aria-label="Đóng">✕</button>
          <h2 id="lan-boss-modal-title" style="color:#fca5a5;margin-bottom:6px;">👹 Trùm Boss Hợp Cảnh</h2>
          <div class="lan-boss-stage">
            <div class="lan-boss-avatar-row">
              <div id="lan-boss-avatar" class="khung-emoji lon" style="border-color:#ef4444;"></div>
              <div style="flex:1;min-width:0;text-align:left;">
                <div id="lan-boss-name" style="font-size:15px;font-weight:900;color:#fef08a;">Boss</div>
                <div id="lan-boss-sub" style="font-size:11.5px;color:#fca5a5;">HP chung toàn đội</div>
                <div class="lan-boss-hp-track" style="margin-top:6px;height:12px;"><div id="lan-boss-modal-hp-fill" class="lan-boss-hp-fill" style="width:100%;"></div></div>
                <div id="lan-boss-modal-hp-txt" style="font-size:11.5px;font-weight:800;color:#fff;margin-top:3px;">0 / 0 HP</div>
              </div>
            </div>
            <div id="lan-boss-my-lead" style="font-size:11.5px;color:#bae6fd;text-align:left;"></div>
          </div>
          <div id="lan-raid-feed" class="lan-raid-feed"></div>
          <div id="lan-boss-moves" class="lan-moves-grid"></div>
          <div id="lan-boss-victory-actions" class="hang-hai-nut an" style="margin-top:8px;">
            <button type="button" id="btn-lan-next-boss-wave" class="nut-vang">🔥 Triệu hồi Đợt Tiếp Theo</button>
            <button type="button" id="btn-lan-boss-back-map" class="nut-chinh">🗺️ Về Bản Đồ 3D</button>
          </div>
        </div>
      </div>

      <!-- V93: MODAL ĐẤU ĐỘI PVP 2V2 / HỖN CHIẾN -->
      <div id="modal-lan-pvp" class="lop-phu-modal an" role="dialog" aria-modal="true" aria-label="Đấu Trường LAN PvP">
        <div class="hop-modal" style="max-width:475px;max-height:94dvh;overflow-y:auto;">
          <div class="thanh-keo-modal"></div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
            <h2 id="lan-pvp-title" style="color:#a5b4fc;font-size:16px;margin:0;">⚔️ Đấu Đội LAN PvP</h2>
            <span id="lan-pvp-timer" class="lan-header-badge">⏱️ 20s</span>
          </div>
          <div class="lan-pvp-arena">
            <div id="lan-pvp-grid" class="lan-pvp-grid"></div>
          </div>
          <div id="lan-pvp-log" class="lan-pvp-log"></div>
          <div id="lan-pvp-controls">
            <div id="lan-pvp-prompt" style="font-size:12px;font-weight:800;color:#fde047;margin-bottom:5px;text-align:left;">Chọn mục tiêu &amp; chiêu thức:</div>
            <div id="lan-pvp-moves" class="lan-moves-grid"></div>
            <div id="lan-pvp-switch-row" class="lan-pvp-switch-row"></div>
          </div>
          <div id="lan-pvp-emoji-row" class="lan-emoji-row" style="margin-top:6px;"></div>
          <div id="lan-pvp-end-actions" class="hang-hai-nut an" style="margin-top:8px;">
            <button type="button" id="btn-lan-pvp-rematch" class="nut-chinh">🔄 Đấu Lại</button>
            <button type="button" id="btn-lan-pvp-exit" class="nut-nguy-hiem">🚪 Rời Phòng</button>
          </div>
          <button type="button" id="btn-lan-pvp-forfeit" class="nut-nguy-hiem" style="width:100%;margin-top:8px;">🚪 Rời Phòng PvP (Về Quầy LAN)</button>
        </div>
      </div>

      <!-- V140: MENU TƯƠNG TÁC GẦN NGƯỜI CHƠI P2P (<= 5M) -->
      <div id="modal-lan-player-menu" class="lop-phu-modal an" role="dialog" aria-modal="true" aria-label="Tương tác người chơi P2P">
        <div class="hop-modal modal-layout-v127" style="max-width:420px;">
          <div class="modal-header">
            <div class="thanh-keo-modal"></div>
            <button type="button" id="btn-lan-pmenu-x" class="nut-x-modal" aria-label="Đóng">✕</button>
            <h2 id="lan-pmenu-title" style="color:#7dd3fc;margin-bottom:4px;">🤝 Tương tác với Người chơi</h2>
            <div id="lan-pmenu-sub" style="font-size:12px;color:#cbd5e1;">Chọn hoạt động P2P trực tiếp với người chơi này:</div>
          </div>
          <div class="modal-body" style="display:flex;flex-direction:column;gap:10px;padding-top:6px;">
            <div id="lan-pmenu-picker-wrap" class="an"></div>
            <button type="button" id="btn-lan-invite-duel3v3" class="nut-chinh-lon" style="background:linear-gradient(135deg,#dc2626,#ea580c);">⚔️ Thách Đấu PvP 3v3 (Thưởng Vàng + BP)</button>
            <button type="button" id="btn-lan-invite-trade" class="nut-chinh-lon" style="background:linear-gradient(135deg,#0284c7,#7c3aed);">🔄 Trao Đổi Pokémon (Trade P2P)</button>
          </div>
          <div class="modal-footer">
            <button type="button" id="btn-lan-pmenu-close" class="nut-phu-lon">Đóng</button>
          </div>
        </div>
      </div>

      <!-- V140: HỘP THOẠI NHẬN LỜI MỜI PVP 3V3 / TRADE P2P -->
      <div id="modal-lan-p2p-invite" class="lop-phu-modal an" role="dialog" aria-modal="true" aria-label="Lời mời P2P">
        <div class="hop-modal modal-layout-v127" style="max-width:400px;">
          <div class="modal-header">
            <div class="thanh-keo-modal"></div>
            <h2 id="lan-p2p-invite-title" style="color:#fde047;margin-bottom:4px;">📨 Lời Mời P2P</h2>
          </div>
          <div class="modal-body" id="lan-p2p-invite-body" style="font-size:13px;color:#e2e8f0;text-align:center;padding:8px 4px;"></div>
          <div class="modal-footer" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <button type="button" id="btn-lan-p2p-accept" class="nut-chinh" style="background:linear-gradient(135deg,#059669,#10b981);">✅ Chấp nhận</button>
            <button type="button" id="btn-lan-p2p-decline" class="nut-nguy-hiem">✖ Từ chối</button>
          </div>
        </div>
      </div>

      <!-- V140: ĐẤU TAY ĐÔI PVP 3V3 TRỰC TIẾP QUA P2P -->
      <div id="modal-lan-duel-3v3" class="lop-phu-modal an" role="dialog" aria-modal="true" aria-label="Đấu Tay Đôi PvP 3v3">
        <div class="hop-modal modal-layout-v127" style="max-width:540px;">
          <div class="modal-header">
            <div class="thanh-keo-modal"></div>
            <h2 id="lan-duel-header" style="color:#fca5a5;margin-bottom:2px;">⚔️ Đấu Tay Đôi PvP 3v3</h2>
            <div id="lan-duel-turn-status" style="font-size:12px;color:#fde047;font-weight:800;">Lượt 1 • Chọn chiêu thức!</div>
          </div>
          <div class="modal-body">
            <div id="lan-duel-arena" class="lan-duel-arena-v140">
              <div id="lan-duel-vfx" class="lan-duel-vfx-v140"></div>
              <div id="lan-duel-vs-grid" class="lan-duel-vs-grid"></div>
            </div>
            <div id="lan-duel-log" class="lan-pvp-log"></div>
            <div id="lan-duel-moves" class="lan-moves-grid"></div>
            <div id="lan-duel-switch-row" class="lan-pvp-switch-row"></div>
          </div>
          <div class="modal-footer">
            <button type="button" id="btn-lan-duel-exit" class="nut-phu-lon">🚪 Rời Trận Đấu</button>
          </div>
        </div>
      </div>

      <!-- V140: GIAO DIỆN TRAO ĐỔI POKÉMON TRỰC TIẾP P2P -->
      <div id="modal-lan-trade" class="lop-phu-modal an" role="dialog" aria-modal="true" aria-label="Trao Đổi Pokémon P2P">
        <div class="hop-modal modal-layout-v127" style="max-width:540px;">
          <div class="modal-header">
            <div class="thanh-keo-modal"></div>
            <button type="button" id="btn-lan-trade-x" class="nut-x-modal" aria-label="Đóng">✕</button>
            <h2 id="lan-trade-title" style="color:#7dd3fc;margin-bottom:2px;">🔄 Trao Đổi Pokémon P2P</h2>
            <div style="font-size:11.5px;color:#cbd5e1;">Chọn 1 Pokémon từ Đội hình hoặc Kho PC để hoán đổi trực tiếp &amp; tự cập nhật Sổ Quái!</div>
          </div>
          <div class="modal-body">
            <div id="lan-trade-preview" class="lan-trade-preview-grid"></div>
            <div style="font-size:12px;font-weight:800;color:#bae6fd;margin-bottom:6px;">📦 Chọn Pokémon của bạn để trao đổi:</div>
            <div id="lan-trade-picker" class="lan-trade-picker-list"></div>
          </div>
          <div class="modal-footer" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <button type="button" id="btn-lan-trade-confirm" class="nut-chinh" style="background:linear-gradient(135deg,#059669,#10b981);" disabled>✅ Xác nhận Trao Đổi</button>
            <button type="button" id="btn-lan-trade-cancel" class="nut-phu-lon">✖ Hủy bỏ</button>
          </div>
        </div>
      </div>
    `;
    document.body.insertAdjacentHTML("beforeend", modalsHtml);

    // Inject In-Game Co-op HUD inside #man-ban-do
    const mapSection = document.getElementById("man-ban-do");
    if (mapSection && !document.getElementById("lan-ingame-hud")) {
      mapSection.insertAdjacentHTML("beforeend", `
        <div id="lan-ingame-hud" class="an">
          <div class="lan-hud-bar">
            <div id="lan-hud-room-info" class="lan-hud-room">🌐 LAN #0000 • 2/4</div>
            <div class="lan-hud-actions">
              <button type="button" id="btn-lan-hud-interact" class="lan-mini-btn" style="background:linear-gradient(135deg,#0284c7,#7c3aed);border-color:#7dd3fc;">🤝 PvP/Trade</button>
              <button type="button" id="btn-lan-hud-chat" class="lan-mini-btn">💬</button>
              <button type="button" id="btn-lan-hud-boss" class="lan-mini-btn boss">👹 Boss</button>
              <button type="button" id="btn-lan-hud-leave" class="lan-mini-btn danger">🚪 Rời</button>
            </div>
          </div>
          <div id="lan-coop-boss-bar" class="lan-coop-boss-bar an">
            <div class="lan-boss-bar-top">
              <span id="lan-hud-boss-name">👹 Trùm Hợp Cảnh</span>
              <span id="lan-hud-boss-hp">1000/1000</span>
            </div>
            <div class="lan-boss-hp-track"><div id="lan-hud-boss-fill" class="lan-boss-hp-fill" style="width:100%;"></div></div>
          </div>
          <div id="lan-chat-drawer" class="an">
            <div id="lan-ingame-emoji-row" class="lan-emoji-row"></div>
            <div id="lan-ingame-phrase-row" class="lan-quick-phrase-row"></div>
            <div class="lan-chat-input-row">
              <input type="text" id="input-lan-chat" class="lan-chat-input" maxlength="48" placeholder="Nhắn nhanh cho đồng đội..." />
              <button type="button" id="btn-lan-chat-send" class="lan-mini-btn" style="background:#0284c7;border-color:#38bdf8;">Gửi</button>
            </div>
          </div>
          <div id="lan-chat-feed" class="lan-chat-feed"></div>
        </div>
      `);
    }

    bindLanDomEvents();
  }

  function bindLanDomEvents() {
    // Map dropdown options
    const selMap = document.getElementById("select-lan-map");
    if (selMap) {
      selMap.innerHTML = LAN_MAPS.map(m => `<option value="${m.id}">${m.ten}</option>`).join("");
      selMap.onchange = function () {
        if (!state.isHost) return;
        state.mapId = selMap.value;
        safeSfx("bam_nut");
        broadcastToAll(getLobbySyncPayload());
        announceRoomToDiscovery();
      };
    }

    // Populate quick emoji & phrases
    const fillEmoji = (containerId) => {
      const box = document.getElementById(containerId);
      if (!box) return;
      box.innerHTML = QUICK_EMOJIS.map(em => `<button type="button" class="lan-emoji-btn" data-em="${em}">${em}</button>`).join("");
      box.querySelectorAll("button").forEach(b => {
        b.onclick = () => sendChat(b.dataset.em);
      });
    };
    fillEmoji("lan-lobby-emoji-row");
    fillEmoji("lan-ingame-emoji-row");
    fillEmoji("lan-pvp-emoji-row");

    const phraseBox = document.getElementById("lan-ingame-phrase-row");
    if (phraseBox) {
      phraseBox.innerHTML = QUICK_PHRASES.map(p => `<button type="button" class="lan-phrase-btn" data-ph="${escHtml(p)}">${escHtml(p)}</button>`).join("");
      phraseBox.querySelectorAll("button").forEach(b => {
        b.onclick = () => {
          sendChat(b.dataset.ph);
          toggleIngameChat(false);
        };
      });
    }

    // Hub events
    const bHubClose = document.getElementById("btn-lan-hub-close");
    if (bHubClose) bHubClose.onclick = () => {
      safeSfx("bam_nut");
      document.getElementById("modal-lan-hub")?.classList.add("an");
      if (typeof TRANG_THAI !== "undefined" && TRANG_THAI.manHienTai === "ban_do" && typeof batVongLap3D === "function") batVongLap3D();
    };

    const bCreate = document.getElementById("btn-lan-create-room");
    if (bCreate) bCreate.onclick = () => { safeSfx("bam_nut"); createRoom(0); };

    const inpTrainerName = document.getElementById("input-lan-trainer-name");
    const bSaveTrainerName = document.getElementById("btn-lan-save-trainer-name");
    const applyHubTrainerRename = () => {
      if (!inpTrainerName) return;
      const raw = String(inpTrainerName.value || "").trim().slice(0, 16);
      if (!raw) { safeToast("⚠️ Vui lòng nhập tên Huấn Luyện Viên!"); return; }
      safeSfx("ting");
      if (typeof window.AccountManager !== "undefined" && typeof window.AccountManager.setTrainerName === "function") {
        window.AccountManager.setTrainerName(raw, true);
      } else if (typeof TRANG_THAI !== "undefined" && TRANG_THAI.nhanVat) {
        TRANG_THAI.nhanVat.ten = raw;
      }
      safeSave("doi_ten_hlv");
      refreshHubProfileCard();
      safeToast(`✅ Đã đổi tên Huấn Luyện Viên máy này thành "${raw}"!`);
    };
    if (bSaveTrainerName) bSaveTrainerName.onclick = applyHubTrainerRename;
    if (inpTrainerName) inpTrainerName.onkeydown = (e) => { if (e.key === "Enter") applyHubTrainerRename(); };

    const inpCode = document.getElementById("input-lan-room-code");
    const bJoin = document.getElementById("btn-lan-join-room");
    if (inpCode) {
      inpCode.oninput = () => {
        // Nếu người dùng dán Link Mời (?room=PKM-842) -> tự rút gọn hiển thị thành PKM-842
        if (inpCode.value.includes("room=")) {
          const parsed = normalizeRoomCode(inpCode.value);
          if (parsed) inpCode.value = parsed;
        }
      };
      inpCode.onkeydown = (e) => { if (e.key === "Enter") joinRoom(inpCode.value); };
    }
    if (bJoin) bJoin.onclick = () => { safeSfx("bam_nut"); joinRoom(inpCode ? inpCode.value : ""); };

    // Lobby events: Sao chép Mã & Sao chép Link Mời Từ Xa
    const copyTextSafe = (txt, okToast) => {
      safeSfx("ting");
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(() => safeToast(okToast)).catch(() => safeToast(txt));
      } else {
        safeToast(txt);
      }
    };
    const bCopy = document.getElementById("btn-lan-copy-code");
    if (bCopy) bCopy.onclick = () => copyTextSafe(state.roomCode, `📋 Đã sao chép Mã phòng: ${state.roomCode}`);

    const bCopyLink = document.getElementById("btn-lan-copy-link");
    if (bCopyLink) bCopyLink.onclick = () => {
      const inviteUrl = buildInviteUrl(state.roomCode);
      copyTextSafe(inviteUrl, `🔗 Đã sao chép Link Mời Từ Xa: ${inviteUrl}`);
    };

    const bModeCoop = document.getElementById("btn-lan-mode-coop");
    const bModePvp = document.getElementById("btn-lan-mode-pvp");
    if (bModeCoop) bModeCoop.onclick = () => {
      if (!state.isHost) return;
      safeSfx("bam_nut");
      state.mode = "coop";
      broadcastToAll(getLobbySyncPayload());
      renderLobbyModal();
    };
    if (bModePvp) bModePvp.onclick = () => {
      if (!state.isHost) return;
      safeSfx("bam_nut");
      state.mode = "pvp";
      broadcastToAll(getLobbySyncPayload());
      renderLobbyModal();
    };

    const bPvp2v2 = document.getElementById("btn-lan-pvp-2v2");
    const bPvpFfa = document.getElementById("btn-lan-pvp-ffa");
    if (bPvp2v2) bPvp2v2.onclick = () => {
      if (!state.isHost) return;
      safeSfx("bam_nut");
      state.pvpFormat = "2v2";
      broadcastToAll(getLobbySyncPayload());
      renderLobbyModal();
    };
    if (bPvpFfa) bPvpFfa.onclick = () => {
      if (!state.isHost) return;
      safeSfx("bam_nut");
      state.pvpFormat = "ffa";
      broadcastToAll(getLobbySyncPayload());
      renderLobbyModal();
    };

    const bLeaveLobby = document.getElementById("btn-lan-leave-lobby");
    if (bLeaveLobby) bLeaveLobby.onclick = () => { safeSfx("bam_nut"); leaveRoom("🚪 Đã rời phòng chờ LAN!"); };
    const bLobbyCloseX = document.getElementById("btn-lan-lobby-close-x");
    if (bLobbyCloseX) bLobbyCloseX.onclick = () => { safeSfx("bam_nut"); leaveRoom("🚪 Đã rời phòng chờ LAN!"); };

    const bStart = document.getElementById("btn-lan-start-match");
    if (bStart) bStart.onclick = () => { safeSfx("bam_nut"); startSessionAsHost(); };

    // In-game HUD events
    const bHudChat = document.getElementById("btn-lan-hud-chat");
    if (bHudChat) bHudChat.onclick = () => { safeSfx("bam_nut"); toggleIngameChat(); };

    const bHudBoss = document.getElementById("btn-lan-hud-boss");
    if (bHudBoss) bHudBoss.onclick = () => { safeSfx("bam_nut"); openRaidBossModal(); };

    const bHudLeave = document.getElementById("btn-lan-hud-leave");
    if (bHudLeave) bHudLeave.onclick = () => { safeSfx("bam_nut"); leaveRoom("🚪 Đã rời phiên chơi chung LAN!"); };

    const inpChat = document.getElementById("input-lan-chat");
    const bSendChat = document.getElementById("btn-lan-chat-send");
    const doSendChat = () => {
      if (!inpChat || !inpChat.value.trim()) return;
      sendChat(inpChat.value.trim());
      inpChat.value = "";
      toggleIngameChat(false);
    };
    if (bSendChat) bSendChat.onclick = doSendChat;
    if (inpChat) inpChat.onkeydown = (e) => { if (e.key === "Enter") doSendChat(); };

    // Raid Boss Modal events
    const bBossClose = document.getElementById("btn-lan-boss-close");
    const bBossBack = document.getElementById("btn-lan-boss-back-map");
    const closeBossModal = () => {
      safeSfx("bam_nut");
      document.getElementById("modal-lan-boss")?.classList.add("an");
      if (typeof TRANG_THAI !== "undefined" && TRANG_THAI.manHienTai === "ban_do" && typeof batVongLap3D === "function") batVongLap3D();
    };
    if (bBossClose) bBossClose.onclick = closeBossModal;
    if (bBossBack) bBossBack.onclick = closeBossModal;

    const bNextWave = document.getElementById("btn-lan-next-boss-wave");
    if (bNextWave) bNextWave.onclick = () => {
      if (!state.isHost) return;
      safeSfx("gap_quai");
      const nextW = (state.raidBoss ? state.raidBoss.wave : 1) + 1;
      hostInitRaidBoss(nextW);
      renderRaidBossModal();
    };

    // PvP Modal events
    const bPvpExit = document.getElementById("btn-lan-pvp-exit");
    const bPvpForfeit = document.getElementById("btn-lan-pvp-forfeit");
    if (bPvpExit) bPvpExit.onclick = () => { safeSfx("bam_nut"); leaveRoom("🚪 Đã rời Đấu trường LAN PvP!"); };
    if (bPvpForfeit) bPvpForfeit.onclick = () => { safeSfx("bam_nut"); leaveRoom("🚪 Đã rời phòng PvP về Quầy Chơi Chung!"); };

    const bPvpRematch = document.getElementById("btn-lan-pvp-rematch");
    if (bPvpRematch) bPvpRematch.onclick = () => {
      if (!state.isHost) return;
      safeSfx("bam_nut");
      const pvpData = hostCreatePvpMatch();
      broadcastToAll({
        type: "session_start",
        mode: "pvp",
        pvpFormat: state.pvpFormat,
        mapId: state.mapId,
        slots: state.slots,
        pvp: pvpData
      });
      enterPvpSession(pvpData);
    };

    // V140: HUD Quick Interact & Proximity PvP 3v3 / Trade bindings
    const bHudInteract = document.getElementById("btn-lan-hud-interact");
    if (bHudInteract) bHudInteract.onclick = () => {
      safeSfx("bam_nut");
      openNearestOrFirstPlayerMenuV140();
    };
    const closePMenu = () => {
      safeSfx("bam_nut");
      document.getElementById("modal-lan-player-menu")?.classList.add("an");
      if (typeof TRANG_THAI !== "undefined" && TRANG_THAI.manHienTai === "ban_do" && typeof batVongLap3D === "function") batVongLap3D();
    };
    document.getElementById("btn-lan-pmenu-x")?.addEventListener("click", closePMenu);
    document.getElementById("btn-lan-pmenu-close")?.addEventListener("click", closePMenu);
    document.getElementById("btn-lan-invite-duel3v3")?.addEventListener("click", () => sendP2PInviteV140("duel3v3"));
    document.getElementById("btn-lan-invite-trade")?.addEventListener("click", () => sendP2PInviteV140("trade"));
    document.getElementById("btn-lan-p2p-accept")?.addEventListener("click", () => respondP2PInviteV140(true));
    document.getElementById("btn-lan-p2p-decline")?.addEventListener("click", () => respondP2PInviteV140(false));
    document.getElementById("btn-lan-duel-exit")?.addEventListener("click", () => closeDuel3v3ModalV140(true));
    document.getElementById("btn-lan-trade-x")?.addEventListener("click", () => closeTradeModalV140(true));
    document.getElementById("btn-lan-trade-cancel")?.addEventListener("click", () => closeTradeModalV140(true));
    document.getElementById("btn-lan-trade-confirm")?.addEventListener("click", () => confirmMyTradeOfferV140());
  }

  function toggleIngameChat(forceState) {
    state.ingameChatOpen = (typeof forceState === "boolean") ? forceState : !state.ingameChatOpen;
    const dr = document.getElementById("lan-chat-drawer");
    if (dr) dr.classList.toggle("an", !state.ingameChatOpen);
  }

  function formatShortAccountId(accId, maxLen) {
    const s = String(accId || "").trim();
    if (!s || s.length <= (maxLen || 18)) return s;
    const parts = s.split("-");
    if (parts.length >= 2) return parts[0] + "…" + parts[parts.length - 1];
    return s.slice(0, 5) + "…" + s.slice(-4);
  }

  function refreshHubProfileCard() {
    const prof = buildMyProfile();
    const elProf = document.getElementById("lan-hub-profile");
    if (elProf) {
      const av = (typeof taoAvatarNhanVatSvg === "function") ? taoAvatarNhanVatSvg(prof.nhanVat, 44) : "🧑";
      const leadTxt = prof.lead ? `${prof.lead.ten} (Lv.${prof.lead.cap})` : "Chưa có";
      const accLabel = formatShortAccountId(prof.accountId, 18);
      elProf.innerHTML = `
        <div style="flex-shrink:0;">${av}</div>
        <div class="lan-profile-info">
          <div class="lan-profile-name">
            <span>${escHtml(prof.trainerName)}</span>
            <span class="lan-platform-pill">${escHtml(prof.platform.label)}</span>
          </div>
          <div class="lan-profile-sub">⭐ Dẫn đầu: <strong>${escHtml(leadTxt)}</strong> • Đội hình: ${prof.team.length}/6</div>
          <div style="margin-top:3px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span class="lan-acc-id-pill">🆔 ${escHtml(accLabel)}</span>
            <span style="font-size:10.5px;color:#86efac;font-weight:700;">💾 Thưởng lưu riêng trên máy này</span>
          </div>
        </div>
      `;
    }
    const inpName = document.getElementById("input-lan-trainer-name");
    if (inpName) inpName.value = prof.trainerName;
  }

  function openLanHubModal() {
    injectLanDom();
    if (state.phase === "lobby") { openLobbyModal(); return; }
    if (state.phase === "coop") {
      safeToast(`🌐 Bạn đang ở trong phòng ${state.roomCode}! Bấm nút 🚪 Rời trên thanh điều khiển nếu muốn thoát.`);
      return;
    }
    if (typeof tamDungVongLap3D === "function") tamDungVongLap3D();

    refreshHubProfileCard();

    const inp = document.getElementById("input-lan-room-code");
    if (inp) inp.value = "";
    const st = document.getElementById("lan-join-status");
    if (st) st.classList.add("an");

    // Yêu cầu các tab cùng trình duyệt đang mở phòng báo danh
    initDiscoveryChannel();
    if (state.discoveryBC) {
      try { state.discoveryBC.postMessage({ type: "discover_req" }); } catch (_) {}
    }
    renderNearbyRooms();

    document.getElementById("modal-lan-hub")?.classList.remove("an");
  }

  function renderNearbyRooms() {
    const box = document.getElementById("lan-nearby-rooms");
    if (!box) return;
    const now = Date.now();
    const list = [];
    state.nearbyRooms.forEach((r, code) => {
      if (now - r.ts < 8000) list.push(r);
      else state.nearbyRooms.delete(code);
    });
    if (list.length === 0) {
      box.classList.add("an");
      return;
    }
    box.classList.remove("an");
    box.innerHTML = `<div style="font-weight:900;">📡 Phòng đang mở trên trình duyệt này (LAN):</div>` +
      list.map(r => `
        <div class="lan-nearby-item">
          <span><strong>${escHtml(r.code)}</strong> • ${escHtml(r.hostName)} (${r.count}/4)</span>
          <button type="button" class="lan-mini-btn" style="background:#059669;border-color:#34d399;" data-quick-join="${escHtml(r.code)}">Vào ngay</button>
        </div>
      `).join("");
    box.querySelectorAll("[data-quick-join]").forEach(btn => {
      btn.onclick = () => {
        const c = btn.getAttribute("data-quick-join");
        const inp = document.getElementById("input-lan-room-code");
        if (inp) inp.value = c;
        joinRoom(c);
      };
    });
  }

  function openLobbyModal() {
    injectLanDom();
    if (typeof tamDungVongLap3D === "function") tamDungVongLap3D();
    document.getElementById("modal-lan-hub")?.classList.add("an");
    document.getElementById("modal-lan-lobby")?.classList.remove("an");
    renderLobbyModal();
    startLobbyPreview();
  }

  function renderLobbyModal() {
    const elCode = document.getElementById("lan-lobby-code");
    if (elCode) elCode.textContent = state.roomCode || "----";

    const elTrans = document.getElementById("lan-lobby-transport");
    if (elTrans) {
      const sig = getRoomSignalSummary();
      elTrans.textContent = sig.label;
      elTrans.className = "lan-transport-tag" + (sig.cls ? " " + sig.cls : "");
    }

    // Mode & map controls
    const bCoop = document.getElementById("btn-lan-mode-coop");
    const bPvp = document.getElementById("btn-lan-mode-pvp");
    const b2v2 = document.getElementById("btn-lan-pvp-2v2");
    const bFfa = document.getElementById("btn-lan-pvp-ffa");
    const subWrap = document.getElementById("lan-pvp-submode-wrap");
    const selMap = document.getElementById("select-lan-map");

    if (bCoop) { bCoop.classList.toggle("active", state.mode === "coop"); bCoop.disabled = !state.isHost; }
    if (bPvp) { bPvp.classList.toggle("active", state.mode === "pvp"); bPvp.disabled = !state.isHost; }
    if (subWrap) subWrap.classList.toggle("an", state.mode !== "pvp");
    if (b2v2) { b2v2.classList.toggle("active", state.pvpFormat === "2v2"); b2v2.disabled = !state.isHost; }
    if (bFfa) { bFfa.classList.toggle("active", state.pvpFormat === "ffa"); bFfa.disabled = !state.isHost; }
    if (selMap) { selMap.value = state.mapId; selMap.disabled = !state.isHost; }

    const bStart = document.getElementById("btn-lan-start-match");
    const waitHint = document.getElementById("lan-client-wait-hint");
    if (bStart) bStart.classList.toggle("an", !state.isHost);
    if (waitHint) waitHint.classList.toggle("an", state.isHost);

    // 4 Slots
    const grid = document.getElementById("lan-slots-grid");
    if (grid) {
      grid.innerHTML = "";
      for (let i = 0; i < 4; i++) {
        const s = state.slots[i];
        const card = document.createElement("div");
        if (!s) {
          card.className = "lan-slot-card empty";
          card.innerHTML = `
            <div style="font-size:11px;font-weight:800;color:#64748b;">Slot ${i + 1} • Trống</div>
            ${state.isHost
              ? `<button type="button" class="lan-add-ai-btn" data-add-ai="${i}">➕ Thêm Máy (AI)</button>`
              : `<div style="font-size:11px;color:#475569;">Đang chờ người chơi...</div>`}
          `;
        } else {
          const isHostSlot = i === 0;
          const isMe = s.id === myId;
          const side = s.teamSide || (i % 2 === 0 ? "red" : "blue");
          let cls = "lan-slot-card";
          if (isHostSlot) cls += " is-host";
          if (isMe) cls += " is-me";
          if (state.mode === "pvp" && state.pvpFormat === "2v2") cls += (side === "red" ? " team-red" : " team-blue");
          card.className = cls;

          const roleLabel = isHostSlot ? "👑 Chủ phòng" : (s.isAI ? "🤖 Máy (AI)" : `🎮 Người chơi ${i + 1}`);
          const roleCls = isHostSlot ? "host" : (s.isAI ? "ai" : "");
          const platLabel = (s.platform && s.platform.label) || "💻 PC";
          const connInfo = formatConnBadge(s, isHostSlot);
          const lead = s.lead || { ten: "Pokémon", cap: 1, id: "ho_lua" };

          card.innerHTML = `
            <div class="lan-slot-top-row">
              <span class="lan-slot-role ${roleCls}">${roleLabel}</span>
              ${state.isHost && !isHostSlot ? `<button type="button" class="lan-slot-kick-btn" data-kick-slot="${i}">🚫 Đuổi</button>` : ""}
            </div>
            <div class="lan-slot-3d-wrap">
              <canvas id="lan-slot-3d-cv-${i}" class="lan-slot-3d-cv" width="120" height="96"></canvas>
              <div class="lan-slot-lead-mini" id="lan-slot-lead-ico-${i}"></div>
            </div>
            <div class="lan-slot-name">${escHtml(s.trainerName || s.name)}${isMe ? " (Bạn)" : ""}</div>
            ${!s.isAI && s.accountId ? `<div class="lan-acc-id-pill" style="font-size:9px;">🆔 ${escHtml(formatShortAccountId(s.accountId, 13))}</div>` : ""}
            <div class="lan-slot-meta-row">
              <span class="lan-platform-pill ${s.isAI ? "ai" : ""}">${escHtml(platLabel)}</span>
              <span class="lan-conn-pill ${connInfo.cls}" data-ping-slot="${i}">${escHtml(connInfo.text)}</span>
            </div>
            <div class="lan-slot-lead-txt">⭐ ${escHtml(lead.ten)} Lv.${lead.cap} (${(s.team && s.team.length) || 1})</div>
            ${state.mode === "pvp" && state.pvpFormat === "2v2"
              ? `<button type="button" class="lan-slot-team-btn ${side}" data-swap-team="${i}">${side === "red" ? "🔴 Đội Đỏ" : "🔵 Đội Xanh"}</button>`
              : ""}
          `;
        }
        grid.appendChild(card);

        if (s && s.lead) {
          const icoEl = document.getElementById("lan-slot-lead-ico-" + i);
          if (icoEl && typeof ganBieuTuongQuaiVaoKhung === "function") {
            try { ganBieuTuongQuaiVaoKhung(icoEl, s.lead); } catch (_) {}
          }
        }
      }

      // Bind Host slot buttons
      grid.querySelectorAll("[data-add-ai]").forEach(btn => {
        btn.onclick = () => {
          if (!state.isHost) return;
          const idx = Number(btn.getAttribute("data-add-ai"));
          if (state.slots[idx]) return;
          safeSfx("ting");
          const ai = buildAiProfile(idx);
          state.slots[idx] = ai;
          pushLobbyChat("Hệ thống", `🤖 Đã thêm ${ai.name} vào Slot ${idx + 1}.`);
          broadcastToAll(getLobbySyncPayload());
          renderLobbyModal();
          announceRoomToDiscovery();
        };
      });

      grid.querySelectorAll("[data-kick-slot]").forEach(btn => {
        btn.onclick = () => {
          if (!state.isHost) return;
          const idx = Number(btn.getAttribute("data-kick-slot"));
          const target = state.slots[idx];
          if (!target || idx === 0) return;
          safeSfx("bam_nut");
          if (!target.isAI) {
            sendToPeer(target.id, { type: "kicked" });
            const entry = state.clientConns.get(target.id);
            if (entry) { try { if (entry.conn) entry.conn.close(); } catch (_) {} state.clientConns.delete(target.id); }
          }
          state.slots[idx] = null;
          pushLobbyChat("Hệ thống", `🚫 Đã mời ${target.name} ra khỏi phòng.`);
          broadcastToAll(getLobbySyncPayload());
          renderLobbyModal();
          announceRoomToDiscovery();
        };
      });

      grid.querySelectorAll("[data-swap-team]").forEach(btn => {
        btn.onclick = () => {
          if (!state.isHost) return;
          const idx = Number(btn.getAttribute("data-swap-team"));
          if (!state.slots[idx]) return;
          safeSfx("bam_nut");
          state.slots[idx].teamSide = (state.slots[idx].teamSide === "red") ? "blue" : "red";
          broadcastToAll(getLobbySyncPayload());
          renderLobbyModal();
        };
      });
    }

    renderLobbyChat();
  }

  function renderLobbyChat() {
    const el = document.getElementById("lan-lobby-chat-log");
    if (!el) return;
    el.innerHTML = state.lobbyChat.map(c => `<div><strong style="color:#7dd3fc;">${escHtml(c.name)}:</strong> ${escHtml(c.text)}</div>`).join("");
    el.scrollTop = el.scrollHeight;
  }

  function refreshLivePingBadges() {
    if (state.phase === "lobby") {
      const elTrans = document.getElementById("lan-lobby-transport");
      if (elTrans) {
        const sig = getRoomSignalSummary();
        elTrans.textContent = sig.label;
        elTrans.className = "lan-transport-tag" + (sig.cls ? " " + sig.cls : "");
      }
      for (let i = 0; i < 4; i++) {
        const s = state.slots[i];
        const badge = document.querySelector(`[data-ping-slot="${i}"]`);
        if (!s || !badge) continue;
        const info = formatConnBadge(s, i === 0);
        badge.textContent = info.text;
        badge.className = "lan-conn-pill " + info.cls;
      }
    } else if (state.phase === "coop") {
      updateIngameHud();
    }
  }

  function updateIngameHud() {
    if (state.phase !== "coop") return;
    const info = document.getElementById("lan-hud-room-info");
    const count = state.slots.filter(Boolean).length;
    const sig = getRoomSignalSummary();
    const pingVal = state.isHost ? 0 : Math.max(0, Math.round(state.myPingMs || 0));
    const pingText = state.reconnecting ? "🔄 Reconnecting..." : `Ping: ${pingVal} ms`;
    if (info) info.textContent = `🌐 ${state.roomCode} • 👥 ${count}/4 • ${pingText} • ${sig.label}`;

    const bar = document.getElementById("lan-coop-boss-bar");
    const bName = document.getElementById("lan-hud-boss-name");
    const bHp = document.getElementById("lan-hud-boss-hp");
    const bFill = document.getElementById("lan-hud-boss-fill");
    if (bar && state.raidBoss) {
      bar.classList.remove("an");
      const pct = Math.max(0, Math.min(100, (state.raidBoss.hp / Math.max(1, state.raidBoss.hpMax)) * 100));
      if (bName) bName.textContent = state.raidBoss.alive ? `👹 ${state.raidBoss.name} (Đợt ${state.raidBoss.wave})` : `🏆 Đã hạ ${state.raidBoss.name}!`;
      if (bHp) bHp.textContent = `${Math.max(0, Math.ceil(state.raidBoss.hp))}/${Math.ceil(state.raidBoss.hpMax)}`;
      if (bFill) bFill.style.width = pct.toFixed(1) + "%";
    } else if (bar) {
      bar.classList.add("an");
    }
  }

  function openRaidBossModal() {
    if (state.phase !== "coop") return;
    if (!state.raidBoss) {
      safeToast("Chưa có Trùm Boss Hợp Cảnh trên bản đồ.");
      return;
    }
    if (typeof tamDungVongLap3D === "function") tamDungVongLap3D();
    document.getElementById("modal-lan-boss")?.classList.remove("an");
    renderRaidBossModal();
  }

  function renderRaidBossModal() {
    const b = state.raidBoss;
    if (!b) return;
    const elTitle = document.getElementById("lan-boss-modal-title");
    const elName = document.getElementById("lan-boss-name");
    const elSub = document.getElementById("lan-boss-sub");
    const elFill = document.getElementById("lan-boss-modal-hp-fill");
    const elHpTxt = document.getElementById("lan-boss-modal-hp-txt");
    const elAv = document.getElementById("lan-boss-avatar");
    const elFeed = document.getElementById("lan-raid-feed");
    const elMoves = document.getElementById("lan-boss-moves");
    const elLead = document.getElementById("lan-boss-my-lead");
    const elVic = document.getElementById("lan-boss-victory-actions");
    const bNext = document.getElementById("btn-lan-next-boss-wave");

    if (elTitle) elTitle.textContent = `👹 Trùm Boss Hợp Cảnh • Đợt ${b.wave}`;
    if (elName) elName.textContent = `${b.name} (Lv.${b.cap})`;
    if (elSub) elSub.textContent = b.alive ? "Máu chung đồng bộ thời gian thực giữa tất cả người chơi!" : "🏆 ĐÃ BỊ TIÊU DIỆT! Phần thưởng đã chia về file Save!";
    const pct = Math.max(0, Math.min(100, (b.hp / Math.max(1, b.hpMax)) * 100));
    if (elFill) elFill.style.width = pct.toFixed(1) + "%";
    if (elHpTxt) elHpTxt.textContent = `${Math.max(0, Math.ceil(b.hp))} / ${Math.ceil(b.hpMax)} HP (${Math.round(pct)}%)`;

    if (elAv && typeof ganBieuTuongQuaiVaoKhung === "function") {
      try {
        const dlB = (typeof DU_LIEU_QUAI !== "undefined" && DU_LIEU_QUAI[b.speciesId]) ? DU_LIEU_QUAI[b.speciesId] : {};
        ganBieuTuongQuaiVaoKhung(elAv, {
          id: b.speciesId,
          ten: b.name || dlB.ten || "Trùm Boss",
          emoji: dlB.emoji || "👹",
          laAnhKim: true,
          saoThucTinh: 5
        });
      } catch (_) {}
    }
    if (elFeed) {
      elFeed.innerHTML = state.raidLogs.slice(-10).map(line => `<div>${escHtml(line)}</div>`).join("");
      elFeed.scrollTop = elFeed.scrollHeight;
    }

    const lead = (typeof layQuaiDangDau === "function") ? layQuaiDangDau() : null;
    if (elLead && lead) {
      elLead.textContent = `🛡️ Đang ra trận: ${lead.ten} (Lv.${lead.cap}) • HP ${lead.hpHienTai}/${lead.hpToiDa}`;
    }

    if (elVic) elVic.classList.toggle("an", b.alive);
    if (bNext) bNext.classList.toggle("an", !state.isHost);

    if (elMoves) {
      elMoves.innerHTML = "";
      if (b.alive && lead) {
        const chieuList = (Array.isArray(lead.chieu) && lead.chieu.length) ? lead.chieu : ["huc"];
        chieuList.forEach(cid => {
          const cm = (typeof DU_LIEU_CHIEU !== "undefined" && DU_LIEU_CHIEU[cid]) ? DU_LIEU_CHIEU[cid] : { ten: "Tấn công", he: "thuong", sucManh: 45 };
          const h = (typeof DU_LIEU_HE !== "undefined" && DU_LIEU_HE[cm.he]) ? DU_LIEU_HE[cm.he] : { icon: "⭐", mau: "#38bdf8", ten: "Thường" };
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "lan-move-btn";
          btn.style.background = `linear-gradient(135deg, ${h.mau}, #0f172a)`;
          btn.disabled = performance.now() < state.localAttackReadyAt;
          btn.innerHTML = `<span>${h.icon} ${escHtml(cm.ten)}</span><span style="font-size:10px;opacity:0.86;">SM ${cm.sucManh || 0} • ${h.ten}</span>`;
          btn.onclick = () => localStrikeRaidBoss(cid);
          elMoves.appendChild(btn);
        });
      }
    }
  }

  function renderPvpModal() {
    const pvp = state.pvp;
    if (!pvp) return;
    const elTitle = document.getElementById("lan-pvp-title");
    if (elTitle) elTitle.textContent = (pvp.format === "2v2" ? "⚔️ Đấu Đội 2v2" : "🔥 Hỗn Chiến LAN") + ` • Lượt ${pvp.turn}`;

    const me = pvp.combatants.find(c => c.id === myId);
    const enemies = pvp.combatants.filter(c => c.alive && me && isEnemyCombatant(me, c));
    if (!state.pvpTargetId || !enemies.some(e => e.id === state.pvpTargetId)) {
      state.pvpTargetId = enemies[0] ? enemies[0].id : null;
    }

    const grid = document.getElementById("lan-pvp-grid");
    if (grid) {
      grid.innerHTML = "";
      pvp.combatants.forEach(c => {
        const mon = c.team[c.activeIdx] || c.team[0];
        const card = document.createElement("div");
        const isEnemy = me && isEnemyCombatant(me, c) && c.alive;
        const isTarget = isEnemy && state.pvpTargetId === c.id;
        let cls = "lan-pvp-fighter";
        if (pvp.format === "2v2") cls += (c.teamSide === "red" ? " team-red" : " team-blue");
        if (!c.alive) cls += " fainted";
        if (isEnemy && me && me.alive && !me.ready && !pvp.finished) cls += " selectable";
        if (isTarget) cls += " is-target";
        card.className = cls;
        card.setAttribute("data-pvp-cid", c.id);

        const aliveMons = c.team.filter(m => m && m.hpHienTai > 0).length;
        const pct = mon ? Math.max(0, Math.round((mon.hpHienTai / Math.max(1, mon.hpToiDa)) * 100)) : 0;
        const sideBadge = pvp.format === "2v2" ? (c.teamSide === "red" ? "🔴" : "🔵") : "🔥";
        const readyBadge = pvp.finished ? "" : (!c.alive ? "💀" : (c.ready ? "✅" : "⏳"));

        card.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;font-size:10.5px;font-weight:900;color:#e2e8f0;margin-bottom:4px;">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${sideBadge} ${escHtml(c.name)}${c.id === myId ? " (Bạn)" : ""}</span>
            <span>${readyBadge} ${aliveMons}/${c.team.length}</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <div class="khung-emoji sieu-nho" id="lan-pvp-ico-${escHtml(c.id)}" style="border-color:${c.teamSide === "red" ? "#f87171" : "#38bdf8"};"></div>
            <div style="flex:1;min-width:0;">
              <div style="font-size:12px;font-weight:900;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${mon ? escHtml(mon.ten) : "-"}</div>
              <div style="font-size:10px;color:#93c5fd;">Lv.${mon ? mon.cap : 1} ${isTarget ? "• 🎯 MỤC TIÊU" : ""}</div>
            </div>
          </div>
          <div class="khung-thanh-mau mong" style="margin-top:5px;"><div class="thanh-mau" style="width:${pct}%;background:${pct > 50 ? "#22c55e" : (pct > 25 ? "#f59e0b" : "#ef4444")};"></div></div>
          <div style="font-size:10px;color:#cbd5e1;margin-top:2px;">HP ${mon ? Math.max(0, Math.ceil(mon.hpHienTai)) : 0}/${mon ? Math.ceil(mon.hpToiDa) : 0}</div>
        `;
        if (isEnemy && me && me.alive && !me.ready && !pvp.finished) {
          card.onclick = () => {
            safeSfx("bam_nut");
            state.pvpTargetId = c.id;
            renderPvpModal();
          };
        }
        grid.appendChild(card);

        if (mon) {
          const ico = document.getElementById("lan-pvp-ico-" + c.id);
          if (ico && typeof ganBieuTuongQuaiVaoKhung === "function") {
            try { ganBieuTuongQuaiVaoKhung(ico, mon); } catch (_) {}
          }
        }
      });
    }

    const logEl = document.getElementById("lan-pvp-log");
    if (logEl) {
      logEl.innerHTML = pvp.logs.map(l => `<div>${escHtml(l)}</div>`).join("");
      logEl.scrollTop = logEl.scrollHeight;
    }

    const ctrl = document.getElementById("lan-pvp-controls");
    const endBox = document.getElementById("lan-pvp-end-actions");
    const forfeitBtn = document.getElementById("btn-lan-pvp-forfeit");
    const rematchBtn = document.getElementById("btn-lan-pvp-rematch");

    if (pvp.finished) {
      if (ctrl) ctrl.classList.add("an");
      if (endBox) endBox.classList.remove("an");
      if (forfeitBtn) forfeitBtn.classList.add("an");
      if (rematchBtn) rematchBtn.classList.toggle("an", !state.isHost);
      const pr = document.getElementById("lan-pvp-prompt");
      if (pr) pr.textContent = pvp.winnerText;
      return;
    }

    if (ctrl) ctrl.classList.remove("an");
    if (endBox) endBox.classList.add("an");
    if (forfeitBtn) forfeitBtn.classList.remove("an");

    const elPrompt = document.getElementById("lan-pvp-prompt");
    const elMoves = document.getElementById("lan-pvp-moves");
    const elSw = document.getElementById("lan-pvp-switch-row");

    if (!me || !me.alive) {
      if (elPrompt) elPrompt.textContent = "💀 Đội hình của bạn đã gục — Đang theo dõi đồng đội chiến đấu...";
      if (elMoves) elMoves.innerHTML = "";
      if (elSw) elSw.innerHTML = "";
      return;
    }
    if (me.ready) {
      if (elPrompt) elPrompt.textContent = "✅ Đã gửi lệnh! Đang chờ các người chơi khác chọn chiêu...";
      if (elMoves) elMoves.innerHTML = "";
      if (elSw) elSw.innerHTML = "";
      return;
    }

    const myMon = me.team[me.activeIdx];
    const targetObj = pvp.combatants.find(x => x.id === state.pvpTargetId);
    if (elPrompt) {
      elPrompt.textContent = `⚡ Chọn chiêu cho ${myMon ? myMon.ten : "Pokémon"} ➔ Mục tiêu: ${targetObj ? targetObj.name : "Tự chọn"} (chạm thẻ đối thủ để đổi mục tiêu):`;
    }

    if (elMoves && myMon) {
      elMoves.innerHTML = "";
      (myMon.chieu || ["huc"]).forEach(cid => {
        const cm = (typeof DU_LIEU_CHIEU !== "undefined" && DU_LIEU_CHIEU[cid]) ? DU_LIEU_CHIEU[cid] : { ten: "Tấn công", he: "thuong", sucManh: 45 };
        const h = (typeof DU_LIEU_HE !== "undefined" && DU_LIEU_HE[cm.he]) ? DU_LIEU_HE[cm.he] : { icon: "⭐", mau: "#38bdf8", ten: "Thường" };
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "lan-move-btn";
        btn.style.background = `linear-gradient(135deg, ${h.mau}, #0f172a)`;
        btn.innerHTML = `<span>${h.icon} ${escHtml(cm.ten)}</span><span style="font-size:10px;opacity:0.86;">SM ${cm.sucManh || 0} • ${h.ten}</span>`;
        btn.onclick = () => {
          safeSfx("bam_nut");
          const act = { kind: "move", moveId: cid, targetId: state.pvpTargetId };
          if (state.isHost) hostProcessPvpAction(myId, act);
          else {
            me.ready = true;
            sendToHost({ type: "pvp_action", action: act });
            renderPvpModal();
          }
        };
        elMoves.appendChild(btn);
      });
    }

    if (elSw) {
      elSw.innerHTML = "";
      me.team.forEach((m, idx) => {
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "lan-pvp-switch-pill" + (idx === me.activeIdx ? " active" : "");
        pill.disabled = idx === me.activeIdx || m.hpHienTai <= 0;
        pill.textContent = `🔄 ${m.ten} (${Math.ceil(m.hpHienTai)}/${Math.ceil(m.hpToiDa)})`;
        pill.onclick = () => {
          safeSfx("bam_nut");
          const act = { kind: "switch", switchIdx: idx };
          if (state.isHost) hostProcessPvpAction(myId, act);
          else {
            me.ready = true;
            sendToHost({ type: "pvp_action", action: act });
            renderPvpModal();
          }
        };
        elSw.appendChild(pill);
      });
    }
  }

  // ==================== V140: P2P PROXIMITY PVP 3V3, POKÉMON TRADING & BRIDGE RACE SYNC ====================
  function sendDirectOrRelayV140(targetId, inner) {
    if (!targetId || !inner) return;
    if (state.isHost) {
      sendToPeer(targetId, { type: "p2p_direct_deliver", fromId: myId, inner: { ...inner, fromId: myId } });
    } else {
      sendToHost({ type: "p2p_direct_relay", targetId: targetId, inner: { ...inner, fromId: myId } });
    }
  }

  function snapshotMonV140(q) {
    if (!q || !q.id) return null;
    const base = (typeof DU_LIEU_QUAI !== "undefined" && DU_LIEU_QUAI[q.id]) ? DU_LIEU_QUAI[q.id] : null;
    const moves = (Array.isArray(q.chieu) && q.chieu.length) ? q.chieu.slice(0, 4) : (base && base.chieuCoBan ? base.chieuCoBan.slice(0, 4) : ["dam_manh"]);
    return {
      id: q.id,
      ten: q.ten || (base ? base.ten : q.id),
      he: q.he || (base ? base.he : "thuong"),
      cap: Math.max(1, Math.floor(Number(q.cap) || 1)),
      isShiny: Boolean(q.laAnhKim || q.isShiny),
      hpMax: Math.max(20, Math.floor(Number(q.hpToiDa) || 60)),
      hp: Math.max(1, Math.floor(Number(q.hpToiDa) || 60)),
      tc: Math.max(10, Math.floor(Number(q.tanCong) || 20)),
      pt: Math.max(8, Math.floor(Number(q.phongThu) || 16)),
      td: Math.max(8, Math.floor(Number(q.tocDo) || 16)),
      chieu: moves,
      nature: q.nature || "can_bang",
      ivs: q.ivs ? { ...q.ivs } : { hp: 15, tc: 15, pt: 15, td: 15 },
      isAwakened: Boolean(q.isAwakened)
    };
  }

  function buildMy3v3TeamV140() {
    const raw = (typeof TRANG_THAI !== "undefined" && Array.isArray(TRANG_THAI.doiHinh))
      ? TRANG_THAI.doiHinh.filter(q => q && !q.isEgg).slice(0, 3)
      : [];
    const team = raw.map(snapshotMonV140).filter(Boolean);
    if (team.length === 0) {
      team.push({ id: "ho_lua", ten: "Hổ Lửa", he: "lua", cap: 5, isShiny: false, hpMax: 72, hp: 72, tc: 24, pt: 18, td: 20, chieu: ["phun_lua", "cao_manh"] });
    }
    return team;
  }

  function getTargetPeerInfoV140(targetId) {
    const sl = state.slots.find(s => s && s.id === targetId);
    if (sl) return sl;
    const ent = state.remoteEntities.get(targetId);
    return ent ? (ent.member || { id: targetId, name: "Người chơi", isAI: false, team: [] }) : null;
  }

  function openPlayerMenuV140(targetMember) {
    if (!targetMember || !targetMember.id) return;
    injectLanDom();
    state.interactTarget = targetMember;
    if (typeof tamDungVongLap3D === "function") tamDungVongLap3D();
    const title = document.getElementById("lan-pmenu-title");
    const sub = document.getElementById("lan-pmenu-sub");
    const pickerWrap = document.getElementById("lan-pmenu-picker-wrap");
    const name = targetMember.trainerName || targetMember.name || "Người chơi";
    if (title) title.textContent = `🤝 Tương tác với ${name}`;
    if (sub) sub.textContent = targetMember.isAI
      ? "🤖 Đồng đội AI sẵn sàng nhận Thách Đấu PvP 3v3 & Trao Đổi Pokémon ngay lập tức!"
      : "🌐 Gửi lời mời trực tiếp qua WebRTC P2P tới người chơi này:";
    if (pickerWrap) {
      const others = state.slots.filter(s => s && s.id !== myId);
      if (others.length > 1) {
        pickerWrap.classList.remove("an");
        pickerWrap.innerHTML = `<div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center;">` + others.map(o => `
          <button type="button" class="lan-mini-btn" data-pick-peer="${escHtml(o.id)}" style="${o.id === targetMember.id ? "border-color:#fde047;color:#fde047;" : ""}">
            ${o.isAI ? "🤖 " : "🎮 "}${escHtml(o.trainerName || o.name)}
          </button>
        `).join("") + `</div>`;
        pickerWrap.querySelectorAll("[data-pick-peer]").forEach(b => {
          b.onclick = () => {
            const p = getTargetPeerInfoV140(b.getAttribute("data-pick-peer"));
            if (p) openPlayerMenuV140(p);
          };
        });
      } else {
        pickerWrap.classList.add("an");
      }
    }
    document.getElementById("modal-lan-player-menu")?.classList.remove("an");
  }

  function openNearestOrFirstPlayerMenuV140() {
    if (state.phase !== "coop") {
      safeToast("🌐 Hãy vào Phòng Chơi Chung (Chế độ Hợp Cảnh) để tương tác PvP 3v3 & Trao Đổi!");
      return;
    }
    let best = null, bestD = Infinity;
    const px = (typeof TRANG_THAI !== "undefined" && TRANG_THAI.viTri3D) ? TRANG_THAI.viTri3D.x : 0;
    const pz = (typeof TRANG_THAI !== "undefined" && TRANG_THAI.viTri3D) ? TRANG_THAI.viTri3D.z : 0;
    state.remoteEntities.forEach(ent => {
      if (!ent || !ent.member) return;
      const d = Math.hypot((ent.x || 0) - px, (ent.z || 0) - pz);
      if (d < bestD) { bestD = d; best = ent.member; }
    });
    if (!best) best = state.slots.find(s => s && s.id !== myId) || null;
    if (!best) {
      safeToast("📡 Chưa có người chơi hoặc đồng đội nào khác trong phòng!");
      return;
    }
    openPlayerMenuV140(best);
  }

  function sendP2PInviteV140(kind) {
    const target = state.interactTarget;
    if (!target || !target.id) return;
    document.getElementById("modal-lan-player-menu")?.classList.add("an");
    const myProf = buildMyProfile();
    const myName = myProf.trainerName || myProf.name || "Huấn luyện viên";
    safeSfx("bam_nut");

    if (target.isAI) {
      if (kind === "duel3v3") {
        const oppTeam = (Array.isArray(target.team) && target.team.length ? target.team : buildMy3v3TeamV140())
          .slice(0, 3).map(snapshotMonV140).filter(Boolean);
        startDuel3v3SessionV140(target.id, target.trainerName || target.name, true, buildMy3v3TeamV140(), oppTeam, true);
      } else {
        const aiPool = (Array.isArray(target.team) && target.team.length ? target.team : [{ id: "cao_dien", ten: "Cáo Điện", cap: 12, he: "dien" }]);
        const aiMon = snapshotMonV140(aiPool[Math.floor(Math.random() * aiPool.length)]);
        startTradeSessionV140(target.id, target.trainerName || target.name, true, aiMon);
      }
      return;
    }

    const packet = {
      kind: kind === "duel3v3" ? "duel3v3_invite" : "trade_invite",
      fromName: myName,
      team: kind === "duel3v3" ? buildMy3v3TeamV140() : undefined
    };
    sendDirectOrRelayV140(target.id, packet);
    safeToast(kind === "duel3v3"
      ? `⚔️ Đã gửi lời mời Đấu PvP 3v3 tới ${target.trainerName || target.name}!`
      : `🔄 Đã gửi lời mời Trao Đổi Pokémon tới ${target.trainerName || target.name}!`);
    if (typeof TRANG_THAI !== "undefined" && TRANG_THAI.manHienTai === "ban_do" && typeof batVongLap3D === "function") batVongLap3D();
  }

  function respondP2PInviteV140(accepted) {
    const inv = state.pendingInvite;
    state.pendingInvite = null;
    document.getElementById("modal-lan-p2p-invite")?.classList.add("an");
    if (!inv) return;
    const myProf = buildMyProfile();
    const myName = myProf.trainerName || myProf.name || "Huấn luyện viên";
    if (!accepted) {
      safeSfx("bam_nut");
      sendDirectOrRelayV140(inv.fromId, { kind: inv.type === "duel3v3" ? "duel3v3_decline" : "trade_decline", fromName: myName });
      if (typeof TRANG_THAI !== "undefined" && TRANG_THAI.manHienTai === "ban_do" && typeof batVongLap3D === "function") batVongLap3D();
      return;
    }
    safeSfx("ting");
    if (inv.type === "duel3v3") {
      const myTeam = buildMy3v3TeamV140();
      sendDirectOrRelayV140(inv.fromId, { kind: "duel3v3_accept", fromName: myName, team: myTeam });
      startDuel3v3SessionV140(inv.fromId, inv.fromName, false, myTeam, inv.team || buildMy3v3TeamV140(), false);
    } else {
      sendDirectOrRelayV140(inv.fromId, { kind: "trade_accept", fromName: myName });
      startTradeSessionV140(inv.fromId, inv.fromName, false, null);
    }
  }

  function startDuel3v3SessionV140(oppId, oppName, isAI, myTeam, oppTeam, amAuthority) {
    injectLanDom();
    if (typeof tamDungVongLap3D === "function") tamDungVongLap3D();
    state.duel3v3 = {
      oppId: oppId,
      oppName: oppName || "Đối thủ",
      isAI: Boolean(isAI),
      amAuthority: Boolean(amAuthority),
      turn: 1,
      myTeam: myTeam.slice(0, 3).map(m => ({ ...m, hp: m.hpMax })),
      oppTeam: oppTeam.slice(0, 3).map(m => ({ ...m, hp: m.hpMax })),
      myIdx: 0,
      oppIdx: 0,
      myAction: null,
      oppAction: null,
      finished: false,
      logs: [`⚔️ Trận Đấu Tay Đôi PvP 3v3 với ${oppName || "Đối thủ"} bắt đầu!`]
    };
    if (typeof window.AudioEngine !== "undefined" && window.AudioEngine.playBgm) {
      window.AudioEngine.playBgm("battle_pvp");
    }
    document.getElementById("modal-lan-duel-3v3")?.classList.remove("an");
    renderDuel3v3ModalV140();
  }

  function calcDuelDamageV140(atkMon, defMon, moveId) {
    const mv = (typeof DU_LIEU_CHIEU !== "undefined" && DU_LIEU_CHIEU[moveId]) ? DU_LIEU_CHIEU[moveId] : { ten: "Tấn công", he: atkMon.he || "thuong", sucManh: 45 };
    const heSo = (typeof tinhHeSoKhacHe === "function") ? tinhHeSoKhacHe(mv.he, defMon.he) : 1.0;
    const isCrit = Math.random() < 0.14;
    const stab = (mv.he === atkMon.he) ? 1.15 : 1.0;
    const base = Math.max(8, ((mv.sucManh || 45) * (atkMon.tc / Math.max(10, defMon.pt))) * 0.48);
    const dmg = Math.max(4, Math.round(base * heSo * stab * (isCrit ? 1.5 : 1.0) * (0.92 + Math.random() * 0.16)));
    return { dmg, heSo, isCrit, moveName: mv.ten || moveId, moveType: mv.he || "thuong" };
  }

  function triggerDuelVfxV140(moveType, hitSide) {
    const arena = document.getElementById("lan-duel-arena");
    const vfx = document.getElementById("lan-duel-vfx");
    if (arena) {
      arena.classList.remove("shake-v140");
      void arena.offsetWidth;
      arena.classList.add("shake-v140");
      setTimeout(() => arena.classList.remove("shake-v140"), 360);
    }
    if (vfx) {
      const cls = ["lua", "nuoc", "dien", "co"].includes(moveType) ? ("flash-" + moveType) : "flash-default";
      vfx.className = "lan-duel-vfx-v140 " + cls;
      setTimeout(() => { if (vfx) vfx.className = "lan-duel-vfx-v140"; }, 280);
    }
    const card = document.getElementById(hitSide === "opp" ? "lan-duel-card-opp" : "lan-duel-card-me");
    if (card) {
      card.classList.remove("hit-flash");
      void card.offsetWidth;
      card.classList.add("hit-flash");
      setTimeout(() => card.classList.remove("hit-flash"), 340);
    }
    if (typeof window.AudioEngine !== "undefined" && typeof window.AudioEngine.playMoveSFX === "function") {
      window.AudioEngine.playMoveSFX(moveType || "thuong", "pvp_" + (moveType || "thuong"));
    } else {
      safeSfx("danh_thuong");
    }
  }

  function pickAiDuelActionV140(d) {
    const oppMon = d.oppTeam[d.oppIdx];
    const moves = (oppMon && Array.isArray(oppMon.chieu) && oppMon.chieu.length) ? oppMon.chieu : ["dam_manh"];
    return { kind: "move", moveId: moves[Math.floor(Math.random() * moves.length)] };
  }

  function submitMyDuelActionV140(action) {
    const d = state.duel3v3;
    if (!d || d.finished || d.myAction) return;
    d.myAction = action;
    safeSfx("bam_nut");
    if (d.isAI) {
      d.oppAction = pickAiDuelActionV140(d);
      resolveDuel3v3TurnV140();
      return;
    }
    sendDirectOrRelayV140(d.oppId, { kind: "duel3v3_action", action: action });
    renderDuel3v3ModalV140();
    if (d.amAuthority && d.oppAction) {
      resolveDuel3v3TurnV140();
    }
  }

  function resolveDuel3v3TurnV140() {
    const d = state.duel3v3;
    if (!d || d.finished || !d.myAction || !d.oppAction) return;
    const events = [];
    const applySwitch = (side, idx) => {
      const team = side === "me" ? d.myTeam : d.oppTeam;
      if (team[idx] && team[idx].hp > 0) {
        if (side === "me") d.myIdx = idx; else d.oppIdx = idx;
        events.push({ text: `🔄 ${side === "me" ? "Bạn" : d.oppName} đổi sang ${team[idx].ten}!`, type: "thuong", hit: null });
      }
    };
    if (d.myAction.kind === "switch") applySwitch("me", d.myAction.idx);
    if (d.oppAction.kind === "switch") applySwitch("opp", d.oppAction.idx);

    const order = [];
    if (d.myAction.kind === "move") order.push("me");
    if (d.oppAction.kind === "move") order.push("opp");
    if (order.length === 2) {
      const sMe = (d.myTeam[d.myIdx] && d.myTeam[d.myIdx].td) || 15;
      const sOp = (d.oppTeam[d.oppIdx] && d.oppTeam[d.oppIdx].td) || 15;
      if (sOp > sMe || (sOp === sMe && Math.random() < 0.5)) order.reverse();
    }

    order.forEach(side => {
      const atk = side === "me" ? d.myTeam[d.myIdx] : d.oppTeam[d.oppIdx];
      const def = side === "me" ? d.oppTeam[d.oppIdx] : d.myTeam[d.myIdx];
      if (!atk || !def || atk.hp <= 0 || def.hp <= 0) return;
      const mvId = side === "me" ? d.myAction.moveId : d.oppAction.moveId;
      const res = calcDuelDamageV140(atk, def, mvId);
      def.hp = Math.max(0, def.hp - res.dmg);
      const effTxt = res.heSo > 1.05 ? " 🔥 Khắc hệ!" : (res.heSo < 0.95 ? " 🛡️ Giảm ST" : "");
      const critTxt = res.isCrit ? " 💥 CHÍ MẠNG!" : "";
      events.push({
        text: `${side === "me" ? "⚡ " : "🔺 "}${atk.ten} dùng ${res.moveName} gây ${res.dmg} ST lên ${def.ten}!${effTxt}${critTxt}`,
        type: res.moveType,
        hit: side === "me" ? "opp" : "me"
      });
      if (def.hp <= 0) {
        events.push({ text: `💫 ${def.ten} đã gục ngã!`, type: "thuong", hit: side === "me" ? "opp" : "me" });
        const defTeam = side === "me" ? d.oppTeam : d.myTeam;
        const nextIdx = defTeam.findIndex(m => m.hp > 0);
        if (nextIdx >= 0) {
          if (side === "me") d.oppIdx = nextIdx; else d.myIdx = nextIdx;
          events.push({ text: `➡️ ${side === "me" ? d.oppName : "Bạn"} tung ${defTeam[nextIdx].ten} ra sân!`, type: "thuong", hit: null });
        }
      }
    });

    const myAlive = d.myTeam.some(m => m.hp > 0);
    const oppAlive = d.oppTeam.some(m => m.hp > 0);
    let winner = null;
    if (!oppAlive) winner = "me";
    else if (!myAlive) winner = "opp";

    d.turn += 1;
    d.myAction = null;
    d.oppAction = null;

    if (!d.isAI) {
      // Đồng bộ kết quả lượt (lật góc nhìn cho đối phương)
      sendDirectOrRelayV140(d.oppId, {
        kind: "duel3v3_turn_sync",
        turn: d.turn,
        myTeam: d.oppTeam,
        oppTeam: d.myTeam,
        myIdx: d.oppIdx,
        oppIdx: d.myIdx,
        events: events.map(e => ({ ...e, hit: e.hit === "me" ? "opp" : (e.hit === "opp" ? "me" : null) })),
        winner: winner === "me" ? "opp" : (winner === "opp" ? "me" : null)
      });
    }
    applyDuelTurnPresentationV140(events, winner);
  }

  function applyDuelTurnPresentationV140(events, winner) {
    const d = state.duel3v3;
    if (!d) return;
    events.forEach((ev, idx) => {
      d.logs.push(ev.text);
      if (ev.hit) {
        setTimeout(() => triggerDuelVfxV140(ev.type, ev.hit), idx * 140);
      }
    });
    if (d.logs.length > 24) d.logs = d.logs.slice(-24);
    if (winner) {
      d.finished = true;
      if (winner === "me") {
        d.logs.push("🏆 CHIẾN THẮNG PvP 3v3! Nhận +450 🪙 Vàng & +80 🏅 BP!");
        if (typeof TRANG_THAI !== "undefined") {
          TRANG_THAI.vang = (TRANG_THAI.vang || 0) + 450;
          TRANG_THAI.battlePoints = (TRANG_THAI.battlePoints || 0) + 80;
          if (TRANG_THAI.thongKe) TRANG_THAI.thongKe.pvpWins = (TRANG_THAI.thongKe.pvpWins || 0) + 1;
          if (typeof capNhatThanhTrangThaiBanDo === "function") capNhatThanhTrangThaiBanDo();
          if (typeof capNhatMoHinhNhaCuaToi3D === "function") capNhatMoHinhNhaCuaToi3D();
        }
        if (typeof window.AudioEngine !== "undefined" && window.AudioEngine.playVictoryFanfare) window.AudioEngine.playVictoryFanfare();
        safeSave("pvp_3v3_win");
        safeToast("🏆 Thắng Đấu Tay Đôi PvP 3v3! +450 Vàng & +80 BP!");
      } else {
        d.logs.push(`💔 Bạn đã thua trước ${d.oppName}! Hãy luyện cấp thêm và tái đấu!`);
        safeSfx("bat_that_bai");
      }
    }
    renderDuel3v3ModalV140();
  }

  function renderDuel3v3ModalV140() {
    const d = state.duel3v3;
    if (!d) return;
    const elH = document.getElementById("lan-duel-header");
    const elSt = document.getElementById("lan-duel-turn-status");
    const elGrid = document.getElementById("lan-duel-vs-grid");
    const elLog = document.getElementById("lan-duel-log");
    const elMoves = document.getElementById("lan-duel-moves");
    const elSw = document.getElementById("lan-duel-switch-row");

    if (elH) elH.textContent = `⚔️ PvP 3v3: Bạn vs ${d.oppName}`;
    if (elSt) elSt.textContent = d.finished
      ? "🏁 Trận đấu đã kết thúc!"
      : (d.myAction ? `⏳ Đã chọn lệnh — đang chờ ${d.oppName}...` : `⚡ Lượt ${d.turn} • Chọn chiêu thức hoặc đổi Pokémon!`);

    const renderCard = (side, label, team, activeIdx) => {
      const m = team[activeIdx] || team[0];
      const pct = m ? Math.max(0, Math.min(100, Math.round((m.hp / Math.max(1, m.hpMax)) * 100))) : 0;
      const hpCls = pct <= 25 ? "low" : (pct <= 55 ? "mid" : "");
      const balls = team.map(x => x.hp > 0 ? "🔴" : "⚫").join("");
      return `
        <div id="lan-duel-card-${side}" class="lan-duel-card ${side}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
            <span style="font-size:11px;font-weight:800;color:${side === "me" ? "#7dd3fc" : "#fca5a5"};">${escHtml(label)}</span>
            <span class="lan-duel-balls">${balls}</span>
          </div>
          <div style="font-size:14px;font-weight:900;color:#fff;margin-top:3px;">${m && m.isShiny ? "✨ " : ""}${escHtml(m ? m.ten : "---")} <span style="font-size:11px;color:#fde047;">Lv.${m ? m.cap : 1}</span></div>
          <div class="lan-duel-hp-track"><div class="lan-duel-hp-fill ${hpCls}" style="width:${pct}%;"></div></div>
          <div style="font-size:10.5px;color:#cbd5e1;font-weight:700;">HP: ${m ? m.hp : 0}/${m ? m.hpMax : 0} • Hệ: ${escHtml(m ? m.he : "")}</div>
        </div>
      `;
    };
    if (elGrid) {
      elGrid.innerHTML = renderCard("me", "Bạn", d.myTeam, d.myIdx) + renderCard("opp", d.oppName, d.oppTeam, d.oppIdx);
    }
    if (elLog) {
      elLog.innerHTML = d.logs.slice(-6).map(l => `<div>${escHtml(l)}</div>`).join("");
      elLog.scrollTop = elLog.scrollHeight;
    }
    if (elMoves) {
      elMoves.innerHTML = "";
      const myMon = d.myTeam[d.myIdx];
      const typeBg = { lua: "#c2410c", nuoc: "#0369a1", co: "#15803d", dien: "#a16207", dat: "#78350f", thuong: "#475569" };
      if (!d.finished && myMon && myMon.hp > 0) {
        (myMon.chieu || ["dam_manh"]).slice(0, 4).forEach(mvId => {
          const mv = (typeof DU_LIEU_CHIEU !== "undefined" && DU_LIEU_CHIEU[mvId]) ? DU_LIEU_CHIEU[mvId] : { ten: mvId, he: "thuong", sucManh: 45 };
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "lan-move-btn";
          btn.style.background = typeBg[mv.he] || "#334155";
          btn.disabled = Boolean(d.myAction);
          btn.innerHTML = `<span>${escHtml(mv.ten)}</span><span style="font-size:10px;opacity:0.88;">Hệ ${escHtml(mv.he)} • SM ${mv.sucManh || 45}</span>`;
          btn.onclick = () => submitMyDuelActionV140({ kind: "move", moveId: mvId });
          elMoves.appendChild(btn);
        });
      }
    }
    if (elSw) {
      elSw.innerHTML = "";
      if (!d.finished) {
        d.myTeam.forEach((m, idx) => {
          const pill = document.createElement("button");
          pill.type = "button";
          pill.className = "lan-pvp-switch-pill" + (idx === d.myIdx ? " active" : "");
          pill.disabled = idx === d.myIdx || m.hp <= 0 || Boolean(d.myAction);
          pill.textContent = `🔄 ${m.ten} (${m.hp}/${m.hpMax})`;
          pill.onclick = () => submitMyDuelActionV140({ kind: "switch", idx: idx });
          elSw.appendChild(pill);
        });
      }
    }
  }

  function closeDuel3v3ModalV140(notifyPeer) {
    const d = state.duel3v3;
    if (d && notifyPeer && !d.isAI && !d.finished) {
      sendDirectOrRelayV140(d.oppId, { kind: "duel3v3_forfeit" });
    }
    state.duel3v3 = null;
    document.getElementById("modal-lan-duel-3v3")?.classList.add("an");
    if (typeof window.batNhacNenBanDo === "function") window.batNhacNenBanDo();
    if (typeof TRANG_THAI !== "undefined" && TRANG_THAI.manHienTai === "ban_do" && typeof batVongLap3D === "function") batVongLap3D();
  }

  // ===== TRAO ĐỔI POKÉMON TRỰC TIẾP P2P (TRADE) =====
  function startTradeSessionV140(oppId, oppName, isAI, aiPreOffer) {
    injectLanDom();
    if (typeof tamDungVongLap3D === "function") tamDungVongLap3D();
    state.trade = {
      oppId: oppId,
      oppName: oppName || "Bạn chơi",
      isAI: Boolean(isAI),
      myPick: null,      // { source: "party"|"pc", index: number, snap: {...} }
      oppOffer: aiPreOffer || null,
      myConfirmed: false,
      oppConfirmed: false,
      completed: false
    };
    document.getElementById("modal-lan-trade")?.classList.remove("an");
    renderTradeModalV140();
  }

  function selectMyTradeMonV140(source, index) {
    const tr = state.trade;
    if (!tr || tr.completed) return;
    const arr = source === "party" ? TRANG_THAI.doiHinh : TRANG_THAI.pcStorage;
    const q = arr && arr[index];
    if (!q || q.isEgg) return;
    tr.myPick = { source, index, snap: snapshotMonV140(q) };
    tr.myConfirmed = false;
    tr.oppConfirmed = false;
    safeSfx("bam_nut");
    if (!tr.isAI) {
      sendDirectOrRelayV140(tr.oppId, { kind: "trade_offer", offer: tr.myPick.snap });
    }
    renderTradeModalV140();
  }

  function confirmMyTradeOfferV140() {
    const tr = state.trade;
    if (!tr || tr.completed || !tr.myPick || !tr.oppOffer) return;
    tr.myConfirmed = true;
    safeSfx("ting");
    if (tr.isAI) {
      tr.oppConfirmed = true;
      executeLocalTradeSwapV140();
      return;
    }
    sendDirectOrRelayV140(tr.oppId, { kind: "trade_confirm", offer: tr.myPick.snap });
    renderTradeModalV140();
    if (tr.myConfirmed && tr.oppConfirmed) {
      executeLocalTradeSwapV140();
    }
  }

  function executeLocalTradeSwapV140() {
    const tr = state.trade;
    if (!tr || tr.completed || !tr.myPick || !tr.oppOffer) return;
    tr.completed = true;
    const srcArr = tr.myPick.source === "party" ? TRANG_THAI.doiHinh : TRANG_THAI.pcStorage;
    const receivedSnap = tr.oppOffer;
    let newMon = null;
    if (typeof taoQuai === "function" && DU_LIEU_QUAI && DU_LIEU_QUAI[receivedSnap.id]) {
      newMon = taoQuai(receivedSnap.id, Math.max(1, receivedSnap.cap || 1), Boolean(receivedSnap.isShiny));
      if (receivedSnap.nature && typeof DU_LIEU_TINH_CACH !== "undefined" && DU_LIEU_TINH_CACH[receivedSnap.nature]) newMon.nature = receivedSnap.nature;
      if (receivedSnap.ivs) newMon.ivs = { ...receivedSnap.ivs };
      newMon.isAwakened = Boolean(receivedSnap.isAwakened);
      if (typeof capNhatChiSoTheoCap === "function") capNhatChiSoTheoCap(newMon, true);
      newMon.hpHienTai = newMon.hpToiDa;
    }
    if (srcArr && srcArr[tr.myPick.index] && newMon) {
      srcArr.splice(tr.myPick.index, 1, newMon);
      if (typeof ghiNhanSoQuai === "function") ghiNhanSoQuai(newMon.id, true);
      if (newMon.laAnhKim && TRANG_THAI.soSuuTap && Array.isArray(TRANG_THAI.soSuuTap.anhKim) && !TRANG_THAI.soSuuTap.anhKim.includes(newMon.id)) {
        TRANG_THAI.soSuuTap.anhKim.push(newMon.id);
      }
      if (TRANG_THAI.thongKe) TRANG_THAI.thongKe.tradesDone = (TRANG_THAI.thongKe.tradesDone || 0) + 1;
      if (typeof capNhatThanhTrangThaiBanDo === "function") capNhatThanhTrangThaiBanDo();
      if (typeof capNhatQuaiDiTheo3D === "function") capNhatQuaiDiTheo3D();
      if (typeof capNhatMoHinhNhaCuaToi3D === "function") capNhatMoHinhNhaCuaToi3D();
      if (typeof StorageManager !== "undefined" && StorageManager.save) StorageManager.save("p2p_trade");
      else safeSave("p2p_trade");
      safeSfx(newMon.laAnhKim ? "shiny_sparkle" : "len_cap");
      safeToast(`🎉 Trao đổi thành công! Đã nhận ${newMon.laAnhKim ? "✨ " : ""}${newMon.ten} (Lv.${newMon.cap}) & cập nhật Sổ Quái!`);
    }
    closeTradeModalV140(false);
  }

  function renderTradeModalV140() {
    const tr = state.trade;
    if (!tr) return;
    const title = document.getElementById("lan-trade-title");
    const prev = document.getElementById("lan-trade-preview");
    const picker = document.getElementById("lan-trade-picker");
    const btnOk = document.getElementById("btn-lan-trade-confirm");
    if (title) title.textContent = `🔄 Trao Đổi Pokémon với ${tr.oppName}`;
    if (prev) {
      const box = (label, snap, confirmed) => `
        <div class="lan-trade-box ${confirmed ? "ready" : ""}">
          <div style="font-size:11px;font-weight:800;color:#7dd3fc;">${escHtml(label)}</div>
          <div style="font-size:14px;font-weight:900;color:#fff;margin:5px 0 3px;">
            ${snap ? `${snap.isShiny ? "✨ " : ""}${escHtml(snap.ten)}` : "<span style='color:#64748b;'>Chưa chọn...</span>"}
          </div>
          <div style="font-size:11px;color:#cbd5e1;">${snap ? `Lv.${snap.cap} • Hệ ${escHtml(snap.he)}` : "Đang chờ chọn Pokémon"}</div>
          <div style="font-size:11px;font-weight:800;margin-top:5px;color:${confirmed ? "#4ade80" : "#fde047"};">${confirmed ? "✅ Đã xác nhận" : "⏳ Chưa xác nhận"}</div>
        </div>
      `;
      prev.innerHTML = box("Của bạn", tr.myPick ? tr.myPick.snap : null, tr.myConfirmed) + box(tr.oppName, tr.oppOffer, tr.oppConfirmed);
    }
    if (picker) {
      picker.innerHTML = "";
      const entries = [];
      (TRANG_THAI.doiHinh || []).forEach((q, idx) => { if (q && !q.isEgg) entries.push({ source: "party", index: idx, q }); });
      (TRANG_THAI.pcStorage || []).forEach((q, idx) => { if (q && !q.isEgg) entries.push({ source: "pc", index: idx, q }); });
      entries.forEach(item => {
        const isSel = tr.myPick && tr.myPick.source === item.source && tr.myPick.index === item.index;
        const b = document.createElement("button");
        b.type = "button";
        b.className = "lan-trade-pick-btn" + (isSel ? " selected" : "");
        b.innerHTML = `<div style="font-weight:800;">${item.q.laAnhKim ? "✨ " : ""}${escHtml(item.q.ten)}</div><div style="font-size:10px;color:#cbd5e1;">Lv.${item.q.cap} • ${item.source === "party" ? "Đội hình" : "Kho PC"}</div>`;
        b.onclick = () => selectMyTradeMonV140(item.source, item.index);
        picker.appendChild(b);
      });
    }
    if (btnOk) {
      btnOk.disabled = !(tr.myPick && tr.oppOffer && !tr.myConfirmed);
      btnOk.textContent = tr.myConfirmed ? "⏳ Chờ đối phương xác nhận..." : "✅ Xác nhận Trao Đổi";
    }
  }

  function closeTradeModalV140(notifyPeer) {
    const tr = state.trade;
    if (tr && notifyPeer && !tr.isAI && !tr.completed) {
      sendDirectOrRelayV140(tr.oppId, { kind: "trade_cancel" });
    }
    state.trade = null;
    document.getElementById("modal-lan-trade")?.classList.add("an");
    if (typeof TRANG_THAI !== "undefined" && TRANG_THAI.manHienTai === "ban_do" && typeof batVongLap3D === "function") batVongLap3D();
  }

  function handleDirectP2PPacketV140(fromId, pkt) {
    if (!pkt || !pkt.kind) return;
    if (pkt.kind === "duel3v3_invite" || pkt.kind === "trade_invite") {
      injectLanDom();
      state.pendingInvite = {
        type: pkt.kind === "duel3v3_invite" ? "duel3v3" : "trade",
        fromId: fromId,
        fromName: pkt.fromName || "Người chơi",
        team: pkt.team || null
      };
      if (typeof tamDungVongLap3D === "function") tamDungVongLap3D();
      const tEl = document.getElementById("lan-p2p-invite-title");
      const bEl = document.getElementById("lan-p2p-invite-body");
      if (tEl) tEl.textContent = state.pendingInvite.type === "duel3v3" ? "⚔️ Lời Mời Đấu PvP 3v3!" : "🔄 Lời Mời Trao Đổi Pokémon!";
      if (bEl) bEl.innerHTML = state.pendingInvite.type === "duel3v3"
        ? `<strong>${escHtml(state.pendingInvite.fromName)}</strong> muốn thách đấu tay đôi <strong>PvP 3v3</strong> với bạn!`
        : `<strong>${escHtml(state.pendingInvite.fromName)}</strong> muốn <strong>Trao Đổi Pokémon</strong> trực tiếp với bạn!`;
      document.getElementById("modal-lan-p2p-invite")?.classList.remove("an");
      safeSfx("ting");
      return;
    }
    if (pkt.kind === "duel3v3_decline") { safeToast(`✖ ${pkt.fromName || "Đối thủ"} đã từ chối lời mời PvP 3v3.`); return; }
    if (pkt.kind === "trade_decline") { safeToast(`✖ ${pkt.fromName || "Bạn chơi"} đã từ chối lời mời Trao Đổi.`); return; }
    if (pkt.kind === "duel3v3_accept") {
      startDuel3v3SessionV140(fromId, pkt.fromName || "Đối thủ", false, buildMy3v3TeamV140(), pkt.team || buildMy3v3TeamV140(), true);
      return;
    }
    if (pkt.kind === "duel3v3_action" && state.duel3v3 && state.duel3v3.oppId === fromId) {
      state.duel3v3.oppAction = pkt.action;
      if (state.duel3v3.amAuthority && state.duel3v3.myAction) resolveDuel3v3TurnV140();
      else renderDuel3v3ModalV140();
      return;
    }
    if (pkt.kind === "duel3v3_turn_sync" && state.duel3v3 && state.duel3v3.oppId === fromId) {
      state.duel3v3.turn = pkt.turn || state.duel3v3.turn + 1;
      state.duel3v3.myTeam = pkt.myTeam || state.duel3v3.myTeam;
      state.duel3v3.oppTeam = pkt.oppTeam || state.duel3v3.oppTeam;
      state.duel3v3.myIdx = pkt.myIdx || 0;
      state.duel3v3.oppIdx = pkt.oppIdx || 0;
      state.duel3v3.myAction = null;
      state.duel3v3.oppAction = null;
      applyDuelTurnPresentationV140(pkt.events || [], pkt.winner || null);
      return;
    }
    if (pkt.kind === "duel3v3_forfeit" && state.duel3v3 && state.duel3v3.oppId === fromId) {
      applyDuelTurnPresentationV140([{ text: `🚪 ${state.duel3v3.oppName} đã rút lui khỏi trận PvP 3v3!`, type: "thuong", hit: null }], "me");
      return;
    }
    if (pkt.kind === "trade_accept") {
      startTradeSessionV140(fromId, pkt.fromName || "Bạn chơi", false, null);
      return;
    }
    if (pkt.kind === "trade_offer" && state.trade && state.trade.oppId === fromId) {
      state.trade.oppOffer = pkt.offer || null;
      state.trade.myConfirmed = false;
      state.trade.oppConfirmed = false;
      renderTradeModalV140();
      return;
    }
    if (pkt.kind === "trade_confirm" && state.trade && state.trade.oppId === fromId) {
      if (pkt.offer) state.trade.oppOffer = pkt.offer;
      state.trade.oppConfirmed = true;
      renderTradeModalV140();
      if (state.trade.myConfirmed && state.trade.oppConfirmed) executeLocalTradeSwapV140();
      return;
    }
    if (pkt.kind === "trade_cancel" && state.trade && state.trade.oppId === fromId) {
      safeToast(`✖ ${state.trade.oppName} đã hủy phiên Trao Đổi Pokémon.`);
      closeTradeModalV140(false);
    }
  }

  // ===== ĐỒNG BỘ MINI-GAME ĐUA XE CẦU VƯỢT BIỂN P2P =====
  function broadcastBridgeRaceStart(mapId, dir) {
    if (state.phase !== "coop") return;
    const myProf = buildMyProfile();
    const payload = { type: "bridge_race_start", mapId: mapId || state.mapId, dir: dir || "bac", starterName: myProf.trainerName || myProf.name || "Tay đua" };
    if (state.isHost) broadcastToAll(payload);
    else sendToHost(payload);
  }

  function broadcastBridgeRaceFinish(name, elapsedMs) {
    if (state.phase !== "coop") return;
    const payload = { type: "bridge_race_finish", name: name || "Tay đua", elapsedMs: elapsedMs || 0 };
    if (state.isHost) broadcastToAll(payload);
    else sendToHost(payload);
  }

  function onReceiveBridgeRaceStartV140(msg) {
    if (!msg || typeof TRANG_THAI === "undefined" || TRANG_THAI.manHienTai !== "ban_do") return;
    const dangLaiXe = Boolean(TRANG_THAI.xeHoi && TRANG_THAI.xeHoi.dangLaiXe && TRANG_THAI.xeHoi.activeCarId);
    safeToast(`🏁 ${msg.starterName || "Đồng đội"} vừa bấm còi xuất phát Đua Xe Cầu Biển (3 - 2 - 1 - GO!)`);
    if (dangLaiXe && typeof window.batDauDuaXeCauBienV140 === "function" && window.BRIDGE_RACE_V140 && !window.BRIDGE_RACE_V140.active && !window.BRIDGE_RACE_V140.countdownActive) {
      window.batDauDuaXeCauBienV140(null, true);
    }
  }

  function onReceiveBridgeRaceFinishV140(msg) {
    if (!msg) return;
    const sec = ((Number(msg.elapsedMs) || 0) / 1000).toFixed(2);
    if (window.BRIDGE_RACE_V140 && !window.BRIDGE_RACE_V140.finishedWinnerName) {
      window.BRIDGE_RACE_V140.finishedWinnerName = msg.name || "Tay đua";
    }
    safeToast(`🏁 ${msg.name || "Tay đua"} vừa cán đích Đua Xe Cầu Biển (${sec}s)!`);
  }

  // ==================== VÒNG LẶP 3D, MINIMAP & HOOKS TÍCH HỢP ====================
  function update3D(dt) {
    const now = performance.now();
    const t = (typeof TG3D !== "undefined" && TG3D.thoiGianChay) ? TG3D.thoiGianChay : (now / 1000);

    // 1) Hoạt ảnh chảo vệ tinh & sóng ăng-ten trên Quầy Chơi Chung LAN & Online
    if (state.kioskDish) {
      state.kioskDish.rotation.y = Math.sin(t * 0.75) * 0.85;
    }
    if (state.kioskWaves && state.kioskWaves.length) {
      state.kioskWaves.forEach(w => {
        const p = (t * 0.65 + (w.userData.phase || 0)) % 1;
        const sc = 1 + p * 3.8;
        w.scale.set(sc, sc, 1);
        w.position.y = 7.35 + p * 1.1;
        if (w.material) w.material.opacity = Math.max(0, (1 - p) * 0.75);
      });
    }

    if (state.phase !== "coop") return;

    // 2) Tối ưu băng thông 4G/Wi-Fi & pin: gửi tối đa 15 Hz (67ms) và CHỈ gửi khi nhân vật thực sự di chuyển / đổi hướng / dừng bước
    const elapsedSinceSend = now - state.lastPosSent;
    const shouldSendTick = (elapsedSinceSend >= POS_SEND_INTERVAL_MS);
    if (shouldSendTick && typeof TRANG_THAI !== "undefined" && TRANG_THAI.viTri3D) {
      const p = TRANG_THAI.viTri3D;
      const py = (typeof layDoCaoDiaHinh === "function") ? layDoCaoDiaHinh(p.x, p.z) : 0;
      const lead = (typeof layQuaiDangDau === "function") ? layQuaiDangDau() : null;
      const curLeadId = lead ? lead.id : "ho_lua";
      const moving = Boolean(
        (typeof TG3D !== "undefined" && TG3D.joystick && Math.hypot(TG3D.joystick.dx, TG3D.joystick.dy) > 0.1) ||
        (typeof TG3D !== "undefined" && TG3D.phimBam && (TG3D.phimBam.KeyW || TG3D.phimBam.KeyS || TG3D.phimBam.KeyA || TG3D.phimBam.KeyD || TG3D.phimBam.ArrowUp || TG3D.phimBam.ArrowDown || TG3D.phimBam.ArrowLeft || TG3D.phimBam.ArrowRight))
      );
      const prev = state.lastSentPosSnap;
      const dtSec = Math.max(0.05, elapsedSinceSend / 1000);
      const vx = prev ? Number(((p.x - prev.x) / dtSec).toFixed(2)) : 0;
      const vz = prev ? Number(((p.z - prev.z) / dtSec).toFixed(2)) : 0;
      const curCarDriving = Boolean(typeof TRANG_THAI !== "undefined" && TRANG_THAI.xeHoi && TRANG_THAI.xeHoi.dangLaiXe && TRANG_THAI.xeHoi.activeCarId);
      const curCarId = curCarDriving ? TRANG_THAI.xeHoi.activeCarId : "";
      const curBuddyObj = (typeof window.STYLE_BUDDY_RADIO_V230 !== "undefined" && window.STYLE_BUDDY_RADIO_V230.getSelectedBuddy) ? window.STYLE_BUDDY_RADIO_V230.getSelectedBuddy() : null;
      const curBuddyId = (curBuddyObj && curBuddyObj.id) ? curBuddyObj.id : curLeadId;

      const movedEnough = !prev
        || Math.abs(p.x - prev.x) > 0.02
        || Math.abs(p.z - prev.z) > 0.02
        || Math.abs((p.goc || 0) - prev.goc) > 0.04
        || moving !== prev.walking
        || curBuddyId !== prev.leadId
        || curCarId !== prev.carId
        || curCarDriving !== prev.carDriving;

      if (movedEnough) {
        state.lastPosSent = now;
        state.posPacketsSent += 1;
        state.lastSentPosSnap = { x: p.x, z: p.z, goc: p.goc || 0, walking: moving, leadId: curBuddyId, carId: curCarId, carDriving: curCarDriving };
        const posMsg = {
          accountId: getLocalAccountId(),
          x: Number(p.x.toFixed(2)),
          y: Number(py.toFixed(2)),
          z: Number(p.z.toFixed(2)),
          vx: moving ? Math.max(-24, Math.min(24, vx)) : 0,
          vz: moving ? Math.max(-24, Math.min(24, vz)) : 0,
          goc: Number((p.goc || 0).toFixed(2)),
          walking: moving,
          running: moving,
          leadId: curBuddyId,
          carDriving: curCarDriving,
          carId: curCarId,
          carNeon: (typeof TRANG_THAI !== "undefined" && TRANG_THAI.styleV230 && TRANG_THAI.styleV230.carNeon) ? TRANG_THAI.styleV230.carNeon : "none",
          title: (typeof window.VILLA_POKEDEX_V210 !== "undefined" && window.VILLA_POKEDEX_V210.isGoldChromeActive && window.VILLA_POKEDEX_V210.isGoldChromeActive()) ? "👑 Bậc Thầy PokéDex" : ""
        };
        if (state.isHost) broadcastToAll({ ...posMsg, type: "pos_broadcast", senderId: myId });
        else sendToHost({ ...posMsg, type: "pos" });
      }
    }

    // 3) Cập nhật nội suy 2–4 người chơi từ xa + AI đồng đội + Pokémon đi theo sau
    state.remoteEntities.forEach(ent => {
      if (!ent.charGroup) return;

      // Host điều khiển AI đồng đội chạy theo đội & tiến gần Boss Hợp Cảnh
      if (state.isHost && ent.member && ent.member.isAI) {
        ent.aiMovePhase += dt * 0.9;
        let goalX = (typeof TRANG_THAI !== "undefined" && TRANG_THAI.viTri3D) ? TRANG_THAI.viTri3D.x + Math.cos(ent.aiMovePhase) * 3.8 : 0;
        let goalZ = (typeof TRANG_THAI !== "undefined" && TRANG_THAI.viTri3D) ? TRANG_THAI.viTri3D.z + Math.sin(ent.aiMovePhase) * 3.8 : 20;
        if (state.raidBoss && state.raidBoss.alive) {
          const bossDist = Math.hypot((TRANG_THAI.viTri3D.x || 0) - state.raidBoss.x, (TRANG_THAI.viTri3D.z || 0) - state.raidBoss.z);
          if (bossDist < 22) {
            goalX = state.raidBoss.x + Math.cos(ent.aiMovePhase * 0.8 + ent.slotIdx * 2) * 5.2;
            goalZ = state.raidBoss.z + Math.sin(ent.aiMovePhase * 0.8 + ent.slotIdx * 2) * 5.2;
          }
        }
        const dx = goalX - ent.tx, dz = goalZ - ent.tz, dist = Math.hypot(dx, dz);
        if (dist > 0.65) {
          const step = Math.min(dist, 5.4 * dt);
          ent.tx += (dx / dist) * step;
          ent.tz += (dz / dist) * step;
          ent.tgoc = Math.atan2(dx, dz);
          ent.walking = true;
        } else {
          ent.walking = false;
        }
        ent.ty = (typeof layDoCaoDiaHinh === "function") ? layDoCaoDiaHinh(ent.tx, ent.tz) : 0;
        if (shouldSendTick) {
          broadcastToAll({
            type: "pos_broadcast", senderId: ent.id,
            x: Number(ent.tx.toFixed(2)), y: Number(ent.ty.toFixed(2)), z: Number(ent.tz.toFixed(2)),
            goc: Number(ent.tgoc.toFixed(2)), walking: ent.walking, running: ent.walking, leadId: ent.leadId
          });
        }
      }

      // Network Smoothing: nội suy lũy thừa (lerp x, y, z + góc xoay) + dự đoán nhẹ vận tốc tối đa 80ms khi chơi từ xa 4G/Internet
      const lagSec = Math.min(0.08, Math.max(0, (now - (ent.lastNetTs || now)) / 1000));
      const predX = ent.walking ? (ent.tx + (ent.vx || 0) * lagSec) : ent.tx;
      const predZ = ent.walking ? (ent.tz + (ent.vz || 0) * lagSec) : ent.tz;
      const distGap = Math.hypot(predX - ent.x, predZ - ent.z);

      if (distGap > 18) {
        ent.x = ent.tx;
        ent.z = ent.tz;
        ent.y = (typeof layDoCaoDiaHinh === "function") ? layDoCaoDiaHinh(ent.x, ent.z) : (ent.ty || 0);
      } else {
        const alphaPos = 1 - Math.exp(-13 * dt);
        ent.x += (predX - ent.x) * alphaPos;
        ent.z += (predZ - ent.z) * alphaPos;
        const targetY = (typeof layDoCaoDiaHinh === "function") ? layDoCaoDiaHinh(ent.x, ent.z) : (ent.ty || 0);
        ent.y = (typeof ent.y === "number") ? (ent.y + (targetY - ent.y) * alphaPos) : targetY;
      }

      let diffG = ent.tgoc - ent.goc;
      while (diffG > Math.PI) diffG -= Math.PI * 2;
      while (diffG < -Math.PI) diffG += Math.PI * 2;
      ent.goc += diffG * (1 - Math.exp(-14 * dt));

      const yChar = (typeof ent.y === "number") ? ent.y : ((typeof layDoCaoDiaHinh === "function") ? layDoCaoDiaHinh(ent.x, ent.z) : 0);
      ent.charGroup.position.set(ent.x, yChar, ent.z);
      ent.charGroup.rotation.y = ent.goc;

      // Hoạt ảnh chân tay nhân vật từ xa
      const lm = ent.limbs;
      if (lm && lm.cT && lm.cP && lm.tT && lm.tP) {
        if (ent.walking) {
          const sw = Math.sin(t * 11 + ent.slotIdx) * 0.65;
          lm.tT.rotation.x = sw; lm.tP.rotation.x = -sw;
          lm.cT.rotation.x = -sw; lm.cP.rotation.x = sw;
          if (lm.coThe) lm.coThe.position.y = Math.abs(Math.cos(t * 11 + ent.slotIdx)) * 0.1;
        } else {
          lm.tT.rotation.x *= 0.82; lm.tP.rotation.x *= 0.82;
          lm.cT.rotation.x *= 0.82; lm.cP.rotation.x *= 0.82;
          if (lm.coThe) lm.coThe.position.y = Math.sin(t * 3 + ent.slotIdx) * 0.035;
        }
      }

      // V2.3.3: Smooth 60FPS Linear Interpolation (lerp) for remote Buddy Pokémon (on foot & passenger seat in car)
      if (ent.followerGroup) {
        const alphaF = 1 - Math.exp(-12 * dt);
        let fkX, fkZ, targetFy, targetScale;
        if (ent.carDriving) {
          const sinY = Math.sin(ent.goc), cosY = Math.cos(ent.goc);
          fkX = ent.x + cosY * 0.82 + sinY * 0.22;
          fkZ = ent.z - sinY * 0.82 + cosY * 0.22;
          targetFy = yChar + 0.72 + Math.sin(t * 8 + ent.slotIdx) * 0.03;
          targetScale = 0.76;
        } else {
          fkX = ent.x - Math.sin(ent.goc) * 2.15;
          fkZ = ent.z - Math.cos(ent.goc) * 2.15;
          const fyGround = (typeof layDoCaoDiaHinh === "function") ? layDoCaoDiaHinh(ent.fx, ent.fz) : yChar;
          targetFy = fyGround + Math.abs(Math.sin(t * (ent.walking ? 9 : 4) + ent.slotIdx)) * (ent.walking ? 0.3 : 0.12);
          targetScale = 1.20;
        }
        ent.fx += (fkX - ent.fx) * alphaF;
        ent.fz += (fkZ - ent.fz) * alphaF;
        ent.fy = (typeof ent.fy === "number") ? (ent.fy + (targetFy - ent.fy) * alphaF) : targetFy;
        ent.followerGroup.position.set(ent.fx, ent.fy, ent.fz);
        ent.followerGroup.scale.setScalar(targetScale);
        let diffFG = ent.goc - (ent.fgoc || ent.goc);
        while (diffFG > Math.PI) diffFG -= Math.PI * 2;
        while (diffFG < -Math.PI) diffFG += Math.PI * 2;
        ent.fgoc = (ent.fgoc || ent.goc) + diffFG * alphaF;
        ent.followerGroup.rotation.y = ent.fgoc;
        if (ent.followerGroup.userData.tail) ent.followerGroup.userData.tail.rotation.y = Math.sin(t * 9 + ent.slotIdx) * 0.45;
        if (ent.followerGroup.userData.wingL && ent.followerGroup.userData.wingR) {
          const fl = Math.sin(t * 13 + ent.slotIdx) * 0.5;
          ent.followerGroup.userData.wingL.rotation.z = fl;
          ent.followerGroup.userData.wingR.rotation.z = -fl;
        }
      }

      // Tự ẩn bong bóng chat sau 4.2s
      if (ent.chatSprite && now >= ent.chatUntil) {
        disposeObject3D(ent.chatSprite);
        ent.chatSprite = null;
      }
    });

    // 4) Hoạt ảnh Trùm Boss Hợp Cảnh
    if (state.raidBoss && state.raidBoss.mesh && state.raidBoss.alive) {
      state.raidBoss.mesh.rotation.y = Math.sin(t * 0.9) * 0.45;
      if (state.raidBoss.aura) {
        const scA = 1 + Math.sin(t * 3.5) * 0.08;
        state.raidBoss.aura.scale.set(scA, scA, 1);
      }
    }

    // 5) Đồng bộ Zombie ban đêm hợp cảnh (Host di chuyển & sync vị trí/HP)
    if (state.isHost && Math.floor(t) !== Math.floor(t - dt)) {
      hostSpawnNightZombiesIfNeeded();
    }
    if (state.isHost && state.coopZombies.length > 0) {
      let movedZ = false;
      state.coopZombies.forEach(z => {
        if (!z.alive) return;
        const px = (typeof TRANG_THAI !== "undefined" && TRANG_THAI.viTri3D) ? TRANG_THAI.viTri3D.x : 0;
        const pz = (typeof TRANG_THAI !== "undefined" && TRANG_THAI.viTri3D) ? TRANG_THAI.viTri3D.z : 20;
        const dx = px - z.x, dz = pz - z.z, kc = Math.hypot(dx, dz);
        if (kc < 15 && kc > 2.2) z.goc = Math.atan2(dx, dz);
        else if (Math.random() < 0.02) z.goc = (z.goc || 0) + (Math.random() - 0.5) * 1.2;
        const nx = z.x + Math.sin(z.goc || 0) * dt * (z.isBoss ? 1.8 : 1.4);
        const nz = z.z + Math.cos(z.goc || 0) * dt * (z.isBoss ? 1.8 : 1.4);
        const inSafeHome = (state.mapId === "dong_co" && typeof TOA_DO_NHA_CUA_TOI !== "undefined" && Math.hypot(nx - TOA_DO_NHA_CUA_TOI.x, nz - TOA_DO_NHA_CUA_TOI.z) < 13);
        if (!inSafeHome && Math.abs(nx) < 52 && Math.abs(nz) < 58) {
          z.x = nx; z.z = nz; movedZ = true;
        } else {
          z.goc = (z.goc || 0) + Math.PI * 0.75;
        }
      });
      if (movedZ && Math.floor(t * 4) !== Math.floor((t - dt) * 4)) {
        broadcastToAll({
          type: "zombies_sync",
          list: state.coopZombies.map(z => ({ id: z.id, x: Number(z.x.toFixed(2)), z: Number(z.z.toFixed(2)), goc: Number((z.goc || 0).toFixed(2)), hp: z.hp, hpMax: z.hpMax, isBoss: z.isBoss, alive: z.alive }))
        });
      }
    }
    state.coopZombies.forEach(z => {
      if (!z.mesh || !z.alive) return;
      const zy = (typeof layDoCaoDiaHinh === "function") ? layDoCaoDiaHinh(z.x, z.z) : 0;
      z.mesh.position.set(z.x, zy, z.z);
      z.mesh.rotation.y = z.goc || 0;
    });
  }

  function checkInteract(bd, x, z, xetFn) {
    if (typeof xetFn !== "function") return;
    // Quầy Chơi Chung LAN & Online tại quảng trường trung tâm (vùng kích hoạt phía trước quầy an toàn, không kẹt va chạm)
    xetFn("quay_lan", "🌐 Quầy Chơi Chung LAN & Online", LAN_KIOSK_POS, LAN_KIOSK_POS.x - 1.1, LAN_KIOSK_POS.z + 1.2, 5.2);
    xetFn("quay_lan", "🌐 Quầy Chơi Chung LAN & Online", LAN_KIOSK_POS, LAN_KIOSK_POS.x, LAN_KIOSK_POS.z, 4.6);

    if (state.phase === "coop") {
      // V140: Tương tác gần với người chơi khác trong phòng P2P (<= 5m) -> PvP 3v3 & Trao Đổi Pokémon!
      state.remoteEntities.forEach(ent => {
        if (!ent || !ent.member) return;
        const pName = ent.member.trainerName || ent.member.name || "Người chơi";
        xetFn("lan_player_interact", `🤝 Tương tác với ${pName}`, ent.member, ent.x, ent.z, 5.0);
      });
      if (state.raidBoss && state.raidBoss.alive) {
        xetFn("lan_raid_boss", `⚔️ Đánh ${state.raidBoss.name}`, state.raidBoss, state.raidBoss.x, state.raidBoss.z, 6.2);
      }
      state.coopZombies.forEach(z => {
        if (z.alive) xetFn("lan_coop_zombie", "⚔️ Đánh Zombie Hợp Cảnh", z, z.x, z.z, 4.0);
      });
    }
  }

  function handleInteract(mt) {
    if (!mt) return false;
    if (mt.loai === "quay_lan") {
      safeSfx("bam_nut");
      openLanHubModal();
      return true;
    }
    if (mt.loai === "lan_player_interact") {
      safeSfx("bam_nut");
      openPlayerMenuV140(mt.duLieu);
      return true;
    }
    if (mt.loai === "lan_raid_boss") {
      safeSfx("gap_quai");
      openRaidBossModal();
      return true;
    }
    if (mt.loai === "lan_coop_zombie") {
      localStrikeCoopZombie(mt.duLieu);
      return true;
    }
    return false;
  }

  function drawMinimap(ctx, mx, my, sc, bd) {
    if (!ctx) return;
    // Icon Quầy Chơi Chung LAN (xanh ngọc phát sáng viền trắng)
    ctx.fillStyle = "#06b6d4";
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.6 * sc;
    ctx.beginPath();
    ctx.arc(mx(LAN_KIOSK_POS.x), my(LAN_KIOSK_POS.z), 4.0 * sc, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (state.phase !== "coop") return;

    // Đồng đội LAN trên Minimap
    state.remoteEntities.forEach(ent => {
      ctx.fillStyle = ent.member && ent.member.isAI ? "#c084fc" : "#22d3ee";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.2 * sc;
      ctx.beginPath();
      ctx.arc(mx(ent.x), my(ent.z), 3.3 * sc, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });

    // Trùm Boss Hợp Cảnh trên Minimap
    if (state.raidBoss && state.raidBoss.alive) {
      ctx.fillStyle = "#ef4444";
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 1.6 * sc;
      ctx.beginPath();
      ctx.arc(mx(state.raidBoss.x), my(state.raidBoss.z), 4.6 * sc, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  function isAnyLanModalOpen() {
    return ["modal-lan-hub", "modal-lan-lobby", "modal-lan-boss", "modal-lan-pvp", "modal-lan-player-menu", "modal-lan-p2p-invite", "modal-lan-duel-3v3", "modal-lan-trade"]
      .some(id => {
        const el = document.getElementById(id);
        return el && !el.classList.contains("an");
      });
  }

  function onBuildMap(bd, nhom) {
    buildLanKiosk3D(bd, nhom);
    if (state.phase === "coop") {
      ensureLanWorldGroup();
      // Đảm bảo boss & đồng đội hiển thị đúng độ cao địa hình map mới
      state.slots.forEach((m, idx) => {
        if (m && m.id !== myId) spawnOrUpdateRemoteEntity(m, idx);
      });
      if (state.raidBoss && !state.raidBoss.mesh) spawnRaidBoss3D(state.raidBoss);
    }
    if (state.pendingInviteCode) {
      setTimeout(tryAutoJoinPendingInvite, 280);
    }
  }

  function onClearMap() {
    state.kioskGroup = null;
    state.kioskDish = null;
    state.kioskWaves = [];
    state.kioskBeacon = null;
  }

  function readInviteFromUrl() {
    try {
      const params = new URLSearchParams(window.location.search || "");
      const raw = params.get("room");
      if (!raw) return "";
      const code = normalizeRoomCode(raw);
      if (code && window.history && typeof window.history.replaceState === "function") {
        params.delete("room");
        const q = params.toString();
        const cleanUrl = window.location.pathname + (q ? ("?" + q) : "") + (window.location.hash || "");
        window.history.replaceState({}, "", cleanUrl);
      }
      return code;
    } catch (_) {
      return "";
    }
  }

  function tryAutoJoinPendingInvite() {
    const code = state.pendingInviteCode;
    if (!code || state.phase !== "idle") return;
    const readyInWorld = (
      typeof TRANG_THAI !== "undefined" &&
      TRANG_THAI.manHienTai === "ban_do" &&
      Array.isArray(TRANG_THAI.doiHinh) &&
      TRANG_THAI.doiHinh.length > 0
    );
    if (!readyInWorld) {
      safeToast(`🔗 Đã nhận Link Mời phòng ${code}! Vào game để tự động kết nối ngay.`);
      return;
    }
    state.pendingInviteCode = "";
    // Đưa nhân vật đứng gọn trước Quầy Chơi Chung LAN & Online trước khi kết nối tự động
    if (TRANG_THAI.viTri3D) {
      TRANG_THAI.viTri3D.x = LAN_RETURN_POS.x;
      TRANG_THAI.viTri3D.z = LAN_RETURN_POS.z;
      TRANG_THAI.viTri3D.goc = LAN_RETURN_POS.goc;
    }
    openLanHubModal();
    const inp = document.getElementById("input-lan-room-code");
    if (inp) inp.value = code;
    joinRoom(code);
  }

  function onCloseAllModals() {
    document.getElementById("modal-lan-hub")?.classList.add("an");
    document.getElementById("modal-lan-boss")?.classList.add("an");
    document.getElementById("modal-lan-player-menu")?.classList.add("an");
    document.getElementById("modal-lan-p2p-invite")?.classList.add("an");
  }

  // Gửi thông báo rời phòng sạch khi đóng tab (hỗ trợ cả Desktop & iPhone Safari pagehide)
  let _unloadSent = false;
  function handlePageUnloadLeave() {
    if (_unloadSent) return;
    if (state.phase !== "idle" || state.roomCode) {
      _unloadSent = true;
      closeNetworkTransport(true);
    }
  }
  window.addEventListener("beforeunload", handlePageUnloadLeave);
  window.addEventListener("pagehide", handlePageUnloadLeave);
  window.addEventListener("online", function () {
    if (!state.isHost && !state.manualLeaving && state.phase !== "idle" && state.roomCode && state.reconnecting) {
      if (state.reconnectTimer) {
        clearTimeout(state.reconnectTimer);
        state.reconnectTimer = null;
        state.reconnecting = false;
        state.reconnectAttempts = Math.max(0, state.reconnectAttempts - 1);
        attemptClientReconnect("📶 Mạng đã trở lại!");
      }
    }
  });

  function onTrainerNameChanged(newName) {
    if (!document.getElementById("modal-lan-hub")?.classList.contains("an")) {
      refreshHubProfileCard();
    }
    const mySlot = state.slots.find(s => s && s.id === myId);
    if (mySlot && newName) {
      mySlot.name = newName;
      mySlot.trainerName = newName;
      if (state.isHost && state.phase === "lobby") {
        broadcastToAll(getLobbySyncPayload());
        renderLobbyModal();
      }
    }
  }

  function getPreSessionMapSnapshot() {
    if (state.phase === "coop" && state.preSessionMapId) {
      return { mapId: state.preSessionMapId, pos: state.preSessionPos };
    }
    return null;
  }

  // Expose public production bridge only
  window.LAN_MP = {
    KIOSK_POS: LAN_KIOSK_POS,
    RETURN_POS: LAN_RETURN_POS,
    onBuildMap: onBuildMap,
    onClearMap: onClearMap,
    checkInteract: checkInteract,
    handleInteract: handleInteract,
    update3D: update3D,
    drawMinimap: drawMinimap,
    isAnyLanModalOpen: isAnyLanModalOpen,
    onCloseAllModals: onCloseAllModals,
    onTrainerNameChanged: onTrainerNameChanged,
    broadcastCustom: function (eventName, payload) {
      try {
        if (eventName === "style_v230_update" && payload) {
          const mySlot = state.slots.find(sl => sl && sl.id === myId);
          if (mySlot && mySlot.nhanVat) {
            mySlot.nhanVat.styleV230 = payload.styleV230 || null;
            if (payload.mauAo) mySlot.nhanVat.mauAo = payload.mauAo;
          }
        }
        if (typeof broadcastToAll === "function") {
          broadcastToAll({ type: "custom_v230", event: eventName, peerId: myId, payload: payload || {} });
        }
      } catch (_) {}
    },
    getPreSessionMapSnapshot: getPreSessionMapSnapshot,
    openHub: openLanHubModal,
    joinRoom: joinRoom,
    leaveRoom: leaveRoom,
    buildInviteUrl: buildInviteUrl,
    normalizeRoomCode: normalizeRoomCode,
    getRemoteEntities: () => Array.from(state.remoteEntities.values()),
    broadcastBridgeRaceStart: broadcastBridgeRaceStart,
    broadcastBridgeRaceFinish: broadcastBridgeRaceFinish,
    openPlayerMenu: openPlayerMenuV140,
    openNearestPlayerMenu: openNearestOrFirstPlayerMenuV140,
    getActiveDuelState: () => state.duel3v3
  };

  function bootLanModule() {
    injectLanDom();
    initDiscoveryChannel();
    if (typeof TG3D !== "undefined" && TG3D.nhomBanDo && !state.kioskGroup && typeof layBanDoHienTai === "function") {
      buildLanKiosk3D(layBanDoHienTai(), TG3D.nhomBanDo);
    }
    const urlCode = readInviteFromUrl();
    if (urlCode) {
      state.pendingInviteCode = urlCode;
      setTimeout(tryAutoJoinPendingInvite, 420);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootLanModule);
  } else {
    bootLanModule();
  }
})();
