import { CodeFile, JavaProjectConfig } from '../types/fabric';
import {
  normalizeChaincodeName,
  normalizeChannelName,
  normalizeJavaPackage,
} from '../lib/identifiers';

export function buildJavaStarterFiles(config: JavaProjectConfig): CodeFile[] {
  // Normalize inside the generator as well as in the UI so every emitted Java package,
  // Maven coordinate, Fabric channel and chaincode ID is valid and injection-safe.
  const pkg = normalizeJavaPackage(config.packageName);
  const pkgPath = pkg.replace(/\./g, '/');
  const groupId = normalizeJavaPackage(config.groupId, pkg);
  const ch = normalizeChannelName(config.channelName);
  const cc = normalizeChaincodeName(config.chaincodeName);
  const javaVer = config.javaVersion === '21' ? '21' : '17';

  return [
    {
      path: `chaincode/src/main/java/${pkgPath}/chaincode/Asset.java`,
      name: 'Asset.java',
      folder: 'Chaincode (Java)',
      language: 'java',
      description: 'Cold-chain shipment model with temperature thresholds stored on the ledger.',
      content: `package ${pkg}.chaincode;

import com.owlike.genson.annotation.JsonProperty;
import org.hyperledger.fabric.contract.annotation.DataType;
import org.hyperledger.fabric.contract.annotation.Property;

import java.util.Objects;

@DataType()
public final class Asset {

    @Property() private final String assetId;
    @Property() private final String name;
    @Property() private final String category;
    @Property() private final int quantity;
    @Property() private final String ownerMsp;
    @Property() private final String status;
    @Property() private final String location;
    @Property() private final double temperatureC;
    @Property() private final double minTempC;
    @Property() private final double maxTempC;
    @Property() private final String updatedAt;

    public Asset(
            @JsonProperty("assetId") final String assetId,
            @JsonProperty("name") final String name,
            @JsonProperty("category") final String category,
            @JsonProperty("quantity") final int quantity,
            @JsonProperty("ownerMsp") final String ownerMsp,
            @JsonProperty("status") final String status,
            @JsonProperty("location") final String location,
            @JsonProperty("temperatureC") final double temperatureC,
            @JsonProperty("minTempC") final double minTempC,
            @JsonProperty("maxTempC") final double maxTempC,
            @JsonProperty("updatedAt") final String updatedAt) {
        this.assetId = assetId;
        this.name = name;
        this.category = category;
        this.quantity = quantity;
        this.ownerMsp = ownerMsp;
        this.status = status;
        this.location = location;
        this.temperatureC = temperatureC;
        this.minTempC = minTempC;
        this.maxTempC = maxTempC;
        this.updatedAt = updatedAt;
    }

    public String getAssetId() { return assetId; }
    public String getName() { return name; }
    public String getCategory() { return category; }
    public int getQuantity() { return quantity; }
    public String getOwnerMsp() { return ownerMsp; }
    public String getStatus() { return status; }
    public String getLocation() { return location; }
    public double getTemperatureC() { return temperatureC; }
    public double getMinTempC() { return minTempC; }
    public double getMaxTempC() { return maxTempC; }
    public String getUpdatedAt() { return updatedAt; }

    @Override
    public boolean equals(final Object obj) {
        if (this == obj) return true;
        if (!(obj instanceof Asset other)) return false;
        return Objects.equals(assetId, other.assetId)
                && Objects.equals(ownerMsp, other.ownerMsp)
                && Objects.equals(status, other.status)
                && Double.compare(temperatureC, other.temperatureC) == 0;
    }

    @Override
    public int hashCode() {
        return Objects.hash(assetId, ownerMsp, status, temperatureC);
    }
}
`,
    },
    {
      path: `chaincode/src/main/java/${pkgPath}/chaincode/SupplyChainContract.java`,
      name: 'SupplyChainContract.java',
      folder: 'Chaincode (Java)',
      language: 'java',
      description: 'Attribute-based RBAC contract checking MSPID, X.509 role, custody, and state for all six actions.',
      content: `package ${pkg}.chaincode;

import com.owlike.genson.Genson;
import org.hyperledger.fabric.contract.ClientIdentity;
import org.hyperledger.fabric.contract.Context;
import org.hyperledger.fabric.contract.ContractInterface;
import org.hyperledger.fabric.contract.annotation.Contract;
import org.hyperledger.fabric.contract.annotation.Default;
import org.hyperledger.fabric.contract.annotation.Info;
import org.hyperledger.fabric.contract.annotation.Transaction;
import org.hyperledger.fabric.shim.ChaincodeException;
import org.hyperledger.fabric.shim.ledger.KeyModification;
import org.hyperledger.fabric.shim.ledger.KeyValue;
import org.hyperledger.fabric.shim.ledger.QueryResultsIterator;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Contract(
    name = "${cc}",
    info = @Info(
        title = "Role-Based Cold-Chain Contract",
        description = "Enforces X.509 MSP + role attributes for manufacturer, logistics, retailer, and auditor.",
        version = "1.2.0"
    )
)
@Default
public final class SupplyChainContract implements ContractInterface {

    public static final String MANUFACTURER_MSP = "ManufacturerMSP";
    public static final String LOGISTICS_MSP = "LogisticsMSP";
    public static final String RETAILER_MSP = "RetailerMSP";
    public static final String AUDITOR_MSP = "AuditorMSP";

    public static final String ROLE_MANUFACTURER = "manufacturer";
    public static final String ROLE_LOGISTICS = "logistics";
    public static final String ROLE_RETAILER = "retailer";
    public static final String ROLE_AUDITOR = "auditor";

    public static final String STATUS_MANUFACTURED = "Manufactured";
    public static final String STATUS_QUALITY_VERIFIED = "Quality Verified";
    public static final String STATUS_AWAITING_PICKUP = "Awaiting Pickup";
    public static final String STATUS_IN_TRANSIT = "In Transit";
    public static final String STATUS_EXCURSION_FLAGGED = "Excursion Flagged";
    public static final String STATUS_DELIVERED = "Delivered";
    public static final String STATUS_RECALLED = "Recalled";

    private final Genson genson = new Genson();

    @Transaction(intent = Transaction.TYPE.SUBMIT)
    public Asset createAsset(
            final Context ctx,
            final String assetId,
            final String name,
            final String category,
            final int quantity,
            final String location,
            final double temperatureC,
            final double minTempC,
            final double maxTempC) {

        requireRole(ctx, MANUFACTURER_MSP, ROLE_MANUFACTURER);
        final String lotId = requireNonBlank(assetId, "assetId");
        final String lotName = requireNonBlank(name, "name");
        final String lotLocation = requireNonBlank(location, "location");
        final String lotCategory = (category == null || category.isBlank()) ? "General" : category.trim();

        if (quantity <= 0) {
            throw new ChaincodeException("quantity must be greater than zero", "INVALID_ARGUMENT");
        }
        requireFinite(temperatureC, "temperatureC");
        requireFinite(minTempC, "minTempC");
        requireFinite(maxTempC, "maxTempC");
        if (minTempC >= maxTempC) {
            throw new ChaincodeException(
                "minTempC (" + minTempC + ") must be lower than maxTempC (" + maxTempC + ")",
                "INVALID_TEMPERATURE_RANGE"
            );
        }
        if (assetExists(ctx, lotId)) {
            throw new ChaincodeException("Lot already exists: " + lotId, "ASSET_EXISTS");
        }

        Asset asset = new Asset(
            lotId, lotName, lotCategory, quantity, MANUFACTURER_MSP,
            STATUS_AWAITING_PICKUP, lotLocation, temperatureC, minTempC, maxTempC,
            ctx.getStub().getTxTimestamp().toString()
        );
        ctx.getStub().putStringState(lotId, genson.serialize(asset));
        return asset;
    }

    @Transaction(intent = Transaction.TYPE.SUBMIT)
    public Asset dispatchToCarrier(
            final Context ctx,
            final String assetId,
            final String location,
            final double temperatureC) {

        requireRole(ctx, MANUFACTURER_MSP, ROLE_MANUFACTURER);
        final String lotId = requireNonBlank(assetId, "assetId");
        final String nextLocation = requireNonBlank(location, "location");
        requireFinite(temperatureC, "temperatureC");

        Asset existing = readAsset(ctx, lotId);
        if (STATUS_RECALLED.equals(existing.getStatus())) {
            throw new ChaincodeException("Recalled lot cannot be dispatched: " + lotId, "LOT_RECALLED");
        }
        if (!MANUFACTURER_MSP.equals(existing.getOwnerMsp())) {
            throw new ChaincodeException(
                "ACCESS_DENIED_OWNER: dispatch requires custody at ManufacturerMSP (current owner: "
                    + existing.getOwnerMsp() + ")",
                "ACCESS_DENIED_OWNER"
            );
        }
        final String status = existing.getStatus();
        if (!STATUS_MANUFACTURED.equals(status)
                && !STATUS_QUALITY_VERIFIED.equals(status)
                && !STATUS_AWAITING_PICKUP.equals(status)) {
            throw new ChaincodeException(
                "Only staged lots (Manufactured, Quality Verified, Awaiting Pickup) can be dispatched (current status: "
                    + status + ")",
                "INVALID_STATE"
            );
        }

        Asset updated = new Asset(
            existing.getAssetId(), existing.getName(), existing.getCategory(),
            existing.getQuantity(), LOGISTICS_MSP, STATUS_IN_TRANSIT, nextLocation,
            temperatureC, existing.getMinTempC(), existing.getMaxTempC(),
            ctx.getStub().getTxTimestamp().toString()
        );
        ctx.getStub().putStringState(lotId, genson.serialize(updated));
        return updated;
    }

    @Transaction(intent = Transaction.TYPE.SUBMIT)
    public Asset logCheckpoint(
            final Context ctx,
            final String assetId,
            final String location,
            final double temperatureC) {

        requireRole(ctx, LOGISTICS_MSP, ROLE_LOGISTICS);
        final String lotId = requireNonBlank(assetId, "assetId");
        final String nextLocation = requireNonBlank(location, "location");
        requireFinite(temperatureC, "temperatureC");

        Asset existing = readAsset(ctx, lotId);
        final String currentStatus = existing.getStatus();
        if (STATUS_RECALLED.equals(currentStatus)) {
            throw new ChaincodeException("Recalled lot cannot receive checkpoints: " + lotId, "LOT_RECALLED");
        }
        if (!LOGISTICS_MSP.equals(existing.getOwnerMsp())) {
            throw new ChaincodeException(
                "ACCESS_DENIED_OWNER: lot is not in LogisticsMSP custody (current owner: "
                    + existing.getOwnerMsp() + ")",
                "ACCESS_DENIED_OWNER"
            );
        }
        if (!STATUS_IN_TRANSIT.equals(currentStatus) && !STATUS_EXCURSION_FLAGGED.equals(currentStatus)) {
            throw new ChaincodeException(
                "Checkpoints are only allowed on In Transit or Excursion Flagged lots (current status: "
                    + currentStatus + ")",
                "INVALID_STATE"
            );
        }

        boolean breached = temperatureC < existing.getMinTempC() || temperatureC > existing.getMaxTempC();
        // An existing excursion flag is sticky: a normal in-range checkpoint must never clear it.
        final String nextStatus = (STATUS_EXCURSION_FLAGGED.equals(currentStatus) || breached)
            ? STATUS_EXCURSION_FLAGGED
            : STATUS_IN_TRANSIT;

        Asset updated = new Asset(
            existing.getAssetId(), existing.getName(), existing.getCategory(),
            existing.getQuantity(), existing.getOwnerMsp(), nextStatus, nextLocation,
            temperatureC, existing.getMinTempC(), existing.getMaxTempC(),
            ctx.getStub().getTxTimestamp().toString()
        );
        ctx.getStub().putStringState(lotId, genson.serialize(updated));
        return updated;
    }

    @Transaction(intent = Transaction.TYPE.SUBMIT)
    public Asset flagExcursion(
            final Context ctx,
            final String assetId,
            final String location,
            final double temperatureC) {

        ClientIdentity identity = ctx.getClientIdentity();
        final String callerMsp = identity.getMSPID();
        final String callerRole = identity.getAttributeValue("role");

        final boolean logisticsCaller = LOGISTICS_MSP.equals(callerMsp) && ROLE_LOGISTICS.equals(callerRole);
        final boolean retailerCaller = RETAILER_MSP.equals(callerMsp) && ROLE_RETAILER.equals(callerRole);
        if (!logisticsCaller && !retailerCaller) {
            throw new ChaincodeException(
                "ACCESS_DENIED: flagExcursion requires LogisticsMSP with role=logistics (in custody) "
                    + "or RetailerMSP with role=retailer (inbound shipment) (caller: "
                    + callerMsp + ", role=" + callerRole + ")",
                "ACCESS_DENIED_ROLE"
            );
        }

        final String lotId = requireNonBlank(assetId, "assetId");
        final String nextLocation = requireNonBlank(location, "location");
        requireFinite(temperatureC, "temperatureC");

        Asset existing = readAsset(ctx, lotId);
        final String currentStatus = existing.getStatus();
        if (STATUS_RECALLED.equals(currentStatus)) {
            throw new ChaincodeException("Recalled lot cannot be flagged as an excursion: " + lotId, "LOT_RECALLED");
        }
        if (STATUS_DELIVERED.equals(currentStatus)) {
            throw new ChaincodeException("Delivered lot cannot be flagged as an excursion: " + lotId, "INVALID_STATE");
        }
        if (STATUS_EXCURSION_FLAGGED.equals(currentStatus)) {
            throw new ChaincodeException("Lot is already flagged as an excursion: " + lotId, "EXCURSION_ALREADY_FLAGGED");
        }
        // Both allowed callers act on a lot that LogisticsMSP holds In Transit:
        // logistics while in custody, retailer while the lot is inbound to the retailer.
        if (!LOGISTICS_MSP.equals(existing.getOwnerMsp()) || !STATUS_IN_TRANSIT.equals(currentStatus)) {
            throw new ChaincodeException(
                "Excursions can only be flagged on In Transit lots held by LogisticsMSP (current owner: "
                    + existing.getOwnerMsp() + ", status: " + currentStatus + ")",
                "INVALID_STATE"
            );
        }

        Asset updated = new Asset(
            existing.getAssetId(), existing.getName(), existing.getCategory(),
            existing.getQuantity(), existing.getOwnerMsp(), STATUS_EXCURSION_FLAGGED, nextLocation,
            temperatureC, existing.getMinTempC(), existing.getMaxTempC(),
            ctx.getStub().getTxTimestamp().toString()
        );
        ctx.getStub().putStringState(lotId, genson.serialize(updated));
        return updated;
    }

    @Transaction(intent = Transaction.TYPE.SUBMIT)
    public Asset confirmDelivery(
            final Context ctx,
            final String assetId,
            final String location,
            final double temperatureC) {

        requireRole(ctx, RETAILER_MSP, ROLE_RETAILER);
        final String lotId = requireNonBlank(assetId, "assetId");
        final String nextLocation = requireNonBlank(location, "location");
        requireFinite(temperatureC, "temperatureC");

        Asset existing = readAsset(ctx, lotId);
        final String currentStatus = existing.getStatus();
        if (STATUS_RECALLED.equals(currentStatus)) {
            throw new ChaincodeException("Recalled lot cannot be delivered: " + lotId, "LOT_RECALLED");
        }
        if (STATUS_DELIVERED.equals(currentStatus) || RETAILER_MSP.equals(existing.getOwnerMsp())) {
            throw new ChaincodeException("Delivery has already been confirmed for lot: " + lotId, "INVALID_STATE");
        }
        if (!LOGISTICS_MSP.equals(existing.getOwnerMsp())) {
            throw new ChaincodeException(
                "ACCESS_DENIED_OWNER: delivery can only be confirmed while LogisticsMSP holds the lot (current owner: "
                    + existing.getOwnerMsp() + ")",
                "ACCESS_DENIED_OWNER"
            );
        }
        if (!STATUS_IN_TRANSIT.equals(currentStatus) && !STATUS_EXCURSION_FLAGGED.equals(currentStatus)) {
            throw new ChaincodeException(
                "Delivery can only be confirmed for In Transit or Excursion Flagged lots (current status: "
                    + currentStatus + ")",
                "INVALID_STATE"
            );
        }

        Asset delivered = new Asset(
            existing.getAssetId(), existing.getName(), existing.getCategory(),
            existing.getQuantity(), RETAILER_MSP, STATUS_DELIVERED, nextLocation,
            temperatureC, existing.getMinTempC(), existing.getMaxTempC(),
            ctx.getStub().getTxTimestamp().toString()
        );
        ctx.getStub().putStringState(lotId, genson.serialize(delivered));
        return delivered;
    }

    @Transaction(intent = Transaction.TYPE.SUBMIT)
    public Asset recallAsset(final Context ctx, final String assetId, final String location) {
        requireRole(ctx, MANUFACTURER_MSP, ROLE_MANUFACTURER);
        final String lotId = requireNonBlank(assetId, "assetId");

        Asset existing = readAsset(ctx, lotId);
        if (STATUS_RECALLED.equals(existing.getStatus())) {
            throw new ChaincodeException("Lot is already recalled: " + lotId, "ALREADY_RECALLED");
        }

        final String recallLocation =
            (location == null || location.trim().isEmpty()) ? existing.getLocation() : location.trim();

        Asset recalled = new Asset(
            existing.getAssetId(), existing.getName(), existing.getCategory(),
            existing.getQuantity(), existing.getOwnerMsp(), STATUS_RECALLED, recallLocation,
            existing.getTemperatureC(), existing.getMinTempC(), existing.getMaxTempC(),
            ctx.getStub().getTxTimestamp().toString()
        );
        ctx.getStub().putStringState(lotId, genson.serialize(recalled));
        return recalled;
    }

    @Transaction(intent = Transaction.TYPE.EVALUATE)
    public Asset readAsset(final Context ctx, final String assetId) {
        final String lotId = requireNonBlank(assetId, "assetId");
        String raw = ctx.getStub().getStringState(lotId);
        if (raw == null || raw.isEmpty()) {
            throw new ChaincodeException("Lot not found: " + lotId, "ASSET_NOT_FOUND");
        }
        return genson.deserialize(raw, Asset.class);
    }

    @Transaction(intent = Transaction.TYPE.EVALUATE)
    public String getAllAssets(final Context ctx) {
        ClientIdentity identity = ctx.getClientIdentity();
        String callerMsp = identity.getMSPID();
        String callerRole = identity.getAttributeValue("role");

        List<Asset> results = new ArrayList<>();
        try (QueryResultsIterator<KeyValue> iterator = ctx.getStub().getStateByRange("", "")) {
            for (KeyValue kv : iterator) {
                Asset asset = genson.deserialize(kv.getStringValue(), Asset.class);
                if (isVisibleTo(callerMsp, callerRole, asset)) {
                    results.add(asset);
                }
            }
        } catch (Exception e) {
            throw new ChaincodeException("Failed reading world state: " + e.getMessage(), "READ_FAILED");
        }
        return genson.serialize(results);
    }

    @Transaction(intent = Transaction.TYPE.EVALUATE)
    public String getAssetHistory(final Context ctx, final String assetId) {
        final String lotId = requireNonBlank(assetId, "assetId");
        List<Map<String, Object>> history = new ArrayList<>();
        try (QueryResultsIterator<KeyModification> iterator = ctx.getStub().getHistoryForKey(lotId)) {
            for (KeyModification mod : iterator) {
                Map<String, Object> entry = new LinkedHashMap<>();
                entry.put("txId", mod.getTxId());
                entry.put("timestamp", mod.getTimestamp().toString());
                entry.put("isDelete", mod.isDeleted());
                entry.put("value", mod.isDeleted() ? null : genson.deserialize(mod.getStringValue(), Asset.class));
                history.add(entry);
            }
        } catch (Exception e) {
            throw new ChaincodeException("Failed reading history for " + lotId + ": " + e.getMessage(), "READ_FAILED");
        }
        return genson.serialize(history);
    }

    /**
     * Read visibility mirrors the simulator: auditors and the manufacturer see every lot,
     * logistics sees its own lots plus lots awaiting pickup, and retailers see their own lots
     * plus inbound lots held by LogisticsMSP.
     */
    private boolean isVisibleTo(final String callerMsp, final String callerRole, final Asset asset) {
        if (ROLE_AUDITOR.equals(callerRole) || AUDITOR_MSP.equals(callerMsp)
                || ROLE_MANUFACTURER.equals(callerRole) || MANUFACTURER_MSP.equals(callerMsp)) {
            return true;
        }
        if (callerMsp.equals(asset.getOwnerMsp())) {
            return true;
        }
        if (LOGISTICS_MSP.equals(callerMsp) && ROLE_LOGISTICS.equals(callerRole)) {
            return STATUS_AWAITING_PICKUP.equals(asset.getStatus());
        }
        if (RETAILER_MSP.equals(callerMsp) && ROLE_RETAILER.equals(callerRole)) {
            return LOGISTICS_MSP.equals(asset.getOwnerMsp())
                && (STATUS_IN_TRANSIT.equals(asset.getStatus())
                    || STATUS_EXCURSION_FLAGGED.equals(asset.getStatus()));
        }
        return false;
    }

    /**
     * Attribute-based access control using Fabric CA X.509 certificate extensions.
     * Example registration: fabric-ca-client register --id.attrs 'role=manufacturer:ecert'
     */
    private void requireRole(final Context ctx, final String expectedMsp, final String expectedRole) {
        ClientIdentity identity = ctx.getClientIdentity();
        String callerMsp = identity.getMSPID();
        String callerRole = identity.getAttributeValue("role");

        if (!expectedMsp.equals(callerMsp) || !expectedRole.equals(callerRole)) {
            throw new ChaincodeException(
                "ACCESS_DENIED: requires " + expectedMsp + " with role=" + expectedRole
                    + " (caller: " + callerMsp + ", role=" + callerRole + ")",
                "ACCESS_DENIED_ROLE"
            );
        }
    }

    private boolean assetExists(final Context ctx, final String assetId) {
        String key = requireNonBlank(assetId, "assetId");
        String raw = ctx.getStub().getStringState(key);
        return raw != null && !raw.isEmpty();
    }

    private static String requireNonBlank(final String value, final String field) {
        if (value == null || value.trim().isEmpty()) {
            throw new ChaincodeException("Missing required field: " + field, "INVALID_ARGUMENT");
        }
        return value.trim();
    }

    private static void requireFinite(final double value, final String field) {
        if (Double.isNaN(value) || Double.isInfinite(value)) {
            throw new ChaincodeException(field + " must be a finite number", "INVALID_ARGUMENT");
        }
    }
}
`,
    },
    {
      path: 'chaincode/build.gradle',
      name: 'build.gradle',
      folder: 'Chaincode (Java)',
      language: 'gradle',
      description: 'Gradle 8 build producing the deployable Fabric Java chaincode fat JAR and install distribution.',
      content: `plugins {
    id 'java'
    id 'application'
    id 'com.gradleup.shadow' version '8.3.11'
}

group = '${groupId}'
version = '1.2.0'

java {
    sourceCompatibility = JavaVersion.VERSION_${javaVer}
    targetCompatibility = JavaVersion.VERSION_${javaVer}
}

repositories {
    mavenCentral()
    // fabric-chaincode-shim 2.5.5 resolves its Everit JSON Schema runtime dependency from JitPack
    maven { url 'https://jitpack.io' }
}

dependencies {
    implementation 'org.hyperledger.fabric-chaincode-java:fabric-chaincode-shim:2.5.5'
    implementation 'com.owlike:genson:1.6'
}

application {
    mainClass = 'org.hyperledger.fabric.contract.ContractRouter'
}

tasks.named('shadowJar') {
    archiveBaseName.set('chaincode')
    archiveClassifier.set('')
    archiveVersion.set('')
    duplicatesStrategy = DuplicatesStrategy.INCLUDE
    mergeServiceFiles()
    manifest {
        attributes 'Main-Class': 'org.hyperledger.fabric.contract.ContractRouter'
    }
}
`,
    },
    {
      path: 'chaincode/settings.gradle',
      name: 'settings.gradle',
      folder: 'Chaincode (Java)',
      language: 'gradle',
      description: 'Pins the Gradle project name so installDist writes build/install/${cc} for fabric-samples deployCC.',
      content: `rootProject.name = '${cc}'
`,
    },
    {
      path: `api/src/main/java/${pkgPath}/api/FabricLedgerApiApplication.java`,
      name: 'FabricLedgerApiApplication.java',
      folder: 'Spring Boot API',
      language: 'java',
      description: 'Spring Boot entry point for the Fabric Gateway REST API.',
      content: `package ${pkg}.api;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class FabricLedgerApiApplication {

    public static void main(final String[] args) {
        SpringApplication.run(FabricLedgerApiApplication.class, args);
    }
}
`,
    },
    {
      path: `api/src/main/java/${pkgPath}/api/FabricGatewayConfig.java`,
      name: 'FabricGatewayConfig.java',
      folder: 'Spring Boot API',
      language: 'java',
      description: 'Connects Spring Boot 3 to the peer using the modern Fabric Gateway gRPC SDK.',
      content: `package ${pkg}.api;

import io.grpc.ChannelCredentials;
import io.grpc.Grpc;
import io.grpc.ManagedChannel;
import io.grpc.TlsChannelCredentials;
import org.hyperledger.fabric.client.Contract;
import org.hyperledger.fabric.client.Gateway;
import org.hyperledger.fabric.client.identity.Identities;
import org.hyperledger.fabric.client.identity.Identity;
import org.hyperledger.fabric.client.identity.Signer;
import org.hyperledger.fabric.client.identity.Signers;
import org.hyperledger.fabric.client.identity.X509Identity;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.io.IOException;
import java.io.InputStream;
import java.io.Reader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.InvalidKeyException;
import java.security.PrivateKey;
import java.security.cert.CRLException;
import java.security.cert.CertificateException;
import java.security.cert.CertificateFactory;
import java.security.cert.X509CRL;
import java.security.cert.X509Certificate;
import java.util.concurrent.TimeUnit;

@Configuration
public class FabricGatewayConfig {

    @Value("\${fabric.msp-id}") private String mspId;
    @Value("\${fabric.peer-endpoint}") private String peerEndpoint;
    @Value("\${fabric.override-auth}") private String overrideAuth;
    @Value("\${fabric.tls-cert-path}") private String tlsCertPath;
    @Value("\${fabric.user-cert-path}") private String userCertPath;
    @Value("\${fabric.private-key-path}") private String privateKeyPath;
    @Value("\${fabric.crl-path}") private String crlPath;
    @Value("\${fabric.channel-name}") private String channelName;
    @Value("\${fabric.chaincode-name}") private String chaincodeName;

    @Bean(destroyMethod = "shutdownNow")
    public ManagedChannel grpcChannel() throws IOException {
        ChannelCredentials credentials = TlsChannelCredentials.newBuilder()
                .trustManager(Path.of(tlsCertPath).toFile())
                .build();
        return Grpc.newChannelBuilder(peerEndpoint, credentials)
                .overrideAuthority(overrideAuth)
                .build();
    }

    @Bean(destroyMethod = "close")
    public Gateway fabricGateway(ManagedChannel channel)
            throws IOException, CertificateException, CRLException, InvalidKeyException {
        try (Reader certReader = Files.newBufferedReader(Path.of(userCertPath));
             Reader keyReader = Files.newBufferedReader(Path.of(privateKeyPath))) {
            X509Certificate cert = Identities.readX509Certificate(certReader);
            PrivateKey key = Identities.readPrivateKey(keyReader);
            assertNotRevoked(cert);
            Identity identity = new X509Identity(mspId, cert);
            Signer signer = Signers.newPrivateKeySigner(key);

            return Gateway.newInstance()
                    .identity(identity)
                    .signer(signer)
                    .connection(channel)
                    .evaluateOptions(opt -> opt.withDeadlineAfter(5, TimeUnit.SECONDS))
                    .endorseOptions(opt -> opt.withDeadlineAfter(15, TimeUnit.SECONDS))
                    .connect();
        }
    }

    private void assertNotRevoked(X509Certificate cert) throws IOException, CertificateException, CRLException {
        if (crlPath == null || crlPath.isBlank()) {
            return;
        }
        Path path = Path.of(crlPath);
        if (!Files.isRegularFile(path)) {
            throw new CertificateException("Configured Fabric CRL file not found: " + crlPath);
        }
        try (InputStream in = Files.newInputStream(path)) {
            X509CRL crl = (X509CRL) CertificateFactory.getInstance("X.509").generateCRL(in);
            if (crl.isRevoked(cert)) {
                throw new CertificateException("Configured Fabric identity certificate is revoked in CRL: " + crlPath);
            }
        }
    }

    @Bean
    public Contract supplyChainContract(Gateway gateway) {
        return gateway.getNetwork(channelName).getContract(chaincodeName);
    }
}
`,
    },
    {
      path: `api/src/main/java/${pkgPath}/api/JwtService.java`,
      name: 'JwtService.java',
      folder: 'Spring Boot API',
      language: 'java',
      description: 'Signs and validates short-lived HMAC JWT access tokens with issuer, subject, role and expiry.',
      content: `package ${pkg}.api;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;

@Service
public class JwtService {

    private final SecretKey key;
    private final String issuer;
    private final long accessTokenSeconds;

    public JwtService(
            @Value("\${app.security.jwt.secret}") String secret,
            @Value("\${app.security.jwt.issuer}") String issuer,
            @Value("\${app.security.jwt.access-token-seconds}") long accessTokenSeconds) {
        if (secret == null || secret.getBytes(StandardCharsets.UTF_8).length < 32) {
            throw new IllegalStateException("app.security.jwt.secret must be at least 32 bytes of UTF-8");
        }
        if (issuer == null || issuer.isBlank()) {
            throw new IllegalStateException("app.security.jwt.issuer must not be blank");
        }
        if (accessTokenSeconds <= 0) {
            throw new IllegalStateException("app.security.jwt.access-token-seconds must be positive");
        }
        this.key = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        this.issuer = issuer.trim();
        this.accessTokenSeconds = accessTokenSeconds;
    }

    public long accessTokenSeconds() {
        return accessTokenSeconds;
    }

    public String createAccessToken(String username, String role) {
        Instant now = Instant.now();
        return Jwts.builder()
                .issuer(issuer)
                .subject(username)
                .claim("role", role)
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plusSeconds(accessTokenSeconds)))
                .signWith(key, Jwts.SIG.HS256)
                .compact();
    }

    public AccessTokenClaims parseAccessToken(String token) {
        try {
            Claims claims = Jwts.parser()
                    .verifyWith(key)
                    .build()
                    .parseSignedClaims(token)
                    .getPayload();
            String username = claims.getSubject();
            String role = claims.get("role", String.class);
            if (!issuer.equals(claims.getIssuer()) || username == null || username.isBlank()
                    || role == null || role.isBlank()) {
                throw new JwtException("Access token has invalid claims");
            }
            return new AccessTokenClaims(username, role);
        } catch (JwtException | IllegalArgumentException e) {
            throw new JwtException("Invalid or expired access token", e);
        }
    }

    public record AccessTokenClaims(String username, String role) {}
}
`,
    },
    {
      path: `api/src/main/java/${pkgPath}/api/AuthService.java`,
      name: 'AuthService.java',
      folder: 'Spring Boot API',
      language: 'java',
      description: 'PostgreSQL-backed login, rotating refresh tokens (stored hashed), and logout.',
      content: `package ${pkg}.api;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Set;

@Service
public class AuthService {

    private static final Set<String> ALLOWED_ROLES = Set.of("manufacturer", "logistics", "retailer", "auditor");

    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final String apiRole;
    private final long refreshTokenSeconds;
    private final SecureRandom secureRandom = new SecureRandom();

    public AuthService(
            JdbcTemplate jdbc,
            PasswordEncoder passwordEncoder,
            JwtService jwtService,
            @Value("\${app.security.role}") String role,
            @Value("\${app.security.jwt.refresh-token-seconds}") long refreshTokenSeconds) {
        this.jdbc = jdbc;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.apiRole = role == null ? "" : role.trim().toLowerCase();
        if (!ALLOWED_ROLES.contains(this.apiRole)) {
            throw new IllegalStateException("app.security.role must be one of " + ALLOWED_ROLES + ", got: " + role);
        }
        if (refreshTokenSeconds <= 0) {
            throw new IllegalStateException("app.security.jwt.refresh-token-seconds must be positive");
        }
        this.refreshTokenSeconds = refreshTokenSeconds;
    }

    public TokenResponse login(String username, String password) {
        String normalizedUser = username == null ? "" : username.trim();
        String submittedPassword = password == null ? "" : password;
        UserRow user = jdbc.query(
                        "SELECT id, username, password_hash, app_role, enabled FROM app_users WHERE username = ?",
                        (rs, rowNum) -> new UserRow(
                                rs.getLong("id"),
                                rs.getString("username"),
                                rs.getString("password_hash"),
                                rs.getString("app_role"),
                                rs.getBoolean("enabled")),
                        normalizedUser)
                .stream()
                .findFirst()
                .orElse(null);
        if (user == null || !user.enabled() || !apiRole.equals(user.role())
                || !passwordEncoder.matches(submittedPassword, user.passwordHash())) {
            throw new BadCredentialsException("Invalid username or password for this API role.");
        }
        return issueTokens(user.id(), user.username(), user.role());
    }

    @Transactional
    public TokenResponse refresh(String rawRefreshToken) {
        String raw = rawRefreshToken == null ? "" : rawRefreshToken.trim();
        if (raw.isEmpty()) {
            throw new BadCredentialsException("Invalid or expired refresh token.");
        }
        String tokenHash = sha256(raw);
        RefreshRow token = jdbc.query(
                        "SELECT rt.id, rt.expires_at, rt.revoked_at, u.id AS user_id, u.username, "
                                + "u.app_role, u.enabled FROM refresh_tokens rt "
                                + "JOIN app_users u ON u.id = rt.user_id WHERE rt.token_hash = ?",
                        (rs, rowNum) -> new RefreshRow(
                                rs.getLong("id"),
                                rs.getLong("user_id"),
                                rs.getTimestamp("expires_at").toInstant(),
                                rs.getTimestamp("revoked_at") == null
                                        ? null
                                        : rs.getTimestamp("revoked_at").toInstant(),
                                rs.getString("username"),
                                rs.getString("app_role"),
                                rs.getBoolean("enabled")),
                        tokenHash)
                .stream()
                .findFirst()
                .orElse(null);
        Instant now = Instant.now();
        if (token == null || token.revokedAt() != null || !token.expiresAt().isAfter(now)
                || !token.enabled() || !apiRole.equals(token.role())) {
            throw new BadCredentialsException("Invalid or expired refresh token.");
        }
        int rotated = jdbc.update(
                "UPDATE refresh_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL",
                Timestamp.from(now), token.id());
        if (rotated != 1) {
            throw new BadCredentialsException("Invalid or expired refresh token.");
        }
        return issueTokens(token.userId(), token.username(), token.role());
    }

    public void logout(String rawRefreshToken) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) {
            return;
        }
        jdbc.update(
                "UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL",
                Timestamp.from(Instant.now()), sha256(rawRefreshToken.trim()));
    }

    private TokenResponse issueTokens(long userId, String username, String role) {
        String accessToken = jwtService.createAccessToken(username, role);
        String rawRefreshToken = newRefreshToken();
        Instant expiresAt = Instant.now().plusSeconds(refreshTokenSeconds);
        jdbc.update(
                "INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)",
                userId, sha256(rawRefreshToken), Timestamp.from(expiresAt));
        return new TokenResponse(
                accessToken,
                rawRefreshToken,
                "Bearer",
                jwtService.accessTokenSeconds(),
                role,
                username);
    }

    private String newRefreshToken() {
        byte[] bytes = new byte[32];
        secureRandom.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static String sha256(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }

    public record TokenResponse(String accessToken, String refreshToken, String tokenType,
                                long expiresIn, String role, String username) {}

    private record UserRow(long id, String username, String passwordHash, String role, boolean enabled) {}

    private record RefreshRow(long id, long userId, Instant expiresAt, Instant revokedAt,
                              String username, String role, boolean enabled) {}
}
`,
    },
    {
      path: `api/src/main/java/${pkgPath}/api/AuthController.java`,
      name: 'AuthController.java',
      folder: 'Spring Boot API',
      language: 'java',
      description: 'Login, refresh-token rotation, and logout endpoints with JSON 401 responses.',
      content: `package ${pkg}.api;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.AuthenticationException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService authService;

    public AuthController(AuthService authService) {
        this.authService = authService;
    }

    @PostMapping("/login")
    public AuthService.TokenResponse login(@RequestBody(required = false) LoginRequest request) {
        return authService.login(
                request == null ? null : request.username(),
                request == null ? null : request.password());
    }

    @PostMapping("/refresh")
    public AuthService.TokenResponse refresh(@RequestBody(required = false) RefreshRequest request) {
        return authService.refresh(request == null ? null : request.refreshToken());
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(@RequestBody(required = false) RefreshRequest request) {
        authService.logout(request == null ? null : request.refreshToken());
        return ResponseEntity.noContent().build();
    }

    @ExceptionHandler(AuthenticationException.class)
    public ResponseEntity<Map<String, Object>> handleAuthenticationException(AuthenticationException e) {
        String message = (e.getMessage() == null || e.getMessage().isBlank())
                ? "Invalid credentials or token."
                : e.getMessage();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("status", HttpStatus.UNAUTHORIZED.value());
        body.put("error", HttpStatus.UNAUTHORIZED.getReasonPhrase());
        body.put("message", message);
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(body);
    }

    public record LoginRequest(String username, String password) {}
    public record RefreshRequest(String refreshToken) {}
}
`,
    },
    {
      path: `api/src/main/java/${pkgPath}/api/SecurityConfig.java`,
      name: 'SecurityConfig.java',
      folder: 'Spring Boot API',
      language: 'java',
      description: 'JWT Bearer authentication, JSON 401/403 responses and edge role checks (defense in depth before chaincode RBAC).',
      content: `package ${pkg}.api;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.jsonwebtoken.JwtException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

@Configuration
@EnableMethodSecurity
public class SecurityConfig {

    private static final Set<String> ALLOWED_ROLES = Set.of("manufacturer", "logistics", "retailer", "auditor");

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public SecurityFilterChain securityFilterChain(
            HttpSecurity http,
            ObjectMapper objectMapper,
            JwtService jwtService,
            @Value("\${app.security.role}") String role) throws Exception {
        String apiRole = normalizeRole(role);
        http
                .csrf(AbstractHttpConfigurer::disable)
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .httpBasic(AbstractHttpConfigurer::disable)
                .formLogin(AbstractHttpConfigurer::disable)
                .logout(AbstractHttpConfigurer::disable)
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers("/api/auth/login", "/api/auth/refresh", "/api/auth/logout").permitAll()
                        .requestMatchers("/error").permitAll()
                        .anyRequest().authenticated())
                .exceptionHandling(errors -> errors
                        .authenticationEntryPoint((request, response, exception) -> {
                            response.setHeader(HttpHeaders.WWW_AUTHENTICATE, "Bearer realm=\\"FabricLedger\\"");
                            writeError(response, objectMapper, HttpServletResponse.SC_UNAUTHORIZED,
                                    "Unauthorized", "Authentication required: send a valid Bearer access token.");
                        })
                        .accessDeniedHandler((request, response, exception) ->
                                writeError(response, objectMapper, HttpServletResponse.SC_FORBIDDEN,
                                        "Forbidden",
                                        "ACCESS_DENIED_ROLE: authenticated user lacks the app role required for this operation.")))
                .addFilterBefore(new JwtAuthenticationFilter(jwtService, apiRole, objectMapper),
                        UsernamePasswordAuthenticationFilter.class);
        return http.build();
    }

    private static String normalizeRole(String role) {
        String normalized = role == null ? "" : role.trim().toLowerCase(Locale.ROOT);
        if (!ALLOWED_ROLES.contains(normalized)) {
            throw new IllegalStateException("app.security.role must be one of " + ALLOWED_ROLES + ", got: " + role);
        }
        return normalized;
    }

    private static void writeError(HttpServletResponse response, ObjectMapper objectMapper,
                                   int status, String error, String message) throws IOException {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("status", status);
        body.put("error", error);
        body.put("message", message);
        response.setStatus(status);
        response.setContentType("application/json");
        objectMapper.writeValue(response.getOutputStream(), body);
    }

    private static final class JwtAuthenticationFilter extends OncePerRequestFilter {
        private final JwtService jwtService;
        private final String apiRole;
        private final ObjectMapper objectMapper;

        private JwtAuthenticationFilter(JwtService jwtService, String apiRole, ObjectMapper objectMapper) {
            this.jwtService = jwtService;
            this.apiRole = apiRole;
            this.objectMapper = objectMapper;
        }

        @Override
        protected boolean shouldNotFilter(HttpServletRequest request) {
            String path = request.getServletPath();
            return path != null && path.startsWith("/api/auth/");
        }

        @Override
        protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
                throws ServletException, IOException {
            String header = request.getHeader(HttpHeaders.AUTHORIZATION);
            if (header == null || !header.startsWith("Bearer ")) {
                chain.doFilter(request, response);
                return;
            }
            String token = header.substring(7).trim();
            if (token.isEmpty()) {
                unauthorized(response);
                return;
            }
            try {
                JwtService.AccessTokenClaims claims = jwtService.parseAccessToken(token);
                String tokenRole = claims.role().trim().toLowerCase(Locale.ROOT);
                if (!apiRole.equals(tokenRole)) {
                    unauthorized(response);
                    return;
                }
                var authorities = List.of(new SimpleGrantedAuthority("ROLE_" + tokenRole.toUpperCase(Locale.ROOT)));
                var authentication = new UsernamePasswordAuthenticationToken(claims.username(), null, authorities);
                SecurityContextHolder.getContext().setAuthentication(authentication);
                chain.doFilter(request, response);
            } catch (JwtException | IllegalArgumentException e) {
                SecurityContextHolder.clearContext();
                unauthorized(response);
            }
        }

        private void unauthorized(HttpServletResponse response) throws IOException {
            response.setHeader(HttpHeaders.WWW_AUTHENTICATE, "Bearer realm=\\"FabricLedger\\"");
            writeError(response, objectMapper, HttpServletResponse.SC_UNAUTHORIZED,
                    "Unauthorized", "Authentication required: send a valid Bearer access token.");
        }
    }
}
`,
    },
    {
      path: `api/src/main/java/${pkgPath}/api/AssetController.java`,
      name: 'AssetController.java',
      folder: 'Spring Boot API',
      language: 'java',
      description: 'REST endpoints for all six role actions, single-lot reads, history, and JSON error mapping.',
      content: `package ${pkg}.api;

import org.hyperledger.fabric.client.CommitException;
import org.hyperledger.fabric.client.Contract;
import org.hyperledger.fabric.client.GatewayException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/shipments")
public class AssetController {

    private final Contract contract;

    public AssetController(Contract contract) {
        this.contract = contract;
    }

    @GetMapping(produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<String> listVisible() throws GatewayException {
        return json(contract.evaluateTransaction("getAllAssets"));
    }

    @GetMapping(value = "/{id}", produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<String> getOne(@PathVariable String id) throws GatewayException {
        return json(contract.evaluateTransaction("readAsset", id));
    }

    @GetMapping(value = "/{id}/history", produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<String> getHistory(@PathVariable String id) throws GatewayException {
        return json(contract.evaluateTransaction("getAssetHistory", id));
    }

    @PreAuthorize("hasRole('MANUFACTURER')")
    @PostMapping(produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<String> createLot(@RequestBody CreateLotReq r) throws GatewayException, CommitException {
        byte[] res = contract.submitTransaction(
                "createAsset", text(r.assetId()), text(r.name()), text(r.category()),
                String.valueOf(r.quantity()), text(r.location()),
                String.valueOf(r.temperatureC()), String.valueOf(r.minTempC()), String.valueOf(r.maxTempC())
        );
        return ResponseEntity.status(HttpStatus.CREATED)
                .contentType(MediaType.APPLICATION_JSON)
                .body(new String(res, StandardCharsets.UTF_8));
    }

    @PreAuthorize("hasRole('MANUFACTURER')")
    @PostMapping(value = "/{id}/dispatch", produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<String> dispatch(@PathVariable String id, @RequestBody EventReq r)
            throws GatewayException, CommitException {
        return json(contract.submitTransaction(
                "dispatchToCarrier", id, text(r.location()), String.valueOf(r.temperatureC())));
    }

    @PreAuthorize("hasRole('LOGISTICS')")
    @PostMapping(value = "/{id}/checkpoint", produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<String> checkpoint(@PathVariable String id, @RequestBody EventReq r)
            throws GatewayException, CommitException {
        return json(contract.submitTransaction(
                "logCheckpoint", id, text(r.location()), String.valueOf(r.temperatureC())));
    }

    @PreAuthorize("hasRole('LOGISTICS') or hasRole('RETAILER')")
    @PostMapping(value = "/{id}/flag-excursion", produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<String> flagExcursion(@PathVariable String id, @RequestBody EventReq r)
            throws GatewayException, CommitException {
        return json(contract.submitTransaction(
                "flagExcursion", id, text(r.location()), String.valueOf(r.temperatureC())));
    }

    @PreAuthorize("hasRole('RETAILER')")
    @PostMapping(value = "/{id}/deliver", produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<String> deliver(@PathVariable String id, @RequestBody EventReq r)
            throws GatewayException, CommitException {
        return json(contract.submitTransaction(
                "confirmDelivery", id, text(r.location()), String.valueOf(r.temperatureC())));
    }

    @PreAuthorize("hasRole('MANUFACTURER')")
    @PostMapping(value = "/{id}/recall", produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<String> recall(@PathVariable String id,
                                         @RequestBody(required = false) RecallReq r)
            throws GatewayException, CommitException {
        String location = (r == null) ? "" : text(r.location());
        return json(contract.submitTransaction("recallAsset", id, location));
    }

    @ExceptionHandler(GatewayException.class)
    public ResponseEntity<Map<String, Object>> handleGatewayException(GatewayException e) {
        String topLevel = (e.getMessage() == null) ? e.toString() : e.getMessage();
        List<String> details = new ArrayList<>();
        try {
            e.getDetails().forEach(detail -> {
                String detailMessage = detail.getMessage();
                if (detailMessage != null && !detailMessage.isBlank()) {
                    details.add(detailMessage);
                }
            });
        } catch (RuntimeException ignored) {
            // Error details are best-effort; fall back to the top-level message.
        }
        String fullMessage = details.isEmpty() ? topLevel : topLevel + " " + String.join(" ", details);
        String responseMessage = details.isEmpty() ? topLevel : String.join(" | ", details);
        HttpStatus status = HttpStatus.BAD_REQUEST;
        if (matchesAny(fullMessage, "ASSET_NOT_FOUND", "Lot not found")) {
            status = HttpStatus.NOT_FOUND;
        } else if (matchesAny(fullMessage,
                "ACCESS_DENIED", "requires ManufacturerMSP", "requires LogisticsMSP",
                "requires RetailerMSP", "flagExcursion requires LogisticsMSP")) {
            status = HttpStatus.FORBIDDEN;
        } else if (matchesAny(fullMessage,
                "ASSET_EXISTS", "Lot already exists",
                "ALREADY_RECALLED", "already recalled",
                "EXCURSION_ALREADY_FLAGGED", "already flagged as an excursion",
                "LOT_RECALLED", "Recalled lot cannot",
                "Delivery has already been confirmed")) {
            status = HttpStatus.CONFLICT;
        }
        return error(status, responseMessage);
    }

    private static boolean matchesAny(String text, String... needles) {
        for (String needle : needles) {
            if (text.contains(needle)) {
                return true;
            }
        }
        return false;
    }

    @ExceptionHandler(CommitException.class)
    public ResponseEntity<Map<String, Object>> handleCommitException(CommitException e) {
        String message = (e.getMessage() == null) ? e.toString() : e.getMessage();
        return error(HttpStatus.CONFLICT, "Transaction commit failed: " + message);
    }

    private static ResponseEntity<Map<String, Object>> error(HttpStatus status, String message) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("status", status.value());
        body.put("error", status.getReasonPhrase());
        body.put("message", message);
        return ResponseEntity.status(status)
                .contentType(MediaType.APPLICATION_JSON)
                .body(body);
    }

    private static ResponseEntity<String> json(byte[] res) {
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_JSON)
                .body(new String(res, StandardCharsets.UTF_8));
    }

    private static String text(String value) {
        return value == null ? "" : value;
    }

    public record CreateLotReq(String assetId, String name, String category, int quantity,
                               String location, double temperatureC, double minTempC, double maxTempC) {}
    public record EventReq(String location, double temperatureC) {}
    public record RecallReq(String location) {}
}
`,
    },
    {
      path: 'api/src/main/resources/application.yml',
      name: 'application.yml',
      folder: 'Spring Boot API',
      language: 'yaml',
      description: 'Gateway identity, PostgreSQL datasource, JWT auth, peer TLS, channel, and chaincode settings.',
      content: `server:
  port: 8080

# Defaults act as ManufacturerMSP / Elena (role=manufacturer) with a PostgreSQL-backed
# JWT login user (username elena, demo password elena-pw; bcrypt hash in the Flyway seed).
# Paths are resolved relative to the api/ directory when running "mvn spring-boot:run" there.
# Every value can be overridden with an environment variable thanks to Spring relaxed binding,
# e.g. SPRING_DATASOURCE_URL, SPRING_DATASOURCE_USERNAME, SPRING_DATASOURCE_PASSWORD,
# FABRIC_MSP_ID, FABRIC_PEER_ENDPOINT, FABRIC_OVERRIDE_AUTH, FABRIC_TLS_CERT_PATH,
# FABRIC_USER_CERT_PATH, FABRIC_PRIVATE_KEY_PATH, FABRIC_CRL_PATH, FABRIC_CHANNEL_NAME,
# FABRIC_CHAINCODE_NAME, APP_SECURITY_ROLE, APP_SECURITY_JWT_SECRET,
# APP_SECURITY_JWT_ISSUER, APP_SECURITY_JWT_ACCESS_TOKEN_SECONDS,
# APP_SECURITY_JWT_REFRESH_TOKEN_SECONDS, SERVER_PORT.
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
  # Optional PEM CRL file. When set, startup fails if user-cert-path is listed as revoked.
  # Leave empty to disable the local startup revocation check.
  crl-path: ''
  channel-name: ${ch}
  chaincode-name: ${cc}

# JWT-only API authentication. Users and hashed refresh tokens live in PostgreSQL
# (see db/migration/V1__auth_schema.sql). The API process only accepts login/refresh
# for its configured role. Replace the demo database credentials and JWT secret in
# real deployments; the secret must be at least 32 UTF-8 bytes.
app:
  security:
    role: manufacturer
    jwt:
      secret: "fabricledger-demo-jwt-secret-change-me-0123456789abcdef"
      issuer: fabricledger
      access-token-seconds: 900
      refresh-token-seconds: 604800
`,
    },
    {
      path: 'api/src/main/resources/db/migration/V1__auth_schema.sql',
      name: 'V1__auth_schema.sql',
      folder: 'Spring Boot API',
      language: 'sql',
      description: 'Flyway schema for JWT auth: users (bcrypt) and hashed rotating refresh tokens, plus local demo users.',
      content: `CREATE TABLE IF NOT EXISTS app_users (
    id BIGSERIAL PRIMARY KEY,
    username VARCHAR(64) NOT NULL UNIQUE,
    password_hash VARCHAR(100) NOT NULL,
    app_role VARCHAR(32) NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    token_hash CHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON refresh_tokens(user_id);

-- Local demo users. Plaintext passwords are elena-pw, marcus-pw, priya-pw, and david-pw.
-- Replace or remove these seed rows and rotate credentials before any non-local use.
INSERT INTO app_users (username, password_hash, app_role) VALUES
    ('elena', '$2a$10$wnVYJtz4ooZlBt.RrA70EOLp9hAsGpXBaiEPOsIRkL1qr2MvyLEPe', 'manufacturer'),
    ('marcus', '$2a$10$8QWscsq9e07t5ju26/VSWe7Ybvu6njzImppHIWIDArbIfzzyYwr8y', 'logistics'),
    ('priya', '$2a$10$Okjr8pySVVLoyOxjo7hP3OOazjfq7P0ZgFK7DGLuQ5BgYEmcj96d6', 'retailer'),
    ('david', '$2a$10$b3XSEy6gDkKkO5aocAi7IO.HdfHDYtw0vE1nVifp5QQJKIa9pGvwa', 'auditor')
ON CONFLICT (username) DO NOTHING;
`,
    },
    {
      path: 'api/pom.xml',
      name: 'pom.xml',
      folder: 'Spring Boot API',
      language: 'xml',
      description: 'Maven build for Spring Boot 3.3, Fabric Gateway SDK 1.5, PostgreSQL/Flyway, JJWT, and an executable boot JAR.',
      content: `<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 http://maven.apache.org/xsd/maven-4.0.0.xsd">
    <modelVersion>4.0.0</modelVersion>
    <parent>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-starter-parent</artifactId>
        <version>3.3.1</version>
        <relativePath/>
    </parent>
    <groupId>${groupId}</groupId>
    <artifactId>fabric-coldchain-api</artifactId>
    <version>1.2.0</version>
    <name>fabric-coldchain-api</name>
    <description>Spring Boot Gateway API for the ${cc} cold-chain chaincode</description>
    <properties>
        <java.version>${javaVer}</java.version>
        <fabric-gateway.version>1.5.1</fabric-gateway.version>
        <grpc.version>1.63.0</grpc.version>
        <jjwt.version>0.12.6</jjwt.version>
    </properties>
    <dependencies>
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-web</artifactId>
        </dependency>
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-security</artifactId>
        </dependency>
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-jdbc</artifactId>
        </dependency>
        <dependency>
            <groupId>org.postgresql</groupId>
            <artifactId>postgresql</artifactId>
            <scope>runtime</scope>
        </dependency>
        <dependency>
            <groupId>org.flywaydb</groupId>
            <artifactId>flyway-core</artifactId>
        </dependency>
        <dependency>
            <groupId>org.flywaydb</groupId>
            <artifactId>flyway-database-postgresql</artifactId>
        </dependency>
        <dependency>
            <groupId>io.jsonwebtoken</groupId>
            <artifactId>jjwt-api</artifactId>
            <version>\${jjwt.version}</version>
        </dependency>
        <dependency>
            <groupId>io.jsonwebtoken</groupId>
            <artifactId>jjwt-impl</artifactId>
            <version>\${jjwt.version}</version>
            <scope>runtime</scope>
        </dependency>
        <dependency>
            <groupId>io.jsonwebtoken</groupId>
            <artifactId>jjwt-jackson</artifactId>
            <version>\${jjwt.version}</version>
            <scope>runtime</scope>
        </dependency>
        <dependency>
            <groupId>org.hyperledger.fabric</groupId>
            <artifactId>fabric-gateway</artifactId>
            <version>\${fabric-gateway.version}</version>
        </dependency>
        <dependency>
            <groupId>io.grpc</groupId>
            <artifactId>grpc-netty-shaded</artifactId>
            <version>\${grpc.version}</version>
            <scope>runtime</scope>
        </dependency>
    </dependencies>
    <build>
        <plugins>
            <plugin>
                <groupId>org.springframework.boot</groupId>
                <artifactId>spring-boot-maven-plugin</artifactId>
            </plugin>
        </plugins>
    </build>
</project>
`,
    },
    {
      path: 'README.md',
      name: 'README.md',
      folder: 'Overview',
      language: 'md',
      description: 'Setup guide: CA registration for all 4 roles, chaincode build/deploy, API config, endpoints, and limitations.',
      content: `# ${cc} — Role-Based Cold-Chain Starter Kit

Generated for Java ${javaVer} LTS, Hyperledger Fabric 2.5, and Spring Boot 3.3.

This bundle is the runnable companion to the FabricLedger simulator:

- \`chaincode/\` — Fabric Contract API chaincode (Java, Genson) with six transactions, MSPID checks, X.509 \`role\` attribute RBAC, and custody/state guards.
- \`api/\` — Spring Boot 3 REST gateway using the official Fabric Gateway gRPC SDK, with PostgreSQL-backed JWT login/refresh/logout and edge role checks (defense in depth on top of chaincode RBAC).
- \`README.md\` — setup, deployment, and API usage.

## 1. Prerequisites

- JDK ${javaVer} (\`java -version\`), Gradle 8.x (\`gradle -version\`), Maven 3.9+ (\`mvn -version\`).
- PostgreSQL 14+ reachable from the API process (the default \`application.yml\` expects \`jdbc:postgresql://localhost:5432/fabricledger_auth\` with user/password \`fabricledger\`/\`fabricledger\`). Flyway creates the auth tables and demo users automatically on startup.
- Docker Engine with Docker Compose, plus Hyperledger Fabric 2.5 binaries (\`peer\`, \`fabric-ca-client\`, \`configtxgen\`, \`osnadmin\`) and \`jq\` on \`PATH\`.
- A Fabric network on channel **${ch}** with four organizations whose MSP IDs are \`ManufacturerMSP\`, \`LogisticsMSP\`, \`RetailerMSP\`, and \`AuditorMSP\`. The chaincode hardcodes these MSP IDs. The examples use domains \`manufacturer.example.com\`, \`logistics.example.com\`, \`retailer.example.com\`, and \`auditor.example.com\`, with CAs \`ca-manufacturer\`, \`ca-logistics\`, \`ca-retailer\`, and \`ca-auditor\`.
- The commands below assume \`fabric-samples\` is cloned **inside this bundle root** (next to \`chaincode/\` and \`api/\`), and that the network was created with Fabric CAs (\`-ca\`), so each org has an admin MSP and CA TLS certificate on disk.

> Stock \`fabric-samples/test-network\` only defines \`Org1MSP\` and \`Org2MSP\`. To run this kit unchanged, extend your network to four orgs with the MSP IDs above (or adapt the MSP constants in \`SupplyChainContract.java\`, the example domains/CA names/ports below, and \`application.yml\`). Ports \`7054\`, \`8054\`, \`11054\`, and \`13054\` for the four CAs are examples; replace them with the ports exposed by your CA containers.

## 2. Register and Enroll Role Identities (Fabric CA)

Each user certificate must carry a custom attribute \`role=<role>\` embedded in the X.509 certificate extension (\`:ecert\`). The chaincode reads it with \`ClientIdentity.getAttributeValue("role")\` and rejects certificates whose MSP or role does not match.

Run these commands from the bundle root once your CAs are running. \`FABRIC_CA_CLIENT_HOME\` points at the org directory that holds the CA admin MSP; \`--tls.certfiles\` points at that org's CA TLS certificate. The final \`mv\` commands normalize the generated cert and key filenames to the ones used by \`api/src/main/resources/application.yml\`.

\`\`\`bash
export PATH="$PWD/fabric-samples/bin:$PATH"
export ORG_ROOT="$PWD/fabric-samples/test-network/organizations/peerOrganizations"

# ---------- Manufacturer: Elena (role=manufacturer) ----------
export FABRIC_CA_CLIENT_HOME="$ORG_ROOT/manufacturer.example.com"
export CA_CERT="$ORG_ROOT/manufacturer.example.com/ca/ca.manufacturer.example.com-cert.pem"

fabric-ca-client register --caname ca-manufacturer \\
  --id.name elena --id.secret elena-pw --id.type client \\
  --id.attrs 'role=manufacturer:ecert' \\
  --tls.certfiles "$CA_CERT"

ELENA_MSP="$ORG_ROOT/manufacturer.example.com/users/elena@manufacturer.example.com/msp"
fabric-ca-client enroll -u https://elena:elena-pw@localhost:7054 --caname ca-manufacturer \\
  -M "$ELENA_MSP" --tls.certfiles "$CA_CERT"
cp "$ORG_ROOT/manufacturer.example.com/msp/config.yaml" "$ELENA_MSP/config.yaml"
mv "$ELENA_MSP/signcerts/cert.pem" "$ELENA_MSP/signcerts/elena@manufacturer.example.com-cert.pem"
mv "$ELENA_MSP/keystore/"* "$ELENA_MSP/keystore/priv_sk"

# ---------- Logistics: Marcus (role=logistics) ----------
export FABRIC_CA_CLIENT_HOME="$ORG_ROOT/logistics.example.com"
export CA_CERT="$ORG_ROOT/logistics.example.com/ca/ca.logistics.example.com-cert.pem"

fabric-ca-client register --caname ca-logistics \\
  --id.name marcus --id.secret marcus-pw --id.type client \\
  --id.attrs 'role=logistics:ecert' \\
  --tls.certfiles "$CA_CERT"

MARCUS_MSP="$ORG_ROOT/logistics.example.com/users/marcus@logistics.example.com/msp"
fabric-ca-client enroll -u https://marcus:marcus-pw@localhost:8054 --caname ca-logistics \\
  -M "$MARCUS_MSP" --tls.certfiles "$CA_CERT"
cp "$ORG_ROOT/logistics.example.com/msp/config.yaml" "$MARCUS_MSP/config.yaml"
mv "$MARCUS_MSP/signcerts/cert.pem" "$MARCUS_MSP/signcerts/marcus@logistics.example.com-cert.pem"
mv "$MARCUS_MSP/keystore/"* "$MARCUS_MSP/keystore/priv_sk"

# ---------- Retailer: Priya (role=retailer) ----------
export FABRIC_CA_CLIENT_HOME="$ORG_ROOT/retailer.example.com"
export CA_CERT="$ORG_ROOT/retailer.example.com/ca/ca.retailer.example.com-cert.pem"

fabric-ca-client register --caname ca-retailer \\
  --id.name priya --id.secret priya-pw --id.type client \\
  --id.attrs 'role=retailer:ecert' \\
  --tls.certfiles "$CA_CERT"

PRIYA_MSP="$ORG_ROOT/retailer.example.com/users/priya@retailer.example.com/msp"
fabric-ca-client enroll -u https://priya:priya-pw@localhost:11054 --caname ca-retailer \\
  -M "$PRIYA_MSP" --tls.certfiles "$CA_CERT"
cp "$ORG_ROOT/retailer.example.com/msp/config.yaml" "$PRIYA_MSP/config.yaml"
mv "$PRIYA_MSP/signcerts/cert.pem" "$PRIYA_MSP/signcerts/priya@retailer.example.com-cert.pem"
mv "$PRIYA_MSP/keystore/"* "$PRIYA_MSP/keystore/priv_sk"

# ---------- Auditor: David (role=auditor) ----------
export FABRIC_CA_CLIENT_HOME="$ORG_ROOT/auditor.example.com"
export CA_CERT="$ORG_ROOT/auditor.example.com/ca/ca.auditor.example.com-cert.pem"

fabric-ca-client register --caname ca-auditor \\
  --id.name david --id.secret david-pw --id.type client \\
  --id.attrs 'role=auditor:ecert' \\
  --tls.certfiles "$CA_CERT"

DAVID_MSP="$ORG_ROOT/auditor.example.com/users/david@auditor.example.com/msp"
fabric-ca-client enroll -u https://david:david-pw@localhost:13054 --caname ca-auditor \\
  -M "$DAVID_MSP" --tls.certfiles "$CA_CERT"
cp "$ORG_ROOT/auditor.example.com/msp/config.yaml" "$DAVID_MSP/config.yaml"
mv "$DAVID_MSP/signcerts/cert.pem" "$DAVID_MSP/signcerts/david@auditor.example.com-cert.pem"
mv "$DAVID_MSP/keystore/"* "$DAVID_MSP/keystore/priv_sk"
\`\`\`

The \`role\` attribute is baked into the certificate at enrollment and cannot be changed afterwards. Keep the CA admin credentials private: anyone who can register identities at a CA can mint a certificate with any role attribute.

## 3. Build and Deploy the Chaincode

\`\`\`bash
cd chaincode
gradle wrapper --gradle-version 8.10.2   # once: creates ./gradlew, which test-network's packageCC.sh expects
./gradlew shadowJar                       # fat JAR with Main-Class ContractRouter -> build/libs/chaincode.jar
./gradlew installDist                     # Fabric Java install distribution -> build/install/${cc}
cd ..
\`\`\`

- \`build.gradle\` uses the maintained \`com.gradleup.shadow\` plugin (8.3.x line for Gradle 8) and applies the \`application\` plugin with \`mainClass = org.hyperledger.fabric.contract.ContractRouter\`.
- \`settings.gradle\` pins the Gradle project name to \`${cc}\`, so \`installDist\` writes \`chaincode/build/install/${cc}\` — the exact directory \`fabric-samples/test-network/scripts/packageCC.sh\` packages for \`-ccp ../../chaincode -ccl java\`.
- No unit tests are bundled; the chaincode is exercised end-to-end through the Gateway API below.

With a four-org network wired into test-network's scripts (ManufacturerMSP, LogisticsMSP, and RetailerMSP as endorsing peers, AuditorMSP as a read-only member), deploy with:

\`\`\`bash
cd fabric-samples/test-network
./network.sh up createChannel -c ${ch} -ca
./network.sh deployCC -c ${ch} -ccn ${cc} -ccp ../../chaincode -ccl java
\`\`\`

For any other Fabric network, run the equivalent \`peer lifecycle chaincode\` package, install, approve, and commit steps for all four MSPs on channel \`${ch}\`, chaincode name \`${cc}\`, version \`1.2.0\`, and sequence \`1\`. Use an endorsement policy that requires ManufacturerMSP, LogisticsMSP, and RetailerMSP (for example \`AND('ManufacturerMSP.peer','LogisticsMSP.peer','RetailerMSP.peer')\`, or \`MAJORITY\` for looser development setups).

## 4. Configure and Run the Spring Boot Gateway API

\`api/src/main/resources/application.yml\` defaults to ManufacturerMSP / Elena, PostgreSQL auth, and channel \`${ch}\` / chaincode \`${cc}\`:

\`\`\`yaml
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
  channel-name: ${ch}
  chaincode-name: ${cc}

app:
  security:
    role: manufacturer
    jwt:
      secret: "fabricledger-demo-jwt-secret-change-me-0123456789abcdef"
      issuer: fabricledger
      access-token-seconds: 900
      refresh-token-seconds: 604800
\`\`\`

Paths are resolved relative to the \`api/\` directory when you run Maven there. Start the API (it runs Flyway migration \`db/migration/V1__auth_schema.sql\` against PostgreSQL on startup):

\`\`\`bash
cd api
mvn spring-boot:run
# or build an executable boot JAR and run it:
mvn -DskipTests package && java -jar target/fabric-coldchain-api-1.2.0.jar
\`\`\`

Every property can be overridden with an environment variable (Spring relaxed binding), without editing the YAML: \`SPRING_DATASOURCE_URL\`, \`SPRING_DATASOURCE_USERNAME\`, \`SPRING_DATASOURCE_PASSWORD\`, \`FABRIC_MSP_ID\`, \`FABRIC_PEER_ENDPOINT\`, \`FABRIC_OVERRIDE_AUTH\`, \`FABRIC_TLS_CERT_PATH\`, \`FABRIC_USER_CERT_PATH\`, \`FABRIC_PRIVATE_KEY_PATH\`, \`FABRIC_CRL_PATH\`, \`FABRIC_CHANNEL_NAME\`, \`FABRIC_CHAINCODE_NAME\`, \`APP_SECURITY_ROLE\`, \`APP_SECURITY_JWT_SECRET\`, \`APP_SECURITY_JWT_ISSUER\`, \`APP_SECURITY_JWT_ACCESS_TOKEN_SECONDS\`, \`APP_SECURITY_JWT_REFRESH_TOKEN_SECONDS\`, and \`SERVER_PORT\`.

**JWT authentication, PostgreSQL persistence, and edge authorization.** The starter is stateless: no HTTP Basic, form login, or server session. \`SecurityConfig.java\` permits only \`POST /api/auth/login\`, \`POST /api/auth/refresh\`, and \`POST /api/auth/logout\`; every other request needs \`Authorization: Bearer <access-token>\`.

- \`POST /api/auth/login\` accepts \`{"username","password"}\` and checks the bcrypt hash in PostgreSQL table \`app_users\`. The user's \`app_role\` must match the API process role \`APP_SECURITY_ROLE\`; a valid user for another role is rejected with \`401\`. Success returns \`{"accessToken","refreshToken","tokenType":"Bearer","expiresIn":900,"role","username"}\`. Demo users seeded by the local migration: \`elena / elena-pw\` (\`manufacturer\`), \`marcus / marcus-pw\` (\`logistics\`), \`priya / priya-pw\` (\`retailer\`), \`david / david-pw\` (\`auditor\`). Replace or remove these before any non-local use.
- Access tokens are HS256 JWTs signed with \`APP_SECURITY_JWT_SECRET\` (must be at least 32 UTF-8 bytes; the default is a demo value), issued with \`iss\`, \`sub\`, \`role\`, \`iat\`, and \`exp\`, and short-lived (\`APP_SECURITY_JWT_ACCESS_TOKEN_SECONDS\`, default 900). The JWT filter parses the token, requires the token \`role\` to equal the API's configured \`APP_SECURITY_ROLE\`, and maps it to a \`ROLE_<ROLE>\` authority. Missing, invalid, expired, or wrong-API tokens return JSON \`401\` with \`WWW-Authenticate: Bearer realm="FabricLedger"\`.
- Refresh tokens are opaque 256-bit random strings. Only their SHA-256 hex hash is stored in PostgreSQL \`refresh_tokens\` with expiry and revocation timestamps. \`POST /api/auth/refresh\` accepts \`{"refreshToken"}\`, revokes the presented token, and returns a new access + refresh pair (rotation); reused, expired, revoked, or wrong-API refresh tokens return \`401\`. \`POST /api/auth/logout\` accepts \`{"refreshToken"}\` and revokes it (returns \`204\`). Stateless access tokens are not revoked by logout and stay valid until expiry.
- Edge role checks (\`@PreAuthorize\`) mirror the chaincode: create/dispatch/recall require \`manufacturer\`, checkpoint requires \`logistics\`, flag-excursion requires \`logistics\` or \`retailer\`, deliver requires \`retailer\`, and all read endpoints require any authenticated role. A token role that lacks the endpoint role gets JSON \`403\` with \`ACCESS_DENIED_ROLE\` before the chaincode is called. The chaincode still enforces MSP + X.509 \`role\` independently. The demo setup serves plain HTTP without TLS and uses a shared demo JWT secret/database password; this is for local development only.

**Revocation check at startup.** When \`fabric.crl-path\` (\`FABRIC_CRL_PATH\`) points at a PEM CRL, \`FabricGatewayConfig\` refuses to start the API if the configured \`fabric.user-cert-path\` certificate is listed as revoked. Leave it empty to disable the local check. This catches a revoked API identity at the edge; peers also require the CRL to be in the channel MSP configuration before they reject the revoked certificate on-chain.

One API process authenticates as exactly one Fabric identity and accepts only the matching app role. To act as another role, start another instance on a different port with that user's certificate, key, MSP, peer endpoint, TLS hostname override, and \`APP_SECURITY_ROLE\` (all instances may share the PostgreSQL database and JWT secret). For example, LogisticsMSP / Marcus on port 8081:

\`\`\`bash
export SERVER_PORT=8081
export FABRIC_MSP_ID=LogisticsMSP
export FABRIC_PEER_ENDPOINT=localhost:9051
export FABRIC_OVERRIDE_AUTH=peer0.logistics.example.com
export FABRIC_USER_CERT_PATH="../fabric-samples/test-network/organizations/peerOrganizations/logistics.example.com/users/marcus@logistics.example.com/msp/signcerts/marcus@logistics.example.com-cert.pem"
export FABRIC_PRIVATE_KEY_PATH="../fabric-samples/test-network/organizations/peerOrganizations/logistics.example.com/users/marcus@logistics.example.com/msp/keystore/priv_sk"
export APP_SECURITY_ROLE=logistics
cd api && mvn spring-boot:run
\`\`\`

Use the same pattern for the other roles:

| Role | MSP ID | Peer endpoint | override-auth | Cert attribute |
| --- | --- | --- | --- | --- |
| Manufacturer | \`ManufacturerMSP\` | \`localhost:7051\` | \`peer0.manufacturer.example.com\` | \`role=manufacturer\` |
| Logistics | \`LogisticsMSP\` | \`localhost:9051\` | \`peer0.logistics.example.com\` | \`role=logistics\` |
| Retailer | \`RetailerMSP\` | \`localhost:11051\` | \`peer0.retailer.example.com\` | \`role=retailer\` |
| Auditor | \`AuditorMSP\` | \`localhost:13051\` | \`peer0.auditor.example.com\` | \`role=auditor\` |

For the Retailer instance set \`FABRIC_USER_CERT_PATH\` / \`FABRIC_PRIVATE_KEY_PATH\` to \`priya@retailer.example.com\`; for the Auditor instance set them to \`david@auditor.example.com\`. The Auditor identity is read-only: submit endpoints return HTTP 403 because the chaincode rejects the \`auditor\` role for every write transaction.

## 5. REST API and curl Examples

Base URL: \`http://localhost:8080\` (or \`SERVER_PORT\`). Every endpoint produces JSON. Successful writes return the updated lot JSON; reads return chaincode JSON. Chaincode rejections are mapped to \`{"status": <http>, "error": "<reason>", "message": "<chaincode message>"}\` (404 for missing lots, 403 for role/ownership denials, 409 for duplicate lots, already-recalled/already-flagged lots, recalled-lot updates and already-confirmed deliveries, otherwise 400). When endorsement produces peer error details, \`message\` contains those chaincode messages joined with \`" | "\` instead of the generic gRPC wrapper. A failed commit (for example an MVCC read conflict) returns 409 with \`"Transaction commit failed: ..."\`.

| Method | Path | Chaincode transaction | Required JWT role (and Fabric identity) | Request body |
| --- | --- | --- | --- | --- |
| POST | \`/api/auth/login\` | none | Public; user role must equal this API's \`APP_SECURITY_ROLE\` | \`{"username","password"}\` |
| POST | \`/api/auth/refresh\` | none | Public; valid unrevoked refresh token for this API's role | \`{"refreshToken"}\` |
| POST | \`/api/auth/logout\` | none | Public; revokes the supplied refresh token | \`{"refreshToken"}\` |
| GET | \`/api/shipments\` | \`getAllAssets\` | Any authenticated role with a token issued for this API | none |
| GET | \`/api/shipments/{id}\` | \`readAsset\` | Any authenticated role with a token issued for this API | none |
| GET | \`/api/shipments/{id}/history\` | \`getAssetHistory\` | Any authenticated role with a token issued for this API (Auditor for full oversight) | none |
| POST | \`/api/shipments\` | \`createAsset\` | \`manufacturer\` (\`ManufacturerMSP\` + \`role=manufacturer\`) | \`{"assetId","name","category","quantity","location","temperatureC","minTempC","maxTempC"}\` |
| POST | \`/api/shipments/{id}/dispatch\` | \`dispatchToCarrier\` | \`manufacturer\` (\`ManufacturerMSP\` + \`role=manufacturer\`) | \`{"location","temperatureC"}\` |
| POST | \`/api/shipments/{id}/checkpoint\` | \`logCheckpoint\` | \`logistics\` (\`LogisticsMSP\` + \`role=logistics\`) | \`{"location","temperatureC"}\` |
| POST | \`/api/shipments/{id}/flag-excursion\` | \`flagExcursion\` | \`logistics\` (in custody) **or** \`retailer\` (inbound) | \`{"location","temperatureC"}\` |
| POST | \`/api/shipments/{id}/deliver\` | \`confirmDelivery\` | \`retailer\` (\`RetailerMSP\` + \`role=retailer\`) | \`{"location","temperatureC"}\` |
| POST | \`/api/shipments/{id}/recall\` | \`recallAsset\` | \`manufacturer\` (\`ManufacturerMSP\` + \`role=manufacturer\`) | optional \`{"location"}\` (defaults to the lot's current location) |

Example session with three API instances: \`$MFG\` on port 8080 (ManufacturerMSP, demo login \`elena / elena-pw\`), \`$LOG\` on port 8081 (LogisticsMSP, demo \`marcus / marcus-pw\`), and \`$RET\` on port 8082 (RetailerMSP, demo \`priya / priya-pw\`). Each API issues tokens only for users whose \`app_role\` matches its \`APP_SECURITY_ROLE\`, and rejects a token minted by another role's API.

\`\`\`bash
MFG=http://localhost:8080
LOG=http://localhost:8081
RET=http://localhost:8082

# Unauthenticated requests are rejected with HTTP 401 (JSON body):
curl -sS -i "$MFG/api/shipments"

# 0. Log in against each API and keep the access + refresh tokens:
MFG_LOGIN=$(curl -sS -X POST "$MFG/api/auth/login" -H 'Content-Type: application/json' \\
  -d '{"username":"elena","password":"elena-pw"}')
MFG_TOKEN=$(echo "$MFG_LOGIN" | jq -r .accessToken)
MFG_REFRESH=$(echo "$MFG_LOGIN" | jq -r .refreshToken)

LOG_TOKEN=$(curl -sS -X POST "$LOG/api/auth/login" -H 'Content-Type: application/json' \\
  -d '{"username":"marcus","password":"marcus-pw"}' | jq -r .accessToken)

RET_TOKEN=$(curl -sS -X POST "$RET/api/auth/login" -H 'Content-Type: application/json' \\
  -d '{"username":"priya","password":"priya-pw"}' | jq -r .accessToken)

# 1. createAsset (manufacturer)
curl -sS -X POST "$MFG/api/shipments" -H "Authorization: Bearer $MFG_TOKEN" -H 'Content-Type: application/json' -d '{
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
curl -sS -X POST "$MFG/api/shipments/LOT-2026-0201/dispatch" -H "Authorization: Bearer $MFG_TOKEN" -H 'Content-Type: application/json' \\
  -d '{"location":"Basel Loading Dock 3","temperatureC":4.1}'

# 3. logCheckpoint (logistics) -> stays In Transit while in range; out-of-range auto-flags Excursion Flagged
curl -sS -X POST "$LOG/api/shipments/LOT-2026-0201/checkpoint" -H "Authorization: Bearer $LOG_TOKEN" -H 'Content-Type: application/json' \\
  -d '{"location":"Gotthard Freight Corridor","temperatureC":3.4}'

# 4a. flagExcursion (logistics while in custody, or retailer for an inbound lot) -> status Excursion Flagged
curl -sS -X POST "$LOG/api/shipments/LOT-2026-0201/flag-excursion" -H "Authorization: Bearer $LOG_TOKEN" -H 'Content-Type: application/json' \\
  -d '{"location":"Frankfurt Air Cargo Bay 2","temperatureC":9.4}'

# 4b. Alternative: logCheckpoint itself auto-flags when the reading is outside [minTempC, maxTempC]
curl -sS -X POST "$LOG/api/shipments/LOT-2026-0201/checkpoint" -H "Authorization: Bearer $LOG_TOKEN" -H 'Content-Type: application/json' \\
  -d '{"location":"Frankfurt Air Cargo Bay 2","temperatureC":9.4}'

# 5. confirmDelivery (retailer) -> owner RetailerMSP, status Delivered
curl -sS -X POST "$RET/api/shipments/LOT-2026-0201/deliver" -H "Authorization: Bearer $RET_TOKEN" -H 'Content-Type: application/json' \\
  -d '{"location":"Zurich Central Depot","temperatureC":5.2}'

# 6. recallAsset (manufacturer) -> status Recalled, allowed once from any non-recalled state
curl -sS -X POST "$MFG/api/shipments/LOT-2026-0201/recall" -H "Authorization: Bearer $MFG_TOKEN" -H 'Content-Type: application/json' \\
  -d '{"location":"Basel Plant A"}'

# Reads
curl -sS -H "Authorization: Bearer $MFG_TOKEN" "$MFG/api/shipments"
curl -sS -H "Authorization: Bearer $MFG_TOKEN" "$MFG/api/shipments/LOT-2026-0201"
curl -sS -H "Authorization: Bearer $MFG_TOKEN" "$MFG/api/shipments/LOT-2026-0201/history"

# Refresh rotation: the old refresh token is revoked immediately, so store the new pair.
REFRESHED=$(curl -sS -X POST "$MFG/api/auth/refresh" -H 'Content-Type: application/json' \\
  -d "{\\"refreshToken\\":\\"$MFG_REFRESH\\"}")
MFG_TOKEN=$(echo "$REFRESHED" | jq -r .accessToken)
MFG_REFRESH=$(echo "$REFRESHED" | jq -r .refreshToken)

# Logout revokes the refresh token (204). The short-lived access token remains valid until exp.
curl -sS -o /dev/null -w '%{http_code}\\n' -X POST "$MFG/api/auth/logout" \\
  -H 'Content-Type: application/json' -d "{\\"refreshToken\\":\\"$MFG_REFRESH\\"}"
\`\`\`

HTTP error responses are JSON \`{"status": <http>, "error": "<reason>", "message": "<text>"}\`. Authentication failures return \`401\`; role denials enforced at the API edge return \`403\` with a message containing \`ACCESS_DENIED_ROLE\`; chaincode rejections keep the mapping described above (404/403/409/400); commit failures return \`409\`.

## 6. Identities, Admin Roles, Revocation and Governance

- **No super-admin on the ledger.** The chaincode recognizes only the four business roles (\`manufacturer\`, \`logistics\`, \`retailer\`, \`auditor\`) via MSP + X.509 role attribute. Do not add a ledger super-admin for operational tasks.
- **Where admin belongs:** each organization's Fabric admin identity (\`Admin@<domain>\`, admin OU) and CA admin credential perform governance out of band (identity registration, channel membership/config updates, chaincode lifecycle approve/commit). Keep CA admin secrets private; anyone who can register identities can mint any \`role\` attribute.
- **Identity lifecycle with Fabric CA:** register a client with \`--id.attrs 'role=<role>:ecert'\`, enroll it, and use a new identity to change a role (attributes are baked into the certificate).
- **Offboarding / revocation:** revoke at the CA and regenerate the CRL, e.g. \`FABRIC_CA_CLIENT_HOME=<org-admin-home> fabric-ca-client revoke -e <id.name> --caname ca-<org> --gencrl --tls.certfiles <ca-cert>\` (or \`fabric-ca-client gencrl\`). Point the running API's \`FABRIC_CRL_PATH\` file/mount at the new CRL and restart it so the startup check refuses a revoked certificate. For peers to reject the revoked certificate during endorsement/validation, the CRL must also be added to that organization's MSP config in the channel configuration (channel config update signed by org admins).
- **API users, refresh tokens, and JWT secret:** local users live in PostgreSQL \`app_users\` (bcrypt hashes) and refresh tokens in \`refresh_tokens\` (SHA-256 hashes only). Disable or delete a user row to block new logins/refreshes, and call \`POST /api/auth/logout\` or revoke rows to invalidate refresh tokens; already-issued stateless access tokens stay valid until \`exp\` (default 15 minutes), so keep access-token TTL short. Rotate \`APP_SECURITY_JWT_SECRET\` across all API instances together to invalidate every access token, and rotate database credentials with the secret manager. This local JWT/Postgres setup is still a development stand-in; production should terminate TLS, use strong per-environment secrets, and consider OIDC/mTLS at the ingress.

## 7. Chaincode State Machine and Error Codes

| Transaction | Caller | Allowed from | Result |
| --- | --- | --- | --- |
| \`createAsset\` | ManufacturerMSP + manufacturer | Lot ID does not exist; \`quantity > 0\`; \`minTempC < maxTempC\` | Owner ManufacturerMSP, status \`Awaiting Pickup\` |
| \`dispatchToCarrier\` | ManufacturerMSP + manufacturer | Owner ManufacturerMSP, status \`Manufactured\`, \`Quality Verified\`, or \`Awaiting Pickup\` | Owner LogisticsMSP, status \`In Transit\` |
| \`logCheckpoint\` | LogisticsMSP + logistics | Owner LogisticsMSP, status \`In Transit\` or \`Excursion Flagged\` | \`In Transit\` if in range; \`Excursion Flagged\` if out of range. An existing \`Excursion Flagged\` is sticky and is never cleared by a normal checkpoint |
| \`flagExcursion\` | LogisticsMSP + logistics (in custody) or RetailerMSP + retailer (inbound) | Owner LogisticsMSP, status \`In Transit\` (not Recalled, Delivered, or already flagged) | Owner unchanged, status \`Excursion Flagged\` |
| \`confirmDelivery\` | RetailerMSP + retailer | Owner LogisticsMSP, status \`In Transit\` or \`Excursion Flagged\` | Owner RetailerMSP, status \`Delivered\` |
| \`recallAsset\` | ManufacturerMSP + manufacturer | Status is not already \`Recalled\` | Owner unchanged, status \`Recalled\` (terminal) |

Error payload codes returned in \`ChaincodeException\`: \`ACCESS_DENIED_ROLE\`, \`ACCESS_DENIED_OWNER\`, \`ASSET_NOT_FOUND\`, \`ASSET_EXISTS\`, \`INVALID_ARGUMENT\`, \`INVALID_TEMPERATURE_RANGE\`, \`INVALID_STATE\`, \`LOT_RECALLED\`, \`ALREADY_RECALLED\`, \`EXCURSION_ALREADY_FLAGGED\`, \`READ_FAILED\`.

## 8. Security and Limitations

- **Development starter, not production-hardened.** The API requires JWT Bearer tokens from PostgreSQL users and enforces edge role checks, but it serves plain HTTP (tokens and passwords travel in clear text), ships shared demo credentials, a demo JWT secret, and local demo users, has no CORS policy, does not revoke stateless access tokens before expiry, has no refresh-token reuse detection beyond rotation rejection, and signs Fabric transactions with one local PEM private key. Do not expose it to untrusted networks.
- **In production**, terminate TLS in front of the API, replace demo users/secrets with managed credentials and an OIDC/mTLS ingress (or a hardened identity service of your choice), store private keys in an HSM or KMS (not an unencrypted file on disk), issue one identity per human or service with least-privilege \`role\` attributes, restrict PostgreSQL network access and backups, and propagate CA CRLs into channel MSP configuration.
- **RBAC trusts the CA.** The chaincode enforces MSPID + the \`role\` X.509 attribute, so CA registration policy and admin credential protection are part of your security boundary. Role attributes are fixed at enrollment; use a new identity to change a role.
- **Single identity per API process.** Run separate instances (ports/configuration) to act as different roles; a process configured as ManufacturerMSP cannot perform logistics or retailer transactions.
- **Four-org topology required.** MSP IDs are hardcoded to ManufacturerMSP, LogisticsMSP, RetailerMSP, and AuditorMSP. Stock test-network is a two-org network and must be adapted, including endorsement policy and deploying/approving on the participating orgs.
- **Auditor immutability does not mean read privacy.** Reads (\`readAsset\`, \`getAssetHistory\`) are open to any enrolled channel identity; \`getAllAssets\` filters by MSP/role for convenience, not as a confidentiality boundary. Use private data collections if confidentiality between orgs is required.
- **Scale.** \`getAllAssets\` performs a full range query and \`getAssetHistory\` reads the key's history; fine for demos, but add pagination/caching and CouchDB indexes for large ledgers. CouchDB is optional for this chaincode because it uses key-value state and history only.
- **Recall semantics.** \`recallAsset\` changes status to \`Recalled\` and keeps the current custodian in \`ownerMsp\` so the ledger preserves who physically held the lot at recall time; all subsequent state-changing transactions reject recalled lots.
`,
    },
  ];
}
