#!/bin/sh
# Génère la configuration de Miningcore à partir du .env, puis lance la pool
# DigiByte SHA-256 avec partage PPLNS.
set -eu

: "${RPC_USER:?RPC_USER manquant dans .env}"
: "${RPC_PASSWORD:?RPC_PASSWORD manquant dans .env}"
: "${DB_PASSWORD:?DB_PASSWORD manquant dans .env}"

STATE_DIR="${STATE_DIR:-/state}"
CONF="${CONF:-/tmp/config.json}"
mkdir -p "$STATE_DIR"

# Adresse de la pool : celle du .env, sinon celle créée par le nœud.
ADDRESS="${POOL_DGB_ADDRESS:-}"
if [ -z "$ADDRESS" ]; then
  echo "En attente de l'adresse de la pool créée par le nœud DigiByte…"
  while [ ! -s /shared/pool-address ]; do sleep 5; done
  ADDRESS="$(tr -d ' \n\r' < /shared/pool-address)"
fi
echo "Adresse de la pool : $ADDRESS"

RECIPIENTS=""
if [ -n "${FEE_ADDRESS:-}" ] && [ "${POOL_FEE:-0}" != "0" ]; then
  RECIPIENTS="{ \"address\": \"${FEE_ADDRESS}\", \"percentage\": ${POOL_FEE} }"
fi

cat > "$CONF" <<EOF
{
  "logging": { "level": "info", "enableConsoleLog": true, "enableConsoleColors": false,
               "logFile": "", "apiLogFile": "", "logBaseDirectory": "", "perPoolLogFile": false },
  "banning": { "manager": "Integrated", "banOnJunkReceive": true, "banOnInvalidShares": false },
  "notifications": { "enabled": false },
  "persistence": {
    "postgres": { "host": "${DB_HOST:-db}", "port": ${DB_PORT:-5432}, "user": "miningcore",
                  "password": "${DB_PASSWORD}", "database": "miningcore" }
  },
  "paymentProcessing": { "enabled": true, "interval": 600,
                         "shareRecoveryFile": "${STATE_DIR}/recovered-shares.txt" },
  "api": { "enabled": true, "listenAddress": "*", "port": 4000, "metricsIpWhitelist": [],
           "rateLimiting": { "disabled": true } },
  "pools": [{
    "id": "yanter",
    "enabled": true,
    "coin": "digibyte-sha256",
    "address": "${ADDRESS}",
    "rewardRecipients": [ ${RECIPIENTS} ],
    "blockRefreshInterval": 500,
    "jobRebroadcastTimeout": 10,
    "clientConnectionTimeout": 600,
    "banning": { "enabled": true, "time": 600, "invalidPercent": 50, "checkThreshold": 50 },
    "ports": {
      "3333": {
        "listenAddress": "0.0.0.0",
        "difficulty": ${START_DIFF:-4096},
        "varDiff": { "minDiff": 512, "targetTime": 15, "retargetTime": 90, "variancePercent": 30 }
      },
      "3334": {
        "listenAddress": "0.0.0.0",
        "difficulty": 0.05,
        "varDiff": { "minDiff": 0.0001, "targetTime": 30, "retargetTime": 120, "variancePercent": 30 }
      },
      "3335": {
        "listenAddress": "0.0.0.0",
        "difficulty": 131072,
        "varDiff": { "minDiff": 16384, "targetTime": 15, "retargetTime": 90, "variancePercent": 30 }
      }
    },
    "daemons": [
      { "host": "${NODE_HOST:-node}", "port": ${NODE_PORT:-14022},
        "user": "${RPC_USER}", "password": "${RPC_PASSWORD}" }
    ],
    "paymentProcessing": {
      "enabled": true,
      "minimumPayment": ${MIN_PAYMENT:-10},
      "payoutScheme": "PPLNS",
      "payoutSchemeConfig": { "factor": 2.0 }
    }
  }]
}
EOF

exec ./Miningcore -c "$CONF"
