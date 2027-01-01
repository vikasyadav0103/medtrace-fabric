# Demo Script

A 5–10 minute live walkthrough of FabricLedger using the real UI labels. The full version below runs about **9 minutes**; the cut list at the end trims it to roughly **5 minutes**.

Everything is client-side: React state, browser `localStorage`, real SHA-256 hashing in the browser, and ZIP generation. No server, Fabric network, API key, or external service is involved. The script demonstrates both what the simulator enforces and where its limits are.

## Before you start (2 minutes, off camera)

1. From the repository root, run `npm install` once if dependencies are not installed, then `npm run dev` and open <http://localhost:3000> in a desktop browser.
2. Use a window wide enough for the two-column layout. Allow downloads (the Java kit uses a ZIP download) and clipboard access if you plan to show `Copy`. A normal browser tab is fine; a private window gives you a clean slate.
3. In the left sidebar, click `Reset Demo Data`. You should see the toast `Sample cold-chain data restored`. Reset restores the four seed lots and four seed blocks and turns all endorsing peers back online, but it **does not** change the active role, endorsement policy, or current tab. So explicitly click the `Manufacturer` role under `Switch User Role` and open `Shipments`. If this is a fresh browser profile, the role is already Manufacturer and the policy is already Majority.
4. Keep [docs/SECURITY_MODEL.md](SECURITY_MODEL.md) and [docs/JAVA_STARTER.md](JAVA_STARTER.md) handy for questions after the demo.

Useful recovery moves during a live demo:

- Click `Reset Demo Data` in the sidebar to restore seed data (then re-check the role/policy). If a modal is open, press `Escape` or click its close button first.
- If a tab is missing for the current role, switch roles in `Switch User Role`; roles that cannot open a tab never see it as an active view.
- Refreshing the page reloads the state saved under `fabricledger_rbac_v3`; it is not the same as resetting.

## Run of show

| Time | Segment | Core point |
| --- | --- | --- |
| 0:00–0:40 | Open and frame | Client-side Fabric cold-chain simulator; seed data is healthy |
| 0:40–1:50 | Shipments and role gating | Role-scoped UI, shipment detail, visible vs hidden lots |
| 1:50–3:00 | Create a lot, then get rejected | Real write path and fail-closed modal validation |
| 3:00–3:45 | Dispatch to carrier | Manufacturer → Logistics custody transfer |
| 3:45–4:45 | Logistics checkpoint | Auto-flagging and sticky excursion state |
| 4:45–6:30 | Approval Tester | Endorsement policies, offline peers, role-first rejection |
| 6:30–7:45 | Audit Trail | Hash proof, cascade tamper detection, reset |
| 7:45-8:45 | Java Starter Kit | Validation, normalization, 15-file export |
| 8:45–9:00 | Wrap | Persistence and honest limits |

---

## 0:00–0:40 — Open and frame

**Show:** the loaded app with `Manufacturer` active (Elena Hartmann · Manufacturer) on `Shipments`.

**Say:**

> FabricLedger is a browser-only simulation of a Hyperledger Fabric cold-chain channel. It models four organizations and six chaincode actions, enforces role-based access with X.509-style role attributes, runs a configurable endorsement policy with live peers, hashes blocks with SHA-256, and verifies the whole chain fail-closed. It also exports a starter Java 17/21 chaincode and Spring Boot gateway. There is no backend and no external API key.

**Point out:**

- Sidebar `Switch User Role` with four personas, and the `Reset Demo Data` button.
- Header: `Cold-Chain Network` / `Shipments`, with `New Lot` and `View Access` for the Manufacturer.
- KPI row: `Visible Shipments`, `Cold-Chain Alerts`, `In Transit / Staged`, and `Record Integrity` showing `Tamper-Free` with sealed ledger blocks.

## 0:40–1:50 — Shipments and role gating

**Show (Manufacturer):**

1. Select the flagged seed lot `LOT-2026-0104` (Insulin Vial Crate A4). In the detail pane, point out the red alert status, `Latest reading: 9.4°C (safe 2–8°C)`, and `Shipment Timeline (N events)`.
2. Click `Show blockchain proof` to reveal the technical transaction/block IDs, then click `Hide technical IDs`.
3. Stay on the table; mention the search box `Search product, lot, or city` and filters `All`, `Alerts (n)`, `In Progress`, and `Delivered`. (No need to click each filter.)

**Show (retailer visibility):**

4. In `Switch User Role`, click `Retailer` (Priya Nair). Point out the toast `Signed in as Priya Nair (Retailer)`.
   - The banner reads `1 lot hidden from your role` with seed data: the Retailer sees three lots, while Manufacturer, Logistics, and Auditor see all four.
   - Only `Shipments` and `Roles & Access` are available tabs. The other tabs are dimmed and labelled `Restricted for role`.
5. Click the locked `Approval Tester` tab. It does not open; the toast reads `Retailer role cannot access Approval Tester. Switch role to view.`
6. Switch back to `Manufacturer`, and open `Shipments`.

**Say:**

> Visibility and tab access are role-scoped for the demo. That is a UI convenience, not confidentiality — the data lives in the browser and, in a real Fabric network, read rules would have to be enforced in chaincode.

## 1:50–3:00 — Create a lot, then get rejected

**Show (valid create):**

1. Click `New Lot` in the header. The modal is titled `Register New Product Lot`.
2. Point out the prefilled fields: a generated `Lot ID` like `LOT-2026-xxx`, product name `Cold-Chain Biologic Vial Pack`, quantity `1200`, unit `vials`, safe range `2`–`8°C`, location `Basel Plant A`, temperature `3.8°C`, and a note. Note that `Lot ID` can be edited.
3. Click `Create Lot`. The modal closes; the new lot is at the top of `Shipments` with status `Awaiting Pickup` and current holder Manufacturer. Note its full `Lot ID` so you can reuse it in the next step. `Record Integrity` is still `Tamper-Free`.

**Show (rejection):**

4. Click `New Lot` again. Replace the generated `Lot ID` with the ID of the lot you just created, leaving the other prefilled fields intact.
5. Click `Create Lot`. The modal stays open and shows an inline red error beginning `Transaction rejected:` followed by `Lot LOT-2026-... already exists in world state.` No new lot or block is created. Close the modal with the X or `Escape`.

**Say:**

> Validation runs before anything touches world state: role allow-list, then input checks, then duplicate or missing-lot checks, then ownership/state, then endorsement policy. A rejected request never appends a block.

## 3:00–3:45 — Dispatch to carrier

**Show (still Manufacturer):**

1. Select the newly created lot in `Shipments` (use the table or search for its product name / ID).
2. Click `Dispatch to Carrier` in the detail action row. The modal is titled `Dispatch to Carrier`.
3. Leave the defaults (location `Basel Loading Dock 2`, current temperature) and click `Confirm Dispatch`.
4. Point out the updated row/detail: status `In Transit`, current holder `Logistics`, location `Basel Loading Dock 2`, and a new timeline entry. Only lots owned by the Manufacturer in `Manufactured`, `Quality Verified`, or `Awaiting Pickup` can be dispatched. The action button is rendered only when `canRunAssetAction` says the selected lot and role are eligible, so selecting a delivered or recalled lot does not offer `Dispatch to Carrier` at all.

## 3:45–4:45 — Logistics checkpoint and sticky excursion

**Show:**

1. Switch role to `Logistics` (Marcus Lind). The new lot is visible because Logistics is now its owner/holder.
2. Select the new lot, click `Log Checkpoint`. The modal is titled `Log Cold-Chain Checkpoint`, prefilled with location `Rotterdam Hub 4` and the current temperature.
3. Change `Current Temp (°C)` to **`9.6`** (outside the lot's `2`–`8°C` range) and click `Save Checkpoint`.
4. Point out the committed result: the status becomes `Excursion Flagged`, the latest reading shows `9.6°C (safe 2–8°C)`, and a cold-chain alert appears in the KPI/filter counts.
5. Reopen `Log Checkpoint` on the same lot. Change `Current Temp (°C)` to **`4.0`** (back in range) and click `Save Checkpoint`.
6. Point out that the latest reading is now in-range, but the status remains `Excursion Flagged`. There is no "clear flag" action: once an excursion is flagged, checkpointing stays flagged.

**Say:**

> A checkpoint outside the safe range automatically flags the lot, and the flag is sticky by design. Manufacturer-issued recalls and other checks build on this state machine.

## 4:45–6:30 — Approval Tester: policies, offline peers, denied role

**Show (offline peer + Majority):**

1. Switch role back to `Manufacturer` and click `Approval Tester` in the sidebar.
2. At the top, point out `Endorsing Organizations (3/3 online)`: only `Manufacturer`, `Logistics`, and `Retailer` are present. The Auditor is read-only and never endorses. The policy buttons are `Majority` (the default, requires 2 of 3), `All Orgs` (requires all three), and `Any Org` (allows 1 peer, labelled dev testing only). Confirm `Majority` is selected; if not, click it.
3. In the `Logistics` peer row, click its `On` toggle so it becomes `Off`. The status text changes to `Offline — cannot endorse`, the toast reads `Logistics peer is now offline`, and the header shows `(2/3 online)`.
4. In `Test a Role Action`, leave the default `Create Batch` form values (`Pediatric Flu Vaccine Crate`, 900, `Basel Plant A`, 3.6) and click `Run Transaction`.
5. Wait for the four stages (`1. Signed Request`, `2. Role & Peer Check`, `3. Ordering`, `4. Ledger Commit`) to reveal. Expected result:
   - `Approval Pipeline Result` shows `Committed with 2/3 peer endorsements under MAJORITY.`
   - `Organization Sign-Offs` shows Manufacturer Approved, Logistics Rejected with reason `Peer offline`, and Retailer Approved.
   - A `View Record #N` button appears because a new block committed. (Clicking it while not Auditor redirects to Roles & Access with a prompt to switch to Auditor; don't click it yet, or do so deliberately.)

**Show (All Orgs fails with the same 2/3 online):**

6. Click the circular-arrow button beside the submit button (`Generate new lot ID`) so the next create uses a fresh lot ID. Leaving the old ID would trigger the duplicate-lot precheck instead of the endorsement check.
7. Click `All Orgs` (toast `Approval rule updated to ALL_ORGS`). With Logistics still offline, click `Run Transaction` again.
8. Expected result: the request is valid up to endorsement, but fails with `Only 2/3 endorsing peers approved; policy ALL_ORGS requires 3.` No `View Record #N` button appears, and no block is appended. This demonstrates that the precheck passed and the endorsement policy failed.

**Show (denied role beats online peers):**

9. Toggle Logistics back `On` (header returns to `(3/3 online)`) and click `Majority` so the UI is back to defaults.
10. In the action grid, choose `Confirm Delivery` while still acting as Manufacturer. Point out the warning text that Elena Hartmann (`role=manufacturer`) is restricted from running it, and that the primary button now reads `Test Denied Request` (red) instead of `Run Transaction`.
11. Click `Test Denied Request`. Expected result: failure at `2. Role & Peer Check` with `ACCESS_DENIED_ROLE` and a message beginning `Access denied: Elena Hartmann (role=manufacturer) is not permitted to run ConfirmDelivery.` No block is appended.

**Say:**

> Role is checked first, before input or endorsement. Even with all three peers online, an unauthorized certificate cannot get a request past the role check. The endorsement thresholds only decide valid requests.

Optional if time allows: show `Any Org` committing with one peer online. It is labelled dev testing only; for a shorter demo, skip it.

## 6:30–7:45 — Auditor Audit Trail: proof, tamper cascade, reset

**Show (intact ledger):**

1. Switch role to `Auditor` (David Okafor). Click `Audit Trail` in the sidebar.
2. Point out the green banner: `Audit history verified across all N sealed records` (N includes the blocks you added during the demo). The list shows `Sealed Audit Batches (N)` with `Newest first` and badges `Verified`.
3. Select the newest block (the committed Approval Tester batch, or any recent record). In the detail pane, point out `Record #N — Business Events`, `Approved by:`, and the collapsible header `Cryptographic proof & raw JSON (SHA-256 hash: …)`.
4. Expand the proof and show `Previous Record Hash` marked `Matches parent` and `Payload Data Hash` marked `Matches contents`, plus the raw JSON.

**Show (tamper and cascade):**

5. In the record list, select `Record #1` (a seeded non-genesis block). Its detail header shows a red-outlined `Test Tamper Detection` button.
6. Click `Test Tamper Detection`. The app alters the last argument of the first transaction to `ALTERED_VALUE` and flags the block.
   - Toast: `Record #1 altered — verification caught the mismatch`.
   - Banner: `Tampering detected in M records`, where M is the number of invalid records: block #1 and every descendant. Because this walkthrough added blocks, M will be larger than 3; on the pristine four-block seed ledger, altering Record #1 makes exactly three records invalid.
   - The affected records lose their `Verified` badge and show `Altered`; invalid records remain visible so you can inspect them.
7. Select a later record (for example the newest one) and expand its proof. Even though its own stored hashes were never edited, it is still invalid because an ancestor failed: verification carries `priorChainValid` forward, so once any block fails, every later block is invalid regardless of local matches.
8. Click `Reset Demo Ledger` (it appears beside `Verify Integrity` once the ledger is invalid). Expected:
   - Toast `Sample cold-chain data restored`.
   - Banner returns to `Audit history verified across all 4 sealed records`.
   - The demo-created lots and blocks are gone; seed state is back.
   - Active role stays Auditor, the policy remains Majority, and you stay on `Audit Trail` — reset does not reset role, policy, or tab.

**Say:**

> Hashing is real SHA-256 over the seven-field block envelope and the transaction JSON. Verification recomputes hashes and checks structure and parent links, and invalidates descendants after the first failure. It is still a client-side simulation: someone with browser access could edit the code, and verification deliberately does not re-check endorsement counts or whether current assets match history.

## 7:45–8:45 — Java Starter Kit: validation and export

**Show (still Auditor):**

1. Click `Java Starter Kit` in the sidebar. Auditor can open it; Retailer cannot.
2. Point out the defaults: `Java Package` = `com.example.fabric`, `Channel Name` = `supplychain-channel`, `Chaincode ID` = `supplychain-java`, and `Java LTS Target` with `Java 17` selected.
3. Point out the file explorer groups: `Chaincode (Java)` (`Asset.java`, `SupplyChainContract.java`, `build.gradle`, `settings.gradle`), `Spring Boot API` (`FabricLedgerApiApplication.java`, `FabricGatewayConfig.java`, `JwtService.java`, `AuthService.java`, `AuthController.java`, `SecurityConfig.java`, `AssetController.java`, `application.yml`, `db/migration/V1__auth_schema.sql`, `pom.xml`), and `Overview` (`README.md`) — 15 files in total.
4. Click `AssetController.java`, `SecurityConfig.java`, or `application.yml` to show the generated source. Optionally click `SupplyChainContract.java` to show the six transaction methods and the `ManufacturerMSP` / `LogisticsMSP` / `RetailerMSP` / `AuditorMSP` constants.
5. Click `Java 21`. Preview `build.gradle`, `pom.xml`, and/or `README.md` to show the version references changed to 21.
6. **Show validation:** clear the `Java Package` field (or type a leading digit) and keep focus there. Expected:
   - Inline error `Invalid Java package. Example: com.example.fabric`.
   - Alert box `Fix the generator configuration before exporting.` with the issue list.
   - `Download All (15 files)`, `Copy`, and `Save File` are disabled, and the preview is unavailable until the configuration is valid.
7. Type a valid custom package such as `com.acme.coldchain`. The preview regenerates with the normalized package paths and the alert clears. (The generator also normalizes on blur, e.g., messy channel text such as `My Channel!` becomes `mychannel`; identifier errors are what block export in the UI.)
8. Click `Download All (15 files)`. While generating, the button reads `Building ZIP…`; then the browser downloads `supplychain-java-starter.zip` and the toast reads `Downloaded supplychain-java-starter.zip (15 files)`. The archive has a single `<chaincodeName>-starter/` root folder (here `supplychain-java-starter/` because the Chaincode ID was not changed).
9. Optional if time: click `Copy` on a file (toast `Copied <file> to clipboard`, button briefly reads `Copied`) and `Save File` to download the selected file. If the browser blocks clipboard access, expect the toast `Clipboard access blocked by browser`.
10. Click `README.md` in the `Overview` group and mention that the generated archive includes its own setup README covering prerequisites, CA role-attribute registration (`role=…:ecert`), identity lifecycle/revocation and governance, build/deploy commands, PostgreSQL-backed JWT authentication (`/api/auth/login`, `/api/auth/refresh`, `/api/auth/logout`), the Spring Boot endpoints, and the four-organization topology requirement.

**Say (state the caveat clearly):**

> The generated starter was compile/build-checked and also deployed to a local Docker/WSL four-organization Fabric 2.5 network in this workspace; the live JWT/PostgreSQL API smoke test passed 87/87 (login, refresh rotation, logout revocation, cross-API token rejection, edge-role checks, direct chaincode RBAC, full lot lifecycle). An endorsement-peer failover test and CA identity revoke/CRL startup refusal were verified earlier the same day on the pre-JWT build. That is local verification: production TLS/OIDC, channel-MSP CRL propagation, and multi-host deployment are not implemented. Also, stock `fabric-samples/test-network` is a two-organization network and must be adapted to the four hardcoded MSP IDs.

## 8:45–9:00 — Wrap

**Show:** return to `Shipments` or `Audit Trail`.

**Say:**

> Everything you saw lives in this tab: React state persisted to `localStorage` under `fabricledger_rbac_v3`, real in-browser SHA-256, and a Java ZIP builder. Reloading preserves assets, blocks, role, and policy, but not peer toggles or modal state. `Reset Demo Data` restores the seed ledger. The docs cover the exact RBAC matrix, state machine, integrity model, tests, and Java starter setup.

If you want to leave the demo machine clean, click `Reset Demo Data` and switch back to `Manufacturer` (and `Majority` if needed).

---

## Five-minute cut

If you have only about five minutes, keep the spine and skip the rest:

1. **0:00–0:30** Frame and show the `Shipments` table with `Record Integrity: Tamper-Free` (skip the Retailer visibility detour or spend 10 seconds on the locked `Approval Tester` tab).
2. **0:30–1:25** `New Lot` → `Create Lot` (success), then reopen and submit a duplicate ID to show the inline `Transaction rejected: ...` error. Skip `Show blockchain proof` and timeline detail.
3. **1:25–2:05** `Dispatch to Carrier` → switch to Logistics → `Log Checkpoint` at `9.6°C` to auto-flag. Skip the sticky second checkpoint.
4. **2:05–3:20** Switch to Manufacturer → `Approval Tester`: toggle Logistics `Off`, run `Run Transaction` under `Majority` (2/3 commits); generate a new ID, switch to `All Orgs`, run again (fails with 2/3); optionally restore peers and `Majority`, then run `Confirm Delivery` as Manufacturer to show `Test Denied Request`.
5. **3:20–4:15** Switch to Auditor → `Audit Trail` → select `Record #1` → `Test Tamper Detection` → show the red cascade banner → `Reset Demo Ledger`.
6. **4:15-5:00** `Java Starter Kit`: clear `Java Package` to show the inline error + disabled export, type `com.acme.coldchain`, click `Download All (15 files)`. State the local-Docker-verified / not-production-hardened caveat and finish.

## Optional add-ons (if you have extra time)

- **Recall semantics:** As Manufacturer on `Shipments`, select the flagged lot `LOT-2026-0104` (origin Manufacturer but owned by Logistics), click `Recall Lot`, then click `Confirm Recall` in the modal. Point out that the temperature input is disabled and shows the last recorded reading, and that Facility / Location is marked optional: leaving it blank keeps the current location, while typing a new location updates it. Confirm recall and point out that the lot becomes `Recalled`, owner stays Logistics, and temperature remains unchanged. A recalled lot is terminal for later writes.
- **Permissions matrix:** Open `Roles & Access` and show the 13-row `Permissions Matrix` plus the `Sign in as ...` persona cards. Point out that Auditor can open all five tabs but has no `New Lot` action, while Retailer has write actions but cannot open `Approval Tester` or `Java Starter Kit`.
- **Persistence reload:** Before tampering or after restoring the demo state, create a lot or commit a transaction, note the new block count, and refresh the page. Assets, blocks, the active role, and the selected policy are restored from `localStorage`; the active tab returns to `Shipments`, and peer toggles, modal state, and the last simulation result are not persisted. Click `Reset Demo Data` to return to seed state afterward.
- **Legacy/corrupt persistence fallback:** With DevTools open, replace the saved `fabricledger_rbac_v3` value with invalid JSON or an unknown role, then reload. The app silently falls back to fresh seed data with defaults instead of crashing.
