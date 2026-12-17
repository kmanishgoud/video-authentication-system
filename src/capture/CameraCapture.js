import React, { useRef, useState } from "react";
import { fetchFile, toBlobURL } from "@ffmpeg/util";
import { supabase } from "../supabaseClient";
import { sha256Hex, chunkHashes, buildRecordingFilename } from "../lib/hashing";
import "./Capture.css";

// FFmpeg engine (ESM build). Overridable for offline tests.
const FFMPEG_CORE_BASE =
  process.env.REACT_APP_FFMPEG_CORE_BASE ||
  "https://unpkg.com/@ffmpeg/core@0.12.9/dist/esm";

let ffmpeg = null;

// The FFmpeg.wasm library is served unchanged from public/ffmpeg/ and loaded
// at runtime. If webpack bundles it, webpack rewrites the library's
// new Worker(...) and dynamic import() calls, and loading fails with
// "Cannot find module". webpackIgnore keeps this import native.
async function loadFfmpeg() {
  if (ffmpeg) return ffmpeg;
  const { FFmpeg } = await import(
    /* webpackIgnore: true */ `${window.location.origin}/ffmpeg/index.js`
  );
  const instance = new FFmpeg();
  await instance.load({
    coreURL: await toBlobURL(`${FFMPEG_CORE_BASE}/ffmpeg-core.js`, "text/javascript"),
    wasmURL: await toBlobURL(`${FFMPEG_CORE_BASE}/ffmpeg-core.wasm`, "application/wasm"),
  });
  ffmpeg = instance;
  return ffmpeg;
}

async function convertToMp4(webmBlob) {
  const ffmpeg = await loadFfmpeg();

  await ffmpeg.writeFile("input.webm", await fetchFile(webmBlob));
  const exitCode = await ffmpeg.exec([
    "-i",
    "input.webm",
    "-movflags",
    "+faststart",
    "-c:v",
    "libx264",
    "output.mp4",
  ]);
  if (exitCode !== 0) {
    throw new Error(`MP4 conversion failed (ffmpeg exit code ${exitCode})`);
  }
  const mp4Data = await ffmpeg.readFile("output.mp4");
  return new Blob([mp4Data], { type: "video/mp4" });
}

// Store the fingerprint of the exact file the user will download.
async function registerFingerprint(sessionId, mp4Blob) {
  const finalHash = await sha256Hex(mp4Blob);
  const chunks = await chunkHashes(mp4Blob);

  const { error: sessionError } = await supabase
    .from("video_sessions")
    .insert({ session_id: sessionId, final_hash: finalHash });
  if (sessionError) throw sessionError;

  const { error: chunkError } = await supabase.from("video_hashes").insert(
    chunks.map((hash, index) => ({
      session_id: sessionId,
      chunk_index: index,
      hash,
    }))
  );
  if (chunkError) throw chunkError;

  return { finalHash, chunkCount: chunks.length };
}

export default function CameraCapture() {
  const videoRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const recordedChunks = useRef([]);

  const [stream, setStream] = useState(null);
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [mp4Blob, setMp4Blob] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  const [status, setStatus] = useState("");
  const [registered, setRegistered] = useState(false);

  // -------------------------
  // CAMERA CONTROLS
  // -------------------------
  const openCamera = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });
      videoRef.current.srcObject = s;
      setStream(s);
    } catch (err) {
      setStatus(`Could not open camera: ${err.message}`);
    }
  };

  const closeCamera = () => {
    stream?.getTracks().forEach((t) => t.stop());
    videoRef.current.srcObject = null;
    setStream(null);
  };

  // -------------------------
  // RECORDING
  // -------------------------
  const startRecording = () => {
    // A new session for every recording, so two recordings never
    // share (and overwrite) one fingerprint.
    const id = crypto.randomUUID();
    setSessionId(id);
    setMp4Blob(null);
    setRegistered(false);
    setStatus("");
    recordedChunks.current = [];

    const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) recordedChunks.current.push(e.data);
    };

    recorder.onstop = async () => {
      const webm = new Blob(recordedChunks.current, { type: "video/webm" });
      setProcessing(true);
      try {
        setStatus("Converting to MP4...");
        const mp4 = await convertToMp4(webm);
        setMp4Blob(mp4);

        setStatus("Registering fingerprint...");
        const { chunkCount } = await registerFingerprint(id, mp4);
        setRegistered(true);
        setStatus(`Fingerprint registered (${chunkCount} chunks). Ready to download.`);
      } catch (err) {
        setStatus(
          `Fingerprint NOT registered: ${err.message || err}. ` +
            "This file cannot be verified later."
        );
      } finally {
        setProcessing(false);
      }
    };

    recorder.start();
    mediaRecorderRef.current = recorder;
    setRecording(true);
  };

  const stopRecording = () => {
    mediaRecorderRef.current?.stop();
    setRecording(false);
  };

  // -------------------------
  // DOWNLOAD: the same bytes that were hashed
  // -------------------------
  const downloadMP4 = () => {
    if (!mp4Blob) return;
    const url = URL.createObjectURL(mp4Blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = buildRecordingFilename(sessionId);
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="capture-container">
      <video ref={videoRef} autoPlay playsInline muted />

      <div className="controls">
        <button onClick={openCamera} disabled={!!stream}>
          Open Camera
        </button>

        <button onClick={closeCamera} disabled={!stream || recording}>
          Close Camera
        </button>

        <button
          onClick={startRecording}
          disabled={!stream || recording || processing}
        >
          Start Recording
        </button>

        <button onClick={stopRecording} disabled={!recording}>
          Stop Recording
        </button>

        <button onClick={downloadMP4} disabled={!mp4Blob || processing}>
          Download MP4
        </button>
      </div>

      {sessionId && <p className="session-id">Session ID: {sessionId}</p>}
      {status && (
        <p className={registered ? "session-id" : "session-id capture-warning"}>
          {status}
        </p>
      )}
    </div>
  );
}
