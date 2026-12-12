#!/usr/bin/env python3
"""GTY POOL — site web de la pool DigiByte.

Sert les pages du dossier public/ et une petite API en lecture seule qui
interroge l'API interne de Miningcore (jamais exposée directement sur
Internet) et la met en forme pour le site.

Aucune dépendance : bibliothèque standard Python uniquement.
"""
import base64
import json
import os
import re
import threading
import time
import urllib.error
import urllib.request
from collections import deque
from datetime import datetime, timezone
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlparse

MC_API = os.environ.get("MC_API", "http://miningcore:4000").rstrip("/")
POOL_ID = os.environ.get("POOL_ID", "yanter")
DATA_DIR = Path(os.environ.get("DATA_DIR", "/data"))
PUBLIC_DIR = Path(__file__).parent / "public"
PORT = int(os.environ.get("PORT", "8080"))
RPC_URL = os.environ.get("RPC_URL", "")  # nœud DigiByte (facultatif) : avancement de la synchronisation
RPC_USER = os.environ.get("RPC_USER", "")
RPC_PASSWORD = os.environ.get("RPC_PASSWORD", "")

HISTORY_FILE = DATA_DIR / "history.jsonl"
SAMPLE_EVERY = 60  # secondes
HISTORY_KEEP = 60 * 24 * 3600  # relevés conservés (sert aussi au calcul de l'effort)
CHART_MAX = 7 * 24 * 3600
BLOCK_TIME = 75  # secondes entre deux blocs DigiByte SHA-256
MAX_MINERS = 25
ADDR_RE = re.compile(r"^[A-Za-z0-9]{26,90}$")


def mc(path, timeout=6):
    """Appelle l'API de Miningcore ; renvoie None si elle ne répond pas."""
    try:
        with urllib.request.urlopen(f"{MC_API}/api/pools/{POOL_ID}{path}", timeout=timeout) as r:
            return json.loads(r.read())
    except (urllib.error.URLError, OSError, ValueError):
        return None


def ts(value):
    """Date ISO de Miningcore -> horodatage Unix (None si absente)."""
    if not value:
        return None
    try:
        text = re.sub(r"(\.\d{6})\d+", r"\1", str(value).replace("Z", "+00:00"))
        dt = datetime.fromisoformat(text)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return int(dt.timestamp())
    except ValueError:
        return None


def miner_names():
    names = {}
    for pair in os.environ.get("MINER_NAMES", "").split(","):
        if "=" in pair:
            addr, name = pair.split("=", 1)
            names[addr.strip()] = name.strip()[:24]
    return names


# ── petit cache : évite de solliciter Miningcore à chaque visiteur ──
_cache = {}
_cache_lock = threading.Lock()


def cached(key, ttl, fn):
    with _cache_lock:
        hit = _cache.get(key)
        if hit and time.time() - hit[0] < ttl:
            return hit[1]
    value = fn()
    with _cache_lock:
        _cache[key] = (time.time(), value)
        if len(_cache) > 500:
            _cache.clear()
    return value


def node_rpc(method, params=()):
    """Appel au nœud DigiByte ; renvoie le résultat, ou None en cas d'échec."""
    if not RPC_URL:
        return None
    try:
        body = json.dumps({"id": "gty", "method": method, "params": list(params)}).encode()
        req = urllib.request.Request(RPC_URL, data=body, headers={"Content-Type": "application/json"})
        token = base64.b64encode(f"{RPC_USER}:{RPC_PASSWORD}".encode()).decode()
        req.add_header("Authorization", "Basic " + token)
        with urllib.request.urlopen(req, timeout=8) as r:
            return json.loads(r.read()).get("result")
    except Exception:
        return None


def node_block_reward():
    """Récompense du prochain bloc SHA-256 (DGB, frais compris), lue sur le nœud.

    Miningcore n'indique la récompense qu'à partir du premier bloc confirmé de
    la pool : avant, on la demande au nœud, comme Miningcore pour miner.
    """
    tpl = node_rpc("getblocktemplate", [{"rules": ["segwit"]}, "sha256d"])
    try:
        return float(tpl["coinbasevalue"]) / 1e8
    except (TypeError, KeyError, ValueError):
        return None


def node_sync():
    """Avancement du téléchargement de la blockchain, lu sur le nœud (None si injoignable)."""
    if not RPC_URL:
        return None
    try:
        body = json.dumps({"id": "yanter", "method": "getblockchaininfo", "params": []}).encode()
        req = urllib.request.Request(RPC_URL, data=body, headers={"Content-Type": "application/json"})
        token = base64.b64encode(f"{RPC_USER}:{RPC_PASSWORD}".encode()).decode()
        req.add_header("Authorization", "Basic " + token)
        with urllib.request.urlopen(req, timeout=5) as r:
            info = json.loads(r.read())["result"]
        return {
            "syncing": bool(info.get("initialblockdownload")),
            "progress": min(1.0, float(info.get("verificationprogress") or 0)),
            "blocks": info.get("blocks") or 0,
            "headers": info.get("headers") or 0,
            "block_time": info.get("mediantime"),
        }
    except Exception:
        return None


# Relevés d'avancement de la synchronisation (un par minute) pour estimer le temps restant.
sync_samples = deque(maxlen=180)
ETA_WINDOW = 45 * 60   # on mesure la vitesse sur les 45 dernières minutes…
ETA_MIN_SPAN = 8 * 60  # …dès qu'on dispose d'au moins 8 minutes de relevés


def record_sync(sync):
    if sync and sync["syncing"]:
        sync_samples.append((time.time(), sync["progress"]))
    elif sync:
        sync_samples.clear()


def sync_eta():
    """Secondes restantes estimées avant la fin de la synchronisation (None si inconnu)."""
    if len(sync_samples) < 2:
        return None
    t1, p1 = sync_samples[-1]
    older = [s for s in sync_samples if t1 - s[0] <= ETA_WINDOW]
    t0, p0 = older[0]
    if t1 - t0 < ETA_MIN_SPAN or p1 <= p0:
        return None
    rate = (p1 - p0) / (t1 - t0)
    return max(0, int((1 - p1) / rate))


PRICE_URL = os.environ.get("PRICE_URL", "https://api.coingecko.com/api/v3/simple/price?ids=digibyte&vs_currencies=eur")
_last_price = {"v": None}


def dgb_price():
    """Cours du DGB en euros (CoinGecko). Garde la dernière valeur connue en cas d'échec."""
    try:
        req = urllib.request.Request(PRICE_URL, headers={"User-Agent": "pool-stats", "Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=6) as r:
            value = float(json.loads(r.read())["digibyte"]["eur"])
        if value > 0:
            _last_price["v"] = value
    except Exception:
        pass
    return _last_price["v"]


def pool_effort(info, difficulty):
    """Effort depuis le dernier bloc (1.0 = la moyenne attendue).

    Miningcore ne le calcule qu'à partir du premier bloc trouvé. Avant, on
    l'estime avec nos relevés : travail fourni (taux de hash × temps) divisé
    par le travail moyen nécessaire pour un bloc (difficulté × 2^32).
    """
    if info.get("lastPoolBlockTime") and info.get("poolEffort") is not None:
        return info.get("poolEffort")
    if not difficulty:
        return None
    # Chaque minute de travail est comparée à la difficulté de CETTE minute :
    # sur DigiByte elle change à chaque bloc, et diviser le tout par la
    # difficulté actuelle ferait monter et descendre l'effort sans raison.
    # Les anciens relevés sans difficulté utilisent une valeur fixée une fois.
    legacy = legacy_difficulty(difficulty)
    with _hist_lock:
        pts = list(history)
    effort = 0.0
    for a, b in zip(pts, pts[1:]):
        dt = b["t"] - a["t"]
        if 0 < dt <= 600:  # on ignore les trous (site ou pool arrêtés)
            diff = a.get("d") or legacy
            effort += (a.get("v", 0) + b.get("v", 0)) / 2 * dt / (diff * 2 ** 32)
    return effort


_legacy_diff = {"v": None}


def legacy_difficulty(current):
    """Difficulté figée, utilisée pour les relevés antérieurs à cette correction."""
    if _legacy_diff["v"] is None:
        path = DATA_DIR / "legacy_difficulty"
        try:
            _legacy_diff["v"] = float(path.read_text())
        except (OSError, ValueError):
            _legacy_diff["v"] = float(current)
            try:
                DATA_DIR.mkdir(parents=True, exist_ok=True)
                path.write_text(str(current))
            except OSError:
                pass
    return _legacy_diff["v"]


REAL_WINDOW = 30 * 86400


def pool_real_results():
    """DGB réellement gagnés par la pool sur 30 jours, ramenés à 1 TH/s et par jour.

    Récompenses des blocs confirmés de la période, divisées par le taux de hash
    moyen relevé sur la même période. None tant qu'aucun bloc n'est confirmé.
    """
    blocks = mc("/blocks?pageSize=100") or []
    now = time.time()
    with _hist_lock:
        pts = [p for p in history if p["t"] >= now - REAL_WINDOW]
    if len(pts) < 60:
        return None
    start = pts[0]["t"]
    reward = sum(b.get("reward") or 0 for b in blocks
                 if b.get("status") == "confirmed" and (ts(b.get("created")) or 0) >= start)
    count = sum(1 for b in blocks if b.get("status") == "confirmed" and (ts(b.get("created")) or 0) >= start)
    avg_th = sum(p.get("v", 0) for p in pts) / len(pts) / 1e12
    days = (now - start) / 86400
    if not count or avg_th <= 0 or days <= 0:
        return None
    return {"dgb_per_th_day": reward / avg_th / days, "blocks": count, "days": days, "avg_th": avg_th}


def build_summary():
    sync = cached("sync", 15, node_sync)
    if sync and sync["syncing"]:
        sync = dict(sync, eta=sync_eta())
    info = (mc("") or {}).get("pool")
    config = {
        "stratum_host": os.environ.get("STRATUM_HOST", ""),  # vide : le site affiche son propre nom d'hôte
        "stratum_port": int(os.environ.get("STRATUM_PORT", "3333")),
        "coin": "DGB",
    }
    if not info:
        return {"now": int(time.time()), "online": False, "syncing": bool(sync and sync["syncing"]),
                "sync": sync, "config": config, "pool": None, "price_eur": cached("price", 600, dgb_price),
        "alerts": {"topic": ntfy_topic(), "url": f"{NTFY_SERVER}/{ntfy_topic()}"},
        "contact": os.environ.get("CONTACT", ""),
                "network": None, "miners": [], "blocks": [], "payments": []}

    names = miner_names()
    pay = info.get("paymentProcessing") or {}
    config.update(pool_fee=info.get("poolFeePercent") or 0,
                  min_payment=pay.get("minimumPayment"),
                  scheme=pay.get("payoutScheme") or "PPLNS")
    stats = info.get("poolStats") or {}
    net = info.get("networkStats") or {}
    difficulty = net.get("networkDifficulty") or 0

    miners = []
    for m in (mc(f"/miners?pageSize={MAX_MINERS}") or [])[:MAX_MINERS]:
        addr = m.get("miner", "")
        detail = mc(f"/miners/{quote(addr)}") or {}
        miners.append({
            "address": addr,
            "name": names.get(addr),
            "hashrate": m.get("hashrate") or 0,
            "pending": detail.get("pendingBalance") or 0,
            "paid": detail.get("totalPaid") or 0,
        })
    miners.sort(key=lambda m: -m["hashrate"])
    all_blocks = cached("blocks100", 60, lambda: mc("/blocks?pageSize=100") or [])
    top = miners[0]["address"] if len(miners) >= 2 and miners[0]["hashrate"] > 0 else None
    for m in miners:
        m["badges"] = miner_badges(m["address"], all_blocks, top, m["paid"])

    blocks = [{
        "height": b.get("blockHeight"),
        "status": b.get("status"),
        "progress": b.get("confirmationProgress") or 0,
        "effort": b.get("effort"),
        "reward": b.get("reward"),
        "miner": b.get("miner"),
        "miner_name": names.get(b.get("miner")),
        "time": ts(b.get("created")),
        "link": b.get("infoLink"),
    } for b in (mc("/blocks?pageSize=25") or [])]

    payments = [{
        "address": p.get("address"),
        "name": names.get(p.get("address")),
        "amount": p.get("amount"),
        "time": ts(p.get("created")),
        "link": p.get("transactionInfoLink"),
    } for p in (mc("/payments?pageSize=15") or [])]

    return {
        "now": int(time.time()),
        "online": True,
        # Tant que le nœud télécharge la blockchain, Miningcore ne démarre pas
        # la pool et ne connaît pas encore la difficulté du réseau.
        "syncing": sync["syncing"] if sync else not difficulty,
        "sync": sync,
        "price_eur": cached("price", 600, dgb_price),
        "alerts": {"topic": ntfy_topic(), "url": f"{NTFY_SERVER}/{ntfy_topic()}"},
        "contact": os.environ.get("CONTACT", ""),
        "config": config,
        "pool": {
            "hashrate": stats.get("poolHashrate") or 0,
            "miners": stats.get("connectedMiners") or 0,
            "last_block": ts(info.get("lastPoolBlockTime")),
            "total_blocks": info.get("totalBlocks") or 0,
            "pending_blocks": info.get("totalPendingBlocks") or 0,
            "total_paid": info.get("totalPaid") or 0,
            "block_reward": info.get("blockReward") or cached("reward", 600, node_block_reward) or 0,
            "effort": pool_effort(info, difficulty),
        },
        "network": {
            "difficulty": difficulty,
            # débit SHA-256 déduit de la difficulté (un bloc toutes les 75 s)
            "hashrate": difficulty * 2 ** 32 / BLOCK_TIME if difficulty else 0,
            "height": net.get("blockHeight"),
            "peers": net.get("connectedPeers"),
        },
        "miners": miners,
        "blocks": blocks,
        "real": cached("real", 300, pool_real_results),
        "payments": payments,
    }


def build_miner(addr):
    d = mc(f"/miners/{quote(addr)}")
    if not isinstance(d, dict):
        return None
    perf = (d.get("performance") or {}).get("workers") or {}
    # Relevés horaires des dernières 24 h : courbe du mineur et moyenne par machine.
    history, sums = [], {}
    for sample in d.get("performanceSamples") or []:
        per_worker = sample.get("workers") or {}
        t = ts(sample.get("created"))
        if t:
            history.append({"t": t, "v": sum((w.get("hashrate") or 0) for w in per_worker.values())})
        for name, w in per_worker.items():
            sums.setdefault(name, []).append(w.get("hashrate") or 0)
    history.sort(key=lambda p: p["t"])
    hours = max(len(history), 1)
    workers = [{"name": name or "(sans nom)",
                "hashrate": (perf.get(name) or {}).get("hashrate") or 0,
                "hashrate_24h": sum(sums.get(name, [])) / hours,
                "shares_per_second": (perf.get(name) or {}).get("sharesPerSecond") or 0}
               for name in sorted(set(perf) | set(sums))]
    payments = [{"amount": p.get("amount"), "time": ts(p.get("created")), "link": p.get("transactionInfoLink")}
                for p in (mc(f"/miners/{quote(addr)}/payments?pageSize=10") or [])]
    if not workers and not payments and not d.get("pendingBalance") and not d.get("totalPaid"):
        return None  # adresse inconnue de la pool
    return {
        "address": addr,
        "name": miner_names().get(addr),
        "hashrate": sum(w["hashrate"] for w in workers),
        "pending": d.get("pendingBalance") or 0,
        "paid": d.get("totalPaid") or 0,
        "paid_today": d.get("todayPaid") or 0,
        "earned_30d": sum((e.get("amount") or 0) for e in
                          (mc(f"/miners/{quote(addr)}/earnings/daily?pageSize=30") or [])
                          if (ts(e.get("date")) or 0) >= time.time() - REAL_WINDOW),
        "last_payment": ts(d.get("lastPayment")),
        "blocks": (d.get("totalConfirmedBlocks") or 0) + (d.get("totalPendingBlocks") or 0),
        "effort": d.get("minerEffort"),
        "history": history,
        "alerts_topic": personal_topic(addr),
        "badges": miner_badges(addr, cached("blocks100", 60, lambda: mc("/blocks?pageSize=100") or []),
                               top_miner(), d.get("totalPaid") or 0),
        "streak_days": streak_days(addr),
        "price_eur": cached("price", 600, dgb_price),
        "alerts": {"topic": ntfy_topic(), "url": f"{NTFY_SERVER}/{ntfy_topic()}"},
        "contact": os.environ.get("CONTACT", ""),
        "workers": workers,
        "payments": payments,
    }


# ── historique du taux de hash (pour le graphique) ──────────────────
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


# ── alertes de blocs (application ntfy, gratuite, sans compte) ──────
NTFY_SERVER = os.environ.get("NTFY_SERVER", "https://ntfy.sh").rstrip("/")
PUBLIC_URL = os.environ.get("PUBLIC_URL", "") or (
    f"https://{os.environ['STRATUM_HOST']}" if os.environ.get("STRATUM_HOST") else "")  # lien des alertes
ALERT_STATE = DATA_DIR / "alerts.json"


def ntfy_topic():
    """Nom du canal d'alertes : celui du .env, sinon un nom aléatoire créé une fois."""
    topic = os.environ.get("NTFY_TOPIC", "").strip()
    if topic:
        return topic
    path = DATA_DIR / "ntfy_topic"
    try:
        return path.read_text().strip()
    except OSError:
        topic = "gty-pool-" + base64.b32encode(os.urandom(10)).decode().lower().rstrip("=")
        try:
            DATA_DIR.mkdir(parents=True, exist_ok=True)
            path.write_text(topic)
        except OSError:
            pass
        return topic


def personal_topic(addr):
    """Canal d'alertes propre à un mineur (seulement ses machines)."""
    return f"{ntfy_topic()}-{addr[-6:].lower()}"


def notify(title, message, tags, priority="high", topic=None):
    try:
        headers = {"Title": title.encode("utf-8"), "Tags": tags, "Priority": priority}
        if PUBLIC_URL:
            headers["Click"] = PUBLIC_URL
        req = urllib.request.Request(f"{NTFY_SERVER}/{topic or ntfy_topic()}", data=message.encode("utf-8"),
                                     headers=headers, method="POST")
        urllib.request.urlopen(req, timeout=10).close()
        print("alerte envoyée :", title)
    except Exception as e:
        print("alerte impossible :", e)


WORKER_STATE = DATA_DIR / "workers.json"
UPTIME_STATE = DATA_DIR / "miners.json"
_uptime = {"v": None}


def uptime_state():
    """Par mineur : première apparition, début de la série sans coupure, dernier signe de vie."""
    if _uptime["v"] is None:
        try:
            _uptime["v"] = json.loads(UPTIME_STATE.read_text())
        except (OSError, ValueError):
            _uptime["v"] = {}
    return _uptime["v"]


def update_uptime(addr, online_workers, now):
    st = uptime_state()
    m = st.setdefault(addr, {"first": now, "since": None, "last": 0, "max_workers": 0})
    if online_workers > 0:
        if not m["since"] or now - m["last"] > OFFLINE_AFTER:
            m["since"] = now  # nouvelle série après une coupure de plus de 15 minutes
        m["last"] = now
        m["max_workers"] = max(m.get("max_workers", 0), online_workers)
        m["online_workers"] = online_workers
    else:
        m["online_workers"] = 0


def save_uptime():
    try:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        UPTIME_STATE.write_text(json.dumps(uptime_state()))
    except OSError:
        pass


def top_miner():
    """Adresse du plus gros taux de hash, s'il y a au moins deux mineurs."""
    miners = cached("miners", 60, lambda: mc(f"/miners?pageSize={MAX_MINERS}") or [])
    ranked = sorted(miners, key=lambda m: -(m.get("hashrate") or 0))
    return ranked[0].get("miner") if len(ranked) >= 2 and (ranked[0].get("hashrate") or 0) > 0 else None


def streak_days(addr):
    m = uptime_state().get(addr) or {}
    if not m.get("since") or time.time() - m.get("last", 0) > OFFLINE_AFTER:
        return 0
    return (time.time() - m["since"]) / 86400


def miner_badges(addr, blocks, top_addr=None, paid=0):
    """Badges gagnés par un mineur (identifiants ; libellés et explications côté page)."""
    now = time.time()
    mine = [b for b in blocks if b.get("miner") == addr and b.get("status") != "orphaned"]
    m = uptime_state().get(addr) or {}
    streak = (now - m["since"]) if m.get("since") and now - m.get("last", 0) <= OFFLINE_AFTER else 0
    founders = sorted(uptime_state().items(), key=lambda kv: kv[1].get("first", now))[:3]
    badges = []
    if any(a == addr for a, _ in founders):
        badges.append("fondateur")
    if mine:
        badges.append("premier_bloc")
    if len(mine) >= 5:
        badges.append("chasseur")
    if any(b.get("effort") is not None and b["effort"] < 0.5 for b in mine):
        badges.append("coup_de_chance")
    if streak >= 30 * 86400:
        badges.append("serie_30j")
    elif streak >= 7 * 86400:
        badges.append("serie_7j")
    elif streak >= 86400:
        badges.append("serie_24h")
    if m.get("online_workers", 0) >= 2:
        badges.append("flotte")
    if top_addr == addr:
        badges.append("moteur")
    if paid > 0:
        badges.append("premier_paiement")
    return badges
OFFLINE_AFTER = 15 * 60  # une machine sans part depuis 15 minutes est considérée arrêtée


def check_workers():
    """Alerte quand une machine cesse de miner, puis quand elle revient."""
    miners = mc("/miners?pageSize=50")
    if miners is None:
        return
    try:
        state = json.loads(WORKER_STATE.read_text())
        first = False
    except (OSError, ValueError):
        state, first = {}, True  # premier passage : on mémorise sans alerter
    now = time.time()
    names = miner_names()
    for m in miners:
        addr = m.get("miner") or ""
        detail = mc(f"/miners/{quote(addr)}")
        if detail is None:
            continue
        perf = (detail.get("performance") or {}).get("workers") or {}
        known = [k.split("|", 1)[1] for k in state if k.startswith(addr + "|")]
        owner = names.get(addr) or addr[:8] + "…"
        for worker in set(perf) | set(known):
            key = f"{addr}|{worker}"
            rate = (perf.get(worker) or {}).get("hashrate") or 0
            s = state.get(key) or {"online": rate > 0, "last": now if rate > 0 else 0}
            label = worker or "(sans nom)"
            if rate > 0:
                if not s["online"] and not first:
                    for topic in (personal_topic(addr),):  # seulement le canal du mineur concerné
                        notify(f"Machine de retour : {label} ({owner})",
                               "Elle mine de nouveau sur la pool.", "white_check_mark", "default", topic)
                s = {"online": True, "last": now}
            elif s["online"] and now - s["last"] > OFFLINE_AFTER:
                if not first:
                    minutes = int((now - s["last"]) // 60)
                    for topic in (personal_topic(addr),):  # seulement le canal du mineur concerné
                        notify(f"Machine arrêtée : {label} ({owner})",
                               f"Aucune part reçue depuis {minutes} minutes. Vérifiez son alimentation, "
                               "sa connexion Internet ou ses réglages.", "warning", "high", topic)
                s["online"] = False
            state[key] = s
        online = sum(1 for w in perf.values() if (w.get("hashrate") or 0) > 0)
        update_uptime(addr, online, now)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    WORKER_STATE.write_text(json.dumps(state))
    save_uptime()


def check_blocks():
    """Compare les blocs de la pool au dernier relevé et envoie une alerte pour chaque nouveauté."""
    blocks = mc("/blocks?pageSize=20")
    if blocks is None:
        return
    current = {str(b.get("blockHeight")): b.get("status") for b in blocks}
    try:
        seen = json.loads(ALERT_STATE.read_text())
    except (OSError, ValueError):
        seen = None  # premier passage : on mémorise sans alerter
    if seen is not None:
        names = miner_names()
        price = _last_price["v"]
        for b in reversed(blocks):
            h, status = str(b.get("blockHeight")), b.get("status")
            if seen.get(h) == status:
                continue
            who = names.get(b.get("miner")) or (b.get("miner") or "?")[:10] + "…"
            reward = b.get("reward") or 0
            dgb = f"{reward:.2f}".replace(".", ",")
            euros = f" (≈ {reward * price:.2f} €)".replace(".", ",") if price and reward else ""
            height = f"{int(h):,}".replace(",", " ")
            if h not in seen and status == "pending":
                notify(f"Bloc trouvé ! #{height}",
                       f"Trouvé par {who}. Récompense : {dgb} DGB{euros}. "
                       "Partage dès sa confirmation par le réseau, dans 30 minutes environ.", "pick,tada")
            elif status == "confirmed":
                notify(f"Bloc #{height} confirmé",
                       f"{dgb} DGB{euros} ajoutés aux soldes. Les paiements partent dès 10 DGB de solde.",
                       "white_check_mark,moneybag", "default")
            elif status == "orphaned":
                notify(f"Bloc #{height} perdu",
                       "Un autre mineur a publié son bloc en même temps : celui-ci ne rapporte rien. Ça arrive.",
                       "x", "default")
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    ALERT_STATE.write_text(json.dumps(current))


def sampler():
    last_compact = time.time()
    while True:
        try:
            record_sync(node_sync())
        except Exception as e:
            print("sync:", e)
        try:
            check_blocks()
        except Exception as e:
            print("alertes:", e)
        try:
            check_workers()
        except Exception as e:
            print("alertes machines:", e)
        try:
            info = (mc("") or {}).get("pool")
            if info:
                point = {"t": int(time.time()), "v": (info.get("poolStats") or {}).get("poolHashrate") or 0,
                         "d": (info.get("networkStats") or {}).get("networkDifficulty") or 0}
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


def history_points(seconds, max_points=240):
    cutoff = time.time() - seconds
    with _hist_lock:
        series = [(p["t"], p.get("v", 0)) for p in history if p["t"] >= cutoff]
    if len(series) > max_points:  # moyenne par paquets
        size = -(-len(series) // max_points)
        series = [(chunk[len(chunk) // 2][0], sum(v for _, v in chunk) / len(chunk))
                  for chunk in (series[i:i + size] for i in range(0, len(series), size))]
    return [{"t": t, "v": v} for t, v in series]


CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
       "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")

# Limite des recherches « Mon mineur » non mises en cache, par visiteur : évite
# qu'un robot sollicite la base de la pool avec des milliers d'adresses.
LOOKUP_LIMIT = 30          # recherches…
LOOKUP_WINDOW = 60         # …par minute et par adresse IP
_lookups = {}
_lookups_lock = threading.Lock()


def lookup_allowed(ip):
    now = time.time()
    with _lookups_lock:
        if len(_lookups) > 5000:
            _lookups.clear()
        hits = [t for t in _lookups.get(ip, []) if now - t < LOOKUP_WINDOW]
        if len(hits) >= LOOKUP_LIMIT:
            _lookups[ip] = hits
            return False
        hits.append(now)
        _lookups[ip] = hits
        return True


class Handler(SimpleHTTPRequestHandler):
    server_version = "gty"
    sys_version = ""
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
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        if self.headers.get("X-Forwarded-Proto") == "https":
            self.send_header("Strict-Transport-Security", "max-age=31536000")
        if not self.path.startswith("/api/"):
            # pages et scripts : le navigateur revérifie à chaque visite, pour
            # recevoir tout de suite les mises à jour du site
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_GET(self):
        url = urlparse(self.path)
        q = parse_qs(url.query)
        if url.path == "/api/summary":
            return self.send_json(cached("summary", 10, build_summary))
        if url.path == "/api/history":
            seconds = {"24h": 86400, "7d": CHART_MAX}.get(q.get("range", ["24h"])[0], 86400)
            return self.send_json(history_points(seconds))
        if url.path.startswith("/api/miner/"):
            addr = unquote(url.path[len("/api/miner/"):]).strip()
            if not ADDR_RE.match(addr):
                return self.send_json({"error": "adresse invalide"}, 400)
            with _cache_lock:
                fresh = "miner:" + addr in _cache and time.time() - _cache["miner:" + addr][0] < 10
            client = (self.headers.get("X-Forwarded-For") or self.client_address[0]).split(",")[0].strip()
            if not fresh and not lookup_allowed(client):
                return self.send_json({"error": "trop de recherches, réessayez dans une minute"}, 429)
            detail = cached("miner:" + addr, 10, lambda: build_miner(addr))
            if detail is None:
                return self.send_json({"error": "mineur introuvable"}, 404)
            return self.send_json(detail)
        if url.path.startswith("/api/"):
            return self.send_json({"error": "inconnu"}, 404)
        if url.path.startswith("/account/"):
            addr = unquote(url.path[len("/account/"):]).strip("/ ")
            if not ADDR_RE.match(addr):
                self.send_error(404)
                return None
            self.path = "/account.html"  # même page pour toutes les adresses ; le script lit l'adresse
        return super().do_GET()


if __name__ == "__main__":
    load_history()
    threading.Thread(target=sampler, daemon=True).start()
    server = ThreadingHTTPServer(("0.0.0.0", PORT), partial(Handler, directory=str(PUBLIC_DIR)))
    print(f"GTY POOL web sur le port {PORT} — API Miningcore : {MC_API} (pool « {POOL_ID} »)")
    server.serve_forever()
