#!/usr/bin/env bash
# Shared configuration and helpers for the FabricLedger Docker network scripts.
# These scripts run inside the fabricledger-tools container (see compose.yaml).

set -euo pipefail
umask 022

NETWORK_DIR="${NETWORK_DIR:-/network}"
cd "$NETWORK_DIR"

CHANNEL_NAME="${CHANNEL_NAME:-supplychain-channel}"
CC_NAME="${CC_NAME:-supplychain-java}"
CC_VERSION="${CC_VERSION:-1.2.0}"
CC_SEQUENCE="${CC_SEQUENCE:-1}"
CC_LABEL="${CC_LABEL:-${CC_NAME}_${CC_VERSION}}"
CC_ENDORSEMENT_POLICY="${CC_ENDORSEMENT_POLICY:-AND('ManufacturerMSP.peer','LogisticsMSP.peer','RetailerMSP.peer')}"

ORG_ROOT="$NETWORK_DIR/organizations"
CA_ROOT="$ORG_ROOT/fabric-ca"
PEER_ORGS_ROOT="$ORG_ROOT/peerOrganizations"
ORDERER_ORG_ROOT="$ORG_ROOT/ordererOrganizations/example.com"
ORDERER_DOMAIN="example.com"
ARTIFACTS="$NETWORK_DIR/channel-artifacts"

ORDERER_CA="$ORDERER_ORG_ROOT/tlsca/tlsca.${ORDERER_DOMAIN}-cert.pem"
ORDERER_TLS_CA="$ORDERER_ORG_ROOT/orderers/orderer.example.com/tls/ca.crt"
ORDERER_TLS_CERT="$ORDERER_ORG_ROOT/orderers/orderer.example.com/tls/server.crt"
ORDERER_TLS_KEY="$ORDERER_ORG_ROOT/orderers/orderer.example.com/tls/server.key"

log() {
  printf '\n[%s] %s\n' "$(date +%H:%M:%S)" "$*"
}

die() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

wait_for_ca() {
  local org="$1"
  local host="$2"
  local ca_cert="$CA_ROOT/$org/ca-cert.pem"
  local tmp
  for _ in $(seq 1 60); do
    if [ -f "$ca_cert" ]; then
      tmp="$(mktemp -d)"
      if FABRIC_CA_CLIENT_HOME="$tmp" fabric-ca-client getcainfo \
        -u "https://${host}:7054" --caname "ca-${org}" \
        --tls.certfiles "$ca_cert" >/dev/null 2>&1; then
        rm -rf "$tmp"
        return 0
      fi
      rm -rf "$tmp"
    fi
    sleep 2
  done
  die "Fabric CA ca-${org} at ${host}:7054 did not become ready"
}

write_nodeou_config() {
  local msp_dir="$1"
  mkdir -p "$msp_dir"
  cat > "$msp_dir/config.yaml" <<'EOF'
NodeOUs:
  Enable: true
  ClientOUIdentifier:
    Certificate: cacerts/ca-cert.pem
    OrganizationalUnitIdentifier: client
  PeerOUIdentifier:
    Certificate: cacerts/ca-cert.pem
    OrganizationalUnitIdentifier: peer
  AdminOUIdentifier:
    Certificate: cacerts/ca-cert.pem
    OrganizationalUnitIdentifier: admin
  OrdererOUIdentifier:
    Certificate: cacerts/ca-cert.pem
    OrganizationalUnitIdentifier: orderer
EOF
}

copy_ca_to_msp() {
  local msp_dir="$1"
  local ca_cert="$2"
  mkdir -p "$msp_dir/cacerts"
  cp "$ca_cert" "$msp_dir/cacerts/ca-cert.pem"
}

prepare_org_msp_metadata() {
  local org_root="$1"
  local domain="$2"
  local ca_cert="$3"
  local tlsca_name="$4"

  write_nodeou_config "$org_root/msp"
  copy_ca_to_msp "$org_root/msp" "$ca_cert"
  mkdir -p "$org_root/msp/tlscacerts" "$org_root/tlsca" "$org_root/ca"
  cp "$ca_cert" "$org_root/msp/tlscacerts/$tlsca_name"
  cp "$ca_cert" "$org_root/tlsca/$tlsca_name"
  cp "$ca_cert" "$org_root/ca/ca.${domain}-cert.pem"
}

enroll_ca_admin() {
  local org="$1"
  local host="$2"
  local org_root="$3"
  mkdir -p "$org_root"
  FABRIC_CA_CLIENT_HOME="$org_root" fabric-ca-client enroll \
    -u "https://admin:adminpw@${host}:7054" \
    --caname "ca-${org}" \
    --tls.certfiles "$CA_ROOT/$org/ca-cert.pem" >/dev/null
}

peer_org_domain() {
  case "$1" in
    manufacturer) echo "manufacturer.example.com" ;;
    logistics) echo "logistics.example.com" ;;
    retailer) echo "retailer.example.com" ;;
    auditor) echo "auditor.example.com" ;;
    *) return 1 ;;
  esac
}

peer_org_msp_id() {
  case "$1" in
    manufacturer) echo "ManufacturerMSP" ;;
    logistics) echo "LogisticsMSP" ;;
    retailer) echo "RetailerMSP" ;;
    auditor) echo "AuditorMSP" ;;
    *) return 1 ;;
  esac
}

# Generates a fresh CRL from the org's CA and keeps a canonical copy at
# $org_root/msp/crls/crl.pem (mounted read-only into that org's Spring Boot API).
generate_crl() {
  local org="$1"
  local org_root="$2"
  local ca_cert="$CA_ROOT/$org/ca-cert.pem"
  FABRIC_CA_CLIENT_HOME="$org_root" fabric-ca-client gencrl \
    --caname "ca-${org}" \
    --tls.certfiles "$ca_cert" >/dev/null
  local canonical="$org_root/msp/crls/crl.pem"
  local found
  found="$(find "$org_root" -type f -path '*crls*' -name '*.pem' -printf '%T@ %p\n' 2>/dev/null \
    | sort -nr | head -n 1 | cut -d' ' -f2- || true)"
  if [ -z "$found" ]; then
    die "CRL generation for ${org} did not produce a CRL under ${org_root}"
  fi
  if [ "$found" != "$canonical" ]; then
    mkdir -p "$org_root/msp/crls"
    cp "$found" "$canonical"
  fi
}

register_identity() {
  local org="$1"
  local org_root="$2"
  local name="$3"
  local secret="$4"
  local type="$5"
  local attrs="${6:-}"
  local args=(
    register
    --caname "ca-${org}"
    --id.name "$name"
    --id.secret "$secret"
    --id.type "$type"
    --tls.certfiles "$CA_ROOT/$org/ca-cert.pem"
  )
  if [ -n "$attrs" ]; then
    args+=(--id.attrs "$attrs")
  fi
  FABRIC_CA_CLIENT_HOME="$org_root" fabric-ca-client "${args[@]}" >/dev/null
}

enroll_identity() {
  local org="$1"
  local host="$2"
  local org_root="$3"
  local name="$4"
  local secret="$5"
  local msp_dir="$6"
  mkdir -p "$(dirname "$msp_dir")"
  FABRIC_CA_CLIENT_HOME="$org_root" fabric-ca-client enroll \
    -u "https://${name}:${secret}@${host}:7054" \
    --caname "ca-${org}" \
    -M "$msp_dir" \
    --tls.certfiles "$CA_ROOT/$org/ca-cert.pem" >/dev/null
}

enroll_tls_identity() {
  local org="$1"
  local host="$2"
  local org_root="$3"
  local name="$4"
  local secret="$5"
  local tls_dir="$6"
  local primary_host="$7"
  local ca_cert="$CA_ROOT/$org/ca-cert.pem"
  mkdir -p "$(dirname "$tls_dir")"
  FABRIC_CA_CLIENT_HOME="$org_root" fabric-ca-client enroll \
    -u "https://${name}:${secret}@${host}:7054" \
    --caname "ca-${org}" \
    -M "$tls_dir" \
    --enrollment.profile tls \
    --csr.hosts "$primary_host" \
    --csr.hosts localhost \
    --csr.hosts 127.0.0.1 \
    --tls.certfiles "$ca_cert" >/dev/null
  cp "$tls_dir/tlscacerts/"* "$tls_dir/ca.crt"
  cp "$tls_dir/signcerts/"* "$tls_dir/server.crt"
  cp "$tls_dir/keystore/"* "$tls_dir/server.key"
}

copy_msp_metadata() {
  local org_root="$1"
  local target_msp="$2"
  local ca_cert="$3"
  cp "$org_root/msp/config.yaml" "$target_msp/config.yaml"
  copy_ca_to_msp "$target_msp" "$ca_cert"
}

# Sets peer CLI environment for one organization. Usage: set_peer_env ORG_USER ORG_DOMAIN MSP_ID
set_peer_env() {
  local org="$1"
  local domain="$2"
  local msp_id="$3"
  export CORE_PEER_LOCALMSPID="$msp_id"
  export CORE_PEER_ADDRESS="peer0.${domain}:7051"
  export CORE_PEER_TLS_ENABLED=true
  export CORE_PEER_TLS_ROOTCERT_FILE="$PEER_ORGS_ROOT/$domain/tlsca/tlsca.${domain}-cert.pem"
  export CORE_PEER_MSPCONFIGPATH="$PEER_ORGS_ROOT/$domain/users/Admin@${domain}/msp"
  export FABRIC_CFG_PATH=/etc/hyperledger/fabric
}
