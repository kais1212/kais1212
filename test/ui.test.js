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
      ask.limits = async () => sample.noimg ? {} : { images: { maxPerRequest: 4 } }; ask.json = async (q, o) => { // sample.replies : une réponse par appel, la dernière se répète
        const im = o?.images || [], l = sample.replies, r = l?.length > 1 ? l.shift() : l?.[0] || sample; __calls.push({ q, images: im.length, type: im[0] instanceof Blob ? im[0].type : '', size: im[0]?.size });
        await new Promise((ok, no) => { const t = setTimeout(ok, r.wait || 0); o?.signal?.addEventListener('abort', () => { clearTimeout(t); no({ code: 'cancelled' }); }); }); if (r.error) throw { code: r.error, message: 'x' }; return structuredClone(r.json);
      };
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
async function profile(p, o = {}) { // sans export Santé : le petit formulaire de secours
  await p.selectOption('#p-sex', 'm'); await p.fill('#p-age', '30'); await p.fill('#p-height', '180'); await p.fill('#p-w', o.w || '82,5'); await p.fill('#p-bf', o.bf ?? '21'); await p.click('#fprofile .go');
}
const me = (o = {}) => ({ t: 5, sex: 'm', age: 30, height: 180, years: 3, freq: 4, goal: 'auto', equip: 'salle', start: '2026-12-01', ...o });
const account = (o = {}) => ({ profile: { items: { me: me(o) } }, 'body-2026-12': { items: { '2026-12-23': { t: 5, w: 82, bf: 21 } } } });
const C = require('../app/core.js');
function rich(o = {}) { // 90 jours de mesures, 30 séances et 20 jours de repas inventés
  const docs = { profile: { items: { me: me({ start: '2026-09-28', ...o }) } } }, put = (k, d, id, v) => { (docs[`${k}-${d.slice(0, 7)}`] ??= { items: {} }).items[id] = { t: 5, ...v }; }, ago = i => C.addDays(DAY, -i), p = docs.profile.items.me, L = [];
  for (let i = 0; i < 90; i++) put('body', ago(i), ago(i), { ...(i % 3 ? {} : { w: C.r1(81 + i * .045 + Math.sin(i) * .5), bf: C.r1(19 + i * .03 + Math.cos(i) * .4), mm: C.r1(62.4 - i * .004) }), steps: 8000 + i * 977 % 4000, sleep: C.r1(6.8 + i % 5 * .3), rhr: 57 + i % 4 });
  for (let i = 70; i > 1; i -= i % 7 < 4 ? 2 : 3) { const d = ago(i), P = C.program(p, 'seche', d, L), n = P.week * p.freq + P.done, x = P.sessions[P.done]; const l = { d, at: Date.parse(d + 'T18:00:00Z'), name: x.name, idx: P.done, freq: p.freq, ...(P.deload ? { deload: true } : {}), ex: x.ex.map(e => ({ n: e.name, rir: e.rir, sets: Array.from({ length: e.sets }, () => ({ kg: e.kind === 'c' ? 0 : e.kind === 'd' ? 22 : 82.5, reps: Math.min(e.hi, e.lo + 1 + n % 3) })) })) }; L.unshift(l); put('lift', d, 'l' + i, l); }
  for (let i = 0; i < 20; i++) C.menu(C.targets(p, { w: 81, bf: 19, fat: [19] }, {}, ago(i)), {}, i).slice(0, i ? 4 : 2).forEach(m => m.items.forEach((q, j) => put('food', ago(i), `f${i}-${m.i}-${j}`, { ...q, d: ago(i), m: m.i, at: Date.parse(ago(i) + 'T06:00:00Z') + m.i * 144e5 + j })));
  return docs;
}
async function photo(p, taken = '', w = 1600, h = 1200) { // JPEG dessiné dans la page, avec une date de prise de vue au besoin
  const b = Buffer.from(await p.evaluate(([w, h]) => { const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = w; c.height = h; g.fillStyle = '#c84'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.arc(w / 2, h / 2, h / 3, 0, 7); g.fill(); return c.toDataURL('image/jpeg').split(',')[1]; }, [w, h]), 'base64');
  const e = Buffer.from(`Exif\0\0MM\0*\0\0\0\b\0\0\0\0\0\0${taken}\0`, 'latin1'), app1 = Buffer.concat([Buffer.from([255, 225, 0, e.length + 2]), e]);
  return { name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: taken ? Buffer.concat([b.subarray(0, 2), app1, b.subarray(2)]) : b };
}
async function capture(p, taken = '') { // PNG haut comme un écran d'iPhone, avec du texte, daté au même endroit qu'une capture iOS
  const b = Buffer.from(await p.evaluate(() => { const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 1320; c.height = 2868; g.fillRect(0, 0, 1320, 2868); g.fillStyle = '#fff'; g.font = '44px sans-serif'; ['Votre commande', '1x  Bol du jour', 'Riz, poulet, avocat, sauce yaourt'].forEach((t, i) => g.fillText(t, 80, 300 + i * 90)); return c.toDataURL('image/png').split(',')[1]; }), 'base64');
  const body = Buffer.from(`eXIfMM\0*\0\0\0\b\0\0\0\0\0\0${taken}\0`, 'latin1'), len = Buffer.alloc(4), crc = Buffer.alloc(4); len.writeUInt32BE(body.length - 4); crc.writeUInt32BE(require('node:zlib').crc32(body));
  return { name: 'IMG_0002.PNG', mimeType: 'image/png', buffer: Buffer.concat([b.subarray(0, 33), len, body, crc, b.subarray(33)]) };
}
const plate = (note = '', ...l) => ({ json: { items: l.map(([n, g, kcal = 0, p = 0, c = 0, f = 0]) => ({ n, cm2: g, d: 1, g, kcal, p, c, f })), note } }), foods = async (p, k = 'food-2026-12') => (await stored(p, k)).map(f => [f.n, f.g, f.d, f.m]);
const finish = async (p, w = 60) => { for (const k of await p.locator('[data-done]').evaluateAll(a => a.map(b => b.dataset.done))) { const f = p.locator(`#kg-${k}`); if (!(await f.count())) continue; if (!(await f.getAttribute('placeholder')).match(/\d|lest/) && !(await f.inputValue())) await f.fill(String(w)); await p.click(`#ok-${k}`); } };
const quick = (p, w = 60) => p.evaluate(w => { for (const k of [...document.querySelectorAll('[data-done]')].map(b => b.dataset.done)) { const f = document.getElementById('kg-' + k); if (!f) continue; if (!/\d|lest/.test(f.placeholder) && !f.value) { f.value = w; f.dispatchEvent(new Event('input', { bubbles: true })); } document.getElementById('ok-' + k)?.click(); } }, String(w)); // les mêmes gestes, sans attendre la souris

/* ---------- Premier usage, séance ---------- */
ui('premier usage : profil, objectif, programme', async () => {
  const c = await device(), p = await open(c); A.match(await txt(p, 'h1'), /programme part de tes données/);
  A.equal(await p.locator('#fprofile label').count(), 5); await profile(p); A.equal(await txt(p, 'h1'), 'Haut A'); A.match(await txt(p, 'main'), /objectif sèche jusqu’à 15 % de masse grasse/); A.match(await toast(p), /Programme créé/);
  A.deepEqual((await stored(p, 'body-2026-12')).map(d => [d.w, d.bf]), [[82.5, 21]]); const { t, ...q } = (await stored(p, 'profile'))[0]; A.deepEqual(q, { years: 3, freq: 4, goal: 'auto', equip: 'salle', age: 30, height: 180, sex: 'm', start: DAY });
  await go(p, 'reglages'); await p.selectOption('#p-freq', '5'); await p.selectOption('#p-equip', 'halteres'); await p.fill('#p-plate', '28'); await p.click('#fprofile .go'); A.match(await toast(p), /Réglages enregistrés/); const r = (await stored(p, 'profile'))[0]; A.deepEqual([r.freq, r.equip, r.plate, r.sex, r.start], [5, 'halteres', 28, 'm', DAY]); A.equal(await p.inputValue('#p-plate'), '28');
  await go(p, 'seance'); A.equal(await p.locator('#pick option').count(), 5); A.deepEqual(p.errors, []); await c.close();
});
ui('app faite pour une seule personne : ni questionnaire de régime, ni options passe-partout', async () => {
  const generic = /v[ée]g[ée]t|vegan|gluten|laitage|lactose|porc|halal|casher|alcool|allerg|enceinte|grossesse|exclu/i;
  for (const srv of [server(), server(rich())]) { const c = await device(), p = await open(c, { srv }); await p.waitForFunction(() => !/Chargement/.test(document.querySelector('h1').textContent));
    for (const t of ['jour', 'seance', 'repas', 'corps', 'reglages']) { await go(p, t); await p.evaluate(() => document.querySelectorAll('details').forEach(d => d.open = true)); A.equal((await p.locator('main').innerHTML()).match(generic)?.[0], undefined, t); } A.deepEqual(p.errors, []); await c.close(); }
});
ui('programme créé tout seul avec Santé, après la réponse du serveur, sans jamais écraser un profil', async () => {
  const known = { ui: { items: { me: { t: 5, sex: 'm', age: 31, height: 178 } } }, 'body-2026-12': account()['body-2026-12'] };
  let srv = server(structuredClone(known)), c = await device(), p = await open(c, { srv }); await p.waitForFunction(() => document.querySelector('h1').textContent === 'Haut A'); A.match(await toast(p), /Programme créé avec tes données : 4 séances par semaine, en salle/); await p.waitForTimeout(200);
  const { t, ...m } = srv.docs.profile.items.me; A.deepEqual(m, { years: 3, freq: 4, goal: 'auto', equip: 'salle', sex: 'm', age: 31, height: 178, start: DAY }); A.ok(t < 10, 'un profil réglé ailleurs doit gagner'); A.equal(srv.clash, 0); A.deepEqual(p.errors, []); await c.close();
  srv = server({ ...structuredClone(known), profile: { items: { me: me({ freq: 3 }) } } }); srv.cache = Object.entries(known).map(([id, data]) => ({ id, data })); srv.off = true; c = await device(); p = await open(c, { srv }); await p.waitForTimeout(400); A.match(await txt(p, 'h1'), /Chargement/); A.deepEqual(await stored(p, 'profile'), []); // la copie en cache n'a pas le profil : on attend
  srv.off = false; await p.waitForSelector('.hero [data-go=seance]'); await p.waitForTimeout(200); A.equal(srv.docs.profile.items.me.freq, 3); A.ok(!srv.writes.includes('profile')); A.deepEqual(p.errors, []); await c.close();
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
ui('séance : une série dévalidée n’est plus comptée, ce qui est tapé reste', async () => {
  const c = await device(), p = await open(c); await profile(p); await go(p, 'seance'); await p.fill('#kg-dvh-0', '80'); for (const i of [0, 1, 2]) await p.click(`#ok-dvh-${i}`); await p.click('[data-redo=dvh]');
  await p.click('#ok-dvh-2'); A.equal(await p.inputValue('#kg-dvh-2'), ''); A.equal(await p.inputValue('#reps-dvh-2'), ''); A.equal(await p.getAttribute('#kg-dvh-2', 'placeholder'), '80 kg');
  await p.fill('#reps-dvh-1', '5'); await p.click('#ok-dvh-1'); A.equal(await p.inputValue('#reps-dvh-1'), '5'); await p.click('#ok-dvh-1'); A.equal(await p.inputValue('#kg-dvh-1'), '80');
  await p.click('[data-a=savelift]'); A.deepEqual((await stored(p, 'lift-2026-12'))[0].ex[0].sets, [{ kg: 80, reps: 6 }, { kg: 80, reps: 5 }]); A.deepEqual(p.errors, []); await c.close();
});
ui('tapis : un toucher suffit, à plat ou incliné, et il suit la séance', async () => {
  const c = await device(); let p = await open(c); await profile(p); A.match(await txt(p, '.hero'), /Environ 75 min avec le tapis/); await go(p, 'seance'); const run = async () => (await stored(p, 'lift-2026-12')).sort((a, b) => a.at - b.at).map(l => l.run);
  A.match(await txt(p, '#ex-tap'), /Plutôt incliné : tes jambes n’ont pas travaillé/); await p.fill('#kg-dvh-0', '80'); await p.click('#ok-dvh-0'); A.equal(await p.locator('#rest').count(), 1);
  await p.click('[data-run="1"]'); A.match(await txt(p, '#ex-tap'), /Modifier[\s\S]*10 min de tapis incliné/); A.equal(await p.locator('#rest').count(), 0); // plus de repos à attendre
  await p.click('[data-redo=tap]'); A.equal(await p.getAttribute('[data-run="1"]', 'aria-pressed'), 'true'); await p.click('[data-run="1"]'); A.equal(await p.getAttribute('[data-run="1"]', 'aria-pressed'), 'false'); A.equal(await p.inputValue('#reps-tap'), '');
  await p.fill('#reps-tap', '15'); await p.click('[data-run="0"]'); A.match(await txt(p, '#ex-tap'), /15 min de tapis à plat/); await p.close();
  p = await open(c, { hash: '#seance' }); A.match(await txt(p, '#ex-tap'), /15 min de tapis à plat/); await p.click('[data-a=savelift]'); A.match(await txt(p, '.hero'), /1 exercice, 1 série, 15 min de tapis à plat/); A.deepEqual(await run(), [{ min: 15, inc: 0 }]);
  await p.clock.runFor(1000); await go(p, 'seance'); A.match(await p.locator('.band', { hasText: 'Historique' }).innerHTML(), /15 min de tapis à plat/); A.match(await txt(p, '#ex-tap'), /Plutôt à plat : tes jambes viennent de travailler/);
  await p.fill('#kg-squ-0', '100'); await p.click('#ok-squ-0'); await p.fill('#reps-tap', '800'); await p.click('[data-a=savelift]'); A.match(await toast(p), /Tapis : 800 min semble faux/); A.equal(await p.evaluate(() => document.activeElement.id), 'reps-tap');
  await p.fill('#reps-tap', ''); await p.click('[data-a=savelift]'); A.deepEqual((await run())[1], undefined); A.equal((await run()).length, 2); A.match(await txt(p, '.hero'), /1 exercice, 1 série\. Prochaine/); A.deepEqual(p.errors, []); await c.close(); // pas fait : rien de noté
});
ui('pas anciens : la cible ne bouge pas, et l’app demande un import au bout de quatre semaines', async () => {
  const docs = account(); for (let i = 0; i < 30; i++) { const d = C.addDays('2026-12-24', -i); (docs['body-' + d.slice(0, 7)] ??= { items: {} }).items[d] = { t: 5, w: 82, bf: 21, steps: 9000, cardio: 10 }; }
  const seen = []; for (const day of ['2026-12-24', '2027-01-12', '2027-02-10']) { const c = await device(), srv = server(structuredClone(docs)), p = await open(c, { time: day + 'T09:00:00', srv }); await p.waitForSelector('.macro'); const t = await txt(p, 'main'); seen.push([/Cible ([\d ]+) kcal/.exec(t)[1], /9 000[\s\S]*pas par jour/.test(t), /derniers pas connus datent du jeu\. 24 déc\. Réimporte/.test(t)]); A.deepEqual(p.errors, []); await c.close(); }
  A.deepEqual(seen.map(s => s.slice(1)), [[true, false], [true, false], [true, true]]); A.equal(new Set(seen.map(s => s[0])).size, 1, JSON.stringify(seen));
});
ui('cinq semaines : séances, charges proposées, décharge, records', async () => {
  const c = await device(); let p = await open(c, { time: '2026-11-02T09:00:00' }), seen = []; await profile(p); await p.close();
  for (let i = 0; i < 20; i++) {
    const d = new Date(Date.UTC(2026, 10, 2 + Math.floor(i / 4) * 7 + [0, 1, 3, 4][i % 4])).toISOString().slice(0, 10); p = await open(c, { time: d + 'T18:00:00', hash: '#seance' });
    if (i % 4 === 0) seen.push(await txt(p, '#ex-dvh .why'), await p.getAttribute('#kg-dvh-0', 'placeholder')); const phase = await txt(p, '.hero p'); if (i === 16) A.match(phase, /Semaine 5 sur 5, décharge/);
    await (i % 4 ? quick : finish)(p); await p.click('[data-a=savelift]'); A.match(await txt(p, 'h1'), /c’est fait/); A.deepEqual(p.errors, []); await p.close();
  }
  const feet = () => p.locator('.weeks i').evaluateAll(l => new Set(l.map(e => Math.round(e.getBoundingClientRect().bottom))).size); p = await open(c, { time: '2026-12-07T18:00:00', hash: '#seance' }); for (const width of [320, 390, 440, 820]) { await p.setViewportSize({ width, height: 800 }); A.equal(await feet(), 1, 'barres du cycle à ' + width); } await p.close();
  A.match(seen[0], /Première fois/); A.equal(seen[1], 'kg'); A.match(seen[2], /répétition de plus/); A.equal(seen[9], '50 kg'); A.match(seen[8], /Décharge/);
  p = await open(c, { time: '2026-12-07T18:00:00', hash: '#seance' }); A.match(await txt(p, '.hero p'), /Semaine 1 sur 5, départ/); A.equal(await p.locator('details[id^="l-"]').count(), 20); await go(p, 'corps'); A.match(await txt(p, 'main'), /Développé couché barre/); await c.close();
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
  await p.fill('#f-n', 'Ramequin maison'); await p.press('#f-n', 'Enter'); await p.fill('#f-kcal', '160'); await p.fill('#f-p', '6'); await p.fill('#f-g', '250'); await p.click('#ffood .go'); A.match(await txt(p, '.hero h1'), /^543 \//);
  await p.fill('#f-n', 'rame'); A.match(await txt(p, '[data-food="0"]'), /Ramequin maison[\s\S]*160 kcal/); await p.fill('#f-n', '');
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
ui('repas : un aliment retiré des menus n’y revient plus, puis se remet', async () => {
  const c = await device(); let p = await open(c); await profile(p); await go(p, 'repas'); const first = p.locator('[data-never]').first(), name = await first.getAttribute('data-never'), all = () => p.locator('[data-never]').evaluateAll(l => l.map(b => b.dataset.never)), before = await all();
  A.equal(await first.getAttribute('aria-label'), 'Ne plus proposer : ' + name); await first.click(); A.match(await toast(p), /plus dans tes menus/); A.ok(!(await all()).includes(name)); await p.click('#toast button'); A.deepEqual(await all(), before);
  await p.locator('[data-never]').first().click(); await p.locator('#shop summary').evaluate(e => e.click()); A.ok(!(await txt(p, '#shop')).includes(name.replace(/ cuit.*/, ''))); await p.close(); p = await open(c, { hash: '#repas', time: '2026-12-26T09:00:00' }); A.ok(!(await all()).includes(name));
  await p.click(`[data-back="${name}"]`); A.equal(await p.locator('[data-back]').count(), 0); A.deepEqual((await stored(p, 'profile'))[0].no, []); A.deepEqual(p.errors, []); await c.close();
});
ui('repas : la protéine en poudre n’entre dans les menus que si tu en notes', async () => {
  const c = await device(), p = await open(c); await profile(p); await go(p, 'repas'); const seen = async () => { let n = 0; for (let i = 0; i < 6; i++) { n += /poudre/.test(await p.locator('#shop').innerHTML()) ? 1 : 0; await p.locator('[data-shift]').last().click(); } return n; }; A.equal(await seen(), 0);
  await p.fill('#f-n', 'whey'); await p.click('[data-food="0"]'); await p.click('#ffood .go'); A.ok(await seen() > 0); A.deepEqual(p.errors, []); await c.close();
});

/* ---------- Corps, import, sauvegarde ---------- */
const xml = (n, w, more = '') => '<HealthData>\n <Me HKCharacteristicTypeIdentifierDateOfBirth="1996-05-02" HKCharacteristicTypeIdentifierBiologicalSex="HKBiologicalSexMale"/>\n' + Array.from({ length: n }, (_, i) => { const d = new Date(Date.UTC(2026, 11, 23 - i)).toISOString().slice(0, 10), r = (t, u, v) => ` <Record type="HKQuantityTypeIdentifier${t}" sourceName="Zepp" unit="${u}" startDate="${d} 07:00:00 +0100" value="${v}"/>\n`; return r('BodyMass', 'kg', (w + i * .05).toFixed(2)) + r('BodyFatPercentage', '%', (.19 + i * .0004).toFixed(4)) + r('StepCount', 'count', 9000); }).join('') + more + '</HealthData>';
const file = (name, s) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(s) });
ui('import sans la taille : formulaire prérempli, aucune fausse pesée', async () => {
  const c = await device(), p = await open(c); await p.click('[data-go=reglages]'); await p.getByText('Exporter toutes les données Santé').waitFor(); A.equal(await p.locator('#how-1,#how-2').count(), 0); A.equal(await p.getAttribute('main a', 'href'), 'https://user.huami.com/privacy2/index.html#/'); // étapes en clair avant le premier import, repliées après
  await p.setInputFiles('#file', file('export.xml', xml(40, 81))); await p.waitForFunction(() => /Importé/.test(prog.textContent)); A.equal(await p.locator('details#how-1,details#how-2').count(), 2); A.match(await txt(p, '#prog'), /40 pesées, 40 mesures de masse grasse, 40 jours de pas\. Il manque ta taille, ton âge ou ton poids/);
  await go(p, 'jour'); A.deepEqual([await p.inputValue('#p-sex'), await p.inputValue('#p-age'), (await p.inputValue('#p-w')).slice(0, 3)], ['m', '30', '81,']); await p.fill('#p-height', '180'); await p.click('#fprofile .go');
  A.equal((await p.evaluate(() => JSON.parse(localStorage['coach:d:body-2026-12'])))[DAY], undefined); A.match(await txt(p, 'main'), /9 000[\s\S]*pas par jour/); await go(p, 'corps'); A.match(await txt(p, 'h1'), /kg de gras/); A.ok(await p.locator('#chart circle').count() > 30); A.deepEqual(p.errors, []); await c.close();
});
ui('import Santé complet : le programme est prêt, sans rien remplir', async () => {
  const c = await device(), p = await open(c); await p.click('[data-go=reglages]'); await p.setInputFiles('#file', file('export.xml', xml(40, 81, ' <Record type="HKQuantityTypeIdentifierHeight" sourceName="Santé" unit="cm" startDate="2024-01-05 07:00:00 +0100" value="181"/>\n')));
  await p.waitForFunction(() => /Importé/.test(prog.textContent)); A.match(await txt(p, '#prog'), /Ton programme est prêt dans « Jour »\./); A.match(await toast(p), /Programme créé/); await go(p, 'jour'); A.equal(await txt(p, 'h1'), 'Haut A'); A.equal(await p.locator('#fprofile').count(), 0);
  const { t, ...q } = (await stored(p, 'profile'))[0]; A.deepEqual(q, { years: 3, freq: 4, goal: 'auto', equip: 'salle', sex: 'm', age: 30, height: 181, start: DAY }); A.deepEqual(p.errors, []); await c.close();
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
  await p.fill('#b-d', '2026-12-20'); await p.fill('#b-w', '70'); await p.click('#fbody .go'); A.match(await toast(p), /ignorée/); A.match(await p.locator('#weigh').innerHTML(), /70 kg[^<]*ignorée/); // dans la liste, mais pas sur la courbe
  A.equal((await p.getAttribute('#chart polyline', 'points')).split(' ').length, await p.locator('#chart circle').count()); A.ok(!(await p.locator('#chart').innerHTML()).includes('>70<')); A.deepEqual(p.errors, []); await c.close();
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
  await q.fill('#f-n', 'riz'); await p.click('[data-ate="0"]'); await p.waitForTimeout(300); A.equal(await q.inputValue('#f-n'), 'riz'); A.match(await txt(q, '.hero h1'), /^0 \//); await q.fill('#f-n', ''); await q.locator('#f-n').blur(); await q.waitForFunction(() => !/^0 \//.test(document.querySelector('.hero h1').textContent), null, { timeout: 5000 });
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
  let p = await open(c, { srv, hash: '#repas' }); await p.waitForSelector('#f-n'); await p.fill('#f-n', 'Ramequin'); await p.press('#f-n', 'Enter'); await p.fill('#f-kcal', '160'); const d = await p.evaluate(() => window.__keep()); await p.close(); await hot(d);
  p = await open(c, { srv, hash: '#repas' }); await p.waitForSelector('#f-kcal'); await p.waitForTimeout(200); A.match(await txt(p, '#ffood h3'), /Ramequin/); A.equal(await p.inputValue('#f-kcal'), '160'); A.deepEqual(p.errors, []); await c.close();
});
ui('synchro : effacé sur un autre appareil, sans compte, ancienne version', async () => {
  const srv = server(account()), a = await device(), p = await open(a, { srv }); await p.waitForFunction(() => document.querySelector('h1').textContent === 'Haut A'); for (const k in srv.docs) delete srv.docs[k]; srv.docs.profile = { items: { wipe: { t: Date.parse(DAY + 'T10:00:00+01:00') } } }; await srv.push(); await p.waitForFunction(() => /programme part de tes données/.test(document.querySelector('h1').textContent)); await p.waitForTimeout(200); A.deepEqual(Object.keys(srv.docs), ['profile']); await a.close();
  const none = server(); none.none = true; const b = await device(), q = await open(b, { srv: none }); await q.waitForSelector('#fprofile'); await profile(q); await go(q, 'reglages'); A.match(await txt(q, '#status'), /peut les effacer/); await b.close();
  const old = await device(), r = await open(old); await r.evaluate(d => { localStorage['coach:d:profile'] = JSON.stringify({ me: d }); localStorage['coach:d:body-2026-12'] = JSON.stringify({ '2026-12-23': { t: 5, w: 82, bf: 21 } }); localStorage['coach:draft'] = JSON.stringify({ key: '4-1', v: { 'squ-0': { kg: '100', reps: '5', ok: true } } }); }, me({ swaps: { squ: 1 } })); await r.close(); // enregistrements de la version précédente
  const s = await open(old, { hash: '#seance' }); A.equal(await txt(s, 'h1'), 'Bas A'); A.match(await txt(s, '#ex-squ'), /Hack squat/); A.equal(await s.inputValue('#kg-squ-0'), '100'); A.deepEqual(p.errors.concat(q.errors, s.errors), []); await old.close();
});

/* ---------- Claude : photo de l'assiette, repas écrit, bilan ---------- */
const NOON = DAY + 'T12:40:00', ready = p => p.waitForFunction(() => !document.querySelector('[data-stop]') && document.querySelector('.shot'));
ui('photo : un geste depuis « Jour », tout est noté au bon repas', async () => {
  const srv = server(account()); srv.sample = { replies: [plate('J’ai compté une cuillère d’huile', ['Riz cuit', 200], ['Blanc de poulet cuit', 150], ['Sauce <b>maison</b>', 10, 12, .4, 1.5, .5])] };
  const c = await device(), p = await open(c, { srv, time: NOON }); await p.waitForSelector('[data-a=cam]'); A.deepEqual(await p.evaluate(() => ['cam', 'pics'].map(id => [document.getElementById(id).accept, document.getElementById(id).getAttribute('capture')])), [['image/*', 'environment'], ['image/*', null]]);
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-a=cam]')]); await chooser.setFiles(await photo(p, '', 4032, 3024)); await p.waitForFunction(() => /^on$/.test(document.getElementById('toast').className)); A.match(await toast(p), /Noté au déjeuner : 512 kcal/);
  A.deepEqual(await foods(p), [['Riz cuit', 200, DAY, 1], ['Blanc de poulet cuit', 150, DAY, 1], ['Sauce <b>maison</b>', 10, DAY, 1]]); const [call] = await p.evaluate(() => __calls); A.deepEqual([call.images, call.type], [1, 'image/jpeg']); A.ok(call.size > 5000 && call.size < 6e5, call.size); A.match(call.q, /l'image d'un repas \(déjeuner\)/); A.ok(!/déjà noté/.test(call.q));
  A.match(await txt(p, '.shot'), /Déjeuner : 512 kcal[\s\S]*52 g de protéines, 58 g de glucides, 7 g de lipides[\s\S]*J’ai compté une cuillère d’huile\. C’est une estimation, corrige-la/); A.equal(await p.locator('.shot b b, .shot li b').count(), 0); const [w, h] = await p.locator('.shot img').evaluate(i => [i.naturalWidth, i.naturalHeight]); A.deepEqual([w, h], [1265, 949]);
  A.match(await txt(p, '.shot'), /Riz cuit 200 g, blanc de poulet cuit 150 g, sauce <b>maison<\/b> 10 g\./); const id = (await p.locator('.shot [data-fg]').first().getAttribute('data-fg')); await p.locator('.shot summary').click(); await p.fill('#cg-' + id, '300'); await p.locator('#cg-' + id).blur(); A.match(await txt(p, '.shot h3'), /Déjeuner : 642 kcal/); A.deepEqual((await foods(p))[0], ['Riz cuit', 300, DAY, 1]);
  await p.click('.shot [data-shut]'); A.equal(await p.locator('.shot').count(), 0); A.equal(await p.evaluate(() => localStorage['coach:shots']), undefined); A.equal((await foods(p)).length, 3); await go(p, 'repas'); A.match(await txt(p, '.hero h1'), /^642 \//); await p.waitForTimeout(200); A.equal(Object.values(srv.docs['food-2026-12'].items).length, 3); A.ok(!JSON.stringify(srv.docs).includes('data:image')); // la photo ne part pas dans la base
  A.deepEqual(p.errors, []); await c.close();
});
ui('photo : corriger avec des mots remplace la première estimation, « Annuler » la ramène', async () => {
  const srv = server(account()); srv.sample = { replies: [plate('', ['Riz cuit', 200], ['Blanc de poulet cuit', 150]), plate('Noté, du bœuf', ['Riz cuit', 100], ['Bœuf maigre cuit', 150])] }; const c = await device(), p = await open(c, { srv, time: NOON, hash: '#repas' }); await p.waitForSelector('[data-a=pics]');
  await p.setInputFiles('#pics', await photo(p)); await ready(p); await p.locator('.shot summary').click(); await p.click('.shot form button'); A.match(await toast(p), /Écris ce qui change/); await p.locator('.shot form input').fill('c’était du bœuf, moitié moins de riz'); await p.press('.shot form input', 'Enter'); await p.waitForFunction(() => /Bœuf/.test(document.querySelector('.shot').textContent));
  const calls = await p.evaluate(() => __calls); A.equal(calls.length, 2); A.equal(calls[1].images, 1); A.match(calls[1].q, /Riz cuit 200 g ; Blanc de poulet cuit 150 g/); A.match(calls[1].q, /c’était du bœuf, moitié moins de riz/); A.deepEqual(await foods(p), [['Riz cuit', 100, DAY, 1], ['Bœuf maigre cuit', 150, DAY, 1]]); A.equal(await p.locator('.shot details[open]').count(), 0);
  await p.click('#toast button'); A.deepEqual((await foods(p)).map(f => f[0]).sort(), ['Blanc de poulet cuit', 'Riz cuit']); A.match(await txt(p, '.shot'), /blanc de poulet cuit 150 g/i);
  await p.locator('.shot summary').click(); await p.selectOption('.shot select', '3'); A.match(await txt(p, '.shot h3'), /Dîner/); A.deepEqual((await foods(p)).map(f => f[3]), [3, 3]); await p.fill('.shot input[type=date]', '2026-11-30'); await p.locator('.shot input[type=date]').blur(); A.deepEqual(await foods(p), []); A.equal((await foods(p, 'food-2026-11')).length, 2); A.match(await txt(p, '.shot h3'), /Dîner, lun\. 30 nov\./);
  await p.click('.shot [data-none]'); A.deepEqual(await foods(p, 'food-2026-11'), []); A.equal(await p.locator('.shot').count(), 0); await p.click('#toast button'); A.equal((await foods(p, 'food-2026-11')).length, 2); A.deepEqual(p.errors, []); await c.close();
});
ui('photo : la date de prise de vue choisit le jour et le repas, un jour ouvert dans « Repas » aussi', async () => {
  const srv = server(account()); srv.sample = plate('', ['Pizza margherita', 300]); const c = await device(), p = await open(c, { srv }); await p.waitForSelector('[data-a=pics]'); await p.setInputFiles('#pics', await photo(p, '2026:12:23 20:05:00')); await ready(p); A.match(await toast(p), /Noté au dîner, mer\. 23 déc\. :/); A.deepEqual((await foods(p)).map(f => f.slice(2)), [['2026-12-23', 3]]); A.match(await txt(p, '.shot h3'), /Dîner, mer\. 23 déc\. :/);
  await p.setInputFiles('#pics', await photo(p, '2026:12:01 20:05:00')); await p.waitForFunction(() => /Petit-déjeuner :/.test(document.querySelector('.shot h3').textContent)); A.deepEqual((await foods(p)).map(f => f.slice(2))[1], [DAY, 0]); A.equal(await p.locator('.shot').count(), 1); // vieille photo : comptée pour maintenant, et la carte finie laisse la place
  await go(p, 'repas'); await p.fill('#fday', '2026-12-22'); await p.locator('#fday').blur(); await p.setInputFiles('#pics', await photo(p, '2026:12:24 08:05:00')); await p.waitForFunction(() => /mar\. 22/.test(document.querySelector('.shot h3').textContent)); A.equal((await foods(p)).filter(f => f[2] === '2026-12-22').length, 1);
  await go(p, 'jour'); await go(p, 'repas'); A.equal(await p.inputValue('#fday'), DAY); // revenu sur l'écran : c'est aujourd'hui, une photo prise plus tard n'ira pas au 22
  A.deepEqual(p.errors, []); await c.close();
});
ui('après minuit : repas et saisies restent avec la soirée, jusqu’à 4 h', async () => {
  const docs = account(); docs['body-2026-12'].items['2026-12-25'] = { t: 5, w: 90, steps: 120 }; docs['food-2026-12'] = { items: { a: { t: 5, d: DAY, m: 1, at: Date.parse(DAY + 'T11:30:00Z'), n: 'Riz cuit', g: 200, kcal: 260, p: 5.4, c: 56, f: .6 } } }; // le 25 est déjà là : import fait d'un autre appareil
  const srv = server(docs); srv.sample = plate('', ['Burger', 250]); const c = await device(), p = await open(c, { srv, time: '2026-12-25T00:40:00' }), rows = async () => (await foods(p)).map(f => [f[0], f[2], f[3]]).sort(); await p.waitForSelector('[data-a=pics]');
  await p.setInputFiles('#pics', await photo(p)); await ready(p); A.match(await toast(p), /^Noté au dîner : \d+ kcal/); A.match(await txt(p, '.shot h3'), /^Dîner : /); // sans date : maintenant, donc la soirée du 24
  await p.setInputFiles('#pics', await photo(p, '2026:12:25 00:20:00')); await p.waitForFunction(() => __calls.length === 2 && !document.querySelector('[data-stop]')); A.match(await p.evaluate(() => __calls[1].q), /déjà noté à ce repas : Burger 250 g/); A.deepEqual(await rows(), [['Burger', DAY, 3], ['Burger', DAY, 3], ['Riz cuit', DAY, 1]]);
  await go(p, 'repas'); A.equal(await p.inputValue('#fday'), DAY); A.match(await txt(p, 'main'), /Mangé aujourd’hui/); await go(p, 'corps'); A.equal(await p.inputValue('#b-d'), DAY); A.ok(!/90 kg/.test(await txt(p, 'main'))); for (const t of ['seance', 'reglages', 'jour']) await go(p, t); A.deepEqual(p.errors, []);
  await p.clock.fastForward(8 * 36e5); await go(p, 'repas'); A.equal(await p.inputValue('#fday'), '2026-12-25'); await p.setInputFiles('#pics', await photo(p, '2026:12:25 00:20:00')); await p.waitForFunction(() => /Dîner, jeu/.test(document.querySelector('.shot h3').textContent)); A.match(await toast(p), /Noté au dîner, jeu\. 24 déc\. :/); // envoyée au réveil
  A.deepEqual(p.errors, []); await c.close();
});
ui('capture d’une commande, puis photo du même repas : lue en grand, mise à jour, jamais comptée deux fois', async () => {
  const srv = server(account()), again = plate('Plus de riz que prévu', ['Riz cuit', 220], ['Blanc de poulet cuit', 110], ['Avocat', 50]); again.json.deja = true; const extra = plate('', ['Glace', 100]); extra.json.deja = false; srv.sample = { replies: [plate('Portions de restaurant supposées', ['Riz cuit', 150], ['Blanc de poulet cuit', 110]), again, extra, again] };
  const c = await device(), p = await open(c, { srv, time: DAY + 'T19:30:00' }), names = async () => (await foods(p)).map(f => f.slice(0, 2).join(' ') + (f[3] === 1 ? '' : ' ?')).sort(), first = ['Blanc de poulet cuit 110', 'Riz cuit 150'], full = ['Avocat 50', 'Blanc de poulet cuit 110', 'Riz cuit 220']; await p.waitForSelector('[data-a=pics]'); A.match(await txt(p, '.cam'), /Photo ou capture/);
  await p.setInputFiles('#pics', await capture(p, '2026:12:24 12:05:00')); await ready(p); A.match(await toast(p), /Noté au déjeuner :/); A.deepEqual(await names(), first); const [w, h] = await p.locator('.shot img').evaluate(i => [i.naturalWidth, i.naturalHeight]); A.deepEqual([w, h], [722, 1568]); // la date de la capture compte, et le texte reste lisible
  await p.setInputFiles('#cam', await photo(p, '2026:12:24 12:41:00')); await p.waitForFunction(() => /déjà noté/.test(document.querySelector('.shot').textContent)); A.match(await toast(p), /Repas déjà noté, mis à jour :/); A.deepEqual(await names(), full); A.match(await txt(p, '.shot'), /mis à jour, pas compté deux fois\. Plus de riz que prévu\./);
  const calls = await p.evaluate(() => __calls); A.deepEqual(calls.map(q => [q.images, q.type]), [[1, 'image/jpeg'], [1, 'image/jpeg']]); A.match(calls[0].q, /commande en ligne/); A.ok(!/déjà noté/.test(calls[0].q)); A.match(calls[1].q, /déjà noté à ce repas : (Riz cuit 150 g ; Blanc de poulet cuit 110 g|Blanc de poulet cuit 110 g ; Riz cuit 150 g)\./);
  await p.click('#toast button'); A.deepEqual(await names(), first); A.equal(await p.locator('.shot').count(), 0); // « Annuler » rend le repas d'avant
  await p.setInputFiles('#cam', await photo(p, '2026:12:24 12:55:00')); await ready(p); A.match(await toast(p), /Noté au déjeuner :/); A.deepEqual(await names(), ['Blanc de poulet cuit 110', 'Glace 100', 'Riz cuit 150']); A.ok(!/déjà noté/.test(await txt(p, '.shot'))); // un dessert s'ajoute
  await p.setInputFiles('#cam', await photo(p, '2026:12:23 20:10:00')); await p.waitForFunction(() => /Dîner/.test(document.querySelector('.shot h3').textContent)); A.match(await toast(p), /Noté au dîner, mer\. 23 déc\. :/); A.equal((await foods(p)).length, 6); A.ok(!/déjà noté/.test(await p.evaluate(() => __calls[3].q))); // rien d'autre à ce repas : « déjà » ne remplace rien
  A.deepEqual(p.errors, []); await c.close();
});
ui('capture et photo envoyées coup sur coup : la seconde attend la première, le repas reste unique', async () => {
  const srv = server(account()), again = plate('', ['Riz cuit', 220], ['Avocat', 50]); again.json.deja = true; srv.sample = { replies: [{ wait: 600, ...plate('', ['Riz cuit', 150]) }, again, { wait: 1e6 }, plate('', ['Banane', 120])] };
  const c = await device(), p = await open(c, { srv, time: NOON }), done = n => p.waitForFunction(n => __calls.length === n && !document.querySelector('[data-stop]'), n); await p.waitForSelector('[data-a=pics]'); const two = [await capture(p, '2026:12:24 12:05:00'), await photo(p, '2026:12:24 12:36:00')];
  for (const f of two) await p.setInputFiles('#pics', f); await p.waitForFunction(() => document.querySelectorAll('.shot').length === 2); A.equal(await p.evaluate(() => __calls.length), 1); await done(2); // une seule demande part à la fois
  A.match(await p.evaluate(() => __calls[1].q), /déjà noté à ce repas : Riz cuit 150 g\./); A.deepEqual((await foods(p)).map(f => f.slice(0, 2)), [['Riz cuit', 220], ['Avocat', 50]]); A.equal(await p.locator('.shot').count(), 1); A.match(await txt(p, '.shot'), /pas compté deux fois/);
  for (const f of two) await p.setInputFiles('#pics', f); await p.waitForFunction(() => document.querySelectorAll('[data-stop]').length === 2); await p.locator('[data-stop]').last().click(); await p.waitForFunction(() => /Banane 120/.test(document.querySelector('.shot').textContent)); // la première arrêtée laisse passer la seconde
  A.equal(await p.locator('.shot').count(), 2); A.match(await txt(p, '.shot >> nth=1'), /Analyse arrêtée/); A.deepEqual((await foods(p)).map(f => f[0]), ['Riz cuit', 'Avocat', 'Banane']); A.deepEqual(p.errors, []); await c.close();
});
ui('photo : panne, arrêt, rechargement, la photo n’est jamais perdue', async () => {
  const srv = server(account()); srv.sample = { replies: [{ error: 'upstream_error' }, plate('Je vois un chat, pas de repas'), { wait: 1e6 }] }; const c = await device(); let p = await open(c, { srv, time: NOON }); await p.waitForSelector('[data-a=cam]');
  await p.setInputFiles('#cam', await photo(p)); await ready(p); A.match(await txt(p, '.shot'), /Rien de noté[\s\S]*ne répond pas pour le moment[\s\S]*Réessayer/); A.equal(await p.locator('.shot img').count(), 1); A.deepEqual(await foods(p), []);
  await p.fill('.shot form input', 'un tajine'); await p.click('.shot form .go'); await p.waitForFunction(() => /un chat/.test(document.querySelector('.shot').textContent)); A.match(await p.evaluate(() => __calls[1].q), /Elle précise : "un tajine"/); A.deepEqual(await foods(p), []); A.equal(await p.inputValue('.shot form input'), 'un tajine');
  await p.click('.shot form .go'); await p.waitForSelector('[data-stop]'); await p.click('[data-stop]'); A.match(await txt(p, '.shot'), /Analyse arrêtée/); await p.click('.shot form .go'); await p.waitForSelector('[data-stop]'); await p.close(); // téléphone verrouillé, page rechargée
  srv.sample = plate('', ['Riz cuit', 200]); p = await open(c, { srv, time: DAY + 'T14:10:00' }); await p.waitForSelector('.shot img'); A.match(await txt(p, '.shot'), /Analyse interrompue/); await p.waitForTimeout(200); A.equal(await p.evaluate(() => __calls.length), 0); await p.click('.shot form .go'); await p.waitForFunction(() => /Déjeuner : 260 kcal/.test(document.querySelector('.shot h3').textContent)); A.equal(await p.evaluate(() => __calls[0].images), 1); A.deepEqual(await foods(p), [['Riz cuit', 200, DAY, 1]]); await p.close();
  p = await open(c, { srv, time: DAY + 'T14:20:00' }); await p.waitForSelector('.shot'); await p.close(); p = await open(c, { srv, time: DAY + 'T15:20:00' }); await p.waitForSelector('[data-a=cam]'); A.equal(await p.locator('.shot').count(), 0); A.equal(await p.evaluate(() => localStorage['coach:shots']), undefined); A.deepEqual(p.errors, []); await c.close(); // carte finie : une demi-heure, puis l'image est effacée
});
ui('photo : fichier illisible, deux photos à la fois, tout effacer pendant l’analyse', async () => {
  const srv = server(account()); srv.sample = { replies: [{ wait: 1200, ...plate('', ['Riz cuit', 200]) }, { wait: 100, ...plate('', ['Banane', 120]) }, { wait: 700, ...plate('', ['Pizza margherita', 300]) }] }; const c = await device(), p = await open(c, { srv, time: NOON }); await p.waitForSelector('[data-a=cam]');
  await p.setInputFiles('#pics', file('IMG.heic', 'pas une image')); await ready(p); A.match(await txt(p, '.shot'), /Image illisible/); A.equal(await p.evaluate(() => __calls.length), 0); await p.click('.shot form .go'); A.match(await toast(p), /Écris ce que tu as mangé/); await p.click('.shot [data-shut]');
  const pair = [await photo(p), await photo(p)]; for (const f of pair) await p.setInputFiles('#cam', f); await p.waitForFunction(() => document.querySelectorAll('.shot').length === 2); await p.waitForFunction(() => !document.querySelector('[data-stop]') && document.querySelectorAll('.shot').length === 2); A.deepEqual((await foods(p)).map(f => f[0]).sort(), ['Banane', 'Riz cuit']); A.equal(new Set(await p.locator('.shot').evaluateAll(l => l.map(e => e.id))).size, 2);
  await p.setInputFiles('#cam', await photo(p)); await p.waitForSelector('[data-stop]'); await go(p, 'reglages'); await p.click('[data-a=wipe]'); await p.click('[data-a=wipe]'); await p.waitForTimeout(1100); A.deepEqual(await foods(p), []); A.ok(!JSON.stringify(srv.docs).includes('Pizza')); A.equal(await p.evaluate(() => localStorage['coach:shots']), undefined); A.deepEqual(p.errors, []); await c.close();
});
ui('photo : réponse arrivée pendant une saisie, rien n’est coupé', async () => {
  const srv = server(account()); srv.sample = { wait: 900, ...plate('', ['Riz cuit', 200]) }; const c = await device(), p = await open(c, { srv, hash: '#repas', time: NOON }); await p.waitForSelector('#f-n'); await p.setInputFiles('#cam', await photo(p)); await p.waitForSelector('[data-stop]');
  await p.fill('#f-n', 'sky'); await p.evaluate(() => document.activeElement.mine = 1); await p.waitForFunction(() => /Déjeuner : 260 kcal/.test(document.querySelector('.shot h3').textContent)); A.equal(await p.evaluate(() => document.activeElement.mine), 1); await p.keyboard.type('r'); A.match(await txt(p, '#sug'), /Skyr nature/); A.equal(await p.locator('.shot').count(), 1); // seule la carte a changé
  await p.fill('#f-n', ''); await p.setInputFiles('#cam', await photo(p)); await p.waitForSelector('[data-stop]'); await go(p, 'seance'); await p.locator('[id^=kg-]').first().focus(); await p.keyboard.type('8'); await p.evaluate(() => document.activeElement.mine = 1); await p.waitForTimeout(1300); A.equal(await p.evaluate(() => document.activeElement.mine), 1); await p.keyboard.type('0'); A.equal(await p.locator('[id^=kg-]').first().inputValue(), '80');
  A.match(await toast(p), /Noté au déjeuner/); await go(p, 'repas'); A.equal((await foods(p)).length, 2); A.deepEqual(p.errors, []); await c.close();
});
ui('Claude : repas écrit, bilan, pannes, appareil sans photo', async () => {
  const srv = server(account()); srv.sample = { text: 'Bilan <b>ok</b>', replies: [plate('', ['<img src=x onerror=alert(1)>Couscous', 300, 500, 30, 60, 14], ['Yaourt nature', 125])] };
  const c = await device(), p = await open(c, { srv, time: NOON }); await p.waitForSelector('[data-a=coach]'); await p.click('[data-a=coach]'); await p.waitForFunction(() => coach.textContent === 'Bilan <b>ok</b>'); const q = await p.evaluate(() => __calls[0]); A.match(q, /"annees_de_musculation":3/); A.ok(!/"fat":\[/.test(q));
  await go(p, 'repas'); await p.click('#fai button'); A.match(await toast(p), /Écris ce que tu as mangé/); await p.fill('#ai-t', 'couscous et un yaourt'); await p.click('#fai button'); await ready(p); const call = await p.evaluate(() => __calls[1]); A.equal(call.images, 0); A.match(call.q, /"couscous et un yaourt"/); A.equal(await p.locator('main img').count(), 0); A.equal(await p.inputValue('#ai-t'), ''); A.match(await txt(p, '.shot'), /Déjeuner : 575 kcal/); A.equal((await foods(p)).length, 2); A.deepEqual(p.errors, []); await c.close();
  for (const [error, seen, bar] of [['rate_limited', /réessaie plus tard/, 1], ['not_granted', /pas autorisé/, 0], ['sampling_disabled', /marche sans lui/, 0], ['images_unavailable', /images ne passent pas/, 0], ['image_rejected', /Image illisible/, 1], ['invalid_json', /aide-le avec des mots/, 1], ['refused', /n’a pas répondu à cette demande : réessaie/, 1], ['empty_completion', /n’a pas répondu à cette demande : réessaie/, 1], ['upstream_error', /ne répond pas pour le moment/, 1]]) {
    const s2 = server(account()); s2.sample = { error }; const c = await device(), p = await open(c, { srv: s2 }); await p.waitForSelector('[data-a=cam]'); await p.setInputFiles('#cam', await photo(p, '', 400, 300)); await ready(p); A.match(await txt(p, '.shot'), seen); A.equal(await p.locator('.shot img').count(), 1); A.equal(await p.locator('[data-a=cam]').count(), bar, error); A.deepEqual(await foods(p), []); A.deepEqual(p.errors, []); await c.close(); }
  const s3 = server(account()); s3.sample = { noimg: true, ...plate('', ['Riz cuit', 200]) }; const c3 = await device(), p3 = await open(c3, { srv: s3, hash: '#repas' }); await p3.waitForSelector('#ai-t'); await p3.waitForFunction(() => !document.querySelector('[data-a=cam]')); await p3.fill('#ai-t', 'riz'); await p3.click('#fai button'); await ready(p3); A.equal((await foods(p3)).length, 1); A.deepEqual(p3.errors, []); await c3.close();
  const none = await device(), p4 = await open(none); await profile(p4); A.equal(await p4.locator('[data-a=cam]').count(), 0); await go(p4, 'repas'); A.equal(await p4.locator('#ai-t,[data-a=cam]').count(), 0); await none.close(); // hors de Claude : ni photo, ni estimation
});
ui('repas écrit après coup : « à midi », « hier soir » le rangent au moment dit, et le bilan connaît les protéines', async () => {
  const srv = server(account()); srv.sample = { text: 'ok', replies: [plate('', ['Riz cuit', 200]), plate('', ['Pizza margherita', 300]), { error: 'invalid_json' }, plate('', ['Banane', 120]), plate('', ['Riz cuit', 100])] };
  const c = await device(), p = await open(c, { srv, time: DAY + 'T20:30:00', hash: '#repas' }), write = async t => { await p.fill('#ai-t', t); await p.click('#fai button'); await ready(p); }, rows = async () => (await foods(p)).map(f => [f[0], f[2], f[3]]); await p.waitForSelector('#ai-t');
  await write('À midi, du riz'); A.match(await toast(p), /Noté au déjeuner :/); await write('hier soir une pizza'); A.match(await toast(p), /Noté au dîner, mer\. 23 déc\. :/); A.deepEqual(await rows(), [['Riz cuit', DAY, 1], ['Pizza margherita', '2026-12-23', 3]]);
  await write('euh'); await p.locator('.shot form input').first().fill('une banane ce matin'); await p.locator('.shot form button', { hasText: 'Réessayer' }).click(); await ready(p); A.deepEqual((await rows())[2], ['Banane', DAY, 0]);
  await p.locator('.shot summary').first().click(); await p.locator('.shot form input').first().fill('j’ai gardé la moitié pour ce soir'); await p.locator('.shot form button', { hasText: 'Recalculer' }).click(); await ready(p); A.deepEqual((await rows()).pop(), ['Riz cuit', DAY, 0]); // déjà noté : une correction ne change pas le repas
  await go(p, 'jour'); await p.click('#toast span'); A.ok(!(await p.isVisible('#toast'))); await p.click('[data-a=coach]'); await p.waitForFunction(() => coach.textContent === 'ok'); const q = JSON.parse((await p.evaluate(() => __calls.filter(c => typeof c === 'string').pop())).split('Données : ')[1]); A.deepEqual(q.repas_par_jour['2026-12-23'], { kcal: C.portion(C.known('Pizza margherita'), 300).kcal, p: Math.round(C.portion(C.known('Pizza margherita'), 300).p), n: 1 }); A.deepEqual(p.errors, []); await c.close();
  const s2 = server(account()); s2.sample = plate('', ['Pizza margherita', 300]); const c2 = await device(), p2 = await open(c2, { srv: s2, time: '2026-12-25T01:10:00', hash: '#repas' }); await p2.waitForSelector('#ai-t'); // 1 h du matin : « hier soir » est la soirée qui vient de finir
  await p2.fill('#ai-t', 'hier soir une pizza'); await p2.click('#fai button'); await ready(p2); A.match(await toast(p2), /Noté au dîner :/); A.deepEqual((await foods(p2)).map(f => [f[2], f[3]]), [[DAY, 3]]); await c2.close();
});

/* ---------- Affichage ---------- */
for (const [width, scheme] of [[320, 'light'], [360, 'dark'], [390, 'light'], [1100, 'dark']]) ui(`affichage ${width} px ${scheme} : rien ne dépasse, cibles tactiles, champs nommés, contrastes`, async () => {
  const srv = server(rich({ no: ['x"><b>y', 'Fromage blanc 0 %'] })); srv.sample = { text: '', wait: 1e6, json: [] }; const c = await device({ viewport: { width, height: 740 }, colorScheme: scheme }); let p = await open(c, { srv }); await p.waitForFunction(() => /^(Haut|Bas) [AB]$/.test(document.querySelector('h1').textContent)); const src = 'data:image/jpeg;base64,' + (await photo(p, '', 800, 600)).buffer.toString('base64');
  await p.evaluate(([src, T]) => localStorage['coach:shots'] = JSON.stringify([{ id: 'a', t: Date.now(), done: Date.now(), d: T, m: 0, src, photo: true, fix: '', note: 'J’ai compté une cuillère à soupe d’huile d’olive, qui ne se voit pas vraiment sur la photo', ids: Object.keys(JSON.parse(localStorage['coach:d:food-2026-12'])).filter(k => k.startsWith('f0-')) }, { id: 'b', t: Date.now(), d: T, m: 1, src, photo: true, fix: '', err: 'Claude n’a pas su estimer ce repas : réessaie, ou aide-le avec des mots.' }]), [src, DAY]); await p.close();
  p = await open(c, { srv, hash: '#repas' }); await p.waitForSelector('#shot-b'); await p.fill('#ai-t', 'Une assiette de couscous'); await p.click('#fai button'); await p.waitForSelector('[data-stop]'); A.equal(await p.locator('.shot').count(), 2); // la carte notée laisse la place à la nouvelle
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
});
ui('page restée ouverte la nuit : la date suit, et un jour passé choisi la veille est oublié', async () => {
  let c = await device(), p = await open(c, { time: '2026-12-25T03:59:50' }); await profile(p); await go(p, 'corps'); A.equal(await p.inputValue('#b-d'), DAY); await p.clock.runFor(15000); await p.waitForFunction(() => document.getElementById('b-d').value === '2026-12-25'); await p.fill('#b-w', '80'); await p.click('#fbody .go'); A.equal((await p.evaluate(() => JSON.parse(localStorage['coach:d:body-2026-12'])))['2026-12-25'].w, 80); await c.close();
  c = await device(); p = await open(c, { time: '2026-12-25T03:59:50' }); await profile(p); await go(p, 'repas'); await p.fill('#fday', '2026-12-22'); await p.locator('#fday').blur(); A.match(await txt(p, 'main'), /Mangé mar\. 22/); await p.clock.runFor(15000); await p.waitForFunction(() => document.getElementById('fday').value === '2026-12-25'); A.deepEqual(p.errors, []); await c.close();
});
ui('fatigue : le conseil suit ton choix de garder la séance complète', async () => {
  const srv = server(account()); srv.docs['body-2026-12'].items[DAY] = { t: 5, sleep: 4.6 }; const c = await device(), p = await open(c, { srv }); await p.waitForSelector('.hero [data-go=seance]'); A.match(await txt(p, 'main'), /une nuit de 4,6 h\. Ta séance est allégée d’une série/);
  await go(p, 'seance'); const n = await p.locator('[data-done]').count(); A.ok(await p.isChecked('#low')); await p.uncheck('#low'); A.ok(await p.locator('[data-done]').count() > n); await go(p, 'jour'); A.match(await txt(p, 'main'), /une nuit de 4,6 h\. Tu gardes ta séance complète/); A.ok(!/allégée/.test(await txt(p, 'main'))); A.deepEqual(p.errors, []); await c.close();
  const docs = rich(), L = Object.values(docs).flatMap(d => Object.values(d.items)).filter(q => q.ex).map(q => q.d).sort(); docs.profile.items.me.start = L[L.length - 17]; docs['body-2026-12'].items[DAY].sleep = 4.6; // 17 séances de 4 : semaine 5
  const c2 = await device(), p2 = await open(c2, { srv: server(docs) }); await p2.waitForSelector('.hero [data-go=seance]'); A.match(await txt(p2, 'main'), /Semaine 5 sur 5 \(décharge\)[^]*une nuit de 4,6 h\. Tu es en semaine de décharge : ta séance est déjà légère/); await c2.close();
});
ui('poids qui stagne : le conseil attend deux semaines de programme', async () => {
  for (const [start, seen] of [[DAY, false], ['2026-12-11', false], ['2026-12-10', true]]) {
    const docs = rich({ start }); for (const k in docs) if (k.startsWith('food-')) delete docs[k]; else if (k.startsWith('body-')) for (const q of Object.values(docs[k].items)) if (q.w) Object.assign(q, { w: 82, bf: 22 });
    const c = await device(), p = await open(c, { srv: server(docs) }); await p.waitForSelector('.hero [data-go=seance]'); A.equal(/Ton poids ne baisse presque pas/.test(await txt(p, 'main')), seen, start); A.deepEqual(p.errors, []); await c.close();
  }
});
ui('mémoire du navigateur pleine : les images s’effacent, jamais les données', async () => {
  const srv = server(account()); srv.sample = plate('', ['Riz cuit', 200]); const c = await device(), p = await open(c, { srv, hash: '#repas' }); await p.waitForSelector('[data-a=pics]'); await p.setInputFiles('#pics', await photo(p)); await p.waitForSelector('.shot h3:has-text("kcal")'); A.ok(await p.evaluate(() => localStorage['coach:shots'].length > 5000));
  await p.evaluate(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k !== 'coach:shots' && this.getItem('coach:shots')) throw new DOMException('plein', 'QuotaExceededError'); return set.call(this, k, v); }; });
  await go(p, 'corps'); await p.fill('#b-w', '81'); await p.click('#fbody .go'); A.match(await toast(p), /Mesure enregistrée/); A.equal((await p.evaluate(() => JSON.parse(localStorage['coach:d:body-2026-12'])))[DAY].w, 81); A.deepEqual(p.errors, []); await c.close();
});

list.sort((a, b) => /^cinq/.test(b[0]) - /^cinq/.test(a[0])); // le plus long d'abord
test.describe('interface', { concurrency: 6, skip: !chromium && 'Playwright absent' }, () => { for (const [name, fn] of list) test(name, { timeout: 60000 }, fn); });
