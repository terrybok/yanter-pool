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
const bch = (v) => `${nf(v || 0, 8)} BCH`;
const strip = (a) => (a.includes(":") ? a.split(":")[1] : a);
const shortAddr = (a) => { const s = strip(a); return s.length > 16 ? `${s.slice(0, 7)}…${s.slice(-6)}` : s; };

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
  [...new Set(addresses.map(strip))].sort().forEach((a, i) => { map[a] = SERIES[i] || "var(--s-other)"; });
  return map;
}

/* ── rendu principal ── */
function render(d) {
  const st = d.status || {};
  const cfg = d.config;
  $("stratum").textContent = `stratum+tcp://${cfg.stratum_host}:${cfg.stratum_port}`;
  $("fee").textContent = cfg.pool_fee > 0 ? `${nf(cfg.pool_fee, cfg.pool_fee % 1 ? 1 : 0)} %` : "0 % — tout est partagé";

  $("pill").className = `pill ${d.online ? "on" : "off"}`;
  $("pill-text").textContent = d.online ? "Pool en ligne" : "Pool hors ligne";
  $("updated").textContent = st.lastupdate ? `mis à jour ${ago(st.lastupdate, d.now)}` : "en attente des premières données";

  $("t-hash").innerHTML = hashHtml(st.hashrate5m);
  $("t-hash-sub").textContent = `moyenne 5 min · 24 h : ${hashText(st.hashrate1d)}`;
  $("t-miners").innerHTML = `${nf(st.Users || 0)}<small>·</small> ${nf(st.Workers || 0)}`;
  $("t-miners-sub").textContent = st.Idle ? `${st.Idle} machine(s) inactive(s)` : "toutes les machines minent";

  const net = d.network;
  const rate = st.hashrate1hr || st.hashrate5m || 0;
  if (net && net.difficulty && rate > 0) {
    const [n, u] = duration((net.difficulty * 2 ** 32) / rate);
    $("t-ttf").innerHTML = `${n}<small>${u}</small>`;
    $("t-ttf-sub").textContent = `réseau : ${hashText(net.hashrate)}`;
  } else {
    $("t-ttf").textContent = "—";
    $("t-ttf-sub").textContent = net ? "aucun mineur actif" : "nœud BCH injoignable";
  }

  const confirmed = d.blocks.filter((b) => b.status !== "orphaned");
  $("t-blocks").textContent = nf(confirmed.length);
  $("t-blocks-sub").textContent = confirmed.length ? `dernier : ${ago(confirmed[0].time, d.now)}` : "aucun pour l'instant";

  renderMiners(d);
  renderBlocks(d);
}

function renderMiners(d) {
  const miners = d.miners;
  const colors = colorMap(miners.map((m) => m.address));
  const payouts = (d.work && d.work.payouts) || {};
  const byAddr = {};
  for (const [addr, amount] of Object.entries(payouts)) byAddr[strip(addr)] = (byAddr[strip(addr)] || 0) + amount;
  const amountOf = (m) => byAddr[strip(m.address)] ?? m.estimated ?? 0;
  const known = miners.reduce((s, m) => s + amountOf(m), 0);
  const total = Math.max(known, Object.values(byAddr).reduce((s, v) => s + v, 0));

  const split = $("split");
  if (total > 0) {
    const segs = miners.filter((m) => amountOf(m) > 0).map((m) =>
      `<span style="flex:${amountOf(m)};background:${colors[strip(m.address)]}" title="${esc(m.name || shortAddr(m.address))} : ${nf((amountOf(m) / total) * 100, 1)} %"></span>`);
    if (total - known > total * 0.001) segs.push(`<span style="flex:${total - known};background:var(--s-other)" title="Autres : ${nf(((total - known) / total) * 100, 1)} %"></span>`);
    split.className = "split";
    split.innerHTML = segs.join("");
  } else {
    split.className = "split none";
    split.innerHTML = "";
  }
  if (d.work && d.work.reward) $("split-sub").textContent = `Si un bloc était trouvé maintenant (récompense : ${nf(d.work.reward, 4)} BCH), voici ce que chacun recevrait.`;

  $("miners-body").innerHTML = miners.length ? miners.map((m) => {
    const amount = amountOf(m);
    const idle = d.now - m.lastshare > 600;
    return `<tr>
      <td><i class="sw" style="background:${colors[strip(m.address)]}"></i>${m.name ? `<span class="who">${esc(m.name)}</span>` : ""}<span class="addr">${esc(shortAddr(m.address))}</span>${idle ? ' <span class="tag idle">inactif</span>' : ""}</td>
      <td class="r">${nf(m.workers)}</td>
      <td class="r">${hashText(m.hashrate5m)}</td>
      <td class="r">${hashText(m.hashrate1hr)}</td>
      <td class="r">${hashText(m.hashrate1d)}</td>
      <td class="r">${total > 0 ? nf((amount / total) * 100, 1) + " %" : "—"}</td>
      <td class="r">${bch(amount)}</td>
    </tr>`;
  }).join("") : '<tr><td colspan="7" class="empty">Aucun mineur connecté pour l\'instant.</td></tr>';
}

function renderBlocks(d) {
  if (!d.blocks.length) return;
  const label = { confirmed: "Confirmé", unconfirmed: "En attente", orphaned: "Orphelin" };
  $("blocks-body").innerHTML = d.blocks.map((b) => `<tr>
    <td><b>${nf(b.height)}</b></td>
    <td>${b.time ? dateText(b.time) : esc(b.date || "—")}</td>
    <td><span class="tag ${b.status}">${label[b.status]}</span></td>
    <td><span class="addr">${esc(b.solvedby ? shortWorker(b.solvedby) : "—")}</span></td>
    <td class="r">${b.effort != null ? nf(b.effort, 1) + " %" : "—"}</td>
    <td class="r">${b.reward != null ? nf(b.reward, 4) + " BCH" : "—"}</td>
  </tr>`).join("");
}
function shortWorker(w) {
  const m = w.match(/^([^._]+)([._].*)?$/);
  return m ? shortAddr(m[1]) + (m[2] || "") : w;
}

/* ── graphique (SVG, sans bibliothèque) ── */
let range = "24h";
function drawChart(points) {
  const box = $("chart");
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
    const txt = range === "24h" ? dt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : dt.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" });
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
window.addEventListener("resize", () => drawChart(lastPoints));

/* ── mon mineur ── */
async function lookup(addr) {
  const out = $("user-out");
  addr = addr.trim();
  if (!addr) return;
  try { localStorage.setItem("yanter-addr", addr); } catch { /* stockage indisponible */ }
  const res = await fetch(`/api/user/${encodeURIComponent(addr)}`).catch(() => null);
  if (!res || !res.ok) {
    out.innerHTML = `<p class="note err">Aucun mineur trouvé pour cette adresse. Elle apparaît quelques minutes après la première connexion d'une machine.</p>`;
    return;
  }
  const u = await res.json();
  const now = Date.now() / 1000;
  out.innerHTML = `
    <div class="mini">
      <div><p class="label">Taux de hash (1 h)</p><p class="num">${hashHtml(u.hashrate1hr)}</p></div>
      <div><p class="label">Taux de hash (24 h)</p><p class="num">${hashHtml(u.hashrate1d)}</p></div>
      <div><p class="label">Part du prochain bloc</p><p class="num">${nf(u.estimated, 6)}<small>BCH</small></p></div>
      <div><p class="label">Dernière part</p><p class="num" style="font-size:17px;white-space:normal">${ago(u.lastshare, now)}</p></div>
    </div>
    <div class="table-scroll"><table>
      <thead><tr><th>Machine</th><th>État</th><th class="r">5 min</th><th class="r">1 h</th><th class="r">24 h</th><th class="r">Meilleure part</th></tr></thead>
      <tbody>${u.workers.map((w) => {
        const live = now - w.lastshare < 600;
        const name = w.name.includes(".") || w.name.includes("_") ? w.name.replace(/^[^._]+[._]/, "") : "(sans nom)";
        return `<tr><td><b>${esc(name)}</b></td><td><span class="tag ${live ? "confirmed" : "idle"}">${live ? "En ligne" : "Inactive"}</span></td>
          <td class="r">${hashText(w.hashrate5m)}</td><td class="r">${hashText(w.hashrate1hr)}</td><td class="r">${hashText(w.hashrate1d)}</td><td class="r">${nf(w.bestshare)}</td></tr>`;
      }).join("") || '<tr><td colspan="6" class="empty">Aucune machine enregistrée.</td></tr>'}</tbody>
    </table></div>
    ${u.accumulated > 0 ? `<p class="note">${bch(u.accumulated)} mis de côté sur des blocs précédents, ajoutés à votre prochain paiement.</p>` : ""}`;
}
$("lookup").addEventListener("submit", (e) => { e.preventDefault(); lookup($("addr").value); });

/* ── divers ── */
$("copy-btn").addEventListener("click", async (e) => {
  try {
    await navigator.clipboard.writeText($("stratum").textContent);
    e.target.textContent = "Copié";
    setTimeout(() => { e.target.textContent = "Copier"; }, 1500);
  } catch { /* presse-papiers refusé : l'adresse reste sélectionnable */ }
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
  const saved = localStorage.getItem("yanter-addr");
  if (saved) { $("addr").value = saved; lookup(saved); }
} catch { /* stockage indisponible */ }
