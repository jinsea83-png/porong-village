/* 포롱 온실 마을 — Phase 11 신규 3종 Canvas 2D 벡터 드로잉 (양 화풍 공용)
   🍳 요리·찻집 / 🛍️ 주간 플리마켓 / ✉️ 우체국·타임캡슐 의 월드 소품 · 아이콘 · 이펙트

   - 3D 디오라마(cart=false): 부드러운 그라데이션 · 옅은 외곽선 · 은은한 그림자
   - 모던 카툰 벡터(cart=true): 진한 잉크 외곽선(#1d160f) · 플랫한 2톤 셀 채색 · 또렷한 하이라이트
   - app.js 의 drawDecorItem 과 같은 규칙: (g, sx, gy, ts, cart, ...) — sx,gy 는 소품이 서는 바닥(땅) 기준점
   - index.html 에서 <script src="/porong_v3_art.js"></script> 로 먼저 불러 window.PorongV3Art 를 쓴다
   - 의존성 없음(전역 DOM·app.js 내부 변수 참조 없음) → 단독으로 미리보기/검수 가능 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2;

  const PAL_CART = {
    cart: true, ink: '#1d160f', lw: 1.7, lw2: 1.05,
    wood: '#d39a5c', woodDark: '#8f5c2e', woodLite: '#f0c88a',
    cream: '#fff6e2', leaf: '#7fd25a', leafDark: '#3f9a4a',
    red: '#e8655a', coral: '#ff8a70', gold: '#f0c040', goldLite: '#ffe28a',
    pink: '#f48fb1', purple: '#b07cd8', blue: '#6b8fe0', sky: '#63c6e6', skyLite: '#c9f0ff',
    stone: '#cfc7b8', stoneDark: '#8a8378', metal: '#8a93a0', white: '#ffffff', choco: '#7a4a2c', shadow: 'rgba(29,22,15,.28)'
  };
  const PAL_DIO = {
    cart: false, ink: 'rgba(58,42,30,.45)', lw: 0.85, lw2: 0.6,
    wood: '#b98552', woodDark: '#8a5a36', woodLite: '#d9b07a',
    cream: '#fbf3e2', leaf: '#86b85c', leafDark: '#5b8a46',
    red: '#d8655a', coral: '#e88a70', gold: '#d9b050', goldLite: '#f3e1a8',
    pink: '#e48fae', purple: '#a47cc9', blue: '#6b86c9', sky: '#67b5cf', skyLite: '#c5e6f0',
    stone: '#bdb5a6', stoneDark: '#8a8378', metal: '#8a93a0', white: '#fffdf8', choco: '#6e452b', shadow: 'rgba(40,30,20,.2)'
  };
  function palette(cart) { return cart ? PAL_CART : PAL_DIO; }

  /* ---------- 미니 드로잉 헬퍼 ---------- */
  function rr(g, x, y, w, h, r) {
    g.beginPath();
    if (g.roundRect) g.roundRect(x, y, w, h, r);
    else g.rect(x, y, w, h);
  }
  function paint(g, P, fill, lw) {
    g.fillStyle = fill; g.fill();
    const w = lw === undefined ? P.lw : lw;
    if (w > 0) { g.strokeStyle = P.ink; g.lineWidth = w; g.stroke(); }
  }
  function circle(g, x, y, r, fill, lw) {
    g.beginPath(); g.arc(x, y, r, 0, TAU); paint(g, P_CURRENT, fill, lw);
  }
  let P_CURRENT = PAL_DIO;
  function ellipse(g, x, y, rx, ry, fill, lw, rot) {
    g.beginPath(); g.ellipse(x, y, rx, ry, rot || 0, 0, TAU); paint(g, P_CURRENT, fill, lw);
  }
  function poly(g, pts, fill, lw) {
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.closePath(); paint(g, P_CURRENT, fill, lw);
  }
  function line(g, x1, y1, x2, y2, col, lw, cap) {
    g.strokeStyle = col; g.lineWidth = lw; g.lineCap = cap || 'round';
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  }
  function shadow(g, sx, gy, rx, ry, cart) {
    g.save();
    g.fillStyle = cart ? 'rgba(29,22,15,.26)' : 'rgba(40,30,20,.2)';
    g.beginPath(); g.ellipse(sx, gy + 1, rx, ry, 0, 0, TAU); g.fill();
    g.restore();
  }
  /** 디오라마는 위→아래 그라데이션, 카툰은 플랫 */
  function bodyFill(g, P, x, y, w, h, cTop, cBot) {
    if (P.cart) return cTop;
    const gr = g.createLinearGradient(x, y, x, y + h);
    gr.addColorStop(0, cTop); gr.addColorStop(1, cBot || cTop);
    return gr;
  }
  function star(g, P, cx, cy, r, fill, lw) {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5;
      const rad = i % 2 === 0 ? r : r * 0.45;
      const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad;
      if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.closePath(); paint(g, P, fill, lw);
  }
  function heart(g, P, cx, cy, r, fill, lw) {
    g.beginPath();
    g.moveTo(cx, cy + r * 0.9);
    g.bezierCurveTo(cx - r * 1.5, cy - r * 0.1, cx - r * 0.8, cy - r * 1.2, cx, cy - r * 0.4);
    g.bezierCurveTo(cx + r * 0.8, cy - r * 1.2, cx + r * 1.5, cy - r * 0.1, cx, cy + r * 0.9);
    g.closePath(); paint(g, P, fill, lw);
  }
  function steam(g, P, x, y, ts, size) {
    g.save();
    g.lineCap = 'round';
    const t = ts / 1000;
    for (let i = 0; i < 3; i++) {
      const ph = ((t * 0.55 + i / 3) % 1);
      const a = Math.sin(ph * Math.PI) * (P.cart ? 0.85 : 0.55);
      const bx = x + (i - 1) * size * 0.24;
      const by = y - ph * size * 0.95;
      g.strokeStyle = P.cart ? `rgba(255,255,255,${0.85 * a})` : `rgba(255,255,255,${0.7 * a})`;
      g.lineWidth = P.cart ? 1.6 : 1.2;
      g.beginPath();
      g.moveTo(bx, by);
      g.quadraticCurveTo(bx + Math.sin(t * 2.2 + i) * size * 0.14, by - size * 0.18, bx, by - size * 0.34);
      g.stroke();
      if (P.cart) { g.strokeStyle = `rgba(29,22,15,${0.35 * a})`; g.lineWidth = 0.7; g.stroke(); }
    }
    g.restore();
  }

  /* =========================================================
     🍳 1. 포롱 마을 요리 · 찻집
     ========================================================= */
  /** 월드 소품: 포롱 찻집 (바닥 기준 sx, gy) · 크기 약 78×88 */
  function drawTeahouse(g, sx, gy, ts, cart, opts) {
    const P = palette(cart); P_CURRENT = P;
    const t = (ts || 0) / 1000;
    const o = opts || {};
    g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
    shadow(g, sx, gy + 1, 38, 12, cart);
    /* 기단(나무 데크) */
    rr(g, sx - 34, gy - 7, 68, 9, 3); paint(g, P, bodyFill(g, P, 0, gy - 7, 0, 9, P.wood, P.woodDark));
    line(g, sx - 30, gy - 2.5, sx + 30, gy - 2.5, P.cart ? P.woodDark : 'rgba(70,45,25,.3)', P.cart ? 1.1 : 0.7);
    /* 기둥 2개 */
    for (const dx of [-29, 29]) { rr(g, sx + dx - 2.5, gy - 46, 5, 40, 1.5); paint(g, P, P.woodDark); }
    /* 카운터 본체 */
    rr(g, sx - 27, gy - 26, 54, 20, 3); paint(g, P, bodyFill(g, P, 0, gy - 26, 0, 20, cart ? P.woodLite : P.wood, P.wood));
    if (cart) { rr(g, sx - 23, gy - 24, 46, 4, 2); g.fillStyle = 'rgba(255,255,255,.35)'; g.fill(); }
    for (let i = -2; i <= 2; i++) line(g, sx + i * 10, gy - 22, sx + i * 10, gy - 8, P.cart ? P.woodDark : 'rgba(90,60,35,.35)', P.cart ? 0.9 : 0.6);
    /* 카운터 상판 */
    rr(g, sx - 30, gy - 29, 60, 5, 2.5); paint(g, P, P.woodLite);
    /* 지붕 어닝(민트 + 크림 줄무늬) */
    const roofCols = cart ? ['#7fd8c4', '#fff6e2'] : ['#8fcbbd', '#f4ecdc'];
    g.save();
    g.beginPath(); g.moveTo(sx - 36, gy - 44); g.quadraticCurveTo(sx - 34, gy - 64, sx, gy - 68); g.quadraticCurveTo(sx + 34, gy - 64, sx + 36, gy - 44); g.closePath();
    g.fillStyle = roofCols[1]; g.fill(); g.clip();
    for (let i = 0; i < 7; i++) { g.fillStyle = roofCols[i % 2]; g.fillRect(sx - 36 + i * 10.6, gy - 70, 10.6, 30); }
    g.restore();
    g.beginPath(); g.moveTo(sx - 36, gy - 44); g.quadraticCurveTo(sx - 34, gy - 64, sx, gy - 68); g.quadraticCurveTo(sx + 34, gy - 64, sx + 36, gy - 44);
    g.strokeStyle = P.ink; g.lineWidth = P.lw; g.stroke();
    /* 어닝 스캘럽 */
    for (let i = 0; i < 6; i++) {
      const ax = sx - 30 + i * 12;
      g.beginPath(); g.arc(ax, gy - 43, 6, 0, Math.PI); paint(g, P, roofCols[(i + 1) % 2]);
    }
    /* 큰 주전자 (지붕 위) */
    const tpY = gy - 70;
    g.beginPath(); g.ellipse(sx, tpY, 13, 10, 0, 0, TAU); paint(g, P, cart ? '#ffb46b' : '#e3a36a');
    g.beginPath(); g.ellipse(sx - 3, tpY - 3, 6, 3, -0.4, 0, TAU); g.fillStyle = 'rgba(255,255,255,.45)'; g.fill();
    /* 주전자 뚜껑 */
    g.beginPath(); g.ellipse(sx, tpY - 9, 7, 3, 0, 0, TAU); paint(g, P, P.cream);
    circle(g, sx, tpY - 12, 2.4, P.gold, P.lw2);
    /* 주전자 주둥이 */
    g.beginPath(); g.moveTo(sx + 11, tpY + 1); g.quadraticCurveTo(sx + 20, tpY - 1, sx + 21, tpY - 8); g.quadraticCurveTo(sx + 17, tpY - 6, sx + 12, tpY - 4); g.closePath(); paint(g, P, cart ? '#ffb46b' : '#e3a36a');
    /* 주전자 손잡이 */
    g.beginPath(); g.arc(sx - 12, tpY, 6.5, Math.PI * 0.55, Math.PI * 1.45); g.strokeStyle = P.ink; g.lineWidth = P.cart ? 2.6 : 2; g.stroke();
    /* 김 모락모락 */
    if (o.steam !== false) steam(g, P, sx + 22, tpY - 9, ts || 0, 13);
    /* 카운터 위 찻잔 2개 + 작은 간판 */
    for (const [cx, col] of [[-13, '#f48fb1'], [8, '#8fd25a']]) {
      rr(g, sx + cx - 4, gy - 34, 8, 5.5, 1.5); paint(g, P, P.cream);
      g.beginPath(); g.ellipse(sx + cx, gy - 34, 3.6, 1.3, 0, 0, TAU); paint(g, P, col, P.lw2);
    }
    /* 메뉴 현판 */
    rr(g, sx - 9, gy - 44, 18, 9, 2); paint(g, P, P.cream);
    circle(g, sx - 3.5, gy - 39.5, 2.2, P.pink, P.lw2); circle(g, sx + 3.5, gy - 39.5, 2.2, P.gold, P.lw2);
    /* 바닥 꽃 화분 */
    rr(g, sx + 20, gy - 14, 9, 8, 2); paint(g, P, cart ? '#d47b52' : '#c27a55');
    circle(g, sx + 22.5, gy - 16, 2.6, P.pink, P.lw2); circle(g, sx + 26.5, gy - 17, 2.6, P.goldLite, P.lw2);
    /* 반짝임 */
    const tw = 0.4 + 0.6 * Math.abs(Math.sin(t * 1.6 + sx));
    g.globalAlpha = tw;
    star(g, P, sx - 30, gy - 58, 3.2, P.goldLite, P.lw2);
    star(g, P, sx + 30, gy - 52, 2.4, P.goldLite, P.lw2);
    g.globalAlpha = 1;
    g.restore();
  }

  /** 요리 아이콘 (중심 cx,cy · size 박스 한 변) — recipe.art 파라미터로 22종을 모두 그린다 */
  function drawDishIcon(g, recipe, cx, cy, size, cart) {
    const P = palette(cart); P_CURRENT = P;
    const a = (recipe && recipe.art) || { vessel: 'bowl', c1: '#f6d8a8', c2: '#c98b4a', c3: '#8fd25a', garnish: 'leaf' };
    const s = size / 64;
    g.save(); g.translate(cx, cy); g.scale(s, s); g.lineJoin = 'round'; g.lineCap = 'round';
    /* 접시/받침 그림자 */
    g.fillStyle = cart ? 'rgba(29,22,15,.16)' : 'rgba(40,30,20,.14)';
    g.beginPath(); g.ellipse(0, 20, 22, 6.5, 0, 0, TAU); g.fill();

    const garnish = (x, y) => {
      const gk = a.garnish;
      if (gk === 'leaf') { ellipse(g, x, y, 5, 2.4, P.leaf, P.lw2, -0.5); }
      else if (gk === 'berry') { circle(g, x - 2.5, y + 1, 3, a.c3 || '#ff6f7d', P.lw2); circle(g, x + 2.5, y, 3, a.c2 || '#ffd3dc', P.lw2); circle(g, x, y - 3, 2.2, a.c3 || '#ff6f7d', P.lw2); }
      else if (gk === 'flower') { for (let i = 0; i < 5; i++) { const an = i * TAU / 5; circle(g, x + Math.cos(an) * 3.4, y + Math.sin(an) * 3.4, 2.3, a.c3 || P.pink, P.lw2); } circle(g, x, y, 1.9, P.gold, P.lw2); }
      else if (gk === 'star') { star(g, P, x, y, 4.2, P.goldLite, P.lw2); }
      else if (gk === 'moon') { g.beginPath(); g.arc(x, y, 4, 0.6, TAU - 0.6); g.arc(x + 2.2, y - 0.6, 3.4, TAU - 1, 0.6, true); g.closePath(); paint(g, P, P.goldLite, P.lw2); }
      else if (gk === 'rainbow') { const cols = ['#e8655a', '#f2a65a', '#f3d36b', '#7fc86a', '#5fc4d8', '#6b8fe0', '#b07cd8']; for (let i = 0; i < cols.length; i++) { g.strokeStyle = cols[i]; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y + 4, 8 - i * 1.05, Math.PI, 0); g.stroke(); } }
      else if (gk === 'bubble') { circle(g, x - 3, y, 2.2, 'rgba(255,255,255,.85)', P.lw2); circle(g, x + 2, y - 3, 1.6, 'rgba(255,255,255,.85)', P.lw2); }
      else if (gk === 'fish') { ellipse(g, x, y, 5, 2.6, a.c2 || '#c9a36a', P.lw2); poly(g, [[x - 5, y], [x - 8.5, y - 3], [x - 8.5, y + 3]], a.c2 || '#c9a36a', P.lw2); }
      else if (gk === 'egg') { circle(g, x, y, 3.2, '#ffe9a6', P.lw2); }
      else if (gk === 'apple') { circle(g, x, y, 3.4, a.c2 || '#f7d36b', P.lw2); ellipse(g, x + 1.5, y - 2, 2, 1, P.leaf, P.lw2, -0.4); }
    };
    const v = a.vessel;
    if (v === 'cup') {
      /* 컵 받침 + 찻잔 */
      ellipse(g, 0, 15, 22, 6.5, P.cream);
      g.beginPath(); g.moveTo(-15, -5); g.quadraticCurveTo(-16, 15, 0, 16); g.quadraticCurveTo(16, 15, 15, -5); g.closePath();
      paint(g, P, bodyFill(g, P, 0, -5, 0, 21, P.white, P.cart ? P.cream : '#e9dcc6'));
      ellipse(g, 0, -5, 15, 5.2, a.c1);
      ellipse(g, -2.5, -5.6, 8, 2.2, 'rgba(255,255,255,.35)', 0);
      /* 손잡이 */
      g.beginPath(); g.arc(15, 3, 6.2, -Math.PI * 0.45, Math.PI * 0.45); g.strokeStyle = P.ink; g.lineWidth = P.cart ? 3 : 2.4; g.stroke();
      g.beginPath(); g.arc(15, 3, 6.2, -Math.PI * 0.45, Math.PI * 0.45); g.strokeStyle = P.cream; g.lineWidth = P.cart ? 1.4 : 1.2; g.stroke();
      /* 컵 몸통 무늬 */
      if (cart) { g.beginPath(); g.moveTo(-11, 3); g.quadraticCurveTo(0, 8, 11, 3); g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 1.6; g.stroke(); }
      if (a.steam) steam(g, P, 0, -8, 0, 16);
      garnish(0, -8);
    } else if (v === 'glass') {
      /* 키 큰 유리컵 */
      g.beginPath(); g.moveTo(-11, -22); g.lineTo(-13, 16); g.quadraticCurveTo(-13, 20, 0, 20); g.quadraticCurveTo(13, 20, 13, 16); g.lineTo(11, -22); g.closePath();
      paint(g, P, cart ? 'rgba(255,255,255,.92)' : 'rgba(255,255,255,.78)');
      g.save(); g.clip();
      g.fillStyle = a.c1; g.beginPath(); g.moveTo(-16, -8); g.lineTo(16, -8); g.lineTo(16, 22); g.lineTo(-16, 22); g.closePath(); g.fill();
      g.fillStyle = a.c2; g.beginPath(); g.ellipse(0, -8, 16, 3.4, 0, 0, TAU); g.fill();
      g.restore();
      line(g, -6, -16, -7, 8, 'rgba(255,255,255,.75)', 2);
      /* 빨대 */
      g.strokeStyle = P.ink; g.lineWidth = P.cart ? 3 : 2.2; g.beginPath(); g.moveTo(4, -12); g.lineTo(11, -28); g.stroke();
      g.strokeStyle = a.c2; g.lineWidth = P.cart ? 1.5 : 1.2; g.beginPath(); g.moveTo(4, -12); g.lineTo(11, -28); g.stroke();
      garnish(0, -12);
      if (a.steam) steam(g, P, -2, -24, 0, 14);
    } else if (v === 'bowl') {
      /* 그릇 + 국물 */
      g.beginPath(); g.moveTo(-24, 2); g.quadraticCurveTo(-22, 20, 0, 21); g.quadraticCurveTo(22, 20, 24, 2); g.closePath();
      paint(g, P, bodyFill(g, P, 0, 2, 0, 19, a.c1, cart ? a.c1 : '#d9b48a'));
      ellipse(g, 0, 2, 24, 7, cart ? '#fff6e2' : P.cream);
      ellipse(g, 0, 3, 20, 5.2, a.c1);
      /* 건더기 */
      circle(g, -8, 2, 3, a.c2, P.lw2); circle(g, 5, 4, 2.6, a.c3, P.lw2); circle(g, 10, 1, 2.2, a.c2, P.lw2);
      ellipse(g, -2, 0, 5, 1.6, 'rgba(255,255,255,.4)', 0);
      garnish(0, 1);
      steam(g, P, 0, -4, 0, 18);
    } else if (v === 'plate') {
      /* 타원 접시 + 메인 요리 */
      ellipse(g, 0, 14, 27, 8.5, P.cream);
      ellipse(g, 0, 13, 20, 5.6, cart ? '#fffaf0' : '#f3ead8', 0);
      if (a.garnish === 'rainbow') {
        const cols = ['#e8655a', '#f2a65a', '#f3d36b', '#7fc86a', '#5fc4d8', '#6b8fe0', '#b07cd8'];
        for (let i = 0; i < cols.length; i++) { g.strokeStyle = cols[i]; g.lineWidth = 1.4; g.beginPath(); g.arc(0, 6, 11 - i * 1.1, Math.PI, 0); g.stroke(); }
      }
      /* 생선 몸통 */
      g.beginPath(); g.moveTo(-16, 4); g.quadraticCurveTo(-8, -12, 12, -2); g.quadraticCurveTo(18, 0, 22, -6); g.lineTo(20, 4); g.lineTo(22, 12); g.quadraticCurveTo(16, 5, 10, 6); g.quadraticCurveTo(-6, 14, -16, 4); g.closePath();
      paint(g, P, bodyFill(g, P, 0, -10, 0, 22, a.c1, cart ? a.c1 : '#b97e45'));
      /* 눈·그릴 자국·레몬 */
      circle(g, -10, 0, 1.6, P.ink, 0);
      line(g, -3, -3, -1, 3, 'rgba(90,50,20,.5)', 1.1); line(g, 3, -3, 5, 4, 'rgba(90,50,20,.5)', 1.1); line(g, 8, -2, 9, 3, 'rgba(90,50,20,.5)', 1.1);
      circle(g, 12, 8, 3.4, P.goldLite, P.lw2);
      ellipse(g, -12, 9, 4.5, 2.2, a.c2 || P.leaf, P.lw2, 0.3);
      ellipse(g, -6, 11, 4.5, 2.2, a.c3 || P.leaf, P.lw2, -0.2);
      garnish(14, -4);
      if (a.steam) steam(g, P, -4, -10, 0, 12);
    } else if (v === 'toast') {
      /* 식빵 + 토핑 */
      g.beginPath(); g.moveTo(-17, 18); g.lineTo(-17, -2); g.quadraticCurveTo(-20, -18, -6, -15); g.quadraticCurveTo(0, -20, 6, -15); g.quadraticCurveTo(20, -18, 17, -2); g.lineTo(17, 18); g.closePath();
      paint(g, P, bodyFill(g, P, 0, -18, 0, 36, a.c1, cart ? a.c1 : '#c58f4b'));
      g.beginPath(); g.moveTo(-12, 13); g.lineTo(-12, -1); g.quadraticCurveTo(-13, -10, -4, -9); g.quadraticCurveTo(0, -12, 4, -9); g.quadraticCurveTo(13, -10, 12, -1); g.lineTo(12, 13); g.closePath();
      paint(g, P, a.c2, P.lw2);
      circle(g, -5, 2, 2.6, a.c3, P.lw2); circle(g, 3, 4, 2.6, a.c3, P.lw2); circle(g, 6, -2, 2.2, a.c3, P.lw2);
      ellipse(g, -6, -6, 4.2, 2, P.leaf, P.lw2, -0.5);
      garnish(1, -2);
      if (a.steam) steam(g, P, 0, -14, 0, 12);
    } else if (v === 'tart') {
      /* 파이/타르트 */
      g.beginPath(); g.moveTo(-22, 6); g.lineTo(-17, 16); g.quadraticCurveTo(0, 21, 17, 16); g.lineTo(22, 6); g.closePath();
      paint(g, P, bodyFill(g, P, 0, 6, 0, 14, a.c1, cart ? a.c1 : '#c99245'));
      for (let i = -3; i <= 3; i++) line(g, i * 6, 8, i * 5, 17, 'rgba(120,70,25,.45)', 1.1);
      ellipse(g, 0, 6, 22, 8, a.c2);
      /* 격자무늬 */
      for (let i = -2; i <= 2; i++) {
        g.beginPath(); g.moveTo(i * 8 - 4, 0); g.lineTo(i * 8 + 2, 12); g.strokeStyle = 'rgba(140,85,30,.55)'; g.lineWidth = 1.4; g.stroke();
        g.beginPath(); g.moveTo(i * 8 + 4, 0); g.lineTo(i * 8 - 2, 12); g.strokeStyle = 'rgba(140,85,30,.55)'; g.lineWidth = 1.4; g.stroke();
      }
      garnish(0, 3);
      if (a.steam) steam(g, P, 0, -2, 0, 12);
    } else if (v === 'choco') {
      /* 초코 트러플 3알 + 민트 잎 */
      circle(g, -10, 6, 9, a.c2); circle(g, 9, 8, 8.5, a.c2); circle(g, 0, -5, 9.5, a.c1);
      if (cart) { circle(g, -13, 2, 2.6, 'rgba(255,255,255,.4)', 0); circle(g, -3, -9, 2.8, 'rgba(255,255,255,.35)', 0); circle(g, 6, 4, 2.4, 'rgba(255,255,255,.3)', 0); }
      steam(g, P, -8, 2, 0, 10);
      ellipse(g, 12, -10, 5, 2.3, P.leaf, P.lw2, -0.5);
      ellipse(g, 5, -13, 4, 2, P.leafDark, P.lw2, 0.4);
      garnish(0, -16);
    } else if (v === 'pancake') {
      /* 팬케이크 3단 */
      for (let i = 2; i >= 0; i--) {
        const yy = 12 - i * 6.5;
        ellipse(g, 0, yy, 19 - i * 0.5, 6.5, i === 2 ? a.c1 : (cart ? a.c1 : '#d9ac5a'));
        if (cart) { g.beginPath(); g.ellipse(0, yy, 19, 6.5, 0, 0, Math.PI); g.fillStyle = 'rgba(0,0,0,.12)'; g.fill(); }
      }
      /* 시럽 */
      g.beginPath(); g.moveTo(-13, 0); g.quadraticCurveTo(-8, 6, 0, 4); g.quadraticCurveTo(9, 3, 14, -1); g.quadraticCurveTo(8, -5, 0, -4); g.quadraticCurveTo(-9, -5, -13, 0); g.closePath();
      paint(g, P, a.c2, P.lw2);
      /* 버터 + 베리 */
      rr(g, -5, -11, 10, 6, 1.5); paint(g, P, P.goldLite, P.lw2);
      garnish(0, -16);
      if (a.steam) steam(g, P, 0, -14, 0, 11);
    } else if (v === 'cake') {
      /* 조각 케이크 */
      poly(g, [[-18, 16], [-18, -2], [8, -14], [18, -2], [18, 16]], a.c1);
      poly(g, [[-18, 4], [18, 4], [18, 10], [-18, 10]], a.c2, P.lw2);
      if (cart) { poly(g, [[-18, -2], [8, -14], [18, -2]], '#fff'); g.globalAlpha = 0.5; g.fill(); g.globalAlpha = 1; }
      /* 딸기 크림 장식 */
      circle(g, -8, -5, 3, P.white, P.lw2); circle(g, 0, -8, 3, P.white, P.lw2); circle(g, 8, -5, 3, P.white, P.lw2);
      garnish(0, -10);
    } else if (v === 'bento') {
      /* 도시락 상자 */
      rr(g, -22, -10, 44, 28, 4); paint(g, P, bodyFill(g, P, 0, -10, 0, 28, a.c1, cart ? a.c1 : '#c9584e'));
      rr(g, -19, -7, 38, 22, 2.5); paint(g, P, a.c2, P.lw2);
      /* 밥 + 반찬 칸 */
      ellipse(g, -9, 4, 8.5, 6, P.white, P.lw2);
      circle(g, 8, 0, 4, a.c3, P.lw2); circle(g, 13, 5, 3.2, P.leaf, P.lw2); circle(g, 5, 6, 2.6, P.goldLite, P.lw2);
      ellipse(g, 0, -8, 12, 3.4, P.leafDark, P.lw2);
      garnish(0, -9);
    } else {
      /* fallback: 작은 그릇 */
      ellipse(g, 0, 8, 20, 10, a.c1);
      circle(g, 0, 2, 5, a.c2, P.lw2);
    }
    /* 등급 별 (오른쪽 아래 작게) */
    if (recipe && recipe.tier) {
      const n = Math.min(4, recipe.tier | 0);
      for (let i = 0; i < n; i++) star(g, P, -9 + i * 6.5, 26, 2.6, P.goldLite, P.lw2);
    }
    g.restore();
  }

  /** 버프 아이콘 5종 (중심 cx,cy · size 박스 한 변) */
  function drawBuffIcon(g, type, cx, cy, size, cart) {
    const P = palette(cart); P_CURRENT = P;
    const s = size / 32;
    g.save(); g.translate(cx, cy); g.scale(s, s); g.lineJoin = 'round'; g.lineCap = 'round';
    if (type === 'move') {
      /* 날개 달린 장화 + 바람 */
      g.beginPath(); g.moveTo(-12, 2); g.quadraticCurveTo(-13, -14, -6, -14); g.lineTo(0, -14); g.lineTo(0, -2); g.lineTo(10, 2); g.quadraticCurveTo(14, 5, 12, 11); g.lineTo(-12, 11); g.closePath();
      paint(g, P, cart ? '#5fb7e8' : '#78b3d4');
      rr(g, -12, 8, 24, 4, 2); paint(g, P, P.woodDark, P.lw2);
      g.beginPath(); g.moveTo(-4, -12); g.quadraticCurveTo(-16, -22, -19, -13); g.quadraticCurveTo(-12, -13, -11, -6); g.closePath(); paint(g, P, P.white, P.lw2);
      line(g, 14, -6, 22, -8, P.ink, P.lw2); line(g, 13, 0, 20, -1, P.ink, P.lw2);
    } else if (type === 'harvest') {
      /* 바구니 */
      g.beginPath(); g.moveTo(-14, -2); g.lineTo(14, -2); g.lineTo(10, 14); g.lineTo(-10, 14); g.closePath(); paint(g, P, cart ? '#e0a85c' : '#c79a5c');
      g.beginPath(); g.arc(0, -2, 11, Math.PI, 0); g.strokeStyle = P.ink; g.lineWidth = P.cart ? 2 : 1.5; g.stroke();
      for (let i = -1; i <= 1; i++) line(g, i * 7 - 2, 0, i * 5, 12, 'rgba(120,80,35,.5)', 1);
      circle(g, -5, -7, 4.5, '#ff6f7d'); circle(g, 4, -8, 4.5, '#8fd25a'); circle(g, 0, -11, 3.6, '#ffd84a');
      ellipse(g, 11, -11, 4.4, 2, P.leaf, P.lw2, -0.5);
    } else if (type === 'fish') {
      /* 낚싯바늘 + 물고기 */
      g.beginPath(); g.moveTo(-6, 6); g.quadraticCurveTo(-6, -4, 6, -4); g.quadraticCurveTo(15, -4, 15, 4); g.quadraticCurveTo(15, 12, 8, 14); g.strokeStyle = P.ink; g.lineWidth = P.cart ? 1.8 : 1.2; g.stroke();
      g.beginPath(); g.moveTo(8, 14); g.lineTo(6, 10); g.strokeStyle = P.ink; g.lineWidth = P.cart ? 1.8 : 1.2; g.stroke();
      ellipse(g, -8, -10, 9, 5, cart ? '#5fb7e8' : '#78b3d4', P.lw, -0.4);
      poly(g, [[-16, -13], [-21, -18], [-20, -9]], cart ? '#5fb7e8' : '#78b3d4', P.lw2);
      circle(g, -4, -11, 1.1, P.white, 0);
      star(g, P, 13, -13, 3.6, P.goldLite, P.lw2);
    } else if (type === 'rep') {
      /* 리본 달린 메달 */
      poly(g, [[-5, -16], [-11, -4], [-4, -4]], P.blue, P.lw2);
      poly(g, [[5, -16], [11, -4], [4, -4]], P.coral, P.lw2);
      circle(g, 0, 2, 10.5, cart ? '#f0c040' : '#d9b050');
      circle(g, 0, 2, 7.5, P.goldLite, P.lw2);
      star(g, P, 0, 2, 5.2, cart ? '#fff3b0' : '#f7e7b4', P.lw2);
    } else if (type === 'market') {
      /* 동전 + 상승 화살표 */
      circle(g, -3, 3, 10.5, cart ? '#f0c040' : '#d9b050');
      circle(g, -3, 3, 7.4, P.goldLite, P.lw2);
      line(g, -3, -1, -3, 7, P.ink, P.lw2); line(g, -6, 2, -3, -1, P.ink, P.lw2); line(g, 0, 2, -3, -1, P.ink, P.lw2);
      poly(g, [[7, 3], [13, -5], [8, -5], [13, -5], [13, -10], [18, -3], [13, 2]], cart ? '#7fd25a' : '#86b85c', P.lw2);
    }
    g.restore();
  }

  /** 캐릭터 발밑 버프 오라 — buffTypes: ['move',...] · 색 점이 솟아오른다 */
  function drawBuffAura(g, sx, gy, ts, buffTypes, cart) {
    if (!buffTypes || !buffTypes.length) return;
    const P = palette(cart); P_CURRENT = P;
    const cols = { move: '#5fb7e8', harvest: '#7fc86a', fish: '#4f9fd8', rep: '#f0b23c', market: '#e8a33c' };
    const t = (ts || 0) / 1000;
    g.save();
    for (let bi = 0; bi < buffTypes.length; bi++) {
      const col = cols[buffTypes[bi]] || '#f0c040';
      for (let i = 0; i < 3; i++) {
        const ph = ((t * 0.8 + i / 3 + bi * 0.2) % 1);
        const a = Math.sin(ph * Math.PI) * 0.75;
        const ang = t * 1.2 + i * 2.1 + bi;
        const px = sx + Math.cos(ang) * (13 + ph * 3);
        const py = gy - 6 - ph * 30;
        g.globalAlpha = a;
        circle(g, px, py, cart ? 2.2 : 1.8, col, cart ? 0.7 : 0);
        g.globalAlpha = 1;
      }
    }
    g.restore();
  }

  /** 먹기·대접 연출: 이모지와 하트가 떠오른다 (k: 0..1 경과) */
  function drawTasteFx(g, x, y, k, emoji, kind, cart) {
    const P = palette(cart); P_CURRENT = P;
    const p = Math.max(0, Math.min(1, k));
    g.save(); g.globalAlpha = 1 - p * 0.85;
    const yy = y - p * 30;
    g.font = `${Math.round(16 + (kind === 'serve' ? 4 : 0))}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",system-ui,sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(emoji || '😋', x, yy);
    heart(g, P, x - 12 * (1 + p), yy + 4 + p * 6, 3.4 + p * 1.6, kind === 'serve' ? '#f48fb1' : '#ff8a70', cart ? 0.8 : 0);
    heart(g, P, x + 11 * (1 + p), yy + 8 + p * 8, 2.8 + p * 1.2, '#ffd36b', cart ? 0.8 : 0);
    g.restore();
  }

  /* =========================================================
     🛍️ 2. 포롱 주간 플리마켓 · 이웃 가판대
     ========================================================= */
  const FLEA_STRIPES = [
    ['#ff8a70', '#fff6e2'], ['#7fd8c4', '#fff6e2'], ['#ffd36b', '#fff6e2']
  ];
  /** 이웃 가판대 부스 (바닥 기준 sx, gy) · opts: { variant:0..2, state:'open'|'closed' } */
  function drawFleaBooth(g, sx, gy, ts, cart, opts) {
    const P = palette(cart); P_CURRENT = P;
    const t = (ts || 0) / 1000;
    const o = opts || {};
    const variant = (o.variant || 0) % 3;
    const cols = FLEA_STRIPES[variant];
    const open = o.state !== 'closed';
    g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
    shadow(g, sx, gy + 1, 30, 9, cart);
    /* 기둥 4개(앞 2, 뒤 2) */
    for (const [dx, dy, h] of [[-24, 2, 38], [24, 2, 38], [-18, -4, 44], [18, -4, 44]]) {
      rr(g, sx + dx - 1.8, gy + dy - h, 3.6, h, 1.2); paint(g, P, P.woodDark);
    }
    /* 천막 지붕 (줄무늬) */
    g.save();
    g.beginPath(); g.moveTo(sx - 30, gy - 27); g.lineTo(sx - 20, gy - 52); g.lineTo(sx + 20, gy - 52); g.lineTo(sx + 30, gy - 27); g.closePath();
    g.fillStyle = cols[1]; g.fill(); g.clip();
    for (let i = 0; i < 8; i++) { g.fillStyle = cols[i % 2]; g.fillRect(sx - 32 + i * 8, gy - 54, 8, 30); }
    g.restore();
    g.beginPath(); g.moveTo(sx - 30, gy - 27); g.lineTo(sx - 20, gy - 52); g.lineTo(sx + 20, gy - 52); g.lineTo(sx + 30, gy - 27); g.closePath();
    g.strokeStyle = P.ink; g.lineWidth = P.lw; g.stroke();
    /* 앞 스캘럽 */
    for (let i = 0; i < 7; i++) {
      const ax = sx - 24 + i * 8;
      g.beginPath(); g.arc(ax, gy - 27, 4.6, 0, Math.PI); paint(g, P, cols[(i + 1) % 2], P.lw2);
    }
    /* 카운터 상판 + 앞판 */
    rr(g, sx - 24, gy - 25, 48, 6, 2); paint(g, P, P.woodLite);
    rr(g, sx - 21, gy - 19, 42, 15, 2); paint(g, P, bodyFill(g, P, 0, gy - 19, 0, 15, P.wood, P.woodDark));
    if (cart) { rr(g, sx - 18, gy - 17, 36, 3, 1.5); g.fillStyle = 'rgba(255,255,255,.32)'; g.fill(); }
    /* 진열 상품: 과일 바구니 · 병 · 상자 */
    if (variant === 0) {
      circle(g, sx - 12, gy - 29, 4.2, '#ff6f7d'); circle(g, sx - 5, gy - 30, 4, '#ffd84a'); circle(g, sx - 8, gy - 34, 3.6, '#8fd25a');
      rr(g, sx + 4, gy - 38, 8, 14, 2); paint(g, P, cart ? '#7fb8e8' : '#8fb0cf');
      rr(g, sx + 6.5, gy - 41, 3, 4, 1); paint(g, P, P.woodDark, P.lw2);
    } else if (variant === 1) {
      ellipse(g, sx - 10, gy - 30, 9, 4.4, cart ? '#5fb7e8' : '#78b3d4'); poly(g, [[sx - 19, gy - 30], [sx - 24, gy - 34], [sx - 23, gy - 26]], cart ? '#5fb7e8' : '#78b3d4', P.lw2);
      rr(g, sx + 3, gy - 36, 14, 12, 2); paint(g, P, P.woodDark);
      line(g, sx + 4, gy - 30, sx + 16, gy - 30, P.goldLite, 1.2);
    } else {
      circle(g, sx - 9, gy - 31, 6, P.purple); star(g, P, sx - 9, gy - 31, 3, P.goldLite, P.lw2);
      rr(g, sx + 3, gy - 37, 9, 13, 2.5); paint(g, P, cart ? '#f48fb1' : '#e08fae');
      rr(g, sx + 5.5, gy - 40, 4, 4, 1); paint(g, P, P.gold, P.lw2);
    }
    /* 작은 가격표 */
    if (open) {
      const swing = Math.sin(t * 1.8 + sx * 0.2) * 0.12;
      g.save(); g.translate(sx + 15, gy - 43); g.rotate(swing);
      line(g, 0, -6, 0, 0, P.ink, P.lw2);
      rr(g, -6, 0, 12, 8, 2); paint(g, P, P.cream, P.lw2);
      g.restore();
      if (cart) { g.globalAlpha = 0.55 + 0.35 * Math.sin(t * 3 + sx); star(g, P, sx - 24, gy - 50, 3, P.goldLite, P.lw2); g.globalAlpha = 1; }
    }
    /* 닫힘 표시 천 덮개 */
    if (!open) {
      g.save(); g.globalAlpha = 0.55; rr(g, sx - 22, gy - 25, 44, 20, 3); paint(g, P, cart ? '#b9b1a4' : '#aaa398', P.lw2); g.restore();
    }
    g.restore();
  }

  /** 플리마켓 현수막 · 깃발 아치 (현수막 기둥 기준 sx, gy) · 열림이면 색깔 깃발 + 반짝임 */
  function drawFleaSign(g, sx, gy, ts, cart, open) {
    const P = palette(cart); P_CURRENT = P;
    const t = (ts || 0) / 1000;
    g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
    const cols = ['#ff8a70', '#ffd36b', '#7fd25a', '#5fb7e8', '#b07cd8', '#f48fb1'];
    /* 두 기둥 */
    for (const dx of [-34, 34]) { rr(g, sx + dx - 2, gy - 34, 4, 34, 1.5); paint(g, P, P.woodDark); }
    /* 깃발 줄 */
    g.strokeStyle = P.ink; g.lineWidth = P.lw2; g.beginPath(); g.moveTo(sx - 32, gy - 34); g.quadraticCurveTo(sx, gy - 28, sx + 32, gy - 34); g.stroke();
    for (let i = 0; i < 7; i++) {
      const k = i / 6;
      const fx = sx - 30 + k * 60;
      const fy = gy - 33 + Math.sin(k * Math.PI) * 4.6 + Math.sin(t * 2 + i) * 0.5;
      const col = open ? cols[i % cols.length] : (cart ? '#c9c1b2' : '#b9b2a5');
      const sway = Math.sin(t * 2 + i * 0.8) * 1.4;
      poly(g, [[fx - 4, fy], [fx + 4, fy], [fx + sway, fy + 9]], col, P.lw2);
    }
    /* 현수막 판 */
    rr(g, sx - 26, gy - 30, 52, 15, 4); paint(g, P, open ? (cart ? '#fff6e2' : '#f6ecda') : '#d9d2c4');
    if (open) {
      /* 바구니 아이콘 + 글자 대신 점 3개(작은 별) */
      circle(g, sx - 16, gy - 22.5, 4.5, '#ff8a70', P.lw2);
      circle(g, sx - 16, gy - 22.5, 1.8, P.goldLite, 0);
      for (let i = 0; i < 4; i++) { star(g, P, sx - 4 + i * 7, gy - 22.5, 2.6, i === 1 ? '#f0a43c' : P.goldLite, P.lw2); }
      const tw = 0.4 + 0.6 * Math.abs(Math.sin(t * 2.2 + sx));
      g.globalAlpha = tw; star(g, P, sx + 22, gy - 33, 3.2, P.goldLite, P.lw2); g.globalAlpha = 1;
    } else {
      rr(g, sx - 14, gy - 25, 28, 4, 2); g.fillStyle = 'rgba(90,80,70,.45)'; g.fill();
    }
    g.restore();
  }

  /** 과일 나무상자 / 생선 바구니 (바닥 sx, gy) */
  function drawFleaCrate(g, sx, gy, ts, cart, variant) {
    const P = palette(cart); P_CURRENT = P;
    g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
    shadow(g, sx, gy + 1, 12, 4, cart);
    if ((variant || 0) % 2 === 0) {
      rr(g, sx - 11, gy - 12, 22, 12, 2); paint(g, P, P.wood);
      line(g, sx - 10, gy - 6, sx + 10, gy - 6, P.woodDark, P.cart ? 1.1 : 0.7);
      circle(g, sx - 5, gy - 14, 4, '#ff6f7d'); circle(g, sx + 1, gy - 15, 4, '#ffd84a'); circle(g, sx + 6, gy - 13, 3.6, '#8fd25a');
      ellipse(g, sx + 6, gy - 17, 2.6, 1.2, P.leafDark, P.lw2, -0.5);
    } else {
      g.beginPath(); g.moveTo(sx - 11, gy - 10); g.lineTo(sx + 11, gy - 10); g.lineTo(sx + 8, gy); g.lineTo(sx - 8, gy); g.closePath();
      paint(g, P, cart ? '#cfe0ea' : '#b7c9d4');
      g.beginPath(); g.arc(sx, gy - 10, 9, Math.PI, 0); g.strokeStyle = P.ink; g.lineWidth = P.cart ? 2 : 1.4; g.stroke();
      ellipse(g, sx - 5, gy - 12, 5.5, 2.6, cart ? '#5fb7e8' : '#78b3d4', P.lw2, -0.3);
      ellipse(g, sx + 3, gy - 13, 5, 2.4, cart ? '#ffd36b' : '#e8c070', P.lw2, 0.2);
    }
    g.restore();
  }

  /** 물물교환 아이콘 (↔ 두 화살표 + 물건 두 개) */
  function drawBarterIcon(g, cx, cy, size, cart) {
    const P = palette(cart); P_CURRENT = P;
    const s = size / 32;
    g.save(); g.translate(cx, cy); g.scale(s, s); g.lineJoin = 'round'; g.lineCap = 'round';
    rr(g, -14, -12, 12, 12, 3); paint(g, P, cart ? '#ffd36b' : '#e2c070');
    circle(g, -8, -6, 3, '#ff8a70', P.lw2);
    rr(g, 2, 0, 12, 12, 3); paint(g, P, cart ? '#7fd25a' : '#8bbd66');
    ellipse(g, 8, 6, 3.4, 2, P.leafDark, P.lw2, -0.4);
    /* 화살표 두 개 */
    g.strokeStyle = P.ink; g.lineWidth = P.cart ? 2.4 : 1.8;
    g.beginPath(); g.moveTo(-13, 4); g.quadraticCurveTo(-2, 16, 10, 4); g.stroke();
    poly(g, [[10, 1], [14, 5], [9, 8]], P.ink, 0);
    g.beginPath(); g.moveTo(13, -4); g.quadraticCurveTo(2, -16, -10, -4); g.stroke();
    poly(g, [[-10, -1], [-14, -5], [-9, -8]], P.ink, 0);
    g.restore();
  }

  /** 가격표 아이콘 (태그 + 동전) */
  function drawTagIcon(g, cx, cy, size, cart) {
    const P = palette(cart); P_CURRENT = P;
    const s = size / 32;
    g.save(); g.translate(cx, cy); g.scale(s, s); g.lineJoin = 'round'; g.lineCap = 'round';
    g.save(); g.rotate(-0.35);
    poly(g, [[-13, -4], [-3, -13], [12, -13], [12, 2], [-3, 2]], cart ? '#ffd36b' : '#e2c070');
    circle(g, 8, -5.5, 2.2, P.white, P.lw2);
    g.restore();
    circle(g, 5, 7, 8, cart ? '#f0c040' : '#d9b050');
    circle(g, 5, 7, 5.6, P.goldLite, P.lw2);
    line(g, 5, 3.5, 5, 10.5, P.ink, P.lw2);
    g.restore();
  }

  /** NPC 흥정 말풍선 (emoji + k 0..1 팝) */
  function drawHaggleBubble(g, cx, cy, emoji, k, cart) {
    const P = palette(cart); P_CURRENT = P;
    const p = Math.max(0, Math.min(1, k));
    const sc = 0.6 + 0.4 * Math.sin(Math.min(1, p * 2.4) * Math.PI / 2);
    g.save(); g.globalAlpha = p >= 1 ? Math.max(0, 1 - (p - 1)) : 1;
    g.translate(cx, cy); g.scale(sc, sc);
    /* 말풍선 */
    rr(g, -15, -12, 30, 22, 9); paint(g, P, cart ? '#fffaf0' : '#fffdf6');
    poly(g, [[-4, 9], [0, 16], [4, 9]], cart ? '#fffaf0' : '#fffdf6', P.lw2);
    g.font = '14px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",system-ui,sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#1d160f';
    g.fillText(emoji || '🛒', 0, -1);
    g.restore();
  }

  /** 거래 성사 반짝임 (x,y · k 0..1) */
  function drawFleaSpark(g, x, y, k, cart) {
    const P = palette(cart); P_CURRENT = P;
    const p = Math.max(0, Math.min(1, k));
    g.save(); g.globalAlpha = 1 - p;
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6 + p * 0.6;
      const r = 6 + p * 18;
      star(g, P, x + Math.cos(a) * r, y + Math.sin(a) * r * 0.7, 3.4 * (1 - p * 0.4), i % 2 ? P.goldLite : P.pink, P.lw2);
    }
    g.restore();
  }

  /* =========================================================
     ✉️ 3. 마을 우체국 · 타임캡슐 편지
     ========================================================= */
  /** 포롱 우체국 부스 (바닥 sx, gy) · opts: { unread: 0 } */
  function drawPostOffice(g, sx, gy, ts, cart, opts) {
    const P = palette(cart); P_CURRENT = P;
    const t = (ts || 0) / 1000;
    const o = opts || {};
    g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
    shadow(g, sx, gy + 1, 32, 10, cart);
    /* 본체(크림색 벽) */
    rr(g, sx - 24, gy - 44, 48, 44, 4); paint(g, P, bodyFill(g, P, 0, gy - 44, 0, 44, cart ? '#fff6e2' : '#f7efdf', cart ? '#fff6e2' : '#e6d9c2'));
    /* 붉은 지붕 */
    poly(g, [[sx - 30, gy - 42], [sx, gy - 62], [sx + 30, gy - 42]], P.red);
    if (cart) { poly(g, [[sx - 22, gy - 44], [sx, gy - 57], [sx + 22, gy - 44]], 'rgba(255,255,255,.25)', 0); }
    line(g, sx - 30, gy - 42, sx + 30, gy - 42, P.ink, P.lw);
    /* 지붕 위 작은 깃발 */
    line(g, sx, gy - 62, sx, gy - 72, P.ink, P.cart ? 1.8 : 1.2);
    const wave = Math.sin(t * 3 + sx) * 1.6;
    poly(g, [[sx, gy - 72], [sx + 12 + wave, gy - 69], [sx, gy - 66]], cart ? '#ffd36b' : '#e2c070', P.lw2);
    /* 봉투 간판 (동그란 판) */
    circle(g, sx, gy - 34, 10.5, cart ? '#fff6e2' : '#f7efdf');
    g.save(); g.translate(sx, gy - 34); g.rotate(Math.sin(t * 1.4) * 0.08);
    rr(g, -6.5, -4.5, 13, 9, 1.5); paint(g, P, P.skyLite, P.lw2);
    g.beginPath(); g.moveTo(-6.5, -4.5); g.lineTo(0, 1); g.lineTo(6.5, -4.5); g.strokeStyle = P.ink; g.lineWidth = P.lw2; g.stroke();
    heart(g, P, 0, 0.5, 1.6, P.red, 0);
    g.restore();
    /* 창구 (작은 창 + 덮개) */
    rr(g, sx - 17, gy - 26, 15, 12, 2); paint(g, P, cart ? '#bfe7f5' : '#b9d6e4');
    line(g, sx - 9.5, gy - 26, sx - 9.5, gy - 14, P.ink, P.lw2);
    rr(g, sx + 3, gy - 27, 17, 20, 2); paint(g, P, P.wood);
    line(g, sx + 3, gy - 20, sx + 20, gy - 20, P.woodDark, P.lw2);
    circle(g, sx + 17, gy - 16, 1.4, P.goldLite, 0);
    /* 우체통 기둥 (오른쪽 앞) */
    rr(g, sx + 25, gy - 22, 3.5, 22, 1.2); paint(g, P, P.woodDark);
    rr(g, sx + 19, gy - 34, 15, 13, 3); paint(g, P, P.red);
    rr(g, sx + 21.5, gy - 30, 10, 2.4, 1); g.fillStyle = '#3a2a1e'; g.fill();
    /* 편지가 쏙 */
    if (o.unread > 0) {
      const ph = (t * 0.9) % 1;
      g.save(); g.globalAlpha = 1 - ph;
      rr(g, sx + 21, gy - 34 - ph * 9, 11, 7, 1); paint(g, P, P.cream, P.lw2);
      g.restore();
      const tw = 0.5 + 0.5 * Math.abs(Math.sin(t * 2.5));
      g.globalAlpha = tw; star(g, P, sx + 35, gy - 46, 3, P.goldLite, P.lw2); g.globalAlpha = 1;
    }
    /* 화단 */
    rr(g, sx - 22, gy - 5, 12, 6, 2); paint(g, P, cart ? '#d47b52' : '#c27a55');
    circle(g, sx - 19, gy - 7, 2.4, P.pink, P.lw2); circle(g, sx - 13, gy - 7.5, 2.4, P.goldLite, P.lw2);
    g.restore();
  }

  /** 타임캡슐 상자 (바닥 sx, gy) · opts: { state: 'sealed'|'ready'|'opened', pct: 0..1 } */
  function drawCapsuleBox(g, sx, gy, ts, cart, opts) {
    const P = palette(cart); P_CURRENT = P;
    const t = (ts || 0) / 1000;
    const o = opts || {};
    const state = o.state || 'sealed';
    g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
    shadow(g, sx, gy + 1, 17, 6, cart);
    if (state === 'ready') {
      /* 열 수 있는 빛기둥 */
      const gr = g.createLinearGradient(sx, gy - 70, sx, gy);
      gr.addColorStop(0, 'rgba(255,230,150,0)'); gr.addColorStop(1, `rgba(255,230,150,${0.42 + 0.16 * Math.sin(t * 3)})`);
      g.fillStyle = gr; g.beginPath(); g.moveTo(sx - 12, gy - 2); g.lineTo(sx - 18, gy - 70); g.lineTo(sx + 18, gy - 70); g.lineTo(sx + 12, gy - 2); g.closePath(); g.fill();
    }
    /* 둥근 캡슐 몸통 */
    g.beginPath(); g.moveTo(sx - 14, gy - 2); g.quadraticCurveTo(sx - 15, gy - 26, sx, gy - 28); g.quadraticCurveTo(sx + 15, gy - 26, sx + 14, gy - 2); g.closePath();
    paint(g, P, bodyFill(g, P, 0, gy - 28, 0, 26, state === 'opened' ? '#f3e6c8' : (cart ? '#ffe0a6' : '#e6c98e'), cart ? '#f0c88a' : '#c99c58'));
    /* 띠 리본 */
    rr(g, sx - 2.5, gy - 28, 5, 26, 1); paint(g, P, state === 'opened' ? '#c9b18a' : (cart ? '#e8655a' : '#d8655a'), P.lw2);
    /* 시계 다이얼 */
    circle(g, sx, gy - 15, 6, P.cream, P.lw2);
    line(g, sx, gy - 15, sx, gy - 19, P.ink, P.lw2); line(g, sx, gy - 15, sx + 3, gy - 14, P.ink, P.lw2);
    if (state === 'sealed') {
      /* 덮개(뚜껑) 닫힘 + 자물쇠 */
      g.beginPath(); g.ellipse(sx, gy - 27, 13, 4.4, 0, 0, TAU); paint(g, P, cart ? '#ffd48a' : '#e0bd7e');
      rr(g, sx - 4, gy - 34, 8, 7, 2); paint(g, P, P.gold, P.lw2);
      g.beginPath(); g.arc(sx, gy - 34, 3, Math.PI, 0); g.strokeStyle = P.ink; g.lineWidth = P.cart ? 1.6 : 1.1; g.stroke();
    } else if (state === 'opened') {
      /* 열린 뚜껑 + 반짝 */
      g.save(); g.translate(sx, gy - 28); g.rotate(-0.5); g.beginPath(); g.ellipse(-3, -4, 13, 4.4, 0, 0, TAU); paint(g, P, '#e8d2a6'); g.restore();
      const tw = 0.5 + 0.5 * Math.abs(Math.sin(t * 2.2));
      g.globalAlpha = tw;
      star(g, P, sx - 10, gy - 34, 3.2, P.goldLite, P.lw2); star(g, P, sx + 9, gy - 40, 2.6, P.goldLite, P.lw2);
      g.globalAlpha = 1;
    } else {
      /* ready: 반짝거리는 뚜껑 + 별 */
      g.beginPath(); g.ellipse(sx, gy - 27, 13, 4.4, 0, 0, TAU); paint(g, P, cart ? '#ffe28a' : '#eed08e');
      const tw = 0.5 + 0.5 * Math.abs(Math.sin(t * 3 + sx));
      g.globalAlpha = tw;
      star(g, P, sx - 13, gy - 36, 3.4, P.goldLite, P.lw2); star(g, P, sx + 13, gy - 42, 2.8, P.goldLite, P.lw2); star(g, P, sx + 2, gy - 48, 3, P.goldLite, P.lw2);
      g.globalAlpha = 1;
    }
    g.restore();
  }

  /** 봉투 아이콘 (중심 cx,cy · size) · opts: { open:false, seal:true } */
  function drawEnvelopeIcon(g, cx, cy, size, cart, opts) {
    const P = palette(cart); P_CURRENT = P;
    const o = opts || {};
    const s = size / 32;
    g.save(); g.translate(cx, cy); g.scale(s, s); g.lineJoin = 'round'; g.lineCap = 'round';
    rr(g, -15, -10, 30, 21, 3); paint(g, P, cart ? '#fff6e2' : '#fbf3e2');
    if (o.open) {
      poly(g, [[-15, -10], [0, -22], [15, -10]], cart ? '#ffe6b8' : '#f0dfc0', P.lw2);
      /* 편지지 살짝 */
      rr(g, -10, -14, 20, 12, 1.5); paint(g, P, P.white, P.lw2);
      line(g, -6, -10, 6, -10, 'rgba(90,70,50,.45)', 1); line(g, -6, -6.5, 4, -6.5, 'rgba(90,70,50,.45)', 1);
    } else {
      g.beginPath(); g.moveTo(-15, -10); g.lineTo(0, 2); g.lineTo(15, -10); g.strokeStyle = P.ink; g.lineWidth = P.lw; g.stroke();
      g.beginPath(); g.moveTo(-15, 11); g.lineTo(-4, 0); g.moveTo(15, 11); g.lineTo(4, 0); g.strokeStyle = P.ink; g.lineWidth = P.lw2; g.stroke();
    }
    if (o.seal !== false) { circle(g, 0, o.open ? 1 : 3, 4.6, P.red, P.lw2); heart(g, P, 0, o.open ? 1 : 3, 1.8, P.coral, 0); }
    g.restore();
  }

  /** 우표 아이콘 (꽃 우표) */
  function drawStampIcon(g, cx, cy, size, cart) {
    const P = palette(cart); P_CURRENT = P;
    const s = size / 32;
    g.save(); g.translate(cx, cy); g.scale(s, s);
    rr(g, -12, -12, 24, 24, 2); paint(g, P, cart ? '#fff6e2' : '#fbf3e2');
    /* 톱니 점 */
    g.fillStyle = cart ? '#f4e2c0' : '#efe2c8';
    for (let i = -1; i <= 1; i++) { circle(g, i * 8, -12, 2, g.fillStyle, 0); circle(g, i * 8, 12, 2, g.fillStyle, 0); circle(g, -12, i * 8, 2, g.fillStyle, 0); circle(g, 12, i * 8, 2, g.fillStyle, 0); }
    rr(g, -8, -8, 16, 16, 2); paint(g, P, cart ? '#ffd9e4' : '#f1d4dc', P.lw2);
    for (let i = 0; i < 5; i++) { const a = i * TAU / 5 - Math.PI / 2; circle(g, Math.cos(a) * 3.6, Math.sin(a) * 3.6, 2.4, P.pink, P.lw2); }
    circle(g, 0, 0, 2.2, P.gold, P.lw2);
    g.restore();
  }

  /** 밀랍 봉인 (봉인 도장) */
  function drawWaxSeal(g, cx, cy, size, cart) {
    const P = palette(cart); P_CURRENT = P;
    const s = size / 32;
    g.save(); g.translate(cx, cy); g.scale(s, s);
    g.beginPath();
    for (let i = 0; i < 12; i++) { const a = i * TAU / 12; const r = i % 2 === 0 ? 13 : 11; if (i === 0) g.moveTo(Math.cos(a) * r, Math.sin(a) * r); else g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.closePath(); paint(g, P, cart ? '#e8655a' : '#d8655a');
    circle(g, 0, 0, 7.5, cart ? '#f48a7d' : '#e08a7d', P.lw2);
    star(g, P, 0, 0, 4.6, P.goldLite, P.lw2);
    g.restore();
  }

  /** 열 수 있는 타임캡슐 곁 은은한 빛무리 */
  function drawPostGlow(g, sx, gy, ts, cart) {
    const t = (ts || 0) / 1000;
    const a = 0.22 + 0.1 * Math.sin(t * 2.4 + sx);
    const gr = g.createRadialGradient(sx, gy - 18, 2, sx, gy - 18, 34);
    gr.addColorStop(0, `rgba(255,228,140,${a * 1.6})`); gr.addColorStop(1, 'rgba(255,228,140,0)');
    g.save(); g.fillStyle = gr; g.beginPath(); g.arc(sx, gy - 18, 34, 0, TAU); g.fill(); g.restore();
  }

  /** 편지 도착 반짝 (봉투가 팝 + 별) */
  function drawLetterPop(g, x, y, k, cart) {
    const P = palette(cart); P_CURRENT = P;
    const p = Math.max(0, Math.min(1, k));
    g.save(); g.globalAlpha = 1 - p;
    const yy = y - p * 26;
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i - 2) * 0.5;
      star(g, P, x + Math.cos(a) * (10 + p * 20), yy + Math.sin(a) * (10 + p * 20), 2.8 * (1 - p * 0.5), i % 2 ? P.goldLite : P.pink, P.lw2);
    }
    g.restore();
  }

  const API = {
    version: '1.0',
    palette, styleOf: palette,
    /* 🍳 요리·찻집 */
    drawTeahouse, drawDishIcon, drawBuffIcon, drawBuffAura, drawTasteFx, drawSteam: (g, x, y, ts, size, cart) => { const P = palette(cart); P_CURRENT = P; steam(g, P, x, y, ts, size); },
    /* 🛍️ 주간 플리마켓 */
    drawFleaBooth, drawFleaSign, drawFleaCrate, drawBarterIcon, drawTagIcon, drawHaggleBubble, drawFleaSpark,
    /* ✉️ 우체국·타임캡슐 */
    drawPostOffice, drawCapsuleBox, drawEnvelopeIcon, drawStampIcon, drawWaxSeal, drawPostGlow, drawLetterPop
  };
  root.PorongV3Art = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
