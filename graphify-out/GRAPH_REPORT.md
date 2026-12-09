# Graph Report - pokemon_3d_pwa_github_ready  (2026-12-09)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 324 nodes · 962 edges · 19 communities (17 shown, 2 thin omitted)
- Extraction: 94% EXTRACTED · 6% INFERRED · 0% AMBIGUOUS · INFERRED: 58 edges (avg confidence: 0.86)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `96651b3e`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Cloud Auth & Save Sync
- Online Hub UI & RPCs
- Phase 3 Architecture & Docs
- LAN Kiosk & Lobby Core
- Core 3D/2D RPG Engine
- LAN Session & UI Events
- Multiplayer 3D Avatar Sync
- WebRTC PeerJS Transport
- PWA Manifest Configuration
- LAN PvP Turn Resolution
- Scalable SVG App Icon
- Co-op Raid Boss Combat
- iOS Apple Touch Icon
- 512px Splash App Icon
- Supabase RLS & Rate Limiting
- 192px Launcher App Icon
- Friends Graph & RPCs
- Local Storage Architecture
- LAN Co-op Module Overview

## God Nodes (most connected - your core abstractions)
1. `bindBodyEvents()` - 24 edges
2. `bindLanDomEvents()` - 24 edges
3. `handleClientReceive()` - 24 edges
4. `renderLobbyModal()` - 24 edges
5. `renderHubBody()` - 23 edges
6. `handleSignedInUser()` - 21 edges
7. `handleHostReceive()` - 21 edges
8. `friendlyRpcError()` - 20 edges
9. `getClient()` - 20 edges
10. `safeToast()` - 18 edges

## Surprising Connections (you probably didn't know these)
- `Tài Khoản, Hồ Sơ & Cloud Save v2 (cloud-sync.js, online-ecosystem.js)` --semantically_similar_to--> `Authentication & Cloud Save v2 Module (supabase-config.js, cloud-sync.js, cloud-sync.css)`  [EXTRACTED] [semantically similar]
  README.md → docs/PHASE3_ONLINE_ARCHITECTURE.md
- `Trao Đổi Nguyên Tử Chống Nhân Bản` --semantically_similar_to--> `public.monster_trades`  [EXTRACTED] [semantically similar]
  README.md → docs/PHASE3_ONLINE_ARCHITECTURE.md
- `Bạn Bè & PvP Xếp Hạng 1v1/2v2 Server-Authoritative` --semantically_similar_to--> `public.pvp_matches`  [EXTRACTED] [semantically similar]
  README.md → docs/PHASE3_ONLINE_ARCHITECTURE.md
- `PocketMon 3D — Quái Vật Thế Giới (PWA v1.4.0)` --references--> `Phase 3 Online Ecosystem Architecture & Operations Guide (v1.4.0)`  [EXTRACTED]
  README.md → docs/PHASE3_ONLINE_ARCHITECTURE.md
- `Bạn Bè & PvP Xếp Hạng 1v1/2v2 Server-Authoritative` --shares_data_with--> `public.player_saves`  [EXTRACTED]
  README.md → docs/PHASE3_ONLINE_ARCHITECTURE.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Atomic Anti-Duplication Monster Trade Flow** — docs_phase3_online_architecture_rpc_trade_create_offer, docs_phase3_online_architecture_rpc_trade_counter_offer, docs_phase3_online_architecture_rpc_trade_confirm, docs_phase3_online_architecture_rpc_trade_cancel, docs_phase3_online_architecture_monster_trades, docs_phase3_online_architecture_trade_history, docs_phase3_online_architecture_player_saves [EXTRACTED 1.00]
- **Database-Driven Seasonal Events & Quest Claims Flow** — docs_phase3_online_architecture_seasonal_events, docs_phase3_online_architecture_player_event_claims, docs_phase3_online_architecture_rpc_event_claim_quest, docs_phase3_online_architecture_online_ecosystem_hub [EXTRACTED 1.00]
- **Server-Authoritative PvP 1v1/2v2 Engine Flow** — docs_phase3_online_architecture_rpc_pvp_create_lobby, docs_phase3_online_architecture_rpc_pvp_join_lobby, docs_phase3_online_architecture_rpc_pvp_submit_action, docs_phase3_online_architecture_rpc_pvp_forfeit_match, docs_phase3_online_architecture_pvp_matches, docs_phase3_online_architecture_pvp_match_turns, docs_phase3_online_architecture_player_saves, docs_phase3_online_architecture_player_profiles [EXTRACTED 1.00]
- **Pokéball Apple Touch Icon Visual Composition** — icons_apple_touch_icon_icon, icons_apple_touch_icon_pokeball_emblem, icons_apple_touch_icon_blue_center_button, icons_apple_touch_icon_sparkle_accents, icons_apple_touch_icon_dark_navy_backdrop [EXTRACTED 1.00]
- **512x512 Pokéball App Icon Visual Composition** — icons_icon_512_pokeball_emblem, icons_icon_512_cyan_center_button, icons_icon_512_specular_and_sparkles, icons_icon_512_dark_navy_backdrop [EXTRACTED 1.00]
- **Pokeball Emblem Vector Layers** — icons_icon_gold_outer_ring, icons_icon_pokeball_hemispheres, icons_icon_center_core_button, icons_icon_specular_highlight [EXTRACTED 1.00]
- **3D Open-World Exploration, Vehicle, Sea-Bridge & Landmark Loop** — index_tg3d_renderer, index_overworld_monster_ai, index_car_system, index_sea_bridge_3d, index_landmarks_world_events_v130, index_quest_storyline, index_du_lieu_ban_do [EXTRACTED 1.00]
- **Battle, Tactical Combat Roles & Multi-Phase Boss System (V130)** — index_battle_engine, index_combat_roles_v130, index_boss_ai_v130, index_battle_vfx_camera, index_du_lieu_chieu, index_du_lieu_quai [EXTRACTED 1.00]
- **3-Tier Zero-Data-Loss Save Pipeline (IndexedDB + localStorage + Supabase Cloud)** — index_account_manager, index_storage_manager, index_save_serialization_migration, index_trang_thai, cloud_sync [EXTRACTED 1.00]

## Communities (19 total, 2 thin omitted)

### Community 0 - "Cloud Auth & Save Sync"
Cohesion: 0.15
Nodes (47): applyBundleToActiveNamespace(), bindAuthContainerEvents(), buildAuthFormMarkup(), bundleHasProgress(), captureCurrentAccountBundle(), clearResendCountdown(), closeCloudAuthModal(), createCloudBackup() (+39 more)

### Community 1 - "Online Hub UI & RPCs"
Cohesion: 0.19
Nodes (48): avatarEmoji(), bindBodyEvents(), cancelTrade(), claimEventQuest(), closeHub(), confirmTrade(), counterTradeOffer(), createPvpLobby() (+40 more)

### Community 2 - "Phase 3 Architecture & Docs"
Cohesion: 0.06
Nodes (37): Authentication & Cloud Save v2 Module (supabase-config.js, cloud-sync.js, cloud-sync.css), Growth Cost Tier (10,000–100,000 MAU: Cloudflare Pages/Vercel + Supabase Pro, ~$25/mo), Launch Cost Tier (0–10,000 MAU: GitHub Pages + Supabase Free, $0/mo), Scale Cost Tier (>100,000 MAU: Supabase Pro + Compute Add-on, $60–$150/mo), Phase 3 Online Ecosystem Architecture & Operations Guide (v1.4.0), public.monster_trades, Zero Frontend Secret Exposure, Offline-First Static PWA + Supabase BaaS Architecture (+29 more)

### Community 3 - "LAN Kiosk & Lobby Core"
Cohesion: 0.11
Nodes (25): applyLobbySync(), bootLanModule(), buildAiProfile(), buildLanKiosk3D(), buildMyProfile(), createChatBubbleSprite(), createNameplateSprite(), createSignCanvasTexture() (+17 more)

### Community 4 - "Core 3D/2D RPG Engine"
Cohesion: 0.11
Nodes (27): Per-Device Account Isolation & Namespace Manager (AccountManager), Web Audio Chiptune BGM & Procedural SFX Engine (AudioEngine), Turn-Based 1v1/2v2 Battle Engine, Battle Tower, Mega & Auto-Battle, Cinematic Battle Camera, Pooled VFX Canvas & Chibi SVG Renderer, Boot Lock & Instant Resume Initialization Pipeline (khoiTaoGame), Multi-Phase Boss Profiles & Reactive Tactical AI (HO_SO_BOSS_V130), 4-Tier 3D Vehicle Physics, Garage & Instanced Particle Pool (DU_LIEU_XE_HOI), 5 Tactical Combat Roles & Guard System (VAI_TRO_QUAI_V130) (+19 more)

### Community 5 - "LAN Session & UI Events"
Cohesion: 0.23
Nodes (24): animatePvpTurnResult(), bindLanDomEvents(), buildInviteUrl(), closeNetworkTransport(), enterCoopSession(), enterPvpSession(), grantLocalReward(), handleClientReceive() (+16 more)

### Community 6 - "Multiplayer 3D Avatar Sync"
Cohesion: 0.18
Nodes (19): applyBossSyncFromHost(), applyRemotePos(), clearAllLanWorldMeshes(), createHpBarSprite(), createSafeFollowerMesh(), disposeObject3D(), ensureLanWorldGroup(), extractCharacterLimbs() (+11 more)

### Community 7 - "WebRTC PeerJS Transport"
Cohesion: 0.30
Nodes (18): announceRoomToDiscovery(), attachHostPeerJs(), attemptClientReconnect(), bindClientWebRtcConnection(), broadcastToAll(), createRoom(), formatConnBadge(), getLobbySyncPayload() (+10 more)

### Community 8 - "PWA Manifest Configuration"
Cohesion: 0.13
Nodes (14): background_color, categories, description, display, icons, id, lang, name (+6 more)

### Community 9 - "LAN PvP Turn Resolution"
Cohesion: 0.31
Nodes (9): checkPvpTurnReady(), cloneTeamForPvp(), hostAutoSubmitAiPvpActions(), hostCreatePvpMatch(), hostProcessPvpAction(), hostResolvePvpTurn(), isEnemyCombatant(), pickSmartPvpAiAction() (+1 more)

### Community 10 - "Scalable SVG App Icon"
Cohesion: 0.43
Nodes (8): Concentric Cyan Core Button, Gold Outer Ring, SVG Gradient and Color Palette, Pokeball Hemispheres and Center Band, Scalable PWA App Icon Role, Rounded Square Background Tile, 3D Specular Highlight Arc, SVG App Icon (512x512)

### Community 11 - "Co-op Raid Boss Combat"
Cohesion: 0.43
Nodes (7): hostInitRaidBoss(), hostProcessBossHit(), localStrikeRaidBoss(), onRaidVictory(), renderRaidBossModal(), startSessionAsHost(), stripBossMesh()

### Community 12 - "iOS Apple Touch Icon"
Cohesion: 0.40
Nodes (6): Sky-Blue Concentric Center Button, Dark Navy Radial Gradient Square Background, Apple Touch Icon (apple-touch-icon.png), iOS Apple Touch PWA Home-Screen App Icon, Stylized Golden-Rimmed Pokéball Emblem, Yellow Four-Point Sparkles & Specular Gloss Highlight

### Community 13 - "512px Splash App Icon"
Cohesion: 0.40
Nodes (6): 512x512 Pokéball PWA App Icon (icon-512.png), Dark Horizontal Band & White-Ringed Cyan-Blue Core Button, Dark Navy-Blue Radial Vignette Background, Gold-Bordered Pokéball Emblem (Coral-Red Top & Off-White Bottom), 512x512 PWA Splash Screen & Maskable App Icon, Upper-Left Oval Gloss Highlight & Upper-Right Four-Point Sparkle Glints

### Community 14 - "Supabase RLS & Rate Limiting"
Cohesion: 0.50
Nodes (4): Anti-BOLA/IDOR & Client Spoofing Protection, public.api_rate_limits (_pm_check_rate_limit), Backend Schema & Server Logic (20261209000000_phase3_online_ecosystem.sql / supabase_setup.sql), Force Row Level Security (FORCE ROW LEVEL SECURITY)

### Community 15 - "192px Launcher App Icon"
Cohesion: 0.67
Nodes (4): PWA App Icon (192x192, Poké Ball Emblem on Dark Navy Background), Icon Color Palette (Midnight Navy, Coral Red, Crisp White, Golden Yellow, Sky-Blue Cyan), Golden-Rimmed Poké Ball Motif (Coral-Red Dome, Specular Highlight, Cyan Core, Upper-Right Sparkles), 192x192 PWA Manifest Launcher Icon

### Community 16 - "Friends Graph & RPCs"
Cohesion: 0.67
Nodes (3): public.friendships, friend_respond(p_friendship_id, p_action), friend_send_request(p_target_code)

## Knowledge Gaps
- **29 isolated node(s):** `Scalable PWA App Icon Role`, `Sky-Blue Concentric Center Button`, `Dark Navy Radial Gradient Square Background`, `Yellow Four-Point Sparkles & Specular Gloss Highlight`, `Dark Horizontal Band & White-Ringed Cyan-Blue Core Button` (+24 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 55 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **2 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Single-Page PWA Shell & External Module Loader (index.html)` connect `Core 3D/2D RPG Engine` to `Cloud Auth & Save Sync`, `Online Hub UI & RPCs`, `LAN Kiosk & Lobby Core`?**
  _High betweenness centrality (0.212) - this node is a cross-community bridge._
- **What connects `Scalable PWA App Icon Role`, `Sky-Blue Concentric Center Button`, `Dark Navy Radial Gradient Square Background` to the rest of the system?**
  _29 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Phase 3 Architecture & Docs` be split into smaller, more focused modules?**
  _Cohesion score 0.06156156156156156 - nodes in this community are weakly interconnected._
- **Why does `SPA Screen Router, Modal Stack Guard & 35+ Interactive RPG Modals` connect `Core 3D/2D RPG Engine` to `Cloud Auth & Save Sync`, `LAN Kiosk & Lobby Core`?**
  _High betweenness centrality (0.062) - this node is a cross-community bridge._
- **Should `LAN Kiosk & Lobby Core` be split into smaller, more focused modules?**
  _Cohesion score 0.10795454545454546 - nodes in this community are weakly interconnected._
- **Why does `Three.js 3D Open-World Engine, Static Batcher & LOD Renderer (TG3D)` connect `Core 3D/2D RPG Engine` to `LAN Kiosk & Lobby Core`?**
  _High betweenness centrality (0.046) - this node is a cross-community bridge._
- **Should `Core 3D/2D RPG Engine` be split into smaller, more focused modules?**
  _Cohesion score 0.10574712643678161 - nodes in this community are weakly interconnected._