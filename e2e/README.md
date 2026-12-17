# End to end test

`e2e_capture_validate.py` drives the real app in Chrome with Playwright:

1. Records 3 seconds from Chrome's fake camera on `/capture`
2. Waits for the MP4 conversion (FFmpeg.wasm) and fingerprint registration
3. Downloads the MP4 and validates it on `/validator`: expects AUTHENTIC (FULL MATCH)
4. Validates an unrelated file under an unregistered session ID: expects UNKNOWN SESSION

Supabase is replaced inside the browser by an in-memory table, so the test
needs no database and leaves no rows behind. Everything else is real: React,
the FFmpeg worker, Web Crypto hashing.

## Run

```bash
pip install playwright
npm run build
npx serve -s build -l 5055          # in another terminal
python e2e/e2e_capture_validate.py http://localhost:5055 ./e2e-out
```

It also works against a deployed preview URL instead of localhost.
