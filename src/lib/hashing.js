// Shared hashing used by BOTH the capture app and the validator.
// Keeping one implementation guarantees that a file registered at capture
// time is sliced and hashed exactly the same way when it is validated.

export const CHUNK_SIZE = 1024 * 1024; // 1 MB

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// SHA-256 of a whole Blob/File, as a lowercase hex string.
export async function sha256Hex(blob) {
  const buffer = await blob.arrayBuffer();
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  return toHex(hashBuffer);
}

// SHA-256 of each consecutive CHUNK_SIZE slice, in order.
export async function chunkHashes(blob, chunkSize = CHUNK_SIZE) {
  const hashes = [];
  for (let offset = 0; offset < blob.size; offset += chunkSize) {
    hashes.push(await sha256Hex(blob.slice(offset, offset + chunkSize)));
  }
  return hashes;
}

// The session ID travels inside the downloaded filename:
// recording-<uuid>.mp4
export function buildRecordingFilename(sessionId) {
  return `recording-${sessionId}.mp4`;
}

export function extractSessionIdFromFilename(filename) {
  const match = filename.match(/recording-([a-f0-9-]{36})/i);
  return match ? match[1] : null;
}
