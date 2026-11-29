#!/usr/bin/env python3
"""YANTER — site web et API de statistiques pour asicseer-pool.

Lit les fichiers que la pool écrit dans son dossier de logs :
  pool/pool.status   état global (4 lignes JSON)
  pool/pool.miners   une ligne "adresse:{json}" par mineur actif
  pool/pool.work     répartition du prochain bloc (payouts)
  pool/blocks/*      blocs trouvés (.unconfirmed / .confirmed / .orphaned)
  users/<adresse>    détail d'un mineur et de ses machines

Aucune dépendance : bibliothèque standard Python uniquement.
"""
import base64
import json
import os
import re
import threading
import time
import urllib.request
from collections import deque
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

LOG_DIR = Path(os.environ.get("POOL_LOG_DIR", "/logs"))
DATA_DIR = Path(os.environ.get("DATA_DIR", "/data"))
PUBLIC_DIR = Path(__file__).parent / "public"
PORT = int(os.environ.get("PORT", "8080"))
RPC_URL = os.environ.get("RPC_URL", "")
RPC_USER = os.environ.get("RPC_USER", "")
RPC_PASSWORD = os.environ.get("RPC_PASSWORD", "")

HISTORY_FILE = DATA_DIR / "history.jsonl"
SAMPLE_EVERY = 60  # secondes
HISTORY_KEEP = 7 * 24 * 3600

SUFFIX = {"": 1, "K": 1e3, "M": 1e6, "G": 1e9, "T": 1e12, "P": 1e15, "E": 1e18, "Z": 1e21}
ADDR_RE = re.compile(r"^[A-Za-z0-9:]{20,120}$")


def parse_hashrate(s):
    """'1.23T' -> 1.23e12 (hash/s). La pool écrit ses débits sous cette forme."""
    m = re.match(r"^\s*([0-9.]+)\s*([KMGTPEZ]?)", str(s or "0"))
    if not m:
        return 0.0
    try:
        return float(m.group(1)) * SUFFIX[m.group(2)]
    except ValueError:
        return 0.0


def read_json(path):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return None


def miner_names():
    names = {}
    for pair in os.environ.get("MINER_NAMES", "").split(","):
        if "=" in pair:
            addr, name = pair.split("=", 1)
            names[strip_prefix(addr.strip())] = name.strip()[:24]
    return names


def strip_prefix(addr):
    return addr.split(":", 1)[1] if ":" in addr else addr


def pool_status():
    """pool.status = plusieurs lignes JSON ; on les fusionne."""
    out = {}
    try:
        for line in (LOG_DIR / "pool" / "pool.status").read_text().splitlines():
            line = line.strip()
            if line:
                out.update(json.loads(line))
    except (OSError, ValueError):
        return None
    for key in ("hashrate1m", "hashrate5m", "hashrate15m", "hashrate1hr",
                "hashrate6hr", "hashrate1d", "hashrate7d"):
        if key in out:
            out[key] = parse_hashrate(out[key])
    return out


def pool_miners():
    miners = []
    names = miner_names()
    try:
        lines = (LOG_DIR / "pool" / "pool.miners").read_text().splitlines()
    except OSError:
        return miners
    for line in lines:
        idx = line.find(":{")
        if idx <= 0:
            continue
        try:
            d = json.loads(line[idx + 1:])
        except ValueError:
            continue
        addr = line[:idx]
        miners.append({
            "address": addr,
            "name": names.get(strip_prefix(addr)),
            "hashrate5m": parse_hashrate(d.get("hashrate5m")),
            "hashrate1hr": parse_hashrate(d.get("hashrate1hr")),
            "hashrate1d": parse_hashrate(d.get("hashrate1d")),
            "workers": d.get("workers", 0),
            "lastshare": d.get("lastshare", 0),
            "bestshare": d.get("bestshare", 0),
            "estimated": d.get("derp", 0),  # part estimée du prochain bloc, en BCH
        })
    miners.sort(key=lambda m: -m["hashrate1hr"])
    return miners


def pool_work():
    """Répartition qui serait payée si un bloc était trouvé maintenant."""
    w = read_json(LOG_DIR / "pool" / "pool.work")
    if not isinstance(w, dict):
        return None
    return {k: w.get(k) for k in ("height", "reward", "fee", "payouts", "postponed", "time")}


def pool_blocks(limit=50):
    blocks = []
    try:
        files = list((LOG_DIR / "pool" / "blocks").iterdir())
    except OSError:
        return blocks
    for f in files:
        status = f.suffix.lstrip(".")
        if status not in ("confirmed", "unconfirmed", "orphaned"):
            continue
        d = read_json(f)
        if not isinstance(d, dict):
            continue
        try:
            height = int(d.get("height") or f.stem)
        except ValueError:
            continue
        blocks.append({
            "height": height,
            "status": status,
            "hash": d.get("hash"),
            "date": d.get("date"),
            "time": d.get("time"),
            "reward": d.get("reward"),
            "solvedby": d.get("solvedby"),
            "effort": d.get("diff"),  # % des parts attendues qu'il a fallu
            "payouts": d.get("payouts") or {},
        })
    blocks.sort(key=lambda b: -b["height"])
    return blocks[:limit]


def user_detail(addr):
    if not ADDR_RE.match(addr):
        return None
    bare = strip_prefix(addr)
    for candidate in (addr, bare, "bitcoincash:" + bare):
        d = read_json(LOG_DIR / "users" / candidate)
        if isinstance(d, dict):
            break
    else:
        return None
    for key in ("hashrate1m", "hashrate5m", "hashrate1hr", "hashrate1d", "hashrate7d"):
        d[key] = parse_hashrate(d.get(key))
    workers = []
    for w in d.pop("worker", []) or []:
        workers.append({
            "name": w.get("workername", ""),
            "hashrate5m": parse_hashrate(w.get("hashrate5m")),
            "hashrate1hr": parse_hashrate(w.get("hashrate1hr")),
            "hashrate1d": parse_hashrate(w.get("hashrate1d")),
            "lastshare": w.get("lastshare", 0),
            "shares": w.get("shares", 0),
            "bestshare": w.get("bestshare", 0),
        })
    workers.sort(key=lambda w: w["name"])
    return {
        "address": candidate,
        "name": miner_names().get(bare),
        "hashrate5m": d["hashrate5m"],
        "hashrate1hr": d["hashrate1hr"],
        "hashrate1d": d["hashrate1d"],
        "hashrate7d": d["hashrate7d"],
        "lastshare": d.get("lastshare", 0),
        "shares": d.get("shares", 0),
        "bestshare": d.get("bestshare", 0),
        "estimated": d.get("derp", 0),
        "accumulated": d.get("accumulated", 0),
        "workers": workers,
    }


# ── Réseau BCH (via le nœud, facultatif) ────────────────────────────
_net_cache = {"t": 0.0, "v": None}
_net_lock = threading.Lock()


def network_info():
    if not RPC_URL:
        return None
    with _net_lock:
        if time.time() - _net_cache["t"] < 60:
            return _net_cache["v"]
        value = None
        try:
            body = json.dumps({"id": "yanter", "method": "getmininginfo", "params": []}).encode()
            req = urllib.request.Request(RPC_URL, data=body, headers={"Content-Type": "application/json"})
            token = base64.b64encode(f"{RPC_USER}:{RPC_PASSWORD}".encode()).decode()
            req.add_header("Authorization", "Basic " + token)
            with urllib.request.urlopen(req, timeout=5) as r:
                res = json.loads(r.read())["result"]
            value = {"height": res.get("blocks"), "difficulty": res.get("difficulty"),
                     "hashrate": res.get("networkhashps")}
        except Exception:
            value = None
        _net_cache.update(t=time.time(), v=value)
        return value


# ── Historique du taux de hash (pour le graphique) ──────────────────
history = deque()
_hist_lock = threading.Lock()


def load_history():
    cutoff = time.time() - HISTORY_KEEP
    try:
        with HISTORY_FILE.open() as f:
            for line in f:
                try:
                    p = json.loads(line)
                except ValueError:
                    continue
                if p.get("t", 0) >= cutoff:
                    history.append(p)
    except OSError:
        pass


def sampler():
    last_compact = time.time()
    while True:
        try:
            st = pool_status()
            if st and time.time() - st.get("lastupdate", 0) < 600:
                point = {"t": int(time.time()), "pool": st.get("hashrate5m", 0),
                         "users": {strip_prefix(m["address"]): m["hashrate5m"] for m in pool_miners()}}
                with _hist_lock:
                    history.append(point)
                    cutoff = time.time() - HISTORY_KEEP
                    while history and history[0]["t"] < cutoff:
                        history.popleft()
                DATA_DIR.mkdir(parents=True, exist_ok=True)
                with HISTORY_FILE.open("a") as f:
                    f.write(json.dumps(point, separators=(",", ":")) + "\n")
                if time.time() - last_compact > 24 * 3600:  # réécrit le fichier une fois par jour
                    with _hist_lock:
                        snapshot = list(history)
                    tmp = HISTORY_FILE.with_suffix(".tmp")
                    tmp.write_text("".join(json.dumps(p, separators=(",", ":")) + "\n" for p in snapshot))
                    tmp.replace(HISTORY_FILE)
                    last_compact = time.time()
        except Exception as e:  # ne jamais tuer le thread
            print("sampler:", e)
        time.sleep(SAMPLE_EVERY)


def history_points(seconds, address=None, max_points=240):
    cutoff = time.time() - seconds
    with _hist_lock:
        pts = [p for p in history if p["t"] >= cutoff]
    if address:
        key = strip_prefix(address)
        series = [(p["t"], p.get("users", {}).get(key, 0)) for p in pts]
    else:
        series = [(p["t"], p.get("pool", 0)) for p in pts]
    if len(series) > max_points:  # moyenne par paquets
        size = -(-len(series) // max_points)
        series = [(chunk[len(chunk) // 2][0], sum(v for _, v in chunk) / len(chunk))
                  for chunk in (series[i:i + size] for i in range(0, len(series), size))]
    return [{"t": t, "v": v} for t, v in series]


def summary():
    status = pool_status()
    return {
        "now": int(time.time()),
        "online": bool(status) and time.time() - status.get("lastupdate", 0) < 300,
        "config": {
            "stratum_host": os.environ.get("STRATUM_HOST", "localhost"),
            "stratum_port": int(os.environ.get("STRATUM_PORT", "3333")),
            "pool_fee": float(os.environ.get("POOL_FEE", "0") or 0),
        },
        "status": status,
        "network": network_info(),
        "work": pool_work(),
        "miners": pool_miners(),
        "blocks": pool_blocks(),
    }


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send_json(self, obj, code=200):
        body = json.dumps(obj, separators=(",", ":")).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()

    def do_GET(self):
        url = urlparse(self.path)
        q = parse_qs(url.query)
        if url.path == "/api/summary":
            return self.send_json(summary())
        if url.path == "/api/history":
            seconds = {"24h": 86400, "7d": HISTORY_KEEP}.get(q.get("range", ["24h"])[0], 86400)
            address = q.get("address", [None])[0]
            if address and not ADDR_RE.match(address):
                return self.send_json({"error": "adresse invalide"}, 400)
            return self.send_json(history_points(seconds, address))
        if url.path.startswith("/api/user/"):
            detail = user_detail(unquote(url.path[len("/api/user/"):]))
            if detail is None:
                return self.send_json({"error": "mineur introuvable"}, 404)
            return self.send_json(detail)
        if url.path.startswith("/api/"):
            return self.send_json({"error": "inconnu"}, 404)
        return super().do_GET()


if __name__ == "__main__":
    load_history()
    threading.Thread(target=sampler, daemon=True).start()
    server = ThreadingHTTPServer(("0.0.0.0", PORT), partial(Handler, directory=str(PUBLIC_DIR)))
    print(f"YANTER web sur le port {PORT} — logs de la pool : {LOG_DIR}")
    server.serve_forever()
