// Logique pure (sans DOM) : import Santé / Zepp Life, nutrition, programme.
const Core = (() => {
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dayNum = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
  const addDays = (s, n) => new Date((dayNum(s) + n) * 864e5).toISOString().slice(0, 10);
  const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const r1 = v => Math.round(v * 10) / 10;
  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  /* ---------- Import Apple Santé (export.xml, lu par morceaux) ---------- */
  const TYPES = {
    HKQuantityTypeIdentifierBodyMass: 'w', HKQuantityTypeIdentifierBodyFatPercentage: 'bf',
    HKQuantityTypeIdentifierLeanBodyMass: 'lean', HKQuantityTypeIdentifierStepCount: 'steps',
    HKQuantityTypeIdentifierActiveEnergyBurned: 'act', HKQuantityTypeIdentifierRestingHeartRate: 'rhr',
    HKCategoryTypeIdentifierSleepAnalysis: 'sleep'
  };
  const STRENGTH = /StrengthTraining|CoreTraining/;
  const when = s => Date.parse(s.replace(/^(\S+) (\S+) ([+-]\d\d)(\d\d)$/, '$1T$2$3:$4'));

  function healthParser(since) {
    let tail = '', count = 0;
    const point = {}, sums = {}, train = {};
    const sum = (k, day, src, v) => { const o = ((sums[k] ??= {})[day] ??= {}); o[src] = (o[src] || 0) + v; };
    function line(l) {
      const rec = l.indexOf('<Record '), wk = rec < 0 ? l.indexOf('<Workout ') : -1;
      if (rec < 0 && wk < 0) return;
      const at = n => { const m = l.match(new RegExp(`\\s${n}="([^"]*)"`)); return m ? m[1] : ''; };
      const start = at('startDate'), day = start.slice(0, 10);
      if (!/^\d{4}-\d\d-\d\d$/.test(day) || day < since) return;
      if (wk >= 0) {
        let min = num(at('duration')) || 0;
        if (at('durationUnit') === 's') min /= 60; if (at('durationUnit') === 'hr') min *= 60;
        const kind = STRENGTH.test(at('workoutActivityType')) ? 'lift' : 'cardio';
        const o = (train[day] ??= {}); o[kind] = (o[kind] || 0) + min; count++; return;
      }
      const k = TYPES[at('type')]; if (!k) return;
      const src = at('sourceName');
      if (k === 'sleep') {
        if (!at('value').includes('Asleep')) return;
        const h = (when(at('endDate')) - when(start)) / 36e5;
        if (h > 0 && h < 16) { sum('sleep', at('endDate').slice(0, 10), src, h); count++; }
        return;
      }
      let v = num(at('value')); if (v == null) return;
      const unit = at('unit');
      if ((k === 'w' || k === 'lean') && unit === 'lb') v *= .45359237;
      if ((k === 'w' || k === 'lean') && unit === 'g') v /= 1000;
      if (k === 'act' && unit === 'kJ') v /= 4.184;
      if (k === 'bf' && v <= 1) v *= 100;
      count++;
      if (k === 'steps' || k === 'act') return sum(k, day, src, v);
      const o = ((point[k] ??= {})[day] ??= { s: start, v });
      if (start < o.s) { o.s = start; o.v = v; } // première mesure du jour : la plus comparable
    }
    return {
      push(txt) { const a = (tail + txt).split('\n'); tail = a.pop(); a.forEach(line); },
      get count() { return count; },
      end() {
        line(tail); tail = '';
        const days = {}, put = (d, k, v) => { (days[d] ??= {})[k] = v; };
        for (const k in point) for (const d in point[k]) put(d, k, r1(point[k][d].v));
        // iPhone et montre comptent les mêmes pas : on garde la source la plus complète du jour
        for (const k in sums) for (const d in sums[k]) { const v = Math.max(...Object.values(sums[k][d])); put(d, k, k === 'sleep' ? r1(v) : Math.round(v)); }
        for (const d in train) for (const k in train[d]) put(d, k, Math.round(train[d][k]));
        return days;
      }
    };
  }

  // Ouvre un .zip sans bibliothèque et renvoie le flux du plus gros XML (export Santé)
  async function xmlStream(file) {
    const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
    if (!(head[0] === 0x50 && head[1] === 0x4b)) return { stream: file.stream(), size: file.size };
    const from = Math.max(0, file.size - 66000), end = new DataView(await file.slice(from).arrayBuffer());
    let e = end.byteLength - 22; while (e >= 0 && end.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw Error('Archive .zip illisible.');
    const cdSize = end.getUint32(e + 12, true), cdOff = end.getUint32(e + 16, true);
    if (cdOff === 0xffffffff) throw Error('Archive trop grande : décompresse-la dans Fichiers puis choisis le fichier .xml.');
    const cd = new DataView(await file.slice(cdOff, cdOff + cdSize).arrayBuffer());
    let best = null;
    for (let p = 0; p + 46 <= cd.byteLength && cd.getUint32(p, true) === 0x02014b50;) {
      const nl = cd.getUint16(p + 28, true);
      const f = { flag: cd.getUint16(p + 8, true), method: cd.getUint16(p + 10, true), csize: cd.getUint32(p + 20, true), size: cd.getUint32(p + 24, true), off: cd.getUint32(p + 42, true),
        name: new TextDecoder().decode(new Uint8Array(cd.buffer, p + 46, nl)) };
      if (/\.xml$/i.test(f.name) && !/cda/i.test(f.name) && (!best || f.size > best.size)) best = f;
      p += 46 + nl + cd.getUint16(p + 30, true) + cd.getUint16(p + 32, true);
    }
    if (!best) throw Error('Aucun fichier Santé (.xml) dans cette archive.');
    if (best.flag & 1) throw Error('Archive protégée par mot de passe : ouvre-la d’abord dans Fichiers.');
    const lh = new DataView(await file.slice(best.off, best.off + 30).arrayBuffer());
    const a = best.off + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    const raw = file.slice(a, a + best.csize).stream();
    if (best.method === 0) return { stream: raw, size: best.size };
    if (typeof DecompressionStream === 'undefined') throw Error('Navigateur trop ancien : décompresse le .zip dans Fichiers puis choisis le .xml.');
    return { stream: raw.pipeThrough(new DecompressionStream('deflate-raw')), size: best.size };
  }

  async function readHealth(file, since, onProgress = () => {}) {
    const { stream, size } = await xmlStream(file), p = healthParser(since), dec = new TextDecoder(), rd = stream.getReader();
    let got = 0, last = 0;
    for (;;) {
      const { done, value } = await rd.read(); if (done) break;
      got += value.length; p.push(dec.decode(value, { stream: true }));
      if (got - last > 4e6) { last = got; onProgress(got / size, p.count); await new Promise(r => setTimeout(r)); }
    }
    return p.end();
  }

  /* ---------- Import Zepp Life (CSV BODY) ---------- */
  function parseZepp(text, since) {
    const rows = text.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    const sep = rows[0].includes(';') ? ';' : ',', cells = r => r.split(sep).map(c => c.trim().replace(/^"|"$/g, ''));
    const h = cells(rows[0]).map(norm), col = (...n) => h.findIndex(x => n.includes(x));
    const c = { t: col('time', 'timestamp', 'date'), w: col('weight', 'poids'), bf: col('fatrate', 'bodyfat'), mm: col('musclerate', 'muscle', 'musclemass'), vf: col('visceralfat') };
    if (c.t < 0 || c.w < 0) throw Error('CSV non reconnu : il faut le fichier BODY de Zepp Life (colonnes time et weight).');
    const days = {}, seen = {};
    for (const r of rows.slice(1)) {
      const x = cells(r); let t = x[c.t] || '';
      const ms = /^\d{10}$/.test(t) ? t * 1000 : /[+-]\d{4}$/.test(t) ? when(t.replace(/\s*([+-]\d{4})$/, ' $1')) : Date.parse(t.replace(' ', 'T'));
      if (!Number.isFinite(ms)) continue;
      const d = iso(new Date(ms)); if (d < since || (seen[d] && seen[d] <= ms)) continue;
      const w = num(x[c.w]); if (!w || w < 25 || w > 350) continue;
      seen[d] = ms; const o = days[d] = { w: r1(w) };
      for (const k of ['bf', 'mm', 'vf']) { const v = c[k] < 0 ? null : num(x[c[k]]); if (v > 0) o[k] = r1(v); }
    }
    return days;
  }

  // Texte collé depuis un Raccourci iOS : « poids 81,2 / graisse 18,4 / pas 9000 / sommeil 7,2 »
  function parseQuick(text, today) {
    const o = {}, keys = { poids: 'w', graisse: 'bf', muscle: 'mm', pas: 'steps', sommeil: 'sleep', actives: 'act', repos: 'rhr' };
    const lim = { w: [25, 350], bf: [2, 70], mm: [10, 150], steps: [0, 1e5], sleep: [0, 20], act: [0, 1e4], rhr: [25, 200] };
    let d = today; const m = text.match(/\b(20\d\d-\d\d-\d\d)\b/); if (m) d = m[1];
    for (const x of norm(text).matchAll(/([a-z]+)[^\d\n]*?(\d[\d\u202f\u00a0]*(?:[.,]\d+)?)/g)) {
      const k = keys[x[1]]; if (!k) continue;
      let v = num(x[2].replace(/[\u202f\u00a0]/g, '')); if (k === 'bf' && v < 1) v *= 100;
      if (v >= lim[k][0] && v <= lim[k][1]) o[k] = k === 'steps' || k === 'act' ? Math.round(v) : r1(v);
    }
    return Object.keys(o).length ? { [d]: o } : {};
  }

  /* ---------- Tendances ---------- */
  const series = (days, k, from, to) => Object.keys(days).filter(d => days[d][k] != null && d >= from && d <= to).sort().map(d => ({ d, v: days[d][k] }));
  function slope(pts) { // unité par jour
    if (pts.length < 2) return 0;
    const x = pts.map(p => dayNum(p.d)), mx = mean(x), my = mean(pts.map(p => p.v));
    const den = x.reduce((s, a) => s + (a - mx) ** 2, 0);
    return den ? pts.reduce((s, p, i) => s + (x[i] - mx) * (p.v - my), 0) / den : 0;
  }
  function stats(days, today) {
    const near = (k, n) => mean(series(days, k, addDays(today, -n + 1), today).map(p => p.v));
    const last = k => { const s = series(days, k, '0000', today); return s.length ? s[s.length - 1] : null; };
    const w28 = series(days, 'w', addDays(today, -27), today);
    const span = w28.length ? dayNum(w28[w28.length - 1].d) - dayNum(w28[0].d) : 0;
    const comp = (() => { // masse grasse / maigre : 1re semaine contre dernière semaine, sur 8 semaines
      const p = Object.keys(days).filter(d => d > addDays(today, -56) && d <= today && days[d].w && days[d].bf).sort();
      if (p.length < 4 || dayNum(p[p.length - 1]) - dayNum(p[0]) < 21) return null;
      const a = p.filter(d => d < addDays(p[0], 7)), b = p.filter(d => d > addDays(p[p.length - 1], -7));
      const f = l => mean(l.map(d => days[d].w * days[d].bf / 100)), m = l => mean(l.map(d => days[d].w * (1 - days[d].bf / 100)));
      return { fat: r1(f(b) - f(a)), lean: r1(m(b) - m(a)), days: dayNum(p[p.length - 1]) - dayNum(p[0]) };
    })();
    return {
      w: near('w', 7) ?? last('w')?.v ?? null, bf: near('bf', 14) ?? last('bf')?.v ?? null, mm: last('mm')?.v ?? null,
      steps: near('steps', 14), sleep: near('sleep', 7), rhr: near('rhr', 14),
      rate: w28.length >= 6 && span >= 14 ? slope(w28) * 7 : null, comp
    };
  }

  /* ---------- Calories et macros ---------- */
  function suggestGoal(p, st) {
    if (st.bf == null) return 'recomp';
    const x = p.sex === 'f' ? 8 : 0;
    return st.bf > 20 + x ? 'seche' : st.bf < 13 + x ? 'masse' : 'recomp';
  }
  function targets(p, st, intake = {}, today) {
    const w = st.w; if (!w || !p.height || !p.age) return null;
    const bmr = st.bf != null ? 370 + 21.6 * w * (1 - st.bf / 100) : 10 * w + 6.25 * p.height - 5 * p.age + (p.sex === 'f' ? -161 : 5);
    const steps = st.steps ?? 6000;
    const formula = bmr * 1.2 + Math.max(0, steps - 2000) * .0005 * w + p.freq * 4.5 * w / 7;
    let tdee = formula, measured = false;
    const from = addDays(today, -28);
    const logged = Object.keys(intake).filter(d => d >= from && d < today && intake[d] > bmr * .6);
    if (st.rate != null && logged.length >= 12) {
      const real = mean(logged.map(d => intake[d])) - st.rate / 7 * 7700;
      tdee = .35 * formula + .65 * clamp(real, formula * .75, formula * 1.25); measured = true;
    }
    let goal = p.goal === 'auto' ? suggestGoal(p, st) : p.goal, note = '';
    const bmi = w / (p.height / 100) ** 2;
    if ((goal === 'seche' || goal === 'recomp') && (p.age < 18 || bmi < 18.5)) {
      goal = 'maintien'; note = p.age < 18 ? 'Pas de déficit calorique avant 18 ans : objectif ramené au maintien.' : 'Ton IMC est déjà bas : pas de déficit, objectif ramené au maintien.';
    }
    const mult = { seche: .8, recomp: .92, maintien: 1, masse: 1.08 }[goal];
    let kcal = tdee * mult;
    if (goal === 'seche') kcal = Math.max(kcal, tdee - w * .0075 * 7700 / 7);
    kcal = Math.max(kcal, bmr, p.sex === 'f' ? 1300 : 1600);
    kcal = Math.round(kcal / 10) * 10;
    const ref = Math.min(w, 27 * (p.height / 100) ** 2); // évite des protéines excessives en cas de surpoids
    const prot = Math.round(ref * (goal === 'seche' ? 2.2 : goal === 'recomp' ? 2.1 : 1.8));
    const fat = Math.round(Math.max(ref * .7, kcal * .26 / 9));
    const carb = Math.max(50, Math.round((kcal - prot * 4 - fat * 9) / 4));
    return { kcal, p: prot, c: carb, f: fat, tdee: Math.round(tdee / 10) * 10, bmr: Math.round(bmr), goal, measured, logged: logged.length, note };
  }

  /* ---------- Programme ---------- */
  // e : s = salle, h = haltères à la maison, c = poids du corps. bar = barre olympique
  const SLOT = {
    dvh: { g: 'Pectoraux', lo: 6, hi: 10, rest: 150, inc: 2.5, a: [['Développé couché barre', 's', 1], ['Développé couché haltères', 'sh'], ['Pompes lestées ou pieds surélevés', 'shc']] },
    dvi: { g: 'Pectoraux', lo: 8, hi: 12, rest: 120, inc: 2, a: [['Développé incliné haltères', 'sh'], ['Développé incliné machine', 's'], ['Pompes déclinées', 'shc']] },
    ecp: { g: 'Pectoraux', lo: 12, hi: 20, rest: 75, inc: 1.25, a: [['Écarté poulie', 's'], ['Pec deck', 's'], ['Écarté haltères', 'sh'], ['Pompes prise large', 'c']] },
    tiv: { g: 'Dos', lo: 6, hi: 10, rest: 150, inc: 2.5, a: [['Tractions (lestées si possible)', 'sc'], ['Tirage vertical', 's'], ['Pull-over haltère', 'h'], ['Tirage serviette isométrique', 'c']] },
    tih: { g: 'Dos', lo: 8, hi: 12, rest: 120, inc: 2.5, a: [['Rowing poulie assis', 's'], ['Rowing barre', 's', 1], ['Rowing haltère un bras', 'sh'], ['Rowing inversé sous table', 'c']] },
    epv: { g: 'Épaules', lo: 6, hi: 10, rest: 120, inc: 2, a: [['Développé militaire haltères', 'sh'], ['Développé militaire barre', 's', 1], ['Pompes pike', 'hc']] },
    epl: { g: 'Épaules', lo: 12, hi: 20, rest: 60, inc: 1, a: [['Élévations latérales haltères', 'sh'], ['Élévations latérales poulie', 's'], ['Pompes pike tempo lent', 'c']] },
    epa: { g: 'Épaules', lo: 12, hi: 20, rest: 60, inc: 1.25, a: [['Face pull', 's'], ['Oiseau haltères', 'sh'], ['Extensions Y au sol', 'c']] },
    bic: { g: 'Biceps', lo: 8, hi: 14, rest: 75, inc: 1, a: [['Curl incliné haltères', 'sh'], ['Curl barre EZ', 's'], ['Curl marteau', 'sh'], ['Tractions supination', 'c']] },
    tri: { g: 'Triceps', lo: 10, hi: 15, rest: 75, inc: 1.25, a: [['Extension triceps poulie', 's'], ['Extension nuque haltère', 'sh'], ['Dips', 'sc'], ['Pompes serrées', 'hc']] },
    squ: { g: 'Quadriceps', lo: 5, hi: 8, rest: 180, inc: 5, a: [['Squat barre', 's', 1], ['Hack squat', 's'], ['Goblet squat', 'sh'], ['Squat bulgare', 'shc']] },
    prs: { g: 'Quadriceps', lo: 8, hi: 12, rest: 150, inc: 5, a: [['Presse à cuisses', 's'], ['Squat bulgare haltères', 'sh'], ['Fentes marchées', 'shc']] },
    leg: { g: 'Quadriceps', lo: 12, hi: 18, rest: 75, inc: 2.5, a: [['Leg extension', 's'], ['Fentes arrière haltères', 'sh'], ['Sissy squat assisté', 'hc']] },
    rdl: { g: 'Ischios et fessiers', lo: 6, hi: 10, rest: 150, inc: 5, a: [['Soulevé de terre roumain barre', 's', 1], ['Soulevé de terre roumain haltères', 'sh'], ['Soulevé de terre une jambe', 'hc']] },
    isc: { g: 'Ischios et fessiers', lo: 10, hi: 15, rest: 75, inc: 2.5, a: [['Leg curl assis', 's'], ['Hip thrust haltère', 'sh'], ['Leg curl glissé au sol', 'hc']] },
    mol: { g: 'Mollets', lo: 10, hi: 20, rest: 60, inc: 2.5, a: [['Mollets debout machine', 's'], ['Mollets haltère', 'sh'], ['Mollets une jambe', 'c']] },
    abd: { g: 'Abdominaux', lo: 10, hi: 20, rest: 60, inc: 2.5, a: [['Crunch poulie', 's'], ['Relevés de jambes', 'shc']] }
  };
  const SPLIT = {
    3: [['Corps entier A', 'squ dvh tih epl isc bic abd'], ['Corps entier B', 'rdl tiv dvi leg epa tri mol'], ['Corps entier C', 'prs dvh tiv epv isc bic tri']],
    4: [['Haut A', 'dvh tih epv tiv epl tri bic'], ['Bas A', 'squ rdl leg isc mol abd'], ['Haut B', 'tiv dvi tih ecp epa bic tri epl'], ['Bas B', 'rdl prs isc leg mol abd']],
    5: [['Haut', 'dvh tiv epv tih epl'], ['Bas', 'squ rdl leg isc mol'], ['Push', 'dvi epv ecp epl tri'], ['Pull', 'tiv tih epa bic abd'], ['Jambes', 'prs rdl leg isc mol']]
  };
  const EQ = { salle: 's', halteres: 'h', corps: 'c' };
  const PHASE = [{ n: 'Reprise des charges', rir: 3 }, { n: 'Accumulation', rir: 2 }, { n: 'Accumulation', rir: 2 }, { n: 'Intensification', rir: 1 }, { n: 'Décharge', rir: 4 }];
  function program(p, goal, today) {
    const week = Math.floor(Math.max(0, dayNum(today) - dayNum(p.start || today)) / 7) % 5, deload = week === 4;
    const sessions = SPLIT[p.freq].map(([name, list]) => ({ name, ex: list.split(' ').map((id, i) => {
      const s = SLOT[id], alts = s.a.filter(a => a[1].includes(EQ[p.equip])), a = alts[(p.swaps?.[id] || 0) % alts.length];
      let sets = i < 2 ? 4 : 3;
      if (week === 0 || goal === 'seche') sets = 3;
      if (week === 3 && i < 2 && goal === 'masse') sets++;
      if (deload) sets = 2;
      return { id, name: a[0], bar: !!a[2], canSwap: alts.length > 1, g: s.g, sets, lo: s.lo, hi: s.hi, rest: s.rest, inc: s.inc, rir: PHASE[week].rir };
    }) }));
    const volume = {}; sessions.forEach(s => s.ex.forEach(e => volume[e.g] = (volume[e.g] || 0) + e.sets));
    return { week, phase: PHASE[week].n, deload, sessions, volume };
  }
  const e1rm = s => s.kg * (1 + s.reps / 30);
  const round = (v, step) => Math.round(v / step) * step;
  // Double progression : d'abord les répétitions, ensuite la charge. history : du plus récent au plus ancien
  function nextLoad(ex, history, deload) {
    const h = history.map(s => s.sets).filter(s => s?.length);
    if (!h.length) return { kg: null, reps: ex.lo, why: `Première fois : charge qui te laisse ${ex.rir} rép. en réserve` };
    const last = h[0], kg = Math.max(...last.map(s => s.kg)), top = last.filter(s => s.kg === kg), low = Math.min(...top.map(s => s.reps));
    if (deload) return { kg: round(kg * .85, 1.25), reps: ex.lo, why: 'Décharge : léger, récupère' };
    if (low >= ex.hi) return kg ? { kg: kg + ex.inc, reps: ex.lo, why: `Haut de fourchette atteint : +${String(ex.inc).replace('.', ',')} kg` } : { kg: 0, reps: ex.hi, why: 'Ajoute du lest ou ralentis la descente' };
    const missed = s => Math.min(...s.map(x => x.reps)) < ex.lo;
    if (missed(last) && h[1] && missed(h[1]) && kg) return { kg: round(kg * .95, 1.25), reps: ex.lo, why: 'Deux séances sous la fourchette : −5 %' };
    return { kg, reps: Math.max(ex.lo, low + 1), why: 'Même charge, une répétition de plus' };
  }
  function plates(kg) {
    let side = (kg - 20) / 2; const out = [];
    for (const p of [25, 20, 15, 10, 5, 2.5, 1.25]) while (side >= p - 1e-9 && out.length < 9) { out.push(p); side -= p; }
    return out;
  }

  /* ---------- Aliments (pour 100 g, valeurs moyennes) ---------- */
  // nom, kcal, prot, gluc, lip, rôle (P/C/F/V/R fruit/X), étiquettes : v végétarien, l lactose, k porc, d matin/collation, r repas, g gluten
  const FOODS = [
    ['Blanc de poulet cuit', 160, 31, 0, 3.6, 'P', 'r'], ['Dinde cuite', 150, 30, 0, 3, 'P', 'r'], ['Steak haché 5 % cuit', 155, 26, 0, 5.5, 'P', 'r'], ['Bœuf maigre cuit', 180, 29, 0, 7, 'P', 'r'],
    ['Thon au naturel', 112, 26, 0, 1, 'P', 'r'], ['Saumon cuit', 206, 22, 0, 13, 'P', 'r'], ['Cabillaud cuit', 95, 22, 0, .8, 'P', 'r'], ['Sardines', 200, 24, 0, 11, 'X', 'r'], ['Crevettes cuites', 99, 23, .3, .6, 'P', 'r'],
    ['Agneau cuit', 230, 26, 0, 14, 'X', 'r'], ['Jambon blanc', 115, 20, 1, 3.5, 'X', 'k'], ['Merguez cuite', 300, 17, 2, 25, 'X', 'r'], ['Œufs (50 g pièce)', 143, 12.6, .7, 9.9, 'P', 'vd'], ['Tofu ferme', 140, 15, 2, 8, 'P', 'vr'], ['Tempeh', 190, 19, 9, 11, 'P', 'vr'],
    ['Skyr nature', 60, 10.5, 4, .2, 'P', 'vld'], ['Fromage blanc 0 %', 48, 8, 4, .1, 'P', 'vld'], ['Yaourt nature', 60, 4, 5, 3, 'X', 'vl'], ['Whey (poudre)', 390, 78, 7, 6, 'P', 'vld'], ['Protéine de soja (poudre)', 380, 82, 4, 3, 'P', 'vd'], ['Lait demi-écrémé', 46, 3.3, 4.8, 1.5, 'X', 'vl'], ['Fromage type emmental', 380, 28, 1, 29, 'X', 'vl'], ['Mozzarella', 250, 18, 2, 19, 'X', 'vl'],
    ['Riz cuit', 130, 2.7, 28, .3, 'C', 'vr'], ['Pâtes cuites', 157, 5.8, 31, .9, 'C', 'vrg'], ['Pommes de terre cuites', 80, 2, 17, .1, 'C', 'vr'], ['Patate douce cuite', 86, 1.6, 20, .1, 'C', 'vr'], ['Semoule de couscous cuite', 112, 3.8, 23, .2, 'C', 'vrg'], ['Quinoa cuit', 120, 4.4, 21, 1.9, 'C', 'vr'], ['Lentilles cuites', 116, 9, 20, .4, 'X', 'v'], ['Pois chiches cuits', 164, 8.9, 27, 2.6, 'X', 'v'],
    ['Flocons d’avoine', 370, 13, 59, 7, 'C', 'vdg'], ['Pain complet', 247, 9, 43, 3.5, 'C', 'vdg'], ['Galettes de riz', 385, 8, 81, 3, 'C', 'vd'], ['Baguette', 270, 9, 55, 1.5, 'X', 'vg'], ['Frites', 312, 3.4, 41, 15, 'X', 'v'], ['Pizza margherita', 250, 11, 31, 9, 'X', 'vlg'],
    ['Haricots verts', 31, 1.8, 5, .2, 'V', 'v'], ['Brocoli', 34, 2.8, 4, .4, 'V', 'v'], ['Courgettes', 17, 1.2, 2.5, .3, 'V', 'v'], ['Tomates et concombre', 17, .8, 3, .2, 'V', 'v'], ['Épinards', 23, 2.9, 1.5, .4, 'V', 'v'], ['Carottes', 41, .9, 8, .2, 'V', 'v'],
    ['Banane', 89, 1.1, 21, .3, 'R', 'v'], ['Pomme', 52, .3, 12, .2, 'R', 'v'], ['Fruits rouges', 45, 1, 8, .4, 'R', 'v'], ['Orange', 47, .9, 10, .1, 'R', 'v'], ['Dattes', 282, 2.5, 68, .4, 'X', 'v'],
    ['Huile d’olive', 884, 0, 0, 100, 'F', 'vr'], ['Avocat', 160, 2, 3, 15, 'F', 'vr'], ['Amandes', 600, 21, 9, 51, 'F', 'vd'], ['Noix', 670, 15, 7, 65, 'F', 'vd'], ['Beurre de cacahuète', 600, 25, 14, 50, 'F', 'vd'], ['Beurre', 745, .7, .6, 82, 'X', 'vl'],
    ['Chocolat noir 70 %', 580, 8, 36, 42, 'X', 'v'], ['Miel', 320, .3, 80, 0, 'X', 'v'], ['Soda', 42, 0, 10.6, 0, 'X', 'v'], ['Houmous', 280, 7, 12, 22, 'X', 'v']
  ].map(([n, kcal, p, c, f, role, tag]) => ({ n, kcal, p, c, f, role, tag }));
  const portion = (food, g) => ({ n: food.n, g: Math.round(g), kcal: Math.round(food.kcal * g / 100), p: r1(food.p * g / 100), c: r1(food.c * g / 100), f: r1(food.f * g / 100) });
  const total = l => l.reduce((t, x) => ({ kcal: t.kcal + x.kcal, p: t.p + x.p, c: t.c + x.c, f: t.f + x.f }), { kcal: 0, p: 0, c: 0, f: 0 });

  function menu(t, prefs = {}, seed = 0) {
    const ban = (prefs.exclude || '').split(',').map(s => norm(s).trim().replace(/s$/, '')).filter(s => s.length > 1);
    const ok = f => !(prefs.veg && !f.tag.includes('v')) && !(prefs.nolac && f.tag.includes('l')) && !(prefs.nogluten && f.tag.includes('g')) && !ban.some(b => norm(f.n).includes(b));
    const get = (role, tag, k) => { const l = FOODS.filter(f => f.role === role && (!tag || f.tag.includes(tag)) && ok(f)); return l.length ? l[(k + seed) % l.length] : null; };
    const solve = (P, C, F, base, tag, share) => {
      const g = [0, 0, 0], fs = [P, C, F], key = ['p', 'c', 'f'], cap = [/poudre/.test(P?.n) ? 60 : 350, tag === 'r' ? 500 : 150, 60];
      for (let i = 0; i < 40; i++) fs.forEach((x, j) => {
        if (!x) return;
        let rest = t[key[j]] * share - (base ? base[key[j]] : 0);
        fs.forEach((y, m) => { if (y && m !== j) rest -= y[key[j]] * g[m] / 100; });
        g[j] = clamp(rest / x[key[j]] * 100, 0, cap[j]);
      });
      return fs.map((x, j) => x && g[j] >= 3 ? portion(x, g[j] < 30 ? Math.round(g[j]) : round(g[j], 5)) : null).concat(base).filter(Boolean);
    };
    return [['Petit-déjeuner', .25, 'd', 0], ['Déjeuner', .32, 'r', 1], ['Collation', .15, 'd', 2], ['Dîner', .28, 'r', 4]].map(([name, share, tag, k]) => {
      const fixed = tag === 'r' ? get('V', '', k) : get('R', '', k), base = fixed ? portion(fixed, tag === 'r' ? 200 : 120) : null;
      const goal = t.kcal * share; let best = null;
      // essaie les sources de protéines dans l'ordre de rotation, garde la première qui tient dans les calories
      for (let o = 0; o < 9; o++) {
        const items = solve(get('P', tag, k + o), get('C', tag, k), get('F', tag, k), base, tag, share), x = total(items);
        const err = Math.abs(x.kcal / goal - 1) + Math.max(0, 1 - x.p / (t.p * share));
        if (!best || err < best.err) best = { err, items };
        if (err < .06) break;
      }
      const items = best.items;
      return { name, items, total: total(items) };
    });
  }
  return { iso, dayNum, addDays, num, clamp, r1, mean, norm, healthParser, readHealth, parseZepp, parseQuick, series, stats, suggestGoal, targets, program, nextLoad, e1rm, plates, SPLIT, FOODS, portion, total, menu };
})();
if (typeof module !== 'undefined') module.exports = Core;
