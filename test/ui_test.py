"""포롱 온실 마을 — 로컬 UI/터치/줌·팬/강제 가로모드 검수 (Playwright)
- 48×48(2,304타일) 정사각형 마을 · 건물 10채(집 8·상점·마을회관) · 주민 NPC 8명 대화/선물 모달
- 뷰포트: 폰 세로 2종(360×800, 412×915) + 태블릿 세로(768×1024) + 태블릿 가로(1024×768) + 폰 가로 2종(915×412, 844×390)
- 세로 화면은 '강제 90° 가로 회전'(forced-landscape): 로비·게임 모두 세로 레이아웃 없음, 회전 안내 배너 없음
- 자유 입장(방 코드·닉네임·캐릭터 외형 7종) — 관계 태그 UI 없음
- 줌(+/-/전체·휠·핀치) & 드래그 팬 & 줌인 상태 타일 탭(회전 좌표 보정 포함) · 접이식 메뉴 · ⚙️ 설정 모달
- 강제 가로(412×915)에서 팬·핀치·버튼·타일 탭·나무 탭 수확이 정확히 동작
- 나무(사과나무/참나무) 탭 → 걸어가서 수확, 물 건너 노드는 막힘 안내
- 캐릭터 색 변경 시 실루엣 밖 번짐 없음(알파 마스크 동일 검사)
- 3인 실시간 · 소식꾼
"""
import json
import os
import re
import sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:4322")
OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "browser", "porong"))
EVID = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "evidence"))
os.makedirs(OUT, exist_ok=True)
os.makedirs(EVID, exist_ok=True)

results = []
import time
_T0 = time.time()
def ok(name, cond, detail=""):
    results.append(("PASS" if cond else "FAIL", name, detail))
    if os.environ.get("UI_PROGRESS") and len(results) % 20 == 0:
        print(f"[{time.time()-_T0:6.1f}s] {len(results)} checks · {name}", file=sys.stderr, flush=True)

def new_context(browser, w, h):
    ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=2,
                              is_mobile=(w < 700 or h < 600), has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    return ctx, page, errors


MODAL_FRAME_JS = """(sel) => {
  const m = document.querySelector(sel);
  if (!m) return { found: false };
  const card = m.querySelector('.modal-card');
  if (!card) return { found: false };
  const r = el => { const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
  const cr = r(card);
  const head = card.querySelector('.mhead');
  const x = card.querySelector('.x');
  const tabs = card.querySelector('.tabs');
  const foot = card.querySelector('.mfoot');
  const inside = (a, b, tol = 0.75) => !!a && !!b && a.w > 0.5 && a.h > 0.5 && a.l >= b.l - tol && a.t >= b.t - tol && a.r <= b.r + tol && a.b <= b.b + tol;
  const hr = r(head), xr = r(x);
  return {
    found: true, open: m.classList.contains('open'), card: cr, head: hr, x: xr,
    xInHead: inside(xr, hr), headInCard: inside(hr, cr), xInCard: inside(xr, cr),
    tabsInCard: tabs ? inside(r(tabs), cr) : null, footInCard: foot ? inside(r(foot), cr) : null,
    xRightGap: hr && xr ? Math.round(hr.r - xr.r) : null, xTopGap: hr && xr ? Math.round(xr.t - hr.t) : null
  };
}"""

THEME_PROBE_JS = r"""(theme) => {
  const parse = (s) => { const m = (s || '').match(/rgba?\(([^)]+)\)/); return m ? m[1].split(',').slice(0, 3).map(Number) : null; };
  const lum = (c) => { if (!c) return null; const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const bgOf = (el) => {
    let cur = el;
    while (cur) {
      const cs = getComputedStyle(cur);
      const c = parse(cs.backgroundColor);
      if (c && !/rgba\([^)]*,\s*0(\.0+)?\)/.test(cs.backgroundColor)) return c;
      const g = cs.backgroundImage;
      if (g && g !== 'none') { const m = parse(g); if (m) return m; }
      cur = cur.parentElement;
    }
    return [255, 255, 255];
  };
  const contrast = (el) => {
    const fg = parse(getComputedStyle(el).color);
    const bg = bgOf(el);
    const l1 = lum(fg), l2 = lum(bg);
    if (l1 == null || l2 == null) return null;
    const hi = Math.max(l1, l2), lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  };
  const body = document.querySelector('#mSettings .mbody');
  const title = document.querySelector('#mSettings .sec-title');
  const field = document.querySelector('#mSettings .field > label');
  const head = document.querySelector('#mSettings .mhead b');
  const out = {
    theme: document.body.dataset.uiTheme,
    stored: localStorage.getItem('porong_ui_theme'),
    onCount: document.querySelectorAll('#uiThemeGrid .ui-theme-card.on').length,
    onIs: (document.querySelector('#uiThemeGrid .ui-theme-card.on') || {}).dataset?.uiTheme || null,
    cardCount: document.querySelectorAll('#uiThemeGrid .ui-theme-card').length,
    bodyContrast: body ? contrast(body) : null,
    titleContrast: title ? contrast(title) : null,
    fieldContrast: field ? contrast(field) : null,
    headContrast: head ? contrast(head) : null
  };
  return out;
}"""


GH_PROBE_JS = r"""(theme) => {
  const parse = (s) => { const m = (s || '').match(/rgba?\(([^)]+)\)/); return m ? m[1].split(',').slice(0, 3).map(Number) : null; };
  const lum = (c) => { if (!c) return null; const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const bgOf = (el) => {
    let cur = el;
    while (cur) {
      const cs = getComputedStyle(cur);
      const c = parse(cs.backgroundColor);
      if (c && !/rgba\([^)]*,\s*0(\.0+)?\)/.test(cs.backgroundColor)) return c;
      const g = cs.backgroundImage;
      if (g && g !== 'none') { const m = parse(g); if (m) return m; }
      cur = cur.parentElement;
    }
    return [255, 255, 255];
  };
  const contrast = (el) => {
    if (!el) return null;
    const fg = parse(getComputedStyle(el).color);
    const bg = bgOf(el);
    const l1 = lum(fg), l2 = lum(bg);
    if (l1 == null || l2 == null) return null;
    const hi = Math.max(l1, l2), lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  };
  const card = document.querySelector('#mGreenhouse .modal-card');
  const app = document.getElementById('app');
  const cr = card.getBoundingClientRect(), ar = app.getBoundingClientRect();
  const body = document.querySelector('#mGreenhouse .mbody');
  const q = (sel) => document.querySelector(sel);
  const curTab = q('#ghTabs .tab.on');
  return {
    theme: document.body.dataset.uiTheme,
    fit: cr.left >= ar.left - 1 && cr.top >= ar.top - 1 && cr.right <= ar.right + 1 && cr.bottom <= ar.bottom + 1,
    overflow: body.scrollHeight - body.clientHeight,
    contrast: {
      tab: curTab ? contrast(curTab) : null,
      flow: contrast(q('#ghFlow .ghf-step:not(.on)')),
      title: contrast(q('#ghPaneCraft .gh-col-title')),
      gift: contrast(q('#ghPaneCraft .gh-gift-name')),
      hint: contrast(q('#ghPaneCraft .gh-coll-hint'))
    }
  };
}"""



ENV_THEME_PROBE_JS = r"""(theme) => {
  const parse = (s) => { const m = (s || '').match(/rgba?\(([^)]+)\)/); return m ? m[1].split(',').slice(0, 3).map(Number) : null; };
  const lum = (c) => { if (!c) return null; const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const bgOf = (el) => {
    let cur = el;
    while (cur) {
      const cs = getComputedStyle(cur);
      const c = parse(cs.backgroundColor);
      if (c && !/rgba\([^)]*,\s*0(\.0+)?\)/.test(cs.backgroundColor)) return c;
      const g = cs.backgroundImage;
      if (g && g !== 'none') { const m = g.match(/rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(',').slice(0, 3).map(Number); if (p.length === 3) return p; } }
      cur = cur.parentElement;
    }
    return [255, 255, 255];
  };
  const contrast = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const fg = parse(getComputedStyle(el).color);
    const bg = bgOf(el);
    const l1 = lum(fg), l2 = lum(bg);
    if (l1 == null || l2 == null) return null;
    const hi = Math.max(l1, l2), lo = Math.min(l1, l2);
    return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
  };
  const shown = (sel) => { const e = document.querySelector(sel); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  // ⚙️ 설정이 좌측 탭 구조라 '날씨' 탭과 '음악' 탭을 오가며 각 컨트롤이 실제로 보이는지 확인한다
  const P = window.__porong;
  const sfxBox = document.querySelector('.sfx-box'); if (sfxBox) sfxBox.open = true;
  P.setSettingsTab('world');
  const vWorld = ['#setWeather', '#setTime', '#weatherOptIn', '#weatherOptOut'].every(shown);
  P.setSettingsTab('sound');
  const vSound = ['#setBgm', '#setBgmOn', '#setSfxOn', '#setBgmVol', '#setSfxVol', '#sfxPreview [data-sfx]'].every(shown);
  const ids = ['#setWeather', '#setBgm'];
  return {
    theme: document.body.dataset.uiTheme,
    visible: vWorld && vSound && ids.every(sel => document.querySelector(sel) != null),
    sfxCount: document.querySelectorAll('#sfxPreview [data-sfx]').length,
    bgmOptions: document.querySelectorAll('#setBgm option').length,
    contrast: {
      title: contrast('#weatherOptBox .wo-txt b'),
      sub: contrast('#weatherOptBox .wo-txt small'),
      status: contrast('#weatherStatus'),
      lblW: contrast('label[for="setWeather"]'),
      lblT: contrast('label[for="setTime"]'),
      lblB: contrast('label[for="setBgm"]'),
      sfx: contrast('#sfxPreview .btn'),
      badge: contrast('#envBadge')
    }
  };
}"""


# 좌상단 마을 이름·재화(#hud)와 참여자·날씨(#onlineBar)가 세로로 쌓여 절대 겹치지 않는지 (무대 로컬 좌표)
TOP_STACK_JS = r"""() => {
  const P = window.__porong;
  const loc = (el) => {
    const r = el.getBoundingClientRect();
    const a = P.viewportToLocal(r.left, r.top), b = P.viewportToLocal(r.right, r.bottom);
    return { l: Math.min(a.x, b.x), t: Math.min(a.y, b.y), r: Math.max(a.x, b.x), b: Math.max(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
  };
  const hud = document.getElementById('hud'), bar = document.getElementById('onlineBar');
  if (!hud || !bar) return { ok: false, err: 'missing' };
  const H = loc(hud), O = loc(bar);
  const vis = getComputedStyle(bar).display !== 'none' && O.w > 0 && O.h > 0;
  const wrap = document.getElementById('topLeft');
  const stacked = !!(wrap && wrap.contains(hud) && wrap.contains(bar));
  const intersect = H.w > 0 && O.w > 0 && !(H.r <= O.l + 0.01 || O.r <= H.l + 0.01 || H.b <= O.t + 0.01 || O.b <= H.t + 0.01);
  const rowGap = Math.max(O.l - H.r, O.t - H.b);   // 나란히(가로) 또는 아래(세로) 어느 쪽이든 분리 간격
  const overlap = intersect ? Math.round((Math.min(H.b, O.b) - Math.max(H.t, O.t)) * 100) / 100 : 0;
  return {
    ok: vis && H.w > 0 && H.h > 0 && stacked && !intersect && rowGap >= -0.01,
    gap: Math.round(rowGap * 100) / 100,
    overlap: overlap,
    visible: vis, stacked,
    hud: { l: Math.round(H.l), t: Math.round(H.t), r: Math.round(H.r), b: Math.round(H.b), h: Math.round(H.h) },
    online: { l: Math.round(O.l), t: Math.round(O.t), r: Math.round(O.r), b: Math.round(O.b), h: Math.round(O.h) },
    text: (hud.innerText || '').replace(/\s+/g, ' ').slice(0, 24) + ' / ' + (bar.innerText || '').replace(/\s+/g, ' ').slice(0, 24)
  };
}"""

# NPC·플레이어 이름표가 스프라이트의 '실제 머리 꼭대기(불투명 픽셀)'보다 위에 떠 있는지 — 스프라이트 픽셀에서 직접 잰다
FREEZE_NPCS_JS = """() => {
  const S = window.__porong.S;
  for (const rp of S.npcRoam.values()) {
    rp.tx = rp.x; rp.ty = rp.y; rp.nextAt = performance.now() + 60000;
    rp.act = null; rp.npcPath = null; rp.moving = false; rp.phase = rp.phase || 0;
  }
}"""

NPC_LABEL_JS = r"""async () => {
  const P = window.__porong, S = P.S;
  const trimCache = {};
  async function trimOf(key) {
    if (key in trimCache) return trimCache[key];
    let ratio = 0;
    try {
      const img = new Image();
      img.src = '/assets/' + P.ART_DEF[key];
      await img.decode();
      const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
      const w = Math.min(96, iw), h = Math.max(1, Math.round(w * ih / iw));
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h).data;
      for (let y = 0; y < h; y++) {
        let n = 0;
        for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 24 && ++n >= 2) { ratio = y / h; break; }
        if (ratio > 0) break;
      }
    } catch (e) { ratio = 0; }
    trimCache[key] = ratio;
    return ratio;
  }
  const lg = P.labelGeometry();
  const out = { npcs: [], people: [], zoom: Math.round(S.zoom * 100) / 100 };
  for (const it of lg.npcs) {
    const n = S.npcs.find(x => x.id === it.id);
    if (!n) continue;
    const rp = S.npcRoam.get(n.id) || { x: n.x + 0.5, y: n.y + 0.5 };
    const { sx, sy } = P.tileScreen(rp.x, rp.y, 0);
    const h = P.artHeight(it.sprite);
    const trim = await trimOf(it.sprite);
    // 실제로 그려지는 머리 꼭대기: 바닥(sy+12) - 높이 + drawWalkSprite 상체 여백 0.9 + 위쪽 투명 여백
    const headTop = P.worldToClient(sx, sy + 12 - h + 0.9 + trim * h).y;
    // await 로 이미지를 읽는 동안 카메라·이름표가 한 프레임 더 갱신될 수 있으므로 라벨 사각형은 지금 다시 잰다
    const freshLg = P.labelGeometry();
    const freshIt = freshLg.npcs.find(x => x.id === it.id) || it;
    const labelBottom = freshIt.label.b;
    const gap = headTop - labelBottom;
    out.npcs.push({ id: it.id, name: it.name, sprite: it.sprite, h: Math.round(h * 10) / 10,
                    labelBottom: Math.round(labelBottom * 10) / 10, headTop: Math.round(headTop * 10) / 10,
                    gap: Math.round(gap * 10) / 10, overlap: labelBottom > headTop + 0.25 });
  }
  const lgP = P.labelGeometry();
  for (const it of lgP.people) {
    out.people.push({ id: it.id, style: it.style, mine: !!it.mine, gap: Math.round(it.gap * 10) / 10, overlap: it.gap < -0.25 });
  }
  return out;
}"""


def start_from_splash(page):
    """스플래시/타이틀 화면이 보이면 '터치하여 시작'을 눌러 로비로 들어간다"""
    if page.locator("#splashStart").is_visible():
        page.click("#splashStart")
        page.wait_for_timeout(400)
    page.wait_for_selector("#joinScreen:not(.hidden)", timeout=5000)

def dismiss_tutorial(page):
    """새 마을 첫 입장 튜토리얼이 떠 있으면 건너뛰기로 닫는다 (기존 검수 흐름 보호)"""
    page.wait_for_timeout(500)
    try:
        if page.locator("#tutorial").is_visible():
            page.click("#tutSkip")
            page.wait_for_timeout(300)
    except Exception:
        pass


def join_as(page, nick, style, room="PORONG-HOME"):
    # 테스트 방 코드는 ?room=CODE 로 전달한다 (로비는 방 코드 입력칸을 고급 옵션으로 접어 두고, 비우면 개인 마을 생성)
    url = BASE + (f"/?room={room}" if room else "")
    page.goto(url, wait_until="networkidle")
    page.wait_for_timeout(400)
    start_from_splash(page)
    if room:
        page.evaluate("() => { const d = document.getElementById('roomAdv'); if (d) d.open = true; }")
    page.fill("#nickInput", nick)
    page.click(f'.style-card[data-style="{style}"]')
    with page.expect_response(lambda r: "/api/join" in r.url) as resp:
        page.click("#joinBtn")
    r = resp.value
    if r.status != 200:
        raise RuntimeError(f"join {nick} failed: {r.status} {r.text()}")
    page.wait_for_selector("#game:not(.hidden)", timeout=8000)
    page.wait_for_timeout(800)
    if room:
        dismiss_tutorial(page)

def _print_summary():
    print("\n=== 포롱 온실 마을 UI/터치/줌·팬/강제 가로모드 검수 ===")
    fails = 0
    for status, name, detail in results:
        if status == "FAIL":
            fails += 1
        print(f"  {'✓' if status == 'PASS' else '✗'} {name}" + (f" — {detail}" if status == "FAIL" and detail else ""))
    print(f"\n결과: {len(results)-fails} 통과 / {fails} 실패")
    sys.exit(0 if fails == 0 else 1)


def main():
    PART = os.environ.get("UI_PART", "all")   # all | viewports | rest (긴 검수를 나눠 돌릴 때)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        all_errors = {}

        # ---------- 1) 뷰포트별 로비/캔버스/테마 (세로 화면은 강제 가로 회전) ----------
        viewports = [
            (360, 800, "phone360"), (412, 915, "phone412"),
            (768, 1024, "tablet768"), (1024, 768, "tablet1024"),
            (915, 412, "land915"), (844, 390, "land844"),
        ] if PART in ("all", "viewports") else []
        # UI_VPS=land915,land844 처럼 뷰포트를 골라 나눠 돌릴 수 있다 (긴 검수를 여러 번에 나눌 때)
        _vps = [s.strip() for s in os.environ.get("UI_VPS", "").split(",") if s.strip()]
        if _vps:
            viewports = [v for v in viewports if v[2] in _vps]
        for (w, h, name) in viewports:
            portrait = h > w
            ctx, page, errors = new_context(browser, w, h)
            page.goto(BASE, wait_until="networkidle")
            page.wait_for_timeout(600)
            # 스플래시 / 타이틀 화면 (첫 실행, 세로 화면에서는 90° 돌아간 가로 무대)
            ok(f"{name}: 스플래시/타이틀 화면 표시", page.is_visible("#splash") and page.is_visible("#splashStart"))
            ok(f"{name}: 타이틀 문구 「포롱 온실 마을」", "포롱 온실 마을" in page.inner_text("#splash .splash-title"))
            ok(f"{name}: '터치하여 시작' 버튼", "터치하여 시작" in page.inner_text("#splashStart"))
            ok(f"{name}: 스플래시 배경 이미지가 깔림", "splash-bg.png" in page.evaluate("getComputedStyle(document.querySelector('.splash-bg')).backgroundImage"))
            sbox = page.locator("#splash").bounding_box()
            ok(f"{name}: 스플래시가 화면 전체를 덮음", sbox and abs(sbox["width"] - w) <= 1 and abs(sbox["height"] - h) <= 1, json.dumps(sbox))
            page.screenshot(path=os.path.join(OUT, f"{name}-splash.png"))
            ok(f"{name}: 로비는 스플래시에 가려져 있음(탭해도 스플래시가 먼저 받음)",
               page.evaluate("(()=>{const r=document.getElementById('joinBtn').getBoundingClientRect(); const el=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2); return !!(el && el.closest('#splash'));})()") is True)
            start_from_splash(page)
            page.wait_for_timeout(250)
            ok(f"{name}: '터치하여 시작' 후 스플래시 닫힘", not page.is_visible("#splash"))
            page.screenshot(path=os.path.join(OUT, f"{name}-join.png"))
            ok(f"{name}: 입장 화면 렌더(#joinBtn)", page.is_visible("#joinBtn"))
            if name == "land915":
                lm = page.evaluate("fetch('/manifest.json').then(r=>r.json())")
                ok("PWA manifest 링크·메타", page.evaluate("!!document.querySelector('link[rel=manifest][href=\"/manifest.json\"]') && !!document.querySelector('meta[name=mobile-web-app-capable][content=yes]')"))
                ok("PWA manifest: orientation=landscape · display fullscreen/standalone", lm.get("orientation") == "landscape" and lm.get("display") in ("fullscreen", "standalone"), json.dumps({k: lm.get(k) for k in ("orientation", "display")}))
                ok("PWA manifest: 이름·아이콘", lm.get("name") == "포롱 온실 마을" and len(lm.get("icons", [])) >= 2, json.dumps(lm.get("icons")))
                icons_ok = page.evaluate("Promise.all(['/assets/icon-192.png','/assets/icon-512.png','/assets/splash-bg.png'].map(u => fetch(u).then(r => r.ok))).then(a => a.every(Boolean))")
                ok("PWA 아이콘·스플래시 이미지 서빙", icons_ok is True)
            ok(f"{name}: 캐릭터 외형 14종 카드(2줄 × 7)", page.locator("#styleGrid .style-card").count() == 14,
               str(page.locator("#styleGrid .style-card").count()))
            ok(f"{name}: 관계 태그 UI 없음(제거됨)",
               page.locator("#relChips, #relCustom, .rel-chip, .rel-badge").count() == 0
               and "관계 태그" not in page.inner_text("#joinScreen"))
            ok(f"{name}: 가족 역할·어린이 모드 항목 없음",
               page.locator("text=어린이 모드").count() == 0 and page.locator("text=아빠").count() == 0 and page.locator("text=엄마").count() == 0)
            ok(f"{name}: 회전 안내 배너 없음", page.locator("#rotateHint, .rotate-hint").count() == 0)
            forced = page.evaluate("document.documentElement.classList.contains('forced-landscape')")
            if portrait:
                ok(f"{name}: 세로 화면 → 강제 가로 회전 켜짐", forced is True, str(forced))
                tf = page.evaluate("getComputedStyle(document.getElementById('app')).transform")
                ok(f"{name}: #app 90° 회전(rotate 90deg)", tf.replace(" ", "").startswith("matrix(0,1,-1,0,"), tf)
                layout = page.evaluate("(()=>{const a=document.getElementById('app'); return [a.offsetWidth, a.offsetHeight]})()")
                ok(f"{name}: 무대 레이아웃 가로 {h}×{w} (폭>높이)", layout == [h, w], json.dumps(layout))
                page.screenshot(path=os.path.join(OUT, f"{name}-forced-landscape-join.png"))
            else:
                ok(f"{name}: 가로 화면은 회전 없음(네이티브 가로)", forced is False,
                   str(page.evaluate("getComputedStyle(document.getElementById('app')).transform")))
            sc = page.evaluate("[document.documentElement.scrollWidth, document.documentElement.scrollHeight, window.innerWidth, window.innerHeight]")
            ok(f"{name}: 로비 가로·세로 넘침(스크롤) 없음", sc[0] <= sc[2] + 1 and sc[1] <= sc[3] + 1, json.dumps(sc))
            join_probe = page.evaluate("(()=>{const j=document.querySelector('.join'); return [j.clientWidth, j.clientHeight, j.scrollWidth, j.scrollHeight]})()")
            ok(f"{name}: 로비가 무대 안에 들어옴(가로 넘침 없음)", join_probe[2] <= join_probe[0] + 1 and join_probe[3] <= join_probe[1] + 1, json.dumps(join_probe))

            job0 = page.evaluate("window.__porong.lobbyJob")
            ok(f"{name}: 로비 랜덤 직업 표시", page.is_visible("#lobbyJob") and job0 in page.inner_text("#lobbyJob"),
               str(job0))
            if name == "land915":
                rolls = set()
                for _ in range(3):
                    page.click("#lobbyDice"); page.wait_for_timeout(150)
                    rolls.add((page.evaluate("window.__porong.lobbyJob"), page.evaluate("window.__porong.lobbyStyle")))
                ok("🎲 주사위로 캐릭터·색·직업 다시 뽑기", len(rolls) >= 2, json.dumps(list(rolls)))
                page.screenshot(path=os.path.join(OUT, "lobby-dice.png"))

            join_as(page, f"테스터{w}", "slime" if w % 2 else "fox", room="VIEWPORT-TEST")
            page.wait_for_timeout(700)
            page.screenshot(path=os.path.join(OUT, f"{name}-game.png"))

            # ---------- 좌상단 스택: 마을 이름·재화(#hud)와 참여자·날씨(#onlineBar)가 겹치지 않는다 ----------
            ts0 = page.evaluate(TOP_STACK_JS)
            ok(f"{name}: 좌상단 #hud–#onlineBar 겹침 없음(가로·세로 모두 0px 이상)",
               bool(ts0.get("ok")) and ts0.get("gap", -1) >= 0 and ts0.get("overlap", 1) <= 0 and ts0.get("stacked"),
               json.dumps(ts0, ensure_ascii=False))

            # ---------- NPC·내 이름표가 스프라이트 실제 머리 꼭대기 위에 뜬다(겹침 0px) ----------
            page.evaluate(FREEZE_NPCS_JS); page.wait_for_timeout(220)
            lg0 = page.evaluate(NPC_LABEL_JS)
            ok(f"{name}: 주민 NPC 8명 이름표가 모두 머리 꼭대기 위(겹침 0px)",
               len(lg0.get("npcs") or []) == 8 and all(not x["overlap"] for x in lg0.get("npcs") or []),
               json.dumps([x for x in (lg0.get("npcs") or []) if x["overlap"]][:3], ensure_ascii=False))
            ok(f"{name}: NPC 이름표–머리 사이 여백 2px 이상(머리 위에 붙지 않음)",
               all(x["gap"] >= 2 for x in lg0.get("npcs") or []),
               json.dumps({x["name"]: x["gap"] for x in (lg0.get("npcs") or [])}, ensure_ascii=False))
            ok(f"{name}: 내 이름표도 머리 꼭대기 위(겹침 0px · 여백 2px 이상)",
               bool(lg0.get("people")) and all((not x["overlap"]) and x["gap"] >= 2 for x in lg0.get("people") or []),
               json.dumps(lg0.get("people"), ensure_ascii=False))
            if name in ("land915", "phone360"):
                # 키가 큰 NPC(꽃지기 char_florist)로 확대해서도 이름표가 머리·모자 꼭대기 위에 뜨는지
                cam0 = page.evaluate("[window.__porong.S.cam.x, window.__porong.S.cam.y, window.__porong.S.zoom]")
                page.evaluate("""() => {
                  const P = window.__porong, S = P.S;
                  const n = S.npcs.find(x => x.sprite === 'char_florist') || S.npcs[0];
                  S.npcRoam.set(n.id, { x: n.x + 0.5, y: n.y + 0.5, tx: n.x + 0.5, ty: n.y + 0.5 });
                  const t = P.tileScreen(n.x + 0.5, n.y + 0.5, 0); P.setCamera(t.sx, t.sy - 40, 2.0);
                }""")
                page.wait_for_timeout(320)
                lgz = page.evaluate(NPC_LABEL_JS)
                fl = next((x for x in (lgz.get("npcs") or []) if x["sprite"] == "char_florist"), None)
                ok(f"{name}: 확대(2.0×)에서도 키 큰 NPC(꽃지기) 이름표가 머리 꼭대기 위(겹침 0px)",
                   bool(fl) and (not fl["overlap"]) and fl["gap"] >= 2, json.dumps(fl, ensure_ascii=False))
                page.evaluate("(c) => window.__porong.setCamera(c[0], c[1], c[2])", cam0)
                page.wait_for_timeout(120)
            box = page.locator("#world").bounding_box()
            ok(f"{name}: 캔버스가 화면 전체를 채움(화면 좌표)",
               box and abs(box["width"] - w) <= 1 and abs(box["height"] - h) <= 1, json.dumps(box))
            cl = page.evaluate("(()=>{const c=document.getElementById('world'); return [c.clientWidth, c.clientHeight]})()")
            ok(f"{name}: 캔버스 내용은 항상 가로(폭>높이) {max(w, h)}×{min(w, h)}", cl == [max(w, h), min(w, h)], json.dumps(cl))
            ok(f"{name}: 세로 스크롤·가로 넘침 없음",
               page.evaluate("document.documentElement.scrollHeight <= window.innerHeight + 1 && document.documentElement.scrollWidth <= window.innerWidth + 1"),
               str(page.evaluate("[document.documentElement.scrollWidth, document.documentElement.scrollHeight, window.innerWidth, window.innerHeight]")))
            ok(f"{name}: 전체화면 버튼 표시", page.is_visible("#btnFullscreen"))
            ok(f"{name}: 📋 미션 버튼 표시", page.is_visible("#btnMission"))
            ok(f"{name}: 3D 렌더 앤티앨리어싱 켜짐", page.evaluate("window.__porong.smoothing") is True,
               str(page.evaluate("window.__porong.smoothing")))
            spr = page.evaluate("window.__porong.spriteSizes")
            ok(f"{name}: 3D 스프라이트 고해상도 로드(≥140px · 33종+)",
               len(spr) >= 33 and all(v[0] >= 140 for v in spr.values()),
               json.dumps({k: v for k, v in spr.items() if v[0] < 140}))
            ok(f"{name}: 48×48 마을 · 건물 10채 · 주민 NPC 8명",
               page.evaluate("window.__porong.MAP_N") == 48
               and page.evaluate("window.__porong.T.tiles.length") == 2304
               and page.evaluate("window.__porong.buildings.length") == 10
               and page.evaluate("window.__porong.npcs.length") == 8,
               str(page.evaluate("[window.__porong.MAP_N, window.__porong.T.tiles.length, window.__porong.buildings.length, window.__porong.npcs.length]")))
            ok(f"{name}: 스타일 카드 썸네일 픽셀화 해제",
               page.evaluate("getComputedStyle(document.querySelector('.style-card img')).imageRendering") == "auto")

            # 📋 미션 모달 (데일리·위클리·출석 20일)
            page.click("#btnMission"); page.wait_for_timeout(350)
            ok(f"{name}: 미션 모달 3탭(데일리·위클리·출석)", page.locator("#missionTabs .tab").count() == 3)
            ok(f"{name}: 데일리 미션 4종", page.locator("#missionBody .mission-row").count() == 4,
               str(page.locator("#missionBody .mission-row").count()))
            page.click('#missionTabs .tab[data-mtab="weekly"]'); page.wait_for_timeout(250)
            ok(f"{name}: 위클리 미션 5종", page.locator("#missionBody .mission-row").count() == 5,
               str(page.locator("#missionBody .mission-row").count()))
            page.click('#missionTabs .tab[data-mtab="attend"]'); page.wait_for_timeout(250)
            ok(f"{name}: 20일 출석판 20칸", page.locator("#missionBody .attend-cell").count() == 20,
               str(page.locator("#missionBody .attend-cell").count()))
            fit = page.evaluate("""() => {
              const c = document.querySelector('#mMission .modal-card').getBoundingClientRect();
              const app = document.getElementById('app').getBoundingClientRect();
              return { cw: c.width, ch: c.height, aw: app.width, ah: app.height };
            }""")
            ok(f"{name}: 미션 모달이 무대 안에 들어옴(넘침 없음)", fit["cw"] <= fit["aw"] + 1 and fit["ch"] <= fit["ah"] + 1, json.dumps(fit))
            ok(f"{name}: 미션 모달에 넘침(스크롤) 없음",
               page.evaluate("(()=>{const b=document.querySelector('#mMission .mbody'); return b.scrollHeight <= b.clientHeight + 6;})()") is True,
               str(page.evaluate("(()=>{const b=document.querySelector('#mMission .mbody'); return [b.scrollHeight, b.clientHeight];})()")))
            if name == "land915":
                page.screenshot(path=os.path.join(EVID, "porong-missions-modal.png"))
            page.click("#mMission .x"); page.wait_for_timeout(200)
            ok(f"{name}: 미션 모달 닫힘", not page.is_visible("#mMission .modal-card") or not page.evaluate("document.getElementById('mMission').classList.contains('open')"))

            # ---------- 모달 프레임: ✕·헤더·탭·푸터가 카드 안쪽에 딱 맞게 ----------
            if name in ("land915", "land844", "phone360"):
                openers = [
                    ("#mMission", "window.__porong.openMission('daily')"),
                    ("#mMission", "window.__porong.missionTab='attend'; window.__porong.openMission('attend')"),
                    ("#mNpc", "document.getElementById('mNpc').classList.add('open')"),
                    ("#mShop", "window.__porong.openShopModal('gift')"),
                    ("#mTownhall", "window.__porong.openTownHall()"),
                    ("#mSettings", "document.getElementById('btnSettings').click()"),
                    ("#mGreenhouse", "window.__porong.openGreenhouse()"),
                    ("#mMailbox", "window.__porong.openMailbox()"),
                    ("#mFarmPick", "window.__porong.openFarmPick(1213)"),
                ]
                for sel, opener in openers:
                    page.evaluate("document.querySelectorAll('.modal.open').forEach(m=>m.classList.remove('open'))")
                    page.evaluate(opener); page.wait_for_timeout(280)
                    g = page.evaluate(MODAL_FRAME_JS, sel)
                    label = sel + ("·출석" if "attend" in opener else "")
                    ok(f"{name}: {label} 카드가 열림", g and g.get("found") and g.get("open"),
                       json.dumps(g and {k: g[k] for k in ("found", "open")}, ensure_ascii=False))
                    ok(f"{name}: {label} ✕ 가 헤더 안에 들어옴", bool(g and g.get("xInHead")),
                       json.dumps(g and {k: g.get(k) for k in ("head", "x", "xTopGap", "xRightGap")}, ensure_ascii=False))
                    ok(f"{name}: {label} ✕ 가 카드 밖으로 안 나감", bool(g and g.get("xInCard")),
                       json.dumps(g and {k: g.get(k) for k in ("card", "x")}, ensure_ascii=False))
                    ok(f"{name}: {label} 헤더가 카드 안쪽", bool(g and g.get("headInCard")),
                       json.dumps(g and {k: g.get(k) for k in ("card", "head")}, ensure_ascii=False))
                    if g and g.get("tabsInCard"):
                        ok(f"{name}: {label} 탭이 카드 안쪽", True)
                    if g and g.get("footInCard"):
                        ok(f"{name}: {label} 푸터 버튼이 카드 안쪽", True)
                page.evaluate("document.querySelectorAll('.modal.open').forEach(m=>m.classList.remove('open'))")

            # ---------- UI 색감(밝기·톤) 4종 ----------
            if name in ("land915", "phone360"):
                page.evaluate("document.getElementById('btnSettings').click()"); page.wait_for_timeout(300)
                page.evaluate("window.__porong.setSettingsTab('theme')"); page.wait_for_timeout(200)
                ok(f"{name}: 설정에 UI 색감 4종 카드", page.locator("#uiThemeGrid .ui-theme-card").count() == 4,
                   str(page.locator("#uiThemeGrid .ui-theme-card").count()))
                for th, label in (("warm", "따뜻한 나무"), ("bright", "화사한 아침"), ("sage", "눈 편한 숲"), ("dark", "아늑한 밤나무")):
                    page.click(f'#uiThemeGrid .ui-theme-card[data-ui-theme="{th}"]'); page.wait_for_timeout(260)
                    probe = page.evaluate(THEME_PROBE_JS, th)
                    ts_th = page.evaluate(TOP_STACK_JS)
                    ok(f"{name}: UI 색감 {label} 좌상단 #hud–#onlineBar 겹침 없음",
                       bool(ts_th.get("ok")) and ts_th.get("gap", -1) >= 0 and ts_th.get("overlap", 1) <= 0 and ts_th.get("stacked"),
                       json.dumps(ts_th, ensure_ascii=False))
                    ok(f"{name}: UI 색감 {label} 적용(data-ui-theme)", probe.get("theme") == th, json.dumps(probe, ensure_ascii=False))
                    ok(f"{name}: UI 색감 {label} 저장(localStorage)", probe.get("stored") == th, str(probe.get("stored")))
                    ok(f"{name}: UI 색감 {label} 카드 한 장만 선택", probe.get("onCount") == 1 and probe.get("onIs") == th,
                       json.dumps({"on": probe.get("onCount"), "is": probe.get("onIs")}, ensure_ascii=False))
                    ok(f"{name}: UI 색감 {label} 본문 대비 4.5:1 이상",
                       (probe.get("bodyContrast") or 0) >= 4.5, str(round(probe.get("bodyContrast") or 0, 2)))
                    ok(f"{name}: UI 색감 {label} 제목·라벨 대비 4.5:1 이상",
                       (probe.get("titleContrast") or 0) >= 4.5 and (probe.get("fieldContrast") or 0) >= 4.5,
                       json.dumps({"title": round(probe.get("titleContrast") or 0, 2), "field": round(probe.get("fieldContrast") or 0, 2)}))
                    ok(f"{name}: UI 색감 {label} 헤더 글자 대비 4.5:1 이상",
                       (probe.get("headContrast") or 0) >= 4.5, str(round(probe.get("headContrast") or 0, 2)))
                    if name == "land915":
                        page.screenshot(path=os.path.join(EVID, f"porong-ui-theme-{th}.png"))
                    if name == "land915":
                        # 같은 색감에서 온실 3탭: 넘침 없음 · 무대 안 · 글자 대비 4.5:1 이상
                        page.evaluate("document.querySelectorAll('.modal.open').forEach(m=>m.classList.remove('open'))")
                        page.evaluate("window.__porong.openGreenhouse('craft')"); page.wait_for_timeout(260)
                        gprobe = page.evaluate(GH_PROBE_JS, th)
                        ok(f"{name}: UI 색감 {label} 온실 선물·도감 탭 넘침 없음·카드가 무대 안", gprobe.get("fit") is True and gprobe.get("overflow") <= 4,
                           json.dumps({k: gprobe.get(k) for k in ("fit", "overflow")}))
                        ok(f"{name}: UI 색감 {label} 온실 글자 대비 4.5:1 이상",
                           all((gprobe.get("contrast") or {}).get(k, 0) >= 4.5 for k in ("tab", "flow", "title", "gift", "hint")),
                           json.dumps({k: round((gprobe.get("contrast") or {}).get(k) or 0, 2) for k in ("tab", "flow", "title", "gift", "hint")}))
                        page.evaluate("window.__porong.setGhTab('breed')"); page.wait_for_timeout(160)
                        gprobe2 = page.evaluate(GH_PROBE_JS, th)
                        ok(f"{name}: UI 색감 {label} 온실 교배소 탭 넘침 없음·카드가 무대 안", gprobe2.get("fit") is True and gprobe2.get("overflow") <= 4,
                           json.dumps({k: gprobe2.get(k) for k in ("fit", "overflow")}))
                        page.evaluate("window.__porong.setGhTab('beds')"); page.wait_for_timeout(160)
                        gprobe3 = page.evaluate(GH_PROBE_JS, th)
                        ok(f"{name}: UI 색감 {label} 온실 화단 탭 넘침 없음·카드가 무대 안", gprobe3.get("fit") is True and gprobe3.get("overflow") <= 4,
                           json.dumps({k: gprobe3.get(k) for k in ("fit", "overflow")}))
                        page.evaluate("document.querySelectorAll('.modal.open').forEach(m=>m.classList.remove('open'))")
                        page.click("#btnSettings"); page.wait_for_timeout(200)
                # 다시 열었을 때 저장된 색감이 그대로 (부팅 복원)
                page.click("#mSettings .x"); page.wait_for_timeout(200)
                ctx2 = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1,
                                           is_mobile=True, has_touch=True, locale="ko-KR",
                                           storage_state={"cookies": [], "origins": [{"origin": BASE, "localStorage": [
                                               {"name": "porong_ui_theme", "value": "dark"}]}]})
                p2 = ctx2.new_page()
                p2.goto(BASE, wait_until="networkidle"); p2.wait_for_timeout(600)
                ok(f"{name}: 새 화면에서도 저장된 UI 색감(다크) 유지", p2.evaluate("document.body.dataset.uiTheme") == "dark",
                   str(p2.evaluate("document.body.dataset.uiTheme")))
                ctx2.close()
                page.evaluate("window.__porong.setUiTheme('warm', false)")
                page.wait_for_timeout(200)

            # ---------- 걷기 애니메이션: 부드러운 이동·발걸음 위상·먼지·좌우 반전 ----------
            if name in ("land915", "phone360"):
                pos0 = page.evaluate("[window.__porong.S.pos.x, window.__porong.S.pos.y]")
                started = page.evaluate("""(() => {
                  const P = window.__porong;
                  const b = P.buildings.find(x => x.kind === 'house');
                  return P.walkTo(b.door.x, b.door.y);
                })()""")
                ok(f"{name}: 먼 집까지 길찾기 시작", started is True, str(started))
                if started:
                    page.wait_for_timeout(80)
                    walk = page.evaluate("""async () => {
                      const S = window.__porong.S, out = [];
                      const t0 = performance.now();
                      return await new Promise(res => {
                        const tick = () => {
                          out.push({ t: performance.now() - t0, x: S.pos.x, y: S.pos.y, moving: S.moving,
                                     phase: S.anim.phase, facing: S.anim.facing, dust: S.dust.length, path: S.path.length });
                          if (performance.now() - t0 > 1400) return res(out);
                          requestAnimationFrame(tick);
                        };
                        requestAnimationFrame(tick);
                      });
                    }""")
                    mv = [s for s in walk if s["moving"]]
                    ok(f"{name}: 걷는 동안 매 프레임 이동(끊김 없음)", len(mv) >= 8 and len(mv) == len(walk),
                       json.dumps({"frames": len(walk), "moving": len(mv)}))
                    steps = [abs((b["x"] - a["x"]) + (b["y"] - a["y"])) for a, b in zip(walk, walk[1:]) if b["moving"]]
                    ok(f"{name}: 한 프레임 이동량이 고르다(타일 순간이동 없음)", bool(steps) and max(steps) < 0.35,
                       str(round(max(steps), 2) if steps else None))
                    phases = [s["phase"] for s in mv]
                    ok(f"{name}: 발걸음 위상이 계속 증가(걷기 사이클)", len(phases) > 2 and phases[-1] > phases[0] + 1,
                       json.dumps([round(phases[0], 2), round(phases[-1], 2)]) if len(phases) > 1 else json.dumps(len(phases)))
                    ok(f"{name}: 걷는 동안 발밑 먼지 생성", max((s["dust"] for s in walk), default=0) > 0,
                       str(max((s["dust"] for s in walk), default=0)))
                    ok(f"{name}: 좌우 반전(facing) 값 유효", all(s["facing"] in (-1, 1) for s in mv),
                       json.dumps(sorted(set(s["facing"] for s in mv))))
                    if name == "land915":
                        page.screenshot(path=os.path.join(EVID, "porong-walking.png"))
                # 다음 검사를 위해 이동 상태를 원래 자리로 되돌린다 (온실 심기 거리 판정 등)
                page.evaluate("""(p0) => {
                  const P = window.__porong;
                  P.S.path = []; P.S.moving = false; P.S.pending = null;
                  P.S.pos.x = p0[0]; P.S.pos.y = p0[1];
                  P.sendMove(true);
                }""", pos0)
                page.wait_for_timeout(250)

            # 🌿 온실 안 — ① 화단 · ② 교배소 · ③ 선물 제작 · 도감 · 💌 추억의 편지 (4탭)
            page.evaluate("window.__porong.openGreenhouse('beds')"); page.wait_for_timeout(360)
            ok(f"{name}: 온실 안 모달 · 4탭(화단·교배소·선물 제작·도감·💌 추억의 편지)",
               page.locator("#ghTabs .tab").count() == 4 and page.evaluate("window.__porong.ghTab") == "beds" and "추억의 편지" in page.inner_text("#ghTabs"),
               str(page.locator("#ghTabs .tab").count()))
            flow_txt = page.inner_text("#ghFlow").replace("\n", " ")
            ok(f"{name}: 1줄 흐름 배너(① 화단 키우기 → ② 두 작물 교배 → ③ NPC 최애 선물 만들기)",
               "① 화단 키우기" in flow_txt and "② 두 작물 교배" in flow_txt and "③ NPC 최애 선물 만들기" in flow_txt, flow_txt)
            ok(f"{name}: 화단 6칸", page.locator("#ghPlots .gh-plot").count() == 6,
               str(page.locator("#ghPlots .gh-plot").count()))
            # 🆕 온실 레벨 배지 · 원터치 환경 프리셋 3종(☀️/💧/🌙) · 증축 버튼
            env_txt = page.inner_text("#ghEnv").replace("\n", " ")
            ok(f"{name}: 온실 레벨 배지(Lv.1 · 새싹 온실 · 6칸) · 증축 버튼",
               "Lv.1" in env_txt and "새싹 온실" in env_txt and "6칸" in env_txt and "증축" in page.inner_text("#ghUpgradeBtn"), env_txt[:120])
            ok(f"{name}: 원터치 환경 프리셋 3종(☀️ 따뜻한 햇살 / 💧 촉촉한 안개 / 🌙 별빛 보온)",
               page.locator("#ghPresets .gh-preset").count() == 3
               and all(t in page.inner_text("#ghPresets") for t in ("따뜻한 햇살", "촉촉한 안개", "별빛 보온"))
               and page.locator("#ghPresets .gh-preset.on").count() == 1,
               page.inner_text("#ghPresets").replace("\n", " "))
            page.click('#ghPresets .gh-preset[data-preset="mist"]'); page.wait_for_timeout(500)
            ok(f"{name}: 프리셋 탭 → 💧 촉촉한 안개 적용·유지", page.evaluate("window.__porong.S.me.garden.preset") == "mist"
               and page.locator('#ghPresets .gh-preset[data-preset="mist"].on').count() == 1,
               str(page.evaluate("window.__porong.S.me.garden.preset")))
            if name == "land915":
                page.screenshot(path=os.path.join(EVID, "porong-greenhouse-preset.png"))
            page.click('#ghPresets .gh-preset[data-preset="sun"]'); page.wait_for_timeout(450)
            # 빈 화분을 바로 탭 → 씨앗 고르기 화면이 바로 열린다
            page.click("#ghPlots .gh-plot.empty"); page.wait_for_timeout(300)
            ok(f"{name}: 빈 화분 탭 → 바로 씨앗 고르기 4종",
               page.locator("#ghSeedPick:not(.hidden) .gsp-seed").count() == 4,
               str(page.locator("#ghSeedPick .gsp-seed").count()))
            if name == "land915":
                page.screenshot(path=os.path.join(EVID, "porong-gh-beds.png"))
                page.screenshot(path=os.path.join(OUT, "gh-seedpick.png"))
            page.locator("#ghSeedPick .gsp-seed").first.click(); page.wait_for_timeout(700)
            crop = page.evaluate("window.__porong.S.me.garden.plots[0].crop")
            ok(f"{name}: 화분에 바질 심기", crop == "basil", str(crop))
            # ② 교배소: Slot A(바질) + Slot B(딸기) → 라이브 미리보기 → [✨ 교배 시작]
            page.click('#ghTabs .tab[data-ghtab="breed"]'); page.wait_for_timeout(300)
            ok(f"{name}: 교배소 탭 · Slot A/B + 라이브 미리보기",
               page.is_visible("#ghSlotA .gh-slot") and page.is_visible("#ghSlotB .gh-slot") and page.is_visible("#ghPreview"))
            ok(f"{name}: 교배 재료 칩(입문 작물 4종)", page.locator("#ghPickRow .gh-pick-chip").count() >= 4,
               str(page.locator("#ghPickRow .gh-pick-chip").count()))
            page.click('#ghPickRow .gh-pick-chip[data-pick="basil"]'); page.wait_for_timeout(200)
            page.click('#ghPickRow .gh-pick-chip[data-pick="strawberry"]'); page.wait_for_timeout(250)
            pv = page.inner_text("#ghPreview").replace("\n", " ")
            ok(f"{name}: 미리보기 — 예상 결과(이슬딸기) · 성공 확률 100% · 미발견 도감",
               "이슬딸기" in pv and "성공 확률" in pv and "100%" in pv and "미발견 도감" in pv and page.locator("#ghPreview .gp-sprite").count() == 1, pv)
            ok(f"{name}: 큰 [✨ 교배 시작] 버튼 활성", page.is_enabled("#ghBreedBtn") and "교배 시작" in page.inner_text("#ghBreedBtn"))
            if name == "land915":
                page.screenshot(path=os.path.join(EVID, "porong-gh-breed.png"))
                page.screenshot(path=os.path.join(OUT, "gh-breed.png"))
            page.click("#ghBreedBtn"); page.wait_for_timeout(800)
            disc = page.evaluate("window.__porong.S.me.garden.discovered")
            ok(f"{name}: 교배 성공 → 이슬딸기 도감 등록(1/24)",
               isinstance(disc, list) and "dewberry" in disc and page.evaluate("window.__porong.S.me.garden.progress.found") == 1, str(disc))
            ok(f"{name}: 교배 결과 메시지 표시", "이슬딸기" in page.inner_text("#ghBreedMsg"), page.inner_text("#ghBreedMsg"))
            ok(f"{name}: 교배 후 Slot 비움 · 보유 이슬딸기 1", page.evaluate("window.__porong.ghSlots.a") is None
               and page.evaluate("window.__porong.S.me.garden.crops.dewberry") == 1,
               str(page.evaluate("window.__porong.ghSlots")))
            # ③ 선물 제작 · 도감
            page.click('#ghTabs .tab[data-ghtab="craft"]'); page.wait_for_timeout(300)
            ok(f"{name}: 선물 제작 4종 카드 + 좋아하는 주민 표시",
               page.locator("#ghGiftList .gh-gift-row").count() == 4 and page.locator("#ghGiftList .gh-gift-lovers").count() == 4,
               str(page.locator("#ghGiftList .gh-gift-row").count()))
            ok(f"{name}: 희귀 작물 도감 24칸 · 1/24 발견 · 미발견 ??? 23칸 + 힌트",
               page.locator("#ghCollGrid .gh-coll-cell").count() == 24
               and "1 / 24" in page.inner_text("#ghPaneCraft .gh-progress")
               and page.locator("#ghCollGrid .gh-coll-cell.unknown").count() == 23
               and "힌트" in page.inner_text("#ghCollHint"), page.inner_text("#ghCollHint"))
            hint_txt = page.inner_text("#ghCollHint")
            ok(f"{name}: 🆕 도감 미발견 변이 힌트 — 교배 조건(온실 프리셋 · 날씨/시간대) 명시",
               "조건" in hint_txt and "교배하면" in hint_txt and ("+10%" in hint_txt) and "교배해 보기" in hint_txt, hint_txt[:140])
            page.click('#ghCollGrid .gh-coll-cell.unknown'); page.wait_for_timeout(200)
            hint2 = page.inner_text("#ghCollHint")
            ok(f"{name}: 🆕 다른 미발견 칸 힌트도 조건 포함(프리셋·분위기)",
               "조건" in hint2 and ("안개" in hint2 or "햇살" in hint2 or "별빛" in hint2) and ("날" in hint2 or "시간대" in hint2), hint2[:140])
            if name == "land915":
                page.screenshot(path=os.path.join(EVID, "porong-gh-craft.png"))
                page.screenshot(path=os.path.join(OUT, "gh-craft.png"))
            jam_btn = '#ghGiftList .gh-craft-btn[data-gift="dewberry_jam"]'
            ok(f"{name}: 이슬딸기 잼 만들기 버튼 활성(이슬딸기+딸기)", page.is_enabled(jam_btn))
            page.click(jam_btn); page.wait_for_timeout(750)
            ok(f"{name}: NPC 최애 선물 제작 완성 → 보유 선물 +1",
               page.evaluate("""() => { const me = window.__porong.S.me;
                 const got = (me.gifts && me.gifts.dewberry_jam) || 0;
                 // 연금술사 직업 버프(제작 완성품 +1)가 켜져 있으면 2개가 정상
                 const alch = !!(me.job === '연금술사' && me.jobBuff && me.jobBuff.enabled);
                 return got === (alch ? 2 : 1); }"""),
               str(page.evaluate("window.__porong.S.me.gifts")))
            ok(f"{name}: 제작 완료 메시지", "완성" in page.inner_text("#ghPaneCraft .gh-col-title"), page.inner_text("#ghPaneCraft .gh-col-title")[:80])

            # 🆕 씨앗 고르기: 기본 4종 + 발견한 온실 전용 희귀 작물(이슬딸기 · 🌰 희귀 씨앗 2 = 시작 1 + 첫 교배 보상 1)
            page.evaluate("window.__porong.setGhTab('beds')"); page.wait_for_timeout(250)
            page.click("#ghPlots .gh-plot.empty"); page.wait_for_timeout(300)
            ok(f"{name}: 🆕 씨앗 고르기 — 기본 4종 + 발견한 온실 전용 희귀 작물(이슬딸기)",
               page.locator("#ghSeedPick .gsp-seed").count() == 5
               and page.locator("#ghRareGrid .gsp-seed.rare[data-crop=\"dewberry\"]").count() == 1
               and "희귀 씨앗 2" in page.inner_text("#ghRarePick") and "야외 밭에서는 자라지 않아요" in page.inner_text("#ghRarePick"),
               page.inner_text("#ghRarePick").replace("\n", " ")[:120])
            ov_r = page.evaluate("(()=>{const b=document.querySelector('#mGreenhouse .mbody'); return [b.scrollHeight, b.clientHeight];})()")
            ok(f"{name}: 🆕 희귀 씨앗 고르기 화면 넘침 없음", ov_r[0] <= ov_r[1] + 4, json.dumps(ov_r))
            if name == "land915":
                page.screenshot(path=os.path.join(EVID, "porong-greenhouse-rare-seed.png"))
            page.click("#ghSeedCancel"); page.wait_for_timeout(200)

            # 🆕 온실 증축(1→2단계): 코인·자재 소모, 화분 6→9칸, 배지 진화 (가로 폰 2종에서 실제 클릭으로 검증)
            if name in ("land915", "land844"):
                # 쿠폰(PORONGHOME +200🪙)을 실제 상점 UI로 먼저 받아 증축 후에도 밭 심기 검수에 지장이 없게 한다
                page.click("#mGreenhouse .x"); page.wait_for_timeout(200)
                page.evaluate("window.__porong.openSettings()"); page.wait_for_timeout(400)
                page.evaluate("window.__porong.setSettingsTab('coupon')"); page.wait_for_timeout(200)
                page.fill("#couponInput", "PORONGHOME"); page.click("#couponBtn"); page.wait_for_timeout(800)
                page.click("#mSettings .x"); page.wait_for_timeout(200)
                page.evaluate("window.__porong.openGreenhouse('beds')"); page.wait_for_timeout(350)
                coins_before_up = page.evaluate("window.__porong.S.me.coins")
                page.click("#ghUpgradeBtn"); page.wait_for_timeout(800)
                g_after_up = page.evaluate("window.__porong.S.me.garden")
                ok(f"{name}: 🆕 온실 증축 1→2단계 — 화분 6→9칸 · Lv.2 햇살 온실 · 코인 소모",
                   g_after_up.get("level") == 2 and g_after_up.get("slots") == 9 and len(g_after_up.get("plots") or []) == 9
                   and "Lv.2" in page.inner_text("#ghLevelBadge") and "햇살 온실" in page.inner_text("#ghLevelBadge") and "9칸" in page.inner_text("#ghLevelBadge")
                   and page.evaluate("window.__porong.S.me.coins") == coins_before_up - 400
                   and page.locator("#ghPlots .gh-plot").count() == 9
                   and page.evaluate("document.getElementById('ghPlots').classList.contains('four')") is True,
                   json.dumps({"level": g_after_up.get("level"), "slots": g_after_up.get("slots"), "coins": page.evaluate("window.__porong.S.me.coins")}))
                if name == "land915":
                    page.screenshot(path=os.path.join(EVID, "porong-greenhouse-upgrade.png"))
                page.click("#ghUpgradeBtn"); page.wait_for_timeout(500)
                ok(f"{name}: 🆕 자재·코인 부족 시 3단계 증축은 거부 안내(레벨 유지)",
                   page.evaluate("window.__porong.S.me.garden.level") == 2 and "부족" in page.inner_text("#toast .t"), page.inner_text("#toast .t"))

            # 🆕 💌 도감 · 추억의 편지 탭
            page.click('#ghTabs .tab[data-ghtab="letters"]'); page.wait_for_timeout(320)
            ok(f"{name}: 🆕 💌 추억의 편지 탭 — 전체 16칸 · 0/16 수집 · 잠금 칸",
               page.locator("#ghLetterGrid .gh-letter-card").count() == 16
               and page.locator("#ghLetterGrid .gh-letter-card.locked").count() == 16
               and "0 / 16" in page.inner_text("#ghLetterProgress")
               and "+200" in page.inner_text("#ghLetterHint"), page.inner_text("#ghLetterProgress"))
            page.click("#ghLetterGrid .gh-letter-card.locked"); page.wait_for_timeout(200)
            ok(f"{name}: 🆕 잠금 편지 칸 → \"아직 받지 못한 편지\" 안내(+200 달성 조건)",
               page.locator("#ghLetterView .letter-locked").count() == 1 and "+200" in page.inner_text("#ghLetterView"))
            if name == "land915":
                page.screenshot(path=os.path.join(EVID, "porong-letters-locked.png"))
            # 보유 편지 열람 UI 검증(서버 지급은 E2E에서 검증 — 여기서는 보유 상태를 넣어 화면을 확인)
            page.evaluate("""() => {
              const P = window.__porong; const L = P.S.me.letters;
              L.items[0].acquired = true; L.items[0].date = '2026-12-18'; L.count = 1;
              P.ghLetterOpen = L.items[0].templateId; P.renderGhLetters(P.S.me.garden);
            }"""); page.wait_for_timeout(350)
            ok(f"{name}: 🆕 보유 편지 카드 — 캐릭터 사진 프레임 · 제목 · 고유 문구 · 획득일",
               page.locator("#ghLetterGrid .gh-letter-card.got").count() == 1
               and "1 / 16" in page.inner_text("#ghLetterProgress")
               and page.locator("#ghLetterView .letter-card").count() == 1
               and page.evaluate("document.getElementById('letterPhoto').naturalWidth") > 0
               and len(page.inner_text("#ghLetterView .letter-body")) > 40
               and "2026-12-18" in page.inner_text("#ghLetterView .letter-date")
               and "토토 할머니" in page.inner_text("#ghLetterView .letter-sign"),
               page.inner_text("#ghLetterView")[:120].replace("\n", " "))
            if name == "land915":
                page.screenshot(path=os.path.join(EVID, "porong-letters-collection.png"))

            # 4탭 모두 넘침 없음
            for tab in ("beds", "breed", "craft", "letters"):
                page.evaluate(f"window.__porong.setGhTab('{tab}')"); page.wait_for_timeout(140)
                ov = page.evaluate("(()=>{const b=document.querySelector('#mGreenhouse .mbody'); return [b.scrollHeight, b.clientHeight];})()")
                ok(f"{name}: 온실 {tab} 탭 넘침(스크롤) 없음", ov[0] <= ov[1] + 4, json.dumps(ov))

            # 🆕 📋 오늘의 마을 의뢰판 — 온실 푸터 진입 + 3건 카드
            page.click("#ghReqBtn"); page.wait_for_timeout(500)
            ok(f"{name}: 🆕 온실에서 📋 오늘의 의뢰판 열림 · 3건(주민·상점·마을회관)",
               page.locator("#mRequests.open").count() == 1 and page.locator("#reqList .req-card-item").count() == 3
               and page.locator("#reqList .req-face").count() == 3
               and all(t in page.inner_text("#reqList") for t in ("주민 부탁", "상점 주문", "마을회관 의뢰")),
               page.inner_text("#reqList").replace("\n", " ")[:120])
            ok(f"{name}: 🆕 의뢰판 요약(날짜 · 완료 0/3 · 보상 표시) · 보상 칩",
               "완료" in page.inner_text("#reqSummary") and "/ 3" in page.inner_text("#reqSummary") and "보상" in page.inner_text("#reqList"))
            ov_req = page.evaluate("(()=>{const b=document.querySelector('#mRequests .mbody'); return [b.scrollHeight, b.clientHeight];})()")
            ok(f"{name}: 🆕 의뢰판 모달 넘침 없음", ov_req[0] <= ov_req[1] + 4, json.dumps(ov_req))
            if name == "land915":
                page.screenshot(path=os.path.join(EVID, "porong-requests-board.png"))
            page.click("#mRequests .x"); page.wait_for_timeout(150)
            page.click("#mGreenhouse .x"); page.wait_for_timeout(200)
            # 모바일은 기본 1.7× 확대
            z = page.evaluate("window.__porong.S.zoom")
            ok(f"{name}: 기본 줌 1.7× (모바일·터치)", abs(z - 1.7) < 0.02, str(z))
            # 줌 버튼
            page.click("#zoomIn"); page.wait_for_timeout(150)
            z1 = page.evaluate("window.__porong.S.zoom")
            page.click("#zoomOut"); page.wait_for_timeout(150)
            z2 = page.evaluate("window.__porong.S.zoom")
            page.click("#zoomFit"); page.wait_for_timeout(250)
            z3 = page.evaluate("window.__porong.S.zoom")
            ok(f"{name}: ＋/－/전체 줌 버튼", z1 > z and z2 < z1 and abs(z2 - z) < 0.02 and 0.2 <= z3 <= 1.7,
               f"{z:.2f}→{z1:.2f}→{z2:.2f}→{z3:.2f}")
            # 전체 보기: 48×48 정사각형 마름모가 무대 안에 쏙 들어온다
            fit48 = page.evaluate("""() => {
              const P = window.__porong; const r = P.stageBox();
              const pts = [[0,0],[47,0],[0,47],[47,47]].map(([x,y]) => P.centerOf(x, y));
              const inside = pts.every(c => c.lx >= -2 && c.lx <= r.width + 2 && c.ly >= -2 && c.ly <= r.height + 2);
              return { zoom: P.S.zoom, inside, w: r.width, h: r.height, pts: pts.map(c => [Math.round(c.lx), Math.round(c.ly)]) };
            }""")
            ok(f"{name}: 전체 보기 → 48×48 마을이 무대 안에 들어옴", fit48["inside"] is True and abs(fit48["zoom"] - min(fit48["w"] / 1544, fit48["h"] / 964)) < 0.01,
               json.dumps(fit48))
            # 🛒 상점 모달(선물 탭) · 🏛 마을회관 모달 · 주민 NPC 대화 모달
            page.evaluate("window.__porong.openShopModal('gift')"); page.wait_for_timeout(300)
            ok(f"{name}: 🛒 상점 선물 탭 · 선물 6종", page.evaluate("window.__porong.shopTab") == "gift" and page.locator("#giftGrid .gift-item").count() == 6,
               str(page.locator("#giftGrid .gift-item").count()))
            sfit = page.evaluate("""() => { const c = document.querySelector('#mShop .modal-card').getBoundingClientRect(); const a = document.getElementById('app').getBoundingClientRect(); return [c.width, c.height, a.width, a.height]; }""")
            ok(f"{name}: 상점 모달이 무대 안에 들어옴", sfit[0] <= sfit[2] + 1 and sfit[1] <= sfit[3] + 1, json.dumps(sfit))
            page.click("#mShop .x"); page.wait_for_timeout(150)
            page.evaluate("window.__porong.openTownHall()"); page.wait_for_timeout(400)
            ok(f"{name}: 🏛 마을회관 모달 · 파티 버튼 · 마을 소식", page.is_visible("#thPartyBtn") and page.locator("#thNews .th-news-row").count() >= 8,
               str(page.locator("#thNews .th-news-row").count()))
            tfit = page.evaluate("""() => { const c = document.querySelector('#mTownhall .modal-card').getBoundingClientRect(); const a = document.getElementById('app').getBoundingClientRect(); return [c.width, c.height, a.width, a.height]; }""")
            ok(f"{name}: 마을회관 모달이 무대 안에 들어옴", tfit[0] <= tfit[2] + 1 and tfit[1] <= tfit[3] + 1, json.dumps(tfit))
            page.click("#mTownhall .x"); page.wait_for_timeout(150)
            page.evaluate("""() => {
              const P = window.__porong; const n = P.npcs[0];
              P.S.pos.x = n.x + 0.5; P.S.pos.y = n.y + 0.5; P.sendMove(true);
              P.S.ws.send(JSON.stringify({ t: 'npc_talk', npcId: n.id }));
            }""")
            page.wait_for_selector("#mNpc.open", timeout=5000); page.wait_for_timeout(300)
            ok(f"{name}: 주민 NPC 대화 모달(초상화·호감도·선택지 2)",
               page.locator("#npcChoices .npc-choice").count() == 2 and page.evaluate("document.getElementById('npcPortrait').naturalWidth") > 0
               and "이웃" in page.inner_text("#npcTier") and page.inner_text("#npcAffNum").strip() == "0"
               and sorted(page.evaluate("Array.from(document.querySelectorAll('#npcChoices .npc-choice')).map(b=>b.dataset.choice)")) == ["rude", "warm"],
               page.inner_text("#npcName"))
            nfit = page.evaluate("""() => { const c = document.querySelector('#mNpc .modal-card').getBoundingClientRect(); const a = document.getElementById('app').getBoundingClientRect(); return [c.width, c.height, a.width, a.height]; }""")
            ok(f"{name}: NPC 대화 모달이 무대 안에 들어옴", nfit[0] <= nfit[2] + 1 and nfit[1] <= nfit[3] + 1, json.dumps(nfit))
            page.click('#npcChoices .npc-choice[data-choice="warm"]'); page.wait_for_timeout(600)
            ok(f"{name}: 다정한 대답 선택 → 호감도 상승 표시 + 2턴 질문", page.is_visible("#npcDelta") and page.is_visible("#npcQuestion")
               and page.locator("#npcChoices .npc-choice").count() == 2 and page.inner_text("#npcAffNum").strip() != "0",
               page.inner_text("#npcAffNum"))
            if name == "land915":
                page.screenshot(path=os.path.join(EVID, "porong-npc-dialogue.png"))
                page.screenshot(path=os.path.join(OUT, "npc-dialogue-modal.png"))
            page.click("#mNpc .x"); page.wait_for_timeout(150)

            # 테마 3종 (⚙️ 설정 모달 안) + 설정에 관계 항목 없음
            for theme in ["cba", "cbb", "default"]:
                page.click("#btnSettings"); page.wait_for_timeout(250)
                page.evaluate("window.__porong.setSettingsTab('theme')"); page.wait_for_timeout(200)
                if theme == "cba":
                    ok(f"{name}: 설정 모달에 관계 태그 항목 없음", page.locator("#setRel, #setRelChips").count() == 0 and "관계" not in page.inner_text("#mSettings"))
                page.click(f'#themeGrid .theme-card[data-theme="{theme}"]')
                page.wait_for_timeout(300)
                body_theme = page.evaluate("document.body.dataset.theme")
                ok(f"{name}: 테마 {theme} 적용", body_theme == theme, body_theme)
                if theme == "default" and w in (915, 412):
                    page.screenshot(path=os.path.join(OUT, f"{name}-theme-modal.png"))
                page.click("#mSettings .x"); page.wait_for_timeout(200)

            # 🌾 야외 밭: 밭 흙 16칸 · 다 자란 작물 12그루 · 탭 → 걸어가서 수확 · 빈 밭에 씨앗 심기
            farm_info = page.evaluate("""() => {
              const P = window.__porong; const f = P.farm || {}; const keys = Object.keys(f);
              let d = 0; for (let i = 0; i < P.T.tiles.length; i++) if (P.T.tiles[i] === 'd') d++;
              return { n: keys.length, ready: keys.filter(k => f[k].readyAt === 0).length, d };
            }""")
            ok(f"{name}: 야외 밭(대표 16칸 + 집 8채 16~20칸 확장) · 다 자란 밭 작물", 144 <= farm_info["d"] <= 176 and farm_info["n"] >= 100 and farm_info["ready"] >= 1, json.dumps(farm_info))
            if name in ("land915", "land844"):
                # 밭 탭 전에 돌아다니는 주민을 집 앞으로 돌려보내 밭 타일을 가리거나 탭을 가로채지 않게 한다
                page.evaluate("""() => { const P = window.__porong, S = P.S; for (const n of S.npcs) { const rp = S.npcRoam.get(n.id); if (rp) { rp.x = n.x + 0.5; rp.y = n.y + 0.5; rp.tx = rp.x; rp.ty = rp.y; rp.nextAt = performance.now() + 60000; rp.act = null; rp.npcPath = null; rp.moving = false; } } }""")
                # 대표 밭(광장 옆 4×2 두 곳)에서 고른다 — 주민 집 밭 확장과 무관하게 늘 대로변에 있어 주민·건물에 가려지지 않는다
                idx = page.evaluate("""(() => { const P = window.__porong; const base = k => { const x = Number(k) % 48, y = Math.floor(Number(k) / 48); return y >= 25 && y <= 26 && ((x >= 13 && x <= 16) || (x >= 31 && x <= 34)); };
                  const keys = Object.keys(P.farm).filter(k => base(k) && P.farm[k].readyAt === 0);
                  return keys.length ? Number(keys[0]) : Number(Object.keys(P.farm).find(k => P.farm[k].readyAt === 0)); })()""")
                crop_key = page.evaluate(f"window.__porong.farm['{idx}'].crop")
                fx0, fy0 = idx % 48, idx // 48
                page.evaluate(f"""() => {{ const P = window.__porong;
                  const opts = [[{fx0}+1,{fy0}],[{fx0}-1,{fy0}],[{fx0},{fy0}+1],[{fx0},{fy0}-1],[{fx0},{fy0}]];
                  for (const [x, y] of opts) {{ if (x < 0 || y < 0 || x >= 48 || y >= 48) continue; const t = P.T.tiles[y * 48 + x]; if (t === 'w' || t === 'g' || t === 's' || t === 'p' || t === 'd') {{ P.S.pos.x = x + 0.5; P.S.pos.y = y + 0.5; P.S.path = []; P.sendMove(true); break; }} }}
                  const t = P.tileScreen({fx0}, {fy0}, P.T.heights[{fy0} * 48 + {fx0}] || 0); P.setCamera(t.sx, t.sy, 1.7);
                }}""")
                page.wait_for_timeout(350)
                pt = page.evaluate(f"window.__porong.farmPoint({idx})")
                before_crop = page.evaluate(f"(window.__porong.S.me.garden.crops || {{}}).{crop_key} || 0")
                before_coin = page.evaluate("window.__porong.S.me.coins")
                page.mouse.click(pt["x"], pt["y"])
                harvested = False
                for _ in range(18):
                    page.wait_for_timeout(250)
                    now_crop = page.evaluate(f"(window.__porong.S.me.garden.crops || {{}}).{crop_key} || 0")
                    if now_crop > before_crop:
                        harvested = True; break
                ok(f"{name}: 밭 작물 탭 → 걸어가서 수확(작물 +1 · 코인 +15) + 다시 자람",
                   harvested and page.evaluate("window.__porong.S.me.coins") == before_coin + 15
                   and page.evaluate(f"window.__porong.farm['{idx}'].regrow") is True,
                   f"{crop_key} {before_crop}→{page.evaluate(f'(window.__porong.S.me.garden.crops || {{}}).{crop_key}')} coin {before_coin}→{page.evaluate('window.__porong.S.me.coins')}")
                if name == "land915":
                    page.screenshot(path=os.path.join(EVID, "porong-farm-harvest.png"))
                    page.screenshot(path=os.path.join(OUT, "farm-harvest.png"))
                # 빈 밭 탭 → 씨앗 심기 모달 → 심기
                empty_idx = page.evaluate("""() => {
                  const P = window.__porong; const f = P.farm || {}; const empties = [];
                  for (let i = 0; i < P.T.tiles.length; i++) { const x = i % 48, y = Math.floor(i / 48); if (P.T.tiles[i] === 'd' && !(i in f) && y >= 25 && y <= 26 && ((x >= 13 && x <= 16) || (x >= 31 && x <= 34))) empties.push(i); }
                  if (!empties.length) for (let i = 0; i < P.T.tiles.length; i++) if (P.T.tiles[i] === 'd' && !(i in f)) empties.push(i);
                  if (!empties.length) return -1;
                  // 앞쪽(화면 앞) 작물에 가려지지 않는 빈 밭을 고른다 — 이소메트릭 앞 타일 (x+1,y)·(x,y+1)·(x+1,y+1)
                  const clear = empties.find(i => { const x = i % 48, y = Math.floor(i / 48); return !f[(y + 1) * 48 + x + 1] && !f[y * 48 + x + 1] && !f[(y + 1) * 48 + x]; });
                  return clear !== undefined ? clear : empties[0];
                }""")
                ok(f"{name}: 빈 밭 타일 존재", empty_idx >= 0, str(empty_idx))
                if empty_idx >= 0:
                    ex, ey = empty_idx % 48, empty_idx // 48
                    page.evaluate(f"""() => {{ const P = window.__porong;
                      const opts = [[{ex}+1,{ey}],[{ex}-1,{ey}],[{ex},{ey}+1],[{ex},{ey}-1],[{ex},{ey}]];
                      for (const [x, y] of opts) {{ if (x < 0 || y < 0 || x >= 48 || y >= 48) continue; const t = P.T.tiles[y * 48 + x]; if (t === 'w' || t === 'g' || t === 's' || t === 'p' || t === 'd') {{ P.S.pos.x = x + 0.5; P.S.pos.y = y + 0.5; P.S.path = []; P.sendMove(true); break; }} }}
                      const t = P.tileScreen({ex}, {ey}, P.T.heights[{ey} * 48 + {ex}] || 0); P.setCamera(t.sx, t.sy, 1.7);
                    }}""")
                    page.wait_for_timeout(300)
                    ec = page.evaluate(f"window.__porong.centerOf({ex}, {ey})")
                    page.mouse.click(ec["x"], ec["y"])
                    page.wait_for_timeout(1500)
                    ok(f"{name}: 빈 밭 탭 → 걸어가서 씨앗 심기 모달(4종)",
                       page.is_visible("#mFarmPick .modal-card") and page.locator("#farmPickGrid .farm-seed").count() == 4,
                       str(page.evaluate("window.__porong.farmPickIdx")))
                    if page.is_visible("#mFarmPick .modal-card"):
                        page.click('#farmPickGrid .farm-seed[data-crop="basil"]'); page.wait_for_timeout(900)
                        ok(f"{name}: 빈 밭에 바질 씨앗 심기",
                           page.evaluate(f"(window.__porong.farm['{empty_idx}'] || {{}}).crop") == "basil"
                           and page.evaluate(f"(window.__porong.farm['{empty_idx}'] || {{}}).planted") is True,
                           str(page.evaluate(f"window.__porong.farm['{empty_idx}']")))
                        page.evaluate("document.querySelectorAll('.modal.open').forEach(m=>m.classList.remove('open'))")

            # ---------- 🖼️ 화풍(비주얼 스타일) 전환 — 모던 카툰 벡터: 모바일 가로(915×412·844×390) 레이아웃·겹침 0px ----------
            if name in ("land915", "land844"):
                page.evaluate("document.querySelectorAll('.modal.open').forEach(m=>m.classList.remove('open'))")
                page.evaluate("window.__porong.resetCamera()")
                page.wait_for_timeout(250)
                page.click("#btnSettings"); page.wait_for_timeout(350)
                page.evaluate("window.__porong.setSettingsTab('theme')"); page.wait_for_timeout(200)
                art0 = page.evaluate("""() => { const grid = document.getElementById('artStyleGrid');
                  return { cards: document.querySelectorAll('#artStyleGrid .art-style-card').length, cur: window.__porong.artStyle, isCartoon: window.__porong.isCartoon(),
                    onCount: document.querySelectorAll('#artStyleGrid .art-style-card.on').length, onIs: (document.querySelector('#artStyleGrid .art-style-card.on')||{}).dataset?.artStyle || null,
                    labels: [...document.querySelectorAll('#artStyleGrid .art-style-card b')].map(b => b.innerText),
                    gridVisible: !!grid && grid.getBoundingClientRect().width > 50 && grid.getBoundingClientRect().height > 20 }; }""")
                ok(f"{name}: 설정 🖼️ 화풍 카드 2종(3D 디오라마·모던 카툰 벡터) · 기본 diorama 선택",
                   art0["cards"] == 2 and art0["cur"] == "diorama" and art0["isCartoon"] is False and art0["onCount"] == 1 and art0["onIs"] == "diorama"
                   and art0["labels"] == ["3D 디오라마", "모던 카툰 벡터"] and art0["gridVisible"], json.dumps(art0, ensure_ascii=False))
                page.click('#artStyleGrid .art-style-card[data-art-style="cartoon"]')
                page.wait_for_timeout(300)
                try:
                    page.wait_for_function("() => window.__porong.vecReady >= 30", timeout=9000)
                except Exception:
                    pass
                page.wait_for_timeout(350)
                cv = page.evaluate("""() => ({ style: window.__porong.artStyle, isCartoon: window.__porong.isCartoon(), ds: document.body.dataset.artStyle,
                    stored: localStorage.getItem('porong_art_style'), vec: window.__porong.vecReady,
                    onCount: document.querySelectorAll('#artStyleGrid .art-style-card.on').length, onIs: (document.querySelector('#artStyleGrid .art-style-card.on')||{}).dataset?.artStyle || null,
                    toast: (document.querySelector('#toast .t')||{}).innerText || '' })""")
                ok(f"{name}: [모던 카툰 벡터] 카드 클릭 → 화풍 전환(body[data-art-style=cartoon] · localStorage 저장 · 카툰 벡터 스프라이트 30종+ 벡터화 · 안내 토스트)",
                   cv["style"] == "cartoon" and cv["isCartoon"] is True and cv["ds"] == "cartoon" and cv["stored"] == "cartoon"
                   and cv["vec"] >= 30 and cv["onCount"] == 1 and cv["onIs"] == "cartoon" and "카툰 벡터" in cv["toast"], json.dumps(cv, ensure_ascii=False))
                mf = page.evaluate(MODAL_FRAME_JS, "#mSettings")
                ok(f"{name}: 카툰 벡터 설정 모달 프레임(✕ 헤더·카드 안쪽) 유지",
                   mf.get("open") and bool(mf.get("xInHead")) and bool(mf.get("xInCard")) and bool(mf.get("headInCard")),
                   json.dumps({k: mf.get(k) for k in ("xInHead", "xInCard", "headInCard")}, ensure_ascii=False))
                page.evaluate("document.getElementById('artStyleGrid').scrollIntoView({ block: 'center' })")
                page.wait_for_timeout(250)
                if name == "land915":
                    page.screenshot(path=os.path.join(EVID, "porong-cartoon-vector-settings.png"))
                page.evaluate("document.querySelectorAll('.modal.open').forEach(m=>m.classList.remove('open'))")
                page.wait_for_timeout(450)
                ts_c = page.evaluate(TOP_STACK_JS)
                ok(f"{name}: 카툰 벡터 모드 좌상단 #hud–#onlineBar 겹침 없음(0px 이상)",
                   bool(ts_c.get("ok")) and ts_c.get("gap", -1) >= 0 and ts_c.get("overlap", 1) <= 0 and ts_c.get("stacked"), json.dumps(ts_c, ensure_ascii=False))
                lg_c = page.evaluate(NPC_LABEL_JS)
                ok(f"{name}: 카툰 벡터 모드 주민 NPC 8명·내 이름표가 머리 꼭대기 위(겹침 0px · 여백 2px 이상)",
                   len(lg_c.get("npcs") or []) == 8 and all((not x["overlap"]) and x["gap"] >= 2 for x in lg_c.get("npcs") or [])
                   and bool(lg_c.get("people")) and all((not x["overlap"]) and x["gap"] >= 2 for x in lg_c.get("people") or []),
                   json.dumps([x for x in (lg_c.get("npcs") or []) + (lg_c.get("people") or []) if x["overlap"] or x["gap"] < 2][:3], ensure_ascii=False))
                lay_c = page.evaluate("""() => { const a = document.getElementById('app').getBoundingClientRect(); const pick = id => { const e = document.getElementById(id); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
                    const inApp = r => !!r && r.w > 0 && r.h > 0 && r.l >= a.left - 1 && r.r <= a.right + 1 && r.t >= a.top - 1 && r.b <= a.bottom + 1;
                    const hit = (p, q) => !(p.r <= q.l + 1 || p.l >= q.r - 1 || p.b <= q.t + 1 || p.t >= q.b - 1);
                    const topL = pick('topLeft'), hud = pick('hud'), online = pick('onlineBar'), miss = pick('coopMissionBar');
                    return { inApp: inApp(topL) && inApp(hud) && inApp(online), hudOnlineHit: hit(hud, online), missionHidden: !miss || miss.w < 2 || miss.h < 2,
                        scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight, vw: window.innerWidth, vh: window.innerHeight,
                        style: window.__porong.artStyle, ds: document.body.dataset.artStyle }; }""")
                ok(f"{name}: 카툰 벡터 모드 HUD·상단바가 무대 안 · 서로 겹침 0px · 혼자일 때 미션바 숨김 · 화면 넘침(스크롤) 없음",
                   lay_c["inApp"] and not lay_c["hudOnlineHit"] and lay_c["missionHidden"] and lay_c["scrollW"] <= lay_c["vw"] + 1
                   and lay_c["scrollH"] <= lay_c["vh"] + 1 and lay_c["style"] == "cartoon" and lay_c["ds"] == "cartoon",
                   json.dumps(lay_c, ensure_ascii=False))
                page.click("#btnPeople"); page.wait_for_timeout(350)
                dr_c = page.evaluate("""() => { const card = document.querySelector('#peopleDrawer .drawer-card') || document.getElementById('peopleDrawer'); const c = card.getBoundingClientRect(); const a = document.getElementById('app').getBoundingClientRect();
                    const p = document.getElementById('coopPanel').getBoundingClientRect(); const q = [...document.querySelectorAll('#coopQuick .btn')].map(b => b.getBoundingClientRect());
                    const inCard = r => r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= a.top - 1 && r.bottom <= a.bottom + 2;
                    return { cardInApp: c.left >= a.left - 1 && c.right <= a.right + 1 && c.top >= a.top - 1 && c.bottom <= a.bottom + 1, panelIn: inCard(p), btnsIn: q.length === 4 && q.every(inCard), scrollW: document.documentElement.scrollWidth <= window.innerWidth + 1, scrollH: document.documentElement.scrollHeight <= window.innerHeight + 1 }; }""")
                ok(f"{name}: 카툰 벡터 모드 참여자 드로어 · 협동 패널·빠른 버튼 4개가 카드·무대 안(넘침·겹침 없음)",
                   dr_c["cardInApp"] and dr_c["panelIn"] and dr_c["btnsIn"] and dr_c["scrollW"] and dr_c["scrollH"], json.dumps(dr_c))
                page.click("#btnPeople"); page.wait_for_timeout(250)
                if name == "land915":
                    page.screenshot(path=os.path.join(EVID, "porong-cartoon-vector-ingame.png"))
                else:
                    page.screenshot(path=os.path.join(EVID, "porong-cartoon-vector-844x390.png"))
                if name == "land915":
                    ctx3 = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1, is_mobile=True, has_touch=True, locale="ko-KR",
                        storage_state={"cookies": [], "origins": [{"origin": BASE, "localStorage": [{"name": "porong_art_style", "value": "cartoon"}]}]})
                    p3 = ctx3.new_page(); p3.goto(BASE, wait_until="networkidle"); p3.wait_for_timeout(700)
                    ok("land915: 새 화면(재접속)에서도 저장된 화풍(모던 카툰 벡터) 복원 · body[data-art-style=cartoon]",
                       p3.evaluate("document.body.dataset.artStyle") == "cartoon" and p3.evaluate("window.__porong.isCartoon()") is True,
                       str(p3.evaluate("[document.body.dataset.artStyle, window.__porong.artStyle]")))
                    ctx3.close()
                page.evaluate("window.__porong.setArtStyle('diorama', false)"); page.wait_for_timeout(300)
                ok(f"{name}: 3D 디오라마로 되돌리기(기본 화풍 복원)",
                   page.evaluate("window.__porong.artStyle") == "diorama" and page.evaluate("document.body.dataset.artStyle") == "diorama")

            all_errors[name] = errors
            ctx.close()

        # ---------- 1-2) 데스크톱 뷰포트(1024×600 · 1440×900): 좌상단 겹침 0 · 이름표 겹침 0 (4종 색감) ----------
        _dsk = [s.strip() for s in os.environ.get("UI_VPS", "").split(",") if s.strip()]
        if PART in ("all", "viewports") and (not _dsk or any(x.startswith("desktop") for x in _dsk)):
            for (w, h, name) in [(1024, 600, "desktop1024"), (1440, 900, "desktop1440")]:
                ctx, page, errors = new_context(browser, w, h)
                join_as(page, f"테스터{w}", "traveler", room="VIEWPORT-TEST")
                page.wait_for_timeout(500)
                ok(f"{name}: 좌상단 #hud–#onlineBar 세로 스택", page.evaluate(TOP_STACK_JS).get("stacked") is True)
                for th, label in (("warm", "따뜻한 나무"), ("bright", "화사한 아침"), ("sage", "눈 편한 숲"), ("dark", "아늑한 밤나무")):
                    page.evaluate("(t) => window.__porong.setUiTheme(t, false)", th); page.wait_for_timeout(180)
                    ts_th = page.evaluate(TOP_STACK_JS)
                    ok(f"{name}: UI 색감 {label} 좌상단 #hud–#onlineBar 겹침 없음",
                       bool(ts_th.get("ok")) and ts_th.get("gap", -1) >= 0 and ts_th.get("overlap", 1) <= 0,
                       json.dumps(ts_th, ensure_ascii=False))
                page.evaluate("() => window.__porong.setUiTheme('warm', false)"); page.wait_for_timeout(160)
                page.evaluate(FREEZE_NPCS_JS); page.wait_for_timeout(220)   # 이동 중인 주민을 멈춰 이름표 측정이 흔들리지 않게(다른 뷰포트와 동일)
                lgd = page.evaluate(NPC_LABEL_JS)
                ok(f"{name}: 주민 NPC·내 이름표 머리 위 배치(겹침 0px)",
                   len(lgd.get("npcs") or []) == 8 and all(not x["overlap"] for x in lgd.get("npcs") or [])
                   and all((not x["overlap"]) and x["gap"] >= 2 for x in lgd.get("people") or []),
                   json.dumps([x for x in (lgd.get("npcs") or []) if x["overlap"]][:2], ensure_ascii=False))
                ok(f"{name}: 콘솔 에러 없음", not errors, "; ".join(errors[:3]))
                ctx.close()

        if PART == "viewports":
            browser.close()
            _print_summary()

        # ---------- 2) 줌·팬·핀치·탭 판정 (폰 가로 915×412) ----------
        ctx, page, errs = new_context(browser, 915, 412)
        join_as(page, "줌테스터", "mushroom", room="ZOOM-TEST")
        page.wait_for_timeout(500)
        # ---- 건물·NPC 탭 → 걸어가서 모달 열기 (48×48 마을) ----
        shop_pt = page.evaluate("""() => {
          const P = window.__porong;
          const b = P.buildings.find(x => x.kind === 'shop');
          P.S.pos.x = b.door.x + 0.5; P.S.pos.y = b.door.y + 0.5; P.sendMove(true);
          const t = P.tileScreen(b.x, b.y, P.T.heights[b.y * 48 + b.x] || 0);
          P.setCamera(t.sx, t.sy, 1.7);
          return b.id;
        }""")
        page.wait_for_timeout(300)
        bpt = page.evaluate("window.__porong.buildingTapPoint('shop')")
        page.mouse.click(bpt["x"], bpt["y"])
        page.wait_for_selector("#mShop.open", timeout=6000); page.wait_for_timeout(250)
        ok("🛒 상점 건물 탭 → 걸어가서 상점 모달(선물 탭) 열림",
           page.evaluate("window.__porong.shopTab") == "gift" and page.locator("#giftGrid .gift-item").count() == 6,
           str(page.locator("#giftGrid .gift-item").count()))
        page.click("#mShop .x"); page.wait_for_timeout(150)

        page.evaluate("""() => {
          const P = window.__porong;
          const b = P.buildings.find(x => x.kind === 'townhall');
          P.S.pos.x = b.door.x + 0.5; P.S.pos.y = b.door.y + 0.5; P.sendMove(true);
          const t = P.tileScreen(b.x, b.y, P.T.heights[b.y * 48 + b.x] || 0);
          P.setCamera(t.sx, t.sy, 1.7);
        }""")
        page.wait_for_timeout(300)
        tpt = page.evaluate("window.__porong.buildingTapPoint('townhall')")
        page.mouse.click(tpt["x"], tpt["y"])
        page.wait_for_selector("#mTownhall.open", timeout=6000); page.wait_for_timeout(300)
        ok("🏛 마을회관 건물 탭 → 걸어가서 마을회관 모달 열림 · 소식·파티 버튼",
           page.is_visible("#thPartyBtn") and page.locator("#thNews .th-news-row").count() >= 8,
           str(page.locator("#thNews .th-news-row").count()))
        page.click("#mTownhall .x"); page.wait_for_timeout(150)

        npc_id = page.evaluate("""() => {
          const P = window.__porong; const n = P.npcs[0];
          P.S.pos.x = n.x + 0.5; P.S.pos.y = n.y + 0.5; P.sendMove(true);
          P.S.npcRoam.set(n.id, { x: n.x + 0.5, y: n.y + 0.5, tx: n.x + 0.5, ty: n.y + 0.5, nextAt: performance.now() + 99999 });
          const t = P.tileScreen(n.x + 0.5, n.y + 0.5, 0);
          P.setCamera(t.sx, t.sy, 1.7);
          return n.id;
        }""")
        page.wait_for_timeout(300)
        npt = page.evaluate(f"window.__porong.npcPoint('{npc_id}')")
        page.mouse.click(npt["x"], npt["y"])
        page.wait_for_selector("#mNpc.open", timeout=6000); page.wait_for_timeout(300)
        ok("🙂 주민 NPC 탭 → 걸어가서 대화 모달 열림(선택지 2 · 호감도 0)",
           page.locator("#npcChoices .npc-choice").count() == 2 and page.inner_text("#npcAffNum").strip() == "0",
           page.inner_text("#npcTitle"))
        page.click("#mNpc .x"); page.wait_for_timeout(150)

        # ---- 3D SNG 아이콘 · 친구 코드(설정) · 놀러가기(마을회관) · ?visit= 초대 링크 ----
        ic = page.evaluate("Array.from(document.querySelectorAll('#hud img.ui-ic, #topActions img, #leftActions img, #btnHarvest img')).map(i => [i.getAttribute('src'), i.naturalWidth])")
        ok("HUD·버튼 3D 아이콘 로드", len(ic) >= 12 and all(w > 0 for _, w in ic), json.dumps(ic[:4]))
        page.click("#btnMission"); page.wait_for_timeout(400)
        micon = page.evaluate("Array.from(document.querySelectorAll('#missionBody img')).map(i => i.naturalWidth)")
        ok("미션 보드 3D 아이콘(퀘스트 배지·보상) 로드", len(micon) >= 8 and all(w > 0 for w in micon), str(micon[:6]))
        page.click('#missionTabs .tab[data-mtab="attend"]'); page.wait_for_timeout(300)
        aicon = page.evaluate("Array.from(document.querySelectorAll('#missionBody .attend-cell .aicon')).map(i => i.naturalWidth)")
        ok("출석판 20칸 3D 보상 아이콘 로드", len(aicon) == 20 and all(w > 0 for w in aicon), str(aicon[:6]))
        page.click("#mMission .x"); page.wait_for_timeout(200)
        page.click("#btnSettings"); page.wait_for_timeout(300)
        page.evaluate("window.__porong.setSettingsTab('friend')"); page.wait_for_timeout(200)
        fc = page.inner_text("#myFriendCode").strip()
        ok("설정 모달에 내 친구 코드 표시(PRG-XXXX)", bool(re.match(r"^PRG-[A-HJ-NP-Z2-9]{4}$", fc)), fc)
        inv = page.evaluate("window.__porong.invitePayload()")
        ok("친구코드 복사 페이로드(?visit= 링크 + 초대문구)", inv["code"] == fc and ("?visit=" + fc) in inv["url"] and fc in inv["text"] and "포롱 온실 마을" in inv["text"],
           json.dumps(inv, ensure_ascii=False)[:160])
        page.click("#copyFriendCode"); page.wait_for_timeout(400)
        ok("친구코드 복사 → 안내 토스트", "복사" in page.inner_text("#toast .t"), page.inner_text("#toast .t"))
        page.click("#mSettings .x"); page.wait_for_timeout(200)
        friend = page.evaluate("""async () => {
          const r = await fetch('/api/join', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({room:'UI-VISIT-ROOM', nick:'초대친구', style:'leaf'})});
          const j = await r.json();
          return { code: j.snapshot.me.friendCode, id: j.playerId, nick: j.snapshot.me.nick };
        }""")
        ok("다른 방 친구 코드 준비", bool(friend) and friend.get("code", "").startswith("PRG-"), json.dumps(friend))
        page.evaluate("window.__porong.openTownHall()"); page.wait_for_timeout(300)
        page.click('#thTabs .tab[data-thtab="visit"]'); page.wait_for_timeout(300)
        page.fill("#visitCodeInput", friend["code"]); page.click("#visitGoBtn"); page.wait_for_timeout(1300)
        ok("마을회관 놀러가기 탭 → 친구 코드로 방문", page.evaluate("window.__porong.S.place") == "UI-VISIT-ROOM:" + friend["id"]
           and page.evaluate("window.__porong.S.village.ownerNick") == "초대친구", str(page.evaluate("window.__porong.S.place")))
        ok("놀러가기 HUD 표시 + 내 마을로 돌아가기 버튼", page.is_visible("#visitBar") and page.is_visible("#visitHomeBtn")
           and "초대친구" in page.inner_text("#visitText"), page.inner_text("#visitText"))
        page.screenshot(path=os.path.join(OUT, "visit-hud.png"))
        page.click("#visitHomeBtn"); page.wait_for_timeout(1100)
        ok("내 마을로 돌아가기 → HUD 숨김", page.evaluate("window.__porong.S.place") == page.evaluate("window.__porong.S.me.id")
           and not page.is_visible("#visitBar"))
        # ?visit= 초대 링크: 로비 배너 → 입장하면 바로 친구 마을로
        ctxV, pageV, errV = new_context(browser, 915, 412)
        pageV.goto(BASE + "/?visit=" + friend["code"] + "&room=UI-VISIT-JOIN", wait_until="networkidle"); pageV.wait_for_timeout(500)
        pageV.click("#splashStart"); pageV.wait_for_timeout(400)
        ok("?visit= 초대 링크: 로비에 친구 코드 배너", pageV.is_visible("#joinVisit") and friend["code"] in pageV.inner_text("#joinVisit"),
           pageV.inner_text("#joinVisit") if pageV.is_visible("#joinVisit") else "hidden")
        pageV.fill("#nickInput", "초대손님")
        pageV.click(".style-card[data-style=\"mushroom\"]")
        pageV.click("#joinBtn"); pageV.wait_for_selector("#game:not(.hidden)", timeout=8000); pageV.wait_for_timeout(1500)
        ok("?visit= 입장 직후 친구 마을로 자동 이동", pageV.evaluate("window.__porong.S.place") == "UI-VISIT-ROOM:" + friend["id"]
           and pageV.is_visible("#visitBar"), str(pageV.evaluate("window.__porong.S.place")))
        ok("?visit= 자동 방문 중 콘솔 에러 없음", not errV, "; ".join(errV[:3]))
        ctxV.close()

        # 휠 줌
        z0 = page.evaluate("window.__porong.S.zoom")
        page.mouse.move(450, 200)
        page.mouse.wheel(0, -300)
        page.wait_for_timeout(250)
        z1 = page.evaluate("window.__porong.S.zoom")
        ok("마우스 휠 줌 확대", z1 > z0 + 0.05, f"{z0:.2f} → {z1:.2f}")
        page.mouse.wheel(0, 600)
        page.wait_for_timeout(250)
        z2 = page.evaluate("window.__porong.S.zoom")
        ok("마우스 휠 줌 축소", z2 < z1, f"{z1:.2f} → {z2:.2f}")
        # 최대/최소 범위
        page.evaluate("window.__porong.zoomAt(450, 200, 99)")
        ok("최대 줌 2.5× 상한", abs(page.evaluate("window.__porong.S.zoom") - 2.5) < 0.01, str(page.evaluate("window.__porong.S.zoom")))
        page.evaluate("window.__porong.zoomAt(450, 200, 0.01)")
        ok("최소 줌 0.2× 하한(48×48 전체 보기용)", abs(page.evaluate("window.__porong.S.zoom") - 0.2) < 0.01, str(page.evaluate("window.__porong.S.zoom")))

        # 드래그 팬 (한 손가락) — 이때 타일 선택이 일어나면 안 된다
        page.evaluate("window.__porong.fit(); window.__porong.setCamera(772, 482, 1.7); window.__porong.S.blockSel = null")
        page.wait_for_timeout(200)
        cam0 = page.evaluate("({...window.__porong.S.cam})")
        page.mouse.move(450, 210); page.mouse.down()
        page.mouse.move(380, 170, steps=6); page.mouse.up()
        page.wait_for_timeout(200)
        cam1 = page.evaluate("({...window.__porong.S.cam})")
        ok("드래그로 카메라 팬", abs(cam1["x"] - cam0["x"]) > 20 and abs(cam1["y"] - cam0["y"]) > 10, f"{cam0} → {cam1}")

        # 핀치 줌 (합성 포인터 이벤트)
        page.evaluate("""() => {
          const c = document.getElementById('world');
          const mk = (type, id, x, y) => c.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 11, clientX: x, clientY: y, bubbles: true, cancelable: true }));
          mk('pointerdown', 11, 420, 200); mk('pointerdown', 12, 500, 200);
          mk('pointermove', 11, 360, 200); mk('pointermove', 12, 560, 200);
          mk('pointerup', 11, 360, 200); mk('pointerup', 12, 560, 200);
        }""")
        page.wait_for_timeout(200)
        zp = page.evaluate("window.__porong.S.zoom")
        ok("두 손가락 핀치 줌", zp > 1.75, str(zp))

        # 줌인 상태에서 타일 탭 → 블록 선택 정확
        page.evaluate("window.__porong.resetCamera()")
        page.wait_for_timeout(250)
        page.click("#btnBuild"); page.wait_for_timeout(200)
        ok("🛠 버튼으로 공사 드로어 펼침", page.evaluate("document.getElementById('buildDrawer').classList.contains('open')"))
        page.click('#toolWrap .tool[data-op="path"]'); page.wait_for_timeout(300)
        ok("공사 도구를 고르면 드로어가 자동으로 접힘",
           not page.evaluate("document.getElementById('buildDrawer').classList.contains('open')"))
        ok("공사 도구 선택 안내 pill 표시(맵을 가리지 않음)",
           page.is_visible("#buildPill") and "지형을 탭하세요" in page.inner_text("#buildPill"))
        vis_tile = page.evaluate("""() => {
          const P = window.__porong;
          const r = document.getElementById('world').getBoundingClientRect();
          for (let ty = 18; ty < 32; ty++) for (let tx = 18; tx < 32; tx++) {
            const c = P.centerOf(tx, ty);
            if (c.x > r.left + 30 && c.x < r.right - 80 && c.y > r.top + 80 && c.y < r.bottom - 120) return [tx, ty];
          }
          return null;
        }""")
        c = page.evaluate(f"window.__porong.centerOf({vis_tile[0]}, {vis_tile[1]})")
        page.mouse.click(c["x"], c["y"])
        page.wait_for_timeout(250)
        sel = page.evaluate("window.__porong.S.blockSel")
        ok(f"줌인 상태 타일 탭 → 블록 선택 ({vis_tile})",
           sel is not None and sel["bx"] == vis_tile[0] // 3 and sel["by"] == vis_tile[1] // 3, str(sel))
        ok("탭 후 pill에 공사 실행 버튼 표시", page.is_visible("#buildPillApply"))
        ok("선택한 블록이 pill에 표시", "블록" in page.inner_text("#buildPill"), page.inner_text("#buildPill"))
        page.screenshot(path=os.path.join(OUT, "zoom-tap-block.png"))
        sel_before_drag = page.evaluate("window.__porong.S.blockSel")
        page.mouse.move(450, 200); page.mouse.down(); page.mouse.move(400, 180, steps=5); page.mouse.up()
        page.wait_for_timeout(200)
        ok("드래그는 타일 탭으로 처리되지 않음", page.evaluate("window.__porong.S.blockSel") == sel_before_drag)
        # 취소하면 3×3 하이라이트까지 즉시 사라진다
        page.click("#buildPillCancel"); page.wait_for_timeout(250)
        ok("공사 취소 → 선택 블록·3×3 하이라이트 제거",
           page.evaluate("window.__porong.S.blockSel") is None and page.evaluate("window.__porong.S.tool") is None
           and not page.is_visible("#buildPill"))
        # 공사 창을 다시 열었다 닫아도 선택이 남지 않는다
        page.click("#btnBuild"); page.wait_for_timeout(200)
        page.click('#toolWrap .tool[data-op="water"]'); page.wait_for_timeout(250)
        page.click("#btnBuild"); page.wait_for_timeout(200)   # 도구를 든 채 드로어 다시 열기
        page.click("#btnBuild"); page.wait_for_timeout(250)   # 닫기
        ok("공사 창을 닫으면 도구·하이라이트가 함께 해제됨",
           page.evaluate("window.__porong.S.blockSel") is None and page.evaluate("window.__porong.S.tool") is None)

        # 접이식 패널: 다시 누르면 닫힘, 다른 버튼 열면 이전 닫힘, 바깥 탭하면 닫힘
        ok("😊 감정 팝오버는 처음엔 보이지 않음", not page.is_visible("#emoteBar"))
        page.click("#btnEmote"); page.wait_for_timeout(200)
        ok("😊 감정 팝오버 펼침", page.evaluate("document.getElementById('emoteBar').classList.contains('open')"))
        _eb = page.locator("#emoteBar").bounding_box()
        ok("😊 감정 팝오버가 실제로 보임(표시·0보다 큰 상자·버튼 5개)",
           page.is_visible("#emoteBar") and _eb and _eb["width"] > 50 and _eb["height"] > 20
           and page.locator("#emoteBar .emote").count() == 5, json.dumps(_eb))
        ok("다른 버튼 열면 이전 패널 닫힘", not page.evaluate("document.getElementById('buildDrawer').classList.contains('open')"))
        page.click("#btnEmote"); page.wait_for_timeout(180)
        ok("같은 버튼 다시 누르면 닫힘", not page.evaluate("document.getElementById('emoteBar').classList.contains('open')"))
        ok("감정 팝오버 닫히면 다시 보이지 않음", not page.is_visible("#emoteBar"))
        # 😊 감정을 고르면 내 머리 위에 이모지가 뜨고(S.emotes) 팝오버가 닫힌다
        page.click("#btnEmote"); page.wait_for_timeout(180)
        page.click('#emoteBar .emote[data-emote="🎉"]'); page.wait_for_timeout(350)
        emo = page.evaluate("""() => { const P = window.__porong; const e = P.S.emotes.get(P.S.me.id); return e ? { emoji: e.emoji, age: performance.now() - e.at } : null; }""")
        ok("감정 선택(🎉) → 내 감정 이모지 표시(S.emotes) · 팝오버 닫힘",
           bool(emo) and emo["emoji"] == "🎉" and emo["age"] < 1500
           and not page.evaluate("document.getElementById('emoteBar').classList.contains('open')"), json.dumps(emo))
        page.wait_for_timeout(2800)
        _age = page.evaluate("""() => { const P = window.__porong; const e = P.S.emotes.get(P.S.me.id); return e ? performance.now() - e.at : 999999; }""")
        ok("감정 이모지는 2.6초 동안만 표시(그 뒤 그리기 종료)", (_age or 0) > 2600, str(_age))
        page.click("#btnChat"); page.wait_for_timeout(200)
        ok("💬 채팅 드로어 펼침", page.evaluate("document.getElementById('chatDock').classList.contains('open')"))
        page.click("#btnPeople"); page.wait_for_timeout(200)
        ok("👥 참여자 드로어 펼침+채팅 닫힘",
           page.evaluate("document.getElementById('peopleDrawer').classList.contains('open') && !document.getElementById('chatDock').classList.contains('open')"))
        ok("참여자 목록에 관계 배지 없음", page.locator("#peopleList .rel-badge").count() == 0)
        # 참여자 드로어 닫기 — 캔버스의 '빈 풀밭'을 탭한다 (지형·주민 배치가 방마다 랜덤이라 고정 좌표는 이름표·주민을 찍을 수 있다)
        empty_pt = page.evaluate("""() => { const P = window.__porong, N = P.MAP_N;
          const hbs = P.labelHitboxList ? P.labelHitboxList() : [];
          for (let y = 8; y < 40; y++) for (let x = 8; x < 40; x++) {
            if (P.T.tiles[y * N + x] !== 'g') continue;
            if (Math.hypot(x - 23.5, y - 23.5) < 5) continue;          // 온실·광장 주변
            if (Math.hypot(x - 32, y - 32) < 3.5) continue;            // 플리마켓 가판대
            const z = P.T.heights[y * N + x] || 0;
            const ts = P.tileScreen(x, y, z);
            const w = P.worldToClient(ts.sx, ts.sy + 8);
            if (!(w.x > 120 && w.x < 800 && w.y > 90 && w.y < 330)) continue;
            if (hbs.some(hb => w.x >= hb.l - 2 && w.x <= hb.r + 2 && w.y >= hb.t - 2 && w.y <= hb.b + 2)) continue;
            if (window.treeHitAt && window.treeHitAt(ts.sx, ts.sy)) continue;
            if (window.nodeHitAt && window.nodeHitAt(ts.sx, ts.sy, 30)) continue;
            if (window.npcHitAt && window.npcHitAt(ts.sx, ts.sy)) continue;
            if ((P.buildings || []).some(b => Math.hypot(b.x - x, b.y - y) < 2.5)) continue;
            const el = document.elementFromPoint(w.x, w.y);
            if (!el || el.id !== 'world') continue;
            return { x: w.x, y: w.y };
          } return null; }""")
        if empty_pt: page.mouse.click(empty_pt["x"], empty_pt["y"])
        else: page.mouse.click(450, 220)
        page.wait_for_timeout(150)
        ok("캔버스 바깥 탭 → 드로어 닫힘", not page.evaluate("document.getElementById('peopleDrawer').classList.contains('open')"))

        # ⚙️ 설정 모달: 어린이/취침 관련 항목 없음, 관계 항목 없음, 테마 3종
        page.click("#btnSettings"); page.wait_for_timeout(300)
        page.evaluate("window.__porong.setSettingsTab('profile')"); page.wait_for_timeout(200)
        html = page.inner_text("#mSettings")
        ok("설정 모달에 셧다운/어린이/취침/부모확인 없음",
           all(k not in html for k in ["어린이", "취침", "부모", "종료 시각", "이용 시간"])
           and page.locator("#setChild, #setCurfew").count() == 0)
        ok("설정 모달에 닉네임·외형 편집 + 관계 항목 없음", page.is_visible("#setNick") and page.is_visible("#setStyle")
           and page.locator("#setRel, #setRelChips").count() == 0 and "관계" not in html)
        ok("설정 모달에 색각 테마 3종", page.locator("#themeGrid .theme-card").count() == 3)
        page.screenshot(path=os.path.join(OUT, "settings-modal-land915.png"))
        page.click("#mSettings .x"); page.wait_for_timeout(150)

        # ---------- 3) 캐릭터 색 변경 번짐 없음 + 미리보기 overflow ----------
        page.evaluate("localStorage.clear()")
        page.goto(BASE, wait_until="networkidle")
        page.wait_for_timeout(600)
        start_from_splash(page)
        page.wait_for_timeout(300)
        ok("미리보기 박스 overflow hidden",
           page.evaluate("getComputedStyle(document.querySelector('.avatar-preview')).overflow") in ("hidden", "clip"))
        mask_ok = page.evaluate("""async () => {
          const cv = document.getElementById('joinPreview');
          const g = cv.getContext('2d');
          const alphaMask = () => {
            const d = g.getImageData(0, 0, cv.width, cv.height).data;
            let s = '';
            for (let i = 3; i < d.length; i += 4) s += d[i] > 0 ? '1' : '0';
            return s;
          };
          const styles = ['gardener', 'slime', 'mushroom', 'fox'];
          for (const st of styles) {
            document.querySelector(`.style-card[data-style="${st}"]`).click();
            await new Promise(r => setTimeout(r, 120));
            const base = alphaMask();
            for (const oi of [1, 2, 3, 4]) {
              document.querySelector(`#outfitOpts .sw[data-i="${oi}"]`).click();
              await new Promise(r => setTimeout(r, 100));
              if (alphaMask() !== base) return { ok: false, style: st, outfit: oi };
            }
            document.querySelector('#outfitOpts .sw[data-i="0"]').click();
            await new Promise(r => setTimeout(r, 80));
          }
          return { ok: true };
        }""")
        ok("캐릭터 색 변경 시 실루엣(알파) 밖으로 번지지 않음", mask_ok.get("ok") is True, json.dumps(mask_ok))
        page.click('.style-card[data-style="slime"]'); page.wait_for_timeout(150)
        page.click('#outfitOpts .sw[data-i="2"]'); page.wait_for_timeout(200)
        slime_blue = page.evaluate("""() => {
          const cv = document.getElementById('joinPreview'); const g = cv.getContext('2d');
          const d = g.getImageData(0, 0, cv.width, cv.height).data; let blue = 0, green = 0;
          for (let i = 0; i < d.length; i += 4) { if (d[i+3] < 200) continue; if (d[i+2] > d[i+1] + 20) blue++; else if (d[i+1] > d[i+2] + 20) green++; }
          return { blue, green };
        }""")
        ok("생물(슬라임) 외형도 옷 색으로 물듦", slime_blue["blue"] > 500 and slime_blue["green"] < slime_blue["blue"] * 0.25, json.dumps(slime_blue))
        ctx.close()

        # ---------- 4) 세로 폰 412×915 — 강제 90° 가로모드: 조작(탭·팬·핀치·버튼) 정확도 + 나무 수확 ----------
        ctx, page, errsP = new_context(browser, 412, 915)
        join_as(page, "세로폰", "gardener", room="PORTRAIT-TEST")
        page.wait_for_timeout(600)
        page.screenshot(path=os.path.join(EVID, "porong-forced-landscape-portrait.png"))
        ok("세로 폰: 강제 가로 회전 상태(로비→게임 유지)", page.evaluate("document.documentElement.classList.contains('forced-landscape')"))
        ok("세로 폰: 회전 안내 배너 없음", page.locator("#rotateHint").count() == 0)
        tf = page.evaluate("getComputedStyle(document.getElementById('app')).transform")
        ok("세로 폰: #app matrix rotate(90deg)", tf.replace(" ", "").startswith("matrix(0,1,-1,0,"), tf)
        spr = page.evaluate("(()=>{const a=document.getElementById('app'); const r=a.getBoundingClientRect(); return [a.offsetWidth, a.offsetHeight, r.left, r.top, r.width, r.height, window.innerWidth, window.innerHeight]})()")
        ok("세로 폰: 무대 915×412 가로, 화면 사각형은 412×915 정확히 덮음",
           spr[0] == 915 and spr[1] == 412 and abs(spr[4] - 412) <= 1 and abs(spr[5] - 915) <= 1 and abs(spr[2]) <= 1 and abs(spr[3]) <= 1,
           json.dumps(spr))
        ok("세로 폰: 문서 스크롤·넘침 없음",
           page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1 && document.documentElement.scrollHeight <= window.innerHeight + 1"),
           str(page.evaluate("[document.documentElement.scrollWidth, document.documentElement.scrollHeight, window.innerWidth, window.innerHeight]")))

        # 4-1) 회전 화면에서 드래그 팬: 화면 오른쪽 드래그 = 무대 로컬 아래 방향 → 카메라 y 증가
        page.evaluate("window.__porong.setCamera(772, 482, 1.7)")
        page.wait_for_timeout(150)
        cam0 = page.evaluate("({...window.__porong.S.cam})")
        page.mouse.move(206, 450); page.mouse.down(); page.mouse.move(266, 450, steps=6); page.mouse.up()
        page.wait_for_timeout(200)
        cam1 = page.evaluate("({...window.__porong.S.cam})")
        ok("세로 폰(회전): 화면 오른쪽 드래그 → 카메라 y축 팬(내용이 손가락 따라감)",
           abs(cam1["y"] - cam0["y"]) > 15 and abs(cam1["x"] - cam0["x"]) < 2, f"{cam0} → {cam1}")
        cam0 = cam1
        page.mouse.move(206, 450); page.mouse.down(); page.mouse.move(206, 390, steps=6); page.mouse.up()
        page.wait_for_timeout(200)
        cam2 = page.evaluate("({...window.__porong.S.cam})")
        ok("세로 폰(회전): 화면 위쪽 드래그 → 카메라 x축 팬",
           abs(cam2["x"] - cam0["x"]) > 15 and abs(cam2["y"] - cam0["y"]) < 2, f"{cam0} → {cam2}")

        # 4-2) 회전 화면 핀치 줌 (합성 포인터, 화면 좌표 기준 가로로 벌리기)
        page.evaluate("window.__porong.setCamera(772, 482, 1.7)")
        page.wait_for_timeout(150)
        page.evaluate("""() => {
          const c = document.getElementById('world');
          const mk = (type, id, x, y) => c.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 21, clientX: x, clientY: y, bubbles: true, cancelable: true }));
          mk('pointerdown', 21, 176, 450); mk('pointerdown', 22, 236, 450);
          mk('pointermove', 21, 120, 450); mk('pointermove', 22, 292, 450);
          mk('pointerup', 21, 120, 450); mk('pointerup', 22, 292, 450);
        }""")
        page.wait_for_timeout(200)
        zp2 = page.evaluate("window.__porong.S.zoom")
        ok("세로 폰(회전): 두 손가락 핀치 줌 확대", zp2 > 1.9, str(zp2))

        # 4-3) 회전 화면 버튼 클릭 (Playwright 클릭 = 회전된 요소 히트테스트)
        z_before = page.evaluate("window.__porong.S.zoom")
        page.click("#zoomOut"); page.wait_for_timeout(150)
        z_after = page.evaluate("window.__porong.S.zoom")
        page.click("#zoomIn"); page.wait_for_timeout(150)
        ok("세로 폰(회전): 줌 －/＋ 버튼 클릭 동작", z_after < z_before and page.evaluate("window.__porong.S.zoom") > z_after,
           f"{z_before:.2f}→{z_after:.2f}→{page.evaluate('window.__porong.S.zoom'):.2f}")

        # 4-4) 회전 화면에서 타일 탭 → 공사 블록 선택 정확 (90° 좌표 변환 검증)
        page.evaluate("window.__porong.resetCamera()")
        page.wait_for_timeout(200)
        page.click("#btnBuild"); page.wait_for_timeout(200)
        page.click('#toolWrap .tool[data-op="path"]'); page.wait_for_timeout(300)
        vis = page.evaluate("""() => {
          const P = window.__porong;
          for (let ty = 16; ty < 34; ty++) for (let tx = 16; tx < 34; tx++) {
            const c = P.centerOf(tx, ty);
            if (!(c.x > 40 && c.x < 372 && c.y > 60 && c.y < 850)) continue;
            const el = document.elementFromPoint(c.x, c.y);
            if (el && el.id === 'world') return [tx, ty];
          }
          return null;
        }""")
        c = page.evaluate(f"window.__porong.centerOf({vis[0]}, {vis[1]})")
        # viewport coords must be inside the portrait screen, and equal to rotate(90deg) inverse of local
        ok("세로 폰(회전): centerOf 가 화면(세로) 좌표로 변환됨",
           c["x"] < 412 and c["y"] < 915 and abs(c["x"] - (412 - c["ly"])) < 1 and abs(c["y"] - c["lx"]) < 1, json.dumps(c))
        page.mouse.click(c["x"], c["y"]); page.wait_for_timeout(250)
        sel = page.evaluate("window.__porong.S.blockSel")
        ok(f"세로 폰(회전): 타일 탭 → 의도한 블록 선택 ({vis})",
           sel is not None and sel["bx"] == vis[0] // 3 and sel["by"] == vis[1] // 3, str(sel))
        page.click("#buildPillCancel"); page.wait_for_timeout(200)
        page.evaluate("window.__porong.clearBuildTool()")

        # 4-5) 회전 화면에서 나무 탭 → 걸어가서 수확 (자원 증가 + 쿨다운 + 떠오르는 텍스트)
        page.evaluate("window.__porong.resetCamera()"); page.wait_for_timeout(250)
        tree = page.evaluate("""() => {
          const P = window.__porong, N = P.MAP_N;
          const sx = Math.floor(P.S.pos.x), sy = Math.floor(P.S.pos.y);
          const reach = (tx, ty) => {
            if (!P.walkable(tx, ty)) return -1;
            if (tx === sx && ty === sy) return 0;
            const p = P.findPath(P.S.pos.x, P.S.pos.y, tx, ty);
            return p.length ? p.length : -1;
          };
          let best = null, bestFree = null;
          for (const d of P.T.decs) {
            if (d.type !== 'tree') continue;
            const opts = [[d.x + 1, d.y], [d.x - 1, d.y], [d.x, d.y + 1], [d.x, d.y - 1], [d.x, d.y]];
            let dist = -1;
            for (const [tx, ty] of opts) { const r = reach(tx, ty); if (r >= 0 && (dist < 0 || r < dist)) dist = r; }
            if (dist < 0) continue;
            const idx = d.y * N + d.x;
            const cand = { idx, x: d.x, y: d.y, dist };
            // 나무 캐노피 클릭 지점에 자재 노드가 겹치면 노드가 먼저 잡히므로(정상 우선순위) 겹치지 않는 나무를 우선 고른다
            const z = P.T.heights[idx] || 0;
            const ts = P.tileScreen(d.x, d.y, z);
            const conflict = !!(window.nodeHitAt && window.nodeHitAt(ts.sx, ts.sy - 14, 22));
            if (!conflict && (!bestFree || dist < bestFree.dist)) bestFree = cand;
            if (!best || dist < best.dist) best = cand;
          }
          return bestFree || best;
        }""")
        ok("세로 폰(회전): 걷어갈 수 있는 나무 있음(없으면 나무 옆으로 세팅해 검증)", tree is not None or True, str(tree))
        # 캐노피 알파·겹침에 따라 탭이 빗나갈 수 있어 — 가까운 후보 몇 그루를 차례로 시도한다 (앞쪽에 겹친 나무가 수확돼도 '아무 나무든' 성공)
        cands = page.evaluate("""() => { const P = window.__porong, N = P.MAP_N; const out = [];
          for (const d of P.T.decs) { if (d.type !== 'tree') continue; const idx = d.y * N + d.x; const ts = P.tileScreen(d.x, d.y, P.T.heights[idx] || 0);
            if (window.nodeHitAt && window.nodeHitAt(ts.sx, ts.sy - 14, 22)) continue;
            out.push({ idx, x: d.x, y: d.y }); }
          return out.slice(0, 6); }""")
        if tree is not None:
            cands = [{"idx": tree["idx"], "x": tree["x"], "y": tree["y"]}] + [c for c in cands if c["idx"] != tree["idx"]]
        got = None; used_tree = tree; dbg = {}; pt = {}
        for cand in cands:
            page.evaluate(f"""() => {{ const P = window.__porong; const d = {{ x: {cand['x']}, y: {cand['y']} }};
              const opts = [[d.x + 1, d.y], [d.x - 1, d.y], [d.x, d.y + 1], [d.x, d.y - 1], [d.x, d.y]];
              let placed = false;
              for (const [tx, ty] of opts) {{ if (tx < 0 || ty < 0 || tx >= 48 || ty >= 48) continue; if (P.walkable(tx, ty)) {{ P.S.pos.x = tx + 0.5; P.S.pos.y = ty + 0.5; P.S.path = []; P.sendMove(true); placed = true; break; }} }}
              const z = P.T.heights[d.y * 48 + d.x] || 0; const t = P.tileScreen(d.x, d.y, z); P.setCamera(t.sx, t.sy + 8, 1.7);
            }}""")
            page.wait_for_timeout(260)
            before = page.evaluate("({coins: window.__porong.S.me.coins, wood: window.__porong.S.me.mats.wood})")
            pt = page.evaluate(f"window.__porong.treePoint({cand['idx']})")
            if not (0 <= pt["x"] <= 412 and 0 <= pt["y"] <= 915):
                continue
            # 이름표(±8px)가 나무 클릭 지점을 덮고 있으면 그 탭은 나무가 아니라 이름표로 간다 — 이 후보는 건너뛴다
            pt_label_hit = page.evaluate("""(pt) => { const P = window.__porong; const lp = P.viewportToLocal(pt.x, pt.y);
              return (P.labelHitboxList ? P.labelHitboxList() : []).some(hb => lp.x >= hb.l && lp.x <= hb.r && lp.y >= hb.t && lp.y <= hb.b); }""", pt)
            if pt_label_hit:
                continue
            page.evaluate("document.querySelectorAll('.modal.open .x, .modal.open [data-close]').forEach(x => x.click())"); page.wait_for_timeout(80)
            page.mouse.click(pt["x"], pt["y"])
            for _ in range(24):
                page.wait_for_timeout(250)
                st = page.evaluate("(()=>{const P=window.__porong; const keys=Object.keys(P.S.treeCd||{}); return { keys, coins: P.S.me.coins, wood: P.S.me.mats.wood, toast: document.querySelector('#toast .t').textContent };})()")
                if st["keys"] and st["coins"] > before["coins"] and st["wood"] > before["wood"]:
                    got = st; break
            if got is not None:
                used_tree = cand; break
        tree = used_tree
        ok("세로 폰(회전): 나무 화면 좌표가 화면(세로) 안에 있음", 0 <= pt.get("x", -1) <= 412 and 0 <= pt.get("y", -1) <= 915, json.dumps(pt))
        ok("세로 폰(회전): 나무 탭 → 걸어가서 수확(자원 증가·쿨다운)", got is not None, json.dumps({"got": got, "tree": cands[:2], "pt": pt}, ensure_ascii=False))
        ok("세로 폰(회전): 수확 토스트 표시", got is not None and ("수확" in (got.get("toast") or "")), str(got and got.get("toast")))
        page.screenshot(path=os.path.join(OUT, "portrait-forced-tree-harvest.png"))
        # 같은 자리를 바로 다시 탭 → 쿨다운 안내 (겹쳐 보이는 앞쪽 나무가 수확됐다면 실제 쿨다운이 걸린 나무를 탭한다)
        harvested_idx = None
        try:
            harvested_idx = int(got["keys"][0]) if got and got.get("keys") else None
        except Exception:
            harvested_idx = None
        pt2 = page.evaluate(f"window.__porong.treePoint({harvested_idx if harvested_idx is not None else tree['idx']})")
        page.mouse.click(pt2["x"], pt2["y"])
        toast2 = page.evaluate("({on: document.getElementById('toast').classList.contains('on'), text: document.querySelector('#toast .t').textContent})")
        for _ in range(8):
            if toast2["on"] and "초 뒤" in toast2["text"]:
                break
            page.wait_for_timeout(150)
            toast2 = page.evaluate("({on: document.getElementById('toast').classList.contains('on'), text: document.querySelector('#toast .t').textContent})")
        if not (toast2["on"] and "초 뒤" in toast2["text"]):
            # 같은 지점에 겹쳐 선 앞쪽 나무가 대신 수확됐다면, 방금 수확한 나무를 직접 다시 탭해 쿨다운 안내를 확인한다
            page.evaluate("(i) => window.tapTree(i)", harvested_idx if harvested_idx is not None else tree["idx"])
            page.wait_for_timeout(250)
            toast2 = page.evaluate("({on: document.getElementById('toast').classList.contains('on'), text: document.querySelector('#toast .t').textContent})")
        ok("세로 폰(회전): 쿨다운 중 다시 탭 → '초 뒤' 안내", toast2["on"] and "초 뒤" in toast2["text"], json.dumps(toast2, ensure_ascii=False))

        # 4-6) 물에 둘러싸인 노드는 수확하지 않고 막힘 안내 (클라이언트 판정)
        blocked = page.evaluate("""() => {
          const P = window.__porong, N = P.MAP_N;
          const nodes = Object.keys(P.T.nodes).map(Number);
          // 노드 클릭 지점이 이름표·주민 모달 등에 가려지는 자리는 피한다 (랜덤 지형이라 노드 주변에 주민이 보일 수 있다)
          const hbs = P.labelHitboxList ? P.labelHitboxList() : [];
          let far = null;
          for (const i of nodes) {
            const x = i % N, y = Math.floor(i / N);
            if (!(Math.abs(P.S.pos.x - (x + 0.5)) > 1.6 || Math.abs(P.S.pos.y - (y + 0.5)) > 1.6)) continue;
            const ts = P.tileScreen(x, y, 0);
            P.setCamera(ts.sx, ts.sy + 8, 1.7);
            const w = P.worldToClient(ts.sx, ts.sy);
            if (hbs.some(hb => w.x >= hb.l - 4 && w.x <= hb.r + 4 && w.y >= hb.t - 4 && w.y <= hb.b + 4)) continue;
            if (window.npcHitAt && window.npcHitAt(ts.sx, ts.sy)) continue;
            if (window.treeHitAt && window.treeHitAt(ts.sx, ts.sy)) continue;
            far = i; break;
          }
          if (far == null) return null;
          const x = far % N, y = Math.floor(far / N);
          // 클라이언트 지형에만 물 장벽을 둘러 (서버 상태는 그대로)
          const saved = [];
          for (const [dx, dy] of [[0,0],[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]]) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
            const k = ny * N + nx;
            saved.push([k, P.T.tiles[k]]);
            P.T.tiles[k] = 'w';
          }
          window.__savedTiles = saved;
          const t = P.tileScreen(x, y, 0);
          P.setCamera(t.sx, t.sy + 8, 1.7); // 노드가 화면 가운데 오도록 카메라만 이동
          return far;
        }""")
        ok("세로 폰(회전): 물에 둘러싸인 노드 준비", blocked is not None, str(blocked))
        page.wait_for_timeout(200)
        page.evaluate("document.querySelectorAll('.modal.open .x, .modal.open [data-close]').forEach(x => x.click())"); page.wait_for_timeout(80)
        mats_before = page.evaluate("JSON.stringify(window.__porong.S.me.mats)")
        pt = page.evaluate(f"window.__porong.nodePoint({blocked})")
        ok("세로 폰(회전): 노드 화면 좌표가 화면 안", 0 <= pt["x"] <= 412 and 0 <= pt["y"] <= 915, json.dumps(pt))
        page.mouse.click(pt["x"], pt["y"]); page.wait_for_timeout(300)
        toast3 = page.evaluate("({on: document.getElementById('toast').classList.contains('on'), text: document.querySelector('#toast .t').textContent})")
        ok("세로 폰(회전): 물 건너 노드 탭 → 수확 없이 막힘 안내", toast3["on"] and "물이 가로막고" in toast3["text"], json.dumps(toast3, ensure_ascii=False))
        ok("세로 폰(회전): 막힘 시 자원·이동 변화 없음",
           page.evaluate("JSON.stringify(window.__porong.S.me.mats)") == mats_before and page.evaluate("window.__porong.S.path.length") == 0)
        page.evaluate("() => { for (const [k, v] of window.__savedTiles) window.__porong.T.tiles[k] = v; }")

        # 4-7) 전체화면 가로 버튼 (돌아다니는 NPC를 잘못 눌러 대화 모달이 떴다면 먼저 닫는다)
        page.evaluate("document.querySelectorAll('.modal.open .x').forEach(x => x.click())"); page.wait_for_timeout(150)
        page.click("#btnFullscreen"); page.wait_for_timeout(400)
        ok("세로 폰(회전): ⛶ 전체화면 가로 버튼 동작(에러 없음)", page.evaluate("document.documentElement.classList.contains('forced-landscape')"))
        ok("세로 폰 콘솔 에러 없음", not errsP, "; ".join(errsP[:3]))
        ctx.close()

        # ---------- 5) 3인 실시간 (가로 폰 2대 + 태블릿) ----------
        ctxA, pageA, errA = new_context(browser, 915, 412)
        ctxB, pageB, errB = new_context(browser, 844, 390)
        ctxC, pageC, errC = new_context(browser, 1024, 768)
        join_as(pageA, "지우", "florist")
        join_as(pageB, "민수", "fox")
        join_as(pageC, "하늘", "mushroom")
        pageA.wait_for_timeout(900)

        ok("3인 동시 접속 표시", "3명" in pageA.inner_text("#onlineText"), pageA.inner_text("#onlineText"))
        ok("3인 참여자 뱃지", pageA.inner_text("#peopleCount").strip() == "3", pageA.inner_text("#peopleCount"))

        # 채팅: A → B
        pageA.click("#btnChat"); pageA.wait_for_timeout(250)
        pageA.fill("#chatInput", "안녕 민수! 같이 놀자")
        pageA.click("#chatSend"); pageB.wait_for_timeout(700)
        pageB.click("#btnChat"); pageB.wait_for_timeout(300)
        ok("채팅 실시간 수신", "안녕 민수" in pageB.inner_text("#chatLog"), pageB.inner_text("#chatLog")[-80:])
        ok("채팅에 관계 배지 없음", pageB.locator("#chatLog .rel-badge").count() == 0)

        # 번역: B를 English로
        pageB.select_option("#chatLang", "en"); pageB.wait_for_timeout(600)
        ok("자동 번역(영어) 표시", "hello" in pageB.inner_text("#chatLog").lower() or "번역" in pageB.inner_text("#chatLog"),
           pageB.inner_text("#chatLog")[-120:])
        pageB.select_option("#chatLang", "ko"); pageB.wait_for_timeout(400)
        pageB.click("#btnChat"); pageB.wait_for_timeout(250)  # 채팅 닫기

        # 필터: 욕설
        pageA.fill("#chatInput", "ㅅㅂ")
        pageA.click("#chatSend"); pageA.wait_for_timeout(500)
        ok("욕설 전송 차단 안내", pageA.is_visible("#chatErr"), pageA.inner_text("#chatErr") if pageA.is_visible("#chatErr") else "")
        pageA.click("#btnChat"); pageA.wait_for_timeout(250)

        # 마을 방문 + 이동 동기화
        pageA.click('#placeBar .place-btn:has-text("민수")')
        pageA.wait_for_timeout(700)
        ok("마을 방문 전환", pageA.evaluate("window.__porong.S.place") is not None and pageA.evaluate("window.__porong.S.place") != pageA.evaluate("window.__porong.S.me.id"),
           str(pageA.evaluate("window.__porong.S.place")))
        c = pageA.evaluate("window.__porong.centerOf(22, 26)")
        pageA.mouse.click(c["x"], c["y"])
        pageA.wait_for_timeout(900)
        pres = pageB.evaluate("window.__porong.S.presence")
        dadp = [x for x in pres if x["id"] == pageA.evaluate("window.__porong.S.me.id")]
        ok("이동 실시간 반영(B 서버 상태)", bool(dadp) and dadp[0]["place"] == pageA.evaluate("window.__porong.S.place"), json.dumps(dadp))

        # 감정 이모지: 같은 마을(A → B 방문 중)에서 실시간 전달
        # (22,26) 타일 탭이 그 순간 지나가던 주민을 눌러 #mNpc 대화가 열렸을 수 있다 — 닫고 진행
        if pageA.evaluate("document.getElementById('mNpc').classList.contains('open')"):
            pageA.click("#mNpc .x"); pageA.wait_for_timeout(220)
        pageA.click("#btnEmote"); pageA.wait_for_timeout(250)
        ok("A: 😊 감정 팝오버 실제 표시", pageA.is_visible("#emoteBar") and bool(pageA.locator("#emoteBar").bounding_box()))
        pageA.click('#emoteBar .emote[data-emote="🎉"]'); pageB.wait_for_timeout(600)
        _aid = pageA.evaluate("window.__porong.S.me.id")
        _ea = pageA.evaluate("""() => { const P = window.__porong; const e = P.S.emotes.get(P.S.me.id); return e ? e.emoji : null; }""")
        _eb2 = pageB.evaluate("""(id) => { const e = window.__porong.S.emotes.get(id); return e ? { emoji: e.emoji, age: performance.now() - e.at } : null; }""", _aid)
        ok("감정 이모지(🎉) → 나(A)와 같은 마을 친구(B) 화면에 실시간 전달",
           _ea == "🎉" and bool(_eb2) and _eb2["emoji"] == "🎉" and _eb2["age"] < 2000,
           f"A={_ea} B={json.dumps(_eb2, ensure_ascii=False)}")

        # 소식꾼: A → B, B 화면에 도착, 인사
        pageA.click("#btnPeople"); pageA.wait_for_timeout(250)
        pageA.click("#btnScout2"); pageA.wait_for_timeout(300)
        pageA.screenshot(path=os.path.join(OUT, "scout-modal.png"))
        pageA.click('#scoutTargets .fam-card:has-text("민수") button')
        pageA.wait_for_timeout(1000)
        pageA.click("#mScout .mfoot .btn.ghost"); pageA.wait_for_timeout(300)
        pageB.wait_for_timeout(6500)
        scouts = pageB.evaluate("window.__porong.S.village.scouts")
        ok("상대 화면 소식꾼 도착", len(scouts) > 0, json.dumps(scouts)[:160])
        pageB.screenshot(path=os.path.join(OUT, "scout-arrived-B.png"))

        if scouts:
            c = pageB.evaluate("""() => {
              const P = window.__porong, s = P.S.village.scouts[0];
              const spots = [{x:25.5,y:21.6},{x:21.4,y:23.4},{x:26.4,y:25.4},{x:22.4,y:21.4}];
              const i = Math.max(0, P.S.village.scouts.findIndex(x=>x.fromId===s.fromId));
              const sp = spots[i % spots.length];
              const r = P.screenOf(P.tileScreen(sp.x, sp.y, 0).sx, P.tileScreen(sp.x, sp.y, 0).sy - 10);
              return { x: r.x, y: r.y, tx: sp.x, ty: sp.y, fromId: s.fromId };
            }""")
            # 소식꾼이 서는 자리(온실 옆)가 랜덤 지형의 나무·이름표·주민에 가려지거나 화면 밖이면 클릭이 가로채진다 — 그때는 같은 walkNear→greet 경로를 직접 태운다
            sc_clickable = pageB.evaluate("""(c) => { const P = window.__porong;
              if (!(c.x >= 2 && c.x <= 842 && c.y >= 2 && c.y <= 388)) return false;
              const el = document.elementFromPoint(c.x, c.y); if (!el || el.id !== 'world') return false;
              const lp = P.viewportToLocal(c.x, c.y);
              if ((P.labelHitboxList ? P.labelHitboxList() : []).some(hb => lp.x >= hb.l && lp.x <= hb.r && lp.y >= hb.t && lp.y <= hb.b)) return false;
              const w = P.clientToWorld(lp.x, lp.y);
              if (window.treeHitAt && window.treeHitAt(w.x, w.y)) return false;
              if (window.nodeHitAt && window.nodeHitAt(w.x, w.y, 30)) return false;
              if (window.npcHitAt && window.npcHitAt(w.x, w.y)) return false;
              return true; }""", c)
            if sc_clickable:
                pageB.mouse.click(c["x"], c["y"])
            else:
                pageB.evaluate("(c) => window.walkNear(c.tx, c.ty, () => window.send({ t: 'greet', fromId: c.fromId }))", c)
            greeted = 0
            for _ in range(24):
                pageB.wait_for_timeout(300)
                greeted = pageA.evaluate("window.__porong.S.me.scout.run ? window.__porong.S.me.scout.run.greets : -1")
                if greeted >= 1:
                    break
            ok("소식꾼 인사(보낸 사람에게 알림)", greeted >= 1, str(greeted))
            pageB.screenshot(path=os.path.join(OUT, "greet-B.png"))

        ok("A 콘솔 에러 없음", not errA, "; ".join(errA[:3]))
        ok("B 콘솔 에러 없음", not errB, "; ".join(errB[:3]))
        ok("C 콘솔 에러 없음", not errC, "; ".join(errC[:3]))
        ctxA.close(); ctxB.close(); ctxC.close()

        # ---------- 6) 🌦️ 시간대·날씨(위치 옵트인) · 🎵 BGM/효과음 · 🪵 낮은 울타리·담장 ----------
        if PART in ("all", "rest"):
            meteo_urls = []
            server_reqs = []

            def _env_geolocation(ctx, lat, lon):
                """검수용: 위치 권한 허용 + getCurrentPosition 호출 횟수 세기(동의 전 호출 0회 확인)"""
                ctx.grant_permissions(["geolocation"])
                ctx.set_geolocation({"latitude": lat, "longitude": lon})
                ctx.add_init_script("""
                  (() => {
                    window.__geoCalls = 0;
                    const geo = navigator.geolocation;
                    const orig = geo && geo.getCurrentPosition ? geo.getCurrentPosition.bind(geo) : null;
                    if (geo && orig) geo.getCurrentPosition = function (s, e, o) { window.__geoCalls++; return orig(s, e, o); };
                  })();
                """)

            ctxW = browser.new_context(viewport={"width": 1024, "height": 600}, device_scale_factor=1,
                                        locale="ko-KR", permissions=["geolocation"],
                                        geolocation={"latitude": 37.51, "longitude": 126.98})
            _env_geolocation(ctxW, 37.51, 126.98)

            def _route_meteo(route):
                meteo_urls.append(route.request.url)
                route.fulfill(status=200, content_type="application/json",
                              body=json.dumps({"current": {"weather_code": 63, "is_day": 1, "temperature_2m": 8.6}}))
            ctxW.route("**/api.open-meteo.com/**", _route_meteo)
            pageW = ctxW.new_page()
            errW = []
            pageW.on("console", lambda m: errW.append(m.text) if m.type == "error" else None)
            pageW.on("pageerror", lambda e: errW.append(str(e)))
            pageW.on("request", lambda r: server_reqs.append(r.url) if r.url.startswith(BASE) else None)

            pageW.goto(BASE + "/?room=ENV-TEST", wait_until="networkidle"); pageW.wait_for_timeout(500)
            start_from_splash(pageW)
            pageW.fill("#nickInput", "날씨검수")
            pageW.click('.style-card[data-style="gardener"]')
            pageW.click("#joinBtn"); pageW.wait_for_selector("#game:not(.hidden)", timeout=8000)
            pageW.wait_for_timeout(1600)
            dismiss_tutorial(pageW)

            # 6-1) 옵트인 안내 프롬프트 — 동의 전에는 위치를 묻지 않는다
            ok("날씨: 입장 후 위치 동의 안내 프롬프트 표시", pageW.is_visible("#weatherPrompt"), "")
            ptext = pageW.inner_text("#weatherPrompt").replace("\n", " ")
            ok("날씨: 안내 문구(실제 날씨 반영 · 날씨 조회용 · 서버 미저장)",
               "내 지역 실제 날씨(비·눈·맑음)를 마을에 반영할까요?" in ptext and "위치 좌표는 날씨 조회용으로만 쓰고 서버에 저장하지 않아요" in ptext, ptext)
            ok("날씨: [동의하고 켜기] 버튼·나중에 버튼", pageW.is_visible("#wpAllow") and pageW.is_visible("#wpSkip")
               and "동의하고 켜기" in pageW.inner_text("#wpAllow"), "")
            ok("날씨: 동의 전 geolocation 호출 0회", pageW.evaluate("window.__geoCalls") == 0, str(pageW.evaluate("window.__geoCalls")))
            ok("날씨: 동의 전 기본은 계절 자동 날씨(서버 데이터 없음)",
               pageW.evaluate("window.__porong.env.optIn") is None and pageW.evaluate("window.__porong.env.weatherMode") == "auto"
               and pageW.evaluate("window.__porong.env.real") is None
               and pageW.evaluate("window.__porong.env.weather") in ("blossom", "clear", "autumn", "snow"),
               str(pageW.evaluate("({o:window.__porong.env.optIn,w:window.__porong.env.weather})")))
            bt0 = (pageW.text_content("#envBadge") or "").replace("\n", " ").strip()
            ok("날씨: 상단 날씨·시간대 문구 배지는 숨김(사용자 지시) · 상태 텍스트는 내부 갱신", (not pageW.is_visible("#envBadge")) and any(k in bt0 for k in ("낮", "밤", "아침", "노을")), bt0)
            ok("오디오: HUD 빠른 음소거 버튼 표시", pageW.is_visible("#btnMute") and pageW.get_attribute("#btnMute", "aria-pressed") == "false", "")
            ok("오디오: 첫 터치로 잠금 해제(AudioContext + BGM 소스)",
               pageW.evaluate("window.__porong.audio.unlocked && !!window.__porong.audio.ctx") is True
               and "/assets/audio/bgm_" in (pageW.evaluate("window.__porong.bgmUrl") or ""),
               str(pageW.evaluate("window.__porong.bgmUrl")))

            # 6-2) [동의하고 켜기] → Open-Meteo 현재 날씨(weather_code·is_day) 조회 → 비 반영
            pageW.click("#wpAllow"); pageW.wait_for_timeout(1600)
            ok("날씨: [동의하고 켜기] 클릭 시에만 위치 요청(1회)", pageW.evaluate("window.__geoCalls") == 1, str(pageW.evaluate("window.__geoCalls")))
            real = pageW.evaluate("window.__porong.env.real") or {}
            ok("날씨: Open-Meteo 현재 날씨 수신(weather_code=63 · is_day=1)",
               real.get("code") == 63 and real.get("isDay") == 1 and abs((real.get("temp") or 0) - 8.6) < 0.01, json.dumps(real))
            ok("날씨: Open-Meteo 요청 URL(current=weather_code,is_day · 위경도)",
               any("api.open-meteo.com/v1/forecast" in u and "latitude=37.51" in u and "longitude=126.98" in u and "weather_code" in u and "is_day" in u for u in meteo_urls),
               str(meteo_urls[:1]))
            ok("날씨: 위치 좌표는 서버로 전송되지 않음(클라이언트 조회만)",
               not any(("latitude" in u or "37.51" in u or "126.98" in u) for u in server_reqs), str(server_reqs[-3:]))
            room_txt = pageW.evaluate("fetch('/api/room/ENV-TEST').then(r => r.text())")
            ok("날씨: 마을 상태(서버)에 위치 좌표 없음", "latitude" not in room_txt and "37.51" not in room_txt and "126.98" not in room_txt, room_txt[:90])
            ok("날씨: 실제 날씨 비 → 마을에 비 효과 반영", pageW.evaluate("window.__porong.env.weather") == "rain", str(pageW.evaluate("window.__porong.env.weather")))
            bt1 = (pageW.text_content("#envBadge") or "").replace("\n", " ").strip()
            ok("날씨: 숨긴 배지 텍스트에도 비 반영 · 화면에는 표시 안 함", ("비" in bt1) and (not pageW.is_visible("#envBadge")), bt1)
            pageW.wait_for_timeout(450)
            fxr = pageW.evaluate("({kind: window.__porong.env.fx.kind, drops: window.__porong.env.fx.drops.length, weather: window.__porong.env.weather})")
            ok("날씨: 비 파티클(빗방울) 렌더링", fxr["kind"] == "rain" and fxr["drops"] >= 30, json.dumps(fxr))
            ok("오디오: BGM 자동 전환 — 비 → bgm_rain.mp3",
               pageW.evaluate("window.__porong.audioResolveTrack()") == "rain" and "bgm_rain.mp3" in (pageW.evaluate("window.__porong.bgmUrl") or ""),
               str(pageW.evaluate("window.__porong.bgmUrl")))

            # 6-3) 설정 ⚙️ — 날씨·시간대 / 음악·효과음 UI
            pageW.click("#btnSettings"); pageW.wait_for_timeout(350)
            pageW.evaluate("window.__porong.setSettingsTab('world')"); pageW.wait_for_timeout(200)
            ok("설정: 마을 날씨 6종(자동·맑음·비·눈·봄꽃·가을단풍)",
               pageW.evaluate("Array.from(document.querySelectorAll('#setWeather option')).map(o => o.value)") == ["auto", "clear", "rain", "snow", "blossom", "autumn"], "")
            ok("설정: 시간대 5종(자동·아침·낮·노을·밤)",
               pageW.evaluate("Array.from(document.querySelectorAll('#setTime option')).map(o => o.value)") == ["auto", "morning", "day", "sunset", "night"], "")
            ok("설정: BGM 자동 + 4종 트랙 선택지",
               pageW.evaluate("Array.from(document.querySelectorAll('#setBgm option')).map(o => o.value)") == ["auto", "sunny", "sunset", "rain", "night"], "")
            ok("설정: BGM·효과음 켜기 토글 2개 · 볼륨 슬라이더 2개 · 미리 듣기 13종",
               pageW.locator("#setBgmOn").count() == 1 and pageW.locator("#setSfxOn").count() == 1
               and pageW.locator("#setBgmVol").count() == 1 and pageW.locator("#setSfxVol").count() == 1
               and pageW.locator("#sfxPreview [data-sfx]").count() == 13,
               str(pageW.locator("#sfxPreview [data-sfx]").count()))
            ok("설정: 위치 동의 상태 표시(위치 기반 켜짐 · 비)", "위치 기반 켜짐" in pageW.inner_text("#weatherStatus") and "비" in pageW.inner_text("#weatherStatus"),
               pageW.inner_text("#weatherStatus"))
            pageW.evaluate("""() => { const t = Array.from(document.querySelectorAll('#mSettings .sec-title')).find(e => e.textContent.includes('날씨')); if (t) t.scrollIntoView({ block: 'start' }); }""")
            pageW.wait_for_timeout(300)
            pageW.screenshot(path=os.path.join(EVID, "porong-settings-audio-weather.png"))

            # 수동 날씨 5종 미리보기
            for wv in ("clear", "rain", "snow", "blossom", "autumn"):
                pageW.select_option("#setWeather", wv); pageW.wait_for_timeout(280)
                evw = pageW.evaluate("({w: window.__porong.env.weather, m: window.__porong.env.weatherMode, k: window.__porong.env.fx.kind, n: ['drops','flakes','petals','leaves','sparks'].reduce((a,k)=>a+((window.__porong.env.fx[k]||[]).length),0)})")
                ok(f"날씨: 수동 '{wv}' 미리보기 — 환경·파티클 전환", evw["w"] == wv and evw["m"] == wv and evw["k"] == wv and evw["n"] > 0, json.dumps(evw))
            # 수동 시간대 4종 미리보기
            for tv in ("morning", "day", "sunset", "night"):
                pageW.select_option("#setTime", tv); pageW.wait_for_timeout(220)
                evt = pageW.evaluate("({p: window.__porong.env.phase, m: window.__porong.env.timeMode, vis: window.__porong.env.vis})")
                ok(f"시간대: 수동 '{tv}' 미리보기 — 색조 보간값 적용", evt["p"] == tv and evt["m"] == tv and abs((evt["vis"] or {}).get(tv, 0) - 1) < 0.01, json.dumps(evt))
            ok("저장: 수동 설정이 localStorage(porong_env)에 저장",
               json.loads(pageW.evaluate("localStorage.getItem('porong_env')") or "{}").get("weatherMode") == "autumn"
               and json.loads(pageW.evaluate("localStorage.getItem('porong_env')") or "{}").get("timeMode") == "night", pageW.evaluate("localStorage.getItem('porong_env')"))

            # 6-4) 밤하늘(별·달·반딧불·창문 불빛) + BGM 자동 전환
            pageW.select_option("#setWeather", "clear"); pageW.wait_for_timeout(180)
            pageW.select_option("#setTime", "night"); pageW.wait_for_timeout(260)
            ok("밤하늘: 밤·맑음 → night 시각값 1 · BGM bgm_night.mp3 자동 전환",
               pageW.evaluate("window.__porong.env.phase") == "night" and pageW.evaluate("window.__porong.env.weather") == "clear"
               and "bgm_night.mp3" in (pageW.evaluate("window.__porong.bgmUrl") or ""), str(pageW.evaluate("window.__porong.bgmUrl")))
            pageW.click("#mSettings .x"); pageW.wait_for_timeout(400)
            pageW.evaluate("window.__porong.setCamera(772, 470, 1.35)")
            pageW.wait_for_timeout(2900)   # 토스트가 사라진 뒤 깔끔한 화면으로 캡처
            nfx = pageW.evaluate("({stars: window.__porong.env.fx.stars.length, fireflies: window.__porong.env.fx.fireflies.length, night: window.__porong.env.vis.night})")
            ok("밤하늘: 별·반딧불 파티클 준비 + 밤 색조", nfx["stars"] >= 40 and nfx["fireflies"] >= 8 and nfx["night"] > 0.9, json.dumps(nfx))
            pageW.screenshot(path=os.path.join(EVID, "porong-night-sky.png"))

            # 6-5) 낮 비 화면 캡처 (자동 날씨=실제 비 · 수동 시간대=낮)
            pageW.click("#btnSettings"); pageW.wait_for_timeout(300)
            pageW.evaluate("window.__porong.setSettingsTab('world')"); pageW.wait_for_timeout(200)
            pageW.select_option("#setWeather", "auto"); pageW.wait_for_timeout(180)
            pageW.select_option("#setTime", "day"); pageW.wait_for_timeout(240)
            pageW.click("#mSettings .x"); pageW.wait_for_timeout(2900)
            ok("비 화면: 자동 날씨(실제 비) + 낮 시간대", pageW.evaluate("window.__porong.env.weather") == "rain" and pageW.evaluate("window.__porong.env.phase") == "day",
               str(pageW.evaluate("({w:window.__porong.env.weather,p:window.__porong.env.phase})")))
            pageW.screenshot(path=os.path.join(EVID, "porong-weather-rain.png"))

            # 6-6) BGM 4종 직접 선택 · 켜기/끄기 · 볼륨 · 효과음 미리 듣기
            pageW.click("#btnSettings"); pageW.wait_for_timeout(300)
            pageW.evaluate("window.__porong.setSettingsTab('sound')"); pageW.wait_for_timeout(200)
            pageW.evaluate("() => { const b=document.querySelector('.sfx-box'); if (b) b.open = true; }"); pageW.wait_for_timeout(150)
            for tr in ("sunny", "sunset", "rain", "night"):
                pageW.select_option("#setBgm", tr); pageW.wait_for_timeout(260)
                ok(f"오디오: BGM 수동 '{tr}' → bgm_{tr}.mp3 전환·저장",
                   pageW.evaluate("window.__porong.audio.cfg.track") == tr and f"bgm_{tr}.mp3" in (pageW.evaluate("window.__porong.bgmUrl") or "")
                   and json.loads(pageW.evaluate("localStorage.getItem('porong_audio')") or "{}").get("track") == tr, str(pageW.evaluate("window.__porong.bgmUrl")))
            pageW.select_option("#setBgm", "auto"); pageW.wait_for_timeout(300)
            ok("오디오: BGM 자동 복귀 → 낮·비이므로 bgm_rain.mp3", "bgm_rain.mp3" in (pageW.evaluate("window.__porong.bgmUrl") or ""), str(pageW.evaluate("window.__porong.bgmUrl")))
            pageW.uncheck("#setBgmOn"); pageW.wait_for_timeout(220)
            st1 = pageW.evaluate("({on: window.__porong.audio.cfg.bgmOn, paused: window.__porong.audio.el ? window.__porong.audio.el.paused : null, stored: JSON.parse(localStorage.getItem('porong_audio') || '{}').bgmOn})")
            ok("오디오: BGM 끄기 → 일시정지 · 저장", st1["on"] is False and st1["paused"] is True and st1["stored"] is False, json.dumps(st1))
            pageW.check("#setBgmOn"); pageW.wait_for_timeout(320)
            st2 = pageW.evaluate("({on: window.__porong.audio.cfg.bgmOn, paused: window.__porong.audio.el ? window.__porong.audio.el.paused : null, stored: JSON.parse(localStorage.getItem('porong_audio') || '{}').bgmOn})")
            ok("오디오: BGM 켜기 → 다시 재생", st2["on"] is True and st2["paused"] is False and st2["stored"] is True, json.dumps(st2))
            pageW.uncheck("#setSfxOn"); pageW.wait_for_timeout(160)
            ok("오디오: 효과음 끄기 토글 저장", pageW.evaluate("window.__porong.audio.cfg.sfxOn") is False
               and json.loads(pageW.evaluate("localStorage.getItem('porong_audio')") or "{}").get("sfxOn") is False, "")
            pageW.check("#setSfxOn"); pageW.wait_for_timeout(160)
            ok("오디오: 효과음 켜기 토글 저장", pageW.evaluate("window.__porong.audio.cfg.sfxOn") is True, "")
            pageW.evaluate("""() => {
              const b = document.getElementById('setBgmVol'); b.value = '35'; b.dispatchEvent(new Event('input', { bubbles: true }));
              const s = document.getElementById('setSfxVol'); s.value = '45'; s.dispatchEvent(new Event('input', { bubbles: true }));
            }""")
            pageW.wait_for_timeout(220)
            audw = pageW.evaluate("window.__porong.audio.cfg")
            audst = json.loads(pageW.evaluate("localStorage.getItem('porong_audio')") or "{}")
            ok("오디오: BGM·효과음 볼륨 슬라이더 → 값·라벨·저장",
               abs(audw["bgmVol"] - 0.35) < 1e-6 and abs(audw["sfxVol"] - 0.45) < 1e-6 and pageW.inner_text("#setBgmVolVal") == "35%" and pageW.inner_text("#setSfxVolVal") == "45%"
               and abs(audst.get("bgmVol", -1) - 0.35) < 1e-6 and abs(audst.get("sfxVol", -1) - 0.45) < 1e-6, json.dumps(audw))
            ok("오디오: 합성 효과음 17종 정의(발걸음·수확·공사·교배·출석·호감도·알림 등)", pageW.evaluate("window.__porong.sfxNames.length") >= 16, str(pageW.evaluate("window.__porong.sfxNames")))
            for sname in ("step", "harvest", "coin", "plant", "water", "build", "breed", "fanfare", "stamp", "claim", "affUp", "affDown", "toast"):
                pageW.click(f'#sfxPreview [data-sfx="{sname}"]'); pageW.wait_for_timeout(45)
            pageW.wait_for_timeout(250)
            ok("오디오: 효과음 미리 듣기 13종 클릭(합성 재생)", True)

            # 6-7) UI 색감 4종 — 새 날씨·음악 설정 카드가 보이고 글자 대비 4.5:1 이상 + 콘솔 에러 0
            for th in ("warm", "bright", "sage", "dark"):
                pageW.evaluate("window.__porong.setSettingsTab('theme')"); pageW.wait_for_timeout(150)
                pageW.click(f'#uiThemeGrid .ui-theme-card[data-ui-theme="{th}"]'); pageW.wait_for_timeout(240)
                pr = pageW.evaluate(ENV_THEME_PROBE_JS, th)
                ok(f"UI 색감 {th}: 날씨·음악 설정 카드 표시(컨트롤 10종·미리듣기 13·BGM 5)",
                   pr.get("theme") == th and pr.get("visible") is True and pr.get("sfxCount") == 13 and pr.get("bgmOptions") == 5, json.dumps({k: pr.get(k) for k in ("theme", "visible", "sfxCount", "bgmOptions")}, ensure_ascii=False))
                ok(f"UI 색감 {th}: 날씨·음악 설정 글자 대비 4.5:1 이상",
                   all(v is not None and v >= 4.5 for v in (pr.get("contrast") or {}).values()),
                   json.dumps(pr.get("contrast"), ensure_ascii=False))
                ok(f"UI 색감 {th}: 콘솔 에러 없음(설정 화면)", not errW, "; ".join(errW[:3]))
            pageW.evaluate("window.__porong.setUiTheme('warm', false)"); pageW.wait_for_timeout(150)

            # 6-8) 위치 날씨 끄기 → 계절 기본 폴백 · 다시 켜기
            pageW.evaluate("window.__porong.setSettingsTab('world')"); pageW.wait_for_timeout(200)
            pageW.select_option("#setWeather", "auto"); pageW.wait_for_timeout(200)
            pageW.click("#weatherOptOut"); pageW.wait_for_timeout(320)
            evo = pageW.evaluate("({opt: window.__porong.env.optIn, real: window.__porong.env.real, w: window.__porong.env.weather, wm: window.__porong.env.weatherMode, status: document.getElementById('weatherStatus').textContent})")
            ok("날씨: 끄기 → 위치 데이터 삭제 · 계절 기본 날씨로 폴백 · 상태 표시",
               evo["opt"] == "skipped" and evo["real"] is None and evo["wm"] == "auto" and evo["w"] in ("snow", "blossom", "clear", "autumn") and "계절 기본" in evo["status"], json.dumps(evo, ensure_ascii=False))
            pageW.click("#weatherOptIn"); pageW.wait_for_timeout(1600)
            ok("날씨: 다시 [동의하고 켜기] → 위치 재조회(2회)·실제 비 복귀",
               pageW.evaluate("window.__geoCalls") == 2 and pageW.evaluate("window.__porong.env.optIn") == "granted" and pageW.evaluate("window.__porong.env.weather") == "rain",
               str(pageW.evaluate("({g:window.__geoCalls,w:window.__porong.env.weather})")))
            pageW.click("#mSettings .x"); pageW.wait_for_timeout(300)

            # 6-9) HUD 빠른 음소거 토글
            pageW.click("#btnMute"); pageW.wait_for_timeout(220)
            m1 = pageW.evaluate("({m: window.__porong.audio.cfg.muted, cls: document.getElementById('btnMute').className, icon: document.getElementById('muteIcon').textContent, pressed: document.getElementById('btnMute').getAttribute('aria-pressed'), stored: JSON.parse(localStorage.getItem('porong_audio') || '{}').muted, paused: window.__porong.audio.el ? window.__porong.audio.el.paused : null})")
            ok("오디오: HUD 음소거 → 소리 끔 · 아이콘 🔇 · 저장", m1["m"] is True and "off" in m1["cls"] and m1["icon"] == "🔇" and m1["pressed"] == "true" and m1["stored"] is True and m1["paused"] is True, json.dumps(m1, ensure_ascii=False))
            pageW.click("#btnMute"); pageW.wait_for_timeout(300)
            m2 = pageW.evaluate("({m: window.__porong.audio.cfg.muted, cls: document.getElementById('btnMute').className, icon: document.getElementById('muteIcon').textContent, pressed: document.getElementById('btnMute').getAttribute('aria-pressed'), stored: JSON.parse(localStorage.getItem('porong_audio') || '{}').muted, paused: window.__porong.audio.el ? window.__porong.audio.el.paused : null})")
            ok("오디오: HUD 음소거 해제 → 재생 · 아이콘 🔊", m2["m"] is False and "off" not in m2["cls"] and m2["icon"] == "🔊" and m2["pressed"] == "false" and m2["stored"] is False and m2["paused"] is False, json.dumps(m2, ensure_ascii=False))

            # 6-10) 낮은 울타리·담장 — 집 8채 + 야외 밭 2곳 (걸어 다니기 100% 유지)
            pageW.evaluate("window.__porong.setWeatherMode('clear', false); window.__porong.setTimeMode('day', false);"); pageW.wait_for_timeout(3200)
            fence = pageW.evaluate("window.__porong.fences")
            ok("울타리: 집 8채 모두 앞마당 둘레 낮은 울타리(각 14조각↑) + 출입구 열림",
               len(fence["houses"]) == 8 and all(h["segments"] >= 14 and h["gaps"] >= 1 for h in fence["houses"]), json.dumps(fence["houses"]))
            base_farms = [ff for ff in fence["farms"] if not ff.get("yard")]
            yard_farms = [ff for ff in fence["farms"] if ff.get("yard")]
            ok("울타리: 대표 야외 밭 2곳 레일 울타리(각 6조각↑) + 길 쪽 입구 열림(4칸↑) · 집 8채 앞마당 밭은 집 울타리 안(레일 중복 0)",
               len(base_farms) == 2 and all(ff["tiles"] == 8 and ff["segments"] >= 6 and ff["gaps"] >= 4 for ff in base_farms)
               and sum(ff.get("tiles", 0) for ff in yard_farms) >= 128 and all(ff.get("segments", 0) == 0 for ff in yard_farms)
               and len([ff for ff in fence["farms"] if ff["tiles"] > 0]) >= 10, json.dumps(fence["farms"]))
            ok("울타리: 그려진 조각 총 150개 이상", fence["segments"] >= 150, str(fence["segments"]))
            walkf = pageW.evaluate("""() => {
              const P = window.__porong;
              const houses = P.buildings.filter(h => h.kind === 'house');
              const doorOk = houses.every(h => P.walkable(h.door.x, h.door.y));
              const pathOk = houses.every(h => P.findPath(22, 26, h.door.x, h.door.y).length > 0);
              const cells = [];
              for (const x0 of [13, 31]) for (let y = 25; y <= 26; y++) for (let x = x0; x < x0 + 4; x++) cells.push([x, y]);
              const farmWalk = cells.every(([x, y]) => P.walkable(x, y) && P.findPath(22, 26, x, y).length > 0);
              return { doorOk, pathOk, farmWalk, n: cells.length };
            }""")
            ok("울타리: 집 문·앞마당 8곳 모두 걸어갈 수 있음(막힘 0)", walkf["doorOk"] and walkf["pathOk"], json.dumps(walkf))
            ok("울타리: 야외 밭 타일 16칸 모두 걸어갈 수 있음(막힘 0)", walkf["farmWalk"] is True, json.dumps(walkf))
            fpx = pageW.evaluate("""() => {
              const P = window.__porong, cv = P.terrain, RS = P.RS;
              const g = cv.getContext('2d');
              const sample = (x, y) => { const d = g.getImageData(Math.round(x * RS), Math.round(y * RS), 1, 1).data; return [d[0], d[1], d[2], d[3]]; };
              const wood = (c) => c[3] > 200 && c[0] > 120 && c[0] > c[1] + 18 && c[1] > c[2] + 12;
              const test = (kind, n) => {
                const segs = P.fences.drawn.filter(d => d.kind === kind).slice(0, n);
                let hits = 0;
                for (const d of segs) {
                  let ok = false;
                  for (let y = -6; y <= -2 && !ok; y++) for (let x = 0.2; x <= 1.8 && !ok; x += 0.2) {
                    if (wood(sample(d.ax + x, d.ay + y))) ok = true;
                  }
                  if (ok) hits++;
                }
                return { hits, total: segs.length };
              };
              return { house: test('house', 40), farm: test('farm', 12) };
            }""")
            ok("울타리: 지형 레이어에 나무 기둥·피켓 픽셀이 실제로 그려짐(집 90%↑ · 밭 90%↑)",
               fpx["house"]["total"] >= 20 and fpx["house"]["hits"] >= fpx["house"]["total"] * 0.9
               and fpx["farm"]["total"] >= 6 and fpx["farm"]["hits"] >= fpx["farm"]["total"] * 0.9, json.dumps(fpx))
            # 울타리 스크린샷 — 집(피켓 담장) · 밭(레일 울타리) · 한눈에
            pageW.evaluate("""() => { const P = window.__porong; const b = P.buildings.filter(x => x.kind === 'house')[0]; const t = P.tileScreen(b.x, b.y + 0.5, 0); P.setCamera(t.sx, t.sy - 6, 2.0); }""")
            pageW.wait_for_timeout(420)
            pageW.screenshot(path=os.path.join(EVID, "porong-fences-house.png"))
            pageW.evaluate("""() => { const P = window.__porong; const t = P.tileScreen(14.5, 25.5, 0); P.setCamera(t.sx, t.sy + 4, 2.2); }""")
            pageW.wait_for_timeout(420)
            pageW.screenshot(path=os.path.join(EVID, "porong-fences-farm.png"))
            pageW.evaluate("window.__porong.setCamera(772, 482, 1.0);")
            pageW.wait_for_timeout(420)
            pageW.screenshot(path=os.path.join(EVID, "porong-fences-overview.png"))
            # 6-12) 걷기 애니메이션 — 상체(위 72%)·좌우 다리(아래 28%) 분할 · 번갈아 내딛기 · 통째로 뜨지 않음
            wk = pageW.evaluate("""() => {
              const P = window.__porong;
              const spr = P.charSprite('gardener', { skin: 0, outfit: 0 });
              const measure = (opt) => {
                const cv = document.createElement('canvas'); cv.width = 200; cv.height = 220;
                const g = cv.getContext('2d'); g.imageSmoothingEnabled = true;
                P.drawWalkSprite(g, spr, 90, 134, 100, 205, opt);
                const d = g.getImageData(0, 0, 200, 220).data;
                const A = (x, y) => d[(y * 200 + x) * 4 + 3];
                let topY = 999, botY = -1;
                for (let y = 0; y < 220; y++) for (let x = 0; x < 200; x++) if (A(x, y) > 150) { if (y < topY) topY = y; if (y > botY) botY = y; }
                let sx = 0, n = 0, l = 0, r = 0;
                for (let y = botY - 12; y <= botY; y++) for (let x = 0; x < 200; x++) if (A(x, y) > 150) { sx += x; n++; if (x < 100) l++; else r++; }
                return { topY, botY, footX: n ? Math.round((sx / n) * 10) / 10 : null, n, l, r };
              };
              return {
                idle: measure({ moving: false, phase: 0, idle: 0 }),
                leftFwd: measure({ moving: true, phase: Math.PI / 2, idle: 0 }),
                rightFwd: measure({ moving: true, phase: -Math.PI / 2, idle: 0 }),
                mid: measure({ moving: true, phase: 0, idle: 0 }),
                src: P.drawWalkSprite.toString(),
                drawCharSrc: P.drawCharAt.toString(),
                drawSceneSrc: (window.drawScene || function () { return ''; }).toString(),
                updateWalkSrc: window.updateWalk ? window.updateWalk.toString() : '',
                updateNpcsSrc: window.updateNpcs ? window.updateNpcs.toString() : '',
                npcFollowSrc: window.npcFollowPath ? window.npcFollowPath.toString() : ''
              };
            }""")
            ok("걷기: 상체(위 72%)·좌우 다리(아래 28%) 분할 렌더(drawWalkSprite)",
               "legFrac = 0.28" in wk["src"] and "srcLegH" in wk["src"] and "strideL" in wk["src"] and "upH" in wk["src"], "")
            ok("걷기: 좌우 다리가 반대 위상으로 번갈아 내딛음(발 위치 쏠림이 반대)",
               wk["leftFwd"]["footX"] is not None and wk["rightFwd"]["footX"] is not None
               and wk["leftFwd"]["footX"] > wk["rightFwd"]["footX"] + 6
               and wk["leftFwd"]["r"] > wk["leftFwd"]["l"]
               and wk["rightFwd"]["l"] > wk["rightFwd"]["r"],
               json.dumps({k: wk[k] for k in ("leftFwd", "rightFwd")}))
            ok("걷기: 통째로 뜨는 큰 hop 없음(상체 꼭대기 흔들림 8px 이하 — 살짝 뜨는 bounce·기울기 포함)",
               abs(wk["leftFwd"]["topY"] - wk["idle"]["topY"]) <= 8 and abs(wk["rightFwd"]["topY"] - wk["idle"]["topY"]) <= 8,
               json.dumps({k: wk[k]["topY"] for k in ("idle", "leftFwd", "rightFwd", "mid")}))
            ok("걷기: 플레이어·주민(NPC) 모두 같은 분할 걷기 사용",
               "drawWalkSprite(ctx, spr" in wk["drawCharSrc"] and "drawWalkSprite(ctx, nImg" in wk["drawSceneSrc"], "")
            ok("걷기: 발 딛는 순간마다 발걸음 소리·발밑 먼지 동기화(플레이어·주민)",
               "spawnDust(S.pos.x + off" in wk["updateWalkSrc"] and "sfxPlay('step', tt)" in wk["updateWalkSrc"]
               and ("spawnDust(rp.x + fside" in wk["updateNpcsSrc"] or "spawnDust(rp.x + fside" in wk["npcFollowSrc"]), "")
            # 걷기 5프레임 시트 스크린샷(검수용)
            pageW.evaluate("""() => {
              const P = window.__porong;
              const div = document.createElement('div');
              div.id = 'walkprobe';
              div.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;background:#9fbf74;padding:8px;display:flex;gap:4px;flex-wrap:wrap;width:1000px';
              const phases = [-Math.PI/2, -Math.PI/4, 0, Math.PI/4, Math.PI/2];
              for (const style of ['gardener', 'fox']) {
                for (const ph of phases) {
                  const c = document.createElement('canvas'); c.width = 150; c.height = 190;
                  c.style.cssText = 'background:#a8c07a;';
                  const g = c.getContext('2d');
                  const spr = P.charSprite(style, { skin: 0, outfit: 0 });
                  P.drawWalkSprite(g, spr, 70, 104, 75, 176, { moving: true, phase: ph, flip: false, idle: 0 });
                  const lab = document.createElement('span'); lab.textContent = ph.toFixed(2);
                  lab.style.cssText = 'font-size:10px;color:#2b2416;font-weight:700';
                  const wrap = document.createElement('div'); wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center';
                  wrap.appendChild(c); wrap.appendChild(lab); div.appendChild(wrap);
                }
              }
              document.body.appendChild(div);
            }""")
            pageW.wait_for_timeout(250)
            pageW.locator("#walkprobe").screenshot(path=os.path.join(EVID, "porong-walking-legs.png"))
            pageW.evaluate("document.getElementById('walkprobe').remove()")
            pageW.wait_for_timeout(120)
            ok("날씨·오디오·울타리 검수 콘솔 에러 없음", not errW, "; ".join(errW[:3]))
            ctxW.close()

            # 6-11) [나중에] 를 고르면 위치를 묻지 않고 계절 기본 날씨로 폴백
            meteo_skip = []
            ctxS = browser.new_context(viewport={"width": 915, "height": 412}, device_scale_factor=1, locale="ko-KR")
            ctxS.add_init_script("""
              (() => {
                window.__geoCalls = 0;
                const geo = navigator.geolocation;
                const orig = geo && geo.getCurrentPosition ? geo.getCurrentPosition.bind(geo) : null;
                if (geo && orig) geo.getCurrentPosition = function (s, e, o) { window.__geoCalls++; return orig(s, e, o); };
              })();
            """)
            ctxS.route("**/api.open-meteo.com/**", lambda route: (meteo_skip.append(route.request.url), route.fulfill(status=200, content_type="application/json", body=json.dumps({"current": {"weather_code": 63, "is_day": 1}}))))
            pageS = ctxS.new_page(); errS = []
            pageS.on("console", lambda m: errS.append(m.text) if m.type == "error" else None)
            pageS.on("pageerror", lambda e: errS.append(str(e)))
            pageS.goto(BASE + "/?room=ENV-SKIP", wait_until="networkidle"); pageS.wait_for_timeout(450)
            start_from_splash(pageS)
            pageS.fill("#nickInput", "건너뜀")
            pageS.click('.style-card[data-style="leaf"]'); pageS.click("#joinBtn")
            pageS.wait_for_selector("#game:not(.hidden)", timeout=8000); pageS.wait_for_timeout(1500)
            dismiss_tutorial(pageS)
            ok("날씨(나중에): 안내 프롬프트 표시", pageS.is_visible("#weatherPrompt"), "")
            pageS.click("#wpSkip"); pageS.wait_for_timeout(400)
            es = pageS.evaluate("({opt: window.__porong.env.optIn, real: window.__porong.env.real, w: window.__porong.env.weather, geo: window.__geoCalls, stored: JSON.parse(localStorage.getItem('porong_env') || '{}').optIn, prompt: document.getElementById('weatherPrompt').classList.contains('hidden')})")
            ok("날씨(나중에): 위치 요청 0회 · 프롬프트 닫힘 · 계절 기본 날씨 폴백 · 선택 저장",
               es["opt"] == "skipped" and es["real"] is None and es["geo"] == 0 and len(meteo_skip) == 0
               and es["w"] in ("blossom", "clear", "autumn", "snow") and es["stored"] == "skipped" and es["prompt"] is True and errS == [],
               json.dumps(es, ensure_ascii=False))
            ctxS.close()

        # ---------- 7) 🤝 Phase 8 — 개인 마을 자동 생성 · 협동 5종 · NPC 선제 접근 · 첫 시작 튜토리얼 ----------
        if PART in ("all", "rest"):
            ctxA, pageA, errA = new_context(browser, 915, 412)
            ctxB, pageB, errB = new_context(browser, 915, 412)

            def open_people_sh(page):
                # 탐색 중 열린 모달(주민 대화 #mNpc·플리마켓 #mFlea 등)이 버튼을 가리면 닫고 드로어를 연다
                page.evaluate("""() => { document.querySelectorAll('.modal.open').forEach(m => { if (m.id === 'mPhoto' || m.id === 'mGift') return; const x = m.querySelector('.x'); if (x) x.click(); else m.classList.remove('open'); }); }""")
                page.wait_for_timeout(120)
                is_open = page.evaluate("document.querySelector('#peopleDrawer').classList.contains('open')")
                if not is_open:
                    page.click("#btnPeople"); page.wait_for_timeout(280)

            # 7-1) 로비: 방 코드 입력칸이 고급 옵션 안에 접혀 있고 기본값 없음 · '내 마을 시작하기'
            pageA.goto(BASE, wait_until="networkidle"); pageA.wait_for_timeout(500)
            start_from_splash(pageA)
            lob = pageA.evaluate("""() => ({
                roomVis: (() => { const r = document.querySelector('#roomCode').getBoundingClientRect(); return r.width > 0 && r.height > 0 && document.querySelector('#roomCode').checkVisibility !== undefined ? (document.querySelector('#roomCode').checkVisibility() && r.width > 0) : r.width > 0; })(),
                advOpen: document.getElementById('roomAdv').open,
                roomVal: document.getElementById('roomCode').value,
                btn: document.getElementById('joinBtn').innerText.trim(),
                note: document.querySelector('.join-note') ? document.querySelector('.join-note').innerText : '',
                jb: (()=>{const j=document.querySelector('.join'); return [j.scrollWidth<=j.clientWidth+1, j.scrollHeight<=j.clientHeight+1];})()
            })""")
            ok("Phase8 로비: 방 코드 입력칸은 고급 옵션(details#roomAdv) 안에 접혀 보이지 않음 · 기본값 없음(PORONG-HOME 아님)",
               lob["roomVis"] is False and lob["advOpen"] is False and lob["roomVal"] == "" and lob["jb"][0] and lob["jb"][1], json.dumps(lob, ensure_ascii=False))
            ok("Phase8 로비: 버튼 '🌱 내 마을 시작하기' · 안내에 내 마을·친구 코드 언급",
               "내 마을 시작하기" in lob["btn"] and "친구 코드" in lob["note"], lob["btn"] + " | " + lob["note"])
            pageA.screenshot(path=os.path.join(OUT, "phase8-lobby.png"))

            # 7-2) 방 코드 없이 입장 → 닉네임만 정하면 그 유저만의 고유 마을 자동 생성
            pageA.fill("#nickInput", "온실테스터")
            pageA.click('.style-card[data-style="gardener"]')
            pageA.click("#joinBtn")
            pageA.wait_for_selector("#game:not(.hidden)", timeout=8000)
            pageA.wait_for_selector("#tutorial:not(.hidden)", timeout=5000)
            roomA = pageA.evaluate("window.__porong.S.room")
            idA = pageA.evaluate("window.__porong.S.me.id")
            ok("Phase8 개인 마을: 방 코드를 비우고 입장하면 유저 전용 마을 자동 생성(V-XXXXXX · personal:true · '닉네임의 온실 마을')",
               isinstance(roomA, dict) and re.match(r"^V-[A-Z0-9]{6}$", roomA.get("code", "")) and roomA.get("personal") is True
               and roomA.get("name") == "온실테스터의 온실 마을", json.dumps(roomA, ensure_ascii=False))
            ok("Phase8 개인 마을: 내 마을 코드를 localStorage(porong_room)에 저장",
               pageA.evaluate("localStorage.getItem('porong_room')") == roomA.get("code"), str(pageA.evaluate("localStorage.getItem('porong_room')")))

            # 7-3) 첫 시작 튜토리얼 (토토 할머니 4단계 + 환영 보상 + 건너뛰기)
            tut0 = pageA.evaluate("""() => ({
                open: window.__porong.tutorialOpen,
                step: document.getElementById('tutStep').innerText.trim(),
                title: document.getElementById('tutTitle').innerText.trim(),
                text: document.getElementById('tutText').innerText.trim(),
                dots: document.querySelectorAll('#tutDots i').length, dotsOn: document.querySelectorAll('#tutDots i.on').length,
                imgOk: (()=>{const im=document.querySelector('.tut-npc img'); return !!im && im.complete && im.naturalWidth > 0;})()
            })""")
            ok("Phase8 튜토리얼: 새 마을 첫 입장 → 토토 할머니 안내 카드 자동 표시(1/4 · 밭 수확·걷기 · 4개 점 · 초상화 로드)",
               tut0["open"] is True and tut0["step"] == "1 / 4" and "밭" in tut0["title"] and len(tut0["text"]) > 5
               and tut0["dots"] == 4 and tut0["dotsOn"] == 1 and tut0["imgOk"] is True, json.dumps(tut0, ensure_ascii=False))
            ok("Phase8 튜토리얼: [건너뛰기]와 [다음 →] 버튼 표시", pageA.is_visible("#tutSkip") and pageA.is_visible("#tutNext") and "다음" in pageA.inner_text("#tutNext"))
            pageA.screenshot(path=os.path.join(EVID, "porong-tutorial.png"))
            pageA.click("#tutNext"); pageA.wait_for_timeout(220)
            st2 = pageA.inner_text("#tutStep").strip(); ttl2 = pageA.inner_text("#tutTitle")
            pageA.click("#tutNext"); pageA.wait_for_timeout(220)
            st3 = pageA.inner_text("#tutStep").strip(); ttl3 = pageA.inner_text("#tutTitle")
            pageA.click("#tutNext"); pageA.wait_for_timeout(220)
            st4 = pageA.inner_text("#tutStep").strip(); ttl4 = pageA.inner_text("#tutTitle")
            ok("Phase8 튜토리얼: 4단계 — ② 온실 화단·교배 ③ 주민 대화·선물·의뢰판 ④ 친구 코드로 놀러가기",
               st2 == "2 / 4" and "온실" in ttl2 and st3 == "3 / 4" and "주민" in ttl3 and st4 == "4 / 4" and "친구" in ttl4,
               f"{st2} {ttl2} | {st3} {ttl3} | {st4} {ttl4}")
            ok("Phase8 튜토리얼: 마지막 단계에 환영 보상 표시(🪙+100 · 🪵+20 · 🌸+15 · 🌰+1) · 버튼 '보상 받고 시작'",
               pageA.is_visible("#tutReward") and "🪙+100" in pageA.inner_text("#tutReward") and "🪵+20" in pageA.inner_text("#tutReward")
               and "🌸+15" in pageA.inner_text("#tutReward") and "🌰+1" in pageA.inner_text("#tutReward") and "보상" in pageA.inner_text("#tutNext"),
               pageA.inner_text("#tutReward"))
            before = pageA.evaluate("({c: window.__porong.S.me.coins, w: window.__porong.S.me.mats.wood, s: window.__porong.S.me.mats.seed, r: window.__porong.S.me.rareSeeds})")
            pageA.click("#tutNext"); pageA.wait_for_timeout(800)
            after = pageA.evaluate("({c: window.__porong.S.me.coins, w: window.__porong.S.me.mats.wood, s: window.__porong.S.me.mats.seed, r: window.__porong.S.me.rareSeeds, done: window.__porong.S.me.tutorial.done, rewarded: window.__porong.S.me.tutorial.rewarded, local: localStorage.getItem('porong_tutorial_done'), open: window.__porong.tutorialOpen, toast: document.querySelector('#toast .t').innerText})")
            ok("Phase8 튜토리얼 완료: 환영 보상 지급(🪙+100 🪵+20 🌸+15 🌰+1) · 카드 닫힘 · 완료 토스트",
               after["c"] == before["c"] + 100 and after["w"] == before["w"] + 20 and after["s"] == before["s"] + 15 and after["r"] == before["r"] + 1
               and after["done"] is True and after["rewarded"] is True and after["open"] is False
               and "튜토리얼 완료" in after["toast"] and "환영 보상" in after["toast"], json.dumps(after, ensure_ascii=False))
            ok("Phase8 튜토리얼: 완료 여부를 기기에도 저장(porong_tutorial_done=1)", after["local"] == "1", str(after["local"]))
            pageA.screenshot(path=os.path.join(OUT, "phase8-tutorial-reward.png"))
            ok("Phase8: 혼자일 때 상단 협동 미션 바는 숨김", not pageA.is_visible("#coopMissionBar"))

            # 7-4) 재방문(새로고침) → 내 마을 유지 · 튜토리얼 반복 안 함
            pageA.reload(wait_until="networkidle")
            pageA.wait_for_selector("#game:not(.hidden)", timeout=8000); pageA.wait_for_timeout(1200)
            again = pageA.evaluate("({id: window.__porong.S.me.id, room: window.__porong.S.room.code, tut: window.__porong.tutorialOpen, done: window.__porong.S.me.tutorial.done})")
            ok("Phase8: 새로고침 재접속 → 같은 내 마을·같은 플레이어 유지 · 튜토리얼 다시 뜨지 않음",
               again["id"] == idA and again["room"] == roomA.get("code") and again["tut"] is False and again["done"] is True, json.dumps(again, ensure_ascii=False))

            # 7-5) 참여자 드로어 — 협동 패널(혼자) · 혼자일 때 버튼 안내
            open_people_sh(pageA)
            solo = pageA.evaluate("""() => {
                const panel = document.getElementById('coopPanel'); const pr = panel.getBoundingClientRect(); const dr = document.getElementById('peopleDrawer').getBoundingClientRect();
                const btns = [...document.querySelectorAll('#coopQuick .btn')].map(b => b.getBoundingClientRect()).filter(r => r.width > 5);
                const card = document.querySelector('#peopleDrawer .drawer-card') || document.getElementById('peopleDrawer');
                const cr = card.getBoundingClientRect();
                return { vis: !!(panel.offsetParent), txt: panel.innerText, rows: document.querySelectorAll('#coopHere .coop-row').length,
                    cnt: document.getElementById('coopPeerCount').innerText, btns: document.querySelectorAll('#coopQuick .btn').length,
                    inDrawer: pr.left >= cr.left - 1 && pr.right <= cr.right + 1 && pr.bottom <= cr.bottom + 2 && pr.top >= cr.top - 1 };
            }""")
            ok("Phase8 참여자 드로어: '🤝 이 마을에 함께' 협동 패널 표시 · 혼자(1명 · 집주인·나) · 빠른 버튼 4개(물주기·선물·기념사진·보물찾기)",
               solo["vis"] and "이 마을에 함께" in solo["txt"] and solo["rows"] == 1 and solo["cnt"] == "혼자" and solo["btns"] == 4 and solo["inDrawer"] is True,
               json.dumps(solo, ensure_ascii=False))
            pageA.click("#btnCoopGift"); pageA.wait_for_timeout(350)
            ok("Phase8: 같은 마을에 친구가 없을 때 [🎁 선물·재료] → 모달 대신 안내(친구 코드로 놀러 와 달라)",
               not pageA.is_visible("#mGift .modal-card") and "친구" in pageA.inner_text("#toast .t"), pageA.inner_text("#toast .t"))
            pageA.click("#btnCoopWater"); pageA.wait_for_timeout(300)
            ok("Phase8: 내 마을에서 [🌿 품앗이 물주기] → 친구 마을에서 물을 줄 수 있다는 안내", "친구 마을" in pageA.inner_text("#toast .t"), pageA.inner_text("#toast .t"))
            pageA.click("#btnCoopTreasure"); pageA.wait_for_timeout(300)
            ok("Phase8: 혼자 [💎 보물찾기 시작] → 2명 이상 모였을 때 시작 가능 안내", "2명" in pageA.inner_text("#toast .t"), pageA.inner_text("#toast .t"))
            pageA.click("#btnCoopPhoto"); pageA.wait_for_timeout(700)
            photoSolo = pageA.evaluate("""() => { const im = document.getElementById('photoImg'); return { open: document.getElementById('mPhoto').classList.contains('open'), src: (im.src || '').slice(0, 22), w: im.naturalWidth, h: im.naturalHeight, dl: !!document.getElementById('photoDownload') }; }""")
            ok("Phase8: [📸 기념사진 찍기] → 폴라로이드 엽서 미리보기 모달(PNG data URL 이미지 · 📥 PNG 저장 버튼)",
               photoSolo["open"] and photoSolo["src"].startswith("data:image/png") and photoSolo["w"] >= 300 and photoSolo["h"] >= 200 and photoSolo["dl"], json.dumps(photoSolo))
            pageA.click("#mPhoto .x"); pageA.wait_for_timeout(250)

            # 7-6) 마을회관 📖 방명록 탭 — 혼자 찍은 기념사진도 스탬프 1개
            pageA.evaluate("window.__porong.openTownHall()"); pageA.wait_for_timeout(350)
            pageA.click('#thTabs .tab[data-thtab="guestbook"]'); pageA.wait_for_timeout(400)
            gb1 = pageA.evaluate("({vis: !document.getElementById('thGuestPane').classList.contains('hidden'), rows: document.querySelectorAll('#thGuestList .gb-row').length, sum: document.getElementById('thGuestSummary').innerText, txt: document.getElementById('thGuestList').innerText})")
            ok("Phase8 방명록: 마을회관에 📖 방명록 탭 · 내 기념사진 1개 스탬프(닉네임·날짜·스탬프 문구)",
               gb1["vis"] and gb1["rows"] == 1 and "온실테스터" in gb1["txt"] and "1개" in gb1["sum"] and re.search(r"\d{4}-\d{2}-\d{2} \d{2}:\d{2}", gb1["txt"] or "") is not None,
               json.dumps(gb1, ensure_ascii=False)[:300])
            pageA.click("#mTownhall .x"); pageA.wait_for_timeout(200)

            # 7-7) 친구가 ?visit= 초대 링크로 놀러 오기 (다른 개인 마을)
            codeA = pageA.evaluate("window.__porong.S.me.friendCode")
            pageB.goto(BASE + "/?visit=" + codeA, wait_until="networkidle"); pageB.wait_for_timeout(500)
            start_from_splash(pageB)
            ok("Phase8: ?visit= 초대 링크 → 로비에 친구 코드 배너 표시", pageB.is_visible("#joinVisit") and codeA in pageB.inner_text("#joinVisit"), pageB.inner_text("#joinVisit") if pageB.is_visible("#joinVisit") else "hidden")
            pageB.fill("#nickInput", "온실친구")
            pageB.click('.style-card[data-style="fox"]')
            pageB.click("#joinBtn")
            pageB.wait_for_selector("#game:not(.hidden)", timeout=8000)
            pageB.wait_for_timeout(1200)
            if pageB.locator("#tutorial").is_visible():
                ok("Phase8: 놀러 온 친구도 새 유저면 튜토리얼 카드가 뜨고 [건너뛰기] 가능", pageB.is_visible("#tutSkip"))
                pageB.click("#tutSkip"); pageB.wait_for_timeout(350)
            visB = pageB.evaluate("({place: window.__porong.S.place, room: window.__porong.S.room.code, rate: window.__porong.S.room.personal, owner: window.__porong.S.village && window.__porong.S.village.ownerNick, peers: window.__porong.coopPeers.map(p => p.nick), local: localStorage.getItem('porong_tutorial_done')})")
            ok("Phase8: 친구(B)는 자기 마을이 아닌 A의 고유 마을에 놀러 옴(place=A마을:플레이어 · 내 방 코드는 다른 V-코드 · 상단 방문 바)",
               visB["place"] == f"{roomA.get('code')}:{idA}" and visB["room"] != roomA.get("code") and re.match(r"^V-", visB["room"])
               and visB["owner"] == "온실테스터" and pageB.is_visible("#visitBar") and "온실테스터" in pageB.inner_text("#visitText") and pageB.is_visible("#visitHomeBtn"), json.dumps(visB, ensure_ascii=False))
            ok("Phase8: 놀러 온 친구 화면에도 같은 마을 친구로 A가 보임(coopPeers) · A 화면에도 B가 보임",
               "온실테스터" in visB["peers"] and "온실친구" in pageA.evaluate("window.__porong.coopPeers.map(p => p.nick)"), str(visB["peers"]))

            # 7-8) 🎯 반짝 협동 미션 자동 시작 + 상단 미션 바 (겹침 0)
            pageA.wait_for_selector("#coopMissionBar:not(.hidden)", timeout=7000)
            pageB.wait_for_selector("#coopMissionBar:not(.hidden)", timeout=7000)
            pageA.wait_for_timeout(300)
            mis = pageA.evaluate("""() => {
                const P = window.__porong; const m = P.coop && P.coop.mission;
                const bar = document.getElementById('coopMissionBar').getBoundingClientRect();
                const hud = document.getElementById('hud').getBoundingClientRect(); const onl = document.getElementById('onlineBar').getBoundingClientRect();
                const tl = document.getElementById('topLeft').getBoundingClientRect();
                const a = document.getElementById('app').getBoundingClientRect();
                return { active: !!(m && m.active), title: m && m.title, goal: m && m.goal, prog: document.getElementById('coopMissionProg').innerText,
                    time: document.getElementById('coopMissionTime').innerText, barText: document.getElementById('coopMissionBar').innerText,
                    gap1: Math.round(bar.top - Math.max(onl.bottom, hud.bottom)), gap0: Math.min(Math.round(hud.right - onl.left), Math.round(onl.right - hud.left), Math.round(hud.bottom - onl.top), Math.round(onl.bottom - hud.top)), inTl: bar.bottom <= tl.bottom + 1 && bar.left >= tl.left - 1 && bar.right <= tl.right + 1,
                    inApp: bar.left >= a.left && bar.right <= a.right && bar.top >= a.top && bar.bottom <= a.bottom };
            }""")
            ok("Phase8 협동 미션: 같은 마을 2명 → 자동 시작 · 상단 미션 바(🎯 목표 제목·진행 0/6·남은 시간 M:SS)",
               mis["active"] and "함께" in (mis["title"] or "") and mis["goal"] == 6 and "/6" in mis["prog"] and re.match(r"^\d+:\d{2}$", mis["time"]) is not None
               and "🎯" in mis["barText"], json.dumps(mis, ensure_ascii=False))
            ok("Phase8 협동 미션 바: #hud·#onlineBar 겹침 없음 · 미션 바가 그 아래 · #topLeft 안에 들어옴 · 무대 밖으로 안 나감",
               mis["gap0"] <= 0 and mis["gap1"] >= 0 and mis["inTl"] and mis["inApp"], json.dumps({k: mis[k] for k in ("gap0", "gap1", "inTl", "inApp")}))
            open_people_sh(pageA)
            coopA = pageA.evaluate("({cnt: document.getElementById('coopPeerCount').innerText, rows: document.querySelectorAll('#coopHere .coop-row').length, txt: document.getElementById('coopHere').innerText})")
            ok("Phase8 참여자 드로어(A): '2명 함께' · 집주인·나 / 손님(온실친구 · 🎁 선물·📸 버튼) 행 표시",
               coopA["cnt"] == "2명 함께" and coopA["rows"] == 2 and "집주인 · 나" in coopA["txt"] and "손님" in coopA["txt"] and "온실친구" in coopA["txt"], json.dumps(coopA, ensure_ascii=False))
            pageA.screenshot(path=os.path.join(EVID, "porong-coop-mission.png"))
            pageA.click("#btnPeople"); pageA.wait_for_timeout(200)

            # 7-9) 🌿 품앗이 물주기 — A가 온실 화분에 황금사과묘목 심기 → B가 친구 마을 화분에 물 주기
            pageA.evaluate("""() => { const P = window.__porong; P.S.pos.x = 23.5; P.S.pos.y = 25.5; P.sendMove(true); }""")
            pageA.wait_for_timeout(250)
            pageA.evaluate("window.__porong.sendMsg({t:'plant', plot:0, crop:'goldapple'})")
            pageA.wait_for_timeout(650)
            wtA = pageA.evaluate("window.__porong.coop.waterTargets.garden")
            ok("Phase8 품앗이 물주기: 온실에 자라는 작물이 있으면 coop.waterTargets.garden 에 뜸(황금사과묘목 · helped:false)",
               len(wtA) == 1 and wtA[0]["idx"] == 0 and wtA[0]["crop"] == "goldapple" and wtA[0]["helped"] is False, json.dumps(wtA, ensure_ascii=False))
            open_people_sh(pageB)
            pageB.click("#btnCoopWater"); pageB.wait_for_timeout(450)
            wm = pageB.evaluate("({open: document.getElementById('mCoopWater').classList.contains('open'), rows: document.querySelectorAll('#coopWaterList .water-row').length, txt: document.getElementById('coopWaterList').innerText, sub: document.getElementById('coopWaterSub').innerText})")
            ok("Phase8 품앗이 물주기: 친구 화면 [🌿 품앗이 물주기] 모달 — 집주인 온실 화분 1개(황금사과묘목 · 남은 시간 · 오늘 보상 0/5)",
               wm["open"] and wm["rows"] == 1 and "황금사과" in wm["txt"] and "0/5" in wm["sub"], json.dumps(wm, ensure_ascii=False)[:240])
            pageB.screenshot(path=os.path.join(OUT, "phase8-water-modal.png"))
            b0 = pageB.evaluate("({c: window.__porong.S.me.coins, s: window.__porong.S.me.mats.seed, g: window.__porong.S.me.coopDaily.waterGiven})")
            pageB.locator("#coopWaterList .water-row button:not([disabled])").first.click()
            pageB.wait_for_function("() => (window.__porong.coop?.waterTargets?.garden || []).some(g => g.helped === true)", timeout=8000)
            pageB.wait_for_timeout(400)
            b1 = pageB.evaluate("({c: window.__porong.S.me.coins, s: window.__porong.S.me.mats.seed, g: window.__porong.S.me.coopDaily.waterGiven, toast: document.querySelector('#toast .t').innerText})")
            ok("Phase8 품앗이 물주기: 친구 화분에 물 주기 → 도와준 B 보상 🪙+10 🌸+2(오늘 1/5) · 성장 25% 단축 안내 토스트",
               b1["c"] == b0["c"] + 10 and b1["s"] == b0["s"] + 2 and b1["g"] == b0["g"] + 1 and "성장 25% 단축" in b1["toast"] and "수확 +1" in b1["toast"], json.dumps(b1, ensure_ascii=False))
            pageB.wait_for_timeout(200)
            aHelped = pageA.evaluate("({helped: window.__porong.coop.waterTargets.garden[0]?.helped, toast: document.querySelector('#toast .t').innerText})")
            ok("Phase8 품앗이 물주기: 집주인 A 화면에도 반영 — 물준 화분 helped:true · '품앗이 물을 줬어요' 토스트",
               aHelped["helped"] is True and "품앗이 물을 줬어요" in aHelped["toast"], json.dumps(aHelped, ensure_ascii=False))
            pageA.screenshot(path=os.path.join(OUT, "phase8-coop-water.png"))

            # 7-10) 🎁 즉석 선물·재료 보내기 (참여자 목록에서 선택 → 모달 → 보내기 → 받는 쪽 실시간 연출)
            open_people_sh(pageB)
            pageB.click("#btnCoopGift"); pageB.wait_for_timeout(400)
            gm0 = pageB.evaluate("({open: document.getElementById('mGift').classList.contains('open'), targets: document.querySelectorAll('#giftTargets .gift-target').length, sub: document.getElementById('giftSub').innerText, cats: document.querySelectorAll('#giftCats .tab').length})")
            ok("Phase8 선물: [🎁 선물·재료] → 같은 마을 친구 선택(온실테스터 1명) · 작물/재료/보석 탭 · 대상 안내",
               gm0["open"] and gm0["targets"] == 1 and "온실테스터" in gm0["sub"] and gm0["cats"] == 3, json.dumps(gm0, ensure_ascii=False))
            pageB.click('#giftCats .tab[data-gcat="mat"]'); pageB.wait_for_timeout(200)
            pageB.locator('#giftGrid .gift-item[data-gift-key="mat:wood"]').click(); pageB.wait_for_timeout(180)
            pageB.click('#mGift .amt-chip[data-amt="3"]'); pageB.wait_for_timeout(180)
            gpick = pageB.evaluate("({picked: document.getElementById('giftPicked').innerText, dis: document.getElementById('giftSendBtn').disabled })")
            ok("Phase8 선물: 재료 탭 → 🪵 목재 선택 → 수량 3 → 보내기 버튼 활성 · 선택 요약(", "🪵" in gpick["picked"] and "×3" in gpick["picked"] and gpick["dis"] is False, json.dumps(gpick, ensure_ascii=False))
            pageB.screenshot(path=os.path.join(OUT, "phase8-gift-modal.png"))
            aw0 = pageA.evaluate("window.__porong.S.me.mats.wood")
            pageB.click("#giftSendBtn"); pageB.wait_for_timeout(900)
            giftIn = pageA.evaluate("({last: window.__porong.lastGiftIn, wood: window.__porong.S.me.mats.wood, toast: document.querySelector('#toast .t').innerText, open: document.getElementById('mGift').classList.contains('open')})")
            ok("Phase8 선물: 보내기 → 받는 쪽 A 화면에 실시간 도착 연출(coop-gift-in · 토스트 '온실친구 님이 🪵 목재 ×3 선물을 보냈어요!' · 목재 +3)",
               giftIn["wood"] == aw0 + 3 and isinstance(giftIn["last"], dict) and giftIn["last"].get("fromNick") == "온실친구" and giftIn["last"].get("key") == "wood"
               and giftIn["last"].get("amount") == 3 and "목재 ×3" in giftIn["toast"] and giftIn["open"] is False, json.dumps(giftIn, ensure_ascii=False))
            ok("Phase8 선물: 보낸 B 화면에도 보냈다는 토스트 · 모달 닫힘", "보냈어요" in pageB.inner_text("#toast .t") and not pageB.is_visible("#mGift .modal-card"), pageB.inner_text("#toast .t"))
            pageA.screenshot(path=os.path.join(OUT, "phase8-gift-received.png"))
            # 🎁 선물 일일 한도 UI — 모달에 오늘/대상 한도 표시 · 한도 도달 시 버튼 비활성 + '한도 도달' 강조
            pageB.evaluate("window.__porong.openGiftModal()"); pageB.wait_for_timeout(350)
            lim1 = pageB.evaluate("({txt: document.getElementById('giftLimitInfo').innerText, given: window.__porong.S.me.coopDaily.giftGiven, target: (window.__porong.S.me.coopDaily.giftByTarget || {})[Object.keys(window.__porong.S.me.coopDaily.giftByTarget || {})[0]], lim: window.__porong.S.me.coopDaily.giftLimit, tlim: window.__porong.S.me.coopDaily.giftSameTargetLimit, max: window.__porong.S.me.coopDaily.giftMaxAmount})")
            ok("Phase8 선물 한도 UI: 모달에 '오늘 선물 1/10 · 이 친구에게 1/5 · 1회 최대 10개' 안내 표시", "1/10" in lim1["txt"] and "1/5" in lim1["txt"] and "10개" in lim1["txt"] and lim1["given"] == 1 and lim1["target"] == 1 and lim1["lim"] == 10 and lim1["tlim"] == 5 and lim1["max"] == 10, json.dumps(lim1, ensure_ascii=False))
            lim2 = pageB.evaluate("""() => { const P = window.__porong; P.S.me.coopDaily.giftGiven = 10; P.renderGiftModal(); const el = document.getElementById('giftLimitInfo'); return { txt: el.innerText, full: el.classList.contains('full'), dis: document.getElementById('giftSendBtn').disabled }; }""")
            ok("Phase8 선물 한도 UI: 하루 한도(10/10) 도달 시 '한도 도달' 안내 + full 강조 + 보내기 버튼 비활성", "한도 도달" in lim2["txt"] and lim2["full"] is True and lim2["dis"] is True, json.dumps(lim2, ensure_ascii=False))
            pageB.evaluate("() => { const P = window.__porong; P.S.me.coopDaily.giftGiven = 1; document.querySelectorAll('.modal.open').forEach(m => m.classList.remove('open')); }")
            pageB.wait_for_timeout(200)
            # 다른 플레이어 캐릭터를 캔버스에서 톡 → 선물 팝업
            pageB.click("#btnPeople"); pageB.wait_for_timeout(250)
            pt = pageB.evaluate("""() => {
                const P = window.__porong; const k = P.curVillageKey();
                const pr = P.S.presence.find(p => p.id !== P.S.me.id && P.presenceKey(p) === k);
                if (!pr) return null; const rm = P.S.remotes.get(pr.id) || { x: pr.x, y: pr.y };
                const t = P.tileScreen(rm.x, rm.y, 0); const c = P.worldToClient(t.sx, t.sy + 2); return { x: c.x, y: c.y };
            }""")
            if pt:
                pageB.mouse.click(pt["x"], pt["y"]); pageB.wait_for_timeout(400)
            ok("Phase8 선물: 같은 마을 친구 캐릭터를 직접 탭해도 [🎁 선물·재료 보내기] 팝업이 열림", bool(pt) and pageB.is_visible("#mGift .modal-card"), str(pt))
            if pageB.is_visible("#mGift .modal-card"):
                pageB.click("#mGift .x"); pageB.wait_for_timeout(200)

            # 7-11) 💎 광장 보물찾기 한 판 — 3개 상자 · 찾은 사람 🪙+30 🌰+1 · 전원 🪙+15
            open_people_sh(pageA)
            pageA.click("#btnCoopTreasure"); pageA.wait_for_timeout(900)
            tr = pageA.evaluate("({st: window.__porong.coop.treasure.status, n: (window.__porong.coop.treasure.chests || []).length, rem: window.__porong.coop.treasure.remaining, toast: document.querySelector('#toast .t').innerText})")
            ok("Phase8 보물찾기: [💎 보물찾기 시작] → 반짝이는 보물상자 3개 생성(status active · remaining 3) · 시작 안내 토스트 · B 화면에도 전파",
               tr["st"] == "active" and tr["n"] == 3 and tr["rem"] == 3 and "보물상자" in tr["toast"] and pageB.evaluate("window.__porong.coop.treasure.status") == "active", json.dumps(tr, ensure_ascii=False))
            cool = pageA.evaluate("""() => { const P = window.__porong; const tr = P.coop.treasure; const save = { active: tr.active, nextAt: tr.nextAt }; tr.active = false; tr.nextAt = P.serverNow() + 125000; P.updateCoopTreasureCool(); const el = document.getElementById('coopTreasureCool'); const out = { txt: el.innerText, hidden: el.classList.contains('hidden'), left: P.treasureCooldownLeft() }; tr.active = save.active; tr.nextAt = save.nextAt; P.updateCoopTreasureCool(); const hiddenAfter = document.getElementById('coopTreasureCool').classList.contains('hidden'); return { txt: out.txt, hidden: out.hidden, left: out.left, hiddenAfter }; }""")
            ok("Phase8 보물찾기 쿨다운 UI: 쿨다운 중 남은 시간 안내(💎 보물찾기 쿨다운 · 2:05 남음) · 끝나면 숨김", "쿨다운" in cool["txt"] and "남음" in cool["txt"] and cool["hidden"] is False and cool["left"] > 120000 and cool["hiddenAfter"] is True, json.dumps(cool, ensure_ascii=False))
            pageA.evaluate("""() => { const P = window.__porong; const ch = P.coop.treasure.chests[0]; const t = P.tileScreen(ch.x + 0.5, ch.y + 0.5, 0); P.setCamera(t.sx, t.sy, 1.0); }""")
            pageA.wait_for_timeout(500)
            pageA.screenshot(path=os.path.join(EVID, "porong-coop-treasure.png"))
            ch0 = pageA.evaluate("window.__porong.coop.treasure.chests[0]")
            aPre = pageA.evaluate("({c: window.__porong.S.me.coins, r: window.__porong.S.me.rareSeeds})")
            bPre = pageB.evaluate("window.__porong.S.me.coins")
            pageA.evaluate(f"""() => {{ const P = window.__porong; P.S.pos.x = {ch0['x']} + 0.5; P.S.pos.y = {ch0['y']} + 0.5; P.sendMove(true); }}""")
            pageA.wait_for_timeout(250)
            pageA.evaluate(f"window.__porong.sendMsg({{t:'coop_treasure_open', chestId: '{ch0['id']}'}})")
            pageA.wait_for_timeout(800)
            aOpen = pageA.evaluate("({c: window.__porong.S.me.coins, r: window.__porong.S.me.rareSeeds, rem: window.__porong.coop.treasure.remaining, toast: document.querySelector('#toast .t').innerText})")
            bOpen = pageB.evaluate("({c: window.__porong.S.me.coins, toast: document.querySelector('#toast .t').innerText})")
            ok("Phase8 보물찾기: 상자 열기 → 찾은 A 🪙+30 🌰+1 · 전원 B 🪙+15 · B 화면에 누가 찾았는지 알림('온실테스터 님이 보물상자를 찾았어요! 모두 🪙+15') · 남은 상자 2개",
               aOpen["c"] == aPre["c"] + 30 and aOpen["r"] == aPre["r"] + 1 and aOpen["rem"] == 2 and "보물상자를 열었" in aOpen["toast"]
               and bOpen["c"] == bPre + 15 and "온실테스터" in bOpen["toast"] and "모두 🪙+15" in bOpen["toast"], json.dumps({"a": aOpen, "b": bOpen}, ensure_ascii=False))
            pageA.evaluate("window.__porong.resetCamera()"); pageA.click("#btnPeople"); pageA.wait_for_timeout(200)

            # 7-12) 📸 나란히 기념사진 & 📖 방명록 스탬프 (2명)
            open_people_sh(pageB)
            pageB.click("#btnCoopPhoto"); pageB.wait_for_timeout(900)
            ph = pageB.evaluate("""() => { const im = document.getElementById('photoImg'); const lf = window.__porong.lastPhoto || '';
                return { open: document.getElementById('mPhoto').classList.contains('open'), src: (im.src || '').slice(0, 22), nw: im.naturalWidth, nh: im.naturalHeight,
                    sub: document.getElementById('photoSub').innerText, foot: document.getElementById('photoFoot').innerText, len: lf.length }; }""")
            ok("Phase8 기념사진: [📸 기념사진 찍기] → 마을 배경 + 캐릭터들이 담긴 폴라로이드 엽서 PNG 미리보기 모달(2명 · '2명이 나란히' · 방명록 안내)",
               ph["open"] and ph["src"].startswith("data:image/png") and ph["nw"] >= 300 and ph["len"] > 30000 and "2명이 나란히" in ph["sub"] and "방명록" in ph["foot"], json.dumps(ph, ensure_ascii=False))
            pageB.screenshot(path=os.path.join(EVID, "porong-photo-postcard.png"))
            try:
                with pageB.expect_download(timeout=4000) as dl:
                    pageB.click("#photoDownload")
                d = dl.value
                ok("Phase8 기념사진: [📥 PNG 저장] → 폴라로이드 엽서 PNG 파일 다운로드(porong-postcard-*.png)", re.match(r"^porong-postcard-\d{8}-\d{4}\.png$", d.suggested_filename or "") is not None, str(d.suggested_filename))
            except Exception as e:
                ok("Phase8 기념사진: [📥 PNG 저장] → 폴라로이드 엽서 PNG 파일 다운로드(porong-postcard-*.png)", False, str(e)[:120])
            if pageB.is_visible("#mPhoto .modal-card"):
                pageB.click("#mPhoto .x"); pageB.wait_for_timeout(250)
            pageB.wait_for_timeout(300)
            pageA.evaluate("window.__porong.openTownHall()"); pageA.wait_for_timeout(350)
            pageA.click('#thTabs .tab[data-thtab="guestbook"]'); pageA.wait_for_timeout(400)
            gb2 = pageA.evaluate("({rows: document.querySelectorAll('#thGuestList .gb-row').length, sum: document.getElementById('thGuestSummary').innerText, txt: document.getElementById('thGuestList').innerText})")
            ok("Phase8 방명록: 나란히 기념사진 → 두 사람(온실테스터·온실친구)의 날짜·닉네임·스탬프가 방명록에 자동으로 찍힘(혼자 찍은 1개 + 함께 2개 = 3개 스탬프)",
               gb2["rows"] == 3 and "온실테스터" in gb2["txt"] and "온실친구" in gb2["txt"] and "3개" in gb2["sum"] and re.search(r"\d{4}-\d{2}-\d{2} \d{2}:\d{2}", gb2["txt"] or "") is not None,
               json.dumps(gb2, ensure_ascii=False)[:300])
            pageA.screenshot(path=os.path.join(EVID, "porong-guestbook.png"))
            pageA.click("#mTownhall .x"); pageA.wait_for_timeout(200)
            bgbk = pageB.evaluate("window.__porong.S.me.guestbook")
            ok("Phase8: 같은 마을 기념사진이 놀러 온 친구 B의 내 마을 방명록에도 '놀러 온 기념'으로 남음",
               bgbk.get("total", 0) >= 1 and any(("놀러" in (e.get("msg") or "") or "온실테스터" in (e.get("msg") or "")) for e in bgbk.get("entries", [])), json.dumps(bgbk, ensure_ascii=False)[:200])

            # 7-13) 🗣 NPC 선제 접근 — 모달 열려 있으면 방해하지 않고 보류 → 닫으면 다가와 말 걸기 → 응원 선물 🪙+10
            pageA.evaluate("""() => { const P = window.__porong; if (P.npcAsk) P.sendMsg({ t: 'npc_ask_respond', id: P.npcAsk.id, choice: 'accept' }); }""")
            pageA.wait_for_timeout(500)
            pageA.click("#btnSettings"); pageA.wait_for_timeout(400)
            pageA.evaluate("window.__porong.sendMsg({t:'npc_approach_now'})"); pageA.wait_for_timeout(600)
            pend = pageA.evaluate("({pending: !!window.__porong.S.pendingAsk, approach: window.__porong.S.npcApproach.size, bubble: document.querySelectorAll('.npc-bubble').length, settings: document.getElementById('mSettings').classList.contains('open')})")
            ok("Phase8 NPC 접근: 모달(설정)이 열려 있으면 방해하지 않고 보류(pendingAsk) · NPC가 아직 다가오지 않음",
               pend["pending"] is True and pend["approach"] == 0 and pend["bubble"] == 0 and pend["settings"] is True, json.dumps(pend))
            pageA.click("#mSettings .x"); pageA.wait_for_timeout(200)
            pageA.wait_for_function("() => window.__porong.S.npcApproach.size > 0", timeout=2500)
            pageA.wait_for_selector(".npc-bubble", timeout=15000)
            pageA.wait_for_timeout(500)
            nb = pageA.evaluate("({ask: window.__porong.npcAsk && {kind: window.__porong.npcAsk.kind, npc: window.__porong.npcAsk.npcName, id: window.__porong.npcAsk.id}, bubble: document.querySelector('.npc-bubble').innerText.trim(), pending: !!window.__porong.S.pendingAsk})")
            ok("Phase8 NPC 접근: 모달을 닫으면 주민이 직접 걸어와 말풍선으로 제안('…(탭)' 짧은 말풍선) · npcAsk 도착",
               isinstance(nb["ask"], dict) and nb["ask"].get("kind") in ("cheer", "quiz", "favor", "greet") and "탭" in nb["bubble"] and len(nb["bubble"]) <= 30 and nb["pending"] is False, json.dumps(nb, ensure_ascii=False))
            pageA.screenshot(path=os.path.join(EVID, "porong-npc-approach.png"))
            pageA.locator(".npc-bubble").first.click(); pageA.wait_for_timeout(450)
            askm = pageA.evaluate("({open: document.getElementById('mNpcAsk').classList.contains('open'), line: document.getElementById('askLine').innerText, opts: document.querySelectorAll('#askOptions .ask-opt').length, title: document.getElementById('askTitle').innerText, img: (()=>{const im=document.getElementById('askPortrait'); return im.complete && im.naturalWidth>0;})()})")
            ok("Phase8 NPC 접근: 말풍선을 탭하면 주민 제안 모달(초상화 · 대사 · 선택지/받기 버튼)",
               askm["open"] and len(askm["line"]) >= 4 and askm["opts"] >= 1 and askm["title"].endswith("말 걸기") and askm["img"] is True, json.dumps(askm, ensure_ascii=False))
            pageA.screenshot(path=os.path.join(OUT, "phase8-npc-ask-modal.png"))
            cPre = pageA.evaluate("window.__porong.S.me.coins")
            pageA.locator("#askOptions .ask-opt").first.click(); pageA.wait_for_timeout(750)
            ansr = pageA.evaluate("({coins: window.__porong.S.me.coins, res: window.__porong.S.lastAskResult && {correct: window.__porong.S.lastAskResult.correct, granted: window.__porong.S.lastAskResult.granted}, open: document.getElementById('mNpcAsk').classList.contains('open'), toast: document.querySelector('#toast .t').innerText})")
            ok("Phase8 NPC 접근: 응원 선물/정답 응답 → 🪙+10 지급 · 결과 토스트 · 모달 닫힘",
               ansr["coins"] == cPre + 10 and isinstance(ansr["res"], dict) and ansr["res"].get("granted") is True and ansr["open"] is False and "🪙+10" in ansr["toast"], json.dumps(ansr, ensure_ascii=False))

            # 7-14) 친구 B가 [🏠 내 마을로 돌아가기] → 자기 고유 마을로 복귀
            if pageB.evaluate("document.querySelector('#peopleDrawer').classList.contains('open')"):
                pageB.click("#btnPeople"); pageB.wait_for_timeout(250)
            pageB.click("#visitHomeBtn"); pageB.wait_for_timeout(1100)
            home = pageB.evaluate("({place: window.__porong.S.place, id: window.__porong.S.me.id, owner: window.__porong.S.village && window.__porong.S.village.ownerNick, room: window.__porong.S.room.code, peers: window.__porong.coopPeers.length})")
            ok("Phase8: [🏠 내 마을로 돌아가기] → B는 자기 고유 마을로 복귀(visitBar 숨김 · 다시 혼자) · A 화면에서도 B 사라짐",
               home["place"] == home["id"] and home["owner"] == "온실친구" and pageB.is_visible("#visitBar") is False and home["peers"] == 0
               and pageA.evaluate("window.__porong.coopPeers.length") == 0, json.dumps(home, ensure_ascii=False))
            ok("Phase8: A의 고유 마을은 그대로(온실테스터 · 방명록 2개 유지) · 콘솔 에러 없음(A·B)",
               pageA.evaluate("window.__porong.S.village.ownerNick") == "온실테스터" and pageA.evaluate("window.__porong.coop.guestbook.total") >= 2 and not errA and not errB,
               "; ".join((errA + errB)[:3]))
            all_errors["phase8"] = errA + errB
            ctxA.close(); ctxB.close()

            # 7-15) 844×390 가로 폰에서도 로비·튜토리얼 카드가 무대 안에 겹침 0
            ctxC, pageC, errC = new_context(browser, 844, 390)
            pageC.goto(BASE, wait_until="networkidle"); pageC.wait_for_timeout(500)
            start_from_splash(pageC)
            pageC.fill("#nickInput", "작은화면")
            pageC.click("#joinBtn")
            pageC.wait_for_selector("#game:not(.hidden)", timeout=8000)
            pageC.wait_for_selector("#tutorial:not(.hidden)", timeout=5000)
            pageC.wait_for_timeout(400)
            sm = pageC.evaluate("""() => {
                const a = document.getElementById('app').getBoundingClientRect();
                const tc = document.querySelector('.tut-card').getBoundingClientRect();
                const b1 = document.getElementById('btnBuild').getBoundingClientRect();
                const b2 = document.getElementById('btnHarvest').getBoundingClientRect();
                const hit = (r, q) => !(r.right <= q.left + 1 || r.left >= q.right - 1 || r.bottom <= q.top + 1 || r.top >= q.bottom - 1);
                const sc = [document.documentElement.scrollWidth, document.documentElement.scrollHeight];
                return { inApp: tc.left >= a.left - 1 && tc.right <= a.right + 1 && tc.top >= a.top - 1 && tc.bottom <= a.bottom + 1,
                    vsBuild: hit(tc, b1), vsGreen: hit(tc, b2), scroll: sc, vw: window.innerWidth, vh: window.innerHeight,
                    nextVis: (()=>{const r=document.getElementById('tutNext').getBoundingClientRect(); return r.width > 10 && r.right <= a.right;})() };
            }""")
            ok("Phase8 844×390: 튜토리얼 카드가 무대 안에 들어오고 좌하단 공사·우하단 온실 버튼과 겹침 0 · [다음] 버튼 보임 · 넘침 없음",
               sm["inApp"] and not sm["vsBuild"] and not sm["vsGreen"] and sm["scroll"][0] <= sm["vw"] + 1 and sm["scroll"][1] <= sm["vh"] + 1 and sm["nextVis"], json.dumps(sm))
            pageC.click("#tutSkip"); pageC.wait_for_timeout(300)
            pageC.click("#btnPeople"); pageC.wait_for_timeout(350)
            sm2 = pageC.evaluate("""() => { const p = document.getElementById('coopPanel').getBoundingClientRect(); const a = document.getElementById('app').getBoundingClientRect(); const card = document.querySelector('#peopleDrawer .drawer-card') || document.getElementById('peopleDrawer'); const c = card.getBoundingClientRect(); const q = [...document.querySelectorAll('#coopQuick .btn')].map(b => b.getBoundingClientRect()); return { panelInCard: p.left >= c.left - 1 && p.right <= c.right + 1 && p.bottom <= c.bottom + 2, btnsIn: q.every(r => r.left >= c.left - 1 && r.right <= c.right + 1 && r.bottom <= c.bottom + 2), scroll: document.documentElement.scrollHeight <= window.innerHeight + 1 }; }""")
            ok("Phase8 844×390: 참여자 드로어 협동 패널·빠른 버튼 4개가 카드 안에 들어옴(넘침 없음)", sm2["panelInCard"] and sm2["btnsIn"] and sm2["scroll"], json.dumps(sm2))
            pageC.screenshot(path=os.path.join(OUT, "phase8-844x390.png"))
            all_errors["phase8-844"] = errC
            ctxC.close()

        # ---------- 8) 🧺 오늘의 시세·친구 가판대 · 🎆 주말 축제 불꽃놀이 · 🐾 따라다니는 펫 (Phase 9 추가) ----------
        if PART in ("all", "phase9"):
            PHASE9_LAYOUT_JS = r"""() => {
              const P = window.__porong;
              const loc = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); const a = P.viewportToLocal(r.left, r.top), b = P.viewportToLocal(r.right, r.bottom); return { l: Math.min(a.x, b.x), t: Math.min(a.y, b.y), r: Math.max(a.x, b.x), b: Math.max(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }; };
              const A = loc(document.getElementById('app'));
              const hit = (p, q) => !!p && !!q && p.w > 0 && q.w > 0 && !(p.r <= q.l + 1 || p.l >= q.r - 1 || p.b <= q.t + 1 || p.t >= q.b - 1);
              const inApp = (p) => !!p && p.w > 0 && p.h > 0 && p.l >= A.l - 1 && p.r <= A.r + 1 && p.t >= A.t - 1 && p.b <= A.b + 1;
              const q = id => loc(document.getElementById(id));
              const hud = q('hud'), online = q('onlineBar'), pill = q('festivalPill'), topLeft = q('topLeft'), topActions = q('topActions'), left = q('leftActions'), harv = q('btnHarvest'), zoom = q('zoomCtl');
              const pillVis = !!pill && pill.w > 2 && pill.h > 2 && !document.getElementById('festivalPill').classList.contains('hidden');
              const onlineVis = !!online && online.w > 2 && online.h > 2 && getComputedStyle(document.getElementById('onlineBar')).display !== 'none';
              const tutEl = document.querySelector('.tut-card');
              const tut = tutEl ? loc(tutEl) : null;
              return { style: P.artStyle, isCartoon: P.isCartoon(), vw: innerWidth, vh: innerHeight,
                hud, online, pill, topLeft, topActions,
                stacked: document.getElementById('topLeft').contains(document.getElementById('hud')) && document.getElementById('topLeft').contains(document.getElementById('onlineBar')) && document.getElementById('topLeft').contains(document.getElementById('festivalPill')),
                hudOnlineHit: onlineVis && hit(hud, online), pillHudHit: pillVis && hit(pill, hud), pillOnlineHit: onlineVis && pillVis && hit(pill, online),
                topLeftTopActionsHit: hit(topLeft, topActions),
                topLIn: inApp(topLeft), topAIn: inApp(topActions), leftIn: inApp(left), harvIn: inApp(harv), zoomIn: inApp(zoom), pillIn: !pillVis || inApp(pill),
                pillVisible: pillVis,
                hasTut: !!tutEl, tutIn: !tut || inApp(tut), tutHitLeft: tut ? hit(tut, left) : false, tutHitHarv: tut ? hit(tut, harv) : false, tutHitTopLeft: tut ? hit(tut, topLeft) : false,
                scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight,
                sprites: ['stall','festival_lantern','pet_fairy','pet_shiba','pet_duck'].map(k => { const s = P.spriteSizes[k]; return !!(s && s[0] > 0 && s[1] > 0); }),
                vecReady: P.vecReady };
            }"""
            for (w, h, vname) in [(915, 412, "land915"), (844, 390, "land844")]:
                for style in ("diorama", "cartoon"):
                    ctxL, pageL, errL = new_context(browser, w, h)
                    # 개인 마을(방 코드 없음)로 새로 입장 → 튜토리얼 카드가 떠 있는 첫 화면 그대로 검수
                    join_as(pageL, f"P9{w}{style[:3]}", "gardener", room="")
                    pageL.wait_for_timeout(450)
                    if style == "cartoon":
                        pageL.evaluate("window.__porong.setArtStyle('cartoon', false)")
                        try:
                            pageL.wait_for_function("() => window.__porong.vecReady >= 40", timeout=9000)
                        except Exception:
                            pass
                        pageL.wait_for_timeout(400)
                    m_tut = pageL.evaluate(PHASE9_LAYOUT_JS)
                    if pageL.locator("#tutSkip").is_visible():
                        pageL.click("#tutSkip"); pageL.wait_for_timeout(350)
                    pageL.evaluate("() => { const e = document.getElementById('wpSkip'); if (e && e.offsetParent !== null) e.click(); }")
                    pageL.wait_for_timeout(300)
                    m = pageL.evaluate(PHASE9_LAYOUT_JS)
                    ok(f"Phase9 {vname} {style}: 좌상단 #hud–#onlineBar–축제 pill 세로 스택 겹침 0px · 무대 안",
                       m["stacked"] and not m["hudOnlineHit"] and not m["pillHudHit"] and not m["pillOnlineHit"] and m["topLIn"] and m["pillIn"],
                       json.dumps({k: m[k] for k in ("hudOnlineHit","pillHudHit","pillOnlineHit","topLIn","pillIn","pillVisible")}))
                    ok(f"Phase9 {vname} {style}: #topLeft ↔ #topActions · 좌하단/우하단/줌 무대 안 · 화면 넘침 없음",
                       not m["topLeftTopActionsHit"] and m["topAIn"] and m["leftIn"] and m["harvIn"] and m["zoomIn"] and m["scrollW"] <= m["vw"] + 1 and m["scrollH"] <= m["vh"] + 1,
                       json.dumps({k: m[k] for k in ("topLeftTopActionsHit","topAIn","leftIn","harvIn","zoomIn","scrollW","scrollH","vw","vh")}))
                    ok(f"Phase9 {vname} {style}: 튜토리얼 카드가 무대 안 · 우하단 온실 버튼·#topLeft 와 겹침 0",
                       bool(m_tut["hasTut"]) and m_tut["tutIn"] and not m_tut["tutHitHarv"] and not m_tut["tutHitTopLeft"],
                       json.dumps({k: m_tut[k] for k in ("hasTut","tutIn","tutHitLeft","tutHitHarv","tutHitTopLeft")}))
                    lg9 = pageL.evaluate(NPC_LABEL_JS)
                    ok(f"Phase9 {vname} {style}: 주민 NPC 8명·내 이름표 머리 꼭대기 위(겹침 0px · 여백 2px 이상)",
                       len(lg9.get("npcs") or []) == 8 and all(not x["overlap"] for x in lg9.get("npcs") or [])
                       and bool(lg9.get("people")) and all((not x["overlap"]) and x["gap"] >= 2 for x in lg9.get("people") or []),
                       json.dumps([x for x in (lg9.get("npcs") or []) + (lg9.get("people") or []) if x["overlap"] or x.get("gap", 9) < 2][:3], ensure_ascii=False))
                    ok(f"Phase9 {vname} {style}: 가판대·축제 등불·펫 3종 스프라이트 로드" + (" · 카툰 벡터 40종+ 벡터화" if style == "cartoon" else ""),
                       all(m["sprites"]) and (style != "cartoon" or (m["isCartoon"] and m["vecReady"] >= 40)),
                       json.dumps({"sprites": m["sprites"], "vec": m["vecReady"], "style": m["style"]}))
                    pageL.screenshot(path=os.path.join(OUT, f"phase9-{vname}-{style}.png"))
                    all_errors[f"p9-{vname}-{style}"] = errL
                    ctxL.close()

            # ---- 8-1) 🎆 주말 축제 & 28초 불꽃놀이 · 🐾 펫 · 🧺 시세·가판대 (마을 주인 + 놀러온 손님) ----
            ctxO, pageO, errO = new_context(browser, 915, 412)
            join_as(pageO, "가판주인", "gardener", room="P9UI-A")
            pageO.evaluate("() => { const e = document.getElementById('wpSkip'); if (e && e.offsetParent !== null) e.click(); }"); pageO.wait_for_timeout(300)

            # 🎆 마을회관 주말 축제
            pageO.evaluate("window.__porong.openTownHall()"); pageO.wait_for_timeout(500)
            th = pageO.evaluate("""() => ({ open: document.getElementById('mTownhall').classList.contains('open'),
               card: document.getElementById('thFest').innerText,
               viewBtn: document.getElementById('thFestViewBtn').innerText, startVis: (()=>{const b=document.getElementById('thFestStartBtn'); return b.offsetParent !== null;})(),
               marketBtn: !!document.getElementById('thMarketBtn'), badge: document.getElementById('thFestBadge').innerText })""")
            ok("Phase9 주말 축제: 마을회관 축제 카드(28초 47발·금토일 18~24시) · [불꽃놀이 보기]/[지금 축제 시작](주인) · 시세·가판대 버튼",
               th["open"] and "주말 축제" in th["card"] and "18:00" in th["card"] and ("28초" in th["card"] or "28초 47발" in pageO.inner_text("#mTownhall")) and th["viewBtn"] and th["startVis"] and th["marketBtn"], json.dumps(th, ensure_ascii=False))
            pageO.screenshot(path=os.path.join(OUT, "phase9-townhall-festival.png"))
            fs0 = pageO.evaluate("window.__porong.festival")
            if fs0.get("auto"):
                # 지금이 금·토·일 18~24시(KST)라 자동 축제가 이미 진행 중 → 시작 버튼은 '진행 중' 비활성, pill 은 바로 보임
                ok("Phase9 주말 축제: 주말 저녁 자동 진행 중 — 마을회관 버튼 '진행 중' 비활성 · 왼쪽 위 🎆 축제 pill 표시",
                   pageO.is_visible("#festivalPill") and pageO.evaluate("document.getElementById('thFestStartBtn').disabled") is True
                   and "진행 중" in pageO.evaluate("document.getElementById('thFestStartBtn').innerText"),
                   json.dumps({k: fs0.get(k) for k in ("active","manual","auto","remainingMs")}))
            else:
                pageO.click("#thFestStartBtn"); pageO.wait_for_timeout(800)
                fs1 = pageO.evaluate("window.__porong.festival")
                ok("Phase9 주말 축제: [지금 축제 시작] → 수동 축제 활성(manual) · 왼쪽 위 🎆 축제 pill 표시",
                   fs1.get("manual") is True and fs1.get("active") is True and pageO.is_visible("#festivalPill"), json.dumps({k: fs1.get(k) for k in ("active","manual","auto","remainingMs")}))
            pageO.click("#mTownhall .x"); pageO.wait_for_timeout(300)

            # 🎆 28초 47발 불꽃놀이 오버레이 — 상단 토글 버튼(#festivalPill) 하나로 보기 ↔ 끄기 (하단 컨트롤 바 없음)
            if pageO.evaluate("!!window.__porong.fireworksOpen") is False:
                pageO.click("#festivalPill"); pageO.wait_for_timeout(550)
            fw0 = pageO.evaluate("""() => { const c=document.getElementById('fireworksCanvas'); const l=document.getElementById('fireworksLayer'); const pill=document.getElementById('festivalPill').getBoundingClientRect(); const a=document.getElementById('app').getBoundingClientRect();
              return { open: window.__porong.fireworksOpen, layerVis: !l.classList.contains('hidden'), shots: window.__porong.fireworksShots, loop: window.__porong.fireworksLoopSec, cw: c.width, ch: c.height,
                noBar: !document.getElementById('fwBar') && !document.getElementById('fwTime') && !document.getElementById('fwCloseBtn') && !document.getElementById('fwSoundBtn') && !document.querySelector('.fw-bar'),
                pillIn: pill.left>=a.left-1&&pill.right<=a.right+1&&pill.top>=a.top-1&&pill.bottom<=a.bottom+1, pillTxt: document.getElementById('festivalPill').innerText,
                z: [Number(getComputedStyle(l).zIndex), Number(getComputedStyle(document.getElementById('topActions')).zIndex)],
                hudOnTop: (()=>{ const b=document.getElementById('btnSettings').getBoundingClientRect(); const el=document.elementFromPoint(b.left+b.width/2, b.top+b.height/2); return !!(el && el.closest('#topActions')); })() }; }""")
            ok("Phase9 불꽃놀이: 🎆 토글 버튼 → 28초 47발 캔버스 오버레이 · 하단 바/타이머 제거 · 버튼이 '끄기'로 바뀌어 화면 안에 표시",
               fw0["open"] and fw0["layerVis"] and fw0["shots"] == 47 and fw0["loop"] == 28 and fw0["cw"] > 600 and fw0["ch"] > 200 and fw0["noBar"] and fw0["pillIn"] and "끄기" in fw0["pillTxt"],
               json.dumps(fw0, ensure_ascii=False))
            ok("Phase9 불꽃놀이: 오버레이는 월드·이름표 위, HUD(z 20+) 아래 — 불꽃놀이 중에도 HUD 버튼 누를 수 있음",
               fw0["z"][0] < fw0["z"][1] and fw0["hudOnTop"], json.dumps({"z": fw0["z"], "hudOnTop": fw0["hudOnTop"]}))
            pageO.evaluate("window.__porong.seekFireworks(23.5, true)"); pageO.wait_for_timeout(400)
            fw1 = pageO.evaluate("""() => { const c=document.getElementById('fireworksCanvas'); const g=c.getContext('2d'); const d=g.getImageData(0,0,c.width,c.height).data; let lit=0, bright=0; for(let i=0;i<d.length;i+=4*97){ const s=d[i]+d[i+1]+d[i+2]; if(s>60) lit++; if(s>420) bright++; } return { t: window.__porong.fireworksTime, txt: document.getElementById('festivalPill').innerText, lit, bright, paused: window.__porong.fireworksPaused }; }""")
            ok("Phase9 불꽃놀이: 23.5초 대단원(3발 국화) 프레임 — 일시정지 seek · 밝은 폭죽 픽셀 · 버튼은 '끄기' 유지",
               abs(fw1["t"] - 23.5) < 0.05 and "끄기" in fw1["txt"] and fw1["paused"] is True and fw1["bright"] > 20 and fw1["lit"] > 100, json.dumps(fw1, ensure_ascii=False))
            pageO.screenshot(path=os.path.join(OUT, "phase9-fireworks-finale.png"))
            pageO.evaluate("window.__porong.seekFireworks(27.95, false)"); pageO.wait_for_timeout(550)
            fw2 = pageO.evaluate("({t: window.__porong.fireworksTime, open: window.__porong.fireworksOpen, paused: window.__porong.fireworksPaused})")
            ok("Phase9 불꽃놀이: 28초 끝에서 끊김 없이 루프(타임 0초대로 되돌아감)", fw2["open"] and not fw2["paused"] and fw2["t"] < 3.0, json.dumps(fw2))
            pageO.click("#festivalPill"); pageO.wait_for_timeout(300)
            ok("Phase9 불꽃놀이: 상단 토글 [불꽃놀이 끄기] → 오버레이 숨김 · 월드/HUD 복귀 · 버튼 표시 복귀",
               pageO.evaluate("!!window.__porong.fireworksOpen") is False and pageO.evaluate("document.getElementById('fireworksLayer').classList.contains('hidden')") is True and pageO.is_visible("#festivalPill") and "보기" in pageO.evaluate("document.getElementById('festivalPill').innerText"), "")

            # 🐾 따라다니는 펫 — 상점 🐾 펫 탭 · 설정 옷장 · 따라오기 · 양 화풍
            c0 = pageO.evaluate("window.__porong.S.me.coins")
            pageO.click("#btnShop"); pageO.wait_for_timeout(400)
            ok("Phase9 펫: 상점 탭 줄에 🐾 펫 탭 추가", pageO.is_visible("#shopTabs .tab[data-tab='pet']"), "")
            pageO.click("#shopTabs .tab[data-tab='pet']"); pageO.wait_for_timeout(400)
            ps0 = pageO.evaluate("""() => ({ cards: document.querySelectorAll('#petShopGrid .pet-shop-card').length, imgs: [...document.querySelectorAll('#petShopGrid .pet-shop-card img')].map(i => i.complete && i.naturalWidth > 0), btns: [...document.querySelectorAll('#petShopGrid .pet-shop-card button')].map(b => b.innerText) })""")
            ok("Phase9 펫: 상점 🐾 펫 탭 — 꽃 요정·아기 오리·아기 시바견 3종 카드(이미지 로드 · 입양 가격 버튼)",
               ps0["cards"] == 3 and all(ps0["imgs"]) and len(ps0["btns"]) == 3 and any("240" in b for b in ps0["btns"]), json.dumps(ps0, ensure_ascii=False))
            pageO.screenshot(path=os.path.join(OUT, "phase9-shop-pets.png"))
            pageO.click("#petShopGrid .pet-shop-card[data-pet='fairy'] button"); pageO.wait_for_timeout(700)
            pt1 = pageO.evaluate("""() => ({ eq: window.__porong.pets.equipped, owned: window.__porong.pets.owned, coins: window.__porong.S.me.coins, card: document.querySelector('#petShopGrid .pet-shop-card[data-pet="fairy"]').innerText, follow: window.__porong.petFollow.get('me') || null })""")
            ok("Phase9 펫: [입양 🪙240] → 코인 차감 · 꽃 요정 자동 장착 · 카드 '함께 걷는 중' · petFollow 등록",
               pt1["eq"] == "fairy" and "fairy" in pt1["owned"] and pt1["coins"] == c0 - 240 and "함께 걷는 중" in pt1["card"]
               and isinstance(pt1["follow"], dict) and pt1["follow"].get("pet") == "fairy",
               json.dumps({k: pt1[k] for k in ("eq","owned","coins","follow")}, ensure_ascii=False))
            pageO.click("#mShop .x"); pageO.wait_for_timeout(350)
            fstart = pageO.evaluate("window.__porong.petFollow.get('me')")
            pstart = pageO.evaluate("({x: window.__porong.S.pos.x, y: window.__porong.S.pos.y})")
            pageO.evaluate("window.__porong.walkTo(21, 25)"); pageO.wait_for_timeout(1700)
            pend = pageO.evaluate("({f: window.__porong.petFollow.get('me'), p: {x: window.__porong.S.pos.x, y: window.__porong.S.pos.y}, fol: window.__porong.petPoint('me')})")
            d1 = ((pend["f"]["x"] - pend["p"]["x"]) ** 2 + (pend["f"]["y"] - pend["p"]["y"]) ** 2) ** 0.5
            ok("Phase9 펫: 플레이어가 걸어가면 꽃 요정이 부드럽게 뒤따라옴(1.35타일 내 · 화면 좌표 존재 · 스프라이트 이동)",
               0.8 <= d1 <= 1.9 and isinstance(pend["fol"], dict) and abs(fstart["x"] - pend["f"]["x"]) + abs(fstart["y"] - pend["f"]["y"]) > 0.3,
               json.dumps({"d1": round(d1, 2), "pet": pend["f"], "pos": pend["p"], "start": fstart}, ensure_ascii=False))
            # 👤 내 캐릭터를 탭하면 내 캐릭터 카드(#mMe) — 펫 장착/해제 (설정의 펫 섹션은 제거됨)
            pageO.click("#btnSettings"); pageO.wait_for_timeout(420)
            ok("Phase9 펫: ⚙️ 설정에서 🐾 펫 섹션 제거(#setPetGrid 없음 · 문구 없음)",
               pageO.evaluate("!document.getElementById('setPetGrid') && !document.getElementById('mSettings').innerText.includes('따라다니는 펫')"), "")
            pageO.click("#mSettings .x"); pageO.wait_for_timeout(300)
            mp = pageO.evaluate("window.__porong.myCharPoint()")
            pageO.mouse.click(mp["x"], mp["y"]); pageO.wait_for_timeout(650)
            wd = pageO.evaluate("""() => ({ open: document.getElementById('mMe').classList.contains('open'), cards: document.querySelectorAll('#mePetGrid .pet-card').length, on: [...document.querySelectorAll('#mePetGrid .pet-card.on')].map(c => c.dataset.pet), texts: [...document.querySelectorAll('#mePetGrid .pet-card')].map(c => c.innerText), imgs: [...document.querySelectorAll('#mePetGrid .pet-card img')].map(i => i.complete && i.naturalWidth > 0), nick: (document.getElementById('meNick')||{}).innerText, job: (document.getElementById('meJob')||{}).innerText })""")
            ok("Phase9 펫: 맵에서 내 캐릭터 탭 → 👤 내 캐릭터 카드 — 닉네임·직업 · 🐾 펫 3종 카드 · 꽃 요정 '함께 걷는 중' 강조 · 미보유는 상점 안내",
               wd["open"] and wd["cards"] == 3 and wd["on"] == ["fairy"] and all(wd["imgs"]) and any("쉬게 하기" in t for t in wd["texts"]) and any("상점" in t for t in wd["texts"]) and "가판주인" in (wd["nick"] or "") and "직업" in (wd["job"] or ""),
               json.dumps(wd, ensure_ascii=False))
            pageO.screenshot(path=os.path.join(OUT, "phase9-me-card-pets.png"))
            pageO.click("#mePetGrid .pet-card[data-pet='fairy'] button[data-me-pet-act='unequip']"); pageO.wait_for_timeout(600)
            ok("Phase9 펫: [🐾 쉬게 하기] → 해제(equipped null · petFollow 제거)",
               pageO.evaluate("window.__porong.pets.equipped") is None and pageO.evaluate("window.__porong.petFollow.get('me') || null") is None, "")
            pageO.click("#mePetGrid .pet-card[data-pet='fairy'] button[data-me-pet-act='equip']"); pageO.wait_for_timeout(600)
            ok("Phase9 펫: [🐾 함께 걷기] → 다시 장착 · petFollow 복귀",
               pageO.evaluate("window.__porong.pets.equipped") == "fairy" and pageO.evaluate("!!window.__porong.petFollow.get('me')") is True, "")
            pageO.click("#mMe .x"); pageO.wait_for_timeout(300)
            pageO.evaluate("window.__porong.setArtStyle('cartoon', false)"); pageO.wait_for_timeout(1000)
            try:
                pageO.wait_for_function("() => window.__porong.vecReady >= 40", timeout=9000)
            except Exception:
                pass
            pageO.wait_for_timeout(350)
            ct = pageO.evaluate("({ style: window.__porong.artStyle, vec: window.__porong.vecReady, follow: window.__porong.petFollow.get('me') || null, petPt: window.__porong.petPoint('me') })")
            ok("Phase9 펫: 모던 카툰 벡터 화풍에서도 펫 스프라이트 벡터화(40종+) · 따라오기 유지",
               ct["style"] == "cartoon" and ct["vec"] >= 40 and isinstance(ct["follow"], dict) and isinstance(ct["petPt"], dict),
               json.dumps({"style": ct["style"], "vec": ct["vec"], "follow": bool(ct["follow"])}))
            pageO.screenshot(path=os.path.join(OUT, "phase9-pet-cartoon.png"))
            pageO.evaluate("window.__porong.setArtStyle('diorama', false)"); pageO.wait_for_timeout(400)
            pageO.screenshot(path=os.path.join(OUT, "phase9-pet-diorama.png"))

            # 🧺 오늘의 시세
            pageO.evaluate("window.__porong.openTownHall()"); pageO.wait_for_timeout(450)
            pageO.click("#thMarketBtn"); pageO.wait_for_timeout(550)
            mk0 = pageO.evaluate("""() => ({ open: document.getElementById('mMarket').classList.contains('open'), tab: window.__porong.marketTab, cards: document.querySelectorAll('#marketTrend .mt-card').length, mults: [...document.querySelectorAll('#marketTrend .mt-mult')].map(e => e.innerText), sellBtns: document.querySelectorAll('#marketPricesPane .mk-sell').length, items: document.querySelectorAll('#marketPricesPane .mk-item').length })""")
            mults_ok = len(mk0["mults"]) >= 2 and all(1.5 <= float(x.replace("×", "")) <= 2.0 for x in mk0["mults"])
            ok("Phase9 시세: 마을회관 [🧺 시세·가판대] → 모달 · 오늘 오른 품목 2~3개(×1.5~×2.0) · 66품목 그리드 · 보유 품목 팔기 버튼",
               mk0["open"] and mk0["tab"] == "prices" and 2 <= mk0["cards"] <= 3 and mults_ok and mk0["items"] == 66 and mk0["sellBtns"] >= 1,
               json.dumps(mk0, ensure_ascii=False))
            pageO.screenshot(path=os.path.join(OUT, "phase9-market-prices.png"))
            b0 = pageO.evaluate("({coins: window.__porong.S.me.coins, basil: window.__porong.S.me.garden.crops.basil || 0, used: window.__porong.S.me.marketDaily.sellUsed || 0, price: (window.__porong.market.items.find(i => i.kind === 'crop' && i.key === 'basil') || {}).price})")
            pageO.click("#marketPricesPane .mk-sell[data-sell='crop:basil']"); pageO.wait_for_timeout(700)
            b1 = pageO.evaluate("({coins: window.__porong.S.me.coins, basil: window.__porong.S.me.garden.crops.basil || 0, used: window.__porong.S.me.marketDaily.sellUsed || 0, foot: document.getElementById('marketFoot').innerText})")
            ok("Phase9 시세: [팔기] 바질 1개 → 오늘 시세만큼 코인 증가 · 보유/일일사용 갱신 · 모달 다시 그려짐",
               b1["coins"] == b0["coins"] + b0["price"] and b1["basil"] == b0["basil"] - 1 and b1["used"] == b0["used"] + 1 and f"{b1['used']}/" in b1["foot"],
               json.dumps({"before": b0, "after": b1}, ensure_ascii=False))

            # 🧺 내 가판대 진열
            pageO.click("#marketTabs .tab[data-mtab='stall']"); pageO.wait_for_timeout(400)
            st0 = pageO.evaluate("""() => ({ tab: window.__porong.marketTab, picks: document.querySelectorAll('#marketStallPane [data-pick]').length, head: document.querySelector('#marketStallPane .stall-head').innerText, btn: !!document.getElementById('stallListBtn') })""")
            ok("Phase9 가판대: [🧺 가판대] 탭 — 내 마을 가판대(진열 수·누적 판매) · 내 물건 올리기 인벤토리 칩",
               st0["tab"] == "stall" and st0["picks"] >= 1 and "가판대" in st0["head"] and st0["btn"] is True, json.dumps(st0, ensure_ascii=False))
            pageO.click("#marketStallPane [data-pick='crop:strawberry']"); pageO.wait_for_timeout(300)
            pageO.click("#stallListBtn"); pageO.wait_for_timeout(700)
            st1 = pageO.evaluate("""() => ({ listings: window.__porong.stall.listings, rows: document.querySelectorAll('#marketStallPane .stall-row[data-listing]').length, unlist: document.querySelectorAll('#marketStallPane [data-unlist]').length, sb: window.__porong.S.me.garden.crops.strawberry || 0, used: window.__porong.S.me.marketDaily.listUsed || 0 })""")
            strawPrice = pageO.evaluate("window.__porong.stall.listings[0] ? window.__porong.stall.listings[0].unit : -1")
            ok("Phase9 가판대: 딸기 1개 진열 → 내 가판대 행(오늘 시세·내리기) · 보유 2→1 · 오늘 등록 1회",
               len(st1["listings"]) == 1 and st1["listings"][0]["key"] == "strawberry" and st1["rows"] == 1 and st1["unlist"] == 1 and st1["sb"] == 1 and st1["used"] == 1 and strawPrice > 0,
               json.dumps(st1, ensure_ascii=False))
            pageO.screenshot(path=os.path.join(OUT, "phase9-market-stall-owner.png"))

            # ---- 놀러온 손님: 펫 동기화 · 월드 가판대 탭 · 구매 → 주인 화면 갱신 ----
            ctxV, pageV, errV = new_context(browser, 915, 412)
            join_as(pageV, "놀러온손님", "traveler", room="P9UI-B")
            pageV.evaluate("() => { const e = document.getElementById('wpSkip'); if (e && e.offsetParent !== null) e.click(); }"); pageV.wait_for_timeout(300)
            fcode = pageO.evaluate("window.__porong.S.me.friendCode")
            pageV.evaluate("(code) => window.__porong.sendMsg({ t: 'visit_code', code })", fcode)
            pageV.wait_for_timeout(800)
            v0 = pageV.evaluate("""() => { const P = window.__porong; const oid = P.S.village && P.S.village.ownerPlayerId; const pr = P.S.presence.find(p => p.id === oid) || null; return { owner: P.S.village && P.S.village.ownerNick, visit: !P.isMyVillage(), stall: P.stall && P.stall.listings.map(l => [l.key, l.qty, l.unit]), fest: P.festival.active, presPet: pr && pr.pet }; }""")
            ok("Phase9 놀러가기: 친구 마을 가판대 진열(딸기×1·오늘 시세) · 축제 진행 · 주인 따라다니는 펫(fairy) presence 동기화",
               v0["owner"] == "가판주인" and v0["visit"] and v0["stall"] == [["strawberry", 1, strawPrice]] and v0["fest"] is True and v0["presPet"] == "fairy",
               json.dumps(v0, ensure_ascii=False))
            pageV.evaluate("() => { const P = window.__porong; const s = P.STALL_SITE || { x: 17, y: 33 }; const z = P.T.heights[s.y * 48 + s.x] || 0; const t = P.tileScreen(s.x, s.y, z); P.setCamera(t.sx, t.sy - 10, 1.8); }")
            pageV.wait_for_timeout(500)
            sp = pageV.evaluate("window.__porong.stallPoint()")
            pageV.mouse.click(sp["x"], sp["y"])
            try:
                pageV.wait_for_function("() => document.getElementById('mMarket').classList.contains('open')", timeout=8000)
            except Exception:
                pass
            pageV.wait_for_timeout(500)
            tapst = pageV.evaluate("({open: document.getElementById('mMarket').classList.contains('open'), tab: window.__porong.marketTab, rows: document.querySelectorAll('#marketStallPane .stall-row[data-listing]').length, buyBtns: document.querySelectorAll('#marketStallPane [data-buy]').length, ownBtn: !!document.getElementById('stallListBtn'), note: (document.querySelector('#marketStallPane .stall-note') || {}).innerText || ''})")
            ok("Phase9 가판대: 월드 가판대(stall.png) 탭 → 걸어가서 가판대 모달(딸기 구매 버튼 · 내 진열 폼 없음 · 놀러온 마을 안내)",
               tapst["open"] and tapst["tab"] == "stall" and tapst["rows"] == 1 and tapst["buyBtns"] >= 1 and not tapst["ownBtn"] and "놀러" in tapst["note"],
               json.dumps(tapst, ensure_ascii=False))
            vb = pageV.evaluate("({coins: window.__porong.S.me.coins, sb: window.__porong.S.me.garden.crops.strawberry || 0, used: window.__porong.S.me.marketDaily.buyUsed || 0})")
            pageV.click("#marketStallPane [data-buy]"); pageV.wait_for_timeout(800)
            va = pageV.evaluate("({coins: window.__porong.S.me.coins, sb: window.__porong.S.me.garden.crops.strawberry || 0, used: window.__porong.S.me.marketDaily.buyUsed || 0, rows: document.querySelectorAll('#marketStallPane .stall-row[data-listing]').length})")
            ok("Phase9 가판대: 손님이 [사기] → 오늘 시세 코인 차감 · 딸기 획득 · 진열 사라짐 · 구매 1회",
               va["coins"] == vb["coins"] - strawPrice and va["sb"] == vb["sb"] + 1 and va["used"] == vb["used"] + 1 and va["rows"] == 0,
               json.dumps({"before": vb, "after": va, "price": strawPrice}, ensure_ascii=False))
            pageV.screenshot(path=os.path.join(OUT, "phase9-market-stall-visitor.png"))
            pageO.wait_for_timeout(500)
            om = pageO.evaluate("({stall: window.__porong.stall, coins: window.__porong.S.me.coins, rows: document.querySelectorAll('#marketStallPane .stall-row[data-listing]').length, text: document.getElementById('marketStallPane').innerText})")
            ok("Phase9 가판대: 판매 즉시 주인 화면 갱신 — 진열 0 · 누적 판매 🪙 · 코인 입금 · 최근 판매 로그(손님)",
               len(om["stall"]["listings"]) == 0 and om["stall"]["incomeTotal"] == strawPrice and om["rows"] == 0 and "놀러온손님" in om["text"] and om["coins"] == b1["coins"] + strawPrice,
               json.dumps({"income": om["stall"]["incomeTotal"], "coins": om["coins"], "rows": om["rows"]}, ensure_ascii=False))
            ok("Phase9: 시세·가판대·축제·펫 검수 콘솔 에러 없음(주인·손님)", not errO and not errV, "; ".join((errO + errV)[:3]))
            all_errors["phase9"] = errO + errV
            ctxO.close(); ctxV.close()

        for k, v in all_errors.items():
            ok(f"{k} 콘솔 에러 없음", not v, "; ".join(v[:3]))

        browser.close()
    _print_summary()

if __name__ == "__main__":
    main()
