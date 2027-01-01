package com.example.fabric.api;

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
