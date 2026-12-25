#!/usr/bin/env bash
# Installs, approves and commits the Java chaincode definition on all four
# organizations, using the three-organization endorsement policy. Writes
# ccaas.env with the computed package ID for the chaincode container.
source /network/scripts/common.sh

PACKAGE_FILE="$ARTIFACTS/${CC_NAME}.tar.gz"
[ -f "$PACKAGE_FILE" ] || die "missing chaincode package $PACKAGE_FILE (run crypto.sh first)"

PEER_SPECS=(
  "manufacturer.example.com ManufacturerMSP"
  "logistics.example.com LogisticsMSP"
  "retailer.example.com RetailerMSP"
  "auditor.example.com AuditorMSP"
)

log "Installing chaincode package on all four peers"
for spec in "${PEER_SPECS[@]}"; do
  read -r domain msp_id <<< "$spec"
  set_peer_env "$domain" "$domain" "$msp_id"
  if ! install_out="$(peer lifecycle chaincode install "$PACKAGE_FILE" 2>&1)"; then
    if ! grep -qi "already successfully installed\|already installed" <<< "$install_out"; then
      printf '%s\n' "$install_out" >&2
      die "chaincode install failed on ${msp_id}"
    fi
  fi
done

set_peer_env manufacturer.example.com manufacturer.example.com ManufacturerMSP
PACKAGE_ID="$(peer lifecycle chaincode queryinstalled --output json \
  | jq -r --arg lbl "$CC_LABEL" '.installed_chaincodes[] | select(.["label"] == $lbl) | .package_id' \
  | head -n 1)"
[ -n "$PACKAGE_ID" ] || die "could not determine installed package ID for label ${CC_LABEL}"
log "Installed package ID: ${PACKAGE_ID}"

log "Approving chaincode definition on all four organizations"
for spec in "${PEER_SPECS[@]}"; do
  read -r domain msp_id <<< "$spec"
  set_peer_env "$domain" "$domain" "$msp_id"
  if ! peer lifecycle chaincode approveformyorg \
      -o orderer.example.com:7050 \
      --channelID "$CHANNEL_NAME" \
      --name "$CC_NAME" \
      --version "$CC_VERSION" \
      --package-id "$PACKAGE_ID" \
      --sequence "$CC_SEQUENCE" \
      --signature-policy "$CC_ENDORSEMENT_POLICY" \
      --tls --cafile "$ORDERER_TLS_CA" \
      --connTimeout 30s > /tmp/approve-${domain}.log 2>&1; then
    cat /tmp/approve-${domain}.log >&2
    die "approveformyorg failed for ${msp_id}"
  fi
done

log "Checking commit readiness"
set_peer_env manufacturer.example.com manufacturer.example.com ManufacturerMSP
READINESS="$(peer lifecycle chaincode checkcommitreadiness \
  --channelID "$CHANNEL_NAME" \
  --name "$CC_NAME" \
  --version "$CC_VERSION" \
  --sequence "$CC_SEQUENCE" \
  --signature-policy "$CC_ENDORSEMENT_POLICY" \
  --output json)"
printf '%s\n' "$READINESS"
for msp_id in ManufacturerMSP LogisticsMSP RetailerMSP AuditorMSP; do
  if ! printf '%s' "$READINESS" | jq -e --arg msp "$msp_id" '.approvals[$msp] == true' >/dev/null; then
    die "definition not approved by ${msp_id}"
  fi
done

log "Committing chaincode definition"
set_peer_env manufacturer.example.com manufacturer.example.com ManufacturerMSP
PEER_CONN_PARMS=()
for spec in "${PEER_SPECS[@]}"; do
  read -r domain msp_id <<< "$spec"
  PEER_CONN_PARMS+=(--peerAddresses "peer0.${domain}:7051" --tlsRootCertFiles "$PEER_ORGS_ROOT/$domain/tlsca/tlsca.${domain}-cert.pem")
done
if ! peer lifecycle chaincode commit \
    -o orderer.example.com:7050 \
    --channelID "$CHANNEL_NAME" \
    --name "$CC_NAME" \
    --version "$CC_VERSION" \
    --sequence "$CC_SEQUENCE" \
    --signature-policy "$CC_ENDORSEMENT_POLICY" \
    "${PEER_CONN_PARMS[@]}" \
    --tls --cafile "$ORDERER_TLS_CA" \
    --connTimeout 30s > /tmp/commit-cc.log 2>&1; then
  cat /tmp/commit-cc.log >&2
  die "chaincode commit failed"
fi

log "Querying committed definition on all four peers"
for spec in "${PEER_SPECS[@]}"; do
  read -r domain msp_id <<< "$spec"
  set_peer_env "$domain" "$domain" "$msp_id"
  query_out="$(peer lifecycle chaincode querycommitted --channelID "$CHANNEL_NAME" --name "$CC_NAME" 2>&1)" || {
    printf '%s\n' "$query_out" >&2
    die "querycommitted failed on ${msp_id}"
  }
  printf '%s\n' "$query_out" | grep -q "Sequence: ${CC_SEQUENCE}" || die "unexpected committed definition on ${msp_id}: ${query_out}"
done

printf 'CHAINCODE_ID=%s\n' "$PACKAGE_ID" > "$NETWORK_DIR/ccaas.env"
log "Chaincode ${CC_NAME} ${CC_VERSION} sequence ${CC_SEQUENCE} committed on all four organizations"
