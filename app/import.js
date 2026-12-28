// Lecture des exports Apple Santé (.zip ou .xml) et Zepp Life (.zip protégé ou .csv).
// Tout se passe dans le navigateur : aucun fichier n'est envoyé.
const Imports = (() => {
  const C = typeof module !== 'undefined' ? require('./core.js') : Core;
  const fail = (code, message) => Object.assign(Error(message), { code });

  /* ---------- Archives .zip (zip64, AES de WinZip et ancien chiffrement compris) ---------- */
  const view = async (file, a, b) => new DataView(await file.slice(a, b).arrayBuffer());

  async function zipEntries(file) {
    const end = await view(file, Math.max(0, file.size - 65600), file.size);
    let e = end.byteLength - 22;
    while (e >= 0 && end.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw fail('zip', 'Archive .zip incomplète ou illisible. Relance l’export puis réessaie.');
    let size = end.getUint32(e + 12, true), off = end.getUint32(e + 16, true);
    if ((off === 0xffffffff || size === 0xffffffff) && e >= 20 && end.getUint32(e - 20, true) === 0x07064b50) {
      const at = Number(end.getBigUint64(e - 12, true)), big = await view(file, at, at + 56);
      size = Number(big.getBigUint64(40, true)); off = Number(big.getBigUint64(48, true));
    }
    const cd = await view(file, off, off + size), list = [];
    for (let p = 0; p + 46 <= cd.byteLength && cd.getUint32(p, true) === 0x02014b50;) {
      const n = cd.getUint16(p + 28, true), x = cd.getUint16(p + 30, true);
      const f = {
        flag: cd.getUint16(p + 8, true), method: cd.getUint16(p + 10, true), time: cd.getUint16(p + 12, true), crc: cd.getUint32(p + 16, true),
        csize: cd.getUint32(p + 20, true), size: cd.getUint32(p + 24, true), off: cd.getUint32(p + 42, true),
        name: new TextDecoder().decode(new Uint8Array(cd.buffer, p + 46, n))
      };
      for (let q = p + 46 + n; q + 4 <= p + 46 + n + x;) {
        const id = cd.getUint16(q, true), len = cd.getUint16(q + 2, true);
        let r = q + 4;
        if (id === 1) for (const k of ['size', 'csize', 'off']) if (f[k] === 0xffffffff && r + 8 <= q + 4 + len) { f[k] = Number(cd.getBigUint64(r, true)); r += 8; }
        if (id === 0x9901) f.aes = { key: [0, 16, 24, 32][cd.getUint8(r + 4)], method: cd.getUint16(r + 5, true) };
        q += 4 + len;
      }
      list.push(f);
      p += 46 + n + x + cd.getUint16(p + 32, true);
    }
    return list;
  }

  async function raw(file, f) {
    const h = await view(file, f.off, f.off + 30), a = f.off + 30 + h.getUint16(26, true) + h.getUint16(28, true);
    return file.slice(a, a + f.csize);
  }

  const wrong = () => fail('password', 'Mot de passe incorrect.');

  async function decryptAes(b, f, password) { // AES-CTR à compteur petit-boutiste, clés PBKDF2-SHA1
    const s = crypto.subtle, k = f.aes.key, salt = k / 2;
    const base = await s.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    const d = new Uint8Array(await s.deriveBits({ name: 'PBKDF2', hash: 'SHA-1', salt: b.slice(0, salt), iterations: 1000 }, base, (2 * k + 2) * 8));
    if (d[2 * k] !== b[salt] || d[2 * k + 1] !== b[salt + 1]) throw wrong();
    const data = b.slice(salt + 2, b.length - 10), mac = b.slice(b.length - 10);
    const hm = await s.importKey('raw', d.slice(k, 2 * k), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    const sig = new Uint8Array(await s.sign('HMAC', hm, data));
    if (mac.some((x, i) => x !== sig[i])) throw wrong();
    const key = await s.importKey('raw', d.slice(0, k), 'AES-CTR', false, ['encrypt']), out = new Uint8Array(data.length);
    for (let i = 0; i < data.length;) {
      const jobs = [];
      for (let n = 0; n < 512 && i < data.length; n++, i += 16) {
        const at = i, counter = new Uint8Array(16);
        new DataView(counter.buffer).setUint32(0, i / 16 + 1, true);
        jobs.push(s.encrypt({ name: 'AES-CTR', counter, length: 64 }, key, data.slice(i, i + 16)).then(x => out.set(new Uint8Array(x), at)));
      }
      await Promise.all(jobs);
    }
    return out;
  }

  const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  function decryptClassic(b, f, password) { // ancien chiffrement zip (ZipCrypto)
    let k0 = 0x12345678, k1 = 0x23456789, k2 = 0x34567890;
    const crc = (k, x) => (CRC[(k ^ x) & 255] ^ (k >>> 8)) >>> 0;
    const feed = x => { k0 = crc(k0, x); k1 = (Math.imul(k1 + (k0 & 255), 134775813) + 1) >>> 0; k2 = crc(k2, k1 >>> 24); };
    new TextEncoder().encode(password).forEach(feed);
    const out = b.map(x => { const t = (k2 & 0xffff) | 2, y = x ^ ((Math.imul(t, t ^ 1) >>> 8) & 255); feed(y); return y; });
    if (out[11] !== (f.flag & 8 ? f.time >>> 8 : f.crc >>> 24)) throw wrong();
    return out.slice(12);
  }

  function inflate(stream) {
    if (typeof DecompressionStream === 'undefined') throw fail('old', 'iOS trop ancien pour lire un .zip ici (il faut iOS 16.4). Dans Fichiers, touche l’archive pour l’ouvrir, puis choisis le fichier qu’elle contient.');
    return stream.pipeThrough(new DecompressionStream('deflate-raw'));
  }

  async function open(file, f, password) {
    let blob = await raw(file, f), method = f.method;
    if (f.flag & 1) {
      if (!password) throw fail('locked', 'Cette archive est protégée. Entre le mot de passe reçu par e-mail.');
      const b = new Uint8Array(await blob.arrayBuffer());
      if (f.aes) method = f.aes.method;
      blob = new Blob([await (f.aes ? decryptAes : decryptClassic)(b, f, password)]);
    }
    if (method === 0) return blob.stream();
    if (method !== 8) throw fail('zip', 'Compression non prise en charge dans cette archive.');
    return inflate(blob.stream());
  }

  async function text(stream) {
    const rd = stream.getReader(), dec = new TextDecoder(); let out = '';
    for (;;) { const { done, value } = await rd.read(); if (done) return out + dec.decode(); out += dec.decode(value, { stream: true }); }
  }

  /* ---------- Apple Santé ---------- */
  const TYPES = {
    HKQuantityTypeIdentifierBodyMass: 'w', HKQuantityTypeIdentifierBodyFatPercentage: 'bf', HKQuantityTypeIdentifierStepCount: 'steps',
    HKQuantityTypeIdentifierRestingHeartRate: 'rhr', HKQuantityTypeIdentifierHeight: 'height', HKCategoryTypeIdentifierSleepAnalysis: 'sleep'
  };
  const attr = (l, n) => { const a = l.indexOf(` ${n}="`); if (a < 0) return ''; const b = a + n.length + 3; return l.slice(b, l.indexOf('"', b)); };
  const when = s => Date.parse(s.trim().replace(' ', 'T').replace(/\s*([+-]\d\d):?(\d\d)$/, '$1:$2'));
  const hours = list => { // durée couverte par des intervalles qui peuvent se chevaucher
    let sum = 0, end = -Infinity;
    for (const [a, b] of list.sort((x, y) => x[0] - y[0])) if (b > end) { sum += b - Math.max(a, end); end = b; }
    return sum / 36e5;
  };

  // Analyse l'export par morceaux : il pèse souvent plus d'un gigaoctet
  function healthParser(since, today) {
    let tail = '', count = 0, tall = null;
    const point = {}, steps = {}, nights = {}, train = {}, me = {};
    function record(l, at) {
      const a = l.indexOf(' type="', at) + 7, k = TYPES[l.slice(a, l.indexOf('"', a))];
      if (!k) return;
      const start = attr(l, 'startDate'), day = start.slice(0, 10), unit = attr(l, 'unit');
      if (k === 'height') {
        const v = C.num(attr(l, 'value')) * ({ m: 100, ft: 30.48, in: 2.54 }[unit] || 1);
        if (v > 120 && v < 230 && (!tall || start > tall.start)) tall = { start, v: Math.round(v) };
        return;
      }
      if (day < since || day > today) return;
      const src = attr(l, 'sourceName');
      if (k === 'sleep') {
        if (!attr(l, 'value').includes('Asleep')) return;
        const e = attr(l, 'endDate'), t0 = when(start), t1 = when(e);
        if (!(t1 > t0 && t1 - t0 < 16 * 36e5)) return;
        const d = +e.slice(11, 13) >= 18 ? C.addDays(e.slice(0, 10), 1) : e.slice(0, 10); // avant minuit : nuit du lendemain
        ((nights[d] ??= {})[src] ??= []).push([t0, t1]); count++; return;
      }
      let v = C.num(attr(l, 'value'));
      if (v == null) return;
      if (k === 'steps') { const o = (steps[day] ??= {}); o[src] = (o[src] || 0) + v; count++; return; }
      if (k === 'w') v *= { lb: .45359237, g: .001, st: 6.35029318 }[unit] || 1;
      if (k === 'bf' && v <= 1) v *= 100;
      const o = ((point[k] ??= {})[day] ??= { start, v });
      if (start < o.start) { o.start = start; o.v = v; } // première mesure du jour : la plus comparable
      count++;
    }
    function line(l) {
      let i = l.indexOf('<Record ');
      if (i >= 0) return record(l, i);
      if (l.includes('<Workout ')) {
        const day = attr(l, 'startDate').slice(0, 10); if (day < since || day > today) return;
        const min = (C.num(attr(l, 'duration')) || 0) * ({ s: 1 / 60, hr: 60 }[attr(l, 'durationUnit')] || 1);
        const k = /StrengthTraining|CoreTraining/.test(attr(l, 'workoutActivityType')) ? 'lift' : 'cardio', o = (train[day] ??= {});
        o[k] = (o[k] || 0) + min; count++; return;
      }
      if (l.includes('<Me ')) {
        const b = attr(l, 'HKCharacteristicTypeIdentifierDateOfBirth'), s = attr(l, 'HKCharacteristicTypeIdentifierBiologicalSex');
        if (/^\d{4}-\d\d-\d\d/.test(b)) { const age = Math.floor((C.dayNum(today) - C.dayNum(b.slice(0, 10))) / 365.25); if (age >= 14 && age <= 90) me.age = age; }
        if (/Male$/.test(s)) me.sex = 'm'; if (/Female$/.test(s)) me.sex = 'f';
      }
    }
    return {
      push(t) { const a = (tail + t).split('\n'); tail = a.pop(); for (const l of a) line(l); },
      get count() { return count; },
      end() {
        line(tail); tail = '';
        const days = {}, put = (d, k, v) => { (days[d] ??= {})[k] = v; };
        for (const k in point) for (const d in point[k]) put(d, k, k === 'rhr' ? Math.round(point[k][d].v) : C.r1(point[k][d].v));
        // Le téléphone et la montre comptent les mêmes pas et les mêmes nuits : on garde la source la plus complète
        for (const d in steps) put(d, 'steps', Math.round(Math.max(...Object.values(steps[d]))));
        for (const d in nights) { const h = Math.max(...Object.values(nights[d]).map(hours)); if (h >= 1 && d <= today) put(d, 'sleep', C.r1(h)); }
        for (const d in train) for (const k in train[d]) put(d, k, Math.round(train[d][k]));
        if (tall) me.height = tall.v;
        return { days, me };
      }
    };
  }

  /* ---------- Pesées : à qui sont-elles ? ---------- */
  // Une balance familiale mélange parfois les personnes. On suit un poids en remontant le temps : un écart trop grand
  // pour le délai écoulé, ou une autre taille, c'est quelqu'un d'autre. rows : [{ ms, w, h }] du plus récent au plus ancien
  function follow(rows, ref) {
    let { ms, w, h } = ref; const keep = [];
    for (const r of rows) {
      const tol = C.clamp(.06 + Math.abs(ms - r.ms) / 864e5 * .0015, .06, .25);
      if (Math.abs(r.w / w - 1) > tol || (h && r.h && Math.abs(r.h / h - 1) > .025)) continue;
      keep.push(r); ({ ms, w } = r); h = r.h || h;
    }
    return keep;
  }
  function people(rows) { // une liste de pesées par personne, la plus fournie d'abord
    let left = rows; const out = [];
    while (left.length && out.length < 8) { const g = new Set(follow(left, left[0])); out.push([...g]); left = left.filter(r => !g.has(r)); }
    return out.sort((a, b) => b.length - a.length);
  }
  // ref : dernier poids connu { ms, w }, ou null au premier import. build : fabrique le résultat à partir des pesées gardées
  function mine(rows, ref, build) {
    const list = rows.slice().sort((a, b) => b.ms - a.ms), known = ref ? follow(list, ref) : [];
    if (known.length || !list.length) return build(known);
    const all = people(list), main = all.filter((g, i) => !i || g.length >= Math.max(3, all[0].length * .1));
    if (!ref && main.length < 2) return build(main[0]);
    throw Object.assign(fail('who', main.length > 1 ? 'Ce fichier contient les pesées de plusieurs personnes. Laquelle es-tu ?' : 'Ces pesées sont loin de ton poids actuel. Elles sont bien à toi ?'),
      { groups: main.map(g => ({ w: g[0].w, n: g.length })), done: i => build(main[i]) });
  }

  function parseZepp(csv, since, ref) {
    const rows = csv.replace(/^\uFEFF/, '').trim().split(/\r?\n/), sep = (rows[0].match(/;/g) || []).length > 2 ? ';' : rows[0].includes('\t') ? '\t' : ',';
    const cells = r => r.split(sep).map(x => x.trim().replace(/^"|"$/g, ''));
    const h = cells(rows[0]).map(C.norm), col = (...n) => h.findIndex(x => n.includes(x));
    const c = { t: col('time', 'timestamp', 'date'), w: col('weight', 'poids'), h: col('height', 'taille'), bf: col('fatrate', 'bodyfat'), mm: col('musclerate', 'muscle', 'musclemass'), vf: col('visceralfat'), bone: col('bonemass') };
    if (c.t < 0 || c.w < 0) throw fail('content', 'Ce fichier n’est pas celui des pesées. Choisis celui dont le nom commence par BODY (colonnes time, weight, fatRate).');
    const all = [];
    for (const r of rows.slice(1)) {
      const x = cells(r), t = x[c.t] || '';
      const ms = /^\d{10}$/.test(t) ? t * 1000 : /^\d{13}$/.test(t) ? +t : when(t);
      const get = k => { const v = c[k] < 0 ? null : C.num(x[c[k]]); return v > 0 ? v : null; };
      const w = get('w'); if (!Number.isFinite(ms) || !w || w < 25 || w > 350) continue;
      const o = { ms, d: C.iso(new Date(ms)), w, h: get('h') }, bf = get('bf'), mm = get('mm'), vf = get('vf');
      if (bf > 2 && bf < 70) o.bf = bf;
      if (vf) o.vf = vf;
      const kg = C.muscle(w, bf, mm); if (kg) o.mm = kg;
      if (o.d >= since) all.push(o);
    }
    return mine(all, ref, rows => {
      const days = {}, first = {};
      for (const { ms, d, h, ...o } of rows) if (!(first[d] <= ms)) { first[d] = ms; days[d] = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, C.r1(v)])); } // première pesée du jour
      return { kind: 'zepp', me: {}, days, dropped: all.length - rows.length };
    });
  }

  /* ---------- Entrée unique : reconnaît le fichier par son contenu ---------- */
  async function health(stream, size, o) {
    const p = healthParser(o.since, o.today), rd = stream.getReader(), dec = new TextDecoder();
    let got = 0, shown = 0;
    for (;;) {
      const { done, value } = await rd.read(); if (done) break;
      got += value.length; p.push(dec.decode(value, { stream: true }));
      if (got - shown > 4e6) { shown = got; o.onProgress?.(Math.min(1, got / size), p.count); await new Promise(r => setTimeout(r)); }
    }
    const { days, me } = p.end(), rows = Object.keys(days).filter(d => days[d].w).map(d => ({ d, ms: C.dayNum(d) * 864e5, w: days[d].w }));
    return mine(rows, o.ref, keep => {
      const ok = new Set(keep.map(r => r.d));
      for (const { d } of rows) if (!ok.has(d)) { delete days[d].w; delete days[d].bf; if (!Object.keys(days[d]).length) delete days[d]; }
      return { kind: 'sante', days, me, dropped: rows.length - ok.size };
    });
  }

  async function read(file, o) { // o : { since, today, ref, password, onProgress }
    const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
    if (head[0] === 0x50 && head[1] === 0x4b) {
      const list = (await zipEntries(file)).filter(f => !f.name.endsWith('/') && !/(^|\/)(__MACOSX|\.)/.test(f.name));
      const body = list.filter(f => /(^|\/)BODY[^/]*\.csv$/i.test(f.name)).sort((a, b) => b.size - a.size)[0];
      if (body) {
        let csv;
        try { csv = await text(await open(file, body, o.password)); }
        catch (e) { throw e.code ? e : body.flag & 1 ? wrong() : fail('zip', 'Archive abîmée : relance l’export Zepp Life.'); }
        return parseZepp(csv, o.since, o.ref);
      }
      const xml = list.filter(f => /\.xml$/i.test(f.name) && !/cda/i.test(f.name)).sort((a, b) => b.size - a.size)[0];
      if (xml) return health(await open(file, xml, o.password), xml.size, o);
      throw fail('content', 'Cette archive ne contient ni export Santé ni pesées Zepp Life.');
    }
    const start = (await file.slice(0, 300).text()).replace(/^\uFEFF/, '').trimStart();
    if (start[0] === '<') return health(file.stream(), file.size, o);
    if (file.size > 5e7) throw fail('content', 'Fichier non reconnu.');
    return parseZepp(await file.text(), o.since, o.ref);
  }

  /* ---------- Texte collé depuis un Raccourci iPhone ---------- */
  const WORDS = [['bf', /graisse|gras|fat/], ['mm', /muscle|musculaire/], ['w', /poids|weight/], ['steps', /\bpas\b|steps/], ['sleep', /sommeil|sleep/], ['rhr', /repos|cardiaque/]];
  const LIMIT = { w: [25, 350], bf: [2, 70], mm: [10, 150], steps: [0, 1e5], sleep: [0, 20], rhr: [25, 200] };
  function parseQuick(input, today, max = today) { // max : la date du calendrier, en avance d'un jour sur l'app entre minuit et 4 h
    let s = C.norm(input), day = today, from = 0; const o = {};
    s = s.replace(/\b(20\d\d)-(\d\d)-(\d\d)\b/, (_, y, m, d) => { day = `${y}-${m}-${d}`; return ' '; }).replace(/\b(\d\d)\/(\d\d)\/(20\d\d)\b/, (_, d, m, y) => { day = `${y}-${m}-${d}`; return ' '; });
    s = s.replace(/(\d+)\s*h\s*(\d\d)\b/g, (_, h, m) => String(C.r1(+h + m / 60)));
    for (const m of s.matchAll(/\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?/g)) {
      const label = s.slice(from, m.index), k = WORDS.find(([, re]) => re.test(label))?.[0]; from = m.index + m[0].length;
      if (!k || o[k] != null) continue;
      let v = C.num(m[0].replace(/[ \u00a0\u202f]/g, '')); if (k === 'bf' && v < 1) v *= 100;
      if (v >= LIMIT[k][0] && v <= LIMIT[k][1]) o[k] = k === 'steps' || k === 'rhr' ? Math.round(v) : C.r1(v);
    }
    return Object.keys(o).length && day <= max ? { [day]: o } : {};
  }

  /* ---------- E-mails du raccourci « Santé vers Gmail » ---------- */
  // Objet attendu : « Coach muscu poids 81,4 kg 27 déc. 2026 à 08:15 ». La date est celle de la pesée, pas celle de l'e-mail : un vieux poids renvoyé ne passe jamais pour celui du jour
  const MONTHS = ['janv', 'fevr', 'mars', 'avr', 'mai', 'juin', 'juil', 'aout', 'sept', 'oct', 'nov', 'dec'];
  const two = s => s.padStart(2, '0'), real = (d, max = '9') => { try { return C.addDays(d, 0) === d && d <= max; } catch { return false; } };
  const STAMP = /(20\d\d)-(\d\d)-(\d\d)(?:[t ]+(\d\d):(\d\d))?|(\d{1,2})(?:er)? (janv|fevr|mars|avr|mai|juin|juil|aout|sept|oct|nov|dec)[a-z]*\.? (20\d\d)(?:,? (?:a )?(\d{1,2})[:h](\d\d))?/g;
  const stamps = s => [...s.matchAll(STAMP)].map(q => ({ d: q[1] ? `${q[1]}-${q[2]}-${q[3]}` : `${q[8]}-${two(String(MONTHS.indexOf(q[7]) + 1))}-${two(q[6])}`, m: +(q[4] ?? q[9] ?? 0) * 60 + +(q[5] ?? q[10] ?? 0) })); // dates et minutes, dans un texte déjà passé par C.norm
  function parseMails(found, max) { // found : la réponse de Gmail. bare : poids reçus sans date. health : les e-mails complets, à ouvrir
    const o = { n: 0, bare: 0, days: {}, health: [] }, first = {}, mails = [];
    (function walk(q) { if (!q || typeof q !== 'object') return; if (typeof q.subject === 'string') mails.push(q); Object.values(q).forEach(walk); })(found);
    for (const m of mails) {
      if (!/coach\s+muscu/.test(C.norm(m.subject))) continue; o.n++;
      if (/coach\s+muscu\s+sante/.test(C.norm(m.subject))) { const at = stamps(C.norm(m.subject))[0]; if (at && typeof m.id === 'string' && real(at.d, max)) o.health.push({ id: m.id, ...at }); continue; }
      const s = C.norm(`${m.subject} ${typeof m.snippet === 'string' ? m.snippet : ''}`), k = /\bpoids\D{0,12}(\d{2,3}(?:[.,]\d+)?)(?!\d)/.exec(s), w = k && C.r1(C.num(k[1])); if (!k || w < 30 || w > 300) continue;
      const t = s.slice(k.index + k[0].length), a = /\b(\d{1,2})(?:er)?\s+(janv|fevr|mars|avr|mai|juin|juil|aout|sept|oct|nov|dec)[a-z]*\.?\s+(20\d\d)/.exec(t), b = /\b(\d{1,2})\/(\d{1,2})\/(20\d\d)\b/.exec(t), c = /\b(20\d\d)-(\d\d)-(\d\d)/.exec(t);
      const d = a ? `${a[3]}-${two(String(MONTHS.indexOf(a[2]) + 1))}-${two(a[1])}` : b ? `${b[3]}-${two(b[2])}-${two(b[1])}` : c ? c[0] : null; if (!d) { o.bare++; continue; }
      if (!real(d, max)) continue;
      const h = /\b(\d{1,2})[:h](\d\d)\b/.exec(t), at = h ? h[1] * 60 + +h[2] : 1440; if (first[d] <= at) continue; first[d] = at; o.days[d] = { w }; // première pesée du jour, comme pour Zepp Life
    }
    return o;
  }

  // Le corps de l'e-mail complet : pour chaque mesure, « #nom jours », puis des listes de même longueur (@valeur, @debut, @fin, @source), une ligne par échantillon.
  // Mêmes règles que l'export Santé : première mesure du jour, source la plus complète. Le premier jour de la période et les pas du jour de l'envoi sont incomplets : jamais notés
  const KEY = { poids: 'w', gras: 'bf', pas: 'steps', pouls: 'rhr', sommeil: 'sleep' };
  function parseHealth(text, sent) { // sent : { d, m }, la date et l'heure de l'envoi
    const days = {}, put = (d, k, v) => { if (v >= LIMIT[k][0] && v <= LIMIT[k][1]) (days[d] ??= {})[k] = v; };
    text = C.norm(text); if (/#(?:poids|gras|pas|pouls|sommeil)\s\d+\s;/.test(text)) text = text.replace(/\s+/g, ' ').replace(/ ?; ?/g, '\n'); // écrit par l'app Gmail : un « ; » entre chaque ligne, les retours à la ligne ne comptent pas
    for (const [, name, span, body] of text.replace(/[\\\r]/g, '').replace(/[\u00a0\u202f]/g, ' ').matchAll(/#(poids|gras|pas|pouls|sommeil) (\d+)([^#]*)/g)) {
      const k = KEY[name], part = n => new RegExp(`@${n}([^@]*)`).exec(body)?.[1].trim() ?? '', lines = s => s.split('\n').map(q => q.trim()).filter(Boolean), from = stamps(part('debut')), n = from.length;
      let v = lines(part('valeur')), src = lines(part('source')); if (v.length !== n && k !== 'sleep') v = part('valeur').match(/\d+(?:[.,]\d+)?/g) || []; // retours à la ligne perdus en route
      if (!n || v.length !== n || from.some(q => !real(q.d))) continue; if (src.length !== n) src = null; // des listes qui ne se correspondent pas : on ne devine pas
      const age = d => C.gap(d, sent.d), seen = (d, less = 0) => age(d) >= 0 && age(d) < span - less, by = {};
      if (k === 'sleep') {
        const to = stamps(part('fin')), ms = q => C.dayNum(q.d) * 864e5 + q.m * 6e4; if (to.length !== n || to.some(q => !real(q.d))) continue;
        from.forEach((a, i) => { const b = to[i], long = ms(b) - ms(a), d = b.m >= 1080 ? C.addDays(b.d, 1) : b.d; if (/\blit\b|bed|eveil|awake|^[02]$/.test(v[i]) || long <= 0 || long >= 16 * 36e5 || !seen(d, 1) || d === sent.d && sent.m < 300) return; ((by[d] ??= {})[src?.[i] ?? ''] ??= []).push([ms(a), ms(b)]); });
        for (const d in by) { const h = Math.max(...Object.values(by[d]).map(hours)); if (h >= 1) put(d, k, C.r1(h)); }
      } else if (k === 'steps') {
        from.forEach((a, i) => { if (seen(a.d) && a.d < sent.d) (by[a.d] ??= []).push([src?.[i], C.num(v[i]) || 0]); });
        for (const d in by) { const l = by[d], sum = {}; if (l.length > 1 && !src) continue; l.forEach(([s, q]) => sum[s] = (sum[s] || 0) + q); const top = Math.round(Math.max(...Object.values(sum))); if (top) put(d, k, top); }
      } else {
        from.forEach((a, i) => { let q = C.num(v[i]); if (k === 'bf' && q <= 1) q *= 100; if (seen(a.d) && !(by[a.d]?.m <= a.m)) by[a.d] = { m: a.m, v: q }; });
        for (const d in by) put(d, k, k === 'rhr' ? Math.round(by[d].v) : C.r1(by[d].v));
      }
    }
    return days;
  }

  return { read, healthParser, parseZepp, parseQuick, parseMails, parseHealth };
})();
if (typeof module !== 'undefined') module.exports = Imports;
