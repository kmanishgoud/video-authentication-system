import { computeVerdict, VERDICTS } from './verdict';

const session = { final_hash: 'full-hash' };
const ledger = ['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9'];

describe('computeVerdict', () => {
  test('unknown session when no session row exists', () => {
    expect(computeVerdict({ uploadedHash: 'x', session: null })).toEqual({
      verdict: VERDICTS.UNKNOWN_SESSION,
      confidence: null,
    });
  });

  test('full match returns authentic at 100%', () => {
    expect(
      computeVerdict({ uploadedHash: 'full-hash', session, ledgerHashes: ledger })
    ).toEqual({ verdict: VERDICTS.AUTHENTIC_FULL, confidence: 100 });
  });

  // Regression test for the original bug: a session with no stored chunks
  // used to be reported as FAKE.
  test('session without stored chunks is NOT REGISTERED, never FAKE', () => {
    const result = computeVerdict({
      uploadedHash: 'other',
      session,
      ledgerHashes: [],
      uploadedChunkHashes: ['c0'],
    });
    expect(result.verdict).toBe(VERDICTS.NOT_REGISTERED);
    expect(result.verdict).not.toBe(VERDICTS.FAKE);
  });

  test('session with an empty final hash does not count as a full match', () => {
    const result = computeVerdict({
      uploadedHash: '',
      session: { final_hash: '' },
      ledgerHashes: [],
      uploadedChunkHashes: [],
    });
    expect(result.verdict).toBe(VERDICTS.NOT_REGISTERED);
  });

  test('90% of chunks matching is authentic (partial)', () => {
    const uploaded = [...ledger.slice(0, 9), 'edited'];
    expect(
      computeVerdict({ uploadedHash: 'x', session, ledgerHashes: ledger, uploadedChunkHashes: uploaded })
    ).toEqual({ verdict: VERDICTS.AUTHENTIC_PARTIAL, confidence: 90 });
  });

  test('between 40% and 90% is suspicious', () => {
    const uploaded = [...ledger.slice(0, 5), 'e1', 'e2', 'e3', 'e4', 'e5'];
    expect(
      computeVerdict({ uploadedHash: 'x', session, ledgerHashes: ledger, uploadedChunkHashes: uploaded })
    ).toEqual({ verdict: VERDICTS.SUSPICIOUS, confidence: 50 });
  });

  test('exactly 40% is suspicious, just below is fake', () => {
    const forty = [...ledger.slice(0, 4), 'e1', 'e2', 'e3', 'e4', 'e5', 'e6'];
    const thirty = [...ledger.slice(0, 3), 'e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7'];
    expect(
      computeVerdict({ uploadedHash: 'x', session, ledgerHashes: ledger, uploadedChunkHashes: forty }).verdict
    ).toBe(VERDICTS.SUSPICIOUS);
    expect(
      computeVerdict({ uploadedHash: 'x', session, ledgerHashes: ledger, uploadedChunkHashes: thirty })
    ).toEqual({ verdict: VERDICTS.FAKE, confidence: 30 });
  });

  test('completely different footage is fake', () => {
    expect(
      computeVerdict({ uploadedHash: 'x', session, ledgerHashes: ledger, uploadedChunkHashes: ['z1', 'z2'] })
    ).toEqual({ verdict: VERDICTS.FAKE, confidence: 0 });
  });
});
