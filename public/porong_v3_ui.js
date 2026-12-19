/* 포롱 온실 마을 — Phase 11 신규 3종 UI (porong_v3_ui.js)
   ① 🍳 포롱 마을 요리·찻집  ② 🛍️ 포롱 주간 플리마켓  ③ ✉️ 마을 우체국·타임캡슐
   - app.js 는 최소 연결점(drawScene 훅 · updateWalk 속도 · 생물 등장 제외)만 갖고,
     HUD·모달·WS 처리·월드 오브젝트 드로잉·이펙트·버프 HUD 는 이 파일이 전담한다.
   - app.js 뒤에 로드되는 클래식 스크립트 — app.js 의 전역(S·T·toast·send·openModal·isCartoon…)을 그대로 읽고,
     handle/updateMe/loadFeatureMeta/tapObjectAt 는 여기서 얇게 감싼다. */
(function () {
  'use strict';
  const A = window.PorongV3Art;
  const TEAHOUSE = { x: 31, y: 19 };          // 🍳 찻집 — 북동 구역 (광장·온실과 떨어짐)
  const POSTSITE = { x: 15, y: 19 };          // ✉️ 우체국 — 북서 구역
  const CAPSULE_SITE = { x: 13, y: 20 };      // ⏳ 타임캡슐 — 우체국 마당 왼쪽 앞
  const FLEA_OWNER = { x: 32, y: 32 };        // 🛍️ 플리마켓 광장(남동) 주인 가판대 = STALL_SITE
  const FLEA_GUEST = [{ x: 29, y: 29 }, { x: 32, y: 29 }, { x: 29, y: 32 }];
  const FLEA_SIGN = { x: 34, y: 27 };         // 플리마켓 간판
  /* 시설별 바닥(court) — 지형 캐시 레이어에 단단한 구역 바닥을 그린다 (서버 terrain.js V3_LOTS 와 동일) */
  const V3_COURTS = {
    teahouse: { x0: 29, y0: 17, x1: 33, y1: 21 },
    post: { x0: 13, y0: 17, x1: 17, y1: 21 },
    flea: { x0: 29, y0: 28, x1: 34, y1: 33 }
  };
  const BUFF_NAME = { move: '신바람', harvest: '풍년', fish: '행운의 낚시', rep: '명성 부스트', market: '시세 호황' };

  /* Phase 11 기능 3종(요리·플리마켓·우체국) 표시 스위치 — 서버 PHASE11_ENABLED 와 같은 값(기본 false) */
  function phase11On() { return window.__PORONG_PHASE11__ === true; }
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = s => (typeof escapeHtml === 'function' ? escapeHtml(String(s == null ? '' : s)) : String(s == null ? '' : s));
  const cart = () => (typeof isCartoon === 'function' && isCartoon());
  const nowSrv = () => (typeof serverNow === 'function' ? serverNow() : Date.now());

  /* ---------- 상태 ---------- */
  function v3() {
    if (!S.v3) {
      S.v3 = {
        cooking: null, post: null, postCapsules: [], postSummary: { unread: 0, unclaimedGifts: 0, capsuleReady: 0, inboxCount: 0, capsuleCount: 0 },
        flea: null, fx: [], cookTab: 'recipes', cookServe: null, cookSel: null,
        postTab: 'inbox', postLookup: null, postReply: null, postGift: { on: false, kind: 'crop', key: 'basil', qty: 1 }, postStamp: 0,
        fleaTab: 'barter', barter: { kind: 'crop', key: 'basil', qty: 1, wantKind: 'crop', wantKey: 'strawberry', wantQty: 1 },
        fleaSel: null, lastFleaReq: 0, lastPostReq: 0, capOpen: null, booted: false
      };
    }
    return S.v3;
  }
  function metaC() { return (S.meta && S.meta.cooking) || null; }
  function metaF() { return (S.meta && S.meta.flea) || null; }
  function metaP() { return (S.meta && S.meta.post) || null; }
  function cookingNow() { return v3().cooking || (S.me && S.me.cooking) || { dishes: {}, discovered: [], activeBuffs: [], harvestCharge: 0, treats: [], unreadTreats: 0 }; }
  function postSummaryNow() { return (S.me && S.me.post) || v3().postSummary || { unread: 0, unclaimedGifts: 0, capsuleReady: 0, inboxCount: 0, capsuleCount: 0 }; }
  function villageCapsules() {
    if (S.village && Array.isArray(S.village.postCapsules)) return S.village.postCapsules;
    return v3().postCapsules || (v3().post && v3().post.capsules) || [];
  }
  function fleaNow() { return v3().flea || (S.village && S.village.flea) || null; }
  function fleaOpenNow() { const f = fleaNow(); return !!(f && f.open); }

  function invOf(kind, key) {
    if (kind === 'crop') return (S.me && S.me.garden && S.me.garden.crops && S.me.garden.crops[key]) || 0;
    if (kind === 'fish') return (S.me && S.me.fishing && S.me.fishing.bag && S.me.fishing.bag[key] && S.me.fishing.bag[key].count) || 0;
    if (kind === 'gift') return (S.me && S.me.gifts && S.me.gifts[key]) || 0;
    if (kind === 'dish') return (cookingNow().dishes && cookingNow().dishes[key]) || 0;
    if (kind === 'seed') return key === 'rare' ? ((S.me && S.me.rareSeeds) || 0) : 0;
    return 0;
  }
  function itemMetaOf(kind, key) {
    try {
      if (kind === 'crop') {
        const c = (S.meta && S.meta.crops || []).find(x => x.key === key);
        if (c) return { name: c.name, emoji: c.emoji };
        const rp = (S.meta && S.meta.greenhouse && (S.meta.greenhouse.rarePlants || []).find(x => x.key === key));
        if (rp) return { name: rp.name, emoji: rp.emoji };
      } else if (kind === 'fish') {
        const sp = (S.meta && S.meta.fishing && S.meta.fishing.species || []).find(x => x.id === key);
        if (sp) return { name: sp.name, emoji: sp.emoji };
      } else if (kind === 'gift') {
        const gl = (typeof GIFT_LIST !== 'undefined' ? GIFT_LIST : []).concat(typeof CRAFT_GIFT_LIST !== 'undefined' ? CRAFT_GIFT_LIST : []);
        const g = gl.find(x => x.id === key);
        if (g) return { name: g.name, emoji: g.emoji };
      } else if (kind === 'dish') {
        const r = (metaC() && metaC().recipes || []).find(x => x.id === key);
        if (r) return { name: r.name, emoji: r.emoji };
      } else if (kind === 'seed' && key === 'rare') return { name: '희귀 씨앗', emoji: '🌰' };
    } catch (e) { /* ignore */ }
    return { name: key, emoji: kind === 'fish' ? '🐟' : kind === 'dish' ? '🍲' : '📦' };
  }
  const KIND_KO = { crop: '작물', fish: '물고기', gift: '선물', dish: '요리', seed: '희귀 씨앗' };

  /* =========================================================
     DOM — HUD · 버프 바 · 모달 3종 · 팝업
     ========================================================= */
  function ensureDom() {
    if (v3().booted) return;
    v3().booted = true;
    const app = $('#app') || document.body;
    /* 좌측 도크: 🏪 상점(상단 HUD 에서 내려옴) · 🍳 요리 · ✉️ 우체국 · 🛍️ 장터 (기존 #leftActions 버튼 수를 건드리지 않는다) */
    if (!$('#v3Actions')) {
      const dock = document.createElement('div');
      dock.id = 'v3Actions';
      dock.innerHTML = `
        <button type="button" class="v3-act shop-act" id="btnShop" aria-label="상점" title="상점 · 별빛 충전 · 코인 교환 · 펫"><span class="ic"><img src="/assets/ui_shop.png" alt=""></span><span class="lb">상점</span></button>` +
        (phase11On() ? `
        <button type="button" class="v3-act" id="btnCook" title="포롱 마을 요리 · 찻집"><span class="ic">🍳</span><span class="lb">요리</span></button>
        <button type="button" class="v3-act" id="btnPost" title="마을 우체국 · 타임캡슐"><span class="ic">✉️</span><span class="lb">우체국</span><i id="v3PostDot" class="v3-dot hidden"></i></button>
        <button type="button" class="v3-act" id="btnFlea" title="포롱 주간 플리마켓"><span class="ic">🛍️</span><span class="lb">장터</span><i id="v3FleaDot" class="v3-dot open hidden"></i></button>` : '');
      app.appendChild(dock);
    }
    /* 버프 바 — #topLeft 세로 스택 맨 아래 (요리 버프 전용 — 플래그 켰을 때만) */
    if (phase11On() && !$('#buffBar')) {
      const tl = $('#topLeft') || app;
      const bar = document.createElement('div');
      bar.id = 'buffBar'; bar.className = 'buff-bar hidden';
      tl.appendChild(bar);
    }
    /* 모달 3종 */
    const mk = (id, cls, html) => {
      const el = document.createElement('div');
      el.className = 'modal v3-modal';
      el.id = id;
      el.innerHTML = `<div class="modal-card wide v3-card ${cls}">${html}</div>`;
      app.appendChild(el);
      el.addEventListener('click', ev => {
        if (ev.target === el || ev.target.closest('[data-close]')) { closeModal('#' + id); return; }
        const a = ev.target.closest('[data-v3]');
        if (a) { ev.preventDefault(); v3Act(a.dataset.v3, a); }
      });
      el.addEventListener('change', ev => {
        const c = ev.target.closest('[data-v3change]');
        if (c) v3Change(c.dataset.v3change, c);
      });
      return el;
    };
    if (phase11On()) {
    mk('mCook', 'cook-card', `
      <div class="mhead"><b>🍳 포롱 마을 요리 · 찻집</b><span class="sub" id="cookSub">수확물·희귀 작물·물고기로 요리하고, 소품 곁에서 먹으면 버프가 커져요!</span><button class="x" data-close type="button">✕</button></div>
      <div class="mbody"><div class="tabs" id="cookTabs"></div><div id="cookBody"></div></div>
      <div class="mfoot"><span class="muted left" id="cookFoot"></span><button class="btn ghost" data-close type="button">닫기</button></div>`);
    mk('mPost', 'post-card', `
      <div class="mhead"><b>✉️ 마을 우체국 · 타임캡슐</b><span class="sub" id="postSub">같이 못 들어와도 괜찮아요 — 편지와 선물을 남겨 두면 다음에 받아요!</span><button class="x" data-close type="button">✕</button></div>
      <div class="mbody"><div class="tabs" id="postTabs"></div><div id="postBody"></div></div>
      <div class="mfoot"><span class="muted left" id="postFoot"></span><button class="btn ghost" data-close type="button">닫기</button></div>`);
    mk('mFlea', 'flea-card', `
      <div class="mhead"><b>🛍️ 포롱 주간 플리마켓</b><span class="sub" id="fleaSub">토·일 10:00~22:00 · 물물교환과 이웃 가판대!</span><button class="x" data-close type="button">✕</button></div>
      <div class="mbody"><div class="tabs" id="fleaTabs"></div><div id="fleaBody"></div></div>
      <div class="mfoot"><span class="muted left" id="fleaFoot"></span><button class="btn ghost" data-close type="button">닫기</button></div>`);
    }
    /* 타임캡슐 열림 팝업 */
    if (phase11On() && !$('#v3Pop')) {
      const pop = document.createElement('div');
      pop.id = 'v3Pop'; pop.className = 'v3-pop hidden';
      app.appendChild(pop);
      pop.addEventListener('click', ev => { if (ev.target === pop || ev.target.closest('[data-v3]')) { if (!ev.target.closest('[data-v3="capnote"]')) pop.classList.add('hidden'); } });
    }
    /* 버튼 배선 */
    const on = (sel, fn) => { const el = $(sel); if (el) el.addEventListener('click', fn); };
    on('#btnShop', () => { try { if (window.__porong && window.__porong.openShopModal) window.__porong.openShopModal('gem'); } catch (e) { /* ignore */ } });
    on('#btnCook', () => openCook());
    on('#btnPost', () => openPost());
    on('#btnFlea', () => openFlea());
    setInterval(v3Tick, 1000);
  }

  /* =========================================================
     열기 · 요청
     ========================================================= */
  function loadMeta() {
    if (typeof loadFeatureMeta === 'function') { try { loadFeatureMeta(); } catch (e) { /* ignore */ } }
  }
  function openCook(tab) {
    if (!phase11On()) return false;
    v3(); loadMeta();
    if (tab) v3().cookTab = tab;
    if (cookingNow().unreadTreats > 0) send({ t: 'treat_read' });
    renderCook();
    openModal('#mCook');
    sfxPlay('click');
  }
  function openPost(tab) {
    if (!phase11On()) return false;
    v3(); loadMeta();
    if (tab) v3().postTab = tab;
    send({ t: 'post' });
    renderPost();
    openModal('#mPost');
    sfxPlay('click');
  }
  function openFlea(tab) {
    if (!phase11On()) return false;
    v3(); loadMeta();
    if (tab) v3().fleaTab = tab;
    send({ t: 'flea' });
    renderFlea();
    openModal('#mFlea');
    sfxPlay('click');
  }

  /* =========================================================
     ① 🍳 요리 · 찻집 렌더
     ========================================================= */
  function buffBadge(b) {
    const t1 = BUFF_NAME[b.type] || b.type;
    const parts = [`${(metaC() && (metaC().buffTypes.find(x => x.key === b.type) || {}).emoji) || '✨'} ${t1} +${b.pct}%`];
    if (b.type2) parts.push(`${(metaC() && (metaC().buffTypes.find(x => x.key === b.type2) || {}).emoji) || '✨'} ${BUFF_NAME[b.type2] || b.type2} +${b.pct2}%`);
    return parts.join(' · ') + ` · ${Math.max(1, Math.round((b.ms || 0) / 60))}분`;
  }
  function renderCook() {
    const el = $('#mCook'); if (!el) return;
    const mc = metaC(), cn = cookingNow(), V = v3();
    const tabs = $('#cookTabs', el);
    if (tabs) {
      const T = [['recipes', '🥘 레시피'], ['pantry', `🧺 보관함 ${Object.values(cn.dishes || {}).reduce((a, b) => a + b, 0) || ''}`.trim()], ['book', `📖 도감 ${cn.discoveredCount || (cn.discovered || []).length || 0}/${mc ? mc.recipes.length : 22}`]];
      tabs.innerHTML = T.map(([k, lab]) => `<button type="button" class="tab ${V.cookTab === k ? 'on' : ''}" data-v3="cooktab:${k}">${lab}</button>`).join('');
    }
    const body = $('#cookBody', el);
    const foot = $('#cookFoot', el);
    if (!mc) { if (body) body.innerHTML = '<p class="muted">요리 정보를 불러오는 중…</p>'; return; }
    if (V.cookTab === 'pantry') {
      const dishes = Object.entries(cn.dishes || {}).filter(([, n]) => n > 0);
      const treats = (cn.treats || []).slice().reverse();
      let html = '';
      if (!dishes.length) html += `<div class="v3-empty">🧺 보관 중인 요리가 없어요. <b>레시피</b> 탭에서 재료로 요리를 만들어 보세요!</div>`;
      else {
        html += `<div class="cook-grid">` + dishes.map(([id, n]) => dishCard(mc, id, n, true)).join('') + `</div>`;
      }
      if (V.cookServe && dishes.some(([id]) => id === V.cookServe)) html += servePanel(mc, V.cookServe);
      if (treats.length) {
        html += `<div class="v3-sub">🍽️ 받은 대접</div><div class="treat-list">` + treats.slice(0, 5).map(t => `<div class="treat-row"><span class="tr-emo">${esc(t.emoji)}</span><b>${esc(t.name)}</b><span class="muted">${esc(t.fromNick)} 님이 대접 · 보관함에 넣어 두었어요</span></div>`).join('') + `</div>`;
      }
      if (body) body.innerHTML = html;
    } else if (V.cookTab === 'book') {
      htmlBook(mc, cn, body);
    } else {
      const blocks = ['drink', 'dish', 'dessert'].map(cat => {
        const cdef = mc.categories.find(c => c.key === cat) || { name: cat, emoji: '🍽️' };
        const list = mc.recipes.filter(r => r.cat === cat);
        return `<div class="v3-sub">${cdef.emoji || ''} ${esc(cdef.name)} <small class="muted">${list.length}종</small></div><div class="cook-grid">` + list.map(r => recipeCard(r)).join('') + `</div>`;
      }).join('');
      if (body) body.innerHTML = blocks;
    }
    paintIcons(el);
    if (foot) {
      const act = (cn.activeBuffs || []).filter(b => b.until > nowSrv());
      const warns = act.length ? act.map(b => `${b.emoji} ${esc(b.name)} +${b.pct}%`).join(' · ') : '활성 버프 없음';
      foot.textContent = `🍳 만든 요리 ${cn.cookedTotal || 0}개 · ${warns} · 소품 곁에서 먹으면 소품 버프! (피크닉 매트·벤치·모닥불·분수·찻집)`;
    }
  }
  function recipeCard(r) {
    const needs = (r.needs || []).map(n => {
      const have = invOf(n.kind, n.key);
      return `<span class="need ${have >= n.need ? 'ok' : 'lack'}">${esc(n.emoji)} ${esc(n.name)} ${have}/${n.need}</span>`;
    }).join('');
    const ok = (r.needs || []).every(n => invOf(n.kind, n.key) >= n.need);
    return `<div class="cook-rc" data-rec="${esc(r.id)}">
      <canvas class="dish-ic" data-dish="${esc(r.id)}" data-size="54"></canvas>
      <div class="rc-main"><div class="rc-name"><b>${esc(r.name)}</b><span class="rc-tier">${'⭐'.repeat(r.tier || 1)}</span></div>
        <div class="rc-buff">${esc(buffBadge(r.buff))}</div>
        <div class="rc-needs">${needs}</div>
        <button type="button" class="btn tiny green rc-cook" data-v3="cook:${esc(r.id)}" ${ok ? '' : 'disabled'}>🍳 요리</button>
      </div></div>`;
  }
  function dishCard(mc, id, n, pantry) {
    const r = mc.recipes.find(x => x.id === id); if (!r) return '';
    const sellBase = r.sellBase || 120;
    const sellPrice = (window.PorongJobBuffs && PorongJobBuffs.dishSellPrice) ? PorongJobBuffs.dishSellPrice(S.me, sellBase) : sellBase;
    return `<div class="cook-rc pantry" data-rec="${esc(id)}">
      <canvas class="dish-ic" data-dish="${esc(id)}" data-size="54"></canvas>
      <div class="rc-main"><div class="rc-name"><b>${esc(r.name)}</b><span class="rc-n">×${n}</span></div>
        <div class="rc-buff">${esc(buffBadge(r.buff))}</div>
        <div class="rc-acts">
          <button type="button" class="btn tiny green" data-v3="eat:${esc(id)}">😋 먹기</button>
          <button type="button" class="btn tiny" data-v3="serve:${esc(id)}">🎁 대접</button>
          <button type="button" class="btn tiny ghost rc-sell" data-v3="sell:${esc(id)}" title="허브 요리사 +15% · 황금 드래곤 +30%">🪙 판매 ${sellPrice}</button>
        </div>
      </div></div>`;
  }
  function servePanel(mc, id) {
    const r = mc.recipes.find(x => x.id === id);
    if (!r) return '';
    const npcs = (S.npcs || []).filter(n => n && n.id);
    const npcRows = npcs.map(n => {
      const isFav = !!(mc.npcFav && mc.npcFav[n.templateId] && mc.npcFav[n.templateId].includes(id));
      return `<button type="button" class="serve-opt" data-v3="servenpc:${esc(n.id)}:${esc(id)}"><b>${esc(n.name || '주민')}</b><small>${esc(n.role || n.species || '주민')}${isFav ? ' · 💖 최애 요리!' : ''}</small></button>`;
    }).join('');
    const peers = (typeof coopPeers === 'function' ? coopPeers() : []).map(pr => `<button type="button" class="serve-opt" data-v3="servefriend:${esc(pr.id)}:${esc(id)}"><b>${esc(pr.nick || '친구')}</b><small>같은 마을 친구에게 대접</small></button>`).join('');
    return `<div class="serve-panel"><div class="sp-head"><b>🎁 ${esc(r.name)}을(를) 누구에게 대접할까요?</b><button type="button" class="btn tiny ghost" data-v3="serveclose">닫기</button></div>
      <div class="sp-sec">주민 <small class="muted">호감도 상승 · 최애 요리는 +10 더!</small></div><div class="sp-grid">${npcRows || '<span class="muted">마을에 주민이 없어요.</span>'}</div>
      <div class="sp-sec">함께 있는 친구 <small class="muted">보관함으로 선물 · 하루 5번 · 같은 친구 3번</small></div><div class="sp-grid">${peers || '<span class="sp-empty muted">지금 같은 마을에 함께 있는 친구가 없어요.</span>'}</div></div>`;
  }
  function htmlBook(mc, cn, body) {
    const got = new Set(cn.discovered || []);
    const cards = mc.recipes.map(r => {
      const ok = got.has(r.id);
      return `<div class="book-cell ${ok ? 'got' : 'locked'}" data-rec="${esc(r.id)}">
        ${ok ? `<canvas class="dish-ic" data-dish="${esc(r.id)}" data-size="52"></canvas>` : `<div class="book-q">?</div>`}
        <b>${ok ? esc(r.name) : '??? ?'}</b><small>${ok ? esc(buffBadge(r.buff)) : `${'⭐'.repeat(r.tier || 1)} · 아직 안 만들어 봤어요`}</small></div>`;
    }).join('');
    if (body) body.innerHTML = `<div class="book-head">📖 요리 도감 <b>${got.size}/${mc.recipes.length}</b> · 처음 만든 요리는 🆕 도감 등록 + 명성!</div><div class="book-grid">${cards}</div>`;
  }

  /* ---------- 요리 액션 ---------- */
  function cookAct(a, el) {
    if (a.startsWith('cooktab:')) { v3().cookTab = a.slice(8); renderCook(); return; }
    if (a.startsWith('cook:')) { send({ t: 'cook', id: a.slice(5) }); sfxPlay('click'); return; }
    if (a.startsWith('eat:')) { send({ t: 'eat_dish', id: a.slice(4) }); sfxPlay('click'); return; }
    if (a.startsWith('sell:')) { send({ t: 'cook_sell', id: a.slice(5) }); sfxPlay('coin'); return; }
    if (a.startsWith('serve:')) { const id = a.slice(6); v3().cookServe = v3().cookServe === id ? null : id; renderCook(); return; }
    if (a === 'serveclose') { v3().cookServe = null; renderCook(); return; }
    if (a.startsWith('servenpc:')) {
      const [, npcId, id] = a.split(':');
      send({ t: 'serve_npc', npcId, id }); v3().cookServe = null; sfxPlay('click'); renderCook(); return;
    }
    if (a.startsWith('servefriend:')) {
      const [, toId, id] = a.split(':');
      send({ t: 'serve_friend', toId, id }); v3().cookServe = null; sfxPlay('click'); renderCook(); return;
    }
  }

  /* =========================================================
     ② 🛍️ 플리마켓 렌더
     ========================================================= */
  function fmtLeftMs(ms) {
    ms = Math.max(0, ms | 0);
    const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000);
    if (h > 0) return `${h}시간 ${m}분`;
    if (m > 0) return `${m}분 ${s}초`;
    return `${s}초`;
  }
  function kstText(ts) {
    if (!ts) return '—';
    try {
      const d = new Date(ts);
      return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
    } catch (e) { return new Date(ts).toLocaleString(); }
  }
  function renderFlea() {
    const el = $('#mFlea'); if (!el) return;
    const mf = metaF(), fv = v3().flea, V = v3();
    const open = !!(fv && fv.open);
    const tabs = $('#fleaTabs', el);
    if (tabs) {
      const T = [['barter', '🧺 물물교환'], ['guest', `🏪 이웃 가판대 ${fv && fv.guests ? fv.guests.length : 0}`], ['guide', '📜 안내']];
      tabs.innerHTML = T.map(([k, lab]) => `<button type="button" class="tab ${V.fleaTab === k ? 'on' : ''}" data-v3="fleatab:${k}">${lab}</button>`).join('');
    }
    const body = $('#fleaBody', el), foot = $('#fleaFoot', el);
    if (!body) return;
    if (!fv) { body.innerHTML = '<p class="muted">플리마켓 정보를 불러오는 중…</p>'; return; }
    const statusCls = open ? 'open' : 'closed';
    const untilTxt = open ? `지금 열려 있어요! ${fv.reason === 'manual' ? '수동 플리마켓' : fv.reason === 'forced' ? '시연 모드' : '주말 플리마켓'} · ${fmtLeftMs(fv.until - Date.now())} 남음` : `닫힘 · 다음 열림 ${kstText(fv.nextOpenAt)}`;
    const ownerOnly = typeof isMyVillage === 'function' && isMyVillage();
    let html = `<div class="flea-banner ${statusCls}"><div><b>${open ? '🛍️ 주간 플리마켓 진행 중!' : '🎪 주간 플리마켓'}</b><span>${esc(fv.windowText || '토·일 10:00~22:00 (KST)')}</span></div>
      <div class="fb-status">${esc(untilTxt)}</div>
      ${ownerOnly ? `<button type="button" class="btn tiny ${open ? 'ghost' : 'green'}" data-v3="fleamanual" ${(open && fv.reason === 'manual') || (fv.ownerDaily && fv.ownerDaily.manualUsedToday) ? '' : ''}>🎪 오늘 플리마켓 열기 (하루 1회·${Math.round(((mf && mf.config.manualMs) || 7200000) / 60000)}분)</button>` : ''}
      <button type="button" class="btn tiny ghost" data-v3="fleastall">🧺 시세 진열(가판대) 열기</button></div>`;
    if (V.fleaTab === 'barter') html += fleaBarterHtml(mf, fv, open);
    else if (V.fleaTab === 'guest') html += fleaGuestHtml(fv, open);
    else html += fleaGuideHtml(mf, fv);
    body.innerHTML = html;
    paintIcons(el);
    if (foot) {
      const od = fv.ownerDaily || {};
      foot.textContent = `오늘 물물교환 등록 ${od.listUsed || 0}/${od.listLimit || 5} · 교환 ${od.exchangeUsed || 0}/${od.exchangeLimit || 5} · NPC 구경·흥정 반응은 열림 중 자동으로!`;
    }
  }
  function barterCatalog() { return (metaF() && metaF().barterCatalog) || []; }
  function optHtml(list, sel, dataKey) {
    return list.map(it => `<option value="${esc(it.kind)}:${esc(it.key)}" ${dataKey === it.kind + ':' + it.key ? 'selected' : ''}>${esc(it.emoji)} ${esc(it.name)}</option>`).join('');
  }
  function fleaBarterHtml(mf, fv, open) {
    const V = v3(), B = V.barter, cat = barterCatalog();
    const kinds = ['crop', 'fish', 'gift', 'seed'];
    const catOf = k => cat.filter(it => it.kind === k);
    const makeSel = (k, key, attr) => `<select ${attr} class="v3-sel">${kinds.map(kk => `<optgroup label="${KIND_KO[kk] || kk}">${optHtml(catOf(kk), null, k + ':' + key)}</optgroup>`).join('')}</select>`.replace(`value="${esc(k)}:${esc(key)}"`, `value="${esc(k)}:${esc(key)}" selected`);
    const myHave = invOf(B.kind, B.key), wantHave = invOf(B.wantKind, B.wantKey);
    const myMeta = itemMetaOf(B.kind, B.key), wantMeta = itemMetaOf(B.wantKind, B.wantKey);
    const mine = (fv.ownerBarters || []);
    const guestsBarters = (fv.guests || []).flatMap(g => (g.barters || []).map(l => ({ ...l, booth: g.ownerNick, boothId: g.ownerId })));
    const row = (l, sellerId, sellerNick, mineFlag) => `<div class="flea-row">
      <span class="fr-item"><b>${esc(l.emoji)} ${esc(l.name)}</b> ×${l.qty}</span>
      <span class="fr-arrow">↔</span>
      <span class="fr-want"><b>${esc(l.want.emoji)} ${esc(l.want.name)}</b> ×${l.want.qty}</span>
      <small class="muted">${esc(sellerNick)}</small>
      ${mineFlag
        ? `<button type="button" class="btn tiny ghost" data-v3="barterunlist:${esc(l.id)}">↩ 내리기</button>`
        : `<button type="button" class="btn tiny green" data-v3="barterex:${esc(sellerId)}:${esc(l.id)}">↔ 교환하기 (보유 ${wantHave})</button>`}
    </div>`;
    let html = `<div class="flea-form">
      <div class="ff-title">🧺 물물교환 등록 <small class="muted">${open ? '플리마켓 열림 중 — 동네 누구나 교환!' : '플리마켓이 닫혀도 내 물물교환 진열은 언제든 올릴 수 있어요'}</small></div>
      <div class="ff-line">내 물건 <select data-v3change="barterKind" class="v3-sel">${kinds.map(k => `<option value="${k}" ${k === B.kind ? 'selected' : ''}>${KIND_KO[k]}</option>`).join('')}</select>
        <select data-v3change="barterKey" class="v3-sel">${optHtml(catOf(B.kind), null, B.kind + ':' + B.key)}</select>
        <input type="number" class="v3-num" min="1" max="10" value="${B.qty}" data-v3change="barterQty"> <small class="muted">보유 ${myHave}</small></div>
      <div class="ff-line">받고 싶은 <select data-v3change="barterWantKind" class="v3-sel">${kinds.map(k => `<option value="${k}" ${k === B.wantKind ? 'selected' : ''}>${KIND_KO[k]}</option>`).join('')}</select>
        <select data-v3change="barterWantKey" class="v3-sel">${optHtml(catOf(B.wantKind), null, B.wantKind + ':' + B.wantKey)}</select>
        <input type="number" class="v3-num" min="1" max="10" value="${B.wantQty}" data-v3change="barterWantQty"> <small class="muted">보유 ${wantHave}</small></div>
      <div class="ff-hint">${esc(myMeta.emoji)} ${esc(myMeta.name)} ×${B.qty} ↔ ${esc(wantMeta.emoji)} ${esc(wantMeta.name)} ×${B.wantQty} · 가치 차이 6배 이내만 · 하루 등록 ${(fv.ownerDaily || {}).listLimit || 5}번</div>
      <button type="button" class="btn small green" data-v3="barterlist">🧺 물물교환 올리기</button>
    </div>`;
    html += `<div class="v3-sub">🔄 진열된 물물교환 <small class="muted">${mine.length + guestsBarters.length}개</small></div>`;
    if (!mine.length && !guestsBarters.length) html += `<div class="v3-empty">아직 진열된 물물교환이 없어요. 첫 물건을 올려 보세요!</div>`;
    else html += `<div class="flea-list">${mine.map(l => row(l, null, '내 진열', true)).join('')}${guestsBarters.map(l => row(l, l.boothId, l.booth + ' 가판대', false)).join('')}</div>`;
    return html;
  }
  function fleaGuestHtml(fv, open) {
    if (!open) return `<div class="v3-empty">🏪 이웃 가판대는 플리마켓이 열리는 동안(토·일 10:00~22:00, 또는 주인이 수동으로 열 때) 열려요.<br>같은 마을에 함께 있는 친구가 자기 가판대를 광장에 펼쳐요!</div>`;
    const guests = fv.guests || [];
    let html = `<div class="v3-sub">🏪 광장 이웃 가판대 <small class="muted">${guests.length}/${fv.maxGuestStalls || 3} · 같은 마을에 함께 있는 친구의 가판대</small></div>`;
    if (!guests.length) html += `<div class="v3-empty">지금은 함께 있는 친구가 없어요. 친구가 내 마을에 놀러 오면 이곳에 자기 가판대가 열려요!</div>`;
    for (const g of guests) {
      const ls = (g.stall && g.stall.listings) || [];
      html += `<div class="booth-card"><div class="bc-head"><b>🏪 ${esc(g.ownerNick)}의 가판대</b><small class="muted">(${g.slot.x},${g.slot.y})${g.mine ? ' · 내 가판대' : ''}</small></div>`;
      if (!ls.length) html += `<div class="muted small">진열된 물건이 없어요.</div>`;
      html += ls.map(l => `<div class="flea-row"><span class="fr-item"><b>${esc(l.emoji)} ${esc(l.name)}</b> ×${l.qty}</span>
        <span class="fr-price">🪙${l.unit}${l.boosted ? ` <i>×${l.mult}</i>` : ''}</span>
        <small class="muted">${esc(g.ownerNick)}</small>
        ${g.mine ? '' : `<button type="button" class="btn tiny green" data-v3="fleabuy:${esc(g.ownerId)}:${esc(l.id)}">🪙 사기</button>`}</div>`).join('');
      html += `</div>`;
    }
    const os = (fv.ownerStall && fv.ownerStall.listings) || [];
    html += `<div class="booth-card"><div class="bc-head"><b>🧺 우리 마을 가판대(주인 진열)</b><small class="muted">(${FLEA_OWNER.x},${FLEA_OWNER.y})</small></div>`;
    if (!os.length) html += `<div class="muted small">주인 진열이 비어 있어요 — <b>시세 진열(가판대)</b>에서 물건을 올려 보세요.</div>`;
    html += os.map(l => `<div class="flea-row"><span class="fr-item"><b>${esc(l.emoji)} ${esc(l.name)}</b> ×${l.qty}</span>
        <span class="fr-price">🪙${l.unit}${l.boosted ? ` <i>×${l.mult}</i>` : ''}</span>
        <small class="muted">오늘 시세</small>
        ${isMyVillage() ? '<small class="muted">내 가판대는 친구가 사 가요!</small>' : `<button type="button" class="btn tiny green" data-v3="fleabuy::${esc(l.id)}">🪙 사기</button>`}</div>`).join('');
    html += `</div>`;
    return html;
  }
  function fleaGuideHtml(mf, fv) {
    const lines = (mf && mf.npcLines) || [];
    return `<div class="flea-guide">
      <div class="fg-row"><b>🕒 열리는 시간</b><span>${esc((mf && mf.windowText) || '토·일 10:00~22:00 (KST)')} · 마을 주인이 하루 1회 2시간 수동으로 열 수 있어요.</span></div>
      <div class="fg-row"><b>🧺 물물교환</b><span>작물·물고기·선물·희귀 씨앗을 서로 맞바꿔요. 내 물건은 에스크로로 맡겨지고, 내리면 그대로 돌려받아요. 가치 차이는 6배까지!</span></div>
      <div class="fg-row"><b>🏪 이웃 가판대</b><span>플리마켓이 열리면 같은 마을에 있는 친구도 광장 슬롯(${FLEA_GUEST.map(s => `(${s.x},${s.y})`).join(' ')})에 자기 가판대를 펼쳐요. 오늘 시세 그대로 사고팔아요.</span></div>
      <div class="fg-row"><b>🎪 NPC 구경·흥정</b><span>열림 중 주민이 가판대 앞에서 이모지와 흥정 멘트를 띄워요: ${lines.slice(0, 6).map(l => l.emoji).join(' ')}</span></div>
      <div class="fg-row"><b>🍳 같이 쓰면 좋아요</b><span>'시세 호황' 버프를 먹고 팔면 코인이 더 들어와요!</span></div>
    </div>`;
  }
  function v3Change(k, el) {
    if (/^post/.test(k)) return postChange(k, el);
    return fleaChange(k, el);
  }
  function fleaAct(a) {
    const V = v3();
    if (a.startsWith('fleatab:')) { V.fleaTab = a.slice(8); renderFlea(); return; }
    if (a === 'fleamanual') { send({ t: 'flea_manual_start' }); sfxPlay('click'); return; }
    if (a === 'fleastall') { closeModal('#mFlea'); if (typeof openMarketModal === 'function') openMarketModal('stall'); return; }
    if (a === 'barterlist') { send({ t: 'flea_list', ...V.barter }); sfxPlay('click'); return; }
    if (a.startsWith('barterunlist:')) { send({ t: 'flea_unlist', id: a.slice(13) }); sfxPlay('click'); return; }
    if (a.startsWith('barterex:')) { const [, sid, id] = a.split(':'); send({ t: 'flea_exchange', sellerId: sid || undefined, id }); sfxPlay('click'); return; }
    if (a.startsWith('fleabuy:')) { const [, sid, id] = a.split(':'); send({ t: 'flea_buy', sellerId: sid || undefined, id, qty: 1 }); sfxPlay('click'); return; }
  }
  function fleaChange(k, el) {
    const B = v3().barter, cat = barterCatalog();
    if (k === 'barterKind') { B.kind = el.value; const first = cat.find(i => i.kind === B.kind); B.key = first ? first.key : ''; }
    else if (k === 'barterKey') { const [kd, ky] = el.value.split(':'); B.kind = kd; B.key = ky; }
    else if (k === 'barterWantKind') { B.wantKind = el.value; const first = cat.find(i => i.kind === B.wantKind && !(i.kind === B.kind && i.key === B.key)); B.wantKey = first ? first.key : ''; }
    else if (k === 'barterWantKey') { const [kd, ky] = el.value.split(':'); B.wantKind = kd; B.wantKey = ky; }
    else if (k === 'barterQty') B.qty = Math.max(1, Math.min(10, parseInt(el.value, 10) || 1));
    else if (k === 'barterWantQty') B.wantQty = Math.max(1, Math.min(10, parseInt(el.value, 10) || 1));
    else if (k === 'postGiftKey') { const [kd, ky] = el.value.split(':'); const G = v3().postGift; G.on = true; G.kind = kd; G.key = ky; }
    else if (k === 'postGiftQty') { v3().postGift.qty = Math.max(1, Math.min(10, parseInt(el.value, 10) || 1)); }
    renderFleaIfOpen(); renderPostIfOpen();
  }

  /* =========================================================
     ③ ✉️ 우체국 · 타임캡슐 렌더
     ========================================================= */
  function renderPost() {
    const el = $('#mPost'); if (!el) return;
    const V = v3(), mp = metaP(), pv = V.post;
    const tabs = $('#postTabs', el);
    const sm = postSummaryNow();
    if (tabs) {
      const T = [['inbox', `📮 받은 편지 ${sm.unread ? `(${sm.unread})` : ''}`.trim()], ['write', '✍️ 편지 쓰기'], ['sent', '📤 보낸 편지'], ['capsule', `⏳ 타임캡슐 ${capsulesNow().filter(c => c.ready && !c.opened).length ? '✨' : ''}`.trim()]];
      tabs.innerHTML = T.map(([k, lab]) => `<button type="button" class="tab ${V.postTab === k ? 'on' : ''}" data-v3="posttab:${k}">${lab}</button>`).join('');
    }
    const body = $('#postBody', el), foot = $('#postFoot', el);
    if (!body) return;
    if (V.postTab === 'write') body.innerHTML = postWriteHtml(mp);
    else if (V.postTab === 'sent') body.innerHTML = postSentHtml(pv);
    else if (V.postTab === 'capsule') body.innerHTML = postCapsuleHtml(mp);
    else body.innerHTML = postInboxHtml(pv, mp);
    paintIcons(el);
    if (foot) {
      const d = (pv && pv.daily) || NullDaily();
      foot.textContent = `오늘 편지 ${d.lettersUsed}/${d.lettersLimit}통 · 선물 ${d.giftsUsed}/${d.giftsLimit}개 · 같은 친구 ${d.perTargetLimit}통/${d.giftSameTargetLimit}선물 · 타임캡슐은 ${mp ? mp.limits.capsuleDays : 7}일 뒤에 열려요`;
    }
  }
  function NullDaily() { return { lettersUsed: 0, lettersLimit: 10, giftsUsed: 0, giftsLimit: 5, perTargetLimit: 5, giftSameTargetLimit: 3, giftQtyMax: 10 }; }
  function capsulesNow() { return villageCapsules(); }
  function postInboxHtml(pv, mp) {
    if (!pv) return '<p class="muted">우편함을 불러오는 중…</p>';
    const inbox = pv.inbox || [];
    if (!inbox.length) return `<div class="v3-empty">📮 아직 받은 편지가 없어요. <b>편지 쓰기</b> 탭에서 친구 코드로 첫 편지를 보내 보세요!</div>`;
    return `<div class="post-list">` + inbox.map(e => {
      const unread = !e.readAt;
      const gift = e.gift ? `<div class="post-gift"><span>🎁 ${esc(e.gift.emoji)} ${esc(e.gift.name)} ×${e.gift.qty}</span>${e.claimedAt ? `<small class="muted">받음</small>` : `<button type="button" class="btn tiny green" data-v3="postclaim:${esc(e.id)}">🎁 받기</button>`}</div>` : '';
      const rep = e.replyTo && e.replyTo.text ? `<div class="post-quote">↩ "${esc(e.replyTo.text)}"에게 답장</div>` : '';
      return `<div class="post-item ${unread ? 'unread' : ''} ${e.kind === 'capsule' ? 'capsule' : ''}" data-id="${esc(e.id)}">
        <div class="pi-head"><b>${e.kind === 'capsule' ? '⏳' : '💌'} ${esc(e.fromNick || '친구')}</b><small class="muted">${kstText(e.at)}</small>${unread ? '<span class="pi-new">NEW</span>' : ''}</div>
        ${rep}${gift}
        <div class="pi-text">${esc(e.text || '')}</div>
        <div class="pi-acts">
          ${unread && e.kind !== 'capsule' ? `<button type="button" class="btn tiny" data-v3="postread:${esc(e.id)}">📖 읽기</button>` : ''}
          ${e.kind !== 'capsule' && e.fromId ? `<button type="button" class="btn tiny ghost" data-v3="postreply:${esc(e.id)}">↩ 답장</button>` : ''}
          ${e.kind !== 'capsule' ? `<button type="button" class="btn tiny ghost" data-v3="postdel:${esc(e.id)}">🗑</button>` : ''}
        </div></div>`;
    }).join('') + `</div>`;
  }
  function giftOptionsHtml() {
    const G = v3().postGift;
    const have = [];
    const kinds = ['crop', 'fish', 'gift', 'dish', 'seed'];
    for (const kk of kinds) {
      if (kk === 'crop') for (const [k, n] of Object.entries((S.me && S.me.garden && S.me.garden.crops) || {})) if (n > 0) have.push({ kind: kk, key: k, n });
      if (kk === 'fish') for (const [k, v] of Object.entries((S.me && S.me.fishing && S.me.fishing.bag) || {})) if (v && v.count > 0) have.push({ kind: kk, key: k, n: v.count });
      if (kk === 'gift') for (const [k, n] of Object.entries((S.me && S.me.gifts) || {})) if (n > 0) have.push({ kind: kk, key: k, n });
      if (kk === 'dish') for (const [k, n] of Object.entries((cookingNow().dishes) || {})) if (n > 0) have.push({ kind: kk, key: k, n });
      if (kk === 'seed' && (S.me && S.me.rareSeeds > 0)) have.push({ kind: kk, key: 'rare', n: S.me.rareSeeds });
    }
    return have.map(it => { const m = itemMetaOf(it.kind, it.key); return `<option value="${esc(it.kind)}:${esc(it.key)}" ${G.on && G.kind === it.kind && G.key === it.key ? 'selected' : ''}>${esc(m.emoji)} ${esc(m.name)} (보유 ${it.n})</option>`; }).join('');
  }
  function postWriteHtml(mp) {
    const V = v3(), lk = V.postLookup, rp = V.postReply, G = V.postGift;
    const stamps = (mp && mp.stamps) || [{ emoji: '🌸', name: '꽃씨 우표' }, { emoji: '✉️', name: '봉투 우표' }, { emoji: '⏳', name: '타임캡슐 우표' }, { emoji: '🌱', name: '새싹 우표' }];
    const maxLen = (mp && mp.limits.letterTextMax) || 140;
    const replyTxt = rp && rp.text ? `<div class="post-reply-chip">↩ "${esc(rp.text)}"에게 답장 중 <button type="button" class="btn tiny ghost" data-v3="postreplyoff">취소</button></div>` : '';
    return `<div class="post-write">
      ${replyTxt}
      <div class="pw-row"><label>받는 친구 코드</label>
        <input type="text" id="postCodeInput" class="v3-in" placeholder="PRG-XXXX" maxlength="12" value="${esc((lk && lk.code) || '')}" autocomplete="off">
        <button type="button" class="btn small" data-v3="postlookup">🔎 확인</button></div>
      ${lk ? (lk.ok ? `<div class="post-lookup ok">✅ <b>${esc(lk.nick)}</b> 님의 온실 마을로 보내요!</div>` : `<div class="post-lookup bad">❌ ${esc(lk.error || '그 친구 코드를 찾을 수 없어요.')}</div>`) : ''}
      <div class="pw-stamps">${stamps.map((s, i) => `<button type="button" class="stamp-btn ${V.postStamp === i ? 'on' : ''}" data-v3="poststamp:${i}" title="${esc(s.name)}">${esc(s.emoji)}</button>`).join('')}<small class="muted">편지지 우표(장식)</small></div>
      <textarea id="postTextInput" class="v3-ta" maxlength="${maxLen}" placeholder="짧은 안부, 고마운 마음, 오늘의 마을 소식을 적어 보세요 (최대 ${maxLen}자)">${esc(V.postDraft || '')}</textarea>
      <div class="pw-gift"><label><input type="checkbox" id="postGiftOn" ${G.on ? 'checked' : ''} data-v3change="postGiftOn"> 🎁 작은 선물 동봉</label>
        ${G.on ? `<select data-v3change="postGiftKey" class="v3-sel">${giftOptionsHtml() || '<option value="">보낼 수 있는 물건이 없어요</option>'}</select>
        <input type="number" class="v3-num" min="1" max="${(mp && mp.limits.giftQtyMax) || 10}" value="${G.qty}" data-v3change="postGiftQty"><small class="muted">개</small>` : ''}</div>
      <div class="pw-acts"><button type="button" class="btn green" data-v3="postsend">📮 편지 보내기</button><small class="muted">오프라인 친구에게도 전해져요 — 다음 접속 때 우편함에서 확인!</small></div>
    </div>`;
  }
  function postSentHtml(pv) {
    if (!pv) return '<p class="muted">불러오는 중…</p>';
    const sent = pv.sent || [];
    if (!sent.length) return '<div class="v3-empty">📤 아직 보낸 편지가 없어요.</div>';
    return `<div class="post-list">` + sent.map(s => `<div class="post-item sent">
      <div class="pi-head"><b>${esc(s.kind === 'gift' ? '🎁' : '💌')} → ${esc(s.toNick)}</b><small class="muted">${kstText(s.at)}</small><span class="pi-read">${s.read ? '읽음 ✓' : '안 읽음'}</span></div>
      ${s.gift ? `<div class="post-gift"><span>🎁 ${esc(s.gift.emoji)} ${esc(s.gift.name)} ×${s.gift.qty}</span></div>` : ''}
      <div class="pi-text">${esc(s.text || '')}</div></div>`).join('') + `</div>`;
  }
  function postCapsuleHtml(mp) {
    const caps = capsulesNow();
    const isMine = !S.village || !S.village.ownerId || S.village.ownerPlayerId === S.me?.id || S.village.ownerId === S.me?.id;
    const owner = S.village?.ownerNick || S.me?.nick || '우리';
    const maxT = (mp && mp.limits.capsuleTitleMax) || 24, maxX = (mp && mp.limits.capsuleTextMax) || 120;
    const nowC = nowSrv();
    const rows = caps.map(c => {
      const left = Math.max(0, (Number(c.openAt) || 0) - nowC);
      const state = c.opened ? 'opened' : (left <= 0 ? 'ready' : 'sealed');
      const who = (c.buriedBy || []).map(x => x.nick).join(' · ') || '누군가';
      let inner = `<div class="cap-head"><b>${state === 'opened' ? '📜' : state === 'ready' ? '✨' : '⏳'} ${esc(c.title)}</b><small class="muted">${who} · ${kstText(c.buriedAt)} 묻음</small></div>`;
      if (state === 'sealed') {
        inner += `<div class="cap-count">🕰️ <span class="cap-time">${esc(fmtLeftMs(left))}</span> 뒤에 열려요 <small class="muted">(쪽지 ${c.notesCount || 0}줄)</small></div>
          <div class="cap-note"><input type="text" class="v3-in" id="capNote_${esc(c.id)}" maxlength="${maxX}" placeholder="함께 있는 친구라면 한 줄 쪽지를 더해요"><button type="button" class="btn tiny" data-v3="capnote:${esc(c.id)}">✍️ 쪽지 넣기</button></div>`;
      } else if (state === 'ready') {
        inner += `<div class="cap-count ready">✨ 지금 열 수 있어요! (묻은 지 ${esc(fmtLeftMs((c.openAt - c.buriedAt)))} 지남) · 쪽지 ${c.notesCount || 0}줄</div>
          <button type="button" class="btn small green cap-open-btn" data-v3="capsuleopen:${esc(c.id)}">⏳ 타임캡슐 열어 보기</button>`;
      } else {
        inner += `<div class="cap-text">"${esc(c.text || '')}"</div>`;
        if (c.notes && c.notes.length) inner += `<div class="cap-notes">${c.notes.map(n => `<div>✍️ <b>${esc(n.nick)}</b> ${esc(n.text)}</div>`).join('')}</div>`;
        inner += `<div class="cap-opened">🔓 ${esc((c.openedBy || []).map(x => x.nick).join(' · ') || '누군가')} 님이 ${kstText(c.openedAt)} 열었어요</div>`;
      }
      return `<div class="cap-item ${state}" data-openat="${Number(c.openAt) || 0}" data-cap="${esc(c.id)}">${inner}</div>`;
    }).join('');
    const mems = ((v3().post && v3().post.memories) || []).slice(0, 3);
    return `<div class="cap-form"><div class="v3-sub">⏳ 새 타임캡슐 묻기 <small class="muted">${esc(owner)} 마을 · ${mp ? mp.limits.capsuleDays : 7}일 뒤에 열려요 · 함께 있는 친구는 쪽지로 함께!</small></div>
        <div class="pw-row"><input type="text" id="capTitleInput" class="v3-in" maxlength="${maxT}" placeholder="제목 (예: 가을의 우리, 내년 봄의 약속)"></div>
        <textarea id="capTextInput" class="v3-ta" maxlength="${maxX}" placeholder="타임캡슐에 넣을 편지 — ${mp ? mp.limits.capsuleDays : 7}일 뒤에 함께 열어요"></textarea>
        <button type="button" class="btn small green" data-v3="capsulebury">⏳ 타임캡슐 묻기</button></div>
      <div class="v3-sub">📦 마을 타임캡슐 <small class="muted">${caps.length}개</small></div>
      ${rows || '<div class="v3-empty">아직 묻은 타임캡슐이 없어요. 첫 타임캡슐을 묻어 보세요!</div>'}
      ${mems.length ? `<div class="v3-sub">📖 추억 기록</div><div class="cap-mems">${mems.map(m => `<div>⏳ <b>${esc(m.title)}</b> — ${esc((m.participants || []).map(x => x.nick).join(' · '))} (${kstText(m.at)})</div>`).join('')}</div>` : ''}`;
  }
  function postAct(a) {
    const V = v3();
    if (a.startsWith('posttab:')) {
      V.postTab = a.slice(8);
      if (V.postTab === 'inbox' || V.postTab === 'capsule' || V.postTab === 'sent') send({ t: 'post' });
      renderPost(); return;
    }
    if (a.startsWith('postread:')) { send({ t: 'post_read', id: a.slice(9) }); updatePostBadge(); return; }
    if (a.startsWith('postclaim:')) { send({ t: 'post_claim', id: a.slice(10) }); return; }
    if (a.startsWith('postdel:')) { send({ t: 'post_delete', id: a.slice(8) }); return; }
    if (a.startsWith('postreply:')) {
      const id = a.slice(10);
      const e = ((V.post && V.post.inbox) || []).find(x => x.id === id);
      if (!e) return;
      V.postReply = { id: e.id, text: (e.text || '').slice(0, 40) };
      V.postLookup = { ok: true, code: e.fromCode || '', nick: e.fromNick, prefill: true };
      V.postTab = 'write'; renderPost(); return;
    }
    if (a === 'postreplyoff') { V.postReply = null; renderPost(); return; }
    if (a === 'postlookup') {
      const code = ($('#postCodeInput') || {}).value || '';
      send({ t: 'post_lookup', code }); return;
    }
    if (a.startsWith('poststamp:')) { V.postStamp = Number(a.slice(10)) || 0; renderPost(); return; }
    if (a === 'postsend') {
      const codeEl = $('#postCodeInput'), txtEl = $('#postTextInput');
      const toCode = whileSafe(() => codeEl.value.trim());
      const text = whileSafe(() => txtEl.value.trim());
      if (txtEl) V.postDraft = txtEl.value;
      const G = V.postGift;
      const gift = G.on && G.key ? { kind: G.kind, key: G.key, qty: G.qty } : null;
      if (!toCode) { toast('받는 친구 코드를 입력해 주세요.', 'bad'); return; }
      if (!text && !gift) { toast('편지 내용이나 선물 중 하나는 있어야 해요.', 'bad'); return; }
      const payload = { t: 'post_send', toCode, text, gift };
      if (V.postReply && V.postReply.id) payload.replyTo = V.postReply;
      send(payload);
      sfxPlay('click');
      return;
    }
    if (a === 'capsulebury') {
      const tEl = $('#capTitleInput'), xEl = $('#capTextInput');
      const title = tEl ? tEl.value.trim() : '', text = xEl ? xEl.value.trim() : '';
      if (!text) { toast('타임캡슐에 넣을 편지를 써 주세요!', 'bad'); return; }
      send({ t: 'capsule_bury', title, text });
      sfxPlay('click'); return;
    }
    if (a.startsWith('capnote:')) {
      const id = a.slice(8); const inp = $('#capNote_' + id);
      const text = inp ? inp.value.trim() : '';
      if (!text) { toast('쪽지 내용을 써 주세요.', 'bad'); return; }
      send({ t: 'capsule_note', id, text }); return;
    }
    if (a.startsWith('capsuleopen:')) { send({ t: 'capsule_open', id: a.slice(12) }); sfxPlay('click'); return; }
  }
  function whileSafe(fn) { try { return fn() || ''; } catch (e) { return ''; } }
  function postChange(k, el) {
    const V = v3();
    if (k === 'postGiftOn') { V.postGift.on = !!el.checked; renderPost(); return; }
    if (k === 'postGiftKey') { const [kd, ky] = String(el.value || '').split(':'); if (kd) { V.postGift.kind = kd; V.postGift.key = ky; V.postGift.on = true; } return; }
    if (k === 'postGiftQty') { V.postGift.qty = Math.max(1, Math.min(10, parseInt(el.value, 10) || 1)); return; }
  }

  /* =========================================================
     액션 디스패처
     ========================================================= */
  function v3Act(a) {
    if (!a) return;
    if (/^(cooktab:|cook:|eat:|sell:|serve|servenpc:|servefriend:)/.test(a)) return cookAct(a);
    if (/^(fleatab:|fleamanual|fleastall|barter|fleabuy:)/.test(a)) return fleaAct(a);
    if (/^(posttab:|postread:|postclaim:|postdel:|postreply|postlookup|poststamp:|postsend|postreplyoff)/.test(a)) return postAct(a);
    if (/^(capsule|capnote:)/.test(a)) return postAct(a);
  }

  /* =========================================================
     WS 메시지 처리 (app.js handle 을 감싼다)
     ========================================================= */
  function pushFx(o) { const F = v3().fx; F.push(Object.assign({ at: performance.now() }, o)); if (F.length > 40) F.splice(0, F.length - 40); }
  function myPos() { return { x: S.pos ? S.pos.x : 0, y: S.pos ? S.pos.y : 0 }; }
  function posOf(id) {
    if (S.me && id === S.me.id) return myPos();
    const pr = (S.presence || []).find(p => p.id === id);
    if (pr && (typeof presenceKey !== 'function' || presenceKey(pr) === curVillageKey())) {
      const rm = S.remotes && S.remotes.get(id);
      return { x: (rm && rm.x) || pr.x, y: (rm && rm.y) || pr.y };
    }
    return null;
  }
  const PHASE11_WS_TYPES = new Set(['cooking', 'treat-in', 'v3-fx', 'flea', 'flea-fx', 'flea-npc', 'post', 'post-in', 'post-lookup', 'post-sent-read', 'capsule-opened']);
  function v3Handle(m) {
    if (!phase11On()) return !!(m && PHASE11_WS_TYPES.has(m.t));   // Phase 11 숨김 상태 — 관련 WS 메시지만 무시하고 나머지는 app.js 로 넘긴다
    const V = v3();
    switch (m.t) {
      case 'cooking': {
        V.cooking = m.cooking;
        if (S.me) S.me.cooking = m.cooking;
        renderBuffBar();
        if ($('#mCook') && $('#mCook').classList.contains('open')) renderCook();
        return true;
      }
      case 'treat-in': {
        const p = posOf(S.me && S.me.id) || myPos();
        pushFx({ kind: 'taste', x: p.x, y: p.y, emoji: m.emoji || '🍽️', kind2: 'serve', dur: 1700 });
        if (S.me && S.me.cooking) { S.me.cooking.treats = ((S.me.cooking.treats || []).slice(-19)).concat([{ id: m.treat && m.treat.id, at: Date.now(), fromId: m.fromId, fromNick: m.fromNick, recipeId: m.recipeId, name: m.name, emoji: m.emoji, read: false }]); S.me.cooking.unreadTreats = (S.me.cooking.unreadTreats || 0) + 1; }
        sfxPlay('claim');
        return true;
      }
      case 'v3-fx': {
        if (m.kind === 'taste' || m.kind === 'serve') {
          let p = m.x != null && m.y != null ? { x: m.x, y: m.y } : null;
          if (!p && m.byId) p = posOf(m.byId);
          if (m.kind === 'serve' && m.toId) { const q = posOf(m.toId); if (q) p = { x: (p ? p.x : q.x) * 0.5 + q.x * 0.5, y: (p ? p.y : q.y) * 0.5 + q.y * 0.5 }; }
          if (p) pushFx({ kind: 'taste', x: p.x, y: p.y, emoji: m.emoji || '🍽️', kind2: m.kind === 'serve' ? 'serve' : 'eat', dur: 1700 });
        } else if (m.kind === 'letter') {
          const p = (m.x != null && m.y != null) ? { x: m.x, y: m.y } : (m.byId ? posOf(m.byId) : myPos());
          if (p) pushFx({ kind: 'letter', x: p.x, y: p.y, dur: 1500 });
        }
        return true;
      }
      case 'flea': {
        if (!msgOwnerIsHere(m.ownerId)) { V.flea = V.flea || null; return false; }
        V.flea = m.flea;
        if (S.village && m.flea && m.flea.open != null) S.village.flea = Object.assign({}, S.village.flea || {}, { open: m.flea.open, reason: m.flea.reason, manual: m.flea.manual, until: m.flea.until, nextOpenAt: m.flea.nextOpenAt, windowText: m.flea.windowText });
        updateV3Badges();
        if ($('#mFlea') && $('#mFlea').classList.contains('open')) renderFlea();
        return true;
      }
      case 'flea-fx': {
        pushFx({ kind: 'spark', x: m.x, y: m.y, emoji: m.emoji || '🪙', dur: 1100 });
        sfxPlay('claim');
        return true;
      }
      case 'flea-npc': {
        const r = m.reaction;
        if (r && r.slot) pushFx({ kind: 'haggle', x: r.slot.x, y: r.slot.y, emoji: r.emoji, text: r.text || '', dur: 3200, npcName: r.npcName || '' });
        return true;
      }
      case 'post': {
        V.post = m.post;
        if (m.post && m.post.summary) { V.postSummary = m.post.summary; if (S.me) S.me.post = m.post.summary; }
        if (m.capsules) V.postCapsules = m.capsules;
        updatePostBadge();
        if ($('#mPost') && $('#mPost').classList.contains('open')) renderPost();
        return true;
      }
      case 'post-in': {
        if (m.summary) { V.postSummary = m.summary; if (S.me) S.me.post = m.summary; }
        if (!m.silent) {
          const p = posOf(S.me && S.me.id) || myPos();
          pushFx({ kind: 'letter', x: p.x, y: p.y, dur: 1500 });
          sfxPlay('claim');
        }
        if ($('#mPost') && $('#mPost').classList.contains('open')) { send({ t: 'post' }); }
        updatePostBadge();
        return true;
      }
      case 'post-lookup': {
        V.postLookup = m;
        if (!m.ok) toast(m.error || '그 친구 코드를 찾을 수 없어요.', 'bad');
        if ($('#mPost') && $('#mPost').classList.contains('open')) renderPost();
        return true;
      }
      case 'post-sent-read': {
        if (V.post && V.post.sent) { const s = V.post.sent.find(x => x.id === m.id); if (s) s.read = true; }
        if ($('#mPost') && $('#mPost').classList.contains('open')) renderPost();
        return true;
      }
      case 'capsule-opened': {
        showCapsulePop(m);
        addConfetti(CAPSULE_SITE.x, CAPSULE_SITE.y, 70);
        sfxPlay('fanfare');
        send({ t: 'post' });
        return true;
      }
      default: return false;
    }
  }
  function showCapsulePop(m) {
    const pop = $('#v3Pop'); if (!pop) return;
    const c = m.capsule || {};
    const notes = (c.notes || []).map(n => `<div>✍️ <b>${esc(n.nick)}</b> ${esc(n.text)}</div>`).join('');
    const parts = (m.participants || []).map(x => x.nick).join(' · ');
    pop.innerHTML = `<div class="v3-pop-card">
      <div class="vpc-head"><b>⏳ 타임캡슐이 열렸어요!</b><button type="button" class="btn tiny ghost" data-v3="popclose">닫기</button></div>
      <div class="vpc-title">${esc(c.title || '타임캡슐')}</div>
      <div class="vpc-text">"${esc(c.text || '')}"</div>
      ${notes ? `<div class="cap-notes">${notes}</div>` : ''}
      <div class="vpc-foot">참여자: ${esc(parts || '—')} · ${esc((c.openedBy || []).map(x => x.nick).join(' · ') || '')} 님이 열었어요</div>
      <div class="vpc-foot muted">방명록과 우체국 '추억 기록'에 남았어요. 참여자 모두 명성 보너스!</div>
    </div>`;
    pop.classList.remove('hidden');
    pop.onclick = ev => { if (ev.target === pop || ev.target.closest('[data-v3="popclose"]')) pop.classList.add('hidden'); };
  }

  /* =========================================================
     배지 · 버프 바 · 틱
     ========================================================= */
  function updatePostBadge() {
    if (!phase11On()) return;
    const d = $('#v3PostDot'); if (!d) return;
    const sm = postSummaryNow();
    const n = (sm.unread || 0) + (sm.capsuleReady || 0);
    d.classList.toggle('hidden', n <= 0);
    d.textContent = n > 9 ? '9+' : String(n || '');
  }
  function updateV3Badges() {
    if (!phase11On()) return;
    updatePostBadge();
    const fd = $('#v3FleaDot');
    if (fd) fd.classList.toggle('hidden', !fleaOpenNow());
  }
  function renderBuffBar() {
    if (!phase11On()) return;
    const bar = $('#buffBar'); if (!bar) return;
    const now = nowSrv();
    const buffs = ((cookingNow().activeBuffs) || []).filter(b => b.until > now);
    if (!buffs.length) { bar.classList.add('hidden'); bar.innerHTML = ''; return; }
    bar.classList.remove('hidden');
    bar.innerHTML = buffs.map(b => {
      const left = Math.max(0, b.until - now);
      const mm = Math.floor(left / 60000), ss = Math.floor((left % 60000) / 1000);
      const t2 = b.type2 ? ` · ${b.emoji2 || '✨'} +${b.pct2}%` : '';
      return `<span class="buff-chip ${left < 20000 ? 'soon' : ''} ${b.boosted ? 'boost' : ''}" data-buff="${esc(b.type)}" title="${esc(b.recipeName || '')}${b.spotTag ? ' · ' + esc(b.spotTag) : ''}">
        <span class="bc-ic">${esc(b.emoji || '✨')}</span><b>${esc(b.name || BUFF_NAME[b.type] || b.type)}</b><span class="bc-pct">+${b.pct}%${t2}</span><i>${mm}:${String(ss).padStart(2, '0')}</i>${b.boosted ? '<em>✨</em>' : ''}
      </span>`;
    }).join('');
  }
  function v3Tick() {
    if (!phase11On() || !S.me) return;
    renderBuffBar();
    updateV3Badges();
    const cf = $('#mCook');
    if (cf && cf.classList.contains('open') && v3().cookTab !== 'recipes') renderCook();
    const ff = $('#mFlea');
    if (ff && ff.classList.contains('open')) {
      const V = v3();
      if (Date.now() - (V.lastFleaReq || 0) > 4000) { V.lastFleaReq = Date.now(); send({ t: 'flea' }); }
    }
    const pf = $('#mPost');
    if (pf && pf.classList.contains('open') && v3().postTab === 'capsule') {
      const now = nowSrv();
      let turned = false;
      $$('#postBody .cap-item.sealed').forEach(el => {
        const oa = Number(el.dataset.openat) || 0;
        const left = Math.max(0, oa - now);
        const tm = el.querySelector('.cap-time');
        if (tm) tm.textContent = fmtLeftMs(left);
        if (left <= 0) turned = true;
      });
      const ae = document.activeElement;
      const typing = !!(ae && ae.tagName === 'INPUT' && ae.closest('#postBody'));
      if (turned && !typing) renderPost();
    }
  }
  function onMe() {
    if (!phase11On()) return;
    const me = S.me;
    if (!me) return;
    if (me.cooking) v3().cooking = me.cooking;
    if (me.post) { v3().postSummary = me.post; }
    renderBuffBar();
    updateV3Badges();
  }
  function onMeta() {
    if (!phase11On()) return;
    const V = v3();
    const cat = barterCatalog();
    if (cat.length) {
      const okKind = k => cat.some(i => i.kind === k);
      if (!okKind(V.barter.kind)) V.barter.kind = 'crop';
      if (!cat.some(i => i.kind === V.barter.kind && i.key === V.barter.key)) { const f0 = cat.find(i => i.kind === V.barter.kind); if (f0) V.barter.key = f0.key; }
      if (!okKind(V.barter.wantKind)) V.barter.wantKind = 'crop';
      if (!cat.some(i => i.kind === V.barter.wantKind && i.key === V.barter.wantKey)) { const f1 = cat.find(i => i.kind === V.barter.wantKind && !(i.kind === V.barter.kind && i.key === V.barter.key)); if (f1) V.barter.wantKey = f1.key; }
    }
    renderFleaIfOpen(); renderPostIfOpen(); renderCookIfOpen();
  }
  function renderFleaIfOpen() { const el = $('#mFlea'); if (el && el.classList.contains('open')) renderFlea(); }
  function renderPostIfOpen() { const el = $('#mPost'); if (el && el.classList.contains('open')) renderPost(); }
  function renderCookIfOpen() { const el = $('#mCook'); if (el && el.classList.contains('open')) renderCook(); }

  /* =========================================================
     월드 드로잉 훅 (app.js drawScene 이 호출)
     ========================================================= */
  function addWorldObjects(objs, ts, inView) {
    if (!phase11On()) return;
    const cartC = cart();
    const push = (kind, x, y, w, hUp, depth, extra) => {
      const z = T.heights[idxOf(x, y)] || 0;
      const { sx, sy } = tileScreen(x, y, z);
      if (inView && !inView(sx, sy - Math.min(40, hUp))) return;
      objs.push(Object.assign({ kind, x, y, sx, sy, d: x + y + (depth == null ? 0.09 : depth), z }, extra || {}));
    };
    push('v3-teahouse', TEAHOUSE.x, TEAHOUSE.y, 128, 124, 0.09);
    push('v3-post', POSTSITE.x, POSTSITE.y, 100, 108, 0.09);
    push('v3-capsule', CAPSULE_SITE.x, CAPSULE_SITE.y, 40, 76, 0.14);
    push('v3-fleasign', FLEA_SIGN.x, FLEA_SIGN.y, 90, 66, 0.09);
    if (fleaOpenNow()) {
      const fv = v3().flea;
      const guests = (fv && fv.guests) || [];
      for (let i = 0; i < guests.length; i++) {
        const g = guests[i], s = g.slot || FLEA_GUEST[i] || FLEA_GUEST[0];
        push('v3-fleabooth', s.x, s.y, 72, 68, 0.09, { variant: i, guest: g });
      }
    }
  }
  /* 시설 구역 바닥(court) — buildTerrainLayer 에서 terrainCtx 로 한 번만 그린다 */
  function paintWorldGround(g) {
    if (!phase11On()) return;
    if (typeof tileScreen !== 'function' || typeof isCartoon !== 'function') return;
    const cart = isCartoon();
    const M = 0;
    const dia = (x, y, inset) => {
      const s = tileScreen(x, y, 0);
      const k = inset || 0;
      return [[s.sx, s.sy + k * 0.5], [s.sx + 16 - k, s.sy + 8], [s.sx, s.sy + 16 - k * 0.5], [s.sx - 16 + k, s.sy + 8]];
    };
    const polyD = (pts) => { g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.closePath(); };
    const rectCorners = (c) => {
      const a = tileScreen(c.x0, c.y0, 0), b = tileScreen(c.x1, c.y0, 0), d = tileScreen(c.x1, c.y1, 0), e = tileScreen(c.x0, c.y1, 0);
      return [[a.sx, a.sy], [b.sx + 16, b.sy + 8], [d.sx, d.sy + 16], [e.sx - 16, e.sy + 8]];
    };
    const themes = {
      teahouse: { a: cart ? '#f3ddb0' : '#e9d2a6', b: cart ? '#e8cd9c' : '#dfc493', edge: cart ? '#b98a55' : '#b0895c', soft: 'rgba(126,84,44,.16)' },
      post: { a: cart ? '#eae5da' : '#e5e0d5', b: cart ? '#dcd6c8' : '#d6d0c2', edge: cart ? '#c9604c' : '#b96655', soft: 'rgba(70,74,92,.14)' },
      flea: { a: cart ? '#f5e8c8' : '#f1e3c2', b: cart ? '#eddab0' : '#e7d1a5', edge: cart ? '#e88a70' : '#d98770', soft: 'rgba(150,96,50,.14)' }
    };
    for (const key of ['teahouse', 'post', 'flea']) {
      const c = V3_COURTS[key], th = themes[key];
      const all = rectCorners(c);
      /* 바깥 테두리 그림자·테두리 
         1) 전체 마름모 살짝 어두운 받침 */
      g.save();
      polyD(all.map(p => [p[0], p[1] + 2.2])); g.fillStyle = cart ? 'rgba(29,22,15,.18)' : 'rgba(46,32,18,.18)'; g.fill();
      /* 2) 타일 체크(대각선 방향으로 교차) */
      for (let y = c.y0; y <= c.y1; y++) {
        for (let x = c.x0; x <= c.x1; x++) {
          if (typeof T !== 'undefined' && T.tiles && T.tiles[y * 48 + x] && T.tiles[y * 48 + x] !== 'g' && T.tiles[y * 48 + x] !== 'f') continue;
          polyD(dia(x, y, 0.4));
          g.fillStyle = ((x + y) & 1) ? th.a : th.b; g.fill();
        }
      }
      /* 3) 타일 이음매 (엽게) */
      g.strokeStyle = th.soft; g.lineWidth = 0.8;
      for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0; x <= c.x1; x++) { polyD(dia(x, y, 0.5)); g.stroke(); }
      /* 4) 구역 테두리 프레임 */
      const inset = (pts, k) => {
        const cx = (pts[0][0] + pts[1][0] + pts[2][0] + pts[3][0]) / 4, cy = (pts[0][1] + pts[1][1] + pts[2][1] + pts[3][1]) / 4;
        return pts.map(p => [cx + (p[0] - cx) * (1 - k), cy + (p[1] - cy) * (1 - k)]);
      };
      polyD(all); g.strokeStyle = th.edge; g.lineWidth = cart ? 2.6 : 2.2; g.lineJoin = 'round'; g.stroke();
      polyD(inset(all, 0.045)); g.strokeStyle = cart ? '#fff6e2' : 'rgba(255,250,238,.85)'; g.lineWidth = cart ? 1.5 : 1.3; g.stroke();
      polyD(inset(all, 0.075)); g.strokeStyle = th.edge; g.lineWidth = 0.9; g.globalAlpha = 0.6; g.stroke(); g.globalAlpha = 1;
      /* 5) 구역별 바닥 모티프 */
      if (key === 'teahouse' && !cart) {
        /* 따뜻한 차밭색 나뭇잎 점점이 */
        for (const [tx2, ty2, cc] of [[30, 18, '#86b85c'], [32, 20, '#86b85c'], [29.6, 20.4, '#e48fae'], [33, 18.2, '#e48fae']]) {
          const s = tileScreen(tx2, ty2, 0); const fx = s.sx, fy = s.sy + 8;
          g.fillStyle = cc; g.globalAlpha = 0.75; g.beginPath(); g.ellipse(fx, fy, 3.4, 1.7, -0.5, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
        }
      } else if (key === 'post') {
        /* 우체국 구역: 빨간·하늘빛 가장자리 줄무늬 */
        for (let i = 0; i < 5; i++) {
          for (const [x, y] of [[13 + i, 17], [17, 17 + i], [13 + i, 21], [13, 17 + i]]) {
            if (i === 0 || i === 4) continue;
            const s = tileScreen(x, y, 0);
            g.fillStyle = ((i % 2) ? (cart ? '#e8655a' : '#d8655a') : (cart ? '#7fb8e8' : '#7ba9d2')); g.globalAlpha = 0.55;
            g.beginPath(); g.ellipse(s.sx, s.sy + 8, 3.0, 1.6, 0, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
          }
        }
      } else if (key === 'flea') {
        /* 플리마켓 광장: 펼침 보자기 사각형 (안쪽 반짝한 꽃보자기) */
        const c2 = { x0: c.x0 + 1, y0: c.y0 + 1, x1: c.x1 - 1, y1: c.y1 - 1 };
        const inner = rectCorners(c2);
        polyD(inner); g.fillStyle = cart ? 'rgba(255,246,226,.55)' : 'rgba(255,248,232,.45)'; g.fill();
        polyD(inner); g.setLineDash(cart ? [4, 3] : [3, 3]); g.strokeStyle = th.edge; g.lineWidth = 1.1; g.globalAlpha = 0.7; g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
        /* 보자기 꼭지 장식 */
        for (const p of inner) { g.fillStyle = cart ? '#e88a70' : '#d98770'; g.beginPath(); g.arc(p[0], p[1], 2.2, 0, Math.PI * 2); g.fill(); }
      }
      g.restore();
    }
  }
  function drawWorldObject(o, ts) {
    if (!phase11On()) return false;
    if (!o || typeof o.kind !== 'string' || o.kind.indexOf('v3-') !== 0) return false;
    if (!A) return true;
    const g = ctx, C = cart(), gy = o.sy + 12;
    if (o.kind === 'v3-teahouse') {
      A.drawTeahouse(g, o.sx, gy, ts, C, { steam: true });
    } else if (o.kind === 'v3-post') {
      const sm = postSummaryNow();
      A.drawPostOffice(g, o.sx, gy, ts, C, { unread: (sm.unread || 0) + (sm.unclaimedGifts || 0) });
    } else if (o.kind === 'v3-capsule') {
      const caps = capsulesNow();
      const ready = caps.some(c => c.ready && !c.opened);
      const openedOnly = caps.length > 0 && caps.every(c => c.opened);
      const state = ready ? 'ready' : (caps.length ? (openedOnly ? 'opened' : 'sealed') : 'sealed');
      if (ready) A.drawPostGlow(g, o.sx, gy, ts, C);
      A.drawCapsuleBox(g, o.sx, gy, ts, C, { state });
    } else if (o.kind === 'v3-fleasign') {
      A.drawFleaSign(g, o.sx, gy, ts, C, fleaOpenNow());
    } else if (o.kind === 'v3-fleabooth') {
      A.drawFleaBooth(g, o.sx, gy, ts, C, { variant: o.variant || 0, state: 'open' });
      if (o.guest && S.zoom >= 0.55) {
        // 가판대 주인 이름표(작게)
        g.save();
        g.font = 'bold 11px system-ui, "Malgun Gothic", sans-serif'; g.textAlign = 'center';
        g.lineWidth = 3; g.strokeStyle = C ? 'rgba(255,255,255,.9)' : 'rgba(255,250,240,.92)';
        g.strokeText(`🏪 ${o.guest.ownerNick}`, o.sx, gy - 66);
        g.fillStyle = C ? '#1d160f' : '#5a3d22';
        g.fillText(`🏪 ${o.guest.ownerNick}`, o.sx, gy - 66);
        g.restore();
      }
    }
    return true;
  }
  function afterObject(o, ts) {
    if (!phase11On() || !o || !A) return;
    if (o.kind === 'avatar' && o.person) {
      const p = o.person;
      let types = [];
      if (p.mine) {
        const now = nowSrv();
        types = ((cookingNow().activeBuffs) || []).filter(b => b.until > now).flatMap(b => [b.type, b.type2]).filter(Boolean);
      }
      if (types.length) {
        const z = T.heights[idxOf(Math.floor(p.x), Math.floor(p.y))] || 0;
        const { sx, sy } = tileScreen(p.x, p.y, z);
        A.drawBuffAura(ctx, sx, sy + 11, ts, types, cart());
      }
    }
  }
  function drawFx(ts) {
    if (!phase11On() || !A) return;
    const g = ctx, C = cart(), now = performance.now();
    const F = v3().fx;
    for (let i = F.length - 1; i >= 0; i--) {
      const f = F[i];
      const k = (now - f.at) / (f.dur || 1200);
      if (k >= 1) { F.splice(i, 1); continue; }
      const z = T.heights[idxOf(Math.floor(f.x), Math.floor(f.y))] || 0;
      const { sx, sy } = tileScreen(f.x + 0.5, f.y + 0.5, z);
      if (f.kind === 'taste') A.drawTasteFx(g, sx, sy - 26, k, f.emoji || '😋', f.kind2 || 'eat', C);
      else if (f.kind === 'haggle') {
        A.drawHaggleBubble(g, sx, sy - 44 - Math.sin(Math.min(1, k * 3) * Math.PI / 2) * 6, f.emoji || '🛒', Math.min(1, k * 1.6), C);
        if (f.text && C !== null) {
          g.save();
          g.font = 'bold 10px system-ui, "Malgun Gothic", sans-serif'; g.textAlign = 'center';
          g.lineWidth = 3; g.strokeStyle = 'rgba(29,22,15,.85)'; g.strokeText(f.text, sx, sy - 20);
          g.fillStyle = '#fffaf0'; g.fillText(f.text, sx, sy - 20);
          g.restore();
        }
      } else if (f.kind === 'spark') A.drawFleaSpark(g, sx, sy - 20, k, C);
      else if (f.kind === 'letter') A.drawLetterPop(g, sx, sy - 30, k, C);
    }
  }
  function moveMul() {
    if (!phase11On() || !S.me) return 1;
    const now = nowSrv();
    let mul = 1;
    for (const b of ((cookingNow().activeBuffs) || [])) {
      if (b.until <= now) continue;
      if (b.type === 'move') mul = Math.max(mul, 1 + b.pct / 100);
      if (b.type2 === 'move') mul = Math.max(mul, 1 + b.pct2 / 100);
    }
    return Math.min(2, mul);
  }

  /* =========================================================
     탭 판정 (app.js tapObjectAt 감싸기)
     ========================================================= */
  function boxHit(x, y, tx, ty, w, hUp, hDown) {
    const z = T.heights[idxOf(tx, ty)] || 0;
    const { sx, sy } = tileScreen(tx, ty, z);
    const gy = sy + 12;
    return Math.abs(x - sx) <= w && y >= gy - hUp && y <= gy + hDown;
  }
  function v3Tap(x, y) {
    if (!phase11On()) return false;
    if (boxHit(x, y, CAPSULE_SITE.x, CAPSULE_SITE.y, 20, 58, 12)) { openPost('capsule'); return true; }
    if (boxHit(x, y, POSTSITE.x, POSTSITE.y, 42, 96, 14)) { openPost('inbox'); return true; }
    if (boxHit(x, y, TEAHOUSE.x, TEAHOUSE.y, 52, 112, 14)) { openCook('recipes'); return true; }
    if (fleaOpenNow()) {
      const fv = v3().flea;
      const guests = (fv && fv.guests) || [];
      for (let i = guests.length - 1; i >= 0; i--) {
        const s = guests[i].slot || FLEA_GUEST[i] || FLEA_GUEST[0];
        if (boxHit(x, y, s.x, s.y, 32, 66, 14)) { openFlea('guest'); return true; }
      }
    }
    if (boxHit(x, y, FLEA_SIGN.x, FLEA_SIGN.y, 38, 58, 12)) { openFlea('barter'); return true; }
    return false;
  }

  /* =========================================================
     아이콘 캔버스 그리기
     ========================================================= */
  function paintIcons(root) {
    if (!phase11On() || !A || !root) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const mc = metaC();
    $$('canvas[data-dish]', root).forEach(cv => {
      const rec = mc && (mc.recipes || []).find(r => r.id === cv.dataset.dish);
      const size = Number(cv.dataset.size || 54);
      cv.width = Math.round(size * dpr); cv.height = Math.round(size * dpr);
      cv.style.width = size + 'px'; cv.style.height = size + 'px';
      const g = cv.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, size, size);
      if (rec) A.drawDishIcon(g, rec, size / 2, size / 2, size * 0.94, cart());
    });
    $$('canvas[data-buff]', root).forEach(cv => {
      const size = Number(cv.dataset.size || 32);
      cv.width = Math.round(size * dpr); cv.height = Math.round(size * dpr);
      cv.style.width = size + 'px'; cv.style.height = size + 'px';
      const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      A.drawBuffIcon(g, cv.dataset.buff, size / 2, size / 2, size * 0.92, cart());
    });
  }

  /* =========================================================
     초기화 · 래핑
     ========================================================= */
  function initUi() {
    ensureDom();
    v3();
    loadMeta();
    onMe();
    updateV3Badges();
  }

  function v3After(m) {
    if (!phase11On() || !m) return;
    if (m.t === 'village') {
      const pf = $('#mPost');
      if (pf && pf.classList.contains('open') && v3().postTab === 'capsule') renderPost();
    }
  }
  const baseHandle = window.handle;
  if (typeof baseHandle === 'function') {
    window.handle = function (m) {
      try { if (v3Handle(m)) return; } catch (e) { console.error('[v3] handle', e); }
      const r = baseHandle(m);
      try { v3After(m); } catch (e) { console.error('[v3] after', e); }
      return r;
    };
  }
  const baseUpdateMe = window.updateMe;
  if (typeof baseUpdateMe === 'function') {
    window.updateMe = function (me) {
      baseUpdateMe(me);
      try { onMe(); } catch (e) { console.error('[v3] updateMe', e); }
    };
  }
  const baseLoadMeta = window.loadFeatureMeta;
  if (typeof baseLoadMeta === 'function') {
    window.loadFeatureMeta = function (force) {
      const p = baseLoadMeta(force);
      try { Promise.resolve(p).then(m => { if (m) onMeta(); }); } catch (e) { /* ignore */ }
      return p;
    };
  }
  const baseTap = window.tapObjectAt;
  if (typeof baseTap === 'function') {
    window.tapObjectAt = function (x, y) {
      try { if (S.me && v3Tap(x, y)) return true; } catch (e) { console.error('[v3] tap', e); }
      return baseTap(x, y);
    };
  }
  document.addEventListener('DOMContentLoaded', () => { try { initUi(); } catch (e) { console.error('[v3] init', e); } });

  window.PorongV3UI = {
    addWorldObjects, drawWorldObject, afterObject, drawFx, moveMul, paintWorldGround,
    openCook, openPost, openFlea, renderCook, renderPost, renderFlea, renderBuffBar, updateV3Badges,
    v3Tap, boxHit,
    v3, TEAHOUSE, POSTSITE, CAPSULE_SITE, FLEA_OWNER, FLEA_GUEST, FLEA_SIGN, V3_COURTS, spawnFx: pushFx
  };
})();
