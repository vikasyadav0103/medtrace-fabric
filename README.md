# FabricLedger

FabricLedger is an in-browser Hyperledger Fabric cold-chain supply-chain simulator with an exportable Java 17/21 chaincode and Spring Boot starter kit. It is a React 19 + Vite + TypeScript + Tailwind CSS single-page app: four organization personas share a simulated channel, role-gated shipment actions flow through a simulated propose → endorse → order → commit pipeline, every committed transaction is sealed into a SHA-256 hash chain, and the same RBAC/state rules are available as downloadable Java source files.

> **Honest scope:** the web app is a client-side simulation. It does not connect to a live Hyperledger Fabric network, run real chaincode, or create real X.509 signatures. The exported Java starter is real source code; a local Docker/WSL Fabric 2.5 network with PostgreSQL + JWT-authenticated Spring Boot Gateway APIs passed an 87-check live smoke test in this workspace (2027-01-01). CA identity create/revoke + CRL startup refusal and negative endorsement-policy failover were verified earlier the same day on the pre-JWT build and were not re-run after the JWT/PostgreSQL migration. This is local verification only, not production hardening. See [docs/FABRIC_DEPLOYMENT.md](docs/FABRIC_DEPLOYMENT.md) and [Limitations and non-goals](#limitations-and-non-goals).

## Features

- **Four role personas, one channel.** Elena Hartmann (Manufacturer), Marcus Lind (Logistics), Priya Nair (Retailer), and David Okafor (Auditor) each carry an organization MSP and a `role=<name>` certificate attribute. Tabs, shipment visibility, write actions, and export access are gated by role.
- **Shipments workspace.** Role-scoped lot list and detail panel with a four-step journey, cold-chain readings, a human-readable custody timeline, and action buttons rendered from the same rule helper the ledger engine uses.
- **Transaction action modal.** Create, dispatch, checkpoint, confirm delivery, flag an excursion, or recall a lot. A rejected transaction leaves the modal open with an inline error and changes nothing on the ledger.
- **Approval Tester.** Pick an action (including one your role is not allowed to run), toggle the three endorsing peer organizations, switch between `MAJORITY`, `ALL_ORGS`, and `ANY_ORG`, and watch the four pipeline stages, organization sign-offs, and rejection reason.
- **Audit Trail with real SHA-256 hashing.** Every block stores a `dataHash` and a `blockHash` over a seven-field header envelope. Verification recomputes hashes and checks each block against its parent, so editing an earlier block invalidates its descendants. The Auditor can run "Test Tamper Detection" and then "Verify Integrity" or "Reset Demo Ledger".
- **Java Starter Kit generator.** Configure a Java package, channel name, chaincode ID, and Java 17 or 21 target; preview and download 15 generated files (Fabric Contract API chaincode, Gradle build, Spring Boot Gateway REST API with JWT Bearer + PostgreSQL auth and edge security, Maven build, `application.yml`, Flyway auth schema/seed SQL, and a setup README), individually or as a ZIP.
- **Local persistence with fail-closed hydration.** The ledger, lots, active role, and endorsement policy are saved in `localStorage` under `fabricledger_rbac_v3`; malformed or unknown persisted values are rejected and replaced with a clean seed ledger.

## Quick start

Requires Node.js and npm. This checkout was exercised with Node `v22.23.2` and npm `10.9.8`; `package.json` declares no `engines` range.

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. `npm run dev` runs `vite --port=3000 --host=0.0.0.0`.

No Gemini API key, `.env` file, backend, or external service is needed for the simulator. `.env.example` is documentation only and states that no API keys or environment variables are required (its only sample setting, `VITE_PORT`, is commented out and the Vite config does not read it). The unused `@google/genai`, `express`, `dotenv`, and `@types/express` dependencies are leftovers from the original AI Studio scaffold, and `metadata.json` now holds the FabricLedger name/description plus empty `requestFramePermissions`/`majorCapabilities` fields; nothing under `src/` imports or uses them. The browser app does not read runtime environment variables; `vite.config.ts` only reads `DISABLE_HMR` to control dev-server HMR and file watching.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server on port 3000, bound to `0.0.0.0`. |
| `npm run build` | Type-compatible production bundle via `vite build` into `dist/`. |
| `npm run preview` | Serve the production build locally with Vite. |
| `npm run lint` | Type-check only (`tsc --noEmit`); there is no ESLint/Prettier setup. |
| `npm test` | Run the Node test runner through `tsx`: `tsx --test tests/*.test.ts`. |
| `npm run clean` | `rm -rf dist server.js` — a POSIX command that may not work in Windows `cmd`/PowerShell. |

For what the tests cover, see [docs/TESTING.md](docs/TESTING.md).

## Using the app

The sidebar navigation has five tabs, and the bottom of the sidebar holds the **Switch User Role** list and **Reset Demo Data**.

| Tab | Label in sidebar | What it shows |
| --- | --- | --- |
| `shipments` | Shipments — "Role-scoped lots" | Role-filtered lot table, KPIs, a role-specific callout, and the selected lot's detail panel with action buttons. |
| `access` | Roles & Access — "Who can do what" | Persona cards with "Sign in as …" buttons and the permissions matrix. |
| `audit` | Audit Trail — "Readable history" | Sealed records newest first, business events, collapsible cryptographic proof, "Verify Integrity", and (Auditor only) "Test Tamper Detection". |
| `flow` | Approval Tester — "RBAC & peer check" | Endorsing peer toggles, policy selector, action form, and the four-stage Approval Pipeline Result. |
| `java-kit` | Java Starter Kit - "RBAC chaincode" | Generator configuration, file explorer, code viewer, "Copy"/"Save File", and "Download All (15 files)". |

Locked tabs stay visible with a lock icon and a toast when clicked. If you switch to a role that cannot view the current tab, the app returns you to Shipments.

### Roles at a glance

| Role | Persona | MSP ID | Certificate attribute | Allowed write actions | Allowed tabs |
| --- | --- | --- | --- | --- | --- |
| `manufacturer` | Elena Hartmann, Production QA Lead | `ManufacturerMSP` | `role=manufacturer` | `CreateAsset`, `DispatchToCarrier`, `RecallAsset` | Shipments, Roles & Access, Approval Tester, Java Starter Kit |
| `logistics` | Marcus Lind, Cold-Chain Coordinator | `LogisticsMSP` | `role=logistics` | `LogCheckpoint`, `FlagExcursion` | Shipments, Roles & Access, Approval Tester |
| `retailer` | Priya Nair, Receiving Supervisor | `RetailerMSP` | `role=retailer` | `ConfirmDelivery`, `FlagExcursion` | Shipments, Roles & Access |
| `auditor` | David Okafor, Compliance Auditor | `AuditorMSP` | `role=auditor` | none (read-only) | Shipments, Roles & Access, Audit Trail, Approval Tester, Java Starter Kit |

Only `ManufacturerMSP`, `LogisticsMSP`, and `RetailerMSP` endorse transactions. `AuditorMSP` is a read-only channel member and is not part of the endorsement policy. The Retailer role cannot open the Approval Tester tab.

### Roles and actions summary

- **CreateAsset** (Manufacturer): registers a lot in `Awaiting Pickup` owned by `ManufacturerMSP`. Duplicate lot IDs (case-insensitive) are rejected.
- **DispatchToCarrier** (Manufacturer): moves a staged lot (`Manufactured`, `Quality Verified`, or `Awaiting Pickup`) held by `ManufacturerMSP` to `LogisticsMSP` / `In Transit`.
- **LogCheckpoint** (Logistics): logs a checkpoint on a lot held by `LogisticsMSP` that is `In Transit` or `Excursion Flagged`. An out-of-range reading auto-flags `Excursion Flagged`; once flagged, an excursion is sticky.
- **ConfirmDelivery** (Retailer): confirms receipt of a lot held by `LogisticsMSP` in `In Transit` or `Excursion Flagged`, transferring custody to `RetailerMSP` / `Delivered`.
- **FlagExcursion** (Logistics or Retailer): flags an `In Transit` lot held by `LogisticsMSP`; the Retailer can only flag lots assigned to `RetailerMSP`. Status becomes `Excursion Flagged` with the holder unchanged.
- **RecallAsset** (Manufacturer): recalls a non-recalled lot originating from `ManufacturerMSP`; status becomes `Recalled` (terminal), custody and last temperature are kept, and the location is kept unless a non-blank location is supplied.

The full state-machine and rejection-precedence tables are in [docs/SECURITY_MODEL.md](docs/SECURITY_MODEL.md).

### Integrity model summary

- `dataHash = SHA-256(JSON.stringify(block.transactions))`.
- `blockHash = SHA-256(blockNumber|channelId|previousHash|dataHash|timestamp|ordererId|txCount)` over the seven-field header envelope (the `|` characters are literal separators).
- Genesis `previousHash` is 64 zeros. Each committed transaction currently seals exactly one transaction into a new block whose `previousHash` is the previous block's `blockHash`.
- Verification recomputes each block's hashes and structure (`blockNumber === index`, channel ID, `txCount === transactions.length`, each transaction's channel ID). Each child is checked against the hash recomputed from its parent, and each result carries `priorChainValid` (true only if every earlier block passed). `isValid = priorChainValid && previousHashMatches && dataHashMatches && blockHashMatches && structureMatches`, so once any block fails, every descendant is reported invalid even if its own hashes happen to match.
- Hashing uses Web Crypto SHA-256 with a pure TypeScript SHA-256 fallback (for example, when the app is opened in a non-secure context over a LAN address).
- The simulator does not create real signatures. Endorsement `signaturePreview` values are decorative previews derived from a SHA-256 digest of the transaction ID, MSP ID, and read/write set.

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/SECURITY_MODEL.md](docs/SECURITY_MODEL.md).

### Persistence and reset

The app saves `{ assets, blocks, activeRole, policyId }` to `localStorage` key `fabricledger_rbac_v3` after hydration. On load, the persisted structure is validated (unknown roles or policies are rejected outright and the app falls back to the clean seed ledger); the loaded blocks are always re-verified. Peer on/off toggles, the last Approval Tester run, and modal state are not persisted. **Reset Demo Data** (and "Reset Demo Ledger" on a failing Audit Trail) rebuilds the four seed lots and four seed blocks, turns peers back online, clears the last test run, and removes the stored key before the persistence effect writes the restored state back; the active role and selected approval policy are left as they are.

### Java Starter Kit summary

The Java Starter Kit tab generates 15 files for the default configuration (`com.example.fabric`, channel `supplychain-channel`, chaincode `supplychain-java`, Java 17):

- `chaincode/` — `Asset.java`, `SupplyChainContract.java`, `build.gradle`, `settings.gradle`
- `api/` — `FabricLedgerApiApplication.java`, `FabricGatewayConfig.java`, `JwtService.java`, `AuthService.java`, `AuthController.java`, `SecurityConfig.java`, `AssetController.java`, `application.yml`, `db/migration/V1__auth_schema.sql`, `pom.xml`
- `README.md` — setup guide for CA role registration, identity lifecycle/revocation, chaincode deployment, Gateway API/JWT/PostgreSQL configuration, REST endpoints, and limitations

Invalid package, channel, or chaincode names block export and show inline errors; normalizing happens on blur and inputs are stripped to safe characters while typing. "Download All (15 files)" produces `<chaincodeName>-starter.zip` with a `<chaincodeName>-starter/` root folder. The generated chaincode enforces MSP ID plus the X.509 `role` attribute, and the generated Spring Boot 3.3 REST API calls the chaincode through the Fabric Gateway SDK, authenticates callers with PostgreSQL-backed JWT Bearer tokens (`/api/auth/login`, `/api/auth/refresh` with rotation, `/api/auth/logout`), and enforces matching edge role checks (with an optional startup CRL revocation check). The starter was also deployed to a local Docker/WSL Fabric 2.5 network in this workspace: on 2027-01-01 the live JWT/PostgreSQL API smoke test passed 87/87, including login, refresh rotation, logout revocation, cross-API token rejection, edge-role checks, direct chaincode RBAC checks, and the full lot lifecycle. Negative endorsement-policy failover (stopping one endorsing peer fails writes while reads keep working, then recovers after restart), CA identity creation/revocation, and CRL startup refusal were verified earlier on the same day against the pre-JWT build and were not re-run after the JWT/PostgreSQL migration. See [docs/JAVA_STARTER.md](docs/JAVA_STARTER.md) and [docs/FABRIC_DEPLOYMENT.md](docs/FABRIC_DEPLOYMENT.md).

## Architecture overview

```
Browser (React 19 / Vite / Tailwind CSS 4)
├─ App.tsx                     tab + role + policy + peer + ledger state, persistence, verification orchestration
├─ components/
│  ├─ WorldStateView.tsx       role-scoped shipments list, KPIs, detail timeline, gated action buttons
│  ├─ AssetActionModal.tsx     action forms; stays open with inline error on rejection
│  ├─ RoleAccessView.tsx       persona cards + permissions matrix
│  ├─ TransactionFlowView.tsx  Approval Tester (peers, policy, action form, staged result)
│  ├─ LedgerExplorerView.tsx   Audit Trail, hash proof, verify, tamper test, reset
│  └─ JavaStarterView.tsx      config form, file tree/viewer, copy/save, ZIP download
├─ lib/
│  ├─ fabricEngine.ts          orgs, personas, policies, seed data, validity checks, hashing, verification, simulator
│  ├─ crypto.ts                SHA-256 (Web Crypto + TS fallback), tx IDs, formatting helpers
│  ├─ storage.ts               defensive parse of the persisted workspace
│  └─ identifiers.ts           Java package / Fabric channel / chaincode name validation + normalization
├─ data/javaTemplates.ts       15-file Java starter generator (README embedded in the bundle)
└─ types/fabric.ts             shared TypeScript types
```

Everything runs in the browser; there is no server component. Full data model, seed ledger, transaction flow, and hashing details are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Demo walkthrough

A 5-10 minute scripted tour using the real UI labels - role switching, lot creation and dispatch, an inline rejection, offline-peer endorsement and policy failure, a denied-role test, auditor tamper cascade, reset, optional persistence reload, and Java kit export - is in [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md).

## Documentation index

| Document | Contents |
| --- | --- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Data model, tabs, seed ledger blocks 0–3, transaction simulation, world-state updates, hashing, cascade verification, persistence, Java generator. |
| [docs/SECURITY_MODEL.md](docs/SECURITY_MODEL.md) | RBAC matrix, state machine, rejection precedence, endorsement policy, integrity controls, fail-closed behavior, threat model, production hardening. |
| [docs/JAVA_STARTER.md](docs/JAVA_STARTER.md) | Generated 15-file layout, normalization, chaincode contract, REST endpoints, JWT/PostgreSQL auth, CRL checks, config/env overrides, deploy prerequisites and steps, limitations. |
| [docs/FABRIC_DEPLOYMENT.md](docs/FABRIC_DEPLOYMENT.md) | Live local Docker/WSL Fabric deployment runbook (verified JWT/PostgreSQL auth with 87/87 smoke test, earlier identity/CRL + failover results), ports/identities, IP bind config, caveats. |
| [docs/TESTING.md](docs/TESTING.md) | Test commands, unit test suites, manual QA checklist, and how to add tests. |
| [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) | Step-by-step 5–10 minute demo script. |
| [AGENTS.md](AGENTS.md) | Contributor and AI-agent guide: ownership map, domain invariants, safe editing practices. |

## Project structure

```
fabricledger/
├─ src/
│  ├─ App.tsx
│  ├─ main.tsx
│  ├─ index.css
│  ├─ components/
│  │  ├─ AssetActionModal.tsx
│  │  ├─ JavaStarterView.tsx
│  │  ├─ LedgerExplorerView.tsx
│  │  ├─ RoleAccessView.tsx
│  │  ├─ TransactionFlowView.tsx
│  │  └─ WorldStateView.tsx
│  ├─ data/javaTemplates.ts
│  ├─ lib/
│  │  ├─ crypto.ts
│  │  ├─ fabricEngine.ts
│  │  ├─ identifiers.ts
│  │  └─ storage.ts
│  └─ types/fabric.ts
├─ tests/                      Node test suites (tsx --test tests/*.test.ts)
├─ fabric/
│  ├─ network/                 Docker/WSL Fabric 2.5 network, bootstrap/identity scripts, smoke test
│  └─ starter/                 Exported starter sources + custom Dockerfiles used by compose
├─ docs/
│  ├─ ARCHITECTURE.md
│  ├─ SECURITY_MODEL.md
│  ├─ JAVA_STARTER.md
│  ├─ TESTING.md
│  └─ DEMO_SCRIPT.md
├─ AGENTS.md
├─ index.html
├─ package.json                "name" is still the legacy value "react-example"
├─ tsconfig.json
├─ vite.config.ts
├─ README.md
├─ .env.example                documentation only; no keys required, sample VITE_PORT is commented and unread by vite.config.ts
└─ metadata.json               FabricLedger name/description plus empty leftover capability fields; unused by the app
```

## Limitations and non-goals

- **Simulation, not Fabric.** Peers, ordering, endorsements, client identities, and the ledger are modeled in TypeScript inside one browser tab. There is no real ordering service, no MVCC validation, no private data collections, no gossip, and no chaincode container.
- **Demo authentication.** Switching roles in the sidebar is a UI affordance, not a login. Anyone using the browser can switch to any role or edit `localStorage`.
- **No real cryptography for identity.** Hashing is genuine SHA-256, but endorsement "signatures" are preview strings derived from a digest, not X.509 signatures.
- **Tamper evidence has limits.** The hash chain catches partial edits and shows cascading invalidation, but a local user with full control of the browser can rewrite the whole ledger and recompute every hash. There is no external anchor. Verification covers block hashes and structure, not whether lot world state matches the block history; a user editing `localStorage` can also change lots without touching blocks.
- **One transaction per block.** Every committed runtime transaction creates its own block with `txCount: 1`; only the seed ledger has multi-transaction blocks.
- **Browser storage only.** State lives in `localStorage` for the current origin. There is no cross-tab sync, export/import of ledger state, or user account storage; if storage is unavailable, persistence silently falls back to in-memory state for the session.
- **Starter kit, not production deployment.** The generated Spring Boot API requires JWT Bearer tokens from PostgreSQL users and matching edge role checks, but serves plain HTTP, ships demo users/passwords, a shared demo HS256 JWT secret, and a demo PostgreSQL password, has no OIDC/mTLS/CORS/rate limiting, does not revoke stateless access tokens before expiry, and signs with one local PEM key per process. The optional CRL check only refuses a revoked API identity at startup; propagating CRLs into channel MSP config (so peers reject revoked certificates on-chain) is not automated. The chaincode requires a four-organization topology whose MSP IDs match the hardcoded constants. A local Docker/WSL four-org deployment is verified (see [docs/FABRIC_DEPLOYMENT.md](docs/FABRIC_DEPLOYMENT.md)); remote/multi-host and production hardening are not.
- **No end-to-end browser tests or CI.** `npm test` covers unit-level TypeScript logic only; `npm run lint` is a type check.
