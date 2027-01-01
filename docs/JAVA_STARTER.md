# Java Starter Kit

The **Java Starter Kit** tab in FabricLedger generates a runnable-by-design starter project for a Java 17/21 Hyperledger Fabric contract plus a Spring Boot 3.3 REST gateway. The generator lives in `src/data/javaTemplates.ts` (`buildJavaStarterFiles`); identifier validation and normalization live in `src/lib/identifiers.ts`. The generated bundle includes its own `README.md` with the same setup steps repeated below for convenient copy/paste.

**Verification status:** the generated starter was compile/build-checked during development. This workspace also ran a local Docker/WSL Hyperledger Fabric 2.5 network against it: on 2026-12-25 the initial live Spring Boot Gateway smoke test passed **61/61**; on 2027-01-01 the HTTP Basic auth/security/CRL build passed **67/67** (edge role denials, direct peer-CLI chaincode RBAC checks, negative endorsement-policy failover, plus separate CA identity create/revoke and CRL startup refusal); and later the same day the **JWT/PostgreSQL build passed 87/87** (login on all four APIs, refresh rotation, logout revocation, cross-API token/re-login rejection, edge role denials, direct chaincode RBAC, and full lot lifecycle). CA identity create/revoke + CRL startup refusal and negative endorsement-policy failover were **not** re-run after the JWT/PostgreSQL migration. Treat this as a validated local starter deployment, not production readiness. See [FABRIC_DEPLOYMENT.md](FABRIC_DEPLOYMENT.md) for the exact runbook and verified scope.

## 1. What the UI generates

Configuration fields in the tab (defaults in parentheses):

| Field | Default | Notes |
| --- | --- | --- |
| Java Package | `com.example.fabric` | Used for the chaincode and API package paths, Maven `groupId`, and Gradle `group`. The UI mirrors this value into `groupId`. |
| Channel Name | `supplychain-channel` | Written to `application.yml` as `fabric.channel-name`, to the generated README, and into network commands. |
| Chaincode ID | `supplychain-java` | `@Contract(name = ...)`, Gradle project name, `application.yml` `fabric.chaincode-name`, ZIP/file names, and README commands. |
| Java LTS Target | `Java 17` (toggle: Java 17 / Java 21) | Sets Gradle `JavaVersion.VERSION_17`/`VERSION_21` and Maven `<java.version>`. |

The file tree groups 15 files under three folders:

| Folder | Path in bundle | Purpose |
| --- | --- | --- |
| Chaincode (Java) | `chaincode/src/main/java/<pkgPath>/chaincode/Asset.java` | Ledger data type: `assetId`, `name`, `category`, `quantity`, `ownerMsp`, `status`, `location`, `temperatureC`, `minTempC`, `maxTempC`, `updatedAt` with Genson `@Property`/`@JsonProperty` annotations. |
| Chaincode (Java) | `chaincode/src/main/java/<pkgPath>/chaincode/SupplyChainContract.java` | Fabric Contract API class `@Contract(name = "<cc>")`, version `1.2.0`, attribute-based RBAC, six submit transactions, and three evaluate queries. |
| Chaincode (Java) | `chaincode/build.gradle` | Gradle 8 build: `java`, `application`, `com.gradleup.shadow` 8.3.11; `fabric-chaincode-shim:2.5.5`, `genson:1.6`; `mainClass = org.hyperledger.fabric.contract.ContractRouter`; shadow JAR named `chaincode.jar`; `installDist` layout. |
| Chaincode (Java) | `chaincode/settings.gradle` | `rootProject.name = '<cc>'` so `installDist` writes `build/install/<cc>`. |
| Spring Boot API | `api/src/main/java/<pkgPath>/api/FabricLedgerApiApplication.java` | `@SpringBootApplication` entry point. |
| Spring Boot API | `api/src/main/java/<pkgPath>/api/FabricGatewayConfig.java` | Builds the gRPC TLS channel and `Gateway`/`Contract` beans from the `fabric.*` properties using the Fabric Gateway SDK, and rejects startup if the configured API certificate is listed in the configured PEM CRL. |
| Spring Boot API | `api/src/main/java/<pkgPath>/api/JwtService.java` | Signs/validates HS256 JWT access tokens with the configured secret (minimum 32 UTF-8 bytes), issuer, subject, role, issue time, and expiry. |
| Spring Boot API | `api/src/main/java/<pkgPath>/api/AuthService.java` | PostgreSQL-backed login (bcrypt `app_users` checked against `APP_SECURITY_ROLE`), opaque refresh-token issuance/rotation hashed with SHA-256 in `refresh_tokens`, logout revocation, and transient auth error types. |
| Spring Boot API | `api/src/main/java/<pkgPath>/api/AuthController.java` | `POST /api/auth/login`, `/api/auth/refresh`, and `/api/auth/logout` endpoints returning JSON (logout `204`) and mapping auth failures to `401`. |
| Spring Boot API | `api/src/main/java/<pkgPath>/api/SecurityConfig.java` | Stateless JWT-only filter chain: public auth endpoints and `/error`, Bearer access-token validation (token role must match `APP_SECURITY_ROLE`), JSON `401`/`403` responses, and `@EnableMethodSecurity`. |
| Spring Boot API | `api/src/main/java/<pkgPath>/api/AssetController.java` | REST controller for all six writes and three reads with `@PreAuthorize` edge role checks, plus JSON error mapping. |
| Spring Boot API | `api/src/main/resources/application.yml` | Default PostgreSQL datasource, JWT issuer/secret/TTLs, peer, identity, TLS, CRL, channel, chaincode, and API role settings. |
| Spring Boot API | `api/src/main/resources/db/migration/V1__auth_schema.sql` | Flyway migration: creates `app_users` (bcrypt hashes) and `refresh_tokens` (SHA-256 hex hashes, expiry, revocation) and seeds the four local demo login users. |
| Spring Boot API | `api/pom.xml` | Maven build: Spring Boot parent 3.3.1, `spring-boot-starter-web`, `spring-boot-starter-security`, `spring-boot-starter-jdbc`, `postgresql` driver, `flyway-core` + `flyway-database-postgresql` 10.x, JJWT `0.12.6` (`jjwt-api`/`jjwt-impl`/`jjwt-jackson`), `fabric-gateway` 1.5.1, `grpc-netty-shaded` 1.63.0, `spring-boot-maven-plugin`; artifact `fabric-coldchain-api`, version `1.2.0`. |
| Overview | `README.md` | Prerequisites, CA registration for all four roles, identity lifecycle/revocation and governance, chaincode build/deploy, PostgreSQL/JWT API configuration, endpoints, curl examples, state-machine table, error codes, and limitations. |

`<pkgPath>` is the normalized package with dots replaced by `/` (for example `com/example/fabric`).

In the UI, the selected file is previewed with line numbers. **Copy** copies it to the clipboard; **Save File** downloads that single file; **Download All (15 files)** builds a client-side ZIP named `<chaincodeName>-starter.zip` whose entries live under `<chaincodeName>-starter/`. Copy falls back to an error toast if clipboard access is blocked. The full bundle is always regenerated from current values; the existing `README.md` inside the bundle is regenerated too, so the docs within the downloaded kit match the selected configuration.

## 2. Validation and normalization

The UI validates the raw values and blocks ZIP / Copy / Save File until all three identifier fields are valid. Invalid fields show red borders and one of these messages:

- `Invalid Java package. Example: com.example.fabric`
- `Invalid channel name. Example: supplychain-channel`
- `Invalid chaincode ID. Example: supplychain-java`

The validation alert reads "Fix the generator configuration before exporting." with the list of issues. While typing, the UI lowercases and strips disallowed characters (`Java Package`: `a-z0-9._`; `Channel Name`: `a-z0-9.-`; `Chaincode ID`: `a-z0-9_-`); on blur it normalizes the inputs. The preview pane always runs the normalized config through `buildJavaStarterFiles`.

### 2.1 Strict validators (`isValid*`)

| Validator | Accepts |
| --- | --- |
| `isValidJavaPackage` | Non-empty, dot-separated segments; each segment matches `/^[a-z][a-z0-9_]*$/` and is not a Java keyword (list includes `class`, `package`, `true`, `false`, `null`, `var`, `record`, `sealed`, `permits`, `yield`, etc.). No uppercase, `$`, digits-first segments, or empty segments. |
| `isValidChannelName` | Matches `/^[a-z][a-z0-9.-]*$/` and does not end in `.` or `-`. |
| `isValidChaincodeName` | Matches `/^[a-z][a-z0-9_-]*$/` and does not end in `-` or `_`. No dots. |

### 2.2 Normalizers (`normalize*`)

| Function | Behavior |
| --- | --- |
| `normalizeJavaPackage(raw, fallback = 'com.example.fabric')` | Trim and lowercase; split on `.`; per segment strip anything outside `[A-Za-z0-9_$]`; prefix `_` if it starts with a digit; append `_` if it is a Java keyword; drop empty segments; join with `.`; return `fallback` if nothing remains. Example: `Com.Example.Fabric` → `com.example.fabric`; `com.class.demo` → `com.class_.demo`; `123.Bad-Pkg!;rm -rf` → `_123.badpkgrm`. |
| `normalizeChannelName(raw, fallback = 'supplychain-channel')` | Trim/lowercase; drop characters outside `a-z0-9.-`; if the result does not start with `a-z`, prefix `ch-` (when non-empty); strip trailing `.`/`-`; use `fallback` if empty or still not matching `/^[a-z][a-z0-9.-]*$/`. Examples: `My Channel!` → `mychannel`; `123-chan` → `ch-123-chan`; `bad---` → `bad`. |
| `normalizeChaincodeName(raw, fallback = 'supplychain-java')` | Trim/lowercase; drop characters outside `a-z0-9_-`; prefix `cc-` when it does not start with `a-z`; strip trailing `-`/`_`; use `fallback` if empty or not matching `/^[a-z][a-z0-9_-]*$/`. Examples: `9 bad name` → `cc-9badname`; `bad---` → `bad`. |

`buildJavaStarterFiles(config)` normalizes again defensively before interpolation: `pkg = normalizeJavaPackage(config.packageName)`; `groupId = normalizeJavaPackage(config.groupId, pkg)`; `ch = normalizeChannelName(config.channelName)`; `cc = normalizeChaincodeName(config.chaincodeName)`; `javaVer = config.javaVersion === '21' ? '21' : '17'`. In the UI `groupId` is always set equal to the (normalized) package. Empty strings fall back to the defaults (`com.example.fabric`, `supplychain-channel`, `supplychain-java`). If you call the generator directly with a different valid `groupId`, it is normalized independently and falls back to the normalized package.

## 3. Chaincode contract (`SupplyChainContract.java`)

- Package `<pkg>.chaincode`; annotated `@Contract(name = "<cc>", info = @Info(title = "Role-Based Cold-Chain Contract", version = "1.2.0"))` and `@Default`. Implements `ContractInterface`; uses a `Genson` instance for JSON state.
- Hardcoded MSP constants: `ManufacturerMSP`, `LogisticsMSP`, `RetailerMSP`, `AuditorMSP`.
- `requireRole(ctx, expectedMsp, expectedRole)` reads `ctx.getClientIdentity().getMSPID()` and `getAttributeValue("role")` and throws `ChaincodeException(..., "ACCESS_DENIED_ROLE")` unless both match. `flagExcursion` performs its own combined identity check (LogisticsMSP + `role=logistics` or RetailerMSP + `role=retailer`).
- Input checks use `requireNonBlank` (`INVALID_ARGUMENT`), `requireFinite` on doubles (`INVALID_ARGUMENT`), and `quantity > 0` / `minTempC < maxTempC` (`INVALID_ARGUMENT` / `INVALID_TEMPERATURE_RANGE`). Category blank/missing defaults to `"General"` in `createAsset`.

### 3.1 Transactions and queries

| Method | Type | Parameters (after `Context ctx`) |
| --- | --- | --- |
| `createAsset` | SUBMIT | `assetId, name, category, int quantity, location, double temperatureC, double minTempC, double maxTempC` |
| `dispatchToCarrier` | SUBMIT | `assetId, location, double temperatureC` |
| `logCheckpoint` | SUBMIT | `assetId, location, double temperatureC` |
| `flagExcursion` | SUBMIT | `assetId, location, double temperatureC` |
| `confirmDelivery` | SUBMIT | `assetId, location, double temperatureC` |
| `recallAsset` | SUBMIT | `assetId, location` (location may be blank) |
| `readAsset` | EVALUATE | `assetId` |
| `getAllAssets` | EVALUATE | none; returns JSON array of visible assets |
| `getAssetHistory` | EVALUATE | `assetId`; returns JSON array of `{txId, timestamp, isDelete, value}` from `getHistoryForKey` |

All submit methods return the updated `Asset` (serialized by the Fabric contract framework). State is stored under key `assetId`. The `Asset` type contains only the fields listed in §1; history comes from Fabric's key-history query, not from a stored array.

### 3.2 Chaincode state machine

| Transaction | Caller | Allowed from | Result |
| --- | --- | --- | --- |
| `createAsset` | `ManufacturerMSP` + `role=manufacturer` | `assetId`, `name`, `location` non-blank; `quantity > 0`; finite temps; `minTempC < maxTempC`; lot ID does not exist | Owner `ManufacturerMSP`, status `Awaiting Pickup` |
| `dispatchToCarrier` | `ManufacturerMSP` + `role=manufacturer` | Not `Recalled`; owner `ManufacturerMSP`; status `Manufactured`, `Quality Verified`, or `Awaiting Pickup` | Owner `LogisticsMSP`, status `In Transit` |
| `logCheckpoint` | `LogisticsMSP` + `role=logistics` | Not `Recalled`; owner `LogisticsMSP`; status `In Transit` or `Excursion Flagged` | Owner unchanged; status `In Transit` if reading is in `[minTempC, maxTempC]`, else `Excursion Flagged`. Existing `Excursion Flagged` is sticky and never cleared by an in-range checkpoint. |
| `flagExcursion` | (`LogisticsMSP` + `role=logistics`) or (`RetailerMSP` + `role=retailer`) | Not `Recalled`, not `Delivered`, not already `Excursion Flagged`; owner `LogisticsMSP`; status `In Transit` | Owner unchanged, status `Excursion Flagged` |
| `confirmDelivery` | `RetailerMSP` + `role=retailer` | Not `Recalled`; not `Delivered` and not already owned by `RetailerMSP`; owner `LogisticsMSP`; status `In Transit` or `Excursion Flagged` | Owner `RetailerMSP`, status `Delivered` |
| `recallAsset` | `ManufacturerMSP` + `role=manufacturer` | Status is not already `Recalled` | Owner and temperature unchanged, status `Recalled` (terminal); blank location keeps the existing location |

Error codes thrown in `ChaincodeException`: `ACCESS_DENIED_ROLE`, `ACCESS_DENIED_OWNER`, `ASSET_NOT_FOUND`, `ASSET_EXISTS`, `INVALID_ARGUMENT`, `INVALID_TEMPERATURE_RANGE`, `INVALID_STATE`, `LOT_RECALLED`, `ALREADY_RECALLED`, `EXCURSION_ALREADY_FLAGGED`, `READ_FAILED`. The chaincode does not enforce an endorsement policy itself; that is set at deploy time (see §4).

### 3.3 Query visibility

- `getAllAssets` filters results with `isVisibleTo(callerMsp, callerRole, asset)`:
  - `role=auditor` or `AuditorMSP`, and `role=manufacturer` or `ManufacturerMSP` → all lots;
  - caller MSP equals `asset.ownerMsp` → visible;
  - `LogisticsMSP` + `role=logistics` → lots with status `Awaiting Pickup`;
  - `RetailerMSP` + `role=retailer` → lots owned by `LogisticsMSP` with status `In Transit` or `Excursion Flagged`;
  - otherwise not visible.
- `readAsset` and `getAssetHistory` apply **no** visibility filter: any enrolled channel identity can read any lot or its full history. Visibility filtering is a convenience, not a confidentiality boundary.

### 3.4 Simulator vs. Java chaincode differences

The rules are intentionally aligned, but the two implementations are separate code:

| Topic | Browser simulator | Generated Java chaincode |
| --- | --- | --- |
| Asset fields | Adds `originMsp`, `intendedRecipientMsp`, `batchNumber`, `unit`, `quantity` unit text, `version`, embedded `history` | 11 fields in `Asset`; history via `getHistoryForKey` |
| Blank category on create | Defaults to `Cold-Chain Biologics` | Defaults to `General` (the UI always sends a category) |
| Recall on lot not originating from the manufacturer | `ACCESS_DENIED_OWNER` via `originMsp` check | No origin field; the manufacturer role may recall any non-recalled lot |
| Already recalled on recall | `INVALID_STATE` | `ALREADY_RECALLED` |
| Recalled lot writes | Rejected via `ACCESS_DENIED_OWNER`/`INVALID_STATE` | Explicit `LOT_RECALLED`/`ALREADY_RECALLED` checks |
| Endorsement | Simulated in the browser with three peer toggles and three policies | Real Fabric ordering/endorsement; policy set by network, not chaincode |

## 4. Build and deploy the chaincode

### 4.1 Prerequisites (from the generated README)

- JDK 17 or 21 (`java -version`), Gradle 8.x (`gradle -version`), Maven 3.9+ (`mvn -version`).
- Docker Desktop (Linux engine) + WSL for the in-repo automated deployment (`fabric/network/up.sh`), **or** Docker Engine with Docker Compose plus Hyperledger Fabric 2.5 binaries (`peer`, `fabric-ca-client`, `configtxgen`, `osnadmin`) and `jq` on `PATH` for a manual deployment.
- A Fabric network on channel `<ch>` with four organizations whose MSP IDs are `ManufacturerMSP`, `LogisticsMSP`, `RetailerMSP`, and `AuditorMSP`. The chaincode hardcodes these IDs. The examples use domains `manufacturer.example.com`, `logistics.example.com`, `retailer.example.com`, `auditor.example.com`, and CAs `ca-manufacturer`, `ca-logistics`, `ca-retailer`, `ca-auditor`.
- The generated commands assume `fabric-samples` is cloned **inside the bundle root** (next to `chaincode/` and `api/`) and that the network was created with Fabric CAs (`-ca`), so each org has an admin MSP and CA TLS certificate on disk.

> Stock `fabric-samples/test-network` only defines `Org1MSP` and `Org2MSP`. To run this kit unchanged you must extend the network to four organizations with the MSP IDs above (or adapt the MSP constants in `SupplyChainContract.java`, the example domains/CA names/ports, and `application.yml`). CA ports `7054`, `8054`, `11054`, and `13054` are examples; substitute the ports your CA containers expose.

### 4.2 Register and enroll identities with `role` attributes

Each user certificate must carry `role=<role>` embedded as an X.509 attribute (`:ecert`). The chaincode reads it via `ClientIdentity.getAttributeValue("role")`.

| Role | Identity / secret | CA name / example URL | Certificate attribute | Example MSP directory under `organizations/peerOrganizations/` |
| --- | --- | --- | --- | --- |
| Manufacturer | `elena` / `elena-pw` | `ca-manufacturer` / `https://localhost:7054` | `role=manufacturer:ecert` | `manufacturer.example.com/users/elena@manufacturer.example.com/msp` |
| Logistics | `marcus` / `marcus-pw` | `ca-logistics` / `https://localhost:8054` | `role=logistics:ecert` | `logistics.example.com/users/marcus@logistics.example.com/msp` |
| Retailer | `priya` / `priya-pw` | `ca-retailer` / `https://localhost:11054` | `role=retailer:ecert` | `retailer.example.com/users/priya@retailer.example.com/msp` |
| Auditor | `david` / `david-pw` | `ca-auditor` / `https://localhost:13054` | `role=auditor:ecert` | `auditor.example.com/users/david@auditor.example.com/msp` |

Representative flow for one identity (run from the bundle root once the CAs are running):

```bash
export PATH="$PWD/fabric-samples/bin:$PATH"
export ORG_ROOT="$PWD/fabric-samples/test-network/organizations/peerOrganizations"

# Manufacturer: Elena (role=manufacturer)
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
```

Repeat the same pattern for Marcus, Priya, and David using the table values; the complete four-role script is in the generated bundle's `README.md` (§2). The final `mv` commands produce the exact certificate and key filenames expected by the default `application.yml`. The `role` attribute is baked into the certificate at enrollment and cannot be changed afterwards; protect CA admin credentials because anyone who can register at the CA can mint a certificate with any role attribute.

### 4.3 Build and deploy

```bash
cd chaincode
gradle wrapper --gradle-version 8.10.2   # once: creates ./gradlew, which test-network's packageCC.sh expects
./gradlew shadowJar                      # build/libs/chaincode.jar (Main-Class: ContractRouter)
./gradlew installDist                    # build/install/<cc> used by deployCC
cd ..

cd fabric-samples/test-network
./network.sh up createChannel -c <ch> -ca
./network.sh deployCC -c <ch> -ccn <cc> -ccp ../../chaincode -ccl java
```

- `build.gradle` uses the maintained `com.gradleup.shadow` plugin (8.3.11 for Gradle 8) and sets `mainClass = org.hyperledger.fabric.contract.ContractRouter`.
- `settings.gradle` pins the Gradle project name to `<cc>`, so `installDist` writes `chaincode/build/install/<cc>`, the directory `fabric-samples/test-network/scripts/packageCC.sh` packages for `-ccp ../../chaincode -ccl java`.
- No chaincode unit tests are bundled; the generated README says the chaincode is exercised through the Gateway API.
- **With a four-org network wired into test-network's scripts** (ManufacturerMSP, LogisticsMSP, and RetailerMSP as endorsing peers; AuditorMSP as read-only member), use the `deployCC` command above.
- **On any other Fabric network**, run the equivalent `peer lifecycle chaincode` package/install/approve/commit steps for all four MSPs on channel `<ch>`, chaincode name `<cc>`, version `1.2.0`, sequence `1`. Use an endorsement policy that requires the three endorsing orgs, for example `AND('ManufacturerMSP.peer','LogisticsMSP.peer','RetailerMSP.peer')`, or `MAJORITY` for looser development setups.

Replace `<ch>` and `<cc>` with the channel and chaincode names you configured (defaults: `supplychain-channel`, `supplychain-java`). The generated `application.yml` and README contain the resolved names.

## 5. Configure and run the Spring Boot API

### 5.1 `application.yml` defaults and environment overrides

```yaml
server:
  port: 8080

spring:
  datasource:
    url: jdbc:postgresql://localhost:5432/fabricledger_auth
    username: fabricledger
    password: fabricledger

fabric:
  msp-id: ManufacturerMSP
  peer-endpoint: localhost:7051
  override-auth: peer0.manufacturer.example.com
  tls-cert-path: ../fabric-samples/test-network/organizations/peerOrganizations/manufacturer.example.com/peers/peer0.manufacturer.example.com/tls/ca.crt
  user-cert-path: ../fabric-samples/test-network/organizations/peerOrganizations/manufacturer.example.com/users/elena@manufacturer.example.com/msp/signcerts/elena@manufacturer.example.com-cert.pem
  private-key-path: ../fabric-samples/test-network/organizations/peerOrganizations/manufacturer.example.com/users/elena@manufacturer.example.com/msp/keystore/priv_sk
  crl-path: ''
  channel-name: <ch>
  chaincode-name: <cc>

app:
  security:
    role: manufacturer
    jwt:
      secret: "fabricledger-demo-jwt-secret-change-me-0123456789abcdef"
      issuer: fabricledger
      access-token-seconds: 900
      refresh-token-seconds: 604800
```

- Defaults act as `ManufacturerMSP` / Elena (`role=manufacturer`). Login users live in PostgreSQL (Flyway migration creates `app_users` with bcrypt hashes and `refresh_tokens` with SHA-256 hashes). The seed includes demo users `elena / elena-pw` (`manufacturer`), `marcus / marcus-pw` (`logistics`), `priya / priya-pw` (`retailer`), and `david / david-pw` (`auditor`); replace or remove them and change the demo datasource password/JWT secret before any non-local use.
- A PostgreSQL database must be reachable at `spring.datasource.*` before startup; Flyway runs `db/migration/V1__auth_schema.sql`. The generated README's local Docker network sets these via env; outside it start PostgreSQL (database/user/password `fabricledger_auth` / `fabricledger` / `fabricledger`) or override `SPRING_DATASOURCE_*`.
- Paths are resolved relative to the `api/` directory when running `mvn spring-boot:run` there.
- `FabricGatewayConfig` binds the `fabric.*` `@Value` properties and builds: a gRPC TLS channel with `trustManager(tls-cert-path)`, `overrideAuthority(override-auth)`, 5 s evaluate deadline, 15 s endorse deadline; an `X509Identity(mspId, userCert)` with `Signers.newPrivateKeySigner(key)` from the PEM files; and `gateway.getNetwork(channelName).getContract(chaincodeName)`. When `crl-path` is non-blank, startup fails if that PEM CRL file is missing or lists `user-cert-path` as revoked. Leave `crl-path` empty to disable the local check.
- `JwtService` binds `app.security.jwt.*`: `secret` (HS256, must be at least 32 UTF-8 bytes or startup fails), `issuer`, `access-token-seconds` (default 900), and `refresh-token-seconds` (default 604800). Access tokens carry `iss`, `sub` (username), `role`, `iat`, and `exp`.
- `SecurityConfig` binds `app.security.role` (`manufacturer`, `logistics`, `retailer`, or `auditor`). Only users whose `app_users.app_role` equals that role can log in or refresh at this API process, and only tokens whose `role` claim equals it are accepted. Cross-API login/token/refresh attempts return `401`.
- Every property can be overridden with environment variables via Spring relaxed binding: `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD`, `FABRIC_MSP_ID`, `FABRIC_PEER_ENDPOINT`, `FABRIC_OVERRIDE_AUTH`, `FABRIC_TLS_CERT_PATH`, `FABRIC_USER_CERT_PATH`, `FABRIC_PRIVATE_KEY_PATH`, `FABRIC_CRL_PATH`, `FABRIC_CHANNEL_NAME`, `FABRIC_CHAINCODE_NAME`, `APP_SECURITY_ROLE`, `APP_SECURITY_JWT_SECRET`, `APP_SECURITY_JWT_ISSUER`, `APP_SECURITY_JWT_ACCESS_TOKEN_SECONDS`, `APP_SECURITY_JWT_REFRESH_TOKEN_SECONDS`, and `SERVER_PORT`.

Start the API:

```bash
cd api
mvn spring-boot:run
# or build an executable boot JAR and run it:
mvn -DskipTests package && java -jar target/fabric-coldchain-api-1.2.0.jar
```

One API process authenticates as exactly one Fabric identity and accepts only matching-role JWT logins/tokens. To act as another role, start another instance on a different port with that user's MSP, peer endpoint, TLS hostname override, certificate, key, and `APP_SECURITY_ROLE` (all instances may share the same PostgreSQL database and `APP_SECURITY_JWT_SECRET`). Example — LogisticsMSP / Marcus on port 8081:

```bash
export SERVER_PORT=8081
export FABRIC_MSP_ID=LogisticsMSP
export FABRIC_PEER_ENDPOINT=localhost:9051
export FABRIC_OVERRIDE_AUTH=peer0.logistics.example.com
export FABRIC_USER_CERT_PATH="../fabric-samples/test-network/organizations/peerOrganizations/logistics.example.com/users/marcus@logistics.example.com/msp/signcerts/marcus@logistics.example.com-cert.pem"
export FABRIC_PRIVATE_KEY_PATH="../fabric-samples/test-network/organizations/peerOrganizations/logistics.example.com/users/marcus@logistics.example.com/msp/keystore/priv_sk"
export FABRIC_CRL_PATH="../fabric-samples/test-network/organizations/peerOrganizations/logistics.example.com/msp/crls/crl.pem"
export APP_SECURITY_ROLE=logistics
export APP_SECURITY_JWT_SECRET="fabricledger-demo-jwt-secret-change-me-0123456789abcdef"
cd api && mvn spring-boot:run
```

| Role | MSP ID | Peer endpoint | override-auth | Certificate attribute | Demo login (seeded) |
| --- | --- | --- | --- | --- | --- |
| Manufacturer | `ManufacturerMSP` | `localhost:7051` | `peer0.manufacturer.example.com` | `role=manufacturer` | `elena / elena-pw` |
| Logistics | `LogisticsMSP` | `localhost:9051` | `peer0.logistics.example.com` | `role=logistics` | `marcus / marcus-pw` |
| Retailer | `RetailerMSP` | `localhost:11051` | `peer0.retailer.example.com` | `role=retailer` | `priya / priya-pw` |
| Auditor | `AuditorMSP` | `localhost:13051` | `peer0.auditor.example.com` | `role=auditor` | `david / david-pw` |

For the Retailer instance set the cert/key paths to `priya@retailer.example.com` and `APP_SECURITY_ROLE=retailer`; for the Auditor instance use `david@auditor.example.com` and `APP_SECURITY_ROLE=auditor`. The Auditor identity is read-only: submit endpoints return HTTP 403 at the API edge (`ACCESS_DENIED_ROLE`) before reaching the chaincode, and the chaincode independently rejects the `auditor` role for every write transaction. To add or change users, insert/update `app_users` rows (bcrypt hashes) with the matching `app_role`; to revoke refresh tokens, set `refresh_tokens.revoked_at` or call logout. Already-issued stateless access tokens stay valid until `exp` unless `APP_SECURITY_JWT_SECRET` is rotated across all instances.

### 5.2 REST endpoints

Base URL: `http://localhost:8080` (or `SERVER_PORT`). Every endpoint produces JSON. `POST /api/auth/login`, `/api/auth/refresh`, and `/api/auth/logout` are public; every other endpoint requires `Authorization: Bearer <access-token>` minted by that API process (Bearer + `WWW-Authenticate: Bearer realm="FabricLedger"` on failure). Successful writes return the updated lot JSON (create returns HTTP 201; other writes return 200); reads return chaincode JSON. Write endpoints also enforce an edge app-role check (`@PreAuthorize`) mirroring the chaincode role before calling the Gateway; the chaincode still enforces MSP ID + X.509 `role`.

| Method | Path | Chaincode transaction | Required identity | Request body |
| --- | --- | --- | --- | --- |
| POST | `/api/auth/login` | none (PostgreSQL `app_users`) | public; user `app_role` must equal `APP_SECURITY_ROLE` | `{"username","password"}` |
| POST | `/api/auth/refresh` | none (PostgreSQL `refresh_tokens`) | public; presented refresh token must be active and match this API role | `{"refreshToken"}` |
| POST | `/api/auth/logout` | none (revokes refresh token) | public; unknown tokens still return `204` | `{"refreshToken"}` |
| GET | `/api/shipments` | `getAllAssets` | Any authenticated JWT role (filtered by role/MSP) | none |
| GET | `/api/shipments/{id}` | `readAsset` | Any authenticated JWT role | none |
| GET | `/api/shipments/{id}/history` | `getAssetHistory` | Any authenticated JWT role | none |
| POST | `/api/shipments` | `createAsset` | `manufacturer` JWT + `ManufacturerMSP` + `role=manufacturer` | `{"assetId","name","category","quantity","location","temperatureC","minTempC","maxTempC"}` |
| POST | `/api/shipments/{id}/dispatch` | `dispatchToCarrier` | `manufacturer` JWT + `ManufacturerMSP` + `role=manufacturer` | `{"location","temperatureC"}` |
| POST | `/api/shipments/{id}/checkpoint` | `logCheckpoint` | `logistics` JWT + `LogisticsMSP` + `role=logistics` | `{"location","temperatureC"}` |
| POST | `/api/shipments/{id}/flag-excursion` | `flagExcursion` | `logistics` or `retailer` JWT + matching Fabric identity (LogisticsMSP in custody **or** RetailerMSP inbound) | `{"location","temperatureC"}` |
| POST | `/api/shipments/{id}/deliver` | `confirmDelivery` | `retailer` JWT + `RetailerMSP` + `role=retailer` | `{"location","temperatureC"}` |
| POST | `/api/shipments/{id}/recall` | `recallAsset` | `manufacturer` JWT + `ManufacturerMSP` + `role=manufacturer` | optional `{"location"}`; blank keeps current location |

Login response: `{"accessToken","refreshToken","tokenType":"Bearer","expiresIn":900,"role","username"}`. Refresh response has the same shape with a rotated refresh token; the presented refresh token is revoked transactionally. Logout returns `204`.

Curried flow across three API instances (`$MFG` on 8080, `$LOG` on 8081, `$RET` on 8082) using the demo seeded logins `elena / elena-pw`, `marcus / marcus-pw`, `priya / priya-pw`:

```bash
# Login on each API and capture the access token (jq required for parsing).
login() {
  curl -sS -X POST "$1/api/auth/login" -H 'Content-Type: application/json' \
    -d "{\"username\":\"$2\",\"password\":\"$3\"}" | jq -r .accessToken
}
MFG_TOKEN=$(login "$MFG" elena elena-pw)
LOG_TOKEN=$(login "$LOG" marcus marcus-pw)
RET_TOKEN=$(login "$RET" priya priya-pw)

# Unauthenticated calls are rejected with HTTP 401.
curl -sS -i "$MFG/api/shipments"

# 1. Manufacturer creates
curl -sS -X POST "$MFG/api/shipments" -H "Authorization: Bearer $MFG_TOKEN" -H 'Content-Type: application/json' -d '{
  "assetId": "LOT-2026-0201", "name": "Insulin Vial Crate B1", "category": "Cold-Chain Biologics",
  "quantity": 1200, "location": "Basel Cold Vault 3",
  "temperatureC": 3.8, "minTempC": 2.0, "maxTempC": 8.0
}'
# 2. Manufacturer dispatches -> LogisticsMSP / In Transit
curl -sS -X POST "$MFG/api/shipments/LOT-2026-0201/dispatch" -H "Authorization: Bearer $MFG_TOKEN" -H 'Content-Type: application/json' \
  -d '{"location":"Basel Loading Dock 3","temperatureC":4.1}'
# 3. Logistics logs an in-range checkpoint (stays In Transit; out-of-range auto-flags)
curl -sS -X POST "$LOG/api/shipments/LOT-2026-0201/checkpoint" -H "Authorization: Bearer $LOG_TOKEN" -H 'Content-Type: application/json' \
  -d '{"location":"Gotthard Freight Corridor","temperatureC":3.4}'
# 4. Logistics (or inbound Retailer) flags an excursion -> Excursion Flagged
curl -sS -X POST "$LOG/api/shipments/LOT-2026-0201/flag-excursion" -H "Authorization: Bearer $LOG_TOKEN" -H 'Content-Type: application/json' \
  -d '{"location":"Frankfurt Air Cargo Bay 2","temperatureC":9.4}'
# 5. Retailer confirms delivery -> RetailerMSP / Delivered
curl -sS -X POST "$RET/api/shipments/LOT-2026-0201/deliver" -H "Authorization: Bearer $RET_TOKEN" -H 'Content-Type: application/json' \
  -d '{"location":"Zurich Central Depot","temperatureC":5.2}'
# 6. Manufacturer recalls -> Recalled (owner and temperature kept)
curl -sS -X POST "$MFG/api/shipments/LOT-2026-0201/recall" -H "Authorization: Bearer $MFG_TOKEN" -H 'Content-Type: application/json' \
  -d '{"location":"Basel Plant A"}'
# Reads (any authenticated JWT role)
curl -sS -H "Authorization: Bearer $MFG_TOKEN" "$MFG/api/shipments"
curl -sS -H "Authorization: Bearer $MFG_TOKEN" "$MFG/api/shipments/LOT-2026-0201"
curl -sS -H "Authorization: Bearer $MFG_TOKEN" "$MFG/api/shipments/LOT-2026-0201/history"
# Refresh rotates the pair; logout revokes the refresh token (204).
PAIR=$(curl -sS -X POST "$MFG/api/auth/login" -H 'Content-Type: application/json' \
  -d '{"username":"elena","password":"elena-pw"}')
REFRESH=$(echo "$PAIR" | jq -r .refreshToken)
curl -sS -X POST "$MFG/api/auth/refresh" -H 'Content-Type: application/json' \
  -d "{\"refreshToken\":\"$REFRESH\"}" | jq -r .accessToken
curl -sS -i -X POST "$MFG/api/auth/logout" -H 'Content-Type: application/json' \
  -d "{\"refreshToken\":\"$REFRESH\"}"
```

The generated README also includes the full example session.

### 5.3 Error mapping

All error responses are JSON `{"status": <http>, "error": "<reason>", "message": "<text>"}`:

- Missing/malformed/expired/wrong-API Bearer token → **401** with `WWW-Authenticate: Bearer realm="FabricLedger"` and message `Authentication required: send a valid Bearer access token.`
- Bad login (wrong password, unknown user, disabled user, or user whose `app_role` does not match this API) → **401** with `Invalid username or password for this API role.`
- Bad/rotated/reused/expired/wrong-API refresh token → **401** with `Invalid or expired refresh token.`
- Authenticated but app role not allowed for the endpoint (`@PreAuthorize`) → **403** with message containing `ACCESS_DENIED_ROLE`
- Chaincode rejections are mapped from `GatewayException`:
  - `ASSET_NOT_FOUND` / `Lot not found` → **404**
  - `ACCESS_DENIED` (covers `ACCESS_DENIED_ROLE` and `ACCESS_DENIED_OWNER`), `requires ManufacturerMSP` / `LogisticsMSP` / `RetailerMSP`, `flagExcursion requires LogisticsMSP` → **403**
  - `ASSET_EXISTS` / `Lot already exists`, `ALREADY_RECALLED` / `already recalled`, `EXCURSION_ALREADY_FLAGGED` / `already flagged as an excursion`, `LOT_RECALLED` / `Recalled lot cannot`, `Delivery has already been confirmed` → **409**
  - Anything else from `GatewayException` (including gateway/endorsement transport errors) → **400**
- `CommitException` (for example an MVCC read conflict) → **409** with `"Transaction commit failed: <message>"`

The handler inspects the top-level `GatewayException` message plus its details to choose the bucket. When details exist, `message` is the chaincode detail messages joined with `" | "`; otherwise it is the top-level message.

## 6. Security and limitations of the starter

- **Development starter, not production-hardened.** The REST API requires JWT Bearer tokens from PostgreSQL users (login/refresh/logout) and edge role checks, but it serves plain HTTP (passwords and tokens travel in clear text), ships demo PostgreSQL credentials, demo login users, and a shared demo HS256 JWT secret, has no CORS policy or rate limiting, does not revoke stateless access tokens before expiry, has no refresh-token reuse detection beyond rotation rejection, and signs every transaction with one local PEM private key. Do not expose it to untrusted networks.
- **Identity lifecycle and governance.** There is no ledger super-admin; chaincode recognizes only the four business roles. Use Fabric CA registration with `role=<role>:ecert` to issue identities, and CA admin credentials for identity lifecycle operations. To offboard, revoke the identity at the CA, regenerate the CRL, restart the API with `FABRIC_CRL_PATH` pointing at the new CRL (it then refuses to start with the revoked cert), and disable/delete or rotate the caller's `app_users` row and revoke its `refresh_tokens` rows in PostgreSQL; already-issued access tokens remain valid until expiry unless the JWT secret is rotated. For on-chain peer rejection, add the updated CRL to the org's channel MSP configuration (not automated by the starter README).
- **RBAC trusts the CA.** Chaincode enforcement is MSP ID + `role` certificate attribute; CA registration policy and admin credential protection are part of the security boundary. Role attributes are fixed at enrollment. The demo CA admin password in `fabric/network/compose.yaml` is not a secret-management pattern.
- **Single identity per API process.** Run separate instances (different ports/config) for different roles; a Manufacturer-configured process cannot perform Logistics or Retailer transactions. JWT + PostgreSQL is still a local stand-in for OAuth2/OIDC or mTLS at a TLS-terminating ingress; use strong per-environment JWT/database secrets.
- **Four-org topology required.** MSP IDs are hardcoded; stock two-org `test-network` must be adapted, including endorsement policy and deploying/approving chaincode on the participating orgs.
- **Reads are open.** `readAsset` and `getAssetHistory` are callable by any enrolled channel identity; `getAllAssets` filtering is convenience, not confidentiality. Use private data collections if confidentiality between orgs is needed.
- **Scale.** `getAllAssets` is a full range query and `getAssetHistory` reads full key history; add pagination/caching and CouchDB indexes for large ledgers. CouchDB is optional because the chaincode uses key-value state and history only.
- **Recall semantics.** `recallAsset` changes status to `Recalled` and keeps the current custodian in `ownerMsp` and the last temperature, so the ledger preserves who physically held the lot at recall time; subsequent state-changing transactions reject recalled lots.
- **Local live test scope (2027-01-01).** A local Docker/WSL four-org Fabric 2.5 network was deployed. The later JWT/PostgreSQL build passed the live API smoke test **87/87** (login on all four APIs, refresh rotation, logout revocation, cross-API token/re-login rejection, edge-role checks, direct chaincode RBAC checks, full lifecycle). CA identity create/revoke + CRL startup refusal and negative endorsement-policy failover (stopping an endorsing peer fails writes, reads continue, restart recovers) were verified earlier the same day on the pre-JWT HTTP Basic build (67/67) and were not re-run after the JWT/PostgreSQL migration. Peer rejection via channel MSP CRL propagation, remote/multi-host deployments, and production hardening were not validated. Validate CA enrollment, deployment, endorsements, and Gateway connectivity in your own environment before relying on it beyond that scope.
