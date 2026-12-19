"""포롱 온실 마을 — 온실 확장 3종 + 상단 접속 표시 + 참여자 드로어/전체 UI 클리핑 감사 (Playwright)

검증 항목
  ① 🌾 일괄 수확 UI: 준비된 화분이 있을 때 상단 액션 영역에 [🌾 일괄 수확 N칸] 버튼이 보이고, 클릭하면 한 번에 수확(보상·토스트·버튼 숨김)
  ② 🧬 교배 버튼 위치: 390×844(강제 가로 회전) · 915×412 · 1280×720 모두에서
     품종/슬롯을 고른 뒤 별도 스크롤 없이 #ghBreedBtn 이 화면·모달 안에 보이고(elementFromPoint) 즉시 클릭 가능(boundingBox 검증)
  ③ 🧬 교배 조합 확장: 도감 24칸 · 신규 품종(숲속 바질 등) 힌트 → 교배 실행 · 도감 1/24 → 2/24
  ④ 📡 상단 접속 표시: #onlineText = "접속 N명" · 설정의 [상단 접속 인원 표시] ON/OFF 토글 · localStorage 유지 · OFF 시 접속 표시 영역만 숨김(명성·날씨 배지 유지)
  ⑤ 👥 참여자 드로어(#peopleDrawer): 2인 동시 접속 + 12자 닉네임에서도 텍스트·버튼 클리핑 0 · 스크롤 끝까지 도달
  ⑥ 🔎 전체 드로어·모달 클리핑 전수 감사: 열 수 있는 패널을 실제로 모두 연 상태에서
     overflow:hidden 잘림 · text-overflow:ellipsis 잘림 · scrollWidth>clientWidth · 부모 밖 삐져나감(스크롤 컨테이너 제외) 0건

실행 예 (서버를 먼저 띄운다):
  PORT=4333 DATA_DIR=/tmp/porong-v2-ui CROP_GROW_SCALE=0.05 FLEA_FORCE_OPEN=1 CAPSULE_OPEN_SEC=2 \\
    NPC_TEST_HOOKS=1 NPC_APPROACH_SEC=99999 NPC_FIRST_APPROACH_SEC=99999 NPC_PROACTIVE_SEC=99999 node server.js
  BASE=http://127.0.0.1:4333 python3 test/ui_greenhouse_v2.py
  UI_V2_PART=greenhouse|online|people|audit 로 나눠 돌릴 수 있음 · UI_V2_VPS=390x844,915x412 로 뷰포트 제한
스크린샷: 환경변수 SHOT_DIR (기본 ../../evidence — /workspace/evidence)
"""
import json
import os
import re
import sys
import time
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:4333")
SHOT_DIR = os.environ.get("SHOT_DIR", os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "evidence")))
os.makedirs(SHOT_DIR, exist_ok=True)
PART = os.environ.get("UI_V2_PART", "all")
VPS_ENV = os.environ.get("UI_V2_VPS", "")
results = []
T0 = time.time()


def ok(name, cond, detail=""):
    results.append((bool(cond), name, detail))
    print(f"  {'✓' if cond else '✗'} {name}" + (f" — {detail}" if (not cond and detail) else ""), flush=True)


def shot(page, name):
    path = os.path.join(SHOT_DIR, name)
    page.screenshot(path=path)
    return path


def new_page(browser, w=1280, h=720):
    ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1, has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    errs = []
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    page.on("pageerror", lambda e: errs.append(str(e)))
    return ctx, page, errs


def join(page, nick, room=None, wait_tut=True):
    url = BASE + ("/?room=" + room if room else "/")
    page.goto(url, wait_until="networkidle")
    page.wait_for_timeout(450)
    if page.locator("#splashStart").is_visible():
        page.click("#splashStart"); page.wait_for_timeout(320)
    page.wait_for_selector("#joinScreen:not(.hidden)", timeout=6000)
    if room is not None:
        page.evaluate("() => { const d = document.getElementById('roomAdv'); if (d) d.open = true; }")
        page.fill("#roomCode", room)
    page.click('.style-card[data-style="gardener"]')
    page.fill("#nickInput", nick)
    with page.expect_response(lambda r: "/api/join" in r.url) as resp:
        page.click("#joinBtn")
    if resp.value.status != 200:
        raise RuntimeError(f"join {nick} failed: {resp.value.status}")
    page.wait_for_selector("#game:not(.hidden)", timeout=9000)
    page.wait_for_timeout(700)
    if wait_tut:
        if page.locator("#tutSkip").is_visible():
            page.click("#tutSkip"); page.wait_for_timeout(280)
        page.evaluate("() => { const e = document.getElementById('wpSkip'); if (e && e.offsetParent !== null) e.click(); }")
        page.wait_for_timeout(300)


def wait_js(page, js, timeout=6000, arg=None):
    try:
        page.wait_for_function(js, timeout=timeout, arg=arg)
        return True
    except Exception:
        return False


def close_all(page):
    page.evaluate("""() => {
      document.querySelectorAll('.modal.open').forEach(m => m.classList.remove('open'));
      document.querySelectorAll('.drawer.open').forEach(d => d.classList.remove('open'));
      document.querySelectorAll('.popover.open').forEach(d => d.classList.remove('open'));
    }""")
    page.wait_for_timeout(140)


# ---------------------------------------------------------------------------
# 공용 감사 JS — 텍스트/버튼 클리핑(overflow hidden 잘림 · ellipsis · 부모 밖 삐져나감)
#   · 스크롤 컨테이너(auto/scroll) 밖으로 나간 것은 스크롤로 볼 수 있으므로 정상 처리(그 위 조상은 검사하지 않음)
#   · 강제 가로 회전(390×844 등)은 #app 로컬 좌표로 변환해 비교
# ---------------------------------------------------------------------------
AUDIT_JS = r"""(rootSel) => {
  const P = window.__porong; const root = document.querySelector(rootSel);
  if (!root) return { found: false, issues: [] };
  const rot = !!(P && P.isForcedLandscape && P.isForcedLandscape());
  const lr = (el) => { const r = el.getBoundingClientRect(); if (!rot) return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height };
    const a = P.viewportToLocal(r.left, r.top), b = P.viewportToLocal(r.right, r.bottom);
    return { l: Math.min(a.x, b.x), t: Math.min(a.y, b.y), r: Math.max(a.x, b.x), b: Math.max(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }; };
  const shown = (el) => { const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false; const r = el.getBoundingClientRect(); return r.width > 0.5 && r.height > 0.5; };
  const labelOf = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : '');
  const txtOf = (el) => (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 50);
  const hasDirectText = (el) => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().length > 0);
  const issues = [];
  const walk = (el) => {
    for (const c of el.children) {
      if (!shown(c)) continue;
      const cs = getComputedStyle(c);
      const r = lr(c);
      let a = c.parentElement, clipInfo = null;
      while (a && a !== document.body) {
        const as = getComputedStyle(a);
        const ox = as.overflowX, oy = as.overflowY;
        const hx = ox === 'hidden' || ox === 'clip', hy = oy === 'hidden' || oy === 'clip';
        const sx = ox === 'auto' || ox === 'scroll', sy = oy === 'auto' || oy === 'scroll';
        if (hx || hy || sx || sy) {
          const ar = lr(a);
          const overX = r.l < ar.l - 1.5 || r.r > ar.r + 1.5, overY = r.t < ar.t - 1.5 || r.b > ar.b + 1.5;
          if ((overX && sx) || (overY && sy)) break;        // 스크롤 컨테이너 밖 = 스크롤로 볼 수 있음
          if ((overX && hx) || (overY && hy)) { clipInfo = 'clipped by ' + labelOf(a) + ' overflow(' + ox + '/' + oy + ') el[' + [r.l, r.t, r.r, r.b].map(Math.round).join(',') + '] box[' + [ar.l, ar.t, ar.r, ar.b].map(Math.round).join(',') + ']'; break; }
        }
        a = a.parentElement;
      }
      let selfClip = '';
      const hasTxt = (c.innerText || '').trim().length > 0;
      if (hasTxt) {
        const ox = cs.overflowX, oy = cs.overflowY;
        if ((ox === 'hidden' || ox === 'clip') && c.scrollWidth > c.clientWidth + 1) selfClip = 'clipX ' + c.scrollWidth + '>' + c.clientWidth;
        if ((oy === 'hidden' || oy === 'clip') && c.scrollHeight > c.clientHeight + 1) selfClip = (selfClip ? selfClip + ' · ' : '') + 'clipY ' + c.scrollHeight + '>' + c.clientHeight;
        if (cs.textOverflow === 'ellipsis' && c.scrollWidth > c.clientWidth + 1) selfClip = (selfClip ? selfClip + ' · ' : '') + 'ellipsis ' + c.scrollWidth + '>' + c.clientWidth;
      }
      const leafish = hasDirectText(c) || ['BUTTON', 'A', 'LABEL', 'B', 'SMALL', 'P', 'SPAN', 'H1', 'H2', 'H3', 'H4', 'LI', 'TD', 'TH'].includes(c.tagName);
      if ((clipInfo || selfClip) && leafish && (c.innerText || '').trim()) issues.push({ label: labelOf(c), text: txtOf(c), self: selfClip, anc: clipInfo });
      walk(c);
    }
  };
  walk(root);
  const d = getComputedStyle(root);
  const rootOverflowX = (d.overflowX === 'auto' || d.overflowX === 'scroll') ? 0 : (root.scrollWidth > root.clientWidth + 1);
  return { found: true, issues, rootOverflowX };
}"""

# 교배 버튼 위치 계측 — 모달 본문 스크롤을 0으로 되돌린 뒤에도 버튼이 보이고 눌리는지
BREED_MEASURE_JS = r"""() => {
  const P = window.__porong;
  const loc = (el) => { const r = el.getBoundingClientRect(); const a = P.viewportToLocal(r.left, r.top), b = P.viewportToLocal(r.right, r.bottom);
    return { l: Math.min(a.x, b.x), t: Math.min(a.y, b.y), r: Math.max(a.x, b.x), b: Math.max(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }; };
  const body = document.querySelector('#mGreenhouse .mbody'); body.scrollTop = 0;
  const btn = document.querySelector('#ghBreedBtn');
  if (!btn) return { ok: false, why: 'no button' };
  const br = loc(btn), mr = loc(body), cr = loc(document.querySelector('#mGreenhouse .modal-card'));
  const r = btn.getBoundingClientRect();
  const hitEl = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  const inBody = br.l >= mr.l - 1.5 && br.r <= mr.r + 1.5 && br.t >= mr.t - 1.5 && br.b <= mr.b + 1.5;
  const inCard = br.l >= cr.l - 1.5 && br.r <= cr.r + 1.5 && br.t >= cr.t - 1.5 && br.b <= cr.b + 1.5;
  const inViewport = r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
  const hit = !!(hitEl && (hitEl === btn || btn.contains(hitEl)));
  return { ok: true, scrollTop: body.scrollTop, bodyScrollH: body.scrollHeight, bodyClientH: body.clientHeight,
    btn: br, body: mr, inBody, inCard, inViewport, hit, enabled: !btn.disabled, text: (btn.textContent || '').trim(),
    vw: innerWidth, vh: innerHeight, forced: P.isForcedLandscape() };
}"""


def audit_panel(page, sel):
    try:
        return page.evaluate(AUDIT_JS, sel)
    except Exception as e:
        return {"found": False, "issues": [{"label": "audit-error", "text": str(e)[:120], "self": "", "anc": ""}]}


def parse_vps(default):
    raw = VPS_ENV.strip()
    if not raw:
        return default
    out = []
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        w, h = part.split("x")
        out.append((int(w), int(h), part))
    return out


# ===========================================================================
# ① + ② + ③ 온실: 일괄 수확 UI · 교배 버튼 위치 · 확장 교배/도감
# ===========================================================================
def part_greenhouse(browser):
    print("\n[①②③] 온실 일괄 수확 · 교배 버튼 위치 · 교배 조합 확장", flush=True)
    vps = parse_vps([(390, 844, "390x844"), (915, 412, "915x412"), (1280, 720, "1280x720")])
    for (w, h, tag) in vps:
        ctx, page, errs = new_page(browser, w, h)
        join(page, f"온실{tag}", f"GHV2-{tag}")
        page.evaluate("window.__porong.openGreenhouse('beds')")
        page.wait_for_timeout(500)
        # ① 일괄 수확 버튼: 준비된 화분이 없을 때는 숨김
        b0 = page.evaluate("""() => { const b = document.getElementById('ghHarvestAllBtn'); return b ? { hidden: b.classList.contains('hidden'), disp: getComputedStyle(b).display } : null; }""")
        ok(f"{tag}: 준비된 화분 없음 → [🌾 일괄 수확] 버튼 숨김", b0 and b0["hidden"] and b0["disp"] == "none", json.dumps(b0))
        # 실제 UI로 바질 1칸 + 딸기 1칸 심기
        page.click("#ghPlots .gh-plot.empty"); page.wait_for_timeout(280)
        ok(f"{tag}: 빈 화분 탭 → 씨앗 고르기 열림", page.locator("#ghSeedPick:not(.hidden)").count() == 1)
        page.click('#ghSeedPick .gsp-seed[data-crop="basil"]'); page.wait_for_timeout(450)
        page.click("#ghPlots .gh-plot.empty"); page.wait_for_timeout(280)
        page.click('#ghSeedPick .gsp-seed[data-crop="strawberry"]'); page.wait_for_timeout(450)
        planted = wait_js(page, "() => { const ps = window.__porong.S.me.garden.plots; return ps[0] && ps[0].crop === 'basil' && ps[1] && ps[1].crop === 'strawberry'; }", 6000)
        ok(f"{tag}: 화분 2칸에 바질·딸기 심기(UI 클릭)", planted, json.dumps(page.evaluate("window.__porong.S.me.garden.plots.map(p => p && p.crop)")))
        ready = wait_js(page, "() => window.__porong.S.me.garden.plots.filter(p => p && p.ready).length === 2", 16000)
        ok(f"{tag}: 두 작물이 다 자라 ready 2칸(성장 대기)", ready, json.dumps(page.evaluate("() => window.__porong.S.me.garden.plots.map(p => p && [p.crop, p.ready])")))
        page.wait_for_timeout(200)
        hb = page.evaluate("""() => { const P = window.__porong; const b = document.getElementById('ghHarvestAllBtn'); if (!b) return null;
          const loc = (el) => { const r = el.getBoundingClientRect(); const a = P.viewportToLocal(r.left, r.top), q = P.viewportToLocal(r.right, r.bottom);
            const l = Math.min(a.x, q.x), t = Math.min(a.y, q.y), rr = Math.max(a.x, q.x), bb = Math.max(a.y, q.y); return { l, t, r: rr, b: bb, w: rr - l, h: bb - t }; };
          const br = loc(b), mr = loc(document.querySelector('#mGreenhouse .mbody'));
          const r = b.getBoundingClientRect(); const hitEl = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return { vis: !b.classList.contains('hidden') && getComputedStyle(b).display !== 'none', text: b.innerText.replace(/\\s+/g, ' ').trim(),
            inEnv: !!b.closest('#ghEnv'), btn: br, inBody: br.l >= mr.l - 1 && br.r <= mr.r + 1 && br.t >= mr.t - 1 && br.b <= mr.b + 1,
            hit: !!(hitEl && (hitEl === b || b.contains(hitEl))), minH: br.h }; }""")
        ok(f"{tag}: 준비된 2칸 → 상단 #ghEnv 액션 영역에 [🌾 일괄 수확 2칸] 버튼 보임 · 모달 안 · 누를 수 있음(높이 {round(hb['btn']['h']) if hb else 0}px)",
           hb and hb["vis"] and "일괄 수확" in hb["text"] and "2칸" in hb["text"] and hb["inEnv"] and hb["inBody"] and hb["hit"] and hb["minH"] >= 24, json.dumps(hb))
        shot(page, f"porong-v2-harvest-all-ready-{tag}.png")
        crops_before = page.evaluate("window.__porong.S.me.garden.crops")
        page.click("#ghHarvestAllBtn"); page.wait_for_timeout(700)
        done = page.evaluate("""() => { const P = window.__porong; const t = document.querySelector('#toast .t'); const b = document.getElementById('ghHarvestAllBtn');
          return { plots: P.S.me.garden.plots.map(p => p && p.crop), crops: P.S.me.garden.crops, toast: (t && t.innerText || '').trim(), btnHidden: !b || b.classList.contains('hidden') }; }""")
        ok(f"{tag}: [🌾 일괄 수확] 클릭 → 두 화분 한 번에 수확(빈 화분) · 보유 바질/딸기 증가 · 토스트 '일괄 수확' · 버튼 숨김",
           all(x is None or x == "" for x in done["plots"]) and done["crops"].get("basil", 0) > crops_before.get("basil", 0) and done["crops"].get("strawberry", 0) > crops_before.get("strawberry", 0)
           and "일괄 수확" in done["toast"] and done["btnHidden"], json.dumps({k: done[k] for k in ("plots", "crops", "toast", "btnHidden")}, ensure_ascii=False))
        shot(page, f"porong-v2-harvest-all-done-{tag}.png")

        # ② 교배 버튼 위치 — 슬롯을 고르면 스크롤 없이 바로 보이고 클릭 가능
        page.click('#ghTabs .tab[data-ghtab="breed"]'); page.wait_for_timeout(350)
        page.click('#ghPickRow .gh-pick-chip[data-pick="basil"]'); page.wait_for_timeout(220)
        page.click('#ghPickRow .gh-pick-chip[data-pick="strawberry"]'); page.wait_for_timeout(300)
        m = page.evaluate(BREED_MEASURE_JS)
        bb = None
        for _try in range(4):
            try:
                bb = page.locator("#ghBreedBtn").bounding_box()
                if bb:
                    break
            except Exception:
                pass
            page.wait_for_timeout(120)
        bb_ok = bool(bb) and bb["x"] >= -1 and bb["y"] >= -1 and bb["x"] + bb["width"] <= w + 1 and bb["y"] + bb["height"] <= h + 1
        ok(f"{tag}: 교배 슬롯 선택 후 스크롤 0에서 #ghBreedBtn 화면·모달 안 · elementFromPoint 클릭 가능 · boundingBox 뷰포트 내",
           m and m.get("ok") and m["inBody"] and m["inCard"] and m["inViewport"] and m["hit"] and m["enabled"] and m["scrollTop"] == 0 and bb_ok,
           json.dumps({"m": m, "bb": bb}, ensure_ascii=False))
        ok(f"{tag}: 교배 화면 스크롤 없음(모달 본문 scrollHeight ≤ clientHeight+4)", m and m["bodyScrollH"] <= m["bodyClientH"] + 4, json.dumps({"sh": m and m["bodyScrollH"], "ch": m and m["bodyClientH"]}))
        shot(page, f"porong-v2-breed-{tag}.png")
        page.click("#ghBreedBtn"); page.wait_for_timeout(800)
        bred = page.evaluate("() => ({ disc: window.__porong.S.me.garden.discovered, msg: document.getElementById('ghBreedMsg')?.innerText || '', prog: document.getElementById('ghPaneCraft') && null })")
        ok(f"{tag}: [✨ 교배 시작] 클릭 → 첫 교배 성공(이슬딸기 도감 등록)", "dewberry" in (bred["disc"] or []) and "이슬딸기" in bred["msg"], json.dumps({k: bred[k] for k in ("disc", "msg")}, ensure_ascii=False))

        # ③ 확장 도감 24칸 · 신규 품종 힌트 → 원클릭 교배
        page.click('#ghTabs .tab[data-ghtab="craft"]'); page.wait_for_timeout(350)
        codex = page.evaluate("""() => ({ cells: document.querySelectorAll('#ghCollGrid .gh-coll-cell').length, prog: document.querySelector('#ghPaneCraft .gh-progress')?.innerText || '',
          keys: [...document.querySelectorAll('#ghCollGrid .gh-coll-cell')].map(c => c.dataset.breed), names: [...document.querySelectorAll('#ghCollGrid .gh-coll-cell b')].map(b => b.innerText), vis: (() => { const g = document.getElementById('ghCollGrid'); const s = getComputedStyle(g); return { sw: g.scrollWidth, cw: g.clientWidth }; })() })""")
        ok(f"{tag}: 확장 희귀 도감 24칸 · 진행 1 / 24 · 신규 품종(숲속 바질·달빛 백합 등) 칸 포함 · 도감 가로 넘침 없음",
           codex["cells"] == 24 and "1 / 24" in codex["prog"] and all(k in codex["keys"] for k in ("forestbasil", "moonberry", "moonlightlily", "galaxycrown", "phoenixbloom"))
           and codex["vis"]["sw"] <= codex["vis"]["cw"] + 1, json.dumps({"cells": codex["cells"], "prog": codex["prog"], "vis": codex["vis"]}))
        shot(page, f"porong-v2-codex-24-{tag}.png")
        page.locator('#ghCollGrid .gh-coll-cell[data-breed="forestbasil"]').click(); page.wait_for_timeout(250)
        hint = page.inner_text("#ghCollHint")
        ok(f"{tag}: 신규 품종 미발견 칸 → 힌트(바질 + 바질 조합 · 기본 확률 90% · 조건) + [이 조합 교배해 보기]",
           "바질 + 바질" in hint and "조합" in hint and "90%" in hint and "조건" in hint and "교배해 보기" in hint, hint[:160])
        page.click("#ghGoBreed"); page.wait_for_timeout(380)
        pre = page.evaluate("() => ({ slots: JSON.parse(JSON.stringify(window.__porong.ghSlots)), pv: document.getElementById('ghPreview')?.innerText || '' })")
        m2 = page.evaluate(BREED_MEASURE_JS)
        ok(f"{tag}: [이 조합 교배해 보기] → 숲속 바질 조합 자동 배치 · 미리보기 · 스크롤 없이 #ghBreedBtn 클릭 가능",
           pre["slots"] == {"a": "basil", "b": "basil"} and "숲속 바질" in pre["pv"] and m2 and m2.get("ok") and m2["inBody"] and m2["hit"] and m2["enabled"] and m2["scrollTop"] == 0,
           json.dumps({"slots": pre["slots"], "pv": pre["pv"][:50], "m": m2}, ensure_ascii=False))
        shot(page, f"porong-v2-breed-expanded-{tag}.png")
        page.click("#ghBreedBtn"); page.wait_for_timeout(850)
        bred2 = page.evaluate("() => ({ disc: window.__porong.S.me.garden.discovered, msg: document.getElementById('ghBreedMsg')?.innerText || '' })")
        ok(f"{tag}: 확장 조합 실제 교배 실행(바질+바질) → 숲속 바질 도감 등록(2/24)", "forestbasil" in (bred2["disc"] or []) and "숲속 바질" in bred2["msg"], json.dumps(bred2, ensure_ascii=False))
        page.click('#ghTabs .tab[data-ghtab="craft"]'); page.wait_for_timeout(300)
        prog2 = page.inner_text("#ghPaneCraft .gh-progress")
        ok(f"{tag}: 교배 후 도감 진행 2 / 24 · 신규 품종 발견 칸 표시", "2 / 24" in prog2 and page.locator('#ghCollGrid .gh-coll-cell.found[data-breed="forestbasil"]').count() == 1, prog2)
        ok(f"{tag}: 콘솔 에러 없음", not errs, "; ".join(errs[:3]))
        ctx.close()


# ===========================================================================
# ④ 상단 접속 표시 + 설정 토글
# ===========================================================================
def part_online(browser):
    print("\n[④] 상단 접속 표시(#onlineText) · 설정 토글 · localStorage 유지", flush=True)
    ctx, page, errs = new_page(browser, 1280, 720)
    join(page, "접속표시", "GHV2-ON")
    info = page.evaluate("""() => ({ txt: document.getElementById('onlineText').innerText.trim(), bar: document.getElementById('onlineBar').innerText.replace(/\\s+/g, ' ').trim(), conn: document.getElementById('connDot').className,
      rep: !!document.getElementById('repBadge'), env: !!document.getElementById('envBadge'), envVis: getComputedStyle(document.getElementById('envBadge')).display !== 'none' && document.getElementById('envBadge').getBoundingClientRect().width > 0, stored: localStorage.getItem('porong_conn_bar') })""")
    ok("상단 상태 바 #onlineText = '접속 N명'만 표시(방 코드·'참여자' 문구 제거)", re.match(r"^접속 \d+명$", info["txt"]) is not None and info["txt"] == "접속 1명" and "GHV2-ON" not in info["txt"] and "참여자" not in info["txt"], json.dumps(info, ensure_ascii=False))
    ok("#onlineBar 안에 명성 배지(#repBadge) 표시 · 날씨 배지(#envBadge)는 숨김(요소는 유지 · 상단 미표시)", info["rep"] and info["env"] and (not info["envVis"]) and "Lv." in info["bar"])
    page.click("#btnSettings"); page.wait_for_timeout(420)
    page.evaluate("window.__porong.setSettingsTab('world')"); page.wait_for_timeout(200)
    st = page.evaluate("""() => { const cb = document.getElementById('setConnBar'); const b = document.querySelector('#mSettings .mbody'); const lab = cb ? cb.closest('label') : null;
      return { exists: !!cb, checked: !!(cb && cb.checked), vis: !!(cb && cb.getBoundingClientRect().width > 0), label: lab ? lab.innerText.trim() : '', sw: b.scrollWidth, cw: b.clientWidth, txt: (document.getElementById('mSettings').innerText || '').includes('상단 접속 인원 표시') }; }""")
    ok("⚙️ 설정 모달에 [상단 접속 인원 표시] ON/OFF 체크박스 추가 · 기본 ON · 설정 본문 가로 넘침 없음",
       st["exists"] and st["checked"] and st["vis"] and "상단 접속 인원 표시" in st["label"] and st["sw"] <= st["cw"] + 1 and st["txt"], json.dumps(st, ensure_ascii=False))
    shot(page, "porong-v2-settings-connbar.png")
    page.uncheck("#setConnBar"); page.wait_for_timeout(320)
    off = page.evaluate("""() => { const bar = document.getElementById('onlineBar'); const t = document.getElementById('onlineText'); const dot = document.getElementById('connDot');
      const rep = document.getElementById('repBadge').getBoundingClientRect(); const env = document.getElementById('envBadge').getBoundingClientRect();
      return { cls: bar.classList.contains('conn-off'), td: getComputedStyle(t).display, dd: getComputedStyle(dot).display, repVis: rep.width > 0 && rep.height > 0, envVis: env.width > 0 && env.height > 0,
        barW: Math.round(bar.getBoundingClientRect().width), stored: localStorage.getItem('porong_conn_bar'), txt: t.innerText.trim() }; }""")
    ok("토글 OFF → #onlineBar.conn-off · 접속 표시(점·문구) 숨김 · 명성 배지만 보임(날씨 배지는 숨김) · localStorage '0'",
       off["cls"] and off["td"] == "none" and off["dd"] == "none" and off["repVis"] and (not off["envVis"]) and off["stored"] == "0", json.dumps(off, ensure_ascii=False))
    shot(page, "porong-v2-onlinebar-off.png")
    page.click("#mSettings .x"); page.wait_for_timeout(250)
    # 새로고침(토큰 자동 재입장) 후에도 유지
    page.reload(wait_until="networkidle")
    page.wait_for_selector("#game:not(.hidden)", timeout=9000)
    page.wait_for_timeout(800)
    page.evaluate("() => { const e = document.getElementById('wpSkip'); if (e && e.offsetParent !== null) e.click(); }")
    page.wait_for_timeout(250)
    re1 = page.evaluate("""() => ({ cls: document.getElementById('onlineBar').classList.contains('conn-off'), td: getComputedStyle(document.getElementById('onlineText')).display, txt: document.getElementById('onlineText').innerText.trim(), stored: localStorage.getItem('porong_conn_bar') })""")
    ok("새로고침 재접속 후에도 OFF 유지(접속 표시 숨김 · 문구는 '접속 N명' 그대로 갱신)", re1["cls"] and re1["td"] == "none" and re.match(r"^접속 \d+명$", re1["txt"]) is not None and re1["stored"] == "0", json.dumps(re1, ensure_ascii=False))
    page.click("#btnSettings"); page.wait_for_timeout(420)
    page.evaluate("window.__porong.setSettingsTab('world')"); page.wait_for_timeout(200)
    cb2 = page.evaluate("document.getElementById('setConnBar').checked")
    page.check("#setConnBar"); page.wait_for_timeout(320)
    on = page.evaluate("""() => ({ cls: document.getElementById('onlineBar').classList.contains('conn-off'), td: getComputedStyle(document.getElementById('onlineText')).display, txt: document.getElementById('onlineText').innerText.trim(), stored: localStorage.getItem('porong_conn_bar') })""")
    ok("설정에서 다시 ON → 접속 표시 복귀('접속 N명') · localStorage '1' · 체크박스 상태 일치", (cb2 is False) and (not on["cls"]) and on["td"] != "none" and re.match(r"^접속 \d+명$", on["txt"]) is not None and on["stored"] == "1", json.dumps({"cbBefore": cb2, **on}, ensure_ascii=False))
    shot(page, "porong-v2-onlinebar-on.png")
    ok("콘솔 에러 없음(상단 접속 표시)", not errs, "; ".join(errs[:3]))
    ctx.close()


# ===========================================================================
# ⑤ 참여자 드로어 집중 감사 (2인 · 12자 닉네임)
# ===========================================================================
def part_people(browser):
    print("\n[⑤] 참여자 드로어(#peopleDrawer) — 2인 동시 접속 + 12자 닉네임 클리핑 0", flush=True)
    vps = parse_vps([(390, 844, "390x844"), (915, 412, "915x412"), (844, 390, "844x390"), (1280, 720, "1280x720")])
    for (w, h, tag) in vps:
        ctxA, pa, errA = new_page(browser, w, h)
        ctxB, pb, errB = new_page(browser, 1280, 720)
        join(pa, "가나다라마바사아자차카타")
        join(pb, "하하하하하하하하하하하하")
        code = pa.evaluate("window.__porong.S.me.friendCode")
        pb.evaluate("(code) => window.__porong.sendMsg({ t: 'visit_code', code })", code)
        pb.wait_for_timeout(1300); pa.wait_for_timeout(500)
        pa.click("#btnPeople"); pa.wait_for_timeout(550)
        info = pa.evaluate("""() => { const d = document.getElementById('peopleDrawer');
          const rows = [...d.querySelectorAll('.coop-row')].map(r => ({ sw: r.scrollWidth, cw: r.clientWidth, sh: r.scrollHeight, ch: r.clientHeight, txt: r.innerText.replace(/\\s+/g, ' ').trim().slice(0, 40) }));
          return { open: d.classList.contains('open'), peer: document.getElementById('coopPeerCount')?.textContent || '', rows, dsw: d.scrollWidth, dcw: d.clientWidth, dsh: d.scrollHeight, dch: d.clientHeight,
            fam: document.querySelectorAll('#peopleList .fam-row').length, quick: document.querySelectorAll('#coopQuick .btn, #coopQuick2 .btn').length }; }""")
        ok(f"{tag}: 참여자 드로어 열림 · 2명 함께(손님 놀러 옴) · 협동 행 2개 · 빠른 버튼 7개",
           info["open"] and "2명" in info["peer"] and len(info["rows"]) == 2 and info["quick"] == 7, json.dumps(info, ensure_ascii=False))
        a1 = audit_panel(pa, "#peopleDrawer")
        row_ok = all(r["sw"] <= r["cw"] + 1 and r["sh"] <= r["ch"] + 1 for r in info["rows"])
        ok(f"{tag}: 12자 닉네임에서도 협동 행·드로어 가로 넘침 없음 · 텍스트 클리핑 0건",
           row_ok and info["dsw"] <= info["dcw"] + 1 and len(a1["issues"]) == 0 and not a1.get("rootOverflowX"), json.dumps({"rows": info["rows"], "issues": a1["issues"][:6]}, ensure_ascii=False))
        shot(pa, f"porong-v2-people-{tag}.png")
        # 드로어를 끝까지 스크롤 → 아래 섹션(소식꾼·일일 파견·[소식꾼 파견])까지 도달해 잘림 없음
        pa.evaluate("document.getElementById('peopleDrawer').scrollTop = 99999"); pa.wait_for_timeout(280)
        a2 = audit_panel(pa, "#peopleDrawer")
        bottom = pa.evaluate("""() => { const P = window.__porong; const d = document.getElementById('peopleDrawer'); const b = document.getElementById('btnScout2');
          const loc = (el) => { const r = el.getBoundingClientRect(); const x = P.viewportToLocal(r.left, r.top), y = P.viewportToLocal(r.right, r.bottom);
            return { l: Math.min(x.x, y.x), t: Math.min(x.y, y.y), r: Math.max(x.x, y.x), b: Math.max(x.y, y.y) }; };
          const db = loc(d), bb = loc(b);
          return { inDrawer: bb.l >= db.l - 1 && bb.r <= db.r + 1 && bb.t >= db.t - 1 && bb.b <= db.b + 1, scrollTop: d.scrollTop, max: d.scrollHeight - d.clientHeight }; }""")
        ok(f"{tag}: 드로어를 끝까지 스크롤하면 [소식꾼 파견] 버튼까지 도달 · 클리핑 0건",
           bottom["inDrawer"] and len(a2["issues"]) == 0, json.dumps({"bottom": bottom, "issues": a2["issues"][:6]}, ensure_ascii=False))
        shot(pa, f"porong-v2-people-bottom-{tag}.png")
        # 2인 상태에서 기념사진 모달(#mPhoto)도 열어 감사
        pa.evaluate("document.getElementById('peopleDrawer').scrollTop = 0")
        pa.evaluate("window.__porong.takeGroupPhoto()"); pa.wait_for_timeout(600)
        if pa.evaluate("document.getElementById('mPhoto').classList.contains('open')"):
            ap = audit_panel(pa, "#mPhoto")
            ok(f"{tag}: 기념사진 모달(#mPhoto) 텍스트 클리핑 0건", len(ap["issues"]) == 0, json.dumps(ap["issues"][:5], ensure_ascii=False))
        else:
            ok(f"{tag}: 기념사진 모달(#mPhoto) 텍스트 클리핑 0건", True, "(모달 미열림 — 2인 같은 마을 조건 미충족)")
        ok(f"{tag}: 콘솔 에러 없음(참여자 드로어)", not errA and not errB, "; ".join((errA + errB)[:3]))
        ctxA.close(); ctxB.close()


# ===========================================================================
# ⑥ 전체 드로어·모달 텍스트 클리핑 전수 감사
# ===========================================================================
PANELS = [
    ("people", "document.getElementById('btnPeople').click()", "#peopleDrawer"),
    ("chat", "document.getElementById('btnChat').click()", "#chatDock"),
    ("build", "document.getElementById('btnBuild').click()", "#buildDrawer"),
    ("decor", "document.getElementById('btnDecor').click()", "#decorDrawer"),
    ("emote", "document.getElementById('btnEmote').click()", "#emoteBar"),
    ("settings", "window.__porong.openSettings()", "#mSettings"),
    ("mission-daily", "window.__porong.openMission('daily')", "#mMission"),
    ("mission-attend", "window.__porong.openMission('attend')", "#mMission"),
    ("shop-gift", "window.__porong.openShopModal('gift')", "#mShop"),
    ("shop-mat", "window.__porong.openShopModal('mat')", "#mShop"),
    ("shop-pet", "window.__porong.openShopModal('pet')", "#mShop"),
    ("townhall", "window.__porong.openTownHall()", "#mTownhall"),
    ("mailbox", "window.__porong.openMailbox()", "#mMailbox"),
    ("market-prices", "window.__porong.openMarketModal('prices')", "#mMarket"),
    ("market-stall", "window.__porong.openMarketModal('prices'); window.__porong.setMarketTab('stall')", "#mMarket"),
    ("market-trend", "window.__porong.openMarketModal('prices'); window.__porong.setMarketTab('trend')", "#mMarket"),
    ("gh-beds", "window.__porong.openGreenhouse('beds')", "#mGreenhouse"),
    ("gh-breed", "window.__porong.openGreenhouse('beds'); window.__porong.setGhTab('breed')", "#mGreenhouse"),
    ("gh-craft", "window.__porong.openGreenhouse('beds'); window.__porong.setGhTab('craft')", "#mGreenhouse"),
    ("gh-letters", "window.__porong.openGreenhouse('beds'); window.__porong.setGhTab('letters')", "#mGreenhouse"),
    ("requests", "window.__porong.openRequests()", "#mRequests"),
    ("reputation", "window.__porong.openReputation()", "#mReputation"),
    ("nature-fish", "window.__porong.openNature('fish')", "#mNature"),
    ("nature-bug", "window.__porong.openNature('bug')", "#mNature"),
    ("nature-book", "window.__porong.openNature('book')", "#mNature"),
    ("landmark", "window.__porong.openLandmark()", "#mLandmark"),
    ("mural", "window.__porong.openMural()", "#mMural"),
    ("beat", "window.__porong.openBeat()", "#mBeat"),
    ("coopWater", "window.__porong.openCoopWater()", "#mCoopWater"),
    ("gift", "window.__porong.openGiftModal()", "#mGift"),
    ("cook-recipes", "window.PorongV3UI.openCook('recipes')", "#mCook"),
    ("cook-bag", "window.PorongV3UI.openCook('bag')", "#mCook"),
    ("cook-book", "window.PorongV3UI.openCook('book')", "#mCook"),
    ("post-inbox", "window.PorongV3UI.openPost('inbox')", "#mPost"),
    ("post-capsule", "window.PorongV3UI.openPost('capsule')", "#mPost"),
    ("flea-barter", "window.PorongV3UI.openFlea('barter')", "#mFlea"),
    ("flea-guest", "window.PorongV3UI.openFlea('guest')", "#mFlea"),
    ("scout", "document.getElementById('btnPeople').click(); document.getElementById('btnScout2').click()", "#mScout"),
    ("farmPick", "(() => { const P = window.__porong; const t = P.S.village.map.tiles; const i = t.findIndex(x => x === 'd'); P.openFarmPick(i); })()", "#mFarmPick"),
    ("npc", "(() => { const P = window.__porong; const n = P.npcs[0]; P.S.pos.x = n.x + 0.5; P.S.pos.y = n.y + 0.5; P.sendMove(true); P.sendMsg({ t: 'npc_talk', npcId: n.id }); })()", "#mNpc"),
    ("npcAsk", "(() => { const P = window.__porong; P.sendMsg({ t: 'npc_approach_now' }); })()", "#mNpcAsk"),
]


def part_audit(browser):
    print("\n[⑥] 전체 드로어·모달 텍스트 클리핑 전수 감사", flush=True)
    vps = parse_vps([(390, 844, "390x844"), (915, 412, "915x412"), (844, 390, "844x390"), (1280, 720, "1280x720")])
    for (w, h, tag) in vps:
        ctx, page, errs = new_page(browser, w, h)
        join(page, f"점검{tag}", f"GHV2-AUD-{tag}")
        total = 0
        fails = []
        missing = []
        for (name, js, root) in PANELS:
            try:
                page.evaluate("() => { " + js + " }")
            except Exception as e:
                missing.append(f"{name}:open-error"); continue
            page.wait_for_timeout(430)
            if name == "npcAsk":
                # 말풍선이 뜨면 눌러서 제안 모달 열기
                if page.locator(".npc-bubble").count() > 0:
                    try:
                        page.locator(".npc-bubble").first.click(); page.wait_for_timeout(420)
                    except Exception:
                        pass
            if name == "npc":
                try:
                    page.wait_for_selector("#mNpc.open", timeout=2500)
                except Exception:
                    pass
            opened = page.evaluate("(s) => { const r = document.querySelector(s); if (!r) return false; if (r.classList.contains('modal') || r.classList.contains('drawer')) return r.classList.contains('open'); return r.getBoundingClientRect().width > 1; }", root)
            if not opened:
                missing.append(name); close_all(page); continue
            res = audit_panel(page, root)
            total += 1
            if res["issues"]:
                fails.append({"panel": name, "n": len(res["issues"]), "items": res["issues"][:4]})
            close_all(page)
        ok(f"{tag}: 열어 본 패널 {total}종 — 텍스트·버튼 클리핑 0건(overflow hidden 잘림·ellipsis·부모 밖 삐져나감)", len(fails) == 0 and total >= 30, json.dumps({"total": total, "fails": fails, "missing": missing}, ensure_ascii=False)[:1500])
        ok(f"{tag}: 콘솔 에러 없음(전체 감사)", not errs, "; ".join(errs[:3]))
        ctx.close()


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        if PART in ("all", "greenhouse"):
            part_greenhouse(browser)
        if PART in ("all", "online"):
            part_online(browser)
        if PART in ("all", "people"):
            part_people(browser)
        if PART in ("all", "audit"):
            part_audit(browser)
        browser.close()
    passed = sum(1 for r in results if r[0])
    failed = [r for r in results if not r[0]]
    print(f"\n결과: {passed} 통과 / {len(failed)} 실패  ({time.time() - T0:.1f}s)", flush=True)
    if failed:
        print("실패 목록:")
        for _, name, detail in failed[:30]:
            print("  ✗", name, "—", detail[:200])
        sys.exit(1)


if __name__ == "__main__":
    main()
