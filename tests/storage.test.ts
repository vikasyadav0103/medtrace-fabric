import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePersistedLedger } from '../src/lib/storage';
import {
  buildGenesisAndSeedBlocks,
  getInitialAssets,
  verifyLedgerIntegrity,
} from '../src/lib/fabricEngine';

async function seedState() {
  return {
    assets: getInitialAssets(),
    blocks: await buildGenesisAndSeedBlocks(),
    activeRole: 'manufacturer',
    policyId: 'MAJORITY',
  };
}

function serialized(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    assets: getInitialAssets(),
    blocks: [
      // A compact, structurally valid block is enough for hydration-shape tests.
      {
        blockNumber: 0,
        channelId: 'supplychain-channel',
        timestamp: '2026-12-19T08:00:00.000Z',
        previousHash: '0'.repeat(64),
        dataHash: 'a'.repeat(64),
        blockHash: 'b'.repeat(64),
        ordererId: 'orderer.fabric.example.com',
        txCount: 1,
        transactions: [
          {
            txId: '0'.repeat(64),
            channelId: 'supplychain-channel',
            chaincodeId: 'cscc',
            chaincodeVersion: '2.5.10',
            fn: 'InitLedger',
            args: ['ManufacturerMSP'],
            invokerMsp: 'ManufacturerMSP',
            invokerRole: 'manufacturer',
            invokerName: 'Network Admin',
            humanSummary: 'Genesis',
            timestamp: '2026-12-19T08:00:00.000Z',
            rwSet: { reads: [], writes: [{ key: 'CHANNEL_CONFIG', isDelete: false, valueSummary: 'init' }] },
            endorsements: [
              {
                mspId: 'ManufacturerMSP',
                peerId: 'peer0.manufacturer.example.com',
                approved: true,
                reason: 'Channel policy signed',
                signaturePreview: 'MEQCI...',
                timestamp: '2026-12-19T08:00:00.000Z',
              },
            ],
            validationCode: 'VALID',
            validationMessage: 'Genesis block committed',
          },
        ],
      },
    ],
    ...overrides,
  });
}

test('parsePersistedLedger accepts a complete, valid persisted workspace', async () => {
  const state = await seedState();
  const parsed = parsePersistedLedger(JSON.stringify(state));
  assert.ok(parsed);
  assert.deepEqual(parsed, state);

  // Hydration must still recompute and verify the ledger; parsing alone is not trust.
  const checks = await verifyLedgerIntegrity(parsed.blocks);
  assert.equal(checks.length, 4);
  assert.ok(checks.every((check) => check.isValid));
});

test('parsePersistedLedger defaults legacy-but-valid role and policy when omitted', () => {
  const parsed = parsePersistedLedger(serialized());
  assert.ok(parsed);
  assert.equal(parsed.activeRole, 'manufacturer');
  assert.equal(parsed.policyId, 'MAJORITY');
});

test('parsePersistedLedger rejects absent, non-object and corrupt JSON', () => {
  for (const raw of [null, '', '   ', '{', 'null', '[]', '"text"', '42', '{}', '{"assets":[],"blocks":[]}']) {
    assert.equal(parsePersistedLedger(raw), null, `expected rejection for ${String(raw)}`);
  }
});

test('parsePersistedLedger rejects unknown roles and policies (no silent fallback)', () => {
  assert.equal(parsePersistedLedger(serialized({ activeRole: 'admin' })), null);
  assert.equal(parsePersistedLedger(serialized({ activeRole: 42 })), null);
  assert.equal(parsePersistedLedger(serialized({ activeRole: 'Manufacturer' })), null);
  assert.equal(parsePersistedLedger(serialized({ policyId: 'NONE' })), null);
  assert.equal(parsePersistedLedger(serialized({ policyId: 'majority' })), null);
  assert.equal(parsePersistedLedger(serialized({ policyId: 2 })), null);
});

test('parsePersistedLedger rejects malformed assets and duplicate lot IDs', () => {
  const base = getInitialAssets();

  assert.equal(parsePersistedLedger(serialized({ assets: [] })), null);
  assert.equal(parsePersistedLedger(serialized({ assets: [base[0], base[0]] })), null);

  const unknownOwner = structuredClone(base);
  unknownOwner[0].ownerMsp = 'EvilMSP' as (typeof base)[number]['ownerMsp'];
  assert.equal(parsePersistedLedger(serialized({ assets: unknownOwner })), null);

  const unknownStatus = structuredClone(base);
  unknownStatus[0].status = 'Lost' as (typeof base)[number]['status'];
  assert.equal(parsePersistedLedger(serialized({ assets: unknownStatus })), null);

  const missingHistory = structuredClone(base) as unknown as Array<Record<string, unknown>>;
  delete missingHistory[0].history;
  assert.equal(parsePersistedLedger(serialized({ assets: missingHistory })), null);

  const emptyHistory = structuredClone(base);
  emptyHistory[0].history = [];
  assert.equal(parsePersistedLedger(serialized({ assets: emptyHistory })), null);

  const badQuantity = structuredClone(base);
  badQuantity[0].quantity = Number.NaN;
  assert.equal(parsePersistedLedger(serialized({ assets: badQuantity })), null);

  const badHistoryActor = structuredClone(base);
  badHistoryActor[0].history[0].actorRole = 'hacker' as (typeof base)[number]['history'][number]['actorRole'];
  assert.equal(parsePersistedLedger(serialized({ assets: badHistoryActor })), null);

  const badHistoryTxId = structuredClone(base) as unknown as Array<Record<string, unknown>>;
  (badHistoryTxId[0].history as Array<Record<string, unknown>>)[0].txId = 123;
  assert.equal(parsePersistedLedger(serialized({ assets: badHistoryTxId })), null);
});

test('parsePersistedLedger rejects malformed blocks, transactions and read-write sets', () => {
  assert.equal(parsePersistedLedger(serialized({ blocks: [] })), null);
  assert.equal(parsePersistedLedger(serialized({ blocks: 'not-an-array' })), null);

  const block = JSON.parse(serialized()).blocks[0] as Record<string, unknown>;

  const missingHash = structuredClone(block);
  delete missingHash.blockHash;
  assert.equal(parsePersistedLedger(serialized({ blocks: [missingHash] })), null);

  const missingBlockNumber = structuredClone(block);
  delete missingBlockNumber.blockNumber;
  assert.equal(parsePersistedLedger(serialized({ blocks: [missingBlockNumber] })), null);

  const missingTx = structuredClone(block) as Record<string, unknown>;
  delete (missingTx.transactions as Array<Record<string, unknown>>)[0].txId;
  assert.equal(parsePersistedLedger(serialized({ blocks: [missingTx] })), null);

  const badRwSet = structuredClone(block) as Record<string, unknown>;
  ((badRwSet.transactions as Array<Record<string, unknown>>)[0].rwSet as Record<string, unknown>).writes = [{ key: 'x' }];
  assert.equal(parsePersistedLedger(serialized({ blocks: [badRwSet] })), null);

  const badEndorsement = structuredClone(block) as Record<string, unknown>;
  (
    ((badEndorsement.transactions as Array<Record<string, unknown>>)[0].endorsements as Array<Record<string, unknown>>)[0]
  ).approved = 'yes';
  assert.equal(parsePersistedLedger(serialized({ blocks: [badEndorsement] })), null);

  const badInvoker = structuredClone(block) as Record<string, unknown>;
  (badInvoker.transactions as Array<Record<string, unknown>>)[0].invokerRole = 'root';
  assert.equal(parsePersistedLedger(serialized({ blocks: [badInvoker] })), null);
});

test('parsePersistedLedger keeps a tampered-but-well-formed ledger so verification can flag it', async () => {
  const blocks = await buildGenesisAndSeedBlocks();
  const tampered = blocks.map((block, index) =>
    index === 1
      ? {
          ...block,
          tampered: true,
          transactions: block.transactions.map((tx, txIndex) =>
            txIndex === 0 ? { ...tx, args: [...tx.args.slice(0, -1), 'ALTERED'] } : tx
          ),
        }
      : block
  );

  const parsed = parsePersistedLedger(serialized({ blocks: tampered }));
  assert.ok(parsed);
  const checks = await verifyLedgerIntegrity(parsed.blocks);
  assert.equal(checks[0].isValid, true);
  assert.equal(checks[1].isValid, false);
  assert.equal(checks[2].isValid, false);
  assert.equal(checks[3].isValid, false);
});
