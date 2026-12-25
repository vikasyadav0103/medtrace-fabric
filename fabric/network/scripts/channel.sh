#!/usr/bin/env bash
# Creates the channel on the orderer (channel participation API) and joins all
# four peers to it. Runs inside fabricledger-tools after the peer containers start.
source /network/scripts/common.sh

BLOCK_FILE="$ARTIFACTS/${CHANNEL_NAME}.block"
[ -f "$BLOCK_FILE" ] || die "missing channel block $BLOCK_FILE (run crypto.sh first)"

log "Adding ${CHANNEL_NAME} to the orderer via osnadmin"
osnadmin_ok=false
for attempt in $(seq 1 45); do
  if osnadmin channel join \
      --channelID "$CHANNEL_NAME" \
      --config-block "$BLOCK_FILE" \
      -o orderer.example.com:7053 \
      --ca-file "$ORDERER_TLS_CA" \
      --client-cert "$ORDERER_TLS_CERT" \
      --client-key "$ORDERER_TLS_KEY" > /tmp/osnadmin-join.log 2>&1; then
    osnadmin_ok=true
    break
  fi
  if grep -qi "already exists" /tmp/osnadmin-join.log 2>/dev/null; then
    osnadmin_ok=true
    break
  fi
  sleep 2
done
if [ "$osnadmin_ok" != true ]; then
  cat /tmp/osnadmin-join.log >&2 || true
  die "osnadmin channel join failed"
fi

for attempt in $(seq 1 30); do
  if osnadmin channel list -o orderer.example.com:7053 \
      --ca-file "$ORDERER_TLS_CA" \
      --client-cert "$ORDERER_TLS_CERT" \
      --client-key "$ORDERER_TLS_KEY" 2>/dev/null | grep -q "\"name\": \"${CHANNEL_NAME}\""; then
    break
  fi
  sleep 2
done

join_peer() {
  local domain="$1"
  local msp_id="$2"
  log "Joining peer0.${domain} to ${CHANNEL_NAME}"
  set_peer_env "$domain" "$domain" "$msp_id"
  local joined=false
  for attempt in $(seq 1 45); do
    if peer channel join -b "$BLOCK_FILE" > /tmp/peer-join-${domain}.log 2>&1; then
      joined=true
      break
    fi
    if grep -qi "already exists" /tmp/peer-join-${domain}.log 2>/dev/null; then
      joined=true
      break
    fi
    sleep 2
  done
  if [ "$joined" != true ]; then
    cat /tmp/peer-join-${domain}.log >&2 || true
    die "peer0.${domain} failed to join ${CHANNEL_NAME}"
  fi
  peer channel list > /tmp/peer-channel-list-${domain}.log 2>&1 || true
  grep -q "$CHANNEL_NAME" /tmp/peer-channel-list-${domain}.log || die "peer0.${domain} did not report channel ${CHANNEL_NAME}"
}

join_peer manufacturer.example.com ManufacturerMSP
join_peer logistics.example.com LogisticsMSP
join_peer retailer.example.com RetailerMSP
join_peer auditor.example.com AuditorMSP

log "All four peers joined ${CHANNEL_NAME}"
