#!/usr/bin/env bash
# Generates all organization MSPs, TLS certificates, role identities, the channel
# genesis block and the CCAAS chaincode package. Runs inside fabricledger-tools.
source /network/scripts/common.sh

create_peer_org() {
  local org="$1"
  local domain="$2"
  local msp_id="$3"
  local username="$4"
  local role="$5"
  local host="ca-${org}"
  local ca_cert="$CA_ROOT/$org/ca-cert.pem"
  local org_root="$PEER_ORGS_ROOT/$domain"
  local tlsca_name="tlsca.${domain}-cert.pem"

  log "Enrolling ManufacturerMSP-style identities for ${msp_id} (${domain})"
  wait_for_ca "$org" "$host"
  enroll_ca_admin "$org" "$host" "$org_root"
  prepare_org_msp_metadata "$org_root" "$domain" "$ca_cert" "$tlsca_name"
  generate_crl "$org" "$org_root"

  register_identity "$org" "$org_root" peer0 peer0pw peer
  register_identity "$org" "$org_root" "$username" "${username}pw" client "role=${role}:ecert"
  register_identity "$org" "$org_root" "${org}admin" "${org}adminpw" admin

  local peer_base="$PEER_ORGS_ROOT/$domain/peers/peer0.$domain"
  enroll_identity "$org" "$host" "$org_root" peer0 peer0pw "$peer_base/msp"
  copy_msp_metadata "$org_root" "$peer_base/msp" "$ca_cert"
  enroll_tls_identity "$org" "$host" "$org_root" peer0 peer0pw "$peer_base/tls" "peer0.$domain"

  local user_base="$org_root/users/${username}@${domain}"
  enroll_identity "$org" "$host" "$org_root" "$username" "${username}pw" "$user_base/msp"
  copy_msp_metadata "$org_root" "$user_base/msp" "$ca_cert"

  # The Spring Boot gateway config expects predictable user cert/key filenames.
  local cert_src key_src
  cert_src="$(find "$user_base/msp/signcerts" -maxdepth 1 -type f | head -n 1)"
  [ -n "$cert_src" ] || die "no signcert generated for ${username}@${domain}"
  mv "$cert_src" "$user_base/msp/signcerts/${username}@${domain}-cert.pem"
  key_src="$(find "$user_base/msp/keystore" -maxdepth 1 -type f | head -n 1)"
  [ -n "$key_src" ] || die "no private key generated for ${username}@${domain}"
  mv "$key_src" "$user_base/msp/keystore/priv_sk"

  local admin_base="$org_root/users/Admin@${domain}"
  enroll_identity "$org" "$host" "$org_root" "${org}admin" "${org}adminpw" "$admin_base/msp"
  copy_msp_metadata "$org_root" "$admin_base/msp" "$ca_cert"
}

create_orderer_org() {
  local org="orderer"
  local domain="$ORDERER_DOMAIN"
  local host="ca-${org}"
  local ca_cert="$CA_ROOT/$org/ca-cert.pem"
  local org_root="$ORDERER_ORG_ROOT"

  log "Enrolling orderer organization identities (${domain})"
  wait_for_ca "$org" "$host"
  enroll_ca_admin "$org" "$host" "$org_root"
  prepare_org_msp_metadata "$org_root" "$domain" "$ca_cert" "tlsca.${domain}-cert.pem"

  register_identity "$org" "$org_root" orderer ordererpw orderer
  register_identity "$org" "$org_root" ordereradmin ordereradminpw admin

  local orderer_base="$org_root/orderers/orderer.${domain}"
  enroll_identity "$org" "$host" "$org_root" orderer ordererpw "$orderer_base/msp"
  copy_msp_metadata "$org_root" "$orderer_base/msp" "$ca_cert"
  enroll_tls_identity "$org" "$host" "$org_root" orderer ordererpw "$orderer_base/tls" "orderer.${domain}"

  local admin_base="$org_root/users/Admin@${domain}"
  enroll_identity "$org" "$host" "$org_root" ordereradmin ordereradminpw "$admin_base/msp"
  copy_msp_metadata "$org_root" "$admin_base/msp" "$ca_cert"
}

log "Starting crypto bootstrap for channel ${CHANNEL_NAME}"
wait_for_ca orderer ca-orderer
create_orderer_org

create_peer_org manufacturer manufacturer.example.com ManufacturerMSP elena manufacturer
create_peer_org logistics logistics.example.com LogisticsMSP marcus logistics
create_peer_org retailer retailer.example.com RetailerMSP priya retailer
create_peer_org auditor auditor.example.com AuditorMSP david auditor

log "Generating channel genesis block for ${CHANNEL_NAME}"
mkdir -p "$ARTIFACTS"
FABRIC_CFG_PATH="$NETWORK_DIR" configtxgen \
  -profile FabricLedgerChannel \
  -outputBlock "$ARTIFACTS/${CHANNEL_NAME}.block" \
  -channelID "$CHANNEL_NAME"

log "Packaging Java chaincode as CCAAS (${CC_NAME} ${CC_VERSION})"
rm -rf "$NETWORK_DIR/ccaas-package"
mkdir -p "$NETWORK_DIR/ccaas-package/src" "$NETWORK_DIR/ccaas-package/pkg"
cat > "$NETWORK_DIR/ccaas-package/src/connection.json" <<EOF
{
  "address": "supplychain-java-ccaas:9999",
  "dial_timeout": "10s",
  "tls_required": false
}
EOF
cat > "$NETWORK_DIR/ccaas-package/pkg/metadata.json" <<EOF
{
  "type": "ccaas",
  "label": "${CC_LABEL}"
}
EOF
tar -C "$NETWORK_DIR/ccaas-package/src" -czf "$NETWORK_DIR/ccaas-package/pkg/code.tar.gz" .
tar -C "$NETWORK_DIR/ccaas-package/pkg" -czf "$ARTIFACTS/${CC_NAME}.tar.gz" metadata.json code.tar.gz

log "Crypto material, genesis block and CCAAS package generated successfully"
