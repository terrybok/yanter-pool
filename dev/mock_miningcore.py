#!/usr/bin/env python3
"""Fausse API Miningcore pour essayer le site sans miner.

Répond comme Miningcore (mêmes chemins, mêmes champs) avec des valeurs
inventées : trois mineurs, quelques blocs et paiements.

  python3 dev/mock_miningcore.py /tmp/yanter-demo     # écoute sur le port 4000
  MC_API=http://localhost:4000 DATA_DIR=/tmp/yanter-demo python3 web/server.py

Le dossier passé en argument reçoit 7 jours d'historique fictif pour le graphique.
"""
import json
import math
import os
import random
import sys
import time
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

PORT = int(os.environ.get("MOCK_PORT", "4000"))
MINERS = {  # adresses factices (non valides) -> machines et débit (H/s)
    "DDemoYann1111111111111111111111aaa": {"nqx-garage": 5.1e12, "nqx-bureau": 4.8e12},
    "DDemoTerry22222222222222222222bbb": {"nqx-salon": 4.9e12},
    "DDemoGeoffroy33333333333333333ccc": {"nqx-1": 5.0e12},
}
EXPLORER = "https://chainz.cryptoid.info/dgb"
now = datetime.now(timezone.utc)
total = sum(sum(w.values()) for w in MINERS.values())
difficulty = 813e6
random.seed(3)


def iso(dt):
    return dt.strftime("%Y-%m-%dT%H:%M:%S.%f0Z")


def rhex():
    return "%064x" % random.getrandbits(256)


blocks = [{"poolId": "yanter", "blockHeight": 23_456_000 - i * 2100 - random.randint(0, 900),
           "networkDifficulty": difficulty,
           "status": "pending" if i == 0 else ("orphaned" if i == 4 else "confirmed"),
           "confirmationProgress": 0.42 if i == 0 else 1, "effort": round(random.uniform(0.2, 2.4), 3),
           "transactionConfirmationData": rhex(), "reward": 0 if i == 4 else 274.36 + random.random(),
           "infoLink": f"{EXPLORER}/block.dws?{23_456_000 - i}.htm", "hash": rhex(),
           "miner": list(MINERS)[i % 3], "source": "", "created": iso(now - timedelta(hours=7 + i * 52))}
          for i in range(6)]
payments = [{"coin": "DGB", "address": list(MINERS)[i % 3], "addressInfoLink": "",
             "amount": round(random.uniform(40, 140), 4), "transactionConfirmationData": rhex(),
             "transactionInfoLink": f"{EXPLORER}/tx.dws?{rhex()}.htm",
             "created": iso(now - timedelta(hours=30 + i * 26))} for i in range(8)]


def pool_info():
    return {"pool": {
        "id": "yanter",
        "coin": {"type": "DGB", "name": "Digibyte Sha256", "symbol": "DGB", "algorithm": "Sha256D"},
        "ports": {"3333": {"difficulty": 4096}},
        "paymentProcessing": {"enabled": True, "minimumPayment": 10, "payoutScheme": "PPLNS",
                              "payoutSchemeConfig": {"factor": 2.0}},
        "poolFeePercent": 0, "address": "DDemoPool000000000000000000000ppp",
        "poolStats": {"connectedMiners": 4, "sharesPerSecond": 0.3,
                      "poolHashrate": total * (1 + 0.03 * math.sin(time.time() / 600))},
        "networkStats": {"networkType": "Main", "networkHashrate": 0, "networkDifficulty": difficulty,
                         "blockHeight": 23_456_789, "connectedPeers": 16, "rewardType": "POW"},
        "totalPaid": 3920.5, "totalBlocks": 14, "totalConfirmedBlocks": 12, "totalPendingBlocks": 1,
        "blockReward": 274.36, "lastPoolBlockTime": blocks[0]["created"], "poolEffort": 0.61}}


def miner(addr):
    workers = MINERS.get(addr)
    if workers is None:  # adresse inconnue : objet vide, comme Miningcore
        return {"pendingShares": 0, "pendingBalance": 0, "totalPaid": 0, "todayPaid": 0}
    share = sum(workers.values()) / total
    mine = [p for p in payments if p["address"] == addr]
    return {"pendingShares": 1.2e6 * share, "pendingBalance": round(96.4 * share, 4),
            "totalPaid": round(3920.5 * share, 4), "todayPaid": 0,
            "lastPayment": mine[0]["created"] if mine else None,
            "performance": {"created": iso(now),
                            "workers": {n: {"hashrate": h, "sharesPerSecond": 0.07} for n, h in workers.items()}},
            "performanceSamples": [
                {"created": iso(now - timedelta(hours=h)),
                 "workers": {n: {"hashrate": v * (1 + .05 * math.sin(h + len(n))), "sharesPerSecond": 0.07}
                             for n, v in workers.items()}} for h in range(24, 0, -1)],
            "minerEffort": 0.31, "totalConfirmedBlocks": 4, "totalPendingBlocks": 0}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        path = unquote(urlparse(self.path).path)
        base = "/api/pools/yanter"
        body = None
        if path == base:
            body = pool_info()
        elif path == base + "/miners":
            body = [{"miner": a, "hashrate": sum(w.values()), "sharesPerSecond": 0.1} for a, w in MINERS.items()]
        elif path == base + "/blocks":
            body = blocks
        elif path == base + "/payments":
            body = payments
        elif path.startswith(base + "/miners/") and path.endswith("/earnings/daily"):
            body = [{"date": iso(now - timedelta(days=i)), "amount": 30.0 + i} for i in range(40)] if path.split("/")[5] in MINERS else []
        elif path.startswith(base + "/miners/") and path.endswith("/payments"):
            body = [p for p in payments if p["address"] == path.split("/")[5]]
        elif path.startswith(base + "/miners/"):
            body = miner(path.split("/")[5])
        data = json.dumps(body if body is not None else {"error": "not found"}).encode()
        self.send_response(200 if body is not None else 404)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    if len(sys.argv) > 1:
        out = Path(sys.argv[1])
        out.mkdir(parents=True, exist_ok=True)
        t1 = int(time.time())
        with (out / "history.jsonl").open("w") as f:
            for t in range(t1 - 7 * 86400, t1, 300):
                dip = .75 if t1 - 2.6 * 86400 < t < t1 - 2.45 * 86400 else 1  # une machine arrêtée quelques heures
                wave = 1 + .04 * math.sin(t / 9000) + random.uniform(-.03, .03)
                f.write(json.dumps({"t": t, "v": total * dip * wave}) + "\n")
    print(f"Fausse API Miningcore sur http://localhost:{PORT}")
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
