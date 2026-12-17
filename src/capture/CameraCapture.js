import React, { useRef, useState } from "react";
import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile } from "@ffmpeg/util";
import { supabase } from "../supabaseClient";
import { sha256Hex, chunkHashes, buildRecordingFilename } from "../lib/hashing";
import "./Capture.css";

const ffmpeg = new FFmpeg();
let ffmpegLoaded = false;

async function convertToMp4(webmBlob) {
  if (!ffmpegLoaded) {
    await ffmpeg.load({
      coreURL: "https://unpkg.com/@ffmpeg/core@0.12.6/dist/ffmpeg-core.js",
    });
    ffmpegLoaded = true;
  }

  await ffmpeg.writeFile("input.webm", await fetchFile(webmBlob));
  await ffmpeg.exec([
    "-i",
    "input.webm",
    "-movflags",
    "+faststart",
    "-c:v",
    "libx264",
    "output.mp4",
  ]);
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
