/* PixeliRemaster – käyttöliittymä */
"use strict";

const AVAIN = document.querySelector('meta[name="pixeli-avain"]').content;
const $ = (s, juuri = document) => juuri.querySelector(s);
const $$ = (s, juuri = document) => [...juuri.querySelectorAll(s)];

let TILA = null;
let KIELI = "fi";
let valittu = null;              // valitun videon id
const nakymat = {};              // per video: {kohta, tila, zoom, x, oikea, saato, saatoUrl}
const tunnetutValmiit = new Set();
let ensimmainenHaku = true;

/* ------------------------------------------------------------ tekstit ja muotoilu */
function t(avain, p = {}) {
  const s = (KAANNOKSET[KIELI] && KAANNOKSET[KIELI][avain]) ?? KAANNOKSET.fi[avain] ?? avain;
  return s.replace(/\{(\w+)\}/g, (_, k) => (p[k] ?? ""));
}
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function luku(x, d = 0) {
  return Number(x).toLocaleString(KIELI === "fi" ? "fi-FI" : "en-US", {minimumFractionDigits: d, maximumFractionDigits: d});
}
function fpsTeksti(murtoluku) {
  const [a, b] = String(murtoluku).split("/").map(Number);
  const f = b ? a / b : a;
  return Math.abs(f - Math.round(f)) < 0.01 ? luku(Math.round(f)) : luku(f, 3);
}
const onKuva = x => !!x && x.laji === "kuva";
function asetusNimi(x, n) { return t((onKuva(x) ? "kasetus." : "asetus.") + n); }
function asetusKuvaus(x, n) { return t((onKuva(x) ? "kasetus." : "asetus.") + n + ".k"); }
function murto(s) { const [a, b] = String(s).split("/").map(Number); return b ? a / b : a; }
function kesto(sekunnit) {
  if (sekunnit == null || !isFinite(sekunnit)) return "–";
  const s = Math.max(0, Math.round(sekunnit));
  if (s < 60) return t("kesto.alle_min");
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  if (h) return t("kesto.h_min", {h, m: String(m).padStart(2, "0")});
  return t("kesto.min", {m});
}
function koko(tavut) {
  if (!tavut) return "–";
  const gt = tavut / 1e9;
  return gt >= 1 ? `${luku(gt, 2)} Gt`.replace("Gt", KIELI === "fi" ? "Gt" : "GB") : `${luku(tavut / 1e6)} ${KIELI === "fi" ? "Mt" : "MB"}`;
}
function kaannaStaattiset() {
  document.documentElement.lang = KIELI;
  $$("[data-t]").forEach(e => { e.textContent = t(e.dataset.t); });
  $$("[data-t-placeholder]").forEach(e => { e.placeholder = t(e.dataset.tPlaceholder); });
  $$("[data-t-title]").forEach(e => { e.title = t(e.dataset.tTitle); });
}

const ikoni = n => `<svg class="ik" aria-hidden="true"><use href="#ik-${n}"/></svg>`;
const prosentti = f => `${luku(100 * (f || 0))} %`;

/* Piirtää alueen vain, kun sen sisältö muuttuu. Näppäimistökohdistus säilyy piirron yli.
   Palauttaa true, jos alue piirrettiin (tapahtumat pitää kytkeä uudelleen). */
function aseta(valitsin, avain, html, jalkeen) {
  const e = $(valitsin), uusi = avain + "\n" + html;
  if (e._html === uusi) return false;
  const a = document.activeElement;
  let kohdistus = null;
  if (a && a !== e && e.contains(a)) {
    if (a.id) kohdistus = "#" + CSS.escape(a.id);
    else if (a.name) kohdistus = `[name="${a.name}"][value="${CSS.escape(a.value)}"]`;
    else for (const [k, v] of Object.entries(a.dataset)) kohdistus = `[data-${k.replace(/[A-Z]/g, c => "-" + c.toLowerCase())}="${CSS.escape(v)}"]`;
  }
  const y = e.scrollTop;
  e.innerHTML = html;
  e._html = uusi;
  e.scrollTop = y;
  jalkeen?.();
  if (kohdistus) $(kohdistus, e)?.focus({preventScroll: true});
  return true;
}
function asetaKuva(img, url) { if (img.dataset.url !== url) { img.dataset.url = url; img.src = url; } }

/* ------------------------------------------------------------ palvelin */
async function api(polku, data = {}) {
  const r = await fetch(`/api/${polku}`, {method: "POST", headers: {"X-Pixeli-Avain": AVAIN, "Content-Type": "application/json"},
                                         body: JSON.stringify(data)});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const avain = `virhe.${j.virhe}`;
    if (KAANNOKSET.fi[avain]) ilmoita(t(avain));
    throw new Error(j.virhe || r.status);
  }
  return j;
}
function media(id, polku, versio = "") {
  return `/media/${encodeURIComponent(id)}/${polku.split("/").map(encodeURIComponent).join("/")}?a=${encodeURIComponent(AVAIN)}${versio ? "&v=" + encodeURIComponent(versio) : ""}`;
}

async function hae() {
  try {
    const r = await fetch("/api/tila", {headers: {"X-Pixeli-Avain": AVAIN}, cache: "no-store"});
    if (r.ok) {
      TILA = await r.json();
      const k = TILA.jono.asetukset.kieli || "auto";
      const uusiKieli = k === "auto" ? TILA.kieli_jarjestelma : k;
      if (uusiKieli !== KIELI || ensimmainenHaku) { KIELI = uusiKieli; kaannaStaattiset(); }
      piirra();
      ensimmainenHaku = false;
    }
  } catch (e) { /* palvelin käynnistyy tai sulkeutuu */ }
  const kiire = TILA && (TILA.ymparisto.asennus.kaynnissa || TILA.jono.kasiteltava ||
    ["ladataan", "asennetaan"].includes((TILA.paivitys || {}).tila) || ((TILA.soitin || {}).suora || {}).tila === "avataan" ||
    TILA.jono.tyot.some(x => ["analysoidaan", "kasitellaan"].includes(x.tila) || ["jonossa", "kaynnissa"].includes(x.koe?.tila) || ["jonossa", "kaynnissa"].includes(x.liike?.tila)));
  setTimeout(hae, kiire ? 600 : 1500);
}

/* ------------------------------------------------------------ ilmoitukset */
let ilmoitusAjastin = null;
function ilmoita(teksti) {
  const e = $("#ilmoitus");
  e.textContent = teksti;
  // ponnahduskerros: näkyy myös avoimen valintaikkunan päällä
  if (e.matches(":popover-open")) e.hidePopover();
  e.showPopover();
  clearTimeout(ilmoitusAjastin);
  ilmoitusAjastin = setTimeout(() => { if (e.matches(":popover-open")) e.hidePopover(); }, 4200);
}
function kilahdus() {
  try {
    const ac = new AudioContext();
    [0, 0.16].forEach((dt, i) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = i ? 1046 : 784; o.type = "sine";
      g.gain.setValueAtTime(0.0001, ac.currentTime + dt);
      g.gain.exponentialRampToValueAtTime(0.18, ac.currentTime + dt + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dt + 0.35);
      o.connect(g).connect(ac.destination); o.start(ac.currentTime + dt); o.stop(ac.currentTime + dt + 0.4);
    });
  } catch (e) { /* ei ääntä */ }
}
function lisaysTulos(r) {
  if (!r) return;
  const n = (r.lisatyt || []).length;
  if (n) {
    ilmoita(n === 1 ? t("ilmoitus.lisatty1") : t("ilmoitus.lisatty", {n}));
    valittu = r.lisatyt[r.lisatyt.length - 1];
  } else if ((r.ohitetut || []).length) {
    ilmoita(t("ilmoitus.ohitettu", {n: r.ohitetut.length}));
  }
  hae_kerran();
}
window.pixeliPudotettu = lisaysTulos;

/* ------------------------------------------------------------ pääpiirto */
function piirra() {
  const ymp = TILA.ymparisto;
  const valmis = ymp.valmis || ymp.kaynnistyy;      // käynnistystarkistus taustalla: pääikkuna heti
  $("#asennus").hidden = valmis;
  $("#paa").hidden = !$("#asennus").hidden;
  if (!$("#asennus").hidden) { piirraAsennus(ymp); return; }
  piirraJono();
  piirraTyo();
  piirraAlapalkki();
  piirraPaivitys();
  piirraSoitin();
  piirraTyokalut();
  ilmoitaValmiit();
}

function ilmoitaValmiit() {
  for (const x of TILA.jono.tyot) {
    if (x.tila === "valmis" && !tunnetutValmiit.has(x.id)) {
      if (!ensimmainenHaku) { ilmoita(t("ilmoitus.valmis", {nimi: x.nimi})); kilahdus(); }
      tunnetutValmiit.add(x.id);
    }
  }
}

/* ------------------------------------------------------------ asennus */
function piirraAsennus(y) {
  const a = y.asennus;
  const vaiheet = [];
  const gpuOk = !!(y.gpu && y.gpu.ajuri_ok);
  vaiheet.push({nimi: t("asennus.gpu"), kuvaus: y.gpu ? `${esc(y.gpu.nimi)}${y.gpu.ajuri ? `, ${KIELI === "fi" ? "ajuri" : "driver"} ${esc(y.gpu.ajuri)}` : ""}` : t("asennus.gpu_kuvaus"),
    tila: !y.tarkistettu ? "kaynnissa" : gpuOk ? "ok" : "virhe", teksti: !y.tarkistettu ? t("asennus.tila_tarkistetaan") : gpuOk ? t("asennus.tila_ok") : ""});
  const vaihe = a.kaynnissa ? a.vaihe : null;
  const ffOk = y.ffmpeg;
  vaiheet.push({nimi: t("asennus.ffmpeg"), kuvaus: t("asennus.ffmpeg_kuvaus"), tila: ffOk ? "ok" : vaihe === "ffmpeg" ? "kaynnissa" : "",
    teksti: ffOk ? t("asennus.tila_ok") : vaihe === "ffmpeg" ? (a.tieto && a.tieto.koko ? t("asennus.ladattu", {a: koko(a.tieto.tehty), b: koko(a.tieto.koko)}) : t("asennus.tila_asennetaan")) : t("asennus.tila_odottaa"),
    edistys: vaihe === "ffmpeg" ? a.edistys : null});
  const toOk = y.torch === "ok";
  const toKay = vaihe === "torch" || vaihe === "torch_asennus";
  const malliKay = vaihe === "mallit";           // kohinanpoistomallin lataus kuuluu tähän vaiheeseen
  vaiheet.push({nimi: t("asennus.torch"), kuvaus: t("asennus.torch_kuvaus"), tila: toOk && !malliKay ? "ok" : toKay || malliKay ? "kaynnissa" : y.torch === "ei_cudaa" ? "virhe" : "",
    teksti: malliKay ? (a.tieto && a.tieto.koko ? t("asennus.ladattu", {a: koko(a.tieto.tehty), b: koko(a.tieto.koko)}) : t("asennus.tila_asennetaan"))
      : toOk ? t("asennus.tila_ok") : y.torch === "tarkistetaan" ? t("asennus.tila_tarkistetaan") : toKay ? (vaihe === "torch" && a.tieto && a.tieto.koko ? t("asennus.ladattu", {a: koko(a.tieto.tehty), b: koko(a.tieto.koko)}) : t("asennus.tila_asennetaan")) : t("asennus.tila_odottaa"),
    edistys: malliKay ? a.edistys : toKay ? (vaihe === "torch" ? a.edistys : -1) : null});
  const itOk = y.itsetesti && y.itsetesti.ok;
  vaiheet.push({nimi: t("asennus.itsetesti"), kuvaus: itOk && y.itsetesti.nopeus && y.itsetesti.nopeus["2"] ? t("asennus.nopeus", {n: luku(y.itsetesti.nopeus["2"], 1)}) : t("asennus.itsetesti_kuvaus"),
    tila: itOk ? "ok" : vaihe === "itsetesti" ? "kaynnissa" : (y.itsetesti && !y.itsetesti.ok) ? "virhe" : "",
    teksti: itOk ? t("asennus.tila_ok") : vaihe === "itsetesti" ? `${luku((a.edistys || 0) * 100)} %` : t("asennus.tila_odottaa"),
    edistys: vaihe === "itsetesti" ? a.edistys : null});

  $("#asennus-vaiheet").innerHTML = vaiheet.map(v => `
    <li class="${v.tila}"><span class="merkintä" aria-hidden="true"></span>
      <span class="nimi">${esc(v.nimi)}</span><span class="tila num">${esc(v.teksti || "")}</span>
      <span class="kuvaus">${v.kuvaus}</span>
      ${v.edistys != null ? `<div class="edistys ${v.edistys < 0 || v.edistys == null ? "epamaarainen" : ""}"><i style="width:${Math.max(0, (v.edistys || 0) * 100)}%"></i></div>` : ""}
    </li>`).join("");

  const viesti = $("#asennus-viesti");
  const nappi = $("#asennus-aloita");
  let viestiHtml = "";
  if (y.tarkistettu && !y.gpu) viestiHtml = `<strong>${t("asennus.ei_gpu_otsikko")}</strong><p>${t("asennus.ei_gpu")}</p>`;
  else if (y.gpu && !y.gpu.ajuri_ok) viestiHtml = `<strong>${t("asennus.ei_gpu_otsikko")}</strong><p>${t("asennus.ajuri_vanha", {v: esc(y.gpu.ajuri)})}</p>`;
  else if (a.virhe) viestiHtml = `<p>${t("asennus.virhe." + a.virhe)}</p>`;
  viesti.hidden = !viestiHtml;
  viesti.className = "viesti virhe";
  viesti.innerHTML = viestiHtml;

  const estetty = !y.tarkistettu || !gpuOk;
  if (y.tarkistettu && !gpuOk) { nappi.textContent = t("asennus.tarkista"); nappi.disabled = false; nappi.dataset.toiminto = "tarkista"; }
  else { nappi.textContent = a.virhe ? t("asennus.uudelleen") : t("asennus.aloita"); nappi.disabled = estetty || a.kaynnissa; nappi.dataset.toiminto = "asenna"; }
}

/* ------------------------------------------------------------ jono (sivupalkki) */
function tilaTeksti(x) {
  if (x.tila === "kasitellaan") {
    const e = x.edistys || {};
    return t("tila.kasitellaan", {p: e.kaikki ? `${luku(100 * e.tehty / e.kaikki)} %` : ""});
  }
  if (x.tila === "ripataan") return t("tila.ripataan", {p: `${luku(100 * ((x.levy || {}).edistys || 0))} %`});
  if (x.tila === "ladataan") return t("tila.ladataan", {p: `${luku(100 * ((x.lataus || {}).edistys || 0))} %`});
  if (x.tila === "jonossa" && !onKuva(x) && (TILA.jono.ajastus || {}).odottaa) return t("tila.ajastettu", {a: TILA.jono.ajastus.alku});
  return t("tila." + x.tila);
}
function kohtaHtml(x) {
  return `<div class="pikku"></div><div><div class="nimi" title="${esc(x.nimi)}">${esc(x.nimi)}</div>
    <div class="tila"><span class="pallo"></span><span></span></div></div>`;
}
function pikkukuvaUrl(x) {
  const tun = x.koe && x.koe.tunniste;
  return onKuva(x) ? (x.analyysi ? media(x.id, "pikku.png", String(x.lisatty)) : "")
    : x.tila === "kasitellaan" && x.pikkukuva ? media(x.id, "pikkukuva.png", String(Math.floor(x.pikkukuva)))
    : tun && x.koe.tila === "valmis" ? media(x.id, `koe_${tun}/v1_k2.png`, tun) : "";
}
function asetaPikkukuva(e, url, paate) {
  if (e.dataset.url === url) return;
  e.dataset.url = url;
  if (!url) { e.style.backgroundImage = ""; e.textContent = paate; return; }
  const k = new Image();           // vaihdetaan vasta ladattuna: kuva ei välähdä
  k.onload = () => { if (e.dataset.url === url) { e.style.backgroundImage = `url("${url}")`; e.textContent = ""; } };
  k.onerror = () => { if (e.dataset.url === url && !e.style.backgroundImage) e.textContent = paate; };
  k.src = url;
}
function piirraJono() {
  const ul = $("#jono-lista"), tyot = TILA.jono.tyot;
  if (!valittu || !tyot.some(x => x.id === valittu)) valittu = tyot.length ? tyot[0].id : null;
  const vanhat = new Map([...ul.children].map(li => [li.dataset.id, li]));
  tyot.forEach((x, i) => {
    let li = vanhat.get(x.id);
    vanhat.delete(x.id);
    if (!li) { li = document.createElement("li"); li.className = "kohta"; li.dataset.id = x.id; li.tabIndex = 0; }
    if (li._nimi !== x.nimi) { li.innerHTML = kohtaHtml(x); li._nimi = x.nimi; }
    li.setAttribute("aria-current", String(x.id === valittu));
    const tila = $(".tila", li), teksti = tilaTeksti(x);
    if (tila.className !== "tila " + x.tila) tila.className = "tila " + x.tila;
    if (tila.lastChild.textContent !== teksti) { tila.lastChild.textContent = teksti; tila.lastChild.title = teksti; }
    asetaPikkukuva($(".pikku", li), pikkukuvaUrl(x), (x.nimi.split(".").pop() || "").toUpperCase().slice(0, 5));
    const e = x.edistys || {};
    const osuus = x.tila === "kasitellaan" && e.kaikki ? e.tehty / e.kaikki
      : x.tila === "ripataan" ? (x.levy || {}).edistys || 0
      : x.tila === "ladataan" ? (x.lataus || {}).edistys || 0 : null;
    let palkki = $(".edistys", li);
    if (osuus == null) palkki?.remove();
    else {
      if (!palkki) { palkki = document.createElement("div"); palkki.className = "edistys"; palkki.innerHTML = "<i></i>"; li.append(palkki); }
      palkki.firstChild.style.width = `${100 * osuus}%`;
    }
    if (ul.children[i] !== li) ul.insertBefore(li, ul.children[i] || null);
  });
  vanhat.forEach(li => li.remove());
  $("#tyhjenna").hidden = !tyot.some(x => x.tila === "valmis");
  $("#pudota-vihje").textContent = TILA.ikkuna === "pywebview" ? t("jono.pudota_vihje") : t("jono.pudota_vihje_selain");
}

/* ------------------------------------------------------------ valittu video */
function nakyma(id) {
  if (!nakymat[id]) {
    const x = TILA && TILA.jono.tyot.find(y => y.id === id);
    nakymat[id] = {kohta: onKuva(x) ? 1 : 2, tila: "jakaja", zoom: "sovita", x: 50, oikea: true, saato: null, saatoUrl: {}};
  }
  return nakymat[id];
}
/* Oletussäädöt: asetuksen perusarvot, joiden päälle tälle tiedostolle mitatut (lähteen laatuun sovitetut). */
function oletusSaato(n, x) {
  const e = ((onKuva(x) ? TILA.esiasetukset_kuva : TILA.esiasetukset) || {})[String(n)] || {};
  const o = (x && x.koe && x.koe.oletukset && x.koe.oletukset[String(n)]) || {};
  const s = {ai: o.ai ?? e.ai, rae: o.rae ?? (e.rae || 0), halo: o.halo ?? (e.halo || 0), kohina: o.kohina ?? (e.kohina || 0)};
  if (onKuva(x)) s.kasvot = 0;
  return s;
}
function kohtienMaara(x) { return onKuva(x) ? ((x.koe && x.koe.alueet) || [1]).length : 3; }
function nykyinenAsetus(x) { return Number((x.valinta || {}).asetus || (x.analyysi || {}).suositus || 2); }
const TEHO_OSUUS = {taysi: 1, tasapaino: 0.65, hiljainen: 0.4};   // sama kuin moottori.TEHOTASOT
function arvioAika(x, n) {
  const an = x.analyysi; if (!an) return null;
  if (onKuva(x)) return (x.koe && x.koe.aika && x.koe.aika[String(n)]) ?? null;
  const kuvia = an.kesto * murto(an.R);
  const nop = x.koe && x.koe.nopeus && x.koe.nopeus[String(n)];
  const osuus = TEHO_OSUUS[(TILA.jono && TILA.jono.asetukset && TILA.jono.asetukset.teho) || "taysi"] || 1;
  // toteutuneista käsittelyistä opittu korjaus (sama kuin tyojono.arvioitu_aika) + yhdistäminen lopussa
  const k = TILA.aika_korjaus || {}, suhde = Number((k.suhde || {})[String(n)]) || 1;
  const loppu = (Number(k.loppu_s_min) || 1) * an.kesto / 60;
  if (nop) return kuvia / (nop * 1.15 * suhde) / osuus + loppu;   // erissä hieman nopeampi kuin yksittäin
  if (n === nykyinenAsetus(x) && x.arvio_nopeus) return kuvia / (x.arvio_nopeus * suhde) / osuus + loppu;
  return null;
}

const lukittu = x => ["kasitellaan", "jonossa", "valmis", "hd"].includes(x.tila) && !(onKuva(x) && x.tila === "valmis");

function piirraTyo() {
  const x = TILA.jono.tyot.find(y => y.id === valittu);
  $("#tyhja-nakyma").hidden = !!x;
  $("#tyotila").hidden = !x;
  if (!x) { if (aseta("#tyhja-nakyma", KIELI, tyhjaHtml())) kytkeTyhja(); return; }
  const n = nykyinenAsetus(x), nk = nakyma(x.id);
  // käyttäjän säätämättömät arvot seuraavat oletuksia (ne tarkentuvat, kun lähde on mitattu)
  if (nk.saato === null || (!nk.muokattu && !(x.valinta || {}).saato)) nk.saato = Object.assign(oletusSaato(n, x), (x.valinta || {}).saato || {});
  const paneeli = !!x.analyysi && !["hd", "ripataan", "ladataan"].includes(x.tila);
  const valmis = !!(x.koe && x.koe.tila === "valmis" && x.analyysi);
  $("#tyotila").classList.toggle("ilman-paneelia", !paneeli);
  $("#paneeli").hidden = !paneeli;
  if (aseta("#tyo-otsikko", x.id, otsikkoHtml(x))) kytkeOtsikko(x.id);
  if (aseta("#tyo-tila", x.id, tilaHtml(x))) kytkeTila(x.id);
  if (aseta("#vertailu", x.id, vertailuHtml(x))) kytkeVertailu(x.id);
  if (aseta("#tyo-ohjaimet", x.id, valmis ? ohjaimetHtml(x) + aikajanaHtml(x) : "")) { kytkeOhjaimet(x.id); sovitaAikajana(); }
  piirraPaneeli(x, n, paneeli);
  $("#vertailu").classList.toggle("zoom", valmis && nk.zoom === "todellinen");
  if (x.koe && !x.koe.siirretaan) { if (!nk.lasketaan) $("#vertailu").classList.remove("laskee"); }
  else if (x.koe) $("#vertailu").classList.add("laskee");
  if (valmis) paivitaOhjaimet(x.id);
  paivitaDynaamiset(x);
  if (x.analyysi && x.tila !== "hd" && TILA.ymparisto.valmis && x.koe && (x.koe.tila === "ei" || !x.koe.tila)) {
    x.koe.tila = "jonossa";
    api("esikatsele", {id: x.id}).catch(() => {});
  }
}

/* Säätöpaneeli: välilehti ja sen vierityskohta muistetaan tiedostokohtaisesti. */
function piirraPaneeli(x, n, nakyy) {
  if (!nakyy) { aseta("#paneeli", "", ""); return; }
  const nk = nakyma(x.id), runko = $(".paneeli-runko");
  if (runko && $("#paneeli").dataset.id) muistaVieritys($("#paneeli").dataset.id);
  if ((x.tila === "valmis") !== nk.oliValmis) { nk.oliValmis = x.tila === "valmis"; nk.valilehti = x.tila === "valmis" ? "tulos" : "kuva"; }
  $("#paneeli").dataset.id = x.id;
  aseta("#paneeli", x.id, paneeliHtml(x, n, !lukittu(x)), () => { kytkePaneeli(x.id); naytaValilehti(x.id, nk.valilehti); });
  asetaSaadot(nk.saato);
}
function muistaVieritys(id) {
  const nk = nakyma(id), r = $(".paneeli-runko");
  if (r) (nk.vieritys = nk.vieritys || {})[r.dataset.nyt || "kuva"] = r.scrollTop;
}
function naytaValilehti(id, nimi) {
  const nk = nakyma(id), runko = $(".paneeli-runko");
  if (!$(`[data-valilehti="${nimi}"]`)) nimi = "kuva";
  nk.valilehti = nimi;
  runko.dataset.nyt = nimi;
  $$("[data-valilehti]").forEach(b => { const v = b.dataset.valilehti === nimi; b.setAttribute("aria-selected", String(v)); b.tabIndex = v ? 0 : -1; });
  $$(".paneeli-runko > [data-sivu]").forEach(e => { e.hidden = e.dataset.sivu !== nimi; });
  runko.scrollTop = (nk.vieritys || {})[nimi] || 0;
}
function asetaSaadot(saato) {
  $$("#paneeli [data-saato]").forEach(el => {
    const v = saato[el.dataset.saato] ?? (el.dataset.saato === "ai" ? 1 : 0);
    if (Math.abs(Number(el.value) - v) > 0.0001) el.value = v;
    el.style.setProperty("--p", `${100 * v / Number(el.max)}%`);
    $(`#o-${el.dataset.saato}`).textContent = prosentti(v);
  });
}

function tyhjaHtml() {
  return `<div class="tyhja-alue">
    <h1>${t("tyhja.otsikko")}</h1><p>${t("tyhja.teksti")}</p>
    <div class="tyhja-napit"><button class="painike ensisijainen iso" data-tyhja="lisaa">${t("tyhja.valitse")}</button>
      <button class="painike toissijainen iso" data-tyhja="lisaa-levy">${t("tyhja.levy")}</button>
      <button class="painike toissijainen iso" data-tyhja="lisaa-linkki">${t("tyhja.linkki")}</button></div>
    <p class="tuetut">${t("tyhja.tuetut")}</p></div>`;
}
function kytkeTyhja() { $$("[data-tyhja]").forEach(b => b.addEventListener("click", () => $("#" + b.dataset.tyhja).click())); }

function skaalaTeksti(v, w, h) {
  return v === "naytto" ? t("koko.naytto", {w, h}) : v === "1" ? t("koko.yksi", {w, h}) : t("koko.kerroin", {k: v, w, h});
}
const B_KOODIT = {ger: "de", fre: "fr", dut: "nl", chi: "zh", cze: "cs", gre: "el", per: "fa", rum: "ro", slo: "sk",
  ice: "is", wel: "cy", arm: "hy", baq: "eu", mac: "mk", may: "ms", alb: "sq", bur: "my", geo: "ka", tib: "bo"};
function kielenNimi(koodi) {
  if (!koodi || koodi === "und") return t("raita.tuntematon");
  try { return new Intl.DisplayNames([KIELI], {type: "language"}).of(B_KOODIT[koodi] || koodi) || koodi; }
  catch (e) { return koodi; }
}
function raitaTeksti(r) {
  const osat = [kielenNimi(r.kieli)];
  if (r.koodekki) osat.push(String(r.koodekki).toUpperCase().replace("DVD_SUBTITLE", "DVD").replace("HDMV_PGS_SUBTITLE", "PGS").replace("SUBRIP", "SRT"));
  if (r.kanavat) osat.push(r.kanavat === 6 ? "5.1" : r.kanavat === 2 ? "stereo" : r.kanavat === 1 ? "mono" : `${r.kanavat} ch`);
  return osat.join(", ") + (r.nimi ? ` (${r.nimi})` : "");
}
function raidatHtml(x, muokattava) {
  const an = x.analyysi, v = x.valinta || {};
  const aanet = an.aaniraidat || [], tekstit = an.tekstiraidat || [], ulk = x.ulkoiset_tekstit || [];
  const ei = muokattava ? "" : "disabled";
  const valittu = (lista, i) => lista == null || lista.includes(i);
  const rivi = (laji, r) => `<label class="valinta"><input type="checkbox" data-raita="${laji}" value="${r.i}" ${valittu(v[laji], r.i) ? "checked" : ""} ${ei}><span>${esc(raitaTeksti(r))}</span></label>`;
  return {
    aanet: aanet.length > 1 ? `<div class="raitalista">${aanet.map(r => rivi("aanet", r)).join("")}</div>`
      : `<p class="selite">${aanet.length ? esc(raitaTeksti(aanet[0])) : t("raita.ei_aanta")}</p>`,
    tekstit: tekstit.length || ulk.length ? `<div class="raitalista">${tekstit.map(r => rivi("tekstit", r)).join("")}${ulk.map(n =>
      `<label class="valinta"><input type="checkbox" data-raita="ulkoiset" ${v.ulkoiset === false ? "" : "checked"} ${ei}><span>${esc(n)} (${t("raita.ulkoinen")})</span></label>`).join("")}</div>`
      : `<p class="selite">${t("raita.ei_teksteja")}</p>`,
  };
}
const ruutuHtml = (id, paalla, teksti, selite, ei) => `<label class="valinta"><input type="checkbox" id="${id}" ${paalla ? "checked" : ""} ${ei}><span>${teksti}<small class="selite">${selite}</small></span></label>`;
const vaihtoehtoHtml = (arvo, nyt, teksti) => `<option value="${arvo}" ${arvo === nyt ? "selected" : ""}>${teksti}</option>`;
function nettitekstitHtml(lista, poisto) {
  return (lista || []).map(n => `<span class="lappu-th" title="${esc(n.nimi)}">${esc(n.otsikko)}${poisto ? ` <button type="button" class="linkki th-poista" data-fid="${esc(n.file_id)}" aria-label="${esc(t("th.poista"))}" title="${esc(t("th.poista"))}">×</button>` : ""}</span>`).join("");
}
function aaniSivuHtml(x, muokattava) {
  const an = x.analyysi, v = x.valinta || {}, ei = muokattava ? "" : "disabled", raidat = raidatHtml(x, muokattava);
  const aania = (an.aaniraidat || []).length, ap = v.aanipuhdistus || "";
  const dvd = (an.tekstiraidat || []).filter(r => r.koodekki === "dvd_subtitle" && (v.tekstit == null || v.tekstit.includes(r.i)));
  const omat = TILA.omat_kielet || [], ocr = v.ocr === false ? "ei" : v.ocr === "kaikki" ? "kaikki" : "";
  let omiin = dvd.filter(r => !r.kieli || r.kieli === "und" || omat.includes(r.kieli));
  if (!omiin.length) omiin = dvd.slice(0, 1);
  const tunnistetaan = ocr === "ei" ? [] : ocr === "kaikki" ? dvd : omiin;
  return `<div class="osio"><h3>${t("raita.aanet")}</h3>${raidat.aanet}</div>
    ${aania ? `<div class="osio"><div class="kentta"><label for="aanipuhdistus">${t("aani.otsikko")}</label>
        <select id="aanipuhdistus" ${ei}>${vaihtoehtoHtml("", ap, t("aani.pois"))}${vaihtoehtoHtml("kevyt", ap, t("aani.kevyt"))}${vaihtoehtoHtml("voimakas", ap, t("aani.voimakas"))}</select>
        <span class="selite">${t("aani.selite")}</span></div>
      <div class="ruudut">${ruutuHtml("puhe", v.puhe !== false, t("lisaraidat.puhe"), t("lisaraidat.puhe_lyhyt"), ei)}</div></div>` : ""}
    <div class="osio"><h3>${t("raita.tekstit")}</h3>${raidat.tekstit}
      ${dvd.length ? `<div class="kentta" style="margin-top:14px"><label for="ocr">${t("lisaraidat.ocr")}</label>
        <select id="ocr" ${ei}>${vaihtoehtoHtml("", ocr, t("ocr.omat"))}${vaihtoehtoHtml("kaikki", ocr, t("ocr.kaikki"))}${vaihtoehtoHtml("ei", ocr, t("ocr.ei"))}</select>
        <span class="selite">${tunnistetaan.length ? t("ocr.selite", {k: esc([...new Set(tunnistetaan.map(r => kielenNimi(r.kieli)))].join(", "))}) : t("ocr.selite_ei")}</span></div>` : ""}</div>
    <div class="osio"><h3>${t("th.rivi")}</h3><div class="lisatekstit">${nettitekstitHtml(v.nettitekstit, muokattava)}
      <button type="button" class="painike pieni toissijainen" data-tekstihaku ${ei}>${t("th.avaa")}</button></div></div>`;
}
function jalkityotHtml(x) {
  const j = x.jalki || {}, kork = (TILA.jono.asetukset || {}).puhelin_korkeus || 720;
  return ["vertailu", "puhelin"].map(laji => {
    const jt = j[laji] || {}, nimi = laji === "vertailu" ? t("jalki.vertailu") : t("jalki.puhelin", {k: kork});
    let tila = "", napit = "";
    if (jt.tila === "valmis") {
      tila = t("jalki.valmis");
      napit = `${laji === "vertailu" ? `<button type="button" class="painike pieni toissijainen" data-jalki-avaa="${laji}">${t("jalki.toista")}</button>` : ""}
        <button type="button" class="painike pieni toissijainen" data-jalki-kansio="${laji}">${t("toiminto.nayta")}</button>`;
    } else if (jt.tila !== "jonossa" && jt.tila !== "tehdaan") {
      if (jt.tila === "virhe") tila = `<b class="virhe">${t("jalki.virhe")}</b>`;
      napit = `<button type="button" class="painike pieni toissijainen" data-jalki-tee="${laji}">${t("jalki.tee")}</button>`;
    }
    return `<div class="jalki-osa"><div class="nimio">${esc(nimi)}<span id="jalki-${laji}">${tila}</span></div>${napit}
      <span class="selite">${t(laji === "vertailu" ? "jalki.vertailu_selite" : "jalki.puhelin_selite")}</span></div>`;
  }).join("");
}
function tulosSivuHtml(x) {
  const r = x.tulos || {}, lisat = [];
  if (onKuva(x) && r.koko) lisat.push(t("valmis.koko", {w: r.koko[0], h: r.koko[1]}));
  if (r.aika_s) lisat.push(t("valmis.aika", {aika: kesto(r.aika_s)}));
  if ((r.ulkoiset_tekstitykset || []).length) lisat.push(t("valmis.tekstit", {t: r.ulkoiset_tekstitykset.join(", ")}));
  if (r.huomio) lisat.push(t("valmis.huomio." + r.huomio));
  if (r.puhe) lisat.push(t("valmis.puhe"));
  if (r.puhdistus) lisat.push(t("valmis.puhdistus"));
  if (r.tekstiksi) lisat.push(t("valmis.tekstiksi", {n: r.tekstiksi}));
  if (r.ocr_virhe) lisat.push(t("valmis.ocr_virhe"));
  return `<div class="osio"><h3 class="tulos-otsikko">${ikoni("valmis")}${t("valmis.otsikko")}</h3>
      <p class="tulos-tiedosto" title="${esc(r.ulos)}">${esc(String(r.ulos || "").split(/[\\/]/).pop())}</p>
      <div class="tulos-napit"><button class="painike pieni toissijainen" id="nayta-kansio">${t("toiminto.nayta")}</button>
        ${onKuva(x) ? "" : `<button class="painike pieni toissijainen" id="vertaa-toistossa" title="${esc(t("soitin.vertaa_vihje"))}">${t("soitin.vertaa")}</button>`}</div></div>
    ${lisat.length ? `<div class="osio"><ul class="tulos-lista">${lisat.map(l => `<li>${esc(l)}</li>`).join("")}</ul></div>` : ""}
    ${onKuva(x) ? "" : `<div class="osio">${jalkityotHtml(x)}</div>
    <div class="osio"><h3>${t("th.rivi")}</h3><div class="lisatekstit">${nettitekstitHtml(r.nettitekstit, false)}
      <button type="button" class="painike pieni toissijainen" data-tekstihaku>${t("th.avaa")}</button></div></div>`}`;
}
function laatuTeksti(k) {
  return [t("laatu.kohina." + k.kohina), t("laatu.lohkot." + k.lohkot), t("laatu.teravyys." + k.teravyys)].join(", ");
}
function faktatHtml(x) {
  const an = x.analyysi, geo = x.geo;
  let rivit;
  if (onKuva(x)) {
    let lahde = `${an.leveys}×${an.korkeus} ${esc(String(an.muoto || "").toUpperCase())}`;
    if (an.laatu) lahde += `, ${t("fakta.laatu", {q: an.laatu})}`;
    if (an.alfa) lahde += `, ${t("fakta.lapinakyva")}`;
    rivit = [[t("fakta.lahde"), lahde], [t("fakta.tyyppi"), t("ktyyppi." + an.tyyppi)]];
  } else {
    const fps = fpsTeksti(an.fps), R = fpsTeksti(an.R);
    const nopeus = ["desimointi", "lomitettu", "ivtc"].includes(an.lomitus) ? t("fakta." + an.lomitus, {a: fps, b: R}) : t("fakta.kuvaa_s", {n: fps});
    rivit = [[t("fakta.lahde"), `${an.leveys}×${an.korkeus} ${t("tyyppi." + an.tyyppi)} (${esc(an.koodekki)})`],
      [t("fakta.kesto"), kesto(an.kesto)], [t("fakta.kuvanopeus"), nopeus]];
  }
  if (geo && x.tila !== "hd") rivit.push([t("fakta.tulos"), `${geo.ow}×${geo.oh}`]);
  return `<dl class="faktat num">${rivit.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join("")}</dl>`;
}

function otsikkoHtml(x) {
  return `<h1 title="${esc(x.polku || x.nimi)}">${esc(x.nimi)}</h1>
    <div class="tyo-toiminnot">${katsoHtml(x)}<button class="painike haamu vain-ikoni" id="poista" title="${esc(t("toiminto.poista"))}" aria-label="${esc(t("toiminto.poista"))}">${ikoni("roskat")}</button></div>
    ${x.analyysi ? faktatHtml(x) : x.polku ? `<div class="polku">${esc(x.polku)}</div>` : ""}`;
}
function tilaHtml(x) {
  if (x.tila === "kasitellaan" || (x.tila === "keskeytetty" && x.edistys)) {
    return `<div class="kaynnissa num" id="kaynnissa"><span class="prosentti" id="k-pros">–</span><span id="k-jaljella"></span><span id="k-nopeus"></span>
      ${onKuva(x) ? "" : `<button class="painike pieni toissijainen" id="katso-kesken" title="${esc(t("soitin.kesken_vihje"))}">${t("soitin.kesken")}</button>`}
      <div class="edistys"><i id="k-palkki"></i></div></div>`;
  }
  if (x.tila === "virhe" && x.virhe) return `<div class="virhenauha"><h3>${t("virhe.otsikko")}</h3><p>${t("virhe." + x.virhe.avain)}</p></div>`;
  return "";
}
const viestiHtml = sisalto => `<div class="viesti-keskella">${sisalto}</div>`;
const tyhjaPalkki = '<div class="edistys epamaarainen"><i></i></div>';

function vertailuHtml(x) {
  const k = x.koe || {};
  if (x.tila === "ripataan" || x.tila === "ladataan") {
    const levy = x.tila === "ripataan", d = (levy ? x.levy : x.lataus) || {};
    const selite = levy ? (d.tapa === "oma" ? "levy.kopioidaan_oma" : "levy.kopioidaan") + (d.kasittele ? "_selite_auto" : "_selite")
      : d.kasittele ? "linkki.ladataan_auto" : "linkki.ladataan_jono";
    return viestiHtml(`${ikoni(levy ? "levy" : "linkki")}<h2>${t(levy ? "levy.kopioidaan" : "linkki.ladataan", {n: esc(d.nimi || x.nimi)})}</h2>
      <span class="prosentti num" id="siirto-pros"></span><div class="edistys"><i id="siirto-palkki"></i></div><p>${t(selite)}</p>
      ${d.kansio_vaihtui ? `<p class="ohjeruutu">${t("levy.kansio_vaihtui", {k: esc(d.kansio_vaihtui), u: esc(d.kansio || "")})}</p>`
        : d.kansio ? `<p class="polku">${t("levy.kansio", {k: esc(d.kansio)})}</p>` : ""}`);
  }
  if (!x.analyysi) return x.tila === "virhe" ? "" : viestiHtml(`<p>${t(onKuva(x) ? "vertailu.analysoidaan_kuva" : "vertailu.analysoidaan")}</p>${tyhjaPalkki}`);
  if (x.tila === "hd") return viestiHtml(`<h2>${t("tila.hd")}</h2><p>${t("huomio.hd")}</p>`);
  if (k.tila === "valmis") {
    return `<div class="nayttamo" id="nayttamo"><img id="kuva-o" alt=""><div class="vasen"><img id="kuva-v" alt=""></div>
      <div class="jako"></div><span class="lappu v" id="lappu-v">${t("vertailu.alkuperainen")}</span><span class="lappu o" id="lappu-o"></span></div>`;
  }
  if (!TILA.ymparisto.valmis) return viestiHtml(`<p>${t(TILA.ymparisto.kaynnistyy ? "vertailu.kaynnistyy" : "vertailu.odottaa_asennusta")}</p>${TILA.ymparisto.kaynnistyy ? tyhjaPalkki : ""}`);
  if (k.tila === "virhe") {
    const syy = k.virhe && KAANNOKSET.fi["esivirhe." + k.virhe] ? "esivirhe." + k.virhe : "";
    return viestiHtml(`<h2>${t("vertailu.virhe")}</h2>${syy ? `<p>${t(syy)}</p>` : ""}<button class="painike toissijainen" id="koe-uudelleen">${t("vertailu.uudelleen")}</button>`);
  }
  return viestiHtml(`<p>${t("vertailu.luodaan")}</p><div class="edistys"><i id="koe-palkki"></i></div>`);
}

function ohjaimetHtml(x) {
  const nappi = (ryhma, arvo, teksti) => `<button type="button" data-${ryhma}="${arvo}">${teksti}</button>`;
  return `<div class="ohjaimet">
    <span class="ryhma" role="group">${nappi("tila", "jakaja", t("vertailu.jakaja"))}${nappi("tila", "vuoro", t("vertailu.vuorottele"))}</span>
    <span class="ryhma" role="group">${nappi("zoom", "sovita", t("vertailu.sovita"))}${nappi("zoom", "todellinen", t("vertailu.todellinen"))}</span>
    <span class="vihje" id="vertailu-vihje"></span>
    ${onKuva(x) ? "" : `<button type="button" class="painike toissijainen pieni" id="liike-nappi">${t("vertailu.liike")}</button>`}
  </div>`;
}

function aikaTeksti(s) {
  s = Math.max(0, Math.round(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
/* Aikajana on filminauha videon omista kuvista. Numeroidut merkit ovat esikatselukohdat. */
function aikajanaHtml(x) {
  if (onKuva(x) || !x.koe.kohdat || !(x.analyysi.kesto > 0)) return "";
  const K = x.analyysi.kesto, paikka = k => `${Math.min(100, 100 * k.t / K)}%`;
  return `<div class="aikajana">
    <div class="aj-merkit">${x.koe.kohdat.map((k, i) => `<button type="button" class="aj-merkki" data-kohta="${i + 1}" style="left:${paikka(k)}"
      title="${esc(t("aikajana.merkki_" + k.laji, {k: i + 1, aika: aikaTeksti(k.t)}))}">${i + 1}</button>`).join("")}</div>
    <div class="aj-palkki" id="aj-palkki"><div class="aj-filmi" id="aj-filmi"></div>
      ${x.koe.kohdat.map((k, i) => `<i class="aj-viiva" data-viiva="${i + 1}" style="left:${paikka(k)}"></i>`).join("")}<i class="aj-osoitin" id="aj-osoitin"></i></div>
    <p class="selite num" id="aj-selite"></p></div>`;
}
/* Filminauhan ruudut ja merkkien paikat ikkunan leveyden mukaan. */
function sovitaAikajana() {
  const x = TILA && TILA.jono.tyot.find(y => y.id === valittu), palkki = $("#aj-palkki");
  if (!x || !palkki || !palkki.clientWidth) return;
  const W = palkki.clientWidth, h = palkki.clientHeight, f = x.koe.filmi, K = x.analyysi.kesto;
  if (f && f.ajat && f.ajat.length) {
    const kw = h * f.w / f.h, n = Math.max(1, Math.ceil(W / kw)), rw = W / n;
    const url = media(x.id, `koe_${x.koe.tunniste}/filmi.png`, x.koe.tunniste);
    $("#aj-filmi").innerHTML = Array.from({length: n}, (_, i) => {
      const t0 = K * (i + .5) / n;
      const j = f.ajat.reduce((p, a, q) => Math.abs(a - t0) < Math.abs(f.ajat[p] - t0) ? q : p, 0);
      return `<span style="background-image:url('${url}');background-size:${kw * f.ajat.length}px ${h}px;background-position:${-(j * kw + (kw - rw) / 2)}px 0"></span>`;
    }).join("");
  }
  // lähekkäiset numerot vierekkäin: viiva osoittaa tarkan kohdan
  const m_ = $$(".aj-merkki").map(b => ({b, x: parseFloat(b.style.left) / 100 * W})).sort((a, b) => a.x - b.x);
  m_.forEach((a, i) => { a.uusi = Math.max(a.x, i ? m_[i - 1].uusi + 24 : 11); });
  for (let i = m_.length - 1; i >= 0; i--) m_[i].uusi = Math.min(m_[i].uusi, i === m_.length - 1 ? W - 11 : m_[i + 1].uusi - 24);
  m_.forEach(a => { a.b.style.transform = `translateX(${a.uusi - a.x}px)`; });
}

function rajattuEsikatselu(x) {
  const al = (x.koe && x.koe.alueet) || [];
  return onKuva(x) && x.koe && x.koe.tila === "valmis" && x.geo && al.some(a => a[2] < x.geo.rajaus[2] || a[3] < x.geo.rajaus[3]);
}
function navigaattoriHtml(x) {
  if (!rajattuEsikatselu(x)) return "";
  const W = x.geo.rajaus[2], H = x.geo.rajaus[3], nk = nakyma(x.id);
  const pros = (a, b) => `${(100 * a / b).toFixed(3)}%`;
  const alueet = x.koe.alueet.map((a, i) => {
    // siirto kesken: merkki näytetään jo uudessa paikassa
    if (x.koe.siirretaan === i + 1 && nk.siirto && nk.siirto.k === i + 1) a = [nk.siirto.x, nk.siirto.y, a[2], a[3]];
    return `<button type="button" class="navi-alue" data-navi="${i + 1}"
      style="left:${pros(a[0], W)};top:${pros(a[1], H)};width:${pros(a[2], W)};height:${pros(a[3], H)}" title="${esc(t("navi.kohta", {k: i + 1}))}"><span>${i + 1}</span></button>`;
  }).join("");
  return `<div class="osio navi"><h3>${t("navi.otsikko")}</h3>
    <div class="navi-kuva" id="navi" style="aspect-ratio:${W}/${H};width:min(100%, calc(170px * ${W} / ${H}))"><img src="${media(x.id, `koe_${x.koe.tunniste}/yleis.png`, x.koe.tunniste)}" alt="">${alueet}</div>
    <p class="selite" id="navi-ohje"></p></div>`;
}

function kuvaSivuHtml(x, n, muokattava) {
  const suositus = x.analyysi.suositus, ei = muokattava ? "" : "disabled", v = x.valinta || {};
  const esivalinnat = (onKuva(x) ? [1, 2, 3, 4, 5] : [1, 2, 3, 4, 5, 6]).map(i => {
    const aika = arvioAika(x, i);
    return `<label class="esivalinta ${i === n ? "valittu" : ""}" title="${esc(asetusKuvaus(x, i))}">
      <input type="radio" name="asetus" value="${i}" ${i === n ? "checked" : ""} ${ei}>
      <span class="n">${asetusNimi(x, i)}${i === suositus ? `<span class="merkki-suositus">${t("asetus.suositus")}</span>` : ""}</span>
      <span class="aika num">${aika ? arvioTeksti(x, aika) : ""}</span>
      ${i === n ? `<span class="k">${asetusKuvaus(x, i)}</span>` : ""}</label>`;
  }).join("");
  const liuku = (avain, max, kaytossa = true) => `<div class="saato"><label for="s-${avain}"><span>${t("saato." + (avain === "rae" && onKuva(x) ? "rae_kuva" : avain))}</span><output id="o-${avain}" class="num"></output></label>
    <input type="range" id="s-${avain}" data-saato="${avain}" min="0" max="${max}" step="0.05" ${kaytossa && muokattava ? "" : "disabled"}></div>`;
  const kuvaus = x.koe && x.koe.kuvaus;
  const vanha = onKuva(x) ? `<div class="osio"><h3>${t("vanha.otsikko")}</h3><div class="ruudut">
      ${ruutuHtml("naarmut", !!v.naarmut, t("vanha.naarmut"), "", ei)}${ruutuHtml("vari", !!v.vari, t("vanha.vari"), "", ei)}</div>
      ${x.analyysi.harmaa && x.analyysi.tyyppi === "piirros" ? `<p class="selite vihje-vari">${t("vanha.piirros_vihje")}</p>`
        : x.analyysi.harmaa && !v.vari ? `<p class="selite vihje-vari">${t("vanha.harmaa_vihje")}</p>` : ""}
      <p class="selite">${t("vanha.lataus")}</p></div>` : "";
  const huomiot = (x.analyysi.huomiot || []).map(h => `<p class="huomio">${ikoni("varoitus")}<span>${t("huomio." + h)}</span></p>`).join("");
  return `${huomiot ? `<div class="osio">${huomiot}</div>` : ""}${navigaattoriHtml(x)}<div class="osio"><h3>${t("asetus.otsikko")}</h3><div class="esivalinnat" id="esivalinnat">${esivalinnat}</div></div>${vanha}
    <div class="osio"><div class="osio-otsikko"><h3>${t("saato.otsikko")}</h3><button type="button" class="linkki" id="palauta" ${ei}>${t("saato.palauta")}</button></div>
      ${kuvaus ? `<p class="selite">${t("fakta.laatu_lahde")}: ${laatuTeksti(kuvaus)}${x.koe.vaihtelee ? `, ${t("laatu.vaihtelee")}` : ""}. ${x.koe.oletukset ? t("saato.sovitettu") : ""}</p>` : ""}
      ${liuku("kohina", 1.5, n !== 1)}${liuku("ai", 1, n !== 1)}${liuku("halo", 1.5)}${liuku("rae", 1.5)}
      ${onKuva(x) ? liuku("kasvot", 1) + `<p class="selite saato-selite">${t("saato.kasvot_selite")}</p>` : ""}
      <p class="selite mallilataus" id="mallilataus" hidden></p></div>`;
}
function tallennusSivuHtml(x, muokattava) {
  const v = x.valinta || {}, ei = muokattava ? "" : "disabled", an = x.analyysi;
  if (onKuva(x)) {
    const va = (x.geo && x.geo.vaihtoehdot) || {}, sk = (x.geo && x.geo.skaala) || "2", kierto = v.kierto || 0, muoto = v.muoto || "";
    const autoMuoto = ["jpeg", "heic"].includes(an.muoto) ? "JPEG" : "PNG";
    const kaanna = (aste, avain, merkki) => `<button type="button" class="painike toissijainen" data-kierto="${aste}" ${ei} title="${esc(t(avain))}" aria-label="${esc(t(avain))}">${merkki}</button>`;
    return `<div class="osio">
      <div class="kentta"><label for="skaala">${t("koko.otsikko")}</label><select id="skaala" ${ei}>${["1", "2", "4", "naytto"].filter(k => va[k]).map(k =>
        `<option value="${k}" ${k === sk ? "selected" : ""} ${va[k].ok ? "" : "disabled"}>${esc(skaalaTeksti(k, va[k].ow, va[k].oh))}${va[k].ok ? "" : ` (${t("koko.liian_suuri")})`}</option>`).join("")}</select>
        <span class="selite">${t("koko.selite")}</span></div>
      <div class="kentta"><span class="nimio">${t("kierto.otsikko")}</span><span class="kierto-rivi">${kaanna(-90, "kierto.vasen", "↺")}${kaanna(90, "kierto.oikea", "↻")}
        <span class="selite">${kierto ? `${kierto}°` : t("kierto.ei")}</span></span></div>
      <div class="kentta"><label for="muoto">${t("muoto.otsikko")}</label><select id="muoto" ${ei}>${vaihtoehtoHtml("", muoto, t("muoto.auto", {m: autoMuoto}))}${vaihtoehtoHtml("jpg", muoto, "JPEG")}${vaihtoehtoHtml("png", muoto, t("muoto.png"))}</select></div></div>`;
  }
  const dar = v.dar || "", laatu = v.laatu || "", geo = x.geo, kork = (TILA.jono.asetukset || {}).puhelin_korkeus || 720;
  const rajattu = an.rajaus && (an.rajaus[2] !== an.leveys || an.rajaus[3] !== an.korkeus);
  return `<div class="osio"><div class="kentta"><label for="dar">${t("kuvasuhde.otsikko")}</label>
      <select id="dar" ${ei}>${vaihtoehtoHtml("", dar, t("kuvasuhde.auto", {v: (an.dar_levy || "").replace("/", ":")}))}${vaihtoehtoHtml("4:3", dar, t("kuvasuhde.43"))}${vaihtoehtoHtml("16:9", dar, t("kuvasuhde.169"))}</select>
      ${geo ? `<span class="selite">${t(rajattu ? "kuvasuhde.tulos_rajattu" : "kuvasuhde.tulos", {s: luku(geo.suhde, 2), w: geo.ow, h: geo.oh})}</span>` : ""}</div>
    <div class="kentta"><label for="laatu">${t("vlaatu.otsikko")}</label>
      <select id="laatu" ${ei}>${vaihtoehtoHtml("", laatu, t("vlaatu.paras"))}${vaihtoehtoHtml("pieni", laatu, t("vlaatu.pieni"))}</select>
      <span class="selite">${t("vlaatu.selite")}</span></div></div>
    <div class="osio"><h3>${t("jalki.otsikko")}</h3><div class="ruudut">
      ${ruutuHtml("vertailu-ruutu", !!v.vertailu, t("jalki.vertailu"), t("jalki.vertailu_selite"), ei)}
      ${ruutuHtml("puhelin-ruutu", !!v.puhelin, t("jalki.puhelin", {k: kork}), t("jalki.puhelin_selite"), ei)}</div></div>`;
}
function paneeliHtml(x, n, muokattava) {
  const sivut = [["kuva", t("valilehti.kuva"), kuvaSivuHtml(x, n, muokattava)]];
  if (!onKuva(x)) sivut.push(["aani", t("valilehti.aani"), aaniSivuHtml(x, muokattava)]);
  sivut.push(["tallennus", t("valilehti.tallennus"), tallennusSivuHtml(x, muokattava)]);
  if (x.tila === "valmis" && x.tulos) sivut.unshift(["tulos", t("valilehti.tulos"), tulosSivuHtml(x)]);
  return `<div class="valilehdet" role="tablist">${sivut.map(([a, nimi]) => `<button type="button" role="tab" data-valilehti="${a}">${nimi}</button>`).join("")}</div>
    <div class="paneeli-runko vierii">${sivut.map(([a, , html]) => `<div data-sivu="${a}" role="tabpanel" hidden>${html}</div>`).join("")}</div>${toimintoHtml(x, muokattava)}`;
}

function katsoHtml(x) {
  if (onKuva(x) || !x.analyysi || !x.polku || x.tila === "valmis") return "";
  const rtx = (TILA.jono.asetukset || {}).katselu === "rtx";
  return `<button class="painike pieni toissijainen ikonilla" id="katso-nyt" title="${esc(t(rtx ? "soitin.reaali_vihje" : "soitin.oma_vihje"))}">${ikoni("toista")}${t(rtx ? "soitin.reaali" : "soitin.oma")}</button>`;
}
async function toista(id, tapa) {
  const r = await api("toista", {id, tapa}).catch(e => ({virhe: String(e.message || e)}));
  if (r.virhe) ilmoita(t(r.virhe === "tiedostoa_ei_loydy" ? "soitin.ei_tiedostoa" : r.virhe === "ei_osia" ? "soitin.ei_osia" : "soitin.virhe"));
  else if (r.tila === "ladataan") ilmoita(t("soitin.ladataan", {p: 0}));
  else ilmoita(t("soitin.avataan"));
}
const arvioTeksti = (x, s) => onKuva(x) && s < 60 ? t("kesto.s", {s: Math.max(1, Math.round(s))}) : kesto(s);
/* Paneelin alaosa: arvio ja toiminto pysyvät näkyvissä, vaikka säätöjä vieritetään. */
function toimintoHtml(x, muokattava) {
  const aika = arvioAika(x, nykyinenAsetus(x));
  const arvio = aika && ["odottaa", "virhe", "jonossa"].includes(x.tila) ? `<div class="arvio num"><span>${t("toiminto.arvio")}</span><strong>${arvioTeksti(x, aika)}</strong></div>` : "";
  const nappi = (luokka, toiminto, teksti) => `<button class="painike iso ${luokka}" id="paa-toiminto" data-toiminto="${toiminto}">${teksti}</button>`;
  let html = "";
  if (x.tila === "odottaa" || x.tila === "virhe") html = nappi("ensisijainen", "aloita", t("toiminto.kasittele"));
  else if (x.tila === "keskeytetty") html = nappi("ensisijainen", "aloita", t("toiminto.jatka"));
  else if (x.tila === "jonossa") html = nappi("toissijainen", "keskeyta", t("toiminto.jonossa"));
  else if (x.tila === "kasitellaan") html = nappi("vaara", "keskeyta", t("toiminto.keskeyta"));
  else if (x.tila === "valmis" && onKuva(x)) html = `${nappi("toissijainen", "aloita", t("toiminto.uudelleen"))}<button class="painike iso ensisijainen" id="avaa-kuva">${t("toiminto.avaa_kuva")}</button>`;
  else if (x.tila === "valmis") html = `<button class="painike iso ensisijainen" id="toista">${t("soitin.toista")}</button>`;
  const jatkuu = ["kasitellaan", "keskeytetty"].includes(x.tila) && !onKuva(x) ? `<div class="arvio">${t("toiminto.jatkuu")}</div>` : "";
  // muut saman lajin käsittelemättömät tiedostot: asetukset voi kopioida kerralla kaikkiin
  const muita = TILA.jono.tyot.filter(y => y.id !== x.id && y.laji === x.laji && ["odottaa", "virhe", "keskeytetty"].includes(y.tila)
    && !(y.tila === "keskeytetty" && y.aloitettu)).length;
  const kaikkiin = muokattava && muita ? `<button type="button" class="linkki" id="kaikkiin" title="${esc(t("kaikkiin.selite"))}">${t(muita === 1 ? "kaikkiin.yksi" : "kaikkiin.monta", {n: muita})}</button>` : "";
  return `<div class="paneeli-ala">${arvio}${jatkuu}<div class="napit">${html}</div>${kaikkiin}</div>`;
}

/* ------------------------------------------------------------ vertailun kuvat */
function saatoPoikkeaa(x, n, s) {
  const o = oletusSaato(n, x);
  return ["ai", "rae", "halo", "kohina", "kasvot"].some(k => o[k] != null && s[k] != null && Math.abs(o[k] - s[k]) > 0.001);
}
let saatoAjastin = null;
function paivitaKuvat(x, viive = 0) {
  const k = x.koe; if (!k || k.tila !== "valmis") return;
  const nk = nakyma(x.id), n = nykyinenAsetus(x), tun = k.tunniste + "." + (k.versio || 0);
  const v = $("#kuva-v"), o = $("#kuva-o"); if (!v || !o) return;
  const lahde = media(x.id, `koe_${k.tunniste}/${k.alkuperainen ? "a" : "v1"}_k${nk.kohta}.png`, tun);
  asetaKuva(v, lahde);
  $("#lappu-o").textContent = saatoPoikkeaa(x, n, nk.saato) ? t("vertailu.saadot_lappu", {n: asetusNimi(x, n)}) : asetusNimi(x, n);
  $("#lappu-v").classList.toggle("nyt", nk.tila === "vuoro" && !nk.oikea);
  $("#lappu-o").classList.toggle("nyt", nk.tila === "vuoro" && nk.oikea);
  if ((k.puuttuvat || []).includes(n)) {      // asetusta ei voitu esikatsella (esim. muisti ei riittänyt)
    asetaKuva(o, lahde);
    $("#lappu-o").textContent = t("vertailu.ei_esikatselua", {n: asetusNimi(x, n)});
    return;
  }
  if (!saatoPoikkeaa(x, n, nk.saato)) { nk.pyydetty = null; asetaKuva(o, media(x.id, `koe_${k.tunniste}/v${n}_k${nk.kohta}.png`, tun)); return; }
  const avain = JSON.stringify([n, nk.saato, nk.kohta, k.versio || 0]);
  if (nk.saatoUrl[avain]) { asetaKuva(o, media(x.id, nk.saatoUrl[avain], tun)); return; }
  if (nk.pyydetty === avain) return;                      // jo laskennassa (tai epäonnistui)
  nk.pyydetty = avain;
  if (!o.dataset.url) asetaKuva(o, media(x.id, `koe_${k.tunniste}/v${n}_k${nk.kohta}.png`, tun));   // odottaessa asetuksen oletuskuva
  clearTimeout(saatoAjastin);
  saatoAjastin = setTimeout(async () => {
    $("#vertailu").classList.add("laskee");
    nk.lasketaan = avain;
    try {
      const r = await api("saatokuva", {id: x.id, asetus: n, saato: nk.saato, k: nk.kohta});
      nk.saatoUrl[avain] = r.url;
      // vastaus voi tulla vasta, kun käyttäjä on jo siirtynyt toiseen tiedostoon: näytetään vain oikealle
      const nyt = TILA.jono.tyot.find(y => y.id === valittu);
      if (valittu === x.id && nyt && nyt.koe && nyt.koe.tunniste === k.tunniste
          && JSON.stringify([nykyinenAsetus(nyt), nk.saato, nk.kohta, (nyt.koe.versio || 0)]) === avain) asetaKuva($("#kuva-o"), media(x.id, r.url, tun));
    } catch (e) { /* ilmoitettu */ }
    if (nk.lasketaan === avain) { nk.lasketaan = null; if (valittu === x.id) $("#vertailu").classList.remove("laskee"); }
  }, viive);
}
function paivitaNayttamo(x) {
  const nk = nakyma(x.id), st = $("#nayttamo"); if (!st) return;
  st.style.setProperty("--x", nk.x + "%");
  st.classList.toggle("vuoro", nk.tila === "vuoro");
  st.classList.toggle("oikea-nakyy", nk.tila === "vuoro" && nk.oikea);
  const img = $("#kuva-o");
  img.onload = sovitaNayttamo;
  sovitaNayttamo();
  $("#lappu-v")?.classList.toggle("nyt", nk.tila === "vuoro" && !nk.oikea);
  $("#lappu-o")?.classList.toggle("nyt", nk.tila === "vuoro" && nk.oikea);
}

/* Sovita: koko kuva näkyy kerralla (leveys ja korkeus). 100 %: yksi kuvan pikseli = yksi näytön pikseli. */
function sovitaNayttamo() {
  const st = $("#nayttamo"), ve = $("#vertailu"), img = $("#kuva-o");
  if (!st || !ve || !img || !img.naturalWidth || !valittu) return;
  const nk = nakyma(valittu);
  if (nk.zoom === "todellinen") { st.style.width = img.naturalWidth / devicePixelRatio + "px"; return; }
  const s = Math.min(ve.clientWidth / img.naturalWidth, ve.clientHeight / img.naturalHeight);
  st.style.width = Math.max(40, Math.floor(img.naturalWidth * s)) + "px";
}

/* ------------------------------------------------------------ tapahtumat */
function kytkeOtsikko(id) {
  $("#poista")?.addEventListener("click", async () => { await api("poista", {id}); valittu = null; hae_kerran(); });
  $("#katso-nyt")?.addEventListener("click", () => toista(id, "reaali"));
}
function kytkeTila(id) {
  $("#katso-kesken")?.addEventListener("click", () => toista(id, "kesken"));
}
function kytkePaneeli(id) {
  $$("[data-valilehti]").forEach(b => b.addEventListener("click", () => { muistaVieritys(id); naytaValilehti(id, b.dataset.valilehti); }));
  $(".valilehdet").addEventListener("keydown", e => {
    const suunta = {ArrowRight: 1, ArrowLeft: -1}[e.key]; if (!suunta) return;
    const l = $$("[data-valilehti]"), b = l[(l.indexOf(document.activeElement) + suunta + l.length) % l.length];
    b.click(); b.focus();
  });
  $("#nayta-kansio")?.addEventListener("click", () => api("avaa", {id}).catch(() => {}));
  $("#toista")?.addEventListener("click", () => toista(id, "tulos"));
  $("#vertaa-toistossa")?.addEventListener("click", () => toista(id, "vertaa"));
  $("#paa-toiminto")?.addEventListener("click", async e => {
    const toiminto = e.currentTarget.dataset.toiminto;
    await api(toiminto, {id}).catch(() => {});
    hae_kerran();
  });
  $$('#esivalinnat input[name="asetus"]').forEach(r => r.addEventListener("change", async () => {
    const n = Number(r.value);
    const nk = nakyma(id);
    nk.saato = oletusSaato(n, TILA.jono.tyot.find(y => y.id === id));
    nk.muokattu = false;
    await api("valinta", {id, asetus: n, saato: null}).catch(() => {});
    hae_kerran();
  }));
  $$("[data-saato]").forEach(el => {
    el.addEventListener("input", () => {
      const nk = nakyma(id);
      nk.saato[el.dataset.saato] = Number(el.value);
      nk.muokattu = true;
      asetaSaadot(nk.saato);
      const xx = TILA.jono.tyot.find(y => y.id === id); if (xx) paivitaKuvat(xx, 280);
    });
    el.addEventListener("change", () => tallennaSaato(id));
  });
  $("#palauta")?.addEventListener("click", () => {
    const xx = TILA.jono.tyot.find(y => y.id === id);
    const nk = nakyma(id); nk.saato = oletusSaato(nykyinenAsetus(xx), xx); nk.muokattu = false; tallennaSaato(id); delete (xx.valinta || {}).saato; piirraTyo();
  });
  $("#dar")?.addEventListener("change", async e => { await api("valinta", {id, dar: e.target.value || null}).catch(() => {}); hae_kerran(); });
  $("#skaala")?.addEventListener("change", async e => {
    const nk = nakyma(id); nk.saatoUrl = {}; nk.kohta = 1;
    await api("valinta", {id, skaala: e.target.value}).catch(() => {}); hae_kerran();
  });
  $("#avaa-kuva")?.addEventListener("click", () => api("avaa", {id, mita: "tiedosto"}).catch(() => {}));
  $$("[data-kierto]").forEach(b => b.addEventListener("click", async () => {
    const xx = TILA.jono.tyot.find(y => y.id === id);
    const uusi = ((((xx.valinta || {}).kierto || 0) + Number(b.dataset.kierto)) % 360 + 360) % 360;
    const nk = nakyma(id); nk.saatoUrl = {}; nk.kohta = 1;
    await api("valinta", {id, kierto: uusi}).catch(() => {}); hae_kerran();
  }));
  $("#muoto")?.addEventListener("change", async e => { await api("valinta", {id, muoto: e.target.value || null}).catch(() => {}); hae_kerran(); });
  for (const k of ["naarmut", "vari"]) {
    $("#" + k)?.addEventListener("change", async e => {
      const nk = nakyma(id); nk.saatoUrl = {}; nk.kohta = 1;
      await api("valinta", {id, [k]: e.target.checked}).catch(() => {}); hae_kerran();
    });
  }
  $("#laatu")?.addEventListener("change", async e => { await api("valinta", {id, laatu: e.target.value || null}).catch(() => {}); hae_kerran(); });
  $("#puhe")?.addEventListener("change", async e => { await api("valinta", {id, puhe: e.target.checked}).catch(() => {}); hae_kerran(); });
  $("#ocr")?.addEventListener("change", async e => { await api("valinta", {id, ocr: {ei: false, kaikki: "kaikki"}[e.target.value] ?? null}).catch(() => {}); hae_kerran(); });
  $("#aanipuhdistus")?.addEventListener("change", async e => { await api("valinta", {id, aanipuhdistus: e.target.value || null}).catch(() => {}); hae_kerran(); });
  $("#vertailu-ruutu")?.addEventListener("change", async e => { await api("valinta", {id, vertailu: e.target.checked}).catch(() => {}); hae_kerran(); });
  $("#puhelin-ruutu")?.addEventListener("change", async e => { await api("valinta", {id, puhelin: e.target.checked}).catch(() => {}); hae_kerran(); });
  $$("[data-tekstihaku]").forEach(b => b.addEventListener("click", () => avaaTekstihaku(id)));
  $$(".th-poista").forEach(b => b.addEventListener("click", async () => { await api("tekstihaku_poista", {id, file_id: b.dataset.fid}).catch(() => {}); hae_kerran(); }));
  $$("[data-jalki-tee]").forEach(b => b.addEventListener("click", async () => { b.disabled = true; await api("jalkityo", {id, laji: b.dataset.jalkiTee}).catch(e => ilmoita(String(e.message || e))); hae_kerran(); }));
  $$("[data-jalki-avaa]").forEach(b => b.addEventListener("click", () => api("avaa", {id, mita: "jalki", laji: b.dataset.jalkiAvaa}).catch(() => {})));
  $$("[data-jalki-kansio]").forEach(b => b.addEventListener("click", () => api("avaa", {id, mita: "jalki_kansio", laji: b.dataset.jalkiKansio}).catch(() => {})));
  $$("[data-raita]").forEach(el => el.addEventListener("change", async () => {
    const xx = TILA.jono.tyot.find(y => y.id === id); if (!xx) return;
    const kaikki = laji => (laji === "aanet" ? xx.analyysi.aaniraidat : xx.analyysi.tekstiraidat) || [];
    const valitut = laji => $$(`[data-raita="${laji}"]`).filter(c => c.checked).map(c => Number(c.value));
    const d = {id};
    for (const laji of ["aanet", "tekstit"]) {
      if (!$$(`[data-raita="${laji}"]`).length) continue;
      const v = valitut(laji);
      d[laji] = v.length === kaikki(laji).length ? null : v;
    }
    const u = $$('[data-raita="ulkoiset"]');
    if (u.length) d.ulkoiset = u.every(c => c.checked) ? null : false;
    await api("valinta", d).catch(() => {}); hae_kerran();
  }));
  $("#kaikkiin")?.addEventListener("click", async () => {
    await tallennaSaato(id);
    const r = await api("valinta_kaikkiin", {id}).catch(() => null);
    if (r) { ilmoita(t("kaikkiin.tehty", {n: r.n})); Object.keys(nakymat).forEach(k => { if (k !== id) delete nakymat[k]; }); hae_kerran(); }
  });
  $("#navi")?.addEventListener("click", e => {
    const nk = nakyma(id);
    const alue = e.target.closest("[data-navi]");
    if (alue) {
      nk.kohta = Number(alue.dataset.navi);
      paivitaOhjaimet(id); return;
    }
    const xx = TILA.jono.tyot.find(y => y.id === id); if (!xx || !xx.koe || xx.koe.siirretaan) return;
    const r = e.currentTarget.getBoundingClientRect();
    const W = xx.geo.rajaus[2], H = xx.geo.rajaus[3];
    const px = (e.clientX - r.left) / r.width * W, py = (e.clientY - r.top) / r.height * H;
    const valittuAlue = $(`.navi-alue[data-navi="${nk.kohta}"]`), a = xx.koe.alueet[nk.kohta - 1];
    if (valittuAlue && a) {   // siirretään merkki heti, kuvat päivittyvät kun ne on laskettu
      nk.siirto = {k: nk.kohta, x: Math.max(0, Math.min(W - a[2], px - a[2] / 2)), y: Math.max(0, Math.min(H - a[3], py - a[3] / 2))};
      valittuAlue.style.left = `${100 * nk.siirto.x / W}%`;
      valittuAlue.style.top = `${100 * nk.siirto.y / H}%`;
    }
    $("#vertailu")?.classList.add("laskee");
    api("alue", {id, k: nk.kohta, x: px, y: py}).then(hae_kerran).catch(() => {});
  });
}
function kytkeOhjaimet(id) {
  $$("[data-kohta]").forEach(b => b.addEventListener("click", e => {
    e.stopPropagation();
    nakyma(id).kohta = Number(b.dataset.kohta); paivitaOhjaimet(id);
  }));
  const aj = $("#aj-palkki");
  if (aj) {
    const osuus = e => { const r = aj.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
    aj.addEventListener("mousemove", e => {
      const xx = TILA.jono.tyot.find(y => y.id === id); if (!xx) return;
      const o = $("#aj-osoitin"); o.style.left = (100 * osuus(e)) + "%"; o.dataset.aika = aikaTeksti(osuus(e) * xx.analyysi.kesto);
    });
    aj.addEventListener("click", e => {
      const xx = TILA.jono.tyot.find(y => y.id === id); if (!xx || !xx.koe || xx.koe.siirretaan) return;
      const nk = nakyma(id); nk.saatoUrl = {};
      xx.koe.siirretaan = nk.kohta;
      $("#vertailu")?.classList.add("laskee");
      api("kohta", {id, k: nk.kohta, aika: osuus(e) * xx.analyysi.kesto}).then(hae_kerran).catch(() => {});
    });
  }
  $$("[data-tila]").forEach(b => b.addEventListener("click", () => { const nk = nakyma(id); nk.tila = b.dataset.tila; nk.oikea = true; paivitaOhjaimet(id); }));
  $$("[data-zoom]").forEach(b => b.addEventListener("click", () => { nakyma(id).zoom = b.dataset.zoom; $("#vertailu").classList.toggle("zoom", b.dataset.zoom === "todellinen"); paivitaOhjaimet(id); }));
  $("#liike-nappi")?.addEventListener("click", () => {
    const xx = TILA.jono.tyot.find(y => y.id === id), nk = nakyma(id), n = nykyinenAsetus(xx);
    const saato = saatoPoikkeaa(xx, n, nk.saato) ? nk.saato : null;
    liikeOdottaa = {id, n, saato: JSON.stringify(saato)};
    api("liike", {id, asetus: n, saato}).then(hae_kerran).catch(() => {});
  });
}
function kytkeVertailu(id) {
  $("#koe-uudelleen")?.addEventListener("click", () => api("esikatsele", {id}).then(hae_kerran).catch(() => {}));
  const st = $("#nayttamo");
  if (st) {
    let veto = false;
    const aseta = e => { const r = st.getBoundingClientRect(); nakyma(id).x = Math.min(100, Math.max(0, (e.clientX - r.left) / r.width * 100)); st.style.setProperty("--x", nakyma(id).x + "%"); };
    st.addEventListener("pointerdown", e => {
      const nk = nakyma(id);
      if (nk.tila === "vuoro") { nk.oikea = !nk.oikea; paivitaNayttamo(TILA.jono.tyot.find(y => y.id === id)); return; }
      veto = true; st.setPointerCapture(e.pointerId); aseta(e);
    });
    st.addEventListener("pointermove", e => { if (veto) aseta(e); });
    st.addEventListener("pointerup", () => { veto = false; });
  }
}
function paivitaAikajana(x, nk) {
  const k = ((x.koe || {}).kohdat || [])[nk.kohta - 1], s = $("#aj-selite"); if (!k || !s) return;
  $$(".aj-merkki").forEach(b => { const v = Number(b.dataset.kohta) === nk.kohta; b.classList.toggle("valittu", v); b.setAttribute("aria-pressed", String(v)); });
  $$(".aj-viiva").forEach(b => b.classList.toggle("valittu", Number(b.dataset.viiva) === nk.kohta));
  const html = `<b>${t("aikajana.kohta_" + k.laji, {k: nk.kohta, aika: aikaTeksti(k.t)})}</b><span>${t("aikajana.ohje", {k: nk.kohta})}</span>`;
  if (s._html !== html) { s.innerHTML = html; s._html = html; }
}
function paivitaOhjaimet(id) {
  const x = TILA.jono.tyot.find(y => y.id === id); if (!x) return;
  const nk = nakyma(id);
  $$("[data-tila]").forEach(b => b.setAttribute("aria-pressed", String(nk.tila === b.dataset.tila)));
  $$("[data-zoom]").forEach(b => b.setAttribute("aria-pressed", String(nk.zoom === b.dataset.zoom)));
  const v = $("#vertailu-vihje"), vihje = t(nk.tila === "vuoro" ? "vertailu.vihje_vuoro" : "vertailu.vihje_jakaja");
  if (v && v.textContent !== vihje) v.textContent = vihje;
  $$(".navi-alue").forEach(b => b.classList.toggle("valittu", Number(b.dataset.navi) === nk.kohta));
  const no = $("#navi-ohje"); if (no) no.textContent = t("navi.ohje", {k: nk.kohta});
  paivitaAikajana(x, nk);
  paivitaKuvat(x); paivitaNayttamo(x);
}
async function tallennaSaato(id) {
  const x = TILA.jono.tyot.find(y => y.id === id); if (!x) return;
  const nk = nakyma(id), n = nykyinenAsetus(x);
  const s = saatoPoikkeaa(x, n, nk.saato) ? Object.fromEntries(Object.entries(nk.saato).filter(([, v]) => v != null)) : null;
  await api("valinta", {id, saato: s}).catch(() => {});
}

let liikeOdottaa = null;
function paivitaDynaamiset(x) {
  // lisämallin lataus (esim. kasvomallit ensimmäisellä käytöllä)
  const ml = $("#mallilataus");
  if (ml) {
    const l = Object.values(TILA.mallit || {}).map(m => m.lataus).find(l => l && !l.virhe);
    ml.hidden = !l;
    if (l) ml.textContent = t("malli.ladataan", {p: luku(100 * l.tehty / Math.max(1, l.koko))});
  }
  for (const laji of ["vertailu", "puhelin"]) {
    const el = $("#jalki-" + laji), jt = (x.jalki || {})[laji];
    if (el && jt && ["jonossa", "tehdaan"].includes(jt.tila)) el.textContent = t(jt.tila === "jonossa" ? "jalki.jonossa" : "jalki.tehdaan", {p: luku(100 * (jt.edistys || 0))});
  }
  const sp = $("#siirto-palkki");
  if (sp) {
    const f = ((x.tila === "ripataan" ? x.levy : x.lataus) || {}).edistys || 0;
    sp.style.width = `${(100 * f).toFixed(1)}%`;
    $("#siirto-pros").textContent = prosentti(f);
  }
  // esikatselun edistyminen
  const kp = $("#koe-palkki");
  if (kp) kp.style.width = `${Math.round(100 * ((x.koe && x.koe.edistys) || 0))}%`;
  // käsittelyn edistyminen
  if ($("#kaynnissa")) {
    const e = x.edistys || {};
    const pros = e.kaikki ? 100 * e.tehty / e.kaikki : 0;
    $("#k-pros").textContent = `${luku(Math.min(99.9, pros), pros < 10 ? 1 : 0)} %`;
    $("#k-palkki").style.width = pros + "%";
    $("#k-jaljella").innerHTML = e.tekstit != null ? t("kaynnissa.tekstit", {p: luku(100 * e.tekstit)}) : e.yhdistetaan ? t("kaynnissa.yhdistetaan") : e.tallennetaan ? t("kaynnissa.tallennetaan")
      : e.jaljella_s != null ? t("kaynnissa.jaljella", {aika: esc(onKuva(x) && e.jaljella_s < 60 ? t("kesto.s", {s: Math.max(1, Math.round(e.jaljella_s))}) : kesto(e.jaljella_s))})
      : t(onKuva(x) ? "kaynnissa.kasitellaan_kuva" : "kaynnissa.alkaa");
    $("#k-nopeus").textContent = e.nopeus ? t("kaynnissa.nopeus", {n: luku(e.nopeus, 1)}) : "";
  }
  // liikepätkä
  const ln = $("#liike-nappi");
  if (ln && x.liike) {
    const l = x.liike;
    if (l.tila === "jonossa" || l.tila === "kaynnissa") { ln.disabled = true; ln.textContent = t("vertailu.liike_luodaan", {p: `${luku(100 * (l.edistys || 0))} %`}); }
    else { ln.disabled = false; ln.textContent = t("vertailu.liike"); }
    if (l.tila === "virhe" && liikeOdottaa && liikeOdottaa.id === x.id) {
      liikeOdottaa = null;
      ilmoita(t(l.virhe && KAANNOKSET.fi["esivirhe." + l.virhe] ? "esivirhe." + l.virhe : "vertailu.liike_virhe"));
    }
    if (l.tila === "valmis" && liikeOdottaa && liikeOdottaa.id === x.id) {
      liikeOdottaa = null;
      $("#liike-otsikko").textContent = asetusNimi(x, l.asetus);
      const vid = $("#liike-video");
      vid.src = media(x.id, l.url, l.url);
      $("#liike").showModal(); vid.play().catch(() => {});
    }
  }
}

/* ------------------------------------------------------------ alapalkki */
function piirraAlapalkki() {
  const j = TILA.jono;
  const valmiina = j.tyot.filter(x => ["odottaa", "keskeytetty"].includes(x.tila) && x.analyysi);
  const kesken = j.tyot.filter(x => ["jonossa", "kasitellaan"].includes(x.tila));
  let teksti;
  if (kesken.length) {
    const kaikki = kesken.length + j.tyot.filter(x => x.tila === "valmis" && x.valmistui && x.valmistui > (Date.now() / 1000 - 86400)).length;
    const i = Math.max(1, kaikki - kesken.length + 1);
    teksti = (j.ajastus || {}).odottaa ? t(kesken.length === 1 ? "jono.yhteenveto_ajastettu1" : "jono.yhteenveto_ajastettu", {n: kesken.length, a: j.ajastus.alku})
      : t("jono.yhteenveto_kaynnissa", {i, n: kaikki}) + (j.jono_jaljella_s ? t("jono.yhteenveto_aika", {aika: esc(kesto(j.jono_jaljella_s))}) : "");
  } else if (valmiina.length) teksti = valmiina.length === 1 ? t("jono.yhteenveto_yksi_valmiina") : t("jono.yhteenveto_valmiina", {n: valmiina.length});
  else teksti = t("jono.yhteenveto_tyhja");
  if (j.sammutus_ajastettu) teksti = `<strong>${t("jono.sammutus_ajastettu")}</strong> <button class="painike pieni toissijainen" id="peru-sammutus">${t("jono.peru_sammutus")}</button>`;
  const yv = $("#jono-yhteenveto");
  if (yv.dataset.html !== teksti) { yv.innerHTML = teksti; yv.dataset.html = teksti; $("#peru-sammutus")?.addEventListener("click", () => api("peru_sammutus").then(hae_kerran)); }
  const nappi = $("#jono-nappi");
  if (kesken.length) { nappi.textContent = t("jono.keskeyta_kaikki"); nappi.className = "painike vaara"; nappi.dataset.toiminto = "keskeyta"; nappi.disabled = false; }
  else { nappi.textContent = t("jono.kasittele_kaikki"); nappi.className = "painike toissijainen"; nappi.dataset.toiminto = "aloita"; nappi.disabled = !valmiina.length; }
  piirraAjastus();
  const s = $("#sammuta");
  if (document.activeElement !== s) s.checked = !!j.sammuta_valmiina;
  const te = $("#teho");
  if (document.activeElement !== te) te.value = (j.asetukset && j.asetukset.teho) || "taysi";
  $("#teho-rivi").title = t("teho.vihje." + te.value);
}

/* ------------------------------------------------------------ soitin */
let soitinEdellinen = null;
function piirraSoitin() {
  const s = TILA.soitin || {};
  if (s.tila === "ladataan") ilmoita(t("soitin.ladataan", {p: Math.round(100 * (s.edistys || 0))}));
  else if (s.tila === "virhe" && soitinEdellinen === "ladataan") ilmoita(t("soitin.lataus_virhe"));
  else if (s.tila === "valmis" && soitinEdellinen === "ladataan") ilmoita(t("soitin.avataan"));
  soitinEdellinen = s.tila;
  const su = s.suora || {};
  if (su.tila === "avataan" && s.tila !== "ladataan") ilmoita(t("levy.avataan"));
  else if (su.tila === "virhe" && suoraEdellinen !== "virhe") ilmoita(t(String(su.virhe || "").startsWith("bluray_suojattu") ? "levy.bluray_suojattu" : "levy.katso_virhe"));
  suoraEdellinen = su.tila;
}
let suoraEdellinen = null;

/* ------------------------------------------------------------ levyltä */
let levyTila = {};
function kansioHtml(L, id) {
  return `${L.kansioPuuttuu ? `<p class="ohjeruutu"><span>${t("levy.kansio_puuttuu", {k: esc(L.kansioPuuttuu)})}</span></p>` : ""}
    <div class="levy-kansio"><span class="polku">${t("levy.kansio", {k: esc(L.kansio || "")})}</span>
      <button type="button" class="painike pieni toissijainen" id="${id}">${t("levy.vaihda_kansio")}</button></div>`;
}
function levyMinuutit(s) { const h = Math.floor(s / 3600), mm = Math.round((s % 3600) / 60); return h ? `${h} h ${mm} min` : `${mm} min`; }
function piirraLevy() {
  const L = levyTila, c = $("#levy-sisalto"), aloita = $("#levy-aloita");
  aloita.disabled = true;
  $("#levy-katso").disabled = true;
  const valitsin = (L.asemat || []).length > 1 ? `<select id="levy-asema">${L.asemat.map(a => `<option value="${esc(a.asema)}" ${a.asema === L.asema ? "selected" : ""}>${esc(a.asema)} – ${esc(a.levy || "")}</option>`).join("")}</select>` : "";
  const uudelleen = `<button type="button" class="painike toissijainen" id="levy-uudelleen">${t("levy.etsi_uudelleen")}</button>`;
  if (L.vaihe === "haetaan" || L.vaihe === "luetaan") {
    c.innerHTML = `<p>${t(L.vaihe === "haetaan" ? "levy.haetaan" : "levy.luetaan")}</p><div class="edistys epamaarainen"><i></i></div>`;
  } else if (L.vaihe === "ei_levya") {
    c.innerHTML = `<p>${t("levy.ei_levya")}</p>${uudelleen}`;
  } else if (L.vaihe === "bluray_makemkv") {
    c.innerHTML = `${valitsin}<p>${t("levy.bluray_makemkv")}</p><p><code>https://www.makemkv.com/download/</code></p><p>${t("levy.bluray_makemkv2")}</p>${uudelleen}`;
  } else if (L.vaihe === "ei_videolevy") {
    c.innerHTML = `${valitsin}<p>${t("levy.ei_videolevy")}</p>${uudelleen}`;
  } else if (L.vaihe === "virhe") {
    c.innerHTML = `${valitsin}<p class="virhe">${t("levy.virhe")}</p>${L.viesti ? `<p><small>${esc(L.viesti)}</small></p>` : ""}${uudelleen}`;
  } else if (L.vaihe === "nimikkeet") {
    const rivit = L.nimikkeet.map(n => `<label class="nimike"><input type="radio" name="levy-nimike" value="${n.id}" ${n.id === L.valittu ? "checked" : ""}>
        <span class="tiedot" title="${esc(n.lahde || "")}"><span class="num">${esc(levyMinuutit(n.kesto))}</span>${n.paaelokuva ? `<span class="merkki-paa">${t("levy.paaelokuva")}</span>` : ""}${n.luvut ? `<small>${t("levy.luvut", {n: n.luvut})}</small>` : ""}</span>
        <small class="num">${esc(n.koko_teksti || "")}</small></label>`).join("");
    c.innerHTML = `${valitsin}<p>${t("levy.levy", {n: esc(L.levy || "")})}</p><div class="nimikkeet">${rivit}</div>
      <label class="valinta"><input type="checkbox" id="levy-kasittele" ${L.kasittele ? "checked" : ""}><span>${t("levy.kasittele")}</span></label>
      <label class="valinta"><input type="checkbox" id="levy-sailyta" ${L.sailyta ? "checked" : ""}><span>${t("levy.sailyta")}</span></label>
      ${kansioHtml(L, "levy-vaihda-kansio")}
      <p class="selite">${t(L.tapa === "makemkv" ? "levy.tapa_makemkv" : "levy.tapa_oma")}</p>`;
    $$('input[name="levy-nimike"]').forEach(r => r.addEventListener("change", () => { L.valittu = Number(r.value); }));
    $("#levy-kasittele").addEventListener("change", e => { L.kasittele = e.target.checked; });
    $("#levy-sailyta").addEventListener("change", e => { L.sailyta = e.target.checked; });
    $("#levy-vaihda-kansio").addEventListener("click", async () => {
      const r = await api("valitse", {laji: "kansio"}).catch(() => ({}));
      if (levyTila !== L || !r.kansio) return;
      Object.assign(L, {kansio: r.kansio, omaKansio: r.kansio, kansioPuuttuu: null});
      piirraLevy();
    });
    aloita.disabled = L.valittu == null;
    $("#levy-katso").disabled = L.valittu == null;
  }
  $("#levy-uudelleen")?.addEventListener("click", avaaLevy);
  $("#levy-asema")?.addEventListener("change", e => lueNimikkeet(e.target.value));
}
async function katsoLevylta() {
  const L = levyTila, n = (L.nimikkeet || []).find(x => x.id === L.valittu); if (!n) return;
  const r = await api("levy_katso", {asema: L.asema, nimike: n.id, tapa: L.tapa, kesto: n.kesto, bluray: !!L.bluray, levy: L.levy})
    .catch(e => ({virhe: String(e.message || e)}));
  $("#levy").close();
  if (r.virhe) ilmoita(t(r.virhe === "asema_kaytossa" ? "levy.asema_kaytossa" : "levy.katso_virhe"));
  else ilmoita(t("levy.avataan"));
  hae_kerran();
}
async function lueNimikkeet(asema) {
  const L = levyTila; L.asema = asema; L.vaihe = "luetaan"; piirraLevy();
  const a = L.asemat.find(x => x.asema === asema) || {};
  const r = await api("levy_nimikkeet", {asema, laji: a.laji}).catch(e => ({virhe: String(e.message || e), nimikkeet: []}));
  if (levyTila !== L) return;
  if (!r.nimikkeet || !r.nimikkeet.length) {
    L.vaihe = ["bluray_makemkv", "ei_videolevy"].includes(r.virhe) ? r.virhe : "virhe";
    L.viesti = r.virhe === "ei_nimikkeita" || r.virhe === "levya_ei_voitu_lukea" ? "" : (r.virhe || "");
    piirraLevy(); return;
  }
  Object.assign(L, {vaihe: "nimikkeet", nimikkeet: r.nimikkeet, levy: r.levy || a.levy || "", valittu: r.nimikkeet[0].id,
    bluray: !!r.bluray, tapa: r.tapa || "makemkv", indeksi: r.indeksi ?? null});
  piirraLevy();
}
async function avaaLevy() {
  const L = levyTila = {vaihe: "haetaan", kasittele: true, sailyta: true, asemat: [],
    kansio: TILA.jono.asetukset.ulos_kansio || t("levy.oletuskansio")};
  piirraLevy();
  if (!$("#levy").open) $("#levy").showModal();
  const r = await api("levy_asemat").catch(e => ({virhe: String(e.message || e)}));
  if (levyTila !== L) return;
  if (r.virhe) { L.vaihe = "virhe"; L.viesti = r.virhe; piirraLevy(); return; }
  if (r.kansio) {
    L.kansio = r.kansio.kansio;
    if (!r.kansio.saatavilla) { L.kansioPuuttuu = r.kansio.asetettu; L.omaKansio = r.kansio.kansio; }
  }
  L.asemat = (r.asemat || []).filter(a => a.levy_sisalla);
  if (!L.asemat.length) { L.vaihe = "ei_levya"; piirraLevy(); return; }
  const video = L.asemat.find(a => a.laji === "dvd" || a.laji === "bluray") || L.asemat[0];
  lueNimikkeet(video.asema);
}
async function aloitaLevy() {
  const L = levyTila, n = (L.nimikkeet || []).find(x => x.id === L.valittu); if (!n) return;
  const r = await api("levy_lisaa", {asema: L.asema, tapa: L.tapa, indeksi: L.indeksi, nimike: n.id, levy: L.levy,
    kesto: n.kesto, koko: n.koko || 0, kasittele: L.kasittele, sailyta: L.sailyta, kansio: L.omaKansio || null}).catch(() => null);
  $("#levy").close();
  if (r && r.id) { valittu = r.id; ilmoita(t("levy.aloitettu")); }
  hae_kerran();
}

/* ------------------------------------------------------------ linkistä (YouTube ym.) */
let linkkiTila = {};
function linkinLaatu(d) {
  return d.korkeus ? `${d.korkeus}p${d.fps ? ", " + luku(d.fps) + " fps" : ""}` : "?";
}
function piirraLinkki() {
  const L = linkkiTila, c = $("#linkki-sisalto");
  $("#linkki-heti").disabled = true;
  $("#linkki-jonoon").disabled = true;
  if (L.vaihe === "haetaan") {
    c.innerHTML = `<p>${t("linkki.haetaan")}</p><div class="edistys epamaarainen"><i></i></div>`;
  } else if (L.vaihe === "virhe") {
    c.innerHTML = `<p class="virhe">${t("virhe.lataus_" + (L.virhe || "lataus"))}</p>`;
  } else if (L.vaihe === "tiedot") {
    const d = L.tiedot;
    const rivi = [d.kanava, d.sivu, d.kesto ? kesto(d.kesto) : "", t("linkki.laatu", {l: linkinLaatu(d)}), d.koko ? t("linkki.koko", {k: koko(d.koko)}) : ""];
    c.innerHTML = `<div><h3 class="linkki-nimi">${esc(d.nimi)}</h3><p class="linkki-tiedot num">${rivi.filter(Boolean).map(r => `<span>${esc(r)}</span>`).join("")}</p></div>
      <p class="${d.suositus === "hd" ? "ohjeruutu" : "linkki-hyva"}"><span>${t(d.suositus === "hd" ? "linkki.hd" : "linkki.hyva")}</span></p>
      ${d.tekstit && d.tekstit.length ? `<label class="valinta"><input type="checkbox" id="linkki-tekstit" ${L.tekstit ? "checked" : ""}><span>${t("linkki.tekstit", {k: esc(d.tekstit.join(", "))})}</span></label>` : ""}
      ${kansioHtml(L, "linkki-vaihda-kansio")}`;
    $("#linkki-tekstit")?.addEventListener("change", e => { L.tekstit = e.target.checked; });
    $("#linkki-vaihda-kansio").addEventListener("click", async () => {
      const r = await api("valitse", {laji: "kansio"}).catch(() => ({}));
      if (linkkiTila !== L || !r.kansio) return;
      Object.assign(L, {kansio: r.kansio, omaKansio: r.kansio, kansioPuuttuu: null});
      piirraLinkki();
    });
    $("#linkki-jonoon").disabled = false;
    $("#linkki-heti").disabled = d.suositus === "hd";
  } else {
    c.innerHTML = "";
  }
}
async function haeLinkki() {
  const url = $("#linkki-osoite").value.trim();
  if (!url) return;
  if (linkkiTila.url === url && ["haetaan", "tiedot"].includes(linkkiTila.vaihe)) return;
  const L = linkkiTila = {url, vaihe: "haetaan", tekstit: true};
  piirraLinkki();
  const r = await api("linkki_tiedot", {url}).catch(e => ({virhe: String(e.message || e)}));
  if (linkkiTila !== L) return;
  if (r.virhe) { Object.assign(L, {vaihe: "virhe", virhe: KAANNOKSET.fi["virhe.lataus_" + r.virhe] ? r.virhe : "lataus"}); piirraLinkki(); return; }
  L.tiedot = r;
  L.kansio = r.kansio ? r.kansio.kansio : "";
  if (r.kansio && !r.kansio.saatavilla) { L.kansioPuuttuu = r.kansio.asetettu; L.omaKansio = r.kansio.kansio; }
  L.vaihe = "tiedot";
  piirraLinkki();
}
async function liitaLinkki() {
  const r = await api("linkki_leikepoyta").catch(() => ({}));
  if (!$("#linkki").open) return;
  if (!r.url) { ilmoita(t("linkki.ei_leikepoydalla")); $("#linkki-osoite").focus(); return; }
  $("#linkki-osoite").value = r.url;
  haeLinkki();
}
function avaaLinkki() {
  linkkiTila = {};
  $("#linkki-osoite").value = "";
  piirraLinkki();
  $("#linkki").showModal();
  $("#linkki-osoite").focus();
}
async function aloitaLinkki(heti) {
  const L = linkkiTila;
  if (L.vaihe !== "tiedot") return;
  const d = L.tiedot;
  const tiedot = {nimi: d.nimi, kanava: d.kanava, sivu: d.sivu, kesto: d.kesto, korkeus: d.korkeus, osat: d.osat};
  const r = await api("linkki_lisaa", {url: d.url || L.url, tiedot, heti, tekstit: L.tekstit !== false,
    kansio: L.omaKansio || null}).catch(() => null);
  $("#linkki").close();
  if (r && r.id) { valittu = r.id; ilmoita(t(heti ? "linkki.aloitettu_heti" : "linkki.aloitettu")); }
  hae_kerran();
}

/* ------------------------------------------------------------ ajastus */
function avaaAjastus() {
  const a = TILA.jono.ajastus || {paalla: false, alku: "23:00", loppu: "07:00"};
  $("#ajastus-paalla").checked = !!a.paalla;
  $("#ajastus-alku").value = a.alku || "23:00";
  $("#ajastus-loppu-paalla").checked = !!a.loppu;
  $("#ajastus-loppu").value = a.loppu || "07:00";
  $("#ajastus-loppu").disabled = !a.loppu;
  $("#ajastus").showModal();
}
function piirraAjastus() {
  const a = TILA.jono.ajastus || {}, b = $("#ajastus-nappi");
  const teksti = a.paalla ? t(a.loppu ? "ajastus.nappi_vali" : "ajastus.nappi_alku", {a: a.alku, l: a.loppu}) : t("ajastus.nappi");
  if ($("#ajastus-teksti").textContent !== teksti) $("#ajastus-teksti").textContent = teksti;
  b.classList.toggle("aktiivinen", !!a.paalla);
}

/* ------------------------------------------------------------ tekstitykset netistä */
let thTila = {};
function thApi() { return !!((TILA.jono.asetukset || {}).opensubtitles_avain || TILA.os_sisainen); }
async function avaaTekstihaku(id) {
  const L = thTila = {id, vaihe: "tyhja"};
  const api_ = thApi();
  $("#th-hae").hidden = !api_;
  $("#th-lisaa").hidden = !api_;
  $("#th-lahde").textContent = t(api_ ? "th.lahde_api" : "th.lahde");
  $("#th-sisalto").innerHTML = "";
  $("#th-lisaa").disabled = true;
  $("#th-kieli").value = KIELI === "fi" ? "fi" : "en";
  $("#th-kysely").value = ""; $("#th-vuosi").value = "";
  $("#tekstihaku").showModal();
  const r = await api("tekstihaku_ehdotus", {id}).catch(() => ({}));
  if (thTila !== L) return;
  $("#th-kysely").value = r.kysely || "";
  $("#th-vuosi").value = r.vuosi || "";
  if (api_ && r.kysely) haeTekstit();
}
function piirraTh(muutos) {
  const L = Object.assign(thTila, muutos || {}), c = $("#th-sisalto");
  $("#th-lisaa").disabled = !(L.vaihe === "tulokset" && L.valittu != null);
  if (L.vaihe === "haetaan" || L.vaihe === "ladataan") {
    c.innerHTML = `<p>${t(L.vaihe === "haetaan" ? "th.haetaan" : "th.ladataan")}</p><div class="edistys epamaarainen"><i></i></div>`;
  } else if (L.vaihe === "selain") {
    c.innerHTML = `<p class="ohjeruutu"><span>${t("th.selain_avattu")}</span></p>`;
  } else if (L.vaihe === "virhe") {
    c.innerHTML = `<p class="virhe">${t("th.virhe." + (KAANNOKSET.fi["th.virhe." + L.virhe] ? L.virhe : "palvelu"), {r: esc(L.tieto || "")})}</p>`;
  } else if (L.vaihe === "tulokset") {
    if (!L.tulokset.length) { c.innerHTML = `<p>${t("th.ei_tuloksia")}</p>`; return; }
    c.innerHTML = `<div class="th-lista">${L.tulokset.map((r, i) => `<label class="th-tulos"><input type="radio" name="th-tulos" value="${i}" ${L.valittu === i ? "checked" : ""}>
      <span><strong>${esc(r.nimi || r.elokuva)}</strong><span class="tiedot num">${[r.elokuva && r.vuosi ? `${esc(r.elokuva)} (${r.vuosi})` : esc(r.elokuva || ""),
        t("th.lataukset", {n: r.lataukset}), r.fps ? `${luku(r.fps, 3)} fps` : "",
        r.hash_osuma ? `<b class="th-merkki">${t("th.osuma")}</b>` : "", r.luotettu ? t("th.luotettu") : "",
        r.kone ? `<span class="virhe">${t("th.kone")}</span>` : "", r.kuulovammaisille ? t("th.kuulo") : ""].filter(Boolean).map(o => `<span>${o}</span>`).join("")}</span></span></label>`).join("")}</div>`;
    $$('input[name="th-tulos"]').forEach(x => x.addEventListener("change", () => { L.valittu = Number(x.value); $("#th-lisaa").disabled = false; }));
  } else {
    c.innerHTML = "";
  }
}
async function haeTekstit() {
  const L = thTila; if (!L.id || !thApi()) return;
  const kysely = $("#th-kysely").value.trim(); if (!kysely) return;
  piirraTh({vaihe: "haetaan", valittu: null});
  const r = await api("tekstihaku", {id: L.id, kysely, kieli: $("#th-kieli").value, vuosi: Number($("#th-vuosi").value) || null})
    .catch(e => ({virhe: "palvelu", tieto: String(e.message || e)}));
  if (thTila !== L) return;
  if (r.virhe) { piirraTh({vaihe: "virhe", virhe: r.virhe, tieto: r.tieto}); return; }
  piirraTh({vaihe: "tulokset", tulokset: r.tulokset || [], valittu: (r.tulokset || []).length ? 0 : null});
}
function ilmoitaTeksti(r) {
  const osat = [t(r.valmiiseen ? "th.lisatty_valmiiseen" : "th.lisatty")];
  if (r.kerroin && Math.abs(r.kerroin - 1) > 0.001) osat.push(t("th.sovitettu"));
  if (r.jaljella != null) osat.push(t("th.jaljella", {n: r.jaljella}));
  ilmoita(osat.join(" ")); hae_kerran();
}
async function lisaaTeksti() {
  const L = thTila; if (L.vaihe !== "tulokset" || L.valittu == null) return;
  const tulos = L.tulokset[L.valittu];
  piirraTh({vaihe: "ladataan"});
  const r = await api("tekstihaku_lisaa", {id: L.id, tulos, kieli: $("#th-kieli").value}).catch(e => ({virhe: "palvelu", tieto: String(e.message || e)}));
  if (thTila !== L) return;
  if (r.virhe) { piirraTh({vaihe: "virhe", virhe: r.virhe, tieto: r.tieto}); return; }
  $("#tekstihaku").close();
  ilmoitaTeksti(r);
}
async function lisaaOmaTeksti(id, polku, kieli) {
  const auki = $("#tekstihaku").open && thTila.id === id;
  if (auki) piirraTh({vaihe: "ladataan"});
  const r = await api("tekstihaku_oma", {id, polku, kieli: kieli || null}).catch(e => ({virhe: "palvelu", tieto: String(e.message || e)}));
  if (r.virhe) {
    if (auki) piirraTh({vaihe: "virhe", virhe: r.virhe, tieto: r.tieto});
    else ilmoita(t("th.virhe." + (KAANNOKSET.fi["th.virhe." + r.virhe] ? r.virhe : "palvelu"), {r: ""}));
    return;
  }
  if (auki) $("#tekstihaku").close();
  ilmoitaTeksti(r);
}
// tekstitystiedosto pudotettu ikkunaan: avoimen tekstitysikkunan videolle, muuten valitulle videolle
window.pixeliTekstiPudotettu = polut => {
  const auki = $("#tekstihaku").open && thTila.id;
  const id = auki ? thTila.id : valittu;
  const x = (TILA.jono.tyot || []).find(y => y.id === id);
  if (!x || onKuva(x) || !x.analyysi || x.tila === "kasitellaan") { ilmoita(t("th.valitse_video")); return; }
  const kieli = auki ? $("#th-kieli").value : null;
  for (const p of polut) lisaaOmaTeksti(id, p, kieli);
};

/* ------------------------------------------------------------ työkalut (asetuksissa) */
let tyokaluVersiot = null;
async function haeTyokalut() {
  tyokaluVersiot = await api("tyokalut").catch(() => null);
  piirraTyokalut();
}
function piirraTyokalut() {
  const c = $("#tyokalut-sisalto"); if (!c || !$("#asetukset").open) return;
  const v = tyokaluVersiot || {}, p = TILA.tyokalut || {};
  const kasittely = TILA.jono.kasiteltava || TILA.jono.kasiteltava_kuva || TILA.jono.tyot.some(x => x.tila === "ripataan" || x.tila === "ladataan");
  const kaynnissa = p.tila === "kaynnissa";
  let tila = "";
  if (kaynnissa) tila = `<span>${t("tyokalut.ladataan." + (p.vaihe || "ffmpeg"))}</span><div class="edistys"><i style="width:${(100 * (p.edistys || 0)).toFixed(1)}%"></i></div>`;
  else if (p.tila === "valmis") tila = `<span>${t("tyokalut.valmis")}</span>`;
  else if (p.tila === "virhe") tila = `<span class="virhe">${t("tyokalut.virhe." + (p.virhe || "lataus"))}</span>`;
  else if (kasittely) tila = `<span>${t("tyokalut.kasittely")}</span>`;
  const h = `<dl><dt>${t("tyokalut.mpv")}</dt><dd>${v.mpv ? esc(v.mpv) : t("tyokalut.ei_ladattu")}</dd>
      <dt>${t("tyokalut.ffmpeg")}</dt><dd>${v.ffmpeg ? esc(v.ffmpeg) : "–"}</dd>
      <dt>${t("tyokalut.ytdlp")}</dt><dd>${v.ytdlp ? esc(v.ytdlp) : t("tyokalut.ei_ladattu_ytdlp")}</dd></dl>
    <div class="tyokalut-rivi"><button type="button" class="painike pieni toissijainen" id="tyokalut-paivita" ${kaynnissa || kasittely ? "disabled" : ""}>${t("tyokalut.paivita")}</button>${tila}</div>`;
  if (c.dataset.html !== h) {
    c.innerHTML = h; c.dataset.html = h;
    $("#tyokalut-paivita").addEventListener("click", async () => {
      const r = await api("tyokalut_paivita").catch(e => ({virhe: String(e.message || e)}));
      if (r.virhe === "kasittely_kaynnissa") ilmoita(t("tyokalut.kasittely"));
      hae_kerran();
    });
  }
  if (p.tila === "valmis" && tyokaluVersiot && tyokaluVersiot.paivitys && tyokaluVersiot.paivitys.tila !== "valmis") haeTyokalut();
}

/* ------------------------------------------------------------ päivitys */
function piirraPaivitys() {
  const p = TILA.paivitys || {}, nappi = $("#paivitys-nappi");
  const nakyy = ["saatavilla", "ladataan", "asennetaan", "virhe_lataus"].includes(p.tila);
  nappi.hidden = !nakyy;
  if (nakyy) nappi.textContent = p.tila === "ladataan" ? t("paivitys.ladataan_lyhyt", {p: Math.round(100 * (p.edistys || 0))})
    : p.tila === "asennetaan" ? t("paivitys.asennetaan_lyhyt") : t("paivitys.saatavilla", {v: esc(p.versio || "")});
  if ($("#paivitys").open) piirraPaivitysDialogi();
}
function piirraPaivitysDialogi() {
  const p = TILA.paivitys || {};
  $("#paivitys-otsikko").textContent = t("paivitys.otsikko", {v: p.versio || ""});
  const rivit = ((p.muutokset || {})[KIELI === "fi" ? "fi" : "en"] || []);
  const kaynnissa = TILA.jono.kasiteltava || TILA.jono.kasiteltava_kuva || TILA.jono.tyot.some(x => x.tila === "jonossa");
  let h = rivit.map(r => `<p class="muutos"><b>${esc(r.versio)}</b> ${esc(r.teksti)}</p>`).join("");
  if (p.tila === "ladataan") h += `<p class="huom">${t("paivitys.ladataan", {p: Math.round(100 * (p.edistys || 0))})}</p><div class="edistys"><i style="width:${(100 * (p.edistys || 0)).toFixed(1)}%"></i></div>`;
  else if (p.tila === "asennetaan") h += `<p class="huom">${t("paivitys.asennetaan")}</p>`;
  else {
    if (p.tila === "virhe_lataus") h += `<p class="huom virhe">${t("paivitys.virhe")}</p>`;
    h += `<p class="huom">${t(kaynnissa ? "paivitys.selite_kaynnissa" : "paivitys.selite")}</p>`;
  }
  const s = $("#paivitys-sisalto");
  if (s.dataset.html !== h) { s.innerHTML = h; s.dataset.html = h; }
  const a = $("#paivitys-aloita");
  a.disabled = ["ladataan", "asennetaan"].includes(p.tila);
  a.textContent = t(p.tila === "virhe_lataus" ? "paivitys.yrita" : "paivitys.paivita");
  $("#paivitys-myohemmin").hidden = p.tila === "asennetaan";
}
function avaaPaivitys() {
  piirraPaivitysDialogi();
  if (!$("#paivitys").open) $("#paivitys").showModal();
}

/* ------------------------------------------------------------ asetukset-dialogi */
function naytaAsetussivu(nimi) {
  $$("[data-asetussivu]").forEach(b => b.setAttribute("aria-current", String(b.dataset.asetussivu === nimi)));
  $$("#asetus-sivut > [data-sivu]").forEach(e => { e.hidden = e.dataset.sivu !== nimi; });
  $("#asetus-sivut").scrollTop = 0;
}
function avaaAsetukset() {
  const a = TILA.jono.asetukset, k = TILA.jono.kohde;
  const kohteet = [["auto", t("asetukset.kohde_auto", {v: `${k[0]}×${k[1]}`})], ["1920x1080", "1920×1080 (Full HD)"],
    ["2560x1440", "2560×1440 (QHD)"], ["3840x2160", "3840×2160 (4K)"]];
  $("#kohde-vaihtoehdot").innerHTML = kohteet.map(([v, n]) => `<label class="radio"><input type="radio" name="kohde" value="${v}" ${(a.kohde || "auto") === v ? "checked" : ""}><span>${esc(n)}</span></label>`).join("");
  $$('input[name="tallennus"]').forEach(r => { r.checked = (r.value === "kansio") === !!a.ulos_kansio; });
  $("#ulos-kansio").textContent = a.ulos_kansio || t("asetukset.ei_kansiota");
  $$('input[name="kieli"]').forEach(r => { r.checked = r.value === (a.kieli || "auto"); });
  $$('input[name="katselu"]').forEach(r => { r.checked = r.value === (a.katselu || "oma"); });
  $$('input[name="sulje"]').forEach(r => { r.checked = r.value === (a.sulje || "ilmaisin"); });
  $$('input[name="puhelin_korkeus"]').forEach(r => { r.checked = Number(r.value) === Number(a.puhelin_korkeus || 720); });
  $("#os-avain").value = a.opensubtitles_avain || "";
  $("#os-tila").textContent = t(a.opensubtitles_avain ? "os.oma" : TILA.os_sisainen ? "os.sisainen" : "os.puuttuu");
  const y = TILA.ymparisto, it = y.itsetesti || {};
  const pv = TILA.paivitys || {};
  const pvTeksti = pv.tila === "ei_kaytossa" ? "" : pv.tila === "saatavilla" ? `, <a href="#" id="tietoja-paivitys">${t("paivitys.saatavilla", {v: esc(pv.versio || "")})}</a>`
    : pv.tila === "ajan_tasalla" ? `, ${t("paivitys.ajan_tasalla")}` : pv.tila === "virhe_tarkistus" ? `, ${t("paivitys.ei_yhteytta")}` : "";
  $("#tietoja-sisalto").innerHTML = `<p>${t("tietoja.versio", {v: esc(TILA.versio)})}${pvTeksti}<br>${t("tietoja.gpu", {g: esc((y.gpu && y.gpu.nimi) || "–")})}<br>${t("tietoja.data", {p: esc(TILA.datakansio)})}</p>
    <div>${t("tietoja.lisenssit")}<ul>
    <li>2xLiveActionV1_SPAN – jcj83429 (Apache 2.0)</li><li>2xVHS2HD – asterixcool (CC BY-SA 4.0)</li>
    <li>2x_AniSD_AC_G6i2b_SPAN – Sirosky (CC BY-NC 4.0)</li><li>PyTorch (BSD), NumPy (BSD), pywebview (BSD)</li>
    <li>FFmpeg (GPL, ladataan erikseen / downloaded separately)</li><li>Barlow-kirjasin / typeface – Jeremy Tribby (OFL)</li></ul></div>`;
  $("#tietoja-paivitys")?.addEventListener("click", e => { e.preventDefault(); $("#asetukset").close(); avaaPaivitys(); });
  if (!$("#asetukset").open) { naytaAsetussivu("tallennus"); $("#asetukset").showModal(); }
  $("#tyokalut-sisalto").dataset.html = "";
  haeTyokalut();
}
function kytkeAsetukset() {
  $("#asetukset-nappi").addEventListener("click", avaaAsetukset);
  $$("[data-asetussivu]").forEach(b => b.addEventListener("click", () => naytaAsetussivu(b.dataset.asetussivu)));
  $$('input[name="katselu"]').forEach(r => r.addEventListener("change", async () => {
    TILA.jono.asetukset.katselu = r.value; await api("asetukset", {katselu: r.value}).catch(() => null);
  }));
  $$('input[name="sulje"]').forEach(r => r.addEventListener("change", () => api("asetukset", {sulje: r.value}).catch(() => null)));
  $$('input[name="puhelin_korkeus"]').forEach(r => r.addEventListener("change", async () => {
    await api("asetukset", {puhelin_korkeus: Number(r.value)}).catch(() => null); hae_kerran();
  }));
  $("#os-tallenna").addEventListener("click", async () => {
    await api("asetukset", {opensubtitles_avain: $("#os-avain").value.trim()}).catch(() => null);
    TILA.jono.asetukset.opensubtitles_avain = $("#os-avain").value.trim();
    $("#os-tila").textContent = t(TILA.jono.asetukset.opensubtitles_avain ? "os.oma" : TILA.os_sisainen ? "os.sisainen" : "os.puuttuu");
  });
  $("#lopeta-ohjelma").addEventListener("click", () => { $("#asetukset").close(); api("lopeta_ohjelma", {}).catch(() => {}); });
  $("#ajastus-nappi").addEventListener("click", avaaAjastus);
  $("#ajastus-loppu-paalla").addEventListener("change", e => { $("#ajastus-loppu").disabled = !e.target.checked; });
  $("#ajastus-tallenna").addEventListener("click", async () => {
    const a = {paalla: $("#ajastus-paalla").checked, alku: $("#ajastus-alku").value || "23:00",
      loppu: $("#ajastus-loppu-paalla").checked ? ($("#ajastus-loppu").value || "07:00") : ""};
    await api("asetukset", {ajastus: a}).catch(() => null);
    $("#ajastus").close(); hae_kerran();
  });
  $("#th-hae").addEventListener("click", haeTekstit);
  $("#th-kysely").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); if (thApi()) haeTekstit(); else $("#th-selain").click(); } });
  $("#th-selain").addEventListener("click", async () => {
    const r = await api("tekstihaku_selain", {kysely: $("#th-kysely").value.trim(), kieli: $("#th-kieli").value})
      .catch(e => ({virhe: "selain", tieto: String(e.message || e)}));
    piirraTh(r && r.virhe ? {vaihe: "virhe", virhe: "selain", tieto: r.tieto} : {vaihe: "selain"});
  });
  $("#th-tiedosto").addEventListener("click", async () => {
    const L = thTila; if (!L.id) return;
    const r = await api("valitse", {laji: "teksti"}).catch(() => ({}));
    if (thTila !== L || !(r.polut || []).length) return;
    lisaaOmaTeksti(L.id, r.polut[0], $("#th-kieli").value);
  });
  $("#th-lisaa").addEventListener("click", lisaaTeksti);
  $("#paivitys-nappi").addEventListener("click", avaaPaivitys);
  $("#lisaa-levy").addEventListener("click", avaaLevy);
  $("#lisaa-linkki").addEventListener("click", avaaLinkki);
  $("#linkki-hae").addEventListener("click", haeLinkki);
  $("#linkki-liita").addEventListener("click", liitaLinkki);
  $("#linkki-osoite").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); haeLinkki(); } });
  $("#linkki-osoite").addEventListener("paste", () => setTimeout(haeLinkki, 0));
  $("#linkki-heti").addEventListener("click", () => aloitaLinkki(true));
  $("#linkki-jonoon").addEventListener("click", () => aloitaLinkki(false));
  $("#linkki").addEventListener("close", () => { linkkiTila = {}; });
  $("#levy-aloita").addEventListener("click", aloitaLevy);
  $("#levy-katso").addEventListener("click", katsoLevylta);
  $("#levy").addEventListener("close", () => { levyTila = {}; });
  $("#paivitys-aloita").addEventListener("click", async () => {
    await api("paivita").catch(() => null);
    hae_kerran();
  });
  $("#asetukset").addEventListener("change", async e => {
    const el = e.target;
    if (el.name === "kohde") await api("asetukset", {kohde: el.value});
    if (el.name === "kieli") await api("asetukset", {kieli: el.value});
    if (el.name === "tallennus") {
      if (el.value === "viereen") { await api("asetukset", {ulos_kansio: null}); $("#ulos-kansio").textContent = t("asetukset.ei_kansiota"); }
      else if (!TILA.jono.asetukset.ulos_kansio) await valitseKansio();
    }
    await hae_kerran();
  });
  $("#valitse-kansio").addEventListener("click", valitseKansio);
  $("#avaa-loki").addEventListener("click", () => api("avaa", {mita: "loki"}));
}
async function valitseKansio() {
  const r = await api("valitse", {laji: "kansio"}).catch(() => ({}));
  if (r.kansio) { await api("asetukset", {ulos_kansio: r.kansio}); $("#ulos-kansio").textContent = r.kansio; $$('input[name="tallennus"]').forEach(x => { x.checked = x.value === "kansio"; }); }
  else if (!TILA.jono.asetukset.ulos_kansio) $$('input[name="tallennus"]').forEach(x => { x.checked = x.value === "viereen"; });
}
async function hae_kerran() {
  const r = await fetch("/api/tila", {headers: {"X-Pixeli-Avain": AVAIN}});
  if (r.ok) {
    TILA = await r.json();
    const k = TILA.jono.asetukset.kieli || "auto";
    const uusi = k === "auto" ? TILA.kieli_jarjestelma : k;
    if (uusi !== KIELI) { KIELI = uusi; kaannaStaattiset(); if ($("#asetukset").open) avaaAsetukset(); }
    piirra();
  }
}

/* ------------------------------------------------------------ käynnistys */
async function valitseTiedostot() {
  const r = await api("valitse", {laji: "tiedostot"}).catch(() => null);
  lisaysTulos(r);
}
function kytke() {
  kytkeAsetukset();
  const seuraaja = new ResizeObserver(() => { sovitaNayttamo(); sovitaAikajana(); });
  seuraaja.observe($("#vertailu")); seuraaja.observe($("#tyo-ohjaimet"));
  $("#lisaa").addEventListener("click", valitseTiedostot);
  $("#lisaa-kansio").addEventListener("click", async () => lisaysTulos(await api("valitse", {laji: "lisaa_kansio"}).catch(() => null)));
  $("#tyhjenna").addEventListener("click", () => api("tyhjenna_valmiit").then(hae_kerran));
  $("#jono-lista").addEventListener("click", e => {
    const li = e.target.closest(".kohta"); if (!li) return;
    valittu = li.dataset.id; piirraJono(); piirraTyo();
  });
  $("#jono-lista").addEventListener("keydown", e => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const li = e.target.closest(".kohta"), n = li && (e.key === "ArrowDown" ? li.nextElementSibling : li.previousElementSibling);
      if (n) { e.preventDefault(); n.focus(); n.click(); }
      return;
    }
    if (e.key === "Enter" || e.key === " ") { const li = e.target.closest(".kohta"); if (li) { e.preventDefault(); li.click(); } }
  });
  $("#jono-nappi").addEventListener("click", async e => { await api(e.currentTarget.dataset.toiminto).catch(() => {}); hae_kerran(); });
  $("#sammuta").addEventListener("change", e => api("sammutus", {paalla: e.target.checked}));
  $("#teho").addEventListener("change", async e => {
    TILA.jono.asetukset.teho = e.target.value;
    $("#teho-rivi").title = t("teho.vihje." + e.target.value);
    await api("asetukset", {teho: e.target.value}).catch(() => null);
    ilmoita(t("teho.vaihdettu." + e.target.value));
    e.target.blur();
  });
  $("#asennus-aloita").addEventListener("click", async e => { await api(e.currentTarget.dataset.toiminto).catch(() => {}); hae_kerran(); });
  $("#asennus-loki").addEventListener("click", () => api("avaa", {mita: "loki"}));
  $("#liike").addEventListener("close", () => { const v = $("#liike-video"); v.pause(); v.removeAttribute("src"); v.load(); });

  // välilyönti vaihtaa vertailussa
  document.addEventListener("keydown", e => {
    if (e.code !== "Space" || !valittu || $("dialog[open]")) return;
    const ohjainpainike = e.target.tagName === "BUTTON" && e.target.closest(".ohjaimet");
    if (!ohjainpainike && /INPUT|SELECT|TEXTAREA|BUTTON|VIDEO/.test(e.target.tagName)) return;
    const st = $("#nayttamo"); if (!st) return;
    e.preventDefault();
    const nk = nakyma(valittu);
    if (nk.tila !== "vuoro") { nk.tila = "vuoro"; nk.oikea = false; } else nk.oikea = !nk.oikea;
    paivitaOhjaimet(valittu);
  });

  // vedä ja pudota: korostus (pywebview lisää tiedostot itse)
  let syvyys = 0;
  const onTiedostoja = e => [...(e.dataTransfer?.types || [])].includes("Files");
  document.addEventListener("dragenter", e => { if (!onTiedostoja(e)) return; e.preventDefault(); syvyys++; $("#pudotus").hidden = false; });
  document.addEventListener("dragover", e => { if (onTiedostoja(e)) e.preventDefault(); });
  document.addEventListener("dragleave", () => { syvyys = Math.max(0, syvyys - 1); if (!syvyys) $("#pudotus").hidden = true; });
  document.addEventListener("drop", e => {
    e.preventDefault(); syvyys = 0; $("#pudotus").hidden = true;
    if (TILA && TILA.ikkuna !== "pywebview") ilmoita(t("jono.pudota_vihje_selain"));
  });
}

kytke();
hae();
