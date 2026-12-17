"""End to end check: record (fake camera) -> MP4 -> register -> download -> validate.

Supabase is replaced inside the browser by an in-memory table, so the test
exercises the real React code, the real FFmpeg worker and real hashing.
"""
import json
import os
import sys
from urllib.parse import urlparse, parse_qs

from playwright.sync_api import sync_playwright

BASE = sys.argv[1]
OUT = sys.argv[2]
os.makedirs(OUT, exist_ok=True)

db = {"video_sessions": [], "video_hashes": []}


def fake_supabase(route, request):
    url = urlparse(request.url)
    table = url.path.rsplit("/", 1)[-1]
    if request.method == "POST":
        body = json.loads(request.post_data or "[]")
        rows = body if isinstance(body, list) else [body]
        db[table].extend(rows)
        return route.fulfill(status=201, body="", headers={"content-type": "application/json"})
    if request.method == "GET":
        q = parse_qs(url.query)
        sid = q.get("session_id", ["eq."])[0][3:]
        rows = [r for r in db[table] if r["session_id"] == sid]
        if "vnd.pgrst.object" in (request.headers.get("accept") or ""):
            if not rows:
                return route.fulfill(status=406, body=json.dumps({"code": "PGRST116", "message": "0 rows"}),
                                     headers={"content-type": "application/json"})
            return route.fulfill(status=200, body=json.dumps(rows[0]), headers={"content-type": "application/json"})
        return route.fulfill(status=200, body=json.dumps(rows), headers={"content-type": "application/json"})
    return route.fulfill(status=204, body="")


with sync_playwright() as p:
    browser = p.chromium.launch(
        channel="chrome",
        args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
    )
    ctx = browser.new_context(accept_downloads=True, permissions=["camera", "microphone"])
    ctx.route("**/rest/v1/**", fake_supabase)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    page.goto(f"{BASE}/capture")
    page.get_by_role("button", name="Open Camera").click()
    page.get_by_role("button", name="Start Recording").click()
    page.wait_for_timeout(3000)
    page.get_by_role("button", name="Stop Recording").click()

    status = page.locator("p.session-id").nth(1)
    page.wait_for_function(
        "() => [...document.querySelectorAll('p.session-id')].some(p => /registered/i.test(p.textContent))",
        timeout=120000,
    )
    capture_status = status.text_content()
    print("CAPTURE STATUS:", capture_status)
    assert "NOT registered" not in capture_status, capture_status

    with page.expect_download() as dl:
        page.get_by_role("button", name="Download MP4").click()
    download = dl.value
    path = f"{OUT}/{download.suggested_filename}"
    download.save_as(path)
    print("DOWNLOADED:", download.suggested_filename)
    print("DB rows: sessions", len(db["video_sessions"]), "chunks", len(db["video_hashes"]))
    if db["video_sessions"]:
        print("stored final_hash:", db["video_sessions"][0]["final_hash"][:16], "...")

    page.goto(f"{BASE}/validator")
    page.locator("input[type=file]").set_input_files(path)
    page.get_by_role("button", name="Validate").click()
    page.wait_for_selector(".status-success, .status-warning, .status-error", timeout=60000)
    verdict = page.locator(".status").inner_text().replace("\n", " | ")
    print("VALIDATOR:", verdict)
    assert "AUTHENTIC (FULL MATCH)" in verdict, verdict

    # Unknown session: valid-looking ID nobody registered.
    page.goto(f"{BASE}/validator")
    page.locator("input[type=text]").fill("00000000-0000-0000-0000-000000000000")
    page.locator("input[type=file]").set_input_files(
        {"name": "other.mp4", "mimeType": "video/mp4", "buffer": b"not the same video"}
    )
    page.get_by_role("button", name="Validate").click()
    page.wait_for_selector(".status-success, .status-warning, .status-error", timeout=60000)
    unknown = page.locator(".status").inner_text().replace("\n", " | ")
    print("UNKNOWN CHECK:", unknown)
    assert "UNKNOWN SESSION" in unknown, unknown

    print("PAGE ERRORS:", errors or "none")
    assert not errors, errors
    browser.close()
    print("PASS")
