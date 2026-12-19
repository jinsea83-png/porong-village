/* 포롱 온실 마을 — 신규 유저 단계별 인터랙티브 튜토리얼 (porong_tutorial.js)
   ------------------------------------------------------------------------
   독립 모듈: app.js · index.html 수정 없이(로드 태그 제외) 동작한다.
   · 비차단형 상단 중앙 플로팅 가이드 카드 (래퍼·카드 본체 pointer-events:none · 버튼만 auto)
   · 단계 미션 — ① 이동·야외 밭  ② 온실 화단·희귀 교배  ③ 주민 대화·선물
                   ④ 마을 꾸미기  ⑤ 요리·찻집  ⑥ 주간 플리마켓  ⑦ 마을 우체국
                   (⑤~⑦은 PHASE11_ENABLED=1 일 때만 — 기본값 false 면 4단계로 완주)
   · 목표를 실제 플레이로 달성하면 자동 다음 단계 · 수동 [다음 →] · [✕] 건너뛰기
   · 진행 상태 localStorage('porong_tour_v1') 저장 (새로고침해도 이어서)
   · 기존 토토 할머니 첫 시작 안내(#tutorial)가 닫힌 뒤에만 자동 시작
   · 모달/드로어가 열리면 상단 슬림 독(#ptDock)으로 접혀 화면을 가리지 않는다
   · 설정(⚙️) > 기타 탭에 '▶ 튜토리얼 다시 보기' 카드를 주입한다
   ------------------------------------------------------------------------ */
(function () {
  'use strict';

  var KEY = 'porong_tour_v1';
  var GUIDE_ID = 'ptGuide';
  var DOCK_ID = 'ptDock';
  var PILL_ID = 'ptPill';
  var STEP_TIMEOUT_MS = 1150;

  function P() { return window.__porong || null; }
  /* Phase 11(요리·플리마켓·우체국) 숨김 플래그 — 꺼져 있으면 해당 단계를 자연스럽게 건너뛴다 */
  function phase11On() { return window.__PORONG_PHASE11__ === true; }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function v3() {
    try { return (window.PorongV3UI && typeof window.PorongV3UI.v3 === 'function') ? window.PorongV3UI.v3() : null; } catch (e) { return null; }
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  /* ---------------------------------------------------------------------
     단계 정의
     --------------------------------------------------------------------- */
  var ALL_STEPS = [
    {
      key: 'farm', icon: '🌾', title: '이동 & 야외 밭 농사',
      desc: '화면을 톡 누르면 그곳으로 걸어가요. 빈 밭을 눌러 씨앗을 심고, 다 자란 작물을 눌러 수확해 보세요!',
      mini: '빈 밭에 씨앗을 심고, 다 자란 작물을 수확!',
      goals: [
        { k: 'move', label: '걸어가기' },
        { k: 'plant', label: '씨앗 심기' },
        { k: 'harvest', label: '수확하기' }
      ]
    },
    {
      key: 'greenhouse', icon: '🌿', title: '온실 화단 & 희귀 교배',
      desc: '화분에 씨앗을 심고 💧 물을 준 뒤, 🧬 교배소 탭에서 희귀 교배에 도전! 멀면 📍 버튼으로 온실 앞까지 걸어가요.',
      mini: '화분에 심고 💧 물 주기 → 🧬 교배소 탭 눌러 보기',
      goals: [
        { k: 'gh_open', label: '온실 열기' },
        { k: 'gh_tend', label: '심기·물주기' },
        { k: 'gh_breed', label: '교배소 구경' }
      ]
    },
    {
      key: 'npc', icon: '💬', title: '주민 NPC 대화 & 선물',
      desc: '주민에게 다가가 톡 누르면 말을 걸어요. 다정한 대화로 호감도를 쌓고, 🎁 선물 주기로 마음을 전해 보세요!',
      mini: '대화 선택지 → 🎁 선물 주기 눌러 보기',
      goals: [
        { k: 'npc_talk', label: '말 걸기' },
        { k: 'npc_gift', label: '선물 열어보기' }
      ]
    },
    {
      key: 'decor', icon: '🎀', title: '마을 꾸미기',
      desc: '왼쪽 🎀 꾸미기를 누르면 소품 목록이 열려요. 마음에 드는 소품을 골라 내 마을 풀밭 위에 놓아 보세요!',
      mini: '소품을 고르고 내 마을 풀밭을 톡!',
      goals: [
        { k: 'decor_open', label: '꾸미기 열기' },
        { k: 'decor_place', label: '소품 배치' }
      ]
    },
    {
      key: 'cook', icon: '🍳', title: '요리 · 찻집',
      desc: '수확한 작물로 요리를 만들어요. 왼쪽 🍳 요리에서 레시피를 골라 [🍳 요리] 버튼을 누르고, 먹으면 신나는 버프도 생겨요!',
      mini: '레시피에서 [🍳 요리] 눌러 보기',
      goals: [
        { k: 'cook_open', label: '요리 열기' },
        { k: 'cook_make', label: '요리 만들기' }
      ]
    },
    {
      key: 'flea', icon: '🛍️', title: '주간 플리마켓',
      desc: '토·일마다 광장에 열리는 플리마켓! 🛍️ 장터에서 물물교환과 이웃 가판대, 안내 탭을 구경해 보세요.',
      mini: '다른 탭(이웃 가판대·안내) 눌러 구경!',
      goals: [
        { k: 'flea_open', label: '장터 열기' },
        { k: 'flea_tab', label: '탭 구경' }
      ]
    },
    {
      key: 'post', icon: '✉️', title: '마을 우체국 · 타임캡슐',
      desc: '✉️ 우체국에서 친구에게 편지와 선물을 보내고, 미래의 나에게 타임캡슐을 묻어요. 타임캡슐 탭을 눌러 살펴보세요!',
      mini: '⏳ 타임캡슐 탭 눌러 보기',
      goals: [
        { k: 'post_open', label: '우체국 열기' },
        { k: 'post_capsule', label: '타임캡슐' }
      ]
    }
  ];

  /* Phase 11 단계(⑤ 요리·찻집 · ⑥ 주간 플리마켓 · ⑦ 마을 우체국)는 플래그가 켜졌을 때만 포함 */
  var PHASE11_STEP_KEYS = ['cook', 'flea', 'post'];
  var STEPS = ALL_STEPS.filter(function (st) { return phase11On() || PHASE11_STEP_KEYS.indexOf(st.key) < 0; });

  /* ---------------------------------------------------------------------
     상태 저장
     --------------------------------------------------------------------- */
  function freshState() {
    return {
      v: 1, active: false, step: 0, goals: {}, base: {}, walk: 0,
      done: false, skipped: false, badge: false, collapsed: false,
      startedAt: 0, completedAt: 0
    };
  }
  function loadState() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return freshState();
      var o = JSON.parse(raw);
      if (!o || typeof o !== 'object' || o.v !== 1) return freshState();
      var s = freshState();
      s.active = !!o.active;
      s.step = Math.max(0, Math.min(STEPS.length - 1, Number(o.step) || 0));
      s.goals = (o.goals && typeof o.goals === 'object' && !Array.isArray(o.goals)) ? o.goals : {};
      s.base = (o.base && typeof o.base === 'object' && !Array.isArray(o.base)) ? o.base : {};
      s.walk = Math.max(0, Number(o.walk) || 0);
      s.done = !!o.done; s.skipped = !!o.skipped; s.badge = !!o.badge; s.collapsed = !!o.collapsed;
      s.startedAt = Number(o.startedAt) || 0; s.completedAt = Number(o.completedAt) || 0;
      return s;
    } catch (e) { return freshState(); }
  }
  function save() {
    try {
      state.v = 1;
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) { /* ignore */ }
  }

  var state = loadState();
  var lastPos = null;          // 이동 거리 측정용 (메모리)
  var advanceTimer = 0;        // 자동 다음 단계 예약
  var doneCardOpen = false;    // 완료 카드 표시 중
  var noteUntil = 0;           // 하단(상단) 알림 pill 표시 만료 시각(performance.now)
  var noteText = '';
  var lastSig = '';
  var pendingStepFlip = false;

  /* ---------------------------------------------------------------------
     목표 판정
     --------------------------------------------------------------------- */
  function isInGame() {
    var g = document.getElementById('game');
    return !!g && !g.classList.contains('hidden');
  }
  function oldTutorialOpen() {
    var t = document.getElementById('tutorial');
    return !!t && !t.classList.contains('hidden');
  }
  function oldTutorialDone() {
    try {
      var p = P();
      var me = p && p.S && p.S.me;
      if (me && me.tutorial && me.tutorial.done === true) return true;
    } catch (e) { /* ignore */ }
    try { return localStorage.getItem('porong_tutorial_done') === '1'; } catch (e) { return false; }
  }
  function ghSig() {
    try {
      var p = P(); var plots = (p && p.S && p.S.me && p.S.me.garden && p.S.me.garden.plots) || [];
      return plots.map(function (pl) {
        return (pl && pl.crop) ? (pl.crop + ':' + (Number(pl.waters) || 0)) : '-';
      }).join(',');
    } catch (e) { return ''; }
  }
  function captureBase(key) {
    var p = P(); if (!p) return {};
    try {
      if (key === 'farm') {
        var f = (p.T && p.T.farm) || {}; var planted = {}, regrow = {};
        for (var k in f) {
          var e = f[k]; if (!e || !e.crop) continue;
          var at = Number(e.at) || 1;
          if (e.planted) planted[k] = at;
          if (e.regrow) regrow[k] = at;
        }
        return { planted: planted, regrow: regrow };
      }
      if (key === 'greenhouse') return { sig: ghSig() };
      if (key === 'decor') return { decor: (p.T && p.T.decor ? p.T.decor.length : 0) };
      if (key === 'cook') return { cooked: Number(p.S && p.S.me && p.S.me.cooking && p.S.me.cooking.cookedTotal) || 0 };
    } catch (e) { /* ignore */ }
    return {};
  }
  function checkGoal(k) {
    var p = P(); if (!p) return false;
    var b = state.base || {};
    switch (k) {
      case 'move':
        return (Number(state.walk) || 0) >= 1.25;
      case 'plant': {
        var f1 = (p.T && p.T.farm) || {}; var b1 = b.planted || {};
        for (var i1 in f1) {
          var e1 = f1[i1];
          if (e1 && e1.crop && e1.planted && b1[i1] !== (Number(e1.at) || 1)) return true;
        }
        return false;
      }
      case 'harvest': {
        var f2 = (p.T && p.T.farm) || {}; var b2 = b.regrow || {};
        for (var i2 in f2) {
          var e2 = f2[i2];
          if (e2 && e2.crop && e2.regrow && b2[i2] !== (Number(e2.at) || 1)) return true;
        }
        return false;
      }
      case 'gh_open':
        return !!$('#mGreenhouse.open');
      case 'gh_tend':
        return typeof b.sig === 'string' && ghSig() !== b.sig;
      case 'gh_breed': {
        if (!$('#mGreenhouse.open')) return false;
        if (p.ghTab === 'breed') return true;
        var pane = $('#ghPaneBreed');
        return !!pane && !pane.classList.contains('hidden');
      }
      case 'npc_talk':
        return !!$('#mNpc.open');
      case 'npc_gift': {
        var gp = $('#npcGifts');
        return !!gp && !gp.classList.contains('hidden') && !!$('#mNpc.open');
      }
      case 'decor_open':
        return !!$('#decorDrawer.open');
      case 'decor_place': {
        var d = (p.T && p.T.decor) || [];
        return d.length > (Number(b.decor) || 0);
      }
      case 'cook_open':
        return !!$('#mCook.open');
      case 'cook_make': {
        var ct = Number(p.S && p.S.me && p.S.me.cooking && p.S.me.cooking.cookedTotal) || 0;
        return ct > (Number(b.cooked) || 0);
      }
      case 'flea_open':
        return !!$('#mFlea.open');
      case 'flea_tab': {
        var v1 = v3();
        return !!$('#mFlea.open') && !!v1 && !!v1.fleaTab && v1.fleaTab !== 'barter';
      }
      case 'post_open':
        return !!$('#mPost.open');
      case 'post_capsule': {
        var v2 = v3();
        return !!$('#mPost.open') && !!v2 && v2.postTab === 'capsule';
      }
    }
    return false;
  }

  /* ---------------------------------------------------------------------
     단계 진행
     --------------------------------------------------------------------- */
  function snapPos() {
    try {
      var p = P(); var S0 = p && p.S;
      lastPos = (S0 && S0.pos) ? { x: Number(S0.pos.x), y: Number(S0.pos.y) } : null;
    } catch (e) { lastPos = null; }
  }
  function enterStep(i) {
    var idx = Math.max(0, Math.min(STEPS.length - 1, Number(i) || 0));
    state.step = idx;
    state.goals = {};
    state.walk = 0;
    state.base = captureBase(STEPS[idx].key);
    snapPos();
    pendingStepFlip = true;
    save();
  }
  function trackWalk() {
    var p = P(); var S0 = p && p.S; if (!S0 || !S0.pos) return;
    var cur = { x: Number(S0.pos.x), y: Number(S0.pos.y) };
    if (!isFinite(cur.x) || !isFinite(cur.y)) return;
    if (lastPos) {
      var d = Math.hypot(cur.x - lastPos.x, cur.y - lastPos.y);
      // 걷기(초당 3.4타일 · 0.4초 틱이면 최대 ~1.4타일)만 세고, 순간이동(텔레포트)은 세지 않는다
      if (d > 0.02 && d < 4.0 && state.step === 0 && !state.goals.move) {
        state.walk = Math.min(60, (Number(state.walk) || 0) + d);
        save();
      }
    }
    lastPos = cur;
  }
  function evaluate() {
    var step = STEPS[state.step]; if (!step) return;
    var changed = false;
    for (var i = 0; i < step.goals.length; i++) {
      var g = step.goals[i];
      if (state.goals[g.k]) continue;
      var ok = false;
      try { ok = checkGoal(g.k); } catch (e) { ok = false; }
      if (ok) { state.goals[g.k] = true; changed = true; }
    }
    if (changed) save();
    var all = step.goals.every(function (g2) { return !!state.goals[g2.k]; });
    if (all && !advanceTimer) {
      advanceTimer = setTimeout(function () {
        advanceTimer = 0;
        if (!state.active) return;
        if (state.step < STEPS.length - 1) enterStep(state.step + 1);
        else complete();
        updateUi(true);
      }, STEP_TIMEOUT_MS);
    }
  }
  function start() {
    if (state.active) return;
    state.active = true;
    state.collapsed = false;
    if (state.startedAt) { /* keep */ } else state.startedAt = Date.now();
    if (!(state.step >= 0 && state.step < STEPS.length)) state.step = 0;
    if (!state.base || typeof state.base !== 'object') state.base = captureBase(STEPS[state.step].key);
    snapPos();
    pendingStepFlip = true;
    save();
    updateUi(true);
  }
  function next() {
    if (advanceTimer) { clearTimeout(advanceTimer); advanceTimer = 0; }
    if (doneCardOpen) { closeDone(); return; }
    if (!state.active) return;
    if (state.step < STEPS.length - 1) enterStep(state.step + 1);
    else complete();
    updateUi(true);
  }
  function complete() {
    if (advanceTimer) { clearTimeout(advanceTimer); advanceTimer = 0; }
    state.active = false;
    state.done = true; state.skipped = false; state.badge = true;
    state.collapsed = false;
    state.completedAt = Date.now();
    state.step = STEPS.length - 1;
    doneCardOpen = true;
    save();
    try {
      var p = P();
      if (p && typeof p.sfxPlay === 'function') p.sfxPlay('fanfare');
      if (p && typeof p.addConfetti === 'function' && p.S && p.S.pos) p.addConfetti(Math.floor(p.S.pos.x), Math.floor(p.S.pos.y), 46);
    } catch (e) { /* ignore */ }
    updateUi(true);
  }
  function closeDone() {
    doneCardOpen = false;
    lastSig = '';
    updateUi(true);
  }
  function skip() {
    if (advanceTimer) { clearTimeout(advanceTimer); advanceTimer = 0; }
    if (doneCardOpen) { closeDone(); return; }
    state.active = false; state.done = true; state.skipped = true; state.collapsed = false;
    save();
    noteText = '🌱 튜토리얼을 그만 볼게요 · ⚙️ 설정 > 기타에서 다시 볼 수 있어요';
    noteUntil = performance.now() + 4200;
    updateUi(true);
  }
  function replay() {
    if (advanceTimer) { clearTimeout(advanceTimer); advanceTimer = 0; }
    // 설정 모달이 떠 있으면 닫고 시작한다
    try {
      var ms = $('#mSettings');
      if (ms && ms.classList.contains('open')) {
        var x = ms.querySelector('.x') || ms.querySelector('[data-close]');
        if (x) x.click();
      }
    } catch (e) { /* ignore */ }
    // 아직 안 닫힌 토토 할머니 첫 안내가 있으면 건너뛰어 겹치지 않게 한다
    try {
      if (oldTutorialOpen()) { var b = $('#tutSkip'); if (b) b.click(); }
    } catch (e) { /* ignore */ }
    var keep = { badge: !!state.badge, completedAt: state.completedAt || 0 };
    state = freshState();
    state.badge = keep.badge; state.completedAt = keep.completedAt;
    state.active = true; state.startedAt = Date.now();
    doneCardOpen = false; noteUntil = 0; snapPos();
    enterStep(0);
    updateUi(true);
  }

  /* ---------------------------------------------------------------------
     📍 이곳으로 화면 옮기기
     --------------------------------------------------------------------- */
  function tileScreenPos(p, tx, ty) {
    try {
      var T = p.T || {};
      var idx = Math.floor(ty) * (p.MAP_N || 48) + Math.floor(tx);
      var z = (T.heights && T.heights[idx]) || 0;
      var s = p.tileScreen(tx, ty, z);
      return { sx: s.sx, sy: s.sy };
    } catch (e) { return null; }
  }
  function focusStep() {
    var p = P(); if (!p || !p.S) return;
    var st = STEPS[state.step]; if (!st) return;
    try {
      var T = p.T || {}; var tiles = T.tiles || []; var farm = T.farm || {};
      var N = p.MAP_N || 48;
      var px = Number(p.S.pos && p.S.pos.x) || 24, py = Number(p.S.pos && p.S.pos.y) || 24;
      var targets = [];       // 걸어가고 싶은 대상 타일들 ([{x, y}])
      var cam = null;         // 카메라 중심 (없으면 targets[0])
      var dist = function (x, y) { return Math.abs(x - px) + Math.abs(y - py); };
      var best = null;
      if (st.key === 'farm') {
        var wantEmpty = !state.goals.plant;
        var wantRipe = !!state.goals.plant && !state.goals.harvest;
        var now = (typeof p.serverNow === 'function') ? p.serverNow() : Date.now();
        for (var i = 0; i < tiles.length; i++) {
          if (tiles[i] !== 'd') continue;
          var e = farm[i];
          var x = i % N, y = Math.floor(i / N);
          var isRipe = !!(e && e.crop && ((Number(e.readyAt) || 0) - now) <= 0);
          var isEmpty = !e || !e.crop;
          if (wantRipe ? !isRipe : (wantEmpty ? !isEmpty : false)) continue;
          var d = dist(x, y);
          if (!best || d < best.d) best = { d: d, x: x, y: y };
        }
        if (!best && !wantEmpty && !wantRipe) {
          // 남은 목표가 없을 때 — 아무 밭이든
          for (var i3 = 0; i3 < tiles.length; i3++) if (tiles[i3] === 'd') { var x3 = i3 % N, y3 = Math.floor(i3 / N); var d3 = dist(x3, y3); if (!best || d3 < best.d) best = { d: d3, x: x3, y: y3 }; }
        }
        if (best) targets.push({ x: best.x, y: best.y });
      } else if (st.key === 'greenhouse') {
        targets.push({ x: 23, y: 23 }, { x: 24, y: 23 }, { x: 23, y: 24 }, { x: 24, y: 24 });
        cam = { x: Number(p.GH_CX != null ? p.GH_CX : 23.5), y: Number(p.GH_CY != null ? p.GH_CY : 23.5) };
      } else if (st.key === 'npc') {
        var npcs = p.S.npcs || [];
        for (var n = 0; n < npcs.length; n++) {
          var q = null;
          try { q = typeof p.npcVisualPos === 'function' ? p.npcVisualPos(npcs[n]) : npcs[n]; } catch (e2) { q = npcs[n]; }
          if (!q) continue;
          var d2 = dist(q.x, q.y);
          if (!best || d2 < best.d) best = { d: d2, x: q.x, y: q.y };
        }
        if (best) targets.push({ x: Math.floor(best.x), y: Math.floor(best.y) });
      } else if (st.key === 'decor') {
        targets.push({ x: Math.floor(px), y: Math.floor(py) });
        cam = { x: px, y: py };
      } else if (st.key === 'cook') {
        var v = window.PorongV3UI || {}; var t1 = v.TEAHOUSE || { x: 31, y: 19 };
        targets.push({ x: Math.floor(t1.x), y: Math.floor(t1.y) });
      } else if (st.key === 'flea') {
        var v2 = window.PorongV3UI || {}; var t2 = v2.FLEA_SIGN || { x: 34, y: 27 };
        targets.push({ x: Math.floor(t2.x), y: Math.floor(t2.y) });
      } else if (st.key === 'post') {
        var v3o = window.PorongV3UI || {}; var t3 = v3o.POSTSITE || { x: 15, y: 19 };
        targets.push({ x: Math.floor(t3.x), y: Math.floor(t3.y) });
      }
      if (!targets.length) targets.push({ x: Math.floor(px), y: Math.floor(py) });
      var ct = cam || targets[0];
      var pos = tileScreenPos(p, ct.x, ct.y);
      if (pos && typeof p.setCamera === 'function') p.setCamera(pos.sx, pos.sy, Number(p.S.zoom) || 1.7);

      /* 📍 데려다줘 — 아직 대상 근처(±1.5타일)가 아니면 가장 가까운 설 자리까지 BFS 경로로 걸어간다 */
      var near = function (tx, ty) { return Math.abs(px - (tx + 0.5)) <= 1.5 && Math.abs(py - (ty + 0.5)) <= 1.5; };
      if (targets.some(function (t) { return near(t.x, t.y); })) return;
      if (typeof p.findPath !== 'function' || typeof p.walkable !== 'function') return;
      var bestPath = null;
      for (var k = 0; k < targets.length; k++) {
        var tt = targets[k];
        var around = [[tt.x + 1, tt.y], [tt.x - 1, tt.y], [tt.x, tt.y + 1], [tt.x, tt.y - 1]];
        for (var a = 0; a < around.length; a++) {
          var ax = around[a][0], ay = around[a][1];
          if (ax < 0 || ay < 0 || ax >= N || ay >= N) continue;
          if (ax === Math.floor(px) && ay === Math.floor(py)) continue;
          if (!p.walkable(ax, ay)) continue;
          var path = null;
          try { path = p.findPath(p.S.pos.x, p.S.pos.y, ax, ay); } catch (e3) { path = null; }
          if (path && path.length && (!bestPath || path.length < bestPath.length)) bestPath = path;
        }
      }
      if (bestPath && bestPath.length) {
        p.S.pending = null;
        p.S.path = bestPath;
      }
    } catch (e) { /* ignore */ }
  }

  /* ---------------------------------------------------------------------
     DOM
     --------------------------------------------------------------------- */
  function ensureDom() {
    if ($('#' + GUIDE_ID)) return;
    var app = document.getElementById('app') || document.body;

    var guide = document.createElement('div');
    guide.id = GUIDE_ID;
    guide.className = 'hidden';
    guide.innerHTML =
      '<div class="pt-card" role="region" aria-label="포롱 마을 튜토리얼 안내">' +
        '<div class="pt-head">' +
          '<span class="pt-ico" id="ptIco" aria-hidden="true">🌾</span>' +
          '<b class="pt-ttl" id="ptTitle">이동 &amp; 야외 밭 농사</b>' +
          '<span class="pt-num" id="ptNum">1/' + STEPS.length + '</span>' +
          '<button type="button" class="pt-min" id="ptMin" title="잠시 접기" aria-label="잠시 접기">▾</button>' +
          '<button type="button" class="pt-x" id="ptSkip" title="그만 보기 (건너뛰기)" aria-label="튜토리얼 건너뛰기">✕</button>' +
        '</div>' +
        '<p class="pt-desc" id="ptDesc"></p>' +
        '<div class="pt-foot">' +
          '<span class="pt-goals" id="ptGoals"></span>' +
          '<span class="pt-acts">' +
            '<button type="button" class="pt-loc" id="ptLoc" title="이곳으로 화면 옮기기" aria-label="이곳으로 화면 옮기기">📍</button>' +
            '<button type="button" class="pt-next" id="ptNext" title="다음 단계로">다음 →</button>' +
          '</span>' +
        '</div>' +
        '<div class="pt-prog" aria-hidden="true"><i id="ptBar"></i></div>' +
      '</div>';
    app.appendChild(guide);

    var dock = document.createElement('div');
    dock.id = DOCK_ID;
    dock.className = 'hidden';
    dock.innerHTML =
      '<span class="ptd-ico" id="ptdIco" aria-hidden="true">🌾</span>' +
      '<b class="ptd-step" id="ptdStep">1/' + STEPS.length + '</b>' +
      '<span class="ptd-txt" id="ptdTxt"></span>' +
      '<button type="button" class="ptd-next" id="ptdNext">다음 →</button>' +
      '<button type="button" class="ptd-x" id="ptdSkip" title="그만 보기 (건너뛰기)" aria-label="튜토리얼 건너뛰기">✕</button>';
    app.appendChild(dock);

    var pill = document.createElement('button');
    pill.type = 'button';
    pill.id = PILL_ID;
    pill.className = 'pt-pill hidden';
    app.appendChild(pill);

    on('#ptNext', function () { if (doneCardOpen) closeDone(); else next(); });
    on('#ptSkip', function () { if (doneCardOpen) closeDone(); else skip(); });
    on('#ptMin', function () { state.collapsed = true; save(); updateUi(true); });
    on('#ptLoc', function () { if (doneCardOpen) replay(); else focusStep(); });
    on('#ptdNext', function () { if (doneCardOpen) closeDone(); else next(); });
    on('#ptdSkip', function () { if (doneCardOpen) closeDone(); else skip(); });
    on('#' + PILL_ID, function () {
      if (state.active) { state.collapsed = false; save(); updateUi(true); return; }
      if (state.done && !doneCardOpen) {
        // 건너뛴 직후 안내 필을 누르면 안내한 대로 ⚙️ 설정 > 기타 탭을 열어 준다
        if (performance.now() < noteUntil) {
          try {
            var p = P();
            if (p && typeof p.openSettings === 'function') {
              p.openSettings();
              if (typeof p.setSettingsTab === 'function') p.setSettingsTab('etc');
              updateUi(true);
            }
          } catch (e) { /* ignore */ }
          return;
        }
        replay();
      }
    });
    injectSettingsCard();
  }

  function on(sel, fn) {
    var el = $(sel);
    if (el) el.addEventListener('click', function (ev) {
      try { ev.preventDefault(); } catch (e) { /* ignore */ }
      try { fn(ev); } catch (e) { /* ignore */ }
    });
  }

  /* ---------- 설정 > 기타 탭: '튜토리얼 다시 보기' 카드 주입 ---------- */
  function injectSettingsCard() {
    var pane = $('#mSettings [data-pane="etc"]');
    if (!pane || $('#ptSetCard')) return;
    var sec = document.createElement('section');
    sec.className = 'set-card pt-set-card';
    sec.id = 'ptSetCard';
    sec.innerHTML =
      '<div class="sec-title">🌱 튜토리얼</div>' +
      '<div class="pt-set-row">' +
        '<span class="pt-set-status" id="ptSetStatus">아직 안 봤어요 · ' + STEPS.length + '단계</span>' +
        '<button type="button" class="btn small green pt-replay" id="ptReplayBtn">▶ 튜토리얼 다시 보기</button>' +
      '</div>';
    var help = pane.querySelector('.set-card--help');
    if (help && help.parentNode === pane) pane.insertBefore(sec, help.nextSibling);
    else pane.insertBefore(sec, pane.firstChild);
    var btn = $('#ptReplayBtn');
    if (btn) btn.addEventListener('click', function (ev) {
      try { ev.preventDefault(); } catch (e) { /* ignore */ }
      try { replay(); } catch (e) { /* ignore */ }
    });
    updateSettingsCard();
  }
  function updateSettingsCard() {
    var el = $('#ptSetStatus');
    if (!el) return;
    var txt;
    if (state.active) txt = '진행 중 · ' + (state.step + 1) + '/' + STEPS.length + ' 단계';
    else if (state.done && state.skipped) txt = '건너뜀 · 언제든 다시 볼 수 있어요';
    else if (state.done && state.badge) txt = '✓ 수료 완료 · 새내기 정원사';
    else if (state.done) txt = '✓ 수료 완료';
    else txt = '아직 안 봤어요 · ' + STEPS.length + '단계';
    if (el.textContent !== txt) el.textContent = txt;
  }

  /* ---------- 상단 HUD 아래로 카드 위치 맞추기 ---------- */
  function hudTop() {
    var tl = document.getElementById('topLeft');
    var bottom = 45;
    if (tl) bottom = (Number(tl.offsetTop) || 0) + (Number(tl.offsetHeight) || 0);
    var top = Math.max(52, Math.min(190, bottom + 6));
    // 가로 카드/필은 상단 HUD 바로 아래, 세로 여유가 없는 뷰포트는 46~54px 사이로
    try { var app = document.getElementById('app'); if (app) app.style.setProperty('--pt-top', top + 'px'); } catch (e) { /* ignore */ }
    return top;
  }
  function placeTop(el) {
    if (!el) return;
    var top = hudTop();
    el.style.top = top + 'px';
  }

  /* ---------- 열린 모달·드로어에 따라 독 위치 결정 ---------- */
  function overlayMode() {
    if ($('.modal.open')) return 'top';
    if ($('#decorDrawer.open') || $('#buildDrawer.open')) return 'tr';
    if ($('#peopleDrawer.open') || $('#chatDock.open')) return 'tl';
    return '';
  }

  /* ---------- 채우기 ---------- */
  function goalsHtml(st) {
    return st.goals.map(function (g) {
      var done = !!state.goals[g.k];
      return '<span class="pt-goal' + (done ? ' done' : '') + '"><i>' + (done ? '✓' : '○') + '</i>' + esc(g.label) + '</span>';
    }).join('');
  }
  function fillCard(done) {
    var st = STEPS[state.step] || STEPS[0];
    var card = $('#ptGuide .pt-card');
    if (!card) return;
    card.classList.toggle('pt-done-card', !!done);
    $('#ptIco').textContent = done ? '🎉' : st.icon;
    $('#ptTitle').textContent = done ? '튜토리얼 완료!' : st.title;
    $('#ptNum').textContent = done ? (STEPS.length + '/' + STEPS.length) : ((state.step + 1) + '/' + STEPS.length);
    $('#ptDesc').textContent = done
      ? (STEPS.length + '가지 마을 안내를 모두 해 봤어요! 이제 자유롭게 마음을 가꿔 보세요.')
      : st.desc;
    var goalsEl = $('#ptGoals');
    if (done) {
      goalsEl.innerHTML = '<span class="pt-badge">🎓 새내기 정원사 수료 도장</span>';
    } else {
      goalsEl.innerHTML = goalsHtml(st);
    }
    var loc = $('#ptLoc'), nextBtn = $('#ptNext'), skipBtn = $('#ptSkip'), minBtn = $('#ptMin');
    if (loc) { loc.textContent = done ? '↺' : '📍'; loc.title = done ? '처음부터 다시 보기' : '이곳으로 데려다줘 (화면 이동 · 걸어가기)'; loc.setAttribute('aria-label', loc.title); loc.classList.toggle('pt-retry', !!done); }
    if (nextBtn) nextBtn.textContent = done ? '닫기' : '다음 →';
    if (skipBtn) skipBtn.style.display = done ? 'none' : '';
    if (minBtn) minBtn.style.display = done ? 'none' : '';
    var bar = $('#ptBar');
    if (bar) {
      var frac = 0;
      if (done) frac = 1;
      else {
        var n = 0; for (var i = 0; i < st.goals.length; i++) if (state.goals[st.goals[i].k]) n++;
        frac = (state.step + n / Math.max(1, st.goals.length)) / STEPS.length;
      }
      bar.style.width = Math.round(Math.max(0, Math.min(1, frac)) * 100) + '%';
    }
    if (pendingStepFlip && !done) {
      pendingStepFlip = false;
      card.classList.remove('pt-flip');
      // reflow 후 애니메이션 재적용
      void card.offsetWidth;
      card.classList.add('pt-flip');
    } else if (done) {
      // 완료 카드는 반투명 전환 없이 바로 또렷하게
      card.classList.remove('pt-flip');
    }
  }
  function fillDock(done) {
    var st = STEPS[state.step] || STEPS[0];
    var ico = $('#ptdIco'), stepEl = $('#ptdStep'), txt = $('#ptdTxt'), nb = $('#ptdNext'), xb = $('#ptdSkip');
    if (ico) ico.textContent = done ? '🎉' : st.icon;
    if (stepEl) stepEl.textContent = done ? '완료' : ((state.step + 1) + '/' + STEPS.length);
    if (txt) txt.textContent = done ? '수료 도장 획득! 이제 자유롭게 마음을 가꿔 보세요.' : st.mini;
    if (nb) nb.textContent = done ? '닫기' : '다음 →';
    if (xb) xb.style.display = done ? 'none' : '';
  }

  /* ---------- 화면 갱신 ---------- */
  function updateUi(force) {
    var guide = $('#' + GUIDE_ID), dock = $('#' + DOCK_ID), pill = $('#' + PILL_ID);
    if (!guide) return;
    var inGame = isInGame();
    var ov = inGame ? overlayMode() : '';
    var noteOn = performance.now() < noteUntil;
    var sig = [inGame, ov, doneCardOpen, state.active, state.collapsed, state.step,
      JSON.stringify(state.goals), state.done, noteOn, noteText].join('|');
    if (!force && sig === lastSig) { updateSettingsCard(); return; }
    lastSig = sig;

    guide.classList.add('hidden'); dock.classList.add('hidden'); pill.classList.add('hidden');
    if (!inGame) { updateSettingsCard(); return; }

    var top = hudTop();
    if (doneCardOpen) {
      if (ov) {
        fillDock(true);
        dock.className = 'pt-pos-' + ov;
      } else {
        fillCard(true);
        guide.classList.remove('hidden');
        guide.style.top = top + 'px';
      }
      updateSettingsCard();
      return;
    }
    if (state.active) {
      if (state.collapsed) {
        if (ov) {
          fillDock(false);
          dock.className = 'pt-pos-' + ov;
        } else {
          pill.innerHTML = '🌱 튜토리얼 <b>' + (state.step + 1) + '/' + STEPS.length + '</b> <i>▸</i>';
          pill.style.top = top + 'px';
          pill.classList.remove('hidden');
        }
      } else if (ov) {
        fillDock(false);
        dock.className = 'pt-pos-' + ov;
      } else {
        fillCard(false);
        guide.classList.remove('hidden');
        guide.style.top = top + 'px';
      }
      updateSettingsCard();
      return;
    }
    if (noteOn && !ov) {
      pill.innerHTML = esc(noteText) + ' <i>▸</i>';
      pill.style.top = top + 'px';
      pill.classList.remove('hidden');
    }
    updateSettingsCard();
  }

  /* ---------------------------------------------------------------------
     주기 실행 (400ms) — 상태 변화만 가볍게 관찰한다 (기존 코드 무수정)
     --------------------------------------------------------------------- */
  function tick() {
    try {
      if (!$('#' + GUIDE_ID)) ensureDom();
      var inGame = isInGame();
      if (inGame) {
        if (state.active && !advanceTimer) {
          trackWalk();
          evaluate();
        } else if (!state.active && !state.done && !doneCardOpen && !advanceTimer) {
          if (oldTutorialDone() && !oldTutorialOpen()) start();
        }
      } else {
        lastPos = null;
      }
      updateUi(false);
      if (noteUntil && performance.now() >= noteUntil) { noteUntil = 0; updateUi(true); }
    } catch (e) { /* 절대 기존 흐름을 방해하지 않는다 */ }
  }

  /* ---------------------------------------------------------------------
     부팅 · 공개 API
     --------------------------------------------------------------------- */
  function boot() {
    try { ensureDom(); } catch (e) { /* ignore */ }
    try { updateUi(true); } catch (e) { /* ignore */ }
    snapPos();
    setInterval(tick, 400);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { try { tick(); } catch (e) { /* ignore */ } } });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.PorongTutorial = {
    KEY: KEY, STEPS: STEPS,
    get state() { try { return JSON.parse(JSON.stringify(state)); } catch (e) { return null; } },
    get active() { return !!state.active; },
    get done() { return !!state.done; },
    get badge() { return !!state.badge; },
    get step() { return state.step; },
    get doneCardOpen() { return !!doneCardOpen; },
    get _debug() { return { adv: !!advanceTimer, active: !!state.active, step: state.step, goals: Object.assign({}, state.goals), base: state.base, walk: state.walk }; },
    start: start, next: next, skip: skip, replay: replay, complete: complete, closeDone: closeDone,
    focus: focusStep, refresh: function () { updateUi(true); }, _tick: tick,
    goto: function (i) {
      if (!state.active) { state.active = true; state.collapsed = false; }
      doneCardOpen = false;
      enterStep(i);
      updateUi(true);
    },
    stepInfo: function () {
      var st = STEPS[state.step] || STEPS[0];
      return {
        index: state.step, key: st.key, title: st.title, icon: st.icon, mini: st.mini,
        total: STEPS.length,
        goals: st.goals.map(function (g) { return { k: g.k, label: g.label, done: !!state.goals[g.k] }; })
      };
    }
  };
})();
