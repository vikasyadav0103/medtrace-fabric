#!/usr/bin/env bash
# Tears down the FabricLedger Docker network, its volumes and generated crypto /
# channel artifacts. Run from WSL or any bash shell with Docker available.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

docker compose --profile tools --profile chaincode down -v --remove-orphans >/dev/null 2>&1 || true

if [ "${1:-}" != "--keep-artifacts" ]; then
  rm -rf organizations channel-artifacts ccaas-package ccaas.env
fi

echo "FabricLedger Fabric network stopped and local generated artifacts removed."
