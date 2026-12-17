# Real-Time Video Authentication System

> A cryptographic integrity verification system that determines whether dash cam footage submitted as insurance claim evidence is **authentic, partially altered, or fabricated** — using SHA-256 hashing, chunk-based integrity analysis, and a three-tier confidence verdict engine.

[![Live Demo](https://img.shields.io/badge/Live%20Demo-Vercel-black)](https://video-authentication-system.vercel.app)
![Stack](https://img.shields.io/badge/Stack-React%20%7C%20Supabase%20%7C%20SHA--256%20%7C%20FFmpeg.wasm-blue)
![Status](https://img.shields.io/badge/Status-Fix%20in%20progress-orange)

---

## Status

**Validator:** working. Hashing, 1 MB chunking and the verdict engine are covered by unit tests.

**Capture:** fixed, and verified end to end in Chrome with an automated test (`e2e/`): record, convert to MP4, register, download, validate as AUTHENTIC (FULL MATCH).

**What was wrong, and how it was found.** On reviewing the code, I found that the capture app no longer registered a real fingerprint. When a recording stopped, it stored the placeholder text `generated_hash_here` as the final hash and stored no chunk hashes at all. The validator then behaved exactly as written: no full match, no chunks, so every genuine recording came out as **FAKE**.

The git history shows it was a **regression**. Until January 2026 the capture page hashed each recording and stored the hashes (the database still holds real fingerprints from then). The February rewrite that added MP4 download replaced that code with a placeholder, and nothing caught it because there were no tests. The unit tests and the end to end test added with this fix exist so that this cannot happen silently again.

Fixing it surfaced two more problems:

1. **Hashing the wrong file.** Even real hashing at stop time would have fingerprinted the WebM recording, while the user downloads a different MP4 produced afterwards. The capture app now converts once, hashes that exact MP4 and downloads the same bytes.
2. **Missing evidence reported as fraud.** A session with no stored fingerprint was judged FAKE. "We cannot verify this file" and "this file was tampered with" are different conclusions, so this case now returns its own verdict, **NOT REGISTERED**.
3. **MP4 conversion never loaded.** The first end to end run failed with "Cannot find module ...ffmpeg-core.js". The engine was requested from a path that does not exist in that version, and webpack was rewriting FFmpeg.wasm's worker and dynamic imports so they could not load. The library is now served unbundled from `public/ffmpeg/` and loaded at runtime (see the README there), which also removed the build warnings.

---

## The Problem

Dash cam footage is increasingly submitted as evidence in insurance claim disputes. However, video files can be trimmed, edited, or substituted entirely — making it difficult to verify whether the footage presented is the original, unmodified recording from the moment of the incident.

Traditional file inspection cannot reliably detect subtle edits. A cryptographic approach is needed: one that can mathematically guarantee whether a video has been altered since the moment it was recorded.

---

## The Solution

This system uses **SHA-256 cryptographic hashing** to create a tamper-evident fingerprint of a video at the moment of recording. When a claim is submitted, the validator recomputes the hash of the evidence footage and compares it against the original stored in the cloud.

Any modification to the video — even a single frame — produces a completely different hash, making full-file tampering mathematically detectable. For partial edits, the system uses **chunk-based slice hashing** to compute a confidence score and classify the degree of tampering.

---

## System Architecture

The application is a single React deployment with two routes serving two independent apps:

```
/capture    →  Capture App  (recording + hash registration)
/validator  →  Validator App (evidence verification + verdict)
```

### Capture App (`/capture`)
1. User opens the app on a mobile device, simulating a dash cam
2. Camera is accessed via `navigator.mediaDevices.getUserMedia`
3. A new **UUID session ID** is generated for each recording (`crypto.randomUUID`)
4. Video is recorded in **WebM** format using `MediaRecorder`
5. On stop, the video is converted once to **MP4 using FFmpeg.wasm** (browser native, no server)
6. The **SHA-256 hash of that MP4** is computed with the **Web Crypto API**, along with the hash of every 1 MB chunk
7. The full hash is stored in `video_sessions` and the chunk hashes in `video_hashes` (Supabase)
8. Only then is the same MP4 offered for download as `recording-{sessionId}.mp4`. If registration fails, the user is told the file cannot be verified later

### Validator App (`/validator`)
1. Assessor opens the validator and uploads the evidence footage
2. If the filename contains a session ID (`recording-{uuid}.mp4`), it is **auto-extracted** — no manual entry needed
3. The validator computes the SHA-256 hash of the uploaded file
4. It retrieves the original hash from Supabase using the session ID
5. **Three-tier verdict logic** is applied (see below)

---

## Three-Tier Verdict Engine

The validator does not produce a simple yes/no answer. The logic lives in a pure function, `src/validator/verdict.js`, with a unit test for every branch. Checks run in this order:

```
Uploaded Video Hash
        ↓
┌───────────────────────────────────────────────────────┐
│  NO SESSION ROW                                       │
│  Session ID not found in video_sessions               │
│  → UNKNOWN SESSION                                    │
└───────────────────────────────────────────────────────┘
        ↓ (session exists)
┌───────────────────────────────────────────────────────┐
│  TIER 1 — FULL MATCH                                  │
│  uploadedHash === session.final_hash                  │
│  → AUTHENTIC (FULL MATCH) | Confidence: 100%          │
└───────────────────────────────────────────────────────┘
        ↓ (if no full match)
┌───────────────────────────────────────────────────────┐
│  NO STORED CHUNKS                                     │
│  Session exists but no fingerprint was registered     │
│  → NOT REGISTERED (cannot verify; never "FAKE")       │
└───────────────────────────────────────────────────────┘
        ↓ (chunks exist)
┌───────────────────────────────────────────────────────┐
│  TIER 2 — CHUNK-BASED PARTIAL MATCH                   │
│  File sliced into 1MB chunks                          │
│  Each chunk hashed with SHA-256                       │
│  Matched against stored chunk hashes in Supabase      │
│                                                       │
│  ratio = matched_chunks / total_chunks                │
│                                                       │
│  ratio ≥ 0.90  → AUTHENTIC (PARTIAL MATCH)            │
│  ratio ≥ 0.40  → PARTIAL MATCH (suspicious)           │
│  ratio < 0.40  → FAKE                                 │
└───────────────────────────────────────────────────────┘
```

How this maps to real cases:
- Untouched original file → AUTHENTIC (FULL MATCH)
- Edits that overwrite bytes in place while keeping the file layout → share of untouched chunks decides AUTHENTIC (PARTIAL), PARTIAL MATCH or FAKE
- Completely substituted footage → FAKE
- Session ID never seen → UNKNOWN SESSION
- Session seen but fingerprint never stored → NOT REGISTERED

What chunk matching does **not** catch: re-encoding or format conversion rewrites the bytes throughout the file, so almost no chunk survives, and a trim or insertion near the start shifts every later chunk boundary. Both look like FAKE even when the content is visually the same. See Limitations.

---

## Why Cryptographic Verification — Not ML?

ML-based video fraud detection is **probabilistic** — it produces confidence scores, can give false positives, and requires labelled training data. For legal insurance evidence, a cryptographic guarantee is stronger and more legally defensible:

- **Deterministic** — the same video always produces the same hash
- **Avalanche effect** — a single bit changed produces a completely different hash
- **One-way** — the hash cannot be reverse-engineered
- **Collision resistant** — no two different files produce the same hash

The verdict engine combines cryptographic certainty (full match) with a heuristic confidence score (chunk match ratio) for files that were partly overwritten.

---

## Hashing Implementation

All hashing is done **browser native** using the **Web Crypto API**, with no external library. Capture and validator share one implementation, `src/lib/hashing.js`, so a file is always sliced and hashed the same way on both sides:

```javascript
// Full file hash
const buffer = await blob.arrayBuffer();
const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
const hashHex = Array.from(new Uint8Array(hashBuffer))
  .map(b => b.toString(16).padStart(2, '0'))
  .join('');

// Chunk-based hash (1MB slices)
async function sliceAndHashFile(file, sliceSize = 1024 * 1024) {
  const hashes = [];
  let offset = 0;
  while (offset < file.size) {
    const slice = file.slice(offset, offset + sliceSize);
    hashes.push(await sha256(slice));
    offset += sliceSize;
  }
  return hashes;
}
```

---

## Session ID — Embedded in Filename

The session ID is a UUID generated at recording time and embedded in the downloaded filename:

```
recording-550e8400-e29b-41d4-a716-446655440000.mp4
```

The validator auto-extracts it using a regex:
```javascript
const match = filename.match(/recording-([a-f0-9-]{36})/i);
```

This means the claimant does not need to manually provide a session ID — it travels with the file itself.

---

## Database Schema (Supabase)

Create both tables, constraints and row level security policies by running `supabase/schema.sql` in the Supabase SQL Editor. The anon key may only insert and read: updates and deletes are refused, so a stored fingerprint cannot be rewritten from the browser.

**`video_sessions`** — stores the full-file hash per session
| Column | Type | Description |
|--------|------|-------------|
| session_id | UUID | Unique recording session identifier |
| final_hash | TEXT | SHA-256 hash of the complete video file |

**`video_hashes`** — stores chunk hashes for partial matching
| Column | Type | Description |
|--------|------|-------------|
| session_id | UUID | Foreign key to video_sessions |
| chunk_index | INT | Position of the 1MB chunk |
| hash | TEXT | SHA-256 hash of the chunk |

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React (Create React App) |
| Cryptographic Hashing | Web Crypto API (`crypto.subtle.digest`) |
| Video Recording | MediaRecorder API (WebM) |
| Video Conversion | FFmpeg.wasm (WebM → MP4, browser-native) |
| Database | Supabase (PostgreSQL) |
| Routing | React Router v6 |
| Deployment | Vercel |

---

## Live Demo

[https://video-authentication-system.vercel.app](https://video-authentication-system.vercel.app)

**To test:**
1. Open `/capture`, record a short video, wait for "Fingerprint registered", then download the MP4
2. Open `/validator` and upload the same MP4 (session ID auto detected)
3. Result: **AUTHENTIC (FULL MATCH) | Confidence: 100%**
4. Edit the video in an editor (trim, add text) and resubmit under the same filename
5. Result: usually **FAKE**, because an editor re-encodes the file (see Limitations)

---

## Run Locally

```bash
git clone https://github.com/kmanishgoud/video-authentication-system.git
cd video-authentication-system
npm install

# Create .env with your Supabase credentials
echo "REACT_APP_SUPABASE_URL=your_supabase_url" > .env
echo "REACT_APP_SUPABASE_ANON_KEY=your_supabase_anon_key" >> .env

npm start
```

---

## Project Structure

```
video-authentication-system/
├── public/
├── src/
│   ├── capture/
│   │   ├── CameraCapture.js    # Recording, MP4 conversion, fingerprint registration
│   │   └── Capture.css
│   ├── validator/
│   │   ├── VideoValidator.js   # Upload, lookups, display
│   │   ├── verdict.js          # Pure verdict engine
│   │   ├── verdict.test.js
│   │   └── Validator.css
│   ├── lib/
│   │   ├── hashing.js          # Shared SHA-256 and 1 MB chunking
│   │   └── hashing.test.js
│   ├── FileHashUploader.js     # Early prototype: standalone file hash
│   ├── HashGenerator.js        # Early prototype: SHA-256 text hash demo
│   ├── supabaseClient.js       # Supabase connection
│   └── App.js                  # React Router — /capture and /validator
├── .env
├── package.json
└── README.md
```

---

## Limitations & Future Work

- Hash is computed **client-side** — a production system would sign hashes server-side to prevent client-side manipulation before upload
- No device authentication on the capture side — a production system would bind session IDs to verified device identities (IMEI, hardware certificate)
- Currently simulates dash cam with a phone browser — production integration would use dash cam hardware APIs or OBD-II telemetry
- FFmpeg.wasm conversion can be slow on large files — server-side transcoding would be more robust at scale
- Fixed 1 MB chunks: a trim or insertion near the start shifts every later boundary, so a small edit can score as FAKE. Content defined chunking (boundaries chosen from the data itself, as in rsync) would keep unaffected chunks matching
- Byte level matching cannot recognise re-encoded footage as the same content; that would need perceptual (frame level) hashing
- Chunk matching uses set membership, so chunk order and duplicates are not checked
- Anyone holding the public anon key can register a session; there is no device or user authentication on capture (see the first two limitations)
- Supabase free tier projects pause after a week of inactivity, which takes the demo offline until resumed

---

## Tests

```bash
CI=true npm test
```

Unit tests cover every verdict branch and threshold (`verdict.test.js`), including a regression test that a session without a stored fingerprint is never reported as FAKE, and the shared hashing against a known SHA-256 value (`hashing.test.js`).

An end to end Playwright test (`e2e/`) records from Chrome's fake camera and checks the whole capture to validator flow. See `e2e/README.md`.

---

## Author

**Kamareddy Manish Goud**
Master 2, Software Engineering and Digital Transformation — ESIGELEC, France
[github.com/kmanishgoud](https://github.com/kmanishgoud) · [linkedin.com/in/kmanishgoud](https://linkedin.com/in/kmanishgoud)
