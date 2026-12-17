import React, { useState } from 'react';
import { supabase } from '../supabaseClient';
import { sha256Hex, chunkHashes, extractSessionIdFromFilename } from '../lib/hashing';
import { computeVerdict, VERDICTS } from './verdict';
import './Validator.css';

function statusClass(verdict) {
  if (verdict === VERDICTS.AUTHENTIC_FULL || verdict === VERDICTS.AUTHENTIC_PARTIAL) {
    return 'status-success';
  }
  if (verdict === VERDICTS.FAKE) return 'status-error';
  // Suspicious, unknown session and not registered all need a human look.
  return 'status-warning';
}

function VideoValidator() {
  const [file, setFile] = useState(null);
  const [sessionId, setSessionId] = useState('');
  const [autoDetected, setAutoDetected] = useState(false);
  const [result, setResult] = useState(null);
  const [confidence, setConfidence] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const onFileChange = (e) => {
    const f = e.target.files[0];
    if (!f) return;

    setFile(f);
    setResult(null);
    setConfidence(null);
    setError('');

    const extracted = extractSessionIdFromFilename(f.name);
    if (extracted) {
      setSessionId(extracted);
      setAutoDetected(true);
    } else {
      setAutoDetected(false);
    }
  };

  const validate = async () => {
    setResult(null);
    setConfidence(null);
    setError('');

    if (!file || !sessionId) {
      setError('Missing video file or session ID');
      return;
    }

    setBusy(true);
    try {
      const uploadedHash = await sha256Hex(file);

      const { data: session, error: sessionError } = await supabase
        .from('video_sessions')
        .select('final_hash')
        .eq('session_id', sessionId)
        .maybeSingle();
      // A failed lookup is an error, not evidence about the video.
      if (sessionError) throw sessionError;

      let ledgerHashes = [];
      let uploadedChunkHashes = [];
      if (session && uploadedHash !== session.final_hash) {
        const { data: chunks, error: chunkError } = await supabase
          .from('video_hashes')
          .select('hash')
          .eq('session_id', sessionId);
        if (chunkError) throw chunkError;

        ledgerHashes = (chunks || []).map((c) => c.hash);
        if (ledgerHashes.length > 0) {
          uploadedChunkHashes = await chunkHashes(file);
        }
      }

      const verdict = computeVerdict({
        uploadedHash,
        session,
        ledgerHashes,
        uploadedChunkHashes,
      });
      setResult(verdict.verdict);
      setConfidence(verdict.confidence);
    } catch (err) {
      setError(`Could not validate: ${err.message || err}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="validator-root">
      <div className="validator-card">
        <div className="validator-title">Video Validator</div>

        <input
          type="text"
          placeholder="Session ID"
          value={sessionId}
          disabled={autoDetected}
          onChange={(e) => setSessionId(e.target.value)}
        />

        <input type="file" accept="video/*" onChange={onFileChange} />

        <button onClick={validate} disabled={busy}>
          {busy ? 'Validating...' : 'Validate'}
        </button>

        <div className="status">
          {error && <div className="status-error">{error}</div>}

          {result && <div className={statusClass(result)}>{result}</div>}

          {result === VERDICTS.NOT_REGISTERED && (
            <div className="confidence">
              This session exists but no fingerprint was stored, so the file
              cannot be verified.
            </div>
          )}

          {confidence !== null && (
            <div className="confidence">Confidence: {confidence}%</div>
          )}
        </div>
      </div>
    </div>
  );
}

export default VideoValidator;
