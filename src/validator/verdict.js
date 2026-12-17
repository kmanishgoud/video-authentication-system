// Verdict engine as a pure function: no React, no network, no hashing.
// Everything it needs is passed in, so every branch can be unit tested.
//
// Key rule: missing evidence is never reported as fraud.
// "We cannot verify this file" and "this file was tampered with" are
// different conclusions and must produce different verdicts.

export const VERDICTS = {
  AUTHENTIC_FULL: 'AUTHENTIC (FULL MATCH)',
  AUTHENTIC_PARTIAL: 'AUTHENTIC (PARTIAL MATCH)',
  SUSPICIOUS: 'PARTIAL MATCH',
  FAKE: 'FAKE',
  UNKNOWN_SESSION: 'UNKNOWN SESSION',
  NOT_REGISTERED: 'NOT REGISTERED',
};

export const AUTHENTIC_THRESHOLD = 0.9;
export const SUSPICIOUS_THRESHOLD = 0.4;

/**
 * @param {object} input
 * @param {string}   input.uploadedHash  SHA-256 of the uploaded file
 * @param {object|null} input.session    row from video_sessions, or null
 * @param {string[]} input.ledgerHashes  chunk hashes stored at capture time
 * @param {string[]} input.uploadedChunkHashes chunk hashes of the uploaded file
 * @returns {{ verdict: string, confidence: number|null }}
 */
export function computeVerdict({
  uploadedHash,
  session,
  ledgerHashes = [],
  uploadedChunkHashes = [],
}) {
  // Tier 3: nothing was ever recorded under this session ID.
  if (!session) {
    return { verdict: VERDICTS.UNKNOWN_SESSION, confidence: null };
  }

  // Tier 1: byte-for-byte identical to the registered file.
  if (session.final_hash && uploadedHash === session.final_hash) {
    return { verdict: VERDICTS.AUTHENTIC_FULL, confidence: 100 };
  }

  // The session exists but its fingerprint was never stored.
  // We cannot judge the file, so we say so instead of calling it fake.
  if (ledgerHashes.length === 0 || uploadedChunkHashes.length === 0) {
    return { verdict: VERDICTS.NOT_REGISTERED, confidence: null };
  }

  // Tier 2: share of uploaded chunks that exist in the stored ledger.
  const ledger = new Set(ledgerHashes);
  const matches = uploadedChunkHashes.filter((h) => ledger.has(h)).length;
  const ratio = matches / uploadedChunkHashes.length;
  const confidence = Math.round(ratio * 100);

  if (ratio >= AUTHENTIC_THRESHOLD) {
    return { verdict: VERDICTS.AUTHENTIC_PARTIAL, confidence };
  }
  if (ratio >= SUSPICIOUS_THRESHOLD) {
    return { verdict: VERDICTS.SUSPICIOUS, confidence };
  }
  return { verdict: VERDICTS.FAKE, confidence };
}
