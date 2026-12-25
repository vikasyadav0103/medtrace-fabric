package com.example.fabric.chaincode;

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
    name = "supplychain-java",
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
