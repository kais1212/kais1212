{
const C = Core, $ = id => document.getElementById(id), main = $('main');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fr = (v, d = 1) => v == null ? '–' : Number(v).toLocaleString('fr-FR', { maximumFractionDigits: d });
const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + fr(Math.abs(v), 2);
const today = () => C.iso(new Date()), uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const nice = d => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const GOAL = { auto: 'Automatique', seche: 'Sèche', recomp: 'Recomposition', maintien: 'Maintien', masse: 'Prise de masse' };

/* ---------- Stockage : documents mensuels {items:{id:{t,…}}}, le plus récent gagne élément par élément ---------- */
const store = {}, dirty = new Set(), LS = 'coach:';
let remote = null, synced = false, flushing = false, status = 'Enregistré sur cet appareil';
const ls = { get(k) { try { return localStorage.getItem(LS + k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(LS + k, v); } catch { status = 'Stockage local indisponible'; } }, del(k) { try { localStorage.removeItem(LS + k); } catch {} } };
try { for (const k of Object.keys(localStorage)) if (k.startsWith(LS + 'd:')) store[k.slice(LS.length + 2)] = JSON.parse(localStorage[k]); JSON.parse(ls.get('dirty') || '[]').forEach(k => dirty.add(k)); } catch {}
const persist = k => { ls.set('d:' + k, JSON.stringify(store[k])); ls.set('dirty', JSON.stringify([...dirty])); };
function merge(k, items) { // renvoie vrai si le local contient du plus récent
  const mine = (store[k] ??= {}); let ahead = false;
  for (const id in items) if (!mine[id] || (items[id].t || 0) > (mine[id].t || 0)) mine[id] = items[id];
  for (const id in mine) if (!items[id] || (mine[id].t || 0) > (items[id].t || 0)) ahead = true;
  return ahead;
}
function put(k, id, v) { (store[k] ??= {})[id] = { ...v, t: Date.now() }; dirty.add(k); persist(k); flush(); }
async function flush() {
  if (!remote || !synced || flushing) return; flushing = true;
  try { while (dirty.size) { const k = [...dirty][0]; dirty.delete(k); try { await remote.doc(k).set({ items: JSON.parse(JSON.stringify(store[k])) }); persist(k); } catch (e) { dirty.add(k); throw e; } } status = 'Synchronisé avec ton compte Claude'; }
  catch { status = 'Synchronisation en attente'; setTimeout(flush, 20000); }
  flushing = false; const s = $('status'); if (s) s.textContent = status;
}
const all = pre => { const o = {}; for (const k in store) if (k.startsWith(pre)) for (const id in store[k]) if (!store[k][id].del) o[id] = store[k][id]; return o; };
const profile = () => store.profile?.me, setProfile = v => put('profile', 'me', { ...profile(), ...v });
const days = () => all('body-'), meals = () => all('food-'), lifts = () => Object.entries(all('lift-')).map(([id, v]) => ({ id, ...v })).sort((a, b) => b.at - a.at);
const mk = (p, d) => p + d.slice(0, 7);
const mealsOf = d => Object.entries(meals()).filter(([, m]) => m.d === d).map(([id, m]) => ({ id, ...m })).sort((a, b) => a.at - b.at);
function addDays(o) { // import en masse, sans effacer les autres mesures du jour
  const cur = days(), ks = new Set(); let n = 0;
  for (const d in o) { const k = mk('body-', d); const { t, ...old } = cur[d] || {}; (store[k] ??= {})[d] = { ...old, ...o[d], t: Date.now() }; dirty.add(k); ks.add(k); n++; }
  ks.forEach(persist); flush(); return n;
}
function ctx() {
  const p = profile(), T = today(), dd = days(), st = C.stats(dd, T), intake = {};
  for (const m of Object.values(meals())) intake[m.d] = (intake[m.d] || 0) + m.kcal;
  const t = p && C.targets(p, st, intake, T), prog = p && C.program(p, t?.goal || 'recomp', T);
  const L = lifts(), last = L[0], idx = p ? (pick ?? (last && last.freq === p.freq ? (last.idx + 1) % p.freq : 0)) : 0;
  return { p, T, dd, st, intake, t, prog, L, idx, eaten: C.total(mealsOf(T)) };
}

/* ---------- État d'écran ---------- */
const TABS = [['jour', 'Jour', 'M4 11l8-7 8 7v9h-5v-6H9v6H4z'], ['seance', 'Séance', 'M2 12h20M6 7v10M9 5v14M15 5v14M18 7v10'], ['repas', 'Repas', 'M7 3v7a2 2 0 004 0V3M9 12v9M17 3c-3 2-3 8 0 9v9'], ['corps', 'Corps', 'M3 18l6-7 4 4 8-10M3 21h18'], ['reglages', 'Données', 'M12 3v12M7 10l5 5 5-5M4 20h16']];
let pick = null, foodDay = null, seed = 0, ai = null, coach = '', busy = false, sample = null, canImg = false, metric = 'w', restT = null, undo = null;
let draft = {}; try { draft = JSON.parse(ls.get('draft') || '{}'); } catch {}
const tab = () => TABS.some(t => t[0] === location.hash.slice(1)) ? location.hash.slice(1) : 'jour';
function toast(msg, back) { const el = $('toast'); el.innerHTML = `<span>${esc(msg)}</span>${back ? '<button data-a="undo">Annuler</button>' : ''}`; undo = back || null; el.className = 'on'; clearTimeout(toast.t); toast.t = setTimeout(() => el.className = '', 6000); }

/* ---------- Dessin : barre chargée ---------- */
const PC = { 25: ['#d9343f', 62], 20: ['#2a63b8', 62], 15: ['#f3b81f', 54], 10: ['#2f9a5e', 45], 5: ['#f6f1ee', 34], 2.5: ['#2b2325', 27], 1.25: ['#b9b3b2', 21] };
function barbell(kg) {
  const ps = kg >= 20 ? C.plates(kg) : [], half = s => { let x = 118, o = ''; for (const p of ps) { const [c, h] = PC[p], w = p >= 10 ? 21 : 13; x += w + 2; const X = s < 0 ? 400 - 130 + 118 - x + 12 : 400 + 130 - 118 + x - w - 12; o += `<rect x="${X}" y="${70 - h}" width="${w}" height="${h * 2}" rx="4" fill="${c}" stroke="#7d121c" stroke-width="1.5"/><rect x="${X + w - 5}" y="${74 - h}" width="3" height="${h * 2 - 8}" fill="#000" opacity=".16"/>`; } return o; };
  return `<svg viewBox="0 0 800 140" role="img" aria-label="Barre chargée à ${fr(kg, 2)} kg"><rect x="60" y="66" width="680" height="8" rx="3" fill="#e9e4e3"/><rect x="60" y="71" width="680" height="3" fill="#a59c9b"/>${[[60, 208], [532, 208]].map(([x, w]) => `<rect x="${x}" y="62" width="${w}" height="16" rx="3" fill="#cfc8c7"/><rect x="${x}" y="72" width="${w}" height="6" rx="2" fill="#958b8a"/>`).join('')}<rect x="264" y="56" width="9" height="28" rx="2" fill="#efeae9"/><rect x="527" y="56" width="9" height="28" rx="2" fill="#efeae9"/>${half(-1)}${half(1)}</svg>`;
}
const histOf = (L, name) => L.map(l => ({ d: l.d, sets: (l.ex || []).find(e => e.n === name)?.sets })).filter(x => x.sets?.length);

/* ---------- Vues ---------- */
const macros = (e, t) => [['Protéines', 'p'], ['Glucides', 'c'], ['Lipides', 'f']].map(([n, k]) => `<div class="macro"><span>${n}</span><b>${fr(e[k], 0)} / ${t[k]} g</b><div class="bar"><i style="width:${C.clamp(e[k] / t[k] * 100, 0, 100)}%"></i></div></div>`).join('');
const opt = (o, v) => Object.entries(o).map(([k, n]) => `<option value="${k}"${k == v ? ' selected' : ''}>${n}</option>`).join('');
function profileForm(p, st) {
  return `<form id="fprofile"><div class="fields">
  <label>Sexe (pour le calcul)<select id="p-sex" required>${opt({ '': 'Choisir', m: 'Homme', f: 'Femme' }, p?.sex || '')}</select></label>
  <label>Âge<input id="p-age" type="number" inputmode="numeric" min="14" max="90" required value="${p?.age || ''}"></label>
  <label>Taille (cm)<input id="p-height" type="number" inputmode="numeric" min="130" max="220" required value="${p?.height || ''}"></label>
  ${p ? '' : `<label>Poids (kg)<input id="p-w" inputmode="decimal" required value="${st.w ? C.r1(st.w) : ''}"></label><label>Masse grasse (%)<input id="p-bf" inputmode="decimal" placeholder="selon Zepp Life" value="${st.bf ? C.r1(st.bf) : ''}"></label>`}
  <label>Séances par semaine<select id="p-freq">${opt({ 3: '3', 4: '4', 5: '5' }, p?.freq || 4)}</select></label>
  <label>Objectif<select id="p-goal">${opt(GOAL, p?.goal || 'auto')}</select></label>
  <label>Matériel<select id="p-equip">${opt({ salle: 'Salle de sport', halteres: 'Haltères à la maison', corps: 'Poids du corps' }, p?.equip || 'salle')}</select></label>
  <label>Aliments à exclure<input id="p-exclude" placeholder="saumon, œufs" value="${esc(p?.exclude)}"></label></div>
  <div class="row">${[['veg', 'Végétarien'], ['nolac', 'Sans laitages'], ['nogluten', 'Sans gluten']].map(([k, n]) => `<label class="ck"><input type="checkbox" id="p-${k}"${p?.[k] ? ' checked' : ''}>${n}</label>`).join('')}</div>
  <button class="go">${p ? 'Enregistrer' : 'Créer mon programme'}</button></form>`;
}
const V = {
  jour(x) {
    if (!x.p) return `<section class="hero"><h1>Ton programme part de tes données</h1><p>Poids, masse grasse, sommeil et repas décident de tes charges et de tes calories.</p>${barbell(100)}</section>
      <section class="band"><h2>Ton profil</h2>${profileForm(null, x.st)}<p class="mute">Après cette étape, importe ton historique Santé et Zepp Life dans « Données ».</p></section>`;
    const s = x.prog.sessions[x.idx], ex = s.ex.find(e => e.bar), n = ex && C.nextLoad(ex, histOf(x.L, ex.name), x.prog.deload), left = x.t ? x.t.kcal - x.eaten.kcal : 0;
    const wk = x.L.filter(l => l.d > C.addDays(x.T, -7)).length;
    const tips = [];
    if (x.st.sleep && x.st.sleep < 6.5) tips.push(`Tu dors ${fr(x.st.sleep)} h en moyenne : vise 7 h ou plus, et enlève une série par exercice si la fatigue se sent.`);
    if (x.st.rate != null && x.t) { const r = x.st.rate / x.st.w * 100; if (x.t.goal === 'seche' && r < -1) tips.push(`Tu perds ${fr(-r)} % de ton poids par semaine : trop vite, tu risques du muscle. Ajoute 150 à 200 kcal.`); if (x.t.goal === 'seche' && r > -.2) tips.push('Le poids ne baisse presque pas : vérifie les quantités notées, puis enlève 100 à 150 kcal.'); if (x.t.goal === 'masse' && r > .5) tips.push('Tu prends vite : la part de gras augmente. Enlève 150 kcal.'); }
    if (x.st.comp && x.st.comp.lean < -1) tips.push(`Masse maigre estimée à ${signed(x.st.comp.lean)} kg en ${x.st.comp.days} jours : garde les charges lourdes et les protéines hautes.`);
    if (x.t?.note) tips.push(x.t.note);
    if (!Object.values(x.dd).some(d => d.steps)) tips.push('Importe ton export Santé dans « Données » pour affiner tes calories avec tes pas réels.');
    return `<section class="hero"><div class="row between"><h1>${esc(s.name)}</h1><button class="go" data-go="seance">Commencer</button></div>
      <p>Semaine ${x.prog.week + 1} sur 5, ${x.prog.phase.toLowerCase()}. ${wk} séance${wk > 1 ? 's' : ''} ces 7 derniers jours.</p>
      ${ex ? `${barbell(n.kg || 20)}<p>${esc(ex.name)} : ${n.kg ? `<b>${fr(n.kg, 2)} kg</b>, ${ex.sets} × ${n.reps}` : 'barre à vide tant que tu n’as pas noté de charge'}</p>` : barbell(60)}</section>
      ${x.t ? `<section class="band"><div class="grid"><div><h2>${left >= 0 ? `Il te reste ${fr(left, 0)} kcal` : `${fr(-left, 0)} kcal au-dessus de la cible`}</h2><p class="mute">Cible ${fr(x.t.kcal, 0)} kcal, ${GOAL[x.t.goal].toLowerCase()}. Dépense ${x.t.measured ? 'mesurée d’après tes repas et ton poids' : 'estimée'} : ${fr(x.t.tdee, 0)} kcal.</p><button data-go="repas">Noter un repas</button></div><div>${macros(x.eaten, x.t)}</div></div></section>` : ''}
      <section class="band"><h2>Tes derniers relevés</h2><div class="figs">${[[fr(x.st.w), 'kg, moyenne 7 jours'], [fr(x.st.bf) + ' %', 'masse grasse'], [x.st.rate == null ? '–' : signed(x.st.rate), 'kg par semaine'], [fr(x.st.steps, 0), 'pas par jour'], [x.st.sleep ? fr(x.st.sleep) + ' h' : '–', 'sommeil']].map(([a, b]) => `<div><span class="num">${a}</span><small>${b}</small></div>`).join('')}</div></section>
      ${tips.length || sample ? `<section class="band"><h2>À ajuster</h2>${tips.map(t => `<p>${esc(t)}</p>`).join('')}${sample ? `<button data-a="coach"${busy ? ' disabled' : ''}>${busy ? 'Analyse en cours…' : 'Demander un bilan à Claude'}</button><p class="pre" id="coach" style="margin-top:14px">${esc(coach)}</p>` : ''}</section>` : ''}`;
  },
  seance(x) {
    if (!x.p) return V.jour(x);
    const s = x.prog.sessions[x.idx], key = `${x.p.freq}-${x.idx}`; if (draft.key !== key) draft = { key, v: {} };
    return `${restT ? `<div id="rest"><span id="restv"></span><button data-a="norest">Arrêter</button></div>` : ''}<section class="hero"><h1>${esc(s.name)}</h1><p>${x.prog.phase}. ${x.prog.deload ? 'Charges allégées, deux séries.' : `Garde ${s.ex[0].rir} répétition${s.ex[0].rir > 1 ? 's' : ''} en réserve à chaque série.`}</p>
      <label>Changer de séance<select id="pick">${opt(Object.fromEntries(x.prog.sessions.map((q, i) => [i, q.name])), x.idx)}</select></label></section>
      <section class="band">${s.ex.map((e, i) => { const h = histOf(x.L, e.name), n = C.nextLoad(e, h, x.prog.deload); return `<div class="ex"><div class="row between"><h3>${esc(e.name)}</h3>${e.canSwap ? `<button class="txt" data-swap="${e.id}">Remplacer</button>` : ''}</div>
        <small>${e.sets} séries de ${e.lo} à ${e.hi}, repos ${e.rest >= 120 ? fr(e.rest / 60) + ' min' : e.rest + ' s'}${h[0] ? `. Dernière fois : ${h[0].sets.map(q => `${fr(q.kg, 2)}×${q.reps}`).join(', ')}` : ''}</small><p class="why">${esc(n.why)}</p>
        ${Array.from({ length: e.sets }, (_, j) => { const k = `${e.id}-${j}`, v = draft.v[k] || {}; return `<div class="set"><b>${j + 1}</b><input id="kg-${k}" data-d="${k}" data-f="kg" inputmode="decimal" aria-label="Kilos, série ${j + 1}" placeholder="${n.kg != null ? fr(n.kg, 2) : ''} kg" value="${esc(v.kg)}"><input id="reps-${k}" data-d="${k}" data-f="reps" inputmode="numeric" aria-label="Répétitions, série ${j + 1}" placeholder="${n.reps} rép." value="${esc(v.reps)}"><button data-done="${k}" data-kg="${n.kg ?? ''}" data-reps="${n.reps}" data-rest="${e.rest}" aria-pressed="${!!v.ok}" aria-label="Valider la série ${j + 1}">✓</button></div>`; }).join('')}</div>`; }).join('')}
      <p style="margin-top:18px" class="mute">✓ valide la série avec la charge proposée si tu n’as rien saisi. Haltères : note le poids d’un seul. Douleur articulaire : arrête l’exercice et remplace-le.</p><button class="go" data-a="savelift">Terminer la séance</button></section>
      <section class="band"><h2>Séries par muscle et par semaine</h2>${Object.entries(x.prog.volume).map(([g, n]) => `<div class="macro"><span>${g}</span><b>${n}</b><div class="bar"><i style="width:${n / 20 * 100}%"></i></div></div>`).join('')}</section>
      <section class="band"><h2>Historique</h2>${x.L.length ? `<ul class="list">${x.L.slice(0, 20).map(l => `<li><span>${nice(l.d)} : ${esc(l.name)}<br><small>${l.ex.reduce((a, e) => a + e.sets.length, 0)} séries, ${fr(l.ex.reduce((a, e) => a + e.sets.reduce((b, q) => b + q.kg * q.reps, 0), 0), 0)} kg soulevés</small></span><button class="txt" data-dell="${l.id}">Supprimer</button></li>`).join('')}</ul>` : '<p>Ta première séance terminée apparaîtra ici.</p>'}</section>`;
  },
  repas(x) {
    if (!x.p || !x.t) return V.jour(x);
    const d = foodDay || x.T, list = mealsOf(d), e = C.total(list), m = C.menu(x.t, x.p, C.dayNum(d) + seed), recent = [...new Map(Object.values(meals()).sort((a, b) => b.at - a.at).map(q => [q.n, q])).values()].slice(0, 6);
    return `<section class="hero"><div class="row between"><h1>${fr(e.kcal, 0)} / ${fr(x.t.kcal, 0)} kcal</h1><label>Jour<input type="date" id="fday" value="${d}" max="${x.T}"></label></div><div style="margin-top:16px">${macros(e, x.t)}</div></section>
      <section class="band"><h2>Ajouter</h2><div class="grid"><form id="ffood"><div class="fields"><label>Aliment<input id="f-n" list="foods" autocomplete="off" required placeholder="Riz cuit"></label><label>Quantité (g)<input id="f-g" inputmode="decimal" required placeholder="150"></label></div><datalist id="foods">${C.FOODS.map(f => `<option value="${esc(f.n)}">`).join('')}</datalist>
        <details><summary>Aliment absent de la liste</summary><p class="mute">Recopie l’étiquette, valeurs pour 100 g.</p><div class="fields">${[['kcal', 'kcal'], ['p', 'Protéines'], ['c', 'Glucides'], ['f', 'Lipides']].map(([k, n]) => `<label>${n}<input id="f-${k}" inputmode="decimal"></label>`).join('')}</div></details><button class="go" style="margin-top:12px">Ajouter</button></form>
      ${sample ? `<div><form id="fai"><label>Ou décris ton repas<textarea id="ai-t" rows="2" placeholder="Une assiette de couscous au poulet, un yaourt"></textarea></label>${canImg ? '<label style="margin-top:10px">Photo (facultatif)<input type="file" id="ai-f" accept="image/*"></label>' : ''}<button style="margin-top:12px"${busy ? ' disabled' : ''}>${busy ? 'Estimation…' : 'Estimer avec Claude'}</button></form>${ai ? `<ul class="list" style="margin-top:12px">${ai.map((q, i) => `<li><span>${esc(q.n)}<br><small>${fr(q.kcal, 0)} kcal, ${fr(q.p, 0)} g prot.</small></span><input style="width:86px" id="aig-${i}" data-aig="${i}" inputmode="numeric" aria-label="Grammes" value="${q.g}"><button class="txt" data-aidel="${i}">Retirer</button></li>`).join('')}</ul><p class="mute">Estimation : corrige les grammes si besoin.</p><button class="go" data-a="aiadd">Ajouter ces ${ai.length} éléments</button>` : ''}</div>` : ''}</div>
      ${recent.length ? `<p class="mute" style="margin-top:18px">Récents</p><div class="row">${recent.map((q, i) => `<button data-again="${esc(q.n)}">${esc(q.n)}${q.g ? `, ${q.g} g` : ''}</button>`).join('')}</div>` : ''}</section>
      <section class="band"><h2>${d === x.T ? 'Mangé aujourd’hui' : 'Mangé ' + nice(d)}</h2>${list.length ? `<ul class="list">${list.map(q => `<li><span>${esc(q.n)}${q.g ? `, ${q.g} g` : ''}<br><small>${fr(q.kcal, 0)} kcal, P ${fr(q.p, 0)}, G ${fr(q.c, 0)}, L ${fr(q.f, 0)}</small></span><button class="txt" data-delf="${q.id}">Supprimer</button></li>`).join('')}</ul>` : '<p>Rien de noté pour ce jour.</p>'}</section>
      <section class="band"><div class="row between"><h2>Menu proposé</h2><button data-a="menu">Autre menu</button></div><div class="grid">${m.map((q, i) => `<div><h3>${q.name}, ${fr(q.total.kcal, 0)} kcal</h3><ul class="list">${q.items.map(f => `<li><span>${esc(f.n)}</span><b>${f.g} g</b></li>`).join('')}</ul><button class="txt" data-ate="${i}">J’ai mangé ça</button></div>`).join('')}</div><p class="mute" style="margin-top:14px">Poids cuits quand c’est indiqué. Valeurs nutritionnelles moyennes. En cas d’allergie, vérifie chaque aliment.</p></section>`;
  },
  corps(x) {
    const M = { w: 'Poids (kg)', bf: 'Masse grasse (%)', mm: 'Masse musculaire (kg)', steps: 'Pas', sleep: 'Sommeil (h)', rhr: 'Fréquence cardiaque au repos' }, c = x.st.comp;
    const best = {}; x.L.slice().reverse().forEach(l => l.ex.forEach(e => { const v = Math.max(...e.sets.map(C.e1rm)); if (v > 0) (best[e.n] ??= []).push(v); }));
    return `<section class="hero"><h1>${c ? `${signed(c.fat)} kg de gras, ${signed(c.lean)} kg de masse maigre` : 'Ton évolution'}</h1><p>${c ? `Estimation sur ${c.days} jours. ` : 'Quatre pesées avec masse grasse sur trois semaines suffisent pour séparer gras et masse maigre. '}Une balance à impédance varie avec l’hydratation : regarde la tendance, pas la mesure du jour.</p></section>
      <section class="band"><label>Mesure<select id="metric" style="max-width:320px;display:block">${opt(M, metric)}</select></label><svg class="chart" id="chart" role="img" aria-label="${M[metric]}, 90 derniers jours" style="margin-top:14px"></svg></section>
      <section class="band"><h2>Ajouter une pesée</h2><form id="fbody"><div class="fields"><label>Date<input type="date" id="b-d" max="${x.T}" value="${x.T}"></label><label>Poids (kg)<input id="b-w" inputmode="decimal"></label><label>Masse grasse (%)<input id="b-bf" inputmode="decimal"></label><label>Muscle (kg)<input id="b-mm" inputmode="decimal"></label></div><button class="go">Enregistrer</button></form></section>
      <section class="band"><h2>Force estimée (1 rép. max)</h2>${Object.keys(best).length ? `<ul class="list">${Object.entries(best).map(([n, a]) => `<li><span>${esc(n)}</span><b>${fr(a[a.length - 1], 0)} kg</b><small>${a.length > 1 ? signed(Math.round(a[a.length - 1] - a[0])) + ' kg' : ''}</small></li>`).join('')}</ul>` : '<p>Se remplit avec tes séances.</p>'}</section>`;
  },
  reglages(x) {
    const n = Object.keys(x.dd).length;
    return `<section class="hero"><h1>Relier tes données</h1><p>${n ? `${fr(n, 0)} jours de mesures enregistrés.` : 'Aucune mesure importée pour l’instant.'} <span id="status">${esc(status)}</span>.</p></section>
      <section class="band"><h2>Importer un fichier</h2><label>Export Santé (.zip ou .xml) ou CSV Zepp Life<input type="file" id="file" accept=".zip,.xml,.csv,application/zip,text/xml,text/csv"></label><p id="prog" class="mute" style="margin-top:10px">Lu directement dans ton téléphone, limité aux 24 derniers mois. Tu peux réimporter sans créer de doublons.</p>
      <details><summary>1. Relier Zepp Life à Santé (une seule fois)</summary><ol><li>Ouvre Santé, touche ta photo en haut à droite, puis Apps.</li><li>Choisis Zepp Life et active tout ce qu’il propose d’écrire.</li></ol><p>Le poids arrive alors dans Santé. Si la masse grasse n’est pas proposée, elle vient du CSV Zepp Life ou d’une saisie dans « Corps ». Le muscle n’existe pas dans Santé : même solution.</p></details>
      <details><summary>2. Exporter Santé</summary><ol><li>Santé, puis ta photo en haut à droite.</li><li>« Exporter toutes les données de santé ».</li><li>Enregistre le .zip dans Fichiers, puis choisis-le ci-dessus.</li></ol></details>
      <details><summary>3. Exporter Zepp Life avec le muscle</summary><ol><li>Dans Zepp Life, cherche « Exporter les données » dans les réglages du compte (l’emplacement change selon la version) et coche les données corporelles.</li><li>Décompresse l’archive reçue.</li><li>Choisis le fichier CSV dont le nom contient BODY.</li></ol><p>Pas d’export dans ta version ? Recopie ta dernière pesée dans « Corps ».</p></details></section>
      <section class="band"><h2>Mise à jour rapide</h2><p>Pour éviter de réexporter chaque semaine, crée un Raccourci iPhone : « Rechercher des échantillons de santé » pour le poids, la masse grasse et les pas, un « Texte » comme l’exemple, puis « Copier dans le presse-papiers ». Colle le résultat ici.</p><form id="fquick"><label>Texte du raccourci, ou sauvegarde<textarea id="q-t" rows="4" placeholder="poids 81,2&#10;graisse 18,4&#10;pas 9000&#10;sommeil 7,2"></textarea></label><div class="row" style="margin-top:12px"><button class="go">Importer</button><button type="button" data-a="backup">Copier une sauvegarde</button></div></form></section>
      ${x.p ? `<section class="band"><h2>Profil et objectif</h2>${profileForm(x.p, x.st)}<p style="margin-top:18px"><button data-a="cycle">Recommencer le cycle de 5 semaines</button></p></section>` : ''}
      <section class="band"><p class="mute">Ces calculs sont des estimations pour adulte en bonne santé et ne remplacent pas un avis médical. Diabète, maladie cardiaque ou rénale, grossesse, blessure ou trouble alimentaire : vois un professionnel avant de suivre le régime.</p></section>`;
  }
};
function render(top) {
  const x = ctx(), t = tab();
  $('nav').innerHTML = TABS.map(([id, n, p]) => `<a href="#${id}"${id === t ? ' aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${p}"/></svg>${n}</a>`).join('');
  main.innerHTML = V[t](x); if (t === 'corps') draw(); tick(); if (top) scrollTo(0, 0);
}
// ne remplace jamais un champ en cours de saisie
let waiting = false;
const typing = () => document.activeElement?.matches?.('#main input,#main textarea,#main select') || [...main.querySelectorAll('form input:not([type=checkbox]):not([type=file]),form textarea')].some(e => e.value !== e.defaultValue);
const soft = () => { if (typing()) waiting = true; else { waiting = false; render(); } };
setInterval(() => waiting && soft(), 3000);
function draw() {
  const el = $('chart'); if (!el) return;
  const W = el.clientWidth, H = 220, T = today(), a = C.series(days(), metric, C.addDays(T, -90), T);
  if (a.length < 2) { el.innerHTML = `<text x="0" y="40">Pas assez de mesures sur 90 jours.</text>`; return; }
  const x0 = C.dayNum(a[0].d), x1 = C.dayNum(T), vs = a.map(p => p.v), lo = Math.min(...vs), hi = Math.max(...vs), pad = (hi - lo) * .1 || 1;
  const X = d => 48 + (C.dayNum(d) - x0) / (x1 - x0 || 1) * (W - 60), Y = v => 14 + (hi + pad - v) / (hi - lo + 2 * pad) * (H - 46);
  const avg = a.map(p => ({ d: p.d, v: C.mean(a.filter(q => q.d <= p.d && q.d > C.addDays(p.d, -7)).map(q => q.v)) }));
  el.innerHTML = [hi, (hi + lo) / 2, lo].map(v => `<line x1="48" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="0" y="${Y(v) + 4}">${fr(v, hi > 999 ? 0 : 1)}</text>`).join('') + a.map(p => `<circle cx="${X(p.d)}" cy="${Y(p.v)}" r="2.5" fill="var(--mute)" opacity=".6"/>`).join('') +
    `<polyline points="${avg.map(p => X(p.d) + ',' + Y(p.v)).join(' ')}" fill="none" stroke="var(--redink)" stroke-width="3" stroke-linejoin="round"/><text x="48" y="${H - 4}">${nice(a[0].d)}</text><text x="${W}" y="${H - 4}" text-anchor="end">ligne : moyenne 7 jours</text>`;
}
function tick() { const e = $('restv'); if (!restT || !e) return; const s = Math.ceil((restT - Date.now()) / 1000); e.textContent = s > 0 ? `Repos ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'Repos terminé, série suivante'; }
setInterval(tick, 500);
const saveDraft = () => ls.set('draft', JSON.stringify(draft));
function addFood(items, d) { const ids = items.map(q => { const id = uid(); put(mk('food-', d), id, { n: q.n, g: q.g || 0, kcal: q.kcal, p: q.p, c: q.c, f: q.f, d, at: Date.now() }); return id; }); toast(items.length > 1 ? `${items.length} aliments ajoutés` : `${items[0].n} ajouté`, () => ids.forEach(id => put(mk('food-', d), id, { del: 1 }))); }
const fday = () => foodDay || today();

/* ---------- Actions ---------- */
const ACT = {
  undo() { undo?.(); $('toast').className = ''; render(); },
  norest() { restT = null; render(); }, menu() { seed++; const y = scrollY; render(); scrollTo(0, y); },
  cycle() { const old = profile().start; setProfile({ start: today() }); render(); toast('Cycle redémarré en semaine 1', () => setProfile({ start: old })); },
  async backup() { const o = {}; for (const k in store) o[k] = store[k]; try { await navigator.clipboard.writeText(JSON.stringify({ coach: 1, store: o })); toast('Sauvegarde copiée : colle-la dans Notes'); } catch { toast('Copie refusée par le navigateur'); } },
  savelift() {
    const x = ctx(), s = x.prog.sessions[x.idx];
    const ex = s.ex.map(e => ({ n: e.name, sets: Array.from({ length: e.sets }, (_, j) => draft.v[`${e.id}-${j}`]).filter(v => v && C.num(v.reps) > 0).map(v => ({ kg: C.num(v.kg) || 0, reps: Math.round(C.num(v.reps)) })) })).filter(e => e.sets.length);
    if (!ex.length) return toast('Valide au moins une série avant de terminer');
    const id = uid(), d = today(), old = draft, op = pick; put(mk('lift-', d), id, { d, at: Date.now(), name: s.name, idx: x.idx, freq: x.p.freq, ex });
    draft = {}; pick = null; restT = null; ls.del('draft'); location.hash = 'jour'; render(true);
    toast('Séance enregistrée', () => { put(mk('lift-', d), id, { del: 1 }); draft = old; pick = op; saveDraft(); });
  },
  aiadd() { const d = fday(); addFood(ai, d); ai = null; render(); },
  async coach() {
    const x = ctx(), wk = Object.entries(x.intake).filter(([d]) => d > C.addDays(x.T, -14)).sort();
    const data = { profil: { sexe: x.p.sex, age: x.p.age, taille: x.p.height, seances: x.p.freq, materiel: x.p.equip, annees_entrainement: 3 }, mesures: x.st, cible: x.t, kcal_par_jour: Object.fromEntries(wk), semaine_cycle: x.prog.week + 1, series_par_muscle: x.prog.volume, seances: x.L.slice(0, 8).map(l => ({ date: l.d, nom: l.name, exercices: l.ex })) };
    busy = true; coach = ''; render();
    try { const r = await sample(`Tu es coach de musculation et nutrition. Fais le bilan de cette personne en français, tutoiement, texte simple sans markdown, 180 mots au plus : 1) ce que disent les données, 2) les deux ou trois changements prioritaires pour les 7 prochains jours, chiffrés. N'invente aucune donnée ; dis ce qui manque. Rappelle-toi que l'impédancemétrie est imprécise. Pas de déficit agressif ni de diagnostic médical ; si un signe inquiète, conseille un professionnel. "rate" = kg par semaine, "comp" = variation de masse grasse et maigre en kg.\nDonnées : ${JSON.stringify(data)}`, { onText: ({ text }) => { coach = text; const e = $('coach'); if (e) e.textContent = text; } }); coach = r.text; } catch (e) { coach = 'Bilan indisponible pour le moment. Réessaie plus tard.'; }
    busy = false; soft();
  }
};
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const D = b.dataset;
  if (D.a) return ACT[D.a](); if (D.go) return void (location.hash = D.go);
  const y = scrollY, again = () => { render(); scrollTo(0, y); };
  if (D.swap) { const p = profile(); setProfile({ swaps: { ...p.swaps, [D.swap]: (p.swaps?.[D.swap] || 0) + 1 } }); for (const k in draft.v) if (k.startsWith(D.swap + '-')) delete draft.v[k]; saveDraft(); again(); }
  if (D.done) { const v = draft.v[D.done] ??= {}; v.ok = !v.ok; if (v.ok) { if (!v.kg) v.kg = D.kg.replace('.', ','); if (!v.reps) v.reps = D.reps; restT = Date.now() + D.rest * 1000; } saveDraft(); again(); }
  if (D.dell) { const l = lifts().find(q => q.id === D.dell), k = mk('lift-', l.d), { id, ...v } = l; put(k, id, { del: 1 }); again(); toast('Séance supprimée', () => put(k, id, v)); }
  if (D.delf) { const q = mealsOf(fday()).find(q => q.id === D.delf), k = mk('food-', q.d), { id, ...v } = q; put(k, id, { del: 1 }); again(); toast('Aliment supprimé', () => put(k, id, v)); }
  if (D.again) { const q = Object.values(meals()).filter(q => q.n === D.again).sort((a, b) => b.at - a.at)[0]; addFood([q], fday()); again(); }
  if (D.ate) { const x = ctx(); addFood(C.menu(x.t, x.p, C.dayNum(fday()) + seed)[D.ate].items, fday()); again(); }
  if (D.aidel) { ai.splice(D.aidel, 1); if (!ai.length) ai = null; again(); }
});
document.addEventListener('input', e => { const D = e.target.dataset; if (D.d) { (draft.v[D.d] ??= {})[D.f] = e.target.value; saveDraft(); } });
document.addEventListener('change', async e => {
  const el = e.target;
  if (el.id === 'pick') { pick = +el.value; el.blur(); render(); }
  if (el.id === 'metric') { metric = el.value; el.blur(); render(); }
  if (el.id === 'fday') { foodDay = el.value === today() ? null : el.value || null; el.blur(); render(); }
  if (el.dataset.aig) { const q = ai[el.dataset.aig], g = C.num(el.value); if (g > 0 && q.g > 0) { const r = g / q.g; ai[el.dataset.aig] = { n: q.n, g: Math.round(g), kcal: Math.round(q.kcal * r), p: q.p * r, c: q.c * r, f: q.f * r }; } const y = scrollY; el.blur(); render(); scrollTo(0, y); }
  if (el.id === 'file' && el.files[0]) {
    const f = el.files[0], P = m => { const p = $('prog'); if (p) p.textContent = m; }, since = C.addDays(today(), -730); el.disabled = true; P('Lecture en cours…');
    try {
      const o = /\.csv$/i.test(f.name) ? C.parseZepp(await f.text(), since) : await C.readHealth(f, since, (r, n) => P(`${Math.min(99, Math.round(r * 100))} % lu, ${fr(n, 0)} mesures trouvées`));
      const n = Object.keys(o).length; if (!n) throw Error('Aucune mesure récente trouvée dans ce fichier.');
      addDays(o); const c = k => Object.values(o).filter(d => d[k] != null).length; el.value = ''; soft(); if (!waiting) toast(`${n} jours importés`); P(`Importé : ${c('w')} pesées, ${c('bf')} masses grasses, ${c('steps')} jours de pas, ${c('sleep')} nuits.`);
    } catch (err) { P(err.message || 'Fichier illisible.'); }
    if ($('file')) $('file').disabled = false;
  }
});
async function shrink(f) { const u = URL.createObjectURL(f), i = new Image(); i.src = u; await i.decode(); const s = Math.min(1, 1200 / Math.max(i.width, i.height)), c = document.createElement('canvas'); c.width = i.width * s; c.height = i.height * s; c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); URL.revokeObjectURL(u); return new Promise(r => c.toBlob(r, 'image/jpeg', .85)); }
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target.id, v = id => $(id)?.value ?? '', n = id => C.num(v(id));
  if (f === 'fprofile') {
    const first = !profile(), w = n('p-w'), bf = n('p-bf');
    if (first && !(w >= 30 && w <= 300)) return toast('Vérifie ton poids en kilos'); if (first && bf != null && (bf < 3 || bf > 65)) return toast('Vérifie ta masse grasse en %');
    const o = { sex: v('p-sex'), age: n('p-age'), height: n('p-height'), freq: +v('p-freq'), goal: v('p-goal'), equip: v('p-equip'), exclude: v('p-exclude').trim() }; for (const k of ['veg', 'nolac', 'nogluten']) o[k] = $('p-' + k).checked;
    if (first) { o.start = today(); addDays({ [today()]: { w, ...(bf ? { bf } : {}) } }); } else if (o.freq !== profile().freq) pick = null;
    setProfile(o); render(true); toast(first ? 'Programme créé' : 'Profil enregistré');
  }
  if (f === 'fbody') { const o = {}, L = { w: [30, 300], bf: [3, 65], mm: [10, 150] }; for (const k in L) { const q = n('b-' + k); if (q == null) continue; if (q < L[k][0] || q > L[k][1]) return toast('Une valeur semble fausse, vérifie-la'); o[k] = q; } if (!Object.keys(o).length) return toast('Saisis au moins une valeur'); addDays({ [v('b-d') || today()]: o }); render(); toast('Mesure enregistrée'); }
  if (f === 'ffood') {
    const name = v('f-n').trim(), g = n('f-g'); if (!(g > 0 && g < 5000)) return toast('Vérifie la quantité');
    let q = C.FOODS.find(x => C.norm(x.n) === C.norm(name)); if (n('f-kcal') != null) q = { n: name, kcal: n('f-kcal'), p: n('f-p') || 0, c: n('f-c') || 0, f: n('f-f') || 0 };
    if (!q) { $('ffood').querySelector('details').open = true; return toast('Aliment inconnu : ajoute les valeurs de l’étiquette'); }
    addFood([C.portion(q, g)], fday()); render();
  }
  if (f === 'fquick') {
    const s = v('q-t').trim(); let ok = 0;
    if (s[0] === '{') { try { const o = JSON.parse(s); if (o.coach !== 1) throw 0; for (const k in o.store) if (/^(profile|(body|food|lift)-\d{4}-\d\d)$/.test(k)) { merge(k, o.store[k]); dirty.add(k); persist(k); ok++; } flush(); } catch {} }
    else ok = addDays(C.parseQuick(s, today()));
    if (!ok) return toast('Texte non reconnu : suis le format de l’exemple'); render(); toast('Données importées');
  }
  if (f === 'fai') {
    const t = v('ai-t').trim(), file = $('ai-f')?.files[0]; if (!t && !file) return toast('Décris le repas ou ajoute une photo');
    const b = e.target.querySelector('button'); b.disabled = true; b.textContent = 'Estimation…';
    try {
      const r = await sample.json(`Estime la nutrition de ce repas. Réponds uniquement par un tableau JSON, un élément par aliment, en comptant l'huile et les sauces probables : [{"n":"nom français court","g":grammes,"kcal":total,"p":protéines g,"c":glucides g,"f":lipides g}]. Valeurs totales pour la portion, pas pour 100 g. Repas décrit : ${JSON.stringify(t || 'voir la photo')}`, file ? { images: [await shrink(file)] } : {});
      ai = (Array.isArray(r) ? r : []).map(q => ({ n: String(q.n || 'Aliment').slice(0, 60), g: Math.round(C.num(q.g) || 0), kcal: Math.round(C.num(q.kcal) || 0), p: C.num(q.p) || 0, c: C.num(q.c) || 0, f: C.num(q.f) || 0 })).filter(q => q.g > 0 && q.kcal >= 0 && q.kcal < 5000).slice(0, 15);
      if (!ai.length) throw 0; const y = scrollY; render(); scrollTo(0, y);
    } catch { ai = null; b.disabled = false; b.textContent = 'Estimer avec Claude'; toast('Estimation indisponible. Réessaie ou ajoute l’aliment à la main.'); }
  }
});
addEventListener('hashchange', () => render(true)); addEventListener('resize', draw);

const boot = d => { if (d?.pick != null) pick = d.pick; render(); };
const hot = window.claude?.hot; hot?.snapshot?.(() => ({ pick })); hot?.ready ? hot.ready(boot) : boot(hot?.data);
render();
if (window.claude?.use) {
  claude.use('sample').then(async s => { if (!s) return; sample = s; try { canImg = !!(await s.limits()).images; } catch {} soft(); }).catch(() => {});
  Promise.all([claude.use('db'), claude.use('user')]).then(async ([db, user]) => {
    const id = user && await user.id(); if (!db || !id) return;
    remote = db.collection('data/users/' + id);
    remote.onSnapshot(s => {
      if (s.metadata?.fromCache) return; let ch = false; const seen = new Set();
      s.docs.forEach(d => { seen.add(d.id); const b = JSON.stringify(store[d.id]); if (merge(d.id, JSON.parse(JSON.stringify(d.data().items || {})))) dirty.add(d.id); if (JSON.stringify(store[d.id]) !== b) { ch = true; persist(d.id); } });
      if (!synced) for (const k in store) if (!seen.has(k)) dirty.add(k);
      synced = true; status = 'Synchronisé avec ton compte Claude'; flush(); if (ch) soft();
    }, () => { status = 'Synchronisation indisponible, données gardées sur cet appareil'; });
  }).catch(() => {});
}
}
