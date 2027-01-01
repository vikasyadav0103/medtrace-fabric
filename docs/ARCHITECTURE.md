# Architecture

FabricLedger is a single-page, client-side simulation of a Hyperledger Fabric cold-chain channel plus a generator for a Java chaincode/Spring Boot starter. There is no server process, no Fabric peer, no orderer, and no chaincode container: React state, `localStorage`, the browser's `crypto.subtle` (or a pure TypeScript fallback), and a ZIP builder are the entire runtime. This document describes what the code actually does today.

## 1. Runtime overview

```mermaid
flowchart LR
  subgraph Browser["Browser tab (React 19 + Vite)"]
    App["App.tsx<br/>activeTab, activeRole, policyId,<br/>peerOnline, assets, blocks, verification"]
    UI["Components<br/>Shipments, Roles & Access,<br/>Audit Trail, Approval Tester,<br/>Java Starter Kit, Action Modal"]
    Engine["lib/fabricEngine.ts<br/>orgs, personas, policies, rules,<br/>seed data, simulation, verification"]
    Crypto["lib/crypto.ts<br/>SHA-256, tx IDs, formatting"]
    Storage["lib/storage.ts<br/>parsePersistedLedger"]
    Templates["data/javaTemplates.ts +<br/>lib/identifiers.ts"]
    App --> UI
    UI --> App
    App --> Engine
    App --> Storage
    Engine --> Crypto
    UI --> Templates
  end
  LS[("localStorage<br/>fabricledger_rbac_v3")]
  App -- "parse on load" --> Storage
  Storage -- "JSON" --> LS
  App -- "write after hydration" --> LS
  Templates -- "JSZip download" --> ZIP["Starter .zip / single files"]
```

- `src/App.tsx` owns all shared state: `activeTab`, `activeRole`, `policyId`, `peerOnline`, `assets`, `blocks`, `verification`, `lastSimulation`, `selectedBlockNumber`, modal target/mode, `hydrated`, and the toast.
- `src/lib/fabricEngine.ts` holds the network constants, four organizations, four role personas, permission catalog, endorsement policies, seed ledger, SHA-256 hash helpers, `verifyLedgerIntegrity`, the single-source-of-truth action rules (`getAssetActionRejection`, `deriveTransition`), and `simulateFabricTransaction`.
- `src/lib/storage.ts` validates untrusted `localStorage` JSON into `PersistedLedgerState`; `src/lib/identifiers.ts` validates and normalizes generator identifiers.
- `src/data/javaTemplates.ts` builds the 11 starter files, including `SecurityConfig.java`.
- Components are presentational plus local UI state (selected lot, modal form, file selection, stage timers).

```mermaid
sequenceDiagram
  participant U as User
  participant UI as Component / Modal
  participant App as App.tsx
  participant E as simulateFabricTransaction
  participant C as crypto.ts
  U->>UI: Submit action / Run Transaction
  UI->>App: onSubmit(draft) or onRunSimulation(draft)
  App->>E: draft, role, assets, blocks, peerOnline, policyId
  E->>C: generateTxId, sha256Hex (dataHash, blockHash)
  E-->>App: simulation, nextAssets, nextBlocks
  App->>E: verifyLedgerIntegrity(nextBlocks)
  App->>App: setLastSimulation, setAssets, setBlocks, setVerification
  alt committed (policyMet)
    App-->>UI: { ok: true, message }
    UI->>UI: close modal / animate stages / show toast
  else rejected
    App-->>UI: { ok: false, message }
    UI->>UI: keep modal open with inline "Transaction rejected: …"
  end
  App-->>LS: persist {assets, blocks, activeRole, policyId} after hydration
```

## 2. Network constants and organizations

| Constant | Value |
| --- | --- |
| `CHANNEL_ID` | `supplychain-channel` |
| `CHAINCODE_ID` | `supplychain-java` |
| `CHAINCODE_VERSION` | `1.2.0` |
| `ORDERER_ID` | `orderer.fabric.example.com` |
| `ZERO_HASH` | 64 `0` characters |
| `STORAGE_KEY` (in `App.tsx`) | `fabricledger_rbac_v3` |

| MSP ID | Short name | Display name | Domain | Peer ID | Peer endpoint | CA name | Default location | Endorses? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `ManufacturerMSP` | Manufacturer | Nordic Pharma Manufacturing | manufacturer.example.com | peer0.manufacturer.example.com | grpcs://localhost:7051 | ca-manufacturer | Basel Plant A | Yes |
| `LogisticsMSP` | Logistics | Meridian Cold Freight | logistics.example.com | peer0.logistics.example.com | grpcs://localhost:9051 | ca-logistics | Rotterdam Hub 4 | Yes |
| `RetailerMSP` | Retailer | Civic Health Distribution | retailer.example.com | peer0.retailer.example.com | grpcs://localhost:11051 | ca-retailer | Zurich Central Depot | Yes |
| `AuditorMSP` | Regulator / Auditor | European Medical Compliance Office | auditor.example.com | peer0.auditor.example.com | grpcs://localhost:13051 | ca-auditor | Brussels Oversight Office | No |

`ENDORSING_ORGS` is `ORGANIZATIONS.filter(o => o.endorsesBlocks)`, so the three endorsers are always Manufacturer, Logistics, and Retailer, in that order. `peerOnline` in `App.tsx` has keys for all four MSP IDs, but only the three endorsing orgs are consulted during simulation and only those three are shown/toggled in the Approval Tester; `AuditorMSP` starts online and stays `true`.

## 3. Data model

All shared types live in `src/types/fabric.ts`.

### Ledger types

| Type | Fields (as used by hashing/verification) |
| --- | --- |
| `FabricBlock` | `blockNumber`, `channelId`, `timestamp`, `previousHash`, `dataHash`, `blockHash`, `ordererId`, `txCount`, `transactions: FabricTransaction[]`, optional `tampered` (UI marker, not hashed) |
| `BlockHashEnvelope` | The seven hashed header fields: `blockNumber`, `channelId`, `previousHash`, `dataHash`, `timestamp`, `ordererId`, `txCount` |
| `FabricTransaction` | `txId`, `channelId`, `chaincodeId`, `chaincodeVersion`, `fn`, `args: string[]`, `invokerMsp`, `invokerRole`, `invokerName`, `humanSummary`, `timestamp`, `rwSet`, `endorsements`, `validationCode`, `validationMessage` |
| `ReadWriteSet` | `reads: { key, version }[]`, `writes: { key, isDelete, valueSummary }[]` (summary strings, not full values) |
| `EndorsementSignature` | `mspId`, `peerId`, `approved`, `reason`, `signaturePreview` (mock preview string), `timestamp` |
| `BlockVerificationResult` | `blockNumber`, `computedDataHash`, `computedBlockHash`, `expectedPreviousHash`, `previousHashMatches`, `dataHashMatches`, `blockHashMatches`, `structureMatches`, `priorChainValid`, `isValid` |

`fn` is `ChaincodeFunction | 'InitLedger'`; six actions are `CreateAsset`, `DispatchToCarrier`, `LogCheckpoint`, `ConfirmDelivery`, `FlagExcursion`, `RecallAsset`. `ValidationCode` is `VALID | ACCESS_DENIED_ROLE | ACCESS_DENIED_OWNER | ENDORSEMENT_POLICY_FAILURE | ASSET_NOT_FOUND | ASSET_EXISTS | INVALID_STATE | INVALID_INPUT`.

### World-state types

`SupplyChainAsset`: `assetId`, `name`, `category`, `batchNumber`, `quantity`, `unit`, `ownerMsp`, `originMsp`, `intendedRecipientMsp`, `status`, `location`, `temperatureC`, `minTempC`, `maxTempC`, `version`, `createdAt`, `updatedAt`, `lastTxId`, and `history: AssetHistoryEntry[]`.

`AssetHistoryEntry`: `txId`, `blockNumber`, `timestamp`, `action` (`ChaincodeFunction | 'Genesis'`, though only asset actions are emitted in practice), `actorName`, `actorRole`, `actorMsp`, `fromOwner`, `toOwner`, `status`, `location`, `temperatureC` (nullable), `summary`, `note`.

`AssetStatus` has seven values: `Manufactured`, `Quality Verified`, `Awaiting Pickup`, `In Transit`, `Delivered`, `Excursion Flagged`, `Recalled`. In the engine, `STAGED_STATUSES = [Manufactured, Quality Verified, Awaiting Pickup]` and `IN_CUSTODY_STATUSES = [In Transit, Excursion Flagged]`.

`SimulationRun` stores the draft, invoker details, chosen policy, the resulting `FabricTransaction`, four stage results (`propose`, `endorse`, `order`, `commit`), `committedBlockNumber`, and `committedAt`. `TransactionDraft` is the flat action form (`fn`, `assetId`, `name`, `category`, `batchNumber`, `quantity`, `unit`, `location`, `temperatureC`, `minTempC`, `maxTempC`, `note`).

## 4. Roles and personas

Each `RolePersona` maps one `UserRole` to one MSP ID and certificate attribute (`src/lib/fabricEngine.ts`).

| Role | Persona | MSP ID | Certificate attribute | Allowed actions (`allowedActions`) | Tabs (`allowedTabs`) | Other permissions |
| --- | --- | --- | --- | --- | --- | --- |
| `manufacturer` | Elena Hartmann, Production QA Lead | ManufacturerMSP | `role=manufacturer` | CreateAsset, DispatchToCarrier, RecallAsset | shipments, access, flow, java-kit | view_own_lots, create_lot, dispatch_lot, recall_lot, simulate_flow, export_java |
| `logistics` | Marcus Lind, Cold-Chain Coordinator | LogisticsMSP | `role=logistics` | LogCheckpoint, FlagExcursion | shipments, access, flow | view_own_lots, log_checkpoint, flag_excursion, simulate_flow |
| `retailer` | Priya Nair, Receiving Supervisor | RetailerMSP | `role=retailer` | ConfirmDelivery, FlagExcursion | shipments, access | view_own_lots, confirm_delivery, flag_excursion |
| `auditor` | David Okafor, Compliance Auditor | AuditorMSP | `role=auditor` | none | shipments, access, audit, flow, java-kit | view_all_lots, view_audit_trail, verify_chain, tamper_test, simulate_flow, export_java |

- The "New Lot" header button renders only when `hasPermission(activeRole, 'create_lot')` is true (Manufacturer).
- `RoleAccessView` shows the 13-key `PERMISSION_CATALOG` matrix. Permissions like `export_java` and `simulate_flow` do not grant a tab on their own: tab access is checked against `allowedTabs` (so Retailer cannot open Approval Tester or Java Starter Kit even though other checks are permission- or tab-based).
- Locked nav items stay visible with a lock icon and a toast: `<OrgShortName> role cannot access <Tab Label>. Switch role to view.`
- A `useEffect` in `App.tsx` redirects to `shipments` whenever the active role cannot access the current tab.

## 5. Endorsement policies

| `EndorsementPolicyId` | UI label | Expression shown | `getRequiredEndorsements()` | Meaning |
| --- | --- | --- | --- | --- |
| `MAJORITY` | Majority | `MAJORITY('ChannelEndorsement')` | `Math.floor(ENDORSING_ORGS.length / 2) + 1` → 2 | At least 2 of the 3 endorsing peers approve |
| `ALL_ORGS` | All Orgs | `AND('ManufacturerMSP.peer', 'LogisticsMSP.peer', 'RetailerMSP.peer')` | `ENDORSING_ORGS.length` → 3 | Every endorsing peer approves |
| `ANY_ORG` | Any Org | `OR('ManufacturerMSP.peer', 'LogisticsMSP.peer', 'RetailerMSP.peer')` | 1 | Any single endorsing peer is enough ("dev testing only") |

## 6. Simulated transaction flow

`simulateFabricTransaction({ draft, role, assets, blocks, peerOnline, policyId })` returns `{ simulation, nextAssets, nextBlocks }`. It never mutates the inputs.

### Step 0 — Normalize

The draft is trimmed (strings) and numeric fields are coerced with `Number(...)` (so empty numeric inputs can become `0` or `NaN`). `existing` is looked up by exact `assetId` match after trimming. `nextBlockNumber` is `prevBlock.blockNumber + 1`, or `0` if there are no blocks. A transaction ID is generated as `generateTxId("<fn>:<assetId>:<role>")`, which hashes the seed plus `Date.now()` and `Math.random()`.

### Step 1 — Propose and precheck (role-first)

The precheck runs in this order (details and the full rejection table are in [SECURITY_MODEL.md](SECURITY_MODEL.md)):

1. **Role check.** `persona.allowedActions.includes(fn)`; otherwise `ACCESS_DENIED_ROLE`. This happens before any input or asset inspection.
2. **Input validation.** `INVALID_INPUT` on the first failure:
   - `CreateAsset`: `assetId` present; `name` present; finite `quantity > 0`; `location` present; finite `temperatureC`; finite `minTempC` and `maxTempC`; `minTempC < maxTempC` (strictly).
   - `RecallAsset`: no further checks (location and temperature are optional).
   - All other actions: `location` present and finite `temperatureC`.
3. **Existence / duplicate.**
   - `CreateAsset`: a lot whose `assetId` matches case-insensitively → `ASSET_EXISTS`. Otherwise the R/W set is a write to the new lot key with `owner=ManufacturerMSP status=Awaiting Pickup qty=… v1`.
   - Any update action: missing lot → `ASSET_NOT_FOUND`.
4. **Recall normalization** (only after the lot is found): `effectiveTemperatureC` is forced to `existing.temperatureC`; a blank location falls back to `existing.location`. If a non-empty location is supplied it is kept in the draft and used for the recall. Both UI forms mirror this: on recall, Location is optional (blank keeps the existing location) and the temperature input is disabled and labelled `Last Recorded Temp (°C)`, so the preserved reading is always submitted. Engine tests also call `simulateFabricTransaction` directly with omitted or invalid recall location/temperature to prove the engine-level normalization.
5. **Ownership / state machine.** `getAssetActionRejection(existing, role, fn)` returns the first rejection (`ACCESS_DENIED_ROLE`, `ACCESS_DENIED_OWNER`, or `INVALID_STATE`), or `null`. When it passes, `autoExcursion` is computed (only for `LogCheckpoint`: `temperatureC < minTempC || temperatureC > maxTempC`), and `deriveTransition(fn, existing, autoExcursion)` produces `{ nextOwner, nextStatus }`. The R/W set is a read of `{ key, version: existing.version }` plus a write summary `owner=… status=… temp=…°C v<version+1>`.

### Step 2 — Simulated endorsement

For each org in `ENDORSING_ORGS` (Manufacturer, Logistics, Retailer, in that order) one `EndorsementSignature` is recorded:

- Peer offline (`!peerOnline[org.mspId]`) → `approved: false`, reason `Peer offline`, preview `—`.
- Peer online but precheck failed → `approved: false`, reason equal to the precheck message, preview `—`.
- Peer online and precheck passed → `approved: true`, reason ``Verified role=<role> & RWSet``, preview ``MEQCI<first 6 hex of digest>...<last 4 hex>`` where the digest is `SHA-256(txId + ":" + org.mspId + ":" + JSON.stringify(rwSet))`.

`approvedCount` is the number of approved signatures. `requiredCount = getRequiredEndorsements(policyId)`. `policyMet = precheckCode === 'VALID' && approvedCount >= requiredCount`.

### Step 3 — Final validation code and message

- If precheck passed but `!policyMet`: final code becomes `ENDORSEMENT_POLICY_FAILURE`; message `Only <approved>/3 endorsing peers approved; policy <POLICY> requires <required>.`
- If `policyMet`: message is either the auto-excursion commit message (`Committed — temperature X°C breached the safe range and triggered Excursion Flagged.`) or `Committed with <approved>/3 peer endorsements under <POLICY>.`
- Otherwise the precheck code and message stand. Because endorsement failure is only evaluated after a valid precheck, the precedence is role → input → existence/duplicate → ownership/state → endorsement policy.

### Step 4 — Order and commit (only when `policyMet`)

Only a `policyMet` run commits. It:

1. Sets `committedBlockNumber = nextBlockNumber`.
2. Computes `dataHash = computeDataHash([tx])`.
3. Computes `blockHash = computeBlockHash({ blockNumber: nextBlockNumber, channelId: CHANNEL_ID, previousHash: prevBlock ? prevBlock.blockHash : ZERO_HASH, dataHash, timestamp: now, ordererId: ORDERER_ID, txCount: 1 })`.
4. Appends one block containing exactly `[tx]` with `txCount: 1`. **Every runtime-committed transaction currently seals one transaction in its own new block.** Multi-transaction blocks exist only in the seed ledger.
5. Updates world state:
   - `CreateAsset`: prepends a new asset with `ownerMsp = originMsp = ManufacturerMSP`, `intendedRecipientMsp = RetailerMSP`, `status = Awaiting Pickup`, `version = 1`, `createdAt = updatedAt = now`, `lastTxId = txId`, and one history entry (`fromOwner: null`, `toOwner: ManufacturerMSP`). Fallbacks for blank fields: category → `Cold-Chain Biologics`, batch number → `BN-<blockNumber>00`, unit → `units`, note → `Staged for carrier pickup.`
   - Update: replaces the matching asset with `ownerMsp: nextOwner`, `status: nextStatus`, `location: draft.location`, `temperatureC: effectiveTemperatureC`, `version: existing.version + 1`, `updatedAt: now`, `lastTxId: txId`, and `history: [...existing.history, newEntry]`. `createdAt`, `name`, `category`, `batchNumber`, `quantity`, `unit`, `minTempC`, `maxTempC`, `originMsp`, and `intendedRecipientMsp` are unchanged. The new entry records `fromOwner: existing.ownerMsp`, `toOwner: nextOwner`, the new status/location/temperature, the human summary, and `note` (fallback `<fn> recorded.`).

A rejected run still produces a `SimulationRun` with its transaction, signatures, and stage details, but `nextAssets`/`nextBlocks` are the original references and `committedBlockNumber` is `null`. `App.tsx` still stores that run in `lastSimulation` (so the Approval Tester can show the rejection and organization sign-offs) and recomputes verification, but world state and the ledger do not change.

### Stage details recorded in `SimulationRun`

| Stage | `ok` | `detail` |
| --- | --- | --- |
| `propose` | always `true` | `<Name> (<certAttribute>) signed <fn>` |
| `endorse` | `policyMet` | precheck message if precheck failed, else `<approved>/3 peers endorsed (needs <required>)` |
| `order` | `policyMet` | `Orderer sequenced event into Block #<n>` or `Blocked before ordering — RBAC or endorsement failed` |
| `commit` | `policyMet` | `World state updated and audit event recorded` or `No state changed — rejected transaction left off ledger` |

The transaction's `args` array is a display-oriented triple: `[assetId, location, "<effectiveTemperatureC>°C"]`. It is not a serialization of the real Java chaincode parameters.

### Transaction flow vs. UI stages

The Approval Tester labels the four stages "1. Signed Request", "2. Role & Peer Check", "3. Ordering", and "4. Ledger Commit". After `onRunSimulation` resolves, it reveals stages 2, 3, and 4 with 140 ms, 290 ms, and 440 ms `setTimeout`s. Timers are cleared on unmount, on function change, and on role change.

## 7. Hashing and cascade verification

`src/lib/crypto.ts` provides `sha256Hex(input)`: it uses `crypto.subtle.digest('SHA-256', …)` when available, and falls back to the pure TypeScript FIPS 180-4 implementation `sha256HexFallback` when Web Crypto is missing or throws. Hashes are lowercase 64-character hex.

```
dataHash  = SHA-256( JSON.stringify(transactions) )
blockHash = SHA-256( [blockNumber, channelId, previousHash, dataHash,
                      timestamp, ordererId, txCount].join('|') )
```

`previousHash` of block 0 is `ZERO_HASH`; each later block uses the previous block's stored `blockHash` when sealed.

`verifyLedgerIntegrity(blocks)` walks the array once and keeps two running values: `expectedPreviousHash` (starts at `ZERO_HASH`) and `priorChainValid` (starts `true`). For block `i`:

1. Recompute `computedDataHash` from `block.transactions`.
2. Recompute `computedBlockHash` from the block's own header fields (`block.blockNumber`, `block.channelId`, `block.previousHash`, the recomputed data hash, `block.timestamp`, `block.ordererId`, `block.txCount`).
3. Compare:
   - `previousHashMatches = block.previousHash === expectedPreviousHash` (the **recomputed** hash of the parent, not the parent's stored hash),
   - `dataHashMatches = computedDataHash === block.dataHash`,
   - `blockHashMatches = computedBlockHash === block.blockHash`,
   - `structureMatches = block.blockNumber === i && block.channelId === CHANNEL_ID && block.txCount === block.transactions.length && block.transactions.every(tx => tx.channelId === CHANNEL_ID)`.
4. `isValid = priorChainValid && previousHashMatches && dataHashMatches && blockHashMatches && structureMatches`.
5. Record `priorChainValid` (the incoming value, i.e. whether all earlier blocks passed) in the result, then set `priorChainValid = isValid` and `expectedPreviousHash = computedBlockHash`.

This is a fail-closed cascade: once any block fails, `priorChainValid` is `false` for every later block, so those descendants are reported invalid even if their own hashes and links happen to match. In addition, because the expected parent hash is recomputed from the parent's contents, editing a parent breaks the `previousHashMatches` check of its child; any further edit in the chain keeps `priorChainValid` false.

### Tamper demonstration

`handleTamperBlock(blockNumber)` in `App.tsx` leaves stored hashes untouched, sets `tampered: true` on the block, and replaces the last element of the first transaction's `args` with `'ALTERED_VALUE'`. Verification then catches the mismatch. For example, tampering with seed block 1 (which has descendants 2 and 3) produces: block 0 valid; block 1 invalid (`dataHashMatches` and `blockHashMatches` false); block 2 invalid (its `previousHash` no longer matches the recomputed hash of block 1, and `priorChainValid` is false); block 3 likewise. The Audit Trail banner counts every record with `isValid === false` as "Altered". The `tampered` flag itself is not part of the hash and is only used to hide the "Test Tamper Detection" button after use.

### What verification does not check

- Endorsement counts, policy satisfaction, role authorization, or `validationCode` semantics of stored transactions.
- Whether `assets` (world state and asset histories) correspond to block contents.
- Timestamp ordering or monotonicity (the seed data itself is not strictly chronological across blocks; see below).
- The `tampered` marker or any external anchor.

## 8. Seed ledger (blocks 0–3)

`getInitialAssets()` returns four lots; `buildGenesisAndSeedBlocks()` asynchronously builds four blocks whose hashes are computed with the same `computeDataHash`/`computeBlockHash` functions.

| Block | Block timestamp | txCount | Transactions in order (timestamp) |
| --- | --- | --- | --- |
| 0 | 2026-12-19T08:00:00.000Z | 1 | `InitLedger` by Network Admin (ManufacturerMSP, `role=manufacturer`, chaincode `cscc` 2.5.10): channel created with the four MSPs; R/W write `CHANNEL_CONFIG`; 3 channel-policy endorsements (Manufacturer, Logistics, Retailer). Genesis `txId` is 64 zeros. |
| 1 | 2026-12-21T08:15:04.000Z | 2 | `CreateAsset` LOT-2026-0109 (2026-12-19T09:05:00Z); `CreateAsset` LOT-2026-0104 (2026-12-21T08:15:00Z) |
| 2 | 2026-12-22T14:40:05.000Z | 3 | `DispatchToCarrier` LOT-2026-0109 → LogisticsMSP, Rotterdam Hub 4 (2026-12-20T16:12:00Z); `CreateAsset` LOT-2026-0118 (2026-12-22T07:30:00Z); `DispatchToCarrier` LOT-2026-0104 → LogisticsMSP, Basel Loading Dock 3 (2026-12-22T14:40:00Z) |
| 3 | 2026-12-23T19:15:04.000Z | 4 | `FlagExcursion` LOT-2026-0104 (9.4°C, Frankfurt Air Cargo Bay 2, 2026-12-23T06:10:00Z); `ConfirmDelivery` LOT-2026-0109 (Zurich Central Depot, 2026-12-23T11:20:00Z); `CreateAsset` LOT-2026-0115 (2026-12-23T17:05:00Z); `DispatchToCarrier` LOT-2026-0118 → LogisticsMSP, Gotthard Freight Corridor (2026-12-23T19:15:00Z) |

Block 0 is the only `InitLedger`/`cscc` transaction. All asset transactions use `chaincodeId: supplychain-java`, `chaincodeVersion: 1.2.0`. Seed blocks 1–3 use two approved endorsements each (various pairs of the three endorsing orgs). Blocks 1–3's header timestamps are four seconds after the last transaction in the block. Seed transaction IDs are fixed 64-hex strings embedded in the source.

### Seed assets and how their histories line up

| Lot | Name (qty, unit) | Owner / Origin | Current status | Location, temp (safe range) | Version | History (block → action) |
| --- | --- | --- | --- | --- | --- | --- |
| LOT-2026-0104 | Insulin Vial Crate A4 (2,400 vials) | LogisticsMSP / ManufacturerMSP | Excursion Flagged | Frankfurt Air Cargo Bay 2, 9.4°C (2.0–8.0°C) | 3 | #1 CreateAsset (Quality Verified, 3.8°C, Basel Plant A) → #2 DispatchToCarrier (LogisticsMSP, In Transit, Basel Loading Dock 3) → #3 FlagExcursion (9.4°C, Excursion Flagged) |
| LOT-2026-0115 | Lyophilized Reagent Kit (1,150 kits) | ManufacturerMSP / ManufacturerMSP | Awaiting Pickup | Basel Cold Vault 3, 2.6°C (2.0–6.0°C) | 1 | #3 CreateAsset (Awaiting Pickup, 2.6°C, Basel Cold Vault 3) |
| LOT-2026-0118 | Vaccine Transport Pack B7 (820 packs) | LogisticsMSP / ManufacturerMSP | In Transit | Gotthard Freight Corridor, 3.4°C (2.0–8.0°C) | 2 | #2 CreateAsset (Quality Verified, 3.2°C, Basel Plant A) → #3 DispatchToCarrier (LogisticsMSP, In Transit, Gotthard Freight Corridor) |
| LOT-2026-0109 | Surgical Sensor Modules (480 units) | RetailerMSP / ManufacturerMSP | Delivered | Zurich Central Depot, 19.4°C (15.0–25.0°C) | 3 | #1 CreateAsset (Manufactured, 20.1°C, Basel Plant A) → #2 DispatchToCarrier (LogisticsMSP, In Transit, Rotterdam Hub 4) → #3 ConfirmDelivery (RetailerMSP, Delivered, Zurich Central Depot) |

Consistency properties of the seed:

- Every `AssetHistoryEntry.blockNumber` corresponds to a block containing a transaction with the same `txId`; each `txId` appears once.
- `asset.lastTxId` equals the last history entry's `txId`, and `asset.version` equals the number of history entries (3, 1, 2, 3).
- The asset's current `ownerMsp`, `status`, `location`, and `temperatureC` equal its latest history entry's `toOwner`, `status`, `location`, `temperatureC`. `createdAt` equals the first entry's timestamp and `updatedAt` equals the last entry's timestamp.
- Seed creation entries use `Manufactured` or `Quality Verified` for supplier-direct lots and `Awaiting Pickup` for the staged kit; all three are staged statuses accepted by `DispatchToCarrier`. New lots created through the simulator always start as `Awaiting Pickup`.
- Known seed-data caveat: block timestamps are not strictly chronological relative to transaction timestamps (block 1 contains a 2026-12-21 transaction, while block 2 contains a 2026-12-20 transaction). Verification does not check timestamp ordering, so the seed ledger verifies as valid.

## 9. Asset visibility rules

`getVisibleAssetsForRole(assets, role)`:

| Role | Visible lots |
| --- | --- |
| `auditor` | All lots |
| `manufacturer` | Lots where `originMsp === ManufacturerMSP` or `ownerMsp === ManufacturerMSP` |
| `logistics` | Lots where `ownerMsp === LogisticsMSP` or `status === Awaiting Pickup`, or where any history entry has `actorMsp === LogisticsMSP` or `toOwner === LogisticsMSP` |
| `retailer` | Lots where `ownerMsp === RetailerMSP`, or where `intendedRecipientMsp === RetailerMSP` and the status is one of `In Transit`, `Excursion Flagged`, `Delivered`, `Recalled` |

With the seed data, Manufacturer and Auditor see 4 lots, Logistics sees 4 (it appears in the histories of the delivered and flagged lots), and Retailer sees 3 (LOT-2026-0115 is still `Awaiting Pickup`). `WorldStateView` shows the hidden count as "N lots hidden from your role". The visibility list filters the shipments UI only; the underlying assets stay in `App` state and `localStorage`.

The Approval Tester's "Shipment Lot" dropdown uses the same `getVisibleAssetsForRole` for the active role. The `flow` tab is only accessible to Manufacturer, Logistics, and Auditor (`allowedTabs`), so Retailer never uses the Approval Tester even though Retailer has write actions on the Shipments tab.

## 10. Persistence and hydration

`App.tsx` persists `{ assets, blocks, activeRole, policyId }` to `localStorage['fabricledger_rbac_v3']` via a `useEffect` that runs only after `hydrated` is true and `blocks.length > 0`. Storage exceptions (for example quota) are caught and ignored. Peer toggles, `lastSimulation`, and `selectedBlockNumber` are not stored.

On mount, `init()`:

1. Calls `parsePersistedLedger(localStorage.getItem(STORAGE_KEY))`.
2. If it returns a state, runs `verifyLedgerIntegrity(parsed.blocks)` and hydrates `assets`, `blocks`, `verification`, `activeRole`, `policyId`, and `selectedBlockNumber` (last block). Hydration uses a `cancelled` flag to avoid setting state after unmount.
3. If parsing returns `null` or anything throws, builds fresh seed assets/blocks with `getInitialAssets()`/`buildGenesisAndSeedBlocks()`, verifies them, and hydrates; `activeRole` and `policyId` keep their initial values (`manufacturer`, `MAJORITY`) on this path.
4. Until hydration completes, the main area shows pulsing skeleton placeholders.

`parsePersistedLedger` (see `src/lib/storage.ts`) fails closed:

- Rejects non-JSON, non-object roots, empty/non-array `assets` or `blocks`.
- Each asset must satisfy `isSupplyChainAsset`: string IDs/names/units, finite numbers (including `quantity`, `temperatureC`, `minTempC`, `maxTempC`, `version`), valid MSP IDs for owner/origin/recipient, a known status, string timestamps, and a non-empty `history` where every entry has valid types, a known `actorRole`, valid MSP IDs, a known status, and `temperatureC` either `null` or a finite number. Asset IDs must be unique.
- Each block must satisfy `isFabricBlock`: finite `blockNumber` and `txCount`, string header/hash fields, an array of transactions, optional boolean `tampered`; each transaction must have string fields, string `args`, a valid `invokerMsp` and `invokerRole`, array `rwSet` with typed reads/writes, and typed endorsements. `validationCode` and `fn` are only type-checked as strings at parse time.
- `activeRole` may be omitted (defaults to `manufacturer`) and `policyId` may be omitted (defaults to `MAJORITY`), but if present they must exactly match a known role ID or policy ID; anything else returns `null` (no silent coercion).
- A structurally valid but hash-tampered ledger is intentionally accepted so verification can flag it. Parsing is not trust: the block chain is re-verified immediately after.

**Reset.** `handleResetNetwork` (bound to "Reset Demo Data" in the sidebar and "Reset Demo Ledger" in the Audit Trail banner) rebuilds seed assets and blocks, recomputes verification, clears `lastSimulation`, sets all four `peerOnline` flags to `true`, selects the last seed block, removes the storage key, and shows the toast "Sample cold-chain data restored". `activeRole` and `policyId` are not reset by this handler. The persistence effect then writes the fresh state back.

## 11. Chaincode/module boundaries

- `getAssetActionRejection` is the single source of truth for role → custody → state rejection; `canRunAssetAction` wraps it for UI button rendering, and `simulateFabricTransaction` calls it for the ledger precheck. The Java chaincode mirrors these rules in `SupplyChainContract.java` but is generated text, not executed by this app. Small wording differences exist between the simulator and the generated Java contract (for example, the simulator accepts a blank category by defaulting to `Cold-Chain Biologics`, while the Java contract defaults to `General`; error codes differ slightly, as documented in [JAVA_STARTER.md](JAVA_STARTER.md)).
- `App.tsx` exposes `handleRunSimulation` to both `AssetActionModal` and Approval Tester. Both paths go through `simulateFabricTransaction`, so a modal action and an Approval Tester run commit identically. Only the modal performs `handleRunSimulation` with `draft` from its own form and returns `{ ok, message }`; Approval Tester ignores the return value and relies on `lastSimulation`.
- The Java starter preview and ZIP both come from `buildJavaStarterFiles(normalizedConfig)`; `JavaStarterView` shows field validation errors and disables export when the raw config is invalid, while the generator independently normalizes every value so emitted files are always safe even if called directly.

## 12. UI lifecycle details worth knowing

- Toast auto-dismiss uses a 3.2 s timer cleared on change/unmount.
- `AssetActionModal` resets its form when opened (prefilling random defaults for create and action-appropriate defaults for updates), closes on Escape, and closes itself whenever `activeRole` changes so a pending action cannot be submitted under a different persona. On rejection it stays open and displays `Transaction rejected: <message>` in a `role="alert"` box.
- When switching roles inside `TransactionFlowView`, timers are cleared, the form resets to the new role's first allowed action (or `ConfirmDelivery`, which is always denied, for Auditor), and any stale selected lot is re-clamped. Auditor's action buttons all show as locked.
- `WorldStateView` keeps the selected lot valid as visibility changes; closing the detail panel (`selectedId = null`) is preserved until the user selects another row.
- `JavaStarterView` normalizes inputs on blur, shows inline issues while raw input is invalid, clears its copy-confirmation timer on unmount, and revokes object URLs after download.

## 13. Java starter generator (summary)

`buildJavaStarterFiles(config)` emits 15 files under `chaincode/`, `api/`, and a bundle `README.md`; the UI packages them under `<chaincodeName>-starter/`. The generated Spring Boot API includes PostgreSQL-backed JWT caller authentication (`JwtService.java`, `AuthService.java`, `AuthController.java`, `SecurityConfig.java`, `db/migration/V1__auth_schema.sql`), edge `@PreAuthorize` role checks (`AssetController.java`), and an optional startup CRL check (`FabricGatewayConfig.java`); chaincode RBAC remains authoritative. Package, group, channel, and chaincode values are normalized inside the generator as well as in the UI. See [JAVA_STARTER.md](JAVA_STARTER.md) for the file list, chaincode rules, REST endpoints, deployment steps, and limitations.
