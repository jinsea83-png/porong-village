/* 포롱 온실 마을 — 🎀 꾸미기 소품 3D 아이소메트릭 입체 드로잉 (양 화풍 공용)
   window.PorongDecor3D.draw(g, id, sx, gy, ts, d, opts)

   - (sx, gy) 는 소품이 서는 타일의 바닥 기준점 (app.js drawDecorItem 과 같은 규약: tileScreen(x,y,z) → gy = sy + 12)
   - 타일 중심은 (sx, gy - 4). 마을 지형·집과 같은 2:1 아이소 축을 쓴다:
       +u(로컬 +a) → 화면 (+16, +8)  ·  +v(로컬 +b) → 화면 (-16, +8)  ·  +z(높이 1px) → 화면 (0, -1)
   - 모든 소품은 윗면(top) · 앞왼면(SW = +v) · 앞오른면(SE = +u) 과 높이(Z extrusion)를 가진 입체로 그린다.
     빛은 왼쪽 위에서 오므로 SW 면이 밝고 SE 면이 어둡고, 그림자는 오른쪽 아래(+u)로 드리운다.
   - 4방향 회전(rot 0/1/2/3): 소품의 기하 좌표 자체를 90°씩 돌리므로, 회전할 때마다 보이는 면·등받이·
     지붕 기울기·투사 그림자 방향이 월드 기준으로 새로 계산된다(2D 뒤집기 아님).
   - 3D 디오라마(cart=false): 부드러운 세로 그라데이션 · 옅은 외곽선 · 하이라이트 · 부드러운 접지 그림자
   - 모던 카툰 벡터(cart=true): 진한 잉크 외곽선(#1d160f) · 플랫 2톤 셀 셰이딩 · 또렷한 하이라이트
   - 의존성 없음(window.PorongDecor3D 만 전역으로 노출) → preview.html 로 단독 검수 가능 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2;
  const MATH_PI2_08 = Math.PI * 1.92;

  /* ---------- 팔레트 (3D 디오라마 / 모던 카툰 벡터) ---------- */
  const PAL_DIO = {
    cart: false, ink: 'rgba(58,42,30,.42)', lw: 0.75, lw2: 0.55,
    wood: '#b98552', woodDark: '#8a5a36', woodLite: '#dab27c', woodDeep: '#6e4527',
    cream: '#fbf3e2', white: '#fffdf8',
    stone: '#c4bcac', stoneDk: '#8f887c', stoneLt: '#ded7c8',
    leaf: '#86b85c', leafDk: '#5b8a46', leafLt: '#aacf78',
    pink: '#e48fae', pinkDk: '#c96e90', yellow: '#f3d98a', orange: '#e8a06a',
    purple: '#a47cc9', blue: '#6b86c9', sky: '#67b5cf',
    red: '#d8655a', redDk: '#b14e46', coral: '#e88a70',
    gold: '#d9b050', goldLt: '#f3e1a8', brass: '#c79a4a',
    metal: '#8a93a0', metalDk: '#5f6773',
    water: '#67b5cf', waterDk: '#4a92ae', waterLt: '#c9e8f2',
    terracotta: '#c47a55', terracottaDk: '#9c5a3d',
    soil: '#7d5a40', soilDk: '#5f4330',
    straw: '#e2c26e', strawDk: '#b9984a',
    grass: '#8fbd66', grassDk: '#74a455',
    glass: '#bfe7f5', glassDk: '#8fd0e8',
    marble: '#ece8df', marbleDk: '#c2bcae',
    flame: '#f47a32', flameLt: '#ffe07a', ember: '#f08a4a',
    shadow: '40,30,20', hi: 'rgba(255,255,255,.28)'
  };
  const PAL_CART = {
    cart: true, ink: '#1d160f', lw: 1.45, lw2: 1.0,
    wood: '#d39a5c', woodDark: '#8f5c2e', woodLite: '#f0c88a', woodDeep: '#6e4527',
    cream: '#fff6e2', white: '#ffffff',
    stone: '#cfc7b8', stoneDk: '#8a8378', stoneLt: '#ece5d6',
    leaf: '#7fd25a', leafDk: '#3f9a4a', leafLt: '#a9e87c',
    pink: '#f48fb1', pinkDk: '#d06a92', yellow: '#ffe28a', orange: '#ffab6b',
    purple: '#b07cd8', blue: '#6b8fe0', sky: '#63c6e6',
    red: '#e8655a', redDk: '#c14a41', coral: '#ff8a70',
    gold: '#f0c040', goldLt: '#ffe28a', brass: '#e0aa4a',
    metal: '#8a93a0', metalDk: '#5a626e',
    water: '#63c6e6', waterDk: '#3f9fc4', waterLt: '#d4f4ff',
    terracotta: '#d47b52', terracottaDk: '#a85a38',
    soil: '#7a4a2c', soilDk: '#5a3420',
    straw: '#f0d27a', strawDk: '#c9a64a',
    grass: '#7fd25a', grassDk: '#5fb544',
    glass: '#b9ecff', glassDk: '#7fd0ea',
    marble: '#f4f1ea', marbleDk: '#c9c3b6',
    flame: '#f47a32', flameLt: '#ffe07a', ember: '#f08a4a',
    shadow: '29,22,15', hi: 'rgba(255,255,255,.5)'
  };
  function palette(cart) { return cart ? PAL_CART : PAL_DIO; }

  /* ---------- 색 밝기 조절 ---------- */
  const hexCache = {};
  function parseHex(hex) {
    if (hexCache[hex]) return hexCache[hex];
    let v;
    const s = String(hex || '#000');
    const m = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
    if (m) v = [+m[1], +m[2], +m[3]];
    else {
      let h = s.replace('#', '');
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      v = [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
    }
    return (hexCache[hex] = v);
  }
  /** k<0: 어둡게, k>0: 밝게 (혼합 대상은 흰색/검정이 아니라 따뜻한 톤) */
  function shade(hex, k) {
    const c = parseHex(hex);
    const t = k < 0 ? [36, 26, 16] : [255, 250, 238];
    const a = Math.min(1, Math.abs(k));
    const m = c.map((v, i) => Math.round(v + (t[i] - v) * a));
    return 'rgb(' + m[0] + ',' + m[1] + ',' + m[2] + ')';
  }

  /* ---------- 아이소 리그 ----------
     rot 0/1/2/3 = 위에서 볼 때 시계 방향 90° 회전.
     a,b 는 타일 단위(1 = 타일 한 칸, 16px 축), z 는 화면 픽셀 높이. */
  function makeRig(sx, gy, rot) {
    const r = (((rot | 0) % 4) + 4) % 4;
    const cy = gy - 4;                         // 타일 중심 y
    const uv = (a, b) => r === 0 ? [a, b] : r === 1 ? [-b, a] : r === 2 ? [-a, -b] : [b, -a];
    const W = (u, v, z) => [sx + (u - v) * 16, cy + (u + v) * 8 - (z || 0)];
    const pt = (a, b, z) => { const q = uv(a, b); return W(q[0], q[1], z); };
    /** 월드 깊이(작을수록 뒤) — 부품 정렬용 */
    const depth = (a, b, z) => { const q = uv(a, b); return q[0] + q[1] + (z || 0) * 0.004; };
    /** 로컬 법선 (na, nb, nz) 이 카메라를 향하는지 (보이는 면인지).
        카메라 방향은 월드 (1,1,16) — z 1px 는 타일 1칸의 1/16 높이감 보정. */
    const vis = (na, nb, nz) => { const q = uv(na, nb); return q[0] + q[1] + 16 * (nz || 0) > 0.0001; };
    return { sx, gy, cy, rot: r, uv, W, pt, depth, vis };
  }

  /* ---------- 드로잉 기본기 ---------- */
  function polyPath(g, pts) {
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.closePath();
  }
  /** 다각형 채우기 — 디오라마: 위→아래 그라데이션 + 옅은 외곽선 · 카툰: 플랫 + 아래 2톤 셀 셰이딩 + 잉크 외곽선 */
  function poly(g, P, pts, cTop, cBot, lw) {
    polyPath(g, pts);
    if (P.cart) {
      g.fillStyle = cTop; g.fill();
      if (cBot) {
        let y0 = Infinity, y1 = -Infinity;
        for (const q of pts) { if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; }
        if (y1 - y0 > 3) {
          g.save(); polyPath(g, pts); g.clip();
          g.fillStyle = cBot; g.fillRect(-99999, y0 + (y1 - y0) * 0.58, 199998, (y1 - y0) * 0.42 + 2);
          g.restore();
        }
      }
    } else {
      if (!cBot) { g.fillStyle = cTop; g.fill(); }
      else {
        let y0 = Infinity, y1 = -Infinity;
        for (const q of pts) { if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; }
        if (y1 - y0 < 0.5) { g.fillStyle = cTop; g.fill(); }
        else {
          const gr = g.createLinearGradient(0, y0, 0, y1);
          gr.addColorStop(0, cTop); gr.addColorStop(1, cBot);
          g.fillStyle = gr; g.fill();
        }
      }
    }
    const w = lw === undefined ? (P.lw || 0) : lw;
    if (w > 0) { g.strokeStyle = P.ink; g.lineWidth = w; g.lineJoin = 'round'; g.stroke(); }
  }
  function line(g, x1, y1, x2, y2, col, lw, cap) {
    g.strokeStyle = col; g.lineWidth = lw; g.lineCap = cap || 'round';
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  }
  /** 작은 원(꽃·볼트·장식) — 디오라마는 은은한 그라데이션, 카툰은 잉크 외곽선 */
  function dot(g, P, x, y, r, col, lw) {
    g.beginPath(); g.arc(x, y, r, 0, TAU);
    if (P.cart) { g.fillStyle = col; g.fill(); }
    else {
      const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r * 1.05);
      gr.addColorStop(0, shade(col, 0.35)); gr.addColorStop(0.55, col); gr.addColorStop(1, shade(col, -0.25));
      g.fillStyle = gr; g.fill();
    }
    const w = lw === undefined ? (P.cart ? P.lw2 : P.lw2 || 0.6) : lw;
    if (w > 0) { g.strokeStyle = P.ink; g.lineWidth = w; g.stroke(); }
  }
  /** 입체 덩어리(구·타원체) — 윗면 하이라이트와 아랫면 음영이 살아 있는 볼륨 */
  function blob(g, P, x, y, rx, ry, col, opt) {
    const o = opt || {};
    g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU);
    if (P.cart) { g.fillStyle = col; g.fill(); }
    else {
      const gr = g.createRadialGradient(x - rx * 0.38, y - ry * 0.42, Math.min(rx, ry) * 0.08, x, y, Math.max(rx, ry) * 1.08);
      gr.addColorStop(0, shade(col, 0.38)); gr.addColorStop(0.5, col); gr.addColorStop(1, shade(col, -0.3));
      g.fillStyle = gr; g.fill();
    }
    if (!o.noLine) { g.strokeStyle = P.ink; g.lineWidth = o.lw === undefined ? (P.cart ? P.lw : P.lw) : o.lw; g.stroke(); }
    if (!o.noHi) {
      g.save(); g.fillStyle = P.cart ? 'rgba(255,255,255,.4)' : 'rgba(255,255,255,.26)';
      g.beginPath(); g.ellipse(x - rx * 0.34, y - ry * 0.42, rx * 0.36, ry * 0.24, -0.5, 0, TAU); g.fill(); g.restore();
    }
  }
  /** 타원체(공 모양) 회전 불변 — 회전해도 같은 모양인 나무·수국·화분 흙 등 */
  function ell(g, P, x, y, rx, ry, col, lw) { blob(g, P, x, y, rx, ry, col, { lw: lw }); }

  /* 회전된 로컬 상자 [a0..a1]×[b0..b1]×[z0..z1] → 월드 상자로 변환해 보이는 세 면을 그린다 */
  function wboxOf(R, a0, a1, b0, b1) {
    const p0 = R.uv(a0, b0), p1 = R.uv(a1, b0), p2 = R.uv(a1, b1), p3 = R.uv(a0, b1);
    let umin = Math.min(p0[0], p1[0], p2[0], p3[0]), umax = Math.max(p0[0], p1[0], p2[0], p3[0]);
    let vmin = Math.min(p0[1], p1[1], p2[1], p3[1]), vmax = Math.max(p0[1], p1[1], p2[1], p3[1]);
    return { umin, umax, vmin, vmax };
  }
  /** 입체 상자 — 월드 기준 보이는 SW(왼쪽)·SE(오른쪽)·윗면을 자동으로 그린다.
      col: 기준 색 하나(문자열) 또는 { top, sw, se, swB, seB, topB, lw } */
  function box(g, P, R, a0, a1, b0, b1, z0, z1, col, lw) {
    const w = wboxOf(R, a0, a1, b0, b1), W = R.W;
    const C = typeof col === 'string' ? autoCols(P, col) : normCols(P, col);
    const L = lw === undefined ? C.lw : lw;
    poly(g, P, [W(w.umin, w.vmax, z0), W(w.umax, w.vmax, z0), W(w.umax, w.vmax, z1), W(w.umin, w.vmax, z1)], C.sw, C.swB, L);
    poly(g, P, [W(w.umax, w.vmin, z0), W(w.umax, w.vmax, z0), W(w.umax, w.vmax, z1), W(w.umax, w.vmin, z1)], C.se, C.seB, L);
    if (z1 > z0) poly(g, P, [W(w.umin, w.vmin, z1), W(w.umax, w.vmin, z1), W(w.umax, w.vmax, z1), W(w.umin, w.vmax, z1)], P.cart ? C.top : (C.topHi || shade(C.top, 0.12)), P.cart ? null : C.top, L);
    return w;
  }
  function autoCols(P, hex) {
    return {
      top: hex, sw: shade(hex, -0.1), se: shade(hex, -0.24),
      swB: P.cart ? shade(hex, -0.18) : shade(hex, -0.22), seB: P.cart ? shade(hex, -0.24) : shade(hex, -0.36)
    };
  }
  function normCols(P, c) {
    if (!c.sw) c.sw = shade(c.top, -0.1);
    if (!c.se) c.se = shade(c.top, -0.24);
    if (P.cart) { if (c.swB === undefined) c.swB = shade(c.sw, -0.18); if (c.seB === undefined) c.seB = shade(c.se, -0.18); }
    else { if (c.swB === undefined) c.swB = shade(c.sw, -0.16); if (c.seB === undefined) c.seB = shade(c.se, -0.16); }
    return c;
  }
  /** 보이는 로컬 면 판정: 'a+','a-','b+','b-' → 'sw' | 'se' | null */
  function faceOf(R, f) {
    const n = f === 'a+' ? [1, 0] : f === 'a-' ? [-1, 0] : f === 'b+' ? [0, 1] : [0, -1];
    const q = R.uv(n[0], n[1]);
    if (q[0] > 0.5) return 'se';       // +u 쪽 면 = 화면 오른쪽(어두움)
    if (q[1] > 0.5) return 'sw';       // +v 쪽 면 = 화면 왼쪽(밝음)
    return null;
  }
  /** 로컬 면 f 위의 점 — s: 면을 따라가는 좌표(b for a±, a for b±), c: 면의 고정 좌표(a for a±, b for b±) */
  function fpt(R, f, s, c, z) {
    return (f === 'a+' || f === 'a-') ? R.pt(c, s, z) : R.pt(s, c, z);
  }
  /** 상자(a0..a1 × b0..b1)의 면 f 의 고정 좌표 */
  function fc(f, a0, a1, b0, b1) { return f === 'a+' ? a1 : f === 'a-' ? a0 : f === 'b+' ? b1 : b0; }

  /* ---------- 부드러운 접지 그림자 + 빛 방향 투사 그림자 ---------- */
  function groundShadow(g, P, R, rx, ry, alpha) {
    const a = alpha === undefined ? 0.24 : alpha;
    const cx = R.sx, cy = R.cy + 2.5;
    if (P.cart) {
      g.save(); g.fillStyle = 'rgba(' + P.shadow + ',' + (a * 0.82) + ')';
      g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, TAU); g.fill(); g.restore();
    } else {
      const gr = g.createRadialGradient(cx, cy, 0, cx, cy, rx);
      gr.addColorStop(0, 'rgba(' + P.shadow + ',' + a + ')');
      gr.addColorStop(0.6, 'rgba(' + P.shadow + ',' + (a * 0.46) + ')');
      gr.addColorStop(1, 'rgba(' + P.shadow + ',0)');
      g.save(); g.translate(cx, cy); g.scale(1, ry / Math.max(1, rx)); g.translate(-cx, -cy);
      g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, rx, 0, TAU); g.fill(); g.restore();
    }
  }
  function hull(pts) {
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [];
    for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    const up = [];
    for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
    lo.pop(); up.pop(); return lo.concat(up);
  }
  /** 빛(왼쪽 위) → 그림자는 오른쪽 아래(+u)로 길게 드리운다. 소품 회전과 무관하게 월드 방향 고정. */
  function castShadow(g, P, R, a0, a1, b0, b1, len, alpha) {
    if (!(len > 0)) return;
    const w = wboxOf(R, a0, a1, b0, b1), W = R.W;
    const sh = len * 0.22;
    const base = [W(w.umin, w.vmin, 0), W(w.umax, w.vmin, 0), W(w.umax, w.vmax, 0), W(w.umin, w.vmax, 0)];
    const tip = [W(w.umin + len, w.vmin + sh, 0), W(w.umax + len, w.vmin + sh, 0), W(w.umax + len, w.vmax + sh, 0), W(w.umin + len, w.vmax + sh, 0)];
    const h = hull(base.concat(tip));
    g.save(); polyPath(g, h);
    g.fillStyle = 'rgba(' + P.shadow + ',' + (alpha === undefined ? (P.cart ? 0.12 : 0.1) : alpha) + ')';
    g.fill(); g.restore();
  }

  /* ---------- 원기둥 · 원뿔 · 그릇 (등각 타원 기반) ---------- */
  const RX = 22.627, RY = 11.314;   // 반지름 1타일 원 → 등각 타원 (16√2, 8√2)
  /** 원기둥/원뿔대: (a,b) 중심, 아래 반지름 r0 → 위 r1, z0..z1. r1=0 이면 원뿔. */
  function cyl(g, P, R, a, b, r0, r1, z0, z1, col, opt) {
    const o = opt || {};
    const c0 = R.pt(a, b, z0), c1 = R.pt(a, b, z1);
    const cx = c0[0], by = c0[1], ty = c1[1];
    const x0 = r0 * RX, y0 = r0 * RY, x1 = Math.max(0.01, r1 * RX), y1 = Math.max(0, r1 * RY);
    const C = typeof col === 'string' ? autoCols(P, col) : normCols(P, col);
    const side = C.sw, sideDk = C.se, top = C.top;
    /* 옆면 실루엣 */
    g.beginPath();
    g.ellipse(cx, by, x0, y0, 0, 0, Math.PI);               // 아래 앞쪽 반원 (오른→왼)
    if (r1 > 0.001) {
      g.lineTo(cx - x1, ty);
      g.ellipse(cx, ty, x1, y1, 0, Math.PI, TAU, false);    // 위 뒤쪽 반원 (왼→오)
      g.closePath();
    } else {
      g.lineTo(cx, ty); g.closePath();
    }
    if (P.cart) {
      g.fillStyle = side; g.fill();
      g.save(); g.clip(); g.fillStyle = sideDk; g.fillRect(cx + (x0 + x1) * 0.1, ty - y0 - 2, x0 * 2, by - ty + y0 * 2 + 6); g.restore();
    } else {
      const gr = g.createLinearGradient(cx - x0, 0, cx + x0, 0);
      gr.addColorStop(0, shade(side, 0.16)); gr.addColorStop(0.42, side); gr.addColorStop(1, shade(sideDk, -0.12));
      g.fillStyle = gr; g.fill();
    }
    g.strokeStyle = P.ink; g.lineWidth = o.lw === undefined ? P.lw : o.lw; g.lineJoin = 'round'; g.stroke();
    /* 윗면 (뚜껑) */
    if (r1 > 0.001 && !o.noTop) {
      g.beginPath(); g.ellipse(cx, ty, x1, y1, 0, 0, TAU);
      if (P.cart) { g.fillStyle = top; g.fill(); }
      else { const gr2 = g.createLinearGradient(cx - x1, ty - y1, cx + x1, ty + y1); gr2.addColorStop(0, shade(top, 0.2)); gr2.addColorStop(1, top); g.fillStyle = gr2; g.fill(); }
      g.strokeStyle = P.ink; g.lineWidth = o.lw === undefined ? P.lw : o.lw; g.stroke();
    }
    return { cx, by, ty, rx0: x0, ry0: y0, rx1: x1, ry1: y1 };
  }
  /** 납작한 타원 접시(물·모래·흙 표면) */
  function disc(g, P, R, a, b, r, z, col, lw) {
    const c = R.pt(a, b, z);
    g.beginPath(); g.ellipse(c[0], c[1], r * RX, r * RY, 0, 0, TAU);
    if (P.cart) { g.fillStyle = col; g.fill(); }
    else { const gr = g.createLinearGradient(c[0] - r * RX, c[1] - r * RY, c[0] + r * RX, c[1] + r * RY); gr.addColorStop(0, shade(col, 0.22)); gr.addColorStop(1, shade(col, -0.08)); g.fillStyle = gr; g.fill(); }
    const w = lw === undefined ? P.lw : lw;
    if (w > 0) { g.strokeStyle = P.ink; g.lineWidth = w; g.stroke(); }
    return c;
  }
  /** 나뭇결·줄눈 같은 얇은 선 (면 f 위, 고정좌표 c) */
  function grain(g, P, R, f, s0, s1, c, z, col, lw) {
    const p0 = fpt(R, f, s0, c, z), p1 = fpt(R, f, s1, c, z);
    line(g, p0[0], p0[1], p1[0], p1[1], col, lw || (P.cart ? P.lw2 : 0.55), 'butt');
  }
  /** 면 위의 작은 꽃 한 송이 (둥근 5장 + 노란 중심) */
  function floret(g, P, x, y, r, col) {
    g.fillStyle = col;
    for (let k = 0; k < 5; k++) { const a = k * TAU / 5 - Math.PI / 2; g.beginPath(); g.arc(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8, r * 0.58, 0, TAU); g.fill(); }
    g.fillStyle = P.yellow; g.beginPath(); g.arc(x, y, r * 0.46, 0, TAU); g.fill();
    if (P.cart) { g.strokeStyle = P.ink; g.lineWidth = 0.55; g.stroke(); }
  }
  /** 잎 한 쌍 */
  function leaves(g, P, x, y, s, col) {
    g.fillStyle = col || P.leaf;
    g.beginPath(); g.ellipse(x - s * 0.7, y, s * 0.75, s * 0.42, -0.55, 0, TAU); g.fill();
    g.beginPath(); g.ellipse(x + s * 0.7, y, s * 0.75, s * 0.42, 0.55, 0, TAU); g.fill();
    if (P.cart) { g.strokeStyle = P.ink; g.lineWidth = 0.6; g.stroke(); }
  }
  /** 밤 불빛 (라디얼 글로우) */
  function glow(g, x, y, r, rgb, alpha) {
    const gr = g.createRadialGradient(x, y, 1, x, y, r);
    gr.addColorStop(0, 'rgba(' + rgb + ',' + alpha + ')');
    gr.addColorStop(0.55, 'rgba(' + rgb + ',' + (alpha * 0.35) + ')');
    gr.addColorStop(1, 'rgba(' + rgb + ',0)');
    g.save(); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.restore();
  }
  /** 꼭짓점/모서리 하이라이트 — 면 위에 반짝이는 밝은 띠 */
  function sheen(g, P, p0, p1, w, a) {
    g.save(); g.strokeStyle = 'rgba(255,255,255,' + (a === undefined ? 0.3 : a) + ')'; g.lineWidth = w || 1.2; g.lineCap = 'round';
    g.beginPath(); g.moveTo(p0[0], p0[1]); g.lineTo(p1[0], p1[1]); g.stroke(); g.restore();
  }

  const DRAW = Object.create(null);

  /* =========================================================
     1. 나무 벤치 — 등받이·좌석·팔걸이가 있는 원목 벤치
     ========================================================= */
  DRAW.bench = function (g, P, R, o) {
    groundShadow(g, P, R, 17, 6.4, 0.24);
    castShadow(g, P, R, -0.5, 0.5, -0.22, 0.22, 0.16, 0.1);
    const parts = [];
    const leg = (a) => parts.push([R.depth(a, 0, 4), () => {
      /* 옆 판재 프레임 (다리 + 등받이 기둥) */
      box(g, P, R, a - 0.045, a + 0.045, -0.2, 0.2, 0, 8.5, P.woodDark);
      box(g, P, R, a - 0.04, a + 0.04, -0.18, -0.1, 8.5, 22, P.woodDark);
      /* 팔걸이 */
      box(g, P, R, a - 0.045, a + 0.045, -0.18, 0.24, 14, 16, P.wood);
    }]);
    leg(-0.37); leg(0.37);
    /* 좌석 판자 3장 — 윗면에 나뭇결 */
    parts.push([R.depth(0, 0, 0), () => {
      for (let i = 0; i < 3; i++) {
        const b0 = -0.2 + i * 0.135, b1 = b0 + 0.12;
        box(g, P, R, -0.45, 0.45, b0, b1, 7.4, 9.6, i === 1 ? P.woodLite : P.wood);
      }
    }]);
    /* 등받이 가로 판자 2장 (뒤쪽 b=-0.15) */
    parts.push([R.depth(0, -0.15, 16), () => {
      box(g, P, R, -0.42, 0.42, -0.19, -0.13, 12, 16.5, P.wood);
      box(g, P, R, -0.42, 0.42, -0.19, -0.13, 18.2, 22.4, P.woodLite);
      for (const f of ['b+', 'b-']) {
        if (!faceOf(R, f)) continue;
        const c = f === 'b+' ? -0.13 : -0.19;
        for (const z of [14.2, 16.0, 20.0]) grain(g, P, R, f, -0.36, 0.36, c, z, P.woodDark, 0.6);
      }
    }]);
    parts.sort((x, y) => x[0] - y[0]);
    for (const p of parts) p[1]();
  };

  /* =========================================================
     2. 돌 징검다리 — 잔디 위로 살짝 솟은 둥근 디딤돌 4개 (낮은 원판 + 두께)
     ========================================================= */
  DRAW.stone_path = function (g, P, R, o) {
    castShadow(g, P, R, -0.45, 0.45, -0.45, 0.45, 0.05, 0.07);
    const stones = [[-0.24, 0.22, 0.265, 0.16], [0.04, 0.3, 0.24, 0.15], [0.27, 0.0, 0.245, 0.15], [-0.06, -0.22, 0.235, 0.14], [-0.36, -0.2, 0.13, 0.09]].map(([a, b, r, h]) => {
      return [R.depth(a, b, 0), () => {
        const c = R.pt(a, b, 0);
        const rx = r * RX, ry = r * RY, th = h * 10 + 1.6;
        /* 디딤돌 옆면(두께) */
        g.beginPath(); g.ellipse(c[0], c[1] - th * 0.5, rx, ry, 0, 0, TAU);
        g.fillStyle = P.cart ? P.stoneDk : shade(P.stoneDk, 0.05); g.fill();
        g.strokeStyle = P.ink; g.lineWidth = P.lw; g.stroke();
        /* 윗면 */
        const tx = c[0], ty = c[1] - th;
        g.beginPath(); g.ellipse(tx, ty, rx, ry, 0, 0, TAU);
        if (P.cart) { g.fillStyle = P.stoneLt; g.fill(); }
        else { const gr = g.createLinearGradient(tx - rx, ty - ry, tx + rx, ty + ry); gr.addColorStop(0, P.stoneLt); gr.addColorStop(1, P.stone); g.fillStyle = gr; g.fill(); }
        g.strokeStyle = P.ink; g.lineWidth = P.lw; g.stroke();
        /* 윗면 하이라이트 호 + 작은 균열 */
        g.save(); g.strokeStyle = 'rgba(255,255,255,' + (P.cart ? 0.55 : 0.34) + ')'; g.lineWidth = P.cart ? 1.1 : 0.9; g.lineCap = 'round';
        g.beginPath(); g.ellipse(tx - rx * 0.12, ty - ry * 0.16, rx * 0.6, ry * 0.5, 0, Math.PI * 1.05, Math.PI * 1.72); g.stroke(); g.restore();
        line(g, tx - rx * 0.28, ty + 0.4, tx + rx * 0.12, ty + ry * 0.2, P.stoneDk, 0.7);
      }];
    });
    stones.sort((x, y) => x[0] - y[0]);
    for (const s of stones) s[1]();
    /* 디딤돌 사이 잔디 포기 */
    for (const [a, b] of [[-0.16, -0.06], [0.2, -0.12], [-0.1, 0.3]]) {
      const p = R.pt(a, b, 0.5);
      g.strokeStyle = P.cart ? P.leafDk : P.grassDk; g.lineWidth = 1.1; g.lineCap = 'round';
      g.beginPath(); g.moveTo(p[0] - 3, p[1]); g.quadraticCurveTo(p[0] - 3.6, p[1] - 3, p[0] - 4.4, p[1] - 4.4);
      g.moveTo(p[0], p[1]); g.quadraticCurveTo(p[0] + 0.2, p[1] - 3.6, p[0] + 0.6, p[1] - 5.2);
      g.moveTo(p[0] + 3, p[1]); g.quadraticCurveTo(p[0] + 3.4, p[1] - 2.6, p[0] + 4.2, p[1] - 3.8); g.stroke();
    }
  };

  /* =========================================================
     3. 돌 새목욕탕 — 대야·기둥·받침이 있는 돌 새 목욕통 + 참새
     ========================================================= */
  DRAW.birdbath = function (g, P, R, o) {
    groundShadow(g, P, R, 14, 5.4, 0.24);
    castShadow(g, P, R, -0.26, 0.26, -0.26, 0.26, 0.1, 0.11);
    /* 받침 */
    cyl(g, P, R, 0, 0, 0.24, 0.2, 0, 4.2, P.stoneDk);
    /* 기둥 (아래 굵고 위 가는 원기둥대) */
    cyl(g, P, R, 0, 0, 0.14, 0.1, 4.2, 17.5, P.stone);
    /* 기둥 가운데 장식 링 */
    cyl(g, P, R, 0, 0, 0.165, 0.165, 11.4, 12.8, P.stoneLt);
    /* 대야 (넓은 그릇) */
    cyl(g, P, R, 0, 0, 0.2, 0.36, 17.5, 19.2, P.stoneDk);
    const rim = cyl(g, P, R, 0, 0, 0.36, 0.36, 19.2, 21.4, P.stone);
    /* 물 */
    disc(g, P, R, 0, 0, 0.28, 21.5, P.water, P.lw2);
    const wc = R.pt(0, 0, 21.6);
    g.save(); g.strokeStyle = 'rgba(255,255,255,.78)'; g.lineWidth = 0.9;
    g.beginPath(); g.ellipse(wc[0] - 1, wc[1], 4.4, 1.3, 0, 0.15, Math.PI * 1.05); g.stroke();
    g.beginPath(); g.ellipse(wc[0] + 2.4, wc[1] + 0.4, 1.7, 0.55, 0, 0, TAU); g.stroke(); g.restore();
    /* 대야 위 참새 (바닥 기준 왼쪽 가장자리) */
    const bp = R.pt(-0.2, 0.12, 21.6);
    blob(g, P, bp[0], bp[1] - 3.2, 3.3, 2.9, P.cream);
    blob(g, P, bp[0] + 2.3, bp[1] - 6.2, 1.9, 1.8, P.cream);
    g.fillStyle = P.cart ? '#f2a65a' : '#d99a58'; g.beginPath(); g.moveTo(bp[0] + 3.9, bp[1] - 6.2); g.lineTo(bp[0] + 5.6, bp[1] - 5.5); g.lineTo(bp[0] + 3.9, bp[1] - 5.1); g.closePath(); g.fill();
    g.fillStyle = '#3a2a1e'; g.beginPath(); g.arc(bp[0] + 2.8, bp[1] - 6.6, 0.55, 0, TAU); g.fill();
    g.strokeStyle = P.woodDark; g.lineWidth = 1.2; g.lineCap = 'round'; g.beginPath(); g.moveTo(bp[0] - 2.6, bp[1] - 2.6); g.lineTo(bp[0] - 4.6, bp[1] - 3.4); g.stroke();
  };

  /* =========================================================
     4. 화분대 — 나무 선반 위 테라코타 화분 3개 + 꽃
     ========================================================= */
  DRAW.planter = function (g, P, R, o) {
    groundShadow(g, P, R, 16, 6, 0.24);
    castShadow(g, P, R, -0.45, 0.45, -0.18, 0.18, 0.12, 0.11);
    /* 선반 다리 4개 */
    for (const [a, b] of [[-0.36, -0.12], [0.36, -0.12], [-0.36, 0.12], [0.36, 0.12]]) {
      box(g, P, R, a - 0.04, a + 0.04, b - 0.04, b + 0.04, 0, 5, P.woodDark);
    }
    /* 선반 상판 (나뭇결) */
    box(g, P, R, -0.43, 0.43, -0.17, 0.17, 5, 7.2, P.wood);
    for (const f of ['b+', 'b-']) {
      if (faceOf(R, f)) grain(g, P, R, f, -0.34, 0.34, fc(f, -0.43, 0.43, -0.17, 0.17), 6.1, P.woodDark, 0.55);
    }
    for (const f of ['a+', 'a-']) {
      if (faceOf(R, f)) grain(g, P, R, f, -0.12, 0.12, fc(f, -0.43, 0.43, -0.17, 0.17), 6.1, P.woodDark, 0.55);
    }
    /* 화분 3개: [a, 크기, 꽃색] — 뒤쪽부터 그린다 */
    const pots = [[-0.27, 0.8, P.pink], [0.02, 1.0, P.yellow], [0.29, 0.82, P.purple]].map(([pa, sz, fc]) => {
      return [R.depth(pa, 0, 8), () => {
        const r0 = 0.1 * sz, r1 = 0.145 * sz, zt = 7.2 + 8.4 * sz;
        cyl(g, P, R, pa, 0, r1, r1, zt - 1.4, zt, P.terracottaDk);
        /* 화분 몸통(위가 넓은 사다리꼴 원기둥) */
        cyl(g, P, R, pa, 0, r0, r1, 7.2, zt - 1.4, P.terracotta);
        /* 흙 */
        disc(g, P, R, pa, 0, r1 * 0.84, zt - 0.6, P.soil, P.lw2);
        /* 줄기·잎·꽃 */
        const c = R.pt(pa, 0, zt);
        const hgt = 7 + sz * 4;
        line(g, c[0], c[1] - 1, c[0], c[1] - hgt, P.leafDk, 1.3);
        leaves(g, P, c[0] - 1.5, c[1] - hgt * 0.45, 2.6, P.leaf);
        leaves(g, P, c[0] + 1.8, c[1] - hgt * 0.6, 2.4, P.leafDk);
        leaves(g, P, c[0] + 0.4, c[1] - hgt * 0.3, 2.2, P.leafLt);
        floret(g, P, c[0] - 1.6, c[1] - hgt - 1.4, 2.7, fc);
        floret(g, P, c[0] + 2.1, c[1] - hgt + 0.6, 2.3, P.cart ? P.white : '#f7e6ea');
        floret(g, P, c[0] + 0.1, c[1] - hgt - 3.4, 2.2, fc);
      }];
    });
    pots.sort((x, y) => x[0] - y[0]);
    for (const p of pots) p[1]();
  };

  /* =========================================================
     5. 새집 — 기둥 위 작은 나무 새집 · 빨간 지붕 · 동그란 입구
     ========================================================= */
  DRAW.birdhouse = function (g, P, R, o) {
    groundShadow(g, P, R, 9, 4, 0.22);
    castShadow(g, P, R, -0.1, 0.1, -0.1, 0.1, 0.1, 0.1);
    /* 기둥 + 받침 */
    box(g, P, R, -0.045, 0.045, -0.045, 0.045, 0, 27, P.woodDark);
    box(g, P, R, -0.1, 0.1, -0.1, 0.1, 0, 2, P.stoneDk);
    /* 새집 몸통 */
    const h = box(g, P, R, -0.2, 0.2, -0.2, 0.2, 24.5, 33.5, P.woodLite);
    /* 벽면 판자 줄눈 */
    for (const f of ['a+', 'a-', 'b+', 'b-']) {
      if (!faceOf(R, f)) continue;
      const cf = fc(f, -0.2, 0.2, -0.2, 0.2);
      for (const z of [27, 29.6, 31.8]) grain(g, P, R, f, -0.17, 0.17, cf, z, P.woodDark, 0.55);
    }
    /* 입구 구멍 + 횃대 — 보이는 면마다 */
    for (const f of ['a+', 'a-', 'b+', 'b-']) {
      const side = faceOf(R, f); if (!side) continue;
      const c = fpt(R, f, 0, fc(f, -0.2, 0.2, -0.2, 0.2), 30);
      g.fillStyle = '#2f2117'; g.beginPath(); g.arc(c[0], c[1], 2.6, 0, TAU); g.fill();
      g.strokeStyle = P.cart ? P.ink : P.woodDark; g.lineWidth = 0.9; g.stroke();
      /* 둥근 문턱 */
      g.strokeStyle = P.cream; g.lineWidth = 1.1; g.beginPath(); g.arc(c[0], c[1], 3.5, 0, Math.PI); g.stroke();
      /* 횃대 */
      line(g, c[0] - 2.4, c[1] + 4.4, c[0] + 2.4, c[1] + 4.4, P.woodDark, 1.3);
    }
    /* 박공지붕 — 용마루는 a 축 */
    gableRoof(g, P, R, -0.2, 0.2, -0.2, 0.2, 33.5, 9, P.red, 'a');
    /* 용마루 덮개 */
    const r0 = R.pt(-0.22, 0, 33.5 + 9), r1 = R.pt(0.22, 0, 33.5 + 9);
    line(g, r0[0], r0[1], r1[0], r1[1], P.cart ? P.ink : P.redDk, P.cart ? 2.0 : 1.8);
    /* 고리 */
    const top = R.pt(0, 0, 33.5 + 10.5);
    g.strokeStyle = P.gold; g.lineWidth = 1.4; g.beginPath(); g.arc(top[0], top[1] - 1.6, 1.6, 0, TAU); g.stroke();
  };

  /* 박공지붕(용마루 축 = axis): a0..a1 × b0..b1 위 zBase, 높이 rise. 보이는 두 경사면·박공을 월드 기준으로 판정 */
  function gableRoof(g, P, R, a0, a1, b0, b1, zBase, rise, col, axis, over) {
    const ov = over === undefined ? 0.055 : over;
    const C = autoCols(P, col);
    if (axis === 'a') {
      const bm = (b0 + b1) / 2, w = (b1 - b0) / 2 + ov;
      const A0 = a0 - ov, A1 = a1 + ov;
      const f0 = ['b0', [0, -(rise), w]];    // b0 쪽 경사면 법선 (b-, z+)
      const f1 = ['b1', [0, rise, w]];
      const faces = [];
      if (R.vis(0, -rise, w)) faces.push([R.depth(0, bm, zBase), () => poly(g, P, [R.pt(A0, b0 - ov, zBase), R.pt(A1, b0 - ov, zBase), R.pt(A1, bm, zBase + rise), R.pt(A0, bm, zBase + rise)], C.se, P.cart ? C.seB : shade(C.se, -0.14), C.lw)]);
      if (R.vis(0, rise, w)) faces.push([R.depth(0, bm, zBase + rise), () => poly(g, P, [R.pt(A0, b1 + ov, zBase), R.pt(A1, b1 + ov, zBase), R.pt(A1, bm, zBase + rise), R.pt(A0, bm, zBase + rise)], C.sw, P.cart ? C.swB : shade(C.sw, -0.16), C.lw)]);
      /* 박공 삼각벽 */
      for (const [fa, key] of [[a1, 'a+'], [a0, 'a-']]) {
        const side = faceOf(R, key); if (!side) continue;
        faces.push([R.depth(fa, 0, zBase), () => poly(g, P, [R.pt(fa, b0, zBase), R.pt(fa, b1, zBase), R.pt(fa, bm, zBase + rise - 0.5)], P.cream, P.cart ? null : shade(P.cream, -0.18), C.lw)]);
      }
      faces.sort((x, y) => x[0] - y[0]); for (const f of faces) f[1]();
    } else {
      const am = (a0 + a1) / 2, w = (a1 - a0) / 2 + ov;
      const B0 = b0 - ov, B1 = b1 + ov;
      const faces = [];
      if (R.vis(-rise, 0, w)) faces.push([R.depth(am, 0, zBase), () => poly(g, P, [R.pt(a0 - ov, B0, zBase), R.pt(a0 - ov, B1, zBase), R.pt(am, B1, zBase + rise), R.pt(am, B0, zBase + rise)], C.se, P.cart ? C.seB : shade(C.se, -0.14), C.lw)]);
      if (R.vis(rise, 0, w)) faces.push([R.depth(am, 0, zBase + rise), () => poly(g, P, [R.pt(a1 + ov, B0, zBase), R.pt(a1 + ov, B1, zBase), R.pt(am, B1, zBase + rise), R.pt(am, B0, zBase + rise)], C.sw, P.cart ? C.swB : shade(C.sw, -0.16), C.lw)]);
      for (const [fb, key] of [[b1, 'b+'], [b0, 'b-']]) {
        const side = faceOf(R, key); if (!side) continue;
        faces.push([R.depth(0, fb, zBase), () => poly(g, P, [R.pt(a0, fb, zBase), R.pt(a1, fb, zBase), R.pt(am, fb, zBase + rise - 0.5)], P.cream, P.cart ? null : shade(P.cream, -0.18), C.lw)]);
      }
      faces.sort((x, y) => x[0] - y[0]); for (const f of faces) f[1]();
    }
  }

  /* =========================================================
     6. 원목 티테이블 — 네 다리 위 둥근 상판 · 다기 세트
     ========================================================= */
  DRAW.garden_table = function (g, P, R, o) {
    groundShadow(g, P, R, 16, 6, 0.24);
    castShadow(g, P, R, -0.3, 0.3, -0.3, 0.3, 0.14, 0.1);
    /* 다리 4개 (십자형 배치) */
    const legs = [[-0.22, -0.22], [0.22, -0.22], [0.22, 0.22], [-0.22, 0.22]].sort((p, q) => R.depth(p[0], p[1], 0) - R.depth(q[0], q[1], 0));
    for (const [a, b] of legs) box(g, P, R, a - 0.045, a + 0.045, b - 0.045, b + 0.045, 0, 10.5, P.woodDark);
    /* 가로대 */
    box(g, P, R, -0.22, 0.22, -0.03, 0.03, 4.2, 5.8, P.woodDeep);
    /* 둥근 상판 (나무결 링) */
    cyl(g, P, R, 0, 0, 0.34, 0.34, 10.5, 12.8, P.wood);
    const tc = R.pt(0, 0, 12.9);
    g.save(); g.strokeStyle = P.cart ? P.woodDark : 'rgba(110,72,38,.36)'; g.lineWidth = 0.7;
    for (const rr2 of [0.75, 0.48]) { g.beginPath(); g.ellipse(tc[0], tc[1], rr2 * 0.34 * RX, rr2 * 0.34 * RY, 0, 0.15, MATH_PI2_08); g.stroke(); }
    g.restore();
    /* 찻주전자 + 찻잔 2개 + 접시 */
    const tp = R.pt(-0.1, -0.06, 12.8);
    blob(g, P, tp[0], tp[1] - 4, 4.2, 3.8, P.cart ? '#ffb46b' : '#e3a36a');
    g.fillStyle = P.cream; g.beginPath(); g.ellipse(tp[0], tp[1] - 7.6, 2.2, 0.9, 0, 0, TAU); g.fill();
    dot(g, P, tp[0], tp[1] - 8.6, 1.1, P.gold, 0.7);
    /* 주전자 주둥이·손잡이 */
    g.strokeStyle = P.cart ? P.ink : '#b57a48'; g.lineWidth = P.cart ? 1.4 : 1.1; g.lineCap = 'round';
    g.beginPath(); g.moveTo(tp[0] + 3.4, tp[1] - 4.6); g.quadraticCurveTo(tp[0] + 6.6, tp[1] - 5, tp[0] + 6.6, tp[1] - 7.4); g.stroke();
    g.beginPath(); g.arc(tp[0] - 4.2, tp[1] - 4, 2.3, Math.PI * 0.5, Math.PI * 1.5); g.stroke();
    for (const [ca, cb] of [[0.13, 0.1], [0.02, 0.22]]) {
      const cc = R.pt(ca, cb, 12.8);
      dot(g, P, cc[0], cc[1] - 1.3, 2.2, P.cream, P.lw2);
      g.fillStyle = P.cart ? '#c98a54' : '#b67c4c'; g.beginPath(); g.ellipse(cc[0], cc[1] - 2.3, 1.7, 0.7, 0, 0, TAU); g.fill();
    }
    const pl = R.pt(0.16, -0.16, 12.8);
    g.beginPath(); g.ellipse(pl[0], pl[1], 4.2, 2, 0, 0, TAU); g.fillStyle = P.cream; g.fill(); g.strokeStyle = P.ink; g.lineWidth = P.lw2; g.stroke();
    blob(g, P, pl[0] - 1, pl[1] - 1.4, 1.8, 1.5, P.pink, { lw: 0.6 });
    blob(g, P, pl[0] + 1.4, pl[1] - 1.2, 1.6, 1.4, P.yellow, { lw: 0.6 });
  };

  /* =========================================================
     7. 가로등 — 돌 받침·금속 기둥·유리 등롱·둥근 지붕
     ========================================================= */
  DRAW.lamp = function (g, P, R, o) {
    const lightOn = !o.off;
    const night = o.night;
    groundShadow(g, P, R, 10, 4.4, 0.22);
    castShadow(g, P, R, -0.1, 0.1, -0.1, 0.1, 0.14, 0.11);
    const topPt = R.pt(0, 0, 35);
    if (night && lightOn) glow(g, topPt[0], topPt[1], 34, '255,222,130', 0.34 + Math.sin(o.t * 2 + R.sx) * 0.06);
    /* 돌 받침 */
    cyl(g, P, R, 0, 0, 0.19, 0.15, 0, 3.6, P.stoneDk);
    /* 기둥 + 장식 링 */
    cyl(g, P, R, 0, 0, 0.055, 0.045, 3.6, 30, P.metal);
    cyl(g, P, R, 0, 0, 0.085, 0.085, 11, 12.2, P.metalDk);
    cyl(g, P, R, 0, 0, 0.075, 0.075, 27.6, 29, P.metalDk);
    /* 등롱 틀 (네 모서리 기둥 + 유리면) */
    const z0 = 30, z1 = 38.6, s = 0.15;
    const glassCol = lightOn ? (night ? '#ffe59a' : '#fff3c9') : '#cfc6b4';
    box(g, P, R, -s, s, -s, s, z0, z1, { top: glassCol, sw: glassCol, se: shade(glassCol, -0.12), swB: shade(glassCol, -0.08), seB: shade(glassCol, -0.22) }, P.cart ? P.lw2 : 0.6);
    /* 창살 — 보이는 면마다 세로대 + 가운데 가로대 */
    for (const f of ['a+', 'a-', 'b+', 'b-']) {
      if (!faceOf(R, f)) continue;
      const cf = fc(f, -s, s, -s, s);
      grain(g, P, R, f, -s, s, cf, z1, P.metalDk, 1.8);
      grain(g, P, R, f, -s, s, cf, z0, P.metalDk, 1.4);
      const midTop = fpt(R, f, 0, cf, z1), midBot = fpt(R, f, 0, cf, z0), midL = fpt(R, f, -s, cf, (z0 + z1) / 2), midR = fpt(R, f, s, cf, (z0 + z1) / 2);
      line(g, midBot[0], midBot[1], midTop[0], midTop[1], P.metalDk, 1.1);
      line(g, midL[0], midL[1], midR[0], midR[1], P.metalDk, 0.9);
    }
    /* 등롱 위 챙 + 둥근 지붕 + 꼭지 */
    cyl(g, P, R, 0, 0, 0.22, 0.2, z1, z1 + 1.6, P.metalDk);
    cyl(g, P, R, 0, 0, 0.22, 0, z1 + 1.6, z1 + 8.4, P.woodDark);
    dot(g, P, topPt[0], topPt[1] - 8.4 + 1.6, 1.6, P.gold, 0.8);
    if (night && lightOn) glow(g, topPt[0], topPt[1] - 4, 12, '255,240,170', 0.4);
  };

  /* =========================================================
     8. 꽃 수레 — 꽃바구니를 가득 실은 두 바퀴 원목 수레
     ========================================================= */
  DRAW.flower_cart = function (g, P, R, o) {
    groundShadow(g, P, R, 17, 6.4, 0.24);
    castShadow(g, P, R, -0.42, 0.42, -0.25, 0.25, 0.16, 0.11);
    const parts = [];
    /* 바퀴: b = ±0.25 평면의 원판 */
    const wheel = (bw) => {
      parts.push([R.depth(-0.05, bw, 4), () => {
        const ac = -0.02, zc = 6.6, Rr = 6.6;
        const pts = [];
        for (let i = 0; i < 18; i++) { const th = i / 18 * TAU; pts.push(R.pt(ac + Math.cos(th) * Rr / 16, bw, zc + Math.sin(th) * Rr)); }
        poly(g, P, pts, P.woodDark, P.cart ? shade(P.woodDark, -0.18) : shade(P.woodDark, -0.12));
        /* 테두리 링 */
        const pts2 = [];
        for (let i = 0; i < 18; i++) { const th = i / 18 * TAU; pts2.push(R.pt(ac + Math.cos(th) * Rr * 0.62 / 16, bw, zc + Math.sin(th) * Rr * 0.62)); }
        poly(g, P, pts2, P.wood, null, P.lw2);
        /* 살 + 바퀴축 */
        const hub = R.pt(ac, bw, zc);
        for (let k = 0; k < 4; k++) {
          const th = k * Math.PI / 4;
          const e1 = R.pt(ac + Math.cos(th) * Rr * 0.62 / 16, bw, zc + Math.sin(th) * Rr * 0.62);
          const e2 = R.pt(ac - Math.cos(th) * Rr * 0.62 / 16, bw, zc - Math.sin(th) * Rr * 0.62);
          line(g, e1[0], e1[1], e2[0], e2[1], P.cart ? P.ink : P.woodDeep, P.cart ? 1.0 : 0.8);
        }
        dot(g, P, hub[0], hub[1], 1.6, P.gold, 0.8);
      }]);
    };
    wheel(-0.25); wheel(0.25);
    /* 수레 몸통 (판자 + 앞판) */
    parts.push([R.depth(0, 0, 10), () => {
      box(g, P, R, -0.42, 0.4, -0.24, 0.24, 7.4, 15.6, P.wood);
      for (const f of ['b+', 'b-']) {
        if (!faceOf(R, f)) continue;
        for (const z of [10.2, 12.8]) grain(g, P, R, f, -0.36, 0.34, fc(f, -0.42, 0.4, -0.24, 0.24), z, P.cart ? P.woodDark : 'rgba(96,60,30,.42)', 0.7);
      }
      for (const f of ['a+', 'a-']) {
        if (!faceOf(R, f)) continue;
        for (const z of [10.2, 12.8]) grain(g, P, R, f, -0.18, 0.18, fc(f, -0.42, 0.4, -0.24, 0.24), z, P.cart ? P.woodDark : 'rgba(96,60,30,.42)', 0.7);
      }
      /* 앞 판(꽃 무게를 받치는 낮은 널) */
      box(g, P, R, 0.4, 0.46, -0.24, 0.24, 12.6, 16.6, P.woodLite);
    }]);
    /* 손잡이 두 자루 */
    parts.push([R.depth(0.5, 0, 15), () => {
      box(g, P, R, 0.4, 0.58, -0.17, -0.11, 16.4, 17.6, P.woodDark);
      box(g, P, R, 0.4, 0.58, 0.11, 0.17, 16.4, 17.6, P.woodDark);
    }]);
    /* 꽃 무더기 */
    const fl = [[-0.26, -0.05, 19, P.pink], [-0.05, 0.08, 22, P.yellow], [0.14, -0.07, 20.5, P.purple], [0.3, 0.06, 19, P.coral], [-0.02, -0.1, 25.5, P.pink], [0.17, 0.1, 24.4, P.yellow]];
    parts.push([R.depth(0, 0, 20), () => {
      for (const [a, b, z, c] of fl) {
        const p = R.pt(a, b, z);
        blob(g, P, p[0], p[1], 5.2, 4.2, P.leaf);
        floret(g, P, p[0] - 1.4, p[1] - 2.2, 3.0, c);
        floret(g, P, p[0] + 2.4, p[1] - 0.6, 2.4, c === P.yellow ? P.white : P.yellow);
        leaves(g, P, p[0] - 3.2, p[1] + 1.6, 2.4, P.leafLt);
      }
    }]);
    parts.sort((x, y) => x[0] - y[0]);
    for (const p of parts) p[1]();
  };

  /* =========================================================
     9. 마을 깃발 — 돌 받침·깃대·산들바람에 펄럭이는 붉은 깃발
     ========================================================= */
  DRAW.flag_post = function (g, P, R, o) {
    groundShadow(g, P, R, 10, 4.4, 0.22);
    castShadow(g, P, R, -0.08, 0.08, -0.08, 0.08, 0.12, 0.1);
    cyl(g, P, R, 0, 0, 0.17, 0.13, 0, 3.4, P.stoneDk);
    box(g, P, R, -0.035, 0.035, -0.035, 0.035, 3.4, 43, P.woodDark);
    const top = R.pt(0, 0, 43);
    blob(g, P, top[0], top[1] - 1.6, 2.3, 2.3, P.gold);
    /* 깃발 천 — a 축으로 뻗은 평면, 물결이 b 방향으로 살랑 */
    const N = 6, a0 = 0.045, len = 0.46, zb = 22.4, zt = 40.2;
    const wav = (k, s) => Math.sin(o.t * 2.4 + k * 1.2 + R.sx * 0.05) * 0.045 * s;
    const cols = [P.red, P.cart ? '#f08a7d' : shade(P.red, 0.12)];
    for (let k = 0; k < N; k++) {
      const a1 = a0 + len * k / N, a2 = a0 + len * (k + 1) / N;
      const s1 = k / N, s2 = (k + 1) / N;
      const p1 = R.pt(a1, wav(k, s1), zb + (zt - zb) * 0.14 * s1);
      const p2 = R.pt(a1, wav(k, s1), zt - (zt - zb) * 0.1 * s1);
      const p3 = R.pt(a2, wav(k + 1, s2), zt - (zt - zb) * 0.1 * s2);
      const p4 = R.pt(a2, wav(k + 1, s2), zb + (zt - zb) * 0.14 * s2);
      poly(g, P, [p1, p2, p3, p4], cols[k % 2], P.cart ? shade(cols[k % 2], -0.16) : shade(cols[k % 2], -0.16), P.cart ? 0.9 : P.lw);
    }
    /* 깃발 아래·위 크림 띠 + 가운데 해 문양 */
    for (let k = 0; k < N; k++) {
      const a1 = a0 + len * k / N, a2 = a0 + len * (k + 1) / N;
      const s1 = k / N, s2 = (k + 1) / N;
      const q1 = R.pt(a1, wav(k, s1) - 0.004, zb + (zt - zb) * 0.14 * s1 + 1.3), q2 = R.pt(a2, wav(k + 1, s2) - 0.004, zb + (zt - zb) * 0.14 * s2 + 1.3);
      line(g, q1[0], q1[1], q2[0], q2[1], P.cream, 1.5, 'butt');
    }
    const em = R.pt(a0 + len * 0.52, wav(3, 0.52) - 0.004, (zb + zt) / 2 + 0.8);
    dot(g, P, em[0], em[1], 3.4, P.cream, 0.9);
    dot(g, P, em[0], em[1], 1.5, P.gold, 0);
    for (let i = 0; i < 6; i++) { const an = i * Math.PI / 3 + 0.3; line(g, em[0] + Math.cos(an) * 2.1, em[1] + Math.sin(an) * 2.1, em[0] + Math.cos(an) * 3.1, em[1] + Math.sin(an) * 3.1, P.gold, 0.9); }
  };

  /* =========================================================
     10. 허수아비 — 밀짚모자·남방 셔츠·밀짚 치마를 두른 밭 지킴이
     ========================================================= */
  DRAW.scarecrow = function (g, P, R, o) {
    groundShadow(g, P, R, 11, 4.6, 0.24);
    castShadow(g, P, R, -0.3, 0.3, -0.08, 0.08, 0.12, 0.1);
    /* 밀짚 치마 (아래로 퍼진 원뿔대) */
    cyl(g, P, R, 0, 0, 0.16, 0.3, 6.2, 11.4, P.straw);
    /* 기둥 + 십자 막대 */
    box(g, P, R, -0.04, 0.04, -0.04, 0.04, 0, 20.4, P.woodDark);
    box(g, P, R, -0.42, 0.42, -0.04, 0.04, 17.8, 19.8, P.wood);
    /* 남방 셔츠 */
    box(g, P, R, -0.21, 0.21, -0.1, 0.1, 10.6, 20.6, P.cart ? '#7ab0d8' : '#8aafc9');
    /* 셔츠 단추·깃 */
    for (const f of ['a+', 'a-', 'b+', 'b-']) {
      if (!faceOf(R, f)) continue;
      const cf = fc(f, -0.21, 0.21, -0.1, 0.1);
      for (const z of [12.4, 14.6, 16.8]) { const p = fpt(R, f, 0, cf, z); dot(g, P, p[0], p[1], 0.7, P.cream, 0); }
    }
    const patchF = faceOf(R, 'b+') ? 'b+' : faceOf(R, 'a+') ? 'a+' : faceOf(R, 'b-') ? 'b-' : 'a-';
    const chest = fpt(R, patchF, patchF === 'b+' || patchF === 'b-' ? 0.1 : 0, fc(patchF, -0.21, 0.21, -0.1, 0.1), 15.6);
    g.fillStyle = P.cart ? P.red : P.redDk; g.beginPath(); g.moveTo(chest[0] - 1.6, chest[1] - 1.4); g.lineTo(chest[0] + 1.6, chest[1] - 1.4); g.lineTo(chest[0] + 1.1, chest[1] + 2.4); g.lineTo(chest[0] - 1.1, chest[1] + 2.4); g.closePath(); g.fill();
    /* 밀짚 손목 — 부챗살처럼 뻗은 밀짚 다발 */
    for (const sx2 of [-0.42, 0.42]) {
      const dir = sx2 < 0 ? -1 : 1;
      const hp = R.pt(sx2, 0, 18.8);
      blob(g, P, hp[0], hp[1] + 0.6, 2.4, 2.2, P.straw, { lw: P.lw2, noHi: true });
      for (let k = -2; k <= 2; k++) line(g, hp[0], hp[1] + 1.4, hp[0] + dir * (3.2 + Math.abs(k) * 0.4) + k * 0.4, hp[1] + 4.6 + k * 0.9 + 1.4, P.cart ? P.strawDk : P.strawDk, 1.2);
    }
    /* 머리 (둥근 베 헝겊 공) + 얼굴 */
    const hd = R.pt(0, 0, 26.2);
    blob(g, P, hd[0], hd[1], 5.2, 5.0, P.cart ? '#f6d79c' : '#e9c98f');
    g.fillStyle = '#3a2a1e';
    g.beginPath(); g.arc(hd[0] - 1.9, hd[1] - 0.6, 0.9, 0, TAU); g.arc(hd[0] + 1.9, hd[1] - 0.6, 0.9, 0, TAU); g.fill();
    g.strokeStyle = '#3a2a1e'; g.lineWidth = 0.9; g.lineCap = 'round'; g.beginPath(); g.arc(hd[0], hd[1] + 0.6, 2.0, 0.2, Math.PI - 0.2); g.stroke();
    /* 붉은 스카프 */
    cyl(g, P, R, 0, 0, 0.12, 0.11, 21.2, 23.0, P.red);
    const sc = R.pt(0.07, 0.1, 21.6);
    poly(g, P, [[sc[0], sc[1]], [sc[0] + 3.2, sc[1] + 1.2], [sc[0] + 2.6, sc[1] + 5.6], [sc[0] - 0.2, sc[1] + 4]], P.red, P.cart ? P.redDk : shade(P.red, -0.14));
    /* 밀짚모자: 챙(넓은 납작 원판) + 챙 위 양각 + 띠 */
    cyl(g, P, R, 0, 0, 0.32, 0.3, 29.2, 30.6, P.straw);
    cyl(g, P, R, 0, 0, 0.18, 0.15, 30.6, 36.2, P.straw);
    cyl(g, P, R, 0, 0, 0.172, 0.16, 31.4, 32.8, P.red);
  };

  /* =========================================================
     11. 수국 화단 — 돌 테두리 둥근 화단에 하늘·보라·분홍 수국
     ========================================================= */
  DRAW.hydrangea = function (g, P, R, o) {
    groundShadow(g, P, R, 17, 6.4, 0.24);
    castShadow(g, P, R, -0.4, 0.4, -0.4, 0.4, 0.06, 0.08);
    /* 돌 테두리 (낮은 원기둥 링) + 흙 */
    cyl(g, P, R, 0, 0, 0.46, 0.44, 0, 3.4, P.stoneDark || P.stoneDk);
    disc(g, P, R, 0, 0, 0.37, 3.3, P.soil, P.lw2);
    /* 수국 덩어리 5개 (뒤 → 앞) */
    const bushes = [[-0.2, -0.16, 13.6, '#72a7e8'], [0.16, -0.18, 12.8, '#a58be0'], [0.0, 0.02, 16.8, '#c2a6f0'], [-0.2, 0.16, 11.8, '#f08fb8'], [0.2, 0.14, 11.4, '#8fc3f0']].map(([a, b, z, c]) => {
      return [R.depth(a, b, z), () => {
        const p = R.pt(a, b, z);
        /* 잎사귀 둘레 */
        for (let k = 0; k < 4; k++) { const an = k * 1.57 + 0.6; g.fillStyle = k % 2 ? P.leaf : P.leafDk; g.beginPath(); g.ellipse(p[0] + Math.cos(an) * 5.4, p[1] + Math.sin(an) * 2.8 + 2.6, 4.4, 2.2, an * 0.5, 0, TAU); g.fill(); if (P.cart) { g.strokeStyle = P.ink; g.lineWidth = 0.9; g.stroke(); } }
        blob(g, P, p[0], p[1], 6.6, 5.8, c);
        /* 작은 꽃송이 무늬 */
        for (let k = 0; k < 6; k++) { const an = k * 1.05 + 0.4; const fx = p[0] + Math.cos(an) * 3.3, fy = p[1] + Math.sin(an) * 2.8; g.fillStyle = 'rgba(255,255,255,.72)'; g.beginPath(); g.arc(fx, fy, 1.05, 0, TAU); g.fill(); }
      }];
    });
    bushes.sort((x, y) => x[0] - y[0]);
    for (const b of bushes) b[1]();
  };

  /* =========================================================
     12. 정원 석등 — 돌기둥 위 불빛이 머무는 전통 석등
     ========================================================= */
  DRAW.lantern_stone = function (g, P, R, o) {
    const on = !o.off;
    groundShadow(g, P, R, 12, 4.8, 0.24);
    castShadow(g, P, R, -0.25, 0.25, -0.25, 0.25, 0.12, 0.1);
    const lampP = R.pt(0, 0, 29);
    if (on) glow(g, lampP[0], lampP[1], 24, '255,220,120', o.night ? 0.36 : 0.2);
    /* 받침 돌 + 아래 기단 + 기둥 + 중간 받침 */
    box(g, P, R, -0.25, 0.25, -0.25, 0.25, 0, 3, P.stoneDk);
    cyl(g, P, R, 0, 0, 0.19, 0.14, 3, 8.4, P.stone);
    box(g, P, R, -0.07, 0.07, -0.07, 0.07, 8.4, 20.4, P.stone);
    box(g, P, R, -0.17, 0.17, -0.17, 0.17, 16.4, 18.4, P.stoneDk);
    box(g, P, R, -0.19, 0.19, -0.19, 0.19, 20.4, 22.6, P.stone);
    /* 불빛 창 (네 면 중 보이는 면만 밝은 창 + 창살) */
    const z0 = 22.6, z1 = 31.4, s = 0.145;
    box(g, P, R, -s, s, -s, s, z0, z1, { top: on ? '#ffe7a3' : '#e5dcc8', sw: on ? '#ffe7a3' : '#e5dcc8', se: on ? shade('#ffe7a3', -0.14) : '#d3c9b4', swB: on ? '#f5d488' : '#d9cfba', seB: on ? '#e2bd72' : '#c3b8a2' });
    for (const f of ['a+', 'a-', 'b+', 'b-']) {
      if (!faceOf(R, f)) continue;
      const cf = fc(f, -0.145, 0.145, -0.145, 0.145);
      for (const ss of [-0.07, 0.07]) {
        const p0 = fpt(R, f, ss, cf, z0 + 0.4), p1 = fpt(R, f, ss, cf, z1 - 0.4);
        line(g, p0[0], p0[1], p1[0], p1[1], P.stoneDk, 1.2);
      }
    }
    /* 지붕: 넓게 퍼진 돌 우산 + 꼭지 */
    cyl(g, P, R, 0, 0, 0.34, 0.3, z1, z1 + 2.2, P.stoneDk);
    cyl(g, P, R, 0, 0, 0.33, 0, z1 + 2.2, z1 + 8.6, P.stone);
    const top = R.pt(0, 0, z1 + 8.6);
    blob(g, P, top[0], top[1] - 1.4, 2.0, 2.0, P.stoneLt);
  };

  /* =========================================================
     13. 피크닉 매트 — 체크무늬 매트 + 바구니 + 접시
     ========================================================= */
  DRAW.picnic = function (g, P, R, o) {
    groundShadow(g, P, R, 18, 6.6, 0.2);
    castShadow(g, P, R, -0.44, 0.44, -0.44, 0.44, 0.04, 0.07);
    /* 매트 두께 (측면) */
    box(g, P, R, -0.46, 0.46, -0.46, 0.46, 0, 1.5, P.cream);
    /* 체크무늬 윗면 — 로컬 격자 6×6 */
    const N = 6, a0 = -0.44, step = 0.88 / N;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const aa0 = a0 + i * step, ab0 = a0 + j * step;
      const red = (i + j) % 2 === 0;
      const pts = [R.pt(aa0 + step / 2, ab0 + step / 2, 1.6), R.pt(aa0 + step, ab0 + step, 1.6), R.pt(aa0 + step, ab0, 1.6), R.pt(aa0, ab0, 1.6), R.pt(aa0, ab0 + step, 1.6)];
      poly(g, P, [pts[0], pts[1], pts[2], pts[3]], red ? P.red : P.cream, null, 0);
      poly(g, P, [pts[0], pts[2], pts[4]], red ? P.red : P.cream, null, 0);
    }
    g.save(); polyPath(g, [R.pt(-0.46, -0.46, 1.6), R.pt(0.46, -0.46, 1.6), R.pt(0.46, 0.46, 1.6), R.pt(-0.46, 0.46, 1.6)]);
    g.strokeStyle = P.ink; g.lineWidth = P.lw; g.stroke(); g.restore();
    /* 접시 + 과일 컵 */
    const pl = R.pt(-0.2, 0.16, 1.6);
    g.beginPath(); g.ellipse(pl[0], pl[1] - 0.6, 5.0, 2.4, 0, 0, TAU); g.fillStyle = P.cream; g.fill(); g.strokeStyle = P.ink; g.lineWidth = P.lw2; g.stroke();
    blob(g, P, pl[0] - 1.6, pl[1] - 2.2, 1.9, 1.7, P.pink, { lw: 0.6 });
    blob(g, P, pl[0] + 1.4, pl[1] - 2.0, 1.8, 1.6, P.yellow, { lw: 0.6 });
    /* 바구니 (뒤쪽 모서리) */
    const bk = [0.15, -0.16];
    box(g, P, R, bk[0] - 0.17, bk[0] + 0.17, bk[1] - 0.14, bk[1] + 0.14, 1.6, 10.4, P.straw);
    for (const f of ['a+', 'a-']) {
      if (!faceOf(R, f)) continue;
      for (const z of [3.8, 6.2, 8.6]) grain(g, P, R, f, bk[1] - 0.11, bk[1] + 0.11, fc(f, bk[0] - 0.17, bk[0] + 0.17, bk[1] - 0.14, bk[1] + 0.14), z, P.strawDk, 0.8);
    }
    for (const f of ['b+', 'b-']) {
      if (!faceOf(R, f)) continue;
      for (const z of [3.8, 6.2, 8.6]) grain(g, P, R, f, bk[0] - 0.14, bk[0] + 0.14, fc(f, bk[0] - 0.17, bk[0] + 0.17, bk[1] - 0.14, bk[1] + 0.14), z, P.strawDk, 0.8);
    }
    /* 바구니 뚜껑 + 손잡이 */
    const lid = box(g, P, R, bk[0] - 0.18, bk[0] + 0.18, bk[1] - 0.15, bk[1] + 0.15, 10.4, 11.7, P.woodLite);
    const hp = R.pt(bk[0], bk[1], 11.7);
    g.strokeStyle = P.woodDark; g.lineWidth = 1.6; g.beginPath(); g.arc(hp[0], hp[1] - 1.2, 3.2, Math.PI, 0); g.stroke();
    /* 빨간 리본 + 쟁반 위 수박 조각 대신 작은 파이 */
    const pie = R.pt(0.05, 0.26, 1.6);
    g.beginPath(); g.ellipse(pie[0], pie[1] - 1.6, 3.4, 2.2, 0, 0, TAU); g.fillStyle = P.orange; g.fill(); g.strokeStyle = P.ink; g.lineWidth = P.lw2; g.stroke();
    g.fillStyle = P.cream; g.beginPath(); g.ellipse(pie[0] - 0.8, pie[1] - 2.4, 1.2, 0.8, 0, 0, TAU); g.fill();
  };

  /* =========================================================
     14. 줄무늬 파라솔 — 상큼한 빨강·크림 줄무늬 우산
     ========================================================= */
  DRAW.parasol = function (g, P, R, o) {
    groundShadow(g, P, R, 15, 5.6, 0.22);
    castShadow(g, P, R, -0.12, 0.12, -0.12, 0.12, 0.16, 0.1);
    /* 돌 받침 + 기둥 */
    cyl(g, P, R, 0, 0, 0.22, 0.18, 0, 2.6, P.stoneDk);
    cyl(g, P, R, 0, 0, 0.04, 0.035, 2.6, 39, P.woodDark);
    /* 우산 꼭대기(apex)와 테두리 고리 — 8조각 원뿔면, 카메라를 향하는 조각만 */
    const zA = 46, rE = 0.56, zE = 33.2, N = 8, h = zA - zE;
    const gores = [];
    for (let i = 0; i < N; i++) {
      const th0 = i / N * TAU, th1 = (i + 1) / N * TAU, thm = (th0 + th1) / 2;
      if (!R.vis(h * Math.cos(thm), h * Math.sin(thm), rE)) continue;
      const col = i % 2 === 0 ? P.red : P.cream;
      gores.push([R.depth(Math.cos(thm) * rE * 0.5, Math.sin(thm) * rE * 0.5, zE), () => {
        const p0 = R.pt(0, 0, zA);
        const e0 = R.pt(Math.cos(th0) * rE, Math.sin(th0) * rE, zE);
        const e1 = R.pt(Math.cos(th1) * rE, Math.sin(th1) * rE, zE);
        const em = R.pt(Math.cos(thm) * rE * 1.02, Math.sin(thm) * rE * 1.02, zE - 1.5);
        poly(g, P, [p0, e0, em, e1], i % 2 === 0 ? shade(col, P.cart ? 0 : 0.06) : col, P.cart ? shade(col, -0.14) : shade(col, -0.14), P.lw);
      }]);
    }
    gores.sort((x, y) => x[0] - y[0]);
    for (const q of gores) q[1]();
    /* 우산 살대 끝 장식 + 꼭지 */
    for (let i = 0; i < N; i++) {
      const th = i / N * TAU;
      if (!R.vis(h * Math.cos(th), h * Math.sin(th), rE + 1)) continue;
      const pm = R.pt(Math.cos(th) * rE, Math.sin(th) * rE, zE - 0.4);
      dot(g, P, pm[0], pm[1], 1.15, P.gold, 0.6);
    }
    const tp = R.pt(0, 0, zA + 1.2);
    blob(g, P, tp[0], tp[1] - 1.6, 2.2, 2.2, P.gold);
  };

  /* =========================================================
     15. 소나무 분재 — 돌 받침 위 옹기종기 가지를 뻗은 소나무
     ========================================================= */
  DRAW.bonsai = function (g, P, R, o) {
    groundShadow(g, P, R, 13, 5.2, 0.24);
    castShadow(g, P, R, -0.26, 0.26, -0.24, 0.24, 0.12, 0.1);
    /* 돌 받침 + 얕은 화분 */
    box(g, P, R, -0.3, 0.3, -0.26, 0.26, 0, 2.8, P.stoneDk);
    box(g, P, R, -0.24, 0.24, -0.2, 0.2, 2.8, 7.6, P.cart ? '#8f6a4c' : '#86705a');
    disc(g, P, R, 0, 0, 0.19, 7.4, P.soil, P.lw2);
    /* 구불구불한 줄기 — 아래에서 위로 원기둥대를 이어 */
    const seg = [[0, 0, 7.4, 0.075, -0.02, 0.01, 14.4], [-0.02, 0.01, 14.4, 0.06, 0.07, -0.01, 20.6], [0.07, -0.01, 20.6, 0.045, 0.02, 0.02, 26.6], [0.02, 0.02, 26.6, 0.032, -0.04, 0.0, 31.2]];
    for (const [a0, b0, z0, r0, a1, b1, z1] of seg) {
      const c0 = R.pt(a0, b0, z0), c1 = R.pt(a1, b1, z1);
      g.strokeStyle = P.cart ? P.ink : P.woodDark; g.lineWidth = r0 * RX * 2 + (P.cart ? 2.4 : 0); g.lineCap = 'round';
      g.beginPath(); g.moveTo(c0[0], c0[1]); g.lineTo(c1[0], c1[1]); g.stroke();
      if (!P.cart) { g.strokeStyle = shade(P.woodDark, 0.22); g.lineWidth = r0 * RX; g.beginPath(); g.moveTo(c0[0] - 0.8, c0[1]); g.lineTo(c1[0] - 0.8, c1[1]); g.stroke(); }
    }
    /* 가지 */
    const br = [[0.07, -0.01, 19.6, 0.2, 0.04, 21.4], [0.02, 0.02, 26, -0.2, -0.06, 28.2], [0.03, 0.0, 29.6, 0.15, 0.1, 31.4]];
    for (const [a0, b0, z0, a1, b1, z1] of br) { const p0 = R.pt(a0, b0, z0), p1 = R.pt(a1, b1, z1); line(g, p0[0], p0[1], p1[0], p1[1], P.woodDark, P.cart ? 2.0 : 1.6); }
    /* 잎 뭉치 (위로 갈수록 작게) — 뒤 → 앞 */
    const pads = [[-0.17, -0.06, 28.6, 7.4, 4.0], [0.2, 0.06, 21.8, 8.2, 4.2], [0.15, 0.1, 32.2, 6.6, 3.8], [0.0, -0.04, 34.2, 8.6, 4.4], [0.02, 0.06, 25.6, 5.2, 3.0]].map(([a, b, z, rx, ry]) => [R.depth(a, b, z), () => {
      const p = R.pt(a, b, z);
      blob(g, P, p[0], p[1], rx, ry, P.leaf);
      g.save(); g.fillStyle = P.cart ? 'rgba(255,255,255,.35)' : 'rgba(255,255,255,.2)';
      g.beginPath(); g.ellipse(p[0] - rx * 0.2, p[1] - ry * 0.42, rx * 0.55, ry * 0.3, -0.1, 0, TAU); g.fill(); g.restore();
      for (let k = 0; k < 4; k++) line(g, p[0] - rx * 0.6 + k * rx * 0.4, p[1] - ry * 0.2, p[0] - rx * 0.5 + k * rx * 0.4, p[1] - ry * 0.9, P.leafDk, 0.7);
    }]);
    pads.sort((x, y) => x[0] - y[0]);
    for (const q of pads) q[1]();
  };

  /* ---------- 반원 아치 밴드 (꽃 아치·무지개 아치 공용) ----------
     a–z 평면의 반타원 밴드를 b 방향 두께로 압출한다. 앞·뒤 원판면과 바깥/안쪽 곡면을
     월드 기준 가시성으로 판정해 그리므로, 어느 방향으로 회전해도 옳은 면만 보인다. */
  function archBand(g, P, R, A0, B0, A1, B1, zS, b0, b1, colors, opt) {
    const o = opt || {};
    const N = o.seg || 14;
    const arcPt = (A, B, t, b) => R.pt(A * Math.cos(t), b, zS + B * Math.sin(t));
    /* 바깥 곡면(테두리) — 앞뒤 원판면 뒤에 깔리도록 먼저 */
    for (let k = 0; k < N; k++) {
      const p0 = k / N * Math.PI, p1 = (k + 1) / N * Math.PI, pm = (p0 + p1) / 2;
      if (!R.vis(Math.cos(pm), 0, Math.sin(pm) * 0.7)) continue;
      const c = typeof colors === 'function' ? colors(k, 'rim') : colors.rim || P.cream;
      poly(g, P, [arcPt(A0, B0, p0, b1), arcPt(A0, B0, p1, b1), arcPt(A0, B0, p1, b0), arcPt(A0, B0, p0, b0)], c, P.cart ? shade(c, -0.16) : shade(c, -0.1), 0);
    }
    /* 앞(+b)/뒤(-b) 고리면 — 조각별 외곽선 대신 밴드 전체 윤곽선 하나로 깔끔하게 */
    for (const [face, bb, tone] of [['b+', b1, 0], ['b-', b0, -0.1]]) {
      if (!faceOf(R, face)) continue;
      for (let k = 0; k < N; k++) {
        const p0 = k / N * Math.PI, p1 = (k + 1) / N * Math.PI;
        const c0 = typeof colors === 'function' ? colors(k, 'face') : (colors.face || P.cream);
        const top = tone ? shade(c0, tone) : c0;
        poly(g, P, [arcPt(A0, B0, p0, bb), arcPt(A0, B0, p1, bb), arcPt(A1, B1, p1, bb), arcPt(A1, B1, p0, bb)],
          top, P.cart ? (o.cel === false ? null : shade(top, -0.16)) : shade(top, -0.1), 0);
      }
      if (o.outline !== false) {
        g.beginPath();
        for (let k = 0; k <= N; k++) { const p = arcPt(A0, B0, k / N * Math.PI, bb); if (k === 0) g.moveTo(p[0], p[1]); else g.lineTo(p[0], p[1]); }
        for (let k = N; k >= 0; k--) { const p = arcPt(A1, B1, k / N * Math.PI, bb); g.lineTo(p[0], p[1]); }
        g.closePath();
        g.strokeStyle = P.ink; g.lineWidth = o.lw === undefined ? P.lw : o.lw; g.lineJoin = 'round'; g.stroke();
      }
    }
  }
  /** 반원통 지붕(우체통·?) — a 축으로 뻗은 둥근 천판. 보이는 띠만 그리고 양 끝 반원 마감 */
  function vaultAlongA(g, P, R, a0, a1, b0, b1, zBase, capH, col, N) {
    const n = N || 6, bm = (b0 + b1) / 2, hw = (b1 - b0) / 2;
    const C = autoCols(P, col);
    for (let k = 0; k < n; k++) {
      const t0 = k / n * Math.PI, t1 = (k + 1) / n * Math.PI, tm = (t0 + t1) / 2;
      if (!R.vis(0, capH * Math.cos(tm), hw * Math.sin(tm))) continue;
      const bk0 = bm + hw * Math.cos(t0), zk0 = zBase + capH * Math.sin(t0);
      const bk1 = bm + hw * Math.cos(t1), zk1 = zBase + capH * Math.sin(t1);
      const face = tm > Math.PI / 2 ? C.sw : C.se;
      poly(g, P, [R.pt(a0, bk0, zk0), R.pt(a1, bk0, zk0), R.pt(a1, bk1, zk1), R.pt(a0, bk1, zk1)], shade(face, 0.1), face, C.lw);
    }
    for (const [fa, key] of [[a1, 'a+'], [a0, 'a-']]) {
      if (!faceOf(R, key)) continue;
      const pts = [R.pt(fa, bm + hw, zBase)];
      for (let k = 1; k < n; k++) { const t = k / n * Math.PI; pts.push(R.pt(fa, bm + hw * Math.cos(t), zBase + capH * Math.sin(t))); }
      pts.push(R.pt(fa, bm - hw, zBase));
      poly(g, P, pts, P.cart ? col : shade(col, -0.16), P.cart ? shade(col, -0.2) : shade(col, -0.25), C.lw);
    }
  }
  /** 4각 별 반짝임 */
  function star4(g, x, y, r, col, alpha) {
    g.save(); g.globalAlpha = alpha === undefined ? 1 : alpha; g.fillStyle = col;
    g.beginPath();
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 - Math.PI / 2; const rr2 = i % 2 === 0 ? r : r * 0.36; if (i === 0) g.moveTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2); else g.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2); }
    g.closePath(); g.fill(); g.restore();
  }

  /* =========================================================
     16. 꽃 아치 — 꽃덩굴이 타고 오른 하얀 정원 아치
     ========================================================= */
  DRAW.flower_arch = function (g, P, R, o) {
    groundShadow(g, P, R, 16, 6, 0.24);
    castShadow(g, P, R, -0.44, 0.44, -0.1, 0.1, 0.12, 0.1);
    const zS = 27;
    /* 두 기둥 (흰 나무 기둥 + 돌 주춧돌) */
    const posts = [[-0.4, -1], [0.4, 1]].map(([pa, s]) => [R.depth(pa, 0, 14), () => {
      box(g, P, R, pa - 0.1, pa + 0.1, -0.12, 0.12, 0, 2.8, P.stoneDk);
      box(g, P, R, pa - 0.075, pa + 0.075, -0.08, 0.08, 2.8, zS, P.cart ? '#fffaf0' : '#fbf4e4');
      for (const f of ['b+', 'b-']) { if (faceOf(R, f)) grain(g, P, R, f, pa - 0.05, pa + 0.05, fc(f, pa - 0.075, pa + 0.075, -0.08, 0.08), 12, shade(P.cream, -0.16), 0.8); }
    }]);
    posts.sort((x, y) => x[0] - y[0]); for (const q of posts) q[1]();
    /* 반원 아치 밴드 — 카툰에서도 흰 살이 보이도록 두툼하게 */
    archBand(g, P, R, 0.48, 18.2, 0.27, 8.6, zS, -0.065, 0.065, { face: P.cart ? '#fffaf0' : '#fdf7e8', rim: P.cart ? '#f3e6cf' : '#efe2c8' }, { seg: 12, lw: P.cart ? 1.05 : 0.7 });
    /* 꽃덩굴 — 아치 위와 기둥에 꽃·잎 */
    const spots = [[-0.4, 0.03, 22.5, P.pink], [-0.38, 0.04, 30.5, P.yellow], [-0.2, 0.05, 39.2, P.pink], [0.02, 0.05, 42.8, P.yellow], [0.24, 0.05, 38.4, P.pink], [0.39, 0.04, 30.2, P.purple], [0.4, 0.03, 21.6, P.yellow], [-0.44, 0.02, 14.4, P.purple], [0.44, 0.02, 12.8, P.pink]];
    for (const [a, b, z, c] of spots) {
      const p = R.pt(a, b, z);
      leaves(g, P, p[0] - 1.6, p[1] + 2.2, 2.5, P.leaf);
      floret(g, P, p[0], p[1], 2.9, c);
    }
  };

  /* =========================================================
     17. 등나무 쉼터 — 네 기둥 위 격자 시렁 + 보랏빛 등나무 꽃
     ========================================================= */
  DRAW.pergola = function (g, P, R, o) {
    groundShadow(g, P, R, 19, 7, 0.22);
    castShadow(g, P, R, -0.36, 0.36, -0.36, 0.36, 0.14, 0.1);
    const parts = [];
    /* 기둥 4개 */
    for (const [a, b] of [[-0.32, -0.32], [0.32, -0.32], [0.32, 0.32], [-0.32, 0.32]]) {
      parts.push([R.depth(a, b, 15), () => {
        box(g, P, R, a - 0.045, a + 0.045, b - 0.045, b + 0.045, 0, 29, P.wood);
        box(g, P, R, a - 0.045, a + 0.045, b - 0.045, b + 0.045, 0, 1.8, P.stoneDk);
      }]);
    }
    /* 위 두 겹 시렁: 테두리 보 + 격자 살 */
    parts.push([R.depth(0, 0, 32), () => {
      box(g, P, R, -0.4, 0.4, -0.36, -0.28, 29, 31.6, P.woodDark);
      box(g, P, R, -0.4, 0.4, 0.28, 0.36, 29, 31.6, P.woodDark);
      box(g, P, R, -0.4, -0.32, -0.3, 0.3, 29, 31.6, P.woodDark);
      box(g, P, R, 0.32, 0.4, -0.3, 0.3, 29, 31.6, P.woodDark);
      for (let i = -3; i <= 3; i++) box(g, P, R, i * 0.1 - 0.022, i * 0.1 + 0.022, -0.38, 0.38, 31.6, 33.2, P.woodLite);
      for (const b of [-0.3, 0, 0.3]) box(g, P, R, -0.4, 0.4, b - 0.02, b + 0.02, 33.2, 34.2, P.wood);
    }]);
    /* 등나무 잎 + 늘어진 보라 꽃송이 */
    const vines = [[-0.3, -0.3, 34.6, P.purple], [-0.1, 0.2, 35.2, '#c2a6f0'], [0.12, -0.2, 35.4, P.purple], [0.3, 0.14, 34.6, '#c2a6f0'], [0.02, 0.02, 36.0, '#8f6ed6'], [-0.24, 0.26, 30.8, P.purple], [0.26, -0.26, 30.4, '#c2a6f0']].map(([a, b, z, c]) => [R.depth(a, b, z), () => {
      const p = R.pt(a, b, z);
      for (let k = 0; k < 3; k++) { g.fillStyle = k === 1 ? P.leaf : P.leafDk; g.beginPath(); g.ellipse(p[0] + (k - 1) * 4.4, p[1] - 1.4 + (k % 2) * 1.6, 3.4, 1.9, (k - 1) * 0.4, 0, TAU); g.fill(); if (P.cart) { g.strokeStyle = P.ink; g.lineWidth = 0.8; g.stroke(); } }
      /* 꽃송이 — 작은 꽃이 아래로 주렁주렁 */
      for (let k = 0; k < 4; k++) {
        const cx2 = p[0] + (k % 2 ? 1.6 : -1.4), cy2 = p[1] + 2.2 + k * 2.0;
        dot(g, P, cx2, cy2, 1.5, k % 2 ? '#c2a6f0' : c, P.cart ? 0.7 : 0.5);
      }
    }]);
    vines.sort((x, y) => x[0] - y[0]);
    parts.sort((x, y) => x[0] - y[0]);
    for (const q of parts) q[1]();
    for (const q of vines) q[1]();
  };

  /* =========================================================
     18. 토끼 석상 — 긴 귀를 쫑긋 세운 돌 토끼 조각상 (방향 회전)
     ========================================================= */
  DRAW.bunny_statue = function (g, P, R, o) {
    groundShadow(g, P, R, 11, 4.6, 0.24);
    castShadow(g, P, R, -0.22, 0.22, -0.22, 0.22, 0.12, 0.11);
    /* 돌 받침대 (2단) */
    box(g, P, R, -0.25, 0.25, -0.25, 0.25, 0, 2.6, P.stoneDk);
    box(g, P, R, -0.21, 0.21, -0.21, 0.21, 2.6, 5.4, P.stone);
    /* 토끼는 로컬 +a 앞쪽을 바라본다 — 회전하면 앞모습/옆모습/뒷모습이 바뀐다 */
    const fd = 0.16;
    /* 꼬리 (뒤) — 뒤를 볼 때 보인다 */
    const tail = R.pt(-fd - 0.04, 0.04, 9.6);
    blob(g, P, tail[0], tail[1], 2.7, 2.6, P.white);
    /* 몸통 */
    const body = R.pt(0, 0, 12.2);
    blob(g, P, body[0], body[1], 6.0, 7.0, P.marble);
    /* 앞발 두 개 (앞쪽 +a) */
    for (const sb of [-0.09, 0.09]) {
      const pp = R.pt(fd - 0.02, sb, 6.6);
      blob(g, P, pp[0], pp[1], 1.9, 2.7, P.marble, { lw: P.lw2 });
    }
    /* 머리 */
    const head = R.pt(fd, 0, 20.8);
    blob(g, P, head[0], head[1], 4.9, 4.6, P.marble);
    /* 귀 두 개 — 살짝 뒤로 젖힌 긴 타원 */
    for (const sb of [-0.075, 0.075]) {
      const e0 = R.pt(fd - 0.03, sb * 1.1, 26.6);
      blob(g, P, e0[0], e0[1], 1.9, 6.3, P.marble);
      g.fillStyle = P.cart ? '#f4c9c1' : 'rgba(214,150,150,.55)'; g.beginPath(); g.ellipse(e0[0], e0[1] + 0.8, 0.82, 4.1, 0, 0, TAU); g.fill();
    }
    /* 얼굴 — +a 면이 보일 때만 (세리프 없는 돌조각 얼굴) */
    if (faceOf(R, 'a+')) {
      const f0 = R.pt(0, 0, 0), f1 = R.pt(0.1, 0, 0);
      const fx = f1[0] - f0[0], fy = f1[1] - f0[1], fl = Math.hypot(fx, fy) || 1;
      const ux = fx / fl, uy = fy / fl, px2 = -uy, py2 = ux;
      const ex = head[0] + ux * 2.0, ey = head[1] + uy * 2.0;
      g.fillStyle = P.stoneDk;
      g.beginPath(); g.arc(ex - px2 * 1.5, ey - py2 * 1.5 - 0.2, 0.8, 0, TAU); g.arc(ex + px2 * 1.5, ey + py2 * 1.5 - 0.2, 0.8, 0, TAU); g.fill();
      dot(g, P, ex + ux * 1.5, ey + uy * 1.5 + 0.3, 1.15, P.pink, 0.5);
      line(g, ex + ux * 1.1, ey + uy * 1.1 + 1.2, ex - px2 * 0.9 + ux * 0.9, ey - py2 * 0.9 + uy * 0.9 + 1.8, P.stoneDk, 0.7);
      line(g, ex + ux * 1.1, ey + uy * 1.1 + 1.2, ex + px2 * 0.9 + ux * 0.9, ey + py2 * 0.9 + uy * 0.9 + 1.8, P.stoneDk, 0.7);
    } else {
      /* 뒤통수 — 목덜미의 작은 꽃 한 송이 */
      const nk = R.pt(-fd * 0.9, 0, 17.2);
      floret(g, P, nk[0], nk[1], 2.1, P.pink);
    }
    /* 목에 두른 작은 꽃 목걸이 */
    const nk2 = R.pt(fd * 0.7, 0, 17.0);
    floret(g, P, nk2[0], nk2[1], 2.0, P.pink);
  };

  /* =========================================================
     19. 포롱 우체통 — 기둥 위 빨간 우체통 · 둥근 천판 · 편지 슬롯
     ========================================================= */
  DRAW.mailbox = function (g, P, R, o) {
    groundShadow(g, P, R, 10, 4.2, 0.22);
    castShadow(g, P, R, -0.08, 0.08, -0.08, 0.08, 0.13, 0.1);
    /* 돌 기단 + 나무 기둥 */
    cyl(g, P, R, 0, 0, 0.16, 0.13, 0, 2.6, P.stoneDk);
    box(g, P, R, -0.055, 0.055, -0.055, 0.055, 2.6, 22.4, P.woodDark);
    /* 우체통 몸통 (빨강) */
    box(g, P, R, -0.25, 0.25, -0.15, 0.15, 22.4, 34.4, P.red);
    /* 둥근 천판 (a 축 반원통) */
    vaultAlongA(g, P, R, -0.27, 0.27, -0.16, 0.16, 34.4, 5.8, P.red, 6);
    /* 슬롯 + 편지 — 보이는 긴 면마다 */
    for (const f of ['b+', 'b-']) {
      const side = faceOf(R, f); if (!side) continue;
      const c = fpt(R, f, 0, fc(f, -0.25, 0.25, -0.15, 0.15), 29.6);
      g.fillStyle = 'rgba(40,24,18,.92)';
      g.beginPath(); if (g.roundRect) g.roundRect(c[0] - 4.6, c[1] - 1.5, 9.2, 3.0, 1.3); else g.rect(c[0] - 4.6, c[1] - 1.5, 9.2, 3.0); g.fill();
      /* 살짝 내민 봉투 */
      g.fillStyle = P.cream; g.beginPath(); g.moveTo(c[0] - 2.6, c[1] - 1.2); g.lineTo(c[0] + 2.6, c[1] - 1.2); g.lineTo(c[0] + 1.8, c[1] - 3.6); g.lineTo(c[0] - 1.8, c[1] - 3.6); g.closePath(); g.fill();
      g.strokeStyle = P.cart ? P.ink : P.redDk; g.lineWidth = 0.7; g.stroke();
      /* 문 손잡이 */
      dot(g, P, c[0] + 6.8, c[1] + 2.2, 1.0, P.gold, 0.6);
    }
    /* 옆면(짧은 면) — 하트 문장 */
    for (const f of ['a+', 'a-']) {
      if (!faceOf(R, f)) continue;
      const c = fpt(R, f, 0, fc(f, -0.25, 0.25, -0.15, 0.15), 29.4);
      g.fillStyle = P.cream; g.beginPath();
      g.moveTo(c[0], c[1] + 2.2);
      g.bezierCurveTo(c[0] - 4.4, c[1] - 0.8, c[0] - 2.2, c[1] - 3.6, c[0], c[1] - 1.4);
      g.bezierCurveTo(c[0] + 2.2, c[1] - 3.6, c[0] + 4.4, c[1] - 0.8, c[0], c[1] + 2.2);
      g.fill();
    }
    /* 편지 깃발 (옆에 달린 노란 깃) */
    const fp = faceOf(R, 'b+') ? fpt(R, 'b+', 0.2, 0.15, 33.2) : fpt(R, 'b-', -0.2, -0.15, 33.2);
    line(g, fp[0], fp[1], fp[0] + 3.4, fp[1] - 2.6, P.woodDark, 1.3);
    poly(g, P, [[fp[0] + 3.4, fp[1] - 2.6], [fp[0] + 6.6, fp[1] - 3.4], [fp[0] + 6.4, fp[1] - 0.4], [fp[0] + 3.4, fp[1] - 0.2]], P.gold, P.cart ? shade(P.gold, -0.16) : shade(P.gold, -0.2), P.lw2);
  };

  /* =========================================================
     20. 정원 시계탑 — 둥근 문자판이 달린 작은 정원 시계 기둥 (시곗바늘 실시간)
     ========================================================= */
  DRAW.clock_post = function (g, P, R, o) {
    groundShadow(g, P, R, 12, 4.8, 0.24);
    castShadow(g, P, R, -0.25, 0.25, -0.25, 0.25, 0.13, 0.1);
    /* 돌 기단 + 나무 기둥 + 장식 링 */
    box(g, P, R, -0.22, 0.22, -0.22, 0.22, 0, 2.8, P.stoneDk);
    box(g, P, R, -0.075, 0.075, -0.075, 0.075, 2.8, 25, P.woodDark);
    box(g, P, R, -0.12, 0.12, -0.12, 0.12, 12, 14.6, P.wood);
    /* 시계 몸통 (네 면 모두 문자판) */
    const z0 = 25, z1 = 40, s = 0.27;
    box(g, P, R, -s, s, -s, s, z0, z1, P.wood);
    box(g, P, R, -s - 0.04, s + 0.04, -s - 0.04, s + 0.04, z1, z1 + 2.4, P.woodDark);
    /* 지붕 + 꼭지 */
    cyl(g, P, R, 0, 0, 0.32, 0, z1 + 2.4, z1 + 9.6, P.red);
    const tp = R.pt(0, 0, z1 + 9.6);
    blob(g, P, tp[0], tp[1] - 1.4, 2.0, 2.0, P.gold);
    /* 문자판 — 보이는 두 면에 각각 그린다 */
    const now = (o.now || Date.now()) / 1000;
    for (const f of ['a+', 'a-', 'b+', 'b-']) {
      const side = faceOf(R, f); if (!side) continue;
      const c = fpt(R, f, 0, fc(f, -s, s, -s, s), (z0 + z1) / 2);
      g.beginPath(); g.arc(c[0], c[1], 6.6, 0, TAU);
      g.fillStyle = P.cart ? P.gold : P.gold; g.fill(); g.strokeStyle = P.ink; g.lineWidth = P.lw; g.stroke();
      g.beginPath(); g.arc(c[0], c[1], 5.2, 0, TAU);
      g.fillStyle = P.cream; g.fill(); g.strokeStyle = P.cart ? P.ink : 'rgba(90,64,38,.6)'; g.lineWidth = 0.7; g.stroke();
      /* 눈금 12개 */
      g.strokeStyle = '#5a3a20'; g.lineWidth = 0.7;
      for (let k = 0; k < 12; k++) { const a = k * TAU / 12; g.beginPath(); g.moveTo(c[0] + Math.cos(a) * 4.0, c[1] + Math.sin(a) * 4.0); g.lineTo(c[0] + Math.cos(a) * 4.7, c[1] + Math.sin(a) * 4.7); g.stroke(); }
      /* 시침·분침 */
      const ah = now / 3600 * TAU - Math.PI / 2, am = now / 60 * TAU - Math.PI / 2;
      g.strokeStyle = '#3c2410'; g.lineCap = 'round';
      g.lineWidth = 1.5; g.beginPath(); g.moveTo(c[0], c[1]); g.lineTo(c[0] + Math.cos(ah) * 2.7, c[1] + Math.sin(ah) * 2.7); g.stroke();
      g.lineWidth = 1.0; g.beginPath(); g.moveTo(c[0], c[1]); g.lineTo(c[0] + Math.cos(am) * 3.9, c[1] + Math.sin(am) * 3.9); g.stroke();
      dot(g, P, c[0], c[1], 0.9, P.gold, 0);
    }
  };

  /* =========================================================
     21. 연꽃 연못 — 돌 테두리 작은 연못 · 연잎 · 연꽃
     ========================================================= */
  DRAW.pond_mini = function (g, P, R, o) {
    groundShadow(g, P, R, 18, 6.8, 0.2);
    castShadow(g, P, R, -0.5, 0.5, -0.5, 0.5, 0.04, 0.08);
    /* 돌 테두리 링 (넓은 물면이 보이도록 얇게) */
    cyl(g, P, R, 0, 0, 0.53, 0.52, 0, 2.8, P.stone);
    disc(g, P, R, 0, 0, 0.455, 2.7, P.water, P.lw2);
    /* 물결 하이라이트 */
    const wc = R.pt(0, 0, 2.7);
    g.save(); g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 1; g.lineCap = 'round';
    g.beginPath(); g.ellipse(wc[0] - 1.5, wc[1] - 0.4, 6.4, 2.0, 0, 0.25, Math.PI * 1.05); g.stroke();
    g.beginPath(); g.ellipse(wc[0] + 3.0, wc[1] + 1.0, 3.0, 1.0, 0, 0, Math.PI); g.stroke();
    g.restore();
    /* 연잎 3장 + 연꽃 */
    const pads = [[-0.14, 0.08, 0.15, P.leaf], [0.17, 0.05, 0.12, P.leafDk], [0.02, -0.18, 0.11, P.leafLt]].map(([a, b, r, c]) => [R.depth(a, b, 2.8), () => {
      const p = R.pt(a, b, 2.85);
      g.beginPath(); g.ellipse(p[0], p[1], r * RX, r * RY, 0, 0.35, TAU + 0.35); g.closePath();
      g.fillStyle = c; g.fill(); g.strokeStyle = P.ink; g.lineWidth = P.lw; g.stroke();
      g.strokeStyle = P.cart ? P.leafDk : 'rgba(70,110,70,.5)'; g.lineWidth = 0.7;
      for (let k = 0; k < 4; k++) { const an = k * 1.4 + 0.4; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0] + Math.cos(an) * r * RX * 0.8, p[1] + Math.sin(an) * r * RY * 0.8); g.stroke(); }
    }]);
    pads.sort((x, y) => x[0] - y[0]); for (const q of pads) q[1]();
    /* 연꽃 — 위로 솟은 꽃잎 6장 */
    const fp = R.pt(-0.12, 0.06, 4.6);
    for (let k = 0; k < 6; k++) {
      const an = k * TAU / 6 - Math.PI / 2;
      g.beginPath(); g.ellipse(fp[0] + Math.cos(an) * 2.4, fp[1] + Math.sin(an) * 1.6, 1.5, 2.9, an + Math.PI / 2, 0, TAU);
      g.fillStyle = k % 2 ? P.pink : P.pinkDk; g.fill(); g.strokeStyle = P.ink; g.lineWidth = 0.6; g.stroke();
    }
    dot(g, P, fp[0], fp[1] - 0.6, 1.5, P.yellow, 0.6);
    /* 테두리 위 작은 조약돌 4개 (테두리를 따라) + 부들 2대 */
    for (const [a, b] of [[-0.36, -0.33], [0.38, -0.26], [0.36, 0.34], [-0.38, 0.3]]) {
      const p = R.pt(a, b, 3.0);
      blob(g, P, p[0], p[1], 2.4, 1.6, P.stoneLt, { lw: P.lw2 });
    }
    for (const [a, b, h] of [[0.16, -0.4, 11], [0.25, -0.36, 8.6]]) {
      const p = R.pt(a, b, 2.8);
      line(g, p[0], p[1], p[0] + 0.5, p[1] - h, P.cart ? P.leafDk : '#5f8a46', 1.2);
      g.beginPath(); g.ellipse(p[0] + 0.5, p[1] - h - 1.0, 1.25, 2.6, 0, 0, TAU); g.fillStyle = P.cart ? '#8f5c2e' : '#8a5a36'; g.fill(); g.strokeStyle = P.ink; g.lineWidth = 0.6; g.stroke();
    }
  };

  /* =========================================================
     22. 정원 그네 — 나무 기둥에 매단 흔들흔들 그네 (좌우 흔들림 애니)
     ========================================================= */
  DRAW.swing = function (g, P, R, o) {
    groundShadow(g, P, R, 17, 6.4, 0.22);
    castShadow(g, P, R, -0.42, 0.42, -0.1, 0.1, 0.14, 0.1);
    /* 두 기둥 + 상단 보 */
    for (const pa of [-0.4, 0.4]) {
      box(g, P, R, pa - 0.055, pa + 0.055, -0.055, 0.055, 0, 35, P.wood);
      box(g, P, R, pa - 0.09, pa + 0.09, -0.09, 0.09, 0, 2.2, P.stoneDk);
      /* 비스듬 버팀대 (화면상 선) */
      const s0 = R.pt(pa + (pa > 0 ? 0.16 : -0.16), 0, 0), s1 = R.pt(pa * 0.82, 0, 27);
      line(g, s0[0], s0[1], s1[0], s1[1], P.woodDark, 2.0);
    }
    box(g, P, R, -0.45, 0.45, -0.06, 0.06, 33.6, 36.6, P.woodDark);
    /* 그네 줄 + 좌석 — a 축으로 흔들린다 */
    const sw = Math.sin(o.t * 1.5 + R.sx * 0.02) * 0.07;
    const beamL = R.pt(-0.17, 0, 34.6), beamR = R.pt(0.17, 0, 34.6);
    const scr = R.pt(-0.17 + sw, 0, 13.6), scl = R.pt(0.17 + sw, 0, 13.6);
    g.strokeStyle = P.cart ? P.ink : P.metalDk; g.lineWidth = 1.3; g.lineCap = 'round';
    g.beginPath(); g.moveTo(beamL[0], beamL[1]); g.lineTo(scr[0], scr[1]); g.moveTo(beamR[0], beamR[1]); g.lineTo(scl[0], scl[1]); g.stroke();
    box(g, P, R, -0.23 + sw, 0.23 + sw, -0.1, 0.1, 11.8, 14.2, P.woodLite);
    for (const f of ['b+', 'b-']) { if (faceOf(R, f)) grain(g, P, R, f, -0.2 + sw, 0.2 + sw, fc(f, -0.23 + sw, 0.23 + sw, -0.1, 0.1), 13, P.woodDark, 0.6); }
  };

  /* =========================================================
     23. 나무 해먹 — 두 나무 기둥 사이에 느긋하게 매단 해먹
     ========================================================= */
  DRAW.hammock = function (g, P, R, o) {
    groundShadow(g, P, R, 18, 6, 0.2);
    castShadow(g, P, R, -0.44, 0.44, -0.1, 0.1, 0.13, 0.1);
    const parts = [];
    for (const pa of [-0.44, 0.42]) {
      parts.push([R.depth(pa, 0, 15), () => {
        cyl(g, P, R, pa, 0, 0.085, 0.065, 0, 29, P.woodDark);
        const tp = R.pt(pa, 0, 29);
        blob(g, P, tp[0], tp[1] - 1.2, 2.6, 2.4, P.wood);
        line(g, tp[0], tp[1] + 3, tp[0], tp[1] + 9, P.metalDk, 1.3);
      }]);
    }
    /* 해먹 천 — 양 끝 z 25, 가운데 z 15 로 처지는 곡면 */
    parts.push([R.depth(0, 0, 16), () => {
      const N = 8, a0 = -0.4, a1 = 0.4, W = 0.3;
      const zAt = (s) => 25.4 - Math.sin(s * Math.PI) * 10.4;
      for (let k = 0; k < N; k++) {
        const s0 = k / N, s1 = (k + 1) / N;
        const aa0 = a0 + (a1 - a0) * s0, aa1 = a0 + (a1 - a0) * s1;
        const z0 = zAt(s0), z1 = zAt(s1);
        const col = k % 2 === 0 ? P.cream : (P.cart ? '#f3c9d2' : '#f1d3da');
        poly(g, P, [R.pt(aa0, -W, z0), R.pt(aa1, -W, z1), R.pt(aa1, W, z1), R.pt(aa0, W, z0)], col, P.cart ? shade(col, -0.1) : shade(col, -0.14), P.lw);
      }
      /* 등줄 띠 (빨간 줄) */
      g.strokeStyle = P.red; g.lineWidth = 1.2; g.lineCap = 'round';
      g.beginPath();
      for (let k = 0; k <= N; k++) { const s = k / N; const p = R.pt(a0 + (a1 - a0) * s, 0, zAt(s) + 0.2); if (k === 0) g.moveTo(p[0], p[1]); else g.lineTo(p[0], p[1]); }
      g.stroke();
      /* 양 끝 매듭끈 — 기둥에 감긴 고리까지 */
      for (const s of [0, 1]) {
        const aa = a0 + (a1 - a0) * s, p = R.pt(aa, 0, zAt(s));
        line(g, p[0] - W * 9, p[1] - 1.6, p[0] + W * 9, p[1] - 1.6, P.woodDark, 1.6);
        line(g, p[0], p[1], p[0], p[1] - 3.6, P.metalDk, 1.3);
      }
    }]);
    parts.sort((x, y) => x[0] - y[0]); for (const q of parts) q[1]();
  };

  /* =========================================================
     24. 미니 풍차 — 바람에 슁글슁글 도는 작은 풍차
     ========================================================= */
  DRAW.windmill = function (g, P, R, o) {
    groundShadow(g, P, R, 12, 4.8, 0.22);
    castShadow(g, P, R, -0.2, 0.2, -0.2, 0.2, 0.15, 0.1);
    const bladesFace = faceOf(R, 'a+');       // 날개는 로컬 +a 면에 달린다
    const hubA = 0.2, hubZ = 27.5;
    const hub = R.pt(hubA + 0.04, 0, hubZ);
    const drawBlades = () => {
      g.save(); g.translate(hub[0], hub[1]); g.rotate(o.t * 1.15 + R.sx * 0.1);
      for (let i = 0; i < 4; i++) {
        g.rotate(Math.PI / 2);
        g.beginPath(); if (g.roundRect) g.roundRect(1.4, -2.0, 11.5, 4.0, 1.8); else g.rect(1.4, -2.0, 11.5, 4.0);
        g.fillStyle = i % 2 ? P.cream : P.woodLite; g.fill();
        g.strokeStyle = P.cart ? P.ink : P.woodDark; g.lineWidth = P.cart ? 1.3 : 1.0; g.stroke();
        line(g, 3.4, 0, 11.4, 0, P.cart ? P.woodDark : 'rgba(120,80,42,.45)', 0.7);
      }
      g.beginPath(); g.arc(0, 0, 2.3, 0, TAU); g.fillStyle = P.gold; g.fill(); g.strokeStyle = P.ink; g.lineWidth = P.cart ? 1.2 : 0.8; g.stroke();
      g.restore();
    };
    if (!bladesFace) drawBlades();            // 뒷면을 볼 때는 탑 뒤에 깔린다
    /* 돌 기단 + 사다리꼴 탑 */
    cyl(g, P, R, 0, 0, 0.3, 0.27, 0, 4.6, P.stoneDk);
    cyl(g, P, R, 0, 0, 0.26, 0.17, 4.6, 27.6, P.cart ? '#fff6e2' : '#f8f0de');
    /* 벽 줄눈 2겹 */
    for (const z of [11.5, 18.5]) { const r = 0.26 + (0.17 - 0.26) * (z - 4.6) / 23; const c = R.pt(0, 0, z); g.save(); g.strokeStyle = P.cart ? P.ink : 'rgba(150,120,86,.4)'; g.lineWidth = P.cart ? 0.9 : 0.6; g.beginPath(); g.ellipse(c[0], c[1], r * RX, r * RY, 0, 0, Math.PI); g.stroke(); g.restore(); }
    /* 문 + 파란 창 — 카메라 쪽 월드 방향에 그린다 */
    const cl = camLocal(R);
    const doorD = R.pt(cl[0] * 0.255, cl[1] * 0.255, 4.6);
    g.beginPath(); if (g.roundRect) g.roundRect(doorD[0] - 2.6, doorD[1] - 7.6, 5.2, 7.6, 2.4); else g.rect(doorD[0] - 2.6, doorD[1] - 7.6, 5.2, 7.6);
    g.fillStyle = P.woodDark; g.fill(); g.strokeStyle = P.ink; g.lineWidth = P.lw; g.stroke();
    const winD = R.pt(cl[0] * 0.215, cl[1] * 0.215, 15.5);
    g.beginPath(); g.arc(winD[0], winD[1], 2.0, 0, TAU); g.fillStyle = P.cart ? P.blue : P.glassDk; g.fill(); g.strokeStyle = P.ink; g.lineWidth = P.lw2; g.stroke();
    /* 빨간 원뿔 지붕 + 꼭지 */
    cyl(g, P, R, 0, 0, 0.24, 0, 27.6, 34.6, P.red);
    const tp = R.pt(0, 0, 34.6);
    blob(g, P, tp[0], tp[1] - 1.3, 1.8, 1.8, P.gold);
    if (bladesFace) drawBlades();
  };
  /** 카메라를 향하는 월드 대각선(+u,+v) 방향을 로컬 (a,b) 단위 벡터로 */
  function camLocal(R) {
    const s = Math.SQRT1_2;
    switch (R.rot) { case 0: return [s, s]; case 1: return [s, -s]; case 2: return [-s, -s]; default: return [-s, s]; }
  }

  /* =========================================================
     25. 꽃분수 — 물이 찰랑이는 작은 돌 분수
     ========================================================= */
  DRAW.fountain = function (g, P, R, o) {
    groundShadow(g, P, R, 19, 7, 0.24);
    castShadow(g, P, R, -0.5, 0.5, -0.5, 0.5, 0.05, 0.08);
    /* 아래 큰 물그릇 + 테두리 */
    cyl(g, P, R, 0, 0, 0.52, 0.55, 0, 7.2, P.stone);
    cyl(g, P, R, 0, 0, 0.56, 0.54, 7.2, 9.0, P.stoneLt);
    disc(g, P, R, 0, 0, 0.46, 8.6, P.water, P.lw2);
    /* 물결 링 */
    const wc = R.pt(0, 0, 8.7);
    g.save(); g.strokeStyle = 'rgba(255,255,255,.62)'; g.lineWidth = 1;
    g.beginPath(); g.ellipse(wc[0], wc[1], 5.2, 2.6, 0, 0.2, Math.PI * 1.2); g.stroke();
    g.beginPath(); g.ellipse(wc[0], wc[1], 2.6, 1.3, 0, 0, TAU); g.stroke(); g.restore();
    /* 가운데 기둥 + 위 작은 그릇 */
    cyl(g, P, R, 0, 0, 0.14, 0.09, 8.4, 18.6, P.stone);
    cyl(g, P, R, 0, 0, 0.09, 0.27, 18.6, 20.8, P.stoneLt);
    disc(g, P, R, 0, 0, 0.21, 21.0, P.water, P.lw2);
    cyl(g, P, R, 0, 0, 0.045, 0.03, 21, 24.2, P.gold);
    /* 꼭대기 물줄기 + 떨어지는 물방울 (애니) */
    const tp = R.pt(0, 0, 24.4);
    for (let i = 0; i < 6; i++) {
      const k = ((o.t * 0.85 + i / 6) % 1);
      const ang = i * 1.05 + 0.3;
      const rr2 = 0.08 + k * 0.3;
      const p = R.pt(Math.cos(ang) * rr2, Math.sin(ang) * rr2, 24.4 + Math.sin(k * Math.PI) * 4.6 - k * k * 11);
      g.fillStyle = 'rgba(212,243,255,' + (0.92 * (1 - k * 0.6)) + ')';
      g.beginPath(); g.arc(p[0], p[1], 1.25, 0, TAU); g.fill();
    }
    dot(g, P, tp[0], tp[1] - 0.6, 1.5, P.waterLt, 0.5);
    /* 테두리 위 꽃 4송이 (회전하면 같이 돈다) */
    for (const [a, b, c] of [[0.42, 0.2, P.pink], [-0.42, -0.16, P.yellow], [0.16, -0.42, P.purple], [-0.2, 0.42, P.coral]]) {
      const p = R.pt(a, b, 9.4);
      leaves(g, P, p[0] - 1.4, p[1] + 1.6, 2.0, P.leaf);
      floret(g, P, p[0], p[1], 2.5, c);
    }
  };

  /* =========================================================
     26. 돌 화덕 — 장작불이 타닥타닥 타오르는 돌 화덕 (켜짐/꺼짐)
     ========================================================= */
  DRAW.campfire = function (g, P, R, o) {
    const on = !o.off;
    groundShadow(g, P, R, 14, 5.4, 0.26);
    castShadow(g, P, R, -0.32, 0.32, -0.32, 0.32, 0.07, 0.09);
    if (on) glow(g, R.sx, R.cy - 8, 28, '255,170,70', 0.34 + Math.sin(o.t * 7 + R.sx) * 0.05);
    /* 화덕 바닥 재 */
    disc(g, P, R, 0, 0, 0.23, 0.9, P.cart ? '#6a5a50' : '#6f6258', P.lw2);
    /* 돌 7개 둘레 (뒤 → 앞) */
    const N = 7;
    const st = [];
    for (let i = 0; i < N; i++) { const an = i / N * TAU + 0.3; const a = Math.cos(an) * 0.32, b = Math.sin(an) * 0.32; st.push([R.depth(a, b, 1), () => { const p = R.pt(a, b, 2.2); blob(g, P, p[0], p[1], 3.9, 2.8, P.stone); g.strokeStyle = P.stoneDk; g.lineWidth = 0.6; g.beginPath(); g.moveTo(p[0] - 1.6, p[1] + 0.4); g.lineTo(p[0] + 1.6, p[1] - 0.4); g.stroke(); }]); }
    st.sort((x, y) => x[0] - y[0]); for (const q of st) q[1]();
    /* 장작 3개 — 가운데서 교차 */
    for (const [a0, b0, a1, b1, c] of [[-0.2, -0.05, 0.16, 0.08, P.woodDark], [-0.16, 0.1, 0.18, -0.08, P.wood], [0.0, -0.17, 0.02, 0.16, P.woodDeep]]) {
      const p0 = R.pt(a0, b0, 2.0), p1 = R.pt(a1, b1, 2.0);
      line(g, p0[0], p0[1], p1[0], p1[1], P.cart ? P.ink : c, P.cart ? 5.2 : 4.4);
      line(g, p0[0], p0[1], p1[0], p1[1], c, 2.8);
      line(g, p0[0] - 0.4, p0[1] - 0.6, p1[0] - 0.4, p1[1] - 0.6, P.cart ? 'rgba(255,255,255,.4)' : shade(c, 0.25), 0.8);
    }
    if (on) {
      const c = R.pt(0, 0, 4.2);
      const fl = Math.sin(o.t * 7 + R.sx) * 1.6;
      /* 바깥 불꽃 + 안쪽 노란 불꽃 + 심지 */
      g.beginPath(); g.moveTo(c[0] - 5.4, c[1]); g.quadraticCurveTo(c[0] - 8.2, c[1] - 8, c[0] - 1.0 + fl * 0.4, c[1] - 18.6); g.quadraticCurveTo(c[0] + 3.0, c[1] - 11, c[0] + 4.6, c[1] - 13.4); g.quadraticCurveTo(c[0] + 8.2, c[1] - 6.4, c[0] + 4.8, c[1]); g.closePath();
      g.fillStyle = P.cart ? '#ff8a4a' : '#f47a32'; g.fill(); g.strokeStyle = P.ink; g.lineWidth = P.lw; g.stroke();
      g.beginPath(); g.moveTo(c[0] - 3.2, c[1]); g.quadraticCurveTo(c[0] - 3.6, c[1] - 6.4, c[0] + 0.6 + fl * 0.3, c[1] - 11.4); g.quadraticCurveTo(c[0] + 4.4, c[1] - 6.2, c[0] + 2.6, c[1]); g.closePath();
      g.fillStyle = P.flameLt; g.fill(); g.strokeStyle = P.ink; g.lineWidth = P.lw2; g.stroke();
      g.fillStyle = '#fff6cf'; g.beginPath(); g.ellipse(c[0] + 0.2, c[1] - 3.6, 1.5, 3.2, 0, 0, TAU); g.fill();
      /* 튀는 불티 */
      for (let i = 0; i < 4; i++) { const ph = ((o.t * 0.9 + i / 4) % 1); g.fillStyle = 'rgba(255,220,130,' + (0.9 * (1 - ph)) + ')'; g.beginPath(); g.arc(c[0] + Math.sin(i * 2.3 + o.t * 3) * 5, c[1] - 14 - ph * 15, 1.1, 0, TAU); g.fill(); }
    } else {
      /* 꺼진 화덕 — 연기 한 줄기 */
      const c = R.pt(0, 0, 3.4);
      g.strokeStyle = P.cart ? 'rgba(29,22,15,.35)' : 'rgba(200,200,200,.5)'; g.lineWidth = 1.2; g.lineCap = 'round';
      g.beginPath(); g.moveTo(c[0], c[1]); g.quadraticCurveTo(c[0] + 3, c[1] - 5, c[0] - 1, c[1] - 10); g.quadraticCurveTo(c[0] - 3, c[1] - 14, c[0] + 1, c[1] - 18); g.stroke();
      g.fillStyle = 'rgba(255,120,60,.55)'; g.beginPath(); g.arc(c[0], c[1], 2.2, 0, TAU); g.fill();
    }
  };

  /* =========================================================
     27. 소원 우물 — 지붕 아래 동전을 던지는 돌 우물
     ========================================================= */
  DRAW.wishing_well = function (g, P, R, o) {
    groundShadow(g, P, R, 15, 5.8, 0.24);
    castShadow(g, P, R, -0.4, 0.4, -0.34, 0.34, 0.14, 0.1);
    /* 돌 우물통 */
    cyl(g, P, R, 0, 0, 0.38, 0.36, 0, 12.6, P.stone);
    /* 돌 블록 줄눈 (앞쪽 반원 호 3줄 + 세로줄) */
    const c0 = R.pt(0, 0, 0);
    g.save(); g.strokeStyle = P.cart ? P.ink : 'rgba(110,100,86,.5)'; g.lineWidth = P.cart ? 0.85 : 0.65;
    for (const z of [4.2, 8.4]) { g.beginPath(); g.ellipse(c0[0], c0[1] - z, 0.37 * RX, 0.37 * RY, 0, 0, Math.PI); g.stroke(); }
    for (let i = 0; i < 4; i++) { const an = 0.35 + i * 0.82; const rr2 = 0.37; g.beginPath(); g.moveTo(c0[0] + Math.cos(Math.PI - an) * rr2 * RX, c0[1] - 0.5 - Math.sin(an) * rr2 * RY); g.lineTo(c0[0] + Math.cos(Math.PI - an) * rr2 * RX, c0[1] - 12.2 - Math.sin(an) * rr2 * RY * 0.4); g.stroke(); }
    g.restore();
    /* 우물 아가리 테두리 + 물 + 동전 반짝 */
    cyl(g, P, R, 0, 0, 0.39, 0.39, 12.6, 14.6, P.stoneLt);
    disc(g, P, R, 0, 0, 0.29, 14.4, P.cart ? '#3f8fb0' : '#3d7f97', P.lw2);
    const wp = R.pt(0.05, 0.06, 14.5);
    star4(g, wp[0], wp[1], 2.0 + Math.sin(o.t * 3) * 0.4, P.goldLt, 0.85);
    /* 두 기둥 + 윗보 + 박공지붕 (용마루 a 축) */
    for (const pa of [-0.34, 0.34]) box(g, P, R, pa - 0.045, pa + 0.045, -0.05, 0.05, 13, 31.2, P.woodDark);
    box(g, P, R, -0.38, 0.38, -0.05, 0.05, 29.8, 32.2, P.wood);
    gableRoof(g, P, R, -0.34, 0.34, -0.32, 0.32, 32.2, 9.4, P.red, 'a', 0.06);
    { const r0 = R.pt(-0.42, 0, 32.2 + 9.4), r1 = R.pt(0.42, 0, 32.2 + 9.4); line(g, r0[0], r0[1], r1[0], r1[1], P.cart ? P.ink : P.redDk, P.cart ? 2.2 : 1.8); }
    /* 도르래 바퀴 + 밧줄 + 나무 양동이 */
    const hubP = R.pt(0, 0, 30);
    dot(g, P, hubP[0], hubP[1], 2.4, P.woodLite, 0.8);
    g.strokeStyle = P.cart ? P.ink : '#b89a6a'; g.lineWidth = 1.1;
    g.beginPath(); g.moveTo(hubP[0] + 2.2, hubP[1]); g.lineTo(hubP[0] + 2.2, hubP[1] + 12); g.stroke();
    const bk = R.pt(0, 0, 22.2);
    g.fillStyle = P.wood; g.beginPath(); if (g.roundRect) g.roundRect(bk[0] - 4.2, bk[1] - 5.6, 8.4, 6.6, 1.4); else g.rect(bk[0] - 4.2, bk[1] - 5.6, 8.4, 6.6); g.fill();
    g.strokeStyle = P.ink; g.lineWidth = P.lw; g.stroke();
    g.strokeStyle = P.woodDark; g.lineWidth = 1.1; g.beginPath(); g.arc(bk[0], bk[1] - 5.6, 3.4, Math.PI, 0); g.stroke();
    line(g, bk[0] - 4.2, bk[1] - 3.2, bk[0] + 4.2, bk[1] - 3.2, P.metalDk, 1.0);
  };

  /* =========================================================
     28. 별빛 등대 — 밤하늘 별을 닮은 빛을 반짝이는 등대 (켜짐/꺼짐)
     ========================================================= */
  DRAW.star_lamp = function (g, P, R, o) {
    const on = !o.off;
    groundShadow(g, P, R, 12, 4.8, 0.24);
    castShadow(g, P, R, -0.28, 0.28, -0.28, 0.28, 0.15, 0.1);
    const lampP = R.pt(0, 0, 39);
    if (on) glow(g, lampP[0], lampP[1], 30, '255,232,150', (o.night ? 0.42 : 0.26) + Math.sin(o.t * 2.5 + R.sx) * 0.08);
    /* 돌 기단 + 흰 탑 (위로 갈수록 가늘게) */
    cyl(g, P, R, 0, 0, 0.32, 0.28, 0, 4.4, P.stoneDk);
    const zB = 4.4, zT = 34;
    const rad = (z) => 0.26 + (0.15 - 0.26) * (z - zB) / (zT - zB);
    cyl(g, P, R, 0, 0, rad(zB), rad(zT), zB, zT, P.cart ? '#fff6e2' : '#f7efdd');
    /* 빨강 줄무늬 2겹 (살짝 도톰한 원기둥) */
    for (const [s0, s1] of [[11.4, 16.4], [23.4, 28.4]]) {
      cyl(g, P, R, 0, 0, rad(s0) + 0.008, rad(s1) + 0.008, s0, s1, P.red, { lw: P.lw2 });
    }
    /* 문 (카메라 쪽 면) */
    const cl = camLocal(R);
    const dd = R.pt(cl[0] * (rad(4.4) - 0.02), cl[1] * (rad(4.4) - 0.02), 4.4);
    g.beginPath(); if (g.roundRect) g.roundRect(dd[0] - 2.5, dd[1] - 6.6, 5.0, 6.6, 2.4); else g.rect(dd[0] - 2.5, dd[1] - 6.6, 5.0, 6.6);
    g.fillStyle = P.cart ? '#2b2a4a' : '#3d4666'; g.fill(); g.strokeStyle = P.ink; g.lineWidth = P.lw; g.stroke();
    dot(g, P, dd[0] + 1.4, dd[1] - 3.2, 0.7, P.gold, 0);
    /* 발코니 링 + 등롱(유리) + 금빛 원뿔 지붕 + 꼭지 별 */
    cyl(g, P, R, 0, 0, 0.21, 0.21, zT, zT + 2.2, P.metalDk);
    const glass = on ? (o.night ? '#ffe9a6' : '#fff3c9') : '#cfc6b4';
    cyl(g, P, R, 0, 0, 0.145, 0.145, zT + 2.2, zT + 8.4, glass);
    for (const k of [-1, 0, 1]) {
      const p0 = R.pt(cl[0] * 0.145 + (-cl[1]) * k * 0.07, cl[1] * 0.145 + cl[0] * k * 0.07, zT + 2.4);
      const p1 = R.pt(cl[0] * 0.145 + (-cl[1]) * k * 0.07, cl[1] * 0.145 + cl[0] * k * 0.07, zT + 8.2);
      line(g, p0[0], p0[1], p1[0], p1[1], P.cart ? P.ink : P.metalDk, 1.0);
    }
    cyl(g, P, R, 0, 0, 0.23, 0, zT + 8.4, zT + 14.2, P.gold);
    const tp = R.pt(0, 0, zT + 14.6);
    star4(g, tp[0], tp[1] - 1.2, 3.2, P.goldLt, 1);
    /* 반짝이는 별빛 (애니) */
    if (on) {
      for (let i = 0; i < 3; i++) {
        const ph = ((o.t * 0.5 + i / 3) % 1);
        const sx2 = tp[0] + Math.cos(i * 2.1 + o.t) * 9, sy2 = tp[1] - 4 - ph * 10;
        star4(g, sx2, sy2, 1.8, '#fffbe0', 0.9 * (1 - ph));
      }
    }
  };

  /* =========================================================
     29. 무지개 아치 — 일곱 빛깔 리본이 걸린 축제용 무지개 아치
     ========================================================= */
  DRAW.rainbow_arch = function (g, P, R, o) {
    groundShadow(g, P, R, 17, 6.2, 0.24);
    castShadow(g, P, R, -0.44, 0.44, -0.1, 0.1, 0.12, 0.1);
    const zS = 25;
    /* 양쪽 흰 기둥 + 돌 주춧돌 */
    for (const pa of [-0.5, 0.5]) {
      box(g, P, R, pa - 0.1, pa + 0.1, -0.11, 0.11, 0, 2.6, P.stoneDk);
      box(g, P, R, pa - 0.08, pa + 0.08, -0.08, 0.08, 2.6, zS, P.cart ? '#fffaf0' : '#fbf5e6');
    }
    /* 무지개 7겹 밴드 (바깥 → 안쪽) — 두툼한 반원 고리라야 일곱 빛깔이 다 보인다 */
    const cols = ['#e8655a', '#f2a65a', '#f3d36b', '#7fc86a', '#5fc4d8', '#6b8fe0', '#b07cd8'];
    const N = 7, Ao = 0.56, Bo = 27, Ai = 0.07, Bi = 13;
    for (let i = N - 1; i >= 0; i--) {
      const f0 = i / N, f1 = (i + 1) / N;
      const A0 = Ao - f0 * (Ao - Ai), B0 = Bo - f0 * (Bo - Bi), A1 = Ao - f1 * (Ao - Ai), B1 = Bo - f1 * (Bo - Bi);
      archBand(g, P, R, A0, B0, A1, B1, zS, -0.05, 0.05, { face: cols[i], rim: shade(cols[i], -0.12) }, { seg: 14, lw: P.cart ? 0.55 : 0.4, cel: false, outline: true });
    }
    /* 양쪽 구름 + 꼭대기 별 */
    for (const [a, z, s] of [[-0.46, zS - 0.4, 1], [0.46, zS - 0.4, 1]]) {
      const p = R.pt(a, 0, z);
      blob(g, P, p[0] - 3.2 * s, p[1] + 0.6, 3.6, 2.8, P.white, { lw: P.lw2 });
      blob(g, P, p[0] + 0.6 * s, p[1] - 0.6, 4.4, 3.4, P.white, { lw: P.lw2 });
      blob(g, P, p[0] + 4.0 * s, p[1] + 1.0, 3.0, 2.4, P.white, { lw: P.lw2 });
    }
    const tp = R.pt(0, 0, zS + Bo + 1.4);
    star4(g, tp[0], tp[1], 3.4 + Math.sin(o.t * 2.2) * 0.4, P.gold, 1);
  };

  /* =========================================================
     30. 별빛 망원경 — 밤하늘을 올려다보는 놋쇠 망원경과 삼각대
     ========================================================= */
  DRAW.telescope = function (g, P, R, o) {
    groundShadow(g, P, R, 13, 5, 0.24);
    castShadow(g, P, R, -0.3, 0.3, -0.3, 0.3, 0.12, 0.1);
    /* 삼각대 3발 — 120° 간격, 위 정점에서 모인다 */
    const apex = R.pt(0, 0, 21.5);
    for (let i = 0; i < 3; i++) {
      const an = i / 3 * TAU + 0.6;
      const foot = R.pt(Math.cos(an) * 0.3, Math.sin(an) * 0.3, 0);
      line(g, apex[0], apex[1], foot[0], foot[1], P.cart ? P.ink : P.woodDark, P.cart ? 3.4 : 3.0);
      line(g, apex[0], apex[1], foot[0], foot[1], P.wood, P.cart ? 1.8 : 1.7);
      line(g, foot[0] - 1.4, foot[1], foot[0] + 1.4, foot[1], P.woodDeep, 1.4);
    }
    /* 중간 고정 링 */
    blob(g, P, apex[0], apex[1], 2.6, 2.2, P.woodDark, { lw: P.lw2 });
    /* 망원경 통 — 로컬 +a 위쪽으로 기울어 별을 본다 */
    const b0 = R.pt(-0.16, 0, 21.2), b1 = R.pt(0.34, 0, 33.4);
    line(g, b0[0], b0[1], b1[0], b1[1], P.cart ? P.ink : P.woodDark, P.cart ? 8.2 : 7.4);
    line(g, b0[0], b0[1], b1[0], b1[1], P.brass, 5.4);
    line(g, b0[0] - 0.5, b0[1] - 1.0, b1[0] - 0.5, b1[1] - 1.0, P.cart ? 'rgba(255,255,255,.55)' : shade(P.brass, 0.4), 1.4);
    /* 렌즈(위쪽 끝) + 접안부(아래쪽 끝) */
    g.save(); g.translate(b1[0], b1[1]); g.rotate(Math.atan2(b1[1] - b0[1], b1[0] - b0[0]));
    g.beginPath(); g.ellipse(1.2, 0, 2.6, 4.4, 0, 0, TAU); g.fillStyle = P.cart ? '#bfe9ff' : P.glass; g.fill(); g.strokeStyle = P.ink; g.lineWidth = P.cart ? 1.3 : 0.9; g.stroke();
    g.restore();
    g.save(); g.translate(b0[0], b0[1]); g.rotate(Math.atan2(b1[1] - b0[1], b1[0] - b0[0]));
    g.beginPath(); if (g.roundRect) g.roundRect(-4.2, -2.4, 4.4, 4.8, 1.2); else g.rect(-4.2, -2.4, 4.4, 4.8);
    g.fillStyle = P.woodDeep; g.fill(); g.strokeStyle = P.ink; g.lineWidth = P.lw2; g.stroke();
    g.restore();
    /* 중간 금테 */
    const mid = R.pt(0.12, 0, 28);
    dot(g, P, mid[0], mid[1], 2.8, P.gold, 0.8);
    /* 별 반짝임 3개 */
    for (const [dx, dy, ph] of [[10, -30, 0], [-9, -27, 0.4], [3, -37, 0.7]]) {
      const a = 0.55 + 0.45 * Math.sin(o.t * 2.4 + ph * 6.28);
      star4(g, R.sx + dx, R.cy + dy, 1.8, '#fff3b0', a);
    }
  };

  /* =========================================================
     진입점 — draw(g, id, sx, gy, ts, d, opts)
     ========================================================= */
  function draw(g, id, sx, gy, ts, d, opts) {
    const o = opts || {};
    const P = palette(!!o.cart);
    const R = makeRig(sx, gy, d && d.rot ? d.rot : 0);
    const ctx = {
      ts: ts || 0, t: (ts || 0) / 1000, night: !!o.night,
      off: !!(d && d.active === false), now: o.now || 0
    };
    const fn = DRAW[id];
    g.save();
    g.lineJoin = 'round'; g.lineCap = 'round';
    try {
      if (fn) fn(g, P, R, ctx);
      else {
        /* 알 수 없는 소품 — 작은 나무 상자로 대체 */
        groundShadow(g, P, R, 12, 5, 0.22);
        box(g, P, R, -0.28, 0.28, -0.28, 0.28, 0, 18, P.wood);
        box(g, P, R, -0.32, 0.32, -0.32, 0.32, 18, 22, P.woodLite);
      }
    } catch (e) {
      if (root.console && root.console.warn) root.console.warn('[decor3d] draw 실패:', id, e);
    }
    g.restore();
  }

  root.PorongDecor3D = { version: '1.0', draw, list: Object.keys(DRAW), palette };
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
