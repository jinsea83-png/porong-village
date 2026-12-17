#!/usr/bin/env python3
"""포롱 온실 마을 — 배포된 원격 서버 스모크 테스트 (HTTPS + WSS)
자유 닉네임·캐릭터 외형(사람+생물)·선택 관계 태그 · 24×24(576타일) · 만료 토큰 거부 · 나가기 정리
사용법: python3 test/remote_smoke.py https://porong-village.onrender.com
"""
import asyncio, json, sys, time
import requests
import websockets

BASE = sys.argv[1] if len(sys.argv) > 1 else "https://porong-village.onrender.com"
WS = BASE.replace("http", "ws", 1) + "/ws"
ROOM = "PORONG-HOME"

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


def join(nick, style, relationship=None, token=None, avatar=None):
    body = {"room": ROOM, "nick": nick, "style": style, "avatar": avatar or {"skin": 0, "outfit": 0, "hat": 0}}
    if relationship is not None:
        body["relationship"] = relationship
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
    check("관계 태그 선택사항 프리셋", isinstance(meta.get("relationshipPresets"), list) and len(meta["relationshipPresets"]) >= 4, str(meta.get("relationshipPresets")))
    check("역할(role)·정원 8명", "roles" not in meta and meta.get("maxPlayers") == 8)

    before = requests.get(f"{BASE}/api/room/{ROOM}", timeout=30).json()
    n_before = len(before.get("players", []))

    # 만료된 토큰: 새 손님을 만들지 않고 404 token-expired
    st_x, x = join("아무개", "gardener", token="stale-token-remote-smoke")
    after = requests.get(f"{BASE}/api/room/{ROOM}", timeout=30).json()
    check("만료 토큰 404 token-expired", st_x == 404 and x.get("code") == "token-expired", json.dumps(x, ensure_ascii=False)[:160])
    check("만료 토큰으로 인원 증가 없음", len(after.get("players", [])) == n_before, f"{n_before} → {len(after.get('players', []))}")

    # 커스텀 닉네임 + 캐릭터 외형 + 선택 관계
    st_a, a = join("스모크지우", "slime", "친구")
    check("슬라임+관계 태그 입장", st_a == 200 and a.get("ok") and a.get("token"), json.dumps(a, ensure_ascii=False)[:160])
    st_b, b = join("스모크민수", "fox")
    check("여우+관계 없음 입장", st_b == 200 and b.get("ok") and b.get("token"))
    me_a = (a.get("snapshot") or {}).get("me", {})
    me_b = (b.get("snapshot") or {}).get("me", {})
    check("닉네임·외형·관계 저장", me_a.get("nick") == "스모크지우" and me_a.get("style") == "slime" and me_a.get("relationship") == "친구" and me_b.get("relationship") == "")
    check("플레이어 ID 고유", a.get("playerId") != b.get("playerId") and str(a.get("playerId", "")).startswith("p_"))
    check("스냅샷에 role/child/curfew 없음", all(k not in me_a for k in ("role", "child", "curfew")))
    tiles = (a.get("snapshot") or {}).get("village", {}).get("map", {}).get("tiles", [])
    water = (a.get("snapshot") or {}).get("village", {}).get("water", 0)
    nodes = (a.get("snapshot") or {}).get("village", {}).get("map", {}).get("nodes", {})
    check("마을 576타일 · 물 20~60% · 노드 16개", len(tiles) == 576 and 0.2 <= water <= 0.6 and len(nodes) == 16,
          f"tiles={len(tiles)} water={water} nodes={len(nodes)}")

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
            check("채팅 메시지에 style·relationship", ch.get("msg", {}).get("style") == "slime" and ch.get("msg", {}).get("relationship") == "친구")

            await w2.send(json.dumps({"t": "goto", "place": a["playerId"]}))
            pl = await wait_for(w2, "place")
            check("마을 방문(goto)", pl.get("village", {}).get("ownerId") == a["playerId"],
                  str(pl.get("village", {}).get("ownerId")))
            await asyncio.sleep(0.3)
            await w1.send(json.dumps({"t": "move", "x": 10.5, "y": 12.5, "dir": "right", "moving": True}))
            mv = await wait_for(w2, "move", lambda m: m.get("id") == a["playerId"])
            check("이동 동기화(24×24 좌표)", abs(mv.get("x", 0) - 10.5) < 0.05, json.dumps(mv, ensure_ascii=False))

            # 프로필 수정: 관계 비우기 + 외형 변경
            m_prof = time.time()
            await w1.send(json.dumps({"t": "profile", "patch": {"relationship": "", "style": "mushroom"}}))
            while True:
                mm = json.loads(await asyncio.wait_for(w1.recv(), timeout=10))
                if mm.get("t") == "you" and mm.get("me", {}).get("style") == "mushroom":
                    break
            check("프로필에서 관계·외형 변경", mm["me"].get("relationship") == "" and mm["me"].get("style") == "mushroom")

        # 토큰 재접속(저장 프로필 반영)
        st_r, rr = join("스모크지우", "slime", "친구", token=a["token"])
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
