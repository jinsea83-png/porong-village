#!/usr/bin/env python3
"""포롱 온실 마을 — 배포된 원격 서버 스모크 테스트 (HTTPS + WSS)
방 코드·닉네임·캐릭터 외형(관계 태그 없음) · 24×24(576타일) · 만료 토큰 거부 · 나가기 정리
강제 가로모드(회전 무대·스플래시·PWA manifest) · 나무 수확 · 걸어가서만 수확(물 건너 금지)
사용법: python3 test/remote_smoke.py https://porong-village.onrender.com
"""
import asyncio, json, sys, time
import requests
import websockets

BASE = sys.argv[1] if len(sys.argv) > 1 else "https://porong-village.onrender.com"
WS = BASE.replace("http", "ws", 1) + "/ws"
ROOM = "PORONG-HOME"
N = 24
GH = {(11, 11), (12, 11), (11, 12), (12, 12)}

results = []
passed = failed = 0


def check(name, ok, detail=""):
    global passed, failed
    if ok:
        passed += 1
        results.append(f"  OK   {name}")
    else:
        failed += 1
        results.append(f"  FAIL {name}" + (f" — {detail}" if detail else ""))


def join(nick, style, token=None, avatar=None):
    body = {"room": ROOM, "nick": nick, "style": style, "avatar": avatar or {"skin": 0, "outfit": 0, "hat": 0}}
    if token is not None:
        body["token"] = token
    r = requests.post(f"{BASE}/api/join", json=body, timeout=60)
    try:
        j = r.json()
    except Exception:
        j = {}
    return r.status_code, j


def leave(token):
    return requests.post(f"{BASE}/api/leave", json={"room": ROOM, "token": token}, timeout=60)


async def wait_for(ws, want, pred=None, timeout=15.0):
    end = time.time() + timeout
    while time.time() < end:
        raw = await asyncio.wait_for(ws.recv(), timeout=max(0.1, end - time.time()))
        m = json.loads(raw)
        if m.get("t") == want and (pred is None or pred(m)):
            return m
    raise TimeoutError(want)


def walkable(tiles, x, y):
    if x < 0 or y < 0 or x >= N or y >= N:
        return False
    if tiles[y * N + x] == "w":
        return False
    if (x, y) in GH:
        return False
    return True


def reachable(tiles, sx, sy, tx, ty):
    if not walkable(tiles, sx, sy) or not walkable(tiles, tx, ty):
        return False
    if (sx, sy) == (tx, ty):
        return True
    seen = {(sx, sy)}
    q = [(sx, sy)]
    head = 0
    while head < len(q):
        x, y = q[head]; head += 1
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if not walkable(tiles, nx, ny) or (nx, ny) in seen:
                continue
            if (nx, ny) == (tx, ty):
                return True
            seen.add((nx, ny)); q.append((nx, ny))
    return False


def near(pos, tx, ty, r=1.6):
    return abs(pos[0] - (tx + 0.5)) <= r and abs(pos[1] - (ty + 0.5)) <= r


async def main():
    t0 = time.time()
    r = requests.get(f"{BASE}/api/health", timeout=90)
    h = r.json()
    check("/api/health 200 OK", r.status_code == 200 and h.get("ok") is True, json.dumps(h, ensure_ascii=False))
    results.append(f"       (health {int((time.time()-t0)*1000)}ms, online={h.get('online')}, rooms={h.get('rooms')})")
    m = h.get("map") or {}
    check("24×24 = 576타일 · 8×8 블록", m.get("n") == 24 and m.get("tiles") == 576 and m.get("blocks") == 8, str(m))

    meta = requests.get(f"{BASE}/api/meta", timeout=60).json()
    check("지형 프리셋 5종", len(meta.get("presets", [])) == 5, str([p["name"] for p in meta.get("presets", [])]))
    ops = meta.get("ops", {})
    check("테라포밍 4종", all(k in ops for k in ("path", "flower", "water", "land")), str(list(ops)))
    styles = [s.get("key") for s in meta.get("styles", [])]
    check("캐릭터 외형 7종(사람 4 + 생물 3)", len(styles) == 7 and all(k in styles for k in ("slime", "mushroom", "fox")), str(styles))
    check("관계 태그 설정 제거(relationshipPresets 없음)", "relationshipPresets" not in meta, str(list(meta.keys())))
    check("역할(role)·정원 8명", "roles" not in meta and meta.get("maxPlayers") == 8)
    check("나무 쿨다운 30초 설정 노출", (meta.get("config") or {}).get("treeCooldownMs") == 30000, str((meta.get("config") or {}).get("treeCooldownMs")))

    # 강제 가로모드·스플래시·PWA manifest 서빙
    html = requests.get(BASE + "/", timeout=60).text
    check("index.html: 강제 가로 회전 스크립트(forced-landscape)", "forced-landscape" in html and "rotate(90deg)" in requests.get(BASE + "/style.css", timeout=60).text)
    check("index.html: 스플래시/타이틀 + '터치하여 시작'", 'id="splash"' in html and "터치하여 시작" in html and "포롱 온실 마을" in html)
    check("index.html: 회전 안내 배너 없음", "rotateHint" not in html)
    check("index.html: 관계 태그 UI 없음", ("관계 태그" not in html) and ("relChips" not in html) and ("relCustom" not in html))
    check("index.html: manifest 링크 + mobile-web-app-capable", 'rel="manifest" href="/manifest.json"' in html and 'name="mobile-web-app-capable" content="yes"' in html)
    man_r = requests.get(BASE + "/manifest.json", timeout=60)
    try:
        man = man_r.json()
    except Exception:
        man = {}
    check("manifest.json: orientation=landscape · display=fullscreen/standalone",
          man_r.status_code == 200 and man.get("orientation") == "landscape" and man.get("display") in ("fullscreen", "standalone"),
          json.dumps({k: man.get(k) for k in ("orientation", "display")}, ensure_ascii=False))
    check("manifest.json: 이름·아이콘", man.get("name") == "포롱 온실 마을" and len(man.get("icons", [])) >= 2, str(man.get("icons")))
    for asset in ("/assets/splash-bg.png", "/assets/icon-192.png", "/assets/icon-512.png"):
        rr = requests.get(BASE + asset, timeout=60)
        check(f"에셋 서빙 {asset}", rr.status_code == 200 and len(rr.content) > 1000, f"{rr.status_code} {len(rr.content)}")

    before = requests.get(f"{BASE}/api/room/{ROOM}", timeout=30).json()
    n_before = len(before.get("players", []))

    # 만료된 토큰: 새 손님을 만들지 않고 404 token-expired
    st_x, x = join("아무개", "gardener", token="stale-token-remote-smoke")
    after = requests.get(f"{BASE}/api/room/{ROOM}", timeout=30).json()
    check("만료 토큰 404 token-expired", st_x == 404 and x.get("code") == "token-expired", json.dumps(x, ensure_ascii=False)[:160])
    check("만료 토큰으로 인원 증가 없음", len(after.get("players", [])) == n_before, f"{n_before} → {len(after.get('players', []))}")

    st_a, a = join("스모크지우", "slime")
    check("슬라임 입장", st_a == 200 and a.get("ok") and a.get("token"), json.dumps(a, ensure_ascii=False)[:160])
    st_b, b = join("스모크민수", "fox")
    check("여우 입장", st_b == 200 and b.get("ok") and b.get("token"))
    me_a = (a.get("snapshot") or {}).get("me", {})
    me_b = (b.get("snapshot") or {}).get("me", {})
    check("닉네임·외형 저장 · 관계 필드 없음", me_a.get("nick") == "스모크지우" and me_a.get("style") == "slime" and "relationship" not in me_a and "relationship" not in me_b)
    check("플레이어 ID 고유", a.get("playerId") != b.get("playerId") and str(a.get("playerId", "")).startswith("p_"))
    check("스냅샷에 role/child/curfew 없음", all(k not in me_a for k in ("role", "child", "curfew")))
    village_a = (a.get("snapshot") or {}).get("village", {})
    map_a = village_a.get("map", {})
    tiles = map_a.get("tiles", [])
    water = village_a.get("water", 0)
    nodes = map_a.get("nodes", {})
    decs = map_a.get("decs", [])
    trees = [d for d in decs if isinstance(d, dict) and d.get("type") == "tree"]
    check("마을 576타일 · 물 20~60% · 노드 16개", len(tiles) == 576 and 0.2 <= water <= 0.6 and len(nodes) == 16,
          f"tiles={len(tiles)} water={water} nodes={len(nodes)}")
    check("마을에 나무(수확 가능한 tree dec) 존재", len(trees) > 0, str(len(trees)))

    try:
        async with websockets.connect(f"{WS}?token={a['token']}&room={ROOM}", max_size=None) as w1, \
                   websockets.connect(f"{WS}?token={b['token']}&room={ROOM}", max_size=None) as w2:
            ww1 = await wait_for(w1, "welcome")
            ww2 = await wait_for(w2, "welcome")
            check("WSS welcome(1)", bool(ww1.get("welcome", {}).get("me", {}).get("id")), str(ww1.get("welcome", {}).get("me", {}).get("id")))
            check("WSS welcome(2)", bool(ww2.get("welcome", {}).get("me", {}).get("id")))
            check("welcome에 곡물/역할 없음", "curfew" not in ww1 and "role" not in ww1["welcome"]["me"])

            await asyncio.sleep(0.5)
            h2 = requests.get(f"{BASE}/api/health", timeout=30).json()
            check("동시 접속 2명 이상(online>=2)", h2.get("online", 0) >= 2, str(h2.get("online")))

            await w1.send(json.dumps({"t": "chat", "text": "스모크 테스트 인사", "lang": "ko"}))
            ch = await wait_for(w2, "chat")
            check("채팅 실시간 동기화", "스모크" in ch.get("msg", {}).get("text", ""), ch.get("msg", {}).get("text", ""))
            check("채팅 메시지에 style · 관계 없음", ch.get("msg", {}).get("style") == "slime" and "relationship" not in ch.get("msg", {}))

            await w2.send(json.dumps({"t": "goto", "place": a["playerId"]}))
            pl = await wait_for(w2, "place")
            check("마을 방문(goto)", pl.get("village", {}).get("ownerId") == a["playerId"],
                  str(pl.get("village", {}).get("ownerId")))
            await asyncio.sleep(0.3)
            await w1.send(json.dumps({"t": "move", "x": 10.5, "y": 12.5, "dir": "right", "moving": True}))
            mv = await wait_for(w2, "move", lambda m: m.get("id") == a["playerId"])
            check("이동 동기화(24×24 좌표)", abs(mv.get("x", 0) - 10.5) < 0.05, json.dumps(mv, ensure_ascii=False))

            # ---- 걸어가서만 수확: 시작 위치(10.5, 13.5)에서 먼 노드는 원격 거부 ----
            await w1.send(json.dumps({"t": "move", "x": 10.5, "y": 13.5, "dir": "down", "moving": False}))
            await asyncio.sleep(0.2)
            start = (10.5, 13.5)
            reach_nodes = []
            for k in nodes:
                i = int(k); nx, ny = i % N, i // N
                if near(start, nx, ny):
                    continue
                if reachable(tiles, 10, 13, nx, ny):
                    stand = None
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        sx, sy = nx + dx, ny + dy
                        if walkable(tiles, sx, sy) and reachable(tiles, 10, 13, sx, sy):
                            stand = (sx, sy); break
                    if stand:
                        reach_nodes.append((i, nx, ny, stand))
            far_nodes = [k for k in nodes if not near(start, int(k) % N, int(k) // N)]
            check("멀리 있는 노드 존재", len(far_nodes) > 0, str(len(far_nodes)))
            if far_nodes:
                idx_far = int(far_nodes[0])
                await w1.send(json.dumps({"t": "gather", "idx": idx_far}))
                tmsg = await wait_for(w1, "toast", lambda m: m.get("kind") == "bad")
                check("멀리서 원격 채집 거부(too-far/blocked)", tmsg.get("code") in ("too-far", "blocked"), json.dumps(tmsg, ensure_ascii=False))
            if reach_nodes:
                idx_ok, nx, ny, stand = reach_nodes[0]
                await w1.send(json.dumps({"t": "move", "x": stand[0] + 0.5, "y": stand[1] + 0.5, "dir": "down", "moving": False}))
                await asyncio.sleep(0.2)
                await w1.send(json.dumps({"t": "gather", "idx": idx_ok}))
                fx = await wait_for(w1, "fx", lambda m: m.get("kind") == "gather")
                you = await wait_for(w1, "you", lambda m: "mats" in m.get("me", {}), timeout=10)
                check("걸어가서 가까이서 채집 성공 + 떠오르는 fx", bool(you.get("me", {}).get("mats")) and fx.get("count", 0) >= 1, json.dumps(fx, ensure_ascii=False)[:160])
            else:
                results.append("       (이 마을은 시작 섬에서 걸어갈 수 있는 노드가 없음 — 건너편 채집 확인 생략)")

            # ---- 나무 흔들기 수확 + 쿨다운 (걸어갈 수 있는 나무가 있을 때) ----
            reach_trees = []
            for d in trees:
                tx, ty = d["x"], d["y"]
                if near(start, tx, ty):
                    stand = (tx, ty)
                else:
                    stand = None
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        sx, sy = tx + dx, ty + dy
                        if walkable(tiles, sx, sy) and reachable(tiles, 10, 13, sx, sy):
                            stand = (sx, sy); break
                if stand:
                    reach_trees.append((ty * N + tx, stand))
            if reach_trees:
                tidx, stand = reach_trees[0]
                await w1.send(json.dumps({"t": "move", "x": stand[0] + 0.5, "y": stand[1] + 0.5, "dir": "down", "moving": False}))
                await asyncio.sleep(0.2)
                await w1.send(json.dumps({"t": "tree", "idx": tidx}))
                fx2 = await wait_for(w1, "fx", lambda m: m.get("kind") == "tree")
                you2 = await wait_for(w1, "you", lambda m: bool((m.get("me", {}).get("treeCd") or {})))
                check("나무 수확 보상(wood·coins) + treeCd", fx2.get("wood", 0) >= 2 and fx2.get("coins", 0) >= 4 and str(tidx) in you2["me"]["treeCd"], json.dumps(fx2, ensure_ascii=False)[:160])
                await w1.send(json.dumps({"t": "tree", "idx": tidx}))
                cd = await wait_for(w1, "toast", lambda m: m.get("kind") == "bad")
                check("나무 쿨다운 중 재수확 거부 안내", cd.get("code") == "cooldown" and "초 뒤" in cd.get("text", ""), json.dumps(cd, ensure_ascii=False))
            else:
                results.append("       (이 마을 시작 섬에는 걸어갈 수 있는 나무가 없음 — 나무 수확은 로컬 테스트에서 검증)")
                await w1.send(json.dumps({"t": "tree", "idx": trees[0]["y"] * N + trees[0]["x"]}))
                tmr = await wait_for(w1, "toast", lambda m: m.get("kind") == "bad")
                check("건너편 나무는 수확 거부(물 건너 막힘 또는 멂)", tmr.get("code") in ("blocked", "too-far"), json.dumps(tmr, ensure_ascii=False))

            # 프로필 수정: 외형 변경 (관계 항목 없음)
            await w1.send(json.dumps({"t": "profile", "patch": {"style": "mushroom"}}))
            while True:
                mm = json.loads(await asyncio.wait_for(w1.recv(), timeout=10))
                if mm.get("t") == "you" and mm.get("me", {}).get("style") == "mushroom":
                    break
            check("프로필에서 외형 변경", mm["me"].get("style") == "mushroom" and "relationship" not in mm["me"])

        # 토큰 재접속(저장 프로필 반영)
        st_r, rr = join("스모크지우", "slime", token=a["token"])
        check("토큰 재접속(저장 프로필 반영)", st_r == 200 and rr.get("resumed") is True and rr.get("snapshot", {}).get("me", {}).get("nick") == "스모크지우",
              json.dumps(rr, ensure_ascii=False)[:160])
    finally:
        # 테스트 참가자 정리 — PORONG-HOME을 깨끗하게
        for t in (a.get("token"), b.get("token")):
            if t:
                try:
                    leave(t)
                except Exception:
                    pass
        room = requests.get(f"{BASE}/api/room/{ROOM}", timeout=30).json()
        names = [p.get("nick") for p in room.get("players", [])]
        check("테스트 참가자 정리(PORONG-HOME 깨끗)", not any(n in ("스모크지우", "스모크민수") for n in names), str(names))

    print(f"=== {BASE} 원격 스모크 테스트 ===")
    print("\n".join(results))
    print(f"\n결과: {passed} 통과 / {failed} 실패")
    sys.exit(0 if failed == 0 else 1)


try:
    asyncio.run(main())
except Exception as e:
    failed += 1
    results.append(f"  FAIL 예외: {type(e).__name__}: {e}")
    print(f"=== {BASE} 원격 스모크 테스트 ===")
    print("\n".join(results))
    print(f"\n결과: {passed} 통과 / {failed} 실패")
    sys.exit(1)
