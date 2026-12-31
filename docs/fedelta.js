/* Pagina «Carta punti e premi»: legge la carta dal sito, la fa modificare e manda la richiesta firmata al bot.
   Le regole vere le controlla il plugin del sito (mnp-fedelta.php): qui si aiuta Miriam a non sbagliare. */
"use strict";
const SITE = "https://mynailsprofessional.it";
const API = SITE + "/wp-json/mnp/v1/fedelta/config";
const MAX_PREMI = 60, MIN_FOTO = 400, MAX_FOTO_NUOVE = 20;
const TIPI = {
  buono: {nome: "Buono sconto", icona: "€", spiega: "Un importo in euro da togliere dal carrello, es. 5 €"},
  percentuale: {nome: "Codice sconto", icona: "%", spiega: "Uno sconto in percentuale, es. 10% su un ordine"},
  carta: {nome: "Carta regalo", icona: "❀", spiega: "Un codice in euro che il cliente può anche regalare a un'altra persona"},
  prodotto: {nome: "Prodotto", icona: "✦", spiega: "Un prodotto del negozio in omaggio nel prossimo ordine"},
  spedizione: {nome: "Spedizione gratuita", icona: "✈", spiega: "Il prossimo ordine senza spese di spedizione"},
  altro: {nome: "Premio speciale", icona: "♡", spiega: "Qualsiasi altra cosa: un kit, un corso… la consegni tu e ti arriva un avviso"},
};
const PRESET = [[10, 5], [10, 10], [1, 1], [20, 5]];
const SPUNTE = ["scaglioni", "spedizione", "voce_menu", "restituisci_scaduti"];
const NUMERI = {giorni_maturazione: [0, 60, "Giorni di attesa"], scadenza_buoni_giorni: [7, 365, "Validità dei codici"], ordine_minimo: [0, 1000, "Spesa minima"], bonus_primo_ordine: [0, 1000, "Punti sul primo ordine"], inattivita_mesi: [0, 60, "Scadenza dei punti"]};

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const clean = s => String(s ?? "").replace(/\s+/g, " ").trim();
const num = v => { const s = clean(v).replace(/\s|€/g, "").replace(",", "."); return /^\d+(\.\d+)?$/.test(s) ? Math.round(Number(s) * 100) / 100 : NaN; };
const euro = v => Number(v).toLocaleString("it-IT", {minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2});
const legato = s => esc(s).replace(/ €/g, "&nbsp;€");   // «5 €» non va mai a capo
const scrivi = v => String(v ?? "").replace(".", ",");
const giorno = s => s ? s.split("-").reverse().join("/") : "";
const norm = s => clean(s).replace(/[‘’‛']/g, "'").toLowerCase();

let c = null;          // configurazione in lavorazione (i campi numerici restano come li scrive Miriam finche' non si pubblica)
let sito = null;       // com'e' adesso sul sito: {config, usati, prodotti}
let foto = {};         // id premio -> {url, nome}
let catalogo = [];     // prodotti semplici del negozio
let aperto = null, sporca = false;

// ------------------------------------------------------------ lettura dal sito
async function leggi(){
  const r = await fetch(API + "?t=" + Date.now(), {cache: "no-store"});   // "t" unico: la cache del sito puo' dare una versione vecchia
  if (r.status === 404) throw new Error("manca");
  if (!r.ok) throw new Error("http " + r.status);
  const j = await r.json();
  if (!j.config || !Array.isArray(j.config.premi)) throw new Error("dati");
  return j;
}
async function leggiProdotti(){
  try{
    const j = await (await fetch("data/catalogo.json?t=" + Date.now(), {cache: "no-store"})).json();
    catalogo = (j.products || []).filter(p => p.type === "simple").map(p => ({id: p.id, nome: p.name, foto: (p.imgs && p.imgs[0] && p.imgs[0].src) || ""})).sort((a, b) => a.nome.localeCompare(b.nome));
  }catch(e){ catalogo = []; }
  const dl = document.body.appendChild(Object.assign(document.createElement("datalist"), {id: "prodList"}));
  dl.innerHTML = catalogo.map(p => `<option value="${esc(p.nome)}">`).join("");
}
const prodotto = id => { const x = sito.prodotti[id]; return x ? {id: Number(id), nome: x.nome, foto: x.foto} : catalogo.find(p => p.id === Number(id)); };
const usati = id => Number((sito.usati || {})[id] || 0);

function metti(j){
  sito = j; foto = {}; aperto = null; sporca = false;
  c = JSON.parse(JSON.stringify(j.config));
  c.premi.forEach(p => {
    p.rimasti = p.disponibili === null ? "" : Math.max(0, p.disponibili - usati(p.id));
    p.autoT = !p.nome || p.nome === titoloAuto(p);
    p.autoD = !p.descrizione || p.descrizione === descrAuto(p);
  });
  $("fEuro").value = scrivi(c.regola.euro); $("fPunti").value = c.regola.punti;
  SPUNTE.forEach(k => $("r_" + k).checked = !!c[k]);
  Object.keys(NUMERI).forEach(k => $("r_" + k).value = scrivi(c[k]));
  $("r_recupero_dal").value = c.recupero_dal;
  const m = $("p_molt"), v = String(c.promo.moltiplicatore);
  if (![...m.options].some(o => o.value === v)) m.add(new Option(scrivi(v) + " volte", v));
  m.value = v; $("p_testo").value = c.promo.testo; $("p_dal").value = c.promo.dal; $("p_al").value = c.promo.al;
  $("attivo").checked = !!c.attivo;
  disegna();
}

// ------------------------------------------------------------ formula
const formulaOk = () => { const e = num($("fEuro").value), p = num($("fPunti").value); return e >= 1 && e <= 1000 && p >= 1 && p <= 1000 && Number.isInteger(p) ? {euro: e, punti: p} : null; };
/** 0 € = 0 punti (o caselle vuote): formula ancora da scegliere. Si può salvare solo a carta spenta. */
const formulaVuota = () => ["fEuro", "fPunti"].every(k => clean($(k).value) === "" || num($(k).value) === 0);
function punti(spesa){
  const f = formulaOk(); if (!f) return 0;
  let volte = spesa / f.euro; if ($("r_scaglioni").checked) volte = Math.floor(volte + 1e-6);
  return Math.floor(volte * f.punti + 1e-6);
}
/** Quanto bisogna spendere (in tutto) per arrivare a quei punti. */
function spesaPer(p){
  const f = formulaOk(); if (!f || !(p > 0)) return null;
  return $("r_scaglioni").checked ? Math.ceil(p / f.punti - 1e-9) * f.euro : Math.ceil(p * f.euro / f.punti - 1e-9);
}
function disegnaFormula(){
  const f = formulaOk();
  $("quick").innerHTML = PRESET.map(([e, p]) => `<button type="button" class="chip${f && f.euro === e && f.punti === p ? " on" : ""}" data-e="${e}" data-p="${p}">${e} € = ${p} ${p === 1 ? "punto" : "punti"}</button>`).join("");
  $("es").innerHTML = [15, 25, 50, 100].map(e => `<div>carrello da ${e} €<b>${f ? punti(e).toLocaleString("it-IT") : "–"}</b>punti</div>`).join("");
  $("fNota").textContent = f ? `Si conta il totale del carrello (IVA inclusa, sconti già tolti${$("r_spedizione").checked ? ", con la spedizione" : ", senza la spedizione"}), non i singoli prodotti.` : formulaVuota() ? "La formula è ancora da scegliere: scrivi i tuoi due numeri oppure tocca uno degli esempi. Finché resta 0 la carta non si può accendere." : "Scrivi due numeri: gli euro (da 1 a 1000) e i punti (numero intero da 1 a 1000).";
  $("scEs").textContent = f ? `Con ${euro(f.euro * 2.5)} € di spesa: se è acceso ${2 * f.punti} punti, se è spento ${Math.floor(2.5 * f.punti)} punti.` : "";
}

// ------------------------------------------------------------ testi proposti
function titoloAuto(p){
  const v = num(p.valore);
  if (p.tipo === "buono") return v > 0 ? `Buono sconto ${euro(v)} €` : "";
  if (p.tipo === "percentuale") return v > 0 ? `Sconto del ${euro(v)}%` : "";
  if (p.tipo === "carta") return v > 0 ? `Carta regalo ${euro(v)} €` : "";
  if (p.tipo === "spedizione") return "Spedizione gratuita";
  if (p.tipo === "prodotto") { const x = sito && prodotto(p.prodotto_id); return x ? clean(x.nome).slice(0, 60) : ""; }
  return "";
}
function descrAuto(p){
  const v = num(p.valore), m = num(p.spesa_minima), min = m > 0 ? ` (spesa minima ${euro(m)} €)` : "";
  if (p.tipo === "buono") return v > 0 ? `${euro(v)} € di sconto sul tuo prossimo ordine${min}.` : "";
  if (p.tipo === "percentuale") return v > 0 ? `${euro(v)}% di sconto sul tuo prossimo ordine${min}.` : "";
  if (p.tipo === "carta") return v > 0 ? `Un codice da ${euro(v)} € da usare o da regalare a chi vuoi tu.` : "";
  if (p.tipo === "spedizione") return "Il tuo prossimo ordine ti arriva senza spese di spedizione.";
  if (p.tipo === "prodotto") return "Lo ricevi in omaggio nel tuo prossimo ordine.";
  return "";
}
const fotoDi = p => foto[p.id]?.url || p.foto || (p.tipo === "prodotto" && prodotto(p.prodotto_id)?.foto) || "";
const quadro = p => { const f = fotoDi(p); return f ? `<img class="ph" src="${esc(f)}" alt="">` : `<span class="ph" aria-hidden="true">${TIPI[p.tipo].icona}</span>`; };

// ------------------------------------------------------------ premi
function aiutoPunti(p){
  const s = spesaPer(num(p.punti)); if (!s) return num(p.punti) > 0 ? "Quando scegli la formula (punto 1), qui vedi quanto deve spendere un cliente per averlo." : "Scrivi quanti punti servono.";
  const v = num(p.valore), base = `Per averlo un cliente deve spendere circa ${euro(s)} € in tutto.`;
  return (p.tipo === "buono" || p.tipo === "carta") && v > 0 ? `${base} Gli restituisci ${euro(v)} €, cioè il ${(v / s * 100).toLocaleString("it-IT", {maximumFractionDigits: 1})}% di quello che ha speso.` : base;
}
function cambiato(p){
  const o = sito.config.premi.find(x => x.id === p.id);
  if (!o || foto[p.id]) return true;
  const n = pulito(p);
  return Object.keys(n).some(k => n[k] !== o[k]);
}
function campi(p){
  const serve = (k, l, h, mode = "decimal") => `<div><label>${l}</label><input type="text" inputmode="${mode}" data-k="${k}" value="${esc(scrivi(p[k]))}">${h ? `<div class="hint">${h}</div>` : ""}</div>`;
  let h = "";
  if (p.tipo === "buono") h = serve("valore", "Valore del buono, in €", "") + serve("spesa_minima", "Spesa minima, in €", "0 = nessun minimo");
  if (p.tipo === "percentuale") h = serve("valore", "Sconto, in %", "da 1 a 100") + serve("spesa_minima", "Spesa minima, in €", "0 = nessun minimo");
  if (p.tipo === "carta") h = serve("valore", "Valore della carta, in €", "Vale un anno, per un solo ordine.");
  if (p.tipo === "prodotto") h = `<div style="grid-column:1/-1"><label>Quale prodotto?</label><input type="text" data-k="prod" list="prodList" value="${esc(prodotto(p.prodotto_id)?.nome || "")}" placeholder="Inizia a scrivere il nome e scegli dall'elenco"><div class="hint" data-r="prod"></div></div>`;
  return h ? `<div class="two">${h}</div>` : "";
}
function disegnaPremi(){
  const box = $("premi"); box.innerHTML = "";
  if (!c.premi.length) box.innerHTML = `<p class="hint">Il catalogo è vuoto: aggiungi il primo premio.</p>`;
  c.premi.forEach(p => {
    const el = document.createElement("div"), su = aperto === p.id;
    el.className = "ed" + (cambiato(p) ? " changed" : "") + (p.attivo ? "" : " off"); el.dataset.id = p.id;
    el.innerHTML = `<button type="button" class="head" data-a="apri" aria-expanded="${su}">${quadro(p)}<span class="t"><b>${legato(p.nome) || "Premio senza titolo"}</b><span>${TIPI[p.tipo].nome} · ${esc(p.punti || "?")} punti${p.attivo ? "" : " · nascosto"}</span></span><span class="go"><span>${su ? "Chiudi" : "Modifica"}</span> ${su ? "▲" : "▼"}</span></button>`
      + (su ? `<div class="body">
        <label>Tipo di premio</label><select data-k="tipo">${Object.entries(TIPI).map(([k, t]) => `<option value="${k}"${k === p.tipo ? " selected" : ""}>${t.nome}</option>`).join("")}</select>
        <div class="hint">${TIPI[p.tipo].spiega}</div>
        ${campi(p)}
        <div class="two"><div><label>Punti che servono</label><input type="text" inputmode="numeric" data-k="punti" maxlength="6" value="${esc(p.punti)}"></div>
          <div><label>Quanti ne restano? <span class="hint">vuoto = senza limite</span></label><input type="text" inputmode="numeric" data-k="rimasti" maxlength="5" value="${esc(p.rimasti)}"></div></div>
        <p class="aiuto" data-r="aiuto">${esc(aiutoPunti(p))}</p>
        <label>Titolo</label><input type="text" data-k="nome" maxlength="60" value="${esc(p.nome)}">
        <label>Descrizione <span class="hint">puoi lasciarla vuota</span></label><textarea data-k="descrizione" maxlength="300">${esc(p.descrizione)}</textarea>
        <div class="ed-photo">${quadro(p)}<div class="pb"><input type="file" accept="image/jpeg,image/png,image/webp" hidden>
          <button class="btn alt small" data-a="foto" type="button">${fotoDi(p) ? "Cambia la foto" : "Scegli una foto"}</button>
          ${foto[p.id] ? `<button class="btn alt small" data-a="annulla" type="button">Annulla la foto nuova</button>` : p.foto ? `<button class="btn alt small" data-a="togli" type="button">Togli la foto</button>` : ""}
          <span class="hint">${foto[p.id] ? "Foto nuova: " + esc(foto[p.id].nome) : p.tipo === "prodotto" && !p.foto ? "Si usa la foto del prodotto." : p.foto ? "Si usa quella di adesso." : "Senza foto si vede un simbolo dorato."}</span></div></div>
        <div class="foot"><label class="inline" style="margin:0"><input type="checkbox" data-k="attivo" ${p.attivo ? "checked" : ""}><span>Visibile nel catalogo</span></label>
          <button class="btn alt small" data-a="elimina" type="button">Elimina</button></div></div>` : "");
    box.appendChild(el);
  });
  $("add").disabled = c.premi.length >= MAX_PREMI;
}
function disegnaAnteprima(){
  const v = c.premi.filter(p => p.attivo).sort((a, b) => (num(a.punti) || 0) - (num(b.punti) || 0));
  $("pv").innerHTML = v.map(p => { const f = fotoDi(p), n = p.rimasti === "" ? null : num(p.rimasti);
    return `<div class="g"><div class="im">${f ? `<img src="${esc(f)}" alt="">` : TIPI[p.tipo].icona}<em>${p.tipo === "spedizione" ? "Spedizione" : TIPI[p.tipo].nome}</em></div><div class="bd"><b>${legato(p.nome) || "…"}</b><p>${legato(p.descrizione)}</p><i>${(num(p.punti) || 0).toLocaleString("it-IT")} MyNailsPoint</i>${n === null ? "" : `<span class="hint">${n ? (n === 1 ? "ultimo pezzo" : "ne restano " + n) : "esaurito"}</span>`}</div></div>`; }).join("");
  const nas = c.premi.length - v.length;
  $("pvNote").textContent = v.length ? `${v.length} ${v.length === 1 ? "premio visibile" : "premi visibili"}${nas ? `, ${nas} ${nas === 1 ? "nascosto" : "nascosti"}` : ""}. Ogni cliente vede anche quanti punti gli mancano e il bottone «Riscatta».` : "Nessun premio visibile: aggiungine almeno uno prima di accendere la carta.";
}
function disegnaStato(){
  const on = sito.config.attivo;
  $("stato").className = "stato" + (on ? " on" : "");
  $("stato").lastElementChild.textContent = on ? `Sul sito la carta è accesa dal ${giorno(sito.config.data_avvio)}.` : "Sul sito la carta è spenta: i clienti non vedono ancora niente.";
  const dal = $("r_recupero_dal").value;
  $("attivoNota").textContent = !on && dal ? `Quando la accendi, chi ha un account trova subito i punti degli ordini completati dal ${giorno(dal)}, calcolati con la formula qui sopra. Gli ordini annullati o rimborsati non contano.`
    : on ? "Se togli la spunta e pubblichi, i clienti non vedono più la carta. I loro punti non si perdono." : "";
  const promo = $("p_molt").value !== "1";
  document.querySelectorAll(".promo").forEach(e => e.hidden = !promo);
}
function disegna(){ disegnaFormula(); disegnaPremi(); disegnaAnteprima(); disegnaStato(); }

$("quick").onclick = ev => { const b = ev.target.closest("[data-e]"); if (!b) return; $("fEuro").value = b.dataset.e; $("fPunti").value = b.dataset.p; sporca = true; disegna(); };
["fEuro", "fPunti"].forEach(k => $(k).addEventListener("input", () => { disegnaFormula(); const a = document.querySelector('[data-r="aiuto"]'), p = c.premi.find(x => x.id === aperto); if (a && p) a.textContent = aiutoPunti(p); }));
["r_scaglioni", "r_spedizione", "r_recupero_dal", "p_molt"].forEach(k => $(k).addEventListener("change", () => { disegnaFormula(); disegnaStato(); }));

$("tipi").innerHTML = Object.entries(TIPI).map(([k, t]) => `<button type="button" data-t="${k}"><b>${t.icona} ${t.nome}</b><span>${t.spiega}</span></button>`).join("");
$("add").onclick = () => { $("scelta").hidden = !$("scelta").hidden; if (!$("scelta").hidden) $("scelta").scrollIntoView({behavior: "smooth", block: "nearest"}); };
$("tipi").onclick = ev => {
  const b = ev.target.closest("[data-t]"); if (!b) return;
  const p = {id: "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), nome: "", descrizione: "", tipo: b.dataset.t, punti: "", valore: "", spesa_minima: 0, prodotto_id: 0, foto: "", attivo: true, disponibili: null, rimasti: "", autoT: true, autoD: true};
  p.nome = titoloAuto(p); p.descrizione = descrAuto(p);
  c.premi.push(p); aperto = p.id; sporca = true; $("scelta").hidden = true;
  disegnaPremi(); disegnaAnteprima();
  const el = $("premi").lastElementChild; el.scrollIntoView({behavior: "smooth", block: "start"}); (el.querySelector('.two input') || el.querySelector("input")).focus({preventScroll: true});
};

function suggerisci(p, el){
  if (p.autoT){ p.nome = titoloAuto(p); const i = el.querySelector('[data-k="nome"]'); if (i) i.value = p.nome; }
  if (p.autoD){ p.descrizione = descrAuto(p); const i = el.querySelector('[data-k="descrizione"]'); if (i) i.value = p.descrizione; }
}
$("premi").addEventListener("input", ev => {
  const k = ev.target.dataset.k, el = ev.target.closest(".ed"); if (!k || !el || k === "tipo" || k === "attivo") return;
  const p = c.premi.find(x => x.id === el.dataset.id);
  if (k === "nome"){ p.nome = ev.target.value; p.autoT = !p.nome; }
  else if (k === "descrizione"){ p.descrizione = ev.target.value; p.autoD = false; }
  else if (k === "prod"){
    const x = catalogo.find(q => norm(q.nome) === norm(ev.target.value)), r = el.querySelector('[data-r="prod"]');
    p.prodotto_id = x ? x.id : 0; r.textContent = x ? "✓ Trovato" : "Scegli un prodotto dall'elenco che compare mentre scrivi.";
    suggerisci(p, el); if (x) el.querySelectorAll(".ph").forEach(q => q.outerHTML = quadro(p));
  } else { p[k] = ev.target.value; suggerisci(p, el); }
  el.querySelector(".head b").textContent = p.nome || "Premio senza titolo";
  el.querySelector(".head .t span").textContent = `${TIPI[p.tipo].nome} · ${p.punti || "?"} punti${p.attivo ? "" : " · nascosto"}`;
  el.querySelector('[data-r="aiuto"]').textContent = aiutoPunti(p);
  el.classList.toggle("changed", cambiato(p));
  disegnaAnteprima();
});
$("premi").addEventListener("change", ev => {
  const k = ev.target.dataset.k, el = ev.target.closest(".ed"); if (!el || (k !== "tipo" && k !== "attivo")) return;
  const p = c.premi.find(x => x.id === el.dataset.id); sporca = true;
  if (k === "attivo") p.attivo = ev.target.checked;
  else { p.tipo = ev.target.value; if (p.autoT) p.nome = titoloAuto(p); if (p.autoD) p.descrizione = descrAuto(p); }
  disegnaPremi(); disegnaAnteprima();
});
$("premi").addEventListener("click", ev => {
  const b = ev.target.closest("[data-a]"); if (!b) return;
  const el = b.closest(".ed"), p = c.premi.find(x => x.id === el.dataset.id), a = b.dataset.a;
  if (a === "apri"){ aperto = aperto === p.id ? null : p.id; disegnaPremi(); return; }
  if (a === "elimina"){ if (!confirm(`Vuoi eliminare «${p.nome || "questo premio"}» dal catalogo?\n\nChi l'ha già riscattato può usarlo lo stesso. Se vuoi solo nasconderlo per un po', togli la spunta «Visibile nel catalogo».`)) return; c.premi = c.premi.filter(x => x !== p); delete foto[p.id]; }
  else if (a === "annulla") delete foto[p.id];
  else if (a === "togli") p.foto = "";
  else if (a === "foto"){
    const inp = el.querySelector("input[type=file]");
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      try{
        const r = await riduci(f);
        if (r.w < MIN_FOTO){ alert(`Questa foto è troppo piccola (${r.w} px di larghezza). Scegline una di almeno ${MIN_FOTO} px.`); return; }
        foto[p.id] = {url: r.url, nome: f.name}; sporca = true; disegnaPremi(); disegnaAnteprima();
      }catch(e){ alert("Non riesco ad aprire questa foto. Prova con un'altra (JPG o PNG)."); }
    };
    inp.click(); return;
  }
  sporca = true; disegnaPremi(); disegnaAnteprima();
});
/** Foto ridotta nel telefono: massimo 900 px, JPEG, trasparenze su fondo bianco. */
function riduci(file, maxW = 900, q = .84){
  return new Promise((res, rej) => { const fr = new FileReader(); fr.onerror = rej;
    fr.onload = () => { const im = new Image(); im.onerror = rej;
      im.onload = () => { const sc = Math.min(1, maxW / Math.max(im.width, im.height * .75)), k = document.createElement("canvas");
        k.width = Math.round(im.width * sc); k.height = Math.round(im.height * sc);
        const g = k.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, k.width, k.height); g.drawImage(im, 0, 0, k.width, k.height);
        res({url: k.toDataURL("image/jpeg", q), w: Math.min(im.width, k.width)}); };
      im.src = fr.result; }; fr.readAsDataURL(file); });
}

["fEuro", "fPunti"].forEach(k => $(k).addEventListener("focus", () => $(k).select()));

// ------------------------------------------------------------ invio
function pulito(p){
  const euroSi = p.tipo === "buono" || p.tipo === "percentuale", valore = euroSi || p.tipo === "carta" ? num(p.valore) : 0;
  return {id: p.id, nome: clean(p.nome), descrizione: clean(p.descrizione), tipo: p.tipo, punti: num(p.punti), valore, spesa_minima: euroSi ? (clean(p.spesa_minima) === "" ? 0 : num(p.spesa_minima)) : 0,
          prodotto_id: p.tipo === "prodotto" ? Number(p.prodotto_id) : 0, foto: foto[p.id] ? "" : p.foto, attivo: !!p.attivo, disponibili: clean(p.rimasti) === "" ? null : num(p.rimasti) + usati(p.id)};
}
function richiesta(){
  const f = formulaOk(), out = {attivo: $("attivo").checked, regola: f || {euro: 0, punti: 0}};
  SPUNTE.forEach(k => out[k] = $("r_" + k).checked);
  Object.keys(NUMERI).forEach(k => out[k] = num($("r_" + k).value || "0"));
  out.recupero_dal = $("r_recupero_dal").value;
  const m = Number($("p_molt").value);
  out.promo = m > 1 ? {moltiplicatore: m, dal: $("p_dal").value, al: $("p_al").value, testo: clean($("p_testo").value)} : {moltiplicatore: 1, dal: "", al: "", testo: ""};
  out.premi = c.premi.map(pulito);
  return {action: "publish", base: sito.config.aggiornato || "", config: out, images: Object.entries(foto).map(([id, x]) => ({premio: id, image_base64: x.url.split(",")[1], image_mime: "image/jpeg"}))};
}
function problemi(r){
  const x = r.config, e = [], intero = v => Number.isInteger(v);
  if (!x.regola.euro && !formulaVuota()) e.push("La formula non è completa: scrivi gli euro di spesa e i punti.");
  else if (!x.regola.euro && x.attivo) e.push("Per accendere la carta scegli prima la formula al punto 1: quanti euro di spesa e quanti punti.");
  for (const [k, [min, max, nome]] of Object.entries(NUMERI)) if (!(x[k] >= min && x[k] <= max) || (k !== "ordine_minimo" && !intero(x[k]))) e.push(`${nome}: scrivi un numero da ${min} a ${max}.`);
  if (x.promo.moltiplicatore > 1 && (!x.promo.dal || !x.promo.al)) e.push("Punti moltiplicati: scegli il giorno di inizio e quello di fine.");
  else if (x.promo.al < x.promo.dal) e.push("Punti moltiplicati: il giorno di fine è prima di quello di inizio.");
  if (r.images.length > MAX_FOTO_NUOVE) e.push(`Hai messo ${r.images.length} foto nuove: pubblicane al massimo ${MAX_FOTO_NUOVE} per volta.`);
  if (x.attivo && !x.premi.some(p => p.attivo)) e.push("Per accendere la carta serve almeno un premio visibile nel catalogo.");
  x.premi.forEach((p, i) => {
    const n = p.nome ? `«${p.nome}»` : `Premio ${i + 1}`;
    if (!p.nome) e.push(`${n}: manca il titolo.`);
    if (!(p.punti >= 1 && p.punti <= 100000 && intero(p.punti))) e.push(`${n}: scrivi quanti punti servono (numero intero).`);
    if ((p.tipo === "buono" || p.tipo === "carta") && !(p.valore >= 1 && p.valore <= 500)) e.push(`${n}: il valore deve essere fra 1 e 500 €.`);
    if (p.tipo === "percentuale" && !(p.valore >= 1 && p.valore <= 100)) e.push(`${n}: lo sconto deve essere fra 1 e 100%.`);
    if (!(p.spesa_minima >= 0 && p.spesa_minima <= 1000)) e.push(`${n}: controlla la spesa minima.`);
    else if (p.tipo === "buono" && p.spesa_minima > 0 && p.spesa_minima < p.valore) e.push(`${n}: la spesa minima deve essere almeno ${euro(p.valore)} €, come il buono.`);
    if (p.tipo === "prodotto" && !p.prodotto_id) e.push(`${n}: scegli il prodotto dall'elenco.`);
    if (p.disponibili !== null && !(p.disponibili >= 0 && p.disponibili <= 10000 && intero(p.disponibili))) e.push(`${n}: controlla quanti pezzi restano.`);
  });
  return e;
}
const PROPRI = ["data_avvio", "aggiornato", "aggiornato_da"];
const forma = x => MNP._canon(Object.fromEntries(Object.entries(x).filter(([k]) => !PROPRI.includes(k))));

function dillo(tipo, testo){ const m = $("msg"); m.className = "msg " + tipo; m.textContent = testo; if (tipo) m.scrollIntoView({behavior: "smooth", block: "nearest"}); }
function blocca(on){ ["publish", "restore"].forEach(k => $(k).disabled = on); }
async function invia(fedelta){
  let p;
  try{ p = await MNP.buildPayload({category: "home", product_id: "fedelta", status: "custom", fedelta}, fedelta); }
  catch(e){ dillo("err", "La sessione è scaduta: torna al menu e accedi di nuovo."); return null; }
  return MNP.post(p);
}
/** Aspetta che sul sito cambi la versione della carta. */
async function aspetta(base, ms = 180000){
  const t0 = Date.now();
  while (Date.now() - t0 < ms){
    await new Promise(r => setTimeout(r, 6000));
    try{ const j = await leggi(); if ((j.config.aggiornato || "") !== base) return j; }catch(e){}
  }
  return null;
}
async function conta(){
  const r = await MNP.countAction();
  if (r.closed){ alert("Hai fatto " + r.max + " modifiche: per sicurezza la sessione è finita. Rifai l'accesso per continuare."); location.replace("index.html?msg=limite"); }
}

$("publish").onclick = async () => {
  const r = richiesta(), e = problemi(r);
  if (e.length){ dillo("err", e.join("\n")); return; }
  if (!r.images.length && forma(r.config) === forma(sito.config)){ dillo("ok", "Non hai cambiato niente: il sito è già così."); return; }
  const f = r.config.regola, accende = r.config.attivo && !sito.config.attivo, dal = r.config.recupero_dal;
  if (!confirm(`${accende ? "Vuoi ACCENDERE la carta punti?" : sito.config.attivo && !r.config.attivo ? "Vuoi SPEGNERE la carta punti?" : "Vuoi pubblicare queste modifiche?"}\n\nFormula: ${f.euro ? `ogni ${euro(f.euro)} € di spesa = ${f.punti} punti` : "ancora da scegliere"}\nPremi visibili: ${r.config.premi.filter(p => p.attivo).length}`
    + (accende && dal ? `\n\nI clienti con un account riceveranno subito i punti degli ordini completati dal ${giorno(dal)} con QUESTA formula. Dopo, cambiare la formula non cambia i punti già dati.` : ""))) return;
  blocca(true); dillo("wait", "Sto inviando… non chiudere la pagina.");
  const ok = await invia(r);
  if (!ok){ if (ok === false) dillo("err", "Non sono riuscito a inviare. Controlla internet e riprova."); blocca(false); return; }
  dillo("wait", "Inviato! Sto aspettando che il sito si aggiorni (anche un paio di minuti)…");
  const j = await aspetta(r.base);
  if (j){ metti(j); dillo("ok", `✅ Fatto! ${j.config.attivo ? "La carta punti è accesa e il catalogo è aggiornato." : "Le modifiche sono salvate. La carta è spenta: i clienti non vedono ancora niente."}`); blocca(false); await conta(); return; }
  dillo("wait", "La richiesta è stata inviata ed è al sicuro in coda, ma non vedo ancora la modifica sul sito. NON serve rifarla: riapri questa pagina tra qualche minuto. Se non è cambiato niente, avvisa Marco.");
  blocca(false);
};
$("restore").onclick = async () => {
  if (!confirm("Vuoi rimettere la carta punti com'era prima dell'ultima modifica?\n\nTornano indietro formula, regole e catalogo. I punti dei clienti non si toccano.")) return;
  blocca(true); dillo("wait", "Sto inviando la richiesta…");
  const ok = await invia({action: "restore"});
  if (!ok){ if (ok === false) dillo("err", "Non sono riuscito a inviare. Riprova."); blocca(false); return; }
  dillo("wait", "Richiesta inviata: aspetto che il sito torni com'era…");
  const j = await aspetta(sito.config.aggiornato || "", 120000);
  if (j){ metti(j); dillo("ok", "✅ Fatto: la carta punti è tornata alla versione di prima."); await conta(); }
  else dillo("wait", "Richiesta inviata. Se tra qualche minuto non cambia niente, non c'era una versione precedente da rimettere.");
  blocca(false);
};

// ------------------------------------------------------------ avvio
document.addEventListener("input", () => { sporca = true; });
addEventListener("beforeunload", e => { if (sporca) { e.preventDefault(); e.returnValue = ""; } });
(async () => {
  blocca(true);
  try{ const [j] = await Promise.all([leggi(), leggiProdotti()]); metti(j); blocca(false); }
  catch(e){
    $("stato").lastElementChild.textContent = e.message === "manca" ? "La carta punti non è ancora installata sul sito: avvisa Marco." : "Non riesco a leggere la carta dal sito. Ricarica la pagina (se continua, avvisa Marco).";
    document.querySelectorAll(".step").forEach(s => s.hidden = true);
  }
})();
