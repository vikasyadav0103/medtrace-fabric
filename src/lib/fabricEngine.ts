import {
  AssetUpdateFunction,
  BlockHashEnvelope,
  BlockVerificationResult,
  ChaincodeFunction,
  EndorsementPolicyId,
  EndorsementSignature,
  FabricBlock,
  FabricTransaction,
  MspId,
  Organization,
  PermissionKey,
  ReadWriteSet,
  RolePersona,
  SimulationRun,
  SupplyChainAsset,
  TransactionDraft,
  UserRole,
  ValidationCode,
} from '../types/fabric';
import { generateTxId, sha256Hex } from './crypto';

export const CHANNEL_ID = 'supplychain-channel';
export const CHAINCODE_ID = 'supplychain-java';
export const CHAINCODE_VERSION = '1.2.0';
export const ORDERER_ID = 'orderer.fabric.example.com';

export const ORGANIZATIONS: Organization[] = [
  {
    mspId: 'ManufacturerMSP',
    shortName: 'Manufacturer',
    displayName: 'Nordic Pharma Manufacturing',
    domain: 'manufacturer.example.com',
    peerId: 'peer0.manufacturer.example.com',
    peerEndpoint: 'grpcs://localhost:7051',
    caName: 'ca-manufacturer',
    roleDescription: 'Creates production batches, sets safe temperature limits, and issues recalls.',
    certSerial: '4E:9A:1C:04:77:B2:18',
    defaultLocation: 'Basel Plant A',
    endorsesBlocks: true,
  },
  {
    mspId: 'LogisticsMSP',
    shortName: 'Logistics',
    displayName: 'Meridian Cold Freight',
    domain: 'logistics.example.com',
    peerId: 'peer0.logistics.example.com',
    peerEndpoint: 'grpcs://localhost:9051',
    caName: 'ca-logistics',
    roleDescription: 'Logs cold-chain transit checkpoints and hands shipments to retailers.',
    certSerial: '2A:73:F0:61:C8:0E:91',
    defaultLocation: 'Rotterdam Hub 4',
    endorsesBlocks: true,
  },
  {
    mspId: 'RetailerMSP',
    shortName: 'Retailer',
    displayName: 'Civic Health Distribution',
    domain: 'retailer.example.com',
    peerId: 'peer0.retailer.example.com',
    peerEndpoint: 'grpcs://localhost:11051',
    caName: 'ca-retailer',
    roleDescription: 'Inspects incoming shipments, confirms delivery, or flags damage/excursions.',
    certSerial: '8C:55:D2:19:40:A3:6F',
    defaultLocation: 'Zurich Central Depot',
    endorsesBlocks: true,
  },
  {
    mspId: 'AuditorMSP',
    shortName: 'Regulator / Auditor',
    displayName: 'European Medical Compliance Office',
    domain: 'auditor.example.com',
    peerId: 'peer0.auditor.example.com',
    peerEndpoint: 'grpcs://localhost:13051',
    caName: 'ca-auditor',
    roleDescription: 'Read-only oversight of every batch, cold-chain alert, and immutable audit trail.',
    certSerial: '7F:12:A8:45:93:E1:20',
    defaultLocation: 'Brussels Oversight Office',
    endorsesBlocks: false,
  },
];

export const ENDORSING_ORGS = ORGANIZATIONS.filter((o) => o.endorsesBlocks);

export const ROLE_PERSONAS: RolePersona[] = [
  {
    id: 'manufacturer',
    fullName: 'Elena Hartmann',
    title: 'Production QA Lead',
    mspId: 'ManufacturerMSP',
    orgShortName: 'Manufacturer',
    email: 'e.hartmann@nordicpharma.example',
    certAttribute: 'role=manufacturer',
    accessSummary: 'Creates new lots, dispatches to carriers, and recalls defective batches.',
    permissions: [
      'view_own_lots',
      'create_lot',
      'dispatch_lot',
      'recall_lot',
      'simulate_flow',
      'export_java',
    ],
    allowedTabs: ['shipments', 'access', 'flow', 'java-kit'],
    allowedActions: ['CreateAsset', 'DispatchToCarrier', 'RecallAsset'],
  },
  {
    id: 'logistics',
    fullName: 'Marcus Lind',
    title: 'Cold-Chain Coordinator',
    mspId: 'LogisticsMSP',
    orgShortName: 'Logistics',
    email: 'm.lind@meridianfreight.example',
    certAttribute: 'role=logistics',
    accessSummary: 'Logs transit temperature checkpoints and flags excursions. Cannot create or recall lots.',
    permissions: [
      'view_own_lots',
      'log_checkpoint',
      'flag_excursion',
      'simulate_flow',
    ],
    allowedTabs: ['shipments', 'access', 'flow'],
    allowedActions: ['LogCheckpoint', 'FlagExcursion'],
  },
  {
    id: 'retailer',
    fullName: 'Priya Nair',
    title: 'Receiving Supervisor',
    mspId: 'RetailerMSP',
    orgShortName: 'Retailer',
    email: 'p.nair@civichealth.example',
    certAttribute: 'role=retailer',
    accessSummary: 'Inspects arriving shipments, confirms final delivery, or flags cold-chain issues.',
    permissions: [
      'view_own_lots',
      'confirm_delivery',
      'flag_excursion',
    ],
    allowedTabs: ['shipments', 'access'],
    allowedActions: ['ConfirmDelivery', 'FlagExcursion'],
  },
  {
    id: 'auditor',
    fullName: 'David Okafor',
    title: 'Compliance Auditor',
    mspId: 'AuditorMSP',
    orgShortName: 'Auditor',
    email: 'd.okafor@compliance.example',
    certAttribute: 'role=auditor',
    accessSummary: 'Read-only access to all shipments, full Audit Trail, tamper verification, and Java kit.',
    permissions: [
      'view_all_lots',
      'view_audit_trail',
      'verify_chain',
      'tamper_test',
      'simulate_flow',
      'export_java',
    ],
    allowedTabs: ['shipments', 'access', 'audit', 'flow', 'java-kit'],
    allowedActions: [],
  },
];

export const PERMISSION_CATALOG: Array<{
  key: PermissionKey;
  label: string;
  category: 'Shipments' | 'Compliance' | 'Developer';
  detail: string;
}> = [
  { key: 'view_own_lots', label: 'View org-scoped lots', category: 'Shipments', detail: 'See only batches your organization owns, originated, or is assigned to receive.' },
  { key: 'view_all_lots', label: 'View all channel lots', category: 'Shipments', detail: 'Cross-organization read visibility for regulatory oversight.' },
  { key: 'create_lot', label: 'Create new product lot', category: 'Shipments', detail: 'Calls CreateAsset() on Java chaincode.' },
  { key: 'dispatch_lot', label: 'Dispatch lot to carrier', category: 'Shipments', detail: 'Transfers custody from ManufacturerMSP to LogisticsMSP.' },
  { key: 'log_checkpoint', label: 'Log transit checkpoint', category: 'Shipments', detail: 'Records location and cold-chain temperature during freight.' },
  { key: 'confirm_delivery', label: 'Confirm retail delivery', category: 'Shipments', detail: 'Finalizes receipt at RetailerMSP destination depot.' },
  { key: 'flag_excursion', label: 'Flag temperature / damage issue', category: 'Shipments', detail: 'Alerts all channel orgs about a cold-chain breach.' },
  { key: 'recall_lot', label: 'Issue batch recall', category: 'Shipments', detail: 'Locks a defective lot across the supply chain.' },
  { key: 'view_audit_trail', label: 'Inspect full Audit Trail', category: 'Compliance', detail: 'Browse every historical block across organizations.' },
  { key: 'verify_chain', label: 'Run SHA-256 verification', category: 'Compliance', detail: 'Recompute block hashes to confirm immutability.' },
  { key: 'tamper_test', label: 'Simulate tamper attack', category: 'Compliance', detail: 'Demonstrate how altering a block breaks verification.' },
  { key: 'simulate_flow', label: 'Test Transaction Flow', category: 'Developer', detail: 'Dry-run Endorse → Order → Validate including denied roles.' },
  { key: 'export_java', label: 'Download Java Starter Kit', category: 'Developer', detail: 'Access generated Fabric chaincode and Spring Boot API.' },
];

export const ENDORSEMENT_POLICIES: Array<{
  id: EndorsementPolicyId;
  label: string;
  expression: string;
  description: string;
}> = [
  {
    id: 'MAJORITY',
    label: 'Majority',
    expression: "MAJORITY('ChannelEndorsement')",
    description: 'Requires at least 2 of 3 endorsing organization peers to approve.',
  },
  {
    id: 'ALL_ORGS',
    label: 'All Orgs',
    expression: "AND('ManufacturerMSP.peer', 'LogisticsMSP.peer', 'RetailerMSP.peer')",
    description: 'Requires every endorsing organization peer to sign.',
  },
  {
    id: 'ANY_ORG',
    label: 'Any Org',
    expression: "OR('ManufacturerMSP.peer', 'LogisticsMSP.peer', 'RetailerMSP.peer')",
    description: 'Allows commit with just 1 peer endorsement (dev testing only).',
  },
];

export function getOrg(mspId: MspId): Organization {
  const org = ORGANIZATIONS.find((candidate) => candidate.mspId === mspId);
  if (!org) {
    throw new Error(`Unknown organization MSP: ${String(mspId)}`);
  }
  return org;
}

export function getPersona(role: UserRole): RolePersona {
  const persona = ROLE_PERSONAS.find((candidate) => candidate.id === role);
  if (!persona) {
    throw new Error(`Unknown user role: ${String(role)}`);
  }
  return persona;
}

/**
 * Number of approved organization endorsements required by an endorsement policy.
 * MAJORITY is computed from the endorsing org count (2 of 3) so it stays correct if the network grows.
 */
export function getRequiredEndorsements(policyId: EndorsementPolicyId): number {
  switch (policyId) {
    case 'ALL_ORGS':
      return ENDORSING_ORGS.length;
    case 'MAJORITY':
      return Math.floor(ENDORSING_ORGS.length / 2) + 1;
    case 'ANY_ORG':
      return 1;
    default:
      throw new Error(`Unknown endorsement policy: ${String(policyId)}`);
  }
}

export function hasPermission(role: UserRole, permission: PermissionKey): boolean {
  return getPersona(role).permissions.includes(permission);
}

export function isTempOutOfRange(asset: Pick<SupplyChainAsset, 'temperatureC' | 'minTempC' | 'maxTempC'>): boolean {
  return asset.temperatureC < asset.minTempC || asset.temperatureC > asset.maxTempC;
}

/**
 * Filter lots so each organization user only sees meaningful records they participate in.
 * Auditor sees every lot on the channel.
 */
export function getVisibleAssetsForRole(assets: SupplyChainAsset[], role: UserRole): SupplyChainAsset[] {
  if (role === 'auditor') return assets;
  const persona = getPersona(role);
  if (role === 'manufacturer') {
    return assets.filter((a) => a.originMsp === persona.mspId || a.ownerMsp === persona.mspId);
  }
  if (role === 'logistics') {
    return assets.filter(
      (a) =>
        a.ownerMsp === 'LogisticsMSP' ||
        a.status === 'Awaiting Pickup' ||
        a.history.some((h) => h.actorMsp === 'LogisticsMSP' || h.toOwner === 'LogisticsMSP')
    );
  }
  // Retailer sees lots already delivered to them OR currently in transit to them
  return assets.filter(
    (a) =>
      a.ownerMsp === 'RetailerMSP' ||
      a.intendedRecipientMsp === 'RetailerMSP' && (a.status === 'In Transit' || a.status === 'Excursion Flagged' || a.status === 'Delivered' || a.status === 'Recalled')
  );
}

export function getInitialAssets(): SupplyChainAsset[] {
  return [
    {
      assetId: 'LOT-2026-0104',
      name: 'Insulin Vial Crate A4',
      category: 'Cold-Chain Biologics',
      batchNumber: 'BN-8841-CH',
      quantity: 2400,
      unit: 'vials',
      ownerMsp: 'LogisticsMSP',
      originMsp: 'ManufacturerMSP',
      intendedRecipientMsp: 'RetailerMSP',
      status: 'Excursion Flagged',
      location: 'Frankfurt Air Cargo Bay 2',
      temperatureC: 9.4,
      minTempC: 2.0,
      maxTempC: 8.0,
      version: 3,
      createdAt: '2026-12-21T08:15:00.000Z',
      updatedAt: '2026-12-23T06:10:00.000Z',
      lastTxId: 'f4c92a01b7d31e54a90b77c12d84e3f6019ab43c2e781f0d93b6a4e2108f912a',
      history: [
        {
          txId: '3f19a804d2b6c17e9045a11f8823c90e4471b2d56e0a9c3318b74d5f20c1a6e9',
          blockNumber: 1,
          timestamp: '2026-12-21T08:15:00.000Z',
          action: 'CreateAsset',
          actorName: 'Elena Hartmann',
          actorRole: 'manufacturer',
          actorMsp: 'ManufacturerMSP',
          fromOwner: null,
          toOwner: 'ManufacturerMSP',
          status: 'Quality Verified',
          location: 'Basel Plant A',
          temperatureC: 3.8,
          summary: 'Elena Hartmann released Insulin Vial Crate A4 (2,400 vials) after QA sign-off.',
          note: 'Safe range set to 2.0°C – 8.0°C.',
        },
        {
          txId: '8a42c9f10b7d31e54a90b77c12d84e3f6019ab43c2e781f0d93b6a4e2108f7c3',
          blockNumber: 2,
          timestamp: '2026-12-22T14:40:00.000Z',
          action: 'DispatchToCarrier',
          actorName: 'Elena Hartmann',
          actorRole: 'manufacturer',
          actorMsp: 'ManufacturerMSP',
          fromOwner: 'ManufacturerMSP',
          toOwner: 'LogisticsMSP',
          status: 'In Transit',
          location: 'Basel Loading Dock 3',
          temperatureC: 4.1,
          summary: 'Dispatched from Basel Plant A to Meridian Cold Freight.',
          note: 'Sealed inside reefer container MCR-904.',
        },
        {
          txId: 'f4c92a01b7d31e54a90b77c12d84e3f6019ab43c2e781f0d93b6a4e2108f912a',
          blockNumber: 3,
          timestamp: '2026-12-23T06:10:00.000Z',
          action: 'FlagExcursion',
          actorName: 'Marcus Lind',
          actorRole: 'logistics',
          actorMsp: 'LogisticsMSP',
          fromOwner: 'LogisticsMSP',
          toOwner: 'LogisticsMSP',
          status: 'Excursion Flagged',
          location: 'Frankfurt Air Cargo Bay 2',
          temperatureC: 9.4,
          summary: 'Temperature excursion flagged (9.4°C, above 8.0°C limit) at Frankfurt Air Cargo.',
          note: 'Cooling unit reset during customs hold. Awaiting QA review or recall decision.',
        },
      ],
    },
    {
      assetId: 'LOT-2026-0115',
      name: 'Lyophilized Reagent Kit',
      category: 'Lab Consumables',
      batchNumber: 'BN-4410-NL',
      quantity: 1150,
      unit: 'kits',
      ownerMsp: 'ManufacturerMSP',
      originMsp: 'ManufacturerMSP',
      intendedRecipientMsp: 'RetailerMSP',
      status: 'Awaiting Pickup',
      location: 'Basel Cold Vault 3',
      temperatureC: 2.6,
      minTempC: 2.0,
      maxTempC: 6.0,
      version: 1,
      createdAt: '2026-12-23T17:05:00.000Z',
      updatedAt: '2026-12-23T17:05:00.000Z',
      lastTxId: 'd81f4a209c7b3e61504a2c8d9e7f1b305c6a8d2e4f7091b3a5c7d9e1f20468a2',
      history: [
        {
          txId: 'd81f4a209c7b3e61504a2c8d9e7f1b305c6a8d2e4f7091b3a5c7d9e1f20468a2',
          blockNumber: 3,
          timestamp: '2026-12-23T17:05:00.000Z',
          action: 'CreateAsset',
          actorName: 'Elena Hartmann',
          actorRole: 'manufacturer',
          actorMsp: 'ManufacturerMSP',
          fromOwner: null,
          toOwner: 'ManufacturerMSP',
          status: 'Awaiting Pickup',
          location: 'Basel Cold Vault 3',
          temperatureC: 2.6,
          summary: 'Elena Hartmann staged Lyophilized Reagent Kit (1,150 kits) for carrier dispatch.',
          note: 'Cleared QA inspection. Ready for Meridian Cold Freight.',
        },
      ],
    },
    {
      assetId: 'LOT-2026-0118',
      name: 'Vaccine Transport Pack B7',
      category: 'Cold-Chain Biologics',
      batchNumber: 'BN-5098-CH',
      quantity: 820,
      unit: 'packs',
      ownerMsp: 'LogisticsMSP',
      originMsp: 'ManufacturerMSP',
      intendedRecipientMsp: 'RetailerMSP',
      status: 'In Transit',
      location: 'Gotthard Freight Corridor',
      temperatureC: 3.4,
      minTempC: 2.0,
      maxTempC: 8.0,
      version: 2,
      createdAt: '2026-12-22T07:30:00.000Z',
      updatedAt: '2026-12-23T19:15:00.000Z',
      lastTxId: '2e91f4a209c7b3e61504a2c8d9e7f1b305c6a8d2e4f7091b3a5c7d9e1f20771c',
      history: [
        {
          txId: '7b20e1f4c7a38d65e109f42b7c83a51d6e09f2b4c8a17d35e902b6f4c1a8d910',
          blockNumber: 2,
          timestamp: '2026-12-22T07:30:00.000Z',
          action: 'CreateAsset',
          actorName: 'Elena Hartmann',
          actorRole: 'manufacturer',
          actorMsp: 'ManufacturerMSP',
          fromOwner: null,
          toOwner: 'ManufacturerMSP',
          status: 'Quality Verified',
          location: 'Basel Plant A',
          temperatureC: 3.2,
          summary: 'Elena Hartmann created Vaccine Transport Pack B7 (820 packs).',
          note: 'QA approved for urgent clinic replenishment.',
        },
        {
          txId: '2e91f4a209c7b3e61504a2c8d9e7f1b305c6a8d2e4f7091b3a5c7d9e1f20771c',
          blockNumber: 3,
          timestamp: '2026-12-23T19:15:00.000Z',
          action: 'DispatchToCarrier',
          actorName: 'Elena Hartmann',
          actorRole: 'manufacturer',
          actorMsp: 'ManufacturerMSP',
          fromOwner: 'ManufacturerMSP',
          toOwner: 'LogisticsMSP',
          status: 'In Transit',
          location: 'Gotthard Freight Corridor',
          temperatureC: 3.4,
          summary: 'Handed to Marcus Lind en route to Zurich Central Depot.',
          note: 'ETA Zurich receiving dock within 4 hours.',
        },
      ],
    },
    {
      assetId: 'LOT-2026-0109',
      name: 'Surgical Sensor Modules',
      category: 'Diagnostic Hardware',
      batchNumber: 'BN-3902-DE',
      quantity: 480,
      unit: 'units',
      ownerMsp: 'RetailerMSP',
      originMsp: 'ManufacturerMSP',
      intendedRecipientMsp: 'RetailerMSP',
      status: 'Delivered',
      location: 'Zurich Central Depot',
      temperatureC: 19.4,
      minTempC: 15.0,
      maxTempC: 25.0,
      version: 3,
      createdAt: '2026-12-19T09:05:00.000Z',
      updatedAt: '2026-12-23T11:20:00.000Z',
      lastTxId: 'c174d2e890ab43f1120c8d77a5e69f21083b44c9e7d120a55b83f4e619c0a2d7',
      history: [
        {
          txId: '9e20b1f4c7a38d65e109f42b7c83a51d6e09f2b4c8a17d35e902b6f4c1a8d7e3',
          blockNumber: 1,
          timestamp: '2026-12-19T09:05:00.000Z',
          action: 'CreateAsset',
          actorName: 'Elena Hartmann',
          actorRole: 'manufacturer',
          actorMsp: 'ManufacturerMSP',
          fromOwner: null,
          toOwner: 'ManufacturerMSP',
          status: 'Manufactured',
          location: 'Basel Plant A',
          temperatureC: 20.1,
          summary: 'Elena Hartmann registered Surgical Sensor Modules (480 units).',
          note: 'Batch calibrated and serialized.',
        },
        {
          txId: '4b61e9d0c2f7a8315d90e4b2a7c61f83d905e2a4b7c18f63d029e5a8b4c71f92',
          blockNumber: 2,
          timestamp: '2026-12-20T16:12:00.000Z',
          action: 'DispatchToCarrier',
          actorName: 'Elena Hartmann',
          actorRole: 'manufacturer',
          actorMsp: 'ManufacturerMSP',
          fromOwner: 'ManufacturerMSP',
          toOwner: 'LogisticsMSP',
          status: 'In Transit',
          location: 'Rotterdam Hub 4',
          temperatureC: 19.8,
          summary: 'Dispatched via insured ground corridor to Rotterdam Hub 4.',
          note: 'Ambient temperature limits 15°C – 25°C.',
        },
        {
          txId: 'c174d2e890ab43f1120c8d77a5e69f21083b44c9e7d120a55b83f4e619c0a2d7',
          blockNumber: 3,
          timestamp: '2026-12-23T11:20:00.000Z',
          action: 'ConfirmDelivery',
          actorName: 'Priya Nair',
          actorRole: 'retailer',
          actorMsp: 'RetailerMSP',
          fromOwner: 'LogisticsMSP',
          toOwner: 'RetailerMSP',
          status: 'Delivered',
          location: 'Zurich Central Depot',
          temperatureC: 19.4,
          summary: 'Priya Nair confirmed delivery intake of Surgical Sensor Modules at Zurich Central Depot.',
          note: 'Receiving inspection passed; tamper seal intact.',
        },
      ],
    },
  ];
}

export async function computeDataHash(transactions: FabricTransaction[]): Promise<string> {
  return sha256Hex(JSON.stringify(transactions));
}

export const ZERO_HASH = '0'.repeat(64);

/**
 * Hashes the complete block header envelope, not just the payload. This binds the
 * channel, orderer, transaction count and parent link into every block's identity.
 */
export async function computeBlockHash(block: BlockHashEnvelope): Promise<string> {
  return sha256Hex(
    [
      block.blockNumber,
      block.channelId,
      block.previousHash,
      block.dataHash,
      block.timestamp,
      block.ordererId,
      block.txCount,
    ].join('|')
  );
}

export async function buildGenesisAndSeedBlocks(): Promise<FabricBlock[]> {
  const genesisTx: FabricTransaction = {
    txId: '0000000000000000000000000000000000000000000000000000000000000000',
    channelId: CHANNEL_ID,
    chaincodeId: 'cscc',
    chaincodeVersion: '2.5.10',
    fn: 'InitLedger',
    args: ['ManufacturerMSP', 'LogisticsMSP', 'RetailerMSP', 'AuditorMSP'],
    invokerMsp: 'ManufacturerMSP',
    invokerRole: 'manufacturer',
    invokerName: 'Network Admin',
    humanSummary: 'Channel created with 4 organizations and X.509 role-based access policies.',
    timestamp: '2026-12-19T08:00:00.000Z',
    rwSet: {
      reads: [],
      writes: [{ key: 'CHANNEL_CONFIG', isDelete: false, valueSummary: '4 MSPs joined · RBAC enabled' }],
    },
    endorsements: [
      { mspId: 'ManufacturerMSP', peerId: 'peer0.manufacturer.example.com', approved: true, reason: 'Channel policy signed', signaturePreview: 'MEQCIA8f...91cB', timestamp: '2026-12-19T08:00:00.000Z' },
      { mspId: 'LogisticsMSP', peerId: 'peer0.logistics.example.com', approved: true, reason: 'Channel policy signed', signaturePreview: 'MEUCIQ4e...22dA', timestamp: '2026-12-19T08:00:00.000Z' },
      { mspId: 'RetailerMSP', peerId: 'peer0.retailer.example.com', approved: true, reason: 'Channel policy signed', signaturePreview: 'MEYCIQD7...44fE', timestamp: '2026-12-19T08:00:00.000Z' },
    ],
    validationCode: 'VALID',
    validationMessage: 'Genesis block committed',
  };
  const b0Data = await computeDataHash([genesisTx]);
  const b0Hash = await computeBlockHash({
    blockNumber: 0,
    channelId: CHANNEL_ID,
    previousHash: ZERO_HASH,
    dataHash: b0Data,
    timestamp: genesisTx.timestamp,
    ordererId: ORDERER_ID,
    txCount: 1,
  });

  const b1Txs: FabricTransaction[] = [
    {
      txId: '9e20b1f4c7a38d65e109f42b7c83a51d6e09f2b4c8a17d35e902b6f4c1a8d7e3',
      channelId: CHANNEL_ID,
      chaincodeId: CHAINCODE_ID,
      chaincodeVersion: CHAINCODE_VERSION,
      fn: 'CreateAsset',
      args: ['LOT-2026-0109', 'Surgical Sensor Modules', '480'],
      invokerMsp: 'ManufacturerMSP',
      invokerRole: 'manufacturer',
      invokerName: 'Elena Hartmann',
      humanSummary: 'Elena Hartmann created Surgical Sensor Modules (480 units) at Basel Plant A.',
      timestamp: '2026-12-19T09:05:00.000Z',
      rwSet: {
        reads: [],
        writes: [{ key: 'LOT-2026-0109', isDelete: false, valueSummary: 'owner=ManufacturerMSP status=Manufactured v1' }],
      },
      endorsements: [
        { mspId: 'ManufacturerMSP', peerId: 'peer0.manufacturer.example.com', approved: true, reason: 'role=manufacturer verified', signaturePreview: 'MEQCIH1a...0c2F', timestamp: '2026-12-19T09:05:00.000Z' },
        { mspId: 'LogisticsMSP', peerId: 'peer0.logistics.example.com', approved: true, reason: 'RWSet matches', signaturePreview: 'MEUCIQ9b...7d1E', timestamp: '2026-12-19T09:05:00.000Z' },
      ],
      validationCode: 'VALID',
      validationMessage: 'Role check passed · 2/3 endorsements valid',
    },
    {
      txId: '3f19a804d2b6c17e9045a11f8823c90e4471b2d56e0a9c3318b74d5f20c1a6e9',
      channelId: CHANNEL_ID,
      chaincodeId: CHAINCODE_ID,
      chaincodeVersion: CHAINCODE_VERSION,
      fn: 'CreateAsset',
      args: ['LOT-2026-0104', 'Insulin Vial Crate A4', '2400'],
      invokerMsp: 'ManufacturerMSP',
      invokerRole: 'manufacturer',
      invokerName: 'Elena Hartmann',
      humanSummary: 'Elena Hartmann released Insulin Vial Crate A4 (2,400 vials, 2–8°C) after QA sign-off.',
      timestamp: '2026-12-21T08:15:00.000Z',
      rwSet: {
        reads: [],
        writes: [{ key: 'LOT-2026-0104', isDelete: false, valueSummary: 'owner=ManufacturerMSP status=Quality Verified v1' }],
      },
      endorsements: [
        { mspId: 'ManufacturerMSP', peerId: 'peer0.manufacturer.example.com', approved: true, reason: 'role=manufacturer verified', signaturePreview: 'MEQCIA4d...31aC', timestamp: '2026-12-21T08:15:00.000Z' },
        { mspId: 'LogisticsMSP', peerId: 'peer0.logistics.example.com', approved: true, reason: 'RWSet matches', signaturePreview: 'MEYCIQ7c...88bD', timestamp: '2026-12-21T08:15:00.000Z' },
      ],
      validationCode: 'VALID',
      validationMessage: 'Role check passed · 2/3 endorsements valid',
    },
  ];
  const b1Data = await computeDataHash(b1Txs);
  const b1Timestamp = '2026-12-21T08:15:04.000Z';
  const b1Hash = await computeBlockHash({
    blockNumber: 1,
    channelId: CHANNEL_ID,
    previousHash: b0Hash,
    dataHash: b1Data,
    timestamp: b1Timestamp,
    ordererId: ORDERER_ID,
    txCount: b1Txs.length,
  });

  const b2Txs: FabricTransaction[] = [
    {
      txId: '4b61e9d0c2f7a8315d90e4b2a7c61f83d905e2a4b7c18f63d029e5a8b4c71f92',
      channelId: CHANNEL_ID,
      chaincodeId: CHAINCODE_ID,
      chaincodeVersion: CHAINCODE_VERSION,
      fn: 'DispatchToCarrier',
      args: ['LOT-2026-0109', 'LogisticsMSP', 'Rotterdam Hub 4'],
      invokerMsp: 'ManufacturerMSP',
      invokerRole: 'manufacturer',
      invokerName: 'Elena Hartmann',
      humanSummary: 'Surgical Sensor Modules dispatched to Meridian Cold Freight (Rotterdam Hub 4).',
      timestamp: '2026-12-20T16:12:00.000Z',
      rwSet: {
        reads: [{ key: 'LOT-2026-0109', version: 1 }],
        writes: [{ key: 'LOT-2026-0109', isDelete: false, valueSummary: 'owner=LogisticsMSP status=In Transit v2' }],
      },
      endorsements: [
        { mspId: 'ManufacturerMSP', peerId: 'peer0.manufacturer.example.com', approved: true, reason: 'Owner verified', signaturePreview: 'MEQCIC2f...6a9B', timestamp: '2026-12-20T16:12:00.000Z' },
        { mspId: 'LogisticsMSP', peerId: 'peer0.logistics.example.com', approved: true, reason: 'Pickup confirmed', signaturePreview: 'MEUCIF3e...14dC', timestamp: '2026-12-20T16:12:00.000Z' },
      ],
      validationCode: 'VALID',
      validationMessage: 'Role check passed · 2/3 endorsements valid',
    },
    {
      txId: '7b20e1f4c7a38d65e109f42b7c83a51d6e09f2b4c8a17d35e902b6f4c1a8d910',
      channelId: CHANNEL_ID,
      chaincodeId: CHAINCODE_ID,
      chaincodeVersion: CHAINCODE_VERSION,
      fn: 'CreateAsset',
      args: ['LOT-2026-0118', 'Vaccine Transport Pack B7', '820'],
      invokerMsp: 'ManufacturerMSP',
      invokerRole: 'manufacturer',
      invokerName: 'Elena Hartmann',
      humanSummary: 'Elena Hartmann created Vaccine Transport Pack B7 (820 packs) at Basel Plant A.',
      timestamp: '2026-12-22T07:30:00.000Z',
      rwSet: {
        reads: [],
        writes: [{ key: 'LOT-2026-0118', isDelete: false, valueSummary: 'owner=ManufacturerMSP status=Quality Verified v1' }],
      },
      endorsements: [
        { mspId: 'ManufacturerMSP', peerId: 'peer0.manufacturer.example.com', approved: true, reason: 'role=manufacturer verified', signaturePreview: 'MEUCIQ2a...61fC', timestamp: '2026-12-22T07:30:00.000Z' },
        { mspId: 'LogisticsMSP', peerId: 'peer0.logistics.example.com', approved: true, reason: 'RWSet matches', signaturePreview: 'MEQCIB7d...9a0E', timestamp: '2026-12-22T07:30:00.000Z' },
      ],
      validationCode: 'VALID',
      validationMessage: 'Role check passed · 2/3 endorsements valid',
    },
    {
      txId: '8a42c9f10b7d31e54a90b77c12d84e3f6019ab43c2e781f0d93b6a4e2108f7c3',
      channelId: CHANNEL_ID,
      chaincodeId: CHAINCODE_ID,
      chaincodeVersion: CHAINCODE_VERSION,
      fn: 'DispatchToCarrier',
      args: ['LOT-2026-0104', 'LogisticsMSP', 'Basel Loading Dock 3'],
      invokerMsp: 'ManufacturerMSP',
      invokerRole: 'manufacturer',
      invokerName: 'Elena Hartmann',
      humanSummary: 'Insulin Vial Crate A4 loaded onto reefer container MCR-904.',
      timestamp: '2026-12-22T14:40:00.000Z',
      rwSet: {
        reads: [{ key: 'LOT-2026-0104', version: 1 }],
        writes: [{ key: 'LOT-2026-0104', isDelete: false, valueSummary: 'owner=LogisticsMSP status=In Transit v2' }],
      },
      endorsements: [
        { mspId: 'ManufacturerMSP', peerId: 'peer0.manufacturer.example.com', approved: true, reason: 'Owner verified', signaturePreview: 'MEQCIQ8a...9e1F', timestamp: '2026-12-22T14:40:00.000Z' },
        { mspId: 'LogisticsMSP', peerId: 'peer0.logistics.example.com', approved: true, reason: 'Cold-chain seal confirmed', signaturePreview: 'MEYCID0b...5f2A', timestamp: '2026-12-22T14:40:00.000Z' },
      ],
      validationCode: 'VALID',
      validationMessage: 'Role check passed · 2/3 endorsements valid',
    },
  ];
  const b2Data = await computeDataHash(b2Txs);
  const b2Timestamp = '2026-12-22T14:40:05.000Z';
  const b2Hash = await computeBlockHash({
    blockNumber: 2,
    channelId: CHANNEL_ID,
    previousHash: b1Hash,
    dataHash: b2Data,
    timestamp: b2Timestamp,
    ordererId: ORDERER_ID,
    txCount: b2Txs.length,
  });

  const b3Txs: FabricTransaction[] = [
    {
      txId: 'f4c92a01b7d31e54a90b77c12d84e3f6019ab43c2e781f0d93b6a4e2108f912a',
      channelId: CHANNEL_ID,
      chaincodeId: CHAINCODE_ID,
      chaincodeVersion: CHAINCODE_VERSION,
      fn: 'FlagExcursion',
      args: ['LOT-2026-0104', '9.4°C', 'Frankfurt Air Cargo Bay 2'],
      invokerMsp: 'LogisticsMSP',
      invokerRole: 'logistics',
      invokerName: 'Marcus Lind',
      humanSummary: 'Marcus Lind flagged a temperature excursion (9.4°C) on Insulin Vial Crate A4.',
      timestamp: '2026-12-23T06:10:00.000Z',
      rwSet: {
        reads: [{ key: 'LOT-2026-0104', version: 2 }],
        writes: [{ key: 'LOT-2026-0104', isDelete: false, valueSummary: 'status=Excursion Flagged temp=9.4°C v3' }],
      },
      endorsements: [
        { mspId: 'LogisticsMSP', peerId: 'peer0.logistics.example.com', approved: true, reason: 'role=logistics verified', signaturePreview: 'MEQCIH4a...99bA', timestamp: '2026-12-23T06:10:00.000Z' },
        { mspId: 'ManufacturerMSP', peerId: 'peer0.manufacturer.example.com', approved: true, reason: 'Alert acknowledged', signaturePreview: 'MEUCIA9d...11eC', timestamp: '2026-12-23T06:10:00.000Z' },
      ],
      validationCode: 'VALID',
      validationMessage: 'Alert committed · all orgs notified',
    },
    {
      txId: 'c174d2e890ab43f1120c8d77a5e69f21083b44c9e7d120a55b83f4e619c0a2d7',
      channelId: CHANNEL_ID,
      chaincodeId: CHAINCODE_ID,
      chaincodeVersion: CHAINCODE_VERSION,
      fn: 'ConfirmDelivery',
      args: ['LOT-2026-0109', 'RetailerMSP', 'Zurich Central Depot'],
      invokerMsp: 'RetailerMSP',
      invokerRole: 'retailer',
      invokerName: 'Priya Nair',
      humanSummary: 'Priya Nair confirmed delivery of Surgical Sensor Modules at Zurich Central Depot.',
      timestamp: '2026-12-23T11:20:00.000Z',
      rwSet: {
        reads: [{ key: 'LOT-2026-0109', version: 2 }],
        writes: [{ key: 'LOT-2026-0109', isDelete: false, valueSummary: 'owner=RetailerMSP status=Delivered v3' }],
      },
      endorsements: [
        { mspId: 'LogisticsMSP', peerId: 'peer0.logistics.example.com', approved: true, reason: 'Handoff confirmed', signaturePreview: 'MEQCIH5d...4a2E', timestamp: '2026-12-23T11:20:00.000Z' },
        { mspId: 'RetailerMSP', peerId: 'peer0.retailer.example.com', approved: true, reason: 'role=retailer verified', signaturePreview: 'MEUCIA2e...8c9D', timestamp: '2026-12-23T11:20:00.000Z' },
      ],
      validationCode: 'VALID',
      validationMessage: 'Delivery finalized · 2/3 endorsements valid',
    },
    {
      txId: 'd81f4a209c7b3e61504a2c8d9e7f1b305c6a8d2e4f7091b3a5c7d9e1f20468a2',
      channelId: CHANNEL_ID,
      chaincodeId: CHAINCODE_ID,
      chaincodeVersion: CHAINCODE_VERSION,
      fn: 'CreateAsset',
      args: ['LOT-2026-0115', 'Lyophilized Reagent Kit', '1150'],
      invokerMsp: 'ManufacturerMSP',
      invokerRole: 'manufacturer',
      invokerName: 'Elena Hartmann',
      humanSummary: 'Elena Hartmann staged Lyophilized Reagent Kit (1,150 kits) awaiting carrier pickup.',
      timestamp: '2026-12-23T17:05:00.000Z',
      rwSet: {
        reads: [],
        writes: [{ key: 'LOT-2026-0115', isDelete: false, valueSummary: 'owner=ManufacturerMSP status=Awaiting Pickup v1' }],
      },
      endorsements: [
        { mspId: 'ManufacturerMSP', peerId: 'peer0.manufacturer.example.com', approved: true, reason: 'role=manufacturer verified', signaturePreview: 'MEYCIQ1f...7b3A', timestamp: '2026-12-23T17:05:00.000Z' },
        { mspId: 'RetailerMSP', peerId: 'peer0.retailer.example.com', approved: true, reason: 'RWSet matches', signaturePreview: 'MEQCID6c...2e4F', timestamp: '2026-12-23T17:05:00.000Z' },
      ],
      validationCode: 'VALID',
      validationMessage: 'Role check passed · 2/3 endorsements valid',
    },
    {
      txId: '2e91f4a209c7b3e61504a2c8d9e7f1b305c6a8d2e4f7091b3a5c7d9e1f20771c',
      channelId: CHANNEL_ID,
      chaincodeId: CHAINCODE_ID,
      chaincodeVersion: CHAINCODE_VERSION,
      fn: 'DispatchToCarrier',
      args: ['LOT-2026-0118', 'LogisticsMSP', 'Gotthard Freight Corridor'],
      invokerMsp: 'ManufacturerMSP',
      invokerRole: 'manufacturer',
      invokerName: 'Elena Hartmann',
      humanSummary: 'Vaccine Transport Pack B7 handed to Marcus Lind for cold-chain transit via Gotthard.',
      timestamp: '2026-12-23T19:15:00.000Z',
      rwSet: {
        reads: [{ key: 'LOT-2026-0118', version: 1 }],
        writes: [{ key: 'LOT-2026-0118', isDelete: false, valueSummary: 'owner=LogisticsMSP status=In Transit v2' }],
      },
      endorsements: [
        { mspId: 'ManufacturerMSP', peerId: 'peer0.manufacturer.example.com', approved: true, reason: 'Owner verified', signaturePreview: 'MEYCIQ5c...03aF', timestamp: '2026-12-23T19:15:00.000Z' },
        { mspId: 'LogisticsMSP', peerId: 'peer0.logistics.example.com', approved: true, reason: 'Custody accepted', signaturePreview: 'MEUCIQ8e...77bA', timestamp: '2026-12-23T19:15:00.000Z' },
      ],
      validationCode: 'VALID',
      validationMessage: 'Role check passed · 2/3 endorsements valid',
    },
  ];
  const b3Data = await computeDataHash(b3Txs);
  const b3Timestamp = '2026-12-23T19:15:04.000Z';
  const b3Hash = await computeBlockHash({
    blockNumber: 3,
    channelId: CHANNEL_ID,
    previousHash: b2Hash,
    dataHash: b3Data,
    timestamp: b3Timestamp,
    ordererId: ORDERER_ID,
    txCount: b3Txs.length,
  });

  return [
    { blockNumber: 0, channelId: CHANNEL_ID, timestamp: genesisTx.timestamp, previousHash: ZERO_HASH, dataHash: b0Data, blockHash: b0Hash, ordererId: ORDERER_ID, txCount: 1, transactions: [genesisTx] },
    { blockNumber: 1, channelId: CHANNEL_ID, timestamp: b1Timestamp, previousHash: b0Hash, dataHash: b1Data, blockHash: b1Hash, ordererId: ORDERER_ID, txCount: b1Txs.length, transactions: b1Txs },
    { blockNumber: 2, channelId: CHANNEL_ID, timestamp: b2Timestamp, previousHash: b1Hash, dataHash: b2Data, blockHash: b2Hash, ordererId: ORDERER_ID, txCount: b2Txs.length, transactions: b2Txs },
    { blockNumber: 3, channelId: CHANNEL_ID, timestamp: b3Timestamp, previousHash: b2Hash, dataHash: b3Data, blockHash: b3Hash, ordererId: ORDERER_ID, txCount: b3Txs.length, transactions: b3Txs },
  ];
}

export async function verifyLedgerIntegrity(blocks: FabricBlock[]): Promise<BlockVerificationResult[]> {
  const results: BlockVerificationResult[] = [];
  // Children are checked against the parent hash we recomputed from parent contents.
  // Editing an old block therefore invalidates every descendant, not just that block.
  // A block can only be trusted while every ancestor is valid. Once any earlier block
  // fails, every descendant is reported invalid even if its own hashes happen to match.
  let expectedPreviousHash = ZERO_HASH;
  let priorChainValid = true;

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const computedDataHash = await computeDataHash(block.transactions);
    const computedBlockHash = await computeBlockHash({
      blockNumber: block.blockNumber,
      channelId: block.channelId,
      previousHash: block.previousHash,
      dataHash: computedDataHash,
      timestamp: block.timestamp,
      ordererId: block.ordererId,
      txCount: block.txCount,
    });

    const previousHashMatches = block.previousHash === expectedPreviousHash;
    const dataHashMatches = computedDataHash === block.dataHash;
    const blockHashMatches = computedBlockHash === block.blockHash;
    const structureMatches =
      block.blockNumber === i &&
      block.channelId === CHANNEL_ID &&
      block.txCount === block.transactions.length &&
      block.transactions.every((tx) => tx.channelId === CHANNEL_ID);

    const isValid: boolean =
      priorChainValid &&
      previousHashMatches &&
      dataHashMatches &&
      blockHashMatches &&
      structureMatches;

    results.push({
      blockNumber: block.blockNumber,
      computedDataHash,
      computedBlockHash,
      expectedPreviousHash,
      previousHashMatches,
      dataHashMatches,
      blockHashMatches,
      structureMatches,
      priorChainValid,
      isValid,
    });

    priorChainValid = isValid;
    expectedPreviousHash = computedBlockHash;
  }
  return results;
}

function describeAction(
  fn: ChaincodeFunction,
  persona: RolePersona,
  draft: TransactionDraft,
  autoExcursion: boolean
): string {
  switch (fn) {
    case 'CreateAsset':
      return `${persona.fullName} created ${draft.name} (${draft.quantity.toLocaleString()} ${draft.unit}) at ${draft.location}.`;
    case 'DispatchToCarrier':
      return `${persona.fullName} dispatched ${draft.assetId} to LogisticsMSP from ${draft.location}.`;
    case 'LogCheckpoint':
      return autoExcursion
        ? `${persona.fullName} logged ${draft.temperatureC.toFixed(1)}°C at ${draft.location} — auto-flagged excursion.`
        : `${persona.fullName} logged transit checkpoint at ${draft.location} (${draft.temperatureC.toFixed(1)}°C).`;
    case 'ConfirmDelivery':
      return `${persona.fullName} confirmed delivery receipt of ${draft.assetId} at ${draft.location}.`;
    case 'FlagExcursion':
      return `${persona.fullName} flagged a cold-chain / quality issue (${draft.temperatureC.toFixed(1)}°C) at ${draft.location}.`;
    case 'RecallAsset':
      return `${persona.fullName} issued a mandatory recall for ${draft.assetId}.`;
  }
}

const STAGED_STATUSES: SupplyChainAsset['status'][] = [
  'Manufactured',
  'Quality Verified',
  'Awaiting Pickup',
];

const IN_CUSTODY_STATUSES: SupplyChainAsset['status'][] = ['In Transit', 'Excursion Flagged'];

export interface ActionRejection {
  code: ValidationCode;
  message: string;
}

/**
 * Single source of truth for RBAC, custody and state-machine rules on an existing lot.
 * Both the UI action buttons and the ledger engine call this helper so they cannot drift.
 */
export function getAssetActionRejection(
  asset: SupplyChainAsset,
  role: UserRole,
  fn: AssetUpdateFunction
): ActionRejection | null {
  const persona = getPersona(role);
  if (!persona.allowedActions.includes(fn)) {
    return {
      code: 'ACCESS_DENIED_ROLE',
      message: `Access denied: ${persona.fullName} (${persona.certAttribute}) is not permitted to run ${fn}.`,
    };
  }

  switch (fn) {
    case 'DispatchToCarrier':
      if (asset.ownerMsp !== 'ManufacturerMSP') {
        return {
          code: 'ACCESS_DENIED_OWNER',
          message: `Cannot dispatch ${asset.assetId}: currently held by ${asset.ownerMsp}.`,
        };
      }
      if (!STAGED_STATUSES.includes(asset.status)) {
        return {
          code: 'INVALID_STATE',
          message: `Cannot dispatch ${asset.assetId} while its status is ${asset.status}; only staged lots awaiting pickup can be dispatched.`,
        };
      }
      return null;

    case 'LogCheckpoint':
      if (asset.ownerMsp !== 'LogisticsMSP') {
        return {
          code: 'ACCESS_DENIED_OWNER',
          message: `Cannot log a transit checkpoint: shipment is held by ${asset.ownerMsp}.`,
        };
      }
      if (!IN_CUSTODY_STATUSES.includes(asset.status)) {
        return {
          code: 'INVALID_STATE',
          message: `Cannot log a transit checkpoint for ${asset.assetId} while its status is ${asset.status}.`,
        };
      }
      return null;

    case 'ConfirmDelivery':
      if (asset.ownerMsp !== 'LogisticsMSP') {
        if (asset.status === 'Delivered') {
          return {
            code: 'INVALID_STATE',
            message: `Delivery for ${asset.assetId} has already been confirmed.`,
          };
        }
        return {
          code: 'ACCESS_DENIED_OWNER',
          message: `Shipment ${asset.assetId} is not in LogisticsMSP custody (current holder: ${asset.ownerMsp}, status: ${asset.status}).`,
        };
      }
      if (!IN_CUSTODY_STATUSES.includes(asset.status)) {
        return {
          code: 'INVALID_STATE',
          message: `Cannot confirm delivery for ${asset.assetId} while its status is ${asset.status}.`,
        };
      }
      return null;

    case 'FlagExcursion':
      if (asset.status === 'Recalled') {
        return {
          code: 'INVALID_STATE',
          message: `Cannot flag an issue: ${asset.assetId} is already recalled.`,
        };
      }
      if (asset.status === 'Excursion Flagged') {
        return {
          code: 'INVALID_STATE',
          message: `${asset.assetId} already has an active excursion alert.`,
        };
      }
      if (role === 'logistics') {
        if (asset.ownerMsp !== 'LogisticsMSP') {
          return {
            code: 'ACCESS_DENIED_OWNER',
            message: `Logistics can only flag issues on lots in its custody (${asset.assetId} is held by ${asset.ownerMsp}).`,
          };
        }
        if (asset.status !== 'In Transit') {
          return {
            code: 'INVALID_STATE',
            message: `Logistics can only flag an in-transit shipment (${asset.assetId} is ${asset.status}).`,
          };
        }
        return null;
      }
      if (role === 'retailer') {
        if (asset.intendedRecipientMsp !== 'RetailerMSP') {
          return {
            code: 'ACCESS_DENIED_OWNER',
            message: `Retailer cannot flag ${asset.assetId}: it is not assigned to RetailerMSP.`,
          };
        }
        if (asset.ownerMsp !== 'LogisticsMSP' || asset.status !== 'In Transit') {
          return {
            code: 'INVALID_STATE',
            message: `Retailer can flag an inbound shipment only while it is In Transit with LogisticsMSP (${asset.assetId} is ${asset.status}).`,
          };
        }
        return null;
      }
      return {
        code: 'ACCESS_DENIED_ROLE',
        message: `Role ${role} cannot flag excursions.`,
      };

    case 'RecallAsset':
      if (asset.originMsp !== 'ManufacturerMSP') {
        return {
          code: 'ACCESS_DENIED_OWNER',
          message: `Only the originating manufacturer can recall ${asset.assetId}.`,
        };
      }
      if (asset.status === 'Recalled') {
        return {
          code: 'INVALID_STATE',
          message: `${asset.assetId} has already been recalled.`,
        };
      }
      return null;

    default:
      return {
        code: 'ACCESS_DENIED_ROLE',
        message: `Unsupported action: ${String(fn)}.`,
      };
  }
}

export function canRunAssetAction(
  asset: SupplyChainAsset,
  role: UserRole,
  fn: AssetUpdateFunction
): boolean {
  return getAssetActionRejection(asset, role, fn) === null;
}

function validateDraftInput(draft: TransactionDraft): string | null {
  if (!draft.assetId) {
    return 'Lot ID is required.';
  }

  if (draft.fn === 'CreateAsset') {
    if (!draft.name) {
      return 'Product name is required.';
    }
    if (!Number.isFinite(draft.quantity) || draft.quantity <= 0) {
      return 'Quantity must be a number greater than zero.';
    }
    if (!draft.location) {
      return 'Facility / location is required.';
    }
    if (!Number.isFinite(draft.temperatureC)) {
      return 'Temperature reading must be a finite number.';
    }
    if (!Number.isFinite(draft.minTempC) || !Number.isFinite(draft.maxTempC)) {
      return 'Safe temperature limits must be finite numbers.';
    }
    if (draft.minTempC >= draft.maxTempC) {
      return 'Safe minimum temperature must be lower than safe maximum temperature.';
    }
    return null;
  }

  if (draft.fn === 'RecallAsset') {
    // A recall is a status change; location is optional and the previous temperature reading stays intact.
    return null;
  }
  if (!draft.location) {
    return 'Facility / location is required.';
  }
  if (!Number.isFinite(draft.temperatureC)) {
    return 'Temperature reading must be a finite number.';
  }
  return null;
}

function deriveTransition(
  fn: AssetUpdateFunction,
  existing: SupplyChainAsset,
  autoExcursion: boolean
): { nextOwner: MspId; nextStatus: SupplyChainAsset['status'] } {
  switch (fn) {
    case 'DispatchToCarrier':
      return { nextOwner: 'LogisticsMSP', nextStatus: 'In Transit' };
    case 'LogCheckpoint':
      return {
        nextOwner: existing.ownerMsp,
        nextStatus:
          autoExcursion || existing.status === 'Excursion Flagged'
            ? 'Excursion Flagged'
            : 'In Transit',
      };
    case 'ConfirmDelivery':
      return { nextOwner: 'RetailerMSP', nextStatus: 'Delivered' };
    case 'FlagExcursion':
      return { nextOwner: existing.ownerMsp, nextStatus: 'Excursion Flagged' };
    case 'RecallAsset':
      return { nextOwner: existing.ownerMsp, nextStatus: 'Recalled' };
  }
}

export async function simulateFabricTransaction(params: {
  draft: TransactionDraft;
  role: UserRole;
  assets: SupplyChainAsset[];
  blocks: FabricBlock[];
  peerOnline: Record<MspId, boolean>;
  policyId: EndorsementPolicyId;
}): Promise<{
  simulation: SimulationRun;
  nextAssets: SupplyChainAsset[];
  nextBlocks: FabricBlock[];
}> {
  const { draft, role, assets, blocks, peerOnline, policyId } = params;
  const persona = getPersona(role);
  const invokerMsp = persona.mspId;
  const now = new Date().toISOString();

  const normalizedDraft: TransactionDraft = {
    ...draft,
    assetId: draft.assetId.trim(),
    name: draft.name.trim(),
    category: draft.category.trim(),
    batchNumber: draft.batchNumber.trim(),
    quantity: Number(draft.quantity),
    unit: draft.unit.trim(),
    location: draft.location.trim(),
    temperatureC: Number(draft.temperatureC),
    minTempC: Number(draft.minTempC),
    maxTempC: Number(draft.maxTempC),
    note: draft.note.trim(),
  };
  const existing = assets.find((a) => a.assetId === normalizedDraft.assetId);
  const prevBlock = blocks[blocks.length - 1];
  const nextBlockNumber = prevBlock ? prevBlock.blockNumber + 1 : 0;
  const txId = await generateTxId(`${normalizedDraft.fn}:${normalizedDraft.assetId}:${role}`);

  let rwSet: ReadWriteSet = { reads: [], writes: [] };
  let precheckCode: ValidationCode = 'VALID';
  let precheckMessage = `X.509 role (${persona.certAttribute}) authorized for ${normalizedDraft.fn}.`;
  let autoExcursion = false;
  let effectiveTemperatureC = normalizedDraft.temperatureC;
  let transition: { nextOwner: MspId; nextStatus: SupplyChainAsset['status'] } | null = null;

  // 1. Strict attribute-based role check (mirrors Java chaincode requireRole)
  if (!persona.allowedActions.includes(normalizedDraft.fn)) {
    precheckCode = 'ACCESS_DENIED_ROLE';
    precheckMessage = `Access denied: ${persona.fullName} (${persona.certAttribute}) is not permitted to run ${normalizedDraft.fn}.`;
  } else {
    const inputError = validateDraftInput(normalizedDraft);
    if (inputError) {
      precheckCode = 'INVALID_INPUT';
      precheckMessage = inputError;
    } else if (normalizedDraft.fn === 'CreateAsset') {
      const duplicate = assets.find(
        (a) => a.assetId.toLowerCase() === normalizedDraft.assetId.toLowerCase()
      );
      if (duplicate) {
        precheckCode = 'ASSET_EXISTS';
        precheckMessage = `Lot ${normalizedDraft.assetId} already exists in world state.`;
      } else {
        rwSet = {
          reads: [],
          writes: [
            {
              key: normalizedDraft.assetId,
              isDelete: false,
              valueSummary: `owner=ManufacturerMSP status=Awaiting Pickup qty=${normalizedDraft.quantity} v1`,
            },
          ],
        };
      }
    } else if (!existing) {
      precheckCode = 'ASSET_NOT_FOUND';
      precheckMessage = `Lot ${normalizedDraft.assetId} was not found.`;
    } else {
      const updateFn = normalizedDraft.fn as AssetUpdateFunction;
      if (updateFn === 'RecallAsset') {
        // A recall changes custody state, not the last recorded temperature or location.
        effectiveTemperatureC = existing.temperatureC;
        normalizedDraft.temperatureC = existing.temperatureC;
        if (!normalizedDraft.location) {
          normalizedDraft.location = existing.location;
        }
      }

      // 2. Ownership and state-machine checks (mirrors Java chaincode transitions)
      const rejection = getAssetActionRejection(existing, role, updateFn);
      if (rejection) {
        precheckCode = rejection.code;
        precheckMessage = rejection.message;
      } else {
        autoExcursion =
          updateFn === 'LogCheckpoint' &&
          (effectiveTemperatureC < existing.minTempC ||
            effectiveTemperatureC > existing.maxTempC);

        transition = deriveTransition(updateFn, existing, autoExcursion);
        rwSet = {
          reads: [{ key: existing.assetId, version: existing.version }],
          writes: [
            {
              key: existing.assetId,
              isDelete: false,
              valueSummary: `owner=${transition.nextOwner} status=${transition.nextStatus} temp=${effectiveTemperatureC.toFixed(1)}°C v${existing.version + 1}`,
            },
          ],
        };
      }
    }
  }

  const endorsements: EndorsementSignature[] = [];
  for (const org of ENDORSING_ORGS) {
    const isOnline = peerOnline[org.mspId];
    if (!isOnline) {
      endorsements.push({
        mspId: org.mspId,
        peerId: org.peerId,
        approved: false,
        reason: 'Peer offline',
        signaturePreview: '—',
        timestamp: now,
      });
      continue;
    }

    if (precheckCode !== 'VALID') {
      endorsements.push({
        mspId: org.mspId,
        peerId: org.peerId,
        approved: false,
        reason: precheckMessage,
        signaturePreview: '—',
        timestamp: now,
      });
      continue;
    }

    const digest = await sha256Hex(`${txId}:${org.mspId}:${JSON.stringify(rwSet)}`);
    endorsements.push({
      mspId: org.mspId,
      peerId: org.peerId,
      approved: true,
      reason: `Verified ${persona.certAttribute} & RWSet`,
      signaturePreview: `MEQCI${digest.slice(0, 6)}...${digest.slice(-4)}`,
      timestamp: now,
    });
  }

  const approvedCount = endorsements.filter((e) => e.approved).length;
  const requiredCount = getRequiredEndorsements(policyId);
  const totalEndorsers = ENDORSING_ORGS.length;
  const policyMet = precheckCode === 'VALID' && approvedCount >= requiredCount;

  let finalCode: ValidationCode = precheckCode;
  let finalMessage = precheckMessage;

  if (precheckCode === 'VALID' && !policyMet) {
    finalCode = 'ENDORSEMENT_POLICY_FAILURE';
    finalMessage = `Only ${approvedCount}/${totalEndorsers} endorsing peers approved; policy ${policyId} requires ${requiredCount}.`;
  } else if (policyMet) {
    finalMessage = autoExcursion
      ? `Committed — temperature ${effectiveTemperatureC.toFixed(1)}°C breached the safe range and triggered Excursion Flagged.`
      : `Committed with ${approvedCount}/${totalEndorsers} peer endorsements under ${policyId}.`;
  }

  const humanSummary = describeAction(normalizedDraft.fn, persona, normalizedDraft, autoExcursion);

  const tx: FabricTransaction = {
    txId,
    channelId: CHANNEL_ID,
    chaincodeId: CHAINCODE_ID,
    chaincodeVersion: CHAINCODE_VERSION,
    fn: normalizedDraft.fn,
    args: [normalizedDraft.assetId, normalizedDraft.location, `${effectiveTemperatureC.toFixed(1)}°C`],
    invokerMsp,
    invokerRole: role,
    invokerName: persona.fullName,
    humanSummary,
    timestamp: now,
    rwSet,
    endorsements,
    validationCode: finalCode,
    validationMessage: finalMessage,
  };

  let nextAssets = assets;
  let nextBlocks = blocks;
  let committedBlockNumber: number | null = null;

  if (policyMet) {
    committedBlockNumber = nextBlockNumber;
    const prevHash = prevBlock ? prevBlock.blockHash : ZERO_HASH;
    const dataHash = await computeDataHash([tx]);
    const blockHash = await computeBlockHash({
      blockNumber: nextBlockNumber,
      channelId: CHANNEL_ID,
      previousHash: prevHash,
      dataHash,
      timestamp: now,
      ordererId: ORDERER_ID,
      txCount: 1,
    });

    nextBlocks = [
      ...blocks,
      {
        blockNumber: nextBlockNumber,
        channelId: CHANNEL_ID,
        timestamp: now,
        previousHash: prevHash,
        dataHash,
        blockHash,
        ordererId: ORDERER_ID,
        txCount: 1,
        transactions: [tx],
      },
    ];

    if (normalizedDraft.fn === 'CreateAsset') {
      const created: SupplyChainAsset = {
        assetId: normalizedDraft.assetId,
        name: normalizedDraft.name,
        category: normalizedDraft.category || 'Cold-Chain Biologics',
        batchNumber: normalizedDraft.batchNumber || `BN-${nextBlockNumber}00`,
        quantity: normalizedDraft.quantity,
        unit: normalizedDraft.unit || 'units',
        ownerMsp: 'ManufacturerMSP',
        originMsp: 'ManufacturerMSP',
        intendedRecipientMsp: 'RetailerMSP',
        status: 'Awaiting Pickup',
        location: normalizedDraft.location,
        temperatureC: effectiveTemperatureC,
        minTempC: normalizedDraft.minTempC,
        maxTempC: normalizedDraft.maxTempC,
        version: 1,
        createdAt: now,
        updatedAt: now,
        lastTxId: txId,
        history: [
          {
            txId,
            blockNumber: nextBlockNumber,
            timestamp: now,
            action: 'CreateAsset',
            actorName: persona.fullName,
            actorRole: role,
            actorMsp: invokerMsp,
            fromOwner: null,
            toOwner: 'ManufacturerMSP',
            status: 'Awaiting Pickup',
            location: normalizedDraft.location,
            temperatureC: effectiveTemperatureC,
            summary: humanSummary,
            note: normalizedDraft.note || 'Staged for carrier pickup.',
          },
        ],
      };
      nextAssets = [created, ...assets];
    } else if (existing && transition) {
      const { nextOwner, nextStatus } = transition;

      nextAssets = assets.map((a) =>
        a.assetId === existing.assetId
          ? {
              ...a,
              ownerMsp: nextOwner,
              status: nextStatus,
              location: normalizedDraft.location,
              temperatureC: effectiveTemperatureC,
              version: existing.version + 1,
              updatedAt: now,
              lastTxId: txId,
              history: [
                ...existing.history,
                {
                  txId,
                  blockNumber: nextBlockNumber,
                  timestamp: now,
                  action: normalizedDraft.fn as AssetUpdateFunction,
                  actorName: persona.fullName,
                  actorRole: role,
                  actorMsp: invokerMsp,
                  fromOwner: existing.ownerMsp,
                  toOwner: nextOwner,
                  status: nextStatus,
                  location: normalizedDraft.location,
                  temperatureC: effectiveTemperatureC,
                  summary: humanSummary,
                  note: normalizedDraft.note || `${normalizedDraft.fn} recorded.`,
                },
              ],
            }
          : a
      );
    }
  }

  return {
    simulation: {
      id: txId,
      draft: normalizedDraft,
      invokerMsp,
      invokerRole: role,
      invokerName: persona.fullName,
      policyId,
      tx,
      stages: {
        propose: {
          ok: true,
          detail: `${persona.fullName} (${persona.certAttribute}) signed ${normalizedDraft.fn}`,
        },
        endorse: {
          ok: policyMet,
          detail:
            precheckCode !== 'VALID'
              ? precheckMessage
              : `${approvedCount}/${totalEndorsers} peers endorsed (needs ${requiredCount})`,
        },
        order: {
          ok: policyMet,
          detail: policyMet
            ? `Orderer sequenced event into Block #${committedBlockNumber}`
            : 'Blocked before ordering — RBAC or endorsement failed',
        },
        commit: {
          ok: policyMet,
          detail: policyMet
            ? `World state updated and audit event recorded`
            : 'No state changed — rejected transaction left off ledger',
        },
      },
      committedBlockNumber,
      committedAt: policyMet ? now : null,
    },
    nextAssets,
    nextBlocks,
  };
}
