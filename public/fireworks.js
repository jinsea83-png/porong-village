
/* =====================================================================
   PorongFireworks — 포롱 온실 마을 「주말 축제 불꽃놀이」 독립 모듈
   ---------------------------------------------------------------------
   · 28초 루프 Canvas 2D 폭죽 시퀀스 (배경 + 잔상 트레일 + 수면 반사)
   · Web Audio 합성 폭죽 소리 (발사 휘슬 "쉬이이익", 개화 "펑", "파지직")
   · 외부 파일/이미지 의존 없음. 게임(app.js)에 옮겨 쓰는 용도:

       const fw = PorongFireworks.createEngine({ backdrop: true });
       // 매 프레임
       fw.step(dt);              // 시뮬레이션 + 잔상 레이어 갱신
       fw.draw(ctx);             // 캔버스 픽셀 크기 그대로 전체 프레임 그림

       // 폭죽만 기존 마을 캔버스 위에 겹쳐 그리고 싶을 때
       const fw2 = PorongFireworks.createEngine({ backdrop: false });
       fw2.step(dt); fw2.drawFireworksOnly(ctx);

       // 사운드
       const sfx = PorongFireworks.createSfx({ volume: 0.72 });
       btn.addEventListener('click', () => { sfx.unlock(); });
       // 프레임마다
       sfx.update(fw.time, dt);

   설계 좌표계는 1280×720 고정(디자인 px). draw(ctx)가 대상 캔버스 크기에 맞춰 덮도록(cover) 스케일합니다.
   ===================================================================== */
(function (global) {
  'use strict';

  const DESIGN_W = 1280, DESIGN_H = 720;
  const LOOP_SECONDS = 28;
  const GROUND_Y = 614;   // 광장 지면 = 발사 위치
  const POND_Y = 652;     // 앞쪽 연못 시작선

  /* ---------- 유틸 ---------- */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  function smoothstep(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function hexToRgb(h) {
    const s = h.replace('#', '');
    const n = parseInt(s.length === 3 ? s.split('').map(c => c + c).join('') : s, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbStr(c, a) { return a === undefined ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`; }
  function mixRgb(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
  function lighten(c, k) { return [lerp(c[0], 255, k), lerp(c[1], 255, k), lerp(c[2], 255, k)]; }
  function vary(c, rnd, amt) { const k = 1 + (rnd() - 0.5) * amt * 2; return [clamp(c[0] * k, 0, 255), clamp(c[1] * k, 0, 255), clamp(c[2] * k, 0, 255)]; }

  /* ---------- 팔레트 (core=터질 때 심지, main=본체, tail=잔광) ---------- */
  const PALETTE_HEX = {
    gold:    { core: '#fff8d6', main: '#ffd166', tail: '#ff8f2e' },
    pink:    { core: '#ffe6f3', main: '#ff7ac2', tail: '#ff2f86' },
    red:     { core: '#ffe5d0', main: '#ff6f4e', tail: '#ff2e2a' },
    coral:   { core: '#ffeadd', main: '#ff9b6b', tail: '#ff5a45' },
    yellow:  { core: '#fffbe0', main: '#ffe066', tail: '#ffb02e' },
    violet:  { core: '#f3e7ff', main: '#c084fc', tail: '#7c4dff' },
    cyan:    { core: '#e4fbff', main: '#5fd8ff', tail: '#2a8df4' },
    green:   { core: '#ecffde', main: '#8ef07a', tail: '#35bf67' },
    silver:  { core: '#ffffff', main: '#dfe9ff', tail: '#9fb2ff' },
    magenta: { core: '#ffe2f2', main: '#ff5db1', tail: '#d92c88' },
    multi:   { core: '#ffffff', main: '#ffffff', tail: '#ffffff' } // 파티클별 무작위
  };
  const MULTI_KEYS = ['gold', 'pink', 'cyan', 'violet', 'green', 'red', 'yellow'];
  const PALETTES = {};
  for (const k in PALETTE_HEX) {
    PALETTES[k] = { core: hexToRgb(PALETTE_HEX[k].core), main: hexToRgb(PALETTE_HEX[k].main), tail: hexToRgb(PALETTE_HEX[k].tail) };
  }

  /* ---------- 28초 시퀀스 대본 ----------
     t: 발사 시각(s) · x0: 발사 위치 x · x1: 개화 위치 x · y: 개화 높이(디자인 px, 작을수록 높다)
     rise: 상승 시간(s) → 개화 시각 = t + rise · type · pal · size(퍼짐 반지름 px) · n(입자 수) · life(수명 s) */
  const SHELL_SCRIPT = [
    /* ── 1막: 여유로운 단발 (0.0 ~ 6.2s, 0.78s 간격) ────────────────────────── */
    { t:  0.00, x0:  640, x1:  620, y: 205, rise: 1.05, type: 'chrysanthemum', pal: 'gold', size: 205, n: 210, life: 2.30 },
    { t:  0.78, x0:  950, x1:  980, y: 250, rise: 0.95, type: 'peony', pal: 'pink', size: 170, n: 150, life: 1.80 },
    { t:  1.56, x0:  325, x1:  300, y: 280, rise: 0.90, type: 'peony', pal: 'cyan', size: 155, n: 135, life: 1.80 },
    { t:  2.34, x0:  610, x1:  640, y: 300, rise: 0.95, type: 'willow', pal: 'gold', size: 195, n: 120, life: 3.40 },
    { t:  3.12, x0:  920, x1:  980, y: 205, rise: 0.95, type: 'chrysanthemum', pal: 'violet', size: 180, n: 180, life: 2.20 },
    { t:  3.90, x0:  325, x1:  300, y: 190, rise: 0.95, type: 'heart', pal: 'pink', size: 150, n: 140, life: 2.00 },
    { t:  4.68, x0:  965, x1:  980, y: 330, rise: 0.85, type: 'glitter', pal: 'gold', size: 145, n: 150, life: 1.70 },
    { t:  5.46, x0:  665, x1:  640, y: 300, rise: 0.85, type: 'peony', pal: 'green', size: 150, n: 130, life: 1.80 },
    { t:  6.24, x0: 1000, x1: 1015, y: 290, rise: 0.85, type: 'peony', pal: 'red', size: 150, n: 130, life: 1.80 },

    /* ── 2막: 완만한 흐름 (6.7 ~ 18.5s, 0.51s 간격) ────────────────────────── */
    { t:  6.72, x0:  260, x1:  220, y: 180, rise: 0.95, type: 'star', pal: 'cyan', size: 200, n: 170, life: 2.05 },
    { t:  7.23, x0:  725, x1:  750, y: 250, rise: 0.85, type: 'chrysanthemum', pal: 'gold', size: 170, n: 165, life: 2.10 },
    { t:  7.74, x0:  500, x1:  478, y: 335, rise: 0.80, type: 'willow', pal: 'silver', size: 150, n: 100, life: 3.00 },
    { t:  8.25, x0: 1015, x1: 1030, y: 180, rise: 0.90, type: 'heart', pal: 'magenta', size: 170, n: 150, life: 2.15 },
    { t:  8.76, x0:  245, x1:  220, y: 215, rise: 0.95, type: 'chrysanthemum', pal: 'multi', size: 200, n: 210, life: 2.30 },
    { t:  9.27, x0:  710, x1:  730, y: 300, rise: 0.85, type: 'glitter', pal: 'cyan', size: 150, n: 145, life: 1.80 },
    { t:  9.78, x0: 1110, x1: 1100, y: 330, rise: 0.80, type: 'peony', pal: 'coral', size: 160, n: 140, life: 1.80 },
    { t: 10.29, x0:  475, x1:  495, y: 255, rise: 0.85, type: 'star', pal: 'yellow', size: 155, n: 140, life: 2.00 },
    { t: 10.80, x0:  905, x1:  915, y: 165, rise: 0.95, type: 'chrysanthemum', pal: 'cyan', size: 215, n: 210, life: 2.40 },
    { t: 11.31, x0:  232, x1:  210, y: 290, rise: 0.85, type: 'peony', pal: 'pink', size: 150, n: 130, life: 1.80 },
    { t: 11.82, x0:  545, x1:  570, y: 255, rise: 0.85, type: 'heart', pal: 'red', size: 150, n: 135, life: 2.00 },
    { t: 12.33, x0:  242, x1:  220, y: 190, rise: 0.90, type: 'willow', pal: 'gold', size: 200, n: 125, life: 3.40 },
    { t: 12.84, x0:  785, x1:  805, y: 225, rise: 0.85, type: 'chrysanthemum', pal: 'multi', size: 185, n: 190, life: 2.30 },
    { t: 13.35, x0: 1112, x1: 1100, y: 335, rise: 0.80, type: 'glitter', pal: 'silver', size: 160, n: 155, life: 1.80 },
    { t: 13.86, x0:  567, x1:  545, y: 265, rise: 0.85, type: 'star', pal: 'violet', size: 165, n: 150, life: 2.00 },
    { t: 14.37, x0:  980, x1:  970, y: 305, rise: 0.80, type: 'peony', pal: 'pink', size: 150, n: 135, life: 1.80 },
    { t: 14.88, x0:  700, x1:  690, y: 150, rise: 1.00, type: 'chrysanthemum', pal: 'gold', size: 235, n: 230, life: 2.50 },
    { t: 15.39, x0:  140, x1:  160, y: 300, rise: 0.80, type: 'heart', pal: 'pink', size: 140, n: 130, life: 2.00 },
    { t: 15.90, x0: 1085, x1: 1075, y: 200, rise: 0.90, type: 'willow', pal: 'gold', size: 175, n: 110, life: 3.20 },
    { t: 16.41, x0:  360, x1:  335, y: 210, rise: 0.90, type: 'chrysanthemum', pal: 'red', size: 185, n: 185, life: 2.30 },
    { t: 16.92, x0:  788, x1:  810, y: 280, rise: 0.80, type: 'glitter', pal: 'green', size: 150, n: 145, life: 1.80 },
    { t: 17.43, x0:  595, x1:  585, y: 240, rise: 0.85, type: 'star', pal: 'gold', size: 165, n: 150, life: 2.00 },
    { t: 17.94, x0:  230, x1:  210, y: 200, rise: 0.80, type: 'chrysanthemum', pal: 'gold', size: 190, n: 190, life: 2.20 },
    { t: 18.45, x0: 1030, x1: 1050, y: 210, rise: 0.80, type: 'chrysanthemum', pal: 'pink', size: 190, n: 190, life: 2.20 },

    /* ── 3막: 대단원 (19.0 ~ 26.5s, 좌·중·우 대형 3발 + 황금 버드나무로 마무리) ── */
    { t: 18.96, x0:  650, x1:  640, y: 145, rise: 0.85, type: 'chrysanthemum', pal: 'multi', size: 245, n: 250, life: 2.50 },
    { t: 19.47, x0:  338, x1:  310, y: 255, rise: 0.75, type: 'heart', pal: 'red', size: 170, n: 160, life: 2.10 },
    { t: 19.98, x0:  880, x1:  910, y: 250, rise: 0.75, type: 'heart', pal: 'magenta', size: 170, n: 160, life: 2.10 },
    { t: 20.49, x0:  215, x1:  190, y: 300, rise: 0.75, type: 'willow', pal: 'gold', size: 170, n: 110, life: 3.00 },
    { t: 21.00, x0: 1045, x1: 1070, y: 300, rise: 0.75, type: 'willow', pal: 'gold', size: 170, n: 110, life: 3.00 },
    { t: 21.51, x0:  530, x1:  510, y: 220, rise: 0.70, type: 'star', pal: 'cyan', size: 170, n: 155, life: 2.00 },
    { t: 22.02, x0:  830, x1:  830, y: 220, rise: 0.70, type: 'star', pal: 'gold', size: 170, n: 155, life: 2.00 },
    { t: 22.53, x0:  640, x1:  640, y: 165, rise: 0.80, type: 'chrysanthemum', pal: 'gold', size: 235, n: 235, life: 2.40 },
    { t: 23.04, x0:  225, x1:  205, y: 170, rise: 0.80, type: 'chrysanthemum', pal: 'violet', size: 185, n: 180, life: 2.30 },
    { t: 23.55, x0: 1023, x1: 1045, y: 170, rise: 0.80, type: 'chrysanthemum', pal: 'cyan', size: 185, n: 180, life: 2.30 },
    { t: 24.06, x0:  475, x1:  475, y: 265, rise: 0.70, type: 'glitter', pal: 'gold', size: 175, n: 165, life: 1.80 },
    { t: 24.57, x0:  177, x1:  165, y: 325, rise: 0.65, type: 'peony', pal: 'pink', size: 145, n: 135, life: 1.80 },
    { t: 25.08, x0:  873, x1:  885, y: 325, rise: 0.65, type: 'peony', pal: 'cyan', size: 145, n: 135, life: 1.80 },
    { t: 25.59, x0:  640, x1:  640, y: 300, rise: 0.60, type: 'willow', pal: 'gold', size: 155, n: 100, life: 1.73 }
  ];

  /* 발사·개화 이벤트 시각을 미리 계산해 둔다 */
  const PLAN = SHELL_SCRIPT.map((s, i) => Object.assign({}, s, {
    index: i,
    burstT: s.t + s.rise,
    seed: (0x9E3779B1 ^ (i + 1) * 2654435761) >>> 0
  })).sort((a, b) => a.t - b.t);

  /* ---------- 폭죽 형태별 기본값 ---------- */
  const TYPE_DEFAULTS = {
    chrysanthemum: { drag: 1.72, g: 56,  size: 2.2, trail: 0.44, ringFrac: 0.72, speedJitter: 0.10, flicker: 0.16 },
    peony:         { drag: 2.10, g: 46,  size: 2.3, trail: 0.34, ringFrac: 0.58, speedJitter: 0.16, flicker: 0.05 },
    willow:        { drag: 1.15, g: 235, size: 1.75, trail: 0.50, ringFrac: 1.00, speedJitter: 0.22, flicker: 0.25 },
    glitter:       { drag: 2.55, g: 72,  size: 1.9, trail: 0.36, ringFrac: 0.55, speedJitter: 0.30, flicker: 0.95 },
    heart:         { drag: 2.75, g: 26,  size: 2.2, trail: 0.40, ringFrac: 1.00, speedJitter: 0.05, flicker: 0.10 },
    star:          { drag: 2.85, g: 30,  size: 2.1, trail: 0.40, ringFrac: 1.00, speedJitter: 0.05, flicker: 0.12 }
  };

  /* 하트 / 별 모양 단위 벡터 샘플링 */
  function heartPoint(th) {
    const x = 16 * Math.pow(Math.sin(th), 3);
    const y = 13 * Math.cos(th) - 5 * Math.cos(2 * th) - 2 * Math.cos(3 * th) - Math.cos(4 * th);
    return [x / 17, -y / 17]; // 화면 y 아래 방향 보정
  }
  function starPoints() {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI / 2 + i * Math.PI / 5;
      const r = (i % 2 === 0) ? 1 : 0.44;
      pts.push([Math.cos(ang) * r, Math.sin(ang) * r]);
    }
    return pts;
  }
  const STAR_PTS = starPoints();
  function starEdgeSample(rnd) {
    // 10개 변 중 하나를 골라 그 위의 점 하나
    const e = Math.floor(rnd() * 10);
    const a = STAR_PTS[e], b = STAR_PTS[(e + 1) % 10];
    const k = rnd();
    return [lerp(a[0], b[0], k), lerp(a[1], b[1], k)];
  }

  /* ---------- 밤하늘 배경 (정적 2레이어 + 동적 요소 목록) ---------- */
  function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function drawRoundRect(g, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    g.beginPath();
    g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  function glowCircle(g, x, y, r, rgb, a) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, rgbStr(rgb, a)); gr.addColorStop(0.35, rgbStr(rgb, a * 0.5)); gr.addColorStop(1, rgbStr(rgb, 0));
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }

  function buildBackdrop() {
    const rnd = mulberry32(0xC0FFEE);
    /* ── 먼 배경: 하늘·별·달·구름·먼 산 ── */
    const far = makeCanvas(DESIGN_W, DESIGN_H);
    const f = far.getContext('2d');
    const sky = f.createLinearGradient(0, 0, 0, POND_Y + 20);
    sky.addColorStop(0.00, '#030616');
    sky.addColorStop(0.22, '#070d28');
    sky.addColorStop(0.48, '#0e1840');
    sky.addColorStop(0.72, '#1b2758');
    sky.addColorStop(0.88, '#3a2f66');
    sky.addColorStop(1.00, '#6a3e6a');
    f.fillStyle = sky; f.fillRect(0, 0, DESIGN_W, DESIGN_H);

    // 별
    const stars = [];
    for (let i = 0; i < 210; i++) {
      const x = rnd() * DESIGN_W, y = rnd() * 470 + 4;
      if (Math.hypot(x - 1092, y - 108) < 70) continue;
      const r = 0.5 + Math.pow(rnd(), 2.2) * 1.7;
      stars.push({ x, y, r, base: 0.28 + rnd() * 0.62, speed: 0.5 + rnd() * 1.8, phase: rnd() * Math.PI * 2, big: r > 1.5 });
    }
    // 은하수 느낌의 옅은 띠
    const band = f.createLinearGradient(0, 40, DESIGN_W, 420);
    band.addColorStop(0, 'rgba(120,140,255,0)');
    band.addColorStop(0.45, 'rgba(130,150,255,0.055)');
    band.addColorStop(0.7, 'rgba(190,150,255,0.035)');
    band.addColorStop(1, 'rgba(120,140,255,0)');
    f.fillStyle = band;
    f.save(); f.translate(640, 240); f.rotate(-0.32); f.fillRect(-900, -60, 1800, 120); f.restore();

    // 달 + 달빛
    glowCircle(f, 1092, 108, 150, [190, 205, 255], 0.15);
    glowCircle(f, 1092, 108, 62, [235, 240, 255], 0.26);
    f.fillStyle = '#e9e4cc'; f.beginPath(); f.arc(1092, 108, 34, 0, Math.PI * 2); f.fill();
    f.fillStyle = 'rgba(200,195,170,0.5)';
    f.beginPath(); f.arc(1080, 98, 7, 0, Math.PI * 2); f.fill();
    f.beginPath(); f.arc(1104, 118, 5, 0, Math.PI * 2); f.fill();
    f.beginPath(); f.arc(1096, 90, 3.4, 0, Math.PI * 2); f.fill();

    // 옅은 구름
    for (let i = 0; i < 7; i++) {
      const cx = rnd() * DESIGN_W, cy = 300 + rnd() * 190, rx = 140 + rnd() * 220, ry = 14 + rnd() * 16;
      const cg = f.createRadialGradient(cx, cy, 0, cx, cy, rx);
      cg.addColorStop(0, 'rgba(110,130,200,0.085)'); cg.addColorStop(1, 'rgba(110,130,200,0)');
      f.save(); f.translate(cx, cy); f.scale(1, ry / rx);
      f.fillStyle = cg; f.beginPath(); f.arc(0, 0, rx, 0, Math.PI * 2); f.fill(); f.restore();
    }

    // 먼 산 (능선 2겹)
    function ridge(baseY, amp, color, seedOff) {
      const r2 = mulberry32(seedOff);
      f.beginPath(); f.moveTo(0, DESIGN_H);
      f.lineTo(0, baseY);
      let x = 0; let y = baseY;
      while (x < DESIGN_W) {
        const nx = x + 60 + r2() * 90;
        const ny = baseY - (r2() - 0.35) * amp;
        f.quadraticCurveTo((x + nx) / 2, Math.min(y, ny) - r2() * amp * 0.35, nx, ny);
        x = nx; y = ny;
      }
      f.lineTo(DESIGN_W, DESIGN_H); f.closePath();
      f.fillStyle = color; f.fill();
    }
    ridge(568, 70, '#131c44', 111);
    ridge(590, 48, '#0e1737', 222);

    // 지평선의 마을 불빛 (따뜻한 기운)
    const hg = f.createLinearGradient(0, 520, 0, GROUND_Y);
    hg.addColorStop(0, 'rgba(255,170,110,0)'); hg.addColorStop(1, 'rgba(255,170,110,0.11)');
    f.fillStyle = hg; f.fillRect(0, 520, DESIGN_W, GROUND_Y - 520);

    /* ── 가까운 배경: 마을회관·온실·가판대·광장·연못·등불 (실루엣 레이어) ── */
    const near = makeCanvas(DESIGN_W, DESIGN_H);
    const n = near.getContext('2d');
    const dark = '#0a1128', dark2 = '#0d1633', rim = '#26355f', warm = '#ffd27a';
    const lanterns = [];

    // ---- 마을회관 (왼쪽) ----
    n.fillStyle = dark2;
    n.fillRect(58, 498, 168, GROUND_Y - 498);          // 본채
    n.fillStyle = dark;
    n.beginPath(); n.moveTo(40, 500); n.lineTo(142, 432); n.lineTo(244, 500); n.closePath(); n.fill(); // 지붕
    n.strokeStyle = rim; n.lineWidth = 2; n.beginPath(); n.moveTo(40, 500); n.lineTo(142, 432); n.lineTo(244, 500); n.stroke();
    // 시계탑
    n.fillStyle = dark2; n.fillRect(122, 396, 40, 104);
    n.fillStyle = dark;
    n.beginPath(); n.moveTo(112, 398); n.lineTo(142, 360); n.lineTo(172, 398); n.closePath(); n.fill();
    n.strokeStyle = rim; n.lineWidth = 1.6; n.beginPath(); n.moveTo(112, 398); n.lineTo(142, 360); n.lineTo(172, 398); n.stroke();
    // 깃대 + 깃발
    n.strokeStyle = '#3a4a7a'; n.lineWidth = 2; n.beginPath(); n.moveTo(142, 360); n.lineTo(142, 334); n.stroke();
    n.fillStyle = '#ff6f7d'; n.beginPath(); n.moveTo(142, 335); n.lineTo(166, 342); n.lineTo(142, 350); n.closePath(); n.fill();
    // 시계 (은은하게 빛남)
    glowCircle(n, 142, 438, 26, [255, 226, 150], 0.5);
    n.fillStyle = '#ffe9ad'; n.beginPath(); n.arc(142, 438, 12, 0, Math.PI * 2); n.fill();
    n.strokeStyle = '#4a3418'; n.lineWidth = 2; n.beginPath(); n.moveTo(142, 438); n.lineTo(142, 430); n.moveTo(142, 438); n.lineTo(148, 441); n.stroke();
    // 창문 불빛
    function win(x, y, w, h, a) {
      n.fillStyle = `rgba(255, 208, 122, ${a})`; drawRoundRect(n, x, y, w, h, 2.5); n.fill();
      glowCircle(n, x + w / 2, y + h / 2, Math.max(w, h) * 1.7, [255, 196, 110], a * 0.36);
    }
    win(78, 528, 16, 24, 0.85); win(112, 528, 16, 24, 0.7); win(184, 528, 18, 24, 0.85);
    win(80, 574, 14, 16, 0.5); win(190, 574, 14, 16, 0.55);
    // 문
    n.fillStyle = '#060b1c'; drawRoundRect(n, 136, 566, 24, 48, 9); n.fill();
    n.fillStyle = 'rgba(255,208,122,0.22)'; n.fillRect(138, 568, 20, 46);

    // ---- 왼쪽 집 + 나무 ----
    n.fillStyle = dark2; n.fillRect(262, 548, 78, GROUND_Y - 548);
    n.fillStyle = dark; n.beginPath(); n.moveTo(250, 550); n.lineTo(301, 508); n.lineTo(352, 550); n.closePath(); n.fill();
    n.fillStyle = dark; n.fillRect(316, 508, 10, 22); // 굴뚝
    win(274, 566, 14, 16, 0.8); win(310, 566, 14, 16, 0.6);
    function tree(x, y, s, col) {
      n.fillStyle = '#071022'; n.fillRect(x - 2.5 * s, y - 6 * s, 5 * s, 20 * s);
      n.fillStyle = col;
      n.beginPath(); n.arc(x - 11 * s, y - 6 * s, 12 * s, 0, Math.PI * 2); n.arc(x + 11 * s, y - 6 * s, 12 * s, 0, Math.PI * 2); n.arc(x, y - 17 * s, 15 * s, 0, Math.PI * 2); n.fill();
    }
    tree(362, 598, 1.15, '#0b1632'); tree(398, 604, 0.85, '#091330'); tree(28, 604, 1.0, '#0a1531');

    // ---- 광장 바닥 ----
    n.fillStyle = '#0a1126'; n.fillRect(0, GROUND_Y, DESIGN_W, POND_Y - GROUND_Y);
    n.strokeStyle = '#2a3a68'; n.lineWidth = 1.5; n.beginPath(); n.moveTo(0, GROUND_Y + 0.5); n.lineTo(DESIGN_W, GROUND_Y + 0.5); n.stroke();
    n.fillStyle = 'rgba(255,220,160,0.05)';
    n.beginPath(); n.ellipse(640, GROUND_Y + 14, 330, 20, 0, 0, Math.PI * 2); n.fill();
    // 바닥 포석 점
    n.fillStyle = 'rgba(120,150,230,0.10)';
    for (let i = 0; i < 34; i++) { const x = 300 + rnd() * 680, y = GROUND_Y + 8 + rnd() * 26; n.fillRect(x, y, 7, 2); }

    // ---- 무인 가판대 (광장 왼쪽·오른쪽) ----
    function stall(x, y, s, awn1, awn2) {
      n.fillStyle = dark2; n.fillRect(x, y + 16 * s, 84 * s, 30 * s); // 카운터
      n.fillStyle = dark; n.fillRect(x - 4 * s, y - 20 * s, 5 * s, 66 * s); n.fillRect(x + 83 * s, y - 20 * s, 5 * s, 66 * s); // 기둥
      // 차양 (줄무늬)
      for (let i = 0; i < 6; i++) {
        n.fillStyle = i % 2 === 0 ? awn1 : awn2;
        n.beginPath();
        const x1 = x - 8 * s + i * 17 * s, x2 = x1 + 17 * s;
        n.moveTo(x1, y - 22 * s); n.lineTo(x2, y - 22 * s); n.lineTo(x2 + 4 * s, y - 4 * s); n.quadraticCurveTo((x1 + x2) / 2 + 2 * s, y + 3 * s, x1 - 1 * s, y - 4 * s); n.closePath(); n.fill();
      }
      // 진열 단
      n.fillStyle = 'rgba(255,205,130,0.30)'; n.fillRect(x + 4 * s, y + 22 * s, 76 * s, 3 * s);
      // 작은 전구
      for (let i = 0; i < 3; i++) {
        const lx = x + 16 * s + i * 25 * s, ly = y - 1 * s;
        glowCircle(n, lx, ly, 9 * s, [255, 220, 140], 0.55);
        n.fillStyle = '#fff0c0'; n.beginPath(); n.arc(lx, ly, 2.2 * s, 0, Math.PI * 2); n.fill();
        lanterns.push({ x: lx, y: ly, r: 2.2 * s, rgb: [255, 220, 140], phase: rnd() * 6.28, amp: 0.25 });
      }
    }
    stall(330, 560, 1.05, '#7a2a3c', '#c8ae84');
    stall(872, 560, 1.05, '#2f4f7a', '#c8ae84');

    // ---- 오른쪽 집 + 온실 ----
    n.fillStyle = dark2; n.fillRect(942, 552, 72, GROUND_Y - 552);
    n.fillStyle = dark; n.beginPath(); n.moveTo(932, 554); n.lineTo(978, 514); n.lineTo(1024, 554); n.closePath(); n.fill();
    win(952, 568, 13, 15, 0.85); win(984, 568, 13, 15, 0.65);
    // 온실 돔
    const gx = 1100, gw = 100, gh = 104;
    n.save();
    n.beginPath(); n.moveTo(gx - gw, GROUND_Y); n.ellipse(gx, GROUND_Y, gw, gh, 0, Math.PI, 0, false); n.closePath();
    n.fillStyle = 'rgba(22, 58, 86, 0.62)'; n.fill();
    n.clip();
    // 불 켜진 유리 칸
    for (let i = 0; i < 16; i++) {
      if (rnd() < 0.42) {
        n.fillStyle = `rgba(255, 214, 130, ${0.10 + rnd() * 0.16})`;
        const px = gx - gw + rnd() * gw * 1.8, py = GROUND_Y - rnd() * gh * 0.9;
        n.fillRect(px, py, 16 + rnd() * 10, 12 + rnd() * 8);
      }
    }
    n.strokeStyle = 'rgba(110, 190, 215, 0.6)'; n.lineWidth = 1.6;
    for (let i = -4; i <= 5; i++) { n.beginPath(); n.moveTo(gx + i * 22, GROUND_Y); n.lineTo(gx + i * 8, GROUND_Y - gh); n.stroke(); }
    for (let j = 1; j <= 3; j++) {
      n.beginPath(); n.ellipse(gx, GROUND_Y, gw * (1 - j * 0.14), gh * (1 - j * 0.22), 0, Math.PI, 0); n.stroke();
    }
    n.restore();
    n.strokeStyle = '#2c4470'; n.lineWidth = 2.2;
    n.beginPath(); n.moveTo(gx - gw, GROUND_Y); n.ellipse(gx, GROUND_Y, gw, gh, 0, Math.PI, 0); n.stroke();
    n.fillStyle = dark; n.fillRect(gx - gw - 4, GROUND_Y - 12, gw * 2 + 8, 12);
    // 온실 안 은은한 빛무리
    glowCircle(n, gx, GROUND_Y - 40, 90, [110, 200, 210], 0.13);
    tree(1216, 604, 1.1, '#0b1632'); tree(1256, 600, 0.82, '#091330');

    // ---- 가로등 기둥 + 줄등 ----
    function pole(x, topY) {
      n.fillStyle = '#0a1128'; n.fillRect(x - 3, topY, 6, GROUND_Y - topY);
      n.fillStyle = '#131d3e'; n.beginPath(); n.arc(x, topY, 5, 0, Math.PI * 2); n.fill();
      glowCircle(n, x, topY - 2, 24, [255, 220, 150], 0.4);
      n.fillStyle = '#fff1c4'; n.beginPath(); n.arc(x, topY - 2, 3.6, 0, Math.PI * 2); n.fill();
      lanterns.push({ x, y: topY - 2, r: 3.6, rgb: [255, 222, 150], phase: rnd() * 6.28, amp: 0.3 });
    }
    pole(452, 498); pole(830, 498);

    // 줄등 (기둥 사이 처진 곡선)
    const STRING_COLORS = [[255, 96, 80], [255, 170, 70], [255, 222, 110], [255, 122, 194], [140, 220, 255]];
    function lanternString(x1, y1, x2, y2, sag, count, rBase) {
      n.strokeStyle = 'rgba(40, 55, 95, 0.95)'; n.lineWidth = 1.6;
      n.beginPath(); n.moveTo(x1, y1); n.quadraticCurveTo((x1 + x2) / 2, (y1 + y2) / 2 + sag * 2, x2, y2); n.stroke();
      for (let i = 0; i < count; i++) {
        const k = (i + 0.5) / count;
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 + sag * 2;
        const ix = (1 - k) * (1 - k) * x1 + 2 * (1 - k) * k * mx + k * k * x2;
        const iy = (1 - k) * (1 - k) * y1 + 2 * (1 - k) * k * my + k * k * y2;
        const rgb = STRING_COLORS[i % STRING_COLORS.length];
        const r = rBase * (0.9 + 0.25 * Math.sin(i * 1.7));
        glowCircle(n, ix, iy + r + 1, r * 4.2, rgb, 0.34);
        n.fillStyle = rgbStr(mixRgb(rgb, [255, 255, 255], 0.25)); n.beginPath(); n.ellipse(ix, iy + r + 1, r, r * 1.08, 0, 0, Math.PI * 2); n.fill();
        n.fillStyle = 'rgba(60, 30, 20, 0.55)'; n.fillRect(ix - r * 0.3, iy - 0.5, r * 0.6, r * 0.35);
        n.fillStyle = rgbStr(mixRgb(rgb, [120, 40, 30], 0.5)); n.fillRect(ix - 0.8, iy + r * 2, 1.6, r * 0.9);
        lanterns.push({ x: ix, y: iy + r + 1, r, rgb, phase: rnd() * 6.28, amp: 0.22 });
      }
    }
    lanternString(142, 384, 452, 498, 38, 5, 6.5);   // 마을회관 → 왼쪽 기둥
    lanternString(452, 498, 830, 498, 46, 11, 7.5);  // 광장 가로질러
    lanternString(830, 498, 1100, 486, 34, 6, 6.5);  // 오른쪽 기둥 → 온실

    // 광장 삼각 깃발 (기둥 사이)
    n.fillStyle = 'rgba(255, 122, 150, 0.55)';
    for (let i = 0; i < 9; i++) {
      const k = (i + 0.5) / 9;
      const x1 = 452, x2 = 830, y1 = 498, y2 = 498, mx = 641, my = 498 + 46 * 2;
      const ix = (1 - k) * (1 - k) * x1 + 2 * (1 - k) * k * mx + k * k * x2;
      const iy = (1 - k) * (1 - k) * y1 + 2 * (1 - k) * k * my + k * k * y2;
      n.fillStyle = i % 2 ? 'rgba(255, 190, 110, 0.55)' : 'rgba(255, 110, 150, 0.5)';
      n.beginPath(); n.moveTo(ix - 5, iy + 3); n.lineTo(ix + 5, iy + 3); n.lineTo(ix, iy + 13); n.closePath(); n.fill();
    }

    // ---- 연못 (앞쪽) ----
    const pond = n.createLinearGradient(0, POND_Y, 0, DESIGN_H);
    pond.addColorStop(0, '#0d1c40'); pond.addColorStop(0.35, '#0a1532'); pond.addColorStop(1, '#050a1c');
    n.fillStyle = pond; n.fillRect(0, POND_Y, DESIGN_W, DESIGN_H - POND_Y);
    n.strokeStyle = '#31457a'; n.lineWidth = 2; n.beginPath(); n.moveTo(0, POND_Y + 1); n.lineTo(DESIGN_W, POND_Y + 1); n.stroke();
    // 연못 둑 돌
    n.fillStyle = '#0a1128';
    for (let i = 0; i < 16; i++) {
      const x = rnd() * DESIGN_W;
      n.beginPath(); n.ellipse(x, POND_Y + 2, 14 + rnd() * 22, 5 + rnd() * 4, 0, Math.PI, 0); n.fill();
    }
    // 수련잎 실루엣
    n.fillStyle = '#0c1c2c';
    [[150, 692, 26, 8], [196, 702, 18, 6], [1120, 688, 24, 7], [1070, 700, 16, 5]].forEach(([x, y, rx, ry]) => {
      n.beginPath(); n.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); n.fill();
    });
    // 연못 위 옅은 달빛 기둥
    const mg = n.createLinearGradient(1092, POND_Y, 1092, DESIGN_H);
    mg.addColorStop(0, 'rgba(200,215,255,0.13)'); mg.addColorStop(1, 'rgba(200,215,255,0)');
    n.fillStyle = mg; n.beginPath(); n.moveTo(1056, POND_Y); n.lineTo(1128, POND_Y); n.lineTo(1168, DESIGN_H); n.lineTo(1016, DESIGN_H); n.closePath(); n.fill();

    // 수면 반짝임 선 목록
    const waterLines = [];
    for (let i = 0; i < 24; i++) {
      waterLines.push({ x: rnd() * DESIGN_W, y: POND_Y + 8 + rnd() * 58, w: 18 + rnd() * 46, phase: rnd() * 6.28, speed: 0.6 + rnd() * 1.4 });
    }
    // 별 반짝임은 far 레이어 위, 동적 목록으로 넘김
    return { far, near, stars, lanterns, waterLines };
  }

  /* 스프라이트 캐시(색상별 방사형 글로우) */
  const spriteCache = new Map();
  function glowSprite(rgb) {
    const r = clamp(Math.round(rgb[0] / 6) * 6, 0, 252);
    const g = clamp(Math.round(rgb[1] / 6) * 6, 0, 252);
    const b = clamp(Math.round(rgb[2] / 6) * 6, 0, 252);
    const key = (r << 16) | (g << 8) | b;
    let c = spriteCache.get(key);
    if (c) return c;
    c = makeCanvas(64, 64);
    const x = c.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    const hi = lighten([r, g, b], 0.75);
    gr.addColorStop(0.00, 'rgba(255,255,255,1)');
    gr.addColorStop(0.14, rgbStr(hi, 0.95));
    gr.addColorStop(0.36, rgbStr([r, g, b], 0.62));
    gr.addColorStop(0.66, rgbStr([r, g, b], 0.2));
    gr.addColorStop(1.00, rgbStr([r, g, b], 0));
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    spriteCache.set(key, c);
    return c;
  }
  /* 연기 퍼프 스프라이트 (한 번만) */
  /* 순수 색 글로우(흰 심 없음) — 넓은 환경광/수면 반영용 */
  const haloSpriteCache = new Map();
  function haloSprite(rgb) {
    const r = clamp(Math.round(rgb[0] / 8) * 8, 0, 248);
    const g = clamp(Math.round(rgb[1] / 8) * 8, 0, 248);
    const b = clamp(Math.round(rgb[2] / 8) * 8, 0, 248);
    const key = (r << 16) | (g << 8) | b;
    let c = haloSpriteCache.get(key);
    if (c) return c;
    c = makeCanvas(128, 128);
    const x = c.getContext('2d');
    const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0.00, rgbStr([r, g, b], 0.9));
    gr.addColorStop(0.30, rgbStr([r, g, b], 0.5));
    gr.addColorStop(0.62, rgbStr([r, g, b], 0.16));
    gr.addColorStop(1.00, rgbStr([r, g, b], 0));
    x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
    haloSpriteCache.set(key, c);
    return c;
  }
  let smokeSprite = null;
  function getSmokeSprite() {
    if (smokeSprite) return smokeSprite;
    smokeSprite = makeCanvas(128, 128);
    const x = smokeSprite.getContext('2d');
    const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(150,165,215,0.55)');
    gr.addColorStop(0.5, 'rgba(120,135,190,0.22)');
    gr.addColorStop(1, 'rgba(120,135,190,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
    return smokeSprite;
  }
  let vignetteCanvas = null;
  function getVignette() {
    if (vignetteCanvas) return vignetteCanvas;
    vignetteCanvas = makeCanvas(DESIGN_W, DESIGN_H);
    const x = vignetteCanvas.getContext('2d');
    const gr = x.createRadialGradient(DESIGN_W / 2, DESIGN_H * 0.44, DESIGN_H * 0.34, DESIGN_W / 2, DESIGN_H * 0.5, DESIGN_H * 0.86);
    gr.addColorStop(0, 'rgba(2,4,14,0)');
    gr.addColorStop(0.72, 'rgba(2,4,14,0.22)');
    gr.addColorStop(1, 'rgba(2,4,14,0.62)');
    x.fillStyle = gr; x.fillRect(0, 0, DESIGN_W, DESIGN_H);
    return vignetteCanvas;
  }

  /* =====================================================================
     Engine — 시뮬레이션 + 잔상(trail) 레이어 + 최종 합성
     ===================================================================== */
  function createEngine(opts) {
    opts = Object.assign({ seed: 20261219, backdrop: false, water: false, fit: 'contain', trailAlpha: 1, trailTau: 0.50, onBurst: null }, opts || {});
    const trail = makeCanvas(DESIGN_W, DESIGN_H);
    const tctx = trail.getContext('2d');
    let bg = null;
    let viewW = DESIGN_W, viewH = DESIGN_H;

    const E = {
      time: 0, burstCount: 0, lastBurst: null,
      parts: [], rockets: [], flashes: [], smokes: [], bursts: [],
      trailCanvas: trail,
      opts,
      /* ---- 상태 초기화 ---- */
      reset(clearTrail) {
        E.time = 0; E.burstCount = 0; E.lastBurst = null;
        E.parts.length = 0; E.rockets.length = 0; E.flashes.length = 0; E.smokes.length = 0; E.bursts.length = 0;
        if (clearTrail !== false) {
          tctx.setTransform(1, 0, 0, 1, 0, 0);
          tctx.globalCompositeOperation = 'source-over';
          tctx.globalAlpha = 1;
          tctx.clearRect(0, 0, DESIGN_W, DESIGN_H);
        }
      },

      /* ---- 특정 시각까지 결정적 시뮬레이션 (스틸 캡처·미리보기 스크럽용) ---- */
      seek(t, dt) {
        dt = dt || 1 / 60;
        E.reset(true);
        const target = clamp(t, 0, LOOP_SECONDS - 1e-4);
        let cur = 0;
        while (cur < target - 1e-6) {
          const stepDt = Math.min(dt, target - cur);
          E.step(stepDt);
          cur += stepDt;
        }
      },

      /* ---- 이벤트(발사 / 개화) ---- */
      _fireEvents(a, b) {
        for (let i = 0; i < PLAN.length; i++) {
          const s = PLAN[i];
          if (s.t >= a && s.t < b) E._launch(s);
          if (s.burstT >= a && s.burstT < b) E._burst(s);
        }
      },
      _launch(s) {
        E.rockets.push({ plan: s });
      },
      _burst(s) {
        // 로켓 제거
        for (let i = E.rockets.length - 1; i >= 0; i--) if (E.rockets[i].plan === s) E.rockets.splice(i, 1);
        const cfg = TYPE_DEFAULTS[s.type] || TYPE_DEFAULTS.chrysanthemum;
        const rnd = mulberry32(s.seed);
        const n = s.n || 140;
        const life = s.life || 2.0;
        const R = s.size;
        const palKey = s.pal || 'gold';
        const basePal = PALETTES[palKey] || PALETTES.gold;
        const drag = cfg.drag, gy = cfg.g;
        const k = drag / Math.max(0.05, 1 - Math.exp(-drag * life)); // 목표 반지름 R 에 닿는 초기 속도 계수
        const x = s.x1, y = s.y;
        const type = s.type;

        function pickPal() {
          if (palKey === 'multi') return PALETTES[MULTI_KEYS[Math.floor(rnd() * MULTI_KEYS.length)]];
          return basePal;
        }
        function addPart(vx, vy, o) {
          const pal = o && o.pal ? o.pal : pickPal();
          const main = vary(mixRgb(pal.main, pal.core, 0.05 + rnd() * 0.10), rnd, 0.07);
          E.parts.push({
            x, y, vx, vy,
            age: 0, life: o && o.life ? o.life : life * (0.86 + rnd() * 0.22),
            size: (o && o.size ? o.size : cfg.size) * (0.82 + rnd() * 0.4),
            rgb: main, tailRgb: mixRgb(pal.tail, pal.main, 0.35),
            drag: (o && o.drag) || drag, gy: (o && o.gy !== undefined ? o.gy : gy),
            flicker: rnd() < ((o && o.flicker !== undefined) ? o.flicker : cfg.flicker),
            phase: rnd() * Math.PI * 2,
            dim: (o && o.dim) || 1,
            hot: type !== 'willow'
          });
        }

        if (type === 'heart' || type === 'star') {
          /* 모양 폭죽: 테두리 + 속 채우기 */
          const nEdge = Math.floor(n * 0.76), nFill = n - nEdge;
          const shapeFrom = (u) => {
            if (type === 'heart') return heartPoint(u);
            return starEdgeSample(rnd);
          };
          for (let i = 0; i < nEdge; i++) {
            const u = type === 'heart' ? (i / nEdge) * Math.PI * 2 + (rnd() - 0.5) * 0.04 : rnd();
            const p = shapeFrom(u);
            const jx = 1 + (rnd() - 0.5) * 0.05, jy = 1 + (rnd() - 0.5) * 0.05;
            const sp = R * k * (0.96 + rnd() * 0.08) * (type === 'star' ? 0.98 : 1);
            addPart(p[0] * jx * sp, p[1] * jy * sp, { size: cfg.size * 0.95, life: life * (0.9 + rnd() * 0.18) });
          }
          for (let i = 0; i < nFill; i++) {
            const p = shapeFrom(rnd() * Math.PI * 2);
            const sc = 0.25 + rnd() * 0.55;
            const sp = R * k * 0.82 * sc;
            addPart(p[0] * sp, p[1] * sp, { size: cfg.size * 0.58, life: life * (0.55 + rnd() * 0.25), flicker: rnd() < 0.2, dim: 0.55 });
          }
        } else if (type === 'willow') {
          /* 버드나무: 크게 퍼진 뒤 중력에 길게 흘러내림 */
          for (let i = 0; i < n; i++) {
            const ang = (i / n) * Math.PI * 2 + (rnd() - 0.5) * 0.35;
            const rf = Math.pow(rnd(), 0.55);
            const sp = R * k * (0.4 + 0.62 * rf) * (1 + (rnd() - 0.5) * cfg.speedJitter);
            const pal = palKey === 'multi' ? PALETTES[MULTI_KEYS[Math.floor(rnd() * MULTI_KEYS.length)]] : basePal;
            addPart(Math.cos(ang) * sp * 0.9, Math.sin(ang) * sp * 0.72 - R * 0.16, { pal, life: life * (0.82 + rnd() * 0.28), size: cfg.size * (0.78 + rnd() * 0.35), flicker: rnd() < 0.3 });
          }
          // 심지: 잠깐 반짝이는 밝은 중심
          for (let i = 0; i < 18; i++) {
            const ang = rnd() * Math.PI * 2, sp = R * 0.4 * k * rnd();
            addPart(Math.cos(ang) * sp, Math.sin(ang) * sp, { life: life * 0.35, size: cfg.size * 1.1, pal: { core: PALETTES.gold.core, main: PALETTES.gold.core, tail: PALETTES.gold.main } });
          }
        } else if (type === 'glitter') {
          /* 반짝이: 넓게 흩어지며 깜빡이는 가루 */
          const keys = palKey === 'multi' ? MULTI_KEYS : [palKey, 'silver'];
          for (let i = 0; i < n; i++) {
            const ang = rnd() * Math.PI * 2;
            const rf = Math.pow(rnd(), 0.7);
            const sp = R * k * (0.28 + 0.72 * rf);
            const pk = keys[Math.floor(rnd() * keys.length)];
            const pal = PALETTES[pk] || PALETTES.gold;
            addPart(Math.cos(ang) * sp, Math.sin(ang) * sp, { pal, life: life * (0.55 + rnd() * 0.45), size: cfg.size * (0.7 + rnd() * 0.5), flicker: true });
          }
          // 중심 섬광 알갱이
          for (let i = 0; i < 26; i++) {
            const ang = rnd() * Math.PI * 2, sp = R * k * (0.7 + rnd() * 0.3);
            addPart(Math.cos(ang) * sp, Math.sin(ang) * sp, { pal: { core: PALETTES.gold.core, main: PALETTES.gold.core, tail: PALETTES.gold.main }, life: life * 0.4, size: cfg.size * 1.05, flicker: true });
          }
        } else {
          /* 국화(chrysanthemum) · 피오니(peony) */
          const ringFrac = type === 'peony' ? cfg.ringFrac : cfg.ringFrac;
          const nRing = Math.floor(n * ringFrac), nIn = n - nRing;
          for (let i = 0; i < nRing; i++) {
            const ang = (i / nRing) * Math.PI * 2 + (rnd() - 0.5) * 0.22;
            const sp = R * k * (0.9 + rnd() * 0.12) * (1 + (rnd() - 0.5) * cfg.speedJitter * 0.5);
            addPart(Math.cos(ang) * sp, Math.sin(ang) * sp, { life: life * (0.9 + rnd() * 0.18) });
          }
          for (let i = 0; i < nIn; i++) {
            const ang = rnd() * Math.PI * 2;
            const rf = 0.22 + Math.pow(rnd(), 0.8) * 0.62;
            const sp = R * k * rf;
            addPart(Math.cos(ang) * sp, Math.sin(ang) * sp, { life: life * (0.6 + rnd() * 0.35), size: cfg.size * 0.82, flicker: rnd() < 0.25 });
          }
          // 국화 심지(내부 다른 색 꽃술) — multi/gold 계열에 작은 포인트
          if (type === 'chrysanthemum' && (palKey === 'gold' || palKey === 'multi')) {
            const innerPal = palKey === 'gold' ? PALETTES.silver : PALETTES.pink;
            for (let i = 0; i < 26; i++) {
              const ang = rnd() * Math.PI * 2, sp = R * k * (0.28 + rnd() * 0.26);
              addPart(Math.cos(ang) * sp, Math.sin(ang) * sp, { pal: innerPal, life: life * 0.5, size: cfg.size * 0.9, flicker: true });
            }
          }
        }

        // 개화 섬광
        E.flashes.push({ x, y, r: R * 1.9, rgb: mixRgb(basePal.main, basePal.core, 0.35), age: 0, life: 0.24 });
        // 연기 퍼프
        for (let i = 0; i < 4; i++) {
          const ang = rnd() * Math.PI * 2, sp = 8 + rnd() * 20;
          E.smokes.push({
            x: x + (rnd() - 0.5) * R * 0.4, y: y + (rnd() - 0.5) * R * 0.4,
            vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 6 - rnd() * 8,
            r0: R * (0.4 + rnd() * 0.3), r1: R * (1.1 + rnd() * 0.5),
            age: 0, life: 1.8 + rnd() * 0.8, rot: rnd() * 6.28
          });
        }
        // 환경광·수면 반영용 활성 폭발 기록
        E.bursts.push({ x, y, size: R, rgb: mixRgb(basePal.main, basePal.core, 0.2), age: 0, life: 2.6, type });
        const burstInfo = { index: s.index, x, y, designX: s.x1, designY: s.y, size: R, type, pal: palKey, n, time: E.time };
        E.burstCount += 1; E.lastBurst = burstInfo;
        if (typeof E.opts.onBurst === 'function') { try { E.opts.onBurst(burstInfo); } catch (err) { /* 연출 콜백 오류는 무시 */ } }
      },

      _clearTrail() {
        tctx.setTransform(1, 0, 0, 1, 0, 0);
        tctx.globalCompositeOperation = 'source-over';
        tctx.globalAlpha = 1;
        tctx.clearRect(0, 0, DESIGN_W, DESIGN_H);
      },

      /* ---- 한 스텝: 시간 진행 → 이벤트 → 물리 → 잔상 레이어에 그리기 ---- */
      step(dt) {
        dt = Math.min(dt, 0.05);
        if (dt <= 0) return;
        const prev = E.time;
        let t = prev + dt, wrapped = false;
        if (t >= LOOP_SECONDS) { t -= LOOP_SECONDS; wrapped = true; }
        if (!wrapped) {
          E._fireEvents(prev, t);
        } else {
          E._fireEvents(prev, LOOP_SECONDS);
          // 루프 경계: 동적 상태 초기화 후 새 사이클 시작
          E.parts.length = 0; E.rockets.length = 0; E.flashes.length = 0; E.smokes.length = 0; E.bursts.length = 0;
          E._clearTrail();
          E._fireEvents(0, t);
        }
        E.time = t;

        /* --- 물리 업데이트 --- */
        const parts = E.parts;
        let w = 0;
        for (let i = 0; i < parts.length; i++) {
          const p = parts[i];
          p.age += dt;
          if (p.age >= p.life) continue;
          const kd = Math.exp(-p.drag * dt);
          p.vx *= kd;
          p.vy = p.vy * kd + p.gy * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          parts[w++] = p;
        }
        parts.length = w;
        for (let i = E.flashes.length - 1; i >= 0; i--) { E.flashes[i].age += dt; if (E.flashes[i].age >= E.flashes[i].life) E.flashes.splice(i, 1); }
        for (let i = E.smokes.length - 1; i >= 0; i--) {
          const s = E.smokes[i]; s.age += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= Math.exp(-0.6 * dt); s.vy *= Math.exp(-0.4 * dt); s.vy -= 3 * dt;
          if (s.age >= s.life) E.smokes.splice(i, 1);
        }
        for (let i = E.bursts.length - 1; i >= 0; i--) { E.bursts[i].age += dt; if (E.bursts[i].age >= E.bursts[i].life) E.bursts.splice(i, 1); }

        /* --- 잔상 레이어 갱신 --- */
        E._renderTrail(dt, t);
      },

      _renderTrail(dt, t) {
        const g = tctx;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalAlpha = 1;
        // 1) 기존 잔상을 서서히 지움 (입자가 많을 땐 조금 빨리 지워 포화를 줄인다)
        g.globalCompositeOperation = 'destination-out';
        const tauMul = clamp(1500 / Math.max(1500, E.parts.length), 0.6, 1);
        const fade = 1 - Math.exp(-dt / (E.opts.trailTau * tauMul));
        g.fillStyle = 'rgba(0,0,0,' + fade.toFixed(4) + ')';
        g.fillRect(0, 0, DESIGN_W, DESIGN_H);
        // 2) 새 빛을 가산 합성
        g.globalCompositeOperation = 'lighter';

        // 2-a) 상승 중인 로켓 (발사 꼬리)
        for (const r of E.rockets) {
          const s = r.plan;
          const p = clamp((t - s.t) / s.rise, 0, 1);
          if (p <= 0 || p >= 1) continue;
          const ease = 1 - Math.pow(1 - p, 2.1);
          const x = lerp(s.x0, s.x1, p);
          const y = lerp(GROUND_Y, s.y, ease);
          const sp = glowSprite([255, 236, 190]);
          g.globalAlpha = 0.8;
          g.drawImage(sp, x - 9, y - 9, 18, 18);
          // 잔불 파편
          for (let k = 0; k < 3; k++) {
            const ph = t * 60 + k * 2.1 + s.index;
            const jx = Math.sin(ph) * 2.6, jy = Math.cos(ph * 1.3) * 2.6 + 4;
            g.globalAlpha = 0.35 + 0.3 * Math.sin(ph * 2.3);
            g.drawImage(glowSprite([255, 190, 110]), x + jx - 4, y + jy - 4, 8, 8);
          }
        }
        g.globalAlpha = 1;

        // 2-b) 개화 섬광 (퍼지는 동안 빠르게 사그라드는 은은한 번쩍임)
        for (const fl of E.flashes) {
          const k = fl.age / fl.life;
          const a = Math.pow(1 - k, 2.0) * 0.065;  // 트레일 레이어에 매 프레임 누적되므로 아주 낮게
          const sp = haloSprite(fl.rgb);
          const r = fl.r * (0.75 + 0.5 * Math.sqrt(k));
          g.globalAlpha = a;
          g.drawImage(sp, fl.x - r, fl.y - r, r * 2, r * 2);
          g.globalAlpha = a * 0.65;
          const rc = r * 0.22;
          g.drawImage(glowSprite([255, 246, 224]), fl.x - rc, fl.y - rc, rc * 2, rc * 2);
        }
        g.globalAlpha = 1;

        // 2-c) 폭죽 입자
        const parts = E.parts;
        // 피날레처럼 입자가 많이 겹칠 때는 자동 노출 보정으로 하얀 포화를 줄인다
        const expMul = clamp(1300 / Math.max(1300, parts.length), 0.30, 1);
        for (let i = 0; i < parts.length; i++) {
          const p = parts[i];
          const lt = p.age / p.life;
          let a = Math.pow(1 - lt, 1.32);
          // 개화 직후 뭉쳐 있을 때는 아주 옅게(잔상 레이어 누적으로 인한 하얀 덩어리 방지), 퍼지면서 본래 밝기로
          a *= (0.04 + 0.96 * smoothstep(0.05, 0.5, lt));
          a *= 0.74 * p.dim * expMul;
          if (p.flicker) {
            const fl = Math.sin(p.age * 46 + p.phase) * Math.sin(p.age * 17.3 + p.phase * 1.7);
            a *= fl > -0.15 ? 1 : 0.22;
          }
          if (a <= 0.012) continue;
          // 색: 초반엔 뜨겁게(밝게), 후반엔 잔광 쪽으로 식음
          const col = lt < 0.4 ? mixRgb(p.rgb, [255, 255, 255], (0.4 - lt) * 0.26) : mixRgb(p.rgb, p.tailRgb, (lt - 0.4) * 0.7);
          const sp = glowSprite(col);
          const sz = p.size * (4.0 - 1.3 * lt);
          g.globalAlpha = clamp(a, 0, 1);
          g.drawImage(sp, p.x - sz / 2, p.y - sz / 2, sz, sz);
        }
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
      },

      _ensureBackdrop() { if (!bg) bg = buildBackdrop(); return bg; },

      /* ---- 메인 캔버스에 전체 프레임(배경 + 폭죽 + 반사 + 등불 + 비네트) ---- */
      draw(ctx, w, h) {
        const W = w || ctx.canvas.width, H = h || ctx.canvas.height;
        const B = E._ensureBackdrop();
        const t = E.time;
        const s = Math.max(W / DESIGN_W, H / DESIGN_H);
        const ox = (W - DESIGN_W * s) / 2, oy = (H - DESIGN_H * s) / 2;
        // 루프 끝 페이드아웃
        const endFade = clamp((LOOP_SECONDS - t) / 0.30, 0, 1);

        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = '#030616';
        ctx.fillRect(0, 0, W, H);
        ctx.translate(ox, oy);
        ctx.scale(s, s);

        // 1) 먼 배경
        ctx.drawImage(B.far, 0, 0, DESIGN_W, DESIGN_H);

        // 2) 별 반짝임
        ctx.globalCompositeOperation = 'lighter';
        const starSpr = glowSprite([220, 232, 255]);
        for (let i = 0; i < B.stars.length; i++) {
          const st = B.stars[i];
          const tw = 0.55 + 0.45 * Math.sin(t * st.speed + st.phase);
          const a = st.base * tw * endFade;
          if (a <= 0.02) continue;
          const sz = st.r * (st.big ? 7 : 4.2);
          ctx.globalAlpha = a;
          ctx.drawImage(starSpr, st.x - sz / 2, st.y - sz / 2, sz, sz);
        }
        ctx.globalAlpha = 1;

        // 3) 연기 (source-over, 불빛 뒤에 옅게)
        ctx.globalCompositeOperation = 'source-over';
        const smoke = getSmokeSprite();
        for (let i = 0; i < E.smokes.length; i++) {
          const sm = E.smokes[i];
          const k = sm.age / sm.life;
          const a = 0.16 * smoothstep(0, 0.12, k) * (1 - smoothstep(0.35, 1, k));
          if (a <= 0.004) continue;
          const r = lerp(sm.r0, sm.r1, Math.pow(k, 0.6));
          ctx.save();
          ctx.translate(sm.x, sm.y);
          ctx.rotate(sm.rot + k * 0.4);
          ctx.globalAlpha = a;
          ctx.drawImage(smoke, -r, -r, r * 2, r * 2);
          ctx.restore();
        }
        ctx.globalAlpha = 1;

        // 4) 폭죽 잔상 레이어 (가산)
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = endFade;
        ctx.drawImage(E.trailCanvas, 0, 0, DESIGN_W, DESIGN_H);
        ctx.globalAlpha = 1;

        // 5) 하늘 환경광 (개화 직후 퍼지는 은은한 빛)
        for (let i = 0; i < E.bursts.length; i++) {
          const b = E.bursts[i];
          const e = Math.exp(-b.age * 1.55) * endFade;
          const a = 0.085 * e * (b.size / 190);
          if (a <= 0.004) continue;
          const sp = haloSprite(b.rgb);
          const r = b.size * 2.9;
          ctx.globalAlpha = clamp(a, 0, 1);
          ctx.drawImage(sp, b.x - r, b.y - r, r * 2, r * 2);
        }
        ctx.globalAlpha = 1;

        // 6) 마을 실루엣 레이어 (폭죽이 건물 뒤로 지나가는 것처럼 덮음)
        ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(B.near, 0, 0, DESIGN_W, DESIGN_H);

        // 7) 수면 반사 (연못 영역에 폭죽을 눌러 뒤집어 비춤)
        if (E.opts.water) {
          const kRef = (DESIGN_H - POND_Y) / POND_Y;
          ctx.save();
          ctx.beginPath(); ctx.rect(0, POND_Y, DESIGN_W, DESIGN_H - POND_Y); ctx.clip();
          ctx.globalCompositeOperation = 'lighter';
          for (let i = 0; i < 3; i++) {
            const y0 = POND_Y + i * 23;
            ctx.save();
            ctx.beginPath(); ctx.rect(0, y0, DESIGN_W, 23); ctx.clip();
            const dx = Math.sin(t * 2.1 + i * 2.3) * (2.2 + i * 1.7);
            ctx.translate(dx, DESIGN_H);
            ctx.scale(1, -kRef);
            ctx.globalAlpha = (0.55 - i * 0.08) * endFade * E.opts.trailAlpha;
            ctx.drawImage(E.trailCanvas, 0, 0, DESIGN_W, DESIGN_H);
            ctx.restore();
          }
          // 수면 잔물결 반짝임
          ctx.globalAlpha = 1;
          ctx.strokeStyle = 'rgba(150, 180, 255, 0.75)';
          for (let i = 0; i < B.waterLines.length; i++) {
            const wl = B.waterLines[i];
            const a = 0.05 + 0.05 * Math.sin(t * wl.speed + wl.phase);
            if (a <= 0.01) continue;
            ctx.globalAlpha = a;
            ctx.lineWidth = 1.3;
            ctx.beginPath(); ctx.moveTo(wl.x, wl.y); ctx.lineTo(wl.x + wl.w, wl.y); ctx.stroke();
          }
          ctx.restore();
        }
        ctx.globalAlpha = 1;

        // 8) 줄등·가로등·전구의 숨쉬는 불빛
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < B.lanterns.length; i++) {
          const L = B.lanterns[i];
          const breathe = 1 + (L.amp || 0.25) * Math.sin(t * 2.3 + L.phase);
          const sp = glowSprite(L.rgb);
          const r = L.r * 4.6 * breathe;
          ctx.globalAlpha = 0.5;
          ctx.drawImage(sp, L.x - r, L.y - r, r * 2, r * 2);
        }
        // 9) 광장 바닥에 내려앉는 폭죽 빛
        for (let i = 0; i < E.bursts.length; i++) {
          const b = E.bursts[i];
          const e = Math.exp(-b.age * 1.9) * endFade;
          const a = 0.085 * e * (b.size / 190);
          if (a <= 0.004) continue;
          const sp = haloSprite(b.rgb);
          const rx = b.size * 2.5, ry = b.size * 0.62;
          ctx.save();
          ctx.translate(clamp(b.x, 80, DESIGN_W - 80), GROUND_Y + 18);
          ctx.scale(1, ry / rx);
          ctx.globalAlpha = clamp(a, 0, 1);
          ctx.drawImage(sp, -rx, -rx, rx * 2, rx * 2);
          ctx.restore();
        }
        ctx.globalAlpha = 1;

        // 10) 비네트
        ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(getVignette(), 0, 0, DESIGN_W, DESIGN_H);
        ctx.restore();
      },

      /* ---- 게임 마을 캔버스 위에 폭죽만 덧그리기 (backdrop:false 용) ---- */
      drawFireworksOnly(ctx, w, h) {
        const W = w || ctx.canvas.width, H = h || ctx.canvas.height;
        const t = E.time;
        const endFade = clamp((LOOP_SECONDS - t) / 0.30, 0, 1);
        // 어떤 화면 비율에서도 잘리지 않는 contain 맞춤 — 마을 위 투명 오버레이로 상공에 띄운다
        const s = Math.min(W / DESIGN_W, H / DESIGN_H);
        const ox = (W - DESIGN_W * s) / 2;
        const oy = Math.max(0, (H - DESIGN_H * s) * 0.08);
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.clearRect(0, 0, W, H);
        ctx.translate(ox, oy);
        ctx.scale(s, s);

        // 1) 개화 주변의 옅은 상공 환경광 (마을 색조를 해치지 않게 매우 은은하게)
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < E.bursts.length; i++) {
          const b = E.bursts[i];
          const e = Math.exp(-b.age * 1.75) * endFade;
          const a = 0.075 * e * (b.size / 190);
          if (a <= 0.004) continue;
          const sp = haloSprite(b.rgb);
          const r = b.size * 3.1;
          ctx.globalAlpha = clamp(a, 0, 1);
          ctx.drawImage(sp, b.x - r, b.y - r, r * 2, r * 2);
        }
        ctx.globalAlpha = 1;

        // 2) 잔상 트레일(상승 로켓·꼬리·섬광·연기) — 투명 레이어 그대로 합성
        ctx.globalAlpha = endFade * E.opts.trailAlpha;
        ctx.drawImage(E.trailCanvas, 0, 0, DESIGN_W, DESIGN_H);
        ctx.globalAlpha = 1;

        // 3) 현재 프레임 입자를 한 번 더 선명하게 (작은 화면에서도 또렷한 폭발)
        const parts = E.parts;
        const expMul = clamp(1300 / Math.max(1300, parts.length), 0.34, 1);
        for (let i = 0; i < parts.length; i++) {
          const p = parts[i];
          const lt = p.age / p.life;
          let a = Math.pow(1 - lt, 1.25) * (0.05 + 0.95 * smoothstep(0.04, 0.45, lt)) * 0.82 * p.dim * expMul * endFade;
          if (p.flicker) {
            const fl = Math.sin(p.age * 46 + p.phase) * Math.sin(p.age * 17.3 + p.phase * 1.7);
            a *= fl > -0.15 ? 1 : 0.22;
          }
          if (a <= 0.015) continue;
          const col = lt < 0.4 ? mixRgb(p.rgb, [255, 255, 255], (0.4 - lt) * 0.26) : mixRgb(p.rgb, p.tailRgb, (lt - 0.4) * 0.7);
          const sp = glowSprite(col);
          const sz = p.size * (3.8 - 1.15 * lt);
          ctx.globalAlpha = clamp(a, 0, 1);
          ctx.drawImage(sp, p.x - sz / 2, p.y - sz / 2, sz, sz);
        }
        ctx.globalAlpha = 1;

        // 4) 광장·연못 위에 번지는 폭발 빛 반사 (살아 있는 마을 바닥에만 가볍게 얹음)
        for (let i = 0; i < E.bursts.length; i++) {
          const b = E.bursts[i];
          const e = Math.exp(-b.age * 2.0) * endFade;
          const a = 0.075 * e * (b.size / 190);
          if (a <= 0.004) continue;
          const sp = haloSprite(b.rgb);
          const rx = b.size * 2.2, ry = b.size * 0.48;
          ctx.save();
          ctx.translate(clamp(b.x, 90, DESIGN_W - 90), GROUND_Y + 18);
          ctx.scale(1, ry / rx);
          ctx.globalAlpha = clamp(a, 0, 1);
          ctx.drawImage(sp, -rx, -rx, rx * 2, rx * 2);
          ctx.restore();
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        ctx.restore();
      }
    };
    return E;
  }

  /* =====================================================================
     SFX — Web Audio 합성 폭죽 소리 (외부 오디오 파일 없음)
     "쉬이이익—"(발사 휘슬) · "펑!"(개화 저음+몸통) · "파지직"(잔불 크래클)
     ===================================================================== */
  function createSfx(opts) {
    opts = Object.assign({ volume: 0.72 }, opts || {});
    const S = {
      ctx: null, master: null, comp: null, noise: null,
      enabled: true, prev: 0, volume: opts.volume,

      unlock() {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) return false;
        if (!S.ctx) {
          const ac = new AC();
          S.ctx = ac;
          S.comp = ac.createDynamicsCompressor();
          S.comp.threshold.value = -18; S.comp.knee.value = 22; S.comp.ratio.value = 5; S.comp.attack.value = 0.004; S.comp.release.value = 0.22;
          S.master = ac.createGain();
          S.master.gain.value = S.enabled ? S.volume : 0;
          S.master.connect(S.comp); S.comp.connect(ac.destination);
          // 노이즈 버퍼 (1.6초, LCG로 결정적 생성)
          const len = Math.floor(ac.sampleRate * 1.6);
          const buf = ac.createBuffer(1, len, ac.sampleRate);
          const d = buf.getChannelData(0);
          let seed = 0x1234ABCD;
          for (let i = 0; i < len; i++) {
            seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
            d[i] = ((seed >>> 8) / 8388608) - 1;
          }
          S.noise = buf;
        }
        if (S.ctx.state === 'suspended') S.ctx.resume();
        return true;
      },

      setEnabled(on) {
        S.enabled = !!on;
        if (S.ctx) S.master.gain.setTargetAtTime(S.enabled ? S.volume : 0, S.ctx.currentTime, 0.04);
      },

      sync(t) { S.prev = t; },

      /* ---- 소리 한 벌 ---- */
      _noiseSrc(t0, dur, offset) {
        const ac = S.ctx;
        const src = ac.createBufferSource();
        src.buffer = S.noise; src.loop = true;
        src.start(t0, offset || 0);
        src.stop(t0 + dur);
        return src;
      },
      _pan(pan) {
        const ac = S.ctx;
        if (pan === undefined || !ac.createStereoPanner) return S.master;
        const p = ac.createStereoPanner();
        p.pan.value = clamp(pan, -1, 1);
        p.connect(S.master);
        return p;
      },
      _launch(when, dur, pan) {
        const ac = S.ctx;
        const t0 = Math.max(ac.currentTime, when);
        const out = S._pan(pan);
        // 1) 휘슬: "쉬이이익—" 상승하는 사인파
        const o = ac.createOscillator(); o.type = 'triangle';
        o.frequency.setValueAtTime(470, t0);
        o.frequency.exponentialRampToValueAtTime(1480, t0 + dur * 0.82);
        o.frequency.exponentialRampToValueAtTime(1080, t0 + dur);
        const og = ac.createGain();
        og.gain.setValueAtTime(0.0001, t0);
        og.gain.exponentialRampToValueAtTime(0.03, t0 + dur * 0.28);
        og.gain.setValueAtTime(0.03, t0 + dur * 0.85);
        og.gain.exponentialRampToValueAtTime(0.0001, t0 + dur * 1.02);
        o.connect(og); og.connect(out);
        o.start(t0); o.stop(t0 + dur * 1.05);
        // 2) 밴드패스 노이즈: 바람 가르는 소리
        const src = S._noiseSrc(t0, dur * 1.02, Math.random() * 0.8);
        const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 5;
        bp.frequency.setValueAtTime(1100, t0);
        bp.frequency.exponentialRampToValueAtTime(3200, t0 + dur * 0.85);
        const ng = ac.createGain();
        ng.gain.setValueAtTime(0.0001, t0);
        ng.gain.exponentialRampToValueAtTime(0.045, t0 + dur * 0.16);
        ng.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        src.connect(bp); bp.connect(ng); ng.connect(out);
      },
      _boom(when, power, pan) {
        const ac = S.ctx;
        const t0 = Math.max(ac.currentTime, when);
        const out = S._pan(pan);
        // 1) 저음 "펑": 사인 150→42Hz
        const o = ac.createOscillator(); o.type = 'sine';
        o.frequency.setValueAtTime(150, t0);
        o.frequency.exponentialRampToValueAtTime(42, t0 + 0.28);
        const og = ac.createGain();
        og.gain.setValueAtTime(0.0001, t0);
        og.gain.exponentialRampToValueAtTime(0.5 * power, t0 + 0.012);
        og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42);
        o.connect(og); og.connect(out);
        o.start(t0); o.stop(t0 + 0.46);
        // 2) 몸통: 로우패스 노이즈
        const src = S._noiseSrc(t0, 0.72, Math.random() * 0.6);
        const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.7;
        lp.frequency.setValueAtTime(1500, t0);
        lp.frequency.exponentialRampToValueAtTime(260, t0 + 0.5);
        const ng = ac.createGain();
        ng.gain.setValueAtTime(0.0001, t0);
        ng.gain.exponentialRampToValueAtTime(0.46 * power, t0 + 0.014);
        ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.66);
        src.connect(lp); lp.connect(ng); ng.connect(out);
        // 3) 터지는 순간의 고음 크랙
        const hs = S._noiseSrc(t0, 0.15, Math.random() * 0.6);
        const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2200;
        const hg = ac.createGain();
        hg.gain.setValueAtTime(0.0001, t0);
        hg.gain.exponentialRampToValueAtTime(0.15 * power, t0 + 0.008);
        hg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12);
        hs.connect(hp); hp.connect(hg); hg.connect(out);
      },
      _pop(t, gain, pan) {
        const ac = S.ctx;
        const s = S._noiseSrc(t, 0.09, Math.random() * 0.9);
        const bp = ac.createBiquadFilter(); bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1700 + Math.random() * 3800, t);
        bp.Q.value = 2.2;
        const g = ac.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045 + Math.random() * 0.03);
        s.connect(bp); bp.connect(g); g.connect(S._pan(pan));
      },
      _crackle(when, dur, count, gain, pan) {
        const ac = S.ctx;
        const base = Math.max(ac.currentTime, when);
        for (let i = 0; i < count; i++) {
          const k = Math.pow(Math.random(), 0.85);
          S._pop(base + k * dur, gain * (0.5 + Math.random() * 0.7), pan);
        }
      },

      /* ---- 시간이 prev → t 로 지나간 구간의 이벤트를 소리로 예약 ---- */
      _fire(a, b, nowT) {
        if (!S.ctx) return;
        const cur = S.ctx.currentTime;
        for (let i = 0; i < PLAN.length; i++) {
          const s = PLAN[i];
          const pan = clamp((s.x1 - 640) / 640, -1, 1) * 0.6;   // 화면 좌우 위치에 맞춘 스테레오 팬
          if (s.t >= a && s.t < b) S._launch(cur + Math.max(0, s.t - nowT), s.rise, pan);
          if (s.burstT >= a && s.burstT < b) {
            const at = cur + Math.max(0, s.burstT - nowT);
            const power = clamp(s.size / 190, 0.72, 1.35);
            S._boom(at, power, pan);
            if (s.type === 'glitter') S._crackle(at + 0.05, 0.55, 26, 0.055, pan);
            else if (s.type === 'willow') S._crackle(at + 0.30, 0.95, 16, 0.035, pan);
            else if (s.type === 'chrysanthemum') S._crackle(at + 0.28, 0.45, 12, 0.04, pan);
            else S._crackle(at + 0.12, 0.3, 7, 0.03, pan);
          }
        }
      },

      update(t, dt) {
        if (!S.ctx || !S.enabled) { S.prev = t; return; }
        const prev = S.prev;
        if (t < prev - 1e-6) {
          S._fire(prev, LOOP_SECONDS, t);
          S._fire(0, t, t);
        } else {
          S._fire(prev, t, t);
        }
        S.prev = t;
      }
    };
    return S;
  }

  /* =====================================================================
     Controller — 캔버스 크기 맞춤 + rAF 루프 (미리보기 페이지용)
     ===================================================================== */
  function createController(canvas, opts) {
    opts = Object.assign({ maxDpr: 2, onTime: null }, opts || {});
    const engine = createEngine(opts);
    const sfx = createSfx(opts);
    const ctx = canvas.getContext('2d', { alpha: false });
    let raf = 0, running = false, last = 0, audioOn = false, dpr = 1;

    function fit() {
      dpr = Math.min(opts.maxDpr, (global.devicePixelRatio || 1));
      const r = canvas.getBoundingClientRect();
      const w = Math.max(320, Math.round((r.width || 1280) * dpr));
      const h = Math.max(180, Math.round((r.height || 720) * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      engine.draw(ctx, canvas.width, canvas.height);
    }
    function frame(ts) {
      if (!running) return;
      const now = ts / 1000;
      let dt = last ? now - last : 1 / 60;
      last = now;
      if (dt > 0.05) dt = 0.05;
      engine.step(dt);
      engine.draw(ctx, canvas.width, canvas.height);
      if (audioOn) sfx.update(engine.time, dt);
      if (opts.onTime) opts.onTime(engine.time);
      raf = requestAnimationFrame(frame);
    }
    const api = {
      engine, sfx, canvas, ctx,
      fit,
      get running() { return running; },
      get audioOn() { return audioOn; },
      start() {
        if (running) return;
        running = true; last = 0;
        fit();
        raf = requestAnimationFrame(frame);
      },
      stop() { running = false; cancelAnimationFrame(raf); },
      pause() { api.stop(); },
      resume() { if (!running) api.start(); },
      toggle() { running ? api.pause() : api.resume(); },
      restart() { engine.reset(true); engine.draw(ctx, canvas.width, canvas.height); if (audioOn) sfx.sync(engine.time); },
      seek(t) { engine.seek(t); engine.draw(ctx, canvas.width, canvas.height); if (audioOn) sfx.sync(engine.time); },
      enableAudio() {
        const ok = sfx.unlock();
        if (!ok) return false;
        audioOn = true;
        sfx.setEnabled(true);
        sfx.sync(engine.time);
        return true;
      },
      disableAudio() { audioOn = false; sfx.setEnabled(false); },
      handleResize() { fit(); }
    };
    return api;
  }

  /* =====================================================================
     내보내기
     ===================================================================== */
  global.PorongFireworks = {
    VERSION: '1.0.0',
    DESIGN_W, DESIGN_H, LOOP_SECONDS, GROUND_Y, POND_Y,
    SHELL_SCRIPT, PLAN, PALETTES,
    createEngine, createController, createSfx,
    getShow() { return PLAN.map(s => ({ t: s.t, rise: s.rise, burstT: s.burstT, x0: s.x0, x1: s.x1, y: s.y, type: s.type, pal: s.pal, size: s.size, n: s.n, life: s.life })); }
  };
})(window);
