#!/usr/bin/env bash
# End-to-end verification against the four live Spring Boot Gateway APIs.
# Runs inside fabricledger-tools on the Docker network. Exits non-zero on the
# first failed assertion so `up.sh` fails loudly if the network is unhealthy.
set -euo pipefail

# Inside the Docker network every API container listens on port 8080; the host
# publishes them on 8080-8083 for browser/curl use from outside the network.
M="http://api-manufacturer:8080"
L="http://api-logistics:8080"
R="http://api-retailer:8080"
A="http://api-auditor:8080"

PASS=0
FAIL=0
HTTP_CODE=""
RESP=""

ok() {
  PASS=$((PASS + 1))
  printf '  PASS  %s\n' "$1"
}

fail() {
  FAIL=$((FAIL + 1))
  printf '  FAIL  %s\n' "$1"
  printf '        HTTP %s body: %s\n' "$HTTP_CODE" "$RESP" >&2
}

token_for_url() {
  case "$1" in
    "$M"/*) printf '%s' "$M_TOKEN" ;;
    "$L"/*) printf '%s' "$L_TOKEN" ;;
    "$R"/*) printf '%s' "$R_TOKEN" ;;
    "$A"/*) printf '%s' "$A_TOKEN" ;;
    *) return 1 ;;
  esac
}

wait_api() {
  local url="$1"
  local label="$2"
  local user="$3"
  local password="$4"
  local base="${url%/api/shipments}"
  for _ in $(seq 1 90); do
    local login_body token code
    login_body="$(curl -sS -X POST "$base/api/auth/login" -H 'Content-Type: application/json' \
      -d "{\"username\":\"${user}\",\"password\":\"${password}\"}" 2>/dev/null || true)"
    token="$(printf '%s' "$login_body" | jq -r '.accessToken // empty' 2>/dev/null || true)"
    if [ -n "$token" ]; then
      code="$(curl -s -o /dev/null -w '%{http_code}' \
        -H "Authorization: Bearer ${token}" "$url" || true)"
      if [ "$code" = "200" ]; then
        return 0
      fi
    fi
    sleep 2
  done
  printf 'API %s did not become ready at %s\n' "$label" "$url" >&2
  exit 1
}

login() {
  local base="$1"
  local username="$2"
  local password="$3"
  HTTP_CODE="$(curl -sS -o /tmp/smoke-resp.json -w '%{http_code}' \
    -X POST "$base/api/auth/login" -H 'Content-Type: application/json' \
    -d "{\"username\":\"${username}\",\"password\":\"${password}\"}")"
  RESP="$(cat /tmp/smoke-resp.json)"
}

request() {
  local method="$1"
  local url="$2"
  local body="${3:-}"
  local token
  if [ "$#" -ge 4 ]; then
    token="$4"
  else
    token="$(token_for_url "$url")"
  fi
  local args=(-sS -o /tmp/smoke-resp.json -w '%{http_code}')
  if [ -n "$token" ]; then
    args+=(-H "Authorization: Bearer $token")
  fi
  if [ "$method" = "GET" ]; then
    HTTP_CODE="$(curl "${args[@]}" "$url")"
  else
    HTTP_CODE="$(curl "${args[@]}" -X "$method" \
      -H 'Content-Type: application/json' -d "$body" "$url")"
  fi
  RESP="$(cat /tmp/smoke-resp.json)"
}

expect_status() {
  local expected="$1"
  local label="$2"
  if [ "$HTTP_CODE" = "$expected" ]; then
    ok "${label} -> HTTP ${expected}"
  else
    fail "${label} expected HTTP ${expected}"
  fi
}

expect_json() {
  local expr="$1"
  local label="$2"
  if printf '%s' "$RESP" | jq -e "$expr" >/dev/null 2>&1; then
    ok "${label}"
  else
    fail "${label} (jq: ${expr})"
  fi
}

expect_message() {
  local needle="$1"
  local label="$2"
  expect_json ".message | contains(\"${needle}\")" "$label"
}

printf '\nWaiting for PostgreSQL and all four Spring Boot Gateway APIs...\n'
wait_api "$M/api/shipments" "Manufacturer" elena elena-pw
wait_api "$L/api/shipments" "Logistics" marcus marcus-pw
wait_api "$R/api/shipments" "Retailer" priya priya-pw
wait_api "$A/api/shipments" "Auditor" david david-pw

printf '\nLogging in to all four APIs with PostgreSQL-backed users...\n'
login "$M" elena elena-pw
expect_status 200 "Manufacturer login"
expect_json '.tokenType == "Bearer" and .role == "manufacturer" and .username == "elena" and .expiresIn == 900 and (.accessToken | split(".") | length == 3) and (.refreshToken | length > 0)' "Manufacturer login returns JWT + refresh token"
M_TOKEN="$(printf '%s' "$RESP" | jq -r .accessToken)"
M_REFRESH="$(printf '%s' "$RESP" | jq -r .refreshToken)"

login "$L" marcus marcus-pw
expect_status 200 "Logistics login"
expect_json '.role == "logistics" and .username == "marcus" and (.accessToken | split(".") | length == 3) and (.refreshToken | length > 0)' "Logistics login returns JWT + refresh token"
L_TOKEN="$(printf '%s' "$RESP" | jq -r .accessToken)"
L_REFRESH="$(printf '%s' "$RESP" | jq -r .refreshToken)"

login "$R" priya priya-pw
expect_status 200 "Retailer login"
expect_json '.role == "retailer" and .username == "priya" and (.accessToken | split(".") | length == 3) and (.refreshToken | length > 0)' "Retailer login returns JWT + refresh token"
R_TOKEN="$(printf '%s' "$RESP" | jq -r .accessToken)"
R_REFRESH="$(printf '%s' "$RESP" | jq -r .refreshToken)"

login "$A" david david-pw
expect_status 200 "Auditor login"
expect_json '.role == "auditor" and .username == "david" and (.accessToken | split(".") | length == 3) and (.refreshToken | length > 0)' "Auditor login returns JWT + refresh token"
A_TOKEN="$(printf '%s' "$RESP" | jq -r .accessToken)"
A_REFRESH="$(printf '%s' "$RESP" | jq -r .refreshToken)"

SUFFIX="$(date +%s)"
LOT_A="LOT-E2E-A-${SUFFIX}"
LOT_B="LOT-E2E-B-${SUFFIX}"

printf '\n[1] JWT authentication, refresh rotation, logout and edge role checks\n'
request GET "$M/api/shipments" "" ""
expect_status 401 "unauthenticated request is rejected"
expect_message "Authentication required" "401 body explains authentication"

request GET "$M/api/shipments" "" "not-a-jwt"
expect_status 401 "malformed Bearer token is rejected"

request GET "$L/api/shipments" "" "$M_TOKEN"
expect_status 401 "Manufacturer JWT is rejected by Logistics API"

request GET "$A/api/shipments" "" "$M_TOKEN"
expect_status 401 "Manufacturer JWT is rejected by Auditor API"

login "$M" elena wrong-pw
expect_status 401 "wrong password login is rejected"
expect_message "Invalid username or password" "401 login body explains failure"

login "$M" marcus marcus-pw
expect_status 401 "another role's user cannot log in to Manufacturer API"

login "$M" nobody nobody-pw
expect_status 401 "unknown user login is rejected"

OLD_M_REFRESH="$M_REFRESH"
request POST "$M/api/auth/refresh" "{\"refreshToken\":\"${OLD_M_REFRESH}\"}" ""
expect_status 200 "Manufacturer refresh rotates the token pair"
expect_json '.tokenType == "Bearer" and .role == "manufacturer" and .username == "elena" and (.accessToken | split(".") | length == 3) and (.refreshToken | length > 0)' "refresh returns a new JWT + refresh token"
M_TOKEN="$(printf '%s' "$RESP" | jq -r .accessToken)"
M_REFRESH="$(printf '%s' "$RESP" | jq -r .refreshToken)"

request POST "$M/api/auth/refresh" "{\"refreshToken\":\"${OLD_M_REFRESH}\"}" ""
expect_status 401 "reused/rotated-out refresh token is rejected"

request POST "$L/api/auth/refresh" "{\"refreshToken\":\"${M_REFRESH}\"}" ""
expect_status 401 "Manufacturer refresh token is rejected by Logistics API"

request POST "$R/api/auth/logout" "{\"refreshToken\":\"${R_REFRESH}\"}" ""
expect_status 204 "Retailer logout revokes its refresh token"

request POST "$R/api/auth/refresh" "{\"refreshToken\":\"${R_REFRESH}\"}" ""
expect_status 401 "refresh after logout is rejected"

request GET "$R/api/shipments" "" "$R_TOKEN"
expect_status 200 "stateless access token remains valid after logout until expiry"

for endpoint in "$M" "$L" "$R" "$A"; do
  request GET "$endpoint/api/shipments"
  expect_status 200 "GET shipments ${endpoint}"
  expect_json 'type == "array"' "shipments response is a JSON array"
done

request POST "$A/api/shipments" "{\"assetId\":\"${LOT_A}\",\"name\":\"Denied\",\"category\":\"Vaccines\",\"quantity\":1,\"location\":\"X\",\"temperatureC\":5,\"minTempC\":2,\"maxTempC\":8}"
expect_status 403 "Auditor create is rejected at the API edge"
expect_message "ACCESS_DENIED_ROLE" "edge role denial returns ACCESS_DENIED_ROLE"

request POST "$L/api/shipments" "{\"assetId\":\"${LOT_A}\",\"name\":\"Denied\",\"category\":\"Vaccines\",\"quantity\":1,\"location\":\"X\",\"temperatureC\":5,\"minTempC\":2,\"maxTempC\":8}"
expect_status 403 "Logistics create is rejected at the API edge"

# The edge role check runs before the chaincode is called or existence is checked.
request POST "$M/api/shipments/LOT-DOES-NOT-EXIST/checkpoint" '{"location":"X","temperatureC":5}'
expect_status 403 "Manufacturer checkpoint is role-denied at the API edge"

request POST "$L/api/shipments/LOT-DOES-NOT-EXIST/recall" '{}'
expect_status 403 "Logistics recall is rejected at the API edge"

printf '\n[1b] Direct chaincode RBAC (peer CLI, bypassing the API edge)\n'
PEER_ORGS="/network/organizations/peerOrganizations"
ORDERER_CA="/network/organizations/ordererOrganizations/example.com/tlsca/tlsca.example.com-cert.pem"

peer_invoke_as() {
  local user="$1" domain="$2" msp="$3" payload="$4"
  CORE_PEER_LOCALMSPID="$msp" \
  CORE_PEER_ADDRESS="peer0.${domain}:7051" \
  CORE_PEER_TLS_ENABLED=true \
  CORE_PEER_TLS_ROOTCERT_FILE="${PEER_ORGS}/${domain}/tlsca/tlsca.${domain}-cert.pem" \
  CORE_PEER_MSPCONFIGPATH="${PEER_ORGS}/${domain}/users/${user}@${domain}/msp" \
  FABRIC_CFG_PATH=/etc/hyperledger/fabric \
  peer chaincode invoke -o orderer.example.com:7050 \
    --ordererTLSHostnameOverride orderer.example.com \
    --tls --cafile "$ORDERER_CA" \
    -C supplychain-channel -n supplychain-java \
    --peerAddresses "peer0.${domain}:7051" \
    --tlsRootCertFiles "${PEER_ORGS}/${domain}/tlsca/tlsca.${domain}-cert.pem" \
    -c "$payload" 2>&1 || true
}

expect_chaincode_denial() {
  local label="$1" output="$2" needle="$3"
  if printf '%s' "$output" | grep -q "ACCESS_DENIED_ROLE" && printf '%s' "$output" | grep -q "$needle"; then
    PASS=$((PASS + 1))
    printf '  PASS  %s\n' "$label"
  else
    FAIL=$((FAIL + 1))
    printf '  FAIL  %s\n        output: %s\n' "$label" "$output" >&2
  fi
}

OUT="$(peer_invoke_as elena manufacturer.example.com ManufacturerMSP '{"function":"logCheckpoint","Args":["LOT-NOT-REAL","X","5"]}')"
expect_chaincode_denial "chaincode rejects manufacturer (role=manufacturer) on logCheckpoint" "$OUT" "role=manufacturer"

OUT="$(peer_invoke_as david auditor.example.com AuditorMSP '{"function":"createAsset","Args":["LOT-NOT-REAL","N","C","1","L","5","2","8"]}')"
expect_chaincode_denial "chaincode rejects auditor (role=auditor) on createAsset" "$OUT" "role=auditor"

printf '\n[2] Input validation and duplicate handling\n'
request POST "$M/api/shipments" "{\"assetId\":\"LOT-BAD-RANGE-${SUFFIX}\",\"name\":\"Bad Range\",\"category\":\"Vaccines\",\"quantity\":1,\"location\":\"X\",\"temperatureC\":5,\"minTempC\":8,\"maxTempC\":2}"
expect_status 400 "minTempC >= maxTempC is rejected"
expect_message "must be lower than maxTempC" "temperature range error message"

request POST "$M/api/shipments" "{\"assetId\":\"LOT-BAD-QTY-${SUFFIX}\",\"name\":\"Bad Qty\",\"category\":\"Vaccines\",\"quantity\":0,\"location\":\"X\",\"temperatureC\":5,\"minTempC\":2,\"maxTempC\":8}"
expect_status 400 "zero quantity is rejected"

printf '\n[3] Full lot lifecycle, sticky excursion, recall semantics and history\n'
request POST "$M/api/shipments" "{\"assetId\":\"${LOT_A}\",\"name\":\"E2E Vaccine Lot A\",\"category\":\"Vaccines\",\"quantity\":10,\"location\":\"Basel Plant\",\"temperatureC\":5,\"minTempC\":2,\"maxTempC\":8}"
expect_status 201 "Manufacturer creates ${LOT_A}"
expect_json ".assetId == \"${LOT_A}\" and .status == \"Awaiting Pickup\" and .ownerMsp == \"ManufacturerMSP\" and .category == \"Vaccines\"" "created lot is Awaiting Pickup at ManufacturerMSP"

request POST "$M/api/shipments" "{\"assetId\":\"${LOT_A}\",\"name\":\"Duplicate\",\"category\":\"Vaccines\",\"quantity\":1,\"location\":\"X\",\"temperatureC\":5,\"minTempC\":2,\"maxTempC\":8}"
expect_status 409 "duplicate lot is rejected with 409"
expect_message "already exists" "duplicate error carries chaincode message"

request POST "$R/api/shipments/${LOT_A}/dispatch" '{"location":"Basel Docks","temperatureC":4.5}'
expect_status 403 "Retailer cannot dispatch (edge role check)"

request POST "$M/api/shipments/${LOT_A}/dispatch" '{"location":"Basel Docks","temperatureC":4.5}'
expect_status 200 "Manufacturer dispatches lot"
expect_json '.status == "In Transit" and .ownerMsp == "LogisticsMSP" and .location == "Basel Docks"' "lot is In Transit with LogisticsMSP"

request POST "$M/api/shipments/${LOT_A}/dispatch" '{"location":"Again","temperatureC":4.5}'
expect_status 403 "Manufacturer cannot dispatch a lot already in Logistics custody"

request POST "$L/api/shipments/${LOT_A}/checkpoint" '{"location":"Zurich Hub","temperatureC":5.0}'
expect_status 200 "Logistics logs in-range checkpoint"
expect_json '.status == "In Transit" and .location == "Zurich Hub"' "in-range checkpoint stays In Transit"

request POST "$L/api/shipments/${LOT_A}/checkpoint" '{"location":"Alps Pass","temperatureC":9.5}'
expect_status 200 "Logistics logs out-of-range checkpoint"
expect_json '.status == "Excursion Flagged" and .location == "Alps Pass"' "out-of-range checkpoint auto-flags excursion"

request POST "$L/api/shipments/${LOT_A}/checkpoint" '{"location":"Milan Depot","temperatureC":5.0}'
expect_status 200 "Logistics logs in-range checkpoint after excursion"
expect_json '.status == "Excursion Flagged" and .location == "Milan Depot"' "excursion flag is sticky"

request POST "$R/api/shipments/${LOT_A}/flag-excursion" '{"location":"Milan Depot","temperatureC":5.0}'
expect_status 409 "flagging an already-flagged lot is rejected"
expect_message "already flagged" "already-flagged error message"

request POST "$R/api/shipments/${LOT_A}/deliver" '{"location":"Retail Pharmacy","temperatureC":5.0}'
expect_status 200 "Retailer confirms delivery"
expect_json '.status == "Delivered" and .ownerMsp == "RetailerMSP" and .location == "Retail Pharmacy"' "lot is Delivered with RetailerMSP"

request POST "$R/api/shipments/${LOT_A}/deliver" '{"location":"Retail Pharmacy","temperatureC":5.0}'
expect_status 409 "second delivery confirmation is rejected"
expect_message "already been confirmed" "already-delivered error message"

request POST "$M/api/shipments/${LOT_A}/recall" '{}'
expect_status 200 "Manufacturer recalls delivered lot with blank location"
expect_json '.status == "Recalled" and .ownerMsp == "RetailerMSP" and .location == "Retail Pharmacy" and .temperatureC == 5.0' "recall preserves owner, location and temperature"

request POST "$M/api/shipments/${LOT_A}/recall" '{}'
expect_status 409 "recalling an already-recalled lot is rejected"
expect_message "already recalled" "already-recalled error message"

request POST "$L/api/shipments/${LOT_A}/checkpoint" '{"location":"Late","temperatureC":5.0}'
expect_status 409 "checkpoint on a recalled lot is rejected"
expect_message "Recalled lot cannot" "recalled checkpoint error message"

request GET "$A/api/shipments/${LOT_A}/history"
expect_status 200 "Auditor reads lot history"
expect_json 'type == "array" and length == 7' "history has 7 committed versions"
expect_json 'any(.[]; .value.status == "Recalled") and any(.[]; .value.status == "Awaiting Pickup") and any(.[]; .value.temperatureC == 9.5)' "history contains create, excursion and recall versions"

request GET "$A/api/shipments/${LOT_A}"
expect_status 200 "Auditor reads recalled lot"
expect_json '.status == "Recalled"' "recalled lot is visible to Auditor"

request GET "$A/api/shipments/LOT-DOES-NOT-EXIST"
expect_status 404 "missing lot read returns 404"
expect_message "Lot not found" "missing lot error message"

printf '\n[4] Retailer-initiated excursion and recall with a new location\n'
request POST "$M/api/shipments" "{\"assetId\":\"${LOT_B}\",\"name\":\"E2E Vaccine Lot B\",\"category\":\"Biologics\",\"quantity\":5,\"location\":\"Basel Plant\",\"temperatureC\":20,\"minTempC\":15,\"maxTempC\":25}"
expect_status 201 "Manufacturer creates ${LOT_B}"

request POST "$M/api/shipments/${LOT_B}/dispatch" '{"location":"Port","temperatureC":21}'
expect_status 200 "Manufacturer dispatches lot B"

request POST "$R/api/shipments/${LOT_B}/flag-excursion" '{"location":"Customs","temperatureC":23}'
expect_status 200 "Retailer flags inbound lot B"
expect_json '.status == "Excursion Flagged" and .ownerMsp == "LogisticsMSP" and .location == "Customs"' "retailer excursion leaves custody unchanged"

request POST "$L/api/shipments/${LOT_B}/checkpoint" '{"location":"Depot","temperatureC":20}'
expect_status 200 "Logistics checkpoints flagged lot B"
expect_json '.status == "Excursion Flagged" and .temperatureC == 20' "flags stay sticky and reading updates"

request POST "$M/api/shipments/${LOT_B}/recall" '{"location":"Quarantine Vault"}'
expect_status 200 "Manufacturer recalls lot B with a non-blank location"
expect_json '.status == "Recalled" and .ownerMsp == "LogisticsMSP" and .location == "Quarantine Vault" and .temperatureC == 20' "recall keeps Logistics custody, keeps temperature and updates location"

printf '\n[5] Role-based list visibility\n'
request GET "$A/api/shipments"
expect_json "any(.[]; .assetId == \"${LOT_A}\")" "Auditor sees lot A"
request GET "$M/api/shipments"
expect_json "any(.[]; .assetId == \"${LOT_A}\")" "Manufacturer sees lot A"
request GET "$R/api/shipments"
expect_json "any(.[]; .assetId == \"${LOT_A}\")" "Retailer sees lot A (current owner)"
request GET "$L/api/shipments"
expect_json "any(.[]; .assetId == \"${LOT_B}\") and (any(.[]; .assetId == \"${LOT_A}\") | not)" "Logistics sees lot B but not retailer-owned recalled lot A"

printf '\n============================================\n'
printf 'Smoke test summary: %d passed, %d failed\n' "$PASS" "$FAIL"
printf 'Created lots: %s (recalled), %s (recalled)\n' "$LOT_A" "$LOT_B"
printf '============================================\n'
if [ "$FAIL" -ne 0 ]; then
  exit 1
fi
