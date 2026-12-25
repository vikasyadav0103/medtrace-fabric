import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  AssetUpdateFunction,
  BlockHashEnvelope,
  ChaincodeFunction,
  EndorsementPolicyId,
  FabricBlock,
  FabricTransaction,
  MspId,
  SupplyChainAsset,
  TransactionDraft,
  UserRole,
  ValidationCode,
  WorkspaceTab,
} from '../src/types/fabric';
import {
  CHAINCODE_ID,
  CHANNEL_ID,
  ENDORSEMENT_POLICIES,
  ENDORSING_ORGS,
  ORDERER_ID,
  ORGANIZATIONS,
  ROLE_PERSONAS,
  ZERO_HASH,
  buildGenesisAndSeedBlocks,
  canRunAssetAction,
  computeBlockHash,
  computeDataHash,
  getAssetActionRejection,
  getInitialAssets,
  getOrg,
  getPersona,
  getRequiredEndorsements,
  getVisibleAssetsForRole,
  hasPermission,
  isTempOutOfRange,
  simulateFabricTransaction,
  verifyLedgerIntegrity,
} from '../src/lib/fabricEngine';

type SimulateResult = Awaited<ReturnType<typeof simulateFabricTransaction>>;
type State = { assets: SupplyChainAsset[]; blocks: FabricBlock[] };

const ALL_ONLINE: Record<MspId, boolean> = {
  ManufacturerMSP: true,
  LogisticsMSP: true,
  RetailerMSP: true,
  AuditorMSP: true,
};

const ALL_ROLES: UserRole[] = ['manufacturer', 'logistics', 'retailer', 'auditor'];
const ALL_FUNCTIONS: ChaincodeFunction[] = [
  'CreateAsset',
  'DispatchToCarrier',
  'LogCheckpoint',
  'ConfirmDelivery',
  'FlagExcursion',
  'RecallAsset',
];

async function freshState(): Promise<State> {
  return {
    assets: getInitialAssets(),
    blocks: await buildGenesisAndSeedBlocks(),
  };
}

function makeDraft(
  fn: ChaincodeFunction,
  assetId: string,
  overrides: Partial<TransactionDraft> = {}
): TransactionDraft {
  return {
    fn,
    assetId,
    name: 'Test Biologic Lot',
    category: 'Cold-Chain Biologics',
    batchNumber: 'BN-TEST-001',
    quantity: 500,
    unit: 'vials',
    location: 'Basel Plant A',
    temperatureC: 4.0,
    minTempC: 2.0,
    maxTempC: 8.0,
    note: 'Automated test note',
    ...overrides,
  };
}

async function run(
  state: State,
  opts: {
    fn: ChaincodeFunction;
    role: UserRole;
    assetId: string;
    overrides?: Partial<TransactionDraft>;
    peerOnline?: Partial<Record<MspId, boolean>>;
    policyId?: EndorsementPolicyId;
  }
): Promise<SimulateResult> {
  return simulateFabricTransaction({
    draft: makeDraft(opts.fn, opts.assetId, opts.overrides),
    role: opts.role,
    assets: state.assets,
    blocks: state.blocks,
    peerOnline: { ...ALL_ONLINE, ...(opts.peerOnline ?? {}) },
    policyId: opts.policyId ?? 'MAJORITY',
  });
}

function baseAsset(overrides: Partial<SupplyChainAsset> = {}): SupplyChainAsset {
  return { ...structuredClone(getInitialAssets()[1]), ...overrides };
}

function expectRejected(
  outcome: SimulateResult,
  state: State,
  expectedCode: ValidationCode,
  messageIncludes?: string
): void {
  const { simulation } = outcome;
  assert.equal(simulation.tx.validationCode, expectedCode);
  assert.equal(simulation.committedBlockNumber, null);
  assert.equal(simulation.committedAt, null);
  assert.equal(simulation.stages.propose.ok, true);
  assert.equal(simulation.stages.endorse.ok, false);
  assert.equal(simulation.stages.order.ok, false);
  assert.equal(simulation.stages.commit.ok, false);
  assert.deepEqual(simulation.tx.rwSet, { reads: [], writes: [] });
  assert.equal(
    simulation.tx.endorsements.length,
    ENDORSING_ORGS.length,
    'all endorsing organizations should report a rejection/offline status'
  );
  assert.ok(
    simulation.tx.endorsements.every((endorsement) => endorsement.approved === false),
    'no peer may approve a rejected proposal'
  );
  assert.equal(outcome.nextAssets, state.assets, 'rejected transaction must not replace world state');
  assert.equal(outcome.nextBlocks, state.blocks, 'rejected transaction must not append a block');
  assert.equal(outcome.nextAssets.length, state.assets.length);
  assert.equal(outcome.nextBlocks.length, state.blocks.length);
  if (messageIncludes !== undefined) {
    assert.ok(
      simulation.tx.validationMessage.toLowerCase().includes(messageIncludes.toLowerCase()),
      `expected validation message to include "${messageIncludes}", got "${simulation.tx.validationMessage}"`
    );
  }
}

function expectCommitted(outcome: SimulateResult): void {
  const { simulation } = outcome;
  assert.equal(simulation.tx.validationCode, 'VALID');
  assert.ok(simulation.committedBlockNumber !== null, 'committed block number must be set');
  assert.notEqual(simulation.committedAt, null, 'committed timestamp must be set');
  assert.equal(simulation.stages.propose.ok, true);
  assert.equal(simulation.stages.endorse.ok, true);
  assert.equal(simulation.stages.order.ok, true);
  assert.equal(simulation.stages.commit.ok, true);
  assert.equal(simulation.tx.endorsements.length, ENDORSING_ORGS.length);
  assert.ok(simulation.tx.endorsements.some((endorsement) => endorsement.approved));
  assert.equal(outcome.nextBlocks.length, simulation.committedBlockNumber! + 1);
  const newBlock = outcome.nextBlocks[outcome.nextBlocks.length - 1];
  assert.equal(newBlock.blockNumber, simulation.committedBlockNumber);
  assert.equal(newBlock.previousHash, simulation.committedBlockNumber === 0 ? ZERO_HASH : newBlock.previousHash);
  assert.deepEqual(newBlock.transactions, [simulation.tx]);
  assert.equal(newBlock.txCount, 1);
}

/* -------------------------------------------------------------------------- */
/* Seed ledger, hashing and verification                                      */
/* -------------------------------------------------------------------------- */

test('fresh simulated network starts with a complete, internally consistent seed ledger', async () => {
  const { assets, blocks } = await freshState();
  assert.equal(assets.length, 4);
  assert.deepEqual(
    assets.map((asset) => asset.assetId),
    ['LOT-2026-0104', 'LOT-2026-0115', 'LOT-2026-0118', 'LOT-2026-0109']
  );

  assert.equal(blocks.length, 4);
  assert.deepEqual(blocks.map((block) => block.blockNumber), [0, 1, 2, 3]);
  assert.equal(blocks[0].previousHash, ZERO_HASH);
  assert.equal(blocks[0].transactions[0].fn, 'InitLedger');

  let previousBlockHash = ZERO_HASH;
  let previousBlockTime = -Infinity;

  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index];
    assert.equal(block.blockNumber, index);
    assert.equal(block.channelId, CHANNEL_ID);
    assert.equal(block.ordererId, ORDERER_ID);
    assert.equal(block.previousHash, previousBlockHash, `block ${index} must link to its parent`);
    assert.equal(block.txCount, block.transactions.length, `block ${index} txCount must match payload`);
    assert.ok(block.transactions.length >= 1);
    assert.match(block.blockHash, /^[0-9a-f]{64}$/);
    assert.match(block.dataHash, /^[0-9a-f]{64}$/);

    const blockTime = new Date(block.timestamp).getTime();
    assert.ok(Number.isFinite(blockTime));
    assert.ok(blockTime >= previousBlockTime, 'block timestamps must not go backwards');

    for (const tx of block.transactions) {
      assert.equal(tx.channelId, CHANNEL_ID);
      assert.equal(block.transactions.filter((candidate) => candidate.txId === tx.txId).length, 1);
      assert.ok(
        new Date(tx.timestamp).getTime() <= blockTime,
        `tx ${tx.txId} cannot be timestamped after its containing block`
      );
    }

    assert.equal(await computeDataHash(block.transactions), block.dataHash, `block ${index} dataHash`);
    assert.equal(
      await computeBlockHash({
        blockNumber: block.blockNumber,
        channelId: block.channelId,
        previousHash: block.previousHash,
        dataHash: block.dataHash,
        timestamp: block.timestamp,
        ordererId: block.ordererId,
        txCount: block.txCount,
      }),
      block.blockHash,
      `block ${index} blockHash`
    );

    previousBlockHash = block.blockHash;
    previousBlockTime = blockTime;
  }

  const checks = await verifyLedgerIntegrity(blocks);
  assert.equal(checks.length, blocks.length);
  for (let index = 0; index < checks.length; index++) {
    const check = checks[index];
    assert.equal(check.blockNumber, index);
    assert.equal(check.expectedPreviousHash, index === 0 ? ZERO_HASH : blocks[index - 1].blockHash);
    assert.equal(check.computedDataHash, blocks[index].dataHash);
    assert.equal(check.computedBlockHash, blocks[index].blockHash);
    assert.equal(check.previousHashMatches, true);
    assert.equal(check.dataHashMatches, true);
    assert.equal(check.blockHashMatches, true);
    assert.equal(check.structureMatches, true);
    assert.equal(check.priorChainValid, true);
    assert.equal(check.isValid, true);
  }
});

test('every seed asset history entry is backed by the recorded block and transaction', async () => {
  const { assets, blocks } = await freshState();

  const txEntries = new Map<string, { block: FabricBlock; tx: FabricTransaction }>();
  for (const block of blocks) {
    for (const tx of block.transactions) {
      assert.equal(txEntries.has(tx.txId), false, `duplicate seed txId ${tx.txId}`);
      txEntries.set(tx.txId, { block, tx });
    }
  }

  let historyEntries = 0;
  const historyTxIds: string[] = [];

  for (const asset of assets) {
    assert.ok(asset.history.length > 0);
    assert.equal(asset.version, asset.history.length, `${asset.assetId} version should equal event count`);

    let previousHistoryTime = -Infinity;
    let previousBlockNumber = -1;

    for (const entry of asset.history) {
      historyEntries++;
      historyTxIds.push(entry.txId);

      const match = txEntries.get(entry.txId);
      assert.ok(match, `${asset.assetId} history references missing transaction ${entry.txId}`);
      assert.notEqual(entry.action, 'Genesis');
      assert.equal(match.block.blockNumber, entry.blockNumber, `${entry.txId} block number`);
      assert.equal(match.tx.fn, entry.action, `${entry.txId} chaincode function`);
      assert.equal(match.tx.invokerRole, entry.actorRole, `${entry.txId} invoker role`);
      assert.equal(match.tx.invokerMsp, entry.actorMsp, `${entry.txId} invoker MSP`);
      assert.equal(match.tx.invokerName, entry.actorName, `${entry.txId} invoker name`);
      assert.equal(match.tx.timestamp, entry.timestamp, `${entry.txId} timestamp`);
      assert.equal(match.tx.channelId, CHANNEL_ID);
      assert.equal(match.tx.chaincodeId, CHAINCODE_ID);
      assert.equal(match.tx.validationCode, 'VALID');
      assert.equal(match.tx.args[0], asset.assetId);

      if (entry.action === 'DispatchToCarrier' || entry.action === 'ConfirmDelivery' || entry.action === 'FlagExcursion') {
        assert.ok(match.tx.args.includes(entry.location), `${entry.txId} args should include ${entry.location}`);
      }

      const historyTime = new Date(entry.timestamp).getTime();
      assert.ok(Number.isFinite(historyTime));
      assert.ok(historyTime >= previousHistoryTime, `${asset.assetId} history must be chronological`);
      assert.ok(entry.blockNumber >= previousBlockNumber, `${asset.assetId} block references must be ordered`);
      previousHistoryTime = historyTime;
      previousBlockNumber = entry.blockNumber;
    }

    const last = asset.history[asset.history.length - 1];
    assert.equal(asset.lastTxId, last.txId);
    assert.equal(asset.status, last.status);
    assert.equal(asset.ownerMsp, last.toOwner);
    assert.equal(asset.location, last.location);
    assert.equal(asset.temperatureC, last.temperatureC);
    assert.equal(asset.createdAt, asset.history[0].timestamp);
    assert.equal(asset.updatedAt, last.timestamp);
  }

  const nonGenesisTxIds = [...txEntries.values()]
    .filter(({ tx }) => tx.fn !== 'InitLedger')
    .map(({ tx }) => tx.txId)
    .sort();
  assert.equal(historyEntries, 9);
  assert.deepEqual(historyTxIds.sort(), nonGenesisTxIds, 'every non-genesis seed transaction must appear in asset history');
});

test('block hashing binds all seven envelope fields and data hashing binds transaction contents', async () => {
  const envelope: BlockHashEnvelope = {
    blockNumber: 7,
    channelId: CHANNEL_ID,
    previousHash: 'a'.repeat(64),
    dataHash: 'b'.repeat(64),
    timestamp: '2026-12-24T10:00:00.000Z',
    ordererId: ORDERER_ID,
    txCount: 2,
  };
  const baseline = await computeBlockHash(envelope);
  assert.match(baseline, /^[0-9a-f]{64}$/);

  const variants: Array<[string, BlockHashEnvelope]> = [
    ['blockNumber', { ...envelope, blockNumber: 8 }],
    ['channelId', { ...envelope, channelId: 'other-channel' }],
    ['previousHash', { ...envelope, previousHash: 'c'.repeat(64) }],
    ['dataHash', { ...envelope, dataHash: 'd'.repeat(64) }],
    ['timestamp', { ...envelope, timestamp: '2026-12-24T10:00:01.000Z' }],
    ['ordererId', { ...envelope, ordererId: 'orderer.other.example.com' }],
    ['txCount', { ...envelope, txCount: 3 }],
  ];

  for (const [field, variant] of variants) {
    const changedHash = await computeBlockHash(variant);
    assert.match(changedHash, /^[0-9a-f]{64}$/);
    assert.notEqual(changedHash, baseline, `changing ${field} must change the block hash`);
  }

  const { blocks } = await freshState();
  const block = blocks[2];
  const originalDataHash = await computeDataHash(block.transactions);
  assert.equal(originalDataHash, block.dataHash);

  const mutatedTransactions = structuredClone(block.transactions);
  const firstTx = mutatedTransactions[0];
  firstTx.args = [...firstTx.args.slice(0, -1), 'TAMPERED'];
  assert.notEqual(await computeDataHash(mutatedTransactions), originalDataHash);

  const reversedTransactions = [...block.transactions].reverse();
  assert.notEqual(await computeDataHash(reversedTransactions), originalDataHash);
});

test('tampering any transaction invalidates that block and every descendant block', async (t) => {
  for (let tamperedIndex = 0; tamperedIndex < 4; tamperedIndex++) {
    await t.test(`block ${tamperedIndex} transaction tamper cascades`, async () => {
      const blocks = await buildGenesisAndSeedBlocks();
      const before = structuredClone(blocks);
      blocks[tamperedIndex].transactions[0].args = [
        ...blocks[tamperedIndex].transactions[0].args.slice(0, -1),
        'ALTERED_VALUE',
      ];
      const tamperedSnapshot = structuredClone(blocks);

      const checks = await verifyLedgerIntegrity(blocks);
      assert.deepEqual(blocks, tamperedSnapshot, 'verification must be pure and not mutate blocks');

      for (let index = 0; index < checks.length; index++) {
        const check = checks[index];
        if (index < tamperedIndex) {
          assert.equal(check.isValid, true, `block ${index} before the tamper must stay valid`);
          assert.equal(check.priorChainValid, true);
        } else if (index === tamperedIndex) {
          assert.equal(check.previousHashMatches, true);
          assert.equal(check.dataHashMatches, false);
          assert.equal(check.blockHashMatches, false);
          assert.equal(check.structureMatches, true);
          assert.equal(check.priorChainValid, true);
          assert.equal(check.isValid, false);
        } else {
          assert.equal(check.priorChainValid, false, `descendant ${index} must lose prior-chain trust`);
          assert.equal(check.isValid, false, `descendant ${index} must be invalid`);
          if (index === tamperedIndex + 1) {
            assert.equal(check.previousHashMatches, false, 'the immediate child link must not match');
          }
        }
      }

      // Restoring the original transaction makes the ledger verify again.
      const restoredChecks = await verifyLedgerIntegrity(before);
      assert.ok(restoredChecks.every((check) => check.isValid));
    });
  }
});

test('tampering any block header field or structural invariant is detected', async (t) => {
  const cases: Array<{
    name: string;
    mutate: (block: FabricBlock) => void;
    expected: {
      structureMatches: boolean;
      dataHashMatches: boolean;
      blockHashMatches: boolean;
      previousHashMatches: boolean;
    };
  }> = [
    {
      name: 'blockNumber',
      mutate: (block) => {
        block.blockNumber = 42;
      },
      expected: { structureMatches: false, dataHashMatches: true, blockHashMatches: false, previousHashMatches: true },
    },
    {
      name: 'channelId',
      mutate: (block) => {
        block.channelId = 'evil-channel';
      },
      expected: { structureMatches: false, dataHashMatches: true, blockHashMatches: false, previousHashMatches: true },
    },
    {
      name: 'timestamp',
      mutate: (block) => {
        block.timestamp = '2030-01-01T00:00:00.000Z';
      },
      expected: { structureMatches: true, dataHashMatches: true, blockHashMatches: false, previousHashMatches: true },
    },
    {
      name: 'ordererId',
      mutate: (block) => {
        block.ordererId = 'evil.orderer.example.com';
      },
      expected: { structureMatches: true, dataHashMatches: true, blockHashMatches: false, previousHashMatches: true },
    },
    {
      name: 'txCount',
      mutate: (block) => {
        block.txCount += 1;
      },
      expected: { structureMatches: false, dataHashMatches: true, blockHashMatches: false, previousHashMatches: true },
    },
    {
      name: 'stored dataHash',
      mutate: (block) => {
        block.dataHash = 'f'.repeat(64);
      },
      expected: { structureMatches: true, dataHashMatches: false, blockHashMatches: true, previousHashMatches: true },
    },
    {
      name: 'previousHash',
      mutate: (block) => {
        block.previousHash = 'e'.repeat(64);
      },
      expected: { structureMatches: true, dataHashMatches: true, blockHashMatches: false, previousHashMatches: false },
    },
  ];

  for (const testCase of cases) {
    await t.test(testCase.name, async () => {
      const blocks = await buildGenesisAndSeedBlocks();
      testCase.mutate(blocks[2]);
      const checks = await verifyLedgerIntegrity(blocks);

      assert.equal(checks[0].isValid, true);
      assert.equal(checks[1].isValid, true);

      const self = checks[2];
      assert.equal(self.priorChainValid, true);
      assert.equal(self.structureMatches, testCase.expected.structureMatches);
      assert.equal(self.dataHashMatches, testCase.expected.dataHashMatches);
      assert.equal(self.blockHashMatches, testCase.expected.blockHashMatches);
      assert.equal(self.previousHashMatches, testCase.expected.previousHashMatches);
      assert.equal(self.isValid, false);

      assert.equal(checks[3].priorChainValid, false, 'every descendant must be invalid once an ancestor fails');
      assert.equal(checks[3].isValid, false);
    });
  }
});

test('missing transactions, cross-channel transactions and missing blocks are caught', async () => {
  {
    const blocks = await buildGenesisAndSeedBlocks();
    blocks[1].transactions.pop();
    const checks = await verifyLedgerIntegrity(blocks);
    assert.equal(checks[1].dataHashMatches, false);
    assert.equal(checks[1].blockHashMatches, false);
    assert.equal(checks[1].structureMatches, false);
    assert.equal(checks[1].isValid, false);
    assert.equal(checks[2].isValid, false);
    assert.equal(checks[3].isValid, false);
  }

  {
    const blocks = await buildGenesisAndSeedBlocks();
    blocks[1].transactions[0].channelId = 'other-channel';
    const checks = await verifyLedgerIntegrity(blocks);
    assert.equal(checks[1].dataHashMatches, false);
    assert.equal(checks[1].blockHashMatches, false);
    assert.equal(checks[1].structureMatches, false);
    assert.equal(checks[1].isValid, false);
    assert.equal(checks[2].isValid, false);
    assert.equal(checks[3].isValid, false);
  }

  {
    const blocks = await buildGenesisAndSeedBlocks();
    const withoutBlockOne = [blocks[0], blocks[2], blocks[3]];
    const checks = await verifyLedgerIntegrity(withoutBlockOne);
    assert.equal(checks.length, 3);
    assert.equal(checks[0].isValid, true);
    assert.equal(checks[1].isValid, false);
    assert.equal(checks[1].structureMatches, false, 'block 2 appears at index 1 after block 1 is removed');
    assert.equal(checks[2].isValid, false);
    assert.equal(checks[2].priorChainValid, false);
  }

  assert.deepEqual(await verifyLedgerIntegrity([]), []);
});

/* -------------------------------------------------------------------------- */
/* RBAC, policy and visibility helpers                                        */
/* -------------------------------------------------------------------------- */

test('roles, organizations and endorsement policy helpers fail closed on unknown values', () => {
  assert.equal(ORGANIZATIONS.length, 4);
  assert.deepEqual(ORGANIZATIONS.map((org) => org.mspId), [
    'ManufacturerMSP',
    'LogisticsMSP',
    'RetailerMSP',
    'AuditorMSP',
  ]);
  assert.equal(getOrg('ManufacturerMSP').shortName, 'Manufacturer');
  assert.equal(getOrg('LogisticsMSP').shortName, 'Logistics');
  assert.equal(getOrg('RetailerMSP').shortName, 'Retailer');
  assert.equal(getOrg('AuditorMSP').shortName, 'Regulator / Auditor');
  assert.equal(ORGANIZATIONS.find((org) => org.mspId === 'AuditorMSP')?.endorsesBlocks, false);
  assert.throws(() => getOrg('EvilMSP' as MspId), /Unknown organization MSP/);

  assert.equal(getPersona('manufacturer').fullName, 'Elena Hartmann');
  assert.equal(getPersona('logistics').fullName, 'Marcus Lind');
  assert.equal(getPersona('retailer').fullName, 'Priya Nair');
  assert.equal(getPersona('auditor').fullName, 'David Okafor');
  assert.throws(() => getPersona('intruder' as UserRole), /Unknown user role/);

  assert.deepEqual(ENDORSING_ORGS.map((org) => org.mspId), [
    'ManufacturerMSP',
    'LogisticsMSP',
    'RetailerMSP',
  ]);
  assert.deepEqual(ENDORSEMENT_POLICIES.map((policy) => policy.id), ['MAJORITY', 'ALL_ORGS', 'ANY_ORG']);
  assert.equal(getRequiredEndorsements('MAJORITY'), 2);
  assert.equal(getRequiredEndorsements('ALL_ORGS'), 3);
  assert.equal(getRequiredEndorsements('ANY_ORG'), 1);
  assert.throws(() => getRequiredEndorsements('SINGLE_PEER' as EndorsementPolicyId), /Unknown endorsement policy/);
});

test('role personas expose the expected permitted actions, tabs and permissions', () => {
  const expectedActions: Record<UserRole, ChaincodeFunction[]> = {
    manufacturer: ['CreateAsset', 'DispatchToCarrier', 'RecallAsset'],
    logistics: ['LogCheckpoint', 'FlagExcursion'],
    retailer: ['ConfirmDelivery', 'FlagExcursion'],
    auditor: [],
  };
  const expectedTabs: Record<UserRole, WorkspaceTab[]> = {
    manufacturer: ['shipments', 'access', 'flow', 'java-kit'],
    logistics: ['shipments', 'access', 'flow'],
    retailer: ['shipments', 'access'],
    auditor: ['shipments', 'access', 'audit', 'flow', 'java-kit'],
  };

  for (const role of ALL_ROLES) {
    const persona = getPersona(role);
    assert.deepEqual(persona.allowedActions, expectedActions[role]);
    assert.deepEqual(persona.allowedTabs, expectedTabs[role]);
    assert.equal(ROLE_PERSONAS.filter((candidate) => candidate.id === role).length, 1);
  }

  assert.equal(hasPermission('manufacturer', 'create_lot'), true);
  assert.equal(hasPermission('manufacturer', 'tamper_test'), false);
  assert.equal(hasPermission('logistics', 'view_audit_trail'), false);
  assert.equal(hasPermission('retailer', 'confirm_delivery'), true);
  assert.equal(hasPermission('retailer', 'export_java'), false);
  assert.equal(hasPermission('auditor', 'view_all_lots'), true);
  assert.equal(hasPermission('auditor', 'tamper_test'), true);
  assert.equal(hasPermission('auditor', 'create_lot'), false);
});

test('asset visibility is scoped per organization role', () => {
  const assets = getInitialAssets();
  assert.deepEqual(
    getVisibleAssetsForRole(assets, 'auditor').map((asset) => asset.assetId),
    ['LOT-2026-0104', 'LOT-2026-0115', 'LOT-2026-0118', 'LOT-2026-0109']
  );
  assert.deepEqual(
    getVisibleAssetsForRole(assets, 'manufacturer').map((asset) => asset.assetId),
    ['LOT-2026-0104', 'LOT-2026-0115', 'LOT-2026-0118', 'LOT-2026-0109']
  );
  // Logistics sees its own custody history and every lot awaiting pickup; retailer sees its own lots and inbound transit.
  assert.deepEqual(
    getVisibleAssetsForRole(assets, 'logistics').map((asset) => asset.assetId),
    ['LOT-2026-0104', 'LOT-2026-0115', 'LOT-2026-0118', 'LOT-2026-0109']
  );
  assert.deepEqual(
    getVisibleAssetsForRole(assets, 'retailer').map((asset) => asset.assetId),
    ['LOT-2026-0104', 'LOT-2026-0118', 'LOT-2026-0109']
  );

  // A newly created lot is invisible to retailers until it is assigned in transit, but visible to logistics while awaiting pickup.
  const stagedOnly = assets.filter((asset) => asset.assetId === 'LOT-2026-0115');
  assert.deepEqual(getVisibleAssetsForRole(stagedOnly, 'retailer'), []);
  assert.deepEqual(getVisibleAssetsForRole(stagedOnly, 'logistics'), stagedOnly);

  assert.equal(isTempOutOfRange({ temperatureC: 2.0, minTempC: 2.0, maxTempC: 8.0 }), false);
  assert.equal(isTempOutOfRange({ temperatureC: 8.0, minTempC: 2.0, maxTempC: 8.0 }), false);
  assert.equal(isTempOutOfRange({ temperatureC: 8.1, minTempC: 2.0, maxTempC: 8.0 }), true);
  assert.equal(isTempOutOfRange({ temperatureC: 1.9, minTempC: 2.0, maxTempC: 8.0 }), true);
});

test('UI action guards mirror engine custody and state rules', () => {
  const assets = getInitialAssets();
  const [excursionLot, stagedLot, transitLot, deliveredLot] = assets;

  const cases: Array<{
    asset: SupplyChainAsset;
    role: UserRole;
    fn: AssetUpdateFunction;
    expected: ValidationCode | null;
  }> = [
    // LOT-2026-0104: Logistics custody, Excursion Flagged, originated by Manufacturer
    { asset: excursionLot, role: 'manufacturer', fn: 'DispatchToCarrier', expected: 'ACCESS_DENIED_OWNER' },
    { asset: excursionLot, role: 'logistics', fn: 'LogCheckpoint', expected: null },
    { asset: excursionLot, role: 'logistics', fn: 'FlagExcursion', expected: 'INVALID_STATE' },
    { asset: excursionLot, role: 'retailer', fn: 'FlagExcursion', expected: 'INVALID_STATE' },
    { asset: excursionLot, role: 'retailer', fn: 'ConfirmDelivery', expected: null },
    { asset: excursionLot, role: 'logistics', fn: 'ConfirmDelivery', expected: 'ACCESS_DENIED_ROLE' },
    { asset: excursionLot, role: 'manufacturer', fn: 'RecallAsset', expected: null },

    // LOT-2026-0115: Manufacturer custody, Awaiting Pickup
    { asset: stagedLot, role: 'manufacturer', fn: 'DispatchToCarrier', expected: null },
    { asset: stagedLot, role: 'manufacturer', fn: 'RecallAsset', expected: null },
    { asset: stagedLot, role: 'logistics', fn: 'LogCheckpoint', expected: 'ACCESS_DENIED_OWNER' },
    { asset: stagedLot, role: 'retailer', fn: 'FlagExcursion', expected: 'INVALID_STATE' },
    { asset: stagedLot, role: 'manufacturer', fn: 'FlagExcursion', expected: 'ACCESS_DENIED_ROLE' },

    // LOT-2026-0118: Logistics custody, In Transit
    { asset: transitLot, role: 'logistics', fn: 'LogCheckpoint', expected: null },
    { asset: transitLot, role: 'logistics', fn: 'FlagExcursion', expected: null },
    { asset: transitLot, role: 'retailer', fn: 'FlagExcursion', expected: null },
    { asset: transitLot, role: 'retailer', fn: 'ConfirmDelivery', expected: null },
    { asset: transitLot, role: 'manufacturer', fn: 'DispatchToCarrier', expected: 'ACCESS_DENIED_OWNER' },
    { asset: transitLot, role: 'logistics', fn: 'ConfirmDelivery', expected: 'ACCESS_DENIED_ROLE' },
    { asset: transitLot, role: 'retailer', fn: 'RecallAsset', expected: 'ACCESS_DENIED_ROLE' },
    { asset: transitLot, role: 'manufacturer', fn: 'RecallAsset', expected: null },

    // LOT-2026-0109: Retailer custody, Delivered, originated by Manufacturer
    { asset: deliveredLot, role: 'manufacturer', fn: 'RecallAsset', expected: null },
    { asset: deliveredLot, role: 'retailer', fn: 'ConfirmDelivery', expected: 'INVALID_STATE' },
    { asset: deliveredLot, role: 'retailer', fn: 'FlagExcursion', expected: 'INVALID_STATE' },
    { asset: deliveredLot, role: 'logistics', fn: 'LogCheckpoint', expected: 'ACCESS_DENIED_OWNER' },
    { asset: deliveredLot, role: 'manufacturer', fn: 'DispatchToCarrier', expected: 'ACCESS_DENIED_OWNER' },
    { asset: deliveredLot, role: 'auditor', fn: 'RecallAsset', expected: 'ACCESS_DENIED_ROLE' },
  ];

  for (const testCase of cases) {
    const rejection = getAssetActionRejection(testCase.asset, testCase.role, testCase.fn);
    assert.equal(
      canRunAssetAction(testCase.asset, testCase.role, testCase.fn),
      testCase.expected === null,
      `${testCase.role} ${testCase.fn} on ${testCase.asset.assetId}`
    );
    if (testCase.expected === null) {
      assert.equal(rejection, null, `${testCase.role} ${testCase.fn} on ${testCase.asset.assetId}`);
    } else {
      assert.ok(rejection, `${testCase.role} ${testCase.fn} on ${testCase.asset.assetId} should be rejected`);
      assert.equal(rejection.code, testCase.expected, `${testCase.role} ${testCase.fn} on ${testCase.asset.assetId}`);
      assert.ok(rejection.message.length > 0);
    }
  }
});

/* -------------------------------------------------------------------------- */
/* RBAC and validation precedence                                             */
/* -------------------------------------------------------------------------- */

test('every action outside a role allow-list fails with ACCESS_DENIED_ROLE before touching state', async () => {
  const state = await freshState();
  let checked = 0;

  for (const role of ALL_ROLES) {
    const allowed = getPersona(role).allowedActions;
    for (const fn of ALL_FUNCTIONS) {
      if (allowed.includes(fn)) continue;
      checked++;

      const assetId = fn === 'CreateAsset' ? 'LOT-2026-9999' : 'LOT-2026-0115';
      const outcome = await run(state, { fn, role, assetId });

      expectRejected(outcome, state, 'ACCESS_DENIED_ROLE', 'access denied');
      assert.equal(outcome.simulation.tx.invokerRole, role);
      assert.equal(outcome.simulation.tx.invokerMsp, getPersona(role).mspId);
      assert.equal(outcome.simulation.tx.fn, fn);
      assert.equal(outcome.nextAssets.some((asset) => asset.assetId === 'LOT-2026-9999'), false);
    }
  }

  assert.equal(checked, 17);
});

test('role check takes precedence over invalid input, missing assets and offline peers', async () => {
  const state = await freshState();
  const allOffline = { ManufacturerMSP: false, LogisticsMSP: false, RetailerMSP: false, AuditorMSP: false };

  // Auditor sends garbage for CreateAsset while every endorsing peer is offline.
  const denied = await run(state, {
    fn: 'CreateAsset',
    role: 'auditor',
    assetId: '',
    overrides: { quantity: -1, location: '', minTempC: 10, maxTempC: 1 },
    peerOnline: allOffline,
  });
  expectRejected(denied, state, 'ACCESS_DENIED_ROLE');

  // Manufacturer is allowed to create, but cannot run a checkpoint even on an existing lot.
  const deniedCheckpoint = await run(state, {
    fn: 'LogCheckpoint',
    role: 'manufacturer',
    assetId: 'LOT-2026-0118',
    overrides: { temperatureC: Number.NaN },
  });
  expectRejected(deniedCheckpoint, state, 'ACCESS_DENIED_ROLE');
});

test('input validation rejects malformed CreateAsset drafts with INVALID_INPUT', async () => {
  const state = await freshState();
  const invalidCases: Array<[string, Partial<TransactionDraft>, RegExp]> = [
    ['blank assetId', { assetId: '   ' }, /lot id is required/i],
    ['blank name', { name: '   ' }, /product name is required/i],
    ['zero quantity', { quantity: 0 }, /quantity must be a number greater than zero/i],
    ['negative quantity', { quantity: -5 }, /quantity must be a number greater than zero/i],
    ['NaN quantity', { quantity: Number.NaN }, /quantity must be a number greater than zero/i],
    ['infinite quantity', { quantity: Number.POSITIVE_INFINITY }, /quantity must be a number greater than zero/i],
    ['blank location', { location: '   ' }, /facility \/ location is required/i],
    ['NaN temperature', { temperatureC: Number.NaN }, /temperature reading must be a finite number/i],
    ['infinite temperature', { temperatureC: Number.POSITIVE_INFINITY }, /temperature reading must be a finite number/i],
    ['NaN min temp', { minTempC: Number.NaN }, /safe temperature limits must be finite numbers/i],
    ['infinite max temp', { maxTempC: Number.NEGATIVE_INFINITY }, /safe temperature limits must be finite numbers/i],
    ['equal limits', { minTempC: 8, maxTempC: 8 }, /safe minimum temperature must be lower than safe maximum temperature/i],
    ['inverted limits', { minTempC: 9, maxTempC: 8 }, /safe minimum temperature must be lower than safe maximum temperature/i],
  ];

  for (const [label, overrides, pattern] of invalidCases) {
    const outcome = await run(state, {
      fn: 'CreateAsset',
      role: 'manufacturer',
      assetId: 'LOT-2026-9999',
      overrides,
    });
    expectRejected(outcome, state, 'INVALID_INPUT');
    assert.match(outcome.simulation.tx.validationMessage, pattern, label);
    assert.equal(outcome.simulation.tx.args[0], (overrides.assetId ?? 'LOT-2026-9999').trim());
  }
});

test('input validation runs before duplicate/existence checks and applies to update actions', async () => {
  const state = await freshState();

  // Existing ID with invalid quantity reports the input problem, not ASSET_EXISTS.
  const duplicateWithBadInput = await run(state, {
    fn: 'CreateAsset',
    role: 'manufacturer',
    assetId: 'LOT-2026-0115',
    overrides: { quantity: 0 },
  });
  expectRejected(duplicateWithBadInput, state, 'INVALID_INPUT');

  // Missing lot with invalid dispatch input reports the input problem, not ASSET_NOT_FOUND.
  const missingWithBadInput = await run(state, {
    fn: 'DispatchToCarrier',
    role: 'manufacturer',
    assetId: 'LOT-DOES-NOT-EXIST',
    overrides: { location: '  ' },
  });
  expectRejected(missingWithBadInput, state, 'INVALID_INPUT');

  const invalidUpdateCases: Array<{
    fn: ChaincodeFunction;
    role: UserRole;
    assetId: string;
    overrides: Partial<TransactionDraft>;
    pattern: RegExp;
  }> = [
    { fn: 'DispatchToCarrier', role: 'manufacturer', assetId: 'LOT-2026-0115', overrides: { location: '   ' }, pattern: /location is required/i },
    { fn: 'DispatchToCarrier', role: 'manufacturer', assetId: 'LOT-2026-0115', overrides: { temperatureC: Number.NaN }, pattern: /temperature reading/i },
    { fn: 'LogCheckpoint', role: 'logistics', assetId: 'LOT-2026-0118', overrides: { assetId: '   ' }, pattern: /lot id is required/i },
    { fn: 'LogCheckpoint', role: 'logistics', assetId: 'LOT-2026-0118', overrides: { temperatureC: Number.POSITIVE_INFINITY }, pattern: /temperature reading/i },
    { fn: 'ConfirmDelivery', role: 'retailer', assetId: 'LOT-2026-0118', overrides: { location: '' }, pattern: /location is required/i },
    { fn: 'FlagExcursion', role: 'logistics', assetId: 'LOT-2026-0118', overrides: { temperatureC: Number.NaN }, pattern: /temperature reading/i },
    { fn: 'RecallAsset', role: 'manufacturer', assetId: 'LOT-2026-0115', overrides: { assetId: ' ' }, pattern: /lot id is required/i },
  ];

  for (const testCase of invalidUpdateCases) {
    const outcome = await run(state, testCase);
    expectRejected(outcome, state, 'INVALID_INPUT');
    assert.match(outcome.simulation.tx.validationMessage, testCase.pattern);
  }
});

test('duplicate lot IDs and missing lots use dedicated validation codes', async () => {
  const state = await freshState();

  const duplicate = await run(state, {
    fn: 'CreateAsset',
    role: 'manufacturer',
    assetId: 'LOT-2026-0115',
  });
  expectRejected(duplicate, state, 'ASSET_EXISTS', 'already exists');

  const caseInsensitiveDuplicate = await run(state, {
    fn: 'CreateAsset',
    role: 'manufacturer',
    assetId: 'lot-2026-0115',
  });
  expectRejected(caseInsensitiveDuplicate, state, 'ASSET_EXISTS');

  const notFoundCases: Array<{ fn: ChaincodeFunction; role: UserRole }> = [
    { fn: 'DispatchToCarrier', role: 'manufacturer' },
    { fn: 'LogCheckpoint', role: 'logistics' },
    { fn: 'ConfirmDelivery', role: 'retailer' },
    { fn: 'FlagExcursion', role: 'logistics' },
    { fn: 'FlagExcursion', role: 'retailer' },
    { fn: 'RecallAsset', role: 'manufacturer' },
  ];

  for (const testCase of notFoundCases) {
    const outcome = await run(state, {
      ...testCase,
      assetId: 'LOT-MISSING-9999',
      overrides: { location: 'Basel Plant A', temperatureC: 4.0, minTempC: 2.0, maxTempC: 8.0 },
    });
    expectRejected(outcome, state, 'ASSET_NOT_FOUND', 'was not found');
  }
});

/* -------------------------------------------------------------------------- */
/* State machine: CreateAsset / Dispatch / Checkpoint / Deliver / Flag / Recall */
/* -------------------------------------------------------------------------- */

test('CreateAsset trims inputs, ignores client-injected state, and commits block #4', async () => {
  const state = await freshState();
  const injectedDraft = {
    ...makeDraft('CreateAsset', '  LOT-2026-9001  ', {
      name: '  Chilled Biologic Pack  ',
      category: '  Cold-Chain Biologics  ',
      batchNumber: '  BN-9001  ',
      quantity: 750,
      unit: '  kits  ',
      location: '  Basel Dock 7  ',
      temperatureC: 3.5,
      note: '  staged for pickup  ',
    }),
    // Hostile extra properties a tampered client could try to smuggle in.
    nextStatus: 'Delivered',
    targetMsp: 'LogisticsMSP',
    ownerMsp: 'LogisticsMSP',
    status: 'Delivered',
  } as unknown as TransactionDraft;

  const outcome = await simulateFabricTransaction({
    draft: injectedDraft,
    role: 'manufacturer',
    assets: state.assets,
    blocks: state.blocks,
    peerOnline: ALL_ONLINE,
    policyId: 'MAJORITY',
  });

  expectCommitted(outcome);
  const { simulation } = outcome;
  const tx = simulation.tx;
  assert.equal(simulation.committedBlockNumber, 4);
  assert.equal(outcome.nextBlocks.length, 5);
  assert.equal(outcome.nextAssets.length, state.assets.length + 1);

  const created = outcome.nextAssets[0];
  assert.equal(outcome.nextAssets[1], state.assets[0], 'existing assets keep their order and identity');
  assert.deepEqual(created, {
    assetId: 'LOT-2026-9001',
    name: 'Chilled Biologic Pack',
    category: 'Cold-Chain Biologics',
    batchNumber: 'BN-9001',
    quantity: 750,
    unit: 'kits',
    ownerMsp: 'ManufacturerMSP',
    originMsp: 'ManufacturerMSP',
    intendedRecipientMsp: 'RetailerMSP',
    status: 'Awaiting Pickup',
    location: 'Basel Dock 7',
    temperatureC: 3.5,
    minTempC: 2.0,
    maxTempC: 8.0,
    version: 1,
    createdAt: tx.timestamp,
    updatedAt: tx.timestamp,
    lastTxId: tx.txId,
    history: [
      {
        txId: tx.txId,
        blockNumber: 4,
        timestamp: tx.timestamp,
        action: 'CreateAsset',
        actorName: 'Elena Hartmann',
        actorRole: 'manufacturer',
        actorMsp: 'ManufacturerMSP',
        fromOwner: null,
        toOwner: 'ManufacturerMSP',
        status: 'Awaiting Pickup',
        location: 'Basel Dock 7',
        temperatureC: 3.5,
        summary: tx.humanSummary,
        note: 'staged for pickup',
      },
    ],
  });
  assert.equal(created.ownerMsp, 'ManufacturerMSP');
  assert.equal(created.status, 'Awaiting Pickup');

  assert.equal(tx.fn, 'CreateAsset');
  assert.equal(tx.invokerMsp, 'ManufacturerMSP');
  assert.equal(tx.invokerRole, 'manufacturer');
  assert.equal(tx.invokerName, 'Elena Hartmann');
  assert.deepEqual(tx.args, ['LOT-2026-9001', 'Basel Dock 7', '3.5°C']);
  assert.deepEqual(tx.rwSet, {
    reads: [],
    writes: [
      {
        key: 'LOT-2026-9001',
        isDelete: false,
        valueSummary: 'owner=ManufacturerMSP status=Awaiting Pickup qty=750 v1',
      },
    ],
  });
  assert.match(tx.humanSummary, /Elena Hartmann created Chilled Biologic Pack \(750 kits\) at Basel Dock 7\./);
  assert.equal(tx.validationMessage, 'Committed with 3/3 peer endorsements under MAJORITY.');
  assert.deepEqual(simulation.draft, {
    ...injectedDraft,
    assetId: 'LOT-2026-9001',
    name: 'Chilled Biologic Pack',
    category: 'Cold-Chain Biologics',
    batchNumber: 'BN-9001',
    quantity: 750,
    unit: 'kits',
    location: 'Basel Dock 7',
    temperatureC: 3.5,
    note: 'staged for pickup',
  });
  assert.equal(outcome.nextAssets, outcome.nextAssets);
  assert.equal(outcome.nextBlocks[4].blockNumber, 4);
  assert.equal(outcome.nextBlocks[4].previousHash, state.blocks[3].blockHash);
  assert.ok((await verifyLedgerIntegrity(outcome.nextBlocks)).every((check) => check.isValid));

  // Default optional fields when omitted / blank.
  const defaulted = await run(state, {
    fn: 'CreateAsset',
    role: 'manufacturer',
    assetId: 'LOT-2026-9002',
    overrides: { category: '', batchNumber: '', unit: '', note: '' },
  });
  expectCommitted(defaulted);
  const defaultedAsset = defaulted.nextAssets[0];
  assert.equal(defaultedAsset.category, 'Cold-Chain Biologics');
  assert.equal(defaultedAsset.batchNumber, 'BN-400');
  assert.equal(defaultedAsset.unit, 'units');
  assert.equal(defaultedAsset.history[0].note, 'Staged for carrier pickup.');
});

test('DispatchToCarrier moves staged manufacturer custody to Logistics and rejects everything else', async () => {
  for (const status of ['Manufactured', 'Quality Verified', 'Awaiting Pickup'] as const) {
    const blocks = await buildGenesisAndSeedBlocks();
    const asset = baseAsset({ assetId: 'LOT-STAGED', status, ownerMsp: 'ManufacturerMSP', version: 1 });
    const state: State = { assets: [asset], blocks };

    const outcome = await run(state, {
      fn: 'DispatchToCarrier',
      role: 'manufacturer',
      assetId: asset.assetId,
      overrides: { location: '  Basel Dock 9  ', temperatureC: 4.2, note: '  sealed  ' },
    });

    expectCommitted(outcome);
    const updated = outcome.nextAssets[0];
    assert.equal(outcome.simulation.committedBlockNumber, 4);
    assert.equal(updated.ownerMsp, 'LogisticsMSP');
    assert.equal(updated.status, 'In Transit');
    assert.equal(updated.location, 'Basel Dock 9');
    assert.equal(updated.temperatureC, 4.2);
    assert.equal(updated.minTempC, 2.0);
    assert.equal(updated.maxTempC, 6.0, 'dispatch preserves existing safe limits');
    assert.equal(updated.version, 2);
    assert.equal(updated.updatedAt, outcome.simulation.tx.timestamp);
    assert.equal(updated.lastTxId, outcome.simulation.tx.txId);
    assert.equal(updated.history.length, 2);
    assert.deepEqual(updated.history[1], {
      txId: outcome.simulation.tx.txId,
      blockNumber: 4,
      timestamp: outcome.simulation.tx.timestamp,
      action: 'DispatchToCarrier',
      actorName: 'Elena Hartmann',
      actorRole: 'manufacturer',
      actorMsp: 'ManufacturerMSP',
      fromOwner: 'ManufacturerMSP',
      toOwner: 'LogisticsMSP',
      status: 'In Transit',
      location: 'Basel Dock 9',
      temperatureC: 4.2,
      summary: outcome.simulation.tx.humanSummary,
      note: 'sealed',
    });

    const tx = outcome.simulation.tx;
    assert.deepEqual(tx.args, ['LOT-STAGED', 'Basel Dock 9', '4.2°C']);
    assert.deepEqual(tx.rwSet, {
      reads: [{ key: 'LOT-STAGED', version: 1 }],
      writes: [
        {
          key: 'LOT-STAGED',
          isDelete: false,
          valueSummary: 'owner=LogisticsMSP status=In Transit temp=4.2°C v2',
        },
      ],
    });
    assert.ok((await verifyLedgerIntegrity(outcome.nextBlocks)).every((check) => check.isValid));
  }

  const blocks = await buildGenesisAndSeedBlocks();

  // Wrong custodian always fails with ACCESS_DENIED_OWNER.
  for (const fixture of [
    { status: 'Awaiting Pickup' as const, ownerMsp: 'LogisticsMSP' as const },
    { status: 'In Transit' as const, ownerMsp: 'LogisticsMSP' as const },
    { status: 'Delivered' as const, ownerMsp: 'RetailerMSP' as const },
  ]) {
    const asset = baseAsset({ assetId: 'LOT-WRONG-OWNER', ...fixture });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, { fn: 'DispatchToCarrier', role: 'manufacturer', assetId: asset.assetId });
    expectRejected(outcome, state, 'ACCESS_DENIED_OWNER');
  }

  // Manufacturer custody alone is insufficient: only staged statuses can be dispatched.
  for (const status of ['In Transit', 'Delivered', 'Excursion Flagged', 'Recalled'] as const) {
    const asset = baseAsset({ assetId: 'LOT-BAD-STATE', status, ownerMsp: 'ManufacturerMSP' });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, { fn: 'DispatchToCarrier', role: 'manufacturer', assetId: asset.assetId });
    expectRejected(outcome, state, 'INVALID_STATE', 'only staged lots');
  }
});

test('LogCheckpoint updates transit temperature, auto-flags excursions, and keeps existing flags sticky', async () => {
  const blocks = await buildGenesisAndSeedBlocks();

  for (const temperatureC of [2.0, 8.0, 5.3]) {
    const asset = baseAsset({
      assetId: 'LOT-TRANSIT',
      ownerMsp: 'LogisticsMSP',
      status: 'In Transit',
      version: 2,
      temperatureC: 4.0,
      location: 'Basel Loading Dock',
      minTempC: 2.0,
      maxTempC: 8.0,
    });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, {
      fn: 'LogCheckpoint',
      role: 'logistics',
      assetId: asset.assetId,
      overrides: { location: '  Rotterdam Hub 4  ', temperatureC, note: '  probe checked  ' },
    });

    expectCommitted(outcome);
    const updated = outcome.nextAssets[0];
    assert.equal(updated.ownerMsp, 'LogisticsMSP');
    assert.equal(updated.status, 'In Transit');
    assert.equal(updated.location, 'Rotterdam Hub 4');
    assert.equal(updated.temperatureC, temperatureC);
    assert.equal(updated.version, 3);
    assert.equal(updated.history.length, 2);
    assert.equal(updated.history[1].action, 'LogCheckpoint');
    assert.equal(updated.history[1].status, 'In Transit');
    assert.equal(updated.history[1].fromOwner, 'LogisticsMSP');
    assert.equal(updated.history[1].toOwner, 'LogisticsMSP');
    assert.equal(updated.history[1].temperatureC, temperatureC);
    assert.equal(updated.history[1].note, 'probe checked');
    assert.equal(outcome.simulation.tx.validationCode, 'VALID');
    assert.equal(outcome.simulation.tx.validationMessage, 'Committed with 3/3 peer endorsements under MAJORITY.');
    assert.deepEqual(outcome.simulation.tx.rwSet.reads, [{ key: 'LOT-TRANSIT', version: 2 }]);
    assert.match(outcome.simulation.tx.rwSet.writes[0].valueSummary, /owner=LogisticsMSP status=In Transit/);
  }

  for (const temperatureC of [1.9, 8.1, 9.4]) {
    const asset = baseAsset({
      assetId: 'LOT-EXCURSION',
      ownerMsp: 'LogisticsMSP',
      status: 'In Transit',
      version: 2,
      temperatureC: 4.0,
    });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, {
      fn: 'LogCheckpoint',
      role: 'logistics',
      assetId: asset.assetId,
      overrides: { location: 'Frankfurt Air Cargo Bay 2', temperatureC },
    });

    expectCommitted(outcome);
    const updated = outcome.nextAssets[0];
    assert.equal(updated.ownerMsp, 'LogisticsMSP');
    assert.equal(updated.status, 'Excursion Flagged');
    assert.equal(updated.temperatureC, temperatureC);
    assert.equal(updated.history[1].status, 'Excursion Flagged');
    assert.match(outcome.simulation.tx.humanSummary, /auto-flagged excursion/i);
    assert.equal(
      outcome.simulation.tx.validationMessage,
      `Committed — temperature ${temperatureC.toFixed(1)}°C breached the safe range and triggered Excursion Flagged.`
    );
  }

  // An existing excursion flag is sticky: an in-range checkpoint must not clear it.
  for (const temperatureC of [4.0, 2.0, 8.0, 9.9]) {
    const asset = baseAsset({
      assetId: 'LOT-ALREADY-FLAGGED',
      ownerMsp: 'LogisticsMSP',
      status: 'Excursion Flagged',
      version: 3,
      temperatureC: 9.4,
      minTempC: 2.0,
      maxTempC: 8.0,
    });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, {
      fn: 'LogCheckpoint',
      role: 'logistics',
      assetId: asset.assetId,
      overrides: { location: 'Frankfurt Air Cargo Bay 2', temperatureC },
    });

    expectCommitted(outcome);
    const updated = outcome.nextAssets[0];
    assert.equal(updated.ownerMsp, 'LogisticsMSP');
    assert.equal(updated.status, 'Excursion Flagged', 'sticky flag must survive in-range checkpoints');
    assert.equal(updated.temperatureC, temperatureC);
    assert.equal(updated.version, 4);
    assert.equal(updated.history[1].status, 'Excursion Flagged');
    if (temperatureC >= 2 && temperatureC <= 8) {
      assert.equal(outcome.simulation.tx.validationMessage, 'Committed with 3/3 peer endorsements under MAJORITY.');
      assert.doesNotMatch(outcome.simulation.tx.humanSummary, /auto-flagged excursion/i);
    } else {
      assert.match(outcome.simulation.tx.humanSummary, /auto-flagged excursion/i);
    }
  }

  // Wrong custodian.
  for (const fixture of [
    { ownerMsp: 'ManufacturerMSP' as const, status: 'Awaiting Pickup' as const },
    { ownerMsp: 'RetailerMSP' as const, status: 'Delivered' as const },
  ]) {
    const asset = baseAsset({ assetId: 'LOT-NOT-IN-CUSTODY', ...fixture });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, { fn: 'LogCheckpoint', role: 'logistics', assetId: asset.assetId });
    expectRejected(outcome, state, 'ACCESS_DENIED_OWNER');
  }

  // Logistics custody alone is insufficient: only In Transit / Excursion Flagged can receive checkpoints.
  for (const status of ['Manufactured', 'Quality Verified', 'Awaiting Pickup', 'Delivered', 'Recalled'] as const) {
    const asset = baseAsset({ assetId: 'LOT-CHECKPOINT-STATE', ownerMsp: 'LogisticsMSP', status });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, { fn: 'LogCheckpoint', role: 'logistics', assetId: asset.assetId });
    expectRejected(outcome, state, 'INVALID_STATE', 'cannot log a transit checkpoint');
  }
});

test('ConfirmDelivery is retailer-only, accepts In Transit or Excursion Flagged, and rejects terminal states', async () => {
  const blocks = await buildGenesisAndSeedBlocks();

  for (const status of ['In Transit', 'Excursion Flagged'] as const) {
    const asset = baseAsset({
      assetId: 'LOT-TO-DELIVER',
      ownerMsp: 'LogisticsMSP',
      status,
      version: 2,
      temperatureC: 4.1,
    });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, {
      fn: 'ConfirmDelivery',
      role: 'retailer',
      assetId: asset.assetId,
      overrides: { location: '  Zurich Central Depot  ', temperatureC: 4.4, note: '  accepted  ' },
    });

    expectCommitted(outcome);
    const updated = outcome.nextAssets[0];
    assert.equal(updated.ownerMsp, 'RetailerMSP');
    assert.equal(updated.originMsp, 'ManufacturerMSP');
    assert.equal(updated.intendedRecipientMsp, 'RetailerMSP');
    assert.equal(updated.status, 'Delivered');
    assert.equal(updated.location, 'Zurich Central Depot');
    assert.equal(updated.temperatureC, 4.4);
    assert.equal(updated.version, 3);
    assert.deepEqual(updated.history[1], {
      txId: outcome.simulation.tx.txId,
      blockNumber: 4,
      timestamp: outcome.simulation.tx.timestamp,
      action: 'ConfirmDelivery',
      actorName: 'Priya Nair',
      actorRole: 'retailer',
      actorMsp: 'RetailerMSP',
      fromOwner: 'LogisticsMSP',
      toOwner: 'RetailerMSP',
      status: 'Delivered',
      location: 'Zurich Central Depot',
      temperatureC: 4.4,
      summary: outcome.simulation.tx.humanSummary,
      note: 'accepted',
    });
    assert.deepEqual(outcome.simulation.tx.rwSet, {
      reads: [{ key: 'LOT-TO-DELIVER', version: 2 }],
      writes: [
        {
          key: 'LOT-TO-DELIVER',
          isDelete: false,
          valueSummary: 'owner=RetailerMSP status=Delivered temp=4.4°C v3',
        },
      ],
    });
    assert.match(outcome.simulation.tx.humanSummary, /Priya Nair confirmed delivery receipt of LOT-TO-DELIVER at Zurich Central Depot\./);
  }

  // Not in Logistics custody.
  {
    const asset = baseAsset({ assetId: 'LOT-NOT-DELIVERABLE', ownerMsp: 'ManufacturerMSP', status: 'Awaiting Pickup' });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, { fn: 'ConfirmDelivery', role: 'retailer', assetId: asset.assetId });
    expectRejected(outcome, state, 'ACCESS_DENIED_OWNER');
  }

  // Already held by the retailer: no Logistics custody, but the dedicated INVALID_STATE message wins.
  const deliveredAtRetailer = baseAsset({ assetId: 'LOT-DELIVERED', ownerMsp: 'RetailerMSP', status: 'Delivered' });
  {
    const state: State = { assets: [deliveredAtRetailer], blocks };
    const outcome = await run(state, { fn: 'ConfirmDelivery', role: 'retailer', assetId: deliveredAtRetailer.assetId });
    expectRejected(outcome, state, 'INVALID_STATE', 'already been confirmed');
  }

  // Logistics custody but not an in-custody transit status.
  for (const status of ['Awaiting Pickup', 'Delivered', 'Recalled', 'Manufactured', 'Quality Verified'] as const) {
    const asset = baseAsset({ assetId: 'LOT-CUSTODY-STATE', ownerMsp: 'LogisticsMSP', status });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, { fn: 'ConfirmDelivery', role: 'retailer', assetId: asset.assetId });
    expectRejected(outcome, state, 'INVALID_STATE');
  }

  // A recalled lot already held by the retailer is rejected and does not move custody.
  const recalledAtRetailer = baseAsset({ assetId: 'LOT-RECALLED-RETAIL', ownerMsp: 'RetailerMSP', status: 'Recalled' });
  {
    const state: State = { assets: [recalledAtRetailer], blocks };
    const outcome = await run(state, { fn: 'ConfirmDelivery', role: 'retailer', assetId: recalledAtRetailer.assetId });
    expectRejected(outcome, state, 'ACCESS_DENIED_OWNER');
  }
});

test('FlagExcursion allows logistics in custody or assigned retailer while In Transit, and rejects other states', async () => {
  const blocks = await buildGenesisAndSeedBlocks();

  // Logistics flags an In Transit lot it holds.
  {
    const asset = baseAsset({ assetId: 'LOT-FLAG-LOG', ownerMsp: 'LogisticsMSP', status: 'In Transit', version: 2 });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, {
      fn: 'FlagExcursion',
      role: 'logistics',
      assetId: asset.assetId,
      overrides: { location: '  Frankfurt Air Cargo Bay 2  ', temperatureC: 9.6, note: '  cooling failure  ' },
    });
    expectCommitted(outcome);
    const updated = outcome.nextAssets[0];
    assert.equal(updated.ownerMsp, 'LogisticsMSP');
    assert.equal(updated.status, 'Excursion Flagged');
    assert.equal(updated.location, 'Frankfurt Air Cargo Bay 2');
    assert.equal(updated.temperatureC, 9.6);
    assert.equal(updated.version, 3);
    assert.equal(updated.history[1].action, 'FlagExcursion');
    assert.equal(updated.history[1].actorName, 'Marcus Lind');
    assert.equal(updated.history[1].fromOwner, 'LogisticsMSP');
    assert.equal(updated.history[1].toOwner, 'LogisticsMSP');
    assert.equal(updated.history[1].status, 'Excursion Flagged');
    assert.equal(updated.history[1].note, 'cooling failure');
    assert.deepEqual(outcome.simulation.tx.rwSet, {
      reads: [{ key: 'LOT-FLAG-LOG', version: 2 }],
      writes: [
        {
          key: 'LOT-FLAG-LOG',
          isDelete: false,
          valueSummary: 'owner=LogisticsMSP status=Excursion Flagged temp=9.6°C v3',
        },
      ],
    });
    assert.equal(outcome.simulation.tx.validationMessage, 'Committed with 3/3 peer endorsements under MAJORITY.');
  }

  // Assigned retailer flags an inbound lot that Logistics still holds.
  {
    const asset = baseAsset({ assetId: 'LOT-FLAG-RET', ownerMsp: 'LogisticsMSP', status: 'In Transit', version: 2 });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, {
      fn: 'FlagExcursion',
      role: 'retailer',
      assetId: asset.assetId,
      overrides: { location: 'Zurich Receiving Dock', temperatureC: 10.2 },
    });
    expectCommitted(outcome);
    const updated = outcome.nextAssets[0];
    assert.equal(updated.ownerMsp, 'LogisticsMSP');
    assert.equal(updated.status, 'Excursion Flagged');
    assert.equal(updated.location, 'Zurich Receiving Dock');
    assert.equal(updated.temperatureC, 10.2);
    assert.equal(updated.history[1].actorName, 'Priya Nair');
    assert.equal(updated.history[1].actorRole, 'retailer');
    assert.equal(updated.history[1].actorMsp, 'RetailerMSP');
    assert.equal(updated.history[1].fromOwner, 'LogisticsMSP');
    assert.equal(updated.history[1].toOwner, 'LogisticsMSP');
  }

  // Logistics caller: wrong custodian.
  for (const fixture of [
    { ownerMsp: 'ManufacturerMSP' as const, status: 'Awaiting Pickup' as const },
    { ownerMsp: 'RetailerMSP' as const, status: 'Delivered' as const },
  ]) {
    const asset = baseAsset({ assetId: 'LOT-FLAG-WRONG-OWNER', ...fixture });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, { fn: 'FlagExcursion', role: 'logistics', assetId: asset.assetId });
    expectRejected(outcome, state, 'ACCESS_DENIED_OWNER');
  }

  // Logistics caller with custody but ineligible status.
  for (const status of ['Manufactured', 'Awaiting Pickup', 'Delivered', 'Recalled', 'Excursion Flagged'] as const) {
    const asset = baseAsset({ assetId: 'LOT-FLAG-LOG-STATE', ownerMsp: 'LogisticsMSP', status });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, { fn: 'FlagExcursion', role: 'logistics', assetId: asset.assetId });
    expectRejected(outcome, state, 'INVALID_STATE');
  }

  // Retailer caller: lot assigned to a different recipient.
  {
    const asset = baseAsset({
      assetId: 'LOT-OTHER-RECIPIENT',
      ownerMsp: 'LogisticsMSP',
      status: 'In Transit',
      intendedRecipientMsp: 'LogisticsMSP',
    });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, { fn: 'FlagExcursion', role: 'retailer', assetId: asset.assetId });
    expectRejected(outcome, state, 'ACCESS_DENIED_OWNER', 'not assigned to RetailerMSP');
  }

  // Retailer caller: assigned but not an inbound in-transit lot held by Logistics.
  for (const fixture of [
    { ownerMsp: 'ManufacturerMSP' as const, status: 'Awaiting Pickup' as const },
    { ownerMsp: 'RetailerMSP' as const, status: 'Delivered' as const },
    { ownerMsp: 'RetailerMSP' as const, status: 'Recalled' as const },
    { ownerMsp: 'LogisticsMSP' as const, status: 'Excursion Flagged' as const },
    { ownerMsp: 'LogisticsMSP' as const, status: 'Delivered' as const },
  ]) {
    const asset = baseAsset({
      assetId: 'LOT-FLAG-RET-STATE',
      ...fixture,
      intendedRecipientMsp: 'RetailerMSP',
    });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, { fn: 'FlagExcursion', role: 'retailer', assetId: asset.assetId });
    expectRejected(outcome, state, 'INVALID_STATE');
  }
});

test('RecallAsset is manufacturer-only for its own origin lots and preserves custody and readings', async () => {
  const blocks = await buildGenesisAndSeedBlocks();

  // Recall from In Transit: blank location and NaN temperature are accepted; existing values are preserved.
  {
    const asset = baseAsset({
      assetId: 'LOT-RECALL-TRANSIT',
      ownerMsp: 'LogisticsMSP',
      status: 'In Transit',
      version: 2,
      location: 'Gotthard Freight Corridor',
      temperatureC: 3.4,
    });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, {
      fn: 'RecallAsset',
      role: 'manufacturer',
      assetId: asset.assetId,
      overrides: { location: '   ', temperatureC: Number.NaN, minTempC: Number.NaN, maxTempC: Number.NaN },
    });

    expectCommitted(outcome);
    const updated = outcome.nextAssets[0];
    assert.equal(updated.ownerMsp, 'LogisticsMSP', 'recall must not reassign custody');
    assert.equal(updated.status, 'Recalled');
    assert.equal(updated.location, 'Gotthard Freight Corridor');
    assert.equal(updated.temperatureC, 3.4);
    assert.equal(updated.minTempC, 2.0);
    assert.equal(updated.maxTempC, 6.0, 'recall preserves existing safe limits');
    assert.equal(updated.version, 3);
    assert.equal(updated.history.length, 2);
    assert.deepEqual(updated.history[1], {
      txId: outcome.simulation.tx.txId,
      blockNumber: 4,
      timestamp: outcome.simulation.tx.timestamp,
      action: 'RecallAsset',
      actorName: 'Elena Hartmann',
      actorRole: 'manufacturer',
      actorMsp: 'ManufacturerMSP',
      fromOwner: 'LogisticsMSP',
      toOwner: 'LogisticsMSP',
      status: 'Recalled',
      location: 'Gotthard Freight Corridor',
      temperatureC: 3.4,
      summary: outcome.simulation.tx.humanSummary,
      note: 'Automated test note',
    });
    assert.deepEqual(outcome.simulation.tx.args, ['LOT-RECALL-TRANSIT', 'Gotthard Freight Corridor', '3.4°C']);
    assert.deepEqual(outcome.simulation.tx.rwSet, {
      reads: [{ key: 'LOT-RECALL-TRANSIT', version: 2 }],
      writes: [
        {
          key: 'LOT-RECALL-TRANSIT',
          isDelete: false,
          valueSummary: 'owner=LogisticsMSP status=Recalled temp=3.4°C v3',
        },
      ],
    });
    assert.match(outcome.simulation.tx.humanSummary, /Elena Hartmann issued a mandatory recall for LOT-RECALL-TRANSIT\./);
  }

  // Recall after delivery: owner stays RetailerMSP; explicit location overrides; temp still preserved.
  {
    const asset = baseAsset({
      assetId: 'LOT-RECALL-DELIVERED',
      ownerMsp: 'RetailerMSP',
      status: 'Delivered',
      version: 3,
      location: 'Zurich Central Depot',
      temperatureC: 19.4,
      minTempC: 15.0,
      maxTempC: 25.0,
    });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, {
      fn: 'RecallAsset',
      role: 'manufacturer',
      assetId: asset.assetId,
      overrides: { location: '  Quarantine Vault 1  ', temperatureC: 99 },
    });

    expectCommitted(outcome);
    const updated = outcome.nextAssets[0];
    assert.equal(updated.ownerMsp, 'RetailerMSP');
    assert.equal(updated.status, 'Recalled');
    assert.equal(updated.location, 'Quarantine Vault 1');
    assert.equal(updated.temperatureC, 19.4, 'recall must not overwrite the last temperature reading');
    assert.equal(updated.minTempC, 15.0);
    assert.equal(updated.maxTempC, 25.0);
    assert.equal(updated.history[1].temperatureC, 19.4);
    assert.equal(updated.history[1].location, 'Quarantine Vault 1');
  }

  // All non-recalled stages can be recalled as long as the manufacturer originated the lot.
  for (const status of ['Manufactured', 'Quality Verified', 'Awaiting Pickup', 'Excursion Flagged'] as const) {
    const asset = baseAsset({ assetId: 'LOT-RECALL-STAGE', status, originMsp: 'ManufacturerMSP' });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, {
      fn: 'RecallAsset',
      role: 'manufacturer',
      assetId: asset.assetId,
      overrides: { location: '' },
    });
    expectCommitted(outcome);
    assert.equal(outcome.nextAssets[0].status, 'Recalled');
  }

  // Already recalled -> INVALID_STATE.
  {
    const asset = baseAsset({ assetId: 'LOT-RECALL-TWICE', status: 'Recalled' });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, { fn: 'RecallAsset', role: 'manufacturer', assetId: asset.assetId });
    expectRejected(outcome, state, 'INVALID_STATE', 'already been recalled');
  }

  // Not originated by the manufacturer -> ACCESS_DENIED_OWNER.
  for (const originMsp of ['LogisticsMSP', 'RetailerMSP', 'AuditorMSP'] as const) {
    const asset = baseAsset({ assetId: 'LOT-FOREIGN-ORIGIN', status: 'In Transit', originMsp });
    const state: State = { assets: [asset], blocks };
    const outcome = await run(state, { fn: 'RecallAsset', role: 'manufacturer', assetId: asset.assetId });
    expectRejected(outcome, state, 'ACCESS_DENIED_OWNER', 'originating manufacturer');
  }
});

/* -------------------------------------------------------------------------- */
/* Endorsement policies                                                       */
/* -------------------------------------------------------------------------- */

test('endorsement policies enforce MAJORITY, ALL_ORGS and ANY_ORG thresholds against live peers', async () => {
  const scenarios: Array<{
    name: string;
    policyId: EndorsementPolicyId;
    offline: MspId[];
    expectCommit: boolean;
    expectedApprovals: number;
    required: number;
  }> = [
    {
      name: 'MAJORITY commits with all three endorsing peers online',
      policyId: 'MAJORITY',
      offline: [],
      expectCommit: true,
      expectedApprovals: 3,
      required: 2,
    },
    {
      name: 'MAJORITY ignores a non-endorsing auditor peer being offline',
      policyId: 'MAJORITY',
      offline: ['AuditorMSP'],
      expectCommit: true,
      expectedApprovals: 3,
      required: 2,
    },
    {
      name: 'MAJORITY commits with exactly 2 of 3 endorsing peers online',
      policyId: 'MAJORITY',
      offline: ['RetailerMSP'],
      expectCommit: true,
      expectedApprovals: 2,
      required: 2,
    },
    {
      name: 'MAJORITY fails with only 1 of 3 endorsing peers online',
      policyId: 'MAJORITY',
      offline: ['LogisticsMSP', 'RetailerMSP'],
      expectCommit: false,
      expectedApprovals: 1,
      required: 2,
    },
    {
      name: 'ALL_ORGS requires all three endorsing peers',
      policyId: 'ALL_ORGS',
      offline: ['RetailerMSP'],
      expectCommit: false,
      expectedApprovals: 2,
      required: 3,
    },
    {
      name: 'ALL_ORGS commits when all three endorsing peers are online',
      policyId: 'ALL_ORGS',
      offline: ['AuditorMSP'],
      expectCommit: true,
      expectedApprovals: 3,
      required: 3,
    },
    {
      name: 'ALL_ORGS fails when every endorsing peer is offline',
      policyId: 'ALL_ORGS',
      offline: ['ManufacturerMSP', 'LogisticsMSP', 'RetailerMSP'],
      expectCommit: false,
      expectedApprovals: 0,
      required: 3,
    },
    {
      name: 'ANY_ORG commits with a single online endorsing peer',
      policyId: 'ANY_ORG',
      offline: ['ManufacturerMSP', 'RetailerMSP'],
      expectCommit: true,
      expectedApprovals: 1,
      required: 1,
    },
    {
      name: 'ANY_ORG fails with zero online endorsing peers',
      policyId: 'ANY_ORG',
      offline: ['ManufacturerMSP', 'LogisticsMSP', 'RetailerMSP'],
      expectCommit: false,
      expectedApprovals: 0,
      required: 1,
    },
  ];

  for (const scenario of scenarios) {
    const state = await freshState();
    const peerOnline = { ...ALL_ONLINE };
    for (const mspId of scenario.offline) peerOnline[mspId] = false;

    const outcome = await run(state, {
      fn: 'CreateAsset',
      role: 'manufacturer',
      assetId: 'LOT-2026-0700',
      peerOnline,
      policyId: scenario.policyId,
    });
    const { simulation } = outcome;
    const approvedCount = simulation.tx.endorsements.filter((endorsement) => endorsement.approved).length;

    assert.equal(simulation.tx.endorsements.length, 3, scenario.name);
    assert.equal(approvedCount, scenario.expectedApprovals, scenario.name);
    assert.equal(simulation.policyId, scenario.policyId);

    for (const endorsement of simulation.tx.endorsements) {
      if (peerOnline[endorsement.mspId]) {
        assert.equal(endorsement.approved, true, `${scenario.name}: online ${endorsement.mspId} should approve`);
      } else {
        assert.equal(endorsement.approved, false, `${scenario.name}: offline ${endorsement.mspId} cannot approve`);
        assert.equal(endorsement.reason, 'Peer offline');
        assert.equal(endorsement.signaturePreview, '—');
      }
    }

    assert.equal(simulation.stages.propose.ok, true, scenario.name);

    if (scenario.expectCommit) {
      expectCommitted(outcome);
      assert.equal(
        simulation.tx.validationMessage,
        `Committed with ${scenario.expectedApprovals}/3 peer endorsements under ${scenario.policyId}.`,
        scenario.name
      );
      assert.equal(outcome.nextAssets[0].assetId, 'LOT-2026-0700');
      assert.ok((await verifyLedgerIntegrity(outcome.nextBlocks)).every((check) => check.isValid));
    } else {
      assert.equal(simulation.tx.validationCode, 'ENDORSEMENT_POLICY_FAILURE', scenario.name);
      assert.equal(simulation.committedBlockNumber, null, scenario.name);
      assert.equal(simulation.committedAt, null);
      assert.equal(simulation.stages.endorse.ok, false, scenario.name);
      assert.equal(simulation.stages.order.ok, false, scenario.name);
      assert.equal(simulation.stages.commit.ok, false, scenario.name);
      assert.match(
        simulation.tx.validationMessage,
        new RegExp(`Only ${scenario.expectedApprovals}/3 endorsing peers approved; policy ${scenario.policyId} requires ${scenario.required}\\.`),
        scenario.name
      );
      assert.equal(outcome.nextAssets, state.assets, scenario.name);
      assert.equal(outcome.nextBlocks, state.blocks, scenario.name);
      assert.ok(simulation.tx.rwSet.writes.length > 0, 'a policy failure still shows the simulated writes');
    }
  }
});

test('precheck failures take precedence over endorsement policy failures', async () => {
  const state = await freshState();
  const allOffline = { ManufacturerMSP: false, LogisticsMSP: false, RetailerMSP: false, AuditorMSP: false };

  // Role denial.
  const roleDenied = await run(state, {
    fn: 'LogCheckpoint',
    role: 'manufacturer',
    assetId: 'LOT-2026-0118',
    peerOnline: allOffline,
    policyId: 'ALL_ORGS',
  });
  expectRejected(roleDenied, state, 'ACCESS_DENIED_ROLE');

  // Custody denial.
  const ownerDenied = await run(state, {
    fn: 'LogCheckpoint',
    role: 'logistics',
    assetId: 'LOT-2026-0115',
    peerOnline: allOffline,
    policyId: 'ALL_ORGS',
  });
  expectRejected(ownerDenied, state, 'ACCESS_DENIED_OWNER');

  // Input validation.
  const inputDenied = await run(state, {
    fn: 'CreateAsset',
    role: 'manufacturer',
    assetId: 'LOT-2026-0701',
    overrides: { quantity: 0 },
    peerOnline: allOffline,
    policyId: 'ANY_ORG',
  });
  expectRejected(inputDenied, state, 'INVALID_INPUT');
});

/* -------------------------------------------------------------------------- */
/* Full lifecycle                                                             */
/* -------------------------------------------------------------------------- */

test('a lot can move through create → dispatch → checkpoint → auto-flag → deliver → recall, then rejects further writes', async () => {
  let state = await freshState();
  assert.equal(state.blocks.length, 4);
  assert.equal(state.assets.length, 4);
  const lotId = 'LOT-2026-0500';

  async function commit(step: {
    fn: ChaincodeFunction;
    role: UserRole;
    assetId: string;
    overrides?: Partial<TransactionDraft>;
  }): Promise<SimulateResult> {
    const outcome = await run(state, step);
    expectCommitted(outcome);
    const checks = await verifyLedgerIntegrity(outcome.nextBlocks);
    assert.ok(checks.every((check) => check.isValid), `${step.fn} must leave a fully verified chain`);
    state = { assets: outcome.nextAssets, blocks: outcome.nextBlocks };
    return outcome;
  }

  const createOutcome = await commit({
    fn: 'CreateAsset',
    role: 'manufacturer',
    assetId: lotId,
    overrides: {
      name: 'Pediatric Flu Vaccine Crate',
      category: 'Cold-Chain Biologics',
      batchNumber: 'BN-6410-CH',
      quantity: 900,
      unit: 'doses',
      location: 'Basel Plant A',
      temperatureC: 3.6,
      minTempC: 2.0,
      maxTempC: 8.0,
      note: 'QA released.',
    },
  });
  assert.equal(createOutcome.simulation.committedBlockNumber, 4);
  assert.equal(state.blocks.length, 5);
  assert.equal(state.assets.length, 5);
  assert.equal(state.assets[0].assetId, lotId);

  const dispatchOutcome = await commit({
    fn: 'DispatchToCarrier',
    role: 'manufacturer',
    assetId: lotId,
    overrides: { location: 'Basel Loading Dock 3', temperatureC: 4.0, note: 'Sealed trailer.' },
  });
  assert.equal(dispatchOutcome.simulation.committedBlockNumber, 5);
  assert.equal(state.assets.find((asset) => asset.assetId === lotId)!.ownerMsp, 'LogisticsMSP');

  const checkpointOne = await commit({
    fn: 'LogCheckpoint',
    role: 'logistics',
    assetId: lotId,
    overrides: { location: 'Frankfurt Transit Hub', temperatureC: 7.5, note: 'In range.' },
  });
  assert.equal(checkpointOne.simulation.committedBlockNumber, 6);
  assert.equal(state.assets.find((asset) => asset.assetId === lotId)!.status, 'In Transit');

  const checkpointTwo = await commit({
    fn: 'LogCheckpoint',
    role: 'logistics',
    assetId: lotId,
    overrides: { location: 'Frankfurt Transit Hub', temperatureC: 8.6, note: 'Cooling fault.' },
  });
  assert.equal(checkpointTwo.simulation.committedBlockNumber, 7);
  assert.match(checkpointTwo.simulation.tx.validationMessage, /triggered Excursion Flagged/);
  assert.equal(state.assets.find((asset) => asset.assetId === lotId)!.status, 'Excursion Flagged');

  const deliveryOutcome = await commit({
    fn: 'ConfirmDelivery',
    role: 'retailer',
    assetId: lotId,
    overrides: { location: 'Zurich Central Depot', temperatureC: 8.2, note: 'Accepted with alert.' },
  });
  assert.equal(deliveryOutcome.simulation.committedBlockNumber, 8);
  assert.equal(state.assets.find((asset) => asset.assetId === lotId)!.ownerMsp, 'RetailerMSP');
  assert.equal(state.assets.find((asset) => asset.assetId === lotId)!.status, 'Delivered');

  const recallOutcome = await commit({
    fn: 'RecallAsset',
    role: 'manufacturer',
    assetId: lotId,
    overrides: { location: '', temperatureC: Number.NaN, note: '' },
  });
  assert.equal(recallOutcome.simulation.committedBlockNumber, 9);

  const finalAsset = state.assets.find((asset) => asset.assetId === lotId)!;
  assert.equal(finalAsset.status, 'Recalled');
  assert.equal(finalAsset.ownerMsp, 'RetailerMSP', 'recall preserves the retailer as custodian');
  assert.equal(finalAsset.location, 'Zurich Central Depot', 'blank recall location keeps the prior location');
  assert.equal(finalAsset.temperatureC, 8.2, 'recall keeps the last recorded temperature');
  assert.equal(finalAsset.version, 6);
  assert.equal(finalAsset.history.length, 6);
  assert.equal(finalAsset.history[5].note, 'RecallAsset recorded.');
  assert.equal(finalAsset.lastTxId, state.blocks[9].transactions[0].txId);

  assert.deepEqual(
    finalAsset.history.map(({ action, status, fromOwner, toOwner, blockNumber }) => ({
      action,
      status,
      fromOwner,
      toOwner,
      blockNumber,
    })),
    [
      { action: 'CreateAsset', status: 'Awaiting Pickup', fromOwner: null, toOwner: 'ManufacturerMSP', blockNumber: 4 },
      { action: 'DispatchToCarrier', status: 'In Transit', fromOwner: 'ManufacturerMSP', toOwner: 'LogisticsMSP', blockNumber: 5 },
      { action: 'LogCheckpoint', status: 'In Transit', fromOwner: 'LogisticsMSP', toOwner: 'LogisticsMSP', blockNumber: 6 },
      { action: 'LogCheckpoint', status: 'Excursion Flagged', fromOwner: 'LogisticsMSP', toOwner: 'LogisticsMSP', blockNumber: 7 },
      { action: 'ConfirmDelivery', status: 'Delivered', fromOwner: 'LogisticsMSP', toOwner: 'RetailerMSP', blockNumber: 8 },
      { action: 'RecallAsset', status: 'Recalled', fromOwner: 'RetailerMSP', toOwner: 'RetailerMSP', blockNumber: 9 },
    ]
  );

  // Each new block contains exactly the transaction recorded in the asset history.
  for (let offset = 0; offset < finalAsset.history.length; offset++) {
    const block = state.blocks[4 + offset];
    assert.equal(block.blockNumber, 4 + offset);
    assert.equal(block.txCount, 1);
    assert.equal(block.transactions.length, 1);
    assert.equal(block.transactions[0].txId, finalAsset.history[offset].txId);
    assert.equal(block.transactions[0].fn, finalAsset.history[offset].action);
    assert.equal(block.timestamp, finalAsset.history[offset].timestamp);
    assert.ok((await verifyLedgerIntegrity([block])).length === 1);
  }
  assert.equal(state.blocks.length, 10);
  assert.equal(state.assets.length, 5);
  const finalChecks = await verifyLedgerIntegrity(state.blocks);
  assert.equal(finalChecks.length, 10);
  assert.ok(finalChecks.every((check) => check.isValid));

  // Once recalled, every write path is rejected and nothing changes.
  const frozenState = state;
  const postRecallAttempts: Array<{ fn: ChaincodeFunction; role: UserRole; expected: ValidationCode }> = [
    { fn: 'DispatchToCarrier', role: 'manufacturer', expected: 'ACCESS_DENIED_OWNER' },
    { fn: 'LogCheckpoint', role: 'logistics', expected: 'ACCESS_DENIED_OWNER' },
    { fn: 'FlagExcursion', role: 'logistics', expected: 'INVALID_STATE' },
    { fn: 'FlagExcursion', role: 'retailer', expected: 'INVALID_STATE' },
    { fn: 'ConfirmDelivery', role: 'retailer', expected: 'ACCESS_DENIED_OWNER' },
    { fn: 'RecallAsset', role: 'manufacturer', expected: 'INVALID_STATE' },
  ];

  for (const attempt of postRecallAttempts) {
    const outcome = await run(frozenState, {
      fn: attempt.fn,
      role: attempt.role,
      assetId: lotId,
    });
    expectRejected(outcome, frozenState, attempt.expected);
  }

  assert.equal(frozenState.assets.length, 5);
  assert.equal(frozenState.blocks.length, 10);
  assert.equal(frozenState.assets.find((asset) => asset.assetId === lotId)!.status, 'Recalled');
});
