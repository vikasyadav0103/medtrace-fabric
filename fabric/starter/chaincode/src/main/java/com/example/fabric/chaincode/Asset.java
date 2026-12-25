package com.example.fabric.chaincode;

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
