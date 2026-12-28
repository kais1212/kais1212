const test = require('node:test'), A = require('node:assert'), zlib = require('node:zlib');
const I = require('../app/import.js'), C = require('../app/core.js');
// Données inventées pour les tests : aucune mesure réelle
const O = { since: '2025-01-01', today: '2026-12-24', ref: null }, Q = 'HKQuantityTypeIdentifier', S = 'HKCategoryTypeIdentifierSleepAnalysis', V = 'HKCategoryValueSleepAnalysis';
const rec = (t, v, s, o = {}) => ` <Record type="${t}" sourceName="${o.src || 'Zepp Life'}" device="&lt;&lt;HKDevice&gt;" unit="${o.u || 'kg'}" creationDate="${s}" startDate="${s}" endDate="${o.e || s}" value="${v}"/>\n`;
const XML = '<?xml version="1.0"?>\n<HealthData locale="fr_FR">\n <Me HKCharacteristicTypeIdentifierDateOfBirth="1996-05-02" HKCharacteristicTypeIdentifierBiologicalSex="HKBiologicalSexMale"/>\n' +
  rec(Q + 'Height', 1.8, '2020-01-01 07:00:00 +0100', { u: 'm' }) + rec(Q + 'BodyMass', 82.4, '2026-12-01 21:00:00 +0100') + rec(Q + 'BodyMass', 81.6, '2026-12-01 07:00:00 +0100') + rec(Q + 'BodyMass', 180, '2026-12-02 07:00:00 +0100', { u: 'lb' }) +
  rec(Q + 'BodyFatPercentage', 0.184, '2026-12-01 07:00:00 +0100', { u: '%' }) + rec(Q + 'RestingHeartRate', 56.4, '2026-12-01 07:00:00 +0100', { u: 'count/min' }) +
  rec(Q + 'StepCount', 3000, '2026-12-01 09:00:00 +0100', { src: 'iPhone', u: 'count' }) + rec(Q + 'StepCount', 2000, '2026-12-01 12:00:00 +0100', { src: 'iPhone', u: 'count' }) + rec(Q + 'StepCount', 6000, '2026-12-01 09:00:00 +0100', { src: 'Watch', u: 'count' }) +
  rec(S, V + 'AsleepCore', '2026-11-30 23:00:00 +0100', { e: '2026-12-01 03:00:00 +0100' }) + rec(S, V + 'AsleepDeep', '2026-12-01 02:00:00 +0100', { e: '2026-12-01 06:30:00 +0100' }) + rec(S, V + 'InBed', '2026-11-30 22:00:00 +0100', { e: '2026-12-01 07:30:00 +0100' }) +
  rec(S, V + 'Asleep', '2026-11-30 23:10:00 +0100', { src: 'Mi', e: '2026-12-01 06:00:00 +0100' }) + rec(Q + 'BodyMass', 90, '2019-01-01 07:00:00 +0100') + rec(Q + 'DietaryWater', 200, '2026-12-01 07:00:00 +0100', { u: 'mL' }) +
  ' <Workout workoutActivityType="HKWorkoutActivityTypeTraditionalStrengthTraining" duration="62.4" durationUnit="min" startDate="2026-12-01 18:00:00 +0100" endDate="2026-12-01 19:02:00 +0100">\n </Workout>\n <Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="1800" durationUnit="s" startDate="2026-12-02 18:00:00 +0100" endDate="2026-12-02 18:30:00 +0100">\n </Workout>\n</HealthData>';
const WANT = { '2026-12-01': { w: 81.6, bf: 18.4, rhr: 56, steps: 6000, sleep: 7.5, lift: 62 }, '2026-12-02': { w: 81.6, cardio: 30 } }, ME = { age: 30, sex: 'm', height: 180 };

function zip(files, big) { // archive minimale ; big : tailles et positions écrites au format zip64, comme pour les fichiers de plus de 4 Go
  const L = [], D = []; let off = 0;
  for (const [n, s] of files) {
    const raw = Buffer.from(s), z = zlib.deflateRawSync(raw), name = Buffer.from(n), h = Buffer.alloc(30), c = Buffer.alloc(46), x = Buffer.alloc(big ? 28 : 0);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt16LE(name.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt16LE(name.length, 28); c.writeUInt16LE(x.length, 30);
    c.writeUInt32LE(big ? 0xffffffff : z.length, 20); c.writeUInt32LE(big ? 0xffffffff : raw.length, 24); c.writeUInt32LE(big ? 0xffffffff : off, 42);
    if (big) { x.writeUInt16LE(1, 0); x.writeUInt16LE(24, 2); x.writeBigUInt64LE(BigInt(raw.length), 4); x.writeBigUInt64LE(BigInt(z.length), 12); x.writeBigUInt64LE(BigInt(off), 20); }
    L.push(h, name, z); D.push(c, name, x); off += 30 + name.length + z.length;
  }
  const cd = Buffer.concat(D), e = Buffer.alloc(22), out = [...L, cd]; e.writeUInt32LE(0x06054b50, 0); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(big ? 0xffffffff : off, 16);
  if (big) { const r = Buffer.alloc(56), l = Buffer.alloc(20); r.writeUInt32LE(0x06064b50, 0); r.writeBigUInt64LE(BigInt(cd.length), 40); r.writeBigUInt64LE(BigInt(off), 48); l.writeUInt32LE(0x07064b50, 0); l.writeBigUInt64LE(BigInt(off + cd.length), 8); out.push(r, l); }
  return new Blob([...out, e]);
}

test('Santé : unités, doublons, nuits qui se chevauchent, coupures quelconques entre morceaux', () => {
  for (const n of [1, 7, 97, 1e6]) { const p = I.healthParser(O.since, O.today); for (let i = 0; i < XML.length; i += n) p.push(XML.slice(i, i + n)); A.deepEqual(p.end(), { days: WANT, me: ME }); }
});
test('Santé : export .zip, .zip de plus de 4 Go, .xml seul', async () => {
  const files = [['apple_health_export/export_cda.xml', 'x'.repeat(9999)], ['apple_health_export/export.xml', XML]], ok = { kind: 'sante', days: WANT, me: ME, dropped: 0 };
  A.deepEqual(await I.read(zip(files), O), ok); A.deepEqual(await I.read(zip(files, true), O), ok); A.deepEqual(await I.read(new Blob([XML]), O), ok);
  let last = 0; await I.read(new Blob([XML, ' '.repeat(9e6)]), { ...O, onProgress: k => { A.ok(k >= last && k <= 1); last = k; } }); A.ok(last > .5);
});
test('fichiers refusés avec un message clair', async () => {
  const no = (f, code) => A.rejects(I.read(f, O), e => (A.equal(e.code, code), A.ok(e.message.length > 20), true));
  await no(zip([['photo.jpg', 'x']]), 'content'); await no(new Blob(['PK\x03\x04abc']), 'zip'); await no(new Blob(['a,b\n1,2']), 'content'); await no(zip([['HEARTRATE/HEARTRATE_1.csv', 'time,bpm\n1,2']]), 'content');
  const cut = zip([['a/export.xml', XML]]); await no(cut.slice(0, cut.size - 40), 'zip');
});

const CSV = 'time,weight,height,bmi,fatRate,bodyWaterRate,boneMass,metabolism,muscleRate,visceralFat\n2026-12-01 11:00:00+0000,81.65,180,25.2,18.4,55,3.2,1800,63.1,8\n2026-12-02 11:00:00+0000,81.2,180,null,null,null,null,null,null,null';
const DAYS = { '2026-12-01': { w: 81.7, bf: 18.4, vf: 8, mm: 63.1 }, '2026-12-02': { w: 81.2 } };
test('Zepp Life : colonnes, muscle en kilos ou en pour cent', async () => {
  A.deepEqual((await I.read(new Blob([CSV]), O)).days, DAYS); A.deepEqual((await I.read(new Blob(['\ufeff' + CSV.replace(/,/g, ';').replace(/\n/g, '\r\n')]), O)).days, DAYS);
  near(I.parseZepp(CSV.replace('63.1', '77.3'), O.since, null).days['2026-12-01'].mm, 63.1); A.equal(I.parseZepp(CSV.replace('63.1', '30'), O.since, null).days['2026-12-01'].mm, undefined);
  function near(a, b) { A.ok(Math.abs(a - b) < .11, `${a}`); }
});
// Vraies archives : 7-Zip (AES-256) et zip d'Info-ZIP (ancien chiffrement), mot de passe Ab3dEf9h
const AES = 'UEsDBBQAAAAAAPB2mF0AAAAAAAAAAAAAAAAFAAAAQk9EWS9QSwMEMwABAGMA8HaYXQAAAACmAAAA3QAAAA8ACwBCT0RZL0JPRFlfMS5jc3YBmQcAAgBBRQMIAO3kojEIz3n4aRUJs5oENRQ+9ahhiZKIOMEVEjUJCgXbgMMPiDUdJ8SL+X3qKZ4+fHKY8dff2Z7iGK50148F0CikPmd9LvVdX5HH8ie/2ZJH72lKzZgQSJXWMu0m762kO0vXqDPiW6vdGc8yvoAtV6lglb/3qUmISraa9EuffM7WLqdV6HOtmo+9sLMSMlZfbxNvMF84DakQRltxYshNK/JyEvQFyaVQSwECPwMUAAAAAADwdphdAAAAAAAAAAAAAAAABQAkAAAAAAAAABCA7UEAAAAAQk9EWS8KACAAAAAAAAEAGAAups/RtpPdAQAAAAAAAAAAAAAAAAAAAABQSwECPwMzAAEAYwDwdphdAAAAAKYAAADdAAAADwAvAAAAAAAAACCApIEjAAAAQk9EWS9CT0RZXzEuY3N2CgAgAAAAAAABABgALqbP0baT3QEAAAAAAAAAAAAAAAAAAAAAAZkHAAIAQUUDCABQSwUGAAAAAAIAAgDDAAAAAQEAAAAA';
const OLD = 'UEsDBAoAAAAAAO92mF0AAAAAAAAAAAAAAAAFABwAQk9EWS9VVAkAA2IyLWtiMi1rdXgLAAEEAAAAAAQAAAAAUEsDBBQACQAIAO92mF0e0uDGlwAAAN0AAAAPABwAQk9EWS9CT0RZXzEuY3N2VVQJAANiMi1rYjIta3V4CwABBAAAAAAEAAAAAIZTwptPagQksDfmDpvPH2IeTjmFtDkmLwqZ4pgCmxufnuoCHeVr7M0zsz13lW0QNoMQ7UDBcDc/nxki9U5oPc1wpEIUys0YPrBQg99dcInH5Y95codAt6JV+XlzgkoOI/l3zCqbtglEMnPYgF3BXEw/jQTZ3Doyr8nVTsJ02AFFnEyazQ8dySNEudT4I9NMuwD6CeG+mg9QSwcIHtLgxpcAAADdAAAAUEsBAh4DCgAAAAAA73aYXQAAAAAAAAAAAAAAAAUAGAAAAAAAAAAQAO1BAAAAAEJPRFkvVVQFAANiMi1rdXgLAAEEAAAAAAQAAAAAUEsBAh4DFAAJAAgA73aYXR7S4MaXAAAA3QAAAA8AGAAAAAAAAQAAAKSBPwAAAEJPRFkvQk9EWV8xLmNzdlVUBQADYjIta3V4CwABBAAAAAAEAAAAAFBLBQYAAAAAAgACAKAAAAAvAQAAAAA=';
test('Zepp Life : archives protégées par mot de passe', async () => {
  for (const b64 of [AES, OLD]) {
    const f = new Blob([Buffer.from(b64, 'base64')]), go = password => I.read(f, { ...O, password });
    await A.rejects(go(), { code: 'locked' }); await A.rejects(go('faux'), { code: 'password' }); await A.rejects(go('ab3def9h'), { code: 'password' });
    const r = await go('Ab3dEf9h'); A.equal(r.kind, 'zepp'); A.deepEqual(r.days, DAYS);
  }
});
test('Zepp Life : pesées de plusieurs personnes', () => {
  const row = (d, w, h = 180) => `2026-${d} 11:00:00+0000,${w},${h},25,18,55,3.2,1800,,8`, csv = rows => 'time,weight,height,bmi,fatRate,bodyWaterRate,boneMass,metabolism,muscleRate,visceralFat\n' + rows.join('\n');
  const me = Array.from({ length: 20 }, (_, i) => row('11-' + String(i + 1).padStart(2, '0'), 82 - i * .1)), her = ['11-05', '11-12', '11-21'].map(d => row(d, 58, 165)), ms = d => C.dayNum(d) * 864e5, n = r => Object.keys(r.days).length;
  const both = csv([...me, ...her]);
  let e; try { I.parseZepp(both, O.since, null); } catch (x) { e = x; } A.equal(e.code, 'who'); A.deepEqual(e.groups, [{ w: 80.1, n: 20 }, { w: 58, n: 3 }]); // premier import : demande
  A.deepEqual([n(e.done(0)), e.done(0).dropped, n(e.done(1))], [20, 3, 3]);
  const r = I.parseZepp(both, O.since, { w: 82, ms: ms('2026-10-28') }); A.deepEqual([n(r), r.dropped], [20, 3]); // ensuite : ton dernier poids suffit
  A.deepEqual([n(I.parseZepp(csv([...me, her[2]]), O.since, null)), I.parseZepp(csv([...me, her[2]]), O.since, null).dropped], [20, 1]); // une pesée isolée est écartée sans question
  A.throws(() => I.parseZepp(csv(me), O.since, { w: 60, ms: ms('2026-12-20') }), { code: 'who' }); // aucune ne te ressemble : demande
  const twin = Array.from({ length: 6 }, (_, i) => row('11-' + String(i + 1).padStart(2, '0'), 81, 168)); A.throws(() => I.parseZepp(csv([...me, ...twin.map(x => x.replace(' 11:', ' 12:'))]), O.since, null), { code: 'who' }); // même poids, autre taille
  const cut = Array.from({ length: 12 }, (_, i) => row(String(i + 1).padStart(2, '0') + '-01', 100 - i * 2)); A.equal(n(I.parseZepp(csv(cut), O.since, null)), 12); // −22 kg en un an : une seule personne
});
test('pesées reçues par e-mail depuis le raccourci', () => {
  const T = O.today, m = (subject, snippet = 'ok') => ({ id: 'a', subject, snippet, sender: 'x@example.com' }), q = (...l) => I.parseMails({ threads: l.map(s => ({ id: 't', messageCount: 1, messages: [typeof s === 'string' ? m(s) : s] })) }, T);
  A.deepEqual(q('Coach muscu poids 81,4 kg 20 déc. 2026 à 08:15'), { n: 1, bare: 0, days: { '2026-12-20': { w: 81.4 } }, health: [] });
  for (const d of ['1 déc. 2026 à 08:15', '1er décembre 2026', '01/12/2026 08:15', '2026-12-01T08:15:00+01:00', '1 déc. 2026, 08:15']) A.deepEqual(q(`Coach muscu poids 81.4000015258789 ${d}`).days, { '2026-12-01': { w: 81.4 } }, d); // tous les formats de date de l'iPhone
  A.deepEqual(q('Coach muscu poids 90 kg 15 août 2026 à 7:05', 'Coach muscu poids 89,5\u202fkg 3 févr. 2026 à 07:05').days, { '2026-08-15': { w: 90 }, '2026-02-03': { w: 89.5 } });
  A.deepEqual(q(m('Coach muscu', 'Poids : 81,4 kg 20 déc. 2026 à 08:15 Envoyé de mon iPhone')).days, { '2026-12-20': { w: 81.4 } }); // dans le message plutôt que dans l'objet
  A.deepEqual(q('Coach muscu poids 82 kg 20 déc. 2026 à 19:40', 'Coach muscu poids 81 kg 20 déc. 2026 à 07:10', 'Coach muscu poids 81,6 kg 20 déc. 2026 à 12:00').days, { '2026-12-20': { w: 81 } }); // la première du jour
  A.deepEqual(q('Coach muscu poids 81,4 kg', 'Coach muscu poids', 'Coach muscu poids 81,427 déc. 2026'), { n: 3, bare: 2, days: {}, health: [] }); // sans date : jamais attribué au jour de l'e-mail
  A.deepEqual(q('Poids 80 kg 20 déc. 2026', 'Re: ton abonnement', 'Coach muscu poids 8140 kg 20 déc. 2026', 'Coach muscu poids 12 kg 20 déc. 2026', 'Coach muscu poids 81 kg 31 févr. 2026', 'Coach muscu poids 81 kg 20 déc. 2027').days, {}); // autre objet, valeur ou date impossible, demain
  for (const x of [{}, null, undefined, 'x', { threads: null }, { threads: [{ messages: [{ subject: 4 }] }] }]) A.deepEqual(I.parseMails(x, T), { n: 0, bare: 0, days: {}, health: [] });
});
// Le corps d'un e-mail, comme l'écrit le raccourci : valeur, début, puis fin (sommeil) et source si elles sont là
const mail = o => ['poids', 'gras', 'pas', 'pouls', 'sommeil'].map(k => { const l = o[k] || [], f = k === 'sommeil' ? ['valeur', 'debut', 'fin', 'source'] : ['valeur', 'debut', 'source']; return `#${k} ${k === 'sommeil' ? 3 : 4}\n${f.map((n, i) => `@${n}\n${l.map(q => q[i] ?? '').filter(q => q !== '').join('\n')}\n`).join('')}`; }).join('') + '#fin';
test('e-mail complet du raccourci : mêmes règles que l’export Santé, jamais un jour incomplet', () => {
  const T = O.today, sent = { d: T, m: 495 }, day = n => C.addDays(T, -n), H = (o, s = sent) => I.parseHealth(mail(o), s); // T : le 24, envoyé à 8 h 15
  const all = { poids: [[81.4, day(0) + ' 08:10'], [82.9, day(1) + ' 21:00'], ['81,6', day(1) + ' 07:00']], gras: [[0.184, day(0) + ' 08:10'], ['18,9', day(1) + ' 07:00']], pas: [[512, day(0) + ' 00:00'], ['8 240', day(1) + ' 00:00'], [10321.6, day(2) + ' 00:00'], [900, day(4) + ' 09:00']], pouls: [[57.6, day(0) + ' 07:00'], [61, day(0) + ' 08:00']], sommeil: [['Core', day(1) + ' 23:30', day(0) + ' 03:00', 'Montre'], ['Paradoxal', day(0) + ' 02:30', day(0) + ' 06:30', 'Montre'], ['Éveillé', day(0) + ' 06:30', day(0) + ' 07:30', 'Montre'], ['Au lit', day(1) + ' 22:00', day(0) + ' 07:30', 'iPhone'], ['Asleep', day(1) + ' 23:40', day(0) + ' 05:00', 'iPhone']] };
  A.deepEqual(H(all), { [day(0)]: { w: 81.4, bf: 18.4, rhr: 58, sleep: 7 }, [day(1)]: { w: 81.6, bf: 18.9, steps: 8240 }, [day(2)]: { steps: 10322 } });
  A.deepEqual(I.parseHealth(mail(all).replace(/\n/g, ' '), sent)[day(0)].w, 81.4); // retours à la ligne perdus
  const gmail = mail(all).replace(/\n/g, ' ; '), wrap = gmail.replace(/(.{1,72})(\s|$)/g, '$1\r\n'), want = H(all); // envoyé par l'app Gmail : « ; » entre les lignes, puis lignes coupées n'importe où
  A.ok(wrap.split('\r\n').length > 5); for (const x of [gmail, wrap, gmail.replace(/ ; /g, ' ;\n'), gmail.replace(/ /g, '\u00a0'), wrap + '\r\nEnvoyé de mon iPhone ; 80 kg']) A.deepEqual(I.parseHealth(x, sent), want);
  A.deepEqual(H({ pas: [[3000, day(1) + ' 09:00', 'iPhone'], [2000, day(1) + ' 12:00', 'iPhone'], [6000, day(1) + ' 09:00', 'Montre']] }), { [day(1)]: { steps: 6000 } }); // iPhone et montre : jamais additionnés
  A.deepEqual(H({ pas: [[3000, day(1) + ' 09:00'], [2000, day(1) + ' 12:00']] }), {}); // sans la source, impossible de savoir s'ils se répètent
  A.deepEqual(H({ poids: [[81.4, '24 déc. 2026 à 08:10'], [81.6, '1er déc. 2026 à 08:10']] }), { [T]: { w: 81.4 } }); // date écrite à la française, et mesure trop vieille
  A.deepEqual(H({ sommeil: [['Endormi', day(3) + ' 23:00', day(2) + ' 07:00'], ['Endormi', day(1) + ' 23:00', day(0) + ' 02:00']] }, { d: T, m: 150 }), {}); // première nuit coupée par la période, et nuit pas finie
  A.deepEqual(H({ poids: [[8140, day(0) + ' 08:10']], gras: [[0, day(0) + ' 08:10']], pas: [[0, day(1) + ' 00:00']], pouls: [[12, day(0) + ' 07:00']] }), {});
  for (const x of ['', 'ok', null, undefined, '#poids 4', '#poids 4\n@valeur\n81\n@debut\n', '#poids 4\n@valeur\n81\n82\n@debut\n2026-12-24 08:00', '#pas 4\n@valeur\n9000\n@debut\n2026-13-45 00:00', '#sommeil 3\n@valeur\nCore\n@debut\n2026-12-23 23:00\n@fin\n']) A.deepEqual(I.parseHealth(x, sent), {}, String(x));
  const found = subject => I.parseMails({ threads: [{ messages: [{ id: 'k', subject, snippet: '#poids 4' }] }] }, T); A.deepEqual(found('Coach muscu sante 2026-12-24 08:15'), { n: 1, bare: 0, days: {}, health: [{ id: 'k', d: T, m: 495 }] }); A.equal(found('Coach muscu Santé 24 déc. 2026 à 08:15').health[0].m, 495); for (const s of ['Coach muscu sante', 'Coach muscu sante 2026-12-25 08:15', 'Coach muscu sante 2026-02-31 08:15']) A.deepEqual(found(s).health, [], s);
});
test('programme Google : ce que le raccourci envoie arrive dans Gmail, et l’app le lit', () => {
  const box = [], jour = 864e5, fil = (subject, body, age = 0, dossier = '') => { const t = { id: 'f' + box.length, subject, body, date: Date.now() - age * jour, at: 'archivé', dossier, getId: () => t.id, getFirstMessageSubject: () => t.subject, getLastMessageDate: () => new Date(t.date), getMessages: () => [{ getPlainBody: () => t.body }], addLabel(l) { t.dossier = l.nom; }, moveToTrash() { t.at = 'corbeille'; } }; box.push(t); return t; };
  const q = [], dossiers = [], b64 = (t, c) => Buffer.from(t, c ? 'utf8' : 'latin1').toString('base64'), web = t => b64(t).replace(/\+/g, '-').replace(/\//g, '_'); let panne = false, tenu = 0, dit = {};
  const ctx = { console: { error() {} }, LockService: { getScriptLock: () => ({ waitLock() { A.equal(tenu++, 0); }, releaseLock() { tenu--; } }) }, Utilities: { Charset: { UTF_8: 'u' }, base64Encode: b64, base64EncodeWebSafe: web }, Session: { getEffectiveUser: () => ({ getEmail: () => 'moi@example.com' }) }, ContentService: { createTextOutput: t => t },
    Gmail: { Users: { Labels: { list: () => 1 }, Messages: { insert: (r, moi) => { A.equal(moi, 'me'); A.deepEqual(Object.keys(r), ['raw']); const [h, c] = Buffer.from(r.raw, 'base64url').toString('latin1').split('\r\n\r\n'); dit = Object.fromEntries(h.split('\r\n').map(l => l.split(/: (.*)/))); A.ok(c.split('\r\n').every(l => l.length <= 76)); return { threadId: fil(dit.Subject, Buffer.from(c, 'base64').toString('utf8')).id }; } } } },
    GmailApp: { getThreadById: id => box.find(t => t.id === id), getUserLabelByName: n => dossiers.find(d => d.nom === n) || null, createLabel: nom => { const d = { nom, getThreads: (i, n) => box.filter(t => t.dossier === nom && t.at !== 'corbeille').sort((a, b) => b.date - a.date || b.id.slice(1) - a.id.slice(1)).slice(i, i + n) }; dossiers.push(d); return d; }, search: x => { q.push(x); if (panne) throw Error('Gmail'); return box.filter(t => t.at !== 'corbeille' && /coach muscu sante/i.test(t.subject)); } } };
  require('vm').runInNewContext(require('fs').readFileSync(__dirname + '/../raccourci/google.gs', 'utf8'), ctx);
  const T = O.today, hier = C.addDays(T, -1), post = o => ctx.doPost({ postData: { contents: JSON.stringify(o) } }), un = b => mail(b).replace(/\n/g, ' ; '), nuit = [['Réveillé', T + ' 01:00', T + ' 01:10'], ['Lent', T + ' 01:10', T + ' 08:10']], mesure = (w, pas) => un({ poids: [[w, T + ' 08:10']], pas: [[pas, T + ' 00:01'], [8240, hier + ' 00:04']], sommeil: nuit }), texte = mesure(81.4, 100);
  const autres = [fil('Facture', '', 30), fil('Re: Coach muscu sante', '', 30), fil('Coach muscu sante ' + T + ' 07:00 à relire', '', 30)], vieux = fil('Coach muscu sante ' + T + ' 07:00', '', 7.1), veille = fil('Coach muscu sante ' + T + ' 07:01', texte, 6.9), n = box.length, neufs = () => box.length - n;
  A.equal(post({ date: T + ' 08:15', texte }), 'Mesures envoyées'); const neuf = box.at(-1); A.deepEqual([dit.From, dit.To], ['moi@example.com', 'moi@example.com']); A.match(q[0], /^from:me /); A.deepEqual([vieux.at, veille.at, neuf.at, neuf.dossier], ['corbeille', 'archivé', 'archivé', 'Coach']); // une semaine passée
  const h = I.parseMails({ threads: [{ messages: [{ id: 'g', subject: neuf.subject, snippet: '' }] }] }, T).health; A.deepEqual(h, [{ id: 'g', d: T, m: 495 }]);
  A.equal(neuf.body, texte); A.deepEqual(I.parseHealth(neuf.body, h[0]), { [T]: { w: 81.4, sleep: 7 }, [hier]: { steps: 8240 } });
  for (const pas of [100, 160, 230]) A.equal(post({ date: T + ' 08:16', texte: mesure(81.4, pas) }), 'Déjà envoyé'); A.equal(neufs(), 1); // Zepp Life refermée plusieurs fois de suite : un seul e-mail
  neuf.body = neuf.body.replace(/(.{1,72})(\s|$)/g, '$1\r\n'); A.equal(post({ date: T + ' 08:17', texte }), 'Déjà envoyé'); // relu avec des lignes coupées
  A.equal(post({ date: T + ' 08:20', texte: mesure(81.6, 230) }), 'Mesures envoyées'); A.equal(neufs(), 2); // une vraie pesée passe toujours
  box.at(-1).date -= 61 * 6e4; A.equal(post({ date: T + ' 09:25', texte: mesure(81.6, 900) }), 'Mesures envoyées'); A.equal(neufs(), 3);
  for (const o of [{ date: 'x', texte }, { date: T + ' 08:15', texte: 'bonjour' }, { date: T + ' 08:15' }]) A.equal(post(o), 'Mesures illisibles'); A.equal(post({ date: T + ' 08:16', texte: un({}) }), 'Aucune mesure reçue'); A.equal(neufs(), 3);
  panne = true; veille.date -= jour; A.equal(post({ date: T + ' 10:00', texte }), 'Mesures envoyées'); A.equal(veille.at, 'archivé'); panne = false; // ménage raté : refait la fois d'après
  post({ date: T + ' 10:05', texte: mesure(81.2, 5) }); A.equal(veille.at, 'corbeille'); A.equal(dossiers.length, 1); A.equal(tenu, 0); A.ok(autres.every(t => t.at === 'archivé' && !t.dossier)); A.match(ctx.doGet(), /prêt/); delete ctx.Gmail; A.throws(ctx.doGet);
});
test('texte collé depuis un Raccourci', () => {
  const T = O.today, q = s => I.parseQuick(s, T);
  A.deepEqual(q('Poids: 81,2 kg\ngraisse 0,184\npas 9\u202f120\nsommeil 7.2'), { [T]: { w: 81.2, bf: 18.4, steps: 9120, sleep: 7.2 } });
  A.deepEqual(q('Masse grasse 18,4 %\nMasse musculaire 63,1'), { [T]: { bf: 18.4, mm: 63.1 } }); A.deepEqual(q('poids 81.2 masse grasse 18.4 pas 9 120'), { [T]: { w: 81.2, bf: 18.4, steps: 9120 } });
  A.deepEqual(q('2026-12-20 poids 80'), { '2026-12-20': { w: 80 } }); A.deepEqual(q('20/12/2026\npoids 80'), { '2026-12-20': { w: 80 } }); A.deepEqual(q('sommeil 7h30'), { [T]: { sleep: 7.5 } });
  A.deepEqual(q('bonjour'), {}); A.deepEqual(q('poids 812'), {}); A.deepEqual(q('2027-01-01 poids 80'), {});
});
