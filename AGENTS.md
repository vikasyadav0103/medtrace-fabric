# AGENTS.md — Contributor and AI-Agent Guide

FabricLedger is a client-side Hyperledger Fabric cold-chain simulator (React 19 + Vite + TypeScript + Tailwind CSS) with a generator for a Java 17/21 chaincode and Spring Boot starter kit. The simulator runs in one browser tab with no server, database, Fabric network, or external API; the generated starter (and the optional `fabric/network` Docker deployment) adds a real Spring Boot API with its own PostgreSQL/JWT auth and Fabric Gateway connection. This file is the operating manual for contributors and coding agents: where behavior lives, which invariants must not drift, and how to verify a change.

Use the [README](README.md) for the product overview and the [documentation map](#8-documentation-map) at the bottom for deeper references.

## 1. Ground rules

- **Describe reality.** The code and tests are the source of truth. Do not document planned features, invented endpoints, or unrun checks as if they exist. Do not report tests as passing unless you actually ran them.
- **Never invent scripts or automation.** `package.json` is the full list of commands; there is no ESLint, Prettier, end-to-end test suite, CI workflow, or code generator for this repository.
- **Keep it client-side.** Do not add a backend, API key, or external service. `@google/genai`, `dotenv`, `express`, and `@types/express` are unused dependencies, and the empty `majorCapabilities`/`requestFramePermissions` arrays in `metadata.json` are leftover fields from the original AI Studio scaffold; nothing under `src/` imports or reads them. The browser app reads no runtime environment variables, and `vite.config.ts` reads only `DISABLE_HMR` to control dev-server HMR/file watching. `.env.example` is documentation only: it says no API keys are needed and its commented `VITE_PORT` sample is not read by `vite.config.ts` (the dev port comes from `--port=3000`).
- **Do not casually rename the package.** `package.json` still has `"name": "react-example"` even though the product is FabricLedger. Lockfiles and documentation refer to that reality; renaming is a separate, deliberate change.
- **Do not remove the Vite asset-copy plugin.** The `copy-unbundled-src-assets` plugin in `vite.config.ts` is intentional per its comment. `metadata.json` carries product name/description metadata plus empty legacy fields; nothing in `src/` reads it at runtime.
- **Do not hand-edit generated output.** `dist/` is `npm run build` output; `node_modules/` is installed. Do not leave scratch files in the repository root; only app sources, docs, tests, and project config belong there.
- **No fabricated credentials.** Example identities, passwords (`elena-pw`, etc.), PEM paths, hosts, and CAs are demo values for generated starter instructions, not live secrets.

## 2. Commands

Run commands from the repository root unless noted. The project was exercised with Node `v22.23.2` and npm `10.9.8`; `package.json` declares no `engines` field.

| Command | Actual script | Notes |
| --- | --- | --- |
| `npm install` | — | Install dependencies. |
| `npm run dev` | `vite --port=3000 --host=0.0.0.0` | Dev server at <http://localhost:3000>. |
| `npm run lint` | `tsc --noEmit` | Type-check only; no ESLint/Prettier. Covers app, tests, and config because `tsconfig.json` only excludes `dist`. |
| `npm test` | `tsx --test tests/*.test.ts` | Node test runner (`node:test`) through `tsx`; discovers every `tests/*.test.ts` file. |
| `npm run build` | `vite build` | Production bundle in `dist/`. |
| `npm run preview` | `vite preview` | Serves the built bundle locally. |
| `npm run clean` | `rm -rf dist server.js` | POSIX command; may not work in Windows `cmd`/PowerShell. |

A typical validation pass is `npm run lint`, then `npm test`, then `npm run build`. See [docs/TESTING.md](docs/TESTING.md) for what each test file covers. There are no browser/e2e tests and no CI workflow to wait for.

## 3. Repository map and ownership

There is no `CODEOWNERS`; this table maps each concern to the file(s) that own it. Change the owning file, not a duplicate copy elsewhere.

| Concern | Owning file(s) | Notes |
| --- | --- | --- |
| Shared types | `src/types/fabric.ts` | `UserRole`, `MspId`, `AssetStatus`, `ValidationCode`, `FabricTransaction`, `FabricBlock`, `BlockVerificationResult`, `SimulationRun`, `TransactionDraft`, `JavaProjectConfig`, etc. |
| Network constants, orgs, personas, policies | `src/lib/fabricEngine.ts` (top) | Single place for MSP IDs, CA/peer metadata, `ROLE_PERSONAS`, `PERMISSION_CATALOG`, `ENDORSEMENT_POLICIES`, `ENDORSING_ORGS`. |
| Seed world state and seed ledger | `src/lib/fabricEngine.ts` (`getInitialAssets`, `buildGenesisAndSeedBlocks`) | Four seed lots and four fixed blocks with computed hashes. |
| Action eligibility and state machine | `src/lib/fabricEngine.ts` (`getAssetActionRejection`, `deriveTransition`, `canRunAssetAction`) | `getAssetActionRejection` is shared by UI buttons and the engine; `deriveTransition` is the only transition mapping. |
| Validation, simulation, hashing, verification | `src/lib/fabricEngine.ts` (`validateDraftInput`, `simulateFabricTransaction`, `verifyLedgerIntegrity`, `computeDataHash`, `computeBlockHash`) | Pure/async functions; they never mutate input assets or blocks. |
| SHA-256, tx IDs, formatting | `src/lib/crypto.ts` | Web Crypto SHA-256 with a pure TypeScript fallback; `generateTxId`, `shortHash`, `formatTimestamp`. Tested directly. |
| Persisted-state parsing | `src/lib/storage.ts` | `parsePersistedLedger` performs structural fail-closed validation only; it does not verify hashes. |
| Generator identifier rules | `src/lib/identifiers.ts` | `isValid*` and `normalize*` for Java package, channel, chaincode. |
| Java starter templates | `src/data/javaTemplates.ts` | `buildJavaStarterFiles(config)` returns all 15 files, including the generated `SecurityConfig.java`, `JwtService.java`, `AuthService.java`, `AuthController.java`, Flyway `V1__auth_schema.sql`, and `README.md`. |
| Live Fabric network, identity lifecycle, smoke test | `fabric/network/compose.yaml`, `fabric/network/up.sh`, `fabric/network/down.sh`, `fabric/network/scripts/*.sh` | Docker/WSL four-org Fabric 2.5 topology, bootstrap/channel/chaincode scripts, `identity.sh` CA lifecycle, authenticated `smoke-test.sh`; not part of `npm test`. |
| Exported starter consumed by Docker | `fabric/starter/chaincode`, `fabric/starter/api` | Re-export generated Java/YAML/README from `src/data/javaTemplates.ts`; preserve custom `Dockerfile`s. Do not hand-edit generated starter sources or commit build artifacts. |
| App orchestration and persistence | `src/App.tsx` | Shared state, hydration, `localStorage`, role switching, tab redirect, simulation handler, tamper injection, reset, toast, verification state. |
| Shipments UI and action availability | `src/components/WorldStateView.tsx` | Visibility filtering, KPIs, role callout, detail timeline, role-gated action buttons via `canRunAssetAction`. |
| Action modal | `src/components/AssetActionModal.tsx` | Per-action forms, inline `Transaction rejected:` alert, stays open on rejection, closes on role change/Escape. |
| Approval Tester | `src/components/TransactionFlowView.tsx` | Peer toggles, policy buttons, action form, staged pipeline reveal, stage timers. |
| Audit Trail | `src/components/LedgerExplorerView.tsx` | Integrity banner, record list, business events, cryptographic proof toggle, "Test Tamper Detection", "Verify Integrity", "Reset Demo Ledger". |
| Roles & Access | `src/components/RoleAccessView.tsx` | Persona cards ("Sign in as …") and 13-row permissions matrix. |
| Java Starter Kit UI | `src/components/JavaStarterView.tsx` | Config editing, inline validation, file tree/viewer, Copy/Save File, ZIP download. |
| Tests | `tests/crypto.test.ts`, `tests/fabricEngine.test.ts`, `tests/storage.test.ts`, `tests/javaTemplates.test.ts` | Node test suites; see [docs/TESTING.md](docs/TESTING.md). |
| Documentation | `README.md`, `AGENTS.md`, `docs/*.md` | Must stay aligned with code/tests; relative links only. |

### Disjoint-file practice for parallel work

When several people or agents work at once, split work by non-overlapping files and keep each change narrow.

- Do not reformat or rewrite files outside your task. In particular, `src/lib/fabricEngine.ts`, `src/App.tsx`, `src/types/fabric.ts`, `src/data/javaTemplates.ts`, `package.json`, and `tests/fabricEngine.test.ts` are shared hot spots.
- If a task changes a shared contract (type, validation code, rule, hash input, template path), update the owning file first, then its consumers and tests as one coordinated change rather than patching components independently.
- Documentation tasks should touch only `README.md`, `AGENTS.md`, and `docs/`; test-only tasks should touch `tests/`; never rewrite source to make a doc or test expectation true without an explicit requirement.
- Check `git status` and `git diff` before editing; this is a git checkout (`master`), with generated Fabric artifacts, build outputs, dependencies, and `.env` files gitignored.

## 4. Domain invariants (must preserve)

### 4.1 RBAC is role-first and allow-list based

A `UserRole` maps to exactly one `RolePersona` (MSP ID, certificate attribute `role=<name>`, `allowedActions`, `allowedTabs`, `permissions`).

| Role | MSP ID | Write actions | Allowed tabs |
| --- | --- | --- | --- |
| `manufacturer` (Elena Hartmann) | `ManufacturerMSP` | `CreateAsset`, `DispatchToCarrier`, `RecallAsset` | `shipments`, `access`, `flow`, `java-kit` |
| `logistics` (Marcus Lind) | `LogisticsMSP` | `LogCheckpoint`, `FlagExcursion` | `shipments`, `access`, `flow` |
| `retailer` (Priya Nair) | `RetailerMSP` | `ConfirmDelivery`, `FlagExcursion` | `shipments`, `access` |
| `auditor` (David Okafor) | `AuditorMSP` | none (read-only) | `shipments`, `access`, `audit`, `flow`, `java-kit` |

- Role permission is always checked **before** input validation, duplicate/missing-lot checks, ownership/state checks, and endorsement policy. The simulator's first precheck is `persona.allowedActions.includes(fn)`; `getAssetActionRejection` starts with the same check. Do not reorder this.
- Tabs are gated by `allowedTabs`, not by `permissions`. Header "New Lot" is gated by `hasPermission(role, 'create_lot')`. Retailer cannot open Approval Tester or Java Starter Kit even though it has write actions.
- Unknown roles, MSP IDs, and policies must throw or be rejected, never silently coerce (see `getPersona`, `getOrg`, `getRequiredEndorsements`, and `parsePersistedLedger`).
- `AuditorMSP` is read-only and is never in `ENDORSING_ORGS`; the Auditor key in `peerOnline` is never consulted.

### 4.2 Validation and rejection precedence

`simulateFabricTransaction` normalizes the draft first (trims strings, `Number(...)` numerics) and then runs checks in this order:

1. **Role allow-list** → `ACCESS_DENIED_ROLE`.
2. **`validateDraftInput`** → `INVALID_INPUT` on the first failure:
   - All actions: non-empty `assetId` after trim.
   - `CreateAsset`: non-empty `name`; finite `quantity > 0`; non-empty `location`; finite `temperatureC`, `minTempC`, `maxTempC`; strictly `minTempC < maxTempC`.
   - `RecallAsset`: no further checks (location and temperature are optional).
   - Other update actions: non-empty `location` and finite `temperatureC`.
3. **Existence**:
   - `CreateAsset`: case-insensitive duplicate lot ID → `ASSET_EXISTS`; otherwise build a `v1` create write summary.
   - Any other action: exact-match lot lookup missing → `ASSET_NOT_FOUND`.
4. **Recall rewrite** (after lookup, before eligibility): `effectiveTemperatureC = existing.temperatureC` (the submitted recall temperature is ignored); if the submitted location is blank after trim, it becomes `existing.location`. A non-empty submitted location is kept and becomes the new location.
5. **Eligibility** via `getAssetActionRejection(existing, role, fn)` → `ACCESS_DENIED_ROLE` / `ACCESS_DENIED_OWNER` / `INVALID_STATE`, or `null`. Note that for `ConfirmDelivery`, an already-`Delivered` lot not held by Logistics reports `INVALID_STATE` ("already been confirmed"), while other wrong-owner cases report `ACCESS_DENIED_OWNER`.
6. **Transition and R/W set**: only after eligibility passes, compute `autoExcursion` (only for `LogCheckpoint`: effective temp `< minTempC || > maxTempC`), call `deriveTransition(fn, existing, autoExcursion)`, and build the read/write summary.
7. **Endorsement policy** (see §4.4). A failed precheck keeps its original code; only a valid precheck can become `ENDORSEMENT_POLICY_FAILURE`.

Rejected runs return the original `assets` and `blocks` references, `committedBlockNumber: null`, and still carry a `SimulationRun` with its transaction, signatures, and stage details. `App.tsx` stores that run so the Approval Tester can display the rejection, but world state and the ledger do not change. The action modal stays open with `Transaction rejected: <validationMessage>`.

### 4.3 Asset state machine is centralized

`getAssetActionRejection` is the single eligibility source for existing lots; `canRunAssetAction` is its boolean wrapper for UI rendering; `deriveTransition` is the single transition mapping. Do not duplicate ownership/status checks in a component.

| Action | Role | Ownership / status precondition | Committed result |
| --- | --- | --- | --- |
| `CreateAsset` | `manufacturer` | No existing lot with the same ID (case-insensitive); input rules above | New lot prepended: `ownerMsp = originMsp = ManufacturerMSP`, `intendedRecipientMsp = RetailerMSP`, `status = Awaiting Pickup`, `version = 1`. Defaults for blank category `Cold-Chain Biologics`, batch `BN-<nextBlockNumber>00`, unit `units`, note `Staged for carrier pickup.` |
| `DispatchToCarrier` | `manufacturer` | `ownerMsp === ManufacturerMSP`; status in `Manufactured`, `Quality Verified`, `Awaiting Pickup` | Owner `LogisticsMSP`, status `In Transit` |
| `LogCheckpoint` | `logistics` | `ownerMsp === LogisticsMSP`; status in `In Transit`, `Excursion Flagged` | Owner unchanged; status `Excursion Flagged` if the new reading is out of range **or** the lot was already `Excursion Flagged` (sticky), otherwise `In Transit` |
| `ConfirmDelivery` | `retailer` | `ownerMsp === LogisticsMSP`; status in `In Transit`, `Excursion Flagged` | Owner `RetailerMSP`, status `Delivered` |
| `FlagExcursion` | `logistics` or `retailer` | Not `Recalled` and not already `Excursion Flagged`; Logistics: owner `LogisticsMSP` and `In Transit`; Retailer: `intendedRecipientMsp === RetailerMSP`, owner `LogisticsMSP`, and `In Transit` | Owner unchanged, status `Excursion Flagged` |
| `RecallAsset` | `manufacturer` | `originMsp === ManufacturerMSP`; status not `Recalled` | Owner unchanged (current custodian kept), status `Recalled` (terminal), temperature kept; location kept unless a non-empty location is supplied |

- Every committed update increments `version` by 1, appends one `AssetHistoryEntry`, updates `lastTxId`/`updatedAt`, and replaces the asset in the array. Create-only identity fields (`originMsp`, `intendedRecipientMsp`) and commercial fields (`name`, `category`, `batchNumber`, `quantity`, `unit`, `minTempC`, `maxTempC`, `createdAt`) are unchanged by updates.
- `Recalled` is effectively terminal: no update action accepts it (`getAssetActionRejection` returns owner/state errors). `Delivered` lots have no outgoing updates, but the originating Manufacturer can still recall them.
- The engine's `RecallAsset` path accepts blank location and temperature (location then stays `existing.location`; temperature always stays `existing.temperatureC`). Both action forms mirror that rule for recall: `Facility / Location` / `Location` is optional and a blank value keeps the existing location, while the temperature input is disabled and labelled `Last Recorded Temp (°C)` because recall never changes it. Keep the engine tests and both UIs aligned; do not add HTML `required` back to recall location or enable temperature editing in recall mode.
- `LogCheckpoint` on an already `Excursion Flagged` lot is valid and stays flagged even with an in-range reading. There is no "clear excursion" action.
- The simulator and generated Java chaincode are separate implementations with small documented differences (for example blank create category defaults to `Cold-Chain Biologics` in the simulator and `General` in Java; Java has explicit `LOT_RECALLED`/`ALREADY_RECALLED` checks). When changing a rule here, check [docs/JAVA_STARTER.md](docs/JAVA_STARTER.md) and decide deliberately whether the template and `tests/javaTemplates.test.ts` need matching changes.

### 4.4 Endorsement policy counts and offline peers

- `ENDORSING_ORGS` = `ManufacturerMSP`, `LogisticsMSP`, `RetailerMSP` in that order. `AuditorMSP` never endorses.
- `getRequiredEndorsements`: `MAJORITY` = `Math.floor(ENDORSING_ORGS.length / 2) + 1` → 2; `ALL_ORGS` = `ENDORSING_ORGS.length` → 3; `ANY_ORG` = 1.
- Endorsement signature records are built for all three endorsing orgs per run. Offline peer → `approved: false`, reason `Peer offline`. Online peer with failed precheck → `approved: false`, reason = precheck message. Online peer with valid precheck → `approved: true`.
- `policyMet = precheckCode === 'VALID' && approvedCount >= requiredCount`.
- If precheck passed but the policy is unmet, the final code is `ENDORSEMENT_POLICY_FAILURE` and the message is `Only <approved>/3 endorsing peers approved; policy <POLICY> requires <required>.` If precheck failed, the final code/message stay the precheck's regardless of peer toggles or policy value.
- A committed run appends exactly one new block with `txCount: 1` and `transactions: [tx]`; runtime transactions never share a block. Multi-transaction blocks exist only in the seed ledger.
- `stages.propose.ok` is always `true` ("signed request"); `stages.endorse/order/commit.ok` equal `policyMet`. Even rejected runs have a past-tense `humanSummary` generated by `describeAction`; don't treat that text as proof of commit. Rely on `validationCode`, `committedBlockNumber`, and the org sign-offs.

### 4.5 Hashing and fail-closed cascade verification

These formulas and field orders are compatibility contracts for the seed ledger and tests:

```text
dataHash  = sha256Hex(JSON.stringify(transactions))
blockHash = sha256Hex([
  blockNumber, channelId, previousHash, dataHash,
  timestamp, ordererId, txCount
].join('|'))
```

- All seven header-envelope fields are bound; `ZERO_HASH` is 64 zeros; block 0's `previousHash` is `ZERO_HASH`; subsequent sealed blocks use the prior block's `blockHash`.
- `verifyLedgerIntegrity(blocks)` recomputes hashes from current contents. It keeps `expectedPreviousHash` (initialized to `ZERO_HASH`) and `priorChainValid` (initialized to `true`). For block `i`:
  - compute `computedDataHash` and `computedBlockHash` from the block's current fields and recomputed data hash;
  - `previousHashMatches = block.previousHash === expectedPreviousHash` (the recomputed parent hash, not the parent's stored hash);
  - `dataHashMatches`, `blockHashMatches`;
  - `structureMatches = block.blockNumber === i && block.channelId === CHANNEL_ID && block.txCount === block.transactions.length && block.transactions.every(tx => tx.channelId === CHANNEL_ID)`;
  - `isValid = priorChainValid && previousHashMatches && dataHashMatches && blockHashMatches && structureMatches`;
  - store the **incoming** `priorChainValid` on the result, then set `priorChainValid = isValid` and `expectedPreviousHash = computedBlockHash`.
- Consequence: once any block fails, every descendant has `priorChainValid: false` and `isValid: false` even if its own hashes and links match. Tampering block 1 of the four seed blocks invalidates blocks 1, 2, and 3. Do not "fix" verification to compare only adjacent hashes or to trust an individual block whose ancestors failed.
- The same verification runs after hydration and after every simulated run/tamper/reset. UI `chainValid` requires `blocks.length > 0 && verification.length === blocks.length && verification.every(v => v.isValid)`.
- Verification deliberately does **not** check endorsement counts, validation-code semantics, timestamps, or whether `assets`/histories match blocks. The `tampered` flag is UI-only and not hashed. Document these limits honestly; do not imply they are checked.
- `handleTamperBlock` in `App.tsx` sets `tampered: true` and replaces the last element of the first transaction's `args` with `'ALTERED_VALUE'`. It is a detection demo, not a repair or rehash.

### 4.6 Visibility, persistence, and reset semantics

- `getVisibleAssetsForRole` is shared by Shipments and the Approval Tester form: Auditor sees all; Manufacturer sees `originMsp === ManufacturerMSP || ownerMsp === ManufacturerMSP`; Logistics sees `ownerMsp === LogisticsMSP`, `status === Awaiting Pickup`, or any history entry with `actorMsp === LogisticsMSP || toOwner === LogisticsMSP`; Retailer sees `ownerMsp === RetailerMSP`, or `intendedRecipientMsp === RetailerMSP` with status in `In Transit`, `Excursion Flagged`, `Delivered`, `Recalled`. With seed data, Manufacturer/Logistics/Auditor see 4 lots and Retailer sees 3. Visibility is a UI convenience, not confidentiality.
- Persistence uses `localStorage` key `fabricledger_rbac_v3` and stores only `{ assets, blocks, activeRole, policyId }`. `peerOnline`, `lastSimulation`, selected block, and modal/stage state are not persisted.
- On mount, `App.tsx` parses storage with `parsePersistedLedger`; if it returns a state it verifies the blocks and hydrates. If parsing returns `null` or anything throws, it builds fresh seed assets/blocks and verifies them, keeping default `manufacturer`/`MAJORITY`. Use a cancellation flag so late async hydration does not set state after unmount.
- `parsePersistedLedger` is fail-closed on shape: missing/corrupt JSON, non-object roots, empty/non-array assets or blocks, duplicate lot IDs, malformed history/asset/transaction/rwSet/endorsement shapes, and unknown present role/policy values all return `null`. Omitted `activeRole`/`policyId` are legacy-compatible and default to `manufacturer`/`MAJORITY`. It does not verify hashes; `App.tsx` does immediately after parsing. A structurally valid, hash-tampered ledger is intentionally kept so the Audit Trail can flag it.
- Persistence writes run only after `hydrated` is true and `blocks.length > 0`; storage exceptions (quota/privacy mode) are swallowed so the app still works in memory. Do not make the app fail to start because `localStorage` is unavailable.
- Reset (`handleResetNetwork`, wired to "Reset Demo Data" and "Reset Demo Ledger") rebuilds seed assets and blocks, recomputes verification, clears `lastSimulation`, sets all four `peerOnline` flags to `true`, selects the last seed block, removes the storage key, and notifies "Sample cold-chain data restored". The persistence effect then writes the restored state back. Reset intentionally does **not** change `activeRole`, `policyId`, or `activeTab`; if a demo needs defaults after reset, select Elena and Majority explicitly.

### 4.7 React timers and effect cleanup

Do not strip these guards when refactoring components; they prevent stale closures, wrong-persona submissions, and setState after unmount:

- `App.tsx`: toast auto-dismiss timer is cleared when the toast changes or unmounts; hydration effect uses `cancelled`; role/tab redirect effect sends roles to `shipments` when `allowedTabs` excludes the current tab.
- `TransactionFlowView.tsx`: stage-reveal `setTimeout`s are tracked in `timersRef`, cleared on unmount, before a new run, on action change, and on role change; switching role resets the form to the new role's first allowed action (or `ConfirmDelivery`, which is always denied for Auditor). The selected lot re-clamps when visibility changes.
- `AssetActionModal.tsx`: form state resets when opened; the modal closes itself when `activeRole` changes; the Escape key listener is removed on cleanup.
- `JavaStarterView.tsx`: copy-confirmation timer is cleared before reuse and on unmount; object URLs are revoked after download. Copy/Save/ZIP are disabled whenever raw config has validation issues.
- `WorldStateView.tsx`: selected lot is kept valid as visibility changes; an explicitly closed detail panel (`selectedId === null`) stays closed until another row is selected.
- `LedgerExplorerView.tsx`: seeds a selected block if none is set; `verifying` is reset in `finally`.

## 5. Java starter template editing

`buildJavaStarterFiles(config)` in `src/data/javaTemplates.ts` is the only generator. It emits 15 files: `Asset.java`, `SupplyChainContract.java`, `chaincode/build.gradle`, `chaincode/settings.gradle`, `FabricLedgerApiApplication.java`, `FabricGatewayConfig.java`, `JwtService.java`, `AuthService.java`, `AuthController.java`, `SecurityConfig.java`, `AssetController.java`, `api/src/main/resources/application.yml`, `api/src/main/resources/db/migration/V1__auth_schema.sql`, `api/pom.xml`, and a bundle `README.md`. The UI groups them as `Chaincode (Java)`, `Spring Boot API`, and `Overview`, and zips them under `<chaincodeName>-starter/`.

When editing templates:

- **Normalize defensively inside the generator.** It computes `pkg = normalizeJavaPackage(config.packageName)`, `groupId = normalizeJavaPackage(config.groupId, pkg)`, `ch = normalizeChannelName(config.channelName)`, `cc = normalizeChaincodeName(config.chaincodeName)`, and `javaVer = config.javaVersion === '21' ? '21' : '17'`. Keep interpolation of only these normalized values; never interpolate raw user input. `pkgPath` is the normalized package with dots replaced by `/`.
- **Do not leave template variables unresolved.** Only interpolate the defined values. Keep every `@Value("${fabric.*}")` placeholder in `FabricGatewayConfig` matched by a key under `fabric:` in the generated `application.yml`, and every `@Value("${app.security.*}")` placeholder in `SecurityConfig` matched under `app.security:`; use `@Value("\${...}")` escaping inside the TypeScript template literal, and avoid emitting raw `${...}` markers in generated text.
- **Keep runtime language consistent.** The generated chaincode targets Java 17 or 21 through Gradle `JavaVersion.VERSION_17`/`VERSION_21` and Maven `<java.version>`; don't introduce features or syntax requiring a newer JDK. Generated Spring Boot code uses the Java 17 language level (`pom.xml` `<java.version>` comes from the config).
- **Keep the RBAC/state machine aligned with the simulator.** The contract uses `ClientIdentity.getMSPID()` plus `getAttributeValue("role")` via `requireRole`; checks must match the table in §4.3, including the three staged dispatch statuses, strict `minTempC < maxTempC`, sticky excursion on `logCheckpoint`, recall preserving owner/temperature/location-unless-supplied, and the role/custody combinations for `flagExcursion`. If simulator rules change, update the template and `tests/javaTemplates.test.ts` together or record the intentional difference in [docs/JAVA_STARTER.md](docs/JAVA_STARTER.md).
- **Keep API auth defense-in-depth aligned.** `SecurityConfig` is stateless JWT-only: it permits `POST /api/auth/login`, `/api/auth/refresh`, `/api/auth/logout`, and `/error`, requires a Bearer access token everywhere else, disables HTTP Basic/form login/logout, and returns JSON `401`/`403` (`ACCESS_DENIED_ROLE` at the edge). `JwtService` signs HS256 tokens with a minimum 32-byte secret and validates `iss`/`sub`/`role`/`exp`; `AuthService` validates bcrypt users from PostgreSQL `app_users` against `APP_SECURITY_ROLE`, rotates opaque hashed refresh tokens in `refresh_tokens`, revokes on refresh/logout, and rejects cross-API roles. `AssetController` `@PreAuthorize` roles must mirror the chaincode's write roles: create/dispatch/recall `MANUFACTURER`, checkpoint `LOGISTICS`, flag-excursion `LOGISTICS`/`RETAILER`, deliver `RETAILER`; reads require any authenticated user. `FabricGatewayConfig` must fail closed when a configured CRL file is missing or revokes the configured cert. JWT/PostgreSQL without TLS, with demo users/secret/password, is a local-development stand-in only; do not describe it as production auth.
- **No ledger super-admin.** Do not add an admin role to the business chaincode or simulator RBAC. Administrative authority belongs to Fabric operational identities (org admin identities and CA admin credentials) and out-of-band CA/channel/chaincode governance, documented in the generated README and [docs/FABRIC_DEPLOYMENT.md](docs/FABRIC_DEPLOYMENT.md).
- **Keep the generated README accurate.** It documents prerequisites, four-organization topology requirements, CA `role=<...>:ecert` registration, identity lifecycle/revocation/governance, build/deploy commands, PostgreSQL/JWT auth setup and environment overrides, CRL checks, endpoints, state table, error codes, and limitations. Its statements must match the emitted chaincode/controller/YAML. The generated README says the Auditor identity is read-only for writes, but reads (`readAsset`, `getAssetHistory`) are not role-checked and `getAllAssets` filtering is a convenience, not confidentiality. Do not overstate what the starter enforces; CRL propagation to channel MSP config and production OIDC/mTLS are not implemented.
- **Do not claim unverified live results.** Record actual deployment/test runs with exact dates and outcomes in [docs/FABRIC_DEPLOYMENT.md](docs/FABRIC_DEPLOYMENT.md). As of 2027-01-01, a local Docker/WSL Fabric 2.5 deployment with PostgreSQL-backed JWT-authenticated APIs passed the live smoke test (87/87); identity create/revoke + CRL startup refusal and negative endorsement-policy failover were verified earlier the same day on the pre-JWT build and were not re-run after the JWT/PostgreSQL migration. Channel-MSP CRL propagation, remote/multi-host deployment, and production hardening were not verified. Do not claim those without evidence.
- **Keep the UI contract.** File names and `folder` values drive the explorer; default config stays `com.example.fabric` / `supplychain-channel` / `supplychain-java` / Java 17. Invalid raw config blocks export in `JavaStarterView`, while the generator still normalizes if called directly.

## 6. Test expectations

- Framework: Node's built-in `node:test` with `node:assert/strict`, executed by `tsx --test tests/*.test.ts`. There is no Jest/Vitest, jsdom, Testing Library, or Playwright.
- The four suites are described in [docs/TESTING.md](docs/TESTING.md): crypto primitives, engine/RBAC/state machine/policies/hashing/cascade/lifecycle, persisted-state parser, and Java template layout/content/validation/normalization.
- Any behavior change in `fabricEngine.ts` or invariants in §4 should come with an assertion in `tests/fabricEngine.test.ts` (or a new `tests/*.test.ts`). Hashing or verification changes must update hash-envelope/cascade/tamper tests and any seed-dependent assertions. Template changes must keep `tests/javaTemplates.test.ts` green and may require new assertions for new placeholders/behavior.
- Tests must not depend on the browser DOM, `localStorage`, wall-clock timestamps (other than broad shape checks), or real network access. Don't weaken assertions to hide a regression; fix the code or deliberately update expectations with a clear rationale.
- Do not fabricate test output in docs or handoff notes. If you ran `npm test`/`npm run lint`, report what you ran; otherwise state they were not run.

## 7. Common pitfalls

- Editing `describeAction` alone does not make a rejected transaction commit; committed state is controlled by `policyMet`.
- Forgetting to trim strings or convert numerics before validation changes `INVALID_INPUT` behavior.
- Making `RecallAsset` require a location or temperature, or overwriting the existing location/temperature, breaks documented recall semantics and tests.
- Adding a fourth endorsing org or counting the Auditor in policy thresholds breaks all three policy calculations. `MAJORITY` is derived from `ENDORSING_ORGS.length`.
- Changing hash field order, separators, JSON shape, or `ZERO_HASH` breaks every seeded `dataHash`/`blockHash` and cascade test.
- Treating `parsePersistedLedger` success as trust: it only validates shape. Verification must still run on hydration.
- Resetting `activeRole`/`policyId` inside `handleResetNetwork` would contradict the documented reset behavior and existing UI assumptions.
- Removing timer cleanup or the modal's role-change close can leave stale UI or submit a pending action under the wrong persona.
- Using `localStorage` or browser APIs in unit tests will fail under Node; test pure functions instead or add a new pure helper.

## 8. Documentation map

| Document | What it covers |
| --- | --- |
| [README.md](README.md) | Product overview, quick start, commands, UI tabs, roles, integrity summary, persistence, starter summary, project structure, limitations. |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Runtime diagrams, constants, data model, personas, simulation steps, stage details, hashing/verification, exact seed ledger/assets, visibility, persistence, UI lifecycle, generator summary. |
| [docs/SECURITY_MODEL.md](docs/SECURITY_MODEL.md) | RBAC/permissions matrix, state machine and rejection precedence, endorsement policies/offline peers, integrity and cascade, fail-closed hydration/UI states, threat model, limitations, production hardening checklist. |
| [docs/TESTING.md](docs/TESTING.md) | Test commands, the four unit suites and what they cover, manual QA checklist, how to add tests, explicit absence of e2e/CI. |
| [docs/JAVA_STARTER.md](docs/JAVA_STARTER.md) | Generated 15-file layout, identifier validation/normalization, chaincode contract/state rules and simulator differences, build/deploy prerequisites and steps, Spring Boot JWT/PostgreSQL auth/CRL, endpoints/env overrides/error mapping, identity lifecycle, security limitations. |
| [docs/FABRIC_DEPLOYMENT.md](docs/FABRIC_DEPLOYMENT.md) | Live local Docker/WSL Fabric deployment runbook: actual verified results, commands, ports/identities, IP bind config, smoke test, and caveats. |
| [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) | Timed 5-10 minute walkthrough using real UI labels, including role gates, modal rejection, policy/peer tests, auditor tamper cascade, reset, and Java kit export. |

Keep documentation in sync when changing code: update the owning doc for any rule, label, script, constant, seed value, test count, or behavior change. Prefer plain Markdown with relative links; there is no docs site or badge generation. Do not add links to nonexistent files or external services.
