// Logique pure, sans interface : tendances, calories, programme, progression, menus.
const Core = (() => {
  const FOODS = typeof module !== 'undefined' ? require('./foods.js') : Foods;
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dayOf = t => { const d = new Date(t); d.setHours(d.getHours() - 4); return iso(d); }; // la journée finit à 4 h du matin : un repas ou une séance après minuit reste avec sa soirée
  const dayNum = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
  const addDays = (s, n) => new Date((dayNum(s) + n) * 864e5).toISOString().slice(0, 10);
  const gap = (a, b) => dayNum(b) - dayNum(a), monday = d => addDays(d, -((dayNum(d) + 3) % 7));
  const num = v => { const n = parseFloat(String(v ?? '').replace(/[\s\u00a0\u202f]/g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const r1 = v => Math.round(v * 10) / 10;
  const round = (v, step) => Math.round(v / step) * step;
  const fr = v => String(Math.round(v * 100) / 100).replace('.', ',');
  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const norm = s => String(s).toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[’‘`´]/g, "'").normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  /* ---------- Tendances ---------- */
  const series = (days, k, from, to) => Object.keys(days).filter(d => days[d][k] != null && d >= from && d <= to).sort().map(d => ({ d, v: days[d][k] }));
  // Pesée trop loin de ses voisines : une autre personne ou une autre balance. Elle reste affichée, mais ne compte pas
  function odd(days, from, to) {
    const l = series(days, 'w', from, to).map(p => ({ ...p, n: dayNum(p.d) }));
    return new Set(l.filter(p => {
      const near = l.filter(q => q !== p && Math.abs(q.n - p.n) <= 10).map(q => q.v).sort((a, b) => a - b), m = near[near.length >> 1];
      return near.length > 2 ? Math.abs(p.v - m) > m * .04 : near.length === 2 && near[1] - near[0] <= m * .04 && near.every(v => Math.abs(p.v - v) > v * .08); // deux voisines seulement : il faut qu'elles soient d'accord entre elles, et un écart impossible en si peu de jours
    }).map(p => p.d));
  }
  function muscle(w, bf, mm) { // en kg. Muscle = poids − gras − os : certains outils l'écrivent en % du poids, et un chiffre qui ne tombe pas juste mesure autre chose
    const lean = w * (1 - (bf || 20) / 100), fits = v => v > lean * .8 && v < lean * 1.03; return fits(mm) ? mm : fits(mm * w / 100) ? mm * w / 100 : null;
  }
  function slope(pts) { // unité par jour
    const x = pts.map(p => dayNum(p.d)), mx = mean(x), my = mean(pts.map(p => p.v)), den = x.reduce((s, a) => s + (a - mx) ** 2, 0);
    return den ? pts.reduce((s, p, i) => s + (x[i] - mx) * (p.v - my), 0) / den : 0;
  }
  function stats(days, today) {
    const out = odd(days, addDays(today, -730), today), sure = (k, l) => ['w', 'bf', 'mm'].includes(k) ? l.filter(p => !out.has(p.d)) : l;
    const from = (k, a, b = 0) => sure(k, series(days, k, addDays(today, -a), addDays(today, -b))), avg = (...a) => mean(from(...a).map(p => p.v));
    const last = k => sure(k, series(days, k, '0000', today)).pop() || null;
    const w28 = from('w', 27), span = w28.length ? gap(w28[0].d, w28[w28.length - 1].d) : 0;
    const comp = (() => { // masse grasse et maigre : première semaine contre dernière semaine, sur 8 semaines
      const p = Object.keys(days).filter(d => d > addDays(today, -56) && d <= today && days[d].w && days[d].bf && !out.has(d)).sort(), end = p[p.length - 1];
      if (p.length < 4 || gap(p[0], end) < 21) return null;
      const a = p.filter(d => d < addDays(p[0], 7)), b = p.filter(d => d > addDays(end, -7));
      const f = l => mean(l.map(d => days[d].w * days[d].bf / 100)), m = l => mean(l.map(d => days[d].w * (1 - days[d].bf / 100)));
      return { fat: r1(f(b) - f(a)), lean: r1(m(b) - m(a)), days: gap(p[0], end), from: p[0] };
    })();
    const log = from('w', 730), kg = log.map((p, i) => { // poids lissé sur 7 jours, à chaque pesée
      let sum = 0, n = 0; for (let j = i; j >= 0 && gap(log[j].d, p.d) < 7; j--) { sum += log[j].v; n++; }
      return { d: p.d, v: r1(sum / n) };
    });
    const night = days[today]?.sleep, three = from('sleep', 2), usual = avg('rhr', 30, 3), pulse = avg('rhr', 2), tired = [];
    if (night != null && night < 5.5) tired.push(`une nuit de ${fr(night)} h`);
    else if (three.length > 1 && mean(three.map(p => p.v)) < 6) tired.push(`${fr(r1(mean(three.map(p => p.v))))} h de sommeil par nuit ces derniers jours`);
    if (usual && pulse && pulse - usual >= 6) tired.push(`un pouls au repos ${Math.round(pulse - usual)} battements au-dessus de ton habitude`);
    const calm = from('rhr', 90, 45), now = from('rhr', 13), up = calm.length > 9 && now.length > 6 ? mean(now.map(p => p.v)) - mean(calm.map(p => p.v)) : 0; // dérive lente, invisible d'un jour à l'autre
    // Pas et cardio sont des habitudes : sans import récent, les derniers jours connus valent mieux qu'une moyenne inventée
    const sd = last('steps')?.d ?? null, seen = [sd, last('cardio')?.d].filter(Boolean).sort().pop(), ago = seen ? gap(seen, today) : 0;
    const w = avg('w', 6) ?? last('w')?.v;
    return {
      now: last('w')?.v ?? null, wd: last('w')?.d ?? null, fat: last('bf')?.v ?? null, mm: last('mm')?.v ?? null, // ce qu'a dit la balance : c'est ce que l'app affiche
      w: w == null ? null : r1(w), bf: avg('bf', 13) ?? last('bf')?.v ?? null, // les moyennes ne servent qu'aux calculs : les calories ne changent pas avec l'eau du jour
      steps: avg('steps', ago + 13, ago), sd, sleep: avg('sleep', 6), rhr: avg('rhr', 13), cardio: from('cardio', ago + 27, ago).reduce((s, p) => s + p.v, 0) / 28,
      rate: w28.length >= 6 && span >= 14 ? slope(w28) * 7 : null, comp, tired, kg, log,
      pulseUp: up >= 7 ? { by: Math.round(up), now: Math.round(mean(now.map(p => p.v))) } : null
    };
  }

  function balance(days, a, b, today) { // la dernière pesée d'une période, et l'écart avec celle d'avant la période (sinon, avec sa première)
    const out = odd(days, addDays(a, -30), today), l = series(days, 'w', addDays(a, -14), b < today ? b : today).filter(q => !out.has(q.d)), i = l.findIndex(q => q.d >= a), end = l[l.length - 1], from = l[Math.max(0, i - 1)];
    return i < 0 ? null : { v: end.v, by: from.d < end.d ? r1(end.v - from.v) : null };
  }

  /* ---------- Objectif : un poids à atteindre ---------- */
  const lowest = p => Math.ceil(20 * (p.height / 100) ** 2); // jamais sous un IMC de 20
  // Premier objectif proposé : le poids à 20 % de masse grasse, ou à 15 % s'il en est déjà proche, en gardant tout le muscle. Déjà plus bas : garder son poids
  function firstAim(p, st) {
    const x = p.sex === 'f' ? 8 : 0, to = st.bf == null ? null : st.bf > 22 + x ? 20 + x : st.bf > 17 + x ? 15 + x : st.bf;
    return Math.max(lowest(p), Math.round(to == null ? Math.min(st.w, 25 * (p.height / 100) ** 2) : st.w * (100 - st.bf) / (100 - to)));
  }
  // Au-dessus du poids visé, on en perd ; en dessous, on en prend ; arrivé, on le garde. 1,5 kg de marge ensuite : l'objectif ne change pas d'avis d'un jour à l'autre
  function phase(aim, st) { // aim : { kg, d : jour du départ }. since : jour où cette phase a commencé
    let goal = null, since = aim.d;
    for (const q of [...st.kg.filter(q => q.d >= aim.d), { d: st.wd, v: st.w }]) {
      const more = q.v - aim.kg, old = goal;
      if (!goal) goal = more > .5 ? 'seche' : more < -.5 ? 'masse' : 'maintien';
      else if (goal === 'seche' && more <= 0 || goal === 'masse' && more >= 0) goal = 'maintien';
      else if (goal === 'maintien' && Math.abs(more) > 1.5) goal = more > 0 ? 'seche' : 'masse';
      if (old && old !== goal) since = q.d;
    }
    return { goal, since };
  }
  // Le chemin : parti de from kg, il en reste left depuis la dernière pesée. eta : jour d'arrivée au rythme des 28 derniers jours, dès qu'ils commencent après la première semaine, qui fait surtout perdre de l'eau ; avant, au rythme prévu par les calories
  function road(aim, st, t, today) {
    const from = st.kg.filter(q => q.d <= aim.d).pop()?.v ?? st.kg[0]?.v ?? st.w, left = st.w - aim.kg, plan = (t.tdee - t.kcal) / 1100, real = st.rate != null && gap(aim.d, today) >= 34;
    const days = pace => { const k = pace / st.w; return t.goal !== 'maintien' && left * k > 0 ? Math.max(1, Math.round(Math.log(st.w / aim.kg) / -Math.log(1 - k) * 7)) : null; };
    const pace = real ? (Math.abs(st.rate) > Math.abs(plan) * 1.3 && st.rate * plan < 0 ? plan * 1.3 : -st.rate) : plan, n = days(pace); // plus vite que prévu ne dure pas : 1,3 fois le rythme prévu au plus
    return { ...aim, from, lost: r1(from - st.w), left: r1(st.now - aim.kg), pace, days: n ?? days(plan), eta: n && n <= 400 ? addDays(today, n) : null };
  }

  // Les objectifs du mois : un demi pour cent du poids par semaine, environ 2 kg par mois, en kilos ronds. Calculé sur les pesées d'avant, un chiffre ne bouge plus de tout son mois.
  // Une seule pesée à ce poids suffit. Le mois fini, un demi-kilo près compte aussi : c'est ce que l'eau fait bouger d'un jour à l'autre. Manqué, le suivant part du vrai poids : rien à rattraper.
  // À moins de deux semaines de la fin d'un mois, le premier vise la fin du suivant
  function months(aim, st, since, today) { // end : le dernier jour. start : le poids de départ. done : le jour où il a été atteint. low : la pesée la plus basse du mois
    const last = d => { const [y, m] = d.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); }, at = d => st.kg.filter(q => q.d <= d).pop()?.v ?? st.kg[0]?.v ?? st.w, out = [];
    let from = since, start = at(from), end = last(from); if (gap(from, end) < 14) end = last(addDays(end, 1));
    for (;;) {
      const kg = Math.max(aim.kg, Math.round(start * (1 - .005 * gap(from, end) / 7))), l = st.log.filter(q => (q.d > from || !out[0] && q.d === from) && q.d <= end), low = l.length ? Math.min(...l.map(q => q.v)) : null, past = end < today;
      const done = (l.find(q => q.v <= kg) || past && l.find(q => q.v === low && low < kg + .5))?.d ?? null; out.push({ end, kg, start, done, low }); if (!past && (kg <= aim.kg || out.length > 99)) return out;
      start = past && !done ? at(end) : Math.min(done ? Math.max(kg, low) : kg, at(end)); from = end; end = last(addDays(end, 1));
    }
  }

  /* ---------- Calories et macros ---------- */
  // Dépense réelle, comparée à l'estimation burn : ce qui est mangé, corrigé par l'évolution du poids sur les mêmes jours. full : jours notés en entier.
  // Une période : pas de trou de plus d'une semaine, et une seule phase. Sa première semaine ne compte pas, le poids y bouge surtout avec l'eau.
  // Chacune pèse selon sa précision (0,8 kg par pesée), l'estimation aussi (12 %). Revu chaque lundi : la cible ne change pas tous les jours
  function learn(full, intake, log, burn, since, today) {
    const runs = []; full.filter(d => d < monday(today)).forEach((d, i, l) => { if (!i || gap(l[i - 1], d) > 7 || l[i - 1] < since && d >= since) runs.push([]); runs[runs.length - 1].push(d); });
    let all = .12 ** -2, sum = all, seen = false;
    for (const r of runs) {
      const end = addDays(r[r.length - 1], 1), from = [addDays(r[0], 7), addDays(end, -56)].sort()[1], w = log.filter(q => q.d >= from && q.d <= end), x = w.map(q => dayNum(q.d)), mid = mean(x), long = x[x.length - 1] - x[0];
      const eat = r.filter(d => dayNum(d) >= x[0] && dayNum(d) < x[x.length - 1]); if (w.length < 4 || long < 11 || eat.length < Math.max(9, long / 2)) continue;
      const base = burn(mean(w.map(q => q.v))), real = mean(eat.map(d => intake[d].kcal)) - slope(w) * 7700, sure = x.reduce((s, v) => s + (v - mid) ** 2, 0) * (base / .8 / 7700) ** 2;
      sum += clamp(real / base, .7, 1.3) * sure; all += sure; seen = true;
    }
    return seen && sum / all;
  }
  // Une semaine ou un mois de repas, jour par jour. on : le jour compte dans la moyenne. Ni aujourd'hui, pas fini, ni un jour à peine noté : un seul café ferait croire à un jeûne
  function review(intake, from, to, today, kcal) {
    const days = []; for (let d = from; d <= to; d = addDays(d, 1)) { const q = intake[d] || {}; days.push({ d, kcal: q.kcal || 0, p: q.p || 0, alcool: q.alcool || 0, on: d < today && (q.n > 2 || q.kcal >= kcal * .6) }); }
    const l = days.filter(q => q.on), wet = days.filter(q => q.alcool);
    return { days, n: l.length, kcal: mean(l.map(q => q.kcal)), p: mean(l.map(q => q.p)), alcool: wet.reduce((s, q) => s + q.alcool, 0), wet: wet.length };
  }
  // intake : { jour: { kcal, n : nombre de repas notés } }
  function targets(p, st, intake, today) {
    const w = st.w; if (!w || !p.height || !p.age) return null;
    const rest = w => st.bf != null ? 370 + 21.6 * w * (1 - st.bf / 100) : 10 * w + 6.25 * p.height - 5 * p.age + (p.sex === 'f' ? -161 : 5), bmr = rest(w);
    const burn = w => rest(w) * 1.2 + Math.max(0, (st.steps ?? 6000) - 2000) * .0005 * w + p.freq * 4.5 * w / 7 + (st.cardio || 0) * .05 * w;
    // Un jour noté à moitié fausserait tout : il ne compte pas
    const full = Object.keys(intake).filter(d => { const x = intake[d]; return d > addDays(today, -180) && d < today && x.kcal > bmr * .7 && (x.n > 2 || x.kcal > bmr * 1.1); }).sort();
    const real = learn(full, intake, st.log || [], burn, p.since || '', today), tdee = burn(w) * (real || 1);
    let goal = p.goal, note = '';
    if (goal === 'seche' && (p.age < 18 || w / (p.height / 100) ** 2 < 18.5)) {
      goal = 'maintien'; note = p.age < 18 ? 'Pas de déficit calorique avant 18 ans : objectif ramené au maintien.' : 'Ton IMC est déjà bas : pas de déficit, objectif ramené au maintien.';
    }
    let kcal = tdee * { seche: .8, maintien: 1, masse: 1.08 }[goal];
    if (goal === 'seche') kcal = Math.max(kcal, tdee - w * .0075 * 1100); // jamais plus de 0,75 % du poids par semaine
    kcal = round(Math.max(kcal, bmr, p.sex === 'f' ? 1300 : 1600), 10);
    const ref = Math.min(w, 27 * (p.height / 100) ** 2); // évite des protéines excessives en cas de surpoids
    const lean = st.bf != null ? w * (1 - st.bf / 100) : null; // masse grasse connue : les protéines suivent la masse maigre
    const prot = Math.round(lean ? clamp(lean * (goal === 'seche' ? 2.6 : 2.1), ref * 1.6, ref * 2.2) : ref * (goal === 'seche' ? 2.2 : 1.8)), fat = Math.round(Math.max(ref * .7, kcal * .26 / 9));
    return { kcal, p: prot, c: Math.max(50, Math.round((kcal - prot * 4 - fat * 9) / 4)), f: fat, tdee: round(tdee, 10), bmr: Math.round(bmr), goal, measured: !!real, full: full.filter(d => d >= addDays(today, -28)).length, note };
  }

  /* ---------- Programme ---------- */
  // [muscle, muscle aidé, répétitions min, max, repos en s, variantes [nom, lieux, type]]
  // Lieux : s salle, h haltères à la maison, c poids du corps. Type : b barre, d haltères, m machine ou poulie, c poids du corps
  const SLOT = {
    dvh: ['Pectoraux', 'Triceps', 6, 10, 150, [['Développé couché barre', 's', 'b'], ['Développé couché haltères', 'sh', 'd'], ['Développé couché machine', 's', 'm'], ['Pompes lestées ou pieds surélevés', 'shc', 'c']]],
    dvi: ['Pectoraux', 'Triceps', 8, 12, 120, [['Développé incliné haltères', 'sh', 'd'], ['Développé incliné barre', 's', 'b'], ['Développé incliné machine', 's', 'm'], ['Pompes déclinées', 'shc', 'c']]],
    dvm: ['Pectoraux', 'Triceps', 8, 12, 120, [['Développé couché haltères', 'sh', 'd'], ['Développé couché machine', 's', 'm'], ['Pompes lestées ou pieds surélevés', 'shc', 'c']]],
    ecp: ['Pectoraux', '', 12, 20, 75, [['Écarté poulie', 's', 'm'], ['Pec deck', 's', 'm'], ['Écarté haltères', 'sh', 'd'], ['Pompes prise large', 'hc', 'c']]],
    tra: ['Dos', 'Biceps', 6, 10, 150, [['Tractions (lestées si possible)', 'sc', 'c'], ['Tirage vertical', 's', 'm'], ['Pull-over haltère', 'sh', 'd'], ['Tirage serviette isométrique', 'c', 'c']]],
    tiv: ['Dos', 'Biceps', 8, 12, 120, [['Tirage vertical prise serrée', 's', 'm'], ['Pull-over poulie', 's', 'm'], ['Rowing haltères buste appuyé', 'sh', 'd'], ['Tractions prise neutre', 'sc', 'c']]],
    tih: ['Dos', 'Biceps', 8, 12, 120, [['Rowing poulie assis', 's', 'm'], ['Rowing barre', 's', 'b'], ['Rowing haltère un bras', 'sh', 'd'], ['Rowing inversé sous table', 'hc', 'c']]],
    row: ['Dos', 'Biceps', 8, 12, 120, [['Rowing machine buste appuyé', 's', 'm'], ['Rowing T-bar', 's', 'm'], ['Rowing deux haltères', 'sh', 'd'], ['Rowing inversé pieds surélevés', 'hc', 'c']]],
    plo: ['Dos', '', 10, 15, 75, [['Pull-over poulie', 's', 'm'], ['Pull-over machine', 's', 'm'], ['Tirage glissé au sol', 'hc', 'c']]],
    epv: ['Épaules', 'Triceps', 6, 10, 120, [['Développé militaire haltères', 'sh', 'd'], ['Développé militaire barre', 's', 'b'], ['Développé épaules machine', 's', 'm'], ['Pompes pike', 'hc', 'c']]],
    epl: ['Épaules', '', 12, 20, 60, [['Élévations latérales assis', 'sh', 'd'], ['Élévations latérales debout', 'sh', 'd'], ['Élévations latérales poulie', 's', 'm'], ['Pompes pike tempo lent', 'c', 'c']]],
    epa: ['Épaules', '', 12, 20, 60, [['Face pull', 's', 'm'], ['Pec deck inversé', 's', 'm'], ['Oiseau haltères', 'sh', 'd'], ['Extensions Y au sol', 'c', 'c']]],
    bic: ['Biceps', '', 8, 14, 75, [['Curl incliné haltères', 'sh', 'd'], ['Curl barre EZ', 's', 'm'], ['Curl poulie', 's', 'm'], ['Tractions supination', 'c', 'c']]],
    bi2: ['Biceps', '', 10, 15, 60, [['Curl marteau', 'sh', 'd'], ['Curl pupitre machine', 's', 'm'], ['Curl concentré', 'sh', 'd'], ['Curl avec sac à dos', 'c', 'c']]],
    tri: ['Triceps', '', 10, 15, 75, [['Extension triceps poulie', 's', 'm'], ['Dips', 'sc', 'c'], ['Barre au front EZ', 's', 'm'], ['Extension allongé haltères', 'sh', 'd']]],
    tr2: ['Triceps', '', 10, 15, 60, [['Extension poulie au-dessus de la tête', 's', 'm'], ['Extension nuque haltère', 'sh', 'd'], ['Pompes serrées', 'shc', 'c']]],
    squ: ['Quadriceps', 'Ischios et fessiers', 5, 8, 180, [['Squat barre', 's', 'b'], ['Hack squat', 's', 'm'], ['Goblet squat', 'sh', 'd'], ['Squat bulgare', 'shc', 'c']]],
    hac: ['Quadriceps', 'Ischios et fessiers', 8, 12, 150, [['Hack squat', 's', 'm'], ['Squat bulgare haltères', 'sh', 'd'], ['Presse à cuisses', 's', 'm'], ['Fentes marchées', 'shc', 'c']]],
    prs: ['Quadriceps', 'Ischios et fessiers', 8, 12, 150, [['Presse à cuisses', 's', 'm'], ['Squat bulgare haltères', 'sh', 'd'], ['Fentes marchées', 'shc', 'c']]],
    leg: ['Quadriceps', '', 12, 18, 75, [['Leg extension', 's', 'm'], ['Fentes arrière haltères', 'sh', 'd'], ['Sissy squat assisté', 'hc', 'c']]],
    rdl: ['Ischios et fessiers', '', 6, 10, 150, [['Soulevé de terre roumain barre', 's', 'b'], ['Soulevé de terre roumain haltères', 'sh', 'd'], ['Soulevé de terre une jambe', 'hc', 'c']]],
    fes: ['Ischios et fessiers', '', 8, 12, 120, [['Hip thrust barre', 's', 'b'], ['Hip thrust machine', 's', 'm'], ['Hip thrust haltère', 'sh', 'd'], ['Pont fessier une jambe', 'hc', 'c']]],
    isc: ['Ischios et fessiers', '', 10, 15, 75, [['Leg curl assis', 's', 'm'], ['Leg curl allongé', 's', 'm'], ['Leg curl haltère', 'h', 'd'], ['Leg curl glissé au sol', 'hc', 'c']]],
    mol: ['Mollets', '', 10, 20, 60, [['Mollets assis machine', 's', 'm'], ['Mollets debout machine', 's', 'm'], ['Mollets à la presse', 's', 'm'], ['Mollets haltère', 'sh', 'd'], ['Mollets une jambe', 'c', 'c']]],
    abd: ['Abdominaux', '', 10, 20, 60, [['Crunch poulie', 's', 'm'], ['Relevés de jambes', 'shc', 'c'], ['Roulette', 'shc', 'c']]]
  };
  // Sa répartition : Push, Pull, Legs, Haut le quatrième jour de la semaine, et Bas s'il y en a un cinquième.
  // Les gros exercices de Haut et de Bas ne sont pas ceux des trois premiers jours : chacun progresse sans la fatigue de l'autre
  // Écrits ici par importance : les premiers ont leur échauffement et une série de plus. Faits muscle par muscle (tidy) : on ne revient jamais à un muscle déjà fini
  const SPLIT = [['Push', 'dvh dvi epv ecp epl tri tr2'], ['Pull', 'tra tih plo epa bic bi2 abd'], ['Legs', 'squ rdl prs isc leg mol'], ['Haut', 'dvm row tiv ecp epl bic tri'], ['Bas', 'hac fes isc leg mol abd']];
  const tidy = l => { const turn = id => l.findIndex(k => SLOT[k][0] === SLOT[id][0]); return [...l].sort((a, b) => turn(a) - turn(b)); };
  const low = g => ['Quadriceps', 'Ischios et fessiers', 'Mollets'].includes(g); // bas du corps
  const PHASE = [['Départ', 3], ['Volume', 2], ['Volume', 2], ['Intensité', 1], ['Décharge', 4]], PAUSE = 14, RUN = 10; // RUN : minutes de tapis à la fin de chaque séance

  // Le cycle avance avec les séances faites, pas avec le calendrier : 3 séances une semaine et 5 la suivante ne le dérèglent pas
  function cycle(p, lifts, today) {
    let n = 0, prev = null;
    for (const d of lifts.map(l => l.d).filter(d => d >= (p.start || '') && d <= today).sort()) { if (prev && gap(prev, d) >= PAUSE) n = 0; n++; prev = d; }
    const away = prev ? gap(prev, today) : 0; if (away >= PAUSE) n = 0;
    n %= p.freq * 5;
    return { week: Math.floor(n / p.freq), done: n % p.freq, away };
  }
  // La prochaine séance. Une semaine finie, on repart à Push ; une semaine coupée, on reprend où elle s'est arrêtée : aucun jour n'est sauté
  // Haut vient de faire travailler tout le haut du corps : le lendemain, les jambes passent devant Push et Pull
  function next(lifts, today) { // lifts : la plus récente d'abord
    const l = lifts[0], name = turnOf(lifts, today); return l?.name === 'Haut' && gap(l.d, today) < 2 && ['Push', 'Pull'].includes(name) ? 'Legs' : name;
  }
  function turnOf(lifts, today) {
    const base = ['Push', 'Pull', 'Legs'], turn = n => base.indexOf(n === 'Bas' ? 'Legs' : n), lead = lifts[0]?.name; // Bas vaut Legs dans le tour : jamais deux séances de jambes de suite
    const one = lifts.at(-1), n = one?.name === 'Haut' ? 3 : turn(one?.name); if (n > 0 && gap(monday(one.d), one.d) >= n) lifts = lifts.concat(base.slice(0, n).reverse().map(name => ({ d: monday(one.d), name }))); // l'app commence en cours de semaine, par Legs par exemple : Push et Pull viennent d'être faits, sans elle
    const day = lifts[0]?.d === today ? addDays(today, 1) : today, mon = monday(day); // séance du jour déjà faite : la prochaine est pour demain au plus tôt
    const week = from => lifts.filter(l => l.d >= from && l.d < addDays(from, 7)).map(l => l.name), full = w => base.every((_, i) => w.some(n => turn(n) === i)), now = week(mon), last = lifts.find(l => turn(l.name) >= 0);
    if (full(now) && !now.includes('Haut')) return 'Haut';
    if (full(now) && lead === 'Haut' && !now.includes('Bas')) return 'Bas';
    if (!last || gap(last.d, day) >= PAUSE || last.d < mon && full(week(addDays(mon, -7))) && lead !== 'Push') return 'Push';
    return base[(turn(last.name) + 1) % 3];
  }
  function program(p, goal, today, lifts = [], light = false) {
    const c = cycle(p, lifts, today), [phase, reserve] = PHASE[c.week], deload = c.week === 4, y = p.years ?? 3, level = y < 1 ? 0 : y < 5 ? 1 : 2, eq = { salle: 's', halteres: 'h', corps: 'c' }[p.equip];
    const usual = SPLIT.slice(0, p.freq); // une semaine habituelle
    const count = (name, i, w) => { // séries d'un exercice selon son importance dans la séance et la semaine du cycle. Legs, seul jour de jambes, garde ses séries en sèche
      if (w === 4) return 2;
      const main = i < (level > 1 ? 3 : 2);
      return (main ? 4 : 3) - (level ? 0 : 1) - (main && level && (w === 0 || goal === 'seche' && name !== 'Legs') ? 1 : 0) + (main && w === 3 && goal === 'masse' ? 1 : 0);
    };
    const weeks = PHASE.map(([n, r], w) => ({ n, rir: r, sets: usual.reduce((s, q) => s + q[1].split(' ').reduce((t, _, i) => t + count(q[0], i, w), 0), 0) }));
    const sessions = SPLIT.map(([name, ids]) => {
      // more : pour les jambes, ce qu'il peut faire d'un autre muscle, pris dans les places que la séance n'a pas. Un hip thrust mis au lieu du leg extension garde ses muscles, ses répétitions et son repos
      const list = ids.split(' '), here = tidy(list), can = a => a[1].includes(eq), names = new Set(here.flatMap(id => SLOT[id][5].map(a => a[0]))), other = {}, taken = new Set();
      for (const k in SLOT) if (!here.includes(k) && low(SLOT[k][0])) for (const a of SLOT[k][5]) if (can(a) && !names.has(a[0])) other[a[0]] ??= [k, a];
      const ex = here.map(id => {
        const i = list.indexOf(id), alts = SLOT[id][5].filter(can), want = p.swaps?.[id], legs = low(SLOT[id][0]), far = legs && !taken.has(want) && other[want]; if (far) taken.add(want);
        const [g, help, lo, hi, rest] = SLOT[far ? far[0] : id], more = legs ? Object.keys(other).filter(q => !here.some(k => k !== id && p.swaps?.[k] === q)) : [];
        const out = names.has(want) && !SLOT[id][5].some(a => a[0] === want); // son remplaçant est déjà à une autre place de cette séance : le suivant de la liste, pas celui qu'il a écarté
        const a = far?.[1] || alts.find(q => q[0] === want) || alts[(Number.isInteger(want) ? want : +out) % alts.length], n = count(name, i, c.week), sets = light ? Math.max(2, n - 1) : n;
        const rir = deload ? 4 : Math.max(1, reserve - (rest <= 75 ? 1 : 0) + (level ? 0 : 1));
        return { id, name: a[0], kind: a[2], alts: alts.map(q => q[0]), more, g, help, sets, lo, hi, rest, rir, warm: i < 2 };
      });
      return { name, ex, min: round((480 + ex.reduce((s, e) => s + e.sets * (e.rest + 40) + 60, 0)) / 60 + RUN, 5) };
    });
    const volume = {}, add = (g, n) => { if (g) volume[g] = (volume[g] || 0) + n; };
    sessions.slice(0, usual.length).forEach(s => s.ex.forEach(e => { add(e.g, e.sets); add(e.help, e.sets / 2); }));
    return { ...c, phase, reserve, deload, level, weeks, sessions, volume };
  }

  const KIND = {}; for (const id in SLOT) for (const a of SLOT[id][5]) KIND[a[0]] = a[2]; // type de chaque exercice, d'après son nom

  // Le dessin de chaque exercice, dans img/ (d'où ils viennent : README). Sans dessin vraiment juste, l'exercice n'est pas ici et garde son icône : jamais l'image d'une autre machine
  const PIC = {
    'Développé couché barre': 'bench-press', 'Développé couché haltères': 'db-bench-press', 'Développé couché machine': 'chest-press-machine', 'Pompes lestées ou pieds surélevés': 'decline-push-up', 'Développé incliné haltères': 'incline-db-press', 'Développé incliné barre': 'incline-bench-press', 'Pompes déclinées': 'decline-push-up',
    'Écarté poulie': 'cable-fly', 'Pec deck': 'pec-deck', 'Écarté haltères': 'db-fly', 'Pompes prise large': 'wide-grip-push-ups',
    'Tractions (lestées si possible)': 'weighted-pull-up', 'Tirage vertical': 'lat-pulldown', 'Pull-over haltère': 'db-pullover', 'Tirage vertical prise serrée': 'v-bar-lat-pulldown', 'Pull-over poulie': 'straight-arm-pulldown', 'Tractions prise neutre': 'neutral-grip-pull-ups',
    'Rowing haltères buste appuyé': 'chest-supported-db-row', 'Rowing poulie assis': 'seated-cable-row', 'Rowing barre': 'barbell-row', 'Rowing haltère un bras': 'single-arm-db-row', 'Rowing machine buste appuyé': 'chest-supported-machine-row', 'Rowing T-bar': 't-bar-row', 'Rowing deux haltères': 'bent-over-db-row',
    'Développé militaire haltères': 'seated-db-press', 'Développé militaire barre': 'ohp', 'Développé épaules machine': 'machine-shoulder-press', 'Pompes pike': 'pike-push-ups', 'Pompes pike tempo lent': 'pike-push-ups',
    'Élévations latérales assis': 'seated-dumbbell-lateral-raise', 'Élévations latérales debout': 'lateral-raise', 'Élévations latérales poulie': 'cable-lateral-raise', 'Face pull': 'face-pull', 'Pec deck inversé': 'machine-reverse-fly', 'Oiseau haltères': 'dumbbell-reverse-fly',
    'Curl incliné haltères': 'incline-db-curl', 'Curl barre EZ': 'ez-bar-curl', 'Curl poulie': 'cable-curl', 'Tractions supination': 'chin-ups', 'Curl marteau': 'hammer-curl', 'Curl pupitre machine': 'machine-preacher-curl', 'Curl concentré': 'concentration-curl',
    'Extension triceps poulie': 'tricep-pushdown', 'Dips': 'dips', 'Barre au front EZ': 'ez-bar-lying-tricep-extension', 'Extension allongé haltères': 'db-skull-crusher', 'Extension poulie au-dessus de la tête': 'cable-overhead-tricep-extension', 'Extension nuque haltère': 'seated-dumbbell-tricep-extension', 'Pompes serrées': 'close-grip-push-ups',
    'Squat barre': 'squat', 'Hack squat': 'hack-squat', 'Goblet squat': 'db-goblet-squat', 'Squat bulgare': 'bulgarian-split-squat', 'Squat bulgare haltères': 'bulgarian-split-squat', 'Presse à cuisses': 'leg-press', 'Fentes marchées': 'walking-lunge', 'Leg extension': 'leg-extension', 'Fentes arrière haltères': 'reverse-lunge',
    'Soulevé de terre roumain barre': 'romanian-deadlift', 'Soulevé de terre roumain haltères': 'dumbbell-romanian-deadlift', 'Soulevé de terre une jambe': 'single-leg-romanian-deadlift', 'Hip thrust barre': 'hip-thrust', 'Hip thrust machine': 'plate-loaded-glute-drive', 'Hip thrust haltère': 'dumbbell-hip-thrust', 'Pont fessier une jambe': 'single-leg-glute-bridge',
    'Leg curl assis': 'seated-leg-curl', 'Leg curl allongé': 'leg-curl', 'Mollets assis machine': 'seated-calf-raise', 'Mollets debout machine': 'machine-calf-raise', 'Mollets haltère': 'dumbbell-calf-raise', 'Mollets une jambe': 'single-leg-calf-raise',
    'Crunch poulie': 'cable-crunch', 'Relevés de jambes': 'hanging-leg-raise', 'Roulette': 'ab-wheel-rollout', 'Tapis': 'tapis'
  };

  // Comment se placer, sous le dessin, avant la première série : le banc, la prise ou les pieds. Une ligne, pas plus. Élévations assis et rowing : ses réglages à lui
  const HOW = {
    'Développé couché barre': 'Mains un peu plus larges que les épaules', 'Développé couché haltères': 'Banc à plat, paumes vers les pieds', 'Développé couché machine': 'Poignées à hauteur de poitrine', 'Développé incliné haltères': 'Banc à 30°, paumes vers l’avant', 'Développé incliné barre': 'Banc à 30°, mains plus larges que les épaules', 'Développé incliné machine': 'Poignées en haut de la poitrine',
    'Écarté poulie': 'Poulies en haut, coudes un peu pliés', 'Pec deck': 'Poignées à hauteur de poitrine, dos collé', 'Écarté haltères': 'Banc à plat, paumes face à face',
    'Tractions (lestées si possible)': 'Mains un peu plus larges que les épaules', 'Tirage vertical': 'Prise large, cuisses calées', 'Pull-over haltère': 'Banc à plat, bras presque tendus', 'Tirage vertical prise serrée': 'Poignée en V, cuisses calées', 'Pull-over poulie': 'Poulie en haut, bras presque tendus', 'Pull-over machine': 'Coudes sur les appuis, dos collé', 'Tractions prise neutre': 'Paumes face à face',
    'Rowing haltères buste appuyé': 'Banc à 45°, paumes face à face', 'Rowing poulie assis': 'Poignée en V, dos droit', 'Rowing barre': 'Buste penché, dos plat', 'Rowing haltère un bras': 'Une main sur le banc, dos plat', 'Rowing machine buste appuyé': 'Prise serrée, poitrine contre l’appui', 'Rowing T-bar': 'Prise serrée, dos plat', 'Rowing deux haltères': 'Buste penché, dos plat',
    'Développé militaire haltères': 'Banc à 80°, paumes vers l’avant', 'Développé militaire barre': 'Mains un peu plus larges que les épaules', 'Développé épaules machine': 'Poignées à hauteur d’épaules, dos collé',
    'Élévations latérales assis': 'Banc à 90°, dos calé, paumes vers le corps', 'Élévations latérales debout': 'Paumes vers le corps, sans élan', 'Élévations latérales poulie': 'Poulie en bas, un bras à la fois', 'Face pull': 'Corde, poulie plus haute que le visage', 'Pec deck inversé': 'Poitrine contre le dossier', 'Oiseau haltères': 'Buste penché, coudes un peu pliés',
    'Curl incliné haltères': 'Banc à 60°, paumes vers l’avant', 'Curl barre EZ': 'Mains largeur d’épaules, coudes fixes', 'Curl poulie': 'Poulie en bas, coudes fixes', 'Curl marteau': 'Paumes face à face, coudes fixes', 'Curl pupitre machine': 'Bras à plat sur le pupitre', 'Curl concentré': 'Coude contre l’intérieur de la cuisse',
    'Extension triceps poulie': 'Corde ou barre, coudes collés au corps', 'Dips': 'Buste droit, coudes serrés', 'Barre au front EZ': 'Banc à plat, coudes fixes', 'Extension allongé haltères': 'Banc à plat, paumes face à face', 'Extension poulie au-dessus de la tête': 'Corde, poulie en bas, dos à la machine', 'Extension nuque haltère': 'Assis, coudes près de la tête',
    'Squat barre': 'Pieds largeur d’épaules, barre sur les trapèzes', 'Hack squat': 'Pieds largeur d’épaules, dos collé', 'Goblet squat': 'Haltère contre la poitrine', 'Squat bulgare': 'Pied arrière sur le banc', 'Squat bulgare haltères': 'Pied arrière sur le banc', 'Presse à cuisses': 'Pieds largeur d’épaules, milieu du plateau', 'Fentes marchées': 'Grand pas, genou près du sol', 'Leg extension': 'Boudin juste au-dessus des pieds, dos collé', 'Fentes arrière haltères': 'Grand pas, genou près du sol',
    'Soulevé de terre roumain barre': 'Barre contre les jambes, dos plat', 'Soulevé de terre roumain haltères': 'Haltères contre les jambes, dos plat', 'Hip thrust barre': 'Haut du dos sur le banc, coussin sur la barre', 'Hip thrust machine': 'Dos collé, pieds largeur du bassin', 'Hip thrust haltère': 'Haut du dos sur le banc',
    'Leg curl assis': 'Boudin juste au-dessus des talons', 'Leg curl allongé': 'Boudin juste au-dessus des talons', 'Mollets assis machine': 'Avant des pieds sur l’appui, talons bien bas', 'Mollets debout machine': 'Avant des pieds sur l’appui, talons bien bas', 'Mollets à la presse': 'Avant des pieds en bas du plateau', 'Mollets haltère': 'Avant du pied sur une marche',
    'Crunch poulie': 'À genoux, corde contre la tête', 'Relevés de jambes': 'Suspendu, sans élan', 'Roulette': 'À genoux, ventre serré'
  };

  /* ---------- Progression ---------- */
  const e1rm = s => s.kg * (1 + s.reps / 30);
  const LEGS = ['Quadriceps', 'Ischios et fessiers'];
  // Plus petit ajout réellement chargeable : 2 × 1,25 kg sur une barre, l'haltère suivant, une plaque de machine
  // Des haltères de 12,5 ou 25 kg déjà notés montrent une salle qui va de 2,5 en 2,5 et non de 2 en 2
  const byHalf = hist => hist.some(h => h.sets?.some(({ kg }) => kg % 2.5 === 0 && (kg % 1 || kg > 10 && kg % 2)));
  const step = (ex, kg, hist) => ex.kind === 'd' ? (byHalf(hist) ? 2.5 : kg < 10 ? 1 : 2) : ex.kind !== 'c' && kg >= 100 && LEGS.includes(ex.g) ? 5 : 2.5;
  const reps = n => `${n} répétition${n > 1 ? 's' : ''}`;
  // Double progression : d'abord les répétitions, ensuite la charge. hist : du plus récent au plus ancien { d, sets, rir, deload }
  function nextLoad(ex, hist, o = {}) {
    const h = hist.filter(s => s.sets?.length && !s.deload), last = h[0], body = ex.kind === 'c', rir = ex.rir;
    if (!last) return { kg: null, reps: ex.lo, why: body ? `Première fois : arrête-toi ${reps(rir)} avant l’échec` : `Première fois : prends une charge qui te laisse ${reps(rir)} en réserve` };
    const kg = Math.max(...last.sets.map(s => s.kg)), top = last.sets.filter(s => s.kg === kg), low = Math.min(...top.map(s => s.reps)), was = last.rir ?? rir;
    const st = step(ex, kg, hist), down = v => Math.max(ex.kind === 'b' ? Math.min(20, kg) : 0, Math.floor(v / st + 1e-6) * st), fit = r => clamp(Math.round(r), ex.lo, ex.hi);
    const best = kg * (1 + (low + was) / 30); // charge maximale estimée, réserve comprise
    if (o.deload) return { kg: down(kg * .85), reps: ex.lo, why: kg ? 'Décharge : 15 % de moins, tu récupères' : 'Décharge : reste loin de l’échec, tu récupères' };
    const seen = hist.find(s => s.sets?.length), away = o.today && seen.d ? gap(seen.d, o.today) : 0; // la séance de décharge compte aussi
    if (away >= 28) return { kg: down(kg * .9), reps: ex.lo, why: `${away} jours sans cet exercice : reprends ${kg ? '10 % plus léger' : 'avec moins de répétitions'}` };
    const next = low + 1 + was - rir, up = 30 * (best / (kg + st) - 1) - rir; // répétitions attendues : à la même charge, puis au poids suivant
    // De 10 à 12 kg, il y a 20 % d'écart : quelques répétitions de plus d'abord, sinon la séance suivante échoue. Trois séances de suite en haut : on monte quand même
    const held = h.length > 2 && h.slice(0, 3).every(s => s.sets.every(q => q.kg === kg && q.reps >= ex.hi)), far = !body && st / kg > .08 && up < ex.lo && low < ex.hi + 5 && !held;
    // Toutes les séries en haut de la fourchette, avec une répétition de tolérance sur l'ensemble
    if (low >= ex.hi || top.length > 2 && low === ex.hi - 1 && top.filter(s => s.reps < ex.hi).length === 1) {
      if (o.light) return { kg, reps: ex.hi, why: 'Petite forme : garde la charge, tu monteras la prochaine fois' };
      if (top.length < 2) return { kg, reps: ex.hi, why: `Réussis ${reps(ex.hi)} sur deux séries pour monter la charge` };
      if (!kg) return { kg: 0, reps: ex.hi, why: 'Toutes tes séries sont réussies : ajoute du lest ou ralentis la descente' };
      if (far) return { kg, reps: Math.max(ex.lo, next), why: `Même charge : +${fr(st)} kg serait trop d’un coup, gagne encore des répétitions` };
      return { kg: kg + st, reps: body ? ex.lo : fit(up), why: `Toutes tes séries sont réussies : +${fr(st)} kg` };
    }
    const missed = s => Math.min(...s.sets.map(x => x.reps)) < ex.lo, twice = missed(last) && h[1] && missed(h[1]);
    if (kg && (next < ex.lo || twice)) {
      const to = body ? Math.max(0, kg - st) : Math.min(down(best / (1 + (ex.lo + 1 + rir) / 30)), down(kg - st));
      return { kg: to, reps: Math.min(ex.hi, ex.lo + 1), why: twice ? 'Deux séances trop lourdes : charge réduite' : was < rir ? `Charge réduite pour garder ${reps(rir)} en réserve` : 'Trop lourd la dernière fois : charge réduite' };
    }
    if (o.light) return { kg, reps: fit(next - 1), why: 'Petite forme : même charge, sans chercher à progresser' };
    const same = body && !kg ? '' : 'Même charge, '; // sans lest, il n'y a pas de charge à garder
    return { kg, reps: fit(next), why: next > low ? (same ? same + 'au' : 'Au') + ' moins une répétition de plus' : (same || 'Mêmes répétitions, ') + `en gardant ${reps(rir)} en réserve` };
  }
  const hist = (lifts, name) => lifts.map(l => { const e = (l.ex || []).find(e => e.n === name); return e && { d: l.d, sets: e.sets, rir: e.rir, deload: l.deload }; }).filter(x => x?.sets?.length); // un exercice, de la séance la plus récente à la plus ancienne
  // Un record : jamais une série aussi forte sur cet exercice. Sans lest, ce sont les répétitions qui comptent. Rien la première fois : il n'y a rien à battre. Au-delà de 20 répétitions, elles ne disent plus la force
  const power = (kind, s) => kind === 'c' && !s.kg ? s.reps / 1000 : s.kg * (1 + Math.min(s.reps, 20) / 30);
  function record(kind, past, set) { // past : voir hist. Renvoie la meilleure série d'avant
    const l = past.filter(h => !h.deload).flatMap(h => h.sets).filter(s => s.reps > 0 && (s.kg > 0 || kind === 'c')); if (!l.length) return null;
    const was = l.reduce((a, b) => power(kind, b) > power(kind, a) ? b : a); return power(kind, set) > power(kind, was) * 1.0001 ? was : null;
  }
  const best = (kind, sets) => sets.reduce((a, b) => power(kind, b) > power(kind, a) ? b : a);
  const pair = n => KIND[n] === 'd' && !/haltère(?!s)|Goblet|concentré/.test(n); // deux haltères de 20 kg, c'est 40 kg soulevés
  const lifted = l => Math.round(l.ex.reduce((s, e) => s + e.sets.reduce((a, q) => a + q.kg * q.reps, 0) * (pair(e.n) ? 2 : 1), 0)); // kilos soulevés dans une séance
  const heavy = pr => pr.sort((a, b) => (b.set.kg > b.was.kg) - (a.set.kg > a.was.kg)); // une charge jamais soulevée passe avant une répétition de plus
  function outcome(l, lifts) { // ce qu'une séance a donné : ses records, ses kilos, et ce qu'elle a de plus que la précédente du même nom
    const before = lifts.filter(q => q.id !== l.id && (q.d < l.d || q.d === l.d && q.at < l.at)), was = before.find(q => q.name === l.name && !q.deload), kg = lifted(l);
    const pr = l.deload ? [] : heavy(l.ex.map(e => { const set = best(KIND[e.n], e.sets), old = record(KIND[e.n], hist(before, e.n), set); return old && { n: e.n, set, was: old }; }).filter(Boolean));
    return { kg, sets: l.ex.reduce((s, e) => s + e.sets.length, 0), more: was && !l.deload ? kg - lifted(was) : null, pr };
  }
  // La régularité se compte à la semaine. Elle est tenue dès freq − 1 séances : un jour raté n'enlève rien. Une semaine manquée met en pause, deux de suite font repartir le compte
  function streak(lifts, freq, today) {
    const mon = monday(today), first = lifts.length ? lifts.reduce((a, l) => l.d < a ? l.d : a, today) : null, count = from => lifts.filter(l => l.d >= from && l.d < addDays(from, 7)).length, on = new Set(lifts.map(l => l.d));
    const need = from => Math.max(1, Math.ceil((freq - 1) * (first > from ? 7 - gap(from, first) : 7) / 7)), held = from => count(from) >= need(from); // la toute première semaine commence le jour de la première séance
    let weeks = first && held(mon) ? 1 : 0, off = 0; if (first) for (let from = addDays(mon, -7); addDays(from, 6) >= first; from = addDays(from, -7)) { if (held(from)) { weeks++; off = 0; } else if (++off > 1) break; }
    return { week: Array.from({ length: 7 }, (_, i) => on.has(addDays(mon, i))), now: gap(mon, today), done: count(mon), goal: freq, weeks };
  }
  // Va-t-il s'entraîner aujourd'hui ? Ses jours habituels d'abord ; sans assez de recul, un jour sur deux ; et toujours s'il ne reste que juste assez de jours
  function gymDay(lifts, freq, today) {
    const s = streak(lifts, freq, today), left = freq - s.done, did = n => lifts.some(l => l.d === addDays(today, -n)); if (left <= 0 || did(0) || did(1) && did(2) && did(3)) return false;
    const old = lifts.some(l => gap(l.d, today) >= 21), same = [7, 14, 21, 28].filter(did).length; return left >= 7 - s.now || (old ? same > 1 : !did(1) || !did(2));
  }
  const gymHour = lifts => { const l = lifts.slice(0, 9).filter(l => l.at && dayOf(l.at) === l.d).map(l => { const t = new Date(l.at - (l.dur || 60) * 6e4); return t.getHours() + t.getMinutes() / 60; }).sort((a, b) => a - b); return l.length > 2 ? l[l.length >> 1] : 18; }; // l'heure où il commence d'habitude
  function recap(days, intake, lifts, t, freq, from, today) { // une semaine, du lundi au dimanche. focus : la seule chose à changer
    const to = addDays(from, 6), r = review(intake, from, to, today, t.kcal), w = balance(days, from, to, today), l = lifts.filter(q => q.d >= from && q.d <= to), pr = heavy(l.flatMap(q => outcome(q, lifts).pr)), way = { seche: -1, masse: 1, maintien: 0 }[t.goal], enough = r.n > 2;
    const ok = { lift: l.length >= freq - 1, w: !w || w.by == null ? null : way ? w.by * way > 0 : Math.abs(w.by) < .8, kcal: enough ? Math.abs(r.kcal / t.kcal - 1) <= .1 : null, p: enough ? r.p >= t.p * .9 : null };
    const focus = !enough ? 'note' : r.kcal < t.kcal * .75 ? 'eat' : r.p < t.p * .85 ? 'p' : r.kcal > t.kcal * 1.1 && r.alcool / r.n > (r.kcal - t.kcal) * .6 ? 'drink' : r.kcal > t.kcal * 1.1 ? 'less' : !ok.lift ? 'lift' : 'go';
    return { from, to, ...r, w, lifts: l.length, goal: freq, pr, ok, focus, any: !!(l.length || w || r.days.some(q => q.kcal)) };
  }
  function warmup(ex, kg) { // séries de montée avant les exercices lourds
    if (!(kg >= ({ b: 40, m: 40, d: 14 }[ex.kind] || Infinity))) return [];
    const out = [], bar = ex.kind === 'b';
    for (const [f, reps] of bar ? [[0, 10], [.5, 6], [.7, 4], [.85, 2]] : [[.5, 8], [.75, 4]]) {
      const v = Math.max(bar ? 20 : 0, round(kg * f, ex.kind === 'd' ? 2 : 5));
      if (v < kg * .93 && v > (out.length ? out[out.length - 1].kg : 0)) out.push({ kg: v, reps });
    }
    return out;
  }
  function plates(kg) { // disques par côté, barre de 20 kg
    let side = (kg - 20) / 2; const out = [];
    for (const p of [25, 20, 15, 10, 5, 2.5, 1.25]) while (side >= p - 1e-9 && out.length < 9) { out.push(p); side -= p; }
    return out;
  }

  /* ---------- Aliments ---------- */
  const portion = (food, g) => ({ n: food.n, g: Math.round(g), kcal: Math.round(food.kcal * g / 100), p: r1(food.p * g / 100), c: r1(food.c * g / 100), f: r1(food.f * g / 100) });
  const total = l => l.reduce((t, x) => ({ kcal: t.kcal + x.kcal, p: t.p + x.p, c: t.c + x.c, f: t.f + x.f }), { kcal: 0, p: 0, c: 0, f: 0 });
  const BY = new Map(FOODS.map(f => [norm(f.n), f])), known = n => BY.get(norm(n));
  const booze = n => /^(bi[eè]re|vin|champagne|cidre|pastis|ricard|whisky|rhum|vodka|gin(?:[ -]?toni[ck])?|porto|martini|mojito|punch|sangria|spritz|kir|liqueur|alcool)s?(?![a-zà-ÿ])/i.test(n); // compté en calories, mais ne remplace pas un repas
  function units(n, g) { // « 100 g d'œufs » devient « 2 œufs »
    const u = known(n)?.u; if (!u) return '';
    const k = g / u.g, near = k < 1 ? round(k, .5) : round(k, k < 4 ? .5 : 1);
    return near >= .5 && Math.abs(k - near) / k < .13 ? `${fr(near)} ${near >= 2 ? u.many : u.one}` : '';
  }
  const opens = (n, w) => new RegExp('(^|[^a-z0-9])' + w.replace(/[^a-z0-9 ]/g, '.')).test(n); // un mot de n commence par w
  // Recherche : tous les mots tapés doivent être là, sauf les petits (« capsule de café »). own : aliments déjà notés, pour 100 g
  function search(q, own = []) {
    const every = norm(q).split(/[^a-z0-9]+/).filter(Boolean), big = every.filter(w => !/^(d|de|du|des|l|la|les?|un|une|a|aux?|et|en)$/.test(w)), words = big.length ? big : every, one = w => w.length > 3 ? w.replace(/s$/, '') : w, seen = new Set(), hit = [];
    if (words.length) for (const f of [...own, ...FOODS]) {
      const n = norm(f.n), all = f.alt ? `${n} ${norm(f.alt)}` : n; if (seen.has(n)) continue; seen.add(n);
      const s = words.every(w => opens(all, w)) ? (n.startsWith(words[0]) ? 0 : 1) : words.every(w => opens(all, one(w))) ? 2 : words.every(w => all.includes(one(w))) ? 3 : 9;
      if (s < 9) hit.push({ f, s, rank: n === every.join(' ') ? -9 : s - (f.role === 'X' ? 0 : 1) }); // d'abord le nom exact, puis tes aliments et ceux des menus
    }
    const top = hit.filter(x => x.s < 3); // « œuf » ne doit pas proposer « bœuf »
    return (top.length ? top : hit).sort((a, b) => a.rank - b.rank).slice(0, 7).map(x => x.f);
  }

  /* ---------- Menus ---------- */
  // nom, part de la journée, étiquette des aliments, décalage de rotation, jours avant de changer (cuisiner une fois pour deux jours)
  const MEALS = [['Petit-déjeuner', .25, 'd', 0, 3], ['Déjeuner', .32, 'r', 1, 2], ['Collation', .15, 'd', 2, 3], ['Dîner', .28, 'r', 4, 2]];
  const mealAt = h => h < 4 ? 3 : h < 11.5 ? 0 : h < 15 ? 1 : h < 18 ? 2 : 3; // avant 4 h, c'est encore le dîner de la veille (voir dayOf). Le petit-déjeuner va jusqu'à 11 h 30
  // Moment dit avec des mots : « à midi », « hier soir ». Rien, plusieurs repas dans la phrase, ou « les restes d'hier », « comme hier » : m reste vide et l'heure décide
  const SAID = [/\b(ce|hier|le|au) matin\b/, /(^|\b(a|ce|hier|le|pour) )midi\b|\bdej(eune[rsz]?)?\b/, /\bgouter\b|\bcollation\b|\bapres[ -]midi\b/, /\b(ce|hier|le|au) soir\b|\bdine[rsz]?\b|\bsouper\b/];
  function whenIn(text) {
    const s = norm(text).replace(/\bp(e|')?tit[ -]?dej[a-z]*/g, 'ce matin'), l = [0, 1, 2, 3].filter(i => SAID[i].test(s)), h = !l.length && /\b(a|vers) (\d\d?) ?h(eures?)?\b/.exec(s.replace(/(\dh)\d\d\b/g, '$1'))?.[2]; // « vers 13h30 »
    if (/\b(restes?|comme|pareil|memes?)\b|\bd'(avant[ -])?hier\b/.test(s)) return { m: null, back: 0 };
    return { m: l.length === 1 ? l[0] : h > 3 && h < 24 ? mealAt(+h) : null, back: /\bavant[ -]hier\b/.test(s) ? 2 : /\bhier\b/.test(s) ? 1 : 0 };
  }
  const WEEK = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'], MONTH = ['janv', 'fevr', 'mars', 'avr', 'mai', 'juin', 'juil', 'aout', 'sept', 'oct', 'nov', 'dec'];
  function daysIn(text, now = new Date()) { // les jours passés qu'un message nomme, avec leur date : « hier soir », « vendredi midi », « le 24 décembre ». Un jour de la semaine est le dernier venu, aujourd'hui compris
    const s = norm(text), T = iso(now), o = {}, m = /\ble (\d\d?)(?:er)? (janv|fevr|mars|avr|mai|juin|juil|aout|sept|oct|nov|dec)/.exec(s);
    if (/\bavant[ -]hier\b/.test(s)) o['avant-hier'] = addDays(T, -2); if (/\bhier\b/.test(s.replace(/avant[ -]hier/g, ''))) o.hier = addDays(T, -1); if (/\bla veille\b/.test(s)) o['la veille'] = addDays(T, -1);
    WEEK.forEach((d, i) => { const q = new RegExp(`\\b${d}\\b( dernier| passe)?(?! prochain)`).exec(s); if (q) o[d] = addDays(T, -((now.getDay() - i + 7) % 7 || (q[1] ? 7 : 0))); });
    if (m) { const day = y => `${y}-${String(MONTH.indexOf(m[2]) + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`, y = now.getFullYear(), d = day(y) > T ? day(y - 1) : day(y); if (addDays(d, 0) === d) o[`le ${+m[1]} ${m[2]}`] = d; }
    return o;
  }
  const most = f => /poudre/.test(f.n) ? 60 : f.role === 'P' ? (f.tag.includes('l') ? 300 : f.u ? 200 : 350) : f.role === 'C' ? (f.kcal > 200 ? 150 : 500) : f.kcal > 800 ? 25 : f.kcal > 400 ? 50 : 150;
  const least = f => f.role === 'P' ? (/poudre/.test(f.n) ? 10 : 40) : f.role === 'C' ? (f.kcal > 200 ? 20 : 50) : 5; // en dessous, l'aliment ne vaut pas la peine d'être cuit

  // t : cible du jour. prefs : aliments retirés (no), protéine en poudre utilisée (whey). shift : décalages choisis. eaten et open : ce qui est déjà mangé et les repas qui restent
  function menu(t, prefs = {}, day = 0, shift = [], eaten = null, open = [0, 1, 2, 3], full = false) { // full : ce repas doit combler ce qu'il manque, pas seulement prendre sa part
    const get = (role, tag, k) => { // un aliment retiré laisse sa place au suivant : le reste du menu ne bouge pas
      const l = FOODS.filter(f => f.role === role && (!tag || f.tag.includes(tag)) && (prefs.whey || !/poudre/.test(f.n)));
      for (let q = 0; q < l.length; q++) { const f = l[(k + q) % l.length]; if (!prefs.no?.includes(f.n)) return f; }
      return null;
    };
    const spare = prefs.no?.includes('Jambon de dinde') ? null : known('Jambon de dinde'); // matin et collation, quand tous les laitages sont retirés
    const lean = (prefs.whey ? ['Whey, protéine en poudre', 'Skyr nature', 'Fromage blanc 0 %'] : ['Skyr nature', 'Fromage blanc 0 %']).filter(n => !prefs.no?.includes(n)).map(known)[0]; // ce qui complète les protéines pour peu de calories
    const used = new Set(), parts = open.reduce((s, i) => s + MEALS[i][1], 0);
    return open.map(i => {
      const [name, share, tag, k, every] = MEALS[i], turn = k + Math.floor(day / every) + (shift[i] || 0);
      const want = {}; for (const m of ['kcal', 'p', 'c', 'f']) want[m] = eaten ? clamp((t[m] - eaten[m]) * share / parts, t[m] * share * .3, t[m] * share * (full && m === 'p' ? 2.2 : 1.35)) : t[m] * share;
      const more = full && lean && tag === 'r' && want.p > 58 && want.kcal > 350 ? [portion(lean, lean.u ? lean.u.g * (lean.u.one === 'pot' && want.p > 75 ? 2 : 1) : 200)] : [];
      const solve = (foods, base) => { // ajuste les trois quantités, puis arrondit à l'unité vendue
        const g = [0, 0, 0], fix = [], key = ['p', 'c', 'f'];
        for (let n = 0; n < 60; n++) {
          foods.forEach((x, j) => {
            if (!x || fix[j]) return;
            let rest = want[key[j]] - base.reduce((s, b) => s + b[key[j]], 0);
            foods.forEach((y, m) => { if (y && m !== j) rest -= y[key[j]] * g[m] / 100; });
            g[j] = clamp(rest / x[key[j]] * 100, 0, most(x) * clamp(want.kcal / 700, 1, 1.4));
          });
          if (n === 30) foods.forEach((x, j) => { if (x?.u?.strict) { g[j] = round(g[j], x.u.g); fix[j] = 1; } else if (x && g[j] < least(x)) { g[j] = 0; fix[j] = 1; } });
        }
        return foods.map((x, j) => x && g[j] > 0 ? portion(x, fix[j] ? g[j] : round(g[j], g[j] < 30 ? 1 : 5)) : null).filter(q => q && q.g > 0).concat(base);
      };
      const side = tag === 'r' ? get('V', '', turn) : get('R', '', turn), carb = get('C', tag, turn), fat = get('F', tag, turn); let best = null;
      for (let o = 0; o < 9; o++) { // garde la première source de protéines qui tient dans la cible
        const base = [...(side ? [portion(side, side.u ? side.u.g : tag === 'r' ? 200 : 120)] : []), ...more]; let prot = get('P', tag, turn + o) || (tag === 'd' ? spare : null);
        if (prot && tag === 'd' && prot.u?.strict) { base.unshift(portion(prot, prot.u.g * (want.kcal > 450 ? 3 : 2))); for (let q = 1; q < 6; q++) { const y = get('P', tag, turn + o + q); if (y && !y.u?.strict) { prot = y; break; } } if (prot.u?.strict) prot = spare; }
        const items = solve([prot, carb, fat], base), x = total(items), err = Math.abs(x.kcal / want.kcal - 1) + Math.max(0, 1 - x.p / want.p) + (prot && used.has(prot.n) ? .15 : 0);
        if (!best || err < best.err) best = { err, items };
        if (err < .06) break;
      }
      best.items.forEach(x => known(x.n).role === 'P' && x.n !== more[0]?.n && used.add(x.n));
      return { i, name, items: best.items, total: total(best.items) };
    });
  }
  // Trois idées pour un seul repas, avec ce qu'il reste à manger aujourd'hui. Chacune a sa propre source de protéines ; au petit-déjeuner, où il y en a peu, la même revient avec autre chose autour. S'il manque beaucoup de protéines et que c'est le dernier repas, un laitage maigre les complète
  function options(t, prefs, day, shift, eaten, open, i, n = 3) {
    const at = open.indexOf(i), out = [[], [], []], seen = new Set(), of = (m, r) => m.items.filter(q => r.includes(known(q.n).role)).map(q => q.n).join();
    for (let s = 0; s < 14 && out[0].length < n + 3; s++) { const a = [...shift]; a[i] = (a[i] || 0) + s; const m = menu(t, prefs, day, a, eaten, open, true)[at], k = m && ['P', 'PC', 'PCVRF'].map(r => r + of(m, r)), fresh = k?.findIndex(q => !seen.has(q)); if (!m || !of(m, 'P') || fresh < 0) continue; out[fresh].push({ ...m, s }); k.forEach(q => seen.add(q)); } // une autre viande d'abord, sinon un autre féculent, sinon un autre fruit
    const goal = (t.p - eaten.p) * (open.length === 1 ? 1 : .6), miss = m => Math.max(0, 1 - m.total.p / Math.max(20, goal)); // les plus justes d'abord, puis dans l'ordre de la rotation
    const best = l => l.sort((a, b) => Math.round(miss(a) * 5) - Math.round(miss(b) * 5) || a.s - b.s); return out.flatMap(best).slice(0, n);
  }
  // Ses repas habituels à ce moment de la journée, le plus fréquent d'abord. sets : { jour + repas : aliments }
  function usual(sets, m, today) {
    const seen = {}; for (const k of Object.keys(sets).sort()) { const d = k.slice(0, 10); if (+k.slice(10) !== m || d >= today || gap(d, today) > 45) continue; const q = (seen[sets[k].map(q => q.n).sort().join('|')] ??= { n: 0 }); q.n++; q.k = k; }
    return Object.values(seen).sort((a, b) => b.n - a.n || (b.k > a.k ? 1 : -1));
  }
  // La seule chose à faire maintenant. h : l'heure. eaten : les quatre repas, notés ou non. live : séance commencée. weigh : pesée à refaire. train : jour de séance, vers start. left : ce qu'il reste à manger. skip : ce qu'il a repoussé aujourd'hui
  function moment({ h, eaten, live = false, weigh = false, train = false, start = 18, left = { kcal: 0, p: 0 }, skip = [] }) {
    const t = h < 4 ? h + 24 : h, slot = mealAt(h), todo = m => !eaten[m] && !skip.includes('m' + m);
    if (live) return { k: 'resume' };
    if (weigh && t < 11.5 && !eaten[0] && !skip.includes('weigh')) return { k: 'weigh' }; // à jeun
    if (train && !skip.includes('train') && t >= start - 1.5 && t < start + 2) return { k: 'train' };
    if (slot !== 2 && todo(slot)) return { k: 'meal', m: slot, early: slot === 1 ? t < 12.75 : slot === 3 && t < 20 };
    const missed = [1, 0].find(m => m < slot && todo(m)); if (missed != null) return { k: 'missed', m: missed };
    if (slot === 2 && todo(2) && left.kcal > 250) return { k: 'meal', m: 2, early: true };
    if (train && !skip.includes('train') && t < 21) return { k: 'train' };
    return { k: 'done', top: t >= 18 && left.p >= 15 && left.kcal >= 90 && !skip.includes('top') };
  }
  // Liste de courses : poids cuits ramenés au poids cru à acheter
  const DRY = { 'Riz cuit': .36, 'Pâtes cuites': .42, 'Semoule de couscous cuite': .42, 'Boulgour cuit': .36, 'Quinoa cuit': .36 };
  function shopping(menus) {
    const sum = {}; menus.flat().forEach(m => m.items.forEach(x => sum[x.n] = (sum[x.n] || 0) + x.g));
    return Object.entries(sum).map(([n, g]) => {
      const f = known(n), cooked = / cuit/.test(n), raw = round(g * (cooked ? DRY[n] ?? (f.role === 'P' ? 1.35 : 1.05) : 1), 10);
      return { role: f.role, n: n.replace(/ cuit(e?s?)( |$)/, ' cru$1$2'), g: raw, u: units(n, raw) };
    }).sort((a, b) => 'PCVRF'.indexOf(a.role) - 'PCVRF'.indexOf(b.role) || b.g - a.g);
  }
  /* ---------- Photo de l'assiette, capture d'une commande ---------- */
  // Questions posées à Claude, une pour des images, une pour des mots. S'il reprend un nom de la liste, les calories viennent de la table de l'app : il n'estime alors que les grammes
  const said = JSON.stringify, line = q => `${q.n} ${q.g} g${known(q.n) || !q.kcal ? '' : ` (${q.kcal} kcal, p ${q.p}, c ${q.c}, f ${q.f})`}`, whole = l => l.map(line).join(' ; ');
  const FAT = all => `- Compte sur une ligne à part l'huile, le beurre ou la sauce qui se voit. Cuisson ou assaisonnement sans gras visible : 5 g d'huile ${all}. Si ça brille franchement ou si c'est frit : 10 à 15 g. Sauce commandée, même invisible : 40 g, ou 20 g d'huile si c'est huile et citron. Rien pour des fruits, un laitage, un aliment cru sans sauce, ni pour un plat complet de la liste (pizza, burger, lasagnes, pop-corn), qui les contient déjà.`;
  const MIXED = '- Plat mélangé (couscous, gratin, sandwich) : détaille ses composants si tu peux les estimer, sinon une seule ligne.', TOTALS = 'g : grammes mangés. kcal, p (protéines), c (glucides), f (lipides) : totaux pour ces grammes, pas pour 100 g.';
  const names = (usual, read = '') => [
    `- Calories ou macros ${read}données par elle : elles font foi. Une seule ligne par produit, à son nom, avec ces valeurs ramenées à ce qui a été mangé. Si elle les donne pour un nom de la liste, ajoute « (tes chiffres) » à ce nom.`, // sans cet ajout, les valeurs de la liste les remplaceraient
    `- Noms : si l'aliment est dans cette liste, recopie son nom exact ; sinon donne un nom français court (« avec peau » ou pané : seulement si ${read ? 'ça se voit' : 'c\'est dit'}). Liste : ${FOODS.map(f => f.n).join(' ; ')}.`,
    usual.length && `- Ce qu'elle note d'habitude, avec ses quantités : ${whole(usual)}. Sers-t'en seulement pour trancher un doute.`];
  // Règles de lecture d'une image, communes à la photo d'un repas et à celle jointe à un message
  const whole2 = plate => Math.round((plate || 26) ** 2 * .0785) * 10, SCALE = (plate, cm2) => `- Quantité sur une photo : ce qui est servi, cuit, sans os, noyau, coquille ni emballage. Trouve l'échelle dans l'image (${plate ? `ses assiettes plates font ${plate} cm` : 'une assiette plate fait environ 26 cm'}, une fourchette 20 cm, un bol à emporter 15 cm, un grand 18 cm, un verre, une main, une canette), puis mesure chaque aliment. cm2 : la surface qu'il couvre vue de dessus, même si la photo est prise de biais, sans les vides (l'assiette entière fait ${cm2} cm²). d : ses grammes par cm², hauteur habituelle comprise, relevés sur des assiettes pesées : viande, poisson, tomates cerises 1,5 ; œufs 1,4 ; saucisse, fruits en morceaux 1,3 ; pommes de terre 1,1 ; riz, pâtes, semoule, autres légumes 1 ; pizza 0,8 ; feuilles de salade 0,3 ; pop-corn 0,15. Multiplie d par 1,5 dans un bol ou une assiette creuse, jamais parce qu'un tas paraît haut. g = cm2 × d, sans le ramener vers une portion habituelle : on voit facilement trop gros, et une grosse assiette reste une grosse assiette. Seuls un fruit entier, une tranche, un verre, un pot, l'huile et les sauces s'estiment directement en grammes, sans cm2 ni d.`;
  const ORDER = '- Quantité dans un texte : une commande donne les ingrédients, rarement les poids. Prends la portion que sert ce genre d\'endroit, d\'après le nom du plat, sa taille, le nombre d\'articles (« 2x ») et de garnitures. Repères, sauce comprise : salade ou bol composé 350 à 500 g en tout, sandwich ou burger 250 à 400 g, assiette garnie 450 à 600 g. Dans un bol : viande ou poisson 100 à 120 g cuits, base de céréales 100 à 150 g, chaque garniture 20 à 50 g, sauce 30 à 50 g. Vérifie que la somme tient dans ces repères.';
  const BOTH = '- Commande et photo du même plat : la commande dit ce qu\'il y a dedans, la photo dit combien. Recopie dans "commande" les ingrédients qu\'elle détaille, sauce comprise : chacun a sa ligne, mesurée sur la photo. S\'il ne s\'y voit pas, il est mélangé ou dessous : mets sa portion habituelle. Ce plat n\'en contient pas d\'autres : ce que tu crois y voir en plus en est un, mal reconnu. Si elle ne donne que le nom du plat, relève les ingrédients sur la photo.';
  const WRITTEN = '- Texte : une ligne par ingrédient écrit. Un nom abrégé, mal orthographié ou dans une autre langue se devine avec le reste. Laisse de côté les prix, les frais, les couverts et les articles annulés. Ne recopie ni nom de personne ni adresse.', SHARE = '- Plat ou commande pour plusieurs personnes : compte une seule part et dis-le dans la note.';
  const PACK = '- Produit emballé : la photo dit ce que c\'est, pas combien elle en a mangé. Compte le sachet individuel, la barre, le pot ou la canette qu\'on voit à part ; sinon un seul des sachets que le paquet annonce (« 6 étuis de 3 » : un étui de 3) ; sinon la portion écrite. Jamais tout un paquet prévu pour plusieurs fois. Dans la note : combien de pièces tu as comptées, et les calories d\'une seule.';
  const ZOOM = '- Valeurs, grammage ou nombre de pièces écrits trop petit, de biais ou à l\'envers : ne devine pas, demande à les voir en grand. Réponds alors seulement {"zoom":[{"image":1,"x":0.1,"y":0.6,"w":0.3,"h":0.1,"turn":180}]}, avec une zone serrée par texte utile, trois au plus : les valeurs, le poids avec le nombre de sachets ou de pièces. x, y, w, h : fractions de l\'image depuis son coin en haut à gauche. turn : degrés à tourner vers la droite pour remettre le texte droit (0, 90, 180 ou 270).';
  const BALANCE = '- Écran d\'une balance ou de son app (poids, masse grasse) : ce n\'est pas un repas. N\'en compte rien et ajoute "pesee":true à ta réponse.', NEAR = near => `${near > 1 ? `Les ${near} dernières images sont les agrandissements que tu as demandés` : 'La dernière image est l\'agrandissement que tu as demandé'} : lis-y ce qui est écrit.`;
  const LISTED = 'commande : les ingrédients écrits sur une commande, jamais ceux d\'une étiquette ; [] s\'il n\'y en a pas.', SIZED = 'cm2 et d : seulement pour une photo de nourriture, pas pour du texte.', cap1 = t => t[0].toUpperCase() + t.slice(1);
  // photo : nombre d'images du repas, assiette ou texte. zoom : l'app peut en agrandir une zone. near : agrandissements joints à la suite. before, note et fix : première estimation et correction. had : ce qui est déjà noté à ce repas. usual : aliments habituels. plate : diamètre des assiettes
  function plateAsk({ photo = 1, zoom = false, near = 0, fix = '', before = [], note = '', had = [], usual = [], plate = null, meal = 'repas' } = {}) {
    const cm2 = whole2(plate), part = Math.round(cm2 / 40) * 10, { n, g, kcal, p, c, f } = portion(known('Riz cuit'), part);
    return [
      `${photo > 1 ? `Voici ${photo} images d'un même repas (${meal.toLowerCase()}). Ce qui se voit sur plusieurs ne compte qu'une fois : un aliment et son paquet, un plat et sa commande. Chacune est` : `Voici l'image d'un repas (${meal.toLowerCase()}) :`} soit une photo de ce qu'une personne a mangé, soit du texte, en capture ou en photo (commande en ligne, ticket, carte, recette, étiquette). Dis ce qu'elle a mangé et en quelle quantité, pour son suivi de calories.`,
      near > 0 && NEAR(near),
      before.length ? `Tu as déjà estimé ce repas : ${whole(before)}.${note && ` Ta note : ${said(note)}.`} Elle corrige : ${said(fix)}. Sa correction fait foi : renvoie la liste complète, corrigée.` : fix && `Elle précise : ${said(fix)}.`,
      had.length && `Elle a déjà noté à ce repas : ${whole(had)}. Si l'image montre ce même repas, mets "deja":true et renvoie le repas entier, mis à jour avec ce que tu apprends : une photo du plat remplace les quantités devinées d'après une commande, en plus ou en moins, sauf pour ce qui ne s'y voit pas, sauce et huile comprises ; une commande dit les vrais ingrédients du plat, à la place de ceux devinés sur la photo. Ce qui était noté et n'apparaît plus reste dans la liste. Si c'est autre chose qui s'ajoute (un dessert, une boisson, un autre plat), mets "deja":false et ne renvoie que ce qui s'ajoute.`,
      '\nMéthode :',
      '- Relève tout ce qui se mange ou se boit, même à moitié caché ou au bord de l\'image. Laisse de côté l\'eau, le café et le thé sans sucre.',
      SCALE(plate, cm2),
      ORDER, photo > 1 && BOTH, WRITTEN,
      FAT('en tout'), MIXED,
      SHARE, PACK, zoom && ZOOM, BALANCE,
      ...names(usual, 'écrites (étiquette, fiche du plat) ou '),
      '\nRéponds uniquement par un objet JSON de cette forme :',
      `{${had.length ? '"deja":false,' : ''}${photo > 1 ? '"commande":["riz"],' : ''}"items":[${said({ n, cm2: part, d: 1, g, kcal, p, c, f })}],"note":"J\'ai compté 5 g d\'huile, qui ne se voit pas."}`,
      photo > 1 && LISTED, // les recopier d'abord évite d'en oublier un, ou d'en ajouter un qui lui ressemble
      SIZED, TOTALS,
      'note : une phrase courte, en tutoyant la personne, sur ce que tu as supposé ou ce qui reste incertain (huile, viande ou fromage cachés dessous).',
      'Si l\'image ne dit pas ce qu\'elle a mangé (rien à manger, illisible, carte sans plat choisi) : {"items":[],"note":"ce que tu vois et ce qui te manque, en une phrase"}.'
    ].filter(Boolean).join('\n');
  }
  // Repas dits, souvent dictés le soir : toute la journée tient dans un message, et un oubli s'ajoute plus tard au repas nommé. Claude ne renvoie que ce qui change : rien de déjà noté ne peut se perdre
  // desc et fix : ses mots, puis sa correction. list : ce qui est déjà noté, avec sa ligne (row) et son jour (d). mine : numéros des lignes tirées de ce message. meal et day : où va ce qui n'a pas de moment dit. days : { jour nommé : sa date }, quand il parle d'un autre jour
  // past : ses autres jours, regroupés par ligne, et first : le premier jour noté, pour comprendre « comme hier » ou « les biscuits du premier jour ». photo : images jointes, sa commande par exemple. added : celles qui arrivent après coup. zoom, near et plate : comme pour une photo
  const CUP = 40, APART = ['cafe', 'shaker'], long = d => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  function sayAsk({ desc = '', fix = '', list = [], mine = [], usual = [], past = [], first = '', meal = 'Dîner', day = '', days = null, photo = 0, added = 0, zoom = false, near = 0, plate = null } = {}) {
    const cm2 = whole2(plate), { n, g, kcal, p, c, f } = portion(known('Riz cuit'), photo ? Math.round(cm2 / 40) * 10 : 150), the = photo > 1 ? 'les images' : 'l\'image', far = days || list.some(q => q.d !== list[0].d);
    return [
      `Voici le message d'une personne qui note ses repas, souvent dicté à son téléphone :\n${said(desc)}`, // annoncé ainsi : écrit au fil d'une phrase, un message court passait pour un exemple
      mine.length ? `\nTu en as déjà tiré ${mine.length > 1 ? `les lignes ${mine.join(', ')}` : `la ligne ${mine[0]}`} ci-dessous${added ? `, sans ${added > 1 ? 'ces images' : 'cette image'}. Elle vient de l'ajouter : refais d'après elle ce qu'elle détaille, et rien d'autre.${fix && ` Elle précise :\n${said(fix)}`}` : `. Voici maintenant sa correction, qui fait foi :\n${said(fix)}`}` : fix && fix !== desc && `\nElle précise :\n${said(fix)}`,
      photo && `\nElle y joint ${photo > 1 ? `${photo} images, chacune` : 'une image,'} soit une photo de ce qu'elle a mangé, soit du texte, en capture ou en photo (commande en ligne, ticket, étiquette). ${near ? NEAR(near) : ''}
- ${cap1(the)} détaille${photo > 1 ? 'nt' : ''} ce que le message cite : « un bol de salade » et sa commande sont le même plat. Note-le une seule fois, d'après ${the}, une ligne par ingrédient, au repas et au jour que dit le message. Le reste du message se note comme s'il n'y avait pas d'image.
- Une taille dite (« très grand bol ») compte : va vers le haut du repère.
- Un article de la commande dont le message ne parle pas (dessert, boisson) : ne le compte pas, dis-le dans la note. Si le message ne nomme aucun plat (« voici mon déjeuner »), tout ce qu'on voit compte.${list.length ? `
- Si ce plat est déjà noté, sans ses ingrédients ou avec des ingrédients devinés, refais ces lignes : dans "remplace", le numéro de l'ancienne, répété si une ligne en devient plusieurs ; dans "enleve", celles que ${the} contredi${photo > 1 ? 'sen' : ''}t.` : ''}`,
      `\nRelève tout ce qu'elle dit avoir mangé${mine.length ? ` et que ${added ? the + ' détaille' + (photo > 1 ? 'nt' : '') : 'sa correction change'}` : ''}, en quelle quantité et à quel repas, pour son suivi de calories.`,
      list.length && `\nDéjà noté :\n${list.map((q, i) => `${i + 1}. ${far ? long(q.d) + ', ' : ''}${q.row} : ${line(q)}`).join('\n')}\nCes lignes comptent déjà. Ce qu'elle en redit, même avec d'autres mots (« ma salade » pour ses ingrédients), ne le renvoie pas : seulement ce qui manque.\nSi elle change une de ces lignes (autre aliment, autre quantité, autre repas), renvoie la ligne juste, entière, avec le numéro de l'ancienne dans "remplace". Si elle n'en a pas mangé une, mets seulement son numéro dans "enleve". Ne touche pas aux autres.`,
      past.length && `\nSes autres jours${first ? ` (le premier noté : ${long(first)})` : ''}, déjà comptés : n'en renvoie rien de toi-même.
- Quand elle y renvoie (« comme hier », « les biscuits du premier jour », « la même salade que vendredi »), reprends ces lignes telles quelles, noms, grammes et valeurs.
- Quand elle cite d'un mot un produit qui s'y trouve sous son vrai nom (« un paquet de biscuits », « ma barre »), sans en nommer un autre : c'est celui-là, avec ses grammes et ses valeurs, multipliés si elle en a pris plusieurs. Dis-le dans la note. Un plat (« une salade ») n'est pas un produit : estime-le à neuf.
\n${past.map(q => `${long(q.d)}, ${q.row} : ${whole(q.l)}`).join('\n')}`,
      '\nMéthode :',
      '- Message dicté : un mot qui n\'a pas de sens est mal transcrit : retrouve l\'aliment qui sonne pareil. Si elle se reprend (« non, deux »), sa dernière version compte. « Je vais manger » compte comme mangé, sauf pour demain.',
      `- repas : Petit-déjeuner (jusqu'à 11 h 30), Déjeuner (jusqu'à 15 h), Collation (jusqu'à 18 h) ou Dîner (toute la soirée), d'après le moment qu'elle dit. Sans moment dit : celui de ce qu'elle vient de citer, sinon ${meal}. Deux rangements à part, à toute heure : "Café" pour le café et le sucre mis dedans (un café : ${CUP} g, un sucre ou une cuillère : ${known('Sucre').u.g} g), "Shaker" pour la protéine en poudre et la créatine.`,
      days && `- jour : celui où elle l'a mangé. ${Object.entries(days).map(([k, d]) => `${k} : ${long(d)}, ${d}`).join(' ; ')}. Sans jour dit : ${day}.`,
      '- Relève tout ce qui se mange ou se boit, une ligne par aliment et par repas. Laisse de côté l\'eau. Ce qui n\'a presque pas de calories (café, thé, créatine) a sa ligne aussi : elle veut retrouver tout ce qu\'elle a dit.',
      '- Quantité : ce qui est servi, cuit, sans os, noyau ni emballage. Si elle n\'est pas dite, prends une portion servie à table à un adulte sportif. Un nombre dit vaut en tout : « trois cafés avec deux sucres », ce sont deux sucres, sauf si elle dit « chacun » ou « par café ».',
      `- Un plat qui fait le repas, cité sans son contenu (« un bol de salade », « un sandwich ») : compte-le entier, sauce comprise. Un bol de salade est une salade composée (350 à 500 g avec sa garniture), jamais de la salade verte seule${photo ? '' : ' : demande sa commande en image dans la note'}.`,
      '- Seulement ce qu\'elle dit : n\'ajoute aucun aliment qui irait bien avec, ni qu\'elle prend d\'habitude.',
      ...(photo ? ['- Ce qui vient d\'une image :', SCALE(plate, cm2), ORDER, photo > 1 && BOTH, WRITTEN, SHARE, PACK, zoom && ZOOM, BALANCE] : []),
      FAT('par repas'), MIXED, ...names(usual, photo ? 'écrites ou ' : ''),
      '\nRéponds uniquement par un objet JSON de cette forme, sans rien avant ni après. S\'il te manque une précision, ne la demande pas : prends le plus probable et dis-le dans la note.',
      `{${photo > 1 ? '"commande":["riz"],' : ''}"items":[${said({ repas: 'Déjeuner', ...(days && { jour: day }), ...(list.length && { remplace: null }), n, ...(photo && { cm2: g, d: 1 }), g, kcal, p, c, f })}],${list.length ? '"enleve":[],' : ''}"note":"J'ai compté 5 g d'huile pour la cuisson."}`,
      list.length && 'remplace : le numéro de la ligne notée que celle-ci corrige ; null pour un ajout.', photo > 1 && LISTED, photo && SIZED, TOTALS,
      'note : une phrase courte, en tutoyant la personne, sur ce que tu as supposé ou ce qui reste incertain (huile, sauce, taille).',
      `Si elle ne parle d'aucun aliment${list.length ? ', ou si tout est déjà noté' : ''} : "items" vide, et dans la note ce qui manque${list.length ? ', ou « Tout est déjà noté. »' : ''}`
    ].filter(Boolean).join('\n');
  }
  const clean = (s, n) => (typeof s === 'string' ? s : '').replace(/\s+/g, ' ').trim().slice(0, n);
  const nth = v => { const i = num(v); return Number.isInteger(i) && i > 0 ? i : 0; };
  // Réponse que claude.ai n'a pas su lire : coupée en route, un guillemet de trop, ou deux réponses à la suite (la dernière compte). Chaque ligne entière est gardée. null s'il n'y a rien à en tirer
  const CUT = 'La réponse de Claude s\'est arrêtée en route\u00a0: vérifie qu\'il ne manque rien.';
  function salvage(text) {
    const s = String(text ?? ''), json = t => { try { return JSON.parse(t); } catch {} }, at = [...s.matchAll(/\{\s*"(?:deja|commande|items|enleve|note|pesees?|zoom)"\s*:/g)].map(m => m.index); if (!at.length) at.push(0);
    for (const [k, i] of [...at.entries()].reverse()) {
      const t = s.slice(i, at[k + 1]), all = json(t.slice(0, t.lastIndexOf('}') + 1)); if (all && typeof all === 'object') return all;
      const rows = [...t.matchAll(/\{[^{}]*\}/g)].map(m => { // une ligne est un objet sans accolade dedans, lu champ par champ : un guillemet au milieu d'un nom ne le casse pas
        const l = m[0].slice(1, -1).split(/[,\s]*"(\w+)"\s*:\s*/).slice(1), q = {}; for (let j = 0; j < l.length; j += 2) { const v = l[j + 1].trim().replace(/,$/, ''); q[l[j]] = json(v) ?? (v === 'null' ? null : v.replace(/^"|"$/g, '')); } return { q, end: m.index + m[0].length };
      }), foods = rows.filter(r => r.q.n && 'g' in r.q), kg = rows.filter(r => 'w' in r.q), last = foods.at(-1) || kg.at(-1); if (!last) continue;
      const cut = !/^[,\s]*\]/.test(t.slice(last.end)), out = /"enleve"\s*:\s*\[([^\]]*)\]/.exec(t)?.[1], note = /"note"\s*:\s*"([^]*)"\s*\}/.exec(t)?.[1], flag = k => new RegExp(`"${k}"\\s*:\\s*true`).test(t);
      return { items: foods.map(r => r.q), pesees: kg.map(r => r.q), note: cut ? CUT : (note || '').replace(/\\(.)/g, '$1'), ...(out && { enleve: out.split(',') }), ...(flag('deja') && { deja: true }), ...(flag('pesee') && { pesee: true }) };
    }
    return null;
  }
  const spoke = text => { const t = clean(String(text ?? '').replace(/```\w*|[*#`]/g, ''), 1000); return !t || /[{}]|"\w+"\s*:/.test(t) ? '' : t.length > 240 ? t.slice(0, 240).replace(/\s\S*$/, '…') : t; }; // il a répondu par une phrase : elle dit ce qui lui manque
  const CANS = { 'Bière 24 cl': 'Bière 33 cl', 'Bière 33 cl': 'Bière 24 cl' };
  function plateRead(r) { // réponse de Claude : rien n'est cru sur parole. m et d : le repas et le jour dits, cup : la ligne du café (1) ou du shaker (2), of : la ligne notée qu'il corrige, s'il y en a
    const items = [];
    for (const q of (Array.isArray(r) ? r : Array.isArray(r?.items) ? r.items : []).slice(0, 40)) {
      const n = clean(q?.n, 60), g = Math.round(num(q?.g) ?? 0), v = k => Math.max(0, num(q?.[k]) ?? 0); if (!n || !(g > 0 && g <= 3000)) continue;
      const row = norm(clean(q.repas, 20)), m = MEALS.findIndex(([name]) => norm(name) === row), cup = APART.indexOf(row) + 1, at = { ...(m >= 0 && { m }), ...(cup && { cup }), ...(/^20\d\d-\d\d-\d\d$/.test(q.jour) && addDays(q.jour, 0) === q.jour && { d: q.jour }), ...(nth(q.remplace) && { of: nth(q.remplace) }) };
      if (known(n)) { const f = known(n), o = known(CANS[f.n] || ''); items.push({ ...portion(o && g % f.u.g && !(g % o.u.g) ? o : f, g), ...at }); continue; } // cinq bières de 24 cl nommées « 33 cl » : le compte dit laquelle
      const k = Math.min(1, g / (v('p') + v('c') + v('f') || 1)), [p, c, f] = ['p', 'c', 'f'].map(m => r1(v(m) * k)), sum = p * 4 + c * 4 + f * 9; // jamais plus de macros que de grammes
      const kcal = Math.round(Math.min(g * 9, sum > v('kcal') * 1.5 ? sum : v('kcal'))); // calories absentes, ou données pour 100 g : refaites avec les macros. Un vrai zéro (soda sans sucre) se garde
      if (kcal > 0 || num(q.kcal) === 0) items.push({ n: n[0].toUpperCase() + n.slice(1), g, kcal, p, c, f, ...at });
    }
    const out = (Array.isArray(r?.enleve) ? r.enleve : []).map(nth).filter(Boolean);
    const zoom = (Array.isArray(r?.zoom) ? r.zoom : []).slice(0, 3).map(q => { // une marge autour de chaque zone : Claude vise un peu à côté
      const [x, y, w, h] = ['x', 'y', 'w', 'h'].map(k => clamp(num(q?.[k]) ?? -1, -1, 1)), a = w * .15 + .02, b = h * .25 + .02, x0 = Math.max(0, x - a), y0 = Math.max(0, y - b);
      return x >= 0 && y >= 0 && w > 0 && h > 0 && x0 < 1 && y0 < 1 && { n: Math.max(0, Math.round(num(q.image) ?? 1) - 1), x: x0, y: y0, w: Math.min(1, x + w + a) - x0, h: Math.min(1, y + h + b) - y0, turn: ((Math.round((num(q.turn) ?? 0) / 90) % 4) + 4) % 4 };
    }).filter(Boolean);
    return { items, note: clean(r?.note, 240), same: String(r?.deja) === 'true', ...(out.length && { out }), zoom, weigh: String(r?.pesee) === 'true' }; // same : ce repas était déjà noté, la liste le remplace. out : numéros des lignes à enlever. zoom : zones à montrer en grand. weigh : une pesée, à relire avec weighAsk
  }
  function weighAsk(day) { // capture de Zepp Life, ou photo de la balance. day : date de l'image
    return [
      `Voici l'écran d'une balance ou de son app (Zepp Life, par exemple), le ${new Date(day + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}. Relève les pesées qu'on y lit, pour le suivi d'une seule personne.`,
      '- Seulement ce qui est écrit en chiffres : rien d\'estimé sur une courbe, ni poids visé, ni moyenne, ni écart avec une autre pesée.',
      '- d : date de la pesée. « Aujourd\'hui » et « hier » partent du jour de l\'image. Sans année : la date passée la plus proche. null si aucune date n\'est écrite.',
      '- w : poids en kg. bf : masse grasse (graisse corporelle) en %. mm : muscle en kg. vf : graisse viscérale. null pour ce qui n\'est pas écrit.',
      '- Plusieurs pesées le même jour : la plus matinale seulement.',
      `Réponds uniquement par un objet JSON de cette forme : {"pesees":[{"d":"${day}","w":70.2,"bf":18.4,"mm":54.1,"vf":6}],"note":""}`,
      'Si aucun poids n\'est écrit : {"pesees":[],"note":"ce que tu vois à la place, en une phrase courte, en tutoyant la personne"}.'
    ].join('\n');
  }
  function weighRead(r, day, today) { // rien n'est cru sur parole. Rend { jour : { w, bf, mm, vf } }
    const days = {}, at = (q, k, lo, hi) => { const v = num(q[k]); return v >= lo && v <= hi ? v : null; };
    for (const q of (Array.isArray(r?.pesees) ? r.pesees : []).slice(0, 60)) {
      const w = q && at(q, 'w', 30, 300); if (!w) continue; const bf = at(q, 'bf', 3, 65), mm = muscle(w, bf, num(q.mm)), vf = at(q, 'vf', 1, 60);
      let d = /^20\d\d-\d\d-\d\d$/.test(q.d) && addDays(q.d, 0) === q.d ? q.d : day; if (gap(today, d) > 1) d = addDays(d.slice(0, 4) - 1 + d.slice(4), 0); // « 24 déc. », lu en janvier
      if (d > today) d = today; if (gap(d, today) > 730 || days[d]) continue; // après minuit, la journée de l'app n'est pas finie
      days[d] = Object.fromEntries(Object.entries({ w, bf, mm, vf }).filter(e => e[1]).map(([k, v]) => [k, r1(v)]));
    }
    return { days, note: clean(r?.note, 240) };
  }
  // Heure de prise de vue, écrite en clair au début du fichier (EXIF). Une photo de plus de trois jours, ou sans date, compte pour maintenant
  function takenAt(head, now, days = 3) {
    const m = /(20\d\d):(\d\d):(\d\d) (\d\d):(\d\d):\d\d/.exec(head), t = m && new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).getTime();
    return t && t > now - days * 864e5 && t < now ? t : now;
  }
  return { iso, dayOf, dayNum, addDays, gap, num, clamp, r1, round, mean, norm, series, odd, muscle, stats, lowest, firstAim, phase, road, months, review, balance, targets, cycle, next, monday, hist, record, best, lifted, outcome, streak, gymDay, gymHour, recap, options, usual, moment, program, nextLoad, step, warmup, RUN, e1rm, plates, SPLIT, SLOT, KIND, PIC, HOW, PHASE, FOODS, portion, total, known, booze, units, search, MEALS, mealAt, whenIn, daysIn, menu, shopping, plateAsk, sayAsk, CUP, plateRead, salvage, spoke, weighAsk, weighRead, takenAt };
})();
if (typeof module !== 'undefined') module.exports = Core;
