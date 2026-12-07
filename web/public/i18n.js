"use strict";
/* Langue du site : français ou anglais.
   Choix : ?lang=en|fr dans l'adresse, sinon le dernier choix mémorisé,
   sinon la langue du navigateur (français si elle commence par « fr »). */
const LANG = (() => {
  const fromUrl = new URLSearchParams(location.search).get("lang");
  if (fromUrl === "en" || fromUrl === "fr") {
    try { localStorage.setItem("gty-lang", fromUrl); } catch { /* sans gravité */ }
    return fromUrl;
  }
  try {
    const saved = localStorage.getItem("gty-lang");
    if (saved === "en" || saved === "fr") return saved;
  } catch { /* stockage indisponible */ }
  return /^fr\b/i.test(navigator.language || "fr") ? "fr" : "en";
})();
const LOCALE = LANG === "en" ? "en-GB" : "fr-FR";
/** Texte dans la langue du site : L("Bonjour", "Hello"). */
const L = (fr, en) => (LANG === "en" ? en : fr);

/* Textes fixes de la page : chaque élément porte sa version anglaise dans
   data-en (contenu) ou data-en-<attribut> (placeholder, aria-label, title…). */
function translatePage() {
  document.documentElement.lang = LANG;
  const btn = document.getElementById("lang-btn");
  if (btn) {
    btn.textContent = LANG === "en" ? "FR" : "EN";
    btn.setAttribute("aria-label", LANG === "en" ? "Passer le site en français" : "Switch the site to English");
    btn.addEventListener("click", () => {
      try { localStorage.setItem("gty-lang", LANG === "en" ? "fr" : "en"); } catch { /* sans gravité */ }
      const url = new URL(location.href);
      url.searchParams.delete("lang");
      location.replace(url.toString());
    });
  }
  if (LANG !== "en") return;
  document.querySelectorAll("[data-en]").forEach((el) => { el.innerHTML = el.dataset.en; });
  for (const attr of ["placeholder", "aria-label", "title", "content"]) {
    document.querySelectorAll(`[data-en-${attr}]`).forEach((el) => el.setAttribute(attr, el.getAttribute(`data-en-${attr}`)));
  }
  const title = document.querySelector("title");
  if (title && title.dataset.en) document.title = title.dataset.en;
}
translatePage();
