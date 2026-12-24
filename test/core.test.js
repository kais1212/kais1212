const test = require('node:test'), A = require('node:assert'), zlib = require('node:zlib');
const C = require('../app/core.js');
const rec = (t, v, s, o = {}) => ` <Record type="${t}" sourceName="${o.src || 'Zepp Life'}" device="&lt;&lt;HKDevice&gt;" unit="${o.u || 'kg'}" creationDate="${s}" startDate="${s}" endDate="${o.e || s}" value="${v}"/>\n`;
const Q = 'HKQuantityTypeIdentifier';
const XML = '<?xml version="1.0"?>\n<HealthData>\n' +
  rec(Q + 'BodyMass', 82.4, '2026-12-01 21:00:00 +0100') + rec(Q + 'BodyMass', 81.6, '2026-12-01 07:00:00 +0100') + rec(Q + 'BodyMass', 180, '2026-12-02 07:00:00 +0100', { u: 'lb' }) +
  rec(Q + 'BodyFatPercentage', 0.184, '2026-12-01 07:00:00 +0100', { u: '%' }) +
  rec(Q + 'StepCount', 3000, '2026-12-01 09:00:00 +0100', { src: 'iPhone', u: 'count' }) + rec(Q + 'StepCount', 2000, '2026-12-01 12:00:00 +0100', { src: 'iPhone', u: 'count' }) + rec(Q + 'StepCount', 6000, '2026-12-01 09:00:00 +0100', { src: 'Watch', u: 'count' }) +
  rec('HKCategoryTypeIdentifierSleepAnalysis', 'HKCategoryValueSleepAnalysisAsleepCore', '2026-11-30 23:00:00 +0100', { e: '2026-12-01 06:30:00 +0100' }) + rec('HKCategoryTypeIdentifierSleepAnalysis', 'HKCategoryValueSleepAnalysisInBed', '2026-11-30 22:00:00 +0100', { e: '2026-12-01 07:30:00 +0100' }) +
  rec(Q + 'BodyMass', 90, '2019-01-01 07:00:00 +0100') +
  ' <Workout workoutActivityType="HKWorkoutActivityTypeTraditionalStrengthTraining" duration="62.4" durationUnit="min" startDate="2026-12-01 18:00:00 +0100" endDate="2026-12-01 19:02:00 +0100">\n </Workout>\n</HealthData>';
const WANT = { '2026-12-01': { w: 81.6, bf: 18.4, steps: 6000, sleep: 7.5, lift: 62 }, '2026-12-02': { w: 81.6 } };
function zip(files) {
  const L = [], D = []; let off = 0;
  for (const [n, s, flag = 0] of files) {
    const raw = Buffer.from(s), z = zlib.deflateRawSync(raw), name = Buffer.from(n), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt16LE(name.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(flag, 8); c.writeUInt16LE(8, 10); c.writeUInt32LE(z.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(off, 42);
    L.push(h, name, z); D.push(c, name); off += 30 + name.length + z.length;
  }
  const cd = Buffer.concat(D), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return new Blob([...L, cd, e]);
}
test('Santé : unités, doublons, sommeil, coupures quelconques entre morceaux', () => {
  for (const n of [1, 7, 97, 1e6]) { const p = C.healthParser('2025-01-01'); for (let i = 0; i < XML.length; i += n) p.push(XML.slice(i, i + n)); A.deepEqual(p.end(), WANT); }
});
test('Santé : export .zip, ignore le fichier cda', async () => {
  A.deepEqual(await C.readHealth(zip([['apple_health_export/export_cda.xml', 'x'.repeat(9999)], ['apple_health_export/export.xml', XML]]), '2025-01-01'), WANT);
  await A.rejects(C.readHealth(zip([['a.xml', XML, 1]]), '2025-01-01'), /mot de passe/);
});
test('Zepp Life CSV et raccourci', () => {
  const d = C.parseZepp('time,weight,height,bmi,fatRate,bodyWaterRate,boneMass,metabolism,muscleRate,visceralFat\n2026-12-01 11:00:00+0000,81.65,180,25.2,18.4,55,3.2,1800,63.1,8\n2026-12-02 11:00:00+0000,81.2,180,null,null,null,null,null,null,null', '2025-01-01');
  A.deepEqual(d, { '2026-12-01': { w: 81.7, bf: 18.4, mm: 63.1, vf: 8 }, '2026-12-02': { w: 81.2 } });
  A.throws(() => C.parseZepp('a,b\n1,2', ''), /BODY/);
  A.deepEqual(C.parseQuick('Poids: 81,2 kg\ngraisse 0,184\npas 9\u202f120\nsommeil 7.2', '2026-12-24'), { '2026-12-24': { w: 81.2, bf: 18.4, steps: 9120, sleep: 7.2 } });
  A.deepEqual(C.parseQuick('bonjour', '2026-12-24'), {});
});
const P = { sex: 'm', age: 30, height: 180, freq: 4, goal: 'auto', equip: 'salle', start: '2026-12-01' };
test('calories : objectif auto, garde-fous et dépense mesurée', () => {
  const T = '2026-12-24', st = { w: 82, bf: 23, steps: 8000, rate: null }, t = C.targets(P, st, {}, T);
  A.equal(t.goal, 'seche'); A.ok(t.kcal > 1900 && t.kcal < 2500, t.kcal); A.ok(Math.abs(t.p * 4 + t.c * 4 + t.f * 9 - t.kcal) < 10);
  A.equal(C.targets({ ...P, age: 16 }, st, {}, T).goal, 'maintien');
  A.equal(C.targets({ ...P, goal: 'seche' }, { ...st, w: 58 }, {}, T).goal, 'maintien');
  const days = {}, eat = {}; for (let i = 1; i <= 28; i++) { const d = C.addDays(T, -i); days[d] = { w: 82 + i * .05 }; eat[d] = 2400; }
  const s2 = C.stats(days, T); A.ok(Math.abs(s2.rate + .35) < .01);
  const m = C.targets(P, { ...s2, bf: 23, steps: 8000 }, eat, T); A.ok(m.measured); A.ok(m.tdee > 2650 && m.tdee < 2800, m.tdee);
});
test('programme : volume et matériel', () => {
  for (const freq of [3, 4, 5]) for (const equip of ['salle', 'halteres', 'corps']) {
    const g = C.program({ ...P, freq, equip }, 'recomp', '2026-12-10'); A.equal(g.sessions.length, freq); A.equal(g.week, 1);
    g.sessions.forEach(s => s.ex.forEach(e => A.ok(e.name)));
    for (const m of ['Pectoraux', 'Dos', 'Quadriceps', 'Ischios et fessiers']) A.ok(g.volume[m] >= 9 && g.volume[m] <= 20, `${freq} ${m} ${g.volume[m]}`);
  }
  A.ok(C.program(P, 'seche', '2026-12-30').deload);
});
test('progression et disques', () => {
  const ex = { lo: 6, hi: 10, inc: 2.5, rir: 2 }, s = (kg, ...r) => ({ sets: r.map(reps => ({ kg, reps })) });
  A.equal(C.nextLoad(ex, [s(80, 10, 10, 10)]).kg, 82.5); A.deepEqual([C.nextLoad(ex, [s(80, 9, 8, 7)]).kg, C.nextLoad(ex, [s(80, 9, 8, 7)]).reps], [80, 8]);
  A.equal(C.nextLoad(ex, [s(80, 5, 5), s(80, 5, 4)]).kg, 76.25); A.equal(C.nextLoad(ex, []).kg, null);
  A.deepEqual(C.plates(102.5), [25, 15, 1.25]); A.deepEqual(C.plates(20), []);
});
test('menus : proches de la cible et exclusions respectées', () => {
  for (const kcal of [1700, 2200, 3000]) for (const pr of [{}, { veg: 1 }, { nolac: 1 }, { veg: 1, nolac: 1 }, { nogluten: 1, exclude: 'saumon, œufs' }]) for (let s = 0; s < 12; s++) {
    const p = 165, f = Math.round(kcal * .27 / 9), t = { kcal, p, f, c: Math.round((kcal - p * 4 - f * 9) / 4) }, m = C.menu(t, pr, s), k = C.total(m.map(x => x.total));
    A.ok(Math.abs(k.kcal / kcal - 1) < .12, `${kcal} ${JSON.stringify(pr)} ${s}: ${k.kcal}`); A.ok(k.p > p * (pr.veg ? .75 : .85), `prot ${k.p}`);
    if (pr.exclude) A.ok(!JSON.stringify(m).match(/Saumon|Œufs/));
  }
});
