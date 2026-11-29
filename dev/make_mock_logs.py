#!/usr/bin/env python3
"""Fabrique de faux fichiers de pool pour essayer le site sans miner.

Les fichiers reproduisent le format écrit par asicseer-pool (pool.status,
pool.miners, pool.work, users/*, pool/blocks/*) avec des valeurs inventées.

  python3 dev/make_mock_logs.py /tmp/yanter-demo
  POOL_LOG_DIR=/tmp/yanter-demo/logs DATA_DIR=/tmp/yanter-demo/data \
  MINER_NAMES=... PORT=8080 python3 web/server.py
"""
import json
import math
import random
import sys
import time
from pathlib import Path

root = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/yanter-demo")
logs, data = root / "logs", root / "data"
for d in (logs / "pool" / "blocks", logs / "users", data):
    d.mkdir(parents=True, exist_ok=True)

now = int(time.time())
random.seed(7)
MINERS = [  # adresses factices (non valides), débit en TH/s, machines
    ("bitcoincash:qzdemo0yann0000000000000000000000000000000a", 236.0, ["garage", "cave"]),
    ("bitcoincash:qqdemo0terry000000000000000000000000000000b", 142.0, ["salon"]),
    ("bitcoincash:qpdemo0ami00000000000000000000000000000000c", 98.5, ["s19-1", "s19-2"]),
]
total = sum(m[1] for m in MINERS)
reward = 3.1284


def hr(th):
    return f"{th:.3g}T" if th >= 1 else f"{th * 1000:.3g}G"


(logs / "pool" / "pool.status").write_text("\n".join(json.dumps(x) for x in [
    {"runtime": 912345, "lastupdate": now, "Users": 3, "Workers": 5, "Idle": 0, "Disconnected": 0},
    {"hashrate1m": hr(total * 1.02), "hashrate5m": hr(total), "hashrate15m": hr(total * .99),
     "hashrate1hr": hr(total * .98), "hashrate6hr": hr(total * .97), "hashrate1d": hr(total * .95),
     "hashrate7d": hr(total * .9)},
    {"SPS1m": 1.9, "SPS5m": 1.8, "SPS15m": 1.8, "SPS1h": 1.8},
    {"diff": "41.20", "accepted": 310000000000, "rejected": 420000000, "bestshare": 9.1e11,
     "bestshare_alltime": 1.2e12, "lns": 3.7e12, "herp": 3.7e12, "reward": reward},
]) + "\n")

payouts, lines = {}, []
for addr, th, workers in MINERS:
    share = round(reward * th / total, 8)
    payouts[addr] = share
    user = {"hashrate1m": hr(th * 1.03), "hashrate5m": hr(th), "hashrate1hr": hr(th * .98),
            "hashrate1d": hr(th * .95), "hashrate7d": hr(th * .9), "lastshare": now - 4,
            "workers": len(workers), "shares": int(th * 4e8), "bestshare": th * 2.1e9,
            "bestshare_alltime": th * 3e9, "lns": 1.0, "luck": 1.0, "accumulated": 0.0,
            "postponed": 0, "herp": 1.0, "derp": share, "time": now}
    lines.append(f"{addr}:{json.dumps(user)}")
    user["worker"] = [{"workername": f"{addr}.{w}", "hashrate1m": hr(th / len(workers)),
                       "hashrate5m": hr(th / len(workers)), "hashrate1hr": hr(th / len(workers) * .98),
                       "hashrate1d": hr(th / len(workers) * .95), "hashrate7d": hr(th / len(workers) * .9),
                       "lastshare": now - 4, "shares": int(th * 2e8), "bestshare": th * 1e9,
                       "bestshare_alltime": th * 2e9, "lns": 1.0, "luck": 1.0, "herp": 1.0}
                      for w in workers]
    (logs / "users" / addr).write_text(json.dumps(user, indent=2))
(logs / "pool" / "pool.miners").write_text("\n".join(lines) + "\n")

work = {"height": 975312, "reward": reward, "fee": 0.0, "net_fee": 0.0, "dev_donation": 0.0,
        "payouts": payouts, "herp": 3.7e12, "postponed": {}, "time": now}
(logs / "pool" / "pool.work").write_text(json.dumps(work, indent=2))

for height, days, status, effort in [(975101, 1.4, "unconfirmed", 63.0), (958840, 113, "confirmed", 148.2)]:
    t = int(now - days * 86400)
    block = dict(work, height=height, time=t, solvedby=MINERS[height % 3][0] + ".garage",
                 date=time.strftime("[%Y-%m-%d %H:%M:%S]", time.gmtime(t)),
                 hash="000000000000000000" + "%046x" % random.getrandbits(180), shares=310000000000,
                 diff=effort, network_difficulty=7.5e11, solution_difficulty=9.1e11)
    (logs / "pool" / "blocks" / f"{height}.{status}").write_text(json.dumps(block, indent=2))

with (data / "history.jsonl").open("w") as f:  # 7 jours, un point par 5 minutes
    for t in range(now - 7 * 86400, now, 300):
        wave = 1 + .05 * math.sin(t / 9000) + random.uniform(-.03, .03)
        dip = .62 if now - 2.6 * 86400 < t < now - 2.45 * 86400 else 1  # une machine arrêtée quelques heures
        f.write(json.dumps({"t": t, "pool": total * 1e12 * wave * dip, "users": {}}) + "\n")
print("Données de démonstration écrites dans", root)
