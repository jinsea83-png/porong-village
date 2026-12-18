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

  /* ---------- 아이소메트릭(2:1) 공용 헬퍼 — 마을 타일 축(SE=+u, SW=+v)에 맞춘 입체 그리기 ---------- */
  /** 바닥 기준 (sx, gy) 에서 타일 중심을 원점으로 한 등각 투영 좌표계 */
  function isoRig(sx, gy) {
    const cy = gy - 4;
    const pt = (u, v, z) => [sx + (u - v) * 16, cy + (u + v) * 8 - (z || 0)];
    return { sx, gy, cy, pt };
  }
  /** 다각형 채우기 — 디오라마는 위→아래 그라데이션, 카툰은 플랫 + 잉크 외곽선 */
  function isoFill(g, P, pts, cTop, cBot, lw) {
    g.beginPath();
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.closePath();
    if (P.cart || !cBot) g.fillStyle = cTop;
    else {
      let y0 = Infinity, y1 = -Infinity;
      for (const p of pts) { if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
      if (y1 - y0 < 0.5) g.fillStyle = cTop;
      else { const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, cTop); gr.addColorStop(1, cBot); g.fillStyle = gr; }
    }
    g.fill();
    const w = lw === undefined ? P.lw : lw;
    if (w > 0) { g.strokeStyle = P.ink; g.lineWidth = w; g.lineJoin = 'round'; g.stroke(); }
  }
  /** 사각 기둥(등각 상자) — u0..u1 × v0..v1 × z0..z1 · 보이는 SW면(왼쪽)·SE면(오른쪽)·윗면 */
  function isoBox(g, P, pt, u0, u1, v0, v1, z0, z1, cSW, cSWb, cSE, cSEb, cTop, lw) {
    isoFill(g, P, [pt(u0, v1, z0), pt(u1, v1, z0), pt(u1, v1, z1), pt(u0, v1, z1)], cSW, cSWb, lw);
    isoFill(g, P, [pt(u1, v1, z0), pt(u1, v0, z0), pt(u1, v0, z1), pt(u1, v1, z1)], cSE, cSEb, lw);
    if (cTop) isoFill(g, P, [pt(u0, v0, z1), pt(u1, v0, z1), pt(u1, v1, z1), pt(u0, v1, z1)], cTop, null, lw);
  }
  /** 등각 바닥 마름모 — 잔디·돌바닥 위에 놓인 두께 있는 기단(집·온실 스프라이트와 같은 다이오라마 베이스) */
  function isoPlatform(g, P, pt, a, b, thick, cTop, cTop2, cSide, cSideDk) {
    isoFill(g, P, [pt(-a, b, 0), pt(a, b, 0), pt(a, b, -thick), pt(-a, b, -thick)], cSide, cSideDk);
    isoFill(g, P, [pt(a, b, 0), pt(a, -b, 0), pt(a, -b, -thick), pt(a, b, -thick)], cSideDk, cSideDk);
    isoFill(g, P, [pt(-a, -b, 0), pt(a, -b, 0), pt(a, b, 0), pt(-a, b, 0)], cTop, null);
    if (cTop2) isoFill(g, P, [pt(-a * 0.72, -b * 0.72, 0.2), pt(a * 0.72, -b * 0.72, 0.2), pt(a * 0.72, b * 0.72, 0.2), pt(-a * 0.72, b * 0.72, 0.2)], cTop2, null, 0);
  }
  /** 시설 이름표 — 지붕 위 작은 리본 (역할이 한눈에 보이도록) */
  function nameTag(g, x, y, text, cart, tone) {
    g.save();
    g.font = '900 12px system-ui, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const w = g.measureText(text).width + 18, h = 19;
    g.beginPath(); if (g.roundRect) g.roundRect(x - w / 2, y - h / 2, w, h, 9.5); else g.rect(x - w / 2, y - h / 2, w, h);
    g.fillStyle = tone || (cart ? '#fff6e2' : '#fffaf0');
    if (!cart) { g.shadowColor = 'rgba(46,32,18,.28)'; g.shadowBlur = 4; g.shadowOffsetY = 1.5; }
    g.fill(); g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0;
    g.strokeStyle = cart ? '#1d160f' : 'rgba(92,64,38,.85)'; g.lineWidth = cart ? 1.6 : 1.1; g.stroke();
    g.fillStyle = cart ? '#1d160f' : '#4a3320';
    g.fillText(text, x, y + 0.5);
    g.restore();
  }
  /** 작은 꽃 한 송이 */
  function floret(g, P, x, y, r, col) {
    g.fillStyle = col;
    for (let k = 0; k < 5; k++) { const a = k * TAU / 5 - Math.PI / 2; g.beginPath(); g.arc(x + Math.cos(a) * r * 0.85, y + Math.sin(a) * r * 0.85, r * 0.62, 0, TAU); g.fill(); }
    g.fillStyle = '#fff3b0'; g.beginPath(); g.arc(x, y, r * 0.5, 0, TAU); g.fill();
    if (P.cart) { g.strokeStyle = P.ink; g.lineWidth = 0.6; g.stroke(); }
  }

  /* =========================================================
     🍳 1. 포롱 마을 요리 · 찻집 — 등각 다이오라마 (약 112×112)
     ========================================================= */
  /** 월드 소품: 포롱 찻집 (바닥 기준 sx, gy) */
  function drawTeahouse(g, sx, gy, ts, cart, opts) {
    const P = palette(cart); P_CURRENT = P;
    const t = (ts || 0) / 1000;
    const o = opts || {};
    g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
    const R = isoRig(sx, gy), pt = R.pt;
    /* 접지 그림자 */
    g.save(); g.fillStyle = cart ? 'rgba(29,22,15,.22)' : 'rgba(40,30,20,.19)';
    g.beginPath(); g.ellipse(sx, gy + 8, 64, 18, 0, 0, TAU); g.fill(); g.restore();
    /* 기단: 잔디 + 흙 측면 (다른 집·온실 스프라이트와 같은 다이오라마 베이스) */
    const a = 1.54, th = 6.5;
    isoPlatform(g, P, pt, a, a, th, cart ? '#7fd25a' : '#8fbd66', cart ? '#74c653' : '#82b05c', cart ? '#b9824f' : '#a8774c', cart ? '#8f5c2e' : '#80562e');
    /* 잔디 디테일 — 작은 풀·꽃 */
    for (const [u, v, c] of [[-1.24, 1.05, '#f48fb1'], [0.2, 1.32, '#ffe28a'], [1.2, 0.82, '#c2a6f0'], [-1.02, -1.12, '#ffe28a'], [1.08, -1.06, '#f48fb1'], [-0.4, -1.3, '#ff9a85']]) {
      const [fx, fy] = pt(u, v, 0.4);
      g.fillStyle = cart ? '#5da542' : '#6aa14e'; g.beginPath(); g.ellipse(fx, fy, 3.6, 1.9, 0.4, 0, TAU); g.fill();
      floret(g, P, fx - 1.5, fy - 2.8, 2.1, c);
    }
    /* 나무 데크 */
    const d = 1.24, dZ = 1.9;
    isoPlatform(g, P, pt, d, d, 2.2, cart ? '#f0c88a' : '#dcb37c', null, cart ? '#b07a45' : '#9a6b40', cart ? '#8f5c2e' : '#7e5630');
    for (let i = -2; i <= 2; i++) {
      const u = i * 0.5;
      const p1 = pt(u, -d, dZ), p2 = pt(u, d, dZ);
      line(g, p1[0], p1[1], p2[0], p2[1], cart ? P.woodDark : 'rgba(110,72,38,.32)', cart ? 0.9 : 0.7);
    }
    /* 건물 몸체 */
    const zB = dZ, zT = zB + 40;
    const u0 = -1.0, u1 = 1.0, v0 = -0.8, v1 = 0.8;
    const creamT = cart ? '#fff6e2' : '#fcf3e0', creamB = cart ? '#f3e4c8' : '#e7d5b4';
    isoFill(g, P, [pt(u0, v1, zB), pt(u1, v1, zB), pt(u1, v1, zT), pt(u0, v1, zT)], creamT, creamB);
    isoFill(g, P, [pt(u1, v1, zB), pt(u1, v0, zB), pt(u1, v0, zT), pt(u1, v1, zT)], cart ? '#f7ead2' : '#eedec0', cart ? '#e8d5b2' : '#d6c19c');
    const wd = cart ? P.woodDark : '#8a5e38';
    /* SW면(왼쪽): 나무 기둥·들보·창문·화분 상자 */
    line(g, ...pt(u0, v1, zB), ...pt(u0, v1, zT), wd, cart ? 3.4 : 2.8, 'butt');
    line(g, ...pt(u1, v1, zB), ...pt(u1, v1, zT), wd, cart ? 3.4 : 2.8, 'butt');
    line(g, ...pt(u0, v1, zT - 5), ...pt(u1, v1, zT - 5), wd, cart ? 3.0 : 2.4, 'butt');
    line(g, ...pt(u0 + 0.06, v1, zB + 2.5), ...pt(u1 - 0.24, v1, zT - 6), wd, cart ? 2.2 : 1.7, 'butt');
    { const cx0 = u0 + 0.16, cx1 = u0 + 0.62, cz0 = zB + 12, cz1 = zB + 31;
      isoFill(g, P, [pt(cx0, v1, cz0), pt(cx1, v1, cz0), pt(cx1, v1, cz1), pt(cx0, v1, cz1)], cart ? '#bfe7f5' : '#b6d9e8', cart ? '#8fd0e8' : '#93c2d6', cart ? 1.5 : 1.1);
      line(g, ...pt((cx0 + cx1) / 2, v1, cz0), ...pt((cx0 + cx1) / 2, v1, cz1), wd, 1.8, 'butt');
      line(g, ...pt(cx0, v1, (cz0 + cz1) / 2), ...pt(cx1, v1, (cz0 + cz1) / 2), wd, 1.8, 'butt');
      const [bx, by] = pt((cx0 + cx1) / 2, v1, cz0 - 0.8);
      g.fillStyle = cart ? '#e08fae' : '#d98aa8'; g.beginPath(); if (g.roundRect) g.roundRect(bx - 11, by - 3, 22, 6, 2); else g.rect(bx - 11, by - 3, 22, 6); g.fill();
      if (cart) { g.strokeStyle = P.ink; g.lineWidth = 1.2; g.stroke(); }
      for (const [ddx, cc] of [[-7.5, '#f48fb1'], [-1.5, '#ffe28a'], [4.5, '#c2a6f0'], [8.5, '#f48fb1']]) floret(g, P, bx + ddx, by - 5, 2.4, cc);
    }
    /* SE면(오른쪽): 주방 창구 + 카운터 */
    { const w0 = v0 + 0.12, w1 = v1 - 0.12, wz0 = zB + 18, wz1 = zT - 6;
      isoFill(g, P, [pt(u1, w1, wz0), pt(u1, w0, wz0), pt(u1, w0, wz1), pt(u1, w1, wz1)], cart ? '#ffe6a8' : '#f6dca0', cart ? '#ffd88a' : '#e7c47e', cart ? 1.5 : 1.0);
      isoFill(g, P, [pt(u1, w1, wz0), pt(u1, w0, wz0), pt(u1, w0, wz0 + 4.5), pt(u1, w1, wz0 + 4.5)], wd, wd, 0);
      for (let i = 0; i < 3; i++) {
        const [cx2, cy2] = pt(u1, w0 + 0.16 + i * 0.26, wz1 - 3.2);
        g.fillStyle = i === 1 ? '#f48fb1' : P.cream; g.beginPath(); g.arc(cx2, cy2, 3.8, Math.PI * 0.1, Math.PI * 0.9); g.closePath(); g.fill();
        if (cart) { g.strokeStyle = P.ink; g.lineWidth = 0.9; g.stroke(); }
        line(g, cx2 - 3.8, cy2, cx2 - 3.8, cy2 - 5.5, P.ink, 0.7);
      }
      /* 카운터 상판·앞판 */
      isoBox(g, P, pt, u1, u1 + 0.38, v0 + 0.05, v1 - 0.05, zB, zB + 15, cart ? P.wood : '#b98552', cart ? P.wood : '#96683c', cart ? P.woodDark : '#9a6c40', cart ? P.woodDark : '#7d552f', cart ? P.woodLite : '#e3bd86', cart ? 1.4 : 1.0);
      for (let i = 0; i < 5; i++) {
        const vv = v0 + 0.2 + i * 0.26;
        line(g, ...pt(u1 + 0.38, vv, zB + 1.8), ...pt(u1 + 0.38, vv, zB + 13.2), cart ? P.woodDark : 'rgba(90,58,30,.4)', cart ? 0.9 : 0.7);
      }
      /* 카운터 위 다기·찻잔 */
      { const [px2, py2] = pt(u1 + 0.2, 0.02, zB + 15.6);
        g.fillStyle = cart ? '#ffb46b' : '#e3a36a'; g.beginPath(); g.ellipse(px2, py2 - 5, 7, 5.6, 0, 0, TAU); g.fill();
        if (cart) { g.strokeStyle = P.ink; g.lineWidth = 1.2; g.stroke(); }
        g.fillStyle = P.cream; g.beginPath(); g.ellipse(px2, py2 - 10, 3.8, 1.6, 0, 0, TAU); g.fill();
        line(g, px2 + 5.6, py2 - 6.5, px2 + 10, py2 - 9.5, P.ink, cart ? 1.9 : 1.4);
      }
      for (const [vv, cc] of [[-0.36, '#f48fb1'], [0.4, '#8fd25a']]) {
        const [cxx, cyy] = pt(u1 + 0.28, vv, zB + 17.8);
        g.fillStyle = P.cream; g.beginPath(); g.ellipse(cxx, cyy, 4.4, 2.7, 0, 0, TAU); g.fill();
        g.fillStyle = cc; g.beginPath(); g.ellipse(cxx, cyy - 0.7, 3.4, 1.6, 0, 0, TAU); g.fill();
        if (cart) { g.strokeStyle = P.ink; g.lineWidth = 0.8; g.stroke(); }
      }
    }
    /* 박공 삼각벽 (SW면 위) */
    const zR = zT + 24;
    isoFill(g, P, [pt(u0, v1, zT), pt(u1, v1, zT), pt(0, v1, zR - 1)], creamT, creamB);
    line(g, ...pt(-0.64, v1, zT + 3.5), ...pt(0, v1, zR - 4.5), wd, cart ? 2.2 : 1.8, 'butt');
    line(g, ...pt(0, v1, zR - 4.5), ...pt(0.64, v1, zT + 3.5), wd, cart ? 2.2 : 1.8, 'butt');
    /* 둥근 찻집 간판(동그란 창 + 찻잔) */
    { const [gx, gy2] = pt(0, v1, zT + 10);
      circle(g, gx, gy2, 9.6, cart ? '#fff6e2' : '#fff7e6', cart ? 1.6 : 1.1);
      g.fillStyle = cart ? '#8fd3c0' : '#86c2ae'; g.beginPath(); g.arc(gx, gy2 + 1.4, 5.6, Math.PI * 0.08, Math.PI * 0.92); g.closePath(); g.fill();
      if (cart) { g.strokeStyle = P.ink; g.lineWidth = 1.2; g.stroke(); }
      g.strokeStyle = P.ink; g.lineWidth = 1.2; g.beginPath(); g.arc(gx + 5.6, gy2 + 0.6, 2.8, -Math.PI * 0.45, Math.PI * 0.45); g.stroke();
      line(g, gx - 7.6, gy2 - 4.2, gx + 7.6, gy2 - 4.2, P.ink, 1.1);
    }
    /* 지붕 (민트빛 기와 지붕) — 용마루 축은 v축 */
    const uE = 1.36, vE = 1.12, zE = zT - 3;
    isoFill(g, P, [pt(0, -vE, zR), pt(0, vE, zR), pt(uE, vE, zE), pt(uE, -vE, zE)], cart ? '#86d6c2' : '#8fcbbb', cart ? '#6fc3ae' : '#619f8f');
    for (let k = 1; k <= 5; k++) {
      const f = k / 6, uu = uE * f, zz = zR + (zE - zR) * f;
      line(g, ...pt(uu, -vE + 0.02, zz), ...pt(uu, vE - 0.02, zz), cart ? 'rgba(29,22,15,.45)' : 'rgba(50,95,85,.35)', cart ? 1.2 : 0.9);
    }
    for (let i = -3; i <= 3; i++) {
      const vv = i * (vE / 4.2);
      line(g, ...pt(0.1, vv, zR - 1.5), ...pt(uE - 0.05, vv, zE + 1.5), cart ? 'rgba(29,22,15,.2)' : 'rgba(50,95,85,.16)', 0.8);
    }
    /* 용마루 덮개 + 박공 처마널 */
    line(g, ...pt(0, -vE - 0.05, zR), ...pt(0, vE + 0.05, zR), cart ? P.woodDark : '#d9c8a4', cart ? 3.4 : 3.0);
    line(g, ...pt(0, vE, zR), ...pt(uE, vE, zE), cart ? P.woodDark : '#e3d3b0', cart ? 2.8 : 2.4);
    /* 굴뚝 */
    isoBox(g, P, pt, -0.55, -0.28, -0.68, -0.42, zR - 10, zR + 13, cart ? '#cf9a74' : '#c6906a', cart ? '#cf9a74' : '#a97757', cart ? '#b9824f' : '#a47456', cart ? '#b9824f' : '#8e6449', cart ? '#a66b4e' : '#8d5c44', cart ? 1.4 : 1.0);
    /* 지붕 위 주전자 (포롱 찻집의 상징) */
    { const [tx, ty] = pt(0.26, 0.36, zR + 0.6);
      g.fillStyle = cart ? '#ffb46b' : '#e3a36a'; g.beginPath(); g.ellipse(tx, ty - 10, 14, 11.5, 0, 0, TAU); g.fill();
      if (cart) { g.strokeStyle = P.ink; g.lineWidth = 1.7; g.stroke(); } else { g.strokeStyle = 'rgba(96,54,26,.5)'; g.lineWidth = 1; g.stroke(); }
      g.fillStyle = 'rgba(255,255,255,.42)'; g.beginPath(); g.ellipse(tx - 4, ty - 14, 6.4, 3.0, -0.4, 0, TAU); g.fill();
      g.fillStyle = cart ? '#fff6e2' : '#fbf0d9'; g.beginPath(); g.ellipse(tx, ty - 21, 7.6, 3.0, 0, 0, TAU); g.fill(); if (cart) { g.strokeStyle = P.ink; g.lineWidth = 1.4; g.stroke(); }
      circle(g, tx, ty - 24.5, 2.6, P.gold, cart ? 1.2 : 0.8);
      /* 주둥이(오른쪽) */
      g.beginPath(); g.moveTo(tx + 11, ty - 11); g.quadraticCurveTo(tx + 23, ty - 12, tx + 24, ty - 20); g.quadraticCurveTo(tx + 18, ty - 16, tx + 12, ty - 15); g.closePath();
      g.fillStyle = cart ? '#ffb46b' : '#e3a36a'; g.fill(); if (cart) { g.strokeStyle = P.ink; g.lineWidth = 1.5; g.stroke(); }
      /* 손잡이(왼쪽) */
      g.beginPath(); g.arc(tx - 13, ty - 10, 7, Math.PI * 0.5, Math.PI * 1.5); g.strokeStyle = P.ink; g.lineWidth = cart ? 2.6 : 2.0; g.stroke();
      if (o.steam !== false) steam(g, P, tx + 25, ty - 21, ts || 0, 16);
    }
    /* 어닝(민트 + 크림 줄무늬 차양) — 등각으로 처마 밖으로 내민다 */
    { const au0 = u1 + 0.02, au1 = u1 + 0.56, az0 = zT - 2, az1 = zT - 16, av = v1 + 0.05;
      const cols = cart ? ['#7fd8c4', '#fff6e2'] : ['#8fd3c0', '#f7efdf'];
      for (let i = 0; i < 6; i++) {
        const va = -av + i * (2 * av / 6), vb = va + (2 * av / 6);
        isoFill(g, P, [pt(au0, va, az0), pt(au0, vb, az0), pt(au1, vb, az1), pt(au1, va, az1)], cols[i % 2], null, cart ? 1.1 : 0.8);
      }
      /* 앞 스캘럽(둥근 물결) */
      for (let i = 0; i < 6; i++) {
        const vm = -av + (i + 0.5) * (2 * av / 6);
        const [mx, my] = pt(au1, vm, az1);
        g.beginPath(); g.arc(mx, my, 6.2, 0, Math.PI); g.closePath();
        g.fillStyle = cols[(i + 1) % 2]; g.fill();
        g.strokeStyle = cart ? P.ink : 'rgba(52,86,74,.45)'; g.lineWidth = cart ? 1.3 : 0.8; g.stroke();
      }
      /* 어닝 끝 매다는 등불 */
      const [lx, ly] = pt(au1 - 0.05, av - 0.05, az1);
      const sw = Math.sin(t * 1.7) * 1.4;
      line(g, lx, ly, lx + sw, ly + 7, P.ink, 0.9);
      circle(g, lx + sw, ly + 10, 3.2, cart ? '#ffe28a' : '#ffe7a3', cart ? 1.1 : 0.8);
      g.save(); g.globalAlpha = 0.26 + 0.06 * Math.sin(t * 2.6); g.fillStyle = '#ffd870'; g.beginPath(); g.arc(lx + sw, ly + 10, 8.5, 0, TAU); g.fill(); g.restore();
    }
    /* 데크 소품: 야외 티테이블(오른쪽 앞) · A형 메뉴판(왼쪽 앞) · 화분 */
    { const [tx, ty] = pt(0.68, 0.98, dZ);
      g.fillStyle = 'rgba(40,30,20,.22)'; g.beginPath(); g.ellipse(tx, ty + 1, 13, 5.6, 0, 0, TAU); g.fill();
      line(g, tx, ty, tx, ty - 12, cart ? P.woodDark : '#8a5e38', 2.4);
      g.fillStyle = cart ? P.woodLite : '#e3bd86'; g.beginPath(); g.ellipse(tx, ty - 13, 13, 5.8, 0, 0, TAU); g.fill(); if (cart) { g.strokeStyle = P.ink; g.lineWidth = 1.3; g.stroke(); }
      g.fillStyle = cart ? '#fff6e2' : '#fbf1dd'; g.beginPath(); g.ellipse(tx - 4.5, ty - 16.5, 3.6, 2.6, 0, 0, TAU); g.fill(); if (cart) { g.strokeStyle = P.ink; g.lineWidth = 0.9; g.stroke(); }
      g.fillStyle = '#8fd3c0'; g.beginPath(); g.ellipse(tx - 4.5, ty - 17.8, 2.7, 1.4, 0, 0, TAU); g.fill();
      circle(g, tx + 4.5, ty - 16, 2.7, '#f48fb1', cart ? 0.9 : 0.6);
      for (const [du, dv] of [[0.34, 1.2], [1.02, 0.62]]) {
        const [cx2, cy2] = pt(du, dv, dZ);
        g.fillStyle = cart ? P.wood : '#b98552'; g.beginPath(); g.ellipse(cx2, cy2 - 3.4, 5.8, 2.9, 0, 0, TAU); g.fill();
        if (cart) { g.strokeStyle = P.ink; g.lineWidth = 1.1; g.stroke(); }
        line(g, cx2 - 3.4, cy2 - 2.2, cx2 - 3.4, cy2 + 2.2, P.woodDark, 1.5); line(g, cx2 + 3.4, cy2 - 2.2, cx2 + 3.4, cy2 + 2.2, P.woodDark, 1.5);
      }
    }
    { const [bx, by] = pt(-0.56, 1.12, dZ);
      /* A형 메뉴판 */
      isoFill(g, P, [pt(-0.78, 1.14, dZ + 15), pt(-0.42, 1.14, dZ + 15), pt(-0.42, 1.14, dZ + 1.5), pt(-0.78, 1.14, dZ + 1.5)], cart ? '#fff6e2' : '#fbf2e0', cart ? '#f3e6cc' : '#ead9b9', cart ? 1.3 : 0.9);
      line(g, ...pt(-0.74, 1.14, dZ), ...pt(-0.74, 1.14, dZ + 15), P.woodDark, 2.2);
      line(g, ...pt(-0.46, 1.14, dZ), ...pt(-0.46, 1.14, dZ + 15), P.woodDark, 2.2);
      const [mx2, my2] = pt(-0.6, 1.14, dZ + 9.2);
      g.fillStyle = '#8fd3c0'; g.beginPath(); g.arc(mx2, my2 + 1.4, 3.8, Math.PI * 0.08, Math.PI * 0.92); g.closePath(); g.fill();
      line(g, mx2 - 3.6, my2 - 2.8, mx2 + 3.6, my2 - 2.8, P.ink, 0.8);
      line(g, mx2 - 4, my2 + 4.4, mx2 + 4, my2 + 4.4, 'rgba(80,58,36,.6)', 1.1);
      line(g, mx2 - 2.6, my2 + 6.4, mx2 + 2.6, my2 + 6.4, 'rgba(80,58,36,.45)', 1.0);
    }
    for (const [pu, pv, cc] of [[1.22, 0.52, '#f48fb1'], [1.08, -0.86, '#ffe28a']]) {
      const [px2, py2] = pt(pu, pv, dZ);
      isoFill(g, P, [[px2 - 5.6, py2 - 8], [px2 + 5.6, py2 - 8], [px2 + 4.6, py2], [px2 - 4.6, py2]], cart ? '#d47b52' : '#c27a55', cart ? '#d47b52' : '#a56646', cart ? 1.2 : 0.8);
      g.fillStyle = cart ? '#7fd25a' : '#86b85c'; g.beginPath(); g.ellipse(px2 - 2.8, py2 - 11.5, 3.8, 2.4, -0.5, 0, TAU); g.fill(); g.beginPath(); g.ellipse(px2 + 2.8, py2 - 11.5, 3.8, 2.4, 0.5, 0, TAU); g.fill();
      floret(g, P, px2, py2 - 15, 2.9, cc);
    }
    /* 반짝임 */
    const tw = 0.25 + 0.55 * Math.abs(Math.sin(t * 1.6 + sx * 0.1));
    g.globalAlpha = tw;
    { const sp = pt(0, -0.2, zR + 18); star(g, P, sp[0], sp[1], 3.2, P.goldLite, cart ? 1.1 : 0.7); }
    g.globalAlpha = 1;
    g.restore();
    nameTag(g, sx, gy - 102, '🍵 찻집', cart);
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
  const FLEA_STRIPES_DIO = [
    ['#e88a70', '#fbf3e2'], ['#8fcbbd', '#fbf3e2'], ['#e2c070', '#fbf3e2']
  ];
  /** 이웃 가판대 부스 (바닥 기준 sx, gy) — 등각 줄무늬 천막 부스 · opts: { variant:0..2, state:'open'|'closed' } */
  function drawFleaBooth(g, sx, gy, ts, cart, opts) {
    const P = palette(cart); P_CURRENT = P;
    const t = (ts || 0) / 1000;
    const o = opts || {};
    const variant = (o.variant || 0) % 3;
    const cols = (cart ? FLEA_STRIPES : FLEA_STRIPES_DIO)[variant];
    const open = o.state !== 'closed';
    g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
    const R = isoRig(sx, gy), pt = R.pt;
    g.save(); g.fillStyle = cart ? 'rgba(29,22,15,.22)' : 'rgba(40,30,20,.19)';
    g.beginPath(); g.ellipse(sx, gy + 6, 42, 12, 0, 0, TAU); g.fill(); g.restore();
    /* 잔디 기단 (가판대·집과 같은 다이오라마 베이스) */
    const a = 1.04, th = 5.5;
    isoPlatform(g, P, pt, a, a, th, cart ? '#7fd25a' : '#8fbd66', cart ? '#74c653' : '#82b05c', cart ? '#b9824f' : '#a8774c', cart ? '#8f5c2e' : '#80562e');
    for (const [u, v, c] of [[-0.85, 0.8, '#ffe28a'], [0.75, 0.86, '#f48fb1'], [0.5, -0.8, '#c2a6f0']]) {
      const [fx, fy] = pt(u, v, 0.3); g.fillStyle = cart ? '#5da542' : '#6aa14e'; g.beginPath(); g.ellipse(fx, fy, 2.6, 1.4, 0.3, 0, TAU); g.fill();
      floret(g, P, fx, fy - 2, 1.7, c);
    }
    const wd = cart ? P.woodDark : '#8a5e38';
    const uB = -0.52, uF = 0.56, vS = 0.46;
    const zBack = 44, zFront = 30;
    /* 뒷기둥 2개(높다) */
    for (const v of [-vS, vS]) {
      const p0 = pt(uB, v, 0), p1 = pt(uB, v, zBack);
      line(g, p0[0], p0[1], p1[0], p1[1], wd, cart ? 3.0 : 2.4, 'butt');
    }
    /* 뒷판 + 진열 선반 (상품이 보이게) */
    isoFill(g, P, [pt(uB, vS, 2), pt(uB, -vS, 2), pt(uB, -vS, zBack - 6), pt(uB, vS, zBack - 6)], cart ? P.woodDark : '#a5794e', cart ? P.woodDark : '#8a6440');
    for (const zz of [14, 25]) {
      line(g, ...pt(uB + 0.02, -vS + 0.05, zz), ...pt(uB + 0.02, vS - 0.05, zz), cart ? P.woodLite : '#d6ae78', cart ? 1.3 : 1.0);
      for (let i = 0; i < 4; i++) {
        const [jx, jy] = pt(uB + 0.04, -vS + 0.13 + i * 0.2, zz + 4.2);
        circle(g, jx, jy, 3.0, ['#ff8a70', '#8fd25a', '#ffd36b', '#b07cd8'][(i + variant) % 4], cart ? 1.0 : 0.6);
      }
    }
    /* 앞기둥 2개(낮다) */
    for (const v of [-vS, vS]) {
      const p0 = pt(uF, v, 0), p1 = pt(uF, v, zFront);
      line(g, p0[0], p0[1], p1[0], p1[1], wd, cart ? 3.0 : 2.4, 'butt');
    }
    /* 카운터 상자 (앞판·옆판·상판) */
    isoBox(g, P, pt, 0.06, uF, -vS + 0.02, vS - 0.02, 0, 15, cart ? P.wood : '#b98552', cart ? P.wood : '#996a3e', cart ? P.woodDark : '#96683c', cart ? P.woodDark : '#7d552f', cart ? P.woodLite : '#e3bd86', cart ? 1.4 : 1.0);
    for (let i = 0; i < 4; i++) {
      const vv = -vS + 0.16 + i * 0.2;
      line(g, ...pt(uF, vv, 1.5), ...pt(uF, vv, 13.5), cart ? P.woodDark : 'rgba(90,58,30,.4)', cart ? 0.9 : 0.7);
    }
    /* 천막 지붕 (줄무늬) — 용마루(uB)에서 앞 처마(uF+0.22)로 기울어 내려온다 */
    const cu0 = uB - 0.06, cu1 = uF + 0.22, cz0 = zBack + 2, cz1 = zFront - 1, cv = vS + 0.14;
    const bands = 6;
    for (let i = 0; i < bands; i++) {
      const va = -cv + i * (2 * cv / bands), vb = va + (2 * cv / bands);
      isoFill(g, P, [pt(cu0, va, cz0), pt(cu0, vb, cz0), pt(cu1, vb, cz1), pt(cu1, va, cz1)], cols[i % 2], null, cart ? 1.2 : 0.85);
    }
    for (let i = 0; i < bands; i++) {
      const vm = -cv + (i + 0.5) * (2 * cv / bands);
      const [mx, my] = pt(cu1, vm, cz1);
      g.beginPath(); g.arc(mx, my, 4.6, 0, Math.PI); g.closePath();
      g.fillStyle = cols[(i + 1) % 2]; g.fill();
      g.strokeStyle = cart ? P.ink : 'rgba(70,52,32,.45)'; g.lineWidth = cart ? 1.2 : 0.8; g.stroke();
    }
    /* 처마 앞 고리 장식 줄 */
    line(g, ...pt(cu1, -cv, cz1), ...pt(cu1, cv, cz1), cart ? P.ink : 'rgba(70,52,32,.5)', cart ? 1.4 : 0.9);
    /* 상품 진열 (바리에이션) */
    if (open) {
      if (variant === 0) {
        const [fx, fy] = pt(0.3, 0.0, 15.6);
        g.fillStyle = cart ? '#e0a85c' : '#c99a5c'; g.beginPath(); g.ellipse(fx, fy + 1, 12, 4.6, 0, 0, TAU); g.fill(); if (cart) { g.strokeStyle = P.ink; g.lineWidth = 1.1; g.stroke(); }
        circle(g, fx - 6, fy - 4, 4.2, '#ff6f7d', cart ? 1.0 : 0.6); circle(g, fx, fy - 6, 4.2, '#ffd84a', cart ? 1.0 : 0.6); circle(g, fx + 6, fy - 4, 4.2, '#8fd25a', cart ? 1.0 : 0.6);
        ellipse(g, fx + 6, fy - 9, 2.6, 1.2, P.leafDark, cart ? 0.9 : 0.5, -0.5);
        const [bx, by] = pt(0.34, -0.26, 15.6);
        isoFill(g, P, [[bx - 4, by - 2], [bx + 4, by - 2], [bx + 3.4, by - 13], [bx - 3.4, by - 13]], cart ? '#7fb8e8' : '#8fb0cf', cart ? '#7fb8e8' : '#7c9dbb', cart ? 1.2 : 0.8);
        g.fillStyle = P.woodDark; g.fillRect(bx - 1.4, by - 15.5, 2.8, 3);
      } else if (variant === 1) {
        const [fx, fy] = pt(0.3, 0.02, 15.6);
        g.fillStyle = cart ? '#cfe0ea' : '#b7c9d4'; g.beginPath(); g.ellipse(fx, fy, 12, 4.4, 0, 0, TAU); g.fill(); if (cart) { g.strokeStyle = P.ink; g.lineWidth = 1.1; g.stroke(); }
        ellipse(g, fx - 4, fy - 3, 6.5, 2.8, cart ? '#5fb7e8' : '#78b3d4', cart ? 1.1 : 0.7, -0.25);
        ellipse(g, fx + 4, fy - 4, 5.5, 2.4, cart ? '#ffd36b' : '#e8c070', cart ? 1.1 : 0.7, 0.2);
        const [bx, by] = pt(0.34, -0.28, 15.6);
        isoFill(g, P, [[bx - 5, by - 1], [bx + 5, by - 1], [bx + 4, by - 11], [bx - 4, by - 11]], cart ? '#d39a5c' : '#b98552', cart ? '#8f5c2e' : '#96683c', cart ? 1.2 : 0.8);
        line(g, bx - 4, by - 6, bx + 4, by - 6, cart ? P.goldLite : '#e3c98a', 1.1);
      } else {
        const [fx, fy] = pt(0.3, 0.04, 15.6);
        circle(g, fx - 5, fy - 5, 6.0, P.purple, cart ? 1.1 : 0.7);
        star(g, P, fx - 5, fy - 5, 3.1, P.goldLite, cart ? 0.9 : 0.5);
        const [bx, by] = pt(0.34, -0.26, 15.6);
        isoFill(g, P, [[bx - 3.6, by - 1], [bx + 3.6, by - 1], [bx + 3.2, by - 11], [bx - 3.2, by - 11]], cart ? '#f48fb1' : '#e08fae', cart ? '#f48fb1' : '#cf7c9a', cart ? 1.2 : 0.8);
        circle(g, bx, by - 12.6, 2.2, P.gold, cart ? 0.9 : 0.4);
      }
      /* 가격표 (처마에서 살랑) */
      const [tx0, ty0] = pt(cu1 - 0.02, cv - 0.1, cz1);
      const sw = Math.sin(t * 1.8 + sx * 0.13) * 1.6;
      line(g, tx0, ty0, tx0 + sw, ty0 + 6, P.ink, 0.9);
      g.save(); g.translate(tx0 + sw, ty0 + 6); g.rotate(sw * 0.06);
      rr(g, -5.5, 0, 11, 8, 2); paint(g, P, P.cream, cart ? 1.1 : 0.8);
      circle(g, 0, 4, 1.7, cols[0], 0);
      g.restore();
      const tw = 0.35 + 0.5 * Math.abs(Math.sin(t * 2.4 + sx));
      g.globalAlpha = tw; star(g, P, pt(cu0, -cv * 0.6, cz0 + 6)[0], pt(cu0, -cv * 0.6, cz0 + 6)[1], 2.8, P.goldLite, cart ? 0.9 : 0.5); g.globalAlpha = 1;
    } else {
      /* 닫힘: 회색 천 덮개 */
      g.save(); g.globalAlpha = 0.72;
      isoFill(g, P, [pt(0.08, vS, 16), pt(uF, vS, 16), pt(uF, vS, 2), pt(0.08, vS, 2)], cart ? '#b9b1a4' : '#aaa398', cart ? '#b9b1a4' : '#958f85', cart ? 1.2 : 0.8);
      isoFill(g, P, [pt(uF, vS, 16), pt(uF, -vS, 16), pt(uF, -vS, 2), pt(uF, vS, 2)], cart ? '#a9a196' : '#9c968c', cart ? '#a9a196' : '#8a847b', cart ? 1.2 : 0.8);
      g.restore();
    }
    g.restore();
  }

  /** 플리마켓 현수막 간판 (기둥 기준 sx, gy) · 열림이면 색깔 현수막 + 깃발 뭉치 + 반짝임 */
  function drawFleaSign(g, sx, gy, ts, cart, open) {
    const P = palette(cart); P_CURRENT = P;
    const t = (ts || 0) / 1000;
    g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
    const R = isoRig(sx, gy), pt = R.pt;
    g.save(); g.fillStyle = cart ? 'rgba(29,22,15,.2)' : 'rgba(40,30,20,.17)';
    g.beginPath(); g.ellipse(sx, gy + 5, 44, 11, 0, 0, TAU); g.fill(); g.restore();
    /* 잔디 기단 */
    const a = 1.12, th = 5;
    isoPlatform(g, P, pt, a, a * 0.82, th, cart ? '#7fd25a' : '#8fbd66', cart ? '#74c653' : '#82b05c', cart ? '#b9824f' : '#a8774c', cart ? '#8f5c2e' : '#80562e');
    const wd = cart ? P.woodDark : '#8a5e38';
    const cols = cart ? ['#ff8a70', '#ffd36b', '#7fd25a', '#5fb7e8', '#b07cd8', '#f48fb1'] : ['#e88a70', '#e2c070', '#8fbf66', '#7cb2d2', '#a78bc9', '#e48fae'];
    /* 두 기둥 — u축을 따라 (등각 간판면) */
    const pU = 0.86, pH = 44;
    for (const u of [-pU, pU]) {
      const p0 = pt(u, 0, 0), p1 = pt(u, 0, pH);
      line(g, p0[0], p0[1], p1[0], p1[1], wd, cart ? 4.2 : 3.4, 'round');
      const [cx, cy] = pt(u, 0, 0);
      g.fillStyle = cart ? P.stone : '#bdb5a6'; g.beginPath(); g.ellipse(cx, cy + 1, 6, 3, 0, 0, TAU); g.fill(); if (cart) { g.strokeStyle = P.ink; g.lineWidth = 1.1; g.stroke(); }
      circle(g, p1[0], p1[1] - 2, 2.8, P.gold, cart ? 1.1 : 0.6);
    }
    /* 현수막 판 (기둥 사이, v=0 평면 · SW를 향한다) */
    const b0 = -0.68, b1 = 0.68, bz1 = 40, bz0 = 21;
    isoFill(g, P, [pt(b0, 0.03, bz1), pt(b1, 0.03, bz1), pt(b1, 0.03, bz0), pt(b0, 0.03, bz0)], open ? (cart ? '#fff6e2' : '#fbf2e0') : (cart ? '#d9d2c4' : '#c9c2b4'), open ? (cart ? '#fff6e2' : '#f1e4cc') : (cart ? '#d9d2c4' : '#c9c2b4'), cart ? 1.7 : 1.1);
    /* 현수막 테두리 (산호빛 띠) */
    if (open) {
      line(g, ...pt(b0 + 0.04, 0.03, bz1 - 3), ...pt(b1 - 0.04, 0.03, bz1 - 3), cols[0], cart ? 2.6 : 2.1);
      line(g, ...pt(b0 + 0.04, 0.03, bz0 + 3), ...pt(b1 - 0.04, 0.03, bz0 + 3), cols[0], cart ? 2.6 : 2.1);
      /* 바구니 아이콘 + 작은 별 3개 */
      const [ix, iy] = pt(-0.32, 0.03, 30.5);
      g.fillStyle = '#e88a70'; g.beginPath(); g.arc(ix, iy, 7.4, 0, TAU); g.fill(); if (cart) { g.strokeStyle = P.ink; g.lineWidth = 1.3; g.stroke(); }
      g.strokeStyle = cart ? P.ink : 'rgba(90,52,30,.7)'; g.lineWidth = 1.2; g.beginPath(); g.arc(ix, iy - 1.6, 4.6, Math.PI, 0); g.stroke();
      circle(g, ix, iy, 2.4, P.goldLite, 0);
      for (let i = 0; i < 3; i++) {
        const [sx2, sy2] = pt(0.02 + i * 0.2, 0.03, 30.5 + (i === 1 ? 1.6 : 0));
        star(g, P, sx2, sy2, 3.4, i === 1 ? '#f0a43c' : P.goldLite, cart ? 1.1 : 0.6);
      }
      const tw = 0.35 + 0.55 * Math.abs(Math.sin(t * 2.2 + sx));
      g.globalAlpha = tw; const [tx2, ty2] = pt(0.52, 0.03, 35); star(g, P, tx2, ty2, 3.2, P.goldLite, cart ? 1.0 : 0.6); g.globalAlpha = 1;
    } else {
      for (let i = 0; i < 2; i++) line(g, ...pt(-0.42, 0.03, 33 - i * 6), ...pt(0.42, 0.03, 33 - i * 6), 'rgba(90,80,70,.45)', 2.0);
    }
    /* 윗줄 깃발 (기둥 사이 처마 위로 살랑) */
    const fz = pH - 2;
    line(g, ...pt(-pU + 0.06, 0, fz), ...pt(pU - 0.06, 0, fz), cart ? P.ink : 'rgba(70,52,32,.65)', cart ? 1.4 : 1.0);
    const n = 7;
    for (let i = 0; i < n; i++) {
      const k = (i + 0.5) / n, u = -pU + 0.14 + k * (2 * pU - 0.3);
      const [fx, fy] = pt(u, 0, fz - 0.5);
      const sw = Math.sin(t * 2.2 + i * 0.7) * 1.8;
      const col = open ? cols[i % cols.length] : (cart ? '#c9c1b2' : '#b9b2a5');
      poly(g, [[fx - 4.4, fy], [fx + 4.4, fy], [fx + sw, fy + 9.5]], col, cart ? 1.1 : 0.7);
    }
    /* 기둥 옆 상자·바구니 */
    { const [cx, cy] = pt(-0.98, 0.42, 0);
      isoBox(g, P, pt, -1.26, -0.98, 0.2, 0.48, 0, 9, cart ? P.wood : '#b98552', cart ? P.wood : '#996a3e', cart ? P.woodDark : '#96683c', cart ? P.woodDark : '#7d552f', cart ? P.woodLite : '#e3bd86', cart ? 1.3 : 0.9);
      circle(g, cx - 3, cy - 12, 3.8, '#ff6f7d', cart ? 1.0 : 0.5); circle(g, cx + 3, cy - 12.6, 3.8, '#ffd84a', cart ? 1.0 : 0.5);
      const [bx, by] = pt(0.98, 0.4, 0);
      isoFill(g, P, [[bx - 6, by - 9], [bx + 6, by - 9], [bx + 4.6, by], [bx - 4.6, by]], cart ? '#e0a85c' : '#c99a5c', cart ? '#e0a85c' : '#a87e48', cart ? 1.2 : 0.8);
      g.strokeStyle = cart ? P.ink : 'rgba(80,54,30,.65)'; g.lineWidth = 1.3; g.beginPath(); g.arc(bx, by - 9, 5.4, Math.PI, 0); g.stroke();
    }
    g.restore();
    nameTag(g, sx, gy - 62, open ? '🛍️ 플리마켓' : '🛍️ 플리마켓', cart);
  }

  /** 과일 나무상자 / 생선 바구니 (바닥 sx, gy) — 등각 상자 */
  function drawFleaCrate(g, sx, gy, ts, cart, variant) {
    const P = palette(cart); P_CURRENT = P;
    g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
    const R = isoRig(sx, gy), pt = R.pt;
    g.save(); g.fillStyle = cart ? 'rgba(29,22,15,.2)' : 'rgba(40,30,20,.17)';
    g.beginPath(); g.ellipse(sx, gy + 2, 16, 5, 0, 0, TAU); g.fill(); g.restore();
    isoBox(g, P, pt, -0.32, 0.3, -0.3, 0.3, 0, 10, cart ? P.wood : '#b98552', cart ? P.wood : '#996a3e', cart ? P.woodDark : '#96683c', cart ? P.woodDark : '#7d552f', cart ? P.woodLite : '#e3bd86', cart ? 1.3 : 0.9);
    line(g, ...pt(-0.31, 0.3, 5.2), ...pt(0.3, 0.3, 5.2), cart ? P.woodDark : 'rgba(90,58,30,.5)', cart ? 1.0 : 0.7);
    if ((variant || 0) % 2 === 0) {
      const [fx, fy] = pt(0, 0, 10.4);
      circle(g, fx - 6, fy - 2, 4.2, '#ff6f7d', cart ? 1.0 : 0.6); circle(g, fx, fy - 4, 4.2, '#ffd84a', cart ? 1.0 : 0.6); circle(g, fx + 6, fy - 2, 4.2, '#8fd25a', cart ? 1.0 : 0.6);
      ellipse(g, fx + 6, fy - 7, 2.8, 1.3, P.leafDark, cart ? 0.9 : 0.5, -0.5);
    } else {
      const [fx, fy] = pt(0, 0, 10.2);
      g.fillStyle = cart ? '#cfe0ea' : '#b7c9d4'; g.beginPath(); g.ellipse(fx, fy, 11, 4.2, 0, 0, TAU); g.fill(); if (cart) { g.strokeStyle = P.ink; g.lineWidth = 1.1; g.stroke(); }
      ellipse(g, fx - 4, fy - 2.6, 5.5, 2.4, cart ? '#5fb7e8' : '#78b3d4', cart ? 1.0 : 0.6, -0.3);
      ellipse(g, fx + 3, fy - 3.4, 5, 2.2, cart ? '#ffd36b' : '#e8c070', cart ? 1.0 : 0.6, 0.2);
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
  /** 포롱 우체국 (바닥 sx, gy) — 등각 다이오라마 건물 (약 100×110) · opts: { unread: 0 } */
  function drawPostOffice(g, sx, gy, ts, cart, opts) {
    const P = palette(cart); P_CURRENT = P;
    const t = (ts || 0) / 1000;
    const o = opts || {};
    g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
    const R = isoRig(sx, gy), pt = R.pt;
    g.save(); g.fillStyle = cart ? 'rgba(29,22,15,.22)' : 'rgba(40,30,20,.19)';
    g.beginPath(); g.ellipse(sx, gy + 7, 52, 15, 0, 0, TAU); g.fill(); g.restore();
    /* 잔디 기단 + 돌 바닥 */
    const a = 1.32, th = 6;
    isoPlatform(g, P, pt, a, a, th, cart ? '#7fd25a' : '#8fbd66', cart ? '#74c653' : '#82b05c', cart ? '#b9824f' : '#a8774c', cart ? '#8f5c2e' : '#80562e');
    isoFill(g, P, [pt(-0.98, -0.98, 0.3), pt(0.98, -0.98, 0.3), pt(0.98, 0.98, 0.3), pt(-0.98, 0.98, 0.3)], cart ? '#f3ecdc' : '#e9e1d2', null, cart ? 1.2 : 0.8);
    for (let i = 0; i < 6; i++) {
      const [fx, fy] = pt(-0.82 + i * 0.32, (i % 2 ? 1.08 : -1.06), 0.5);
      g.fillStyle = cart ? '#5da542' : '#6aa14e'; g.beginPath(); g.ellipse(fx, fy, 2.8, 1.5, 0.3, 0, TAU); g.fill();
      floret(g, P, fx, fy - 2, 1.8, i % 2 ? '#ffe28a' : '#f48fb1');
    }
    /* 건물 몸체 */
    const zB = 0.6, zT = zB + 32;
    const u0 = -0.74, u1 = 0.74, v0 = -0.6, v1 = 0.6;
    const creamT = cart ? '#fff6e2' : '#fdf4e3', creamB = cart ? '#f3e4c8' : '#e8d7b8';
    isoFill(g, P, [pt(u0, v1, zB), pt(u1, v1, zB), pt(u1, v1, zT), pt(u0, v1, zT)], creamT, creamB);
    isoFill(g, P, [pt(u1, v1, zB), pt(u1, v0, zB), pt(u1, v0, zT), pt(u1, v1, zT)], cart ? '#f6e9d0' : '#eddec0', cart ? '#ead7b3' : '#d7c29d');
    const wd = cart ? P.woodDark : '#8a5e38';
    /* SW면(왼쪽): 창문 + 우표 포스터 + 하단 화단 */
    { const cx0 = u0 + 0.14, cx1 = u0 + 0.52, cz0 = zB + 11, cz1 = zB + 24;
      isoFill(g, P, [pt(cx0, v1, cz0), pt(cx1, v1, cz0), pt(cx1, v1, cz1), pt(cx0, v1, cz1)], cart ? '#bfe7f5' : '#bad9e7', cart ? '#8fd0e8' : '#97c4d8', cart ? 1.5 : 1.0);
      line(g, ...pt((cx0 + cx1) / 2, v1, cz0), ...pt((cx0 + cx1) / 2, v1, cz1), cart ? P.ink : '#7b5a3c', 1.5, 'butt');
      line(g, ...pt(cx0, v1, (cz0 + cz1) / 2), ...pt(cx1, v1, (cz0 + cz1) / 2), cart ? P.ink : '#7b5a3c', 1.5, 'butt');
      /* 우표 포스터 */
      isoFill(g, P, [pt(u0 + 0.58, v1, zB + 12), pt(u1 - 0.08, v1, zB + 12), pt(u1 - 0.08, v1, zB + 24), pt(u0 + 0.58, v1, zB + 24)], cart ? '#fff6e2' : '#fbf2e0', null, cart ? 1.3 : 0.8);
      const [px2, py2] = pt(0.25, v1, zB + 18);
      g.fillStyle = '#ffd9e4'; g.fillRect(px2 - 5, py2 - 4, 10, 8); if (cart) { g.strokeStyle = P.ink; g.lineWidth = 0.9; g.strokeRect(px2 - 5, py2 - 4, 10, 8); }
      floret(g, P, px2, py2, 2.0, cart ? P.pink : '#e48fae');
      line(g, px2 - 8, py2 + 6, px2 + 8, py2 + 6, 'rgba(90,60,35,.5)', 1.0);
    }
    /* SE면(오른쪽): 우편 창구(하늘빛 창) + 나무 문 + 편지 투입구 */
    { const w1 = v1 - 0.08, w0 = v1 - 0.46, wz0 = zB + 13, wz1 = zB + 25;
      isoFill(g, P, [pt(u1, w1, wz0), pt(u1, w0, wz0), pt(u1, w0, wz1), pt(u1, w1, wz1)], cart ? '#bfe7f5' : '#b9d7e4', cart ? '#8fd0e8' : '#94c1d4', cart ? 1.5 : 1.0);
      isoFill(g, P, [pt(u1, w1, wz0 - 2.5), pt(u1, w0, wz0 - 2.5), pt(u1, w0, wz0), pt(u1, w1, wz0)], wd, wd, 0);
      /* 빼꼼 봉투 */
      const [ex, ey] = pt(u1, (w0 + w1) / 2, wz1 - 2.4);
      g.fillStyle = P.cream; g.beginPath(); g.moveTo(ex - 5, ey); g.lineTo(ex, ey + 3.6); g.lineTo(ex + 5, ey); g.lineTo(ex + 5, ey - 4.4); g.lineTo(ex - 5, ey - 4.4); g.closePath(); g.fill();
      if (cart) { g.strokeStyle = P.ink; g.lineWidth = 0.9; g.stroke(); }
      /* 나무 문 */
      const d0 = v0 + 0.08, d1 = v1 - 0.56;
      isoFill(g, P, [pt(u1, d1, zB), pt(u1, d0, zB), pt(u1, d0, zB + 24), pt(u1, d1, zB + 24)], cart ? P.wood : '#c08a55', cart ? P.wood : '#a06e40', cart ? 1.5 : 1.0);
      line(g, ...pt(u1, (d0 + d1) / 2, zB + 0.5), ...pt(u1, (d0 + d1) / 2, zB + 23.5), cart ? P.woodDark : 'rgba(90,58,30,.6)', 1.4, 'butt');
      /* 동그란 우편 슬롯 + 손잡이 */
      const [sx2, sy2] = pt(u1, (d0 + d1) / 2, zB + 16);
      g.fillStyle = '#3a2a1e'; g.beginPath(); g.ellipse(sx2, sy2, 4.4, 2.6, 0.45, 0, TAU); g.fill();
      g.fillStyle = P.goldLite; g.beginPath(); g.arc(sx2 + 5.5, sy2 + 4, 1.6, 0, TAU); g.fill();
      /* 돌 계단 */
      isoFill(g, P, [pt(u1 + 0.02, d1 + 0.04, zB), pt(u1 + 0.28, d1 + 0.04, zB), pt(u1 + 0.28, d0 - 0.02, zB), pt(u1 + 0.02, d0 - 0.02, zB)], cart ? '#e7e0d0' : '#dcd4c2', null, cart ? 1.2 : 0.8);
    }
    /* 따뜻한 지붕 (테라코타) — 용마루 v축 */
    const zR = zT + 19;
    /* SW 박공 삼각벽 */
    isoFill(g, P, [pt(u0, v1, zT), pt(u1, v1, zT), pt(0, v1, zR - 1)], creamT, creamB);
    /* 지붕 평면 (SE 쪽 경사면) */
    const uE = 1.04, vE = 0.88, zE = zT - 3;
    isoFill(g, P, [pt(0, -vE, zR), pt(0, vE, zR), pt(uE, vE, zE), pt(uE, -vE, zE)], cart ? '#e07a64' : '#d9735e', cart ? '#c95f4c' : '#b3523f');
    for (let k = 1; k <= 5; k++) {
      const f = k / 6, uu = uE * f, zz = zR + (zE - zR) * f;
      line(g, ...pt(uu, -vE + 0.02, zz), ...pt(uu, vE - 0.02, zz), cart ? 'rgba(29,22,15,.4)' : 'rgba(110,44,32,.35)', cart ? 1.2 : 0.85);
    }
    /* 기와 세로 줄 */
    for (let i = -3; i <= 3; i++) {
      const vv = i * (vE / 3.6);
      line(g, ...pt(0.08, vv, zR - 1.5), ...pt(uE - 0.04, vv, zE + 1.5), cart ? 'rgba(29,22,15,.22)' : 'rgba(110,44,32,.18)', 0.8);
    }
    /* 용마루 덮개 + 처마널 */
    line(g, ...pt(0, -vE - 0.04, zR), ...pt(0, vE + 0.04, zR), cart ? '#fff6e2' : '#f3e6cc', cart ? 3 : 2.6);
    line(g, ...pt(0, vE, zR), ...pt(uE, vE, zE), cart ? P.ink : '#f0e2c8', cart ? 2.2 : 2.2);
    /* 박공 위 봉투 간판(둥근 판) — 살랑 */
    { const [gx, gy2] = pt(0, v1, zT + 8);
      circle(g, gx, gy2, 8.6, cart ? '#fff6e2' : '#fff7e6', cart ? 1.6 : 1.1);
      g.save(); g.translate(gx, gy2); g.rotate(Math.sin(t * 1.4) * 0.08);
      rr(g, -5.6, -3.8, 11.2, 7.6, 1.4); paint(g, P, P.skyLite, cart ? 1.2 : 0.8);
      g.beginPath(); g.moveTo(-5.6, -3.8); g.lineTo(0, 0.8); g.lineTo(5.6, -3.8); g.strokeStyle = P.ink; g.lineWidth = cart ? 1.1 : 0.8; g.stroke();
      heart(g, P, 0, 0.6, 1.6, cart ? P.red : '#d8655a', 0);
      g.restore();
    }
    /* 지붕 위 깃발 */
    { const [fx, fy] = pt(-0.02, 0.1, zR);
      line(g, fx, fy, fx, fy - 16, P.ink, cart ? 1.8 : 1.3);
      const wv = Math.sin(t * 3 + sx * 0.14) * 2.0;
      poly(g, [[fx, fy - 16], [fx + 13, fy - 13 + wv * 0.5], [fx + 9, fy - 9 + wv * 0.3], [fx, fy - 8]], cart ? '#ffd36b' : '#e2c070', cart ? 1.2 : 0.8);
      line(g, fx + 3, fy - 12.5, fx + 7.5, fy - 11.4 + wv * 0.2, cart ? P.ink : '#a97b2e', 1.0);
    }
    /* 빨간 기둥 우체통 (오른쪽 앞) */
    { isoBox(g, P, pt, 0.78, 1.02, 0.72, 0.96, 0, 20, cart ? '#e8655a' : '#d8655a', cart ? '#e8655a' : '#c2554c', cart ? '#c9503f' : '#b84c43', cart ? '#c9503f' : '#9d3f36', cart ? '#f08a78' : '#e08070', cart ? 1.5 : 1.0);
      const [mx, my] = pt(1.02, 0.84, 15.5);
      g.fillStyle = '#3a2a1e'; g.beginPath(); g.ellipse(mx, my, 4.4, 2.0, -0.46, 0, TAU); g.fill();
      const [kx, ky] = pt(0.9, 0.84, 23.5);
      g.fillStyle = cart ? '#ffd36b' : '#e2c070'; g.fillRect(kx - 4, ky - 3, 8, 5); if (cart) { g.strokeStyle = P.ink; g.lineWidth = 1.0; g.strokeRect(kx - 4, ky - 3, 8, 5); }
      if (o.unread > 0) {
        const ph = (t * 0.9) % 1;
        g.save(); g.globalAlpha = 1 - ph;
        const [lx2, ly2] = pt(0.9, 0.84, 21 + ph * 12);
        g.fillStyle = P.cream; g.fillRect(lx2 - 6, ly2 - 4, 12, 8); if (cart) { g.strokeStyle = P.ink; g.lineWidth = 1.0; g.strokeRect(lx2 - 6, ly2 - 4, 12, 8); }
        g.restore();
        const tw = 0.45 + 0.45 * Math.abs(Math.sin(t * 2.5));
        g.globalAlpha = tw; const [sx3, sy3] = pt(0.9, 0.84, 36); star(g, P, sx3 + 10, sy3, 3.2, P.goldLite, cart ? 1.1 : 0.6); g.globalAlpha = 1;
      }
    }
    /* 소포 상자 더미 (왼쪽 앞) */
    isoBox(g, P, pt, -1.16, -0.82, 0.62, 0.96, 0, 12, cart ? '#e8c48e' : '#d9b98a', cart ? '#e8c48e' : '#b9986b', cart ? '#d9ab72' : '#c7a374', cart ? '#d9ab72' : '#a8875a', cart ? '#f3ddb4' : '#ecd3a8', cart ? 1.3 : 0.9);
    line(g, ...pt(-0.99, 0.62, 12), ...pt(-0.99, 0.96, 12), cart ? '#c9503f' : '#c05a4a', 1.3);
    line(g, ...pt(-1.16, 0.79, 13), ...pt(-0.82, 0.79, 13), cart ? '#c9503f' : '#c05a4a', 1.3);
    isoBox(g, P, pt, -1.04, -0.76, 0.5, 0.76, 12, 21, cart ? P.cream : '#f7ecd6', cart ? P.cream : '#dfd0b2', cart ? '#f0e2c4' : '#efe0c1', cart ? '#f0e2c4' : '#d5c4a2', cart ? '#fff6e2' : '#fbf1dc', cart ? 1.2 : 0.85);
    { const [qx, qy] = pt(-0.9, 0.5, 16.5); g.fillStyle = '#ffd9e4'; g.fillRect(qx - 3.4, qy - 2.6, 6.8, 5.2); }
    /* 화분 */
    for (const [pu, pv, cc] of [[-1.08, -0.18, '#f48fb1'], [0.98, -0.5, '#ffe28a']]) {
      const [px2, py2] = pt(pu, pv, 0.4);
      isoFill(g, P, [[px2 - 5, py2 - 7], [px2 + 5, py2 - 7], [px2 + 4, py2], [px2 - 4, py2]], cart ? '#d47b52' : '#c27a55', cart ? '#d47b52' : '#a56646', cart ? 1.2 : 0.8);
      g.fillStyle = cart ? '#7fd25a' : '#86b85c'; g.beginPath(); g.ellipse(px2 - 2.5, py2 - 10, 3.2, 2.1, -0.5, 0, TAU); g.fill(); g.beginPath(); g.ellipse(px2 + 2.5, py2 - 10, 3.2, 2.1, 0.5, 0, TAU); g.fill();
      floret(g, P, px2, py2 - 13, 2.5, cc);
    }
    g.restore();
    nameTag(g, sx, gy - 86, '✉️ 우체국', cart);
  }

  /** 타임캡슐 상자 (바닥 sx, gy) · opts에 state: 'sealed'|'ready'|'opened' */
  function drawCapsuleBox(g, sx, gy, ts, cart, opts) {
    const P = palette(cart); P_CURRENT = P;
    const t = (ts || 0) / 1000;
    const o = opts || {};
    const state = o.state || 'sealed';
    g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
    const R = isoRig(sx, gy), pt = R.pt;
    g.save(); g.fillStyle = cart ? 'rgba(29,22,15,.2)' : 'rgba(40,30,20,.17)';
    g.beginPath(); g.ellipse(sx, gy + 4, 24, 8, 0, 0, TAU); g.fill(); g.restore();
    /* 작은 잔디 기단 */
    isoPlatform(g, P, pt, 0.66, 0.66, 4, cart ? '#7fd25a' : '#8fbd66', null, cart ? '#b9824f' : '#a8774c', cart ? '#8f5c2e' : '#80562e');
    if (state === 'ready') {
      /* 열 수 있는 빛기둥 */
      const gr = g.createLinearGradient(sx, gy - 76, sx, gy);
      gr.addColorStop(0, 'rgba(255,230,150,0)'); gr.addColorStop(1, `rgba(255,230,150,${0.42 + 0.16 * Math.sin(t * 3)})`);
      g.fillStyle = gr; g.beginPath(); g.moveTo(sx - 12, gy - 2); g.lineTo(sx - 18, gy - 76); g.lineTo(sx + 18, gy - 76); g.lineTo(sx + 12, gy - 2); g.closePath(); g.fill();
    }
    /* 작은 돌 받침 */
    isoPlatform(g, P, pt, 0.44, 0.44, 3, cart ? '#e7e0d0' : '#d9d1c0', null, cart ? '#bdb5a6' : '#9a9284', cart ? '#8a8378' : '#7b7468');
    /* 둥근 캡슐 몸통 — 위→아래 그라데이션으로 입체감 */
    const bodyTop = state === 'opened' ? '#f3e6c8' : (cart ? '#ffe0a6' : '#f2d79f'), bodyBot = state === 'opened' ? '#d9c49c' : (cart ? '#f0c88a' : '#c99c58');
    g.beginPath(); g.moveTo(sx - 14, gy - 4); g.quadraticCurveTo(sx - 15.5, gy - 30, sx, gy - 32); g.quadraticCurveTo(sx + 15.5, gy - 30, sx + 14, gy - 4); g.closePath();
    if (cart) { g.fillStyle = bodyTop; g.fill(); g.strokeStyle = P.ink; g.lineWidth = P.lw; g.stroke(); }
    else { const bg = g.createLinearGradient(sx - 14, 0, sx + 14, 0); bg.addColorStop(0, '#f7e2b6'); bg.addColorStop(0.45, bodyTop); bg.addColorStop(1, bodyBot); g.fillStyle = bg; g.fill(); g.strokeStyle = P.ink; g.lineWidth = P.lw; g.stroke(); }
    /* 왼쪽 하이라이트 */
    g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.ellipse(sx - 7, gy - 19, 3, 8, 0.12, 0, TAU); g.fill();
    /* 띠 리본 */
    rr(g, sx - 2.6, gy - 32, 5.2, 28, 1); paint(g, P, state === 'opened' ? '#c9b18a' : (cart ? '#e8655a' : '#d8655a'), P.lw2);
    /* 시계 다이얼 */
    circle(g, sx, gy - 18, 6.4, P.cream, P.lw2);
    line(g, sx, gy - 18, sx, gy - 22, P.ink, P.lw2); line(g, sx, gy - 18, sx + 3.2, gy - 17, P.ink, P.lw2);
    if (state === 'sealed') {
      g.beginPath(); g.ellipse(sx, gy - 31, 13.4, 4.6, 0, 0, TAU); paint(g, P, cart ? '#ffd48a' : '#e9c98a');
      rr(g, sx - 4, gy - 38, 8, 7, 2); paint(g, P, P.gold, P.lw2);
      g.beginPath(); g.arc(sx, gy - 38, 3, Math.PI, 0); g.strokeStyle = P.ink; g.lineWidth = cart ? 1.6 : 1.1; g.stroke();
    } else if (state === 'opened') {
      g.save(); g.translate(sx, gy - 32); g.rotate(-0.5); g.beginPath(); g.ellipse(-3, -4, 13, 4.6, 0, 0, TAU); paint(g, P, '#e8d2a6'); g.restore();
      const tw = 0.5 + 0.5 * Math.abs(Math.sin(t * 2.2));
      g.globalAlpha = tw;
      star(g, P, sx - 10, gy - 38, 3.2, P.goldLite, cart ? 1.1 : 0.6); star(g, P, sx + 9, gy - 44, 2.6, P.goldLite, cart ? 1.1 : 0.6);
      g.globalAlpha = 1;
    } else {
      g.beginPath(); g.ellipse(sx, gy - 31, 13.4, 4.6, 0, 0, TAU); paint(g, P, cart ? '#ffe28a' : '#f1d596');
      const tw = 0.5 + 0.5 * Math.abs(Math.sin(t * 3 + sx));
      g.globalAlpha = tw;
      star(g, P, sx - 13, gy - 39, 3.4, P.goldLite, cart ? 1.1 : 0.6); star(g, P, sx + 13, gy - 45, 2.8, P.goldLite, cart ? 1.1 : 0.6); star(g, P, sx + 2, gy - 52, 3, P.goldLite, cart ? 1.1 : 0.6);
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
