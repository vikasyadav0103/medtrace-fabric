import {
  EndorsementPolicyId,
  FabricBlock,
  FabricTransaction,
  MspId,
  SupplyChainAsset,
  UserRole,
} from '../types/fabric';
import { ORGANIZATIONS, ROLE_PERSONAS } from './fabricEngine';

export interface PersistedLedgerState {
  assets: SupplyChainAsset[];
  blocks: FabricBlock[];
  activeRole: UserRole;
  policyId: EndorsementPolicyId;
}

const MSP_IDS = new Set<string>(ORGANIZATIONS.map((org) => org.mspId));
const ROLE_IDS = new Set<string>(ROLE_PERSONAS.map((persona) => persona.id));
const POLICY_IDS = new Set<string>(['MAJORITY', 'ALL_ORGS', 'ANY_ORG']);
const ASSET_STATUSES = new Set<string>([
  'Manufactured',
  'Quality Verified',
  'Awaiting Pickup',
  'In Transit',
  'Delivered',
  'Excursion Flagged',
  'Recalled',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isMspId(value: unknown): value is MspId {
  return isString(value) && MSP_IDS.has(value);
}

function isRole(value: unknown): value is UserRole {
  return isString(value) && ROLE_IDS.has(value);
}

function isPolicy(value: unknown): value is EndorsementPolicyId {
  return isString(value) && POLICY_IDS.has(value);
}

function isHistoryEntry(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isString(value.txId) &&
    isFiniteNumber(value.blockNumber) &&
    isString(value.timestamp) &&
    isString(value.action) &&
    isString(value.actorName) &&
    isRole(value.actorRole) &&
    isMspId(value.actorMsp) &&
    (value.fromOwner === null || isMspId(value.fromOwner)) &&
    isMspId(value.toOwner) &&
    isString(value.status) &&
    ASSET_STATUSES.has(value.status) &&
    isString(value.location) &&
    (value.temperatureC === null || isFiniteNumber(value.temperatureC)) &&
    isString(value.summary) &&
    isString(value.note)
  );
}

export function isSupplyChainAsset(value: unknown): value is SupplyChainAsset {
  if (!isRecord(value)) return false;
  return (
    isString(value.assetId) &&
    isString(value.name) &&
    isString(value.category) &&
    isString(value.batchNumber) &&
    isFiniteNumber(value.quantity) &&
    isString(value.unit) &&
    isMspId(value.ownerMsp) &&
    isMspId(value.originMsp) &&
    isMspId(value.intendedRecipientMsp) &&
    isString(value.status) &&
    ASSET_STATUSES.has(value.status) &&
    isString(value.location) &&
    isFiniteNumber(value.temperatureC) &&
    isFiniteNumber(value.minTempC) &&
    isFiniteNumber(value.maxTempC) &&
    isFiniteNumber(value.version) &&
    isString(value.createdAt) &&
    isString(value.updatedAt) &&
    isString(value.lastTxId) &&
    Array.isArray(value.history) &&
    value.history.length > 0 &&
    value.history.every(isHistoryEntry)
  );
}

function isReadWriteSet(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (!Array.isArray(value.reads) || !Array.isArray(value.writes)) return false;
  const readsOk = value.reads.every(
    (read) => isRecord(read) && isString(read.key) && isFiniteNumber(read.version)
  );
  const writesOk = value.writes.every(
    (write) =>
      isRecord(write) &&
      isString(write.key) &&
      typeof write.isDelete === 'boolean' &&
      isString(write.valueSummary)
  );
  return readsOk && writesOk;
}

function isEndorsement(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    isMspId(value.mspId) &&
    isString(value.peerId) &&
    typeof value.approved === 'boolean' &&
    isString(value.reason) &&
    isString(value.signaturePreview) &&
    isString(value.timestamp)
  );
}

function isTransaction(value: unknown): value is FabricTransaction {
  if (!isRecord(value)) return false;
  return (
    isString(value.txId) &&
    isString(value.channelId) &&
    isString(value.chaincodeId) &&
    isString(value.chaincodeVersion) &&
    isString(value.fn) &&
    Array.isArray(value.args) &&
    value.args.every(isString) &&
    isMspId(value.invokerMsp) &&
    isRole(value.invokerRole) &&
    isString(value.invokerName) &&
    isString(value.humanSummary) &&
    isString(value.timestamp) &&
    isReadWriteSet(value.rwSet) &&
    Array.isArray(value.endorsements) &&
    value.endorsements.every(isEndorsement) &&
    isString(value.validationCode) &&
    isString(value.validationMessage)
  );
}

export function isFabricBlock(value: unknown): value is FabricBlock {
  if (!isRecord(value)) return false;
  return (
    isFiniteNumber(value.blockNumber) &&
    isString(value.channelId) &&
    isString(value.timestamp) &&
    isString(value.previousHash) &&
    isString(value.dataHash) &&
    isString(value.blockHash) &&
    isString(value.ordererId) &&
    isFiniteNumber(value.txCount) &&
    Array.isArray(value.transactions) &&
    value.transactions.every(isTransaction) &&
    (value.tampered === undefined || typeof value.tampered === 'boolean')
  );
}

/**
 * Parses persisted demo state defensively. Corrupted shapes, unknown roles or unknown
 * policies are rejected (fail closed) so the caller can regenerate a clean seed ledger.
 */
export function parsePersistedLedger(raw: string | null): PersistedLedgerState | null {
  if (!raw) return null;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;

    const { assets, blocks, activeRole, policyId } = parsed;
    if (!Array.isArray(assets) || assets.length === 0 || !assets.every(isSupplyChainAsset)) {
      return null;
    }
    if (!Array.isArray(blocks) || blocks.length === 0 || !blocks.every(isFabricBlock)) {
      return null;
    }
    if (new Set(assets.map((asset) => asset.assetId)).size !== assets.length) {
      return null;
    }

    const role =
      activeRole === undefined ? 'manufacturer' : isRole(activeRole) ? activeRole : null;
    const policy =
      policyId === undefined ? 'MAJORITY' : isPolicy(policyId) ? policyId : null;
    if (!role || !policy) return null;

    return { assets, blocks, activeRole: role, policyId: policy };
  } catch {
    return null;
  }
}
