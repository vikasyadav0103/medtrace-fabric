export type MspId = 'ManufacturerMSP' | 'LogisticsMSP' | 'RetailerMSP' | 'AuditorMSP';

export type UserRole = 'manufacturer' | 'logistics' | 'retailer' | 'auditor';

export type PermissionKey =
  | 'view_own_lots'
  | 'view_all_lots'
  | 'create_lot'
  | 'dispatch_lot'
  | 'log_checkpoint'
  | 'confirm_delivery'
  | 'flag_excursion'
  | 'recall_lot'
  | 'view_audit_trail'
  | 'verify_chain'
  | 'simulate_flow'
  | 'tamper_test'
  | 'export_java';

export type AssetStatus =
  | 'Manufactured'
  | 'Quality Verified'
  | 'Awaiting Pickup'
  | 'In Transit'
  | 'Delivered'
  | 'Excursion Flagged'
  | 'Recalled';

export type EndorsementPolicyId = 'MAJORITY' | 'ALL_ORGS' | 'ANY_ORG';

export type ChaincodeFunction =
  | 'CreateAsset'
  | 'DispatchToCarrier'
  | 'LogCheckpoint'
  | 'ConfirmDelivery'
  | 'FlagExcursion'
  | 'RecallAsset';

export type AssetUpdateFunction = Exclude<ChaincodeFunction, 'CreateAsset'>;

export type WorkspaceTab = 'shipments' | 'access' | 'flow' | 'audit' | 'java-kit';

export interface Organization {
  mspId: MspId;
  shortName: string;
  displayName: string;
  domain: string;
  peerId: string;
  peerEndpoint: string;
  caName: string;
  roleDescription: string;
  certSerial: string;
  defaultLocation: string;
  endorsesBlocks: boolean;
}

export interface RolePersona {
  id: UserRole;
  fullName: string;
  title: string;
  mspId: MspId;
  orgShortName: string;
  email: string;
  certAttribute: string;
  accessSummary: string;
  permissions: PermissionKey[];
  allowedTabs: WorkspaceTab[];
  allowedActions: ChaincodeFunction[];
}

export interface AssetHistoryEntry {
  txId: string;
  blockNumber: number;
  timestamp: string;
  action: ChaincodeFunction | 'Genesis';
  actorName: string;
  actorRole: UserRole;
  actorMsp: MspId;
  fromOwner: MspId | null;
  toOwner: MspId;
  status: AssetStatus;
  location: string;
  temperatureC: number | null;
  summary: string;
  note: string;
}

export interface SupplyChainAsset {
  assetId: string;
  name: string;
  category: string;
  batchNumber: string;
  quantity: number;
  unit: string;
  ownerMsp: MspId;
  originMsp: MspId;
  intendedRecipientMsp: MspId;
  status: AssetStatus;
  location: string;
  temperatureC: number;
  minTempC: number;
  maxTempC: number;
  version: number;
  createdAt: string;
  updatedAt: string;
  lastTxId: string;
  history: AssetHistoryEntry[];
}

export interface ReadWriteSet {
  reads: Array<{ key: string; version: number }>;
  writes: Array<{
    key: string;
    isDelete: boolean;
    valueSummary: string;
  }>;
}

export interface EndorsementSignature {
  mspId: MspId;
  peerId: string;
  approved: boolean;
  reason: string;
  signaturePreview: string;
  timestamp: string;
}

export type ValidationCode =
  | 'VALID'
  | 'ACCESS_DENIED_ROLE'
  | 'ACCESS_DENIED_OWNER'
  | 'ENDORSEMENT_POLICY_FAILURE'
  | 'ASSET_NOT_FOUND'
  | 'ASSET_EXISTS'
  | 'INVALID_STATE'
  | 'INVALID_INPUT';

export interface FabricTransaction {
  txId: string;
  channelId: string;
  chaincodeId: string;
  chaincodeVersion: string;
  fn: ChaincodeFunction | 'InitLedger';
  args: string[];
  invokerMsp: MspId;
  invokerRole: UserRole;
  invokerName: string;
  humanSummary: string;
  timestamp: string;
  rwSet: ReadWriteSet;
  endorsements: EndorsementSignature[];
  validationCode: ValidationCode;
  validationMessage: string;
}

export interface FabricBlock {
  blockNumber: number;
  channelId: string;
  timestamp: string;
  previousHash: string;
  dataHash: string;
  blockHash: string;
  ordererId: string;
  txCount: number;
  transactions: FabricTransaction[];
  tampered?: boolean;
}

export interface BlockVerificationResult {
  blockNumber: number;
  computedDataHash: string;
  computedBlockHash: string;
  expectedPreviousHash: string;
  previousHashMatches: boolean;
  dataHashMatches: boolean;
  blockHashMatches: boolean;
  structureMatches: boolean;
  /** False once any earlier block in the chain failed verification (cascade fail-closed). */
  priorChainValid: boolean;
  isValid: boolean;
}

export interface BlockHashEnvelope {
  blockNumber: number;
  channelId: string;
  previousHash: string;
  dataHash: string;
  timestamp: string;
  ordererId: string;
  txCount: number;
}

export interface SimulationOutcome {
  ok: boolean;
  message: string;
}

export interface TransactionDraft {
  fn: ChaincodeFunction;
  assetId: string;
  name: string;
  category: string;
  batchNumber: string;
  quantity: number;
  unit: string;
  location: string;
  temperatureC: number;
  minTempC: number;
  maxTempC: number;
  note: string;
}

export interface SimulationRun {
  id: string;
  draft: TransactionDraft;
  invokerMsp: MspId;
  invokerRole: UserRole;
  invokerName: string;
  policyId: EndorsementPolicyId;
  tx: FabricTransaction;
  stages: {
    propose: { ok: boolean; detail: string };
    endorse: { ok: boolean; detail: string };
    order: { ok: boolean; detail: string };
    commit: { ok: boolean; detail: string };
  };
  committedBlockNumber: number | null;
  committedAt: string | null;
}

export interface JavaProjectConfig {
  groupId: string;
  packageName: string;
  channelName: string;
  chaincodeName: string;
  javaVersion: '17' | '21';
}

export interface CodeFile {
  path: string;
  name: string;
  folder: string;
  language: 'java' | 'gradle' | 'xml' | 'yaml' | 'properties' | 'sql' | 'md';
  description: string;
  content: string;
}
