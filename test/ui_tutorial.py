"""포롱 온실 마을 — 신규 유저 단계별 인터랙티브 튜토리얼 UI 검수 (Playwright)

검증 항목
  A. 7단계 완주 — 신규 유저 자동 시작(토토 할머니 첫 안내가 닫힌 뒤) → 이동·밭(걸어가기·씨앗 심기·수확)
     → 온실(열기·심기/물주기·교배소) → 주민(대화·선물 열어보기) → 꾸미기(열기·소품 배치)
     → 요리(열기·요리 만들기) → 장터(열기·탭 구경) → 우체국(열기·타임캡슐) → 완료 카드
  B. 완료·진행 상태 localStorage(porong_tour_v1) 저장 · 새로고침 후 재표시 안 함
  C. 건너뛰기(✕) · 접기/펼치기 · 설정(⚙️) > 기타 탭 '▶ 튜토리얼 다시 보기' · 진행 상태 재개
  D. 비차단 검증 — 카드/독 래퍼는 pointer-events:none(버튼만 auto) ·
     915×412 · 412×915 · 1280×800 에서 카드가 상단/좌하단/우하단 HUD 를 가리지 않고
     화면 밖으로 넘치거나 글자가 잘리지 않는다 (7단계 전부 · 모달 열림 독 포함)

실행 예 (서버를 먼저 띄운다):
  PORT=4420 DATA_DIR=/tmp/porong-tour-ui FLEA_FORCE_OPEN=1 CAPSULE_OPEN_SEC=2 \\
    NPC_TEST_HOOKS=1 NPC_APPROACH_SEC=99999 NPC_FIRST_APPROACH_SEC=99999 NPC_PROACTIVE_SEC=99999 node server.js
  BASE=http://127.0.0.1:4420 python3 test/ui_tutorial.py
스크린샷: 환경변수 SHOT_DIR
"""
import json
import os
import time
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:4420")
SHOT_DIR = os.environ.get("SHOT_DIR", os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "shots-tutorial")))
os.makedirs(SHOT_DIR, exist_ok=True)
results = []
T0 = time.time()


def ok(name, cond, detail=""):
    results.append((bool(cond), name, detail))
    print(f"  {'✓' if cond else '✗'} {name}" + (f" — {detail}" if (not cond and detail) else ""), flush=True)


def shot(page, name):
    path = os.path.join(SHOT_DIR, name)
    page.screenshot(path=path)
    return path


def new_page(browser, w=915, h=412, mobile=True):
    ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1, is_mobile=mobile, has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    errs = []
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    page.on("pageerror", lambda e: errs.append(str(e)))
    return ctx, page, errs


def wait_js(page, js, timeout=6000, arg=None):
    try:
        page.wait_for_function(js, timeout=timeout, arg=arg)
        return True
    except Exception:
        return False


def join_new(page, nick):
    """신규 유저 입장 → 토토 할머니 첫 안내(#tutorial)가 뜬 상태까지."""
    page.goto(BASE + "/", wait_until="networkidle")
    page.wait_for_timeout(450)
    if page.locator("#splashStart").is_visible():
        page.click("#splashStart"); page.wait_for_timeout(320)
    page.wait_for_selector("#joinScreen:not(.hidden)", timeout=6000)
    page.click('.style-card[data-style="gardener"]')
    page.fill("#nickInput", nick)
    with page.expect_response(lambda r: "/api/join" in r.url) as resp:
        page.click("#joinBtn")
    if resp.value.status != 200:
        raise RuntimeError(f"join {nick} failed: {resp.value.status}")
    page.wait_for_selector("#game:not(.hidden)", timeout=9000)
    page.wait_for_selector("#tutorial:not(.hidden)", timeout=5000)
    page.wait_for_timeout(500)


def start_tour(page):
    """첫 안내 건너뛰기 → 새 튜토리얼 카드 자동 시작 대기."""
    page.click("#tutSkip")
    page.wait_for_timeout(200)
    page.evaluate("() => { const e = document.getElementById('wpSkip'); if (e && e.offsetParent !== null) e.click(); }")
    return wait_js(page, "() => window.PorongTutorial && window.PorongTutorial.active && !document.getElementById('ptGuide').classList.contains('hidden')", 5000)


def tour_state(page):
    return page.evaluate("() => window.PorongTutorial ? window.PorongTutorial.state : null")


def store_state(page):
    return page.evaluate("() => { try { return JSON.parse(localStorage.getItem('porong_tour_v1') || 'null'); } catch (e) { return null; } }")


def step_title(page):
    return page.evaluate("() => document.getElementById('ptTitle').textContent")


def live_title(page):
    """모달이 열려 독(#ptDock)으로 접힌 동안에도 맞는 '현재 단계 제목' (진행 상태에서 읽는다)"""
    return page.evaluate("() => window.PorongTutorial.stepInfo().title")


LOC_RECT_JS = """(sel) => {
  const P = window.__porong; const el = document.querySelector(sel);
  if (!el) return null;
  const s = getComputedStyle(el);
  if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return null;
  const r = el.getBoundingClientRect();
  const a = P.viewportToLocal(r.left, r.top), b = P.viewportToLocal(r.right, r.bottom);
  const l = Math.min(a.x, b.x), t = Math.min(a.y, b.y), rr = Math.max(a.x, b.x), bb = Math.max(a.y, b.y);
  if (rr - l < 1 || bb - t < 1) return null;
  return { l, t, r: rr, b: bb, w: rr - l, h: bb - t };
}"""

# 타일 근처로 순간이동 + 카메라를 그 타일 중심으로
PLACE_NEAR_JS = """([tx, ty, zoom]) => {
  const P = window.__porong; const N = P.MAP_N;
  const opts = [[tx + 1, ty], [tx - 1, ty], [tx, ty + 1], [tx, ty - 1], [tx, ty]];
  for (const [x, y] of opts) {
    if (x < 0 || y < 0 || x >= N || y >= N) continue;
    if (!P.walkable(x, y)) continue;
    P.S.pos.x = x + 0.5; P.S.pos.y = y + 0.5; P.S.path = []; P.sendMove(true);
    break;
  }
  const z = P.T.heights[ty * N + tx] || 0;
  const t = P.tileScreen(tx, ty, z);
  P.setCamera(t.sx, t.sy, zoom || 1.7);
  return t;
}"""


def overlap(a, b):
    if not a or not b:
        return 0
    dx = min(a["r"], b["r"]) - max(a["l"], b["l"])
    dy = min(a["b"], b["b"]) - max(a["t"], b["t"])
    return max(0, dx) * max(0, dy)


# ===========================================================================
# A + B. 7단계 완주 · 자동 진행 · 완료 · 저장
# ===========================================================================
def part_complete(browser):
    print("\n[A] 7단계 완주 — 자동 시작 · 자동 다음 단계 · 완료 카드", flush=True)
    ctx, page, errs = new_page(browser, 915, 412, True)
    join_new(page, "튜토완주")
    pre = page.evaluate("""() => ({
      old: !document.getElementById('tutorial').classList.contains('hidden'),
      guideHidden: document.getElementById('ptGuide').classList.contains('hidden'),
      active: window.PorongTutorial.active, step: window.PorongTutorial.step
    })""")
    ok("신규 유저: 토토 할머니 첫 안내(#tutorial)가 열려 있는 동안에는 새 가이드 카드가 겹치지 않고 대기",
       pre["old"] and pre["guideHidden"] and pre["active"] is False, json.dumps(pre))
    shot(page, "tut-00-old-tutorial.png")

    started = start_tour(page)
    st = page.evaluate("""() => ({
      title: document.getElementById('ptTitle').textContent, num: document.getElementById('ptNum').textContent,
      desc: document.getElementById('ptDesc').textContent,
      goals: [...document.querySelectorAll('#ptGoals .pt-goal')].map(e => e.textContent.trim()),
      next: document.getElementById('ptNext').textContent.trim(), skip: !!document.getElementById('ptSkip'),
      store: JSON.parse(localStorage.getItem('porong_tour_v1') || 'null')
    })""")
    ok("첫 안내를 건너뛰면 새 튜토리얼이 상단 플로팅 카드로 자동 시작 (1/7 · 이동 & 야외 밭 농사 · 목표 3개)",
       started and "이동" in st["title"] and st["num"] == "1/7" and "밭" in st["desc"] and len(st["goals"]) == 3
       and "다음" in st["next"] and st["skip"] and st["store"] and st["store"]["active"] is True and st["store"]["step"] == 0,
       json.dumps(st, ensure_ascii=False)[:400])
    shot(page, "tut-01-step1-farm.png")

    # ---- ① 걸어가기: 보이는 걸을 수 있는 타일을 실제로 탭 ----
    cand = page.evaluate("""() => {
      const P = window.__porong; const S = P.S; const N = P.MAP_N;
      const decs = P.T.decs || []; const nodes = P.T.nodes || {}; const bs = P.T.buildings || [];
      const out = [];
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        if (Math.abs(dx) + Math.abs(dy) < 3) continue;
        const tx = Math.floor(S.pos.x) + dx, ty = Math.floor(S.pos.y) + dy;
        if (tx < 0 || ty < 0 || tx >= N || ty >= N) continue;
        if (!P.walkable(tx, ty)) continue;
        const idx = ty * N + tx;
        if (decs.some(d => d.x === tx && d.y === ty)) continue;
        if (idx in nodes) continue;
        if (bs.some(b => b.x === tx && b.y === ty)) continue;
        const c = P.centerOf(tx, ty);
        if (c.x < 140 || c.x > innerWidth - 140 || c.y < 175 || c.y > innerHeight - 130) continue;
        const el = document.elementFromPoint(c.x, c.y);
        if (!el || el.id !== 'world') continue;
        out.push({ tx, ty, x: c.x, y: c.y, d: Math.abs(dx) + Math.abs(dy) });
      }
      out.sort((a, b) => a.d - b.d);
      return out[0] || null;
    }""")
    ok("걸어갈 수 있는 보이는 타일 찾음", cand is not None, str(cand))
    pos0 = page.evaluate("() => ({x: window.__porong.S.pos.x, y: window.__porong.S.pos.y})")
    if cand:
        page.mouse.click(cand["x"], cand["y"])
    walked = wait_js(page, "() => window.PorongTutorial.state.goals.move === true", 8000)
    pos1 = page.evaluate("() => ({x: window.__porong.S.pos.x, y: window.__porong.S.pos.y})")
    ok("타일을 톡 누르면 걸어가고 '걸어가기' 목표 달성 (자동 체크)",
       walked and abs(pos1["x"] - pos0["x"]) + abs(pos1["y"] - pos0["y"]) > 0.8, json.dumps({"walked": walked, "p0": pos0, "p1": pos1}))
    goal_ui = page.evaluate("() => [...document.querySelectorAll('#ptGoals .pt-goal')].map(e => ({t: e.textContent.trim(), done: e.classList.contains('done')}))")
    ok("카드의 목표 칩이 ✓ 로 바뀜 (걸어가기)", any(g["done"] and "걸어가기" in g["t"] for g in goal_ui), json.dumps(goal_ui, ensure_ascii=False))

    # ---- ① 씨앗 심기: 빈 밭 타일 탭 → 씨앗 고르기 모달 ----
    # 앞쪽 이웃에 작물이 없는 '깨끗한' 빈 밭을 고른다 (이웃 작물 스프라이트에 가려지지 않게)
    # 카메라를 그 타일로 옮겼을 때 화면 안(가운데 부근)으로 들어오는 타일만 고른다 (맵 가장자리 카메라 클램프 대비)
    def find_farm_tile(kind):
        return page.evaluate("""(kind) => { const P = window.__porong; const f = P.T.farm || {}; const N = P.MAP_N; const now = P.serverNow(); const cands = [];
          const stand = (x, y) => [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1], [x, y]].some(([a, b]) => a >= 0 && b >= 0 && a < N && b < N && P.walkable(a, b));
          for (let i = 0; i < P.T.tiles.length; i++) { const x = i % N, y = Math.floor(i / N); if (P.T.tiles[i] !== 'd') continue; const e = f[i];
            if (kind === 'empty') { if (e && e.crop) continue; } else { if (!e || !e.crop || (e.readyAt || 0) - now > 0) continue; }
            if (!stand(x, y)) continue;
            const clear = !f[(y + 1) * N + x + 1] && !f[y * N + x + 1] && !f[(y + 1) * N + x] && !f[(y + 1) * N + x - 1];
            cands.push({ i, x, y, clear, d: Math.abs(x - 24) + Math.abs(y - 24) }); }
          cands.sort((a, b) => ((kind === 'empty' ? (b.clear ? 1 : 0) - (a.clear ? 1 : 0) : 0) || (a.d - b.d)));
          for (const c of cands) {
            const z = P.T.heights[c.i] || 0; const t = P.tileScreen(c.x, c.y, z);
            P.setCamera(t.sx, t.sy, 1.7);
            const p = kind === 'empty' ? P.centerOf(c.x, c.y) : P.farmPoint(c.i);
            const el = document.elementFromPoint(p.x, p.y);
            if (el && el.id === 'world' && p.x > 100 && p.x < innerWidth - 100 && p.y > 150 && p.y < innerHeight - 110) return c.i;
          }
          return -1; }""", kind)

    empty_idx = find_farm_tile("empty")
    ok("빈 밭 타일 찾음", empty_idx >= 0, str(empty_idx))
    ex, ey = empty_idx % 48, empty_idx // 48
    page.evaluate(PLACE_NEAR_JS, [ex, ey, 1.7]); page.wait_for_timeout(380)
    pt = page.evaluate(f"window.__porong.centerOf({ex}, {ey})")
    page.mouse.click(pt["x"], pt["y"])
    try:
        page.wait_for_selector("#mFarmPick.open", timeout=4000)
        pick_open = True
    except Exception:
        pick_open = False
    if not pick_open:
        diag = page.evaluate("""() => { const P = window.__porong; return { pos: P.S.pos, pick: P.pickAt(%s, %s).tile, toast: document.querySelector('#toast .t').textContent, pending: !!P.S.pending, path: (P.S.path || []).length, el: (document.elementFromPoint(%s, %s) || {}).id || null, tile: P.T.tiles[(%s)] }; }""" % (pt["x"], pt["y"], pt["x"], pt["y"], empty_idx))
        print("    [diag farm pick] empty_idx=%s %s %s" % (empty_idx, (ex, ey), json.dumps(diag, ensure_ascii=False)), flush=True)
    ok("빈 밭을 톡 → 씨앗 고르기 모달(#mFarmPick) 열림", pick_open and page.locator("#farmPickGrid .farm-seed").count() == 4)
    page.click('#farmPickGrid .farm-seed[data-crop="basil"]')
    planted = wait_js(page, f"() => (window.__porong.T.farm[{empty_idx}] || {{}}).crop === 'basil'", 5000)
    plant_goal = wait_js(page, "() => window.PorongTutorial.state.goals.plant === true", 3000)
    ok("바질 씨앗 심기 → '씨앗 심기' 목표 달성", planted and plant_goal, json.dumps({"planted": planted, "goal": plant_goal}))

    # ---- ① 수확하기: 다 자란 작물 탭 ----
    ripe_idx = find_farm_tile("ripe")
    ok("다 자란 밭 작물 찾음", ripe_idx >= 0, str(ripe_idx))
    c0 = page.evaluate("() => Object.values(window.__porong.S.me.garden.crops).reduce((a, b) => a + b, 0)")
    rx, ry = ripe_idx % 48, ripe_idx // 48
    page.evaluate(PLACE_NEAR_JS, [rx, ry, 1.7]); page.wait_for_timeout(380)
    pt2 = page.evaluate(f"window.__porong.farmPoint({ripe_idx})")
    page.mouse.click(pt2["x"], pt2["y"])
    harvested = wait_js(page, f"() => Object.values(window.__porong.S.me.garden.crops).reduce((a, b) => a + b, 0) > {c0}", 7000)
    harvest_goal = wait_js(page, "() => window.PorongTutorial.state.goals.harvest === true", 3000)
    ok("다 자란 작물을 톡 → 걸어가서 수확 · '수확하기' 목표 달성", harvested and harvest_goal, json.dumps({"harvested": harvested, "goal": harvest_goal}))
    step2 = wait_js(page, "() => window.PorongTutorial.state.step === 1", 5000)
    t2 = step_title(page) if step2 else ""
    ok("목표 3개 완료 → 자동으로 다음 단계(2/7 · 온실 화단 & 희귀 교배)", step2 and "온실" in t2 and "2/7" in page.inner_text("#ptNum"), t2)
    shot(page, "tut-02-step2-greenhouse.png")

    # ---- ② 온실: 📍 데려다줘 → 열기 → 심기·물 주기 → 교배소 탭 ----
    page.click("#ptLoc")
    near_gh = wait_js(page, "() => { const P = window.__porong; const s = P.S.pos; return [[23,23],[24,23],[23,24],[24,24]].some(([x,y]) => Math.abs(s.x-(x+0.5)) <= 1.5 && Math.abs(s.y-(y+0.5)) <= 1.5); }", 12000)
    wait_js(page, "() => !window.__porong.S.path.length", 4000)
    ok("📍 가이드 버튼 → 온실 앞까지 실제로 걸어감 (가까이 가야 화분을 돌볼 수 있음)", near_gh,
       json.dumps(page.evaluate("window.__porong.S.pos")))
    page.click("#btnHarvest"); page.wait_for_timeout(450)
    gh_open = page.locator("#mGreenhouse.open").count() == 1
    dock_vis = page.evaluate("() => { const d = document.getElementById('ptDock'); return { vis: !d.classList.contains('hidden'), cls: d.className, txt: document.getElementById('ptdTxt').textContent, guideHidden: document.getElementById('ptGuide').classList.contains('hidden') }; }")
    ok("온실 버튼 → 온실 모달 열림 · 가이드는 상단 슬림 독(#ptDock.pt-pos-top)으로 접혀 모달을 가리지 않음",
       gh_open and dock_vis["vis"] and "pt-pos-top" in dock_vis["cls"] and dock_vis["guideHidden"], json.dumps(dock_vis, ensure_ascii=False))
    ok("'온실 열기' 목표 달성", wait_js(page, "() => window.PorongTutorial.state.goals.gh_open === true", 3000))
    page.wait_for_selector("#ghPlots .gh-plot.empty", timeout=4000)
    page.click("#ghPlots .gh-plot.empty"); page.wait_for_timeout(320)
    ok("빈 화분 탭 → 씨앗 고르기(#ghSeedPick)", page.locator("#ghSeedPick:not(.hidden)").count() == 1)
    page.click('#ghSeedPick .gsp-seed[data-crop="basil"]'); page.wait_for_timeout(500)
    gh_planted = wait_js(page, "() => (window.__porong.S.me.garden.plots || []).some(p => p && p.crop === 'basil')", 4000)
    ok("화분에 바질 심기 → '심기·물주기' 목표 달성", gh_planted and wait_js(page, "() => window.PorongTutorial.state.goals.gh_tend === true", 3000))
    # 물 주기 버튼 (심은 화분의 💧 물 주기)
    page.wait_for_selector("#ghPlots .gh-plot.growing .gh-act", timeout=4000)
    page.locator("#ghPlots .gh-plot.growing .gh-act").first.click(); page.wait_for_timeout(500)
    watered = page.evaluate("() => (window.__porong.S.me.garden.plots || []).some(p => p && (p.waters || 0) >= 1)")
    ok("화분 💧 물 주기 → waters 1", watered, str(watered))
    page.click('#ghTabs .tab[data-ghtab="breed"]'); page.wait_for_timeout(400)
    breed_tab = page.evaluate("() => ({ tab: window.__porong.ghTab, pane: !document.getElementById('ghPaneBreed').classList.contains('hidden') })")
    ok("🧬 교배소 탭 열기 → '교배소 구경' 목표 달성", breed_tab["tab"] == "breed" and breed_tab["pane"]
       and wait_js(page, "() => window.PorongTutorial.state.goals.gh_breed === true", 3000), json.dumps(breed_tab))
    step3 = wait_js(page, "() => window.PorongTutorial.state.step === 2", 5000)
    ok("온실 목표 3개 완료 → 자동 다음 단계(3/7 · 주민 NPC 대화 & 선물) · 독 단계 표시 3/7",
       step3 and "주민" in live_title(page) and page.inner_text("#ptdStep").strip() == "3/7", live_title(page) + " / " + page.inner_text("#ptdStep"))
    page.click("#mGreenhouse .x")
    back = wait_js(page, "() => !document.getElementById('ptGuide').classList.contains('hidden') && document.getElementById('ptDock').classList.contains('hidden')", 2500)
    ok("온실 모달을 닫으면 다시 상단 가이드 카드(#ptGuide)로 복귀", back and "주민" in step_title(page), step_title(page))
    shot(page, "tut-03-step3-npc.png")

    # ---- ③ 주민 대화 & 선물 패널 ----
    page.evaluate("""() => { const P = window.__porong; const n = P.npcs[0];
      P.S.pos.x = n.x + 0.5; P.S.pos.y = n.y + 0.5; P.S.path = []; P.sendMove(true);
      P.S.ws.send(JSON.stringify({ t: 'npc_talk', npcId: n.id })); }""")
    page.wait_for_selector("#mNpc.open", timeout=6000); page.wait_for_timeout(300)
    ok("주민에게 말 걸기 → 대화 모달(#mNpc) · '말 걸기' 목표 달성",
       page.locator("#npcChoices .npc-choice").count() == 2 and wait_js(page, "() => window.PorongTutorial.state.goals.npc_talk === true", 3000))
    page.click("#npcGiftToggle"); page.wait_for_timeout(350)
    gift_panel = page.evaluate("() => { const g = document.getElementById('npcGifts'); return { open: g && !g.classList.contains('hidden'), txt: g ? g.innerText.trim().slice(0, 60) : '' }; }")
    ok("🎁 선물 주기 → 선물 패널 열림(보유 선물 안내) · '선물 열어보기' 목표 달성",
       gift_panel["open"] and ("선물" in gift_panel["txt"]) and wait_js(page, "() => window.PorongTutorial.state.goals.npc_gift === true", 3000),
       json.dumps(gift_panel, ensure_ascii=False))
    step4 = wait_js(page, "() => window.PorongTutorial.state.step === 3", 5000)
    ok("주민 목표 완료 → 자동 다음 단계(4/7 · 마을 꾸미기) · 독 단계 표시 4/7",
       step4 and "꾸미기" in live_title(page) and page.inner_text("#ptdStep").strip() == "4/7", live_title(page) + " / " + page.inner_text("#ptdStep"))
    page.click("#mNpc .x")
    wait_js(page, "() => !document.getElementById('ptGuide').classList.contains('hidden')", 2500)

    # ---- ④ 꾸미기: 드로어 열기 → 소품 배치 ----
    page.click("#btnDecor"); page.wait_for_timeout(500)
    drawer_vis = page.evaluate("() => ({ open: document.getElementById('decorDrawer').classList.contains('open'), dock: document.getElementById('ptDock').className, dockVis: !document.getElementById('ptDock').classList.contains('hidden') })")
    ok("🎀 꾸미기 드로어 열림 · 독은 우측 상단(좌측 드로어를 가리지 않음)",
       drawer_vis["open"] and drawer_vis["dockVis"] and "pt-pos-tr" in drawer_vis["dock"] and wait_js(page, "() => window.PorongTutorial.state.goals.decor_open === true", 3000),
       json.dumps(drawer_vis))
    shot(page, "tut-04-step4-decor-drawer.png")
    page.locator("#decorList .decor-card:not(.locked) .dc-place-btn").first.click(); page.wait_for_timeout(320)
    ok("소품 [배치] → 배치 모드(#decorPill) · 드로어 닫힘", page.is_visible("#decorPill") and not page.is_visible("#decorDrawer"))
    gtile = page.evaluate("""() => { const P = window.__porong; const tiles = P.T.tiles; const bs = P.T.buildings || []; const decs = P.T.decs || []; const nodes = P.T.nodes || {};
      const px = Math.floor(P.S.pos.x), py = Math.floor(P.S.pos.y);
      for (let rad = 0; rad < 14; rad++) for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
        const x = px + dx, y = py + dy; if (x < 1 || y < 1 || x >= 47 || y >= 47) continue;
        if (tiles[y * 48 + x] !== 'g') continue;
        if (bs.some(b => b.x === x && b.y === y)) continue;
        if (decs.some(d => d.x === x && d.y === y)) continue;
        if ((y * 48 + x) in nodes) continue;
        if ((P.T.decor || []).some(d => d.x === x && d.y === y)) continue;
        if (P.T.farm && ((y * 48 + x) in P.T.farm)) continue;
        return { x, y };
      } return null; }""")
    ok("꾸미기 놓을 수 있는 풀밭 타일 찾음", gtile is not None, str(gtile))
    if gtile:
        page.evaluate("""([x, y]) => { const P = window.__porong; const t = P.tileScreen(x, y, (P.T.heights[y * 48 + x] || 0)); P.setCamera(t.sx, t.sy, 1.7); }""", [gtile["x"], gtile["y"]])
        page.wait_for_timeout(380)
        dp = page.evaluate(f"window.__porong.centerOf({gtile['x']}, {gtile['y']})")
        page.mouse.click(dp["x"], dp["y"])
    placed = wait_js(page, "() => (window.__porong.T.decor || []).length >= 1", 4000)
    ok("풀밭 타일 톡 → 소품 배치 · '소품 배치' 목표 달성", placed and wait_js(page, "() => window.PorongTutorial.state.goals.decor_place === true", 3000))
    step5 = wait_js(page, "() => window.PorongTutorial.state.step === 4", 5000)
    ok("꾸미기 목표 완료 → 자동 다음 단계(5/7 · 요리 · 찻집)", step5 and "요리" in step_title(page), step_title(page))
    shot(page, "tut-05-step5-cook.png")

    # ---- ⑤ 요리: 열기 → 레시피 [🍳 요리] ----
    page.click("#btnCook"); page.wait_for_timeout(600)
    ok("🍳 요리 열기 → 요리 모달(#mCook) · 독으로 접힘 · '요리 열기' 목표",
       page.locator("#mCook.open").count() == 1 and page.locator("#ptDock:not(.hidden)").count() == 1
       and wait_js(page, "() => window.PorongTutorial.state.goals.cook_open === true", 3000))
    try:
        page.wait_for_selector(".rc-cook:not([disabled])", timeout=5000)
    except Exception:
        pass
    cook_btn = page.locator(".rc-cook:not([disabled])").count()
    ok("첫 완성 가능한 레시피 [🍳 요리] 버튼 있음", cook_btn > 0, str(cook_btn))
    if cook_btn > 0:
        page.locator(".rc-cook:not([disabled])").first.click()
    cooked = wait_js(page, "() => (window.__porong.S.me.cooking.cookedTotal || 0) > 0", 5000)
    ok("요리 만들기 → 요리 도감 등록 · '요리 만들기' 목표 달성", cooked and wait_js(page, "() => window.PorongTutorial.state.goals.cook_make === true", 3000))
    shot(page, "tut-05b-step5-cook-modal.png")
    step6 = wait_js(page, "() => window.PorongTutorial.state.step === 5", 5000)
    ok("요리 목표 완료 → 자동 다음 단계(6/7 · 주간 플리마켓) · 독 단계 표시 6/7",
       step6 and "플리마켓" in live_title(page) and page.inner_text("#ptdStep").strip() == "6/7", live_title(page) + " / " + page.inner_text("#ptdStep"))
    page.click("#mCook .x")
    wait_js(page, "() => !document.getElementById('ptGuide').classList.contains('hidden')", 2500)

    # ---- ⑥ 장터: 열기 → 다른 탭 구경 ----
    page.click("#btnFlea"); page.wait_for_timeout(500)
    ok("🛍️ 장터 열기 → 플리마켓 모달(#mFlea) · '장터 열기' 목표",
       page.locator("#mFlea.open").count() == 1 and wait_js(page, "() => window.PorongTutorial.state.goals.flea_open === true", 3000))
    page.click('#fleaTabs .tab[data-v3="fleatab:guide"]'); page.wait_for_timeout(350)
    ftab = page.evaluate("() => window.PorongV3UI.v3().fleaTab")
    ok("다른 탭(📜 안내) 눌러 구경 → '탭 구경' 목표 달성", ftab == "guide" and wait_js(page, "() => window.PorongTutorial.state.goals.flea_tab === true", 3000), str(ftab))
    shot(page, "tut-06-step6-flea.png")
    step7 = wait_js(page, "() => window.PorongTutorial.state.step === 6", 5000)
    ok("플리마켓 목표 완료 → 자동 다음 단계(7/7 · 마을 우체국 · 타임캡슐) · 독 단계 표시 7/7",
       step7 and "우체국" in live_title(page) and page.inner_text("#ptdStep").strip() == "7/7", live_title(page) + " / " + page.inner_text("#ptdStep"))
    page.click("#mFlea .x")
    wait_js(page, "() => !document.getElementById('ptGuide').classList.contains('hidden')", 2500)

    # ---- ⑦ 우체국: 열기 → 타임캡슐 탭 → 완료 ----
    page.click("#btnPost"); page.wait_for_timeout(500)
    ok("✉️ 우체국 열기 → 우체국 모달(#mPost) · '우체국 열기' 목표",
       page.locator("#mPost.open").count() == 1 and wait_js(page, "() => window.PorongTutorial.state.goals.post_open === true", 3000))
    page.click('#postTabs .tab[data-v3="posttab:capsule"]'); page.wait_for_timeout(350)
    ptab = page.evaluate("() => window.PorongV3UI.v3().postTab")
    ok("⏳ 타임캡슐 탭 눌러 보기 → '타임캡슐' 목표 달성", ptab == "capsule" and wait_js(page, "() => window.PorongTutorial.state.goals.post_capsule === true", 3000), str(ptab))
    shot(page, "tut-07-step7-post.png")
    done = wait_js(page, "() => window.PorongTutorial.done === true", 5000)
    st_done = page.evaluate("""() => ({ st: window.PorongTutorial.state, doneCard: window.PorongTutorial.doneCardOpen,
      dock: { vis: !document.getElementById('ptDock').classList.contains('hidden'), txt: document.getElementById('ptdTxt').textContent },
      store: JSON.parse(localStorage.getItem('porong_tour_v1') || 'null') })""")
    ok("7단계 모두 달성 → 튜토리얼 완료 · 수료 배지(badge) · localStorage 저장(done·badge·completedAt)",
       done and st_done["st"]["active"] is False and st_done["st"]["badge"] is True and st_done["st"]["skipped"] is False
       and st_done["store"]["done"] is True and st_done["store"]["badge"] is True and (st_done["store"].get("completedAt") or 0) > 0,
       json.dumps(st_done["st"], ensure_ascii=False)[:300])
    ok("모달이 열려 있는 동안에는 독에 '완료' 표시", st_done["doneCard"] and st_done["dock"]["vis"] and "수료" in st_done["dock"]["txt"], json.dumps(st_done["dock"], ensure_ascii=False))
    page.click("#mPost .x")
    wait_js(page, "() => !document.getElementById('ptGuide').classList.contains('hidden')", 2500)
    page.wait_for_timeout(350)
    card_done = page.evaluate("""() => { const g = document.getElementById('ptGuide'); const c = g.querySelector('.pt-card');
      return { vis: !g.classList.contains('hidden'), doneCls: c.classList.contains('pt-done-card'),
        title: document.getElementById('ptTitle').textContent, badge: document.getElementById('ptGoals').textContent.trim(),
        next: document.getElementById('ptNext').textContent.trim() }; }""")
    ok("모달을 닫으면 완료 카드 표시 — '🎉 튜토리얼 완료!' · '🎓 새내기 정원사 수료 도장' · [닫기]",
       card_done["vis"] and card_done["doneCls"] and "완료" in card_done["title"] and "수료 도장" in card_done["badge"] and "닫기" in card_done["next"],
       json.dumps(card_done, ensure_ascii=False))
    shot(page, "tut-08-done-card.png")
    page.click("#ptNext"); page.wait_for_timeout(300)
    ok("[닫기] → 완료 카드 닫힘", page.locator("#ptGuide.hidden").count() == 1)

    # ---- B. 새로고침 후 재표시 안 함 · 설정에 수료 표시 ----
    page.reload(wait_until="networkidle")
    page.wait_for_selector("#game:not(.hidden)", timeout=9000); page.wait_for_timeout(1200)
    after = page.evaluate("""() => ({ guide: document.getElementById('ptGuide').classList.contains('hidden'), dock: document.getElementById('ptDock').classList.contains('hidden'),
      old: !document.getElementById('tutorial').classList.contains('hidden'), st: window.PorongTutorial.state, store: JSON.parse(localStorage.getItem('porong_tour_v1') || 'null') })""")
    ok("완료 후 새로고침 → 토토 안내·새 튜토리얼 모두 다시 뜨지 않음 (진행 상태 유지)",
       after["guide"] and after["dock"] and not after["old"] and after["st"]["done"] and after["st"]["badge"] and after["store"]["done"] is True,
       json.dumps(after["st"], ensure_ascii=False)[:200])
    page.click("#btnSettings"); page.wait_for_timeout(450)
    page.evaluate("window.__porong.setSettingsTab('etc')"); page.wait_for_timeout(300)
    s_etc = page.evaluate("""() => { const c = document.getElementById('ptSetCard'); const b = document.getElementById('ptReplayBtn');
      const r = c ? c.getBoundingClientRect() : null;
      return { card: !!c, btn: b ? b.textContent.trim() : '', status: document.getElementById('ptSetStatus').textContent,
        vis: !!(r && r.width > 10 && r.height > 5) }; }""")
    ok("⚙️ 설정 > 기타 탭에 '🌱 튜토리얼' 카드 · '▶ 튜토리얼 다시 보기' 버튼 · 상태 '✓ 수료 완료 · 새내기 정원사'",
       s_etc["card"] and s_etc["vis"] and "다시 보기" in s_etc["btn"] and "수료" in s_etc["status"], json.dumps(s_etc, ensure_ascii=False))
    shot(page, "tut-09-settings-etc.png")
    page.click("#mSettings .x"); page.wait_for_timeout(250)

    ok("콘솔 에러 없음 (7단계 완주)", not errs, "; ".join(errs[:3]))
    ctx.close()


# ===========================================================================
# C. 건너뛰기 · 접기 · 설정 > 다시 보기 · 진행 저장/재개
# ===========================================================================
def part_skip_replay(browser):
    print("\n[C] 건너뛰기 · 접기/펼치기 · 설정 > 기타 > 다시 보기 · 진행 상태 저장/재개", flush=True)
    ctx, page, errs = new_page(browser, 915, 412, True)
    join_new(page, "튜토스킵")
    ok("자동 시작 (1/7)", start_tour(page) and "이동" in step_title(page))

    # 건너뛰기 ✕
    page.click("#ptSkip"); page.wait_for_timeout(350)
    sk = page.evaluate("""() => ({ guide: document.getElementById('ptGuide').classList.contains('hidden'),
      pillVis: !document.getElementById('ptPill').classList.contains('hidden'), pillTxt: document.getElementById('ptPill').textContent,
      st: window.PorongTutorial.state, store: JSON.parse(localStorage.getItem('porong_tour_v1') || 'null') })""")
    ok("[✕] 건너뛰기 → 카드 닫힘 · done·skipped 저장 · '설정 > 기타에서 다시 볼 수 있어요' 안내 필",
       sk["guide"] and sk["st"]["active"] is False and sk["st"]["done"] is True and sk["st"]["skipped"] is True
       and sk["store"]["skipped"] is True and sk["pillVis"] and "기타" in sk["pillTxt"], json.dumps(sk, ensure_ascii=False)[:300])
    shot(page, "tut-10-skipped-note.png")
    page.wait_for_timeout(4300)
    ok("안내 필은 잠시 뒤 사라짐", page.locator("#ptPill.hidden").count() == 1)

    # 설정 > 기타 > 다시 보기
    page.click("#btnSettings"); page.wait_for_timeout(450)
    page.click('#setTabs [data-stab="etc"]'); page.wait_for_timeout(300)
    s1 = page.evaluate("() => ({ status: document.getElementById('ptSetStatus').textContent, btn: document.getElementById('ptReplayBtn') ? document.getElementById('ptReplayBtn').textContent.trim() : '' })")
    ok("설정 > 기타: 상태 '건너뜀 …' · [▶ 튜토리얼 다시 보기] 버튼 보임", "건너뜀" in s1["status"] and "다시 보기" in s1["btn"], json.dumps(s1, ensure_ascii=False))
    page.click("#ptReplayBtn"); page.wait_for_timeout(500)
    rp = page.evaluate("""() => ({ settingsOpen: document.getElementById('mSettings').classList.contains('open'),
      guideVis: !document.getElementById('ptGuide').classList.contains('hidden'), title: document.getElementById('ptTitle').textContent,
      num: document.getElementById('ptNum').textContent, st: window.PorongTutorial.state, store: JSON.parse(localStorage.getItem('porong_tour_v1') || 'null') })""")
    ok("다시 보기 → 설정 닫히고 1단계부터 재시작 · localStorage 초기화(active·step 0·done false)",
       (not rp["settingsOpen"]) and rp["guideVis"] and "이동" in rp["title"] and rp["num"] == "1/7"
       and rp["st"]["active"] and rp["st"]["step"] == 0 and rp["st"]["done"] is False and rp["store"]["active"] is True and rp["store"]["done"] is False,
       json.dumps(rp["st"], ensure_ascii=False)[:200])

    # 수동 [다음 →] · 접기/펼치기 · 진행 저장
    page.click("#ptNext"); page.wait_for_timeout(350)
    s2 = page.evaluate("() => ({ title: document.getElementById('ptTitle').textContent, num: document.getElementById('ptNum').textContent, st: window.PorongTutorial.state, store: JSON.parse(localStorage.getItem('porong_tour_v1') || 'null') })")
    ok("[다음 →] 수동 진행 → 2/7 온실 화단 & 희귀 교배 · localStorage 에 step 1 저장",
       "온실" in s2["title"] and s2["num"] == "2/7" and s2["st"]["step"] == 1 and s2["st"]["goals"] == {} and s2["store"]["step"] == 1,
       json.dumps(s2["store"], ensure_ascii=False)[:200])
    page.click("#ptMin"); page.wait_for_timeout(300)
    c1 = page.evaluate("() => ({ guide: document.getElementById('ptGuide').classList.contains('hidden'), pill: !document.getElementById('ptPill').classList.contains('hidden'), txt: document.getElementById('ptPill').textContent, collapsed: window.PorongTutorial.state.collapsed })")
    ok("[▾] 접기 → 카드 대신 미니 필 '🌱 튜토리얼 2/7 ▸' · collapsed 저장", c1["guide"] and c1["pill"] and "2/7" in c1["txt"] and c1["collapsed"] is True, json.dumps(c1, ensure_ascii=False))
    page.click("#ptPill"); page.wait_for_timeout(300)
    ok("미니 필 클릭 → 카드 다시 펼침", page.locator("#ptGuide:not(.hidden)").count() == 1 and page.evaluate("window.PorongTutorial.state.collapsed") is False)

    # 새로고침 → 같은 단계로 재개
    page.reload(wait_until="networkidle")
    page.wait_for_selector("#game:not(.hidden)", timeout=9000)
    resumed = wait_js(page, "() => !document.getElementById('ptGuide').classList.contains('hidden')", 5000)
    rs = page.evaluate("() => ({ title: document.getElementById('ptTitle').textContent, num: document.getElementById('ptNum').textContent, st: window.PorongTutorial.state, old: !document.getElementById('tutorial').classList.contains('hidden') })")
    ok("새로고침 → 2/7 온실 단계부터 그대로 재개 (처음부터 다시 하지 않음 · 토토 안내 반복 없음)",
       resumed and rs["st"]["active"] and rs["st"]["step"] == 1 and "온실" in rs["title"] and rs["num"] == "2/7" and not rs["old"],
       json.dumps(rs["st"], ensure_ascii=False)[:200])
    ok("콘솔 에러 없음 (건너뛰기·다시 보기)", not errs, "; ".join(errs[:3]))
    ctx.close()


# ===========================================================================
# D. 비차단 · 레이아웃 (915×412 · 412×915 · 1280×800)
# ===========================================================================
AUDIT_TUTORIAL_JS = r"""(root) => {
  const shown = (el) => { const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false; const r = el.getBoundingClientRect(); return r.width > 0.5 && r.height > 0.5; };
  const issues = [];
  const walk = (el) => {
    for (const c of el.children) {
      if (!shown(c)) continue;
      const cs = getComputedStyle(c);
      const hasTxt = (c.innerText || '').trim().length > 0;
      if (hasTxt) {
        if ((cs.overflowX === 'hidden' || cs.overflowX === 'clip') && c.scrollWidth > c.clientWidth + 1) issues.push('clipX ' + (c.id || c.className) + ' ' + c.scrollWidth + '>' + c.clientWidth);
        if ((cs.overflowY === 'hidden' || cs.overflowY === 'clip') && c.scrollHeight > c.clientHeight + 1) issues.push('clipY ' + (c.id || c.className) + ' ' + c.scrollHeight + '>' + c.clientHeight);
        if (cs.textOverflow === 'ellipsis' && c.scrollWidth > c.clientWidth + 1) issues.push('ellipsis ' + (c.id || c.className) + ' ' + c.scrollWidth + '>' + c.clientWidth);
      }
      walk(c);
    }
  };
  const r = document.querySelector(root);
  if (!r) return ['no-root'];
  if (r.scrollWidth > r.clientWidth + 1 || r.scrollHeight > r.clientHeight + 1) issues.push('rootOverflow ' + r.scrollWidth + '>' + r.clientWidth + ' / ' + r.scrollHeight + '>' + r.clientHeight);
  walk(r);
  return issues;
}"""

LAYOUT_JS = r"""() => {
  const P = window.__porong; const sb = P.stageBox();
  const rect = (sel) => { const el = document.querySelector(sel); if (!el) return null; const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden') return null; const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return null;
    const a = P.viewportToLocal(r.left, r.top), b = P.viewportToLocal(r.right, r.bottom);
    const l = Math.min(a.x, b.x), t = Math.min(a.y, b.y), rr = Math.max(a.x, b.x), bb = Math.max(a.y, b.y);
    return { l, t, r: rr, b: bb, w: rr - l, h: bb - t }; };
  const ov = (a, b) => { if (!a || !b) return 0; const dx = Math.min(a.r, b.r) - Math.max(a.l, b.l); const dy = Math.min(a.b, b.b) - Math.max(a.t, b.t); return Math.max(0, dx) * Math.max(0, dy); };
  const card = rect('#ptGuide .pt-card');
  const huds = {};
  for (const sel of ['#topLeft', '#topActions', '#leftActions', '#v3Actions', '#btnHarvest', '#zoomCtl']) huds[sel] = rect(sel);
  const overlaps = {};
  for (const sel of Object.keys(huds)) { const a = ov(card, huds[sel]); if (a > 0) overlaps[sel] = Math.round(a); }
  const inStage = (r) => !!r && r.l >= -0.5 && r.t >= -0.5 && r.r <= sb.width + 0.5 && r.b <= sb.height + 0.5;
  const hit = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(e && (e === el || el.contains(e) || e.closest(sel) === el)); };
  const csG = getComputedStyle(document.getElementById('ptGuide'));
  const csC = getComputedStyle(document.querySelector('#ptGuide .pt-card'));
  const csN = getComputedStyle(document.getElementById('ptNext'));
  const dock = rect('#ptDock');
  const dtx = document.getElementById('ptdTxt');
  return { sw: sb.width, sh: sb.height, card, huds, overlaps, inStage: inStage(card),
    pe: { guide: csG.pointerEvents, card: csC.pointerEvents, next: csN.pointerEvents },
    hit: { harvest: hit('#btnHarvest'), decor: hit('#btnDecor'), cook: hit('#btnCook'), settings: hit('#btnSettings'), post: hit('#btnPost') },
    dock, dockInStage: inStage(dock), dockCls: document.getElementById('ptDock').className,
    dockTxtClip: dtx ? dtx.scrollWidth > dtx.clientWidth + 1 : null,
    dockTxt: dtx ? dtx.textContent : '',
    guideHidden: document.getElementById('ptGuide').classList.contains('hidden') };
}"""


def part_layout(browser):
    print("\n[D] 비차단 · 레이아웃 (915×412 · 412×915 · 1280×800)", flush=True)
    vps = [(915, 412, "915x412", True), (412, 915, "412x915", True), (1280, 800, "1280x800", False)]
    for (w, h, tag, mob) in vps:
        ctx, page, errs = new_page(browser, w, h, mob)
        join_new(page, "배치" + tag[0:3])
        started = start_tour(page)
        page.wait_for_timeout(300)
        ok(f"{tag}: 튜토리얼 카드 자동 시작", started)
        # 7단계 전부: 카드가 HUD 를 가리지 않고 화면 안에 들어오며 글자가 잘리지 않는다
        bad = []
        for i in range(7):
            page.evaluate("(i) => window.PorongTutorial.goto(i)", i)
            page.wait_for_timeout(180)
            lay = page.evaluate(LAYOUT_JS)
            iss = page.evaluate(AUDIT_TUTORIAL_JS, "#ptGuide")
            if lay["overlaps"]: bad.append({"step": i, "overlap": lay["overlaps"]})
            if not lay["inStage"]: bad.append({"step": i, "out": lay["card"]})
            if iss: bad.append({"step": i, "clip": iss})
            if not (lay["pe"]["guide"] == "none" and lay["pe"]["card"] == "none" and lay["pe"]["next"] == "auto"): bad.append({"step": i, "pe": lay["pe"]})
            if not all(lay["hit"].values()): bad.append({"step": i, "hit": lay["hit"]})
            if i == 0:
                shot(page, f"tut-layout-{tag}-step1.png")
        ok(f"{tag}: 7단계 카드 모두 화면 안 · 상단/좌하단/우하단 HUD 와 겹침 0 · 글자 잘림 0 · 비차단(pointer-events none, 버튼만 auto)",
           len(bad) == 0, json.dumps(bad[:3], ensure_ascii=False)[:500])
        lay0 = page.evaluate(LAYOUT_JS)
        ok(f"{tag}: HUD 버튼(온실·꾸미기·요리·설정·우체국) 중심 클릭 판정이 모두 버튼 자신이 맞음(가이드가 안 가림)",
           all(lay0["hit"].values()), json.dumps(lay0["hit"]))

        # 모달 열림 → 슬림 독: 7단계 모두 독 텍스트 잘림 없음 · 화면 안
        page.evaluate("window.__porong.openGreenhouse()"); page.wait_for_timeout(450)
        dbad = []
        for i in range(7):
            page.evaluate("(i) => window.PorongTutorial.goto(i)", i)
            page.wait_for_timeout(160)
            lay = page.evaluate(LAYOUT_JS)
            iss = page.evaluate(AUDIT_TUTORIAL_JS, "#ptDock")
            if not (lay["dock"] and lay["dockInStage"] and "pt-pos-top" in lay["dockCls"] and lay["guideHidden"]): dbad.append({"step": i, "dock": lay["dock"], "cls": lay["dockCls"]})
            if lay["dockTxtClip"]: dbad.append({"step": i, "clip": lay["dockTxt"]})
            if iss: dbad.append({"step": i, "audit": iss})
            if i == 1:
                shot(page, f"tut-layout-{tag}-dock.png")
        ok(f"{tag}: 모달이 열리면 가이드는 상단 슬림 독으로 접힘 — 7단계 모두 화면 안 · 문구 잘림 0",
           len(dbad) == 0, json.dumps(dbad[:3], ensure_ascii=False)[:500])
        if tag == "915x412":
            page.evaluate("() => window.PorongTutorial.goto(1)"); page.wait_for_timeout(200)
            shot(page, "tut-layout-915x412-dock-step2.png")
        page.click("#mGreenhouse .x"); page.wait_for_timeout(300)

        # 좌측 드로어 열림 → 독 우측 상단
        if tag != "412x915":
            page.click("#btnDecor"); page.wait_for_timeout(450)
            lay2 = page.evaluate(LAYOUT_JS)
            ok(f"{tag}: 꾸미기 드로어가 열리면 독은 좌측 드로어와 겹치지 않는 우측 상단(overlap 0)",
               lay2["dock"] is not None and "pt-pos-tr" in lay2["dockCls"], json.dumps({"dock": lay2["dock"], "cls": lay2["dockCls"]}))
            if tag == "1280x800":
                shot(page, "tut-layout-1280x800-dock-decor.png")
            page.click("#btnDecor"); page.wait_for_timeout(300)

        # 설정 > 기타 카드 (감사)
        page.click("#btnSettings"); page.wait_for_timeout(450)
        page.click('#setTabs [data-stab="etc"]'); page.wait_for_timeout(300)
        set_audit = page.evaluate("""() => { const el = document.getElementById('ptSetCard'); if (!el) return ['no-card'];
          const pane = document.querySelector('#mSettings [data-pane="etc"]'); const pr = pane.getBoundingClientRect(); const r = el.getBoundingClientRect();
          const out = []; if (r.left < pr.left - 1 || r.right > pr.right + 1) out.push('card-outside-pane ' + Math.round(r.left) + ',' + Math.round(r.right) + ' vs ' + Math.round(pr.left) + ',' + Math.round(pr.right));
          const b = document.getElementById('ptReplayBtn'); const br = b.getBoundingClientRect();
          if (br.right > pr.right + 1) out.push('btn-outside ' + Math.round(br.right) + '>' + Math.round(pr.right));
          if (b.scrollWidth > b.clientWidth + 1) out.push('btn-clip');
          return out; }""")
        ok(f"{tag}: 설정 > 기타의 '🌱 튜토리얼' 카드가 패널 밖으로 넘치거나 버튼이 잘리지 않음", len(set_audit) == 0, json.dumps(set_audit, ensure_ascii=False))
        if tag == "1280x800":
            shot(page, "tut-layout-1280x800-settings-etc.png")
        page.click("#mSettings .x"); page.wait_for_timeout(200)

        ok(f"{tag}: 콘솔 에러 없음", not errs, "; ".join(errs[:3]))
        ctx.close()


def main():
    print("=== 포롱 온실 마을 · 신규 유저 튜토리얼 UI 검수 ===", flush=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox"])
        part_complete(browser)
        part_skip_replay(browser)
        part_layout(browser)
        browser.close()
    passed = sum(1 for r in results if r[0])
    failed = [r for r in results if not r[0]]
    print(f"\n결과: {passed} 통과 / {len(failed)} 실패  ({time.time() - T0:.1f}s)", flush=True)
    for name, _, detail in failed:
        print(f"  ✗ {name} — {detail[:300]}")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
