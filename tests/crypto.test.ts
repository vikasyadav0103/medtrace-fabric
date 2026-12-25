import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatTimestamp,
  generateTxId,
  sha256Hex,
  sha256HexFallback,
  shortHash,
} from '../src/lib/crypto';

// FIPS 180-4 / NIST SHA-256 test vectors.
const VECTORS: Array<[string, string]> = [
  ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  [
    'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
  ],
  [
    'abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu',
    'cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1',
  ],
];

test('SHA-256 fallback matches FIPS 180-4 vectors', () => {
  for (const [input, expected] of VECTORS) {
    assert.equal(sha256HexFallback(input), expected, `fallback vector failed for ${JSON.stringify(input)}`);
  }
});

test('Web Crypto path and pure TypeScript fallback agree', async () => {
  for (const [input, expected] of VECTORS) {
    assert.equal(await sha256Hex(input), expected, `sha256Hex vector failed for ${JSON.stringify(input)}`);
  }

  // Exercise padding boundaries (55/56/57/63/64/65 byte boundary cases), multi-block input and UTF-8.
  const inputs = [
    'a'.repeat(54),
    'a'.repeat(55),
    'a'.repeat(56),
    'a'.repeat(57),
    'a'.repeat(63),
    'a'.repeat(64),
    'a'.repeat(65),
    'a'.repeat(119),
    'a'.repeat(120),
    'a'.repeat(128),
    'a'.repeat(1000),
    'héllo 🌍 冷鏈 — cold-chain',
    '\u0000\u0001\u00ff',
  ];
  for (const input of inputs) {
    const webCryptoResult = await sha256Hex(input);
    assert.match(webCryptoResult, /^[0-9a-f]{64}$/);
    assert.equal(webCryptoResult, sha256HexFallback(input), `digest mismatch for input of length ${input.length}`);
  }
});

test('SHA-256 output is deterministic and avalanche-sensitive', async () => {
  const first = await sha256Hex('cold-chain-lot-1');
  const second = await sha256Hex('cold-chain-lot-1');
  const changed = await sha256Hex('cold-chain-lot-2');
  assert.equal(first, second);
  assert.notEqual(first, changed);
  assert.match(first, /^[0-9a-f]{64}$/);
});

test('generateTxId returns unique 64-character hex identifiers', async () => {
  const first = await generateTxId('CreateAsset:LOT-1:manufacturer');
  const second = await generateTxId('CreateAsset:LOT-1:manufacturer');
  const third = await generateTxId('DispatchToCarrier:LOT-1:manufacturer');
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.match(second, /^[0-9a-f]{64}$/);
  assert.notEqual(first, second);
  assert.notEqual(first, third);
});

test('shortHash abbreviates only long values', () => {
  const hash = 'a'.repeat(64);
  assert.equal(shortHash(hash), `aaaaaaaaaa…aaaaaa`);
  assert.equal(shortHash(hash, 6, 4), `aaaaaa…aaaa`);
  assert.equal(shortHash('short'), 'short');
  assert.equal(shortHash(''), '');
});

test('formatTimestamp produces readable UTC output and is tolerant of bad input', () => {
  assert.equal(formatTimestamp('2026-12-23T06:10:00.000Z'), '2026-12-23 06:10:00 UTC');
  assert.equal(formatTimestamp('not-a-date'), 'not-a-date');
});
