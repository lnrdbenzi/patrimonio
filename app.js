'use strict';
/* Patrimonio — proiezione di conti, spese e riserva. */

const APP_VERSION = '1.42.1';
const CACHE_KEY = 'patrimonio_app_v1';
const LOCAL_FLAG = 'patrimonio_solo_locale';
const LOCAL_BACKUP = 'patrimonio_backup_locale';
const LIMITE_FUTURO = '2030-12';

/* =========================================================
   Utilità
   ========================================================= */
const MESI  = ['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'];
const MESIL = ['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'];
const TIPI  = {operativo:'Operativo', riserva:'Riserva', investito:'Investito', buoni:'Buoni pasto', previdenza:'Previdenza'};
const $  = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const clone = o => JSON.parse(JSON.stringify(o));
const clamp = (v,a,b) => Math.min(b, Math.max(a, v));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const FMT0 = (() => {
  try { return new Intl.NumberFormat('it-IT', {maximumFractionDigits:0, useGrouping:'always'}); }
  catch(e){ return new Intl.NumberFormat('it-IT', {maximumFractionDigits:0}); }
})();
function eur(n){ const r = Math.round(Number(n) || 0); return FMT0.format(r === 0 ? 0 : r); }
function num(v){
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  let s = String(v ?? '').trim().replace(/\s/g,'').replace(/€/g,'');
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g,'').replace(',','.');
  else s = s.replace(',','.');
  const x = parseFloat(s);
  return isFinite(x) ? x : 0;
}
function fmtIn(v, vuotoSeZero){
  const x = Math.round(num(v) * 100) / 100;
  if (x === 0 && vuotoSeZero) return '';
  return String(x).replace('.', ',');
}
const okMese = s => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
function chiave(y,m){ return y + '-' + String(m).padStart(2,'0'); }
function shift(k,n){ const [y,m] = k.split('-').map(Number); const d = new Date(y, m-1+n, 1); return chiave(d.getFullYear(), d.getMonth()+1); }
function meseOggi(){ const d = new Date(); return chiave(d.getFullYear(), d.getMonth()+1); }
function giorniMese(y,m){ return new Date(y, m, 0).getDate(); }
function labMese(k){ if(!okMese(k)) return ''; const [y,m] = k.split('-').map(Number); return MESIL[m-1] + ' ' + y; }
function labBreve(k){ if(!okMese(k)) return ''; const [y,m] = k.split('-').map(Number); return MESI[m-1] + ' ' + String(y).slice(2); }
function labMedio(k){ if(!okMese(k)) return ''; const [y,m] = k.split('-').map(Number); return MESI[m-1] + ' ' + y; }
function mesiDa(s,k){
  const [y,m] = s.split('-').map(Number), out = [];
  for (let i=0; i<k; i++){
    const d = new Date(y, m-1+i, 1);
    out.push({key:chiave(d.getFullYear(), d.getMonth()+1), lab:MESI[d.getMonth()]+' '+String(d.getFullYear()).slice(2),
              lab2:MESIL[d.getMonth()]+' '+d.getFullYear(), y:d.getFullYear(), m:d.getMonth()+1});
  }
  return out;
}
function nMesi(a,b){
  const [y1,m1] = a.split('-').map(Number), [y2,m2] = b.split('-').map(Number);
  return clamp((y2-y1)*12 + (m2-m1) + 1, 1, 72);
}
function feriale(y,m,g){
  const N = giorniMese(y,m);
  const d = new Date(y, m-1, clamp(Math.round(g)||1, 1, N));
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate()+1);
  return d.getMonth() === m-1 ? d.getDate() : N;
}
function fmtDataOra(iso){
  try { const d = new Date(iso); return d.toLocaleDateString('it-IT',{day:'numeric',month:'short',year:'numeric'}) + ', ' + d.toLocaleTimeString('it-IT',{hour:'2-digit',minute:'2-digit'}); }
  catch(e){ return String(iso); }
}

/* =========================================================
   Dati
   ========================================================= */
const DEFAULT = {
  conti: [
    {n:'Conto corrente', v:0, t:'operativo'},
    {n:'Conto deposito', v:0, t:'riserva'},
    {n:'Investimenti',   v:0, t:'investito'}
  ],
  inMens:0, outMens:0, savMens:0, savDa:'', savA:'',
  cc:true, plafCC:0, gCC:10, gStip:2,
  reb:false, rebDa:'', soglia:1000,
  rolling:true, nVista:12, start:'', end:'',
  autoRitmo:true, mediaMesi:3,
  gStart:1, ccm:{}, snap:{}, chiusure:{}, parziali:{}, snapInv:[], pacStoria:[], scost:[],
  rics:[], movs:[], autoNo:[], m13:true, m13m:12, m13g:15, m14:true, m14m:6, m14g:27,
  tema:'scuro', rendOn:false, rend:4, saveback:11, invVista:'conti'
};

function normalizza(o){
  const src = (o && typeof o === 'object' && !Array.isArray(o)) ? clone(o) : {};
  const d = Object.assign(clone(DEFAULT), src);
  for (const k of ['conti','rics','movs','snapInv','pacStoria','scost']) if (!Array.isArray(d[k])) d[k] = [];
  d.snapInv = d.snapInv.filter(s => s && /^\d{4}-\d{2}-\d{2}$/.test(s.d) && s.conti && typeof s.conti === 'object');
  d.pacStoria = d.pacStoria.filter(s => s && /^\d{4}-\d{2}-\d{2}$/.test(s.d) && s.q && typeof s.q === 'object');
  for (const k of ['snap','chiusure','ccm','parziali']) if (!d[k] || typeof d[k] !== 'object' || Array.isArray(d[k])) d[k] = {};
  d.conti = d.conti.filter(c => c && typeof c === 'object').map(c => {
    const x = {n:String(c.n ?? ''), v:num(c.v), t:TIPI[c.t] ? c.t : 'operativo', id:(typeof c.id === 'string' && c.id) ? c.id : idConto()};
    if (c.r != null && c.r !== '' && isFinite(num(c.r))) x.r = clamp(num(c.r), -50, 50);
    if (typeof c.pac === 'boolean') x.pac = c.pac;
    if (num(c.pacImp) > 0) x.pacImp = Math.max(0, num(c.pacImp));
    if (['m','w','2m'].includes(c.pacFreq)) x.pacFreq = c.pacFreq;
    if (num(c.vers) > 0) x.vers = Math.max(0, num(c.vers));
    if (/^\d{4}-\d{2}-\d{2}$/.test(c.dv || '')) x.dv = c.dv;
    if (c.vRif != null && isFinite(num(c.vRif))) x.vRif = num(c.vRif);
    return x;
  });
  d.saveback = Math.max(0, num(d.saveback));
  d.autoNo = Array.isArray(d.autoNo) ? d.autoNo.filter(x => /^1[34]:\d{4}$/.test(x)) : [];
  d.m13 = d.m13 !== false; d.m14 = d.m14 !== false;
  d.m13m = clamp(Math.round(num(d.m13m)) || 12, 1, 12); d.m13g = clamp(Math.round(num(d.m13g)) || 15, 1, 31);
  d.m14m = clamp(Math.round(num(d.m14m)) || 6, 1, 12);  d.m14g = clamp(Math.round(num(d.m14g)) || 27, 1, 31);
  d.invVista = d.invVista === 'totale' ? 'totale' : 'conti';
  d.rics = d.rics.filter(r => r && typeof r === 'object').map(r => ({
    n:String(r.n ?? ''), g:clamp(num(r.g)||1, 1, 31), v:num(r.v),
    da:okMese(r.da) ? r.da : meseOggi(), a:okMese(r.a) ? r.a : shift(meseOggi(), 11)}));
  d.movs = d.movs.filter(m => m && typeof m === 'object').map(m => {
    const x = {n:String(m.n ?? ''), m:okMese(m.m) ? m.m : meseOggi(), v:num(m.v), g:clamp(num(m.g)||15, 1, 31), cc:!!m.cc};
    if (m.s === -1 || m.s === 1) x.s = m.s;
    if (m.auto === '13' || m.auto === '14') x.auto = m.auto;
    if (m.man) x.man = true;
    return x;
  });
  for (const k of ['inMens','outMens','savMens','plafCC','soglia','gCC','gStip','gStart','nVista','mediaMesi']) d[k] = num(d[k]);
  d.gStip = clamp(d.gStip || 2, 1, 31);
  d.gCC = clamp(d.gCC || 10, 1, 31);
  d.gStart = clamp(d.gStart, 0, 31);
  d.nVista = clamp(d.nVista || 12, 2, 48);
  d.mediaMesi = clamp(d.mediaMesi || 3, 1, 12);
  for (const k of ['savDa','savA','rebDa','start','end']) if (!okMese(d[k])) d[k] = '';
  d.cc = !!d.cc; d.reb = !!d.reb; d.rolling = d.rolling !== false; d.autoRitmo = d.autoRitmo !== false;
  d.tema = TEMI[d.tema] ? d.tema : 'scuro';
  d.rendOn = !!d.rendOn; d.rend = clamp(num(d.rend), -50, 50);
  for (const k of Object.keys(d.ccm)) { if (!okMese(k)) delete d.ccm[k]; else d.ccm[k] = num(d.ccm[k]); }
  // chiavi della versione artifact che qui non servono
  for (const k of ['off','filtro','filtroInit','chiuse','gPac']) delete d[k];
  return d;
}
function haDati(d){ return d.conti.some(c => num(c.v) !== 0) || d.movs.length > 0 || d.rics.length > 0; }

/* =========================================================
   Temi e lessico
   ========================================================= */
const TEMI = {
  scuro:     {nome:'Scuro',     ico:['#0f1115','#5b8def','#3ecf8e','#f2b749']},
  chiaro:    {nome:'Chiaro',    ico:['#f2f3f5','#2f6fdb','#15925b','#bf830a']},
  claudio:   {nome:'Claudio',   ico:['#f5f4ee','#c45f3e','#5d7b4c','#b0832a']},
  razionale: {nome:'Razionale', ico:['#e4d9c2','#1d1a16','#a5712a','#9b2a24']},
  zohran:    {nome:'Zohran',    ico:['#1b37c9','#ffc21a','#ffffff','#e2231a']},
  'zohran-chiaro': {nome:'Zohran chiaro', ico:['#fff8e8','#1b37c9','#e8870c','#e2231a'], lex:'zohran'},
  donald:    {nome:'Donald',    ico:['#0b0b0c','#d4af37','#f6f1e3','#f0d27c']},
  'donald-chiaro': {nome:'Donald chiaro', ico:['#f6f1e6','#a37b12','#1a1714','#c99a2e'], lex:'donald'},
  vetro:     {nome:'Vetro',     ico:['#0b1020','#7aa2ff','#5ff0b5','#c3a6ff']},
  'vetro-chiaro': {nome:'Vetro chiaro', ico:['#eef0fb','#3d63f0','#0e9d66','#7b5cf0']}
};
const LESSICO = {
  base: {
    titolo:'Patrimonio', tAnd:'Andamento', tMesi:'Mesi', tMov:'Movimenti', tConti:'Conti', tAltro:'Altro',
    hAnd:'Andamento mensile', hMese:'Dentro il mese', hInv:'Investimenti', subFine:'Saldi a fine mese', subGiorno:'Saldo giorno per giorno',
    kOp:'Operativo oggi', kRis:'Riserva oggi', kMin:'Fine mese più bassa', kRisA:'Riserva a',
    vOk:'La riserva resta intatta', vCarta:'La carta copre', vA1:'Alert 1', vA2:'Alert 2', vBust:'Vai sotto zero',
    bT:'Aggiorna i saldi di', bP:'Scrivi quanto hai sui conti oggi. Da qui calcolo quanto hai speso davvero il mese scorso e correggo il ritmo.',
    bBtn:'Aggiorna saldi', sOk:'Salvato', sSave:'Salvo…', tSaldi:'Saldi confermati', bSpesa:'− Spesa di oggi', nuova:'Nuova voce: scrivi descrizione e importo', seiQui:'sei qui',
    bPrev:'Previsione', bCons:'Consuntivo', nonSo:'non lo so'
  },
  claudio: {
    hAnd:'Come va, mese per mese', hMese:'Uno sguardo dentro il mese', hInv:'I tuoi investimenti',
    kOp:'Disponibile oggi', kRis:'Riserva', kMin:'Il fine mese più stretto',
    vOk:'Bene: la riserva resta intatta', vCarta:'La carta, con calma, copre', vA1:'Un punto da guardare', vA2:'Un punto delicato', vBust:'Qui si va sotto zero',
    bT:'Un momento per i saldi di', bP:"Dimmi quanto c'è sui conti oggi: lo confronto con quello che avevo previsto e aggiusto il ritmo, senza fretta.",
    bBtn:'Aggiorniamo i saldi', sOk:'Al sicuro', tSaldi:'Fatto: saldi aggiornati', nonSo:'ancora non so'
  },
  razionale: {
    titolo:'Il Patrimonio', tAnd:'Il Corso', tMesi:'Le Lune', tMov:'I Flussi', tConti:'Gli Erari', tAltro:"L'Oltre",
    hAnd:'Il corso delle lune', hMese:'Entro la luna', hInv:'Le messi',
    kOp:'Erario vivo', kRis:'Tesoro serbato', kMin:"L'abisso del mese", kRisA:'Il tesoro a',
    vOk:'Il tesoro serbato permane intatto, saldo come travertino', vCarta:'Il credito sorregge', vA1:'Primo presagio', vA2:'Secondo presagio', vBust:'Precipiti oltre lo zero',
    bT:'Rendi conto degli erari di', bP:'Scolpisci i saldi del giorno: misurerò il vero dispendio della luna trascorsa e ne correggerò il passo.',
    bBtn:'Scolpisci i saldi', sOk:'Inciso', sSave:'Incido…', tSaldi:'Saldi scolpiti nella pietra', bSpesa:'− Dispendio odierno', nuova:'Nuovo dispendio: nominalo e pesalo', seiQui:'voi siete qui',
    bPrev:'Gli auspici', bCons:'Gli annali', nonSo:'ignoto'
  },
  zohran: {
    tAnd:'Trend', hAnd:'Il trend', hMese:'Zoom sul mese', hInv:'Investimenti, stonks',
    kOp:'Cash ora', kRis:'Riserva', kMin:'Il mese più tirato',
    vOk:'Riserva intatta, tutto sotto controllo', vCarta:'La carta ti para', vA1:'Occhio', vA2:'Red flag', vBust:'Sotto zero, non ci siamo',
    bT:'Check dei saldi di', bP:'Due minuti: metti i saldi di oggi e ricalibro il ritmo. Facile.',
    tSaldi:'Saldi aggiornati, top', bCons:'Recap', nonSo:'boh'
  },
  donald: {
    tAnd:'Numeri', tMov:'Deals',
    hAnd:'Numeri incredibili', hMese:'Il mese, giorno per giorno', hInv:'Investimenti fantastici',
    kOp:'Liquidità', kRis:"Riserva d'oro", kMin:'Il mese più duro',
    vOk:'Riserva intatta. Gestione perfetta, la migliore', vCarta:'La carta copre, grande deal:', vA1:'Problema', vA2:'Problema serio', vBust:'Disastro totale, sotto zero',
    bT:'Tempo di contare i soldi di', bP:'Saldi di oggi, subito. Numeri veri: nessuno li conta meglio.',
    bBtn:'Contiamo i soldi', sOk:'Salvato. Perfetto', tSaldi:'Saldi confermati. Tremendo.', bPrev:'Previsioni', bCons:'I record', nonSo:'nessuno lo sa'
  }
};
/* temi soldi */
TEMI.dollaro = {nome:'Dollaro', ico:['#244b33','#efeedd','#9a7428','#2f6b45']};
TEMI.euro = {nome:'Euro', ico:['#d9982f','#fffaf0','#2f5fa8','#9a5f22']};
LESSICO.dollaro = {
  titolo:'Patrimonio', tAnd:'Andamento', tMesi:'Mesi', tMov:'Movimenti', tConti:'Conti', tAltro:'Impostazioni',
  hAnd:'Quotazione mensile', hMese:'Il mese, sportello per sportello', hInv:'Portafoglio', subFine:'Saldi a fine mese',
  kOp:'Contante', kRis:'Fondo di riserva', kMin:'Il mese più magro', kRisA:'Riserva a',
  vOk:'Riserva in cassaforte', vCarta:'Il credito copre', vA1:'Attenzione', vA2:'Allarme', vBust:'In rosso',
  bT:'Conta dei saldi di', bP:'Contante alla mano: scrivi i saldi di oggi e rivaluto il ritmo di spesa.',
  bBtn:'Conta i saldi', sOk:'Vidimato', sSave:'Vidimo…', tSaldi:'Saldi vidimati', bSpesa:'− Uscita di cassa',
  nuova:'Nuova uscita: causale e importo', seiQui:'sei qui', bPrev:'Previsione', bCons:'Libro mastro', nonSo:'non pervenuto'
};
LESSICO.euro = {
  titolo:'Patrimonio', tAnd:'Proiezione', tMesi:'Periodi', tMov:'Flussi', tConti:'Attivi', tAltro:'Impostazioni',
  hAnd:'Proiezione mensile', hMese:'Dettaglio giornaliero', hInv:'Portafoglio titoli', subFine:'Saldi a fine periodo',
  kOp:'Liquidità disponibile', kRis:'Riserva prudenziale', kMin:'Minimo di fine mese', kRisA:'Riserva a',
  vOk:'Riserva integra, stabilità garantita', vCarta:'Linea di credito attiva:', vA1:'Allerta di primo livello', vA2:'Allerta di secondo livello', vBust:'Saldo negativo: serve un intervento',
  bT:'Verifica dei saldi di', bP:'Comunica i saldi di oggi: aggiorno le proiezioni e ricalibro il ritmo di spesa.',
  bBtn:'Comunica i saldi', sOk:'Acquisito', sSave:'Acquisisco…', tSaldi:'Saldi acquisiti', bSpesa:'− Spesa odierna',
  nuova:'Nuova spesa: descrizione e importo', seiQui:'oggi', bPrev:'Proiezione', bCons:'Rendiconto', nonSo:'n.d.'
};

function T(k){ const t = TEMI[D.tema]; const l = LESSICO[(t && t.lex) || D.tema]; return (l && l[k]) || LESSICO.base[k] || k; }

function faviconTema(t){
  const c = TEMI[t].ico;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="${c[0]}"/>`
    + `<path d="M120 340 L200 270 L270 300 L392 180" fill="none" stroke="${c[1]}" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"/>`
    + `<path d="M120 372 L392 372" stroke="${c[2]}" stroke-width="18" stroke-linecap="round" opacity=".85"/>`
    + `<circle cx="392" cy="180" r="30" fill="${c[3]}"/></svg>`;
  let link = document.querySelector('link[rel="icon"]');
  if (!link){ link = document.createElement('link'); link.rel = 'icon'; document.head.appendChild(link); }
  link.type = 'image/svg+xml';
  link.href = 'data:image/svg+xml,' + encodeURIComponent(svg);
}
let temaApplicato = null;
function applicaTema(){
  const t = TEMI[D.tema] ? D.tema : 'scuro';
  document.documentElement.dataset.tema = t;
  $$('[data-t]').forEach(el => { el.textContent = T(el.dataset.t); });
  document.title = T('titolo');
  if (temaApplicato !== t){
    const m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', TEMI[t].ico[0]);
    faviconTema(t);
    temaApplicato = t;
    if (SY.stato) statoSync(SY.stato);
  }
}
function renderTemi(){
  $('#temi').innerHTML = Object.entries(TEMI).map(([k,v]) => `<button class="tema${k === D.tema ? ' on' : ''}" data-act="tema" data-v="${k}" aria-pressed="${k === D.tema}">
    <span class="sw3"><i style="background:${v.ico[0]}"></i><i style="background:${v.ico[1]}"></i><i style="background:${v.ico[3]}"></i></span><span class="tn tn-${k.replace('-chiaro','')}">${esc(v.nome)}</span></button>`).join('');
}

let D = clone(DEFAULT);

/* stato dell'interfaccia (non salvato) */
let uiOff = 0, meseSel = null, filtro = null, tabAttiva = 'andamento', zoomTipo = null, invAperto = false, movNuovo = null, contoNuovo = null;
const UI_KEY = 'patrimonio_ui';
let pieghe = {ogni:false, ric:false, mov:false, cons:false, prev:false, senzaInv:false, prevInv:false};
let densita = 'largo';
try {
  // il vecchio "compatto" è diventato "medio"
  let dz = localStorage.getItem('patrimonio_densita');
  if (dz === 'compatto' && localStorage.getItem('patrimonio_densita_v') !== '2'){ dz = 'medio'; localStorage.setItem('patrimonio_densita', dz); }
  localStorage.setItem('patrimonio_densita_v', '2');
  densita = ['medio','compatto'].includes(dz) ? dz : 'largo';
} catch(e){}
let testo = 'normale';
try { const t = localStorage.getItem('patrimonio_testo'); if (t === 'piccolo' || t === 'grande') testo = t; } catch(e){}
function fzTesto(){ return testo === 'piccolo' ? 0.9 : testo === 'grande' ? 1.13 : 1; }
function applicaDensita(){
  document.documentElement.dataset.densita = densita;
  document.documentElement.dataset.testo = testo;
  $$('[data-act="testo"]').forEach(b => b.classList.toggle('on', b.dataset.v === testo));
  $$('[data-act="densita"]').forEach(b => b.classList.toggle('on', b.dataset.v === densita));
}
try { const u = JSON.parse(localStorage.getItem(UI_KEY) || '{}'); for (const k in pieghe) if (typeof u[k] === 'boolean') pieghe[k] = u[k]; } catch(e){}
function apriPiega(k, on){
  pieghe[k] = on;
  try { localStorage.setItem(UI_KEY, JSON.stringify(pieghe)); } catch(e){}
  applicaPieghe();
}
function applicaPieghe(){
  for (const k in pieghe){
    const body = document.getElementById('fold-' + k), b = document.querySelector(`[data-act="fold"][data-f="${k}"]`);
    if (body) body.classList.toggle('hidden', !pieghe[k]);
    if (b) b.setAttribute('aria-expanded', pieghe[k]);
  }
  const haPrev = D.conti.some(c => c.t === 'previdenza'), haInv = D.conti.some(c => c.t === 'investito');
  for (const [act, vis, on] of [['prevOn', haPrev, pieghe.prev], ['prevInvOn', haPrev, pieghe.prevInv], ['invOn', haInv, !pieghe.senzaInv]]){
    const bt = $(`[data-act="${act}"]`); if (!bt) continue;
    bt.classList.toggle('hidden', !vis); bt.classList.toggle('on', on); bt.setAttribute('aria-pressed', on);
  }
  const lt = $('#legTot'); if (lt) lt.textContent = pieghe.senzaInv ? 'Totale senza investimenti' : 'Totale';
  const vp = $('#vistaPrev'), vc = $('#vistaCons');
  if (vp && vc){ vp.classList.toggle('hidden', pieghe.cons); vc.classList.toggle('hidden', !pieghe.cons); }
  $$('[data-act="mesiVista"]').forEach(b => b.classList.toggle('on', (b.dataset.v === 'cons') === pieghe.cons));
  paintSintesi();
}
function paintSintesi(){
  const set = (k, t) => { const el = document.getElementById('sint-' + k); if (el) el.textContent = pieghe[k] ? '' : t; };
  set('ogni', '+' + eur(D.inMens) + ' · −' + eur(D.outMens) + ' €');
  const att = D.rics.filter(r => statoRic(r).on);
  set('ric', att.length ? att.length + (att.length === 1 ? ' attiva' : ' attive') + ' · −' + eur(att.reduce((t, r) => t + Math.abs(num(r.v)), 0)) + ' €' : 'nessuna attiva');
  const mc = meseCorr(), qui = D.movs.filter(m => m.m === mc);
  const net = qui.reduce((t, m) => t + segno(m) * Math.abs(num(m.v)), 0);
  set('mov', labBreve(mc) + ': ' + (qui.length ? qui.length + (qui.length === 1 ? ' voce' : ' voci') + ' · ' + (net < 0 ? '−' : '+') + eur(Math.abs(net)) + ' €' : 'nessuna voce'));
}

/* =========================================================
   Motore
   ========================================================= */
function meseCorr(){ return D.rolling ? meseOggi() : (D.start || meseOggi()); }
function inizio(){ return D.rolling ? shift(meseOggi(), uiOff) : (D.start || meseOggi()); }
function fine(){
  if (D.rolling) return shift(inizio(), clamp(num(D.nVista)||12, 2, 48) - 1);
  const e = D.end || shift(inizio(), 11);
  return e < inizio() ? inizio() : e;
}
function partenza(){ const i = inizio(); return i < meseCorr() ? i : meseCorr(); }
function meseDi(mov){ return (D.cc && mov.cc) ? shift(mov.m, 1) : mov.m; }
function ricAttive(k){ return D.rics.filter(r => k >= r.da && k <= r.a); }
function sommaTipo(t){ return D.conti.filter(c => c.t === t).reduce((s,c) => s + num(c.v), 0); }
function isPac(c){ return typeof c.pac === 'boolean' ? c.pac : /^\s*TR\b|trade\s*republic/i.test(c.n || ''); }
const FREQ = {m:'mensile', w:'settimanale', '2m':'2 al mese'};
const FREQ_BREVE = {m:'/mese', w:'/sett.', '2m':' ×2/mese'};
function idConto(){ return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function isoData(dt){ return chiave(dt.getFullYear(), dt.getMonth() + 1) + '-' + String(dt.getDate()).padStart(2, '0'); }
function isoOggi(){ return isoData(new Date()); }
function labData(d){ const [y,m,g] = d.split('-').map(Number); return g + ' ' + MESI[m-1] + ' ' + String(y).slice(2); }
function giorniTra(a, b){ return Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5); }

/* rendimento reale degli investiti: saldi per conto a ogni conferma, PAC "scolpito" nel tempo */
function pacConfigOra(){
  const inv = D.conti.filter(c => c.t === 'investito'), q = {};
  if (pacPerConto()) inv.forEach(c => q[c.id] = pacMeseConto(c));
  else {
    const dest = inv.filter(isPac), verso = dest.length ? dest : inv;
    const base = verso.reduce((t,c) => t + Math.max(0, num(c.v)), 0);
    inv.forEach(c => q[c.id] = verso.includes(c) ? num(D.savMens) * (base > 0 ? Math.max(0, num(c.v)) / base : 1 / verso.length) : 0);
  }
  return {q, da:D.savDa || '', a:D.savA || '', sb:Math.max(0, num(D.saveback))};
}
function registraPac(){
  const d = isoOggi(), cfg = pacConfigOra();
  const ord = D.pacStoria.slice().sort((x,y) => x.d < y.d ? -1 : x.d > y.d ? 1 : 0), last = ord[ord.length - 1];
  if (last && JSON.stringify([last.q, last.da, last.a, last.sb]) === JSON.stringify([cfg.q, cfg.da, cfg.a, cfg.sb])) return;
  D.pacStoria = D.pacStoria.filter(s => s.d !== d);   // stesso giorno: vale l'ultima
  D.pacStoria.push({d, ...cfg});
}
function registraSnapInv(k, g){
  const d = k + '-' + String(clamp(num(g), 1, giorniMese(...k.split('-').map(Number)))).padStart(2, '0'), conti = {};
  D.conti.filter(c => c.t === 'investito').forEach(c => conti[c.id] = num(c.v));
  D.snapInv = D.snapInv.filter(s => s.d !== d);
  D.snapInv.push({d, conti});
  D.snapInv.sort((x,y) => x.d < y.d ? -1 : 1);
  registraPac();
}
function versatoTra(id, dA, dB){
  // PAC versato su un conto tra due date (escluso dA, incluso dB), con la configurazione in vigore giorno per giorno
  const recs = D.pacStoria.slice().sort((x,y) => x.d < y.d ? -1 : 1);
  let pac = 0, sb = 0;
  if (!recs.length) return {pac, sb};
  const t = new Date(dA + 'T12:00');
  for (let n = 0; n < 4000; n++){
    t.setDate(t.getDate() + 1);
    const d = isoData(t); if (d > dB) break;
    let r = recs[0]; for (const x of recs){ if (x.d <= d) r = x; else break; }
    const k = d.slice(0, 7), on = (!r.da || k >= r.da) && (!r.a || k <= r.a);
    if (on) pac += num(r.q[id]) / (365/12);
    const sbReale = d.endsWith('-01') && D.snap[k] && D.snap[k].sb != null ? num(D.snap[k].sb) : null;   // quello scritto nei saldi vince sull'impostato
    const sbG = sbReale != null ? sbReale : r.sb;
    if (d.endsWith('-01') && sbG){
      const tot = Object.values(r.q).reduce((s,v) => s + num(v), 0), n2 = Object.keys(r.q).length || 1;
      sb += sbG * (tot > 0 ? num(r.q[id]) / tot : 1 / n2);
    }
  }
  return {pac, sb};
}
function rendimento(A, B){
  const ids = Object.keys(B.conti).filter(id => A.conti[id] != null);
  const giorni = giorniTra(A.d, B.d);
  const per = ids.map(id => {
    const v0 = num(A.conti[id]), v1 = num(B.conti[id]), vt = versatoTra(id, A.d, B.d);
    const guad = v1 - v0 - vt.pac, base = v0 + vt.pac / 2;
    return {id, v0, v1, vers:vt.pac, sb:vt.sb, guad, pct:base > 0 ? guad / base : null};
  });
  const s = k => per.reduce((t,x) => t + x[k], 0);
  const v0 = s('v0'), vers = s('vers'), guad = s('guad'), base = v0 + vers / 2;
  return {giorni, per, tot:{v0, v1:s('v1'), vers, sb:s('sb'), guad, pct:base > 0 ? guad / base : null}};
}
function pctTxt2(p, giorni){
  if (p == null) return '-';
  const t = (p >= 0 ? '+' : '−') + Math.abs(p * 100).toFixed(1).replace('.', ',') + '%';
  if (giorni < 90) return t;
  const an = Math.pow(1 + p, 365 / giorni) - 1;
  return t + ' <small>(' + (an >= 0 ? '+' : '−') + Math.abs(an * 100).toFixed(1).replace('.', ',') + '%/anno)</small>';
}
function paintPerf(){
  const el = $('#invPerf'); if (!el) return;
  const S = D.snapInv;
  if (S.length < 2){
    el.innerHTML = `<h3 class="perf-h">Come sono andati</h3><p class="note" style="margin:0">${S.length ? 'Primo dato: ' + esc(labData(S[0].d)) + '. ' : ''}Si riempie dal prossimo aggiornamento dei saldi: confronto i saldi veri degli investiti con il PAC versato nel frattempo.</p>`;
    return;
  }
  const R0 = rendimento(S[0], S[S.length - 1]);
  const nome = id => { const c = D.conti.find(x => x.id === id); return c ? (c.n || 'Senza nome') : 'Conto eliminato'; };
  const sg = v => (v >= 0 ? '+' : '−') + eur(Math.abs(v));
  const righe = R0.per.map(x => `<tr><th>${esc(nome(x.id))}</th><td>${eur(x.vers)}</td><td class="${x.guad < 0 ? 'neg' : 'pos'}">${sg(x.guad)}</td><td>${pctTxt2(x.pct, R0.giorni)}</td></tr>`).join('');
  let h = `<h3 class="perf-h">Come sono andati <small>dal ${esc(labData(S[0].d))} al ${esc(labData(S[S.length-1].d))} · ${R0.giorni} giorni</small></h3>
    <div class="ctab-w"><table class="ctab"><thead><tr><th></th><th>PAC versato</th><th>Guadagno</th><th>Rendimento</th></tr></thead><tbody>${righe}
    <tr class="media"><th>Totale</th><td>${eur(R0.tot.vers)}</td><td class="${R0.tot.guad < 0 ? 'neg' : 'pos'}">${sg(R0.tot.guad)}</td><td>${pctTxt2(R0.tot.pct, R0.giorni)}</td></tr></tbody></table></div>`;
  if (S.length > 2){
    const per = [];
    for (let i = S.length - 1; i > 0 && per.length < 12; i--){ const r = rendimento(S[i-1], S[i]); per.push(`<div class="ev"><span>${esc(labData(S[i-1].d))} → ${esc(labData(S[i].d))}</span><b class="${r.tot.guad < 0 ? 'neg' : 'pos'}">${sg(r.tot.guad)} € · ${pctTxt2(r.tot.pct, 0)}</b></div>`); }
    h += `<div class="eventi">${per.join('')}</div>`;
  }
  h += `<p class="note">Guadagno = saldo finale − saldo iniziale − PAC versato. Il saveback conta come guadagno (${Object.keys(D.snap).some(k => D.snap[k].sb != null) ? '' : 'circa '}${eur(R0.tot.sb)} € nel periodo${Object.keys(D.snap).some(k => D.snap[k].sb != null) ? ', con i valori scritti nei saldi dove ci sono' : ', stimato dalle impostazioni'}). Versamenti extra non registrati risultano come guadagno.${D.rendOn ? ' Stima impostata: ' + fmtIn(num(D.rend)) + '%/anno.' : ''}</p>`;
  el.innerHTML = h;
}

function pacMeseConto(c){ const i = Math.max(0, num(c.pacImp)); return c.pacFreq === 'w' ? i*52/12 : c.pacFreq === '2m' ? i*2 : c.pacFreq === 'm' ? i : 0; }
function pacPerConto(){ return D.conti.some(c => c.t === 'investito' && pacMeseConto(c) > 0); }
// saldo stimato di un conto che cresce da solo: previdenza (rendimento + versamenti dalla busta), investiti (solo rendimento)
function cresceDaSolo(c){ return (c.t === 'previdenza' && (num(c.r) || num(c.vers))) || (c.t === 'investito' && D.rendOn && tassoConto(c)); }
function stimaConto(c, v, dA, dB){
  if (!dA || !dB || dB <= dA || !cresceDaSolo(c)) return v;
  if (c.t === 'investito') return v * Math.pow(1 + tassoConto(c)/100, giorniTra(dA, dB) / 365);
  const f = Math.pow(1 + num(c.r)/100, 1/365), vers = Math.max(0, num(c.vers)), t = new Date(dA + 'T12:00');
  for (let n = 0; n < 4000; n++){
    t.setDate(t.getDate() + 1); const d = isoData(t); if (d > dB) break;
    if (d.endsWith('-01')) v += vers;
    v *= f;
  }
  return v;
}
function pacMensile(){ return pacPerConto() ? D.conti.filter(c => c.t === 'investito').reduce((a,c) => a + pacMeseConto(c), 0) : num(D.savMens); }
function tassoConto(c){ return c.r != null ? num(c.r) : num(D.rend); }
// interessi sui conti liquidi: % netta scritta dall'utente, media pesata sui saldi del tipo
function tassoLiquido(t){
  const cs = D.conti.filter(c => c.t === t);
  const w = cs.reduce((a,c) => a + Math.max(0, num(c.v)), 0);
  if (w <= 0) return 0;
  return cs.reduce((a,c) => a + Math.max(0, num(c.v)) * (c.r != null ? num(c.r) : 0), 0) / w;
}
function segno(m){ return m.v < 0 ? -1 : m.v > 0 ? 1 : (m.s || -1); }

function calcola(){
  const P0 = partenza();
  const sp = (P0 < meseCorr() && D.snap && D.snap[P0]) || null;
  let op  = sp ? num(sp.op)  : sommaTipo('operativo');
  let ris = sp ? num(sp.ris) : sommaTipo('riserva');
  const buoni = sp ? num(sp.buoni) : sommaTipo('buoni');
  const gIniz = sp ? num(sp.g) : num(D.gStart);
  const op0 = op, ris0 = ris;
  const righe = [];
  let carry = 0;
  const GGM = 365/12;
  // investimenti seguiti conto per conto: PAC e Saveback vanno ai conti con PAC
  const dataP = P0 + '-' + String(clamp(gIniz, 1, 31)).padStart(2, '0');
  let invC = D.conti.filter(c => c.t === 'investito');
  let invV = invC.map(c => sp ? num(c.v) : stimaConto(c, num(c.v), c.dv, dataP));
  if (!invC.length){ invC = [{n:'Investimenti', v:0, t:'investito'}]; invV = [0]; }
  if (sp){
    const t0 = invV.reduce((a,b) => a + b, 0), t = num(sp.inv);
    invV = t0 > 0 ? invV.map(v => v / t0 * t) : invV.map(() => t / invV.length);
  }
  const sumInv = () => invV.reduce((a,b) => a + b, 0);
  let quota;
  if (pacPerConto()){
    const totPac = invC.reduce((a,c) => a + pacMeseConto(c), 0);
    quota = invC.map(c => pacMeseConto(c) / totPac);
  } else {
    const dest = invC.map((c,i) => isPac(c) ? i : -1).filter(i => i >= 0);
    const verso = dest.length ? dest : invC.map((c,i) => i);
    const base0 = verso.reduce((a,i) => a + Math.max(0, invV[i]), 0);
    quota = invC.map((c,i) => verso.includes(i) ? (base0 > 0 ? Math.max(0, invV[i]) / base0 : 1 / verso.length) : 0);
  }
  const fdC = invC.map(c => D.rendOn ? Math.pow(1 + tassoConto(c)/100, 1/365) : 1);
  const inv0 = invV.slice();
  // previdenza: cresce col suo rendimento e con i versamenti dalla busta, fuori da ogni altro calcolo
  const prevC = D.conti.filter(c => c.t === 'previdenza');
  const prevV = prevC.map(c => stimaConto(c, num(c.v), c.dv, dataP)), prev0 = prevV.slice();
  const fdP = prevC.map(c => Math.pow(1 + (c.r != null ? num(c.r) : 0)/100, 1/365));
  const versP = prevC.map(c => Math.max(0, num(c.vers)));
  let versato = sumInv();
  const sbM = Math.max(0, num(D.saveback));
  const rOp = tassoLiquido('operativo')/100/365, rRis = tassoLiquido('riserva')/100/365;

  mesiDa(P0, nMesi(P0, fine())).forEach((m, idx) => {
    const N = giorniMese(m.y, m.m);
    const from = idx === 0 ? clamp(gIniz, 0, N) : 0;
    const gg = Math.max(1, N - from);

    const evTutti = [];
    const gs = feriale(m.y, m.m, num(D.gStip));
    const stipM = (D.snap[m.key] && D.snap[m.key].stip != null) ? num(D.snap[m.key].stip) : num(D.inMens);
    if (stipM) evTutti.push({g:gs, n:'Stipendio', v:stipM});
    for (const x of ricAttive(m.key)){ const g = Math.min(num(x.g)||1, N); evTutti.push({g, n:x.n, v:-num(x.v)}); }
    // estratto reale della carta del mese prima, se l'hai scritto: sostituisce la stima
    const cartaR = (D.cc && D.snap[m.key] && D.snap[m.key].carta != null) ? Math.max(0, num(D.snap[m.key].carta)) : null;
    for (const x of D.movs){
      if (meseDi(x) !== m.key) continue;
      const isCC = D.cc && x.cc;
      if (isCC && cartaR != null) continue;
      const g = isCC ? Math.min(num(D.gCC)||1, N) : Math.min(num(x.g)||15, N);
      evTutti.push({g, n:x.n + (isCC ? ' (carta)' : ''), v:num(x.v)});
    }
    const addebito = cartaR != null ? cartaR : num(D.ccm[shift(m.key,-1)]) + carry;
    if (addebito > 0) evTutti.push({g:Math.min(num(D.gCC)||1, N), n:cartaR != null ? 'Carta di ' + labMese(shift(m.key,-1)) + ' (estratto)' : 'Carta mese precedente', v:-addebito});
    evTutti.sort((a,b) => a.g - b.g);
    const ev = evTutti.filter(e => e.g > from);
    const evPrima = evTutti.filter(e => e.g <= from);

    const ccVoci = D.cc ? D.movs.filter(x => x.cc && x.m === m.key && num(x.v) < 0) : [];
    const ccOut = Math.abs(ccVoci.reduce((s,x) => s + num(x.v), 0));
    const spostato = num(D.ccm[m.key]);
    const base = Math.max(0, (num(D.outMens)/GGM)*gg - spostato);
    const pacOn = (!D.savDa || m.key >= D.savDa) && (!D.savA || m.key <= D.savA);
    const sav = pacOn ? (pacMensile()/GGM)*gg : 0;
    const dOut = base/gg, dSav = sav/gg;

    const apre = op;
    let bal = op, raw = op, usatoCC = 0, intacca = 0, daInv = 0, sbMese = 0, intOp = 0, intRis = 0;
    const serie = [{g:from, v:bal, disp:bal+ris, raw, ev:evPrima.filter(e => e.g === from), base:from > 0}];
    if (from > 0){
      const val = []; val[from] = bal;
      for (let g = from; g >= 1; g--) val[g-1] = val[g] + dOut + dSav - evPrima.filter(e => e.g === g).reduce((a,e) => a + e.v, 0);
      for (let g = from - 1; g >= 0; g--) serie.unshift({g, v:val[g], disp:val[g] + ris, raw:val[g], ev:evPrima.filter(e => e.g === g), stima:true});
    }
    for (let g = from+1; g <= N; g++){
      if (g === 1 && sbM > 0){ for (let k = 0; k < invV.length; k++) invV[k] += sbM * quota[k]; versato += sbM; sbMese += sbM; }
      bal -= dOut + dSav; raw -= dOut + dSav;
      if (dSav){ for (let k = 0; k < invV.length; k++) invV[k] += dSav * quota[k]; versato += dSav; }
      if (D.rendOn) for (let k = 0; k < invV.length; k++) invV[k] *= fdC[k];
      for (let k = 0; k < prevV.length; k++){ if (g === 1) prevV[k] += versP[k]; prevV[k] *= fdP[k]; }
      const qui = ev.filter(e => e.g === g);
      for (const e of qui){ bal += e.v; raw += e.v; }
      if (bal < 0){ const q = Math.min(-bal, Math.max(0, num(D.plafCC) - usatoCC)); usatoCC += q; bal += q; }
      if (bal < 0){ const q = Math.min(ris, -bal); ris -= q; intacca += q; bal += q; }
      if (bal < 0){
        const inv = sumInv(), q = Math.min(Math.max(0, inv), -bal);
        if (q > 0){ for (let k = 0; k < invV.length; k++) invV[k] -= q * invV[k] / inv; versato -= q; daInv += q; bal += q; }
      }
      // interessi maturati giorno per giorno, accreditati l'ultimo giorno del mese
      if (rOp) intOp += Math.max(0, bal) * rOp;
      if (rRis) intRis += Math.max(0, ris) * rRis;
      if (g === N && (intOp || intRis)){ bal += intOp; raw += intOp; ris += intRis; }
      serie.push({g, v:bal, disp:bal+ris, raw, ev:qui});
    }
    if (bal >= 0 && D.reb && (!D.rebDa || m.key >= D.rebDa) && ris < ris0){
      const q = Math.min(Math.max(bal - num(D.soglia), 0), ris0 - ris);
      ris += q; bal -= q;
      const last = serie[serie.length-1]; last.v = bal; last.disp = bal + ris;
    }
    carry = usatoCC;
    op = bal;

    const entra = ev.filter(e => e.v > 0).reduce((s,e) => s + e.v, 0);
    const esce = base + Math.abs(ev.filter(e => e.v < 0).reduce((s,e) => s + e.v, 0));
    const voci = ev.filter(e => e.n !== 'Stipendio').map(e => e.n);
    if (usatoCC) voci.push('coperti con la carta ' + eur(usatoCC));
    if (intacca) voci.push('dalla riserva ' + eur(intacca));
    if (daInv) voci.push('dagli investimenti ' + eur(daInv));
    if (intOp + intRis >= 1) voci.push('interessi ' + eur(intOp + intRis));
    for (const x of ccVoci) voci.push(x.n + ' su carta');
    const inv = sumInv();
    righe.push({...m, N, from, apre, entra, esce, sav, op:bal, ris, inv, buoni, tot:bal+ris+inv+buoni, interessi:intOp+intRis,
      invDet:invV.slice(), versato, saveback:sbMese, prev:prevV.reduce((s,v) => s + v, 0), prevDet:prevV.slice(),
      intacca, daInv, auto:usatoCC, ccOut, spostato, addebito, base,
      ccList:ccVoci.map(x => ({g:num(x.g)||15, n:x.n, v:num(x.v)})),
      alGiorno:dOut+dSav, serie, ev:ev.filter(e => e.g > from), voci});
  });
  const vis = righe.filter(r => r.key >= inizio());
  return {op0, ris0, righe: vis.length ? vis : righe, invC, inv0, quota, prevC, prev0};
}

/* =========================================================
   Grafici
   ========================================================= */
const HOV = {};
function livelli(mn, mx){
  const span = mx - mn;
  const step = span <= 7000 ? 1000 : span <= 16000 ? 2000 : span <= 40000 ? 5000 : span <= 90000 ? 10000 : 20000;
  const out = [];
  for (let v = Math.ceil(mn/step)*step; v <= mx; v += step) out.push(v);
  if (mn < 0 && mx > 0 && out.indexOf(0) < 0) out.push(0);
  return out.sort((a,b) => a-b);
}
function griglia(mn, mx, Y, P, W, fs){
  let g = '';
  for (const v of livelli(mn, mx)){
    const y = Y(v).toFixed(1);
    const zero = v === 0, tondo = v !== 0 && v % 5000 === 0;
    const col = zero ? 'var(--bad)' : (tondo ? 'var(--dim)' : 'var(--grid)');
    g += `<line x1="${P.l}" y1="${y}" x2="${W-P.r}" y2="${y}" stroke="${col}" stroke-width="${zero?1.6:(tondo?1.2:1)}" opacity="${zero?.85:(tondo?.45:1)}"${zero?' stroke-dasharray="5 3"':''}/>`
      + `<text x="${P.l-6}" y="${(+y+4).toFixed(1)}" fill="${zero?'var(--bad)':(tondo?'var(--txt)':'var(--dim)')}" font-size="${fs}" font-weight="${zero||tondo?600:400}" text-anchor="end">${eur(v)}</text>`;
  }
  return g;
}
const CUR = (P,H) => `<g class="cur" style="display:none"><line y1="${P.t}" y2="${H-P.b}" stroke="var(--txt)" stroke-width="1" opacity=".45"/>`
  + `<circle r="5" fill="var(--op)" stroke="var(--bg)" stroke-width="2"/><circle r="4.5" fill="var(--ris)" stroke="var(--bg)" stroke-width="2"/>`
  + `<circle r="4.5" fill="var(--tot)" stroke="var(--bg)" stroke-width="2"/></g>`;

function svgMese(R, W, H, fs, key){
  const pts = R.righe, n = pts.length;
  const P = {t:12, r:12, b:24, l:Math.round(fs*4.6)};
  const conPrev = pieghe.prev && R.prevC.length, sI = pieghe.senzaInv;
  const tot = p => p.tot - (sI ? p.inv : 0), totP = p => tot(p) + (conPrev ? p.prev : 0);
  const vals = pts.flatMap(p => [p.op, p.op+p.ris, tot(p)].concat(conPrev ? [totP(p)] : []));
  let mn = Math.min(0, ...vals), mx = Math.max(0, ...vals);
  const pad = (mx-mn)*0.08 || 100; mn = Math.floor((mn-pad)/500)*500; mx = Math.ceil((mx+pad)/500)*500;
  if (mx === mn) mx = mn + 1000;
  const X = i => P.l + (W-P.l-P.r) * (n > 1 ? i/(n-1) : .5);
  const Y = v => P.t + (H-P.t-P.b) * (1 - (v-mn)/(mx-mn));
  const path = f => pts.map((p,i) => (i?'L':'M') + X(i).toFixed(1) + ' ' + Y(f(p)).toFixed(1)).join(' ');
  const base = Y(Math.max(mn,0)).toFixed(1);
  const area = path(p => p.op) + ` L${X(n-1).toFixed(1)} ${base} L${X(0).toFixed(1)} ${base} Z`;
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((W-P.l-P.r)/48))));
  let lab = '', dots = '';
  pts.forEach((p,i) => {
    if (i % every === 0)
      lab += `<text x="${X(i).toFixed(1)}" y="${H-7}" fill="var(--dim)" font-size="${fs}" text-anchor="${i===0?'start':(i===n-1?'end':'middle')}">${p.lab}</text>`;
    const lvl = p.daInv > 0 ? 3 : (p.intacca > 0 ? 2 : (p.auto > 0 ? 1 : 0));
    const col = lvl === 3 ? 'var(--bad)' : (lvl === 2 ? 'var(--ris)' : 'var(--op)');
    const rr = lvl ? (fs > 12 ? 5.5 : 4.4) : (fs > 12 ? 3.4 : 2.8);
    if (lvl) dots += `<line x1="${X(i).toFixed(1)}" y1="${P.t}" x2="${X(i).toFixed(1)}" y2="${H-P.b}" stroke="${col}" stroke-width="${lvl===3?2:1.4}" opacity="${lvl===1?.22:(lvl===2?.35:.5)}"/>`;
    dots += `<circle cx="${X(i).toFixed(1)}" cy="${Y(p.op).toFixed(1)}" r="${rr}" fill="${col}"${lvl?' stroke="var(--bg)" stroke-width="1.5"':''}/>`;
  });
  if (key) HOV[key] = {W, pts: pts.map((p,i) => ({x:X(i), ys:[Y(p.op), Y(p.op+p.ris), Y(tot(p))], lab:'Fine ' + p.lab2,
    rows: [['Operativo',p.op],[sI ? 'Totale senza investimenti' : 'Totale',tot(p)]]
      .concat(p.ccOut > 0 ? [['Pagato con la carta',-p.ccOut]] : [])
      .concat(p.auto > 0 ? [['Coperto con la carta',p.auto]] : [])
      .concat(p.addebito > 0 ? [['Addebito carta mese prima',-p.addebito]] : [])
      .concat(p.intacca > 0 ? [['Dalla riserva',p.intacca]] : [])
      .concat(p.daInv > 0 ? [['Dagli investimenti',p.daInv]] : [])
      .concat(p.interessi >= 1 ? [['Interessi',p.interessi]] : [])
      .concat(conPrev ? [['Con previdenza',totP(p)]] : [])
      .concat([['Entrate',p.entra,'sep+'],['Uscite',p.esce,'meno']])}))};
  const gid = 'gm' + key;
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Andamento mensile">
    <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--op)" stop-opacity=".3"/><stop offset="100%" stop-color="var(--op)" stop-opacity="0"/></linearGradient></defs>
    ${griglia(mn, mx, Y, P, W, fs)}
    <path d="${area}" fill="url(#${gid})"/>
    ${conPrev ? `<path d="${path(totP)}" fill="none" stroke="var(--dim)" stroke-width="1.6" stroke-dasharray="2 4" opacity=".85"/>` : ''}
    <path d="${path(tot)}" fill="none" stroke="var(--tot)" stroke-width="2"/>
    <path d="${path(p => p.op+p.ris)}" fill="none" stroke="var(--ris)" stroke-width="2" stroke-dasharray="5 4"/>
    <path d="${path(p => p.op)}" fill="none" stroke="var(--op)" stroke-width="2.6"/>
    ${dots}${lab}${CUR(P,H)}</svg>`;
}

function svgGiorno(G, W, H, fs, key){
  if (!G) return '';
  const P = {t:12, r:12, b:24, l:Math.round(fs*4.6)};
  const pts = G.serie;
  const fut = pts.filter(p => !p.stima), pas = pts.filter(p => p.stima || p.base);
  const sulCarta = fut.some(p => Math.abs(p.v - p.disp) > 1);
  const scoperto = fut.some(p => Math.abs(p.v - p.raw) > 1);
  let mn = Math.min(0, ...pts.map(p => Math.min(p.v, p.disp, p.raw)));
  let mx = Math.max(0, ...pts.map(p => Math.max(p.v, p.disp, p.raw)));
  const pad = (mx-mn)*0.1 || 100; mn = Math.floor((mn-pad)/500)*500; mx = Math.ceil((mx+pad)/500)*500;
  if (mx === mn) mx = mn + 1000;
  const g0 = 0;
  const X = g => P.l + (W-P.l-P.r) * ((g-g0) / Math.max(1, G.N-g0));
  const Y = v => P.t + (H-P.t-P.b) * (1 - (v-mn)/(mx-mn));
  const linea = (f, arr) => (arr || fut).map((p,i) => (i?'L':'M') + X(p.g).toFixed(1) + ' ' + Y(f(p)).toFixed(1)).join(' ');
  const base = Y(Math.max(mn,0)).toFixed(1);
  let lab = '';
  const passo = (G.N - g0) > 20 && W < 420 ? 5 : 5;
  for (let g = 1; g <= G.N; g++){
    const primo = g === 1, ultimo = g === G.N;
    if (primo || ultimo || (g % passo === 0 && G.N - g >= 2 && g >= 3))
      lab += `<text x="${X(g).toFixed(1)}" y="${H-7}" fill="var(--dim)" font-size="${fs}" text-anchor="${primo?'start':(ultimo?'end':'middle')}">${g}</text>`;
  }
  let qui = '';
  if (G.r.key === meseOggi()){
    const og = new Date().getDate(), xq = X(og).toFixed(1);
    const txt = T('seiQui'), tw = txt.length * fs * 0.6 + 12, xt = clamp(+xq - tw/2, P.l, W - P.r - tw);
    qui = `<line x1="${xq}" y1="${P.t + fs + 10}" x2="${xq}" y2="${H-P.b}" stroke="var(--txt)" stroke-width="1.4" stroke-dasharray="2 3" opacity=".8"/>`
      + `<rect x="${xt.toFixed(1)}" y="${P.t - 2}" width="${tw.toFixed(1)}" height="${fs + 9}" rx="${(fs+9)/2}" fill="var(--txt)"/>`
      + `<text x="${(xt + tw/2).toFixed(1)}" y="${P.t + fs + 1}" fill="var(--bg)" font-size="${fs}" font-weight="700" text-anchor="middle">${esc(txt)}</text>`;
  }
  let marks = '';
  for (const p of pts){
    if (!p.ev || !p.ev.length) continue;
    const tot = p.ev.reduce((s,e) => s + e.v, 0);
    const big = p.ev.some(e => Math.abs(e.v) >= 300);
    const col = tot >= 0 ? 'var(--tot)' : 'var(--bad)';
    marks += `<line x1="${X(p.g).toFixed(1)}" y1="${P.t}" x2="${X(p.g).toFixed(1)}" y2="${H-P.b}" stroke="${col}" stroke-width="1" opacity="${big?.35:.15}"/>`
      + `<circle cx="${X(p.g).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="${big?(fs>12?4.5:3.6):(fs>12?3:2.4)}" fill="${col}"/>`;
    if (big && fs > 12) marks += `<text x="${X(p.g).toFixed(1)}" y="${(Y(p.v)-10).toFixed(1)}" fill="${col}" font-size="${(12 * fzTesto()).toFixed(1)}" text-anchor="middle">${eur(tot)}</text>`;
  }
  if (key) HOV[key] = {W, pts: pts.filter(p => p.g > 0).map(p => ({x:X(p.g), ys:[Y(p.v)],
    lab: 'Giorno ' + p.g + (p.stima ? ' (stima)' : '') + (p.ev && p.ev.length ? ' · ' + p.ev.map(e => e.n).join(', ') : ''),
    rows: [['Conto',p.v]]
      .concat(Math.abs(p.v - p.disp) > 1 ? [['Con riserva',p.disp]] : [])
      .concat((G.r.ccList || []).filter(c => c.g === p.g).map(c => [c.n + ' (carta)', c.v]))
      .concat(Math.abs(p.v - p.raw) > 1 ? [['Senza coperture',p.raw]] : [])
      .concat((p.ev || []).map(e => [e.n, e.v]))}))};
  const gid = 'gd' + key;
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Saldo giorno per giorno">
    <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--op)" stop-opacity=".28"/><stop offset="100%" stop-color="var(--op)" stop-opacity="0"/></linearGradient></defs>
    ${griglia(mn, mx, Y, P, W, fs)}
    <path d="${linea(p => p.v)} L${X(G.N).toFixed(1)} ${base} L${X(fut[0].g).toFixed(1)} ${base} Z" fill="url(#${gid})"/>
    ${pas.length > 1 ? `<path d="${linea(p => p.v, pas)}" fill="none" stroke="var(--op)" stroke-width="2" stroke-dasharray="4 4" opacity=".75"/>` : ''}
    ${scoperto ? `<path d="${linea(p => p.raw)}" fill="none" stroke="var(--op)" stroke-width="1.6" stroke-dasharray="3 4" opacity=".7"/>` : ''}
    ${sulCarta ? `<path d="${linea(p => p.disp)}" fill="none" stroke="var(--ris)" stroke-width="1.8" stroke-dasharray="5 4" opacity=".9"/>` : ''}
    <path d="${linea(p => p.v)}" fill="none" stroke="var(--op)" stroke-width="2.4"/>
    ${marks}${qui}${lab}${CUR(P,H)}</svg>`;
}

function svgInv(R, W, H, fs, key){
  const pts = R.righe, n = pts.length;
  const P = {t:12, r:12, b:24, l:Math.round(fs*4.6)};
  const cp = pieghe.prevInv && R.prevC.length;
  const vals = pts.flatMap(p => [p.inv, p.versato].concat(cp ? [p.inv + p.prev] : [])).concat([R.inv0.reduce((a,b) => a+b, 0)]);
  let mn = Math.min(...vals), mx = Math.max(...vals);
  const pad = (mx-mn)*0.15 || 300; mn = Math.max(0, Math.floor((mn-pad)/500)*500); mx = Math.ceil((mx+pad)/500)*500;
  if (mx === mn) mx = mn + 1000;
  const X = i => P.l + (W-P.l-P.r) * (n > 1 ? i/(n-1) : .5);
  const Y = v => P.t + (H-P.t-P.b) * (1 - (v-mn)/(mx-mn));
  const path = f => pts.map((p,i) => (i?'L':'M') + X(i).toFixed(1) + ' ' + Y(f(p)).toFixed(1)).join(' ');
  const gain = path(p => p.inv) + ' ' + pts.slice().reverse().map((p,j) => 'L' + X(n-1-j).toFixed(1) + ' ' + Y(p.versato).toFixed(1)).join(' ') + ' Z';
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((W-P.l-P.r)/48))));
  let lab = '';
  pts.forEach((p,i) => { if (i % every === 0) lab += `<text x="${X(i).toFixed(1)}" y="${H-7}" fill="var(--dim)" font-size="${fs}" text-anchor="${i===0?'start':(i===n-1?'end':'middle')}">${p.lab}</text>`; });
  if (key) HOV[key] = {W, pts: pts.map((p,i) => ({x:X(i), ys:[Y(p.versato), Y(p.inv)], lab:'Fine ' + p.lab2,
    rows:[['Solo saldo',p.versato],['Con rendimento',p.inv],['Differenza',p.inv - p.versato]].concat(p.saveback ? [['Saveback del mese',p.saveback]] : []).concat(cp ? [['Con previdenza',p.inv + p.prev]] : [])}))};
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Investimenti">
    ${griglia(mn, mx, Y, P, W, fs)}
    <path d="${gain}" fill="var(--op)" opacity=".13"/>
    <path d="${path(p => p.versato)}" fill="none" stroke="var(--tot)" stroke-width="2.6"/>
    <path d="${path(p => p.inv)}" fill="none" stroke="var(--op)" stroke-width="2.2" stroke-dasharray="6 4"/>
    ${cp ? `<path d="${path(p => p.inv + p.prev)}" fill="none" stroke="var(--dim)" stroke-width="1.8" stroke-dasharray="2 4"/>` : ''}
    ${pts.map((p,i) => `<circle cx="${X(i).toFixed(1)}" cy="${Y(p.versato).toFixed(1)}" r="${fs>12?3.4:2.6}" fill="var(--tot)"/>`).join('')}
    ${lab}${CUR(P,H)}</svg>`;
}

const COL_INV = ['var(--op)','var(--ris)','var(--tot)','var(--inv)','var(--buoni)','var(--bad)','var(--dim)'];
function svgInvConti(R, W, H, fs, key){
  const pts = R.righe, n = pts.length, nc = R.invC.length;
  const P = {t:12, r:12, b:24, l:Math.round(fs*4.6)};
  const cp = pieghe.prevInv && R.prevC.length;
  const vals = pts.flatMap(p => cp ? p.invDet.concat(p.prevDet) : p.invDet).concat(R.inv0);
  let mn = Math.min(0, ...vals), mx = Math.max(...vals);
  const pad = (mx-mn)*0.1 || 300; mn = Math.max(0, Math.floor((mn-pad)/500)*500); mx = Math.ceil((mx+pad)/500)*500;
  if (mx === mn) mx = mn + 1000;
  const X = i => P.l + (W-P.l-P.r) * (n > 1 ? i/(n-1) : .5);
  const Y = v => P.t + (H-P.t-P.b) * (1 - (v-mn)/(mx-mn));
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((W-P.l-P.r)/48))));
  let lab = '', linee = '';
  pts.forEach((p,i) => { if (i % every === 0) lab += `<text x="${X(i).toFixed(1)}" y="${H-7}" fill="var(--dim)" font-size="${fs}" text-anchor="${i===0?'start':(i===n-1?'end':'middle')}">${p.lab}</text>`; });
  for (let k = 0; k < nc; k++){
    const col = COL_INV[k % COL_INV.length];
    linee += `<path d="${pts.map((p,i) => (i?'L':'M') + X(i).toFixed(1) + ' ' + Y(p.invDet[k]).toFixed(1)).join(' ')}" fill="none" stroke="${col}" stroke-width="2.3"${k >= COL_INV.length ? ' stroke-dasharray="5 4"' : ''}/>`;
  }
  if (cp) R.prevC.forEach((c,k) => { linee += `<path d="${pts.map((p,i) => (i?'L':'M') + X(i).toFixed(1) + ' ' + Y(p.prevDet[k]).toFixed(1)).join(' ')}" fill="none" stroke="var(--dim)" stroke-width="1.8" stroke-dasharray="2 4"/>`; });
  if (key) HOV[key] = {W, pts: pts.map((p,i) => ({x:X(i), ys:[], lab:p.lab2,
    rows: R.invC.map((c,k) => [c.n || 'Senza nome', p.invDet[k]]).concat([['Totale', p.inv]]).concat(cp ? R.prevC.map((c,k) => [(c.n || 'Previdenza') + ' (previdenza)', p.prevDet[k]]) : [])}))};
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Investimenti per conto">
    ${griglia(mn, mx, Y, P, W, fs)}${linee}${lab}${CUR(P,H)}</svg>`;
}

function paintInvest(R){
  const fin = R.righe[R.righe.length-1];
  const oggi = R.inv0.reduce((a,b) => a+b, 0);
  const sint = $('#invSint'); if (sint) sint.textContent = invAperto ? '' : eur(oggi) + ' → ' + eur(fin.inv) + ' €';
  const el = $('#chartI'); if (!el || !el.offsetParent) return;
  const vers = fin.versato - oggi, cresc = fin.inv - fin.versato;
  $('#invKpi').innerHTML = `<div><span>Oggi</span><b>${eur(oggi)} €</b></div>
    <div><span>A ${esc(fin.lab)}</span><b style="color:var(--tot)">${eur(fin.inv)} €</b></div>
    <div><span>Crescita</span><b class="${cresc < 0 ? 'neg' : ''}">${cresc >= 0 ? '+' : ''}${eur(cresc)} €</b></div>`;
  const d = dimGrafico(el);
  const perConto = D.invVista !== 'totale';
  $$('[data-act="invVista"]').forEach(b => { const on = b.dataset.v === (perConto ? 'conti' : 'totale'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  el.innerHTML = perConto ? svgInvConti(R, d.W, Math.round(d.H * 0.85), d.fs, 'chartI') : svgInv(R, d.W, Math.round(d.H * 0.8), d.fs, 'chartI');
  attachHover('chartI');
  $('#invLeg').innerHTML = perConto
    ? R.invC.map((c,k) => `<span><i class="dot" style="background:${COL_INV[k % COL_INV.length]}"></i>${esc(c.n || 'Senza nome')}</span>`).join('')
    : `<span style="color:var(--tot)"><i class="ln"></i><span style="color:var(--dim)">Solo saldo</span></span><span style="color:var(--op)"><i class="ln dash"></i><span style="color:var(--dim)">Con rendimento</span></span>`;
  const righe = R.invC.map((c,i) => `<tr><td>${perConto ? `<i class="dot" style="background:${COL_INV[i % COL_INV.length]}"></i>` : ''}${esc(c.n || 'Senza nome')}${R.quota[i] > 0 ? `<span class="pac">${pacMeseConto(c) > 0 ? eur(c.pacImp) + ' €' + FREQ_BREVE[c.pacFreq] : 'PAC'}</span>` : ''}</td>
      <td>${eur(R.inv0[i])}</td><td>${eur(fin.invDet[i])}</td><td>${D.rendOn ? fmtIn(tassoConto(c)) + '%' : '-'}</td></tr>`).join('');
  const cp = pieghe.prevInv && R.prevC.length;
  const righeP = cp ? R.prevC.map((c,k) => `<tr class="prevr"><td><i class="ln dash"></i>${esc(c.n || 'Previdenza')}</td><td>${eur(R.prev0[k])}</td><td>${eur(fin.prevDet[k])}</td><td>${c.r != null ? fmtIn(num(c.r)) + '%' : '-'}</td></tr>`).join('') : '';
  $('#invTab').innerHTML = `<table class="itab"><tr><th>Conto</th><th>Oggi</th><th>${esc(fin.lab)}</th><th>Rend.</th></tr>${righe}
    <tr class="tot"><td>Totale</td><td>${eur(oggi)}</td><td>${eur(fin.inv)}</td><td></td></tr>${righeP}
    ${cp ? `<tr class="tot prevr"><td>Con previdenza</td><td>${eur(oggi + R.prev0.reduce((s,v) => s + v, 0))}</td><td>${eur(fin.inv + fin.prev)}</td><td></td></tr>` : ''}</table>`;
  paintPerf();
  $('#invNota').textContent = `Versi ${eur(vers)} € in ${R.righe.length} mesi: PAC ${eur(pacMensile())} €/mese più Saveback ${eur(D.saveback)} € il 1° del mese, divisi tra i conti ${pacPerConto() ? 'in proporzione al loro PAC' : 'con PAC in proporzione al valore'}. `
    + (D.rendOn ? 'Il rendimento è una stima.' : 'Rendimento spento: la crescita è solo quello che versi. Lo accendi in Altro → Scenario.');
}

function giorni(R, k){
  const r = R.righe.find(x => x.key === k);
  if (!r) return null;
  return {r, N:r.N, from:r.from, serie:r.serie, diffusa:r.alGiorno, ev:r.ev};
}

function nascondiTip(cw){
  const tip = cw.querySelector('.tip'); if (tip) tip.style.display = 'none';
  const g = cw.querySelector('.cur'); if (g) g.style.display = 'none';
}
function attachHover(id){
  const box = document.getElementById(id);
  if (!box || box._h) return;
  box._h = 1;
  const cw = box.parentElement, tip = cw.querySelector('.tip');
  const show = ev => {
    const d = HOV[id]; if (!d || !d.pts.length) return;
    const r = box.getBoundingClientRect(); if (!r.width) return;
    const px = (ev.clientX - r.left) / r.width * d.W;
    let best = 0, bd = 1e9;
    d.pts.forEach((p,i) => { const q = Math.abs(p.x - px); if (q < bd){ bd = q; best = i; } });
    const p = d.pts[best];
    const g = box.querySelector('.cur');
    if (g){
      g.style.display = '';
      const ln = g.querySelector('line'); ln.setAttribute('x1', p.x); ln.setAttribute('x2', p.x);
      g.querySelectorAll('circle').forEach((c,k) => {
        if (k < p.ys.length){ c.setAttribute('cx', p.x); c.setAttribute('cy', p.ys[k]); c.style.display = ''; }
        else c.style.display = 'none';
      });
    }
    tip.innerHTML = `<div class="t">${esc(p.lab)}</div>` + p.rows.map(x => `<div class="r${(x[2] || '').includes('sep') ? ' sep' : ''}"><span>${esc(x[0])}</span><b>${(x[2] || '').includes('meno') ? '−' : (x[2] || '').includes('+') && x[1] > 0 ? '+' : ''}${eur(x[1])} €</b></div>`).join('');
    tip.style.display = 'block';
    const left = p.x / d.W * r.width, half = tip.offsetWidth / 2 + 2;
    tip.style.left = clamp(left, half, Math.max(half, r.width - half)) + 'px';
  };
  box.addEventListener('pointerdown', show);
  box.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' || e.buttons) show(e); });
  box.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') nascondiTip(cw); });
}
document.addEventListener('pointerdown', e => { $$('.cw').forEach(cw => { if (!cw.contains(e.target)) nascondiTip(cw); }); }, true);

function dimGrafico(el){
  const w = Math.round(el.clientWidth || el.parentElement.clientWidth || 340);
  const W = Math.max(260, w);
  const dz = document.documentElement.dataset.densita, k = dz === 'compatto' ? [0.44, 160, 270] : dz === 'medio' ? [0.5, 170, 290] : [0.6, 200, 340];
  return {W, H:Math.round(clamp(W*k[0], k[1], k[2])), fs:(W < 420 ? 10.5 : 11.5) * fzTesto()};
}

/* =========================================================
   Disegno
   ========================================================= */
function paint(){
  if (syncMensilita()){ salva(); if (typeof renderMovs === 'function' && $('#movs')) renderMovs(); }
  const R = calcola();
  paintChiusura();
  paintKpi(R);
  paintVerdetto(R);
  paintNav(R);
  paintMesi(R);
  paintStorico();
  paintTotConti();
  notaGiorno();
  paintSintesi();
  setDataSaldi();
  if (tabAttiva === 'andamento') paintGrafici(R);
  if (zoomTipo) paintZoom(R);
}

function paintKpi(R){
  const opOggi = sommaTipo('operativo'), risOggi = sommaTipo('riserva');
  let minR = R.righe[0];
  for (const r of R.righe) if (r.op < minR.op) minR = r;
  const fin = R.righe[R.righe.length-1];
  $('#kpis').innerHTML = `
    <div class="kpi"><div class="l">${esc(T('kOp'))}</div><div class="v">${eur(opOggi)} €</div></div>
    <div class="kpi"><div class="l">${esc(T('kRis'))}</div><div class="v" style="color:var(--ris)">${eur(risOggi)} €</div></div>
    <div class="kpi"><div class="l">${esc(T('kMin'))}</div><div class="v ${minR.op < 50 ? 'neg' : ''}">${eur(minR.op)} €</div><div class="s">${esc(minR.lab2)}</div></div>
    <div class="kpi"><div class="l">${esc(T('kRisA'))} ${esc(fin.lab)}</div><div class="v" style="color:${fin.ris < risOggi - 0.5 ? 'var(--bad)' : 'var(--ris)'}">${eur(fin.ris)} €</div></div>`;
}

function elencoMesi(righe, campo){
  // importo per i primi due mesi, gli altri solo nominati tra parentesi
  const conImp = righe.slice(0, 2).map(r => `${eur(r[campo])} € a ${esc(r.lab)}`);
  let t = conImp.join(' e ');
  if (righe.length > 2) t += ` (poi anche ${righe.slice(2).map(r => esc(r.lab)).join(', ')})`;
  return t;
}
// icone del verdetto: a linee, prendono colore e spessore dal tema
const ICO_V = {
  ok:    '<path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
  carta: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h4"/>',
  a1:    '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
  a2:    '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
  bust:  '<path d="M8.5 3h7L21 8.5v7L15.5 21h-7L3 15.5v-7z"/><path d="M12 8v5M12 16h.01"/>'
};
function icoV(k){ return `<svg class="vi" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${ICO_V[k]}</svg>`; }
function paintVerdetto(R){
  const v = $('#verdetto');
  const toccata = R.righe.filter(r => r.intacca > 0);
  const dainv = R.righe.filter(r => r.daInv > 0);
  const bust = R.righe.filter(r => r.op < 0);
  const carta = R.righe.filter(r => r.auto > 0);
  const riga = (cl, txt) => `<div class="vr ${cl}">${icoV(cl)}<span>${txt}</span></div>`;
  let h = '', stato = 'ok';
  if (bust.length){
    stato = 'bust';
    h += riga('bust', `<b>${esc(T('vBust'))}</b> a ${bust.slice(0, 2).map(r => esc(r.lab) + ': ' + eur(r.op) + ' €').join(' · ')}${bust.length > 2 ? ` (poi anche ${bust.slice(2).map(r => esc(r.lab)).join(', ')})` : ''}.`);
  }
  if (dainv.length){
    if (stato === 'ok') stato = 'a2';
    h += riga('a2', `<b>${esc(T('vA2'))}</b> · finita la riserva, intacchi gli investimenti: ${elencoMesi(dainv, 'daInv')}.`);
  }
  if (toccata.length){
    if (stato === 'ok') stato = 'a1';
    h += riga('a1', `<b>${esc(T('vA1'))}</b> · intacchi la riserva: ${elencoMesi(toccata, 'intacca')}.`);
  } else {
    h += riga('ok', `${esc(T('vOk'))}: ${eur(sommaTipo('riserva'))} €.`);
  }
  if (carta.length){
    if (stato === 'ok') stato = 'carta';
    h += riga('carta', `${esc(T('vCarta'))} ${elencoMesi(carta, 'auto')}.`);
  }
  v.className = 'card box verd v-' + stato;
  v.innerHTML = h;
}

function paintNav(R){
  $$('.nav').forEach(n => { n.style.display = D.rolling ? '' : 'none'; });
  if (!D.rolling) return;
  const first = R.righe[0], last = R.righe[R.righe.length-1];
  const txt = `<span>${esc(first.lab)} → ${esc(last.lab)}</span>` + (uiOff ? `<button class="btn sm" data-act="oggi">oggi</button>` : '');
  $$('.finestra').forEach(f => { f.innerHTML = txt; });
  const kPrev = shift(meseOggi(), uiOff-1), kNext = shift(meseOggi(), uiOff+1);
  const noPrev = !(kPrev >= meseOggi() || (D.snap && D.snap[kPrev]));
  const noNext = shift(kNext, clamp(num(D.nVista)||12, 2, 48) - 1) > LIMITE_FUTURO;
  $$('[data-act="scorri"][data-n="-1"]').forEach(b => { b.disabled = noPrev; });
  $$('[data-act="scorri"][data-n="1"]').forEach(b => { b.disabled = noNext; });
}

function paintGrafici(R){
  const el = $('#chart');
  if (!el.offsetParent) return;
  const d = dimGrafico(el);
  el.innerHTML = svgMese(R, d.W, d.H, d.fs, 'chart');
  attachHover('chart');

  if (!meseSel || !R.righe.some(r => r.key === meseSel)) meseSel = R.righe[0].key;
  const sel = $('#selMese');
  sel.innerHTML = R.righe.map(r => `<option value="${r.key}"${r.key === meseSel ? ' selected' : ''}>${esc(r.lab2)}</option>`).join('');
  sel.value = meseSel;

  paintInvest(R);

  const G = giorni(R, meseSel);
  const elD = $('#chartD');
  const dd = dimGrafico(elD);
  elD.innerHTML = svgGiorno(G, dd.W, dd.H, dd.fs, 'chartD');
  attachHover('chartD');
  if (G){
    const minG = Math.min(...G.serie.filter(p => !p.stima).map(p => p.v));
    let e = `<div class="ev dim"><span>Spesa al giorno (con PAC)</span><b>${eur(G.diffusa)} €</b></div>`;
    if (G.r.auto > 0) e += `<div class="ev" style="color:var(--op)"><span>Coperti con la carta</span><b>${eur(G.r.auto)} €</b></div>`;
    if (G.r.intacca > 0) e += `<div class="ev" style="color:var(--ris)"><span>Presi dalla riserva</span><b>${eur(G.r.intacca)} €</b></div>`;
    if (G.r.daInv > 0) e += `<div class="ev" style="color:var(--bad)"><span>Presi dagli investimenti</span><b>${eur(G.r.daInv)} €</b></div>`;
    e += G.ev.map(x => `<div class="ev"><span>${x.g} · ${esc(x.n)}</span><b class="${x.v >= 0 ? 'pos' : 'neg'}">${eur(x.v)} €</b></div>`).join('');
    e += (G.r.ccList || []).map(c => `<div class="ev it"><span>${c.g} · ${esc(c.n)}: pagata con la carta, esce il mese dopo</span><b>${eur(c.v)} €</b></div>`).join('');
    e += `<div class="ev"><span><b>Punto più basso del mese</b></span><b class="${minG < 0 ? 'neg' : ''}">${eur(minG)} €</b></div>`;
    $('#eventi').innerHTML = e;
  } else $('#eventi').innerHTML = '';
}

function paintZoom(R){
  R = R || calcola();
  const el = $('#chartBig');
  const W = Math.max(300, Math.round(el.parentElement.parentElement.clientWidth || window.innerWidth - 20));
  const H = Math.max(220, Math.round(Math.min(window.innerHeight - 110, W * 0.62)));
  el.innerHTML = zoomTipo === 'mese' ? svgMese(R, W, H, 13 * fzTesto(), 'chartBig') : svgGiorno(giorni(R, meseSel || R.righe[0].key), W, H, 13 * fzTesto(), 'chartBig');
  attachHover('chartBig');
}

function paintMesi(R){
  const box = $('#mesi');
  const keys = R.righe.map(r => r.key).join(',');
  if (box.dataset.keys !== keys){
    box.dataset.keys = keys;
    box.innerHTML = R.righe.map(r => `<div class="mese" id="mc-${r.key}"><div id="mb-${r.key}"></div>
      <div class="mcc"><span>Sposto su carta</span><input class="imp" inputmode="decimal" placeholder="0" data-ccm="${r.key}" value="${fmtIn(num(D.ccm[r.key]), true)}" autocomplete="off"><span class="su" id="ms-${r.key}"></span></div></div>`).join('');
  }
  for (const r of R.righe){
    const lvl = r.op < 0 ? 4 : r.daInv > 0 ? 3 : r.intacca > 0 ? 2 : r.auto > 0 ? 1 : 0;
    const card = document.getElementById('mc-' + r.key);
    if (!card) continue;
    card.className = 'mese' + (lvl ? ' l' + lvl : '');
    const tags = (r.auto > 0 ? `<span class="tag t1">carta ${eur(r.auto)}</span>` : '')
      + (r.intacca > 0 ? `<span class="tag t2">riserva ${eur(r.intacca)}</span>` : '')
      + (r.daInv > 0 ? `<span class="tag t3">risparmi ${eur(r.daInv)}</span>` : '')
      + (r.op < 0 ? `<span class="tag t4">sotto zero</span>` : '');
    document.getElementById('mb-' + r.key).innerHTML = `
      <div class="mh"><b>${esc(r.lab2)}</b>${tags}</div>
      <div class="mv">
        <div><span>Operativo</span><b class="${r.op < 0 ? 'neg' : ''}">${eur(r.op)}</b></div>
        <div><span>Riserva</span><b style="color:${r.intacca > 0 ? 'var(--bad)' : 'var(--ris)'}">${eur(r.ris)}</b></div>
        <div><span>Totale</span><b>${eur(r.tot)}</b></div>
      </div>
      <div class="mf"><span class="pos">+${eur(r.entra)}</span><span class="neg">−${eur(r.esce)}</span><span>PAC ${eur(r.sav)}</span>${r.saveback ? `<span>Saveback ${eur(r.saveback)}</span>` : ''}<span>${eur(r.alGiorno)} €/giorno</span></div>
      ${r.voci.length ? `<div class="mvoci">${r.voci.map(esc).join(' · ')}</div>` : ''}`;
    const carta = r.spostato + r.ccOut + r.auto;
    document.getElementById('ms-' + r.key).textContent = carta ? 'Su carta: ' + eur(carta) + ' €' : '';
  }
}

function bilancioMese(k){
  const c = D.chiusure[k] || {}, sn = D.snap[k] || {};
  const stip  = c.stip  != null ? c.stip  : (sn.stip != null ? num(sn.stip) : num(D.inMens));
  const extra = c.extra != null ? c.extra : D.movs.filter(m => m.m === k && num(m.v) > 0).reduce((a,m) => a + num(m.v), 0);
  const ut    = c.ut    != null ? c.ut    : D.movs.filter(m => m.m === k && num(m.v) < 0).reduce((a,m) => a - num(m.v), 0);
  const fisse = c.fisse != null ? c.fisse : ricAttive(k).reduce((a,r) => a + num(r.v), 0);
  const ord = num(c.ordinario), entrate = stip + extra, spese = ord + ut + fisse;
  return {stip, extra, ut, fisse, ord, entrate, spese, risp:entrate - spese, quota:entrate > 0 ? (entrate - spese) / entrate : 0};
}
function tiroCorretto(k, c){
  const prima = num(c.ritmo != null ? c.ritmo : (D.snap[k] && D.snap[k].outMens != null ? D.snap[k].outMens : D.outMens));
  if (typeof c.accettato === 'number') return {t:'altre spese ' + eur(prima) + ' → ' + eur(c.accettato) + ' €/mese, accettato', cl:'acc'};
  if (c.proposta == null) return {t:'altre spese ' + eur(prima) + ' €/mese, nessuna correzione proposta', cl:''};
  if (Math.abs(num(c.proposta) - prima) < 1) return {t:'altre spese confermate a ' + eur(prima) + ' €/mese', cl:''};
  if (c.accettato === false) return {t:'proposto ' + eur(c.proposta) + ', tenuto ' + eur(prima) + ' €/mese', cl:''};
  return {t:'proposto ' + eur(c.proposta) + ' €/mese, nessuna scelta', cl:''};
}
function paintStorico(){
  const st = $('#storico'); if (!st) return;
  const a = document.activeElement;
  if (a && a.dataset && a.dataset.nota !== undefined && st.contains(a)) return;   // non disturbo mentre scrivi una nota
  const ks = Object.keys(D.chiusure || {}).sort().reverse().slice(0, 12);
  if (!ks.length){
    st.innerHTML = `<p class="note" style="margin:0">Ancora nessun mese chiuso. Il primo si chiude quando confermi i saldi del mese dopo: da lì si riempie la tabella degli ultimi 12 mesi.</p>`;
    return;
  }
  const B = ks.map(k => { const c = D.chiusure[k]; return {k, c, b:bilancioMese(k), prev:num(c.ritmo != null ? c.ritmo : (D.snap[k] && D.snap[k].outMens))}; });
  const pctTxt = q => (q < 0 ? '−' : '') + Math.round(Math.abs(q) * 100) + '%';
  const riga = (lab, b, prev, cl) => `<tr class="${cl || ''}"><th>${lab}</th><td>${eur(b.stip)}</td><td>${eur(b.fisse)}</td><td>${eur(b.ut)}</td>
    <td class="${prev && b.ord > prev + 0.5 ? 'neg' : ''}">${eur(b.ord)}${prev ? `<small>prev. ${eur(prev)}</small>` : ''}</td>
    <td class="${b.quota < 0 ? 'neg' : 'pos'}">${pctTxt(b.quota)}</td></tr>`;
  let h = `<div class="ctab-w"><table class="ctab"><thead><tr><th></th><th>Stipendio</th><th>Fisse</th><th>Una tantum</th><th>Ordinarie<small>reali</small></th><th>Risp.</th></tr></thead><tbody>`;
  for (const x of B) h += riga(esc(labBreve(x.k)), x.b, x.prev);
  if (B.length > 1){
    const m = f => B.reduce((t, x) => t + f(x), 0) / B.length;
    const mb = {stip:m(x => x.b.stip), fisse:m(x => x.b.fisse), ut:m(x => x.b.ut), ord:m(x => x.b.ord)};
    const ent = m(x => x.b.entrate), spe = m(x => x.b.spese);
    mb.quota = ent > 0 ? (ent - spe) / ent : 0;
    h += riga('Media', mb, m(x => x.prev), 'media');
  }
  h += `</tbody></table></div><p class="note" style="margin:-8px 0 18px">Ordinarie: quello che hai speso senza segnarlo, ricavato dai saldi. Sotto, in piccolo, il ritmo previsto in quel mese.</p>`;
  h += B.map(({k, c, b}) => {
    const pct = Math.round(Math.abs(b.quota) * 100), tiro = tiroCorretto(k, c);
    return `<div class="sto"><div class="h"><span>${esc(labMese(k))}</span>
        <b class="${b.risp >= 0 ? 'pos' : 'neg'}">${b.risp >= 0 ? 'risparmiato ' + pct + '%' : 'sforato ' + eur(-b.risp) + ' €'}</b></div>
      <div class="d"><span><b>entrate ${eur(b.entrate)}</b></span><span>stipendio ${eur(b.stip)}</span>${b.extra ? `<span>extra ${eur(b.extra)}</span>` : ''}</div>
      <div class="d"><span><b>spese ${eur(b.spese)}</b></span><span>ordinarie ${eur(b.ord)}</span>${b.fisse ? `<span>fisse ${eur(b.fisse)}</span>` : ''}${b.ut ? `<span>una tantum ${eur(b.ut)}</span>` : ''}</div>
      ${c.buoniRic != null || c.buoniUsati != null ? `<div class="d"><span><b>buoni pasto</b></span><span>ricevuti ${eur(c.buoniRic)}</span><span>usati ${eur(c.buoniUsati)}</span></div>` : ''}
      ${c.carta != null ? `<div class="d"><span><b>carta</b></span><span>speso ${eur(c.carta)}</span><span>stimato ${eur(num(c.cartaPian) + num(c.ccOutK))}</span></div>` : ''}
      ${c.nParz ? `<div class="d"><span>${c.nParz} ${c.nParz === 1 ? 'aggiornamento' : 'aggiornamenti'} a metà mese, scarto ${num(c.scartoParz) > 0 ? '+' : '−'}${eur(Math.abs(num(c.scartoParz)))}</span></div>` : ''}
      <div class="d"><span class="${c.scarto > 0 ? 'neg' : 'pos'}">rispetto al previsto: ${c.scarto > 0 ? 'speso ' + eur(c.scarto) + ' in più' : 'avanzati ' + eur(-c.scarto)}</span></div>
      <div class="d tiro ${tiro.cl}"><span><b>tiro</b> ${esc(tiro.t)}</span></div>
      <textarea class="cnota" data-nota="${k}" rows="2" maxlength="2000" placeholder="Cosa è cambiato, cosa correggere…" aria-label="Note di ${esc(labMese(k))}">${esc(c.nota || '')}</textarea></div>`;
  }).join('');
  st.innerHTML = h;
}

function paintTotConti(){
  for (const t of Object.keys(TIPI)){ const el = document.getElementById('sub-' + t); if (el) el.textContent = eur(sommaTipo(t)) + ' €'; }
  const prev = sommaTipo('previdenza'), tot = D.conti.reduce((s,c) => s + num(c.v), 0) - prev;
  $('#totConti').innerHTML = eur(tot) + ' €' + (prev ? `<small class="conprev">con previdenza ${eur(tot + prev)} €</small>` : '');
}

function notaGiorno(){
  const r = (num(D.outMens) + pacMensile()) / (365/12);
  $('#notaGiorno').textContent = 'Ritmo costante: ' + r.toFixed(2).replace('.', ',') + ' € al giorno (spese + PAC) in tutti i mesi.';
}
function setDataSaldi(){
  const [y,m] = meseCorr().split('-').map(Number);
  $('#dataSaldi').textContent = MESIL[m-1] + ' ' + y;
}

/* ---------- chiusura del mese ---------- */
function paintChiusura(){
  const ch = $('#chiusura');
  const mc = meseCorr(), sn = D.snap[mc];
  $('#badgeConti').classList.toggle('hidden', !!sn || !D.rolling);
  if (!D.rolling){ ch.innerHTML = ''; return; }
  if (!sn){
    ch.innerHTML = `<div class="banner"><b>${esc(T('bT'))} ${esc(labMese(mc))}</b>
      <p>${esc(T('bP'))}</p>
      <button class="btn primary wide" data-act="aggiornaSaldi">${esc(T('bBtn'))}</button></div>`;
    return;
  }
  const cartaTxt = D.cc ? (sn.carta != null ? ` · carta di ${esc(labMese(shift(mc,-1)))}: ${eur(sn.carta)} €` : ` · carta di ${esc(labMese(shift(mc,-1)))} da scrivere`) : '';
  // dopo i primi giorni del mese (stipendio e addebito carta passati) non mostro più niente: i saldi si aggiornano da Conti
  if (mc === meseOggi() && new Date().getDate() > Math.max(10, num(D.gCC))){ ch.innerHTML = ''; return; }
  let h = `<div class="riga"><span>Saldi di ${esc(labMese(mc))} confermati al giorno ${sn.g}${cartaTxt}</span><button class="btn sm" data-act="aggiornaSaldi">Aggiorna</button></div>`;
  const oggi = new Date();
  const [y,m] = mc.split('-').map(Number);
  if (D.rolling && mc === meseOggi() && sn.stip == null && sn.rinvio !== oggi.toDateString() && oggi.getDate() >= feriale(y, m, num(D.gStip))){
    const ultimiBuoni = Object.keys(D.snap).sort().reverse().map(k => D.snap[k].buoniRic).find(v => v != null);
    h += `<div class="stip"><span>È arrivato lo stipendio di ${esc(labMese(mc))}? Scrivi il bonifico e i buoni pasto accreditati.</span>
      <label class="sl">Stipendio<input id="stipMese" class="imp" inputmode="decimal" placeholder="${esc(fmtIn(D.inMens))}" autocomplete="off"></label>
      <label class="sl">Buoni pasto<input id="buoniMese" class="imp" inputmode="decimal" placeholder="${esc(ultimiBuoni != null ? fmtIn(ultimiBuoni) : '0')}" autocomplete="off"></label>
      <button class="btn primary" data-act="stipOk">Ok</button>
      <button class="btn sm" data-act="stipRinvia">Non ancora</button></div>`;
  }
  ch.innerHTML = h;
}

function saldiOra(){ return {op:sommaTipo('operativo'), ris:sommaTipo('riserva'), inv:sommaTipo('investito'), buoni:sommaTipo('buoni')}; }

function mediana(v){
  const a = v.slice().sort((x,y) => x - y), n = a.length;
  if (!n) return 0;
  return n % 2 ? a[(n-1)/2] : (a[n/2 - 1] + a[n/2]) / 2;
}
function simulaMese(k){ const r = simulaRiga(k); return r ? r.op + r.ris : null; }
function simulaRiga(k){
  // mese k ripartendo dai saldi confermati di k, con tutto quello che è segnato adesso
  if (!D.rolling || !D.snap[k]) return null;
  const [y1,m1] = k.split('-').map(Number), [y0,m0] = meseOggi().split('-').map(Number);
  const offPrima = uiOff, outPrima = D.outMens;
  try {
    uiOff = (y1-y0)*12 + (m1-m0);
    if (D.snap[k].outMens != null) D.outMens = num(D.snap[k].outMens);
    return calcola().righe.find(x => x.key === k) || null;
  } finally { uiOff = offPrima; D.outMens = outPrima; }
}
function previsioneMese(mese){
  // previsione di fine mese (operativo + riserva) con i dati di adesso
  const R = calcola();
  return R.righe[0].op + R.righe[0].ris;
}
function ricalcolaChiusura(k){
  // spesa ordinaria vera = quello che manca dai saldi + quello che è finito sulla carta in più del previsto
  const c = D.chiusure[k];
  const corr = c.carta != null ? (num(c.carta) - num(c.ccOutK)) - num(c.cartaPian) : 0;
  c.scarto = c.previsto - c.reale + corr + num(c.scartoParz);
  c.ordinario = Math.max(0, num(c.ritmo) + c.scarto*(365/12)/Math.max(1, num(c.gg) + num(c.ggParz)));
}
// 13ª e 14ª: una tantum automatiche, 80% della media degli stipendi dei 12 mesi prima (quelli scritti in app, la base per i mesi futuri)
function stipDi(k){ const s = D.snap[k]; if (s && s.stip != null) return num(s.stip); return k >= meseCorr() ? num(D.inMens) : 0; }
function valoreMensilita(k){ let t = 0; for (let i = 0; i < 12; i++) t += stipDi(shift(k, -i)); return Math.round(0.8 * t / 12); }
function syncMensilita(){
  let cambiato = false;
  const mc = meseCorr(), fin = fine(), y0 = +mc.slice(0, 4), yF = +fin.slice(0, 4);
  for (const [tipo, nome] of [['13','13ª'], ['14','14ª']]){
    const on = D['m' + tipo] && num(D.inMens) > 0, mm = String(D['m' + tipo + 'm']).padStart(2, '0'), g = D['m' + tipo + 'g'];
    // voci automatiche future non toccate a mano: spente → via, mese o giorno cambiati → le sposto
    for (let i = D.movs.length - 1; i >= 0; i--){
      const m = D.movs[i];
      if (m.auto !== tipo || m.man || m.m <= mc) continue;
      if (!on){ D.movs.splice(i, 1); cambiato = true; continue; }
      const k = m.m.slice(0, 4) + '-' + mm;
      if (m.m !== k || m.g !== g){ m.m = k; m.g = g; cambiato = true; }
    }
    if (!on) continue;
    for (let y = y0; y <= yF; y++){
      const k = y + '-' + mm;
      if (k <= mc || k > fin || D.autoNo.includes(tipo + ':' + y)) continue;
      const ex = D.movs.find(m => m.auto === tipo && m.m.slice(0, 4) === String(y));
      if (!ex){
        const re = tipo === '13' ? /13|tredic/i : /14|quattord/i;   // già scritta a mano quell'anno: vince quella
        if (D.movs.some(m => m.m.slice(0, 4) === String(y) && num(m.v) > 0 && !m.auto && re.test(m.n))) continue;
        D.movs.push({n:nome, m:k, g, v:valoreMensilita(k), cc:false, s:1, auto:tipo}); cambiato = true;
      } else if (!ex.man){
        const v = valoreMensilita(ex.m);
        if (Math.abs(num(ex.v) - v) >= 1){ ex.v = v; cambiato = true; }
      }
    }
  }
  return cambiato;
}
// il punto del mese chiuso: previsto contro reale, carta, riserva, investimenti
function puntoMese(k, mese){
  const c = D.chiusure[k], sp = D.snap[k] || {}, sn = D.snap[mese] || {};
  if (!c || c.previsto == null) return '';
  const cassa = num(c.previsto) - num(c.reale) + num(c.scartoParz);          // scarto visto sui conti
  const corr = c.carta != null ? (num(c.carta) - num(c.ccOutK)) - num(c.cartaPian) : 0;   // scarto della carta, ancora da addebitare
  const tot = cassa + corr;
  const parte = (v, cosa) => Math.abs(v) < 1 ? null : eur(Math.abs(v)) + ' € ' + (v > 0 ? 'in più' : 'in meno') + ' ' + cosa;
  const r = [];
  const esito = v => Math.abs(v) < 1 ? 'in linea col previsto' : eur(Math.abs(v)) + ' € ' + (v > 0 ? 'oltre il previsto' : 'avanzati');
  r.push(`Previsto ${eur(num(c.reale) + cassa)} €, arrivato a ${eur(num(c.reale))} €: <b>${esito(cassa)}</b>.`);
  if (c.carta != null){
    r.push(`Carta: estratto ${eur(num(c.carta))} €, previsti ${eur(num(c.cartaPian) + num(c.ccOutK))} €: ${parte(corr, '') ? eur(Math.abs(corr)) + ' € ' + (corr > 0 ? 'in più' : 'in meno') : 'come previsto'}.`);
    if (Math.abs(corr) >= 1) r.push(`In tutto, carta compresa: <b>${esito(tot)}</b>.`);
  }
  const stipK = sp.stip != null ? num(sp.stip) : null;
  const pos = D.movs.filter(m => m.m === k && num(m.v) > 0);
  const mens = pos.filter(m => m.auto || /13|14|tredic|quattord/i.test(m.n)), ex = pos.filter(m => !mens.includes(m));
  const stipU = stipK != null ? stipK : num(sp.outMens != null && sp.inMens != null ? sp.inMens : D.inMens);
  const ent = ['stipendio ' + eur(stipU) + ' €' + (stipK != null ? '' : ' (previsto, non segnato)')]
    .concat(mens.map(m => (m.n || 'mensilità') + ' ' + eur(num(m.v)) + ' €'))
    .concat(ex.length ? ['extra ' + eur(ex.reduce((t,m) => t + num(m.v), 0)) + ' € (' + ex.length + (ex.length === 1 ? ' voce)' : ' voci)')] : [])
    .concat(num(c.buoniRic) > 0 ? ['buoni ' + eur(num(c.buoniRic)) + ' €'] : []);
  const totE = stipU + pos.reduce((t,m) => t + num(m.v), 0) + num(c.buoniRic);
  r.push(`Entrate: ${ent.join(', ')}. Totale ${eur(totE)} €.`);
  if (sp.ris != null && sn.ris != null){
    const giu = num(sp.ris) - num(sn.ris);
    r.push(giu >= 1 ? `Riserva: toccata per <b>${eur(giu)} €</b>.` : 'Riserva: non toccata.');
  }
  const S = D.snapInv;
  if (S.length > 1 && S[S.length - 2].d.slice(0, 7) === k){
    const g = rendimento(S[S.length - 2], S[S.length - 1]).tot.guad;
    r.push(`Investimenti: ${g >= 0 ? '+' : '−'}${eur(Math.abs(g))} € sul mese${sn.sb != null ? ', saveback arrivato ' + num(sn.sb).toFixed(2).replace('.', ',') + ' € (previsti ' + eur(num(D.saveback)) + ' €)' : ''}.`);
  }
  return `<div class="punto">${r.map(x => `<p>${x}</p>`).join('')}</div>`;
}
function salvaSnap(carta, parz, sb){
  uiOff = 0;
  const mese = meseCorr(), prev = shift(mese, -1), s = saldiOra();
  const sp = D.snap[prev];
  let chiuso = null, ricalcolato = false;
  const rk = sp ? simulaRiga(prev) : null;
  const sim = rk ? rk.op + rk.ris : null;
  const previsto = sim != null ? sim : (sp ? sp.prevFine : null);
  if (sp && !D.chiusure[prev] && previsto != null){
    const reale = s.op + s.ris;
    const [py,pm] = prev.split('-').map(Number);
    const gg = Math.max(1, giorniMese(py, pm) - clamp(num(sp.g), 0, giorniMese(py, pm)));   // giorni davvero previsti
    D.chiusure[prev] = {previsto, reale, scarto:0, ordinario:0, ritmo:num(sp.outMens != null ? sp.outMens : D.outMens), gg,
      cartaPian:num(D.ccm[prev]) + num(rk && rk.auto), ccOutK:num(rk && rk.ccOut)};
    if (carta != null) D.chiusure[prev].carta = carta;
    // aggiornamenti a metà mese: i loro scarti entrano nella chiusura
    const pz = (D.parziali && D.parziali[prev]) || [];
    if (pz.length){
      D.chiusure[prev].scartoParz = pz.reduce((t, p) => t + num(p.scarto), 0);
      D.chiusure[prev].ggParz = pz.reduce((t, p) => t + Math.max(0, num(p.a) - num(p.da)), 0);
      D.chiusure[prev].nParz = pz.length;
    }
    ricalcolaChiusura(prev);
    const bm = bilancioMese(prev);
    Object.assign(D.chiusure[prev], {stip:bm.stip, extra:bm.extra, ut:bm.ut, fisse:bm.fisse});
    if (sp.buoniRic != null || num(sp.buoni) || num(s.buoni)){
      // i buoni arrivano col giorno dello stipendio: se i saldi erano già dopo, sono già nel saldo di partenza
      const ric = num(sp.buoniRic), dentro = num(sp.g) >= feriale(py, pm, num(D.gStip));
      D.chiusure[prev].buoniRic = ric;
      D.chiusure[prev].buoniUsati = Math.max(0, num(sp.buoni) + (dentro ? 0 : ric) - num(s.buoni));
    }
    chiuso = prev;
  } else if (D.chiusure[prev] && D.chiusure[prev].gg != null && (carta != null ? carta : null) !== (D.chiusure[prev].carta != null ? D.chiusure[prev].carta : null)){
    // estratto scritto o corretto dopo la chiusura: ricalcolo il mese chiuso
    if (carta != null) D.chiusure[prev].carta = carta; else delete D.chiusure[prev].carta;
    ricalcolaChiusura(prev); ricalcolato = true;
  }
  let msgParz = null;
  if (parz){
    const reale = s.op + s.ris, scarto = parz.previsto - reale;
    D.parziali[mese] = D.parziali[mese] || [];
    D.parziali[mese].push({da:parz.da, a:parz.a, previsto:parz.previsto, reale, scarto});
    msgParz = 'Dal ' + parz.da + ' al ' + parz.a + ': ' + (scarto > 0 ? 'speso ' + eur(scarto) + ' € in più' : 'avanzati ' + eur(-scarto) + ' €') + ' rispetto al previsto';
  }
  const vecchio = D.snap[mese] || {};
  D.snap[mese] = {g:num(D.gStart), ...s, outMens:num(D.outMens), prevFine:null};
  if (vecchio.stip != null) D.snap[mese].stip = vecchio.stip;
  if (vecchio.buoniRic != null) D.snap[mese].buoniRic = vecchio.buoniRic;
  if (carta != null) D.snap[mese].carta = carta;
  if (sb != null) D.snap[mese].sb = sb; else if (sb === undefined && vecchio.sb != null) D.snap[mese].sb = vecchio.sb;   // campo svuotato = cancellato
  registraSnapInv(mese, D.gStart);
  D.snap[mese].prevFine = previsioneMese(mese);
  salva();
  renderAll();
  if (!chiuso && msgParz){ toast(msgParz); return; }
  if (!chiuso){ toast(ricalcolato ? labMese(prev) + ' ricalcolato con la carta: spesa ordinaria ' + eur(D.chiusure[prev].ordinario) + ' €/mese' : T('tSaldi')); return; }
  const ord = D.chiusure[chiuso].ordinario;
  const punto = puntoMese(chiuso, mese);
  if (!D.autoRitmo){
    toast(labMese(chiuso) + ' chiuso: spesa ordinaria ' + eur(ord) + ' €/mese');
    if (punto) modal({title: labMese(chiuso) + ' chiuso', body: punto, buttons:[{label:'Ok', cls:'primary'}]});
    return;
  }
  // ritmo: mediana degli ultimi mesi chiusi, da confermare
  const ks = Object.keys(D.chiusure).sort().slice(-clamp(num(D.mediaMesi)||3, 1, 12));
  const proposta = Math.round(mediana(ks.map(k => num(D.chiusure[k].ordinario))));
  const attuale = Math.round(num(D.outMens));
  D.chiusure[chiuso].proposta = proposta; salva();
  if (Math.abs(proposta - attuale) < 1){
    toast(labMese(chiuso) + ' chiuso: il ritmo resta ' + eur(attuale) + ' €/mese');
    if (punto) modal({title: labMese(chiuso) + ' chiuso', body: punto + `<p>Il ritmo resta <b>${eur(attuale)} €/mese</b>.</p>`, buttons:[{label:'Ok', cls:'primary'}]});
    return;
  }
  const dettaglio = ks.map(k => `<div class="ev"><span>${esc(labMese(k))}</span><b>${eur(D.chiusure[k].ordinario)} €</b></div>`).join('');
  modal({
    title: labMese(chiuso) + ' chiuso',
    body: punto + `<p>Dai saldi risulta una spesa ordinaria di <b>${eur(ord)} €/mese</b>.</p>
      <p>Propongo di passare <b>"Altre spese" da ${eur(attuale)} a ${eur(proposta)} €/mese</b>: è la mediana ${ks.length > 1 ? 'degli ultimi ' + ks.length + ' mesi chiusi' : "dell'unico mese chiuso"}.</p>
      ${ks.length > 1 ? `<div class="eventi">${dettaglio}</div>` : ''}`,
    buttons: [
      {label:'Accetto ' + eur(proposta) + ' €', cls:'primary', onClick: () => {
        D.outMens = proposta;
        D.chiusure[chiuso].accettato = proposta;
        D.snap[mese].outMens = proposta;
        D.snap[mese].prevFine = previsioneMese(mese);
        salva(); renderAll(); toast('Ritmo aggiornato: ' + eur(proposta) + ' €/mese');
      }},
      {label:'Tengo ' + eur(attuale) + ' €', onClick: () => { D.chiusure[chiuso].accettato = false; salva(); }}
    ]
  });
}

function apriAggiornaSaldi(){
  const mc = meseCorr(), pv = shift(mc, -1), snMc = D.snap[mc] || {};
  const cartaPrev = num(D.ccm[pv]) + Math.abs(D.movs.filter(x => x.cc && x.m === pv && num(x.v) < 0).reduce((a,x) => a + num(x.v), 0));
  const campoCarta = D.cc ? `<label class="sr"><span>Speso con la carta a ${esc(labMese(pv))}<small>addebito il ${num(D.gCC)} · stimato ${eur(cartaPrev)} €</small></span>
      <input class="imp" inputmode="decimal" id="scCarta" value="${snMc.carta != null ? esc(fmtIn(snMc.carta)) : ''}" placeholder="${esc(T('nonSo'))}" autocomplete="off"></label>` : '';
  const campoSb = D.conti.some(c => c.t === 'investito') ? `<label class="sr"><span>Saveback ricevuto a ${esc(labMese(mc))}<small>impostato ${eur(num(D.saveback))} € al mese</small></span>
      <input class="imp" inputmode="decimal" id="scSb" value="${snMc.sb != null ? esc(fmtIn(snMc.sb)) : ''}" placeholder="${esc(T('nonSo'))}" autocomplete="off"></label>` : '';
  const gOggi = mc === meseOggi() ? new Date().getDate() : num(D.gStart);
  const righe = D.conti.map((c,i) => c.t === 'previdenza' ? '' : `<label class="sr"><span>${esc(c.n || 'Senza nome')}<small>${TIPI[c.t]}</small></span>
      <input class="imp" inputmode="decimal" data-sc="${i}" value="${esc(fmtIn(c.v))}" autocomplete="off"></label>`).join('');
  modal({
    title: 'Saldi di ' + labMese(mc),
    body: `<p class="note" style="margin:0 0 8px">Scrivi i saldi di oggi, poi conferma.</p>
      <label class="sr"><span>Saldi al giorno<small>${esc(labMese(mc))}</small></span><input class="imp" inputmode="numeric" id="scG" value="${gOggi}" autocomplete="off"></label>
      ${righe || '<p class="vuoto">Nessun conto: aggiungine uno nella scheda Conti.</p>'}
      ${campoCarta}${campoSb}`,
    buttons: [{label:'Conferma saldi', cls:'primary', onClick: m => {
      const gNuovo = clamp(Math.round(num(m.querySelector('#scG').value)), 0, 31);
      let parz = null;
      if (D.snap[mc] && mc === meseOggi() && gNuovo > num(D.gStart)){
        uiOff = 0;
        const r0 = calcola().righe.find(x => x.key === mc), p = r0 && r0.serie.find(x => x.g === gNuovo);
        if (p) parz = {da:num(D.gStart), a:gNuovo, previsto:p.disp};
      }
      const dSaldi = mc + '-' + String(clamp(gNuovo, 1, 31)).padStart(2, '0');
      m.querySelectorAll('[data-sc]').forEach(inp => { const c = D.conti[+inp.dataset.sc]; if (c){ c.v = num(inp.value); c.dv = dSaldi; c.vRif = c.v; } });
      D.gStart = clamp(Math.round(num(m.querySelector('#scG').value)), 0, 31);
      const ic = m.querySelector('#scCarta');
      const is = m.querySelector('#scSb');
      salvaSnap(ic && String(ic.value).trim() !== '' ? Math.max(0, num(ic.value)) : null, parz, !is ? undefined : String(is.value).trim() !== '' ? Math.max(0, num(is.value)) : null);
    }}]
  });
}

function salvaStip(){
  const el = $('#stipMese'); if (!el) return;
  const v = num(el.value);
  if (!v){ toast("Scrivi l'importo del bonifico"); el.focus(); return; }
  const mc = meseCorr(); D.snap[mc] = D.snap[mc] || {};
  D.snap[mc].stip = v;
  const b = $('#buoniMese'); if (b && String(b.value).trim() !== '') D.snap[mc].buoniRic = Math.max(0, num(b.value));
  // il bonifico vale per questo mese; le entrate dei mesi futuri cambiano solo col tuo sì
  const base = Math.round(num(D.inMens)), diff = v - base;
  const ks = Object.keys(D.snap).filter(k => k <= mc && D.snap[k].stip != null).sort().slice(-3);
  const media = Math.round(ks.reduce((t,k) => t + num(D.snap[k].stip), 0) / ks.length);
  const bPrima = Object.keys(D.snap).filter(k => k < mc && D.snap[k].buoniRic != null).sort().map(k => D.snap[k].buoniRic).pop();
  const r = [`Arrivati ${eur(v)} €, previsti ${eur(base)} €: <b>${Math.abs(diff) < 1 ? 'come previsto' : eur(Math.abs(diff)) + ' € ' + (diff > 0 ? 'in più' : 'in meno') + ', il fine mese ' + (diff > 0 ? 'sale' : 'scende') + ' di ' + eur(Math.abs(diff)) + ' €'}</b>.`];
  if (D.snap[mc].buoniRic != null) r.push(`Buoni ${eur(D.snap[mc].buoniRic)} €${bPrima != null ? ', il mese scorso ' + eur(bPrima) + ' €' : ''}.`);
  if (ks.length > 1) r.push(`Media degli ultimi ${ks.length} stipendi: ${eur(media)} €.`);
  salva(); renderAll();
  const chiedi = Math.abs(media - base) >= 1;
  if (chiedi) r.push(`Aggiorno le entrate dei mesi futuri da ${eur(base)} a <b>${eur(media)} €</b>?`);
  modal({title:'Stipendio di ' + labMese(mc), body:`<div class="punto">${r.map(x => `<p>${x}</p>`).join('')}</div>`,
    buttons: chiedi ? [
      {label:'Sì, ' + eur(media) + ' €', cls:'primary', onClick: () => { D.inMens = media; salva(); renderAll(); toast('Entrate aggiornate: ' + eur(media) + ' €/mese'); }},
      {label:'No, tengo ' + eur(base) + ' €'}
    ] : [{label:'Ok', cls:'primary'}]});
}
function rinviaStip(){
  const mc = meseCorr(); D.snap[mc] = D.snap[mc] || {};
  D.snap[mc].rinvio = new Date().toDateString();
  salva(); paint();
}

/* =========================================================
   Liste modificabili
   ========================================================= */
function rangeMesi(extra){
  const set = new Set();
  let k = shift(meseOggi(), -24);
  const fineR = '2031-12';
  while (k <= fineR){ set.add(k); k = shift(k, 1); }
  (extra || []).forEach(x => { if (okMese(x)) set.add(x); });
  return [...set].sort();
}
function optMesi(val, vuoto){
  return (vuoto != null ? `<option value=""${!val ? ' selected' : ''}>${esc(vuoto)}</option>` : '')
    + rangeMesi([val]).map(k => `<option value="${k}"${k === val ? ' selected' : ''}>${labMedio(k)}</option>`).join('');
}

function infoStima(c){
  const oggi = isoOggi(), parti = [];
  if (c.dv && c.dv < oggi) parti.push(`stima a oggi <b>${eur(stimaConto(c, num(c.v), c.dv, oggi))} €</b> (saldo vero del ${esc(labData(c.dv))})`);
  const s = D.scost.filter(x => x.id === c.id).pop();
  if (s){ const sc = s.reale - s.stimato; parti.push(`ultimo controllo ${esc(labData(s.d))}: stimato ${eur(s.stimato)}, reale ${eur(s.reale)} <span class="${sc < 0 ? 'neg' : 'pos'}">(${sc >= 0 ? '+' : '−'}${eur(Math.abs(sc))})</span>`); }
  return parti.length ? `<p class="cstima">${parti.join(' · ')}</p>` : '';
}
function renderConti(){
  const GR = [['operativo','var(--op)','Ci passano stipendio e spese di tutti i giorni. % netto: interessi sul saldo'],
              ['riserva','var(--ris)',"Si tocca solo se l'operativo e la carta non bastano"],
              ['investito','var(--tot)','PAC, saveback e rendimento stimato'],
              ['buoni','var(--buoni)','Buoni pasto: si spendono solo in negozio'],
              ['previdenza','var(--dim)','Fondo pensione bloccato, escluso dai calcoli. Rendimento e versamenti dalla busta mostrano come cresce. Si aggiorna qui']];
  const riga = (c, i, t) => `<div class="conto">
        <input class="nome" value="${esc(c.n)}" data-conto="${i}" data-f="n" placeholder="Nome del conto" aria-label="Nome del conto" autocomplete="off">
        <input class="imp" inputmode="decimal" value="${esc(fmtIn(c.v))}" data-conto="${i}" data-f="v" aria-label="Saldo" autocomplete="off">
        <div class="cmeta">
          <label class="tsel">Tipo<select data-conto="${i}" data-f="t" aria-label="Tipo">${Object.keys(TIPI).map(k => `<option value="${k}"${k === c.t ? ' selected' : ''}>${TIPI[k]}</option>`).join('')}</select></label>
          ${t === 'operativo' || t === 'riserva' ? `<label class="tsel trate">% netto<input class="imp" inputmode="decimal" data-conto="${i}" data-f="r" value="${c.r != null ? esc(fmtIn(c.r)) : ''}" placeholder="0" aria-label="Interessi % annui netti" autocomplete="off"></label>` : ''}
          <button class="x" data-act="delConto" data-i="${i}" aria-label="Elimina conto">×</button>
        </div>
        ${t === 'investito' ? `<div class="invx">
          <label>Rend. % annuo<input class="imp" inputmode="decimal" data-conto="${i}" data-f="r" value="${c.r != null ? esc(fmtIn(c.r)) : ''}" placeholder="${esc(fmtIn(D.rend))}" autocomplete="off"></label>
          <label>PAC €<input class="imp" inputmode="decimal" data-conto="${i}" data-f="pacImp" value="${num(c.pacImp) ? esc(fmtIn(c.pacImp)) : ''}" placeholder="0" autocomplete="off"></label>
          <label>Frequenza<select data-conto="${i}" data-f="pacFreq"><option value="">Nessun PAC</option>${Object.entries(FREQ).map(([k,v]) => `<option value="${k}"${c.pacFreq === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
        </div>` : ''}
        ${cresceDaSolo(c) ? infoStima(c) : ''}
        ${t === 'previdenza' ? `<div class="invx">
          <label>Rend. % annuo<input class="imp" inputmode="decimal" data-conto="${i}" data-f="r" value="${c.r != null ? esc(fmtIn(c.r)) : ''}" placeholder="0" autocomplete="off"></label>
          <label>Versi €/mese<input class="imp" inputmode="decimal" data-conto="${i}" data-f="vers" value="${num(c.vers) ? esc(fmtIn(c.vers)) : ''}" placeholder="0" autocomplete="off"></label>
          <span></span>
        </div>` : ''}</div>`;
  let h = '';
  // conto appena aggiunto: in cima e a contrasto, finché non scegli il tipo
  const iN = contoNuovo ? D.conti.findIndex(c => c.id === contoNuovo) : -1;
  if (iN < 0) contoNuovo = null;
  else h += `<div class="conto-nuovo"><p class="nuovo-t">Nuovo conto: scrivi nome e saldo, poi scegli il tipo</p>${riga(D.conti[iN], iN, D.conti[iN].t)}</div>`;
  for (const [t,col,desc] of GR){
    const sel = D.conti.map((c,i) => ({c,i})).filter(o => o.c.t === t && o.i !== iN);
    h += `<section class="tgrp" style="--tc:${col}">
      <div class="grp"><span><i class="tdot"></i>${TIPI[t]}</span><b id="sub-${t}"></b></div>
      <p class="tdesc">${esc(desc)}</p>`;
    for (const {c,i} of sel) h += riga(c, i, t);
    if (!sel.length) h += `<p class="vuoto" style="margin:8px 0;text-align:left;font-size:calc(12.5px * var(--fz))">Nessun conto di questo tipo</p>`;
    h += `</section>`;
  }
  $('#conti').innerHTML = h;
  paintTotConti();
}

function statoRic(r){
  const k = meseCorr();
  if (r.a < k) return {t:'Conclusa a ' + labMedio(r.a), on:false};
  if (r.da > k) return {t:'Parte a ' + labMedio(r.da) + ', ultima ' + labMedio(r.a), on:false};
  const [y,m] = r.a.split('-').map(Number), [y0,m0] = k.split('-').map(Number);
  const rest = (y-y0)*12 + (m-m0) + 1;
  return {t:'Attiva · ' + (rest === 1 ? 'ultima rata questo mese' : rest + ' rate, ultima ' + labMedio(r.a)), on:true};
}
function renderRics(){
  let h = '';
  D.rics.forEach((r,i) => {
    const s = statoRic(r);
    h += `<div class="item">
      <input class="nome" value="${esc(r.n)}" data-ric="${i}" data-f="n" placeholder="Descrizione" autocomplete="off">
      <div class="r2">
        <label class="gg">Giorno <input inputmode="numeric" value="${r.g}" data-ric="${i}" data-f="g" autocomplete="off"></label>
        <div class="imp-w"><span class="segno neg" style="display:inline-flex;align-items:center;justify-content:center">−</span>
          <input class="imp" inputmode="decimal" value="${esc(fmtIn(r.v, true))}" placeholder="0" data-ric="${i}" data-f="v" aria-label="Importo" autocomplete="off"></div>
      </div>
      <div class="r2">
        <label>Dal mese<select data-ric="${i}" data-f="da">${optMesi(r.da)}</select></label>
        <label>Al mese<select data-ric="${i}" data-f="a">${optMesi(r.a)}</select></label>
      </div>
      <div class="r3"><div class="stato sp ${s.on ? 'on' : ''}">${esc(s.t)}</div><button class="x" data-act="delRic" data-i="${i}" aria-label="Elimina">×</button></div>
    </div>`;
  });
  $('#rics').innerHTML = h || `<p class="vuoto">Nessuna spesa fissa</p>`;
}

function ordinaMovs(){ D.movs.sort((a,b) => a.m === b.m ? (num(a.g)||15) - (num(b.g)||15) : (a.m < b.m ? -1 : 1)); }
function renderFiltro(){
  const conta = {}; D.movs.forEach(x => conta[x.m] = (conta[x.m] || 0) + 1);
  if (filtro === null) filtro = meseCorr();
  const ks = [...new Set(mesiDa(inizio(), nMesi(inizio(), fine())).map(x => x.key).concat(D.movs.map(x => x.m)).concat([meseCorr()]).concat(filtro ? [filtro] : []))].sort();
  const f = $('#filtroMese');
  f.innerHTML = `<option value="">Tutti i mesi · ${D.movs.length}</option>`
    + ks.map(k => `<option value="${k}">${esc(labMese(k))}${conta[k] ? ' · ' + conta[k] : ''}</option>`).join('');
  f.value = filtro;
}
function renderMovs(){
  ordinaMovs();
  renderFiltro();
  let h = '';
  D.movs.forEach((m,i) => {
    if (filtro && m.m !== filtro) return;
    const neg = segno(m) < 0;
    const nuovo = m === movNuovo;
    h += `<div class="item${nuovo ? ' nuovo' : ''}" id="mov-${i}">${nuovo ? `<div class="nuovo-t">${esc(T('nuova'))}</div>` : ''}
      <input class="nome" value="${esc(m.n)}" data-mov="${i}" data-f="n" placeholder="Descrizione" autocomplete="off">
      <div class="r2">
        <select data-mov="${i}" data-f="m" aria-label="Mese">${optMesi(m.m)}</select>
        <div class="imp-w">
          <button class="segno ${neg ? 'neg' : 'pos'}" data-act="segno" data-i="${i}" aria-label="${neg ? 'Uscita' : 'Entrata'}">${neg ? '−' : '+'}</button>
          <input class="imp" inputmode="decimal" value="${esc(fmtIn(Math.abs(m.v), true))}" placeholder="0" data-mov="${i}" data-f="v" aria-label="Importo" autocomplete="off">
        </div>
      </div>
      <div class="r3">
        <label class="gg">Giorno <input inputmode="numeric" value="${m.g}" data-mov="${i}" data-f="g" autocomplete="off"></label>
        <span class="sp"></span>
        <button class="chip ${m.cc ? 'on' : ''}" data-act="cc" data-i="${i}" aria-pressed="${m.cc}">Carta</button>
        <button class="ico" data-act="dupMov" data-i="${i}" aria-label="Copia al mese dopo">⧉</button>
        <button class="x" data-act="delMov" data-i="${i}" aria-label="Elimina">×</button>
      </div>${m.auto ? `<p class="auto-n">${m.man ? 'Modificata a mano: resta così' : 'Calcolata: 80% della media degli stipendi, si aggiorna da sola'}</p>` : ''}</div>`;
  });
  $('#movs').innerHTML = h || `<p class="vuoto">${filtro ? 'Nessun movimento a ' + esc(labMese(filtro)) : 'Nessun movimento'}</p>`;
}

function syncPac(){
  $$('#conti select[data-f="pacFreq"]').forEach(sel => { const c = D.conti[+sel.dataset.conto]; if (c && sel !== document.activeElement) sel.value = c.pacFreq || ''; });
  const f = $('[data-k="savMens"]');
  if (pacPerConto()){ f.disabled = true; f.value = fmtIn(Math.round(pacMensile()*100)/100); $('#notaPac').textContent = 'PAC calcolato dai conti investiti (scheda Conti): ' + eur(pacMensile()) + ' € al mese.'; }
  else { if (f.disabled){ f.disabled = false; f.value = fmtIn(D.savMens); } $('#notaPac').textContent = ''; }
}
function renderScenario(){
  const att = document.activeElement;
  $$('[data-k]').forEach(el => {
    if (el === att) return;
    const k = el.dataset.k;
    el.value = (k === 'gStart' || k === 'gCC' || k === 'gStip' || k === 'nVista' || k === 'mediaMesi' || /^m1[34][mg]$/.test(k)) ? String(num(D[k])) : fmtIn(D[k]);
  });
  $$('[data-sw]').forEach(el => { el.checked = !!D[el.dataset.sw]; });
  $$('[data-km]').forEach(el => {
    const k = el.dataset.km, vuoto = el.dataset.vuoto;
    let v = D[k];
    if (!v && (k === 'start' || k === 'end')) v = k === 'start' ? meseOggi() : shift(meseOggi(), 11);
    el.innerHTML = optMesi(v, vuoto != null ? vuoto : null);
    el.value = v || '';
  });
  $('#dateFisse').style.display = D.rolling ? 'none' : '';
  $('#rendBox').style.display = D.rendOn ? '' : 'none';
  syncPac();
}

function renderAccount(){
  const a = $('#account');
  if (SY.mode === 'cloud' && SY.uid){
    a.innerHTML = `<div class="acc-box">Accesso come <b>${esc(SY.email || 'utente')}</b><br><span class="dim">I dati sono nel cloud e uguali su tutti i dispositivi.</span></div>
      <button class="btn wide" data-act="logout" style="margin-top:10px">Esci</button>`;
  } else if (sb){
    a.innerHTML = `<div class="acc-box">Stai usando l'app <b>solo su questo dispositivo</b>.<br><span class="dim">Accedi per avere gli stessi dati anche sul telefono o sul computer.</span></div>
      <button class="btn primary wide" data-act="accedi" style="margin-top:10px">Accedi</button>`;
  } else {
    a.innerHTML = `<div class="acc-box">Sincronizzazione <b>non configurata</b>: i dati restano su questo dispositivo.<br><span class="dim">Per attivarla compila config.js (vedi README).</span></div>`;
  }
  $('#btnStoria').disabled = !(SY.mode === 'cloud' && SY.uid);
  $('#versione').textContent = 'Versione ' + APP_VERSION;
}

function renderAll(){
  applicaTema();
  applicaDensita();
  renderTemi();
  renderScenario();
  renderConti();
  renderRics();
  renderMovs();
  applicaPieghe();
  renderAccount();
  $('#mesi').dataset.keys = '';
  paint();
}

/* =========================================================
   Finestre, avvisi
   ========================================================= */
let toastT = null;
function toast(msg, act){
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>` + (act ? `<button type="button">${esc(act.label)}</button>` : '');
  if (act) t.querySelector('button').onclick = () => { t.classList.remove('on'); act.fn(); };
  t.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('on'), act ? 6000 : 2800);
}

let modalCorrente = null;
function modal(o){
  const m = $('#modal');
  modalCorrente = o;
  m.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(o.title)}">
    <div class="sh-h"><b>${esc(o.title)}</b>${o.locked ? '' : '<button class="x" data-close aria-label="Chiudi">×</button>'}</div>
    <div class="sh-b">${o.body || ''}</div>
    ${(o.buttons || []).length ? `<div class="sh-f">${o.buttons.map((b,i) => `<button class="btn ${b.cls || ''}" data-mb="${i}">${esc(b.label)}</button>`).join('')}</div>` : ''}</div>`;
  m.classList.remove('hidden');
  document.body.classList.add('noscroll');
  m.onclick = async e => {
    if ((e.target === m || e.target.closest('[data-close]')) && !o.locked){ chiudiModal(); return; }
    const b = e.target.closest('[data-mb]');
    if (!b) return;
    const btn = o.buttons[+b.dataset.mb];
    b.disabled = true;
    let tieni;
    try { tieni = btn.onClick ? await btn.onClick(m) : undefined; }
    catch(err){ console.error(err); toast('Qualcosa è andato storto'); }
    b.disabled = false;
    if (tieni !== true && modalCorrente === o) chiudiModal();
  };
  if (o.onOpen) o.onOpen(m);
}
function chiudiModal(){
  const m = $('#modal');
  m.classList.add('hidden'); m.innerHTML = ''; m.onclick = null;
  modalCorrente = null;
  document.body.classList.remove('noscroll');
}

/* =========================================================
   Salvataggio: dispositivo + cloud
   ========================================================= */
const CFG = window.PATRIMONIO_CONFIG || {};
const HAS_CLOUD = !!(CFG.SUPABASE_URL && CFG.SUPABASE_KEY && window.supabase && window.supabase.createClient);
let sb = null;
if (HAS_CLOUD){
  try {
    sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, {
      auth:{persistSession:true, autoRefreshToken:true, detectSessionInUrl:false, storageKey:'patrimonio-auth'}});
  } catch(e){ console.error('Supabase', e); sb = null; }
}
const SY = {mode:'local', uid:null, email:'', ver:null, dirty:false, saving:false, again:false, timer:null,
            conflict:false, err:0, lastErr:null, stato:''};

function soloLocale(){ try { return localStorage.getItem(LOCAL_FLAG) === '1'; } catch(e){ return false; } }
function leggiCache(){ try { const r = localStorage.getItem(CACHE_KEY); return r ? JSON.parse(r) : null; } catch(e){ return null; } }
function scriviCache(){
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({D, ver:SY.ver, dirty:SY.dirty, uid:SY.mode === 'cloud' ? SY.uid : null, email:SY.email, ts:Date.now()})); }
  catch(e){ console.warn('cache', e); }
}
function backupLocale(){ try { localStorage.setItem(LOCAL_BACKUP, JSON.stringify({D, ts:Date.now()})); } catch(e){} }

function salva(){
  if (SY.mode === 'cloud') SY.dirty = true;
  scriviCache();
  if (SY.mode === 'cloud'){ statoSync('saving'); programma(900); }
  else statoSync('local');
}
function programma(ms){ clearTimeout(SY.timer); SY.timer = setTimeout(push, ms); }

const ETICHETTE = {local:'Solo qui', sync:'Sincronizzo…', saving:'Salvo…', ok:'Salvato', offline:'Offline', errore:'Errore', conflitto:'Da scegliere'};
function statoSync(s, err){
  SY.stato = s;
  if (err) SY.lastErr = err;
  const b = $('#sync');
  b.className = 'sync ' + s;
  b.querySelector('span').textContent = s === 'ok' ? T('sOk') : s === 'saving' ? T('sSave') : (ETICHETTE[s] || s);
}
function erroreRete(e){
  if (!navigator.onLine) return true;
  const m = String((e && (e.message || e.name)) || e || '');
  return /Failed to fetch|NetworkError|Load failed|network|fetch/i.test(m);
}

async function push(){
  if (SY.mode !== 'cloud' || !sb || !SY.uid || SY.conflict) return;
  clearTimeout(SY.timer); SY.timer = null;
  if (SY.saving){ SY.again = true; return; }
  if (!navigator.onLine){ statoSync('offline'); return; }
  SY.saving = true; statoSync('saving');
  const snap = JSON.stringify(D);
  let esito = 'ok';
  try {
    if (SY.ver == null){
      const {error} = await sb.from('stato').insert({user_id:SY.uid, data:JSON.parse(snap), ver:1});
      if (error){ if (error.code === '23505') esito = 'conflitto'; else throw error; }
      else SY.ver = 1;
    } else {
      const nv = SY.ver + 1;
      const {data, error} = await sb.from('stato')
        .update({data:JSON.parse(snap), ver:nv, updated_at:new Date().toISOString()})
        .eq('user_id', SY.uid).eq('ver', SY.ver).select('ver');
      if (error) throw error;
      if (!data || !data.length) esito = 'conflitto'; else SY.ver = nv;
    }
  } catch(e){
    console.warn('push', e);
    esito = erroreRete(e) ? 'offline' : 'errore';
    SY.lastErr = e;
  }
  SY.saving = false;
  if (esito === 'ok'){
    SY.err = 0;
    SY.dirty = JSON.stringify(D) !== snap;
    scriviCache();
    if (SY.dirty || SY.again){ SY.again = false; SY.dirty = true; programma(500); statoSync('saving'); }
    else statoSync('ok');
    return;
  }
  if (esito === 'conflitto'){ SY.again = false; return conflitto(); }
  SY.err++;
  statoSync(esito);
  programma(Math.min(60000, 2000 * 2 ** Math.min(SY.err, 5)));
}

async function leggiRemoto(){
  const {data, error} = await sb.from('stato').select('data,ver,updated_at').eq('user_id', SY.uid).maybeSingle();
  if (error) throw error;
  return data;
}

async function pull(){
  if (SY.mode !== 'cloud' || !sb || !SY.uid || SY.conflict || SY.saving) return;
  if (!navigator.onLine){ statoSync('offline'); return; }
  if (!SY.dirty) statoSync('sync');
  let r;
  try { r = await leggiRemoto(); }
  catch(e){ console.warn('pull', e); statoSync(erroreRete(e) ? 'offline' : 'errore', e); return; }
  if (!r){ SY.ver = null; SY.dirty = true; scriviCache(); return push(); }
  if (SY.dirty){
    if (SY.ver === r.ver) return push();
    return conflitto(r);
  }
  if (SY.ver !== r.ver){
    D = normalizza(r.data); SY.ver = r.ver; scriviCache(); renderAll();
  }
  statoSync('ok');
}

async function archivia(dati){
  if (!sb || !SY.uid) return;
  try { const {error} = await sb.rpc('archivia_dati', {p_data:dati}); if (error) console.warn('archivia', error); }
  catch(e){ console.warn('archivia', e); }
}

async function conflitto(remoto){
  if (!remoto){
    try { remoto = await leggiRemoto(); }
    catch(e){ statoSync(erroreRete(e) ? 'offline' : 'errore', e); programma(15000); return; }
  }
  if (!remoto){ SY.ver = null; return push(); }
  const rem = normalizza(remoto.data);
  if (JSON.stringify(rem) === JSON.stringify(D)){
    SY.ver = remoto.ver; SY.dirty = false; scriviCache(); statoSync('ok'); return;
  }
  SY.conflict = true; statoSync('conflitto');
  modal({
    title:'Due versioni diverse', locked:true,
    body:`<p>Nel cloud c'è una versione salvata il <b>${esc(fmtDataOra(remoto.updated_at))}</b>, probabilmente da un altro dispositivo.</p>
      <p>Qui ci sono modifiche che non sono ancora arrivate nel cloud.</p>
      <p class="note" style="margin:0">Quella che scarti resta recuperabile in Altro → Versioni precedenti.</p>`,
    buttons:[
      {label:'Tengo quella del cloud', cls:'primary', onClick: async () => {
        await archivia(clone(D));
        SY.conflict = false; D = rem; SY.ver = remoto.ver; SY.dirty = false; scriviCache(); renderAll(); statoSync('ok');
        toast('Caricata la versione del cloud');
      }},
      {label:'Tengo quella di questo dispositivo', onClick: async () => {
        await archivia(remoto.data);
        SY.conflict = false; SY.ver = remoto.ver; SY.dirty = true; scriviCache(); await push();
      }}
    ]
  });
}

/* ---------- accesso ---------- */
function mostraLogin(){ $('#login').classList.remove('hidden'); $('#lErr').textContent = ''; }
function nascondiLogin(){ $('#login').classList.add('hidden'); }

async function entraCloud(session){
  const c = leggiCache();
  SY.mode = 'cloud'; SY.uid = session.user.id; SY.email = session.user.email || '';
  SY.conflict = false; SY.err = 0;
  if (c && c.uid === SY.uid){ D = normalizza(c.D); SY.ver = c.ver == null ? null : c.ver; SY.dirty = !!c.dirty; }
  else if (c && !c.uid && c.D && haDati(normalizza(c.D))){ D = normalizza(c.D); SY.ver = null; SY.dirty = true; }
  else { D = clone(DEFAULT); SY.ver = null; SY.dirty = false; }
  nascondiLogin();
  scriviCache();
  renderAll();
  await pull();
}

async function login(email, pw){
  const err = $('#lErr'), btn = $('#lBtn');
  err.textContent = '';
  if (!email || !pw){ err.textContent = 'Scrivi email e password.'; return; }
  btn.disabled = true; btn.textContent = 'Accesso…';
  try {
    const {data, error} = await sb.auth.signInWithPassword({email:email.trim(), password:pw});
    if (error) throw error;
    try { localStorage.removeItem(LOCAL_FLAG); } catch(e){}
    $('#lPw').value = '';
    await entraCloud(data.session);
  } catch(e){
    const m = String(e && e.message || e);
    err.textContent = /invalid login|invalid_credentials|credentials/i.test(m) ? 'Email o password sbagliate.'
      : erroreRete(e) ? 'Nessuna connessione. Riprova quando sei online.' : m;
  } finally {
    btn.disabled = false; btn.textContent = 'Entra';
  }
}

async function riprovaCloud(){
  if (!sb) return;
  try {
    const {data, error} = await sb.auth.getSession();
    if (error) throw error;
    if (data.session) await entraCloud(data.session);
  } catch(e){ statoSync('offline', e); }
}

function esci(){
  const vai = async () => {
    if (SY.dirty){ await push(); if (SY.dirty){ toast('Non riesco a salvare: riprova quando sei online'); return true; } }
    clearTimeout(SY.timer);
    try { await sb.auth.signOut(); } catch(e){ console.warn(e); }
    try { localStorage.removeItem(CACHE_KEY); } catch(e){}
    SY.mode = 'local'; SY.uid = null; SY.email = ''; SY.ver = null; SY.dirty = false; SY.conflict = false;
    D = clone(DEFAULT);
    renderAll(); statoSync('local'); mostraLogin();
  };
  modal({title:'Esci', body:`<p>Esco e tolgo i dati da questo dispositivo. Nel cloud restano.</p>`,
    buttons:[{label:'Esci', cls:'danger', onClick:vai}]});
}

/* ---------- versioni, backup, import ---------- */
async function apriStoria(){
  if (!(SY.mode === 'cloud' && SY.uid)) return;
  modal({title:'Versioni precedenti', body:'<p class="vuoto">Carico…</p>'});
  let data;
  try {
    const r = await sb.from('stato_storia').select('id,salvato,ver').order('id', {ascending:false}).limit(40);
    if (r.error) throw r.error;
    data = r.data;
  } catch(e){ chiudiModal(); toast('Non riesco a leggere le versioni'); return; }
  const body = data.length
    ? `<p class="note" style="margin:0 0 8px">Il cloud tiene una copia almeno ogni 10 minuti di modifiche, e prima di ogni importazione o ripristino.</p>`
      + data.map(v => `<div class="ver"><span>${esc(fmtDataOra(v.salvato))}<small>versione ${v.ver}</small></span><button class="btn sm" data-rip="${v.id}">Ripristina</button></div>`).join('')
    : `<p class="vuoto">Ancora nessuna versione salvata.</p>`;
  modal({title:'Versioni precedenti', body, onOpen: m => {
    m.querySelectorAll('[data-rip]').forEach(b => b.addEventListener('click', () => ripristina(+b.dataset.rip)));
  }});
}
async function ripristina(id){
  let r;
  try { r = await sb.from('stato_storia').select('data,salvato').eq('id', id).single(); if (r.error) throw r.error; }
  catch(e){ toast('Versione non trovata'); return; }
  modal({title:'Ripristino', body:`<p>Rimetto i dati com'erano il <b>${esc(fmtDataOra(r.data.salvato))}</b>. La versione di adesso resta tra le precedenti.</p>`,
    buttons:[{label:'Ripristina', cls:'primary', onClick: async () => {
      await archivia(clone(D));
      D = normalizza(r.data.data); salva(); renderAll(); toast('Dati ripristinati');
    }}]});
}

function testoBackup(){ return JSON.stringify({app:'patrimonio', versione:1, esportato:new Date().toISOString(), D}, null, 1); }
function esporta(){
  const blob = new Blob([testoBackup()], {type:'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'patrimonio-backup-' + new Date().toISOString().slice(0,10) + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Backup scaricato');
}
async function copia(){
  const t = JSON.stringify(D);
  try { await navigator.clipboard.writeText(t); toast('Dati copiati: incollali in Importa sull\'altro dispositivo'); }
  catch(e){
    modal({title:'Copia i dati', body:`<p class="note" style="margin:0 0 8px">Seleziona tutto e copia.</p><textarea readonly id="cpT">${esc(t)}</textarea>`,
      onOpen: m => { const ta = m.querySelector('#cpT'); ta.focus(); ta.select(); }});
  }
}
function leggiBackup(testo){
  let o;
  try { o = JSON.parse(String(testo).trim()); } catch(e){ return null; }
  if (o && o.D && typeof o.D === 'object') o = o.D;
  if (!o || typeof o !== 'object' || !Array.isArray(o.conti)) return null;
  return normalizza(o);
}
function importa(){
  modal({title:'Importa dati',
    body:`<p class="note" style="margin:0 0 8px">Incolla il testo copiato dall'altro dispositivo o dalla vecchia versione, oppure scegli un file di backup.</p>
      <textarea id="imT" placeholder='{"conti":[…]}' spellcheck="false"></textarea>
      <input type="file" id="imF" accept="application/json,.json,.txt" style="margin-top:8px">`,
    onOpen: m => {
      m.querySelector('#imF').addEventListener('change', async ev => {
        const f = ev.target.files && ev.target.files[0]; if (!f) return;
        m.querySelector('#imT').value = await f.text();
      });
    },
    buttons:[{label:'Importa', cls:'primary', onClick: async m => {
      const nuovo = leggiBackup(m.querySelector('#imT').value);
      if (!nuovo){ toast('Non è un backup di Patrimonio'); return true; }
      const prima = clone(D);
      backupLocale();
      if (SY.mode === 'cloud') await archivia(prima);
      D = nuovo; uiOff = 0; filtro = null; meseSel = null;
      salva(); renderAll(); vaiTab('andamento');
      toast('Dati importati', {label:'Annulla', fn:() => { D = prima; salva(); renderAll(); }});
    }}]});
}
function azzera(){
  modal({title:'Azzera tutto',
    body:`<p>Cancello conti, movimenti e impostazioni${SY.mode === 'cloud' ? ' anche nel cloud. La versione attuale resta tra le precedenti' : ''}.</p>
      <label>Per confermare scrivi <b>AZZERA</b><input id="azT" autocomplete="off" autocapitalize="characters"></label>`,
    buttons:[{label:'Azzera', cls:'danger', onClick: async m => {
      if (m.querySelector('#azT').value.trim().toUpperCase() !== 'AZZERA'){ toast('Scrivi AZZERA per confermare'); return true; }
      const prima = clone(D);
      backupLocale();
      if (SY.mode === 'cloud') await archivia(prima);
      D = clone(DEFAULT); uiOff = 0; filtro = null; meseSel = null;
      salva(); renderAll();
      toast('Dati azzerati', {label:'Annulla', fn:() => { D = prima; salva(); renderAll(); }});
    }}]});
}

function infoSync(){
  const testi = {
    local: sb ? 'I dati sono salvati solo su questo dispositivo. Accedi in Altro per sincronizzarli.' : 'I dati sono salvati solo su questo dispositivo.',
    sync:'Sto controllando se ci sono novità nel cloud.',
    saving:'Sto salvando le ultime modifiche nel cloud.',
    ok:'Tutto salvato nel cloud.',
    offline:'Sei offline: le modifiche restano sul dispositivo e le salvo appena torna la connessione.',
    errore:'Il salvataggio nel cloud non è riuscito. Le modifiche sono al sicuro sul dispositivo e riprovo da solo.',
    conflitto:'Ci sono due versioni diverse: scegli quale tenere.'
  };
  const err = (SY.stato === 'errore' && SY.lastErr) ? `<p class="note">Dettaglio: ${esc(SY.lastErr.message || SY.lastErr.code || String(SY.lastErr))}</p>` : '';
  const puoRiprovare = SY.mode === 'cloud' && SY.uid && !SY.conflict;
  modal({title:'Salvataggio', body:`<p>${esc(testi[SY.stato] || '')}</p>${err}`,
    buttons: puoRiprovare ? [{label:'Sincronizza adesso', cls:'primary', onClick: async () => { SY.err = 0; if (SY.dirty) await push(); else await pull(); }}] : []});
}

/* =========================================================
   Eventi
   ========================================================= */
function vaiTab(t){
  if (t !== tabAttiva && movNuovo){ movNuovo = null; renderMovs(); }
  if (t !== tabAttiva && contoNuovo){ contoNuovo = null; renderConti(); }
  tabAttiva = t;
  $$('.tab').forEach(s => s.classList.toggle('on', s.id === 'tab-' + t));
  $$('.tabbar button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  window.scrollTo(0, 0);
  if (t === 'andamento') paintGrafici(calcola());
}

function scorri(n){
  if (!D.rolling) return;
  const k = shift(meseOggi(), uiOff + n);
  if (n > 0 && shift(k, clamp(num(D.nVista)||12, 2, 48) - 1) > LIMITE_FUTURO){ toast('Oltre dicembre 2030 non vado'); return; }
  if (k < meseOggi() && !(D.snap && D.snap[k])){ toast('Più indietro non ci sono saldi confermati'); return; }
  uiOff += n;
  meseSel = null;
  paint();
  renderFiltro();
}

function elimina(arr, i, rerender, cosa){
  const tolto = D[arr].splice(i, 1)[0];
  if (!tolto) return;
  const kNo = arr === 'movs' && tolto.auto ? tolto.auto + ':' + tolto.m.slice(0, 4) : null;
  if (kNo && !D.autoNo.includes(kNo)) D.autoNo.push(kNo);
  salva(); rerender(); paint();
  toast(cosa || 'Eliminato', {label:'Annulla', fn:() => { D[arr].splice(i, 0, tolto); if (kNo) D.autoNo = D.autoNo.filter(x => x !== kNo); salva(); rerender(); paint(); }});
}

document.addEventListener('click', e => {
  const tb = e.target.closest('.tabbar button');
  if (tb){ vaiTab(tb.dataset.tab); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act, i = +b.dataset.i;
  switch (act){
    case 'zoom': {
      zoomTipo = b.dataset.z;
      $('#ovl').classList.remove('hidden'); document.body.classList.add('noscroll');
      paintZoom();
      break;
    }
    case 'chiudiZoom': zoomTipo = null; $('#ovl').classList.add('hidden'); document.body.classList.remove('noscroll'); break;
    case 'scorri': scorri(+b.dataset.n); break;
    case 'oggi': uiOff = 0; meseSel = null; paint(); renderFiltro(); break;
    case 'aggiornaSaldi': apriAggiornaSaldi(); break;
    case 'stipOk': salvaStip(); break;
    case 'stipRinvia': rinviaStip(); break;
    case 'addConto': {
      const nuovo = {n:'', v:0, t:'operativo', id:idConto()};
      D.conti.push(nuovo); contoNuovo = nuovo.id; salva(); renderConti(); paint();
      const ins = $$('#conti [data-f="n"]'); const last = ins.find(x => +x.dataset.conto === D.conti.length-1); if (last){ last.focus(); last.scrollIntoView({block:'center'}); }
      break;
    }
    case 'delConto': elimina('conti', i, renderConti, 'Conto eliminato'); break;
    case 'addRic': {
      D.rics.push({n:'', g:1, v:0, da:meseCorr(), a:shift(meseCorr(), 11)}); salva(); renderRics(); paint();
      const el = $(`#rics [data-ric="${D.rics.length-1}"][data-f="n"]`); if (el) el.focus();
      break;
    }
    case 'delRic': elimina('rics', i, renderRics, 'Spesa eliminata'); break;
    case 'addOggi': {
      const oggi = new Date(), mc = meseCorr();
      const nuovo = {n:'', m:mc, v:0, s:-1, g:mc === meseOggi() ? oggi.getDate() : 15, cc:false};
      movNuovo = nuovo; if (!pieghe.mov) apriPiega('mov', true);
      D.movs.push(nuovo); ordinaMovs(); filtro = mc; salva(); renderMovs(); paint();
      const idx = D.movs.indexOf(nuovo);
      const el = $(`#movs [data-mov="${idx}"][data-f="n"]`); if (el){ el.scrollIntoView({block:'center'}); el.focus(); }
      break;
    }
    case 'addMov': {
      const nuovo = {n:'', m:filtro || meseCorr(), v:0, s:-1, g:15, cc:false};
      movNuovo = nuovo;
      D.movs.push(nuovo); ordinaMovs(); salva(); renderMovs(); paint();
      const idx = D.movs.indexOf(nuovo);
      const el = $(`#movs [data-mov="${idx}"][data-f="n"]`); if (el){ el.focus(); el.scrollIntoView({block:'center'}); }
      break;
    }
    case 'delMov': elimina('movs', i, renderMovs, 'Voce eliminata'); break;
    case 'dupMov': {
      const m = D.movs[i]; if (!m) break;
      const c = clone(m); c.m = shift(c.m, 1);
      D.movs.push(c); ordinaMovs(); salva(); renderMovs(); paint();
      toast('Copiata a ' + labMese(c.m), filtro && filtro !== c.m ? {label:'Mostra', fn:() => { filtro = c.m; renderMovs(); }} : null);
      break;
    }
    case 'segno': {
      const m = D.movs[i]; if (!m) break;
      const s = -segno(m); m.s = s; m.v = s * Math.abs(num(m.v)); if (m.auto) m.man = true;
      salva(); renderMovs(); paint();
      break;
    }
    case 'cc': {
      const m = D.movs[i]; if (!m) break;
      m.cc = !m.cc; salva();
      b.classList.toggle('on', m.cc); b.setAttribute('aria-pressed', m.cc);
      paint();
      break;
    }
    case 'esporta': esporta(); break;
    case 'copia': copia(); break;
    case 'importa': importa(); break;
    case 'storia': apriStoria(); break;
    case 'reset': azzera(); break;
    case 'logout': esci(); break;
    case 'accedi': try { localStorage.removeItem(LOCAL_FLAG); } catch(err){} mostraLogin(); break;
    case 'soloLocale': {
      try { localStorage.setItem(LOCAL_FLAG, '1'); } catch(err){}
      const c = leggiCache();
      SY.mode = 'local'; SY.uid = null;
      D = (c && !c.uid && c.D) ? normalizza(c.D) : clone(DEFAULT);
      nascondiLogin(); renderAll(); statoSync('local');
      break;
    }
    case 'syncInfo': infoSync(); break;
    case 'fold': apriPiega(b.dataset.f, !pieghe[b.dataset.f]); break;
    case 'prevOn': apriPiega('prev', !pieghe.prev); paint(); break;
    case 'invOn': apriPiega('senzaInv', !pieghe.senzaInv); paint(); break;
    case 'prevInvOn': apriPiega('prevInv', !pieghe.prevInv); paint(); break;
    case 'mesiVista': apriPiega('cons', b.dataset.v === 'cons'); if (pieghe.cons) paintStorico(); break;
    case 'invFold': {
      invAperto = !invAperto;
      $('#invBody').classList.toggle('hidden', !invAperto);
      b.setAttribute('aria-expanded', invAperto);
      paintInvest(calcola());
      break;
    }
    case 'invVista': {
      D.invVista = b.dataset.v === 'totale' ? 'totale' : 'conti';
      salva(); paintInvest(calcola());
      break;
    }
    case 'pacConto': {
      const c = D.conti[i]; if (!c) break;
      c.pac = !isPac(c); salva();
      b.classList.toggle('on', c.pac); b.setAttribute('aria-pressed', c.pac);
      paint();
      break;
    }
    case 'testo':
      testo = ['piccolo','grande'].includes(b.dataset.v) ? b.dataset.v : 'normale';
      try { localStorage.setItem('patrimonio_testo', testo); } catch(e){}
      applicaDensita(); paint(); break;
    case 'densita':
      densita = ['medio','compatto'].includes(b.dataset.v) ? b.dataset.v : 'largo';
      try { localStorage.setItem('patrimonio_densita', densita); } catch(e){}
      applicaDensita(); paint(); break;
    case 'tema': {
      D.tema = TEMI[b.dataset.v] ? b.dataset.v : 'scuro';
      salva(); renderAll();
      break;
    }
  }
});

document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.nota !== undefined){ const c = D.chiusure[t.dataset.nota]; if (c){ const v = String(t.value).slice(0, 2000); if (v) c.nota = v; else delete c.nota; salva(); } return; }
  if (t.dataset.k){
    const k = t.dataset.k;
    let v = num(t.value);
    if (k === 'gStart') v = clamp(Math.round(v), 0, 31);
    if (k === 'gCC' || k === 'gStip') v = clamp(Math.round(v) || 1, 1, 31);
    if (k === 'nVista') v = clamp(Math.round(v) || 12, 2, 48);
    if (k === 'mediaMesi') v = clamp(Math.round(v) || 3, 1, 12);
    if (k === 'rend') v = clamp(v, -50, 50);
    if (k === 'm13m' || k === 'm14m') v = clamp(Math.round(v) || 1, 1, 12);
    if (k === 'm13g' || k === 'm14g') v = clamp(Math.round(v) || 1, 1, 31);
    D[k] = v;
    if ((k === 'savMens' || k === 'saveback') && D.snapInv.length) registraPac();
    salva(); paint();
    if (k === 'nVista') renderFiltro();
    return;
  }
  if (t.dataset.conto !== undefined){
    const c = D.conti[+t.dataset.conto]; if (!c) return;
    if (t.dataset.f === 'n') c.n = t.value;
    else if (t.dataset.f === 'v') c.v = num(t.value);
    else if (t.dataset.f === 'vers'){ const v = Math.max(0, num(t.value)); if (v) c.vers = v; else delete c.vers; }
    else if (t.dataset.f === 'r'){ if (String(t.value).trim() === '') delete c.r; else c.r = clamp(num(t.value), -50, 50); }
    else if (t.dataset.f === 'pacImp'){ const v = Math.max(0, num(t.value)); if (v) c.pacImp = v; else delete c.pacImp; if (v && !c.pacFreq) c.pacFreq = 'm'; if (D.snapInv.length) registraPac(); salva(); syncPac(); paint(); return; }
    else return;
    salva(); paint(); return;
  }
  if (t.dataset.ric !== undefined){
    const r = D.rics[+t.dataset.ric]; if (!r) return;
    if (t.dataset.f === 'n') r.n = t.value;
    else if (t.dataset.f === 'v') r.v = Math.abs(num(t.value));
    else if (t.dataset.f === 'g') r.g = clamp(Math.round(num(t.value)) || 1, 1, 31);
    else return;
    salva(); paint(); return;
  }
  if (t.dataset.mov !== undefined){
    const m = D.movs[+t.dataset.mov]; if (!m) return;
    if (t.dataset.f === 'n') m.n = t.value;
    else if (t.dataset.f === 'v'){ const s = segno(m); m.v = s * Math.abs(num(t.value)); m.s = s; if (m.auto) m.man = true; }
    else if (t.dataset.f === 'g') m.g = clamp(Math.round(num(t.value)) || 15, 1, 31);
    else return;
    salva(); paint(); return;
  }
  if (t.dataset.ccm !== undefined){
    const v = num(t.value);
    if (v) D.ccm[t.dataset.ccm] = v; else delete D.ccm[t.dataset.ccm];
    salva(); paint(); return;
  }
});

document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.conto !== undefined && t.dataset.f === 'v'){
    const c = D.conti[+t.dataset.conto]; if (!c) return;
    const oggi = isoOggi();
    if (cresceDaSolo(c) && c.dv && c.vRif != null && c.dv < oggi){
      const stimato = stimaConto(c, num(c.vRif), c.dv, oggi), reale = num(c.v);
      D.scost.push({id:c.id, da:c.dv, d:oggi, v0:num(c.vRif), stimato, reale});
      if (D.scost.length > 60) D.scost = D.scost.slice(-60);
      const sc = reale - stimato;
      toast(`${c.n || 'Conto'}: stimato ${eur(stimato)} €, reale ${eur(reale)} € (${sc >= 0 ? '+' : '−'}${eur(Math.abs(sc))} €)`);
    }
    c.dv = oggi; c.vRif = num(c.v);
    salva(); renderConti(); paint(); return;
  }
  if (t.dataset.sw){
    D[t.dataset.sw] = t.checked;
    if (t.dataset.sw === 'rolling'){ uiOff = 0; meseSel = null; salva(); renderAll(); }
    else if (t.dataset.sw === 'rendOn'){ salva(); renderScenario(); paint(); }
    else { salva(); paint(); }
    return;
  }
  if (t.dataset.km){
    const k = t.dataset.km;
    D[k] = t.value;
    if ((k === 'savDa' || k === 'savA') && D.snapInv.length) registraPac();
    if (k === 'start' && D.end && D.end < D.start) D.end = shift(D.start, 11);
    if (k === 'end' && D.start && D.end < D.start) D.start = D.end;
    if (k === 'start' && !D.end) D.end = shift(D.start, 11);
    if (k === 'end' && !D.start) D.start = meseOggi();
    salva();
    if (k === 'start' || k === 'end'){ meseSel = null; renderAll(); } else paint();
    return;
  }
  if (t.dataset.conto !== undefined && t.dataset.f === 'pacFreq'){
    const c = D.conti[+t.dataset.conto]; if (!c) return;
    if (t.value) c.pacFreq = t.value; else { delete c.pacFreq; delete c.pacImp; }
    if (D.snapInv.length) registraPac();
    salva(); renderConti(); renderScenario(); paint(); return;
  }
  if (t.dataset.conto !== undefined && t.dataset.f === 't'){
    const c = D.conti[+t.dataset.conto]; if (!c) return;
    c.t = t.value; if (c.id === contoNuovo) contoNuovo = null;
    salva(); renderConti(); applicaPieghe(); paint(); return;
  }
  if (t.dataset.ric !== undefined && (t.dataset.f === 'da' || t.dataset.f === 'a')){
    const r = D.rics[+t.dataset.ric]; if (!r) return;
    r[t.dataset.f] = t.value;
    if (r.a < r.da){ if (t.dataset.f === 'da') r.a = r.da; else r.da = r.a; }
    salva(); renderRics(); paint(); return;
  }
  if (t.dataset.mov !== undefined && t.dataset.f === 'm'){
    const m = D.movs[+t.dataset.mov]; if (!m) return;
    m.m = t.value; if (m.auto) m.man = true; salva(); renderMovs(); paint();
    if (filtro && m.m !== filtro) toast('Spostata a ' + labMese(m.m), {label:'Mostra', fn:() => { filtro = m.m; renderMovs(); }});
    return;
  }
  if (t.id === 'selMese'){ meseSel = t.value; paintGrafici(calcola()); return; }
  if (t.id === 'filtroMese'){ filtro = t.value; renderMovs(); return; }
});

$('#loginForm').addEventListener('submit', e => { e.preventDefault(); login($('#lEmail').value, $('#lPw').value); });

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (zoomTipo){ zoomTipo = null; $('#ovl').classList.add('hidden'); document.body.classList.remove('noscroll'); }
  else if (modalCorrente && !modalCorrente.locked) chiudiModal();
});

let resizeT = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeT);
  resizeT = setTimeout(() => { const R = calcola(); if (tabAttiva === 'andamento') paintGrafici(R); if (zoomTipo) paintZoom(R); }, 150);
});

document.addEventListener('visibilitychange', () => {
  if (SY.mode !== 'cloud' || !SY.uid) return;
  if (document.visibilityState === 'hidden'){ if (SY.dirty) push(); }
  else {
    if (SY.dirty) push(); else pull();
    // il mese potrebbe essere cambiato mentre l'app era aperta
    paint();
  }
});
window.addEventListener('online', () => {
  if (SY.mode !== 'cloud') return;
  if (!SY.uid) riprovaCloud();
  else if (SY.dirty) { SY.err = 0; push(); } else pull();
});
window.addEventListener('offline', () => { if (SY.mode === 'cloud') statoSync('offline'); });

/* =========================================================
   Avvio
   ========================================================= */
function registraSW(){
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
  navigator.serviceWorker.register('sw.js').catch(e => console.warn('sw', e));
}

async function boot(){
  const c = leggiCache();
  if (sb && !soloLocale()){
    D = (c && c.D) ? normalizza(c.D) : clone(DEFAULT);
    let session = null, err = null;
    try { const r = await sb.auth.getSession(); session = r.data && r.data.session; err = r.error; }
    catch(e){ err = e; }
    if (session){
      await entraCloud(session);
    } else if (c && c.uid && (!navigator.onLine || (err && erroreRete(err)))){
      // offline con un accesso già fatto: lavoro sulla copia del dispositivo
      SY.mode = 'cloud'; SY.uid = c.uid; SY.email = c.email || ''; SY.ver = c.ver == null ? null : c.ver; SY.dirty = !!c.dirty;
      renderAll(); statoSync('offline');
    } else {
      renderAll(); statoSync('local'); mostraLogin();
    }
    sb.auth.onAuthStateChange((evento, sessione) => {
      if (evento === 'SIGNED_OUT' && SY.mode === 'cloud' && SY.uid){
        SY.mode = 'local'; SY.uid = null; SY.ver = null; SY.dirty = false;
        try { localStorage.removeItem(CACHE_KEY); } catch(e){}
        D = clone(DEFAULT); renderAll(); statoSync('local'); mostraLogin();
      }
    });
  } else {
    SY.mode = 'local';
    D = (c && c.D && (!c.uid || !sb)) ? normalizza(c.D) : clone(DEFAULT);
    renderAll(); statoSync('local');
  }
  registraSW();
}

boot();
