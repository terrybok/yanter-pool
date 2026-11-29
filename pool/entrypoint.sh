#!/bin/sh
# Génère la configuration d'asicseer-pool à partir des variables du .env,
# puis lance la pool en mode SPLNS (partage au prorata des parts).
set -eu

: "${POOL_BCH_ADDRESS:?POOL_BCH_ADDRESS manquant dans .env}"
: "${RPC_USER:?RPC_USER manquant dans .env}"
: "${RPC_PASSWORD:?RPC_PASSWORD manquant dans .env}"

case "$POOL_BCH_ADDRESS" in
  *REMPLACEZ*) echo "Mettez votre adresse BCH dans POOL_BCH_ADDRESS (.env)" >&2; exit 1 ;;
esac

LOG_DIR="${LOG_DIR:-/logs}"
SOCK_DIR="${SOCK_DIR:-/tmp/sock}"
CONF="${CONF:-/tmp/asicseer-pool.conf}"
mkdir -p "$LOG_DIR" "$SOCK_DIR"

cat > "$CONF" <<EOF
{
"btcd" : [
    {
        "url" : "${NODE_RPC:-node:8332}",
        "auth" : "${RPC_USER}",
        "pass" : "${RPC_PASSWORD}",
        "zmq" : "${NODE_ZMQ:-tcp://node:28332}"
    }
],
"bchaddress" : "${POOL_BCH_ADDRESS}",
"pool_fee" : ${POOL_FEE:-0},
"bchsig" : "${COINBASE_SIG:-/YANTER/}",
"serverurl" : [ "0.0.0.0:3333" ],
"mindiff" : 1,
"startdiff" : ${START_DIFF:-1024},
"maxdiff" : 0,
"update_interval" : 30,
"logdir" : "${LOG_DIR}"
}
EOF

exec asicseer-pool -k -c "$CONF" -s "$SOCK_DIR" "$@"
