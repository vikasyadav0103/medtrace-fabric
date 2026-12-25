# FabricLedger — Live Fabric Deployment (Docker + WSL)

This document records the **actual** local Docker/WSL deployment added to this repo for the exported Java starter. It is a runbook, not a claim that every production concern is solved.

## What this is

- A local **Hyperledger Fabric 2.5.15** network run with Docker (Docker Desktop Linux engine), driven from WSL.
- Four real organizations: `ManufacturerMSP`, `LogisticsMSP`, `RetailerMSP`, `AuditorMSP`.
- One Raft orderer (`orderer.example.com`) using the channel participation API (no system channel).
- Five Fabric CAs (`fabric-ca:1.5.13`) for identities/TLS material.
- Java chaincode from `fabric/starter/chaincode` deployed as **CCAAS** (`fabricledger-chaincode:1.2.0`, static address `supplychain-java-ccaas:9999`).
- Four Spring Boot Gateway APIs from `fabric/starter/api` (one identity per org).
- End-to-end smoke test script that calls the live APIs and asserts chaincode behavior.

## What was verified (actual run)

Verified on **2026-12-25** in this workspace (Docker Desktop Linux engine + WSL Ubuntu-24.04):

- `docker compose -f fabric/network/compose.yaml config --quiet` passed.
- Network brought up with `bash fabric/network/up.sh`.
- CAs started; identities/MSPs/TLS/genesis/channel artifacts generated.
- Channel `supplychain-channel` created/joined by all 4 peers.
- Chaincode `supplychain-java` v`1.2.0` (sequence `1`) installed, approved, and committed on all 4 orgs.
- Endorsement policy (deploy-time): `AND('ManufacturerMSP.peer','LogisticsMSP.peer','RetailerMSP.peer')` (Auditor installed/approved, not an endorser).
- CCAAS chaincode container started and connected; 4 Spring Boot APIs started.
- Smoke test: `fabric/network/scripts/smoke-test.sh` → **61 passed, 0 failed**.

Smoke test covered (live):
- Read endpoints for all 4 org APIs.
- Role-first denials (Auditor/Logistics cannot create; Manufacturer cannot checkpoint; Logistics cannot recall; role checked before lot existence where applicable).
- Input validation (`minTempC >= maxTempC`, zero quantity).
- Create/duplicate (`409`), dispatch, in-range checkpoint, out-of-range auto-excursion, sticky excursion, retailer flag-excursion, delivery, second-delivery rejection, recall preserving owner/location/temperature (blank location keeps existing), already-recalled rejection, recalled-lot update rejection, history (7 versions), 404 missing lot.
- Role-filtered visibility (Auditor/Manufacturer/Retailer see lot A; Logistics sees lot B but not retailer-owned recalled lot A).
- API error mapping observed: 404 missing lot, 403 role/ownership denial, 409 duplicate/already-flagged/already-delivered/already-recalled/recalled-lot update; chaincode detail message surfaced in `message`.

## Not verified / caveats

- **Not run:** negative endorsement-policy test (stop one endorsing peer and confirm writes fail while reads still work, then restart/recover).
- No live test was run against a remote/multi-host Fabric deployment; this is a single-machine Docker network.
- `down.sh` wipes generated crypto/channel artifacts and Docker volumes (ledger/state is reset). This is intentional for a clean local demo.
- `fabric/starter/` contains the exported starter source; do not treat generated build artifacts (`.gradle/`, `build/`) as source of truth.
- The browser simulator (`npm run dev`) is still client-side only and does **not** call these APIs.

## Prerequisites

- Docker Desktop (Linux engine) running.
- WSL (commands below use `Ubuntu-24.04`; adjust distro name if needed).
- Ports free on the bind IP (default `127.0.0.1`): CAs `9054,7054,8054,11054,13054`, orderer `7050,7053`, peers `7051,9051,11051,13051`, APIs `8080-8083`, CCAAS `9999`.

No local Fabric binaries/Gradle/Maven install is required for the Docker deployment; tools run in containers.

## One-command start (WSL)

```bash
wsl.exe -d Ubuntu-24.04 -- bash -lc 'cd "/mnt/c/Users/Vikas Yadav/Desktop/Hackathon/fabricledger" && bash fabric/network/up.sh'
```

Options:
- `RUN_SMOKE_TEST=0` skips the smoke test.
- `FABRIC_BIND_IP=...` controls published-port bind address (see below).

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

| Service | Host port (default bind `127.0.0.1`) | Container |
|---|---:|---|
| Manufacturer API | 8080 | `api-manufacturer:8080` |
| Logistics API | 8081 | `api-logistics:8080` |
| Retailer API | 8082 | `api-retailer:8080` |
| Auditor API | 8083 | `api-auditor:8080` |
| Manufacturer peer | 7051 | `peer0.manufacturer.example.com:7051` |
| Logistics peer | 9051 | `peer0.logistics.example.com:7051` |
| Retailer peer | 11051 | `peer0.retailer.example.com:7051` |
| Auditor peer | 13051 | `peer0.auditor.example.com:7051` |
| Orderer | 7050 / 7053 | `orderer.example.com` |
| CAs | 7054 / 8054 / 11054 / 13054 / 9054 | `ca-*:7054` |
| CCAAS chaincode | 9999 | `supplychain-java-ccaas:9999` |

## Identities / APIs

| API | MSP | User | Role attribute | Write access |
|---|---|---|---|---|
| 8080 Manufacturer | `ManufacturerMSP` | `elena` | `manufacturer` | create/dispatch/recall |
| 8081 Logistics | `LogisticsMSP` | `marcus` | `logistics` | checkpoint/flag-excursion |
| 8082 Retailer | `RetailerMSP` | `priya` | `retailer` | confirm-delivery/flag-excursion |
| 8083 Auditor | `AuditorMSP` | `david` | `auditor` | read-only |

## Useful commands

```bash
# Container status
docker compose -f fabric/network/compose.yaml ps

# API smoke test only (network must already be up)
wsl.exe -d Ubuntu-24.04 -- bash -lc 'cd "/mnt/c/Users/Vikas Yadav/Desktop/Hackathon/fabricledger/fabric/network" && docker compose --profile tools run --rm --no-deps -T tools /network/scripts/smoke-test.sh'

# Logs
docker logs --tail 100 api-manufacturer
docker logs --tail 100 supplychain-java-ccaas
docker logs --tail 100 peer0.manufacturer.example.com
```

## Key implementation files

- `fabric/network/compose.yaml` - Docker network/services/ports.
- `fabric/network/up.sh` / `fabric/network/down.sh` - lifecycle.
- `fabric/network/.env.example` - bind-IP control.
- `fabric/network/scripts/common.sh` - shared helpers.
- `fabric/network/scripts/crypto.sh` - CA/MSP/TLS identities, genesis, CCAAS package.
- `fabric/network/scripts/channel.sh` - orderer/peer channel join.
- `fabric/network/scripts/chaincode.sh` - install/approve/commit/query committed.
- `fabric/network/scripts/smoke-test.sh` - live API/chaincode assertions.
- `fabric/starter/` - generated starter source + Dockerfiles used by the network.