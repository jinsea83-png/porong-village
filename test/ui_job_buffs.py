"""포롱 온실 마을 — 12종 직업 · 히든 레어 캐릭터 전용 패시브 버프 UI 검수 (Playwright)
- 로비(#lobbyJobChip 주변) · 내 캐릭터(#mMe) · 설정 프로필 탭(#mSettings)에
  직업 버프 1줄 + (레어 외형이면) 레어 전용 버프 1줄이 서버 문구와 일치하게 보이는지
- 915×412 가로 · 412×915 세로(회전 꺼짐 + 강제 가로 회전) · 1280×800 태블릿에서
  텍스트 넘침 0 · 설정 프로필 탭 스크롤 0px · 내 캐릭터 카드 스크롤 0px
- 탐험가 이동 속도 배율(클라이언트) · 요리 판매 버튼(허브 요리사 +15% 표시·실제 지급)
실행 예:
  (서버) PORT=4333 DATA_DIR=/tmp/porong-jb-ui NPC_TEST_HOOKS=1 NPC_APPROACH_SEC=99999 \\
         NPC_FIRST_APPROACH_SEC=99999 NPC_PROACTIVE_SEC=99999 FLEA_FORCE_OPEN=1 node server.js
  (검수) BASE=http://127.0.0.1:4333 python3 test/ui_job_buffs.py
스크린샷: 환경변수 SHOT_DIR (기본 ../job-buffs-shots)
"""
import json
import os
import sys
import time
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:4333")
SHOT_DIR = os.environ.get("SHOT_DIR", os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "job-buffs-shots")))
os.makedirs(SHOT_DIR, exist_ok=True)
results = []
T0 = time.time()

def ok(name, cond, detail=""):
    results.append((bool(cond), name, detail))
    print(("  ✓ " if cond else "  ✗ ") + name + ("" if cond else (" — " + str(detail))), flush=True)

PORTRAIT_INIT = """
(() => {
  const _toggle = DOMTokenList.prototype.toggle;
  DOMTokenList.prototype.toggle = function (tok, force) {
    if (tok === 'forced-landscape') return false;
    return _toggle.call(this, tok, force);
  };
})();
"""

def set_profile(pg, nick, job, style):
    prof = json.dumps({"nick": nick, "job": job, "style": style, "avatar": {"skin": 0, "outfit": 0, "hat": 0}, "room": ""})
    pg.evaluate("(v) => { try { localStorage.setItem('porong_profile', v); localStorage.removeItem('porong_token'); } catch(e){} }", prof)

def to_lobby(pg, nick, job, style):
    pg.goto(BASE + "/", wait_until="networkidle")
    pg.wait_for_timeout(350)
    set_profile(pg, nick, job, style)
    pg.reload(wait_until="networkidle")
    pg.wait_for_timeout(450)
    pg.click("#splashStart")
    pg.wait_for_timeout(350)

def enter_game(pg, nick, job, style):
    to_lobby(pg, nick, job, style)
    pg.click("#joinBtn")
    pg.wait_for_selector("#game:not(.hidden)", timeout=9000)
    pg.wait_for_timeout(1000)
    if pg.locator("#tutorial").is_visible():
        pg.click("#tutSkip")
        pg.wait_for_timeout(350)
    # 토스트가 사라진 뒤 스크린샷
    pg.wait_for_timeout(2100)

def line_info(pg, sel):
    return pg.evaluate("""(sel) => {
      const e = document.querySelector(sel);
      if (!e) return null;
      const ls = [...e.querySelectorAll('.jb-line')].map(x => ({
        text: (x.innerText || '').replace(/\\s+/g, ' ').trim(), kind: x.dataset.kind, key: x.dataset.key,
        sw: x.scrollWidth, cw: x.clientWidth, sh: x.scrollHeight, ch: x.clientHeight,
        rect: (() => { const r = x.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; })()
      }));
      const r = e.getBoundingClientRect();
      return { n: ls.length, lines: ls, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)], sw: e.scrollWidth, cw: e.clientWidth };
    }""", sel)

def over(pg, sel):
    return pg.evaluate("""(sel) => { const e = document.querySelector(sel); if (!e) return null; return [e.scrollWidth, e.clientWidth, e.scrollHeight, e.clientHeight]; }""", sel)

def shot(pg, name):
    pg.screenshot(path=os.path.join(SHOT_DIR, name))

def run_viewport(browser, tag, vp, mobile, touch, portrait=False, style="starlight_knight", job="온실 관리인"):
    label = f"{tag}"
    print(f"\n[{label}] {vp['width']}×{vp['height']} · {job} + {style}", flush=True)
    ctx = browser.new_context(viewport=vp, is_mobile=mobile, has_touch=touch, locale="ko-KR")
    if portrait:
        ctx.add_init_script(PORTRAIT_INIT)
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    meta = pg.request.get(BASE + "/api/meta").json()
    JB = meta["jobBuffs"]
    jobMeta = next(j for j in JB["jobs"] if j["key"] == job)
    rareMeta = next(r for r in JB["rare"] if r["key"] == style)

    to_lobby(pg, "버프" + tag[:5], job, style)
    if portrait:
        pg.evaluate("document.documentElement.classList.remove('forced-landscape')")
        pg.wait_for_timeout(250)
    li = line_info(pg, "#lobbyJobBuff")
    chip = pg.evaluate("""() => { const c = document.getElementById('lobbyJobChip'); const r = c.getBoundingClientRect(); return { job: document.getElementById('lobbyJob').innerText, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] }; }""")
    shot(pg, f"lobby-{tag}.png")
    ok(f"{label}: 로비 #lobbyJobChip 옆·아래에 직업 버프 1줄 + 레어 캐릭터 버프 1줄 = 2줄 (서버 문구 일치)",
       li and li["n"] == 2 and li["lines"][0]["kind"] == "job" and li["lines"][0]["text"] == jobMeta["text"] and li["lines"][0]["key"] == job
       and li["lines"][1]["kind"] == "rare" and li["lines"][1]["text"] == rareMeta["text"] and li["lines"][1]["key"] == style
       and chip["job"] == job,
       json.dumps({"lines": li and [x["text"] for x in li["lines"]], "chip": chip}, ensure_ascii=False))
    ok(f"{label}: 로비 버프 문구 넘침 없음 (줄 너비/높이 · 컨테이너 가로)",
       li and all(x["sw"] <= x["cw"] + 1 and x["sh"] <= x["ch"] + 2 for x in li["lines"]) and li["sw"] <= li["cw"] + 1,
       json.dumps(li and {"lines": [[x["sw"], x["cw"], x["sh"], x["ch"]] for x in li["lines"]], "box": [li["sw"], li["cw"]]}))

    pg.click("#joinBtn")
    pg.wait_for_selector("#game:not(.hidden)", timeout=9000)
    pg.wait_for_timeout(1200)
    if pg.locator("#tutorial").is_visible():
        pg.click("#tutSkip"); pg.wait_for_timeout(400)
    pg.wait_for_timeout(2300)

    # 내 캐릭터 팝업
    pg.evaluate("window.__porong.openMePopup()"); pg.wait_for_timeout(450)
    mi = line_info(pg, "#meJobBuff")
    shot(pg, f"mMe-{tag}.png")
    ok(f"{label}: 내 캐릭터(#mMe) — 직업 버프 + 레어 버프 2줄 (서버 문구 일치)",
       mi and mi["n"] == 2 and mi["lines"][0]["text"] == jobMeta["text"] and mi["lines"][1]["text"] == rareMeta["text"],
       json.dumps(mi and [x["text"] for x in mi["lines"]], ensure_ascii=False))
    mbody = over(pg, "#mMe .mbody")
    ok(f"{label}: 내 캐릭터 카드 본문 스크롤 0px · 버프 문구 넘침 없음",
       mi and mbody and mbody[2] <= mbody[3] + 1 and mbody[0] <= mbody[1] + 1
       and all(x["sw"] <= x["cw"] + 1 and x["sh"] <= x["ch"] + 2 for x in mi["lines"]),
       json.dumps({"mbody": mbody, "lines": mi and [[x["sw"], x["cw"], x["sh"], x["ch"]] for x in mi["lines"]]}))
    pg.click("#mMe .x"); pg.wait_for_timeout(250)

    # 설정 프로필·외형 탭
    pg.evaluate("window.__porong.openSettings(); window.__porong.setSettingsTab('profile')"); pg.wait_for_timeout(450)
    si = line_info(pg, "#setJobBuff")
    shot(pg, f"settings-{tag}.png")
    pane = over(pg, "#mSettings [data-pane='profile']")
    body = over(pg, "#mSettings .mbody.cmp-settings")
    ok(f"{label}: 설정 프로필 탭 — 직업 버프 + 레어 버프 2줄 (서버 문구 일치)",
       si and si["n"] == 2 and si["lines"][0]["text"] == jobMeta["text"] and si["lines"][1]["text"] == rareMeta["text"],
       json.dumps(si and [x["text"] for x in si["lines"]], ensure_ascii=False))
    ok(f"{label}: 설정 프로필 탭 스크롤 0px (패널 scrollHeight=clientHeight) · 가로 넘침 0 · 버프 문구 넘침 없음",
       pane and body and pane[2] <= pane[3] + 1 and pane[0] <= pane[1] + 1 and body[2] <= body[3] + 1 and body[0] <= body[1] + 1
       and all(x["sw"] <= x["cw"] + 1 and x["sh"] <= x["ch"] + 2 for x in si["lines"]),
       json.dumps({"pane": pane, "body": body, "lines": si and [[x["sw"], x["cw"], x["sh"], x["ch"]] for x in si["lines"]]}))
    ok(f"{label}: 콘솔·페이지 에러 없음", not errs, "; ".join(errs[:3]))
    ctx.close()

def run_normal_style(browser):
    print("\n[1280×800] 일반 외형(직업 버프 1줄만) · 탐험가 이동속도 · 요리 판매 버튼", flush=True)
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, locale="ko-KR")
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    meta = pg.request.get(BASE + "/api/meta").json()
    JB = meta["jobBuffs"]
    jobMeta = next(j for j in JB["jobs"] if j["key"] == "탐험가")
    to_lobby(pg, "일반탐험", "탐험가", "fox")
    li = line_info(pg, "#lobbyJobBuff")
    ok("로비(일반 외형): 직업 버프 1줄만 (레어 버프 없음) · 탐험가 이동 속도 +12% 문구",
       li and li["n"] == 1 and li["lines"][0]["kind"] == "job" and li["lines"][0]["text"] == jobMeta["text"] and "이동 속도 +12%" in li["lines"][0]["text"],
       json.dumps(li, ensure_ascii=False))
    ok("클라이언트: 탐험가 이동 속도 배율 ×1.12 · 다른 직업 ×1.0",
       pg.evaluate("window.PorongJobBuffs.moveSpeedMul({job:'탐험가'}) === 1.12 && window.PorongJobBuffs.moveSpeedMul({job:'정원사'}) === 1"),
       str(pg.evaluate("window.PorongJobBuffs.moveSpeedMul({job:'탐험가'})")))
    pg.click("#joinBtn"); pg.wait_for_selector("#game:not(.hidden)", timeout=9000); pg.wait_for_timeout(1200)
    if pg.locator("#tutorial").is_visible():
        pg.click("#tutSkip"); pg.wait_for_timeout(400)
    pg.wait_for_timeout(2200)
    ok("게임 중 내 캐릭터 버프 배율: 탐험가 ×1.12 적용",
       pg.evaluate("(() => { const S = window.__porong.S; return !!(S.me && window.PorongJobBuffs.moveSpeedMul(S.me) === 1.12); })()"), "")
    pg.evaluate("window.__porong.openMePopup()"); pg.wait_for_timeout(400)
    mi = line_info(pg, "#meJobBuff")
    ok("내 캐릭터(일반 외형): 직업 버프 1줄만", mi and mi["n"] == 1 and mi["lines"][0]["text"] == jobMeta["text"], json.dumps(mi and [x["text"] for x in mi["lines"]], ensure_ascii=False))
    pg.click("#mMe .x"); pg.wait_for_timeout(250)
    pg.evaluate("window.__porong.openSettings(); window.__porong.setSettingsTab('profile')"); pg.wait_for_timeout(400)
    si = line_info(pg, "#setJobBuff")
    ok("설정 프로필(일반 외형): 직업 버프 1줄만", si and si["n"] == 1 and si["lines"][0]["text"] == jobMeta["text"], json.dumps(si and [x["text"] for x in si["lines"]], ensure_ascii=False))
    ok("콘솔·페이지 에러 없음(일반 외형)", not errs, "; ".join(errs[:3]))
    ctx.close()

def run_cook_sell_ui(browser):
    print("\n[1280×800] 허브 요리사 요리 판매 버튼(진열 보관함) · +15% 가격 표시·실제 지급", flush=True)
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, locale="ko-KR")
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    enter_game(pg, "요리사검수", "허브 요리사", "traveler")
    if not pg.evaluate("window.__PORONG_PHASE11__ === true"):
        print("  (건너뜀: PHASE11_ENABLED=false — 요리 보관함 판매 UI 숨김 상태. 켜서 검수하려면 PHASE11_ENABLED=1)", flush=True)
        ctx.close(); return
    pg.click("#btnCook"); pg.wait_for_timeout(500)
    pg.locator("#cookBody .rc-cook:not([disabled])").first.click(); pg.wait_for_timeout(700)
    pg.click('#cookTabs [data-v3="cooktab:pantry"]'); pg.wait_for_timeout(400)
    sell = pg.locator("#cookBody .rc-sell")
    ok("요리 보관함: 판매 버튼(.rc-sell) 표시 · 허브 요리사 +15% 가격(기본 120 → 138) 표시",
       sell.count() == 1 and "138" in (sell.first.inner_text() or ""), f"n={sell.count()} txt={sell.first.inner_text() if sell.count() else ''}")
    shot(pg, "cook-pantry-sell-1280x800.png")
    coins0 = pg.evaluate("window.__porong.S.me.coins")
    sell.first.click(); pg.wait_for_timeout(700)
    coins1 = pg.evaluate("window.__porong.S.me.coins")
    dish = pg.evaluate("Object.values(window.__porong.S.me.cooking.dishes || {}).reduce((a,b)=>a+b,0)")
    ok("요리 판매 클릭 → 코인 +138 지급(허브 요리사 +15%) · 보관함에서 제거", coins1 - coins0 == 138 and dish == 0, f"{coins0}->{coins1}, dish={dish}")
    ok("콘솔·페이지 에러 없음(요리 판매)", not errs, "; ".join(errs[:3]))
    ctx.close()

def main():
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--no-sandbox"])
        run_viewport(b, "915x412", {"width": 915, "height": 412}, True, True)
        run_viewport(b, "412x915", {"width": 412, "height": 915}, True, True, portrait=True)
        run_viewport(b, "412x915-rotated", {"width": 412, "height": 915}, True, True, portrait=False)
        run_viewport(b, "1280x800", {"width": 1280, "height": 800}, False, False)
        run_normal_style(b)
        run_cook_sell_ui(b)
        b.close()
    fails = [r for r in results if not r[0]]
    print(f"\n=== 직업·레어 버프 UI 검수: {len(results)-len(fails)} 통과 / {len(fails)} 실패 · {time.time()-T0:.1f}s · 스크린샷 {SHOT_DIR} ===", flush=True)
    sys.exit(0 if not fails else 1)

if __name__ == "__main__":
    main()
