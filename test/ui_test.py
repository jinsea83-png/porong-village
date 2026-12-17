"""포롱 온실 마을 — 로컬 UI/터치/줌·팬/가로모드 검수 (Playwright)
- 뷰포트: 폰 세로 2종(360×800, 412×915) + 태블릿 2종(768×1024, 1024×768) + 폰 가로 2종(915×412, 844×390)
- 자유 입장(닉네임·캐릭터 외형 7종·관계 태그 선택) · 전체 화면 24×24 캔버스
- 줌(+/-/전체·휠·핀치) & 드래그 팬 & 줌인 상태 타일 탭 · 접이식 메뉴(공사/참여자/채팅/감정) · ⚙️ 설정 모달
- 캐릭터 색 변경 시 실루엣 밖 번짐 없음(알파 마스크 동일 검사)
- 3인 실시간 · 소식꾼 · 세로 폰 회전 안내 배너
"""
import json
import os
import sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:4322")
OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "browser", "porong"))
os.makedirs(OUT, exist_ok=True)

results = []
def ok(name, cond, detail=""):
    results.append(("PASS" if cond else "FAIL", name, detail))

def new_context(browser, w, h):
    ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=2,
                              is_mobile=(w < 700 or h < 600), has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    return ctx, page, errors

def join_as(page, nick, style, tag, rel=None, room="PORONG-HOME"):
    page.goto(BASE, wait_until="networkidle")
    page.wait_for_timeout(400)
    page.fill("#roomCode", room)
    page.fill("#nickInput", nick)
    page.click(f'.style-card[data-style="{style}"]')
    if rel:
        page.click(f'.rel-chip[data-rel="{rel}"]')
    with page.expect_response(lambda r: "/api/join" in r.url) as resp:
        page.click("#joinBtn")
    r = resp.value
    if r.status != 200:
        raise RuntimeError(f"join {nick} failed: {r.status} {r.text()}")
    page.wait_for_selector("#game:not(.hidden)", timeout=8000)
    page.wait_for_timeout(800)

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        all_errors = {}

        # ---------- 1) 뷰포트별 로비/캔버스/테마 ----------
        viewports = [
            (360, 800, "phone360"), (412, 915, "phone412"),
            (768, 1024, "tablet768"), (1024, 768, "tablet1024"),
            (915, 412, "land915"), (844, 390, "land844"),
        ]
        for (w, h, name) in viewports:
            ctx, page, errors = new_context(browser, w, h)
            page.goto(BASE, wait_until="networkidle")
            page.wait_for_timeout(500)
            page.screenshot(path=os.path.join(OUT, f"{name}-join.png"), full_page=False)
            ok(f"{name}: 입장 화면 렌더(#joinBtn)", page.is_visible("#joinBtn"))
            ok(f"{name}: 캐릭터 외형 7종 카드", page.locator("#styleGrid .style-card").count() == 7,
               str(page.locator("#styleGrid .style-card").count()))
            ok(f"{name}: 관계 태그 선택사항·기본 '설정 안 함'",
               page.inner_text('#relChips .rel-chip.on').strip() == "설정 안 함",
               page.inner_text('#relChips .rel-chip.on'))
            ok(f"{name}: 가족 역할·어린이 모드 항목 없음",
               page.locator("text=어린이 모드").count() == 0 and page.locator("text=아빠").count() == 0 and page.locator("text=엄마").count() == 0)
            overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
            ok(f"{name}: 로비 가로 스크롤 없음", not overflow,
               str(page.evaluate("[document.documentElement.scrollWidth, window.innerWidth]")))
            if w > h and h <= 600:
                ok(f"{name}: 가로 로비는 스크롤 없이 한 화면",
                   page.evaluate("document.querySelector('.join').scrollHeight <= window.innerHeight + 1"),
                   str(page.evaluate("[document.querySelector('.join').scrollHeight, window.innerHeight]")))

            join_as(page, f"테스터{w}", "slime" if w % 2 else "fox", name, rel="친구", room="VIEWPORT-TEST")
            page.wait_for_timeout(700)
            page.screenshot(path=os.path.join(OUT, f"{name}-game.png"))
            box = page.locator("#world").bounding_box()
            ok(f"{name}: 캔버스가 화면 전체를 채움",
               box and abs(box["width"] - w) <= 1 and abs(box["height"] - h) <= 1, json.dumps(box))
            # 페이지 스크롤 없음
            ok(f"{name}: 세로 스크롤 없음",
               page.evaluate("document.documentElement.scrollHeight <= window.innerHeight + 1 && document.documentElement.scrollWidth <= window.innerWidth + 1"))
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
            ok(f"{name}: ＋/－/전체 줌 버튼", z1 > z and z2 < z1 and abs(z2 - z) < 0.02 and 0.4 <= z3 <= 1.7,
               f"{z:.2f}→{z1:.2f}→{z2:.2f}→{z3:.2f}")

            # 테마 3종 (⚙️ 설정 모달 안)
            for theme in ["cba", "cbb", "default"]:
                page.click("#btnSettings"); page.wait_for_timeout(250)
                page.click(f'#themeGrid .theme-card[data-theme="{theme}"]')
                page.wait_for_timeout(300)
                body_theme = page.evaluate("document.body.dataset.theme")
                ok(f"{name}: 테마 {theme} 적용", body_theme == theme, body_theme)
                if theme == "default" and w in (915, 412):
                    page.screenshot(path=os.path.join(OUT, f"{name}-theme-modal.png"))
                page.click("#mSettings .x"); page.wait_for_timeout(200)

            all_errors[name] = errors
            ctx.close()

        # ---------- 2) 줌·팬·핀치·탭 판정 (폰 가로 915×412) ----------
        ctx, page, errs = new_context(browser, 915, 412)
        join_as(page, "줌테스터", "mushroom", "zoom", rel="동료", room="ZOOM-TEST")
        page.wait_for_timeout(500)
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
        ok("최소 줌 0.45× 하한", abs(page.evaluate("window.__porong.S.zoom") - 0.45) < 0.01, str(page.evaluate("window.__porong.S.zoom")))

        # 드래그 팬 (한 손가락) — 이때 타일 선택이 일어나면 안 된다
        page.evaluate("window.__porong.fit(); window.__porong.setCamera(410, 260, 1.7); window.__porong.S.blockSel = null")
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
        page.click('#toolWrap .tool[data-op="path"]'); page.wait_for_timeout(150)
        # 카메라 중심(온실·플레이어 근처)에 보이는 타일 (11,14)
        vis_tile = page.evaluate("""() => {
          const P = window.__porong;
          const r = document.getElementById('world').getBoundingClientRect();
          for (let ty = 8; ty < 18; ty++) for (let tx = 8; tx < 18; tx++) {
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
        ok("탭 후 공사 실행 버튼 표시", page.is_visible("#btnApply"))
        page.screenshot(path=os.path.join(OUT, "zoom-tap-block.png"))
        # 드래그는 선택으로 처리되지 않음 (블록 선택 초기화 후)
        page.evaluate("window.__porong.S.blockSel = null; document.getElementById('btnApply').hidden = true")
        page.mouse.move(450, 200); page.mouse.down(); page.mouse.move(400, 180, steps=5); page.mouse.up()
        page.wait_for_timeout(200)
        ok("드래그는 타일 탭으로 처리되지 않음", page.evaluate("window.__porong.S.blockSel") is None)
        page.click("#btnBuild"); page.wait_for_timeout(150)

        # 접이식 패널: 다시 누르면 닫힘, 다른 버튼 열면 이전 닫힘, 바깥 탭하면 닫힘
        page.click("#btnEmote"); page.wait_for_timeout(150)
        ok("😊 감정 팝오버 펼침", page.evaluate("document.getElementById('emoteBar').classList.contains('open')"))
        ok("다른 버튼 열면 이전 패널 닫힘", not page.evaluate("document.getElementById('buildDrawer').classList.contains('open')"))
        page.click("#btnEmote"); page.wait_for_timeout(150)
        ok("같은 버튼 다시 누르면 닫힘", not page.evaluate("document.getElementById('emoteBar').classList.contains('open')"))
        page.click("#btnChat"); page.wait_for_timeout(200)
        ok("💬 채팅 드로어 펼침", page.evaluate("document.getElementById('chatDock').classList.contains('open')"))
        page.click("#btnPeople"); page.wait_for_timeout(200)
        ok("👥 참여자 드로어 펼침+채팅 닫힘",
           page.evaluate("document.getElementById('peopleDrawer').classList.contains('open') && !document.getElementById('chatDock').classList.contains('open')"))
        ok("참여자 목록에 관계 배지 표시", page.locator("#peopleList .rel-badge").count() == 1, str(page.locator("#peopleList .rel-badge").count()))
        ok("관계 배지 내용 '동료'", "동료" in page.inner_text("#peopleList"))
        page.mouse.click(450, 220); page.wait_for_timeout(150)
        ok("캔버스 바깥 탭 → 드로어 닫힘", not page.evaluate("document.getElementById('peopleDrawer').classList.contains('open')"))

        # ⚙️ 설정 모달: 어린이/취침 관련 항목 없음, 관계 편집·테마 3종
        page.click("#btnSettings"); page.wait_for_timeout(300)
        html = page.inner_text("#mSettings")
        ok("설정 모달에 셧다운/어린이/취침/부모확인 없음",
           all(k not in html for k in ["어린이", "취침", "부모", "종료 시각", "이용 시간"])
           and page.locator("#setChild, #setCurfew").count() == 0)
        ok("설정 모달에 닉네임·외형·관계 편집", page.is_visible("#setNick") and page.is_visible("#setStyle") and page.is_visible("#setRel"))
        ok("설정 모달에 색각 테마 3종", page.locator("#themeGrid .theme-card").count() == 3)
        page.screenshot(path=os.path.join(OUT, "settings-modal-land915.png"))
        page.click("#mSettings .x"); page.wait_for_timeout(150)

        # ---------- 3) 캐릭터 색 변경 번짐 없음 + 미리보기 overflow ----------
        page.evaluate("localStorage.clear()")
        page.goto(BASE, wait_until="networkidle")
        page.wait_for_timeout(600)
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
        # 생물 스프라이트 색 변경 확인 (slime → 파랑)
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

        # ---------- 4) 세로 폰: 회전 안내 배너 ----------
        ctx, page, errsP = new_context(browser, 412, 915)
        join_as(page, "세로폰", "gardener", "portrait", room="PORTRAIT-TEST")
        ok("세로 폰: 가로 회전 안내 배너 표시", page.is_visible("#rotateHint"), "")
        ok("세로 폰: 배너 문구", "가로 화면으로 돌리면" in page.inner_text("#rotateHint"))
        page.screenshot(path=os.path.join(OUT, "portrait-rotate-hint.png"))
        page.click("#rotateDismiss"); page.wait_for_timeout(200)
        ok("세로 폰: '세로로 계속' 누르면 배너 닫힘", not page.is_visible("#rotateHint"))
        ok("세로 폰: 배너 닫아도 게임 조작 가능(캔버스 보임)", page.is_visible("#world"))
        ok("세로 폰 콘솔 에러 없음", not errsP, "; ".join(errsP[:3]))
        ctx.close()

        # ---------- 5) 3인 실시간 (가로 폰 2대 + 태블릿) ----------
        ctxA, pageA, errA = new_context(browser, 915, 412)
        ctxB, pageB, errB = new_context(browser, 844, 390)
        ctxC, pageC, errC = new_context(browser, 1024, 768)
        join_as(pageA, "지우", "florist", "A", rel="친구")
        join_as(pageB, "민수", "fox", "B")
        join_as(pageC, "하늘", "mushroom", "C")
        pageA.wait_for_timeout(900)

        ok("3인 동시 접속 표시", "3명" in pageA.inner_text("#onlineText"), pageA.inner_text("#onlineText"))
        ok("3인 참여자 뱃지", pageA.inner_text("#peopleCount").strip() == "3", pageA.inner_text("#peopleCount"))

        # 채팅: A → B
        pageA.click("#btnChat"); pageA.wait_for_timeout(250)
        pageA.fill("#chatInput", "안녕 민수! 같이 놀자")
        pageA.click("#chatSend"); pageB.wait_for_timeout(700)
        pageB.click("#btnChat"); pageB.wait_for_timeout(300)
        ok("채팅 실시간 수신", "안녕 민수" in pageB.inner_text("#chatLog"), pageB.inner_text("#chatLog")[-80:])
        ok("채팅에 관계 배지 표시", pageB.locator("#chatLog .rel-badge").count() >= 1)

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
        c = pageA.evaluate("window.__porong.centerOf(11, 14)")
        pageA.mouse.click(c["x"], c["y"])
        pageA.wait_for_timeout(900)
        pres = pageB.evaluate("window.__porong.S.presence")
        dadp = [x for x in pres if x["id"] == pageA.evaluate("window.__porong.S.me.id")]
        ok("이동 실시간 반영(B 서버 상태)", bool(dadp) and dadp[0]["place"] == pageA.evaluate("window.__porong.S.place"), json.dumps(dadp))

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
              const spots = [{x:13.5,y:9.6},{x:9.4,y:11.4},{x:14.4,y:13.4},{x:10.4,y:9.4}];
              const i = Math.max(0, P.S.village.scouts.findIndex(x=>x.fromId===s.fromId));
              const sp = spots[i % spots.length];
              return P.screenOf(P.tileScreen(sp.x, sp.y, 0).sx, P.tileScreen(sp.x, sp.y, 0).sy - 10);
            }""")
            pageB.mouse.click(c["x"], c["y"])
            pageB.wait_for_timeout(2500)
            greeted = pageA.evaluate("window.__porong.S.me.scout.run ? window.__porong.S.me.scout.run.greets : -1")
            ok("소식꾼 인사(보낸 사람에게 알림)", greeted >= 1, str(greeted))
            pageB.screenshot(path=os.path.join(OUT, "greet-B.png"))

        ok("A 콘솔 에러 없음", not errA, "; ".join(errA[:3]))
        ok("B 콘솔 에러 없음", not errB, "; ".join(errB[:3]))
        ok("C 콘솔 에러 없음", not errC, "; ".join(errC[:3]))
        ctxA.close(); ctxB.close(); ctxC.close()

        for k, v in all_errors.items():
            ok(f"{k} 콘솔 에러 없음", not v, "; ".join(v[:3]))

        browser.close()

    print("\n=== 포롱 온실 마을 UI/터치/줌·팬/가로모드 검수 ===")
    fails = 0
    for status, name, detail in results:
        if status == "FAIL":
            fails += 1
        print(f"  {'✓' if status == 'PASS' else '✗'} {name}" + (f" — {detail}" if status == "FAIL" and detail else ""))
    print(f"\n결과: {len(results)-fails} 통과 / {fails} 실패")
    sys.exit(0 if fails == 0 else 1)

if __name__ == "__main__":
    main()
