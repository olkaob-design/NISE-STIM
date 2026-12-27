// Użycie: node nise-stim/karta.js pacjent.json katalog-wyjściowy
// Tworzy kartę „Jak nakleić elektrody”: opis i zdjęcia obok siebie, osobno dla każdego mięśnia.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const [, , wejscie, katalog] = process.argv;
const blad = t => { console.error(`Błąd: ${t}`); process.exit(1); };
if (!wejscie || !katalog) blad('Użycie: node nise-stim/karta.js pacjent.json katalog-wyjściowy');
const d = JSON.parse(fs.readFileSync(wejscie, 'utf8'));
if (!d.pacjent) blad('Brak pola pacjent');
if (!Object.keys(d.miesnie || {}).length) blad('Brak mięśni');

const zasob = n => path.join(__dirname, 'zasoby', n);
const uri = (p, typ) => `data:${typ};base64,${fs.readFileSync(p).toString('base64')}`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const braki = [];
const puste = v => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
const pole = (v, n) => {
  if (puste(v)) { braki.push(n); return '<mark>do uzupełnienia</mark>'; }
  return (Array.isArray(v) ? v : [v]).map(esc).join('<br>');
};

const URZ = {
  cefar: {
    nazwa: 'CFR-X2', kreg: '<i class="kropka cz"></i>Czarne', mies: '<i class="kropka cw"></i>Czerwone',
    zasady: `<div class="para"><div><b><i class="kropka cz"></i>Czarne elektrody – zawsze na kręgosłupie.</b><br>Mogą leżeć blisko siebie i mogą się dotykać.</div>
<div><b><i class="kropka cw"></i>Czerwone elektrody – zawsze na stymulowanym mięśniu.</b><br>Kolor to końcówka przewodu, nie sama elektroda.</div></div>
<div class="szara"><b>Jedna strona ciała = jeden obwód.</b> Po jednej stronie pracuje jeden obwód (np. jasnoszary), po drugiej drugi (np. ciemnoszary). <b>Nigdy nie krzyżuj obwodów.</b></div>`,
  },
  beurer: {
    nazwa: 'Beurer EM 49', kreg: 'Kręgosłup', mies: 'Mięsień',
    zasady: `<div class="szara"><b>Biała i czarna końcówka działają tak samo.</b> Jedną końcówkę przewodu przypnij do elektrody na kręgosłupie, drugą do elektrody na mięśniu.</div>`,
  },
};
const urz = URZ[d.urzadzenie] || blad(`Nieznane urządzenie „${d.urzadzenie}”. Dozwolone: ${Object.keys(URZ).join(', ')}`);

const zdjecia = m => {
  const lista = (puste(m.zdjecia) ? [{}] : m.zdjecia).map(z => (typeof z === 'string' ? { plik: z } : z));
  return `<div class="zdjecia">${lista.map(z => {
    const podpis = z.podpis ? `<figcaption>${esc(z.podpis)}</figcaption>` : '';
    if (!z.plik) { braki.push(`${m.nazwa}: zdjęcie${z.podpis ? ` (${z.podpis})` : ''}`); return `<figure><div class="pusta">Miejsce na zdjęcie</div>${podpis}</figure>`; }
    const p = path.resolve(path.dirname(wejscie), z.plik);
    if (!fs.existsSync(p)) blad(`Nie ma pliku zdjęcia: ${p}`);
    const typ = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }[path.extname(p).toLowerCase()] || blad(`Zdjęcie musi być JPG lub PNG: ${z.plik}`);
    return `<figure><img src="${uri(p, typ)}">${podpis}</figure>`;
  }).join('')}</div>`;
};

const karty = Object.values(d.miesnie).map((m, i) => `<section class="karta">
<h2><i>${i + 1}</i>${esc(m.nazwa)}${m.kiedy ? `<span>${esc(m.kiedy)}</span>` : ''}</h2>
<div class="srodek"><dl>
<dt>${urz.kreg}</dt><dd>${pole(m.kregoslup, `${m.nazwa}: miejsce na kręgosłupie`)}</dd>
<dt>${urz.mies}</dt><dd>${pole(m.cialo, `${m.nazwa}: miejsce na mięśniu`)}</dd>
${m.przewody ? `<dt>Obwód</dt><dd>${esc(m.przewody)}</dd>` : ''}
${m.program ? `<dt>Program</dt><dd>${esc(m.program)}</dd>` : ''}
<dt>Natężenie</dt><dd><b>${pole(m.natezenie, `${m.nazwa}: natężenie`)}</b></dd>
${m.efekt ? `<dt>Ma być widać</dt><dd>${esc(m.efekt)}</dd>` : ''}
</dl>${zdjecia(m)}</div>
${m.uwaga ? `<p class="uwaga"><b>UWAGA!</b> ${esc(m.uwaga)}</p>` : ''}</section>`).join('');

const css = `
@font-face{font-family:Montserrat;font-weight:100 900;src:url(${uri(zasob('montserrat-latin-ext-wght-normal.woff2'), 'font/woff2')});unicode-range:U+0100-02FF,U+1E00-1EFF}
@font-face{font-family:Montserrat;font-weight:100 900;src:url(${uri(zasob('montserrat-latin-wght-normal.woff2'), 'font/woff2')});unicode-range:U+0000-00FF,U+2000-206F}
:root{--gr:#1E2A44;--roz:#F6B9DD;--nieb:#6F8FE3;--pom:#F29C59;--lila:#EEEDF7}
*{box-sizing:border-box}body{margin:0;font:10pt/1.45 Montserrat,sans-serif;color:var(--gr);-webkit-print-color-adjust:exact}p{margin:0}
.firma{background:var(--gr);color:#fff;border-radius:12px;padding:9px 18px;display:flex;align-items:center;gap:13px;font-size:8pt;line-height:1.6}
.kolo{width:50px;height:50px;border-radius:50%;background:#fff;display:flex;align-items:center;justify-content:center}.kolo img{height:40px}
.napis img{width:190px;display:block}.napis{font-size:6.8pt;letter-spacing:.13em}.firma>div:last-child{margin-left:auto;text-align:right}
.pasek{height:4px;border-radius:4px;margin:6px 0 9px;background:linear-gradient(90deg,var(--nieb) 33.3%,var(--roz) 33.3% 66.6%,var(--pom) 66.6%)}
.nad{font-size:8pt;letter-spacing:.2em;text-transform:uppercase}h1{font-weight:300;font-size:25pt;line-height:1.25;margin:0 0 2px}.pod{font-size:8.5pt}
.ramki{margin:8px 0 0;font-size:9.2pt}.para{display:flex;gap:9px}.para>div{flex:1}.para>div,.szara{background:var(--lila);border-radius:9px;padding:8px 12px}.szara{margin-top:7px}
.roz{background:#FBE3F1;border-left:4px solid var(--roz);border-radius:9px;padding:8px 13px;margin-top:7px}
.kropka{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px}.cz{background:#111}.cw{background:#D93A32}
.karta{break-inside:avoid;margin-top:11px;border:1.3px solid #D9DAEA;border-radius:12px;overflow:hidden}
h2{display:flex;align-items:center;gap:9px;background:var(--gr);color:#fff;font-size:12pt;font-weight:700;margin:0;padding:7px 13px}h2 i{font-style:normal;flex:none;background:#fff;color:var(--gr);width:23px;height:23px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:9pt}h2 span{margin-left:auto;font-size:8pt;font-weight:500;text-align:right}
.srodek{display:flex;gap:14px;padding:12px 13px;align-items:flex-start}dl{width:36%;flex:none;display:grid;grid-template-columns:80px 1fr;gap:6px 8px;margin:0;font-size:9.3pt}dt{font-weight:700;font-size:8.6pt;white-space:nowrap}dd{margin:0}
.zdjecia{flex:1;display:flex;gap:9px;justify-content:center}figure{margin:0;text-align:center;flex:.75 1 0;min-width:0}figure img{width:100%;border-radius:8px;display:block}figcaption{font-size:8.2pt;font-weight:600;margin-top:4px}
.pusta{aspect-ratio:3/4;border:1.4px dashed #8A90AC;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:8.5pt;color:#5C6384}
.uwaga{margin:0 13px 12px;background:#FEF0DC;border-left:4px solid var(--pom);border-radius:8px;padding:7px 11px;font-size:9.3pt}
mark{background:var(--pom);color:var(--gr);padding:1px 6px;border-radius:5px;font-weight:600;font-size:8.2pt;white-space:nowrap}
.podpis{break-inside:avoid;margin-top:10px;font-size:8.8pt}`;

const tresc = `<div class="firma"><div class="kolo"><img src="${uri(zasob('pingwin-przezroczysty.png'), 'image/png')}"></div>
<div class="napis"><img src="${uri(zasob('napis-bialy.png'), 'image/png')}">AKADEMIA WIELKICH KROKÓW</div>
<div><b>mgr Aleksandra Bernat</b><br>Al. Niepodległości 208a, lok. 18<br>02-653 Warszawa<br>kontakt@hemilab.com.pl</div></div><div class="pasek"></div>
<p class="nad">Jak nakleić elektrody</p><h1>${esc(d.pacjent)}</h1>
<p class="pod">Karta do programu elektrostymulacji NISE-STIM · urządzenie ${urz.nazwa}${d.obowiazuje ? ` · ${esc(d.obowiazuje)}` : ''}</p>
<div class="ramki">${urz.zasady}
<div class="roz"><b>Najpierw elektrody, potem włączenie.</b> Naklejaj i przekładaj elektrody tylko przy wyłączonym urządzeniu, na czystą i suchą skórę. Jeśli ruch jest inny niż na wizycie, wyłącz urządzenie i porównaj ułożenie ze zdjęciem. Gdy to nie pomaga, napisz do mnie.</div></div>
${karty}
<p class="podpis"><b>mgr Aleksandra Bernat</b><br>fizjoterapeutka dzieci · PWZFz 47153</p>`;

const robocza = d.zatwierdzone !== true || braki.length > 0;
const nazwa = d.pacjent.replace(/ł/g, 'l').replace(/Ł/g, 'L').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
(async () => {
  fs.mkdirSync(katalog, { recursive: true });
  const b = await chromium.launch();
  try {
    const s = await b.newPage();
    await s.setContent(`<!doctype html><html lang="pl"><meta charset="utf-8"><title>Jak nakleić elektrody – ${esc(d.pacjent)}</title><style>${css}</style><body>${tresc}</body></html>`, { waitUntil: 'load' });
    await s.evaluate(() => document.fonts.ready);
    // Szerokość proporcjonalna do kadru: równa wysokość zdjęć w rzędzie, nic nie jest przycięte.
    await s.evaluate(async maks => {
      await Promise.all([...document.images].map(i => i.decode()));
      for (const rzad of document.querySelectorAll('.zdjecia')) {
        const figury = [...rzad.children];
        const prop = figury.map(f => { const i = f.querySelector('img'); return i ? i.naturalWidth / i.naturalHeight : 0.75; });
        figury.forEach((f, k) => { f.style.flex = `${prop[k]} 1 0`; f.style.maxWidth = `${prop[k] * maks}px`; });
      }
    }, 212);
    const plik = path.join(katalog, `Jak_nakleic_elektrody_${nazwa}_hemiLAB.pdf`);
    await s.pdf({ path: plik, format: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>',
      footerTemplate: `<div style="font:7px sans-serif;color:#5C6384;width:100%;padding:0 13mm;display:flex;justify-content:space-between"><span>hemiLAB · Akademia Wielkich Kroków · Al. Niepodległości 208a/18, Warszawa</span>${robocza ? '<b style="color:#C2410C">WERSJA ROBOCZA – do sprawdzenia przez terapeutkę</b>' : ''}<span>str. <span class="pageNumber"></span> z <span class="totalPages"></span></span></div>`,
      margin: { top: '12mm', bottom: '15mm', left: '13mm', right: '13mm' } });
    console.log(`Zapisano: ${plik}${robocza ? ' (WERSJA ROBOCZA)' : ''}`);
    if (braki.length) console.log(`  Do uzupełnienia: ${braki.join('; ')}`);
  } finally { await b.close(); }
})().catch(e => blad(e.message));
