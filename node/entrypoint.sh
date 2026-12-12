#!/bin/sh
# Lance le nœud DigiByte et, au premier démarrage, crée le portefeuille
# "yanter" et l'adresse de la pool (écrite dans /shared/pool-address).
set -eu

: "${RPC_USER:?RPC_USER manquant dans .env}"
: "${RPC_PASSWORD:?RPC_PASSWORD manquant dans .env}"

mkdir -p /data /shared
CLI="digibyte-cli -datadir=/data -rpcport=14022 -rpcuser=$RPC_USER -rpcpassword=$RPC_PASSWORD"

(
  # Attend que le nœud réponde, puis prépare le portefeuille.
  until $CLI getblockchaininfo >/dev/null 2>&1; do sleep 3; done
  $CLI loadwallet yanter >/dev/null 2>&1 || $CLI createwallet yanter >/dev/null 2>&1 || true
  if [ ! -s /shared/pool-address ]; then
    if $CLI -rpcwallet=yanter getnewaddress pool legacy > /shared/pool-address.tmp 2>/dev/null \
       && [ -s /shared/pool-address.tmp ]; then
      mv /shared/pool-address.tmp /shared/pool-address
      echo "YANTER : adresse de la pool créée : $(cat /shared/pool-address)"
    else
      echo "YANTER : impossible de créer l'adresse de la pool (voir le README)" >&2
    fi
  fi
) &

# -algo=sha256d : les statistiques de minage du nœud portent sur SHA-256.
# PRUNE (facultatif, en Mo) : ne garder que les blocs récents pour économiser le disque.
# -dbcache : mémoire (Mo) pour la base des transactions ; une grande valeur
#            accélère beaucoup le premier téléchargement de la blockchain.
exec digibyted -datadir=/data -printtoconsole -server=1 \
  -algo=sha256d -port=12024 -rpcport=14022 -dbcache="${DBCACHE:-1500}" ${PRUNE:+-prune=$PRUNE} \
  -rpcbind=0.0.0.0 -rpcallowip=127.0.0.1 -rpcallowip=172.16.0.0/12 \
  -rpcuser="$RPC_USER" -rpcpassword="$RPC_PASSWORD" "$@"
