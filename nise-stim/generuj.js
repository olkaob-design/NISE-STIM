// Użycie: node nise-stim/generuj.js pacjent.json katalog-wyjściowy
// Tworzy dwa pliki PDF: plan elektrostymulacji i kartę ułożenia elektrod.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const [, , wejscie, katalog] = process.argv;
if (!wejscie || !katalog) {
  console.error('Użycie: node nise-stim/generuj.js pacjent.json katalog-wyjściowy');
  process.exit(1);
}
const d = JSON.parse(fs.readFileSync(wejscie, 'utf8'));

// ---------- pomocnicze ----------
const blad = t => { console.error(`Błąd: ${t}`); process.exit(1); };
const zasob = n => path.join(__dirname, 'zasoby', n);
const uri = (p, typ) => `data:${typ};base64,${fs.readFileSync(p).toString('base64')}`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const puste = v => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
const DO_UZUP = '<mark>do uzupełnienia</mark>';

const DNI = ['niedz.', 'pon.', 'wt.', 'śr.', 'czw.', 'pt.', 'sob.'];
const MIES = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
const dzienMs = 86400000;
const data = (s, nazwa) => {
  const x = new Date(`${s}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(x) || x.toISOString().slice(0, 10) !== s) blad(`Zła data „${nazwa}”: ${s} (format RRRR-MM-DD)`);
  return x;
};
const slownie = x => `${x.getUTCDate()} ${MIES[x.getUTCMonth()]} ${x.getUTCFullYear()}`;
const krotko = x => `${x.getUTCDate()}.${String(x.getUTCMonth() + 1).padStart(2, '0')} ${DNI[x.getUTCDay()]}`;

// ---------- sprawdzenie danych ----------
const URZ = {
  beurer: {
    nazwa: 'Beurer EM 49',
    przewody: `Każdy przewód kończy się dwiema końcówkami: <b>białą i czarną</b>. W tym programie nie ma podziału na biegun dodatni i ujemny, więc nie ma znaczenia, która końcówka trafi na którą elektrodę.`,
    kregoslup: 'jedna końcówka przewodu', cialo: 'druga końcówka przewodu',
  },
  cefar: {
    nazwa: 'Cefar Rehab X2',
    przewody: `Urządzenie ma dwa przewody: <b>ciemnoszary i jasnoszary</b>. Każdy kończy się <b>czarną i czerwoną</b> końcówką. Czarną podłącz do elektrody na kręgosłupie, czerwoną do elektrody na mięśniu.`,
    kregoslup: 'końcówka czarna', cialo: 'końcówka czerwona',
  },
};
const urz = URZ[d.urzadzenie] || blad(`Nieznane urządzenie „${d.urzadzenie}”. Dozwolone: ${Object.keys(URZ).join(', ')}`);
const miesnie = d.miesnie || {};
const sesje = d.sesje || {};
if (!Object.keys(miesnie).length) blad('Brak mięśni');
if (!(d.cykl || []).length) blad('Brak cyklu');
if (puste(d.pacjent)) blad('Brak imienia i nazwiska pacjenta');
const start = data(d.start, 'start');
const koniec = data(d.koniec, 'koniec');
if (koniec < start) blad('Data końca jest wcześniejsza niż data startu');
const wystawiono = data(d.dataDokumentu, 'dataDokumentu');

for (const [id, s] of Object.entries(sesje)) {
  if (!(s.miesnie || []).length) blad(`Sesja „${id}” nie ma mięśni`);
  for (const m of s.miesnie) if (!miesnie[m]) blad(`Sesja „${id}” wskazuje nieznany mięsień „${m}”`);
}
const sesja = id => sesje[id] || blad(`Cykl wskazuje nieznaną sesję „${id}”`);
const warianty = x => (typeof x === 'string' ? [x] : [x.nieparzyste, x.parzyste]);
const uzyte = new Set();
d.cykl.forEach((dz, i) => {
  if (dz === 'przerwa') return;
  if (!Array.isArray(dz) || !dz.length || dz.length > 2) blad(`Dzień ${i + 1} cyklu: podaj "przerwa" albo listę 1–2 sesji`);
  dz.flatMap(warianty).forEach(id => sesja(id).miesnie.forEach(m => uzyte.add(m)));
});
for (const m of Object.keys(miesnie)) if (!uzyte.has(m)) blad(`Mięsień „${m}” ma parametry, ale nie występuje w cyklu`);

const tydzienny = d.cykl.length === 7;
const dziecko = { mian: d.imie || 'dziecko', dop: d.imieDopelniacz || 'dziecka' };

// ---------- części wspólne ----------
const naglowek = etykieta => `
<div class="gora"><img src="${uri(zasob('logo-przezroczyste.png'), 'image/png')}"><span>Warszawa, ${slownie(wystawiono)}</span></div>
<div class="tytul"><small>${etykieta}</small><h1>${esc(d.pacjent)}</h1>
<p>Przygotowała: Aleksandra Bernat, fizjoterapeutka dzieci · hemiLAB · plan obowiązuje od ${slownie(start)}</p></div>`;
const h2 = (n, t) => `<h2><i>${n}</i>${t}</h2>`;
const lista = x => `<ul>${x.filter(Boolean).map(t => `<li>${t}</li>`).join('')}</ul>`;
const stopka = `<div class="stopka"><span>hemiLAB · Akademia Wielkich Kroków · Al. Niepodległości 208a/18, Warszawa</span><span><b>Aleksandra Bernat</b><br>fizjoterapeutka dzieci</span></div>`;

// ---------- dokument 1: plan ----------
function plan() {
  const braki = [];
  const pole = (v, n) => (puste(v) ? (braki.push(n), DO_UZUP) : (Array.isArray(v) ? v : [v]).map(esc).join('<br>'));

  const etykieta = x => (typeof x === 'string' ? esc(sesja(x).nazwa)
    : `${tydzienny ? 'Tygodnie' : 'Cykle'} nieparzyste: ${esc(sesja(x.nieparzyste).nazwa)} · parzyste: ${esc(sesja(x.parzyste).nazwa)}`);
  const maks = Math.max(...d.cykl.map(x => (Array.isArray(x) ? x.length : 0)));
  const dwie = maks === 2;
  const naprzemienne = d.cykl.some(x => Array.isArray(x) && x.some(y => typeof y !== 'string'));

  const tydzien = d.cykl.map((x, i) => (x === 'przerwa'
    ? `<tr class="wolne"><th>Dzień ${i + 1}</th><td colspan="${maks}">PRZERWA – bez elektrostymulacji</td></tr>`
    : `<tr><th>Dzień ${i + 1}</th>${[0, 1].slice(0, maks).map(k => `<td>${x[k] ? etykieta(x[k]) : '–'}</td>`).join('')}</tr>`)).join('');

  const param = Object.values(miesnie).map(m => `<tr><th>${esc(m.nazwa)}</th>
    <td>${pole(m.szerokosc, `${m.nazwa}: szerokość impulsu`)}</td><td>${pole(m.czestotliwosc, `${m.nazwa}: częstotliwość`)}</td>
    <td><b>${pole(m.natezenie, `${m.nazwa}: natężenie`)}</b></td></tr>`).join('');

  const c = d.czas || {};
  const czasy = [['Praca', c.praca], ['Przerwa', c.przerwa], ['Narastanie / opadanie', c.ramp], ['Czas jednej sesji', c.sesja]]
    .map(([n, v]) => `<div><small>${n}</small><b>${pole(v, n.toLowerCase())}</b></div>`).join('');

  const kal = [];
  for (let i = 0, t = start.getTime(); t <= koniec.getTime(); i++, t += dzienMs) {
    const nr = i % d.cykl.length, tydz = Math.floor(i / d.cykl.length) + 1, x = d.cykl[nr];
    const kom = y => (y ? `<i class="kratka"></i>${esc(sesja(typeof y === 'string' ? y : tydz % 2 ? y.nieparzyste : y.parzyste).krotko)}` : '');
    kal.push(`<tr class="${x === 'przerwa' ? 'wolne' : ''}${nr === 0 ? ' nowy' : ''}"><td>${tydz}</td><td>${krotko(new Date(t))}</td><td>${nr + 1}</td>
      ${x === 'przerwa' ? `<td colspan="${maks}">przerwa</td>` : [0, 1].slice(0, maks).map(k => `<td>${kom(x[k])}</td>`).join('')}<td></td></tr>`);
  }

  const wazne = (d.dobrzeWiedziec || []).map(p => `<p>${p.mocne ? `<b>${esc(p.mocne)}</b> ` : ''}${esc(p.tekst || '')}</p>`).join('');
  if (typeof d.padaczka !== 'boolean') braki.push('informacja o padaczce (tak/nie)');
  const napad = typeof d.padaczka !== 'boolean' ? DO_UZUP : d.padaczka
    ? 'natychmiast wyłącz urządzenie, odklej elektrody, postępuj według zaleceń neurologa. Nie wracaj do elektrostymulacji przed rozmową z neurologiem i ze mną.'
    : 'natychmiast wyłącz urządzenie, odklej elektrody i zadzwoń pod 112. Nie wracaj do elektrostymulacji przed rozmową z lekarzem i ze mną.';

  const html = `${naglowek('Plan elektrostymulacji')}
${wazne ? `<div class="roz"><span class="pig">Dobrze wiedzieć</span>${wazne}</div>` : ''}
<section>${h2(1, 'Urządzenie i program')}
${lista([`<b>Urządzenie ${urz.nazwa}, program ${pole(d.program, 'program')}.</b>`, urz.przewody,
    '<b>Elektrody umieszczaj wyłącznie w miejscach, które pokazałam na wizycie.</b> Znajdziesz je w karcie ułożenia elektrod.'])}</section>
<section>${h2(2, tydzienny ? 'Plan tygodniowy' : `Plan ${d.cykl.length}-dniowego cyklu`)}
<p>${dwie ? 'Każdego dnia stymulacji są 2 sesje, jedna po drugiej' + (d.cykl.some(x => Array.isArray(x) && x.length === 1) ? ', chyba że w tabeli wpisana jest jedna.' : '.') : 'Każdego dnia stymulacji jest 1 sesja.'} Po dniu ${d.cykl.length} od razu zaczynacie znów od dnia 1 – bez dodatkowej przerwy.</p>
<table class="wiersze tydz"><thead><tr><td></td>${[1, 2].slice(0, maks).map(k => `<td>Sesja ${k}</td>`).join('')}</tr></thead><tbody>${tydzien}</tbody></table></section>
<section>${h2(3, 'Parametry')}
<p>Program ${pole(d.program, 'program')}. Parametrów nie zmieniajcie samodzielnie.</p>
<div class="czasy">${czasy}</div>
<table class="wiersze param"><thead><tr><td>Mięśnie</td><td>Szerokość impulsu</td><td>Częstotliwość</td><td>Natężenie</td></tr></thead><tbody>${param}</tbody></table></section>
<section class="plynie">${h2(4, 'Jak przeprowadzić sesję')}
${lista(['<b>Skóra</b> w miejscu elektrod: czysta i sucha, bez kremu, oliwki i balsamu.',
    '<b>Najpierw przyklej elektrody, potem włącz urządzenie.</b> Elektrody odklejaj i przekładaj tylko przy wyłączonym urządzeniu.',
    `<b>Intensywność zwiększaj powoli</b>, do natężenia wpisanego w tabeli parametrów. Skurcz mięśnia ma być widoczny, ale dla ${esc(dziecko.dop)} nie może być bolesny.`,
    `<b>Przez całą sesję dorosły jest obok</b> i obserwuje. Najlepiej, gdy ${esc(dziecko.mian)} jest w spokojnym nastroju i zajmuje się zabawą.`,
    '<b>Po sesji obejrzyj skórę.</b> Lekkie zaczerwienienie, które szybko znika, jest normalne.',
    `<b>Elektrody przechowuj na folii</b>, w opakowaniu. Wymieniaj je, gdy przestają dobrze się kleić. Są tylko dla ${esc(dziecko.dop)}.`,
    '<b>Każdą sesję odhacz w kalendarzu</b> i zapisz obserwacje.'])}</section>
<section class="plynie">${h2(5, 'Bezpieczeństwo')}
${lista(['<b>Nigdy nie umieszczaj elektrod na głowie, szyi ani w poprzek klatki piersiowej</b> (jedna elektroda z przodu, druga z tyłu).',
    'Nie stymuluj na skórze podrażnionej, z ranką, wysypką albo zmianami skórnymi.',
    'Nie prowadź stymulacji w czasie gorączki ani infekcji.',
    'Nie używaj urządzenia w kąpieli ani w pobliżu wody.',
    `Urządzenie i przewody przechowuj poza zasięgiem ${esc(dziecko.dop)}.`])}
<div class="stop"><span class="pig">Kiedy przerwać</span>${lista([
    `<b>Napad padaczkowy albo zachowanie, które może nim być</b> (np. zapatrzenie, nietypowe ruchy, utrata kontaktu): ${napad}`,
    '<b>Rozdrażnienie, trudności z zasypianiem albo gorszy sen:</b> przerwa na 3 dni i kontakt ze mną. Możliwe, że trzeba będzie obniżyć parametry.',
    '<b>Płacz, ból albo silny niepokój w czasie sesji:</b> wyłącz urządzenie i daj mi znać.',
    '<b>Zaczerwienienie lub podrażnienie skóry, które nie znika:</b> przerwa w tym miejscu i kontakt ze mną.'])}</div></section>
<section class="plynie strona">${h2(6, `Kalendarz do ${slownie(koniec)}`)}
${naprzemienne ? `<p>Sesje, które zmieniają się co ${tydzienny ? 'tydzień' : 'cykl'}, są w kalendarzu już wpisane.</p>` : ''}
<table class="kal"><thead><tr><td>${tydzienny ? 'Tydz.' : 'Cykl'}</td><td>Data</td><td>Dzień</td>${[1, 2].slice(0, maks).map(k => `<td>Sesja ${k}</td>`).join('')}<td>Obserwacje</td></tr></thead><tbody>${kal.join('')}</tbody></table></section>
${stopka}`;
  return { html, braki: [...new Set(braki)] };
}

// ---------- dokument 2: karta ułożenia elektrod ----------
function karta() {
  const braki = [];
  const pole = (v, n) => (puste(v) ? (braki.push(n), DO_UZUP) : esc(v));
  const foto = m => {
    const z = m.zdjecia || [];
    if (!z.length) { braki.push(`${m.nazwa}: zdjęcie`); return '<div class="foto pusta">Miejsce na zdjęcie<br>z wizyty</div>'; }
    return z.map(f => {
      const p = path.resolve(path.dirname(wejscie), f);
      const typ = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }[path.extname(p).toLowerCase()] || blad(`Zdjęcie musi być JPG lub PNG: ${f}`);
      return `<img class="foto" src="${uri(p, typ)}">`;
    }).join('');
  };
  const karty = Object.entries(miesnie).map(([id, m], i) => {
    const razem = Object.values(sesje).filter(s => s.miesnie.includes(id) && s.miesnie.length > 1).map(s => s.nazwa);
    return `<section class="karta"><div class="zdj">${foto(m)}</div><div>
<h3><i>${i + 1}</i>${esc(m.nazwa)}</h3>
<dl><dt>Kręgosłup<small>${urz.kregoslup}</small></dt><dd>${pole(m.kregoslup, `${m.nazwa}: miejsce na kręgosłupie`)}</dd>
<dt>Mięsień<small>${urz.cialo}</small></dt><dd>${pole(m.cialo, `${m.nazwa}: miejsce na mięśniu`)}</dd>
${m.przewody || (d.urzadzenie === 'cefar' && (razem.length || Array.isArray(m.natezenie))) ? `<dt>Przewody</dt><dd>${pole(m.przewody, `${m.nazwa}: który przewód`)}</dd>` : ''}
<dt>Pozycja</dt><dd>${pole(m.pozycja, `${m.nazwa}: pozycja lub zabawa`)}</dd>
${m.efekt ? `<dt>Co ma być widać</dt><dd>${esc(m.efekt)}</dd>` : ''}</dl>
${razem.length ? `<p class="razem">W jednej sesji: ${razem.map(esc).join('; ')}.</p>` : ''}
${m.uwaga ? `<p class="uwaga"><b>UWAGA!</b> ${esc(m.uwaga)}</p>` : ''}</div></section>`;
  }).join('');
  const html = `${naglowek('Ułożenie elektrod')}
<div class="roz"><span class="pig">Zanim przykleisz</span>
<p><b>Urządzenie ${urz.nazwa}.</b> ${urz.przewody}</p>
<p><b>Naklejaj i przekładaj elektrody tylko przy wyłączonym urządzeniu.</b> Jeśli ruch jest inny niż na wizycie, wyłącz urządzenie i sprawdź ułożenie ze zdjęciem. Gdy to nie pomaga, napisz do mnie.</p>
<p>Natężenie i pozostałe parametry są w planie elektrostymulacji.</p></div>
${karty}${stopka}`;
  return { html, braki: [...new Set(braki)] };
}

// ---------- wygląd: kolory i układ z wzoru planu ----------
const css = `
@font-face{font-family:Montserrat;font-weight:100 900;src:url(${uri(zasob('montserrat-latin-ext-wght-normal.woff2'), 'font/woff2')});unicode-range:U+0100-02FF,U+1E00-1EFF}
@font-face{font-family:Montserrat;font-weight:100 900;src:url(${uri(zasob('montserrat-latin-wght-normal.woff2'), 'font/woff2')});unicode-range:U+0000-00FF,U+2000-206F}
:root{--gr:#0D1B4C;--roz:#F6C1DC;--nieb:#BACCE6;--jasny:#F3F4F8;--pom:#F29C59}
*{box-sizing:border-box}body{margin:0;font:10pt/1.45 Montserrat,sans-serif;color:var(--gr);-webkit-print-color-adjust:exact}
p{margin:0 0 6px}b{font-weight:700}table{width:100%;border-spacing:0}thead{display:table-header-group}tr{break-inside:avoid}
.gora{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid var(--gr);padding-bottom:6px;font-size:9pt;font-weight:500}.gora img{width:104px}
.tytul{background:var(--gr);color:#fff;border-radius:13px;padding:14px 18px;margin:11px 0}.tytul small{color:var(--roz);font-weight:700;font-size:7.5pt;letter-spacing:.24em;text-transform:uppercase}
.tytul h1{font-size:23pt;line-height:1.2;margin:2px 0;font-weight:800}.tytul p{font-size:8.5pt;margin:0;color:var(--nieb)}
.roz{background:var(--roz);border-radius:13px;padding:11px 16px 7px;break-inside:avoid}
.pig{display:inline-block;background:var(--gr);color:var(--roz);font-weight:700;font-size:7pt;letter-spacing:.2em;text-transform:uppercase;border-radius:20px;padding:4px 11px;margin-bottom:7px}
section{break-inside:avoid;margin-top:15px}.plynie{break-inside:auto}.strona{break-before:page;margin-top:0}
h2{display:flex;align-items:center;gap:10px;font-size:14pt;font-weight:800;margin:0 0 7px;break-after:avoid}h2 i,h3 i{font-style:normal;flex:none;background:var(--nieb);border-radius:50%;width:25px;height:25px;display:flex;align-items:center;justify-content:center;font-size:9.5pt;font-weight:800}
ul{list-style:none;margin:0;padding:0}li{position:relative;padding-left:20px;margin:0 0 5px;break-inside:avoid}li:before{content:"";position:absolute;left:6px;top:.55em;width:5px;height:5px;border-radius:50%;background:var(--roz)}
.wiersze{border-spacing:0 5px}.wiersze thead td{font-size:7.5pt;font-weight:700;letter-spacing:.1em;text-transform:uppercase;padding:0 12px}
.wiersze th{text-align:left;font-weight:700}.wiersze tbody>tr>*{background:var(--jasny);padding:8px 12px;vertical-align:middle}
.wiersze tbody th{border-left:4px solid var(--roz);border-radius:7px 0 0 7px}.wiersze tbody>tr>:last-child{border-radius:0 7px 7px 0}
.tydz th{width:90px}.param tbody th{border-left-color:var(--nieb);width:40%}
.tydz .wolne>*{background:#fff;border-top:1.3px dashed var(--nieb);border-bottom:1.3px dashed var(--nieb);font-weight:600;color:#5C6A94}.tydz .wolne th{border-left:4px solid var(--nieb)}.tydz .wolne td{border-right:1.3px dashed var(--nieb)}
.czasy{display:flex;gap:8px;margin:4px 0 8px}.czasy div{flex:1;border:1.5px solid var(--nieb);border-radius:9px;padding:6px 10px}.czasy small{display:block;font-size:7.5pt}
.stop{background:var(--gr);color:#fff;border-radius:13px;padding:13px 17px 9px;margin-top:11px;break-inside:avoid}.stop .pig{background:var(--roz);color:var(--gr)}
.kal{font-size:8pt}.kal thead td{background:var(--gr);color:#fff;font-weight:700;font-size:7pt;letter-spacing:.1em;text-transform:uppercase;padding:6px 7px}
.kal tbody td{border-bottom:1px solid #DDE2EE;padding:3px 6px;height:19.5px;white-space:nowrap}.kal tbody td:last-child{width:27%}.kal .nowy td{border-top:1.5px solid var(--nieb)}.kal .wolne td{background:var(--jasny);color:#5C6A94}
.kratka{display:inline-block;width:11px;height:11px;border:1.3px solid var(--gr);border-radius:3px;margin-right:7px;vertical-align:-1.5px;background:#fff}
.stopka{display:flex;justify-content:space-between;align-items:flex-end;border-top:1.5px solid var(--gr);margin-top:22px;padding-top:9px;font-size:8.5pt;break-inside:avoid}.stopka span:last-child{text-align:right}
.karta{display:flex;gap:16px;background:var(--jasny);border-left:4px solid var(--roz);border-radius:11px;padding:13px}.karta>div:last-child{flex:1}.zdj{width:210px;flex:none;display:flex;flex-direction:column;gap:6px}
.foto{width:210px;max-height:260px;object-fit:contain;border-radius:8px}.pusta{height:170px;display:flex;align-items:center;justify-content:center;text-align:center;font-size:8.5pt;border:1.5px dashed var(--gr);background:#fff}
h3{display:flex;align-items:center;gap:9px;font-size:12pt;font-weight:800;margin:0 0 8px}dl{display:grid;grid-template-columns:118px 1fr;gap:6px 10px;margin:0}dt{font-weight:700;font-size:9pt}dt small{display:block;font-weight:500;font-size:7.5pt}dd{margin:0}
.razem{font-size:8.5pt;margin:8px 0 0}.uwaga{border:2px solid var(--pom);background:#fff;border-radius:9px;padding:7px 11px;margin:8px 0 0}
mark{background:var(--pom);color:var(--gr);padding:1px 6px;border-radius:5px;font-weight:600;font-size:8.5pt}
.wzor{position:fixed;top:45%;left:0;width:100%;text-align:center;transform:rotate(-30deg);white-space:nowrap;font-size:48pt;font-weight:800;opacity:.08}`;

const nazwaPliku = d.pacjent.replace(/ł/g, 'l').replace(/Ł/g, 'L').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');

(async () => {
  const dokumenty = [['elektrostymulacja', plan()], ['ulozenie_elektrod', karta()]];
  fs.mkdirSync(katalog, { recursive: true });
  const b = await chromium.launch();
  try {
    for (const [typ, { html, braki }] of dokumenty) {
      const robocza = d.zatwierdzone !== true || braki.length > 0;
      const s = await b.newPage();
      await s.setContent(`<!doctype html><html lang="pl"><meta charset="utf-8"><title>hemiLAB ${typ}</title><style>${css}</style><body>${robocza ? '<div class="wzor">WERSJA ROBOCZA</div>' : ''}${html}</body></html>`, { waitUntil: 'load' });
      await s.evaluate(() => document.fonts.ready);
      const plik = path.join(katalog, `hemiLAB_${typ}_${nazwaPliku}.pdf`);
      await s.pdf({ path: plik, format: 'A4', printBackground: true, margin: { top: '12mm', bottom: '12mm', left: '13mm', right: '13mm' } });
      console.log(`Zapisano: ${plik}${robocza ? ' (WERSJA ROBOCZA)' : ''}`);
      if (braki.length) console.log(`  Do uzupełnienia: ${braki.join('; ')}`);
    }
  } finally { await b.close(); }
})().catch(e => { console.error(`Błąd: ${e.message}`); process.exit(1); });
