"use strict";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const SERIES = ["var(--s1)", "var(--s2)", "var(--s3)"];
const nf = (n, d = 0) => Number(n).toLocaleString(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d });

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
const PAGE = document.body.dataset.page || "home";
const accountUrl = (addr) => `/account/${encodeURIComponent(addr)}`;
// Nom du mineur cliquable : ouvre sa page personnelle.
const whoLink = (name, addr) => (addr ? `<a class="miner-link" href="${accountUrl(addr)}" title="${L("Voir la page de ce mineur", "Open this miner's page")}">${who(name, addr)}</a>` : who(name, addr));
const txLink = (link) => (/^https:\/\//.test(link || "") ? `<a href="${esc(link)}" target="_blank" rel="noopener">${L("voir", "view")}</a>` : "—");

function duration(sec) {
  if (!isFinite(sec) || sec <= 0) return ["—", ""];
  const units = [[L("an", "yr"), 31557600], [L("mois", "mo"), 2629800], [L("j", "d"), 86400], ["h", 3600], ["min", 60]];
  for (const [name, size] of units) {
    if (sec >= size) {
      const v = sec / size;
      const label = LANG === "fr" && name === "an" && v >= 2 ? "ans" : LANG === "en" && v >= 2 && (name === "yr" || name === "mo") ? name + "s" : name;
      return [nf(v, v < 10 ? 1 : 0), label];
    }
  }
  return ["< 1", "min"];
}
function ago(ts, now) {
  if (!ts) return L("jamais", "never");
  const s = Math.max(0, now - ts);
  if (s < 90) return L("à l'instant", "just now");
  const [n, u] = duration(s);
  return L(`il y a ${n} ${u}`, `${n} ${u} ago`);
}
const dateText = (ts) => new Date(ts * 1000).toLocaleString(LOCALE, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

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
    $("cd-stage").textContent = L("Calcul du temps restant…", "Estimating time left…");
    $("cd-time").textContent = "";
    $("cd-clock").textContent = L("quelques minutes de mesure sont nécessaires", "a few minutes of measurement are needed");
    return;
  }
  const left = Math.max(0, Math.round(startAt - Date.now() / 1000));
  const h = Math.floor(left / 3600), m = Math.floor((left % 3600) / 60), s = left % 60;
  const step = left > 3600 ? 1 : left > 600 ? 2 : 3;
  box.dataset.step = String(step);
  $("cd-stage").textContent = left === 0 ? L("Partez ! Encore quelques instants…", "Go! Just a few more moments…") : ["", L("À vos marques…", "On your marks…"), L("Prêts…", "Get set…"), L("Partez dans quelques minutes !", "Go in a few minutes!")][step];
  $("cd-time").textContent = left === 0 ? "" : h ? `≈ ${h} h ${String(m).padStart(2, "0")} min` : `≈ ${m} min ${String(s).padStart(2, "0")} s`;
  $("cd-clock").textContent = left === 0 ? "" : `${L("top départ vers", "start at about")} ${new Date(startAt * 1000).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" })}`;
}
setInterval(tickCountdown, 1000);

/* ── badges ── */
const BADGES = {
  fondateur:        ["🌱", L("Fondateur", "Founder"), L("Parmi les trois premiers mineurs de la pool", "Among the pool's first three miners")],
  premier_bloc:     ["🧱", L("Premier bloc", "First block"), L("A trouvé un bloc pour la pool", "Found a block for the pool")],
  chasseur:         ["⛏️", L("Chasseur de blocs", "Block hunter"), L("A trouvé 5 blocs", "Found 5 blocks")],
  coup_de_chance:   ["🍀", L("Coup de chance", "Lucky strike"), L("A trouvé un bloc avec moins de 50 % d'effort", "Found a block with less than 50% effort")],
  serie_24h:        ["⏱️", L("24 h sans coupure", "24 h non-stop"), L("A miné 24 heures d'affilée", "Mined 24 hours in a row")],
  serie_7j:         ["🔋", L("7 jours sans coupure", "7 days non-stop"), L("A miné 7 jours d'affilée", "Mined 7 days in a row")],
  serie_30j:        ["🏆", L("30 jours sans coupure", "30 days non-stop"), L("A miné 30 jours d'affilée", "Mined 30 days in a row")],
  flotte:           ["🖥️", L("Flotte", "Fleet"), L("Au moins 2 machines en ligne en même temps", "At least 2 machines online at once")],
  moteur:           ["🚀", L("Moteur de la pool", "Pool engine"), L("Plus gros taux de hash de la pool en ce moment", "Biggest hashrate in the pool right now")],
  premier_paiement: ["💰", L("Premier paiement", "First payout"), L("A reçu un premier paiement de la pool", "Received a first payout from the pool")],
};
const ALL_BADGES = ["fondateur", "premier_bloc", "chasseur", "coup_de_chance", "serie_24h", "serie_7j", "serie_30j", "flotte", "moteur", "premier_paiement"];
const badgeChips = (ids) => (ids || []).filter((id) => BADGES[id])
  .map((id) => `<span class="badge" title="${esc(BADGES[id][1] + L(" : ", ": ") + BADGES[id][2])}" aria-label="${esc(BADGES[id][1])}">${BADGES[id][0]}</span>`).join("");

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
  const pctText = pct == null ? "" : ` ${nf(pct, pct < 10 ? 2 : 1)}${L(" %", "%")}`;
  $("pill-text").textContent = { off: L("Pool hors ligne", "Pool offline"), sync: `${L("Synchronisation", "Syncing")}${pctText || "…"}`, on: L("Pool en ligne", "Pool online") }[state];
  const box = $("sync");
  box.hidden = !(d.syncing && sync);
  if (!box.hidden) {
    $("sync-pct").textContent = pctText.trim();
    $("sync-fill").style.width = `${Math.max(pct, 0.5)}%`;
    $("sync-bar").setAttribute("aria-valuenow", pct.toFixed(1));
    const day = sync.block_time ? new Date(sync.block_time * 1000).toLocaleDateString(LOCALE, { day: "numeric", month: "long", year: "numeric" }) : null;
    $("sync-detail").textContent = L(`Bloc ${nf(sync.blocks)} sur ${nf(Math.max(sync.headers, sync.blocks))}`, `Block ${nf(sync.blocks)} of ${nf(Math.max(sync.headers, sync.blocks))}`) +
      (day ? L(` · blocs du ${day} en cours de vérification`, ` · now verifying blocks from ${day}`) : "") + L(". Le minage démarrera automatiquement à 100 %.", ". Mining will start automatically at 100%.");
  }
  updateCountdown(d);
  $("updated").textContent = { off: L("en attente de la pool", "waiting for the pool"), sync: L("le nœud télécharge la blockchain, minage pas encore possible", "the node is downloading the blockchain, mining not possible yet"), on: L("données en direct", "live data") }[state];
  if (!d.online) return;

  $("fee").textContent = cfg.pool_fee > 0 ? `${nf(cfg.pool_fee, cfg.pool_fee % 1 ? 1 : 0)} %` : L("0 % — tout est partagé", "0% — everything is shared");
  $("minpay").textContent = cfg.min_payment != null ? dgb(cfg.min_payment, 0) : "—";
  if (cfg.min_payment != null) $("pay-sub").textContent = L(`Versement automatique dès ${dgb(cfg.min_payment, 0)} de solde.`, `Automatic payout from a ${dgb(cfg.min_payment, 0)} balance.`);

  $("t-hash").innerHTML = hashHtml(pool.hashrate);
  const net = d.network || {};
  $("t-hash-sub").textContent = L("relevé en direct", "live reading");
  $("t-miners").textContent = nf(pool.miners || 0);
  $("t-miners-sub").textContent = L(`${nf(d.miners.length)} adresse(s) sur 24 h`, `${nf(d.miners.length)} address(es) over 24 h`);

  $("t-effort").innerHTML = pool.effort != null && pool.hashrate > 0 ? `${nf(pool.effort * 100, pool.effort < 1 ? 1 : 0)}<small>%</small>` : "—";
  $("t-reward").innerHTML = pool.block_reward ? `${nf(pool.block_reward, 2)}<small>DGB</small>` : "—";
  $("t-reward-sub").textContent = price ? `${eur(pool.block_reward)} · 1 DGB = ${nf(price, 4)} €` : L("cours indisponible", "price unavailable");
  if (pool.total_paid) $("pay-sub").textContent += L(` ${dgb(pool.total_paid, 0)} déjà versés`, ` ${dgb(pool.total_paid, 0)} paid out so far`) + `${eur(pool.total_paid) ? ` (${eur(pool.total_paid)})` : ""}.`;
  $("t-diff").innerHTML = net.difficulty ? bigHtml(net.difficulty) : "—";
  $("t-diff-sub").textContent = net.hashrate ? L(`réseau SHA-256 : ${hashText(net.hashrate)}`, `SHA-256 network: ${hashText(net.hashrate)}`) : "\u00a0";
  $("t-height").textContent = net.height ? nf(net.height) : "—";
  $("t-height-sub").textContent = net.peers != null ? L(`nœud relié à ${nf(net.peers)} pairs`, `node connected to ${nf(net.peers)} peers`) : "\u00a0";

  if (net.difficulty && pool.hashrate > 0) {
    const [n, u] = duration((net.difficulty * 2 ** 32) / pool.hashrate);
    $("t-ttf").innerHTML = `${n}<small>${u}</small>`;
    $("t-ttf-sub").textContent = L("estimation statistique", "statistical estimate");
  } else {
    $("t-ttf").textContent = "—";
    $("t-ttf-sub").textContent = L("aucun mineur actif", "no active miner");
  }

  $("t-blocks").textContent = nf(pool.total_blocks || 0);
  $("t-blocks-sub").textContent = pool.last_block ? `${L("dernier :", "last:")} ${ago(pool.last_block, d.now)}` : L("aucun pour l'instant", "none yet");

  renderMiners(d);
  renderBlocks(d);
  renderPayments(d);
  calcData = d;
  renderCalc();
  if (d.contact) {
    const c = d.contact.trim();
    const href = /^https:\/\//.test(c) ? c : /^[^@\s]+@[^@\s]+$/.test(c) ? `mailto:${c}` : null;
    const link = href ? `<a href="${esc(href)}" rel="noopener">${esc(c.replace(/^https:\/\//, ""))}</a>` : esc(c);
    $("contact-foot").innerHTML = ` · ${L("contact :", "contact:")} ${link}`;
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
      <td><i class="sw" style="background:${colors[m.address]}"></i>${whoLink(m.name, m.address)}<span class="badges">${badgeChips(m.badges)}</span></td>
      <td class="r">${hashText(m.hashrate)}</td>
      <td class="r">${total > 0 ? nf((m.hashrate / total) * 100, 1) + " %" : "—"}</td>
      <td class="r">${dgb(m.pending)}${eurSmall(m.pending)}</td>
      <td class="r">${dgb(m.paid)}${eurSmall(m.paid)}</td>
    </tr>`).join("") : `<tr><td colspan="5" class="empty">${L("Aucun mineur connecté pour l'instant.", "No miner connected yet.")}</td></tr>`;
}

function renderLuck(d) {
  const found = d.blocks.filter((b) => b.effort != null).slice().reverse(); // du plus ancien au plus récent
  $("luck").hidden = !found.length;
  if (!found.length) return;
  const valid = found.filter((b) => b.status !== "orphaned");
  const avg = valid.length ? valid.reduce((s, b) => s + b.effort, 0) / valid.length : null;
  $("luck-sum").innerHTML = avg == null ? "" :
    L(`Effort moyen sur ${valid.length} bloc(s) : <b>${nf(avg * 100)} %</b> — `, `Average effort over ${valid.length} block(s): <b>${nf(avg * 100)}%</b> — `) +
    (avg <= 1 ? L("la pool a été plutôt chanceuse (moins de travail que la moyenne).", "the pool has been rather lucky (less work than average).") : L("la pool a été plutôt malchanceuse (plus de travail que la moyenne).", "the pool has been rather unlucky (more work than average).")) +
    L(" Une barre par bloc ; la ligne pointillée marque 100 %, la moyenne attendue.", " One bar per block; the dotted line marks 100%, the expected average.");
  const box = $("luck-chart");
  const W = box.clientWidth, H = box.clientHeight, m = { l: 8, r: 8, t: 14, b: 22 };
  const top = Math.max(2, ...found.map((b) => b.effort)) * 1.08;
  const y = (v) => m.t + (1 - v / top) * (H - m.t - m.b);
  const slot = (W - m.l - m.r) / found.length;
  const bw = Math.max(4, Math.min(28, slot - 4));
  const bars = found.map((b, i) => {
    const x = m.l + i * slot + (slot - bw) / 2;
    const h = Math.max(2, y(0) - y(b.effort));
    const tip = L(`Bloc ${nf(b.height)} : effort ${nf(b.effort * 100)} %`, `Block ${nf(b.height)}: effort ${nf(b.effort * 100)}%`) + (b.status === "orphaned" ? L(" (orphelin)", " (orphaned)") : "");
    return `<rect class="luckbar${b.status === "orphaned" ? " orph" : ""}" x="${x}" y="${y(0) - h}" width="${bw}" height="${h}" rx="3"><title>${esc(tip)}</title></rect>`;
  }).join("");
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${L("Effort de chaque bloc trouvé", "Effort of each block found")}">
    <line class="gridline" x1="${m.l}" x2="${W - m.r}" y1="${y(0)}" y2="${y(0)}" style="stroke:#474b53"/>
    ${bars}
    <line class="refline" x1="${m.l}" x2="${W - m.r}" y1="${y(1)}" y2="${y(1)}"/>
    <text class="tick" x="${m.l}" y="${H - 5}">${L("plus ancien", "oldest")}</text>
    <text class="tick" x="${W - m.r}" y="${H - 5}" text-anchor="end">${L("plus récent", "newest")}</text>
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
  const rows = [[L("Par jour", "Per day"), 1], [L("Par mois", "Per month"), 30.4], [L("Par an", "Per year"), 365]].map(([label, k]) => {
    const net = eurDay == null ? null : (eurDay - elecDay) * k;
    return `<tr><td>${label}</td><td class="r">${nf(dgbDay * k, k > 1 ? 0 : 1)} DGB</td>
      <td class="r hide-sm">${eurDay == null ? "—" : nf(eurDay * k, 2) + " €"}</td>
      <td class="r hide-sm">${elecDay ? "− " + nf(elecDay * k, 2) + " €" : "—"}</td>
      <td class="r ${net == null ? "" : net >= 0 ? "pos" : "neg"}">${net == null ? "—" : (net >= 0 ? "+ " : "− ") + nf(Math.abs(net), 2) + " €"}<small class="show-sm">${eurDay == null ? "" : `${nf(eurDay * k, 2)} € − ${nf(elecDay * k, 2)} € ${L("d'électricité", "electricity")}`}</small></td></tr>`;
  }).join("");
  let realRow = "";
  const real = d.real;
  if (real && hash > 0) {
    const dgbReal = real.dgb_per_th_day * (hash / 1e12) * (1 - fee) * 30.4;
    const gap = dgbDay > 0 ? (dgbReal / (dgbDay * 30.4) - 1) * 100 : null;
    const netReal = price ? dgbReal * price - elecDay * 30.4 : null;
    realRow = `<tr class="real-row"><td>${L("Réel, par mois", "Actual, per month")}<small>${L(`${nf(real.blocks)} bloc(s) en ${nf(real.days, 0)} j`, `${nf(real.blocks)} block(s) in ${nf(real.days, 0)} d`)}${gap == null ? "" : ` · ${gap >= 0 ? "+" : "−"}\u00a0${nf(Math.abs(gap), 0)}${L("\u00a0%", "%")} ${gap >= 0 ? L("de chance", "luck") : L("de malchance", "bad luck")}`}</small></td>
      <td class="r">${nf(dgbReal, 0)} DGB</td>
      <td class="r hide-sm">${price ? nf(dgbReal * price, 2) + " €" : "—"}</td>
      <td class="r hide-sm">${elecDay ? "− " + nf(elecDay * 30.4, 2) + " €" : "—"}</td>
      <td class="r ${netReal == null ? "" : netReal >= 0 ? "pos" : "neg"}">${netReal == null ? "—" : (netReal >= 0 ? "+ " : "− ") + nf(Math.abs(netReal), 2) + " €"}</td></tr>`;
  }
  $("calc-body").innerHTML = rows + realRow;
  const days = blocksPerDay > 0 ? 1 / blocksPerDay : null;
  const [n, u] = days ? duration(days * 86400) : ["—", ""];
  $("calc-note").textContent = L(`Base : difficulté ${nf(d.network.difficulty / 1e6)} M, ${nf(d.pool.block_reward, 0)} DGB par bloc`, `Based on: difficulty ${nf(d.network.difficulty / 1e6)} M, ${nf(d.pool.block_reward, 0)} DGB per block`) +
    (price ? `, 1 DGB = ${nf(price, 4)} €` : L(", cours indisponible", ", price unavailable")) + (fee ? L(`, frais de pool ${nf(fee * 100, 1)} %`, `, pool fee ${nf(fee * 100, 1)}%`) : "") +
    (days ? L(`. Seule, cette puissance trouverait en moyenne un bloc tous les ${n} ${u}.`, `. On its own, this hashrate would find a block every ${n} ${u} on average.`) : ".") +
    (real ? L(" La ligne « Réel » reprend les gains effectifs de la pool sur la période, ramenés à ce taux de hash.", " The “Actual” row shows the pool's real earnings over the period, scaled to this hashrate.") :
      L(" Une ligne « Réel » apparaîtra avec les gains effectifs de la pool dès le premier bloc confirmé.", " An “Actual” row with the pool's real earnings will appear after the first confirmed block."));
}
if (PAGE === "home") $("calc").addEventListener("submit", (e) => e.preventDefault());
// Les valeurs saisies sont mémorisées sur cet appareil d'une visite à l'autre.
if (PAGE === "home") ["c-hash", "c-watt", "c-kwh"].forEach((id) => {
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
  const label = { confirmed: L("Confirmé", "Confirmed"), pending: L("En attente", "Pending"), orphaned: L("Orphelin", "Orphaned") };
  const cls = { confirmed: "confirmed", pending: "unconfirmed", orphaned: "orphaned" };
  $("blocks-body").innerHTML = d.blocks.map((b) => `<tr>
    <td><b>${nf(b.height)}</b></td>
    <td>${b.time ? dateText(b.time) : "—"}</td>
    <td><span class="tag ${cls[b.status] || "idle"}">${label[b.status] || esc(b.status)}${b.status === "pending" && b.progress > 0 ? ` ${nf(b.progress * 100)} %` : ""}</span></td>
    <td>${whoLink(b.miner_name, b.miner)}</td>
    <td class="r">${b.effort != null ? nf(b.effort * 100) + " %" : "—"}</td>
    <td class="r">${b.reward ? dgb(b.reward) + eurSmall(b.reward) : "—"}</td>
  </tr>`).join("");
}

function renderPayments(d) {
  if (!d.payments.length) return;
  $("payments-body").innerHTML = d.payments.map((p) => `<tr>
    <td>${p.time ? dateText(p.time) : "—"}</td>
    <td>${whoLink(p.name, p.address)}</td>
    <td class="r">${dgb(p.amount)}</td>
    <td class="r">${txLink(p.link)}</td>
  </tr>`).join("");
}

/* ── graphique (SVG, sans bibliothèque) ── */
let range = "24h";
function drawChart(points, box = $("chart"), hours = range === "24h") {
  if (points.length < 2) {
    box.innerHTML = `<div class="empty-chart">${L("Le graphique se remplit au fil des minutes,<br>dès que des mineurs sont connectés.", "The chart fills up minute by minute<br>once miners are connected.")}</div>`;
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
    const txt = hours ? dt.toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" }) : dt.toLocaleDateString(LOCALE, { day: "2-digit", month: "short" });
    grid += `<text class="tick" x="${x(t)}" y="${H - 6}" text-anchor="${i === 0 ? "start" : i === n ? "end" : "middle"}">${txt}</text>`;
  }

  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${L("Évolution du taux de hash de la pool", "Pool hashrate over time")}">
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
window.addEventListener("resize", () => { if (PAGE === "home") drawChart(lastPoints); if (lastMiner) drawMinerChart(lastMiner); });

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
    out.innerHTML = `<p class="note err">${L("Aucun mineur trouvé pour cette adresse. Elle apparaît une dizaine de minutes après la première connexion d'une machine.", "No miner found for this address. It appears about ten minutes after a machine first connects.")}</p>`;
    return;
  }
  const u = await res.json();
  if (u.price_eur) price = u.price_eur;
  const now = Date.now() / 1000;
  out.innerHTML = (PAGE === "home" ? `<p class="note"><a class="page-link" href="${accountUrl(u.address || addr)}">${L("Ouvrir la page de ce mineur →", "Open this miner's page →")}</a></p>` : "") + `
    <div class="mini">
      <div><p class="label">${L("Taux de hash actuel", "Current hashrate")}</p><p class="num">${hashHtml(u.hashrate)}</p><p class="sub">${u.workers.filter((w) => w.hashrate > 0).length} ${L("machine(s) en ligne", "machine(s) online")}</p></div>
      <div><p class="label">${L("Solde en attente", "Pending balance")}</p><p class="num">${nf(u.pending, 2)}<small>DGB</small></p><p class="sub">${eur(u.pending)}</p></div>
      <div><p class="label">${L("Déjà payé", "Paid so far")}</p><p class="num">${nf(u.paid, 2)}<small>DGB</small></p><p class="sub">${eur(u.paid)}</p></div>
      <div><p class="label">${L("Dernier paiement", "Last payout")}</p><p class="num" style="font-size:17px;white-space:normal">${ago(u.last_payment, now)}</p><p class="sub">${u.blocks ? L(`${nf(u.blocks)} bloc(s) trouvé(s) par vos machines`, `${nf(u.blocks)} block(s) found by your machines`) : ""}</p></div>
      <div><p class="label">${L("Gagné sur 30 jours", "Earned over 30 days")}</p><p class="num">${nf(u.earned_30d || 0, 2)}<small>DGB</small></p><p class="sub">${eur(u.earned_30d) || (u.earned_30d ? "" : L("en attente du premier bloc", "waiting for the first block"))}</p></div>
    </div>
    <p class="note">${L("Votre taux de hash sur 24 heures", "Your hashrate over 24 hours")}${u.effort != null ? L(` · effort personnel depuis le dernier bloc : ${nf(u.effort * 100, 1)} %`, ` · personal effort since the last block: ${nf(u.effort * 100, 1)}%`) : ""}</p>
    <div class="chart" id="miner-chart" style="height:190px"></div>
    <div class="table-scroll"><table>
      <thead><tr><th>Machine</th><th>${L("État", "Status")}</th><th class="r">${L("Actuel", "Now")}</th><th class="r">${L("Moyenne 24 h", "24 h average")}</th></tr></thead>
      <tbody>${u.workers.map((w) => `<tr><td><b>${esc(w.name)}</b></td>
          <td><span class="tag ${w.hashrate > 0 ? "confirmed" : "idle"}">${w.hashrate > 0 ? L("En ligne", "Online") : L("Inactive", "Idle")}</span></td>
          <td class="r">${hashText(w.hashrate)}</td><td class="r">${hashText(w.hashrate_24h)}</td></tr>`).join("") || `<tr><td colspan="4" class="empty">${L("Aucune machine en ligne en ce moment.", "No machine online right now.")}</td></tr>`}</tbody>
    </table></div>
    <p class="note">${L("Vos badges", "Your badges")}${u.streak_days >= 0.04 ? L(` · série en cours : ${nf(u.streak_days, u.streak_days < 10 ? 1 : 0)} jour(s) sans coupure`, ` · current streak: ${nf(u.streak_days, u.streak_days < 10 ? 1 : 0)} day(s) non-stop`) : ""}</p>
    <div class="badge-grid">${ALL_BADGES.map((id) => {
      const [icon, name, desc] = BADGES[id];
      const won = (u.badges || []).includes(id);
      return `<div class="badge-card${won ? " won" : ""}"><span class="badge-icon" aria-hidden="true">${icon}</span><span><b>${esc(name)}</b><small>${esc(desc)}</small></span><span class="sr">${won ? L("obtenu", "earned") : L("pas encore obtenu", "not earned yet")}</span></div>`;
    }).join("")}</div>
    <p class="note">${L("Alertes pour vos machines uniquement : abonnez-vous dans ntfy au canal", "Alerts for your machines only: subscribe in ntfy to the channel")} <code>${esc(u.alerts_topic || "")}</code></p>
    ${u.payments.length ? `<p class="note">${L("Vos derniers paiements", "Your latest payouts")}</p><div class="table-scroll"><table>
      <thead><tr><th>Date</th><th class="r">${L("Montant", "Amount")}</th><th class="r">Transaction</th></tr></thead>
      <tbody>${u.payments.map((p) => `<tr><td>${p.time ? dateText(p.time) : "—"}</td><td class="r">${dgb(p.amount)}</td><td class="r">${txLink(p.link)}</td></tr>`).join("")}</tbody>
    </table></div>` : ""}`;
  lastMiner = u;
  drawMinerChart(u);
}
let lastMiner = null;
function drawMinerChart(u) {
  const box = $("miner-chart");
  if (!box) return;
  if (u.history.length < 2) box.innerHTML = `<div class="empty-chart">${L("La courbe apparaît après quelques heures de minage.", "The curve appears after a few hours of mining.")}</div>`;
  else drawChart(u.history, box, true);
}
if (PAGE === "home") $("lookup").addEventListener("submit", (e) => { e.preventDefault(); lookup($("addr").value, true); });

/* ── divers ── */
if (PAGE === "home") $("copy-btn").addEventListener("click", async (e) => {
  try {
    await navigator.clipboard.writeText($("stratum").textContent);
    e.target.textContent = L("Copié", "Copied");
    setTimeout(() => { e.target.textContent = L("Copier", "Copy"); }, 1500);
  } catch { /* presse-papiers refusé : l'adresse reste sélectionnable */ }
});

if (PAGE === "home") $("ntfy-copy").addEventListener("click", async (e) => {
  try {
    await navigator.clipboard.writeText($("ntfy-topic").textContent);
    e.target.textContent = L("Copié", "Copied");
    setTimeout(() => { e.target.textContent = L("Copier", "Copy"); }, 1500);
  } catch { /* presse-papiers refusé : le nom reste sélectionnable */ }
});

async function refresh() {
  try {
    render(await (await fetch("/api/summary")).json());
  } catch {
    $("pill").className = "pill off";
    $("pill-text").textContent = L("Site hors ligne", "Site offline");
  }
}

if (PAGE === "home") {
  refresh();
  loadChart();
  setInterval(refresh, 30000);
  setInterval(loadChart, 120000);
  try {
    const saved = new URLSearchParams(location.search).get("adresse") || localStorage.getItem("yanter-addr");
    if (saved) { $("addr").value = saved; lookup(saved); }
  } catch { /* stockage indisponible */ }
}

/* ── page personnelle d'un mineur : /account/<adresse> ── */
if (PAGE === "account") {
  const addr = decodeURIComponent(location.pathname.split("/").filter(Boolean)[1] || "");
  $("acct-addr").textContent = addr;
  $("acct-explorer").href = `https://chainz.cryptoid.info/dgb/address.dws?${encodeURIComponent(addr)}.htm`;
  $("acct-copy").addEventListener("click", async (e) => {
    try {
      await navigator.clipboard.writeText(addr);
      e.target.textContent = L("Copié", "Copied");
      setTimeout(() => { e.target.textContent = L("Copier", "Copy"); }, 1500);
    } catch { /* presse-papiers refusé : l'adresse reste sélectionnable */ }
  });
  // la cote du DGB sert aux montants en euros
  fetch("/api/summary").then((r) => r.json()).then((d) => {
    price = d.price_eur || null;
    const state = !d.online ? "off" : d.syncing ? "sync" : "on";
    $("pill").className = `pill ${state}`;
    $("pill-text").textContent = { off: L("Pool hors ligne", "Pool offline"), sync: L("Synchronisation…", "Syncing…"), on: L("Pool en ligne", "Pool online") }[state];
  }).catch(() => {}).finally(() => lookup(addr));
  setInterval(() => lookup(addr), 60000);
}
