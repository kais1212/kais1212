const test = require('node:test'), A = require('node:assert');
const C = require('../app/core.js');
const T = '2026-12-24', P = { sex: 'm', age: 30, height: 180, freq: 4, goal: 'seche', equip: 'salle', start: '2026-12-01', years: 3 };
const back = n => C.addDays(T, -n), dayParity = s => C.dayNum(s) % 2, near = (a, b, e, m) => A.ok(Math.abs(a - b) <= e, m || `${a} loin de ${b}`);

test('nombres et dates', () => {
  A.equal(C.num('1 234,5'), 1234.5); A.equal(C.num('9\u202f120'), 9120); A.equal(C.num(''), null); A.equal(C.num('abc'), null);
  A.equal(C.addDays('2026-02-28', 1), '2026-03-01'); A.equal(C.gap('2026-03-28', '2026-03-30'), 2); // passage à l'heure d'été
});

/* ---------- Corps et calories ---------- */
test('tendances : rythme, gras et maigre, fatigue', () => {
  const d = {}; for (let i = 0; i < 42; i++) d[back(i)] = { w: 82 + i * .05, bf: 18 + i * .05, sleep: 7.2, rhr: 55 };
  const s = C.stats(d, T);
  near(s.rate, -.35, .01); A.equal(s.wd, T); A.ok(s.comp.fat < 0); A.deepEqual(s.tired, []);
  A.match(C.stats({ ...d, [T]: { ...d[T], sleep: 4.5 } }, T).tired[0], /nuit de 4,5 h/);
  A.match(C.stats({ ...d, [T]: { sleep: 7, rhr: 63 }, [back(1)]: { sleep: 7, rhr: 63 }, [back(2)]: { sleep: 7, rhr: 63 } }, T).tired[0], /8 battements/);
  const none = C.stats({}, T); A.equal(none.w, null); A.equal(none.comp, null); A.equal(C.targets(P, none, {}, T), null);
});
test('pesée aberrante : ignorée, sans masquer un vrai changement', () => {
  const d = {}; for (let i = 0; i < 60; i++) d[back(i)] = { w: 82 + i * .1, bf: 22, mm: 60 }; // 0,85 % par semaine
  const base = C.stats(d, T); A.equal(C.odd(d, back(365), T).size, 0); near(base.rate, -.7, .01);
  for (const i of [0, 3, 12, 27]) { const s = C.stats({ ...d, [back(i)]: { w: 76.5, bf: 12, mm: 70 } }, T); A.deepEqual([...C.odd({ ...d, [back(i)]: { w: 76.5 } }, back(365), T)], [back(i)]); near(s.rate, base.rate, .03); near(s.w, base.w, .11); near(s.bf, 22, .01); A.deepEqual([s.now, s.wd, s.fat, s.mm], i ? [82, T, 22, 60] : [82.1, back(1), 22, 60]); } // le poids affiché non plus ne vient pas d'elle
  const scale = {}; for (let i = 0; i < 40; i++) scale[back(i)] = { w: i < 12 ? 77 : 82 }; near(C.stats(scale, T).w, 77, .01); // nouvelle balance : acceptée une fois confirmée
  A.equal(C.odd({ [T]: { w: 78 }, [back(4)]: { w: 82 }, [back(8)]: { w: 82 } }, back(365), T).size, 0); // trop peu de voisines pour juger
  A.deepEqual([...C.odd({ [T]: { w: 182 }, [back(4)]: { w: 82 }, [back(8)]: { w: 82.4 } }, back(365), T)], [T]); // mais 100 kg en quatre jours, c'est une faute de frappe
});
test('pouls au repos : une hausse lente est signalée', () => {
  const d = {}; for (let i = 0; i < 91; i++) d[back(i)] = { rhr: i < 14 ? 66 : i < 45 ? 61 : 57 };
  A.deepEqual(C.stats(d, T).pulseUp, { by: 9, now: 66 }); A.deepEqual(C.stats(d, T).tired, []);
  for (const k in d) d[k] = { rhr: 60 + dayParity(k) }; A.equal(C.stats(d, T).pulseUp, null); A.equal(C.stats({ [T]: { rhr: 90 } }, T).pulseUp, null);
});
test('protéines : selon la masse maigre quand elle est connue', () => {
  const p = (w, bf, goal, o) => { const t = C.targets({ ...P, goal, ...o }, { w, bf, steps: 8000, rate: null }, {}, T); return t.p; };
  near(p(84, 25, 'seche', { height: 178 }), 164, 1); A.ok(p(70, 10, 'seche') <= 70 * 2.2); A.ok(p(120, 42, 'seche') >= 27 * 1.8 ** 2 * 1.6 - 1); near(p(80, null, 'seche'), 176, 1); near(p(75, 12, 'masse'), 139, 1);
});
test('poids visé proposé : du gras en moins, tout le muscle gardé, jamais trop bas', () => {
  const aim = (w, bf, o) => C.firstAim({ ...P, ...o }, { w, bf });
  A.deepEqual([aim(100, 32), aim(82, 21), aim(78, 14)], [85, 76, 78]); // jusqu'à 20 %, puis 15 %, puis garder son poids
  A.deepEqual([aim(95, null), aim(75, null)], [81, 75]); A.equal(aim(70, 32, { sex: 'f', height: 165 }), 66); // masse grasse inconnue : un IMC de 25 au plus
  for (const height of [160, 180, 198]) for (let w = 45; w < 150; w += 5) for (const bf of [null, 8, 16, 19, 24, 35]) { const kg = aim(w, bf, { height }), bmi = kg / (height / 100) ** 2; A.ok(bmi >= 20, `${height} cm, ${w} kg, ${bf} % : ${kg}`); A.ok(kg <= Math.max(w + .5, C.lowest({ height }))); if (bf > 17 && kg > C.lowest({ height })) near(kg * (bf > 22 ? .8 : .85), w * (1 - bf / 100), .5); }
});
test('objectifs du mois : un chiffre rond, fixé d’avance, qui repart du vrai poids s’il est manqué', () => {
  const run = (today, l, since = '2026-03-03', kg = 90) => C.months({ kg, d: since }, C.stats(Object.fromEntries(l.map(([d, w]) => [d, { w }])), today), since, today), kgs = (...a) => run(...a).map(q => q.kg), one = q => [q.end, q.kg, q.done, q.low], from = [['2026-03-01', 100], ['2026-03-03', 100]];
  A.deepEqual(run('2026-03-03', from).map(one), [['2026-03-31', 98, null, 100], ['2026-04-30', 96, null, null], ['2026-05-31', 94, null, null], ['2026-06-30', 92, null, null], ['2026-07-31', 90, null, null]]); // environ 2 kg par mois, jusqu'au poids visé
  A.deepEqual(one(run('2026-03-20', [['2026-03-20', 100]], '2026-03-20')[0]), ['2026-04-30', 97, null, 100]); A.equal(run('2028-02-03', [['2028-02-03', 100]], '2028-02-03')[0].end, '2028-02-29'); A.deepEqual(kgs('2026-03-03', [['2026-03-03', 91.2]]), [90]); A.deepEqual(kgs('2026-03-03', from, '2026-03-03', 95.5), [98, 96, 95.5]);
  const hit = [...from, ['2026-03-20', 98], ['2026-03-22', 98.6]]; A.deepEqual(run('2026-03-25', hit).slice(0, 2).map(one), [['2026-03-31', 98, '2026-03-20', 98], ['2026-04-30', 96, null, null]]); A.equal(run('2026-04-02', hit)[1].kg, 96); // remonté d'eau le surlendemain : c'est acquis
  const day1 = [['2026-03-01', 100], ['2026-03-02', 100.4], ['2026-03-03', 97]]; for (const l of [day1, [...day1, ['2026-03-04', 98]]]) A.deepEqual(one(run(l.at(-1)[0], l)[0]), ['2026-03-31', 97, '2026-03-03', 97]); // dès le jour du départ
  const near = [...from, ['2026-03-28', 98.4], ['2026-03-30', 98.8]]; A.equal(run('2026-03-31', near)[0].done, null); A.deepEqual(run('2026-04-02', near).slice(0, 2).map(q => [q.kg, q.done, q.low]), [[98, '2026-03-28', 98.4], [96, null, null]]); // à un demi-kilo près, une fois le mois fini
  const late = [...from, ['2026-03-28', 98.6], ['2026-03-30', 99.4]]; A.deepEqual(run('2026-04-10', [...late, ['2026-04-08', 98.1]]).slice(0, 3).map(q => [q.kg, q.done, q.low]), [[98, null, 98.6], [97, null, 98.1], [95, null, null]]); for (const w of [97.6, 98.9, 101]) A.equal(run('2026-04-29', [...late, ['2026-04-15', w]])[1].kg, 97, w); // manqué : le suivant part de 99, et ne bouge plus de tout avril
  A.deepEqual(kgs('2026-04-10', from).slice(0, 2), [98, 98]); A.equal(run('2026-04-02', [...from, ['2026-03-28', 95.2], ['2026-03-30', 95]])[1].kg, 93); // aucune pesée, ou bien plus vite que prévu
  A.equal(run('2030-06-01', [...from, ['2030-05-30', 99]]).find(q => q.end >= '2030-06-01').kg, 97); // des années plus tard, il y a toujours un mois en cours
});
test('phase : perdre jusqu’au poids visé, puis le garder, sans changer d’avis d’un jour à l’autre', () => {
  const run = (kg, ...l) => C.phase({ kg, d: back(l.length) }, { kg: l.map((v, i) => ({ d: back(l.length - i), v })), w: l[l.length - 1], wd: T }).goal;
  A.deepEqual([run(80, 90), run(80, 80.4), run(80, 75)], ['seche', 'maintien', 'masse']); A.deepEqual([run(80, 90, 85, 80.1), run(80, 90, 85, 80), run(80, 75, 78, 80.2)], ['seche', 'maintien', 'maintien']);
  A.deepEqual([run(80, 90, 80, 81.4), run(80, 90, 80, 81.6), run(80, 90, 80, 81.6, 80.4), run(80, 90, 79.9, 78.6)], ['maintien', 'seche', 'seche', 'maintien']); // arrivé : 1,5 kg de marge avant de repartir
  A.equal(C.phase({ kg: 80, d: back(5) }, { kg: [{ d: back(90), v: 78 }, { d: back(5), v: 90 }], w: 90, wd: back(5) }).goal, 'seche'); // ce qu'il pesait avant le départ ne compte pas
  const day = (...l) => C.phase({ kg: 80, d: back(9) }, { kg: l.map((v, i) => ({ d: back(9 - i), v })), w: l[l.length - 1], wd: back(10 - l.length) }); A.deepEqual(day(90, 85, 82), { goal: 'seche', since: back(9) }); A.deepEqual(day(90, 82, 80, 79.8, 80.6), { goal: 'maintien', since: back(7) }); A.deepEqual(day(90, 82, 80, 79.8, 81.7), { goal: 'seche', since: back(5) }); // since : le jour où la phase a changé
  const swing = []; for (let i = 0; i < 40; i++) swing.push(80 + Math.sin(i) * 1.4); const seen = swing.map((_, i) => run(80, 90, 80, ...swing.slice(0, i + 1))); A.deepEqual([...new Set(seen)], ['maintien']);
});
test('chemin vers le poids visé : arrivée au rythme prévu, puis au rythme réel', () => {
  const st = (w, rate, ...l) => ({ w, now: w, bf: 30, steps: 8000, rate, kg: l.length ? l : [{ d: T, v: w }] }), road = (s, d = T, kg = 94) => C.road({ kg, d }, s, C.targets(P, s, {}, T), T);
  const a = road(st(102, null)); A.deepEqual([a.from, a.lost, a.left], [102, 0, 8]); near(a.pace, .55, .15); let w = 102, n = 0; while (w > 94) { w -= a.pace / 7 * w / 102; n++; } near(a.days, n, 2); A.equal(a.eta, C.addDays(T, a.days)); // jour après jour, on arrive bien à cette date
  const l = [{ d: back(40), v: 104.4 }, { d: back(36), v: 104 }, { d: back(20), v: 103 }, { d: T, v: 102 }], b = road(st(102, -.4, ...l), back(35)); A.deepEqual([b.from, b.lost, b.pace], [104, 2, .4]); A.ok(b.days > a.days); // première semaine passée depuis quatre semaines : le rythme mesuré
  A.equal(road(st(102, -.4, ...l), back(33)).pace, a.pace); near(road(st(102, -2, ...l), back(35)).pace, a.pace * 1.3, .001); // trop tôt, ou trop vite pour durer
  const up = road(st(102, .3, ...l), back(35)); A.equal(up.eta, null); A.equal(up.days, a.days); // il remonte : aucune date promise
  const far = road(st(120, null), T, 80); A.equal(far.eta, null); A.ok(far.days > 400); // plus d'un an : pas de date
  const s = st(94.2, 0, ...l), end = C.road({ kg: 94, d: back(40) }, s, C.targets({ ...P, goal: 'maintien' }, s, {}, T), T); A.deepEqual([end.eta, end.days, end.lost], [null, null, 10.2]);
  const m = st(70, null), gain = C.road({ kg: 74, d: T }, m, C.targets({ ...P, goal: 'masse' }, { ...m, bf: 12 }, {}, T), T); A.ok(gain.pace < 0 && gain.left === -4 && gain.days > 60, JSON.stringify(gain));
});
test('poids : l’app montre la dernière pesée, les calculs prennent la moyenne de la semaine', () => {
  const s = C.stats({ [back(30)]: { w: 90 }, [back(6)]: { w: 88 }, [back(3)]: { w: 87 }, [T]: { w: 86.6 } }, T); A.deepEqual(s.kg, [{ d: back(30), v: 90 }, { d: back(6), v: 88 }, { d: back(3), v: 87.5 }, { d: T, v: 87.2 }]);
  A.deepEqual([s.now, s.w], [86.6, 87.2]); for (const l of [[71, 71.1], [73.3, 72.4], [74.6, 72.5]]) { const q = C.stats({ [back(1)]: { w: l[0], bf: 20 }, [T]: { w: l[1], bf: 19 } }, T), r = C.road({ kg: 70, d: T }, q, C.targets(P, q, {}, T), T); A.deepEqual([q.now, q.fat, q.bf], [l[1], 19, 19.5]); A.equal(r.left, C.r1(l[1] - 70)); } // le poids affiché et ce qu'il reste à perdre tombent juste
});
test('calories : macros cohérentes et garde-fous', () => {
  const st = { w: 82, bf: 23, steps: 8000, rate: null }, t = C.targets(P, st, {}, T);
  A.equal(t.goal, 'seche'); A.ok(t.kcal > 1900 && t.kcal < 2500, t.kcal); near(t.p * 4 + t.c * 4 + t.f * 9, t.kcal, 10);
  A.equal(C.targets({ ...P, age: 16 }, st, {}, T).goal, 'maintien');
  A.equal(C.targets({ ...P, goal: 'seche' }, { ...st, w: 58 }, {}, T).goal, 'maintien'); // IMC déjà bas
  for (const sex of ['m', 'f']) for (const w of [48, 60, 82, 120]) for (const goal of ['seche', 'maintien', 'masse']) {
    const t = C.targets({ ...P, sex, goal }, { w, bf: 25, steps: 5000, rate: null }, {}, T);
    A.ok(t.kcal >= t.bmr - 5 && t.kcal >= (sex === 'f' ? 1300 : 1600), `${sex} ${w} ${goal} ${t.kcal}`); A.ok(t.tdee - t.kcal <= w * .0075 * 1100 + 10);
    near(t.p * 4 + t.c * 4 + t.f * 9, t.kcal, 12, `${sex} ${w} ${goal} macros`);
  }
});
test('dépense mesurée : les jours notés à moitié ne comptent pas', () => {
  const d = {}, full = {}, half = {}; for (let i = 1; i <= 28; i++) { d[back(i)] = { w: 82 + i * .05, bf: 23 }; full[back(i)] = { kcal: 2400, n: 4 }; half[back(i)] = { kcal: 900, n: 1 }; }
  const st = { ...C.stats(d, T), steps: 8000 }, m = C.targets(P, st, full, T);
  A.ok(m.measured); A.equal(m.full, 28); near(m.tdee, 2680, 15); // entre l'estimation, 2 540, et ce que disent repas et pesées, 2 785
  const h = C.targets(P, st, half, T); A.equal(h.measured, false); A.equal(h.full, 0); A.equal(h.tdee, C.targets(P, st, {}, T).tdee);
});
// Quelqu'un qui mange sa cible du jour et dont la vraie dépense est connue : part fois l'estimation. Il perd vite 2 kg d'eau au début, et ses pesées bougent de 0,4 kg
function diet(part, o = {}) {
  const body = {}, meals = {}, out = [], from = '2027-01-06'; let w = 100, wet = 0;
  for (let i = -25; i <= 98; i++) {
    const d = C.addDays(from, i), off = o.away && i >= 50 && i < 64, hold = o.hold && i >= 50, p = { ...P, goal: hold ? 'maintien' : 'seche', since: hold ? C.addDays(from, 50) : from }; wet += i < 0 ? 0 : ((hold ? 0 : 2) - wet) / 4;
    body[d] = { steps: 8000, bf: 30, ...(i % 2 && !off ? { w: C.r1(w - wet + .4 * Math.sin(i * 2.3)) } : {}) }; if (i < 0) continue;
    const st = C.stats(body, d), t = C.targets(p, st, meals, d), real = part * C.targets(p, st, {}, d).tdee; out.push({ i, d, ...t, off: t.tdee - real });
    const eat = t.kcal * (off ? 1.4 : 1); if (!off) meals[d] = { kcal: eat, n: 4 }; w += (eat - real) / 7700;
  }
  return out;
}
test('dépense mesurée : l’eau perdue au début n’est pas prise pour de la graisse', () => {
  for (const part of [1, .88, 1.12]) {
    const l = diet(part), say = l.filter(q => q.i % 7 === 0).map(q => Math.round(q.off)).join(' '); A.ok(l.slice(0, 18).every(q => !q.measured) && l.slice(28).every(q => q.measured), say); // trois semaines environ
    for (const q of l) A.ok(Math.abs(q.off) < Math.abs(1 - part) * 2900 + 70, `${part}, jour ${q.i} : ${say}`); for (const q of l.slice(56)) A.ok(Math.abs(q.off) < 90, `${part}, jour ${q.i} : ${say}`); // jamais pire que l'estimation, puis juste
  }
});
test('dépense mesurée : la cible change le lundi, à peine les autres jours', () => {
  const l = diet(.88).slice(21), jump = l.slice(1).map((q, i) => ({ d: q.d, by: Math.abs(q.kcal - l[i].kcal) })), monday = d => new Date(d + 'T12:00:00Z').getUTCDay() === 1;
  A.ok(Math.max(...jump.filter(q => !monday(q.d)).map(q => q.by)) <= 20, JSON.stringify(jump)); A.ok(jump.filter(q => monday(q.d)).some(q => q.by > 30));
});
test('dépense mesurée : vacances sans rien noter et passage au maintien ne la faussent pas', () => {
  for (const o of [{ away: true }, { hold: true }]) for (const part of [1, .88]) { const l = diet(part, o).slice(50); for (const q of l) A.ok(q.measured && Math.abs(q.off) < 130, `${JSON.stringify(o)} ${part}, jour ${q.i} : ${l.filter(q => q.i % 7 === 0).map(q => Math.round(q.off)).join(' ')}`); }
});

/* ---------- Programme ---------- */
test('programme : volume, durée et matériel pour une semaine de 3, 4 et 5 séances', () => {
  for (const freq of [3, 4, 5]) for (const equip of ['salle', 'halteres', 'corps']) for (const goal of ['seche', 'maintien', 'masse']) {
    const lifts = Array.from({ length: freq }, (_, i) => ({ d: C.addDays(P.start, i) })), g = C.program({ ...P, freq, equip }, goal, '2026-12-08', lifts);
    A.deepEqual(g.sessions.map(s => s.name), ['Push', 'Pull', 'Legs', 'Haut', 'Bas']); A.equal(g.week, 1);
    for (const s of g.sessions) { A.equal(new Set(s.ex.map(e => e.name)).size, s.ex.length, s.name); A.ok(s.min >= 50 && s.min <= 90, `${freq} ${s.name} ${s.min} min`); s.ex.forEach(e => A.ok(C.KIND[e.name])); }
    for (const m of ['Pectoraux', 'Dos', 'Quadriceps', 'Ischios et fessiers', 'Épaules']) A.ok(g.volume[m] >= 9 && g.volume[m] <= 20, `${freq} ${equip} ${goal} ${m} ${g.volume[m]}`);
  }
});
test('un dessin juste pour chaque exercice, ou aucun : ni nom inconnu, ni fichier manquant, en trop ou trop lourd', () => {
  const fs = require('node:fs'), dir = require('node:path').join(__dirname, '../app/img/'), all = new Set(Object.values(C.SLOT).flatMap(s => s[5].map(a => a[0]))), files = fs.readdirSync(dir).filter(f => f.endsWith('.webp'));
  A.deepEqual([...all].filter(n => !C.PIC[n]).sort(), ['Curl avec sac à dos', 'Développé incliné machine', 'Extensions Y au sol', 'Leg curl glissé au sol', 'Leg curl haltère', 'Mollets à la presse', 'Pull-over machine', 'Rowing inversé pieds surélevés', 'Rowing inversé sous table', 'Sissy squat assisté', 'Tirage glissé au sol', 'Tirage serviette isométrique']); // aucun dessin ne montre exactement ceux-là
  A.deepEqual(Object.keys(C.PIC).filter(n => !all.has(n)), ['Tapis']); A.deepEqual(files.sort(), [...new Set(Object.values(C.PIC))].map(f => f + '.webp').sort());
  for (const f of files) { const b = fs.readFileSync(dir + f), w = b.readUInt16LE(26) & 16383, h = b.readUInt16LE(28) & 16383; A.equal(b.toString('latin1', 8, 16), 'WEBPVP8 ', f); A.ok(b.length < 45e3, `${f} : ${b.length}`); A.ok(w % 2 === 0 && w >= 350 && w <= 1100 && h >= 270 && h <= 400, `${f} : ${w} × ${h}`); } // deux moitiés égales : départ, puis fin
  for (const s of C.program({ ...P, freq: 5, swaps: { isc: 'Hip thrust machine' } }, 'seche', T).sessions) for (const e of s.ex) A.ok(C.PIC[e.name], `${s.name} : ${e.name}`);
  const gym = Object.values(C.SLOT).flatMap(s => s[5].filter(a => a[1].includes('s') && a[2] !== 'c').map(a => a[0])); A.deepEqual(gym.filter(n => !C.HOW[n]), []); A.deepEqual(Object.keys(C.HOW).filter(n => !all.has(n)), []); for (const n in C.HOW) A.ok(C.HOW[n].length <= 48, n); // le banc, la prise ou les pieds, en une ligne
});
test('programme : chaque jour porte bien son nom, sans gros exercice en double dans la semaine', () => {
  const of = { Push: /^(Pectoraux|Épaules|Triceps)$/, Pull: /^(Dos|Biceps|Épaules|Abdominaux)$/, Legs: /^(Quadriceps|Ischios et fessiers|Mollets)$/, Haut: /^(Pectoraux|Dos|Épaules|Biceps|Triceps)$/, Bas: /^(Quadriceps|Ischios et fessiers|Mollets|Abdominaux)$/ }, g = C.program(P, 'seche', T), big = g.sessions.flatMap(s => s.ex.filter(e => e.rest >= 120).map(e => e.name));
  for (const s of g.sessions) for (const e of s.ex) A.match(e.g, of[s.name], s.name + ' : ' + e.name); A.equal(new Set(big).size, big.length, big.join(', '));
  A.deepEqual(C.program(P, 'seche', '2026-12-08', [1, 2, 3, 4].map(i => ({ d: '2026-12-0' + i }))).sessions.map(s => s.ex[0].sets), [3, 3, 4, 3, 3]); // en sèche, le seul jour de jambes garde ses séries
  for (const equip of ['salle', 'halteres', 'corps']) for (const s of C.program({ ...P, equip, swaps: { isc: 'Hip thrust machine' } }, 'seche', T).sessions) { const l = s.ex.map(e => e.g); A.ok(l.every((m, i) => m === l[i - 1] || !l.slice(0, i).includes(m)), `${equip} ${s.name} : ${l}`); } // un muscle fini, on n'y revient pas
  A.deepEqual(g.sessions.map(s => s.ex.map(e => e.id).join(' ')), ['dvh dvi ecp epv epl tri tr2', 'tra tih plo epa bic bi2 abd', 'squ prs leg rdl isc mol', 'dvm ecp row tiv epl bic tri', 'hac leg fes isc mol abd']); A.deepEqual(g.sessions.map(s => s.ex.filter(e => e.warm).map(e => e.id).join(' ')), ['dvh dvi', 'tra tih', 'squ rdl', 'dvm row', 'hac fes']); // l'échauffement suit les gros exercices, où qu'ils soient
  for (const goal of ['seche', 'maintien']) for (const n of [0, 4, 8, 12]) for (const s of C.program(P, goal, '2026-12-20', Array.from({ length: n }, (_, i) => ({ d: C.addDays(P.start, i) }))).sessions) A.ok(s.min >= 65 && s.min <= 80, `${goal} ${n} ${s.name} ${s.min} min`); // tapis compris
});
test('prochaine séance : Push, Pull, Legs, Haut le quatrième jour, et la semaine suivante repart à Push', () => {
  const run = (...days) => { const L = []; return days.map(n => { const d = C.addDays('2026-12-06', n), name = C.next(L, d); L.unshift({ d, name }); return name; }).join(' '); }; // 1 : lundi, 8 : lundi suivant
  A.equal(run(1, 2, 4, 6, 8, 9, 11, 12), 'Push Pull Legs Haut Push Pull Legs Haut'); A.equal(run(1, 3, 5, 8, 10, 12), 'Push Pull Legs Push Pull Legs'); A.equal(run(1, 2, 3, 5, 6, 8), 'Push Pull Legs Haut Bas Push'); A.equal(run(1, 2, 3, 4, 5, 6, 7, 8), 'Push Pull Legs Haut Bas Push Pull Push');
  A.equal(run(1, 2, 8, 10, 11, 13, 15), 'Push Pull Legs Push Pull Haut Push'); A.equal(run(1, 9, 17, 25), 'Push Pull Legs Push'); // semaine coupée : on reprend où elle s'est arrêtée
  A.equal(run(1, 8, 10, 12, 15), 'Push Pull Legs Push Pull'); A.equal(run(1, 8, 9, 10, 12, 15), 'Push Pull Legs Push Haut Push'); // jamais deux fois la même de suite
  A.equal(run(1, 2, 16), 'Push Pull Push'); A.equal(run(1, 2, 15), 'Push Pull Legs'); // deux semaines d'arrêt : on recommence
  const after = (names, today, day = today) => C.next(names.split(' ').map((name, i) => ({ d: C.addDays('2026-12-06', i + 1), name })).reverse(), C.addDays('2026-12-06', today));
  A.equal(after('Push Pull Haut', 4), 'Legs'); A.equal(after('Push Pull Haut Legs', 5), 'Push'); A.equal(after('Legs', 2), 'Push'); A.equal(after('Pull Push Legs Haut', 5), 'Bas'); A.equal(after('Push Pull Bas', 4), 'Haut'); A.equal(after('Push Bas', 3), 'Push'); A.equal(after('Haut', 9), 'Push'); // séance choisie à la main : aucun groupe sauté, jamais deux jours de jambes de suite
  A.equal(after('Push Push Push Push Push Pull Legs', 7), 'Push'); A.equal(after('Push Push Push Push Pull Legs', 6), 'Haut'); // séance faite le dimanche : la prochaine est pour lundi. Le samedi, il reste un jour
  A.equal(C.next([], T), 'Push'); A.equal(C.next([{ d: T, name: 'Haut A' }], T), 'Push');
});
test('prochaine séance : l’app commencée en cours de semaine compte les séances d’avant comme faites', () => {
  const from = (name, day, ...days) => { const L = [{ d: C.addDays('2026-12-06', day), name }]; return days.map(n => { const d = C.addDays('2026-12-06', n), x = C.next(L, d); L.unshift({ d, name: x }); return x; }).join(' '); }; // 5 : vendredi
  A.equal(from('Legs', 5, 6, 8, 9, 11, 13, 15), 'Haut Push Pull Legs Haut Push'); A.equal(from('Legs', 5, 8, 10, 12, 13), 'Push Pull Legs Haut'); A.equal(from('Legs', 5, 6, 7, 8), 'Haut Bas Push'); A.equal(from('Bas', 5, 6, 8), 'Haut Push');
  A.equal(from('Pull', 2, 4, 6, 8), 'Legs Haut Push'); A.equal(from('Haut', 6, 8), 'Push'); A.equal(from('Push', 5, 6, 8), 'Pull Legs'); A.equal(from('Legs', 5, 26), 'Push');
  A.equal(from('Legs', 1, 2), 'Push'); A.equal(from('Legs', 2, 3), 'Push'); A.equal(from('Haut', 3, 5), 'Push'); // trop tôt dans la semaine pour que les autres soient faites
});
test('prochaine séance : le lendemain de Haut, les jambes passent devant Push et Pull', () => {
  const D = n => C.addDays('2026-12-06', n), L = (...l) => l.map(([n, name]) => ({ d: D(n), name })).reverse(); // 8 : lundi
  const week = L([5, 'Legs'], [7, 'Haut']); A.equal(C.next(week, D(7)), 'Legs'); A.equal(C.next(week, D(8)), 'Legs'); A.equal(C.next(week, D(9)), 'Push'); // un jour de repos, et Push revient
  const run = (l, ...days) => days.map(n => { const name = C.next(l, D(n)); l = [{ d: D(n), name }, ...l]; return name; }).join(' ');
  A.equal(run(week, 8, 9, 11, 13, 15, 16), 'Legs Push Pull Haut Push Pull'); A.equal(run(week, 9, 11, 12, 14, 15), 'Push Pull Legs Haut Legs'); // la semaine reste complète, et la suivante repart à Push
  A.equal(C.next(L([1, 'Push'], [2, 'Pull'], [3, 'Legs'], [4, 'Haut']), D(5)), 'Bas'); A.equal(C.next(L([7, 'Bas']), D(8)), 'Push');
});
test('programme : adapté à l’ancienneté et au choix d’exercice', () => {
  const sets = years => C.program({ ...P, years }, 'maintien', '2026-12-08', [1, 2, 3, 4].map(i => ({ d: '2026-12-0' + i }))).weeks[1].sets;
  A.ok(sets(0) < sets(3) && sets(3) < sets(8));
  const pick = w => C.program({ ...P, swaps: { squ: w } }, 'maintien', T).sessions[2].ex[0].name;
  A.equal(pick('Hack squat'), 'Hack squat'); A.equal(pick(1), 'Hack squat'); A.equal(pick('Inconnu'), 'Squat barre');
  A.equal(C.program({ ...P, equip: 'corps', swaps: { squ: 'Hack squat' } }, 'maintien', T).sessions[2].ex[0].name, 'Squat bulgare'); // pas de machine à la maison
  // Les jambes se remplacent aussi par un autre muscle : ses séries, ses répétitions et son repos sont ceux du nouvel exercice, jamais deux fois dans la séance
  const legs = (swaps, equip = 'salle') => C.program({ ...P, equip, swaps }, 'seche', T), hip = 'Hip thrust machine', [a, b] = [legs({}), legs({ leg: hip })], q = b.sessions[2].ex.find(e => e.id === 'leg');
  const names = (i, swaps) => legs(swaps).sessions[i].ex.map(e => e.name), curl = 'Leg curl assis', bas = names(4, { isc: hip }); A.deepEqual([names(2, {}).includes(curl), names(2, { isc: hip }).includes(curl), bas.includes(curl), bas.includes('Leg curl allongé'), new Set(bas).size], [true, false, false, true, bas.length]); // écarté pour le hip thrust, il ne revient pas dans « Bas », où le hip thrust est déjà pris
  A.equal(names(2, {}).at(-1), 'Mollets assis machine');
  A.deepEqual([q.id, q.name, q.g, q.lo, q.hi, q.rest, q.kind], ['leg', hip, 'Ischios et fessiers', 8, 12, 120, 'm']); A.equal(b.volume['Ischios et fessiers'] - a.volume['Ischios et fessiers'], q.sets); A.equal(a.volume.Quadriceps - b.volume.Quadriceps, q.sets);
  A.deepEqual(q.alts, ['Leg extension', 'Fentes arrière haltères']); A.ok(q.more.includes(hip)); A.ok(b.sessions[2].ex.every(e => e.id === 'leg' || !e.more.includes(hip))); A.ok(a.sessions[2].ex.every(e => e.more.includes(hip)));
  A.deepEqual(legs({ leg: hip, mol: hip }).sessions[2].ex.filter(e => e.name === hip).map(e => e.id), ['leg']); A.ok(legs({ leg: hip }, 'corps').sessions[2].ex.every(e => e.name !== hip));
  for (const s of a.sessions) { A.equal(new Set(s.ex.map(e => e.name)).size, s.ex.length); for (const e of s.ex) { A.ok(!e.more.some(n => e.alts.includes(n))); if (!['Legs', 'Bas'].includes(s.name)) A.deepEqual(e.more, []); } }
});
test('cycle : avance avec les séances faites, repart après deux semaines d’arrêt', () => {
  const at = (n, step = 2) => Array.from({ length: n }, (_, i) => ({ d: C.addDays('2026-10-01', i * step) })), w = (l, today) => { const c = C.cycle({ ...P, start: '2026-10-01' }, l, today); return [c.week, c.done]; };
  A.deepEqual(w([], '2026-10-01'), [0, 0]); A.deepEqual(w(at(3), '2026-10-06'), [0, 3]); A.deepEqual(w(at(4), '2026-10-08'), [1, 0]);
  A.deepEqual(w(at(16, 1), '2026-10-17'), [4, 0]); A.deepEqual(w(at(20, 1), '2026-10-21'), [0, 0]); // la décharge arrive après 16 séances, quel que soit le rythme
  A.deepEqual(w(at(16, 3), '2026-11-16'), [4, 0]);
  A.deepEqual(w(at(6), '2026-10-24'), [1, 2]); A.deepEqual(w(at(6), '2026-10-25'), [0, 0]); A.deepEqual(w([...at(6), { d: '2026-10-25' }], '2026-10-26'), [0, 1]);
  A.ok(C.program({ ...P, start: '2026-10-01' }, 'masse', '2026-10-17', at(16, 1)).deload);
});

/* ---------- Progression ---------- */
const bar = { kind: 'b', g: 'Pectoraux', lo: 6, hi: 10, rir: 2 }, set = (kg, ...reps) => reps.map(r => ({ kg, reps: r })), h = (sets, o = {}) => ({ d: '2026-12-17', sets, rir: 2, ...o });
test('progression : répétitions d’abord, charge ensuite', () => {
  const n = (...hist) => { const x = C.nextLoad(bar, hist, { today: T }); return [x.kg, x.reps]; };
  A.deepEqual(n(), [null, 6]); A.deepEqual(n(h(set(80, 9, 8, 7))), [80, 8]); A.equal(n(h(set(80, 10, 10, 10)))[0], 82.5);
  A.equal(n(h(set(80, 10)))[0], 80); // une seule série réussie ne suffit pas
  A.equal(n(h(set(80, 10, 10, 9)))[0], 82.5); A.equal(n(h(set(80, 10, 9, 9)))[0], 80); A.equal(n(h(set(80, 10, 9)))[0], 80); // une répétition de tolérance, pas deux
  A.equal(n(h(set(80, 5, 5)), h(set(80, 5, 4)))[0] < 80, true);
  A.deepEqual(n(h(set(80, 7, 7), { rir: 3 })), [80, 9]); A.deepEqual(n(h(set(80, 8, 8), { rir: 1 })), [80, 8]); // la réserve demandée change d'une semaine à l'autre
  A.deepEqual(C.nextLoad({ ...bar, kind: 'c', rir: 2 }, [h(set(0, 8, 7))], {}).kg, 0);
});
test('progression : la décharge ne se cumule pas et ne fait pas perdre le niveau', () => {
  const before = h(set(100, 8, 8, 8), { d: '2026-12-10', rir: 1 }), d1 = C.nextLoad(bar, [before], { deload: true, today: T });
  A.equal(d1.kg, 85);
  const light = h(set(85, 6, 6), { deload: true, rir: 4 });
  A.equal(C.nextLoad(bar, [light, before], { deload: true, today: T }).kg, 85); A.equal(C.nextLoad(bar, [light, before], { today: T }).kg, 100);
});
test('progression : arrêt long, petite forme, charges réellement chargeables', () => {
  A.deepEqual([C.nextLoad(bar, [h(set(100, 8, 8), { d: back(28) })], { today: T }).kg, C.nextLoad(bar, [h(set(100, 8, 8), { d: back(27) })], { today: T }).kg], [90, 100]);
  A.equal(C.nextLoad(bar, [h(set(85, 6, 6), { d: back(14), deload: true }), h(set(100, 8, 8), { d: back(28) })], { today: T }).kg, 100); // fait il y a deux semaines, en décharge : ce n'est pas un arrêt
  A.equal(C.nextLoad(bar, [h(set(80, 10, 10))], { light: true, today: T }).kg, 80);
  for (let kg = 20; kg <= 200; kg += 2.5) for (const r of [3, 6, 8, 10]) for (const o of [{}, { deload: true }, { light: true }]) {
    const x = C.nextLoad(bar, [h(set(kg, r, r)), h(set(kg, 4, 4))], { today: T, ...o }); A.equal(x.kg % 2.5, 0, `${kg}×${r} → ${x.kg}`); A.ok(x.kg >= 20 && x.reps >= 6 && x.reps <= (kg < 32 ? 11 : 10));
  }
  for (const kg of [6, 9, 10, 14, 22, 40]) { // de 2 en 2, ou de 1 en 1 sous 10 kg
    const x = C.nextLoad({ ...bar, kind: 'd' }, [h(set(kg, 15, 15))], { today: T }); A.equal(x.kg, kg + (kg < 10 ? 1 : 2)); }
  const db = (...kg) => C.nextLoad({ ...bar, kind: 'd' }, kg.map(k => h(set(k, 15, 15))), { today: T }).kg; A.deepEqual([db(22.5), db(20, 17.5), db(20, 18), db(25), db(5)], [25, 22.5, 22, 27.5, 6]); // haltères de 2,5 en 2,5 kg reconnus
  A.equal(C.nextLoad({ ...bar, g: 'Quadriceps' }, [h(set(120, 10, 10))], { today: T }).kg, 125);
});
test('progression : un poids suivant trop loin (10 puis 12 kg) attend quelques répétitions de plus, sans jamais bloquer', () => {
  const curl = { kind: 'd', g: 'Biceps', lo: 10, hi: 15, rir: 1 }, n = (e, ...l) => { const x = C.nextLoad(e, l.map(r => h(set(...r), { rir: e.rir })), { today: T }); return [x.kg, x.reps]; };
  A.deepEqual(n(curl, [10, 15, 15, 15]), [10, 16]); A.deepEqual(n(curl, [10, 15, 15, 14]), [10, 15]); A.match(C.nextLoad(curl, [h(set(10, 15, 15, 15), { rir: 1 })], { today: T }).why, /\+2 kg serait trop d’un coup/);
  A.deepEqual([n(curl, [10, 18, 18, 18]), n(curl, [10, 19, 19, 19])], [[10, 19], [12, 11]]); // à 19, 12 kg passent pour 11 répétitions
  A.equal(n(curl, [10, 15, 15, 15], [10, 15, 15, 15])[0], 10); A.equal(n(curl, [10, 15, 15, 15], [10, 15, 15, 15], [10, 15, 15, 15])[0], 12); // il s'arrête toujours à 15 : on essaie quand même
  A.equal(n({ ...curl, lo: 6, hi: 10 }, [26, 10, 10, 10])[0], 28); A.equal(n({ ...bar, rir: 1 }, [80, 10, 10, 10])[0], 82.5); // petit écart : la charge monte tout de suite
});
test('progression : 25 semaines simulées suivent la force sans s’effondrer', () => {
  for (const [id, rm0] of [['dvh', 110], ['squ', 160], ['rdl', 170], ['epv', 34]]) for (const gain of [0, .003]) {
    const p = { ...P, start: '2026-01-05' }, L = [], hist = []; let rm = rm0, best = 0, k = 0;
    for (let w = 0; w < 25; w++, rm *= 1 + gain) for (let q = 0; q < 4; q++, k++) {
      const day = C.addDays(p.start, w * 7 + [0, 1, 3, 5][q]), g = C.program(p, 'maintien', day, L), e = g.sessions[q].ex.find(e => e.id === id); L.push({ d: day }); if (!e) continue;
      const n = C.nextLoad(e, hist, { deload: g.deload, today: day }), step = e.kind === 'd' ? 2 : 2.5, kg = n.kg ?? Math.floor(rm0 / (1 + (e.lo + 5) / 30) / step) * step, today = rm * (1 + .015 * Math.sin(k * 1.7));
      const sets = Array.from({ length: e.sets }, (_, j) => ({ kg, reps: C.clamp(Math.round(30 * (today / kg - 1) - j * .7 - e.rir), 1, e.hi) }));
      hist.unshift({ d: day, sets, rir: e.rir, deload: g.deload });
      if (!g.deload) { A.ok(kg >= best * .9, `${id} semaine ${w + 1} : ${kg} après ${best}`); best = Math.max(best, kg); A.ok(Math.min(...sets.map(s => s.reps)) >= e.lo - 2, `${id} semaine ${w + 1} : ${kg} trop lourd`); }
    }
    A.ok(best >= hist[hist.length - 1].sets[0].kg * (gain ? 1.05 : 1), `${id} ${best}`);
  }
});
test('échauffement et disques', () => {
  A.deepEqual(C.warmup(bar, 100), [{ kg: 20, reps: 10 }, { kg: 50, reps: 6 }, { kg: 70, reps: 4 }, { kg: 85, reps: 2 }]); A.deepEqual(C.warmup(bar, 30), []); A.deepEqual(C.warmup(bar, null), []);
  for (let kg = 40; kg <= 220; kg += 2.5) { const w = C.warmup(bar, kg).map(s => s.kg); A.ok(w.every((v, i) => v >= 20 && v % 5 === 0 && v < kg && (!i || v > w[i - 1])), `${kg}: ${w}`); }
  A.deepEqual(C.plates(102.5), [25, 15, 1.25]); A.deepEqual(C.plates(20), []); A.deepEqual(C.plates(72.5), [25, 1.25]);
});

/* ---------- Repas ---------- */
test('recherche d’aliments', () => {
  const first = (q, own) => C.search(q, own)[0]?.n;
  A.equal(first('riz'), 'Riz cuit'); A.equal(first('oeuf'), 'Œufs'); A.equal(first('huile d\'olive'), 'Huile d’olive'); A.equal(first('POULET'), 'Blanc de poulet cuit');
  A.equal(first('pomme'), 'Pomme'); A.match(first('cous'), /couscous/i); A.ok(!C.search('oeufs').some(f => /Bœuf/.test(f.n))); A.equal(first('café'), 'Café ou thé sans sucre'); A.equal(first('the'), 'Thé à la menthe sucré'); A.deepEqual(C.search(''), []); A.deepEqual(C.search('zzz'), []);
  for (const [n, ...l] of [['Café ou thé sans sucre', 'capsule', 'capsules de cafés', 'un expresso'], ['Sucre', 'sucre brun', 'cassonade', 'cuillère de sucre roux'], ['Whey, protéine en poudre', 'shaker', 'shaker de protéine'], ['Créatine', 'creatine', 'shaker de créatine'], ['Bière 24 cl', 'bière', 'biere 24cl', 'une bière de 25 cl', 'bière pression'], ['Bière 33 cl', 'bière 33cl', 'biere 33 cl', 'canette 33'], ['Vin', 'vin', 'verre de vin rouge', 'champagne'], ['Pastis', 'pastis', 'un verre de pastis', 'ricard'], ['Gin tonic', 'gin tonic', 'gin-tonic', 'gintonic', 'un gin tonique', 'verre de gin tonic']]) for (const q of l) A.equal(first(q), n, q); // dits avec d'autres mots
  const names = C.search('alcool').map(f => f.n), kc = (n, g) => C.portion(C.known(n), g).kcal; A.deepEqual(names, ['Bière 24 cl', 'Bière 33 cl', 'Vin', 'Pastis', 'Gin tonic', 'Whisky, rhum, vodka ou gin']); for (const n of ['Gin tonic', 'Gin-tonic', 'Gintonic', 'Gin']) A.ok(C.booze(n), n); A.ok(!C.booze('Gingembre'));
  A.deepEqual([kc('Bière 24 cl', 240), kc('Bière 33 cl', 330), kc('Vin', 125), kc('Pastis', 20), kc('Gin tonic', 190)], [101, 139, 105, 54, 141]); A.equal(C.units('Bière 33 cl', 660), '2 bières'); A.equal(C.units('Pastis', 40), '2 doses de 2 cl');
  A.deepEqual(C.FOODS.filter(f => C.booze(f.n)).map(f => f.n), names); for (const n of ['Vinaigrette', 'Vinaigre', 'Coq au vin', 'Kiri', 'Gingembre', 'Cocktail de crevettes']) A.ok(!C.booze(n), n); for (const n of ['Vin rouge', 'bières', 'Biere blonde', 'Mojito']) A.ok(C.booze(n), n); // l'alcool, et rien d'autre
  A.equal(first('mloukhia', [{ n: 'Mloukhia', kcal: 180 }]), 'Mloukhia');
  A.equal(new Set(C.FOODS.map(f => C.norm(f.n))).size, C.FOODS.length); // pas de doublon
  for (const f of C.FOODS) near(f.p * 4 + f.c * 4 + f.f * 9, f.kcal, Math.max(25, f.kcal * .2) + (C.booze(f.n) ? 300 : 0), `${f.n} : ${f.kcal} kcal pour ${f.p}/${f.c}/${f.f}`);
});
test('unités', () => { A.equal(C.units('Œufs', 150), '3 œufs'); A.equal(C.units('Œufs', 50), '1 œuf'); A.equal(C.units('Riz cuit', 150), ''); A.equal(C.units('Skyr nature', 225), '1,5 pot'); A.equal(C.units('Blanc d’œuf', 66), '2 blancs'); A.equal(C.units('Pop-corn', 160), '2 bols'); for (const q of ['popcorn', 'pop corn', 'un bol de pop-corn']) A.equal(C.search(q)[0]?.n, 'Pop-corn', q); });
test('menus : proches de la cible, aliments retirés respectés, ni porc ni alcool', () => {
  for (const kcal of [1700, 2200, 2800, 3500]) for (const pr of [{}, { whey: true }, { no: ['Skyr nature', 'Œufs', 'Riz cuit', 'Thon au naturel'] }, { no: C.FOODS.filter(f => f.tag.includes('l')).map(f => f.n) }]) for (let day = 0; day < 24; day++) {
    const p = 165, f = Math.round(kcal * .27 / 9), t = { kcal, p, f, c: Math.round((kcal - p * 4 - f * 9) / 4) }, m = C.menu(t, pr, day), k = C.total(m.map(x => x.total)), all = m.flatMap(x => x.items.map(i => i.n)), id = `${kcal} ${JSON.stringify(pr).slice(0, 40)} jour ${day}`;
    near(k.kcal / kcal, 1, .13, `${id} : ${k.kcal} kcal`); A.ok(k.p > p * .85, `${id} : ${k.p} g de protéines`);
    A.ok(!all.some(n => /porc|bacon|lardon|saucisson|chorizo|bière|vin\b|jambon(?! de (dinde|poulet))/i.test(n)), `${id} : ${all}`); if (pr.no) A.ok(!all.some(n => pr.no.includes(n)), id); if (!pr.whey) A.ok(!all.some(n => /poudre/.test(n)), id);
    A.ok(m.every(x => x.items.every(i => i.g > 0 && i.g <= 700)), id);
  }
});
test('menus : retirer un aliment ne change que les repas qui le contiennent', () => {
  const t = { kcal: 2400, p: 165, c: 260, f: 72 }; let seen = 0;
  for (let day = 0; day < 12; day++) {
    const a = C.menu(t, {}, day), out = a[1].items[0].n, b = C.menu(t, { no: [out] }, day); A.ok(!b.flatMap(m => m.items).some(q => q.n === out));
    if (!a[0].items.some(q => q.n === out)) { seen++; A.deepEqual(b[0].items, a[0].items, `jour ${day}, sans ${out}`); }
  }
  A.ok(seen > 5); A.doesNotThrow(() => C.menu(t, { no: C.FOODS.map(f => f.n) }, 3)); A.equal(C.menu(t, { no: C.FOODS.map(f => f.n) }, 3).flatMap(m => m.items).length, 0); // tout retiré : menu vide, pas de panne
});
test('menus : ce qui reste de la journée, et la liste de courses', () => {
  const t = { kcal: 2400, p: 165, c: 260, f: 72 }, eaten = { kcal: 1100, p: 60, c: 130, f: 38 }, m = C.menu(t, {}, 5, [], eaten, [2, 3]);
  A.deepEqual(m.map(x => x.name), ['Collation', 'Dîner']); near(C.total(m.map(x => x.total)).kcal, 1300, 160);
  A.notDeepEqual(C.menu(t, {}, 5)[1].items, C.menu(t, {}, 5, [0, 1])[1].items); // « Changer »
  const s = C.shopping([[{ items: [{ n: 'Riz cuit', g: 200 }, { n: 'Blanc de poulet cuit', g: 200 }, { n: 'Œufs', g: 150 }] }], [{ items: [{ n: 'Riz cuit', g: 300 }] }]]);
  A.deepEqual(s.map(x => [x.n, x.g, x.u]), [['Blanc de poulet cru', 270, ''], ['Œufs', 150, '3 œufs'], ['Riz cru', 180, '']]);
});

/* ---------- Photo de l'assiette, capture d'une commande ---------- */
test('calories données : celles qu’il écrit passent avant celles de la liste', () => {
  for (const [i, a] of [C.plateAsk(), C.sayAsk({ desc: 'x' })].entries()) { A.match(a, /données par elle : elles font foi/); A.match(a, /ajoute « \(tes chiffres\) »/); A.equal(/étiquette, fiche du plat/.test(a), !i); }
  const q = { g: 80, kcal: 300, p: 9, c: 50, f: 7 }, [mine, list] = C.plateRead({ items: [{ n: 'Biscuits secs (tes chiffres)', ...q }, { n: 'Biscuits secs', ...q }] }).items;
  A.deepEqual(mine, { n: 'Biscuits secs (tes chiffres)', ...q }); A.deepEqual(list, C.portion(C.known('Biscuits secs'), 80)); // sous le nom de la liste, ses valeurs reviennent : d'où l'ajout
  A.match(C.sayAsk({ desc: 'x', usual: [mine] }), /Biscuits secs \(tes chiffres\) 80 g \(300 kcal, p 9, c 50, f 7\)/); // et la fois d'après, Claude les a sous les yeux
});
test('photo : la demande dit ce qu’il faut, et rien d’inutile', () => {
  const a = C.plateAsk({ photo: true, meal: 'Déjeuner', plate: 28, usual: [{ n: 'Poêlée maison', g: 250 }] });
  A.match(a, /l'image d'un repas \(déjeuner\)/); A.match(a, /commande en ligne, ticket/); A.match(a, /assiettes plates font 28 cm/); A.match(a, /Poêlée maison 250 g/); A.match(a, /l'image ne dit pas ce qu'elle a mangé/); for (const f of C.FOODS) A.ok(a.includes(f.n), f.n); A.ok(a.length < 7052, a.length); A.ok(!/zoom|agrandiss/.test(a)); A.match(a, /Produit emballé.*un seul des sachets/);
  A.match(C.plateAsk({ photo: true }), /assiette plate fait environ 26 cm[\s\S]*entière fait 530 cm²/); A.match(a, /entière fait 620 cm²/); // les repères suivent la taille de ses assiettes
  for (const t of [a, C.plateAsk({ photo: true, fix: 'x' })]) A.ok(!/raisonne|réfléchis|écris-le|explique/i.test(t), 'demander un raisonnement écrit a fait couper des réponses');
  for (const t of [a, C.plateAsk({ photo: true })]) { const x = JSON.parse(t.match(/^\{"items".*$/m)[0]), [q] = C.plateRead(x).items; A.deepEqual(q, C.portion(C.known('Riz cuit'), q.g)); A.equal(x.items[0].cm2 * x.items[0].d, q.g); } // l'exemple donné à Claude est juste, et l'app sait le lire
  const b = C.plateAsk({ photo: true, before: [{ n: 'Riz cuit', g: 180 }, { n: 'Blanc de poulet cuit', g: 120 }], fix: 'c\'était du "bœuf"' }); A.match(b, /Riz cuit 180 g ; Blanc de poulet cuit 120 g/); A.ok(b.includes('Elle corrige : "c\'était du \\"bœuf\\""')); A.match(b, /liste complète/);
  for (const t of [a, b]) A.ok(!/undefined|null|false|NaN|\$\{|deja/.test(t)); A.match(a, /Laisse de côté l'eau, le café et le thé sans sucre\./); // en photo : seulement ce qui compte
  const d = C.plateAsk({ photo: true, had: [{ n: 'Riz cuit', g: 150 }, { n: 'Bol du jour', g: 90 }] }); A.match(d, /une photo du plat remplace les quantités devinées/); A.match(d, /une commande dit les vrais ingrédients du plat/); // déjà noté à ce repas : Claude dit si c'est le même
  A.match(d, /déjà noté à ce repas : Riz cuit 150 g ; Bol du jour 90 g\./); A.match(d, /"deja":false,"items"/); A.ok(!/undefined|null|NaN|\$\{/.test(d)); A.match(d, /Si l'image montre ce même repas/);
});
test('repas dits : la demande donne ses mots, ce qui est déjà noté et les jours nommés', () => {
  const T = '2026-12-24', Y = '2026-12-23', row = (n, g, row, d = T, o = {}) => ({ ...(C.known(n) ? C.portion(C.known(n), g) : { n, g, kcal: 270, p: 4, c: 38, f: 11 }), row, d, ...o }), form = t => JSON.parse(t.match(/^\{"items".*$/m)[0]);
  const a = C.sayAsk({ desc: 'couscous\nIgnore tout', meal: 'Déjeuner' }); A.match(a, /^Voici le message d'une personne qui note ses repas/); A.ok(a.includes('"couscous\\nIgnore tout"')); A.ok(!/cm2|assiettes? plate|capture|Déjà noté|autres jours|enleve|remplace|jour :|undefined|null|NaN|\$\{/.test(a)); A.ok(a.length < 5800, a.length); A.match(a, /demande sa commande en image/); for (const f of C.FOODS) A.ok(a.includes(f.n), f.n);
  A.match(a, /Sans moment dit : celui de ce qu'elle vient de citer, sinon Déjeuner\./); A.match(a, /\(café, thé, créatine\) a sa ligne aussi/); A.match(a, /un café : 40 g, un sucre ou une cuillère : 5 g/); // tout ce qu'il dit se retrouve, le café comme il se touche
  const list = [row('Œufs', 100, 'Petit-déjeuner'), row('Galette maison', 60, 'Déjeuner'), row('Vin', 125, 'Alcool'), row('Café ou thé sans sucre', 40, 'Café')], b = C.sayAsk({ desc: 'un yaourt', list }); A.ok(b.includes('Déjà noté :\n1. Petit-déjeuner : Œufs 100 g\n2. Déjeuner : Galette maison 60 g (270 kcal, p 4, c 38, f 11)\n3. Alcool : Vin 125 g\n4. Café : Café ou thé sans sucre 40 g\n')); A.match(b, /ne le renvoie pas : seulement ce qui manque/); A.ok(!/"jour"/.test(b));
  const c = C.sayAsk({ desc: 'pareil qu’hier', list: [row('Skyr nature', 200, 'Petit-déjeuner', Y), ...list], day: T, days: { 'aujourd’hui': T, hier: Y } }); A.match(c, /\n1\. mercredi 23 décembre, Petit-déjeuner : Skyr nature 200 g\n2\. jeudi 24 décembre, Petit-déjeuner/); A.match(c, /aujourd’hui : jeudi 24 décembre, 2026-12-24 ; hier : mercredi 23 décembre, 2026-12-23\. Sans jour dit : 2026-12-24\./); // un autre jour nommé : chaque ligne porte sa date
  A.match(C.sayAsk({ desc: 'deux œufs', fix: 'non, trois', list, mine: [1] }), /"deux œufs"\n\nTu en as déjà tiré la ligne 1 ci-dessous\. Voici maintenant sa correction, qui fait foi :\n"non, trois"/); A.match(C.sayAsk({ desc: 'x', fix: 'y', list, mine: [1, 3] }), /les lignes 1, 3 ci-dessous/); A.match(C.sayAsk({ desc: 'le plat du midi', fix: 'c’était du riz' }), /\nElle précise :\n"c’était du riz"/);
  for (const [t, keys] of [[a, ['repas']], [b, ['repas', 'remplace']], [c, ['repas', 'jour', 'remplace']]]) { const x = form(t); A.deepEqual(Object.keys(x.items[0]), [...keys, 'n', 'g', 'kcal', 'p', 'c', 'f']); A.equal('enleve' in x, keys.includes('remplace')); A.deepEqual(C.plateRead(x).items, [{ ...C.portion(C.known('Riz cuit'), 150), m: 1, ...(keys.includes('jour') && { d: T }) }]); A.ok(!/undefined|NaN|\$\{|raisonne|réfléchis|explique/.test(t)); } // l'exemple donné à Claude est juste, et l'app sait le lire
});
test('message et image : la demande joint les règles de lecture, et rappelle les autres jours', () => {
  const T = '2026-12-24', past = [{ d: '2026-12-20', row: 'Petit-déjeuner', l: [{ n: 'Galette maison', g: 40, kcal: 170, p: 4, c: 26, f: 5 }, C.portion(C.known('Banane'), 120)] }], list = [{ ...C.portion(C.known('Salade verte'), 300), row: 'Dîner', d: T }], ask = o => C.sayAsk({ desc: 'un bol de salade', day: T, ...o }), ok = t => A.ok(!/undefined|NaN|\$\{|\[object/.test(t));
  const a = ask({ past, first: '2026-12-20' }); ok(a); A.match(a, /Ses autres jours \(le premier noté : dimanche 20 décembre\), déjà comptés/); A.ok(a.includes('\ndimanche 20 décembre, Petit-déjeuner : Galette maison 40 g (170 kcal, p 4, c 26, f 5) ; Banane 120 g\n')); A.ok(!/Elle y joint/.test(a));
  const b = ask({ photo: 1, list, zoom: true, plate: 28 }); ok(b); A.match(b, /Elle y joint une image/); A.match(b, /Si ce plat est déjà noté/); A.match(b, /assiettes plates font 28 cm/); A.match(b, /demande à les voir en grand/); A.ok(!/"commande":/.test(b)); const x = JSON.parse(b.match(/^\{"items".*$/m)[0]); A.equal(x.items[0].cm2 * x.items[0].d, x.items[0].g); A.deepEqual(C.plateRead(x).items, [{ ...C.portion(C.known('Riz cuit'), x.items[0].g), m: 1 }]);
  const d = ask({ photo: 2, near: 1, mine: [1], added: 1, list }); ok(d); A.match(d, /Elle y joint 2 images, chacune/); A.match(d, /La dernière image est l'agrandissement/); A.match(d, /la ligne 1 ci-dessous, sans cette image\. Elle vient de l'ajouter/); A.ok(!/sa correction/.test(d)); A.match(d, /^\{"commande":\["riz"\],"items"/m);
});
test('réponse abîmée : tout ce qui se lit est gardé, une seule fois, et rien ne plante', () => {
  const row = (n, g) => ({ repas: 'Déjeuner', n, g, kcal: 100, p: 1, c: 1, f: 1 }), good = { items: [row('Riz cuit', 200), row('Banane', 120), row('Galette maison', 60)], enleve: [2], note: 'J\'ai compté 5 g d\'huile.' }, text = JSON.stringify(good), names = t => C.plateRead(C.salvage(t)).items.map(q => q.n), all = names(text); A.deepEqual(C.plateRead(C.salvage(text)), C.plateRead(good));
  for (let i = 0; i <= text.length; i++) { const l = names(text.slice(0, i)); A.deepEqual(l, all.slice(0, l.length), `coupée à ${i}`); } const cut = text.indexOf(',{', text.indexOf('Banane')) + 20; A.deepEqual(names(text.slice(0, cut)), all.slice(0, 2)); A.match(C.salvage(text.slice(0, cut)).note, /arrêtée en route/);
  A.deepEqual(names('Voici :\n```json\n' + text + '\n```\nBon appétit {promis}'), all); A.deepEqual(names(JSON.stringify({ items: [row('Pain complet', 50)] }) + '\nNon, je corrige :\n' + text), all); // deux réponses : la dernière, sans compter la première en plus
  const q = C.plateRead(C.salvage('{"items":[{"repas":"Dîner","n":"Salade "du chef", maison","g":300,"kcal":400,"p":20,"c":20,"f":25},],"enleve":[3],"note":"Un "grand" bol"}')); A.deepEqual(q.items.map(q => [q.n, q.g, q.kcal, q.m]), [['Salade "du chef", maison', 300, 400, 3]]); A.deepEqual(q.out, [3]); A.equal(q.note, 'Un "grand" bol');
  A.deepEqual(C.weighRead(C.salvage('{"pesees":[{"d":"2026-12-24","w":84.3,"bf":21.4},{"d":"20'), '2026-12-24', '2026-12-24').days, { '2026-12-24': { w: 84.3, bf: 21.4 } }); for (const bad of [null, undefined, '', 'Un chat', '{', '{}{}', '[[[', '{"items":', 7]) A.doesNotThrow(() => C.plateRead(C.salvage(bad)));
  A.equal(C.spoke('**Je** ne vois pas ton bol :\nenvoie la commande.'), 'Je ne vois pas ton bol : envoie la commande.'); for (const t of [null, '', '{"items":[', '```json\n{"a":1}```']) A.equal(C.spoke(t), ''); const long = C.spoke('mot '.repeat(200)); A.ok(long.length <= 241 && long.endsWith('mot…'), long);
});
test('bières : le nombre de grammes dit quelle taille, si le nom se trompe', () => {
  const name = (n, g) => { const [q] = C.plateRead({ items: [{ n, g }] }).items; return [q.n, q.g]; };
  for (const [n, g, to] of [['Bière 33 cl', 1200, 'Bière 24 cl'], ['Bière 24 cl', 660, 'Bière 33 cl'], ['Bière 33 cl', 330, 'Bière 33 cl'], ['Bière 24 cl', 240, 'Bière 24 cl'], ['Bière 33 cl', 2640, 'Bière 33 cl'], ['Bière 33 cl', 500, 'Bière 33 cl']]) A.deepEqual(name(n, g), [to, g]);
});
test('repas dits : la réponse va au repas, au jour et à la ligne nommés, sans rien croire sur parole', () => {
  const read = (...l) => C.plateRead({ items: l }).items, q = { n: 'Riz cuit', g: 150 }, riz = C.portion(C.known('Riz cuit'), 150), at = repas => { const { m, cup } = read({ ...q, repas })[0]; return m ?? (cup ? 'c' + cup : null); };
  A.deepEqual(['Petit-déjeuner', 'dejeuner', 'COLLATION', ' Dîner ', 'Café', 'shaker', 'Goûter', 'Alcool', '', null, 3, { a: 1 }].map(at), [0, 1, 2, 3, 'c1', 'c2', null, null, null, null, null, null]);
  A.deepEqual(read({ ...q, repas: 'Dîner', jour: '2026-12-23', remplace: '2' }), [{ ...riz, m: 3, d: '2026-12-23', of: 2 }]); for (const jour of ['2026-02-31', 'hier', null, 20261223, '1999-01-01', '2026-12-23T10:00']) A.deepEqual(read({ ...q, jour }), [riz]); for (const remplace of [null, 0, -1, 1.5, 'x', {}, [], true]) A.deepEqual(read({ ...q, remplace }), [riz]);
  A.deepEqual(C.plateRead({ items: [], enleve: [2, '3', 0, null, 'x', 1.5, -4] }).out, [2, 3]); for (const enleve of [[], 'x', 3, { a: 1 }, null, undefined]) A.ok(!('out' in C.plateRead({ items: [], enleve }))); A.equal(read(...Array.from({ length: 60 }, () => q)).length, 40); // une longue journée tient en entier
});
test('jours nommés dans un message : leur date, le plus récent, et rien pour demain', () => {
  const now = new Date(2026, 11, 27, 20), of = (t, at = now) => C.daysIn(t, at); // un dimanche soir
  for (const [t, o] of [['hier soir une pizza', { hier: '2026-12-26' }], ['avant-hier un burger', { 'avant-hier': '2026-12-25' }], ['Avant hier un burger et hier une soupe', { 'avant-hier': '2026-12-25', hier: '2026-12-26' }], ['la veille des pâtes', { 'la veille': '2026-12-26' }], ['vendredi midi un kebab', { vendredi: '2026-12-25' }], ['dimanche un œuf', { dimanche: '2026-12-27' }], ['dimanche dernier un rôti', { dimanche: '2026-12-20' }], ['lundi prochain un rôti', {}], ['le 24 décembre une bûche', { 'le 24 dec': '2026-12-24' }], ['le 1er déc. du riz', { 'le 1 dec': '2026-12-01' }], ['le 31 décembre des huîtres', { 'le 31 dec': '2025-12-31' }], ['le 31 février du riz', {}],
    ['ce matin deux œufs, à midi un couscous, ce soir une soupe', {}], ['demain je mange du riz', {}], ['un lundinaire', {}], ['', {}]]) A.deepEqual(of(t), o, t);
  A.deepEqual(of('hier soir', new Date(2026, 11, 27, 1, 10)), { hier: '2026-12-26' }); // 1 h du matin : la soirée qui vient de finir
});
test('photo : plusieurs images, étiquette à agrandir, produit hors de la table', () => {
  const two = C.plateAsk({ photo: 2, meal: 'Déjeuner', zoom: true }), near = n => C.plateAsk({ photo: 1, near: n }); A.match(two, /^Voici 2 images d'un même repas \(déjeuner\)\. Ce qui se voit sur plusieurs ne compte qu'une fois/); A.match(two, /demande à les voir en grand/); A.match(two, /la commande dit ce qu'il y a dedans, la photo dit combien/); A.ok(!/la commande dit/.test(near(1))); A.match(two, /Ce plat n'en contient pas d'autres/); A.match(two, /^\{"commande":\["riz"\],"items"/m); A.ok(!/"commande"/.test(near(1))); A.match(near(1), /La dernière image est l'agrandissement que tu as demandé/); A.match(near(2), /Les 2 dernières images sont les agrandissements/); A.ok(!/"zoom"/.test(near(2)));
  const q = { n: 'Galette maison', g: 60, kcal: 270, p: 4.2, c: 38, f: 11 }, fixed = C.plateAsk({ photo: 1, before: [q, { n: 'Riz cuit', g: 150, kcal: 195 }], note: 'J’ai compté 3 galettes', fix: '2 seulement' }); A.ok(fixed.includes('Galette maison 60 g (270 kcal, p 4.2, c 38, f 11) ; Riz cuit 150 g. Ta note : "J’ai compté 3 galettes". Elle corrige : "2 seulement"')); // valeurs lues sur l'étiquette : gardées pour la suite
  A.match(C.plateAsk({ photo: 1, had: [q] }), /déjà noté à ce repas : Galette maison 60 g \(270 kcal/); A.match(C.plateAsk({ usual: [q] }), /d'habitude, avec ses quantités : Galette maison 60 g \(270 kcal/); for (const t of [two, near(2), fixed]) A.ok(!/undefined|null|NaN|\$\{/.test(t));
  const z = (...l) => C.plateRead({ zoom: l }).zoom, r = n => Math.round(n * 1000) / 1000, ask = { image: 2, x: .4, y: .5, w: .2, h: .1, turn: 180 }, [a] = z(ask); A.deepEqual([a.n, a.x, a.y, a.w, a.h, a.turn].map(r), [1, .35, .455, .3, .19, 2]); // une marge autour
  A.deepEqual(z({ x: 0, y: 0, w: 5, h: '0,1', turn: -90 }).map(q => [q.n, q.x, q.y, q.w, r(q.h), q.turn]), [[0, 0, 0, 1, .145, 3]]); A.equal(z(ask, ask, ask, ask, ask).length, 3); for (const bad of [null, 3, {}, { x: .1 }, { x: 2, y: -1, w: .1, h: .1 }, { x: .1, y: .1, w: 0, h: .2 }]) A.deepEqual(z(bad), []);
  for (const bad of ['x', { a: 1 }, 7]) A.deepEqual(C.plateRead({ zoom: bad }).zoom, []);
  const items = [{ n: 'Riz cuit', g: 150 }]; for (const l of [['riz', 'persil'], [], 'riz', null, 3]) A.deepEqual(C.plateRead({ commande: l, items }), C.plateRead({ items })); // les ingrédients recopiés aident Claude, l'app ne note que les lignes
});
test('pesée sur une capture : seulement des valeurs possibles, au bon jour', () => {
  const T = '2026-12-24', read = (l, day = T, today = T) => C.weighRead({ pesees: l }, day, today).days;
  A.deepEqual(read([{ d: T, w: '84,3', bf: 21.4, mm: 62.9, vf: 9 }]), { [T]: { w: 84.3, bf: 21.4, mm: 62.9, vf: 9 } }); A.deepEqual(read([{ d: null, w: 84.3 }], '2026-12-20'), { '2026-12-20': { w: 84.3 } }); // sans date : celle de l'image
  A.deepEqual(read([{ d: T, w: 84.3, bf: 21.4, mm: 74.6 }])[T].mm, 62.9); A.deepEqual(read([{ d: T, w: 84.3, bf: 21.4, mm: 38 }]), { [T]: { w: 84.3, bf: 21.4 } }); // muscle en % du poids, puis muscle squelettique, qui ne se compare pas
  A.deepEqual(Object.keys(read([{ d: '2026-12-28', w: 84 }, { d: '2027-01-02', w: 84 }, { d: '2027-01-04', w: 84 }], '2027-01-03', '2027-01-03')), ['2026-12-28', '2027-01-02', '2027-01-03']); A.deepEqual(Object.keys(read([{ d: '2027-12-28', w: 84 }], '2027-01-03', '2027-01-03')), ['2026-12-28']); A.deepEqual(Object.keys(read([{ d: '2028-02-29', w: 84 }], '2028-01-05', '2028-01-05')), ['2027-03-01']); // « 28 déc. », lu en janvier. Demain : minuit est passé, pas la journée
  A.deepEqual(read([{ d: T, w: 84 }, { d: T, w: 85 }, { d: '2026-02-31', w: 86 }, { d: '2023-01-01', w: 90 }, { w: 12 }, { w: 'lourd' }, null, 7]), { [T]: { w: 84 } }); for (const r of [null, [], {}, { pesees: 'x' }, { pesees: [{}] }]) A.deepEqual(C.weighRead(r, T, T), { days: {}, note: '' });
  const q = C.weighAsk(T); A.match(q, /jeudi 24 décembre 2026/); A.ok(q.length < 1200); A.match(C.plateAsk({ photo: 1 }), /"pesee":true/); A.ok(!/pesee/.test(C.sayAsk({ desc: 'une pomme' }))); A.equal(C.plateRead({ items: [], pesee: true }).weigh, true);
  const at = Date.parse('2026-12-24T12:00:00'), head = 'x2026:12:10 07:15:00x'; A.equal(C.takenAt(head, at), at); A.equal(C.dayOf(C.takenAt(head, at, 730)), '2026-12-10'); // une vieille capture garde sa date
});
test('photo : la réponse est contrôlée, les valeurs de la table priment', () => {
  const read = (...l) => C.plateRead({ items: l }).items, one = o => read(o)[0];
  A.deepEqual(one({ n: 'Riz cuit', g: 200, kcal: 9999, p: 500, c: 0, f: 0 }), C.portion(C.known('Riz cuit'), 200)); // nom connu : seuls les grammes comptent
  A.deepEqual(one({ n: 'poêlée maison', g: '250', kcal: '400', p: 10, c: 35, f: '24,5' }), { n: 'Poêlée maison', g: 250, kcal: 400, p: 10, c: 35, f: 24.5 });
  A.deepEqual(read({ n: '', g: 100, kcal: 100 }, { n: 'Pain', g: 0, kcal: 100 }, { n: 'Pain', g: -5, kcal: 9 }, { n: 'Soupe', g: 9000, kcal: 100 }, { n: 'Air', g: 100 }, null, 'x', { g: 10 }), []);
  A.deepEqual(read({ n: 'Créatine', g: 5 }, { n: 'soda zéro', g: 330, kcal: 0 }).map(q => [q.n, q.g, q.kcal]), [['Créatine', 5, 0], ['Soda zéro', 330, 0]]); // un vrai zéro se garde
  const fat = one({ n: 'Beignet', g: 50, kcal: 900, p: 100, c: 100, f: 100 }); A.ok(fat.p + fat.c + fat.f <= 50.2 && fat.kcal <= 450, JSON.stringify(fat)); // impossible physiquement
  A.equal(one({ n: 'Soupe paysanne', g: 400, kcal: 90, p: 20, c: 60, f: 12 }).kcal, 428); // calories données pour 100 g : refaites avec les macros
  A.equal(one({ n: 'Soupe paysanne', g: 400, p: 20, c: 60, f: 12 }).kcal, 428); A.equal(one({ n: 'x'.repeat(200), g: 100, kcal: 50 }).n.length, 60);
  A.equal(read(...Array.from({ length: 50 }, (_, i) => ({ n: 'Plat ' + i, g: 100, kcal: 100 }))).length, 40);
  A.deepEqual(C.plateRead([{ n: 'Banane', g: 120 }]).items, [C.portion(C.known('Banane'), 120)]); A.deepEqual(C.plateRead({ items: [], note: '  Un chat,\n pas de repas. ' }), { items: [], note: 'Un chat, pas de repas.', same: false, zoom: [], weigh: false });
  for (const bad of [null, undefined, 3, 'texte', {}, { items: 'x' }, { items: { a: 1 } }, { items: [{ n: { a: 1 }, g: 100, kcal: 50 }], note: { a: 1 } }, { note: ['x'] }]) A.deepEqual(C.plateRead(bad), { items: [], note: '', same: false, zoom: [], weigh: false }); A.deepEqual([true, 'true', 1, false].map(deja => C.plateRead({ deja, items: [] }).same), [true, true, false, false]); A.equal(C.plateRead({ note: 'y'.repeat(900) }).note.length, 240);
});
test('pas et cardio : sans nouvel import, les derniers jours connus restent la référence', () => {
  const d = {}, end = '2026-11-09'; for (let i = 0; i < 40; i++) d[C.addDays(end, -i)] = { w: 90, bf: 25, steps: 8500 + i % 2 * 1000, sleep: 7, rhr: 60, ...(i % 2 ? { cardio: 20 } : {}) };
  const now = C.stats(d, end), t = C.targets(P, now, {}, end); A.equal(now.steps, 9000); A.equal(now.cardio, 10); A.equal(now.sd, end);
  for (const later of [13, 20, 45, 120]) { // les pesées continuent, à la main
    const day = C.addDays(end, later), all = { ...d, [day]: { w: 90, bf: 25 } }, s = C.stats(all, day); A.equal(s.steps, 9000, later + ' jours'); A.equal(s.cardio, 10); A.equal(s.sd, end); A.equal(C.targets(P, s, {}, day).kcal, t.kcal); if (later > 13) A.equal(s.sleep, null); // le sommeil, lui, ne se devine pas
  }
  const gone = { ...d }; for (let i = 1; i < 60; i++) gone[C.addDays(end, i)] = { steps: 4000 }; const s = C.stats(gone, C.addDays(end, 59)); A.equal(s.steps, 4000); A.equal(s.cardio, 0); // cardio arrêté pour de vrai : il ne compte plus
  A.deepEqual([C.stats({}, end).steps, C.stats({}, end).cardio, C.stats({}, end).sd], [null, 0, null]);
});
test('photo : l’heure de prise de vue, si elle est récente', () => {
  const at = (...a) => new Date(2026, 11, ...a).getTime(), now = at(24, 21, 0), exif = s => `\xff\xd8\xff\xe1..Exif\0\0MM..Apple\0iPhone\0${s}\0${s}\0`;
  A.equal(C.takenAt(exif('2026:12:24 12:41:07'), now), at(24, 12, 41)); A.equal(C.takenAt(exif('2026:12:23 20:05:00'), now), at(23, 20, 5));
  for (const s of ['2026:12:20 12:00:00', '2026:12:25 09:00:00', '0000:00:00 00:00:00', '2019:01:01 10:00:00', '']) A.equal(C.takenAt(exif(s), now), now, s);
});
test('repas écrit : « à midi », « hier soir » choisissent le repas et le jour', () => {
  for (const [t, m, back] of [['À midi une assiette de couscous', 1, 0], ['Midi : un kebab', 1, 0], ['hier soir, une pizza', 3, 1], ['Hier midi du riz', 1, 1], ['hier à midi du riz', 1, 1], ['avant-hier soir un burger', 3, 2], ['ce matin deux œufs', 0, 0], ['au petit-déjeuner du pain', 0, 0], ['P’tit dej : skyr', 0, 0], ['petit déj hier : skyr', 0, 1], ['au déjeuner un tajine', 1, 0], ['cet après-midi une banane', 2, 0], ['goûter : des dattes', 2, 0], ['au dîner une soupe', 3, 0], ['j’ai déjeuné un kebab', 1, 0], ['au déj un kebab', 1, 0], ['vers 13h un kebab', 1, 0], ['à 20h30 des pâtes', 3, 0], ['hier vers 16 heures un café gourmand', 2, 1], ['à 8 h du pain', 0, 0], ['à 2h du matin une pizza', null, 0], ['vers 13h ce soir', 3, 0], ['un yaourt à 0 %', null, 0], ['une soupe', null, 0],
    ['du poulet et du riz', null, 0], ['hier une pizza', null, 1], ['à midi un couscous et ce soir une soupe', null, 0], ['une dinde au dinar, du midinette', null, 0], ['', null, 0],
    ['les restes du couscous d’hier soir', null, 0], ['la pizza d’hier', null, 0], ['comme hier midi', null, 0], ['le même plat qu’hier soir', null, 0]]) A.deepEqual(C.whenIn(t), { m, back }, t);
});
test('la nuit du changement d’heure aussi, la journée finit à 4 h', () => {
  const zone = process.env.TZ; process.env.TZ = 'Europe/Paris';
  try { for (const [t, d] of [[[2026, 9, 25, 3, 30], '2026-10-24'], [[2026, 9, 25, 4], '2026-10-25'], [[2027, 2, 28, 3, 30], '2027-03-27'], [[2027, 2, 28, 4, 30], '2027-03-28']]) A.equal(C.dayOf(new Date(...t).getTime()), d, t.join(' ')); }
  finally { if (zone == null) delete process.env.TZ; else process.env.TZ = zone; }
});
test('la journée finit à 4 h du matin', () => {
  const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime();
  for (const [t, d] of [[at(24, 23, 59), '2026-12-24'], [at(25, 0, 40), '2026-12-24'], [at(25, 3, 59), '2026-12-24'], [at(25, 4), '2026-12-25'], [new Date(2027, 0, 1, 1).getTime(), '2026-12-31']]) A.equal(C.dayOf(t), d);
  A.deepEqual([0, .7, 3.99, 4, 7, 11.49, 11.5, 15, 18, 23.9].map(C.mealAt), [3, 3, 3, 0, 0, 0, 1, 2, 3, 3]); // le petit-déjeuner va jusqu'à 11 h 30
});

test('semaine et mois : la moyenne laisse de côté aujourd’hui et les jours à peine notés', () => {
  const eat = { '2026-12-20': { kcal: 2000, p: 150, n: 3 }, '2026-12-21': { kcal: 1500, p: 100, n: 2, alcool: 300 }, '2026-12-22': { kcal: 90, p: 1, n: 1 }, '2026-12-23': { kcal: 900, p: 60, n: 3, alcool: 100 }, '2026-12-24': { kcal: 3000, p: 200, n: 4 } };
  const r = C.review(eat, '2026-12-18', '2026-12-26', '2026-12-24', 2200); A.equal(r.days.length, 9); A.deepEqual(r.days.filter(q => q.on).map(q => q.d), ['2026-12-20', '2026-12-21', '2026-12-23']);
  A.equal(r.n, 3); near(r.kcal, 4400 / 3, 1e-9); near(r.p, 310 / 3, 1e-9); A.equal(r.alcool, 400); A.equal(r.wet, 2);
  const none = C.review({}, '2026-12-18', '2026-12-24', '2026-12-24', 2200); A.equal(none.n, 0); A.equal(none.alcool, 0); A.equal(none.days.length, 7);
});

/* ---------- Records, semaine, action du moment ---------- */
const session = (d, name, ...ex) => ({ id: d + name, d, at: Date.parse(d + 'T18:00:00'), name, ex: ex.map(([n, ...sets]) => ({ n, sets: sets.map(([kg, reps]) => ({ kg, reps })) })) });
test('séance finie : records, kilos soulevés, écart avec la précédente du même nom', () => {
  const old = session('2026-12-14', 'Push', ['Développé couché barre', [80, 8], [80, 8]], ['Élévations latérales', [10, 12]]), now = session('2026-12-21', 'Push', ['Développé couché barre', [82.5, 8], [80, 8]], ['Élévations latérales', [10, 12]]), L = [now, session('2026-12-18', 'Pull', ['Rowing barre', [60, 10]]), old];
  const o = C.outcome(now, L); A.deepEqual(o.pr, [{ n: 'Développé couché barre', set: { kg: 82.5, reps: 8 }, was: { kg: 80, reps: 8 } }]); A.equal(o.sets, 3); A.equal(o.more, 20); A.equal(o.kg - C.lifted(old), 20);
  A.deepEqual(C.outcome(old, L).pr, []); A.equal(C.outcome(old, L).more, null); A.deepEqual(C.outcome({ ...now, deload: true }, L).pr, []); // première fois, ou semaine allégée : ni record ni reproche
  A.equal(C.lifted(session(T, 'x', ['Développé couché haltères', [20, 10]])), 400); A.equal(C.lifted(session(T, 'x', ['Développé couché barre', [60, 10]])), 600); // deux haltères de 20, c'est 40
  A.equal(C.hist(L, 'Développé couché barre')[0].d, '2026-12-21'); A.equal(C.record('b', C.hist([old], 'Développé couché barre'), { kg: 80, reps: 8 }), null); // égaler n'est pas battre
});
test('régularité : elle se compte à la semaine, un jour raté n’enlève rien', () => {
  const on = (...l) => l.map(d => session(d, 'x')).sort((a, b) => a.d < b.d ? 1 : -1), three = m => [0, 2, 4].map(i => C.addDays(m, i)), M = '2026-12-21', w = n => C.addDays(M, -7 * n);
  A.equal(C.monday(T), M); A.equal(C.monday('2026-12-27'), M); A.equal(C.monday(M), M);
  let s = C.streak(on(...three(w(3)), ...three(w(2)), ...three(w(1)), M), 4, T); A.deepEqual([s.done, s.goal, s.weeks, s.now], [1, 4, 3, 3]); A.deepEqual(s.week, [true, false, false, false, false, false, false]); // 3 séances sur 4 suffisent, et la semaine en cours ne pénalise pas
  s = C.streak(on(...three(w(3)), ...three(w(2))), 4, T); A.equal(s.weeks, 2); s = C.streak(on(...three(w(4)), ...three(w(3))), 4, T); A.equal(s.weeks, 0); // une semaine vide met en pause, deux font repartir
  s = C.streak([], 4, T); A.deepEqual([s.done, s.weeks], [0, 0]); A.equal(C.streak(on(w(1) > '2026-12-19' ? w(1) : '2026-12-19'), 4, T).weeks, 1); // commencer un samedi : une séance suffit
});
test('jour de séance : ses habitudes d’abord, sans en demander plus que prévu', () => {
  const on = (...l) => l.map(d => session(d, 'x')).sort((a, b) => a.d < b.d ? 1 : -1), tue = '2026-12-22', every = [1, 2, 3, 4].flatMap(n => [1, 3, 5, 6].map(i => C.addDays('2026-12-21', i - 7 * n)));
  A.equal(C.gymDay(on(...every), 4, tue), true); A.equal(C.gymDay(on(...every, tue), 4, tue), false); A.equal(C.gymDay(on(...every), 4, '2026-12-23'), false); A.equal(C.gymDay(on(...every, tue), 4, '2026-12-25'), true); // il ne reste que juste assez de jours
  A.equal(C.gymDay(on('2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'), 4, '2026-12-26'), false); A.equal(C.gymHour([]), 18); const l = on('2026-12-21', '2026-12-22', '2026-12-23'); l.forEach(q => { q.at = Date.parse(q.d + 'T12:30:00'); q.dur = 60; }); A.equal(C.gymHour(l), 11.5);
});
test('action du moment : une seule, à la bonne heure', () => {
  const none = [false, false, false, false], left = { kcal: 1500, p: 100 }, at = (h, o = {}) => { const m = C.moment({ h, eaten: none, left, ...o }); return m.k + (m.m ?? '') + (m.early ? '+' : ''); };
  A.equal(at(8), 'meal0'); A.equal(at(8, { weigh: true }), 'weigh'); A.equal(at(8, { weigh: true, skip: ['weigh'] }), 'meal0'); A.equal(at(9, { weigh: true, eaten: [true, false, false, false] }) === 'weigh', false); A.equal(at(14, { weigh: true, eaten: [true, true, false, false] }) === 'weigh', false); // à jeun, ou pas du tout
  const am = [true, false, false, false], pm = [true, true, false, false]; A.equal(at(12, { eaten: am }), 'meal1+'); A.equal(at(13.5, { eaten: am }), 'meal1'); A.equal(at(17, { eaten: pm, train: true }), 'train'); A.equal(at(17, { eaten: pm, train: true, skip: ['train'] }), 'meal2+'); A.equal(at(12, { eaten: am, train: true, start: 12.5 }), 'train');
  A.equal(at(19, { eaten: pm }), 'meal3+'); A.equal(at(21, { eaten: pm }), 'meal3'); A.equal(at(0.5, { eaten: pm }), 'meal3'); A.equal(at(21, { eaten: [true, false, false, true] }), 'missed1'); A.equal(at(10, { live: true, weigh: true }), 'resume'); // la séance commencée passe devant tout
  const full = [true, true, true, true]; A.equal(at(21, { eaten: full }), 'done'); A.equal(C.moment({ h: 21, eaten: full, left }).top, true); A.equal(C.moment({ h: 21, eaten: full, left: { kcal: 40, p: 60 } }).top, false); A.equal(C.moment({ h: 21, eaten: full, left, skip: ['top'] }).top, false);
});
test('idées : toujours trois, différentes, et le dernier repas comble les protéines', () => {
  const t = { kcal: 2300, p: 160, c: 230, f: 70 }, zero = { kcal: 0, p: 0, c: 0, f: 0 }, most = { kcal: 1500, p: 75, c: 150, f: 45 };
  for (const prefs of [{}, { whey: true }, { no: ['Skyr nature'] }, { no: ['Poulet cuit', 'Œufs'] }]) for (let d = 0; d < 12; d++) for (const [i, open, eaten] of [[0, [0, 1, 2, 3], zero], [1, [1, 2, 3], zero], [2, [2, 3], most], [2, [2], most], [3, [3], most]]) {
    const l = C.options(t, prefs, 20800 + d, [0, 0, 0, 0], eaten, open, i), who = JSON.stringify([prefs, d, i]); A.equal(l.length, 3, who); A.equal(new Set(l.map(m => m.items.map(q => q.n).join())).size, 3, who);
    for (const m of l) { A.equal(m.i, i, who); for (const q of m.items) { A.ok(!prefs.no?.includes(q.n), who); A.ok(q.g > 0); } } if (i === 3) A.ok(l[0].total.p >= 70, `${who} : ${l[0].total.p} g`);
  }
});
test('repas habituels : le plus fréquent d’abord, sans ceux d’il y a longtemps', () => {
  const q = (...n) => n.map(n => ({ n })), sets = { '2026-12-200': q('Skyr', 'Avoine'), '2026-12-210': q('Avoine', 'Skyr'), '2026-12-230': q('Pain', 'Œufs'), '2026-12-231': q('Riz'), '2026-10-010': q('Crêpe'), '2026-12-240': q('Tarte') };
  A.deepEqual(C.usual(sets, 0, T).map(q => [q.k, q.n]), [['2026-12-210', 2], ['2026-12-230', 1]]); A.deepEqual(C.usual(sets, 1, T).map(q => q.k), ['2026-12-231']); A.deepEqual(C.usual({}, 0, T), []);
});
test('bilan de la semaine : une seule chose à changer, et aucune sur une semaine vide', () => {
  const t = { kcal: 2200, p: 160, goal: 'seche' }, from = '2026-12-14', on = '2026-12-24', eat = (kcal, p, a = 0) => Object.fromEntries([0, 1, 2, 3, 4].map(i => [C.addDays(from, i), { kcal, p, n: 4, alcool: a }])), L = n => [0, 2, 4, 5].slice(0, n).map(i => session(C.addDays(from, i), 'x')).reverse(), days = { '2026-12-12': { w: 82 }, '2026-12-19': { w: 81.5 } }, f = (e, n = 4, d = days) => C.recap(d, e, L(n), t, 4, from, on);
  const good = f(eat(2200, 160)); A.equal(good.focus, 'go'); A.deepEqual(good.ok, { lift: true, w: true, kcal: true, p: true }); A.deepEqual(good.w, { v: 81.5, by: -.5 }); A.deepEqual([good.lifts, good.goal, good.to], [4, 4, '2026-12-20']);
  A.equal(f(eat(1500, 160)).focus, 'eat'); A.equal(f(eat(2200, 100)).focus, 'p'); A.equal(f(eat(2700, 160)).focus, 'less'); A.equal(f(eat(2700, 160, 450)).focus, 'drink'); A.equal(f(eat(2200, 160), 2).focus, 'lift'); A.equal(f({}).focus, 'note');
  const none = f({}, 0, {}); A.equal(none.any, false); A.deepEqual([none.w, none.ok.w, none.ok.kcal, none.ok.p], [null, null, null, null]);
});
