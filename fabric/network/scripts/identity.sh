#!/usr/bin/env bash
# Identity lifecycle helper for the FabricLedger network.
# Runs inside the fabricledger-tools container against the running CAs.
#
# Usage:
#   identity.sh list <org> [name]
#   identity.sh create <org> <name> <manufacturer|logistics|retailer|auditor> [secret]
#   identity.sh revoke <org> <name>
#
# <org> is one of: manufacturer, logistics, retailer, auditor.
# Admin/governance actions use the org CA admin credentials created by crypto.sh;
# there is no on-chain super-admin role.
source /network/scripts/common.sh

usage() {
  cat <<'EOF'
Usage:
  identity.sh list <org> [name]
  identity.sh create <org> <name> <role> [secret]
  identity.sh revoke <org> <name>

org:  manufacturer | logistics | retailer | auditor
role: manufacturer | logistics | retailer | auditor
EOF
}

valid_org() {
  case "$1" in
    manufacturer|logistics|retailer|auditor) return 0 ;;
    *) return 1 ;;
  esac
}

valid_role() {
  case "$1" in
    manufacturer|logistics|retailer|auditor) return 0 ;;
    *) return 1 ;;
  esac
}

require_org() {
  local org="$1"
  if ! valid_org "$org"; then
    die "unknown org '${org}' (expected manufacturer|logistics|retailer|auditor)"
  fi
  local domain
  domain="$(peer_org_domain "$org")"
  ORG_DOMAIN="$domain"
  ORG_MSP="$(peer_org_msp_id "$org")"
  ORG_ROOT="$PEER_ORGS_ROOT/$domain"
  ORG_CA_CERT="$CA_ROOT/$org/ca-cert.pem"
  ORG_CA_NAME="ca-$org"
  if [ ! -f "$ORG_CA_CERT" ] || [ ! -d "$ORG_ROOT/msp" ]; then
    die "org ${org} is not bootstrapped yet; run fabric/network/up.sh first"
  fi
}

cmd_list() {
  local org="${1:-}"
  local name="${2:-}"
  [ -n "$org" ] || { usage; exit 1; }
  require_org "$org"
  local args=(identity list --caname "$ORG_CA_NAME" --tls.certfiles "$ORG_CA_CERT")
  if [ -n "$name" ]; then
    args+=(--id "$name")
  fi
  echo "CA identities for ${ORG_MSP} (${ORG_DOMAIN}):"
  FABRIC_CA_CLIENT_HOME="$ORG_ROOT" fabric-ca-client "${args[@]}"
}

cmd_create() {
  local org="${1:-}" name="${2:-}" role="${3:-}" secret="${4:-}"
  [ -n "$org" ] && [ -n "$name" ] && [ -n "$role" ] || { usage; exit 1; }
  require_org "$org"
  if ! valid_role "$role"; then
    die "invalid role '${role}' (expected manufacturer|logistics|retailer|auditor)"
  fi
  if ! [[ "$name" =~ ^[a-z][a-z0-9-]{1,31}$ ]]; then
    die "invalid identity name '${name}' (use lowercase letters, digits, '-' ; 2-32 chars)"
  fi
  if [ -z "$secret" ]; then
    secret="$(dd if=/dev/urandom bs=32 count=1 2>/dev/null | od -An -tx1 | tr -d ' \n' | cut -c1-24)"
  fi
  if [ "${#secret}" -lt 8 ]; then
    die "secret must be at least 8 characters"
  fi

  echo "Registering identity ${name} in ${ORG_MSP} with role=${role} ..."
  register_identity "$org" "$ORG_ROOT" "$name" "$secret" client "role=${role}:ecert"

  local user_base="$ORG_ROOT/users/${name}@${ORG_DOMAIN}"
  local msp_dir="$user_base/msp"
  echo "Enrolling ${name}@${ORG_DOMAIN} ..."
  enroll_identity "$org" "ca-${org}" "$ORG_ROOT" "$name" "$secret" "$msp_dir"
  copy_msp_metadata "$ORG_ROOT" "$msp_dir" "$ORG_CA_CERT"

  local cert_src key_src
  cert_src="$(find "$msp_dir/signcerts" -maxdepth 1 -type f | head -n 1)"
  [ -n "$cert_src" ] || die "no signcert generated for ${name}@${ORG_DOMAIN}"
  mv "$cert_src" "$msp_dir/signcerts/${name}@${ORG_DOMAIN}-cert.pem"
  key_src="$(find "$msp_dir/keystore" -maxdepth 1 -type f | head -n 1)"
  [ -n "$key_src" ] || die "no private key generated for ${name}@${ORG_DOMAIN}"
  mv "$key_src" "$msp_dir/keystore/priv_sk"

  echo
  echo "Identity created."
  echo "  MSP:       ${ORG_MSP}"
  echo "  Name:      ${name}@${ORG_DOMAIN}"
  echo "  Role:      ${role} (X.509 attribute role=${role})"
  echo "  Secret:    ${secret}   # shown once; use it to re-enroll if needed"
  echo "  Cert:      ${msp_dir}/signcerts/${name}@${ORG_DOMAIN}-cert.pem"
  echo "  Key:       ${msp_dir}/keystore/priv_sk"
  echo
  echo "To use it, point an API instance at these cert/key files (and MSP ${ORG_MSP}),"
  echo "and set APP_SECURITY_ROLE=${role}. Add a matching login user (bcrypt hash) to"
  echo "PostgreSQL table app_users with app_role='${role}'; see db/migration/V1__auth_schema.sql."
}

cmd_revoke() {
  local org="${1:-}" name="${2:-}"
  [ -n "$org" ] && [ -n "$name" ] || { usage; exit 1; }
  require_org "$org"
  echo "Revoking all certificates for identity '${name}' at CA ${ORG_CA_NAME} ..."
  FABRIC_CA_CLIENT_HOME="$ORG_ROOT" fabric-ca-client revoke \
    -e "$name" \
    --caname "$ORG_CA_NAME" \
    --gencrl \
    --tls.certfiles "$ORG_CA_CERT"
  generate_crl "$org" "$ORG_ROOT"

  echo
  echo "Revoked '${name}' for ${ORG_MSP}."
  echo "  CRL: $ORG_ROOT/msp/crls/crl.pem"
  echo
  echo "Next steps (operational, not automatic):"
  echo "  1. Restart any API container that uses this identity; with FABRIC_CRL_PATH mounted"
  echo "     it will refuse to start because its certificate is revoked."
  echo "  2. Disable/delete or rotate that caller's app_users row (bcrypt) and revoke its"
  echo "     refresh_tokens rows in PostgreSQL; existing JWTs stay valid until expiry."
  echo "  3. For peers to reject the revoked certificate on-chain, add the updated CRL to"
  echo "     ${ORG_MSP}'s MSP in the channel configuration (channel config update signed"
  echo "     by the org admins). This script does not modify the channel config."
}

action="${1:-}"
case "$action" in
  list) shift; cmd_list "$@" ;;
  create) shift; cmd_create "$@" ;;
  revoke) shift; cmd_revoke "$@" ;;
  -h|--help|help|"") usage ;;
  *) usage; exit 1 ;;
esac
