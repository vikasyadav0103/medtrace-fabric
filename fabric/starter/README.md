# supplychain-java — Role-Based Cold-Chain Starter Kit

Generated for Java 17 LTS, Hyperledger Fabric 2.5, and Spring Boot 3.3.

This bundle is the runnable companion to the FabricLedger simulator:

- `chaincode/` — Fabric Contract API chaincode (Java, Genson) with six transactions, MSPID checks, X.509 `role` attribute RBAC, and custody/state guards.
- `api/` — Spring Boot 3 REST gateway using the official Fabric Gateway gRPC SDK, with HTTP Basic caller authentication and edge role checks (defense in depth on top of chaincode RBAC).
- `README.md` — setup, deployment, and API usage.

## 1. Prerequisites

- JDK 17 (`java -version`), Gradle 8.x (`gradle -version`), Maven 3.9+ (`mvn -version`).
- Docker Engine with Docker Compose, plus Hyperledger Fabric 2.5 binaries (`peer`, `fabric-ca-client`, `configtxgen`, `osnadmin`) and `jq` on `PATH`.
- A Fabric network on channel **supplychain-channel** with four organizations whose MSP IDs are `ManufacturerMSP`, `LogisticsMSP`, `RetailerMSP`, and `AuditorMSP`. The chaincode hardcodes these MSP IDs. The examples use domains `manufacturer.example.com`, `logistics.example.com`, `retailer.example.com`, and `auditor.example.com`, with CAs `ca-manufacturer`, `ca-logistics`, `ca-retailer`, and `ca-auditor`.
- The commands below assume `fabric-samples` is cloned **inside this bundle root** (next to `chaincode/` and `api/`), and that the network was created with Fabric CAs (`-ca`), so each org has an admin MSP and CA TLS certificate on disk.

> Stock `fabric-samples/test-network` only defines `Org1MSP` and `Org2MSP`. To run this kit unchanged, extend your network to four orgs with the MSP IDs above (or adapt the MSP constants in `SupplyChainContract.java`, the example domains/CA names/ports below, and `application.yml`). Ports `7054`, `8054`, `11054`, and `13054` for the four CAs are examples; replace them with the ports exposed by your CA containers.

## 2. Register and Enroll Role Identities (Fabric CA)

Each user certificate must carry a custom attribute `role=<role>` embedded in the X.509 certificate extension (`:ecert`). The chaincode reads it with `ClientIdentity.getAttributeValue("role")` and rejects certificates whose MSP or role does not match.

Run these commands from the bundle root once your CAs are running. `FABRIC_CA_CLIENT_HOME` points at the org directory that holds the CA admin MSP; `--tls.certfiles` points at that org's CA TLS certificate. The final `mv` commands normalize the generated cert and key filenames to the ones used by `api/src/main/resources/application.yml`.

```bash
export PATH="$PWD/fabric-samples/bin:$PATH"
export ORG_ROOT="$PWD/fabric-samples/test-network/organizations/peerOrganizations"

# ---------- Manufacturer: Elena (role=manufacturer) ----------
export FABRIC_CA_CLIENT_HOME="$ORG_ROOT/manufacturer.example.com"
export CA_CERT="$ORG_ROOT/manufacturer.example.com/ca/ca.manufacturer.example.com-cert.pem"

fabric-ca-client register --caname ca-manufacturer \
  --id.name elena --id.secret elena-pw --id.type client \
  --id.attrs 'role=manufacturer:ecert' \
  --tls.certfiles "$CA_CERT"

ELENA_MSP="$ORG_ROOT/manufacturer.example.com/users/elena@manufacturer.example.com/msp"
fabric-ca-client enroll -u https://elena:elena-pw@localhost:7054 --caname ca-manufacturer \
  -M "$ELENA_MSP" --tls.certfiles "$CA_CERT"
cp "$ORG_ROOT/manufacturer.example.com/msp/config.yaml" "$ELENA_MSP/config.yaml"
mv "$ELENA_MSP/signcerts/cert.pem" "$ELENA_MSP/signcerts/elena@manufacturer.example.com-cert.pem"
mv "$ELENA_MSP/keystore/"* "$ELENA_MSP/keystore/priv_sk"

# ---------- Logistics: Marcus (role=logistics) ----------
export FABRIC_CA_CLIENT_HOME="$ORG_ROOT/logistics.example.com"
export CA_CERT="$ORG_ROOT/logistics.example.com/ca/ca.logistics.example.com-cert.pem"

fabric-ca-client register --caname ca-logistics \
  --id.name marcus --id.secret marcus-pw --id.type client \
  --id.attrs 'role=logistics:ecert' \
  --tls.certfiles "$CA_CERT"

MARCUS_MSP="$ORG_ROOT/logistics.example.com/users/marcus@logistics.example.com/msp"
fabric-ca-client enroll -u https://marcus:marcus-pw@localhost:8054 --caname ca-logistics \
  -M "$MARCUS_MSP" --tls.certfiles "$CA_CERT"
cp "$ORG_ROOT/logistics.example.com/msp/config.yaml" "$MARCUS_MSP/config.yaml"
mv "$MARCUS_MSP/signcerts/cert.pem" "$MARCUS_MSP/signcerts/marcus@logistics.example.com-cert.pem"
mv "$MARCUS_MSP/keystore/"* "$MARCUS_MSP/keystore/priv_sk"

# ---------- Retailer: Priya (role=retailer) ----------
export FABRIC_CA_CLIENT_HOME="$ORG_ROOT/retailer.example.com"
export CA_CERT="$ORG_ROOT/retailer.example.com/ca/ca.retailer.example.com-cert.pem"

fabric-ca-client register --caname ca-retailer \
  --id.name priya --id.secret priya-pw --id.type client \
  --id.attrs 'role=retailer:ecert' \
  --tls.certfiles "$CA_CERT"

PRIYA_MSP="$ORG_ROOT/retailer.example.com/users/priya@retailer.example.com/msp"
fabric-ca-client enroll -u https://priya:priya-pw@localhost:11054 --caname ca-retailer \
  -M "$PRIYA_MSP" --tls.certfiles "$CA_CERT"
cp "$ORG_ROOT/retailer.example.com/msp/config.yaml" "$PRIYA_MSP/config.yaml"
mv "$PRIYA_MSP/signcerts/cert.pem" "$PRIYA_MSP/signcerts/priya@retailer.example.com-cert.pem"
mv "$PRIYA_MSP/keystore/"* "$PRIYA_MSP/keystore/priv_sk"

# ---------- Auditor: David (role=auditor) ----------
export FABRIC_CA_CLIENT_HOME="$ORG_ROOT/auditor.example.com"
export CA_CERT="$ORG_ROOT/auditor.example.com/ca/ca.auditor.example.com-cert.pem"

fabric-ca-client register --caname ca-auditor \
  --id.name david --id.secret david-pw --id.type client \
  --id.attrs 'role=auditor:ecert' \
  --tls.certfiles "$CA_CERT"

DAVID_MSP="$ORG_ROOT/auditor.example.com/users/david@auditor.example.com/msp"
fabric-ca-client enroll -u https://david:david-pw@localhost:13054 --caname ca-auditor \
  -M "$DAVID_MSP" --tls.certfiles "$CA_CERT"
cp "$ORG_ROOT/auditor.example.com/msp/config.yaml" "$DAVID_MSP/config.yaml"
mv "$DAVID_MSP/signcerts/cert.pem" "$DAVID_MSP/signcerts/david@auditor.example.com-cert.pem"
mv "$DAVID_MSP/keystore/"* "$DAVID_MSP/keystore/priv_sk"
```

The `role` attribute is baked into the certificate at enrollment and cannot be changed afterwards. Keep the CA admin credentials private: anyone who can register identities at a CA can mint a certificate with any role attribute.

## 3. Build and Deploy the Chaincode

```bash
cd chaincode
gradle wrapper --gradle-version 8.10.2   # once: creates ./gradlew, which test-network's packageCC.sh expects
./gradlew shadowJar                       # fat JAR with Main-Class ContractRouter -> build/libs/chaincode.jar
./gradlew installDist                     # Fabric Java install distribution -> build/install/supplychain-java
cd ..
```

- `build.gradle` uses the maintained `com.gradleup.shadow` plugin (8.3.x line for Gradle 8) and applies the `application` plugin with `mainClass = org.hyperledger.fabric.contract.ContractRouter`.
- `settings.gradle` pins the Gradle project name to `supplychain-java`, so `installDist` writes `chaincode/build/install/supplychain-java` — the exact directory `fabric-samples/test-network/scripts/packageCC.sh` packages for `-ccp ../../chaincode -ccl java`.
- No unit tests are bundled; the chaincode is exercised end-to-end through the Gateway API below.

With a four-org network wired into test-network's scripts (ManufacturerMSP, LogisticsMSP, and RetailerMSP as endorsing peers, AuditorMSP as a read-only member), deploy with:

```bash
cd fabric-samples/test-network
./network.sh up createChannel -c supplychain-channel -ca
./network.sh deployCC -c supplychain-channel -ccn supplychain-java -ccp ../../chaincode -ccl java
```

For any other Fabric network, run the equivalent `peer lifecycle chaincode` package, install, approve, and commit steps for all four MSPs on channel `supplychain-channel`, chaincode name `supplychain-java`, version `1.2.0`, and sequence `1`. Use an endorsement policy that requires ManufacturerMSP, LogisticsMSP, and RetailerMSP (for example `AND('ManufacturerMSP.peer','LogisticsMSP.peer','RetailerMSP.peer')`, or `MAJORITY` for looser development setups).

## 4. Configure and Run the Spring Boot Gateway API

`api/src/main/resources/application.yml` defaults to ManufacturerMSP / Elena and channel `supplychain-channel` / chaincode `supplychain-java`:

```yaml
server:
  port: 8080

fabric:
  msp-id: ManufacturerMSP
  peer-endpoint: localhost:7051
  override-auth: peer0.manufacturer.example.com
  tls-cert-path: ../fabric-samples/test-network/organizations/peerOrganizations/manufacturer.example.com/peers/peer0.manufacturer.example.com/tls/ca.crt
  user-cert-path: ../fabric-samples/test-network/organizations/peerOrganizations/manufacturer.example.com/users/elena@manufacturer.example.com/msp/signcerts/elena@manufacturer.example.com-cert.pem
  private-key-path: ../fabric-samples/test-network/organizations/peerOrganizations/manufacturer.example.com/users/elena@manufacturer.example.com/msp/keystore/priv_sk
  crl-path: ''
  channel-name: supplychain-channel
  chaincode-name: supplychain-java

app:
  security:
    username: elena
    password: "{bcrypt}$2a$10$wnVYJtz4ooZlBt.RrA70EOLp9hAsGpXBaiEPOsIRkL1qr2MvyLEPe"
    role: manufacturer
```

Paths are resolved relative to the `api/` directory when you run Maven there. Start the API:

```bash
cd api
mvn spring-boot:run
# or build an executable boot JAR and run it:
mvn -DskipTests package && java -jar target/fabric-coldchain-api-1.2.0.jar
```

Every property can be overridden with an environment variable (Spring relaxed binding), without editing the YAML: `FABRIC_MSP_ID`, `FABRIC_PEER_ENDPOINT`, `FABRIC_OVERRIDE_AUTH`, `FABRIC_TLS_CERT_PATH`, `FABRIC_USER_CERT_PATH`, `FABRIC_PRIVATE_KEY_PATH`, `FABRIC_CRL_PATH`, `FABRIC_CHANNEL_NAME`, `FABRIC_CHAINCODE_NAME`, `APP_SECURITY_USERNAME`, `APP_SECURITY_PASSWORD`, `APP_SECURITY_ROLE`, and `SERVER_PORT`.

**API caller authentication and edge authorization.** The starter enables stateless HTTP Basic authentication (`spring-boot-starter-security`) in `SecurityConfig.java`. Every request must send credentials for the single user configured for that API process (`APP_SECURITY_USERNAME`, `APP_SECURITY_PASSWORD`, `APP_SECURITY_ROLE`). The password must be an encoded Spring Security value with an id prefix such as `{bcrypt}$2a$10$...`; plaintext is rejected at startup. The default YAML hash is the local demo credential `elena:elena-pw`; replace it. Missing or wrong credentials return JSON `401` (`WWW-Authenticate: Basic realm="FabricLedger"`), and an authenticated user whose app role is not allowed for a write endpoint gets JSON `403` with `ACCESS_DENIED_ROLE` before the chaincode is called. Endpoint roles mirror the chaincode: create/dispatch/recall require `manufacturer`, checkpoint requires `logistics`, flag-excursion requires `logistics` or `retailer`, deliver requires `retailer`, and all read endpoints require any authenticated user. The chaincode still enforces MSP + X.509 `role` independently; HTTP Basic without TLS is for local development only.

**Revocation check at startup.** When `fabric.crl-path` (`FABRIC_CRL_PATH`) points at a PEM CRL, `FabricGatewayConfig` refuses to start the API if the configured `fabric.user-cert-path` certificate is listed as revoked. Leave it empty to disable the local check. This catches a revoked API identity at the edge; peers also require the CRL to be in the channel MSP configuration before they reject the revoked certificate on-chain.

One API process authenticates as exactly one Fabric identity. To act as another role, start another instance on a different port with that user's certificate, key, MSP, peer endpoint, and TLS hostname override. For example, LogisticsMSP / Marcus on port 8081:

```bash
export SERVER_PORT=8081
export FABRIC_MSP_ID=LogisticsMSP
export FABRIC_PEER_ENDPOINT=localhost:9051
export FABRIC_OVERRIDE_AUTH=peer0.logistics.example.com
export FABRIC_USER_CERT_PATH="../fabric-samples/test-network/organizations/peerOrganizations/logistics.example.com/users/marcus@logistics.example.com/msp/signcerts/marcus@logistics.example.com-cert.pem"
export FABRIC_PRIVATE_KEY_PATH="../fabric-samples/test-network/organizations/peerOrganizations/logistics.example.com/users/marcus@logistics.example.com/msp/keystore/priv_sk"
cd api && mvn spring-boot:run
```

Use the same pattern for the other roles:

| Role | MSP ID | Peer endpoint | override-auth | Cert attribute |
| --- | --- | --- | --- | --- |
| Manufacturer | `ManufacturerMSP` | `localhost:7051` | `peer0.manufacturer.example.com` | `role=manufacturer` |
| Logistics | `LogisticsMSP` | `localhost:9051` | `peer0.logistics.example.com` | `role=logistics` |
| Retailer | `RetailerMSP` | `localhost:11051` | `peer0.retailer.example.com` | `role=retailer` |
| Auditor | `AuditorMSP` | `localhost:13051` | `peer0.auditor.example.com` | `role=auditor` |

For the Retailer instance set `FABRIC_USER_CERT_PATH` / `FABRIC_PRIVATE_KEY_PATH` to `priya@retailer.example.com`; for the Auditor instance set them to `david@auditor.example.com`. The Auditor identity is read-only: submit endpoints return HTTP 403 because the chaincode rejects the `auditor` role for every write transaction.

## 5. REST API and curl Examples

Base URL: `http://localhost:8080` (or `SERVER_PORT`). Every endpoint produces JSON. Successful writes return the updated lot JSON; reads return chaincode JSON. Chaincode rejections are mapped to `{"status": <http>, "error": "<reason>", "message": "<chaincode message>"}` (404 for missing lots, 403 for role/ownership denials, 409 for duplicate lots, already-recalled/already-flagged lots, recalled-lot updates and already-confirmed deliveries, otherwise 400). When endorsement produces peer error details, `message` contains those chaincode messages joined with `" | "` instead of the generic gRPC wrapper. A failed commit (for example an MVCC read conflict) returns 409 with `"Transaction commit failed: ..."`.

| Method | Path | Chaincode transaction | Required identity | Request body |
| --- | --- | --- | --- | --- |
| GET | `/api/shipments` | `getAllAssets` | Any enrolled caller (results filtered by role/MSP) | none |
| GET | `/api/shipments/{id}` | `readAsset` | Any enrolled caller | none |
| GET | `/api/shipments/{id}/history` | `getAssetHistory` | Any enrolled caller (Auditor for full oversight) | none |
| POST | `/api/shipments` | `createAsset` | `ManufacturerMSP` + `role=manufacturer` | `{"assetId","name","category","quantity","location","temperatureC","minTempC","maxTempC"}` |
| POST | `/api/shipments/{id}/dispatch` | `dispatchToCarrier` | `ManufacturerMSP` + `role=manufacturer` | `{"location","temperatureC"}` |
| POST | `/api/shipments/{id}/checkpoint` | `logCheckpoint` | `LogisticsMSP` + `role=logistics` | `{"location","temperatureC"}` |
| POST | `/api/shipments/{id}/flag-excursion` | `flagExcursion` | `LogisticsMSP` + `role=logistics` (in custody) **or** `RetailerMSP` + `role=retailer` (inbound) | `{"location","temperatureC"}` |
| POST | `/api/shipments/{id}/deliver` | `confirmDelivery` | `RetailerMSP` + `role=retailer` | `{"location","temperatureC"}` |
| POST | `/api/shipments/{id}/recall` | `recallAsset` | `ManufacturerMSP` + `role=manufacturer` | optional `{"location"}` (defaults to the lot's current location) |

Example session with three API instances: `$MFG` on port 8080 (ManufacturerMSP, demo Basic user `elena:elena-pw`), `$LOG` on port 8081 (LogisticsMSP, demo `marcus:marcus-pw`), and `$RET` on port 8082 (RetailerMSP, demo `priya:priya-pw`).

```bash
MFG=http://localhost:8080
LOG=http://localhost:8081
RET=http://localhost:8082

# Unauthenticated requests are rejected with HTTP 401 (JSON body):
curl -sS -i "$MFG/api/shipments"

# 1. createAsset (manufacturer)
curl -sS -u elena:elena-pw -X POST "$MFG/api/shipments" -H 'Content-Type: application/json' -d '{
  "assetId": "LOT-2026-0201",
  "name": "Insulin Vial Crate B1",
  "category": "Cold-Chain Biologics",
  "quantity": 1200,
  "location": "Basel Cold Vault 3",
  "temperatureC": 3.8,
  "minTempC": 2.0,
  "maxTempC": 8.0
}'

# 2. dispatchToCarrier (manufacturer) -> owner LogisticsMSP, status In Transit
curl -sS -u elena:elena-pw -X POST "$MFG/api/shipments/LOT-2026-0201/dispatch" -H 'Content-Type: application/json' \
  -d '{"location":"Basel Loading Dock 3","temperatureC":4.1}'

# 3. logCheckpoint (logistics) -> stays In Transit while in range; out-of-range auto-flags Excursion Flagged
curl -sS -u marcus:marcus-pw -X POST "$LOG/api/shipments/LOT-2026-0201/checkpoint" -H 'Content-Type: application/json' \
  -d '{"location":"Gotthard Freight Corridor","temperatureC":3.4}'

# 4a. flagExcursion (logistics while in custody, or retailer for an inbound lot) -> status Excursion Flagged
curl -sS -u marcus:marcus-pw -X POST "$LOG/api/shipments/LOT-2026-0201/flag-excursion" -H 'Content-Type: application/json' \
  -d '{"location":"Frankfurt Air Cargo Bay 2","temperatureC":9.4}'

# 4b. Alternative: logCheckpoint itself auto-flags when the reading is outside [minTempC, maxTempC]
curl -sS -u marcus:marcus-pw -X POST "$LOG/api/shipments/LOT-2026-0201/checkpoint" -H 'Content-Type: application/json' \
  -d '{"location":"Frankfurt Air Cargo Bay 2","temperatureC":9.4}'

# 5. confirmDelivery (retailer) -> owner RetailerMSP, status Delivered
curl -sS -u priya:priya-pw -X POST "$RET/api/shipments/LOT-2026-0201/deliver" -H 'Content-Type: application/json' \
  -d '{"location":"Zurich Central Depot","temperatureC":5.2}'

# 6. recallAsset (manufacturer) -> status Recalled, allowed once from any non-recalled state
curl -sS -u elena:elena-pw -X POST "$MFG/api/shipments/LOT-2026-0201/recall" -H 'Content-Type: application/json' \
  -d '{"location":"Basel Plant A"}'

# Reads
curl -sS -u elena:elena-pw "$MFG/api/shipments"
curl -sS -u elena:elena-pw "$MFG/api/shipments/LOT-2026-0201"
curl -sS -u elena:elena-pw "$MFG/api/shipments/LOT-2026-0201/history"
```

HTTP error responses are JSON `{"status": <http>, "error": "<reason>", "message": "<text>"}`. Authentication failures return `401`; role denials enforced at the API edge return `403` with a message containing `ACCESS_DENIED_ROLE`; chaincode rejections keep the mapping described above (404/403/409/400); commit failures return `409`.

## 6. Identities, Admin Roles, Revocation and Governance

- **No super-admin on the ledger.** The chaincode recognizes only the four business roles (`manufacturer`, `logistics`, `retailer`, `auditor`) via MSP + X.509 role attribute. Do not add a ledger super-admin for operational tasks.
- **Where admin belongs:** each organization's Fabric admin identity (`Admin@<domain>`, admin OU) and CA admin credential perform governance out of band (identity registration, channel membership/config updates, chaincode lifecycle approve/commit). Keep CA admin secrets private; anyone who can register identities can mint any `role` attribute.
- **Identity lifecycle with Fabric CA:** register a client with `--id.attrs 'role=<role>:ecert'`, enroll it, and use a new identity to change a role (attributes are baked into the certificate).
- **Offboarding / revocation:** revoke at the CA and regenerate the CRL, e.g. `FABRIC_CA_CLIENT_HOME=<org-admin-home> fabric-ca-client revoke -e <id.name> --caname ca-<org> --gencrl --tls.certfiles <ca-cert>` (or `fabric-ca-client gencrl`). Point the running API's `FABRIC_CRL_PATH` file/mount at the new CRL and restart it so the startup check refuses a revoked certificate. For peers to reject the revoked certificate during endorsement/validation, the CRL must also be added to that organization's MSP config in the channel configuration (channel config update signed by org admins).
- **API edge credential:** rotate `APP_SECURITY_PASSWORD` (new encoded hash) when a caller leaves or changes role. HTTP Basic is a local-development stand-in; production should use OIDC/JWT or mTLS at a TLS-terminating ingress and map the authenticated principal to the Fabric identity.

## 7. Chaincode State Machine and Error Codes

| Transaction | Caller | Allowed from | Result |
| --- | --- | --- | --- |
| `createAsset` | ManufacturerMSP + manufacturer | Lot ID does not exist; `quantity > 0`; `minTempC < maxTempC` | Owner ManufacturerMSP, status `Awaiting Pickup` |
| `dispatchToCarrier` | ManufacturerMSP + manufacturer | Owner ManufacturerMSP, status `Manufactured`, `Quality Verified`, or `Awaiting Pickup` | Owner LogisticsMSP, status `In Transit` |
| `logCheckpoint` | LogisticsMSP + logistics | Owner LogisticsMSP, status `In Transit` or `Excursion Flagged` | `In Transit` if in range; `Excursion Flagged` if out of range. An existing `Excursion Flagged` is sticky and is never cleared by a normal checkpoint |
| `flagExcursion` | LogisticsMSP + logistics (in custody) or RetailerMSP + retailer (inbound) | Owner LogisticsMSP, status `In Transit` (not Recalled, Delivered, or already flagged) | Owner unchanged, status `Excursion Flagged` |
| `confirmDelivery` | RetailerMSP + retailer | Owner LogisticsMSP, status `In Transit` or `Excursion Flagged` | Owner RetailerMSP, status `Delivered` |
| `recallAsset` | ManufacturerMSP + manufacturer | Status is not already `Recalled` | Owner unchanged, status `Recalled` (terminal) |

Error payload codes returned in `ChaincodeException`: `ACCESS_DENIED_ROLE`, `ACCESS_DENIED_OWNER`, `ASSET_NOT_FOUND`, `ASSET_EXISTS`, `INVALID_ARGUMENT`, `INVALID_TEMPERATURE_RANGE`, `INVALID_STATE`, `LOT_RECALLED`, `ALREADY_RECALLED`, `EXCURSION_ALREADY_FLAGGED`, `READ_FAILED`.

## 8. Security and Limitations

- **Development starter, not production-hardened.** The API requires HTTP Basic credentials and enforces edge role checks, but it serves plain HTTP, uses a single local demo credential per API process, has no CORS policy, and signs transactions with one local PEM private key. Do not expose it to untrusted networks.
- **In production**, terminate TLS in front of the API, replace HTTP Basic with OAuth2/OIDC or mTLS and a secret manager, store private keys in an HSM or KMS (not an unencrypted file on disk), issue one identity per human or service with least-privilege `role` attributes, and propagate CA CRLs into channel MSP configuration.
- **RBAC trusts the CA.** The chaincode enforces MSPID + the `role` X.509 attribute, so CA registration policy and admin credential protection are part of your security boundary. Role attributes are fixed at enrollment; use a new identity to change a role.
- **Single identity per API process.** Run separate instances (ports/configuration) to act as different roles; a process configured as ManufacturerMSP cannot perform logistics or retailer transactions.
- **Four-org topology required.** MSP IDs are hardcoded to ManufacturerMSP, LogisticsMSP, RetailerMSP, and AuditorMSP. Stock test-network is a two-org network and must be adapted, including endorsement policy and deploying/approving on the participating orgs.
- **Auditor immutability does not mean read privacy.** Reads (`readAsset`, `getAssetHistory`) are open to any enrolled channel identity; `getAllAssets` filters by MSP/role for convenience, not as a confidentiality boundary. Use private data collections if confidentiality between orgs is required.
- **Scale.** `getAllAssets` performs a full range query and `getAssetHistory` reads the key's history; fine for demos, but add pagination/caching and CouchDB indexes for large ledgers. CouchDB is optional for this chaincode because it uses key-value state and history only.
- **Recall semantics.** `recallAsset` changes status to `Recalled` and keeps the current custodian in `ownerMsp` so the ledger preserves who physically held the lot at recall time; all subsequent state-changing transactions reject recalled lots.
