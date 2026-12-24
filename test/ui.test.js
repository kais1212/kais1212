// Tests de l'interface dans un vrai navigateur. Sautés si Playwright n'est pas installé.
const test = require('node:test'), A = require('node:assert'), path = require('node:path');
let chromium; try { ({ chromium } = require('playwright')); } catch {}
const URL0 = 'file://' + path.join(__dirname, '../app/index.html'), DAY = '2026-12-24';
let browser; test.before(async () => { if (chromium) browser = await chromium.launch(); }); test.after(() => browser?.close());
const list = [], ui = (name, fn) => list.push([name, fn]); // lancés plusieurs à la fois, tout en bas

/* ---------- Faux compte Claude, partagé entre appareils ---------- */
function server(docs = {}) {
  const s = { docs, pages: new Set(), writes: [], busy: new Set(), fail: () => null, clash: 0, delay: 30, cache: null, off: false, sample: null };
  s.list = () => Object.entries(docs).map(([id, data]) => ({ id, data }));
  s.push = async () => { if (!s.off) for (const p of s.pages) await p.evaluate(l => window.__push?.(l, false), s.list()).catch(() => {}); };
  s.join = async p => {
    s.pages.add(p); p.on('close', () => s.pages.delete(p));
    await p.exposeFunction('__set', async (id, json) => {
      if (s.hang?.()) return new Promise(() => {}); if (s.busy.has(id)) s.clash++; s.busy.add(id); await new Promise(r => setTimeout(r, 15)); s.busy.delete(id);
      const code = json.length > 262144 ? 'invalid_argument' : s.fail(id); if (code) return code; docs[id] = JSON.parse(json); s.writes.push(id); setTimeout(s.push, 5); return '';
    });
    await p.exposeFunction('__del', id => { delete docs[id]; s.writes.push('-' + id); setTimeout(s.push, 5); });
    await p.exposeFunction('__first', async () => { while (s.off) await new Promise(r => setTimeout(r, 50)); await new Promise(r => setTimeout(r, s.delay)); return s.list(); });
    await p.addInitScript(({ cache, sample, none }) => {
      const freeze = o => { if (o && typeof o === 'object') { Object.values(o).forEach(freeze); Object.freeze(o); } return o; }, subs = [];
      const snap = (l, fromCache) => ({ metadata: { fromCache, hasPendingWrites: false }, docs: l.map(({ id, data }) => ({ id, exists: true, data: () => freeze(structuredClone(data)) })) });
      window.__push = (l, c) => subs.forEach(f => f(snap(l, c))); window.__calls = [];
      const db = { collection: q => { if (q.split('/').length % 2 === 0) throw TypeError('chemin'); return { doc: id => ({ set: async v => { const code = await __set(id, JSON.stringify(v)); if (code) throw { code, message: 'x' }; }, delete: () => __del(id) }), onSnapshot: next => { subs.push(next); if (cache) setTimeout(() => next(snap(cache, true)), 5); __first().then(l => next(snap(l, false))); return () => {}; } }; } };
      const ask = async (q, o) => { __calls.push(q); if (sample.error) throw { code: sample.error, message: 'x' }; o?.onText?.({ text: 'Bil', delta: 'Bil' }); return { text: sample.text, truncated: false }; };
      ask.limits = async () => ({ images: true }); ask.json = async (q, o) => { __calls.push({ q, images: o?.images?.length || 0 }); if (sample.wait) await new Promise(r => setTimeout(r, sample.wait)); if (sample.error) throw { code: sample.error, message: 'x' }; return sample.json; };
      window.claude = { hot: { snapshot: f => window.__keep = f, ready: f => f(window.__hot?.data) }, use: async n => none ? null : ({ db, user: { id: async () => 'u1' }, sample: sample ? ask : null })[n] ?? null };
    }, { cache: s.cache, sample: s.sample, none: s.none });
  };
  return s;
}

/* ---------- Outils ---------- */
const device = o => browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-FR', timezoneId: 'Europe/Paris', ...o });
async function open(ctx, { time = DAY + 'T09:00:00', hash = '', srv } = {}) {
  const p = await ctx.newPage(); p.setDefaultTimeout(6000); p.errors = []; p.on('pageerror', e => p.errors.push(e.message)); p.on('console', m => m.type() === 'error' && !/ERR_FAILED/.test(m.text()) && p.errors.push(m.text()));
  await p.route(/^https?:/, r => r.abort()); await p.clock.install({ time: new Date(time + '+01:00') }); if (srv) await srv.join(p);
  await p.goto(URL0 + hash); return p;
}
const go = async (p, t) => { await p.click(`nav a[href="#${t}"]`); await p.waitForFunction(t => document.querySelector('nav a[aria-current]')?.hash === '#' + t, t); }, txt = (p, s) => p.locator(s).first().innerText().then(t => t.replace(/[\u00a0\u202f]/g, ' ')), toast = p => txt(p, '#toast');
const stored = (p, k) => p.evaluate(k => Object.values(JSON.parse(localStorage['coach:d:' + k] || '{}')).filter(x => !x.del), k);
async function profile(p, o = {}) {
  await p.selectOption('#p-sex', o.sex || 'm'); await p.fill('#p-age', '30'); await p.fill('#p-height', '180'); if (await p.$('#p-w')) { await p.fill('#p-w', o.w || '82,5'); await p.fill('#p-bf', o.bf ?? '21'); }
  if (o.freq) await p.selectOption('#p-freq', o.freq); await p.click('#fprofile .go');
}
const me = (o = {}) => ({ t: 5, sex: 'm', age: 30, height: 180, freq: 4, goal: 'auto', equip: 'salle', exclude: '', start: '2026-12-01', ...o });
const account = (o = {}) => ({ profile: { items: { me: me(o) } }, 'body-2026-12': { items: { '2026-12-23': { t: 5, w: 82, bf: 21 } } } });
const C = require('../app/core.js');
function rich(o = {}) { // 90 jours de mesures, 30 séances et 20 jours de repas inventés
  const docs = { profile: { items: { me: me({ start: '2026-09-28', ...o }) } } }, put = (k, d, id, v) => { (docs[`${k}-${d.slice(0, 7)}`] ??= { items: {} }).items[id] = { t: 5, ...v }; }, ago = i => C.addDays(DAY, -i), p = docs.profile.items.me, L = [];
  for (let i = 0; i < 90; i++) put('body', ago(i), ago(i), { ...(i % 3 ? {} : { w: C.r1(81 + i * .045 + Math.sin(i) * .5), bf: C.r1(19 + i * .03 + Math.cos(i) * .4), mm: C.r1(62.4 - i * .004) }), steps: 8000 + i * 977 % 4000, sleep: C.r1(6.8 + i % 5 * .3), rhr: 57 + i % 4 });
  for (let i = 70; i > 1; i -= i % 7 < 4 ? 2 : 3) { const d = ago(i), P = C.program(p, 'seche', d, L), n = P.week * p.freq + P.done, x = P.sessions[P.done]; const l = { d, at: Date.parse(d + 'T18:00:00Z'), name: x.name, idx: P.done, freq: p.freq, ...(P.deload ? { deload: true } : {}), ex: x.ex.map(e => ({ n: e.name, rir: e.rir, sets: Array.from({ length: e.sets }, () => ({ kg: e.kind === 'c' ? 0 : e.kind === 'd' ? 22 : 82.5, reps: Math.min(e.hi, e.lo + 1 + n % 3) })) })) }; L.unshift(l); put('lift', d, 'l' + i, l); }
  for (let i = 0; i < 20; i++) C.menu(C.targets(p, { w: 81, bf: 19, fat: [19] }, {}, ago(i)), p, i).slice(0, i ? 4 : 2).forEach(m => m.items.forEach((q, j) => put('food', ago(i), `f${i}-${m.i}-${j}`, { ...q, d: ago(i), m: m.i, at: Date.parse(ago(i) + 'T06:00:00Z') + m.i * 144e5 + j })));
  return docs;
}
const finish = async (p, w = 60) => { for (const k of await p.locator('[data-done]').evaluateAll(a => a.map(b => b.dataset.done))) { const f = p.locator(`#kg-${k}`); if (!(await f.count())) continue; if (!(await f.getAttribute('placeholder')).match(/\d|lest/) && !(await f.inputValue())) await f.fill(String(w)); await p.click(`#ok-${k}`); } };

/* ---------- Premier usage, séance ---------- */
ui('premier usage : profil, objectif, programme', async () => {
  const c = await device(), p = await open(c); A.match(await txt(p, 'h1'), /programme part de tes données/);
  await profile(p); A.equal(await txt(p, 'h1'), 'Haut A'); A.match(await txt(p, 'main'), /objectif sèche jusqu’à 15 % de masse grasse/); A.match(await toast(p), /Programme créé/);
  A.deepEqual((await stored(p, 'body-2026-12')).map(d => [d.w, d.bf]), [[82.5, 21]]); A.equal((await stored(p, 'profile'))[0].years, 3); A.deepEqual(p.errors, []); await c.close();
});
ui('séance : le choix et les saisies survivent à une fermeture', async () => {
  const c = await device(); let p = await open(c); await profile(p); await go(p, 'seance'); await p.selectOption('#pick', '2'); A.equal(await txt(p, 'h1'), 'Haut B');
  await p.fill('#kg-dvi-0', '26'); await p.click('#ok-dvi-0'); await p.fill('#reps-dvi-1', '9'); A.match(await txt(p, '#restv'), /Repos [12]:/); await p.click('[data-a=more]'); A.match(await txt(p, '#restv'), /Repos 2:/); await p.close();
  p = await open(c, { hash: '#seance', time: DAY + 'T09:30:00' }); A.equal(await txt(p, 'h1'), 'Haut B'); A.equal(await p.inputValue('#kg-dvi-0'), '26'); A.equal(await p.inputValue('#reps-dvi-1'), '9'); A.equal(await p.getAttribute('#ok-dvi-0', 'aria-pressed'), 'true');
  A.equal(await p.getAttribute('#kg-dvi-1', 'placeholder'), '26 kg'); await go(p, 'jour'); A.match(await txt(p, '.hero'), /Haut B[\s\S]*Reprendre/); await c.close();
});
ui('séance : pas de série sans charge, charge reprise d’une série à l’autre', async () => {
  const c = await device(), p = await open(c); await profile(p); await go(p, 'seance');
  await p.click('#ok-dvh-0'); A.match(await toast(p), /Note d’abord la charge/); A.equal(await p.evaluate(() => document.activeElement.id), 'kg-dvh-0'); A.equal(await p.getAttribute('#ok-dvh-0', 'aria-pressed'), 'false');
  await p.fill('#reps-tih-0', '10'); await p.click('[data-a=savelift]'); A.match(await toast(p), /Rowing poulie assis : il manque la charge de la série 1/); A.deepEqual(await stored(p, 'lift-2026-12'), []);
  await p.fill('#kg-tih-0', '60'); await p.fill('#reps-tih-1', '9'); await p.fill('#kg-dvh-0', '80'); await p.click('#ok-dvh-0'); await p.click('[data-a=savelift]');
  const [l] = await stored(p, 'lift-2026-12'); A.deepEqual(l.ex, [{ n: 'Développé couché barre', rir: 3, sets: [{ kg: 80, reps: 6 }] }, { n: 'Rowing poulie assis', rir: 3, sets: [{ kg: 60, reps: 10 }, { kg: 60, reps: 9 }] }]);
  A.match(await txt(p, 'h1'), /Haut A : c’est fait/); await p.click('#toast button'); await go(p, 'seance'); A.equal(await p.inputValue('#kg-dvh-0'), '80'); A.deepEqual(await stored(p, 'lift-2026-12'), []); A.deepEqual(p.errors, []); await c.close();
});
ui('séance : exercice terminé replié, remplacement, petite forme, autre date, effacement', async () => {
  const c = await device(), p = await open(c); await profile(p); await go(p, 'seance'); const n = await p.locator('#ex-dvh .set').count(); A.equal(n, 3);
  await p.fill('#kg-dvh-0', '80'); for (let i = 0; i < n; i++) await p.click(`#ok-dvh-${i}`); A.match(await txt(p, '#ex-dvh'), /Modifier[\s\S]*80×6, 80×6, 80×6/); A.equal(await p.locator('#ex-dvh input').count(), 0);
  await p.click('[data-redo=dvh]'); await p.fill('#reps-dvh-2', '5'); await p.click('#ok-dvh-2'); await p.click('#ok-dvh-2'); A.match(await txt(p, '#ex-dvh'), /80×6, 80×6, 80×5/);
  await p.click('[data-swap=tih]'); await p.selectOption('#alt-tih', 'Rowing barre'); A.match(await txt(p, '#ex-tih'), /Rowing barre/);
  await p.check('#low'); A.equal(await p.locator('#ex-tiv .set').count(), 2); await p.uncheck('#low'); A.equal(await p.locator('#ex-tiv .set').count(), 3);
  await p.fill('#sdate', '2026-12-22'); await p.locator('#sdate').blur(); A.match(await txt(p, '.hero'), /commencée le mar\. 22 déc\./); await p.click('[data-a=savelift]'); A.deepEqual((await stored(p, 'lift-2026-12')).map(l => l.d), ['2026-12-22']);
  await go(p, 'seance'); A.equal(await txt(p, 'h1'), 'Bas A'); A.equal(await p.inputValue('#sdate'), DAY); await p.fill('#kg-squ-0', '100'); await p.click('#ok-squ-0'); await p.click('[data-a=clear]'); A.equal(await p.inputValue('#kg-squ-0'), ''); await p.click('#toast button'); A.equal(await p.inputValue('#kg-squ-0'), '100'); A.deepEqual(p.errors, []); await c.close();
});
ui('cinq semaines : séances, charges proposées, décharge, records', async () => {
  const c = await device(); let p = await open(c, { time: '2026-11-02T09:00:00' }), seen = []; await profile(p); await p.close();
  for (let i = 0; i < 20; i++) {
    const d = new Date(Date.UTC(2026, 10, 2 + Math.floor(i / 4) * 7 + [0, 1, 3, 4][i % 4])).toISOString().slice(0, 10); p = await open(c, { time: d + 'T18:00:00', hash: '#seance' });
    if (i % 4 === 0) seen.push(await txt(p, '#ex-dvh .why'), await p.getAttribute('#kg-dvh-0', 'placeholder')); const phase = await txt(p, '.hero p'); if (i === 16) A.match(phase, /Semaine 5 sur 5, décharge/);
    await finish(p); await p.click('[data-a=savelift]'); A.match(await txt(p, 'h1'), /c’est fait/); A.deepEqual(p.errors, []); await p.close();
  }
  A.match(seen[0], /Première fois/); A.equal(seen[1], 'kg'); A.match(seen[2], /répétition de plus/); A.equal(seen[9], '50 kg'); A.match(seen[8], /Décharge/);
  p = await open(c, { time: '2026-12-07T18:00:00', hash: '#seance' }); A.match(await txt(p, '.hero p'), /Semaine 1 sur 5, reprise/); A.equal(await p.locator('details[id^="l-"]').count(), 20); await go(p, 'corps'); A.match(await txt(p, 'main'), /Développé couché barre/); await c.close();
});

ui('séance : une charge impossible bloque l’enregistrement et rouvre l’exercice', async () => {
  const c = await device(), p = await open(c); await profile(p); await go(p, 'seance'); await p.fill('#kg-dvh-0', '800'); for (const i of [0, 1, 2]) await p.click(`#ok-dvh-${i}`); A.equal(await p.locator('#ex-dvh input').count(), 0);
  await p.click('[data-a=savelift]'); A.match(await toast(p), /Développé couché barre : 800 kg × 6 semble faux, vérifie la série 1/); A.equal(await p.evaluate(() => document.activeElement.id), 'kg-dvh-0'); A.deepEqual(await stored(p, 'lift-2026-12'), []);
  await p.fill('#kg-dvh-0', '80'); await p.fill('#kg-dvh-1', '80'); await p.fill('#kg-dvh-2', '80'); await p.click('[data-a=savelift]'); A.equal((await stored(p, 'lift-2026-12')).length, 1); A.deepEqual(p.errors, []); await c.close();
});
ui('jour : barre dessinée seulement pour un exercice à la barre', async () => {
  const c = await device(), p = await open(c); await profile(p); A.equal(await p.locator('.hero svg').count(), 1); A.match(await txt(p, '.hero'), /Développé couché barre : à toi de choisir la première charge/);
  await go(p, 'seance'); await p.selectOption('#pick', '2'); await go(p, 'jour'); A.equal(await p.locator('.hero svg').count(), 0); A.match(await txt(p, '.hero'), /Tractions \(lestées si possible\) : 3 × 6/); await c.close();
});

/* ---------- Repas ---------- */
ui('repas : recherche, unités, quantité modifiée, aliment personnel', async () => {
  const c = await device(), p = await open(c, { time: DAY + 'T12:30:00' }); await profile(p); await go(p, 'repas');
  await p.fill('#f-n', 'oeuf'); await p.click('[data-food="0"]'); A.equal(await p.inputValue('#f-g'), '1'); await p.fill('#f-g', '3'); A.match(await txt(p, '#f-sum'), /150 g : 215 kcal/); await p.selectOption('#f-u', { index: 0 }); A.equal(await p.inputValue('#f-g'), '150'); await p.selectOption('#f-u', { index: 1 }); A.equal(await p.inputValue('#f-g'), '3');
  A.equal(await p.inputValue('#f-m'), '1'); await p.click('#ffood .go'); let [f] = await stored(p, 'food-2026-12'); A.deepEqual([f.n, f.g, f.kcal, f.m, f.d], ['Œufs', 150, 215, 1, DAY]);
  await p.locator('[data-fg]').fill('100'); await p.locator('[data-fg]').blur(); [f] = await stored(p, 'food-2026-12'); A.deepEqual([f.g, f.kcal], [100, 143]);
  await p.fill('#f-n', 'Kafteji maison'); await p.press('#f-n', 'Enter'); await p.fill('#f-kcal', '160'); await p.fill('#f-p', '6'); await p.fill('#f-g', '250'); await p.click('#ffood .go'); A.match(await txt(p, '.hero h1'), /^543 \//);
  await p.fill('#f-n', 'kaft'); A.match(await txt(p, '[data-food="0"]'), /Kafteji maison[\s\S]*160 kcal/); await p.fill('#f-n', '');
  await p.locator('[data-delf]').first().click(); A.equal((await stored(p, 'food-2026-12')).length, 1); await p.click('#toast button'); A.equal((await stored(p, 'food-2026-12')).length, 2); A.deepEqual(p.errors, []); await c.close();
});
ui('repas : menu du jour, ce qui reste, veille, courses', async () => {
  const c = await device(); let p = await open(c); await profile(p); await go(p, 'repas'); A.match(await txt(p, 'main'), /Menu proposé pour aujourd’hui/); A.equal(await p.locator('[data-ate]').count(), 4);
  const lunch = await txt(p, '[data-shift="1"] >> xpath=../..'); await p.click('[data-shift="1"]'); A.notEqual(await txt(p, '[data-shift="1"] >> xpath=../..'), lunch);
  await p.click('[data-ate="0"]'); A.match(await txt(p, 'main'), /Pour finir la journée/); A.equal(await p.locator('[data-ate]').count(), 3); await p.click('[data-ate="1"]'); await p.click('[data-ate="2"]'); await p.click('[data-ate="3"]'); A.match(await txt(p, 'main'), /Menu proposé pour demain/);
  const [, eaten, target] = (await txt(p, '.hero h1')).match(/^([\d ]+) \/ ([\d ]+) kcal/).map(s => +s.replace(/\D/g, '')); A.ok(Math.abs(eaten / target - 1) < .1, `${eaten} / ${target}`);
  await p.locator('#shop summary').evaluate(e => e.click()); A.ok(await p.locator('#shop li').count() > 15); await p.close();
  p = await open(c, { time: '2026-12-25T09:00:00', hash: '#repas' }); await p.click('[data-copy="0"]'); A.ok((await stored(p, 'food-2026-12')).some(f => f.d === '2026-12-25' && f.m === 0)); await p.fill('#fday', DAY); await p.locator('#fday').blur(); A.match(await txt(p, 'main'), /Mangé jeu\. 24 déc\./); A.deepEqual(p.errors, []); await c.close();
});
ui('repas : exclusion inconnue signalée, texte tapé conservé', async () => {
  const srv = server(account()); srv.sample = { text: 'ok', json: [{ n: 'Riz', g: 200, kcal: 260, p: 5, c: 56, f: 1 }] };
  const c = await device(), p = await open(c, { srv, hash: '#reglages' }); await p.waitForSelector('#p-exclude'); await p.fill('#p-exclude', 'topinambour, poisson'); await p.click('#fprofile .go'); A.match(await toast(p), /« topinambour » n’est pas dans ma liste/);
  await go(p, 'repas'); A.ok(!/Thon|Saumon|Cabillaud/.test(await txt(p, 'main'))); await p.fill('#ai-t', 'une grande assiette'); await p.click('[data-ate="0"]'); A.equal(await p.inputValue('#ai-t'), 'une grande assiette'); await c.close();
});

/* ---------- Corps, import, sauvegarde ---------- */
const xml = (n, w, more = '') => '<HealthData>\n <Me HKCharacteristicTypeIdentifierDateOfBirth="1996-05-02" HKCharacteristicTypeIdentifierBiologicalSex="HKBiologicalSexMale"/>\n' + Array.from({ length: n }, (_, i) => { const d = new Date(Date.UTC(2026, 11, 23 - i)).toISOString().slice(0, 10), r = (t, u, v) => ` <Record type="HKQuantityTypeIdentifier${t}" sourceName="Zepp" unit="${u}" startDate="${d} 07:00:00 +0100" value="${v}"/>\n`; return r('BodyMass', 'kg', (w + i * .05).toFixed(2)) + r('BodyFatPercentage', '%', (.19 + i * .0004).toFixed(4)) + r('StepCount', 'count', 9000); }).join('') + more + '</HealthData>';
const file = (name, s) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(s) });
ui('import avant le profil : formulaire prérempli, aucune fausse pesée', async () => {
  const c = await device(), p = await open(c); await p.click('[data-go=reglages]'); A.equal(await p.locator('#how-1,#how-2').count(), 0); A.ok(await p.getByText('Exporter toutes les données Santé').isVisible()); A.equal(await p.getAttribute('main a', 'href'), 'https://user.huami.com/privacy2/index.html#/'); // étapes en clair avant le premier import, repliées après
  await p.setInputFiles('#file', file('export.xml', xml(40, 81))); await p.waitForFunction(() => /Importé/.test(prog.textContent)); A.equal(await p.locator('details#how-1,details#how-2').count(), 2); A.match(await txt(p, '#prog'), /40 pesées, 40 mesures de masse grasse, 40 jours de pas\. Crée maintenant ton profil/);
  await go(p, 'jour'); A.deepEqual([await p.inputValue('#p-sex'), await p.inputValue('#p-age'), (await p.inputValue('#p-w')).slice(0, 3)], ['m', '30', '81,']); await p.fill('#p-height', '180'); await p.click('#fprofile .go');
  A.equal((await p.evaluate(() => JSON.parse(localStorage['coach:d:body-2026-12'])))[DAY], undefined); A.match(await txt(p, 'main'), /9 000[\s\S]*pas par jour/); await go(p, 'corps'); A.match(await txt(p, 'h1'), /kg de gras/); A.ok(await p.locator('#chart circle').count() > 30); A.deepEqual(p.errors, []); await c.close();
});
ui('import : archive Zepp Life protégée, puis plusieurs personnes', async () => {
  const c = await device(), p = await open(c); await profile(p, { w: '81,5', bf: '' }); await go(p, 'reglages');
  const AES = require('node:fs').readFileSync(path.join(__dirname, 'import.test.js'), 'utf8').match(/const AES = '([^']+)'/)[1];
  await p.setInputFiles('#file', { name: 'z.zip', mimeType: 'application/zip', buffer: Buffer.from(AES, 'base64') }); await p.waitForSelector('#zip-pw'); await p.fill('#zip-pw', 'faux'); await p.click('#fpass .go'); await p.waitForFunction(() => /incorrect/.test(prog.textContent)); await p.fill('#zip-pw', 'Ab3dEf9h'); await p.click('#fpass .go'); await p.waitForFunction(() => /Importé/.test(prog.textContent)); A.match(await txt(p, '#prog'), /2 pesées, 1 mesure de masse grasse, 1 mesure de muscle/); A.equal(await p.locator('#fpass').count(), 0);
  const row = (d, w) => `2026-11-${String(d).padStart(2, '0')} 11:00:00+0000,${w},180,25,18,55,3.2,1800,,8`; await c.close();
  const c2 = await device(), q = await open(c2, { hash: '#reglages' }); await q.setInputFiles('#file', file('BODY.csv', 'time,weight,height,bmi,fatRate,bodyWaterRate,boneMass,metabolism,muscleRate,visceralFat\n' + Array.from({ length: 12 }, (_, i) => row(i + 1, 82)).concat([row(20, 58), row(21, 58), row(22, 58)]).join('\n')));
  await q.waitForSelector('[data-who]'); A.match(await txt(q, 'main'), /Laquelle es-tu \?/); A.match(await txt(q, '[data-who="0"]'), /Environ 82 kg, 12 pesées/); await q.click('[data-who="0"]'); A.match(await txt(q, '#prog'), /12 pesées.*3 pesées d’une autre personne, laissées de côté/); A.equal((await stored(q, 'body-2026-11')).length, 12); A.deepEqual(p.errors.concat(q.errors), []); await c2.close();
});
ui('corps : pesée ajoutée, supprimée, jamais ramenée par un nouvel import', async () => {
  const c = await device(), p = await open(c, { hash: '#reglages' }); await p.setInputFiles('#file', file('e.xml', xml(10, 81))); await p.waitForFunction(() => /Importé/.test(prog.textContent)); await go(p, 'corps');
  await p.fill('#b-w', '900'); await p.click('#fbody .go'); A.match(await toast(p), /semble fausse/); await p.fill('#b-w', '80,4'); await p.click('#fbody .go'); A.equal(await p.inputValue('#b-w'), ''); A.equal((await p.evaluate(() => JSON.parse(localStorage['coach:d:body-2026-12'])))[DAY].w, 80.4);
  await p.locator('#weigh summary').evaluate(e => e.click()); await p.click('[data-delw="2026-12-23"]'); const w = () => p.evaluate(() => JSON.parse(localStorage['coach:d:body-2026-12'])['2026-12-23']); A.equal((await w()).w, undefined); A.equal((await w()).steps, 9000);
  await go(p, 'reglages'); await p.setInputFiles('#file', file('e.xml', xml(10, 81))); await p.waitForFunction(() => /Importé/.test(prog.textContent)); A.equal((await w()).w, undefined); await go(p, 'corps'); await p.fill('#b-d', '2026-12-23'); await p.fill('#b-w', '81'); await p.click('#fbody .go'); A.equal((await w()).w, 81);
  await p.fill('#b-d', '2026-12-20'); await p.fill('#b-w', '70'); await p.click('#fbody .go'); A.match(await toast(p), /ignorée/); A.match(await p.locator('#weigh').innerHTML(), /70 kg[^<]*ignorée/); // affichée, mais hors de la courbe
  A.equal((await p.getAttribute('#chart polyline', 'points')).split(' ').length, await p.locator('#chart circle').count() - 1); A.deepEqual(p.errors, []); await c.close();
});
ui('sauvegarde : copiée, tout effacé, restaurée, et elle reste', async () => {
  const srv = server(account()), c = await device({ permissions: ['clipboard-read', 'clipboard-write'] }), p = await open(c, { srv, hash: '#reglages' }); await p.waitForSelector('#p-years'); await p.evaluate(() => navigator.clipboard.writeText = async t => { window.__copy = t; });
  await p.click('[data-a=backup]'); const save = await p.evaluate(() => __copy); A.match(save, /"coach":1/); await p.click('[data-a=wipe]'); A.match(await txt(p, '[data-a=wipe]'), /Confirmer/); A.ok(srv.docs['body-2026-12']); await p.click('[data-a=wipe]'); await p.waitForFunction(() => /programme part de tes données/.test(document.querySelector('h1').textContent)); await p.waitForTimeout(300);
  A.deepEqual(Object.keys(srv.docs), ['profile']); A.deepEqual(Object.keys(srv.docs.profile.items), ['wipe']); A.ok(!JSON.stringify(await p.evaluate(() => ({ ...localStorage }))).includes('"w":82'));
  await go(p, 'reglages'); await p.fill('#q-t', save); await p.click('#fquick .go'); A.match(await toast(p), /restaurée/); await p.waitForTimeout(400); await srv.push(); await go(p, 'jour'); A.equal(await txt(p, 'h1'), 'Haut A'); A.equal(srv.docs['body-2026-12'].items['2026-12-23'].w, 82); A.deepEqual(p.errors, []); await c.close();
});

/* ---------- Synchronisation ---------- */
ui('synchro : une séance en cours se retrouve sur un appareil vide', async () => {
  const srv = server(account()), a = await device(), b = await device(); let p = await open(a, { srv, hash: '#seance' }); await p.waitForSelector('#kg-dvh-0'); await p.fill('#kg-dvh-0', '80'); await p.click('#ok-dvh-0'); await p.fill('#reps-dvh-1', '7'); await p.waitForTimeout(1900); A.equal(srv.clash, 0); await a.close(); // Safari vide la mémoire locale
  srv.delay = 400; p = await open(b, { srv }); A.match(await txt(p, 'h1'), /Chargement de tes données/); await p.waitForFunction(() => document.querySelector('h1').textContent === 'Haut A'); A.match(await txt(p, '.hero'), /Reprendre/); await go(p, 'seance'); A.deepEqual([await p.inputValue('#kg-dvh-0'), await p.inputValue('#reps-dvh-1')], ['80', '7']); A.deepEqual(p.errors, []); await b.close();
});
ui('synchro : deux appareils, la dernière modification gagne, la saisie n’est pas coupée', async () => {
  const srv = server(account()), a = await device(), b = await device(), p = await open(a, { srv, hash: '#repas' }), q = await open(b, { srv, hash: '#repas' }); await p.waitForSelector('#f-n'); await q.waitForSelector('#f-n');
  await q.fill('#ai-t', 'x').catch(() => {}); await q.fill('#f-n', 'riz'); await p.click('[data-ate="0"]'); await p.waitForTimeout(300); A.equal(await q.inputValue('#f-n'), 'riz'); A.match(await txt(q, '.hero h1'), /^0 \//); await q.fill('#f-n', ''); await q.locator('#f-n').blur(); await q.waitForFunction(() => !/^0 \//.test(document.querySelector('.hero h1').textContent), null, { timeout: 5000 });
  await q.locator('[data-delf]').first().click(); await p.waitForTimeout(300); A.equal(await p.locator('[data-delf]').count(), await q.locator('[data-delf]').count()); const n = srv.writes.length; await p.waitForTimeout(1500); A.equal(srv.writes.length, n); A.equal(srv.clash, 0); A.deepEqual(p.errors.concat(q.errors), []); await a.close(); await b.close(); // pas de ping-pong
});
ui('synchro : rien ne s’écrit avant la réponse du serveur, la copie en cache s’affiche', async () => {
  const srv = server({ ...account({ t: 50, years: 6 }) }), c = await device(); srv.cache = Object.entries(account()).map(([id, data]) => ({ id, data })); srv.off = true; const p = await open(c, { srv }); await p.waitForFunction(() => document.querySelector('h1').textContent === 'Haut A'); await go(p, 'corps'); await p.fill('#b-w', '81'); await p.click('#fbody .go'); await p.waitForTimeout(300); A.deepEqual(srv.writes, []);
  srv.off = false; await p.waitForTimeout(500); A.equal(srv.docs.profile.items.me.years, 6); A.equal(srv.docs['body-2026-12'].items[DAY].w, 81); A.equal(srv.docs['body-2026-12'].items['2026-12-23'].w, 82); A.ok(!srv.writes.includes('profile')); A.deepEqual(p.errors, []); await c.close();
});
ui('synchro : connexion lente, puis profil retrouvé', async () => {
  const srv = server(account()), c = await device(); srv.off = true; const p = await open(c, { srv }); A.match(await txt(p, 'h1'), /Chargement/); await p.clock.fastForward(10500); await p.waitForFunction(() => /Connexion lente/.test(document.body.textContent)); srv.off = false; await p.waitForFunction(() => document.querySelector('h1').textContent === 'Haut A'); A.ok(!/Connexion lente/.test(await txt(p, 'main'))); A.deepEqual(p.errors, []); await c.close();
});
ui('synchro : pannes', async () => {
  const srv = server(account()), c = await device(), p = await open(c, { srv, hash: '#corps' }), add = async w => { await p.fill('#b-w', w); await p.click('#fbody .go'); await p.waitForTimeout(200); }, status = async () => { await go(p, 'reglages'); const s = await txt(p, '#status'); await go(p, 'corps'); return s; }; await p.waitForSelector('#weigh'); let tries = 0;
  srv.fail = () => { tries++; return 'unavailable'; }; await add('81'); A.match(await status(), /en attente/); A.equal(tries, 1); srv.fail = () => null; await p.clock.fastForward(5500); await p.waitForTimeout(200); A.equal(srv.docs['body-2026-12'].items[DAY].w, 81); A.match(await status(), /Synchronisé/); // réessai après un délai
  srv.fail = () => { tries++; return 'quota_exceeded'; }; tries = 0; await add('82'); await p.clock.fastForward(60000); await p.waitForTimeout(200); A.equal(tries, 1); A.match(await status(), /plein/); // pas de réessai en boucle
  srv.fail = () => { tries++; return 'revoked'; }; tries = 0; await add('83'); await add('84'); A.equal(tries, 1); A.match(await status(), /arrêtée/); A.equal((await stored(p, 'body-2026-12')).find(d => d.w === 84).w, 84); A.deepEqual(p.errors, []); await c.close();
});
ui('synchro : téléphone verrouillé, écriture sans réponse', async () => {
  const srv = server(account()), c = await device(), p = await open(c, { srv, hash: '#seance' }); await p.waitForSelector('#kg-dvh-0'); await p.fill('#kg-dvh-0', '80'); A.equal(srv.docs.ui, undefined); await p.evaluate(() => dispatchEvent(new Event('pagehide'))); await p.waitForTimeout(150); A.equal(srv.docs.ui.items['s-4-0'].v['dvh-0'].kg, '80'); // sans attendre la pause de frappe
  let stuck = true; srv.hang = () => stuck; await p.fill('#kg-dvh-0', '85'); await p.waitForTimeout(1700); stuck = false; await p.clock.fastForward(31000); await p.clock.fastForward(6000); await p.waitForTimeout(200); A.equal(srv.docs.ui.items['s-4-0'].v['dvh-0'].kg, '85'); A.deepEqual(p.errors, []); await c.close();
});
ui('nouvelle version de la page : l’écran et la saisie en cours reviennent', async () => {
  const srv = server(account()), c = await device(), hot = data => c.addInitScript(d => { addEventListener('DOMContentLoaded', () => {}); window.__hot = { data: d, snapshot: f => window.__keep = f, ready: f => f(d) }; }, data);
  let p = await open(c, { srv, hash: '#repas' }); await p.waitForSelector('#f-n'); await p.fill('#f-n', 'Kafteji'); await p.press('#f-n', 'Enter'); await p.fill('#f-kcal', '160'); const d = await p.evaluate(() => window.__keep()); await p.close(); await hot(d);
  p = await open(c, { srv, hash: '#repas' }); await p.waitForSelector('#f-kcal'); await p.waitForTimeout(200); A.match(await txt(p, '#ffood h3'), /Kafteji/); A.equal(await p.inputValue('#f-kcal'), '160'); A.deepEqual(p.errors, []); await c.close();
});
ui('synchro : effacé sur un autre appareil, sans compte, ancienne version', async () => {
  const srv = server(account()), a = await device(), p = await open(a, { srv }); await p.waitForFunction(() => document.querySelector('h1').textContent === 'Haut A'); for (const k in srv.docs) delete srv.docs[k]; srv.docs.profile = { items: { wipe: { t: Date.parse(DAY + 'T10:00:00+01:00') } } }; await srv.push(); await p.waitForFunction(() => /programme part de tes données/.test(document.querySelector('h1').textContent)); await p.waitForTimeout(200); A.deepEqual(Object.keys(srv.docs), ['profile']); await a.close();
  const none = server(); none.none = true; const b = await device(), q = await open(b, { srv: none }); await q.waitForSelector('#fprofile'); await profile(q); await go(q, 'reglages'); A.match(await txt(q, '#status'), /peut les effacer/); await b.close();
  const old = await device(), r = await open(old); await r.evaluate(d => { localStorage['coach:d:profile'] = JSON.stringify({ me: d }); localStorage['coach:d:body-2026-12'] = JSON.stringify({ '2026-12-23': { t: 5, w: 82, bf: 21 } }); localStorage['coach:draft'] = JSON.stringify({ key: '4-1', v: { 'squ-0': { kg: '100', reps: '5', ok: true } } }); }, me({ swaps: { squ: 1 } })); await r.close(); // enregistrements de la version précédente
  const s = await open(old, { hash: '#seance' }); A.equal(await txt(s, 'h1'), 'Bas A'); A.match(await txt(s, '#ex-squ'), /Hack squat/); A.equal(await s.inputValue('#kg-squ-0'), '100'); A.deepEqual(p.errors.concat(q.errors, s.errors), []); await old.close();
});

/* ---------- Claude ---------- */
ui('Claude : estimation échappée et corrigeable, bilan, pannes', async () => {
  const srv = server(account()); srv.sample = { text: 'Bilan <b>ok</b>', json: [{ n: '<img src=x onerror=alert(1)>Couscous', g: 300, kcal: 500, p: 30, c: 60, f: 14 }, { n: 'Yaourt', g: '125', kcal: '75', p: 5, c: 6, f: 3.8 }] };
  const c = await device(), p = await open(c, { srv }); await p.waitForSelector('[data-a=coach]'); await p.click('[data-a=coach]'); await p.waitForFunction(() => coach.textContent === 'Bilan <b>ok</b>'); const q = await p.evaluate(() => __calls[0]); A.match(q, /"annees_de_musculation":3/); A.ok(!/"fat":\[/.test(q));
  await go(p, 'repas'); await p.fill('#ai-t', 'couscous'); await p.setInputFiles('#ai-f', { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }); await p.click('#fai button'); await p.waitForSelector('[data-a=aiadd]'); A.equal(await p.evaluate(() => __calls[1].images), 1); A.equal(await p.locator('main img').count(), 0);
  await p.fill('#aig-0', '150'); await p.locator('#aig-0').blur(); await p.click('[data-aidel="1"]'); await p.click('[data-a=aiadd]'); A.equal(await p.inputValue('#ai-t'), ''); const [f] = await stored(p, 'food-2026-12'); A.deepEqual([f.g, f.kcal, f.p], [150, 250, 15]); A.deepEqual(p.errors, []); await c.close();
  for (const [error, seen, kept] of [['rate_limited', /réessaie plus tard/, true], ['not_granted', /pas autorisé/, false], ['sampling_disabled', /marche sans lui/, false], ['images_unavailable', /photos ne passent pas/, true], ['invalid_json', /précise les aliments/, true], ['upstream_error', /indisponible pour le moment/, true]]) { const s2 = server(account()); s2.sample = { error }; const c = await device(), p = await open(c, { srv: s2, hash: '#repas' }); await p.waitForSelector('#ai-t'); await p.fill('#ai-t', 'riz'); await p.click('#fai button'); await p.waitForFunction(() => document.getElementById('toast').className === 'on'); A.match(await toast(p), seen); await p.waitForTimeout(100); A.equal(await p.locator('#ai-t').count(), kept ? 1 : 0, error); if (kept) { A.equal(await p.inputValue('#ai-t'), 'riz'); A.ok(await p.isEnabled('#fai button')); A.equal(await p.locator('#ai-f').count(), error === 'images_unavailable' ? 0 : 1); } A.deepEqual(p.errors, []); await c.close(); }
  // réponse arrivée pendant la saisie d'une série, sur un autre écran
  const s3 = server(account()); s3.sample = { wait: 900, json: [{ n: 'Riz', g: 200, kcal: 260, p: 5, c: 56, f: 1 }] }; const c3 = await device(), p3 = await open(c3, { srv: s3, hash: '#repas' }); await p3.waitForSelector('#ai-t'); await p3.fill('#ai-t', 'riz'); await p3.click('#fai button'); await go(p3, 'seance');
  await p3.locator('[id^=kg-]').first().focus(); await p3.keyboard.type('8'); await p3.evaluate(() => document.activeElement.mine = 1); await p3.waitForTimeout(1300); A.equal(await p3.evaluate(() => document.activeElement.mine), 1); await p3.keyboard.type('0'); A.equal(await p3.locator('[id^=kg-]').first().inputValue(), '80');
  await go(p3, 'repas'); await p3.waitForSelector('[data-a=aiadd]'); A.deepEqual(p3.errors, []); await c3.close();
});

/* ---------- Affichage ---------- */
ui('affichage : rien ne dépasse, cibles tactiles, champs nommés, contrastes', async () => {
  for (const [width, scheme] of [[320, 'light'], [360, 'dark'], [390, 'light'], [1100, 'dark']]) {
    const srv = server(rich({ exclude: 'x"><b>y' })); srv.sample = { text: '', json: [] }; const c = await device({ viewport: { width, height: 740 }, colorScheme: scheme }), p = await open(c, { srv }); await p.waitForFunction(() => /^(Haut|Bas) [AB]$/.test(document.querySelector('h1').textContent));
    for (const t of ['jour', 'seance', 'repas', 'corps', 'reglages']) {
      await go(p, t); if (t === 'seance') { await p.locator('[data-done]').first().click(); await p.locator('[data-swap]').nth(1).click(); } await p.evaluate(() => document.querySelectorAll('details').forEach(d => d.open = true)); await p.waitForTimeout(350);
      const bad = await p.evaluate(() => {
        const out = [], W = document.documentElement.clientWidth; if (document.documentElement.scrollWidth > W) out.push('page large ' + document.documentElement.scrollWidth);
        const lum = c => { const [r, g, b] = c.map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; }, rgb = s => (s.match(/[\d.]+/g) || []).map(Number);
        const bg = e => { for (; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length === 3 || c[3] === 1) return c.slice(0, 3); } return [255, 255, 255]; };
        for (const e of document.querySelectorAll('main *, nav *')) {
          const r = e.getBoundingClientRect(); if (!r.width) continue; const id = e.tagName + '#' + e.id + '.' + e.className + ' ' + (e.textContent || '').trim().slice(0, 25);
          if ((r.right > W + 1 || r.left < -1) && !e.closest('svg')) out.push('dépasse ' + id); if (/^(BUTTON|SUMMARY)$/.test(e.tagName) && (r.height < 43.5 || r.width < 40)) out.push(`petite cible ${Math.round(r.width)}×${Math.round(r.height)} ` + id);
          if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName)) { if (!e.labels?.length && !e.getAttribute('aria-label')) out.push('sans nom ' + id); if (parseFloat(getComputedStyle(e).fontSize) < 16) out.push('petit champ ' + id); }
          if ([...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && !e.closest('svg') && !/^(OPTION|SELECT)$/.test(e.tagName)) { const a = lum(rgb(getComputedStyle(e).color)), b = lum(bg(e)), k = (Math.max(a, b) + .05) / (Math.min(a, b) + .05); if (k < 4.5 && !e.disabled) out.push(`contraste ${k.toFixed(1)} ` + id); }
        }
        const words = [], walk = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT); // deux textes l'un sur l'autre
        while (walk.nextNode()) { const n = walk.currentNode, e = n.parentElement; if (!n.textContent.trim() || e.closest('svg,select,textarea,#rest')) continue; const g = document.createRange(); g.selectNodeContents(n); for (const r of g.getClientRects()) if (r.width > 2) words.push({ r, s: n.textContent.trim().slice(0, 30) }); }
        words.forEach((a, i) => { for (let j = i + 1; j < words.length; j++) { const b = words[j]; if (a.s !== b.s && Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 2 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 5) out.push(`chevauchement « ${a.s} » et « ${b.s} »`); } });
        const odd = document.querySelector('main').innerText.match(/.{0,20}(NaN|undefined|null|Infinity|\[object|[^.]\.\.(?!\.)| ,|,,).{0,20}/); if (odd) out.push('texte cassé : ' + odd[0]);
        return [...new Set(out)];
      });
      A.deepEqual(bad, [], `${width} ${scheme} ${t}`);
    }
    A.equal(await p.locator('main b >> text=y').count(), 0); A.deepEqual(p.errors, []); await c.close();
  }
});
ui('page restée ouverte la nuit : la date suit', async () => {
  const c = await device(), p = await open(c, { time: DAY + 'T23:59:50' }); await profile(p); await go(p, 'corps'); A.equal(await p.inputValue('#b-d'), DAY); await p.clock.runFor(15000); await p.waitForFunction(() => document.getElementById('b-d').value === '2026-12-25'); await p.fill('#b-w', '80'); await p.click('#fbody .go'); A.equal((await p.evaluate(() => JSON.parse(localStorage['coach:d:body-2026-12'])))['2026-12-25'].w, 80); await c.close();
});

test.describe('interface', { concurrency: 4, skip: !chromium && 'Playwright absent' }, () => { for (const [name, fn] of list) test(name, { timeout: 60000 }, fn); });
