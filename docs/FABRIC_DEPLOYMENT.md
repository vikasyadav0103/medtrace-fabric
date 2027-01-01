# FabricLedger — Live Fabric Deployment (Docker + WSL)

This document records the **actual** local Docker/WSL deployment added to this repo for the exported Java starter. It is a runbook, not a claim that every production concern is solved.

## What this is

- A local **Hyperledger Fabric 2.5.15** network run with Docker (Docker Desktop Linux engine), driven from WSL.
- Four real organizations: `ManufacturerMSP`, `LogisticsMSP`, `RetailerMSP`, `AuditorMSP`.
- One Raft orderer (`orderer.example.com`) using the channel participation API (no system channel).
- Five Fabric CAs (`fabric-ca:1.5.13`) for identities/TLS material.
- Java chaincode from `fabric/starter/chaincode` deployed as **CCAAS** (`fabricledger-chaincode:1.2.0`, static address `supplychain-java-ccaas:9999`).
- Four Spring Boot Gateway APIs from `fabric/starter/api` (one identity per org), each authenticating callers with **JWT Bearer tokens** backed by **PostgreSQL** (`app_users` + hashed rotating refresh tokens via Flyway) and enforcing **edge role checks** in addition to chaincode RBAC, with an optional startup CRL revocation check.
- A PostgreSQL 16 (`postgres:16-alpine`) service (`fabricledger-postgres`) storing local JWT login users and SHA-256-hashed refresh tokens; Flyway migration `V1__auth_schema.sql` creates the tables and seeds the four local demo users on API startup.
- Identity lifecycle helper (`fabric/network/scripts/identity.sh`) for CA-backed registration/enrollment, listing, and revocation with CRL regeneration.
- End-to-end smoke test script that calls the live APIs (login → Bearer token, refresh rotation, logout revocation, edge checks), runs direct peer-CLI chaincode RBAC checks, and asserts chaincode behavior.

## What was verified (actual runs)

### 2027-01-01 Phase 2 re-verification (JWT + PostgreSQL)

Verified in this workspace (Docker Desktop Linux engine + WSL Ubuntu-24.04):

- Maven build of `fabric/starter/api` inside Docker succeeded with the new JWT/PostgreSQL dependencies (JJWT 0.12.6, `spring-boot-starter-jdbc`, PostgreSQL driver, Flyway 10 modules); all four API images built and started after the PostgreSQL healthcheck passed.
- Flyway applied `api/src/main/resources/db/migration/V1__auth_schema.sql`; PostgreSQL was inspected after the smoke run: 4 seeded users (`elena|manufacturer`, `marcus|logistics`, `priya|retailer`, `david|auditor`) with bcrypt `$2a$10$` hashes; 9 refresh-token rows existed, 2 revoked (one rotated by refresh, one by logout), and every `token_hash` was 64 lowercase hex characters (no raw refresh tokens stored).
- **Smoke test: 87 passed, 0 failed** (`fabric/network/scripts/smoke-test.sh`), including:
  - login on all four APIs returns `tokenType: "Bearer"`, role/username, a three-part JWT access token, an opaque refresh token, and `expiresIn: 900`;
  - unauthenticated request → `401` JSON `"Authentication required: send a valid Bearer access token."`; malformed Bearer token → `401`; Manufacturer JWT sent to Logistics/Auditor APIs → `401`;
  - wrong-password login, another role's valid user on the Manufacturer API, and unknown-user login → `401`;
  - refresh rotation returns a new JWT + refresh token; reusing the rotated-out refresh token → `401`; Manufacturer refresh token sent to Logistics API → `401`;
  - Retailer logout → `204`; refresh after logout → `401`; the already-issued stateless Retailer access token still returned `200` until expiry;
  - edge role denials → `403` with `ACCESS_DENIED_ROLE` (Auditor/Logistics create, Manufacturer checkpoint, Logistics recall, Retailer dispatch);
  - direct peer-CLI chaincode RBAC (bypassing the API edge): Manufacturer (`role=manufacturer`) rejected on `logCheckpoint`, Auditor (`role=auditor`) rejected on `createAsset`, both `ACCESS_DENIED_ROLE`;
  - full lifecycle, validation/duplicate `409`, sticky excursion, recall preservation/`409`, 7-version history, `404` missing lot, role-filtered visibility.
- Note: the first compose start failed because host port `15432` lies inside a Windows/Hyper-V excluded TCP port range; the compose host port was moved to `127.0.0.1:55432` (container port stays `5432`).
- `CA identity create/revoke` + CRL startup refusal and negative endorsement-policy failover were verified earlier on the same day against the pre-JWT Phase 1 build (below); those scenarios were **not** re-run after adding JWT/PostgreSQL. `FabricGatewayConfig` and the chaincode were unchanged by Phase 2.

### Earlier 2027-01-01 verification (pre-JWT HTTP Basic build, identity/CRL + failover)

Verified in this workspace (Docker Desktop Linux engine + WSL Ubuntu-24.04) before the JWT/PostgreSQL migration:

- `bash -n` passed for `up.sh`, `down.sh`, and all `scripts/*.sh`; `docker compose config` rendered the auth env values correctly (container env received `{bcrypt}$2a$10$...` with single `$`).
- Fixed a compile error found during the Docker build (`FabricGatewayConfig.assertNotRevoked` needed to declare `CRLException`); all four API images then built and started.
- **Phase 1 smoke test: 67 passed, 0 failed** using HTTP Basic auth, including edge role denials, direct peer-CLI chaincode RBAC, and the full lifecycle/visibility checks. This is superseded by the 87-check JWT smoke test above.
- **Identity lifecycle verified live** using `identity.sh` against `ca-manufacturer`:
  - `list` showed the CA identities and attributes; `create` registered and enrolled `qa-builder` with `role=manufacturer:ecert` and produced predictable cert/key files;
  - `revoke` revoked the identity, regenerated `organizations/peerOrganizations/manufacturer.example.com/msp/crls/crl.pem`, and the revoked serial matched the `qa-builder` certificate serial;
  - a second identity `qa-ok` started an API container (`fabricledger-api:1.2.0`) and served `GET /api/shipments` with HTTP `200`; after `identity.sh revoke manufacturer qa-ok`, restarting that container exited with code `1` and `Configured Fabric identity certificate is revoked in CRL: /fabric/certs/crl/crl.pem` (the empty CRL from bootstrap had not blocked `qa-ok`).
  - The QA identities/certificates and temporary API container were test artifacts; `up.sh` starts from clean generated material.
- **Negative endorsement-policy failover verified live**:
  - created a lot via Manufacturer API (`201`);
  - stopped `peer0.logistics.example.com` (one of the three endorsing orgs);
  - Manufacturer dispatch then failed with HTTP `400` and a Gateway `Unavailable`/`connection error` message (current controller maps `GatewayException` failures to `400` unless they match the chaincode buckets);
  - reads while the peer was down still returned `200` from both Manufacturer and Auditor APIs;
  - after restarting `peer0.logistics.example.com`, Logistics API reads returned `200` within ~2s and the Manufacturer dispatch succeeded (`200`, status `In Transit`).

### 2026-12-25 initial deployment

- `docker compose -f fabric/network/compose.yaml config --quiet` passed.
- Network brought up with `bash fabric/network/up.sh`.
- CAs started; identities/MSPs/TLS/genesis/channel artifacts generated.
- Channel `supplychain-channel` created/joined by all 4 peers.
- Chaincode `supplychain-java` v`1.2.0` (sequence `1`) installed, approved, and committed on all 4 orgs.
- Endorsement policy (deploy-time): `AND('ManufacturerMSP.peer','LogisticsMSP.peer','RetailerMSP.peer')` (Auditor installed/approved, not an endorser).
- CCAAS chaincode container started and connected; 4 Spring Boot APIs started.
- Smoke test: **61 passed, 0 failed** (pre-auth baseline).

## Not verified / caveats

- **CRL propagation to channel MSP config is not implemented or tested.** The API startup check refuses a revoked certificate in the mounted CRL file, and `identity.sh revoke` regenerates that file. Peers will reject revoked certificates on-chain only after the updated CRL is added to the organization's MSP in channel configuration (a signed channel config update); the script does not perform that update.
- **No ledger super-admin.** The chaincode recognizes only the four business roles. Governance actions use each org's Fabric admin identity (`Admin@<domain>`, admin OU) and CA admin credential; the bootstrap/demo CA admin password is `adminpw` (from `fabric-ca-server start -b admin:adminpw`) and CA admin credentials are not rotated or secret-managed here.
- **JWT + PostgreSQL auth is still a local-development stand-in.** The APIs serve plain HTTP (passwords/tokens travel in clear text), ship demo users (bcrypt hashes in the Flyway seed), a shared demo HS256 JWT secret, and a demo PostgreSQL password, and have no TLS, OAuth2/OIDC, mTLS, CORS policy, or rate limiting. Logout/rotation revoke refresh tokens, but stateless access tokens remain valid until expiry (default 900s). Do not expose them to untrusted networks.
- **Failure status mapping.** Gateway transport/endorsement failures currently surface as HTTP `400` (observed in the peer-down failover test) because the controller's default bucket is `400`; a 5xx status was not implemented.
- No live test was run against a remote/multi-host Fabric deployment; this is a single-machine Docker network. The single-node Raft orderer remains a single point of failure.
- `down.sh` wipes generated crypto/channel artifacts and Docker volumes (ledger/state is reset). This is intentional for a clean local demo.
- `fabric/starter/` contains the exported starter source; do not treat generated build artifacts (`.gradle/`, `build/`, `target/`) as source of truth.
- The browser simulator (`npm run dev`) is still client-side only and does **not** call these APIs.

## Prerequisites

- Docker Desktop (Linux engine) running.
- WSL (commands below use `Ubuntu-24.04`; adjust distro name if needed).
- Ports free on the bind IP (default `127.0.0.1`): CAs `9054,7054,8054,11054,13054`, orderer `7050,7053`, peers `7051,9051,11051,13051`, APIs `8080-8083`, PostgreSQL `55432`, CCAAS `9999`. (`55432` is used instead of `15432` because `15432` can sit inside Windows/Hyper-V excluded TCP port ranges.)

No local Fabric binaries/Gradle/Maven install is required for the Docker deployment; tools run in containers. The custom Dockerfiles (`fabric/starter/*/Dockerfile`) intentionally omit a `# syntax=docker/dockerfile:1` directive so builds do not need to resolve an external Dockerfile frontend image through the local credential helper.

## One-command start (WSL)

```bash
wsl.exe -d Ubuntu-24.04 -- bash -lc 'cd "/mnt/c/Users/Vikas Yadav/Desktop/Hackathon/fabricledger" && bash fabric/network/up.sh'
```

Options:
- `RUN_SMOKE_TEST=0` skips the smoke test.
- `FABRIC_BIND_IP=...` controls published-port bind address (see below).
- `APP_SECURITY_JWT_SECRET=...` overrides the shared HS256 JWT secret (minimum 32 UTF-8 bytes; default is the local demo secret in `compose.yaml`). All four APIs must use the same value.

## Stop / clean

```bash
wsl.exe -d Ubuntu-24.04 -- bash -lc 'cd "/mnt/c/Users/Vikas Yadav/Desktop/Hackathon/fabricledger" && bash fabric/network/down.sh'
```

This stops containers, removes volumes/profiles, and deletes generated `organizations/`, `channel-artifacts/`, `ccaas-package/`, `ccaas.env`.

## Change the IP (host bind address)

Published ports are bound to `FABRIC_BIND_IP` (default `127.0.0.1`).

1. Copy and edit:
   ```bash
   cd fabric/network
   cp .env.example .env
   # set FABRIC_BIND_IP=0.0.0.0   (all interfaces) or a specific LAN IP
   ```
2. Recreate the network (port bindings are fixed at container creation):
   ```bash
   wsl.exe -d Ubuntu-24.04 -- bash -lc 'cd "/mnt/c/Users/Vikas Yadav/Desktop/Hackathon/fabricledger" && bash fabric/network/down.sh && bash fabric/network/up.sh'
   ```

Notes:
- `0.0.0.0` exposes services on all interfaces; use only on trusted networks and allow firewall ports intentionally.
- The smoke test runs inside the Docker network and does not depend on the host bind IP.

## Services / ports (host -> container)

| Service | Host port (default bind `127.0.0.1`) | Container | Auth |
|---|---:|---|---|
| Manufacturer API | 8080 | `api-manufacturer:8080` | JWT login `elena / elena-pw` → `manufacturer` |
| Logistics API | 8081 | `api-logistics:8080` | JWT login `marcus / marcus-pw` → `logistics` |
| Retailer API | 8082 | `api-retailer:8080` | JWT login `priya / priya-pw` → `retailer` |
| Auditor API | 8083 | `api-auditor:8080` | JWT login `david / david-pw` → `auditor` |
| PostgreSQL | 55432 | `fabricledger-postgres:5432` | db `fabricledger_auth`, user `fabricledger`, demo password `fabricledger` |
| Manufacturer peer | 7051 | `peer0.manufacturer.example.com:7051` | mTLS |
| Logistics peer | 9051 | `peer0.logistics.example.com:7051` | mTLS |
| Retailer peer | 11051 | `peer0.retailer.example.com:7051` | mTLS |
| Auditor peer | 13051 | `peer0.auditor.example.com:7051` | mTLS |
| Orderer | 7050 / 7053 | `orderer.example.com` | mTLS |
| CAs | 7054 / 8054 / 11054 / 13054 / 9054 | `ca-*:7054` | TLS; admin credentials are demo values |
| CCAAS chaincode | 9999 | `supplychain-java-ccaas:9999` | none (container network) |

## Identities / APIs

| API | MSP | Fabric user | Role attribute | JWT login (PostgreSQL seed) | Write access |
|---|---|---|---|---|---|
| 8080 Manufacturer | `ManufacturerMSP` | `elena` | `manufacturer` | `elena / elena-pw` | create/dispatch/recall |
| 8081 Logistics | `LogisticsMSP` | `marcus` | `logistics` | `marcus / marcus-pw` | checkpoint/flag-excursion |
| 8082 Retailer | `RetailerMSP` | `priya` | `retailer` | `priya / priya-pw` | confirm-delivery/flag-excursion |
| 8083 Auditor | `AuditorMSP` | `david` | `auditor` | `david / david-pw` | read-only |

The login credentials above are local demo values seeded by Flyway migration `fabric/starter/api/src/main/resources/db/migration/V1__auth_schema.sql` with bcrypt hashes in PostgreSQL `app_users`. The API container env sets `APP_SECURITY_ROLE`, `SPRING_DATASOURCE_*`, and `APP_SECURITY_JWT_SECRET` in `fabric/network/compose.yaml`. Each API process only logs in users whose `app_role` matches its `APP_SECURITY_ROLE`, and only accepts access/refresh tokens minted for that role; cross-API tokens and cross-role logins return `401`. There is no HTTP Basic auth, in-memory user, or server session.

## API authentication and authorization behavior

- `POST /api/auth/login`, `POST /api/auth/refresh`, and `POST /api/auth/logout` are public. Every other `/api/**` request requires `Authorization: Bearer <access-token>`. Missing, malformed, expired, or wrong-API tokens return JSON `401` with `WWW-Authenticate: Bearer realm="FabricLedger"`.
- Login checks the bcrypt hash in PostgreSQL `app_users` and requires the user's `app_role` to match the API's `APP_SECURITY_ROLE`. It returns `accessToken` (HS256 JWT, default 900s, claims `iss`, `sub`, `role`, `iat`, `exp`), `refreshToken` (opaque 256-bit random value; only its SHA-256 hex hash is stored in `refresh_tokens`), `tokenType: "Bearer"`, `expiresIn`, `role`, and `username`.
- `POST /api/auth/refresh` revokes the presented refresh token and returns a new access + refresh pair; reused/revoked/expired/wrong-API refresh tokens return `401`. `POST /api/auth/logout` revokes the supplied refresh token and returns `204`. Stateless access tokens are not revoked by logout and remain valid until `exp`.
- After JWT authentication, `@PreAuthorize` role checks on the write endpoints run before the chaincode call and return JSON `403` with `ACCESS_DENIED_ROLE` for mismatched roles. Read endpoints require any authenticated role.
- Chaincode RBAC remains authoritative: MSP ID + X.509 `role` attribute are still checked inside `SupplyChainContract` (verified directly with peer CLI in the smoke test).
- The API checks its configured CRL (`FABRIC_CRL_PATH`) at startup and refuses to start if its own certificate is revoked. Leave the property empty to disable the local check.

Example host calls:

```bash
# Unauthenticated: 401
curl -sS -i http://127.0.0.1:8080/api/shipments

# Login: returns accessToken + refreshToken (demo user elena)
LOGIN=$(curl -sS -X POST http://127.0.0.1:8080/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"elena","password":"elena-pw"}')
TOKEN=$(echo "$LOGIN" | jq -r .accessToken)
curl -sS -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8080/api/shipments   # 200

# Auditor read token
AUD_TOKEN=$(curl -sS -X POST http://127.0.0.1:8083/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"david","password":"david-pw"}' | jq -r .accessToken)
curl -sS -H "Authorization: Bearer $AUD_TOKEN" http://127.0.0.1:8083/api/shipments/LOT-ID  # 200 read
```

## Identity lifecycle (Fabric CA) and offboarding

`identity.sh` runs inside the tools container against a running network:

```bash
# from fabric/network (WSL or Docker Desktop shell)
# List CA identities/attributes (optionally one name):
docker compose --profile tools run --rm --no-deps -T tools /network/scripts/identity.sh list manufacturer
docker compose --profile tools run --rm --no-deps -T tools /network/scripts/identity.sh list manufacturer elena

# Create + enroll a new identity with a role attribute baked into its cert:
docker compose --profile tools run --rm --no-deps -T tools /network/scripts/identity.sh create logistics qa-driver logistics
# -> register_identity (role=logistics:ecert) + enroll into
#    organizations/peerOrganizations/logistics.example.com/users/qa-driver@logistics.example.com/msp
# -> prints a generated secret once (or pass a custom secret as the 5th argument)

# Revoke all certificates for an identity and regenerate the org CRL:
docker compose --profile tools run --rm --no-deps -T tools /network/scripts/identity.sh revoke logistics qa-driver
```

Notes:
- Role attributes are fixed at enrollment; to change a role, create a new identity/certificate. The CA admin credential can mint any role, so protect it.
- `revoke` writes the CRL to `organizations/peerOrganizations/<domain>/msp/crls/crl.pem`, which is bind-mounted into that org's API container. Restart the API container to re-run the startup CRL check. Also disable/delete or rotate that caller's `app_users` row (bcrypt hash) and revoke/delete its `refresh_tokens` rows in PostgreSQL; already-issued stateless JWTs remain valid until expiry.
- Peer/channel rejection of the revoked certificate additionally requires updating the org MSP in channel configuration with the new CRL; `identity.sh` does not perform channel config updates.
- `identity.sh` accepts only `manufacturer|logistics|retailer|auditor` as org/role and identity names matching `^[a-z][a-z0-9-]{1,31}$`.

## Governance and admin roles

- There is **no ledger super-admin** and no admin write role in the chaincode. Business RBAC has exactly four roles: `manufacturer`, `logistics`, `retailer`, `auditor`.
- Admin authority lives in Fabric operations, not in business transactions:
  - each org has a Fabric admin identity `Admin@<domain>` (admin OU) generated from its CA for peer/channel operations;
  - each CA has an admin enrollment (`admin:adminpw` in this demo) that can register identities and attributes;
  - channel configuration changes are signed by org admins under the channel policies in `fabric/network/configtx.yaml` (application Admins is `MAJORITY Admins`, lifecycle endorsement `MAJORITY Endorsement`);
  - chaincode lifecycle install/approve/commit is scripted in `fabric/network/scripts/chaincode.sh`, requiring approvals/commit signatures from the relevant org identities.
- `channel.sh` and `chaincode.sh` implement this network's baseline bootstrap; there is no independent governance CLI/UI beyond the Fabric CLI inside the tools container. Any channel config update (for example adding a CRL or changing policies) is a multi-org admin operation and must follow the channel policies.

## Useful commands

```bash
# Container status
docker compose -f fabric/network/compose.yaml ps

# API smoke test only (network must already be up)
wsl.exe -d Ubuntu-24.04 -- bash -lc 'cd "/mnt/c/Users/Vikas Yadav/Desktop/Hackathon/fabricledger/fabric/network" && docker compose --profile tools run --rm --no-deps -T tools /network/scripts/smoke-test.sh'

# API logs
docker logs --tail 100 api-manufacturer
docker logs --tail 100 api-auditor
docker logs --tail 100 supplychain-java-ccaas
docker logs --tail 100 peer0.manufacturer.example.com

# Authenticated host API check (login -> Bearer token)
TOKEN=$(curl -sS -X POST http://127.0.0.1:8080/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"elena","password":"elena-pw"}' | jq -r .accessToken)
curl -sS -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8080/api/shipments

# Inspect PostgreSQL auth tables (no raw refresh tokens are stored)
docker compose -f fabric/network/compose.yaml exec postgres \
  psql -U fabricledger -d fabricledger_auth \
  -c "SELECT id, username, app_role, enabled FROM app_users ORDER BY id;" \
  -c "SELECT count(*) AS total, count(revoked_at) AS revoked FROM refresh_tokens;"
```

## Key implementation files

- `fabric/network/compose.yaml` - Docker network/services/ports, PostgreSQL service, API datasource/JWT/role env, and CRL mounts.
- `fabric/network/up.sh` / `fabric/network/down.sh` - lifecycle.
- `fabric/network/.env.example` - bind-IP and optional `APP_SECURITY_JWT_SECRET` control.
- `fabric/network/scripts/common.sh` - shared helpers, including CRL generation.
- `fabric/network/scripts/crypto.sh` - CA/MSP/TLS identities, genesis, CCAAS package, initial CRL.
- `fabric/network/scripts/channel.sh` - orderer/peer channel join.
- `fabric/network/scripts/chaincode.sh` - install/approve/commit/query committed.
- `fabric/network/scripts/identity.sh` - CA identity list/create/revoke + CRL regeneration, with PostgreSQL user/token follow-up guidance.
- `fabric/network/scripts/smoke-test.sh` - live JWT login/refresh/logout + API/chaincode RBAC assertions.
- `fabric/starter/` - exported starter source (including `SecurityConfig.java`, `JwtService.java`, `AuthService.java`, `AuthController.java`, Flyway `V1__auth_schema.sql`, CRL check in `FabricGatewayConfig.java`) + custom Dockerfiles used by the network.
