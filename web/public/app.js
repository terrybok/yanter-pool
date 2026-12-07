"use strict";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const SERIES = ["var(--s1)", "var(--s2)", "var(--s3)"];
const nf = (n, d = 0) => Number(n).toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });

/* ── formats ── */
function hashParts(v) {
  const units = ["H/s", "kH/s", "MH/s", "GH/s", "TH/s", "PH/s", "EH/s", "ZH/s"];
  let i = 0;
  v = Number(v) || 0;
  while (v >= 1000 && i < units.length - 1) { v /= 1000; i++; }
  return [nf(v, v >= 100 || v === 0 ? 0 : v >= 10 ? 1 : 2), units[i]];
}
const hashText = (v) => hashParts(v).join(" ");
const hashHtml = (v) => { const [n, u] = hashParts(v); return `${n}<small>${u}</small>`; };
function bigHtml(v) {
  const units = ["", "k", "M", "G", "T", "P"];
  let i = 0;
  while (v >= 1000 && i < units.length - 1) { v /= 1000; i++; }
  return `${nf(v, v >= 100 ? 0 : v >= 10 ? 1 : 2)}<small>${units[i]}</small>`;
}
const dgb = (v, d = 2) => `${nf(v || 0, d)} DGB`;
const shortAddr = (a) => { const s = String(a || ""); return s.length > 16 ? `${s.slice(0, 7)}…${s.slice(-6)}` : s; };
const who = (name, addr) => `${name ? `<span class="who">${esc(name)}</span>` : ""}<span class="addr">${esc(shortAddr(addr))}</span>`;
const txLink = (link) => (/^https:\/\//.test(link || "") ? `<a href="${esc(link)}" target="_blank" rel="noopener">voir</a>` : "—");

function duration(sec) {
  if (!isFinite(sec) || sec <= 0) return ["—", ""];
  const units = [["an", 31557600], ["mois", 2629800], ["j", 86400], ["h", 3600], ["min", 60]];
  for (const [name, size] of units) {
    if (sec >= size) {
      const v = sec / size;
      const label = name === "an" && v >= 2 ? "ans" : name;
      return [nf(v, v < 10 ? 1 : 0), label];
    }
  }
  return ["< 1", "min"];
}
function ago(ts, now) {
  if (!ts) return "jamais";
  const s = Math.max(0, now - ts);
  if (s < 90) return "à l'instant";
  const [n, u] = duration(s);
  return `il y a ${n} ${u}`;
}
const dateText = (ts) => new Date(ts * 1000).toLocaleString("fr-FR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/* Une couleur par mineur, attribuée selon l'adresse (stable : elle ne change
   pas quand le classement change). Au-delà de trois : gris « Autres ». */
function colorMap(addresses) {
  const map = {};
  [...new Set(addresses)].sort().forEach((a, i) => { map[a] = SERIES[i] || "var(--s-other)"; });
  return map;
}

let price = null; // cours du DGB en euros (null si indisponible)
const eur = (amount) => (price && amount > 0 ? `≈ ${nf(amount * price, 2)} €` : "");
const eurSmall = (amount) => (eur(amount) ? ` <span class="eur">${eur(amount)}</span>` : "");

/* ── compte à rebours avant le top départ ── */
let startAt = null; // horodatage (horloge de cet appareil) de la fin estimée
function updateCountdown(d) {
  const eta = d.sync && d.sync.eta;
  startAt = eta != null ? Date.now() / 1000 + eta : null;
  tickCountdown();
}
function tickCountdown() {
  const box = $("countdown");
  if (!box || $("sync").hidden) return;
  if (startAt == null) {
    box.dataset.step = "0";
    $("cd-stage").textContent = "Calcul du temps restant…";
    $("cd-time").textContent = "";
    $("cd-clock").textContent = "quelques minutes de mesure sont nécessaires";
    return;
  }
  const left = Math.max(0, Math.round(startAt - Date.now() / 1000));
  const h = Math.floor(left / 3600), m = Math.floor((left % 3600) / 60), s = left % 60;
  const step = left > 3600 ? 1 : left > 600 ? 2 : 3;
  box.dataset.step = String(step);
  $("cd-stage").textContent = left === 0 ? "Partez ! Encore quelques instants…" : ["", "À vos marques…", "Prêts…", "Partez dans quelques minutes !"][step];
  $("cd-time").textContent = left === 0 ? "" : h ? `≈ ${h} h ${String(m).padStart(2, "0")} min` : `≈ ${m} min ${String(s).padStart(2, "0")} s`;
  $("cd-clock").textContent = left === 0 ? "" : `top départ vers ${new Date(startAt * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
}
setInterval(tickCountdown, 1000);

/* ── badges ── */
const BADGES = {
  fondateur:        ["🌱", "Fondateur", "Parmi les trois premiers mineurs de la pool"],
  premier_bloc:     ["🧱", "Premier bloc", "A trouvé un bloc pour la pool"],
  chasseur:         ["⛏️", "Chasseur de blocs", "A trouvé 5 blocs"],
  coup_de_chance:   ["🍀", "Coup de chance", "A trouvé un bloc avec moins de 50 % d'effort"],
  serie_24h:        ["⏱️", "24 h sans coupure", "A miné 24 heures d'affilée"],
  serie_7j:         ["🔋", "7 jours sans coupure", "A miné 7 jours d'affilée"],
  serie_30j:        ["🏆", "30 jours sans coupure", "A miné 30 jours d'affilée"],
  flotte:           ["🖥️", "Flotte", "Au moins 2 machines en ligne en même temps"],
  moteur:           ["🚀", "Moteur de la pool", "Plus gros taux de hash de la pool en ce moment"],
  premier_paiement: ["💰", "Premier paiement", "A reçu un premier paiement de la pool"],
};
const ALL_BADGES = ["fondateur", "premier_bloc", "chasseur", "coup_de_chance", "serie_24h", "serie_7j", "serie_30j", "flotte", "moteur", "premier_paiement"];
const badgeChips = (ids) => (ids || []).filter((id) => BADGES[id])
  .map((id) => `<span class="badge" title="${esc(BADGES[id][1] + " : " + BADGES[id][2])}" aria-label="${esc(BADGES[id][1])}">${BADGES[id][0]}</span>`).join("");

/* ── rendu principal ── */
function render(d) {
  const cfg = d.config;
  const pool = d.pool || {};
  price = d.price_eur || null;
  $("stratum").textContent = cfg.stratum_host || location.hostname;
  $("port").textContent = cfg.stratum_port;
  const state = !d.online ? "off" : d.syncing ? "sync" : "on";
  $("pill").className = `pill ${state}`;
  const sync = d.sync;
  const pct = sync ? sync.progress * 100 : null;
  const pctText = pct == null ? "" : ` ${nf(pct, pct < 10 ? 2 : 1)} %`;
  $("pill-text").textContent = { off: "Pool hors ligne", sync: `Synchronisation${pctText || "…"}`, on: "Pool en ligne" }[state];
  const box = $("sync");
  box.hidden = !(d.syncing && sync);
  if (!box.hidden) {
    $("sync-pct").textContent = pctText.trim();
    $("sync-fill").style.width = `${Math.max(pct, 0.5)}%`;
    $("sync-bar").setAttribute("aria-valuenow", pct.toFixed(1));
    const day = sync.block_time ? new Date(sync.block_time * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : null;
    $("sync-detail").textContent = `Bloc ${nf(sync.blocks)} sur ${nf(Math.max(sync.headers, sync.blocks))}` +
      (day ? ` · blocs du ${day} en cours de vérification` : "") + ". Le minage démarrera automatiquement à 100 %.";
  }
  updateCountdown(d);
  $("updated").textContent = { off: "en attente de la pool", sync: "le nœud télécharge la blockchain, minage pas encore possible", on: "données en direct" }[state];
  if (!d.online) return;

  $("fee").textContent = cfg.pool_fee > 0 ? `${nf(cfg.pool_fee, cfg.pool_fee % 1 ? 1 : 0)} %` : "0 % — tout est partagé";
  $("minpay").textContent = cfg.min_payment != null ? dgb(cfg.min_payment, 0) : "—";
  if (cfg.min_payment != null) $("pay-sub").textContent = `Versement automatique dès ${dgb(cfg.min_payment, 0)} de solde.`;

  $("t-hash").innerHTML = hashHtml(pool.hashrate);
  const net = d.network || {};
  $("t-hash-sub").textContent = "relevé en direct";
  $("t-miners").textContent = nf(pool.miners || 0);
  $("t-miners-sub").textContent = `${nf(d.miners.length)} adresse(s) sur 24 h`;

  $("t-effort").innerHTML = pool.effort != null && pool.hashrate > 0 ? `${nf(pool.effort * 100, pool.effort < 1 ? 1 : 0)}<small>%</small>` : "—";
  $("t-reward").innerHTML = pool.block_reward ? `${nf(pool.block_reward, 2)}<small>DGB</small>` : "—";
  $("t-reward-sub").textContent = price ? `${eur(pool.block_reward)} · 1 DGB = ${nf(price, 4)} €` : "cours indisponible";
  if (pool.total_paid) $("pay-sub").textContent += ` ${dgb(pool.total_paid, 0)} déjà versés${eur(pool.total_paid) ? ` (${eur(pool.total_paid)})` : ""}.`;
  $("t-diff").innerHTML = net.difficulty ? bigHtml(net.difficulty) : "—";
  $("t-diff-sub").textContent = net.hashrate ? `réseau SHA-256 : ${hashText(net.hashrate)}` : "\u00a0";
  $("t-height").textContent = net.height ? nf(net.height) : "—";
  $("t-height-sub").textContent = net.peers != null ? `nœud relié à ${nf(net.peers)} pairs` : "\u00a0";

  if (net.difficulty && pool.hashrate > 0) {
    const [n, u] = duration((net.difficulty * 2 ** 32) / pool.hashrate);
    $("t-ttf").innerHTML = `${n}<small>${u}</small>`;
    $("t-ttf-sub").textContent = "estimation statistique";
  } else {
    $("t-ttf").textContent = "—";
    $("t-ttf-sub").textContent = "aucun mineur actif";
  }

  $("t-blocks").textContent = nf(pool.total_blocks || 0);
  $("t-blocks-sub").textContent = pool.last_block ? `dernier : ${ago(pool.last_block, d.now)}` : "aucun pour l'instant";

  renderMiners(d);
  renderBlocks(d);
  renderPayments(d);
  calcData = d;
  renderCalc();
  if (d.contact) {
    const c = d.contact.trim();
    const href = /^https:\/\//.test(c) ? c : /^[^@\s]+@[^@\s]+$/.test(c) ? `mailto:${c}` : null;
    const link = href ? `<a href="${esc(href)}" rel="noopener">${esc(c.replace(/^https:\/\//, ""))}</a>` : esc(c);
    $("contact-foot").innerHTML = ` · contact : ${link}`;
  }
  if (d.alerts) {
    $("ntfy-topic").textContent = d.alerts.topic;
    $("ntfy-link").href = d.alerts.url;
  }
}

function renderMiners(d) {
  const miners = d.miners;
  const colors = colorMap(miners.map((m) => m.address));
  const total = miners.reduce((s, m) => s + m.hashrate, 0);

  const split = $("split");
  if (total > 0) {
    split.className = "split";
    split.innerHTML = miners.filter((m) => m.hashrate > 0).map((m) =>
      `<span style="flex:${m.hashrate};background:${colors[m.address]}" title="${esc(m.name || shortAddr(m.address))} : ${nf((m.hashrate / total) * 100, 1)} %"></span>`).join("");
  } else {
    split.className = "split none";
    split.innerHTML = "";
  }

  $("miners-body").innerHTML = miners.length ? miners.map((m) => `<tr>
      <td><i class="sw" style="background:${colors[m.address]}"></i><a class="miner-link" href="?adresse=${encodeURIComponent(m.address)}#mon-mineur" title="Voir les statistiques de ce mineur">${who(m.name, m.address)}</a><span class="badges">${badgeChips(m.badges)}</span></td>
      <td class="r">${hashText(m.hashrate)}</td>
      <td class="r">${total > 0 ? nf((m.hashrate / total) * 100, 1) + " %" : "—"}</td>
      <td class="r">${dgb(m.pending)}${eurSmall(m.pending)}</td>
      <td class="r">${dgb(m.paid)}${eurSmall(m.paid)}</td>
    </tr>`).join("") : '<tr><td colspan="5" class="empty">Aucun mineur connecté pour l\'instant.</td></tr>';
}

function renderLuck(d) {
  const found = d.blocks.filter((b) => b.effort != null).slice().reverse(); // du plus ancien au plus récent
  $("luck").hidden = !found.length;
  if (!found.length) return;
  const valid = found.filter((b) => b.status !== "orphaned");
  const avg = valid.length ? valid.reduce((s, b) => s + b.effort, 0) / valid.length : null;
  $("luck-sum").innerHTML = avg == null ? "" :
    `Effort moyen sur ${valid.length} bloc(s) : <b>${nf(avg * 100)} %</b> — ` +
    (avg <= 1 ? "la pool a été plutôt chanceuse (moins de travail que la moyenne)." : "la pool a été plutôt malchanceuse (plus de travail que la moyenne).") +
    " Une barre par bloc ; la ligne pointillée marque 100 %, la moyenne attendue.";
  const box = $("luck-chart");
  const W = box.clientWidth, H = box.clientHeight, m = { l: 8, r: 8, t: 14, b: 22 };
  const top = Math.max(2, ...found.map((b) => b.effort)) * 1.08;
  const y = (v) => m.t + (1 - v / top) * (H - m.t - m.b);
  const slot = (W - m.l - m.r) / found.length;
  const bw = Math.max(4, Math.min(28, slot - 4));
  const bars = found.map((b, i) => {
    const x = m.l + i * slot + (slot - bw) / 2;
    const h = Math.max(2, y(0) - y(b.effort));
    const tip = `Bloc ${nf(b.height)} : effort ${nf(b.effort * 100)} %${b.status === "orphaned" ? " (orphelin)" : ""}`;
    return `<rect class="luckbar${b.status === "orphaned" ? " orph" : ""}" x="${x}" y="${y(0) - h}" width="${bw}" height="${h}" rx="3"><title>${esc(tip)}</title></rect>`;
  }).join("");
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Effort de chaque bloc trouvé">
    <line class="gridline" x1="${m.l}" x2="${W - m.r}" y1="${y(0)}" y2="${y(0)}" style="stroke:#474b53"/>
    ${bars}
    <line class="refline" x1="${m.l}" x2="${W - m.r}" y1="${y(1)}" y2="${y(1)}"/>
    <text class="tick" x="${m.l}" y="${H - 5}">plus ancien</text>
    <text class="tick" x="${W - m.r}" y="${H - 5}" text-anchor="end">plus récent</text>
  </svg>`;
}

/* ── calculateur de gains ── */
let calcData = null;
function renderCalc() {
  const d = calcData;
  if (!d || !d.network || !d.network.difficulty || !d.pool || !d.pool.block_reward) return;
  const hash = Math.max(0, parseFloat($("c-hash").value) || 0) * 1e12;
  const watt = Math.max(0, parseFloat($("c-watt").value) || 0);
  const kwh = Math.max(0, parseFloat($("c-kwh").value) || 0);
  const fee = (d.config.pool_fee || 0) / 100;
  const blocksPerDay = (hash * 86400) / (d.network.difficulty * 2 ** 32);
  const dgbDay = blocksPerDay * d.pool.block_reward * (1 - fee);
  const eurDay = price ? dgbDay * price : null;
  const elecDay = (watt / 1000) * 24 * kwh;
  const rows = [["Par jour", 1], ["Par mois", 30.4], ["Par an", 365]].map(([label, k]) => {
    const net = eurDay == null ? null : (eurDay - elecDay) * k;
    return `<tr><td>${label}</td><td class="r">${nf(dgbDay * k, k > 1 ? 0 : 1)} DGB</td>
      <td class="r hide-sm">${eurDay == null ? "—" : nf(eurDay * k, 2) + " €"}</td>
      <td class="r hide-sm">${elecDay ? "− " + nf(elecDay * k, 2) + " €" : "—"}</td>
      <td class="r ${net == null ? "" : net >= 0 ? "pos" : "neg"}">${net == null ? "—" : (net >= 0 ? "+ " : "− ") + nf(Math.abs(net), 2) + " €"}<small class="show-sm">${eurDay == null ? "" : `${nf(eurDay * k, 2)} € − ${nf(elecDay * k, 2)} € d'électricité`}</small></td></tr>`;
  }).join("");
  let realRow = "";
  const real = d.real;
  if (real && hash > 0) {
    const dgbReal = real.dgb_per_th_day * (hash / 1e12) * (1 - fee) * 30.4;
    const gap = dgbDay > 0 ? (dgbReal / (dgbDay * 30.4) - 1) * 100 : null;
    const netReal = price ? dgbReal * price - elecDay * 30.4 : null;
    realRow = `<tr class="real-row"><td>Réel, par mois<small>${nf(real.blocks)} bloc(s) en ${nf(real.days, 0)} j${gap == null ? "" : ` · ${gap >= 0 ? "+" : "−"}\u00a0${nf(Math.abs(gap), 0)}\u00a0% ${gap >= 0 ? "de chance" : "de malchance"}`}</small></td>
      <td class="r">${nf(dgbReal, 0)} DGB</td>
      <td class="r hide-sm">${price ? nf(dgbReal * price, 2) + " €" : "—"}</td>
      <td class="r hide-sm">${elecDay ? "− " + nf(elecDay * 30.4, 2) + " €" : "—"}</td>
      <td class="r ${netReal == null ? "" : netReal >= 0 ? "pos" : "neg"}">${netReal == null ? "—" : (netReal >= 0 ? "+ " : "− ") + nf(Math.abs(netReal), 2) + " €"}</td></tr>`;
  }
  $("calc-body").innerHTML = rows + realRow;
  const days = blocksPerDay > 0 ? 1 / blocksPerDay : null;
  const [n, u] = days ? duration(days * 86400) : ["—", ""];
  $("calc-note").textContent = `Base : difficulté ${nf(d.network.difficulty / 1e6)} M, ${nf(d.pool.block_reward, 0)} DGB par bloc` +
    (price ? `, 1 DGB = ${nf(price, 4)} €` : ", cours indisponible") + (fee ? `, frais de pool ${nf(fee * 100, 1)} %` : "") +
    (days ? `. Seule, cette puissance trouverait en moyenne un bloc tous les ${n} ${u}.` : ".") +
    (real ? " La ligne « Réel » reprend les gains effectifs de la pool sur la période, ramenés à ce taux de hash." :
      " Une ligne « Réel » apparaîtra avec les gains effectifs de la pool dès le premier bloc confirmé.");
}
// Les valeurs saisies sont mémorisées sur cet appareil d'une visite à l'autre.
["c-hash", "c-watt", "c-kwh"].forEach((id) => {
  const input = $(id);
  try {
    const saved = localStorage.getItem("gty-" + id);
    if (saved !== null && saved !== "" && !isNaN(parseFloat(saved))) input.value = saved;
  } catch { /* stockage indisponible : valeurs par défaut */ }
  input.addEventListener("input", () => {
    try { localStorage.setItem("gty-" + id, input.value); } catch { /* sans gravité */ }
    renderCalc();
  });
});

function renderBlocks(d) {
  renderLuck(d);
  if (!d.blocks.length) return;
  const label = { confirmed: "Confirmé", pending: "En attente", orphaned: "Orphelin" };
  const cls = { confirmed: "confirmed", pending: "unconfirmed", orphaned: "orphaned" };
  $("blocks-body").innerHTML = d.blocks.map((b) => `<tr>
    <td><b>${nf(b.height)}</b></td>
    <td>${b.time ? dateText(b.time) : "—"}</td>
    <td><span class="tag ${cls[b.status] || "idle"}">${label[b.status] || esc(b.status)}${b.status === "pending" && b.progress > 0 ? ` ${nf(b.progress * 100)} %` : ""}</span></td>
    <td>${who(b.miner_name, b.miner)}</td>
    <td class="r">${b.effort != null ? nf(b.effort * 100) + " %" : "—"}</td>
    <td class="r">${b.reward ? dgb(b.reward) + eurSmall(b.reward) : "—"}</td>
  </tr>`).join("");
}

function renderPayments(d) {
  if (!d.payments.length) return;
  $("payments-body").innerHTML = d.payments.map((p) => `<tr>
    <td>${p.time ? dateText(p.time) : "—"}</td>
    <td>${who(p.name, p.address)}</td>
    <td class="r">${dgb(p.amount)}</td>
    <td class="r">${txLink(p.link)}</td>
  </tr>`).join("");
}

/* ── graphique (SVG, sans bibliothèque) ── */
let range = "24h";
function drawChart(points, box = $("chart"), hours = range === "24h") {
  if (points.length < 2) {
    box.innerHTML = '<div class="empty-chart">Le graphique se remplit au fil des minutes,<br>dès que des mineurs sont connectés.</div>';
    return;
  }
  const W = box.clientWidth, H = box.clientHeight;
  const m = { l: 8, r: 8, t: 12, b: 26 };
  const t0 = points[0].t, t1 = points[points.length - 1].t;
  const max = Math.max(...points.map((p) => p.v)) || 1;
  // graduation « ronde » au-dessus du maximum
  const pow = 10 ** Math.floor(Math.log10(max));
  const top = [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((k) => k * pow).find((v) => v >= max * 1.05) || max * 1.1;
  const x = (t) => m.l + ((t - t0) / (t1 - t0 || 1)) * (W - m.l - m.r);
  const y = (v) => m.t + (1 - v / top) * (H - m.t - m.b);
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("");

  let grid = "";
  for (let i = 1; i <= 3; i++) {
    const v = (top * i) / 3;
    grid += `<line class="gridline" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${m.l}" y="${y(v) - 5}">${hashText(v)}</text>`;
  }
  grid += `<line class="gridline" x1="${m.l}" x2="${W - m.r}" y1="${y(0)}" y2="${y(0)}" style="stroke:#474b53"/>`;
  const n = W < 520 ? 3 : 6;
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    const dt = new Date(t * 1000);
    const txt = hours ? dt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : dt.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" });
    grid += `<text class="tick" x="${x(t)}" y="${H - 6}" text-anchor="${i === 0 ? "start" : i === n ? "end" : "middle"}">${txt}</text>`;
  }

  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Évolution du taux de hash de la pool">
    ${grid}
    <path class="area" d="${path}L${x(t1)},${y(0)}L${x(t0)},${y(0)}Z"/>
    <path class="line" d="${path}"/>
    <line class="cross" y1="${m.t}" y2="${y(0)}" visibility="hidden"/>
    <circle class="dot" r="4.5" visibility="hidden"/>
  </svg><div class="tip" hidden></div>`;

  const cross = box.querySelector(".cross"), dot = box.querySelector(".dot"), tip = box.querySelector(".tip");
  const move = (ev) => {
    const rect = box.getBoundingClientRect();
    const t = t0 + ((ev.clientX - rect.left - m.l) / (W - m.l - m.r)) * (t1 - t0);
    let best = points[0];
    for (const p of points) if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
    const px = x(best.t), py = y(best.v);
    cross.setAttribute("x1", px); cross.setAttribute("x2", px); cross.setAttribute("visibility", "visible");
    dot.setAttribute("cx", px); dot.setAttribute("cy", py); dot.setAttribute("visibility", "visible");
    tip.hidden = false;
    tip.innerHTML = `<b>${hashText(best.v)}</b><span>${dateText(best.t)}</span>`;
    tip.style.left = `${Math.min(Math.max(px, 80), W - 80)}px`;
    tip.style.top = `${py}px`;
  };
  const leave = () => { cross.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); tip.hidden = true; };
  box.onpointermove = move;
  box.onpointerleave = leave;
}

let lastPoints = [];
async function loadChart() {
  try {
    lastPoints = await (await fetch(`/api/history?range=${range}`)).json();
    drawChart(lastPoints);
  } catch { /* on garde l'affichage précédent */ }
}
document.querySelectorAll(".seg button").forEach((b) => b.addEventListener("click", () => {
  range = b.dataset.range;
  document.querySelectorAll(".seg button").forEach((o) => o.classList.toggle("on", o === b));
  loadChart();
}));
window.addEventListener("resize", () => { drawChart(lastPoints); if (lastMiner) drawMinerChart(lastMiner); });

/* ── mon mineur ── */
async function lookup(addr, fromUser = false) {
  const out = $("user-out");
  addr = addr.trim();
  if (!addr) return;
  try { localStorage.setItem("yanter-addr", addr); } catch { /* stockage indisponible */ }
  // adresse dans l'URL : la page de ses statistiques peut être mise en favori ou partagée
  // Seulement quand on cherche soi-même une adresse : le lien devient partageable.
  // Au chargement automatique (adresse mémorisée), l'adresse de la page ne change pas.
  if (fromUser) try { history.replaceState(null, "", `?adresse=${encodeURIComponent(addr)}`); } catch { /* sans gravité */ }
  const res = await fetch(`/api/miner/${encodeURIComponent(addr)}`).catch(() => null);
  if (!res || !res.ok) {
    out.innerHTML = `<p class="note err">Aucun mineur trouvé pour cette adresse. Elle apparaît une dizaine de minutes après la première connexion d'une machine.</p>`;
    return;
  }
  const u = await res.json();
  if (u.price_eur) price = u.price_eur;
  const now = Date.now() / 1000;
  out.innerHTML = `
    <div class="mini">
      <div><p class="label">Taux de hash actuel</p><p class="num">${hashHtml(u.hashrate)}</p><p class="sub">${u.workers.filter((w) => w.hashrate > 0).length} machine(s) en ligne</p></div>
      <div><p class="label">Solde en attente</p><p class="num">${nf(u.pending, 2)}<small>DGB</small></p><p class="sub">${eur(u.pending)}</p></div>
      <div><p class="label">Déjà payé</p><p class="num">${nf(u.paid, 2)}<small>DGB</small></p><p class="sub">${eur(u.paid)}</p></div>
      <div><p class="label">Dernier paiement</p><p class="num" style="font-size:17px;white-space:normal">${ago(u.last_payment, now)}</p><p class="sub">${u.blocks ? `${nf(u.blocks)} bloc(s) trouvé(s) par vos machines` : ""}</p></div>
      <div><p class="label">Gagné sur 30 jours</p><p class="num">${nf(u.earned_30d || 0, 2)}<small>DGB</small></p><p class="sub">${eur(u.earned_30d) || (u.earned_30d ? "" : "en attente du premier bloc")}</p></div>
    </div>
    <p class="note">Votre taux de hash sur 24 heures${u.effort != null ? ` · effort personnel depuis le dernier bloc : ${nf(u.effort * 100, 1)} %` : ""}</p>
    <div class="chart" id="miner-chart" style="height:190px"></div>
    <div class="table-scroll"><table>
      <thead><tr><th>Machine</th><th>État</th><th class="r">Actuel</th><th class="r">Moyenne 24 h</th></tr></thead>
      <tbody>${u.workers.map((w) => `<tr><td><b>${esc(w.name)}</b></td>
          <td><span class="tag ${w.hashrate > 0 ? "confirmed" : "idle"}">${w.hashrate > 0 ? "En ligne" : "Inactive"}</span></td>
          <td class="r">${hashText(w.hashrate)}</td><td class="r">${hashText(w.hashrate_24h)}</td></tr>`).join("") || '<tr><td colspan="4" class="empty">Aucune machine en ligne en ce moment.</td></tr>'}</tbody>
    </table></div>
    <p class="note">Vos badges${u.streak_days >= 0.04 ? ` · série en cours : ${nf(u.streak_days, u.streak_days < 10 ? 1 : 0)} jour(s) sans coupure` : ""}</p>
    <div class="badge-grid">${ALL_BADGES.map((id) => {
      const [icon, name, desc] = BADGES[id];
      const won = (u.badges || []).includes(id);
      return `<div class="badge-card${won ? " won" : ""}"><span class="badge-icon" aria-hidden="true">${icon}</span><span><b>${esc(name)}</b><small>${esc(desc)}</small></span><span class="sr">${won ? "obtenu" : "pas encore obtenu"}</span></div>`;
    }).join("")}</div>
    <p class="note">Alertes pour vos machines uniquement : abonnez-vous dans ntfy au canal <code>${esc(u.alerts_topic || "")}</code></p>
    ${u.payments.length ? `<p class="note">Vos derniers paiements</p><div class="table-scroll"><table>
      <thead><tr><th>Date</th><th class="r">Montant</th><th class="r">Transaction</th></tr></thead>
      <tbody>${u.payments.map((p) => `<tr><td>${p.time ? dateText(p.time) : "—"}</td><td class="r">${dgb(p.amount)}</td><td class="r">${txLink(p.link)}</td></tr>`).join("")}</tbody>
    </table></div>` : ""}`;
  lastMiner = u;
  drawMinerChart(u);
}
let lastMiner = null;
function drawMinerChart(u) {
  const box = $("miner-chart");
  if (!box) return;
  if (u.history.length < 2) box.innerHTML = '<div class="empty-chart">La courbe apparaît après quelques heures de minage.</div>';
  else drawChart(u.history, box, true);
}
$("lookup").addEventListener("submit", (e) => { e.preventDefault(); lookup($("addr").value, true); });

/* ── divers ── */
$("copy-btn").addEventListener("click", async (e) => {
  try {
    await navigator.clipboard.writeText($("stratum").textContent);
    e.target.textContent = "Copié";
    setTimeout(() => { e.target.textContent = "Copier"; }, 1500);
  } catch { /* presse-papiers refusé : l'adresse reste sélectionnable */ }
});

$("ntfy-copy").addEventListener("click", async (e) => {
  try {
    await navigator.clipboard.writeText($("ntfy-topic").textContent);
    e.target.textContent = "Copié";
    setTimeout(() => { e.target.textContent = "Copier"; }, 1500);
  } catch { /* presse-papiers refusé : le nom reste sélectionnable */ }
});

async function refresh() {
  try {
    render(await (await fetch("/api/summary")).json());
  } catch {
    $("pill").className = "pill off";
    $("pill-text").textContent = "Site hors ligne";
  }
}

refresh();
loadChart();
setInterval(refresh, 30000);
setInterval(loadChart, 120000);
try {
  const saved = new URLSearchParams(location.search).get("adresse") || localStorage.getItem("yanter-addr");
  if (saved) { $("addr").value = saved; lookup(saved); }
} catch { /* stockage indisponible */ }
