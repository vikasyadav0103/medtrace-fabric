#!/usr/bin/env bash
# One-command provisioning of the FabricLedger four-organization Hyperledger
# Fabric 2.5 network, Java CCAAS chaincode, and four Spring Boot Gateway APIs.
#
# Run from WSL (Docker Desktop Linux engine must be running):
#   bash fabric/network/up.sh
#
# Optional env (or set in fabric/network/.env, see .env.example):
#   FABRIC_BIND_IP=127.0.0.1   Host IP to bind published ports to (default: 127.0.0.1).
#                              Use 0.0.0.0 for all interfaces, or a specific LAN IP.
#   APP_SECURITY_JWT_SECRET=... Shared HS256 JWT secret for the four APIs (min 32 UTF-8
#                              bytes). Defaults to the local demo secret in compose.yaml.
#   RUN_SMOKE_TEST=0           Skip the end-to-end API/chaincode smoke test.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# Load optional local settings (FABRIC_BIND_IP, etc.). Shell vars already set
# in the environment take precedence over .env values.
if [ -f "$SCRIPT_DIR/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$SCRIPT_DIR/.env"
  set +a
fi

FABRIC_BIND_IP="${FABRIC_BIND_IP:-127.0.0.1}"
export FABRIC_BIND_IP
RUN_SMOKE_TEST="${RUN_SMOKE_TEST:-1}"
CHANNEL_NAME="${CHANNEL_NAME:-supplychain-channel}"
CC_NAME="${CC_NAME:-supplychain-java}"

# For display: when bound to all interfaces, show a reachable host IP if we can.
DISPLAY_HOST="$FABRIC_BIND_IP"
if [ "$DISPLAY_HOST" = "0.0.0.0" ]; then
  DISPLAY_HOST="$(hostname -I 2>/dev/null | awk '{print $1}')"
  DISPLAY_HOST="${DISPLAY_HOST:-<your-host-ip>}"
fi

step() {
  printf '\n========== %s ==========\n' "$*"
}

tools_run() {
  docker compose --profile tools run --rm --no-deps tools "$@"
}

step "1/7 Cleaning any previous FabricLedger network state"
bash "$SCRIPT_DIR/down.sh" >/dev/null 2>&1 || true
mkdir -p organizations

step "2/7 Starting the five Fabric CAs"
docker compose up -d \
  ca-orderer ca-manufacturer ca-logistics ca-retailer ca-auditor

step "3/7 Building the Fabric CLI toolbox and generating identities, MSPs, genesis block and CCAAS package"
docker compose --profile tools build tools
tools_run /network/scripts/crypto.sh

step "4/7 Starting the Raft orderer and four peers, then creating the channel and joining peers"
docker compose up -d \
  orderer.example.com \
  peer0.manufacturer.example.com \
  peer0.logistics.example.com \
  peer0.retailer.example.com \
  peer0.auditor.example.com
tools_run /network/scripts/channel.sh

step "5/7 Installing, approving and committing the Java chaincode on all four organizations"
tools_run /network/scripts/chaincode.sh

step "6/7 Building and starting PostgreSQL, the CCAAS chaincode server and four Spring Boot Gateway APIs"
docker compose --profile chaincode --env-file ccaas.env up -d --build chaincode
docker compose up -d --build postgres api-manufacturer api-logistics api-retailer api-auditor

step "7/7 Verifying the live Fabric network through the Spring Boot APIs"
if [ "$RUN_SMOKE_TEST" = "1" ]; then
  tools_run /network/scripts/smoke-test.sh
else
  echo "RUN_SMOKE_TEST=0; skipping API smoke test."
fi

cat <<EOF

FabricLedger live network is up.
  Bind IP:    ${FABRIC_BIND_IP} (change in fabric/network/.env, see .env.example)
  Channel:    ${CHANNEL_NAME}
  Chaincode:  ${CC_NAME} (Java CCAAS, endorsement AND(ManufacturerMSP, LogisticsMSP, RetailerMSP))
  APIs:       http://${DISPLAY_HOST}:8080  ManufacturerMSP (role=manufacturer, demo user elena / elena-pw)
              http://${DISPLAY_HOST}:8081  LogisticsMSP    (role=logistics,    demo user marcus / marcus-pw)
              http://${DISPLAY_HOST}:8082  RetailerMSP     (role=retailer,     demo user priya / priya-pw)
              http://${DISPLAY_HOST}:8083  AuditorMSP      (role=auditor,      demo user david / david-pw)
  Auth:       POST /api/auth/login returns Bearer JWT + refresh token; /refresh rotates; /logout revokes refresh token.
  Postgres:   ${DISPLAY_HOST}:55432 (db fabricledger_auth, user fabricledger, local demo password in compose.yaml)
  Auth note:  demo users/passwords live in the Flyway seed (V1__auth_schema.sql) and the JWT secret in compose.yaml; replace before any non-local use.
  Identity:   docker compose --profile tools run --rm --no-deps tools /network/scripts/identity.sh --help
  Tear down:  bash fabric/network/down.sh
EOF
