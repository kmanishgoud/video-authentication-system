import { webcrypto } from 'crypto';
import { Blob as NodeBlob } from 'buffer';
import {
  sha256Hex,
  chunkHashes,
  buildRecordingFilename,
  extractSessionIdFromFilename,
} from './hashing';

// jsdom does not ship Web Crypto or Blob.arrayBuffer, so use Node's.
beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
});

const blobOf = (text) => new NodeBlob([text]);

describe('hashing', () => {
  test('sha256Hex matches the known SHA-256 of "abc"', async () => {
    expect(await sha256Hex(blobOf('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
  });

  test('chunkHashes slices in order and keeps a short last chunk', async () => {
    const hashes = await chunkHashes(blobOf('abcdefg'), 3); // abc | def | g
    expect(hashes).toHaveLength(3);
    expect(hashes[0]).toBe(await sha256Hex(blobOf('abc')));
    expect(hashes[2]).toBe(await sha256Hex(blobOf('g')));
  });

  test('chunkHashes of an empty file is an empty list', async () => {
    expect(await chunkHashes(blobOf(''), 3)).toEqual([]);
  });

  test('session ID round trips through the filename', () => {
    const id = '550e8400-e29b-41d4-a716-446655440000';
    expect(extractSessionIdFromFilename(buildRecordingFilename(id))).toBe(id);
  });

  test('filename without a session ID returns null', () => {
    expect(extractSessionIdFromFilename('dashcam.mp4')).toBeNull();
  });
});
