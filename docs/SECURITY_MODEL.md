# Security Model

This document describes the access-control, state-machine, endorsement, integrity, and persistence rules implemented in the simulator, plus the threat model and honest limitations. It reflects the current code in `src/lib/fabricEngine.ts`, `src/App.tsx`, `src/lib/storage.ts`, and `src/data/javaTemplates.ts`.

**Scope reminder:** the web app is a client-side demonstration. Its "security" is a faithful simulation of chaincode/RBAC rules and hash-chain verification for teaching and demos. It is not a security boundary against the person using the browser.

## 1. Identity and RBAC model

Every user in the simulator is one of four hardcoded `RolePersona` records. A persona bundles:

- an organization (`mspId`), with the matching Fabric CA name and peer identity used for display and endorsements;
- an X.509-style attribute `role=<manufacturer|logistics|retailer|auditor>` (`certAttribute`);
- `allowedActions`: the six chaincode functions this role may invoke on lots;
- `allowedTabs`: which UI tabs this role may open;
- `permissions`: a 13-key capability list used for UI features and the Roles & Access matrix.

The simulator never authenticates a user. "Sign in as …" in Roles & Access and "Switch User Role" in the sidebar simply change `activeRole` in React state. That is a demo affordance, not an authentication or authorization boundary.

### 1.1 Personas

| Role | Persona | MSP ID | Certificate attribute | Write actions | Tabs |
| --- | --- | --- | --- | --- | --- |
| `manufacturer` | Elena Hartmann, Production QA Lead (Manufacturer) | `ManufacturerMSP` | `role=manufacturer` | `CreateAsset`, `DispatchToCarrier`, `RecallAsset` | Shipments, Roles & Access, Approval Tester, Java Starter Kit |
| `logistics` | Marcus Lind, Cold-Chain Coordinator (Logistics) | `LogisticsMSP` | `role=logistics` | `LogCheckpoint`, `FlagExcursion` | Shipments, Roles & Access, Approval Tester |
| `retailer` | Priya Nair, Receiving Supervisor (Retailer) | `RetailerMSP` | `role=retailer` | `ConfirmDelivery`, `FlagExcursion` | Shipments, Roles & Access |
| `auditor` | David Okafor, Compliance Auditor (Auditor) | `AuditorMSP` | `role=auditor` | none | Shipments, Roles & Access, Audit Trail, Approval Tester, Java Starter Kit |

### 1.2 Permissions matrix

Exact `ROLE_PERSONAS[].permissions` / `PERMISSION_CATALOG` values:

| Permission key | UI label (category) | Manufacturer | Logistics | Retailer | Auditor |
| --- | --- | --- | --- | --- | --- |
| `view_own_lots` | View org-scoped lots (Shipments) | Yes | Yes | Yes | No |
| `view_all_lots` | View all channel lots (Shipments) | No | No | No | Yes |
| `create_lot` | Create new product lot (Shipments) | Yes | No | No | No |
| `dispatch_lot` | Dispatch lot to carrier (Shipments) | Yes | No | No | No |
| `log_checkpoint` | Log transit checkpoint (Shipments) | No | Yes | No | No |
| `confirm_delivery` | Confirm retail delivery (Shipments) | No | No | Yes | No |
| `flag_excursion` | Flag temperature / damage issue (Shipments) | No | Yes | Yes | No |
| `recall_lot` | Issue batch recall (Shipments) | Yes | No | No | No |
| `view_audit_trail` | Inspect full Audit Trail (Compliance) | No | No | No | Yes |
| `verify_chain` | Run SHA-256 verification (Compliance) | No | No | No | Yes |
| `tamper_test` | Simulate tamper attack (Compliance) | No | No | No | Yes |
| `simulate_flow` | Test Transaction Flow (Developer) | Yes | Yes | No | Yes |
| `export_java` | Download Java Starter Kit (Developer) | Yes | No | No | Yes |

How these are actually enforced in the UI:

- **Tabs** use `allowedTabs`, not the capability keys. The Java Starter Kit tab is reachable only by Manufacturer and Auditor (`export_java`), the Audit Trail only by Auditor, and the Approval Tester only by Manufacturer, Logistics, and Auditor (`simulate_flow`). Retailer has no access to Approval Tester or Java Starter Kit.
- **The header "New Lot" button** renders only when `hasPermission(activeRole, 'create_lot')` is true; other roles see a "View Access" (or "Read-Only" for Auditor) shortcut to Roles & Access.
- **Shipment action buttons** render only when `canRunAssetAction(asset, role, fn)` is true, which is `getAssetActionRejection(...) === null`.
- **Tamper test button** renders only when `hasPermission(activeRole, 'tamper_test')` is true and the selected block number is greater than 0 and not already marked `tampered`. Because only Auditor can open the Audit Trail, only Auditor can use it through the UI.
- **Locked tabs** remain visible in the sidebar with a lock icon; clicking one shows an error toast and does not navigate. Switching to a role that cannot see the current tab redirects to Shipments.
- The Java Starter Kit's **"Download All (15 files)"** and "Copy"/"Save File" buttons depend on configuration validity, not an extra `export_java` check; tab access is the gate.

## 2. Asset state machine

Two helpers in `fabricEngine.ts` are the single source of truth for existing lots:

- `getAssetActionRejection(asset, role, fn)` checks role membership (`allowedActions`), then role-specific custody/ownership and allowed statuses. It returns `{ code, message }` or `null`. `canRunAssetAction` wraps it.
- `deriveTransition(fn, existing, autoExcursion)` returns `{ nextOwner, nextStatus }`.

### 2.1 Action rules

| Action (`fn`) | Allowed caller (engine precheck) | Custody / ownership condition | Allowed status | Result on commit |
| --- | --- | --- | --- | --- |
| `CreateAsset` | `manufacturer` only | No existing lot with the same `assetId` (case-insensitive); `quantity > 0`; `minTempC < maxTempC`; required name, location, and finite numeric fields | n/a | New lot: `ownerMsp = originMsp = ManufacturerMSP`, `intendedRecipientMsp = RetailerMSP`, status `Awaiting Pickup`, version 1, history has one `CreateAsset` entry |
| `DispatchToCarrier` | `manufacturer` only | `ownerMsp === ManufacturerMSP` | `Manufactured`, `Quality Verified`, or `Awaiting Pickup` (staged) | `ownerMsp = LogisticsMSP`, status `In Transit`, version + 1 |
| `LogCheckpoint` | `logistics` only | `ownerMsp === LogisticsMSP` | `In Transit` or `Excursion Flagged` | Owner unchanged (`LogisticsMSP`); status `Excursion Flagged` if the new reading is outside `[minTempC, maxTempC]` **or** the lot was already `Excursion Flagged`; otherwise `In Transit` |
| `ConfirmDelivery` | `retailer` only | `ownerMsp === LogisticsMSP` | `In Transit` or `Excursion Flagged` | `ownerMsp = RetailerMSP`, status `Delivered`, version + 1 |
| `FlagExcursion` | `logistics` or `retailer` (role check in `getAssetActionRejection`) | `logistics`: `ownerMsp === LogisticsMSP`. `retailer`: `intendedRecipientMsp === RetailerMSP` **and** `ownerMsp === LogisticsMSP` | `In Transit`, and not already `Recalled` or `Excursion Flagged` | Owner unchanged (`LogisticsMSP`), status `Excursion Flagged`, version + 1 |
| `RecallAsset` | `manufacturer` only | `originMsp === ManufacturerMSP` | Any status except `Recalled` | Owner unchanged, status `Recalled` (terminal), version + 1; location kept unless a non-blank location is supplied; temperature kept at the existing reading |

Required inputs for non-create, non-recall actions: non-blank `location` and finite `temperatureC`. Recall skips both checks (see §2.3).

### 2.2 Rejection conditions for existing lots

These are checked in this order inside `getAssetActionRejection` after the role-permission check:

| Action | Order of checks and resulting code |
| --- | --- |
| `DispatchToCarrier` | 1) `ownerMsp !== ManufacturerMSP` → `ACCESS_DENIED_OWNER`; 2) status not in `[Manufactured, Quality Verified, Awaiting Pickup]` → `INVALID_STATE` |
| `LogCheckpoint` | 1) `ownerMsp !== LogisticsMSP` → `ACCESS_DENIED_OWNER`; 2) status not in `[In Transit, Excursion Flagged]` → `INVALID_STATE` |
| `ConfirmDelivery` | 1) If `ownerMsp !== LogisticsMSP`: status `Delivered` → `INVALID_STATE` ("already been confirmed"), otherwise `ACCESS_DENIED_OWNER`; 2) if held by Logistics, status not in `[In Transit, Excursion Flagged]` → `INVALID_STATE` |
| `FlagExcursion` | 1) status `Recalled` → `INVALID_STATE`; 2) status `Excursion Flagged` → `INVALID_STATE`; 3) `logistics`: owner must be `LogisticsMSP` (`ACCESS_DENIED_OWNER`) and status must be `In Transit` (`INVALID_STATE`); 4) `retailer`: `intendedRecipientMsp` must be `RetailerMSP` (`ACCESS_DENIED_OWNER`) and owner must be `LogisticsMSP` with status `In Transit` (`INVALID_STATE`); 5) other roles → `ACCESS_DENIED_ROLE` |
| `RecallAsset` | 1) `originMsp !== ManufacturerMSP` → `ACCESS_DENIED_OWNER`; 2) status `Recalled` → `INVALID_STATE` |

### 2.3 Sticky excursion and recall semantics

- **Sticky excursion.** Once a lot is `Excursion Flagged`, `LogCheckpoint` keeps it `Excursion Flagged` even when a later reading is back inside the safe range. In-range checkpoints only keep `In Transit` lots in `In Transit`; out-of-range checkpoints move an `In Transit` lot to `Excursion Flagged` automatically. There is no "clear excursion" action. A flagged lot held by Logistics can still receive checkpoints or be confirmed delivered; it can also be recalled by the Manufacturer.
- **Flagging.** Explicit `FlagExcursion` moves an `In Transit` lot to `Excursion Flagged` and leaves custody with `LogisticsMSP`. Retailer may flag only lots assigned to `RetailerMSP` that Logistics holds `In Transit`; the draft's temperature is not required to be out of range (the modal pre-fills `maxTempC + 2.2` as a convenience).
- **Recall.** `RecallAsset` validates only role, lot existence, origin, and not-already-recalled. It does **not** require a location or temperature:
  - `temperatureC` is forced to the lot's existing reading (any submitted recall temperature is ignored). Both action forms prefill the reading into a disabled `Last Recorded Temp (°C)` input so it cannot be edited and is always submitted unchanged.
  - If the submitted location is empty/blank, the lot keeps its existing location; if a non-empty location is supplied, the lot's location is updated to that value.
  - **UI behavior:** in both the Shipments action modal and Approval Tester, recall mode makes Location optional (labelled `(optional)`) and shows a hint that a blank location keeps the current one; the temperature input is disabled, labelled `Last Recorded Temp (°C)`, and matches the existing reading. Submitting a blank location preserves it; typing a non-empty location updates it. The engine-level optional/invalid temperature and location path is additionally exercised by direct `simulateFabricTransaction` tests.
  - `ownerMsp` is preserved (the current custodian at recall time), status becomes `Recalled`, and version increments.
  - `Recalled` is terminal in practice: `FlagExcursion` and another `RecallAsset` reject it directly; `DispatchToCarrier` rejects it by owner or status (a recalled lot still owned by the Manufacturer fails the staged-status check; one held by Logistics/Retailer fails the owner check), `LogCheckpoint` rejects non-custody statuses, and `ConfirmDelivery` rejects it via the owner/status checks. (The generated Java contract has explicit `LOT_RECALLED`/`ALREADY_RECALLED` checks; the simulator reports the equivalent `ACCESS_DENIED_OWNER`/`INVALID_STATE` codes.)
- **Delivered** lots have no outgoing transitions in the simulator (owner is `RetailerMSP`; none of the update actions accept that combination), but a Manufacturer can still recall them because recall only requires `originMsp === ManufacturerMSP` and status not `Recalled`.

## 3. Validation codes and precedence

`ValidationCode` values:

| Code | When it is produced |
| --- | --- |
| `VALID` | Precheck passed and the endorsement policy was met (committed) |
| `ACCESS_DENIED_ROLE` | Caller's `allowedActions` does not include the requested function; also the fallback in `getAssetActionRejection` |
| `ACCESS_DENIED_OWNER` | Role is allowed but custody/ownership or intended-recipient checks fail (e.g., Logistics not holding the lot, Retailer flagging a lot not assigned to RetailerMSP, recalling a lot not originating from ManufacturerMSP) |
| `INVALID_INPUT` | Missing/blank required fields, non-finite numbers, `quantity <= 0`, `minTempC >= maxTempC` (create), or missing location/non-finite temperature (other non-recall actions) |
| `ASSET_EXISTS` | `CreateAsset` with an `assetId` that matches an existing lot case-insensitively |
| `ASSET_NOT_FOUND` | Update action (anything except `CreateAsset`) whose trimmed `assetId` does not exactly match an existing lot |
| `INVALID_STATE` | Custody/ownership may be acceptable but the lot's current status is not allowed for the action |
| `ENDORSEMENT_POLICY_FAILURE` | Precheck was `VALID`, but fewer than the required endorsing peers approved (i.e., too many endorsing peers are offline) |

### Full simulation order

```
1. Normalize draft (trim strings, Number() numerics).
2. Role check (persona.allowedActions)            → ACCESS_DENIED_ROLE
3. Input validation (validateDraftInput)          → INVALID_INPUT
4. CreateAsset ? duplicate ID check (case-insensitive) → ASSET_EXISTS
   else         ? lot exists (exact ID)           → ASSET_NOT_FOUND
5. Recall-only rewrite: temperature := existing.temperatureC;
   blank location := existing.location.
6. Eligibility (getAssetActionRejection)          → ACCESS_DENIED_ROLE /
                                                     ACCESS_DENIED_OWNER / INVALID_STATE
7. Compute autoExcursion (LogCheckpoint only), deriveTransition, build R/W set.
8. Endorsements from the three endorsing orgs (offline / precheck-failed / approved).
9. policyMet = precheck VALID && approvedCount >= requiredCount
   → if precheck VALID and !policyMet: ENDORSEMENT_POLICY_FAILURE
   → if policyMet: VALID and commit (one new block + world state update)
   → else: original precheck code, no state or ledger change.
```

Consequences of this order:

- A denied role never reaches input validation, lot lookup, or endorsement-policy evaluation. In the Approval Tester, an Auditor's denied `CreateAsset` shows `ACCESS_DENIED_ROLE` even if peers are offline or the policy would fail; every online endorsing peer's sign-off is recorded as rejected with the precheck message, and offline peers show `Peer offline`.
- Invalid input is reported before duplicate-ID or missing-lot checks (for example, an existing lot ID with `quantity <= 0` reports `INVALID_INPUT`, not `ASSET_EXISTS`).
- For update actions, input validation happens before the lookup, except `RecallAsset` which has no input validation.
- `ENDORSEMENT_POLICY_FAILURE` can only occur after all role/input/existence/custody/state checks pass.

## 4. Endorsement policies and offline peers

`ENDORSING_ORGS` contains exactly three organizations: `ManufacturerMSP`, `LogisticsMSP`, `RetailerMSP`. `AuditorMSP` never endorses and is listed in `peerOnline` but never read by the simulation.

| Policy ID | UI label | Required approvals | `getRequiredEndorsements` | When online peers are enough | When it fails with `ENDORSEMENT_POLICY_FAILURE` |
| --- | --- | --- | --- | --- | --- |
| `MAJORITY` | Majority | 2 of 3 | `Math.floor(3 / 2) + 1 = 2` | 2 or 3 online endorsing peers (and valid precheck) | 0 or 1 online endorsing peers |
| `ALL_ORGS` | All Orgs | 3 of 3 | `ENDORSING_ORGS.length = 3` | All 3 online (and valid precheck) | Any 1 or more endorsing peers offline |
| `ANY_ORG` | Any Org | 1 of 3 | `1` | At least 1 online (and valid precheck) | All 3 endorsing peers offline |

Offline peer behavior in `simulateFabricTransaction`:

- Each of the three endorsing peers is recorded once per run, in order (Manufacturer, Logistics, Retailer).
- If `peerOnline[org.mspId]` is false, the signature is `approved: false`, `reason: 'Peer offline'`, `signaturePreview: '—'` — regardless of precheck result.
- If the peer is online but the precheck failed, the signature is `approved: false` with `reason` equal to the precheck message.
- If the peer is online and precheck passed, it approves. There is no per-peer policy, endorsement failure injection, or read/write-set conflict simulation: with a valid precheck, all online endorsing peers approve, so an endorsement failure is caused solely by offline peers.
- Policy counts are derived (not hardcoded 2/3 in the check). The Java starter README separately recommends a real Fabric endorsement policy requiring the three endorsing orgs (or `MAJORITY` for looser development setups).

## 5. Integrity and verification

### 5.1 Hashed fields

- **Data hash:** `SHA-256(JSON.stringify(block.transactions))`, covering every field of every transaction object in array order (including `txId`, `args`, `rwSet`, `endorsements`, `validationCode`, `validationMessage`, signatures, timestamps, and human text).
- **Block hash envelope (seven fields):** `blockNumber`, `channelId`, `previousHash`, `dataHash`, `timestamp`, `ordererId`, `txCount`, joined with `|` and hashed with SHA-256.
- `previousHash` for block 0 is `ZERO_HASH`; for later blocks it is the previous block's stored `blockHash` at sealing time.
- Every committed transaction creates a new block with `txCount: 1` and `transactions: [tx]`.

### 5.2 `verifyLedgerIntegrity` — fail-closed cascade

For each block in array order, verification computes:

| Field | Meaning |
| --- | --- |
| `computedDataHash` | SHA-256 of `JSON.stringify(transactions)` recomputed from current contents |
| `computedBlockHash` | Hash of the seven-field envelope using the block's own header fields and the recomputed data hash |
| `expectedPreviousHash` | `ZERO_HASH` for index 0, then the recomputed block hash of the immediately preceding block |
| `previousHashMatches` | `block.previousHash === expectedPreviousHash` |
| `dataHashMatches` | `computedDataHash === block.dataHash` |
| `blockHashMatches` | `computedBlockHash === block.blockHash` |
| `structureMatches` | `block.blockNumber === index`, `block.channelId === CHANNEL_ID`, `block.txCount === transactions.length`, and every transaction's `channelId === CHANNEL_ID` |
| `priorChainValid` | Incoming running flag: `true` only if every earlier block passed |
| `isValid` | `priorChainValid && previousHashMatches && dataHashMatches && blockHashMatches && structureMatches` |

After each block, `priorChainValid` is set to that block's `isValid`. This is the fail-closed cascade:

1. A block is never valid once any ancestor is invalid, even if all of its own hashes and structure match.
2. Because `expectedPreviousHash` is the **recomputed** parent hash, a content edit in a parent breaks the child's `previousHashMatches`; a child edited to restore the link still fails `priorChainValid` once the parent failed.
3. Editing the first transaction's last `args` value (what "Test Tamper Detection" does) changes the serialized JSON, so the block's `dataHashMatches` and `blockHashMatches` become false. Descendants then fail cascade checks.
4. Example with the four seed blocks, tampering block 1: block 0 valid; block 1 invalid; blocks 2 and 3 invalid (with `priorChainValid: false`). `tamperedCount` is 3.

The tamper demo only mutates `args` and sets `tampered: true`; it does not rewrite hashes. Reset rebuilds the seed ledger from scratch.

### 5.3 What is deliberately not verified

- No check that stored endorsements actually satisfy the policy or that the invoker's role was allowed.
- No check that `validationCode` or `fn` is a known value (only types are checked at parse time).
- No check that asset world state or asset histories match block contents.
- No timestamp ordering or freshness check.
- No external anchor, signature, MAC, or trusted clock. A local attacker who recomputes every `dataHash` and `blockHash` after editing transactions produces a ledger that passes `verifyLedgerIntegrity`.

## 6. Fail-closed hydration and UI behavior

### 6.1 Persistence (`fabricledger_rbac_v3`)

The app stores `{ assets, blocks, activeRole, policyId }` as JSON in `localStorage`. On startup:

- `parsePersistedLedger` returns `null` for missing data, invalid JSON, non-object roots, empty or malformed `assets`/`blocks`, duplicate lot IDs, unknown asset statuses, invalid MSP IDs or history fields, missing block/transaction fields, bad `rwSet`/endorsement shapes, or **unknown `activeRole`/`policyId` values**. Omitted `activeRole`/`policyId` default to `manufacturer`/`MAJORITY`; present-but-unknown values are rejected with no fallback.
- If parsing fails, the exception is caught, and the app regenerates the clean seed ledger and seed assets (`buildGenesisAndSeedBlocks()` + `getInitialAssets()`), re-verifies it, and keeps the default role/policy (`manufacturer`/`MAJORITY`).
- If parsing succeeds, the persisted blocks are still run through `verifyLedgerIntegrity` before they are shown as trusted. The hydrated data is displayed either way, but `chainValid` requires `blocks.length > 0 && verification.length === blocks.length && verification.every(v => v.isValid)`. A persisted but hash-invalid ledger therefore shows as tampered (Shipments KPI "Tampered", Audit Trail banner "Tampering detected in N records"), not as trusted.
- Hydration is async (`crypto.subtle`), so the main area shows skeleton placeholders until `hydrated` is true. The hydration effect uses a `cancelled` flag to ignore late results after unmount.
- Persisted state is written only after hydration; write failures (quota, privacy mode) are silently ignored, meaning the app keeps working in memory for that session.

### 6.2 Fail-closed UI states

| Situation | UI behavior |
| --- | --- |
| Verification missing for one or more blocks | `chainValid` is false; Shipments KPI shows "Tampered"; Audit Trail shows "Ledger verification incomplete" until "Verify Integrity" is run |
| Any block invalid | Shipments KPI shows "Tampered"; Audit Trail banner shows "Tampering detected in N record(s)"; affected records show "Altered"; "Reset Demo Ledger" appears |
| Transaction rejected | `simulateFabricTransaction` returns unchanged assets/blocks; the modal stays open and renders `Transaction rejected: <validation message>` in a `role="alert"` box; toast is the same error; no ledger commit |
| Transaction accepted | Modal closes; new block appended and selected; Shipments KPIs and Audit Trail recompute verification |
| Locked tab / insufficient role | Nav item is locked; click shows an error toast instead of navigating; a role change that leaves the current tab inaccessible redirects to Shipments |
| Role switched while action modal is open | The modal closes itself, so the pending form cannot be submitted under the new persona |
| Unrecognized persisted role/policy or malformed shape | Rejected by `parsePersistedLedger`; fresh seed ledger is loaded |
| Invalid Java kit config | Field-level errors appear; the red "Fix the generator configuration before exporting" alert lists the issues; ZIP, Copy, and Save File are disabled |
| `export_java` not in role (Retailer, Logistics) | No Java Starter Kit tab; clicking it in the sidebar shows a toast and stays put |

## 7. Threat model and limitations

### 7.1 In-browser simulator

| Concern | Current reality |
| --- | --- |
| Trust boundary | Everything runs in the user's browser tab. React state, `localStorage`, and devtools are all under the local user's control. There is no server-side enforcement. |
| Authentication | None. Any visitor is "signed in" as Manufacturer by default and can switch to any persona with one click. |
| Authorization | Simulated faithfully in the engine and mirrored in the UI, but bypassable by calling engine functions or editing state from the console. |
| Storage tampering | `localStorage['fabricledger_rbac_v3']` is plain JSON the user can edit. Parse rejects malformed content and unknown roles/policies, but valid-shaped content is accepted and then verified only at the block-hash level. |
| Full rehash by a local attacker | Not preventable. If an attacker controls the whole ledger, recomputes `dataHash` and `blockHash` for every block and supplies consistent headers, verification passes and `chainValid` becomes true. Without an external anchor (server-held MAC/signature, transparency log, another system, or hardware), the browser cannot know the chain is not original. |
| World-state / ledger divergence | Verification does not tie `assets` to `blocks`. A user can edit lot names, owners, statuses, or history directly in `localStorage`, leave blocks untouched, and still see a "Tamper-Free" chain even though asset histories no longer match ledger transactions. The seed data is internally consistent by construction only. |
| Signatures / identities | No real X.509 certificates or signatures exist. `signaturePreview` is a formatted SHA-256 digest, not an endorsement signature, and is not verified. |
| Hashing | SHA-256 is genuinely computed (Web Crypto or the TS fallback). Hashing is not a substitute for signatures or access control; the fallback is ordinary JS and not hardened against a compromised page. |
| Tamper demo gating | The "Test Tamper Detection" button is hidden from non-Auditors, but that is cosmetic: any user can edit storage or call `handleTamperBlock` from devtools. The `tampered` marker is not hashed. |
| Availability | State growth is unbounded (one block per committed action, unbounded history arrays); `localStorage` quota can be exceeded, in which case persistence silently stops updating. Clearing site data removes the ledger. |
| Browser context | State is stored per origin and browser profile; there is no encryption, cross-tab synchronization, or account isolation. Private browsing typically discards `localStorage` when the session ends. |
| XSS / third-party scripts | Not assessed here; the dev server and built app load Google Fonts in `index.html`, and any script running in the page origin could read or rewrite the ledger. |

### 7.2 Generated Java starter kit

The exported starter is a development starting point, documented in detail in [JAVA_STARTER.md](JAVA_STARTER.md). Its security caveats:

- The Spring Boot REST API requires **stateless JWT Bearer authentication** backed by **PostgreSQL** (bcrypt users in `app_users`, SHA-256-hashed rotating refresh tokens in `refresh_tokens`, Flyway `V1__auth_schema.sql`) and enforces **edge `@PreAuthorize` role checks** on writes, returning JSON `401`/`403`. Only `POST /api/auth/login`, `/api/auth/refresh`, `/api/auth/logout`, and `/error` are public; all other requests need `Authorization: Bearer <access-token>`. Each API process accepts only users/tokens whose role matches its `APP_SECURITY_ROLE`, so cross-API login, refresh, and tokens return `401`. Login/refresh rotate opaque refresh tokens (revoking the presented token); logout revokes the refresh token, but stateless access tokens stay valid until `exp` (default 900 s). It still serves **plain HTTP** (passwords and tokens in clear text), ships demo users/passwords, a shared demo HS256 JWT secret, and demo PostgreSQL credentials, has no CORS policy, rate limiting, OIDC/mTLS, or refresh-token reuse detection beyond rotation rejection, and signs every transaction with one local PEM private key. Do not expose it to untrusted networks.
- One API process loads one identity (certificate + private key from local files) and accepts only that role's app users. To act as another role, run another process with different env vars; separation between roles depends on how operators run and expose those processes. Edge role checks are defense in depth; chaincode RBAC remains authoritative and is verified directly via peer CLI in the live smoke test.
- RBAC in the chaincode trusts `ClientIdentity.getMSPID()` and the CA-issued X.509 `role` attribute. CA registration policy, CA admin credentials, and protection of identity secrets are therefore part of the security boundary. The `role` attribute is fixed at enrollment. There is no ledger super-admin; administrative power lives in Fabric org admin identities and CA admin credentials, which are demo values (`admin:adminpw` style) in the local network.
- Revocation is **two-stage**: the optional startup CRL check in `FabricGatewayConfig` refuses to start an API whose configured certificate is listed in its mounted `FABRIC_CRL_PATH` CRL, and the operator must disable/delete or rotate the caller's `app_users` row and revoke its `refresh_tokens` rows in PostgreSQL (already-issued access tokens remain valid until expiry unless the JWT secret is rotated). For peers/orderers to reject a revoked certificate during endorsement/validation, the updated CRL must also be added to the org MSP in channel configuration (a signed channel config update); this is not automated by the starter.
- The chaincode hardcodes `ManufacturerMSP`, `LogisticsMSP`, `RetailerMSP`, and `AuditorMSP`. A stock two-org `fabric-samples/test-network` does not match; a four-org network plus an endorsement policy covering the endorsing orgs is required.
- Reads (`readAsset`, `getAssetHistory`, history query) are open to any enrolled channel caller; `getAllAssets` visibility filtering is a convenience, not a confidentiality boundary. Use private data collections for confidentiality.
- `getAllAssets` performs a full range query and `getAssetHistory` reads full key history; add pagination/caching/indexes for larger ledgers.
- On 2027-01-01 the generated starter was run in a live local Docker/WSL four-organization Fabric 2.5 network: the JWT/PostgreSQL build passed the authenticated API smoke test 87/87 (login, refresh rotation, logout revocation, cross-API rejection, edge role denials, direct chaincode RBAC, full lifecycle), and PostgreSQL was inspected (bcrypt user hashes, SHA-256 refresh-token hashes, revoked rows). Earlier the same day the pre-JWT HTTP Basic build passed 67/67 plus CA identity create/revoke with CRL startup refusal and negative endorsement-policy failover (one endorsing peer stopped → writes fail, reads continue, restart recovers); those two scenarios were not re-run after the JWT/PostgreSQL migration. Not verified: channel-MSP CRL propagation, TLS/OIDC production auth, multi-host deployment, or hardening beyond local demo credentials.

### 7.3 Production hardening checklist

If this project were turned into a real system, the following would be required; none of it is implemented or claimed today:

1. **Deploy real Hyperledger Fabric** with separate organizations, managed CAs, orderers, and peers; deploy the Java chaincode package with a real endorsement policy (the generated README suggests requiring the endorsing orgs, e.g., `AND('ManufacturerMSP.peer','LogisticsMSP.peer','RetailerMSP.peer')`, or `MAJORITY` for development).
2. **Replace the demo auth** with OAuth2/OIDC or mTLS at a TLS-terminating ingress, replace demo JWT/database secrets and seeded users, keep per-route authorization aligned with chaincode roles, restrict CORS, add rate limits, rotate credentials, and use one least-privilege Fabric identity per user or service (preferably via HSM/KMS, not unencrypted PEM files).
3. **Protect CA administration**: separate CA admin credentials, quorum-controlled registration, audited identity issuance, and key rotation. Remember that `role=<x>:ecert` attributes are embedded in certificates.
4. **Treat reads as sensitive**: use private data collections for commercial data, restrict gateway access, and do not rely on `getAllAssets` filtering for confidentiality.
5. **Build real tamper evidence outside the browser**: server-side anchoring/signing of ledger digests, monitoring, and reconciliation between world state and block history rather than trusting client-side storage.
6. **Operational hardening for the app**: add Content Security Policy and dependency review, encrypt or remove local demo data when used on shared devices, paginate/limit ledger growth, and add browser end-to-end tests plus continuous integration.
