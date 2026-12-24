'use strict';
{
const C = Core, $ = id => document.getElementById(id), main = $('main');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fr = (v, d = 1) => v == null ? '–' : Number(v).toLocaleString('fr-FR', { maximumFractionDigits: d });
const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + fr(Math.abs(v), 2);
const plural = (n, w) => `${fr(n, 0)} ${w}${n > 1 ? 's' : ''}`;
const today = () => C.dayOf(Date.now()), uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const nice = d => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const dot = s => s.endsWith('.') ? s : s + '.'; // « 24 déc. » porte déjà son point, « 24 mai » non
const clone = o => JSON.parse(JSON.stringify(o));
const GOAL = { auto: 'Automatique', seche: 'Sèche', recomp: 'Recomposition', maintien: 'Maintien', masse: 'Prise de masse' };
const MEAL = C.MEALS.map(m => m[0]);

/* ---------- Stockage : documents { items: { id: { …, t } } }. Le plus récent gagne, élément par élément ---------- */
// Un document par mois pour les mesures (body-), les repas (food-) et les séances (lift-), plus profile et ui (séance en cours, choix d'écran).
// Safari peut vider la mémoire locale d'une page intégrée : la copie de référence est celle du compte Claude.
const store = {}, dirty = new Set(), LS = 'coach:';
let remote = null, synced = false, flushing = false, tries = 0, warned = false, status = 'Enregistré sur cet appareil';
const ls = {
  get(k) { try { return localStorage.getItem(LS + k); } catch { return null; } },
  set(k, v) { const put = () => localStorage.setItem(LS + k, v); try { try { put(); } catch { ls.del('shots'); put(); } } catch { if (!remote && !warned) { warned = true; setTimeout(() => toast('Ce navigateur refuse d’enregistrer : tes données seront perdues en fermant la page')); } } },
  del(k) { try { localStorage.removeItem(LS + k); } catch {} },
  json(k) { try { return JSON.parse(ls.get(k)); } catch { return null; } }
};
try { for (const k of Object.keys(localStorage)) if (k.startsWith(LS + 'd:')) { const v = ls.json(k.slice(LS.length)); if (v) store[k.slice(LS.length + 2)] = v; } } catch {}
(ls.json('dirty') || []).forEach(k => dirty.add(k));
let memo = {}; const once = (k, f) => memo[k] ??= f(); // résultats tirés des documents, refaits quand l'un d'eux change (la séance en cours, dans ui, n'y joue pas)
const persist = k => { if (k !== 'ui') memo = {}; if (store[k]) ls.set('d:' + k, JSON.stringify(store[k])); else ls.del('d:' + k); ls.set('dirty', JSON.stringify([...dirty])); };
function merge(k, items) { // renvoie vrai si cet appareil a du plus récent
  const mine = (store[k] ??= {}); let ahead = false;
  for (const id in items) if (!mine[id] || (items[id].t || 0) > (mine[id].t || 0)) mine[id] = items[id];
  for (const id in mine) if (!items[id] || (mine[id].t || 0) > (items[id].t || 0)) ahead = true;
  return ahead;
}
function purge() { // « Tout effacer », ici ou sur un autre appareil : retire ce qui date d'avant et renvoie les documents touchés
  const t = store.profile?.wipe?.t, cut = []; if (!t) return cut;
  for (const k in store) {
    let n = 0; for (const id in store[k]) if (id !== 'wipe' && (store[k][id].t || 0) <= t) { delete store[k][id]; n++; }
    if (!Object.keys(store[k]).length) { delete store[k]; dirty.delete(k); }
    if (n) { cut.push(k); persist(k); }
  }
  return cut;
}
function put(k, id, v, typing) { // pendant la frappe, une seule écriture par pause
  (store[k] ??= {})[id] = { ...v, t: Date.now() }; dirty.add(k); persist(k);
  clearTimeout(put.t); if (typing) put.t = setTimeout(flush, 1500); else flush();
}
const showStatus = s => { if (s) status = s; const e = $('status'); if (e) e.textContent = status; };
const soon = p => { let t; return Promise.race([p, new Promise((_, no) => t = setTimeout(no, 30000, { code: 'unavailable' }))]).finally(() => clearTimeout(t)); }; // sans réponse en 30 s : réessai
async function flush() { // une écriture à la fois, seulement ce qui a changé
  if (!remote || !synced || flushing) return; flushing = true; clearTimeout(flush.t);
  while (remote && dirty.size) {
    const k = [...dirty][0]; dirty.delete(k);
    try { if (store[k]) await soon(remote.doc(k).set({ items: clone(store[k]) })); tries = 0; persist(k); if (!dirty.size) showStatus('Synchronisé avec ton compte Claude'); }
    catch (e) {
      dirty.add(k);
      if (e?.code === 'quota_exceeded') { showStatus('Espace de l’app plein : les nouveautés restent sur cet appareil'); break; }
      if (['revoked', 'not_granted', 'capability_disabled', 'capability_removed', 'invalid_argument', 'transform_error'].includes(e?.code)) { remote = null; showStatus('Synchronisation arrêtée, données gardées sur cet appareil. Recharge la page pour réessayer'); break; }
      showStatus('Synchronisation en attente'); flush.t = setTimeout(flush, Math.min(3e5, 5000 * 2 ** tries++)); break;
    }
  }
  flushing = false;
}
const all = pre => once(pre, () => { const o = {}; for (const k in store) if (k.startsWith(pre)) for (const id in store[k]) if (!store[k][id].del) o[id] = store[k][id]; return o; });
const profile = () => store.profile?.me, setProfile = v => put('profile', 'me', { ...profile(), ...v });
const ui = id => { const v = store.ui?.[id]; return v && !v.del ? v : null; }, setUi = (id, v, typing) => put('ui', id, v, typing), drop = id => ui(id) && put('ui', id, { del: 1 });
const days = () => all('body-'), meals = () => all('food-'), lifts = () => once('lifts', () => Object.entries(all('lift-')).map(([id, v]) => ({ id, ...v })).sort((a, b) => b.d === a.d ? b.at - a.at : b.d > a.d ? 1 : -1));
const mk = (p, d) => p + d.slice(0, 7);
const mealsOf = d => Object.entries(store[mk('food-', d)] || {}).filter(([, m]) => m.d === d && !m.del).map(([id, m]) => ({ id, ...m })).sort((a, b) => a.at - b.at);
const slotOf = m => { if (m.m != null) return m.m; const h = new Date(m.at); return C.mealAt(h.getHours() + h.getMinutes() / 60); };
const latest = () => once('latest', () => [...new Map(Object.values(meals()).sort((a, b) => a.at - b.at).map(q => [q.n, q])).values()].reverse().sort((a, b) => b.at - a.at)); // dernière fois que chaque aliment a été noté
const nowSlot = () => slotOf({ at: Date.now() });
const placed = (t, d, m) => { const w = C.whenIn(t); return { d: w.back ? C.addDays(C.iso(new Date()), -w.back) : d, m: w.m ?? m }; }; // « à midi », « hier soir » : le repas va au moment dit. « Hier » suit le calendrier, même écrit à 1 h du matin
function addDays(o, manual) { // ajoute des mesures sans effacer les autres du même jour
  const cur = days(), ks = new Set();
  for (const d in o) {
    const { t, ...old } = cur[d] || {}, k = mk('body-', d); let add = o[d];
    if (old.x) { if (manual) delete old.x; else { const { w, bf, mm, vf, ...rest } = add; add = rest; } } // pesée supprimée à la main : un nouvel import ne la ramène pas
    if (Object.keys(add).every(q => old[q] === add[q])) continue;
    (store[k] ??= {})[d] = { ...old, ...add, t: Date.now() }; dirty.add(k); ks.add(k);
  }
  ks.forEach(persist); flush();
}
{ // version précédente : une seule séance en cours, gardée à part
  const d = ls.json('draft'); if (d?.key) { (store.ui ??= {})['s-' + d.key] = { v: d.v || {}, d: today(), t: Date.now() }; dirty.add('ui'); persist('ui'); } ls.del('draft');
}

/* ---------- État d'écran ---------- */
const TABS = [['jour', 'Jour', 'M4 11l8-7 8 7v9h-5v-6H9v6H4z'], ['seance', 'Séance', 'M2 12h20M6 7v10M9 5v14M15 5v14M18 7v10'], ['repas', 'Repas', 'M7 3v7a2 2 0 004 0V3M9 12v9M17 3c-3 2-3 8 0 9v9'], ['corps', 'Corps', 'M3 18l6-7 4 4 8-10M3 21h18'], ['reglages', 'Données', 'M12 3v12M7 10l5 5 5-5M4 20h16']];
let X = null, foodDay = null, food = null, found = [], coach = '', busy = false, sample = window.claude?.use ? undefined : null, canImg = true, solo = !window.claude?.use, metric = 'w', restT = null, undo = null, swapping = null, pending = null, note = '', loading = false, late = false, wiping = false, shown = today();
const opened = new Set(), redo = new Set();
const tab = () => TABS.some(t => t[0] === location.hash.slice(1)) ? location.hash.slice(1) : 'jour';
function toast(msg, back) { const el = $('toast'); el.innerHTML = `<span>${esc(msg)}</span>${back ? '<button data-a="undo">Annuler</button>' : ''}`; undo = back || null; el.className = 'on'; clearTimeout(toast.t); toast.t = setTimeout(() => el.className = '', back ? 8000 : 5000); }

function ctx() {
  const p = profile(), T = today(), dd = days(), L = lifts(), st = once('st' + T, () => C.stats(dd, T)), intake = once('intake', () => {
    const o = {}; for (const m of Object.values(meals())) { const q = (o[m.d] ??= { kcal: 0, p: 0, s: new Set() }); q.kcal += m.kcal; q.p += m.p || 0; q.s.add(slotOf(m)); }
    for (const d in o) o[d] = { kcal: o[d].kcal, p: Math.round(o[d].p), n: o[d].s.size }; return o;
  });
  if (!p) return { p, T, dd, st, intake, L };
  const t = C.targets(p, st, intake, T), goal = t?.goal || 'recomp', prog = C.program(p, goal, T, L), last = L[0], pick = ui('pick'), low = ui('low');
  const begun = i => { const q = ui(`s-${p.freq}-${i}`); return q && Object.values(q.v || {}).some(v => v.ok || v.kg || v.reps) ? q : null; };
  const live = [...prog.sessions.keys()].filter(i => begun(i)?.t > Date.now() - 36 * 36e5).sort((a, b) => begun(b).t - begun(a).t)[0]; // séance commencée, pas terminée
  const idx = pick?.d === T && pick.f === p.freq && prog.sessions[pick.i] ? pick.i : live ?? (last?.freq === p.freq ? (last.idx + 1) % p.freq : 0);
  const light = low?.d === T ? low.on : st.tired.length > 0, key = `${p.freq}-${idx}`, raw = ui('s-' + key), draft = begun(idx);
  const sd = draft ? draft.d : raw && C.dayOf(raw.t) === T ? raw.d : T; // date de la séance
  return { p, T, dd, st, intake, L, t, prog, idx, light, key, draft, sd, s: (light ? C.program(p, goal, T, L, true) : prog).sessions[idx], eaten: C.total(mealsOf(T)) };
}
function edit(key, fn, typing) { const v = clone(ui('s-' + key)?.v || {}); fn(v); setUi('s-' + key, { v, d: X.sd }, typing); }
const usual = (v, e, kg, j) => { for (let i = 0; i < j; i++) { const w = v[`${e.id}-${i}`], k = C.num(w?.kg); if (k != null && (w.ok || C.num(w.reps) > 0)) kg = k; } return kg; }; // la charge de la série précédente devient la proposition
const histOf = (L, name) => L.map(l => { const e = (l.ex || []).find(e => e.n === name); return e && { d: l.d, sets: e.sets, rir: e.rir, deload: l.deload }; }).filter(x => x?.sets?.length);
const plan = (x, e) => C.nextLoad(e, histOf(x.L, e.name), { deload: x.prog.deload, light: x.light, today: x.T });
const show = sets => sets.map(q => q.kg ? `${fr(q.kg, 2)}×${q.reps}` : q.reps).join(', ');
const walked = r => `${fr(r.min, 0)} min de tapis ${r.inc ? 'incliné' : 'à plat'}`;
const lifted = l => `${plural(l.ex.length, 'exercice')}, ${plural(l.ex.reduce((a, e) => a + e.sets.length, 0), 'série')}${l.run ? ', ' + walked(l.run) : ''}`;

/* ---------- Dessin : barre chargée ---------- */
const PC = { 25: ['#d9343f', 62], 20: ['#2a63b8', 62], 15: ['#f3b81f', 54], 10: ['#2f9a5e', 45], 5: ['#f6f1ee', 34], 2.5: ['#2b2325', 27], 1.25: ['#b9b3b2', 21] };
function barbell(kg, real) {
  const ps = kg >= 20 ? C.plates(kg) : [], half = s => { let x = 118, o = ''; for (const p of ps) { const [c, h] = PC[p], w = p >= 10 ? 21 : 13; x += w + 2; const X = s < 0 ? 400 - x : 400 + x - w; o += `<rect x="${X}" y="${70 - h}" width="${w}" height="${h * 2}" rx="4" fill="${c}" stroke="#7d121c" stroke-width="1.5"/><rect x="${X + w - 5}" y="${74 - h}" width="3" height="${h * 2 - 8}" fill="#000" opacity=".16"/>`; } return o; };
  return `<svg viewBox="0 0 800 140" ${real ? `role="img" aria-label="Barre chargée à ${fr(kg, 2)} kg"` : 'aria-hidden="true"'}><rect x="60" y="66" width="680" height="8" rx="3" fill="#e9e4e3"/><rect x="60" y="71" width="680" height="3" fill="#a59c9b"/>${[[60, 208], [532, 208]].map(([x, w]) => `<rect x="${x}" y="62" width="${w}" height="16" rx="3" fill="#cfc8c7"/><rect x="${x}" y="72" width="${w}" height="6" rx="2" fill="#958b8a"/>`).join('')}<rect x="271" y="56" width="9" height="28" rx="2" fill="#efeae9"/><rect x="520" y="56" width="9" height="28" rx="2" fill="#efeae9"/>${half(-1)}${half(1)}</svg>`;
}

/* ---------- Morceaux de page ---------- */
const macros = (e, t) => [['Protéines', 'p'], ['Glucides', 'c'], ['Lipides', 'f']].map(([n, k]) => `<div class="macro"><span>${n}</span><b>${fr(e[k], 0)} / ${t[k]} g</b><div class="bar"><i style="width:${C.clamp(e[k] / t[k] * 100, 0, 100)}%"></i></div></div>`).join('');
const opt = (o, v) => Object.entries(o).map(([k, n]) => `<option value="${esc(k)}"${k == v ? ' selected' : ''}>${esc(n)}</option>`).join('');
const fold = (id, title, body) => `<details id="${id}"${opened.has(id) ? ' open' : ''}><summary>${title}</summary>${body}</details>`;
// L'app est faite pour une seule personne : 3 ans de pratique, 4 séances par semaine en moyenne. Santé donne le reste, sans questionnaire
const BASE = { years: 3, freq: 4, goal: 'auto', equip: 'salle' };
function autoProfile() {
  const m = ui('me'); if (profile() || !m?.sex || !m.age || !m.height || !C.stats(days(), today()).w) return false;
  const o = store.profile ??= {}; o.me = { ...BASE, sex: m.sex, age: m.age, height: m.height, start: today(), t: (o.wipe?.t || 0) + 1 }; // date la plus ancienne possible : un profil réglé sur un autre appareil l'emporte
  dirty.add('profile'); persist('profile'); flush(); return true;
}
function profileForm(p, st) {
  const q = p || ui('me') || {}, age = `<label>Âge<input id="p-age" type="number" inputmode="numeric" min="14" max="90" required value="${q.age || ''}"></label><label>Taille (cm)<input id="p-height" type="number" inputmode="numeric" min="130" max="220" required value="${q.height || ''}"></label>`;
  return `<form id="fprofile"><div class="fields">${p ? `
    <label>Séances par semaine<select id="p-freq">${opt({ 3: '3', 4: '4', 5: '5' }, q.freq)}</select></label>
    <label>Objectif<select id="p-goal">${opt(GOAL, q.goal)}</select></label>
    <label>Où tu t’entraînes<select id="p-equip">${opt({ salle: 'Salle de sport', halteres: 'Maison, avec haltères', corps: 'Maison, sans matériel' }, q.equip)}</select></label>
    <label>Années de musculation<input id="p-years" inputmode="decimal" required value="${fr(q.years ?? 3)}"></label>${age}
    <label>Ton assiette (cm)<input id="p-plate" type="number" inputmode="numeric" min="15" max="40" placeholder="26" value="${q.plate || ''}"></label>` : `
    <label>Sexe (pour le calcul)<select id="p-sex" required>${opt({ '': 'Choisir', m: 'Homme', f: 'Femme' }, q.sex || '')}</select></label>${age}
    <label>Poids (kg)<input id="p-w" inputmode="decimal" required value="${st.w ? fr(st.w) : ''}"></label><label>Masse grasse (%)<input id="p-bf" inputmode="decimal" placeholder="selon Zepp Life" value="${st.bf ? fr(st.bf) : ''}"></label>`}</div>
    ${p ? '<p class="mute">Prends ta moyenne de séances : une semaine à 3 et la suivante à 5 ne dérèglent pas le programme. Mesure une fois le diamètre de ton assiette : les portions des photos seront plus justes.</p>' : ''}
    <button class="go">${p ? 'Enregistrer' : 'Créer mon programme'}</button></form>`;
}
function tips(x) {
  const o = [], { st, t, L, T } = x, r = st.rate != null && st.w ? st.rate / st.w * 100 : null, did = n => L.some(l => l.d === C.addDays(T, -n));
  if (st.tired.length) o.push(`Signes de fatigue : ${st.tired.join(' et ')}. ${x.prog.deload ? 'Tu es en semaine de décharge : ta séance est déjà légère.' : x.light ? 'Ta séance est allégée d’une série par exercice ; tu peux l’annuler dans « Séance ».' : 'Tu gardes ta séance complète : baisse les charges si ça ne va pas.'}`);
  else if (st.sleep && st.sleep < 6.5) o.push(`Tu dors ${fr(st.sleep)} h en moyenne. Vise 7 h : le muscle se construit surtout là.`);
  if (st.pulseUp) o.push(`Ton pouls au repos est monté de ${st.pulseUp.by} battements en deux mois environ, à ${st.pulseUp.now}. Dors plus et garde des charges faciles cette semaine. Si ça dure ou si tu te sens mal, vois un médecin.`);
  if (did(1) && did(2) && did(3)) o.push('Trois jours d’affilée : prends un jour de repos avant la prochaine séance.');
  if (L[0] && x.prog.away >= 14) o.push(`${x.prog.away} jours sans séance : le cycle repart en semaine 1, plus léger.`);
  const month = L.filter(l => l.d > C.addDays(T, -28)).length / 4, to = C.clamp(Math.round(month), 3, 5);
  if (L.some(l => l.d <= C.addDays(T, -28)) && month >= 2 && to !== x.p.freq && Math.abs(month - x.p.freq) >= .75) o.push(`Tu fais ${fr(month)} séances par semaine en ce moment. Passe à ${to} dans « Données » : ${to < x.p.freq ? 'chaque muscle reviendra plus souvent' : 'le travail sera mieux réparti'}.`);
  if (t && r != null && !t.measured) {
    if (t.goal === 'seche' && r < -1) o.push(`Tu perds ${fr(-r)} % de ton poids par semaine : trop vite, tu risques du muscle. Ajoute 150 à 200 kcal par jour.`);
    if (t.goal === 'seche' && r > -.2 && (x.p.start || '') <= C.addDays(T, -14)) o.push('Ton poids ne baisse presque pas. Note tous tes repas pendant deux semaines : l’app recalculera ta cible sur ta vraie dépense.');
    if (t.goal === 'masse' && r > .5) o.push('Tu prends vite : la part de gras augmente. Enlève 150 kcal par jour.');
  }
  if (st.comp && st.comp.lean < -1 && t?.goal === 'seche') o.push(`Masse maigre estimée à ${signed(st.comp.lean)} kg en ${st.comp.days} jours : garde les charges lourdes et les protéines hautes.`);
  if (t?.note) o.push(t.note);
  if (st.wd && C.gap(st.wd, T) > 10) o.push(`Ta dernière pesée date du ${nice(st.wd)} : pèse-toi ou réimporte tes données, tes calories en dépendent.`);
  if (st.steps == null) o.push('Importe ton export Santé dans « Données » : tes calories tiendront compte de tes pas réels.');
  else if (C.gap(st.sd, T) > 28) o.push(`Tes derniers pas connus datent du ${dot(nice(st.sd))} Réimporte ton export Santé : tes calories en dépendent.`);
  return o;
}

/* ---------- Vues ---------- */
const V = {
  jour(x) {
    if (!x.p && loading) return `<section class="hero"><h1>Chargement de tes données…</h1><p>Récupération depuis ton compte Claude.</p>${barbell(60)}</section>`;
    if (!x.p) return `<section class="hero"><h1>Ton programme part de tes données</h1><p>Poids, masse grasse, sommeil, pas et repas décident de tes séances et de tes calories.</p>${barbell(100)}</section>
      ${late ? '<section class="band"><h2>Connexion lente</h2><p>Ton programme va apparaître ici tout seul dès que la connexion revient.</p></section>' : `<section class="band"><h2>Importe Santé, le reste se fait tout seul</h2><p>Ton programme se crée avec ton export. Sinon, remplis ces cases.</p><button class="go" data-go="reglages">Importer Santé ou Zepp Life</button><div style="margin-top:24px">${profileForm(null, x.st)}</div></section>`}`;
    const e = x.s.ex.find(q => q.kind === 'b') || x.s.ex[0], n = plan(x, e), done = !x.draft && x.L.find(l => l.d === x.T), left = x.t ? x.t.kcal - x.eaten.kcal : 0;
    const week = new Set([...x.L.map(l => l.d), ...Object.keys(x.dd).filter(d => x.dd[d].lift >= 20)].filter(d => d > C.addDays(x.T, -7) && d <= x.T)).size, todo = tips(x);
    const top = done && Math.max(0, ...done.ex.filter(q => C.KIND[q.n] === 'b').flatMap(q => q.sets.map(v => v.kg)));
    return `<section class="hero">${done ? `<h1>${esc(done.name)} : c’est fait</h1><p>${lifted(done)}. Prochaine séance : ${esc(x.s.name)}.</p>${top ? barbell(top, true) : ''}<p><button data-go="seance">Voir la prochaine séance</button></p>`
      : `<div class="row between"><h1>${esc(x.s.name)}</h1><button class="go" data-go="seance">${x.draft ? 'Reprendre' : 'Commencer'}</button></div>
      <p>Semaine ${x.prog.week + 1} sur 5 (${x.prog.phase.toLowerCase()}), séance ${x.prog.done + 1} sur ${x.p.freq}. Environ ${x.s.min} min avec le tapis. ${plural(week, 'séance')} ces 7 derniers jours.</p>
      ${e.kind === 'b' ? barbell(n.kg || 20, true) : ''}<p>${esc(e.name)} : ${n.kg ? `<b>${fr(n.kg, 2)} kg</b>, ${e.sets} × ${n.reps}` : e.kind === 'c' ? `${e.sets} × ${n.reps}` : 'à toi de choisir la première charge'}</p>`}</section>
      ${x.t ? `<section class="band"><div class="grid"><div><h2>${left >= 0 ? `Il te reste ${fr(left, 0)} kcal` : `${fr(-left, 0)} kcal au-dessus de la cible`}</h2><p>Cible ${fr(x.t.kcal, 0)} kcal, objectif ${GOAL[x.t.goal].toLowerCase()}${x.t.until ? ` jusqu’à ${x.t.until} % de masse grasse` : ''}.</p>
      ${photoBar('<button class="txt" data-go="repas">Noter sans photo</button>') || '<button class="go" data-go="repas">Noter un repas</button>'}<div id="shots">${cards()}</div></div><div>${macros(x.eaten, x.t)}<p class="mute" style="margin-top:16px">${x.t.measured ? `Dépense mesurée d’après tes repas et ton poids : ${fr(x.t.tdee, 0)} kcal par jour.` : `Dépense estimée : ${fr(x.t.tdee, 0)} kcal par jour. L’app la mesurera avec 12 jours de repas notés en entier (${x.t.full} pour l’instant) et 6 pesées sur deux semaines.`}</p></div></div></section>` : `<section class="band"><h2>Il manque ton poids</h2><p>Sans pesée, pas de calcul de calories.</p><button class="go" data-go="corps">Ajouter une pesée</button></section>`}
      <section class="band"><h2>Tes derniers relevés</h2><div class="figs">${[[fr(x.st.w), 'kg, moyenne 7 jours'], [x.st.bf == null ? '–' : fr(x.st.bf) + ' %', 'masse grasse'], [x.st.rate == null ? '–' : signed(x.st.rate), 'kg par semaine'], [fr(x.st.steps, 0), 'pas par jour'], [x.st.sleep ? fr(x.st.sleep) + ' h' : '–', 'sommeil']].map(([a, b]) => `<div><span class="num">${a}</span><small>${b}</small></div>`).join('')}</div></section>
      ${todo.length || sample ? `<section class="band"><h2>À ajuster</h2>${todo.map(t => `<p>${esc(t)}</p>`).join('')}${sample ? `<button data-a="coach"${busy ? ' disabled' : ''}>${busy ? 'Claude réfléchit…' : 'Demander un bilan à Claude'}</button><p class="pre" id="coach">${esc(coach)}</p>` : ''}</section>` : ''}`;
  },
  seance(x) {
    if (!x.p) return V.jour(x);
    const s = x.s, v = x.draft?.v || {};
    const row = (e, n, j) => {
      const k = `${e.id}-${j}`, q = v[k] || {}, kg = usual(v, e, n.kg, j);
      return `<div class="set"><b>${j + 1}</b><input id="kg-${k}" data-d="${k}" data-f="kg" inputmode="decimal" autocomplete="off" aria-label="${e.kind === 'c' ? 'Lest en kilos' : 'Kilos'}, série ${j + 1}" placeholder="${kg ? fr(kg, 2) + ' kg' : e.kind === 'c' ? 'lest' : 'kg'}" value="${esc(q.kg)}"><input id="reps-${k}" data-d="${k}" data-f="reps" inputmode="numeric" autocomplete="off" aria-label="Répétitions, série ${j + 1}" placeholder="${n.reps} rép." value="${esc(q.reps)}"><button id="ok-${k}" data-done="${k}" data-kg="${kg ?? ''}" data-reps="${n.reps}" data-rest="${e.rest}" data-kind="${e.kind}" data-last="${j === e.sets - 1 ? 1 : ''}" aria-pressed="${!!q.ok}" aria-label="Valider la série ${j + 1}">✓</button></div>`;
    };
    const card = (e, i) => {
      const h = histOf(x.L, e.name), n = plan(x, e), up = i < 2 && !x.prog.deload ? C.warmup(e, n.kg) : [], mine = Array.from({ length: e.sets }, (_, j) => v[`${e.id}-${j}`]);
      if (mine.every(q => q?.ok) && !redo.has(e.id)) return `<div class="ex done" id="ex-${e.id}"><div class="row between"><h3>${esc(e.name)}</h3><button class="txt" data-redo="${e.id}">Modifier</button></div><small>${show(mine.map(q => ({ kg: C.num(q.kg) || 0, reps: C.num(q.reps) || 0 })))}</small></div>`;
      return `<div class="ex" id="ex-${e.id}"><div class="row between"><h3>${esc(e.name)}</h3>${e.alts.length > 1 ? `<button class="txt" data-swap="${e.id}" aria-expanded="${swapping === e.id}">Remplacer</button>` : ''}</div>
        ${swapping === e.id ? `<select id="alt-${e.id}" data-alt="${e.id}" aria-label="Exercice de remplacement">${opt(Object.fromEntries(e.alts.map(a => [a, a])), e.name)}</select>` : ''}
        <small>${e.sets} séries de ${e.lo} à ${e.hi}, ${e.rir} rép. en réserve, repos ${e.rest >= 120 ? fr(e.rest / 60) + ' min' : e.rest + ' s'}.${h[0] ? ` Dernière fois : ${show(h[0].sets)}.` : ''}</small>
        <p class="why">${esc(n.why)}</p>${up.length ? `<small>Échauffement : ${show(up)}</small>` : ''}${mine.map((_, j) => row(e, n, j)).join('')}</div>`;
    };
    const run = () => { // un toucher suffit : à plat ou incliné
      const q = v.tap || {}, r = C.tread(s, { deload: x.prog.deload, light: x.light, pulse: x.st.pulseUp });
      if (q.ok && !redo.has('tap')) return `<div class="ex done" id="ex-tap"><div class="row between"><h3>Tapis</h3><button class="txt" data-redo="tap">Modifier</button></div><small>${walked({ min: C.num(q.reps) || r.min, inc: q.inc })}</small></div>`;
      return `<div class="ex" id="ex-tap"><h3>Tapis</h3><p class="why">${r.why}</p><div class="set run"><input id="reps-tap" data-d="tap" data-f="reps" inputmode="numeric" autocomplete="off" aria-label="Minutes de tapis" placeholder="${r.min} min" value="${esc(q.reps)}">${['À plat', 'Incliné'].map((n, i) => `<button data-run="${i}" aria-pressed="${!!q.ok && q.inc === i}">${n}</button>`).join('')}</div></div>`;
    };
    const most = Math.max(...x.prog.weeks.map(w => w.sets));
    return `${restT ? `<div id="rest"><span id="restv" role="timer"></span><span><button data-a="more">+30 s</button><button data-a="norest">Arrêter</button></span></div>` : ''}<section class="hero"><h1>${esc(s.name)}</h1>
      <p>Semaine ${x.prog.week + 1} sur 5, ${x.prog.phase.toLowerCase()}. ${x.prog.deload ? 'Deux séries par exercice et des charges allégées : ton corps récupère.' : `Environ ${s.min} min, échauffement et tapis compris.`}</p>
      <div class="fields"><label>Séance<select id="pick">${opt(Object.fromEntries(x.prog.sessions.map((q, i) => [i, q.name])), x.idx)}</select></label><label>Date<input type="date" id="sdate" value="${esc(x.sd)}" max="${x.T}"></label></div>
      ${x.draft && x.sd !== x.T ? `<p>Séance commencée le ${dot(nice(x.sd))} Si tu la fais aujourd’hui, change la date.</p>` : ''}
      <div class="row between"><label class="ck"><input type="checkbox" id="low"${x.light ? ' checked' : ''}>Petite forme : une série de moins, pas de hausse</label>${x.draft ? '<button class="txt" data-a="clear">Effacer la saisie</button>' : ''}</div></section>
      <section class="band">${s.ex.map(card).join('')}${run()}
      <p class="mute">✓ valide la série avec la charge proposée si tu n’as rien saisi. Haltères : note le poids d’un seul. Pressé ? Arrête-toi après le quatrième exercice, les premiers comptent le plus. Une douleur dans une articulation : arrête et remplace l’exercice.</p><button class="go" data-a="savelift">Terminer la séance</button></section>
      <section class="band"><h2>Ton programme sur 5 semaines</h2><div class="weeks">${x.prog.weeks.map((w, i) => { const h = Math.round(w.sets / most * 90); return `<div${i === x.prog.week ? ' aria-current="step"' : ''}><i style="height:${h}px;margin-top:${90 - h}px"></i>${w.n}<br>${w.sets} séries<br>${w.rir} en<br>réserve</div>`; }).join('')}</div>
      <p>« En réserve » : le nombre de répétitions que tu pourrais encore faire en posant la barre. Chaque séance terminée fait avancer le cycle, quel que soit le jour. Après deux semaines d’arrêt, il repart au début.</p>
      ${x.prog.sessions.map((q, i) => fold('prog-' + i, `${q.name}, ${q.min} min`, `<ul class="list">${q.ex.map(e => `<li><span>${esc(e.name)}<br><small>${e.g}</small></span><b>${e.sets} × ${e.lo} à ${e.hi}</b></li>`).join('')}<li><span>Tapis</span><b>${C.tread(q).min} min</b></li></ul>`)).join('')}</section>
      <section class="band"><h2>Séries par muscle cette semaine</h2>${Object.entries(x.prog.volume).sort((a, b) => b[1] - a[1]).map(([g, n]) => `<div class="macro"><span>${g}</span><b>${fr(n)}</b><div class="bar"><i style="width:${C.clamp(n / 20 * 100, 0, 100)}%"></i></div></div>`).join('')}<p class="mute">Un développé compte aussi pour moitié pour les triceps, un tirage pour les biceps.</p></section>
      <section class="band"><h2>Historique</h2>${x.L.length ? x.L.slice(0, 30).map(l => fold('l-' + esc(l.id), `${nice(l.d)} : ${esc(l.name)}`, `<p class="mute">${lifted(l)}${l.deload ? ', semaine de décharge' : ''}</p><ul class="list">${l.ex.map(e => `<li><span>${esc(e.n)}</span><small>${show(e.sets)}</small></li>`).join('')}</ul><button class="txt" data-dell="${esc(l.id)}">Supprimer cette séance</button>`)).join('') : '<p>Ta première séance terminée apparaîtra ici.</p>'}</section>`;
  },
  repas(x) {
    if (!x.p || !x.t) return V.jour(x);
    const d = foodDay || x.T, list = mealsOf(d), e = C.total(list), slots = MEAL.map((_, i) => list.filter(q => slotOf(q) === i)), before = mealsOf(C.addDays(d, -1));
    const recent = latest().filter(q => q.kcal >= 80).slice(0, 6), M = menuOf(x, d);
    return `<section class="hero"><div class="row between"><h1>${fr(e.kcal, 0)} / ${fr(x.t.kcal, 0)} kcal</h1><label>Jour<input type="date" id="fday" value="${d}" max="${x.T}"></label></div><div style="margin-top:16px">${macros(e, x.t)}</div></section>
      <section class="band"><h2>Noter un repas</h2>${photoBar()}<div id="shots">${cards()}</div><div class="grid ways"><div>${food ? foodForm() : `<h3>${photoBar() ? 'Ou cherche' : 'Cherche'} un aliment</h3><form id="ffind"><label>Aliment<input id="f-n" autocomplete="off" autocapitalize="none" enterkeyhint="search" placeholder="riz, œufs, skyr"></label></form><div class="sug" id="sug"></div>
        ${recent.length ? `<p class="mute" style="margin:14px 0 8px">Récents, même quantité</p><div class="row">${recent.map(q => `<button data-again="${esc(q.n)}">${esc(q.n)}${q.g ? `, ${C.units(q.n, q.g) || q.g + ' g'}` : ''}</button>`).join('')}</div>` : ''}`}</div>
      ${sample !== null ? `<div><h3>Ou écris ton repas</h3><form id="fai"><label>Ce que tu as mangé<textarea id="ai-t" rows="2" placeholder="À midi, une assiette de couscous au poulet et un yaourt"></textarea></label><button style="margin-top:12px">Estimer avec Claude</button></form></div>` : ''}</div></section>
      <section class="band"><h2>${d === x.T ? 'Mangé aujourd’hui' : 'Mangé ' + nice(d)}</h2><div class="grid">${MEAL.map((name, i) => { const y = before.filter(q => slotOf(q) === i); return `<div><div class="row between"><h3>${name}${slots[i].length ? `, ${fr(C.total(slots[i]).kcal, 0)} kcal` : ''}</h3>${!slots[i].length && y.length ? `<button class="txt" data-copy="${i}">Comme la veille</button>` : ''}</div>${slots[i].length ? `<ul class="list">${slots[i].map(q => foodLine(q)).join('')}</ul>` : '<p class="mute">Rien de noté.</p>'}</div>`; }).join('')}</div></section>
      ${M ? `<section class="band"><h2>${M.title}</h2><div class="grid">${M.list.map(q => `<div><h3>${q.name}, ${fr(q.total.kcal, 0)} kcal</h3><ul class="list">${q.items.map(f => { const u = C.units(f.n, f.g); return `<li><span>${esc(f.n)}${u ? `<br><small>${u}</small>` : ''}</span><b>${f.g} g</b><button class="x" data-never="${esc(f.n)}" aria-label="Ne plus proposer : ${esc(f.n)}">×</button></li>`; }).join('')}</ul><div class="row">${M.day === x.T ? `<button class="txt" data-ate="${q.i}">J’ai mangé ça</button>` : ''}<button class="txt" data-shift="${q.i}">Changer</button></div></div>`).join('')}</div>
      <p class="mute">× retire un aliment de tes menus pour de bon. Poids cuits quand c’est indiqué, valeurs moyennes.</p>${x.p.no?.length ? `<div class="row" style="margin:0 0 12px">${x.p.no.map(n => `<button data-back="${esc(n)}">Remettre : ${esc(n)}</button>`).join('')}</div>` : ''}${fold('shop', 'Liste de courses pour 7 jours', shopHtml(x))}</section>` : ''}`;
  },
  corps(x) {
    const M = { w: 'Poids (kg)', bf: 'Masse grasse (%)', mm: 'Masse musculaire (kg)', steps: 'Pas', sleep: 'Sommeil (h)', rhr: 'Pouls au repos', lift: 'Musculation (min)', cardio: 'Cardio (min)' }, c = x.st.comp, best = {};
    x.L.slice().reverse().forEach(l => l.ex.forEach(e => { const q = C.KIND[e.n] === 'c' ? 0 : Math.max(0, ...e.sets.filter(s => s.reps <= 12).map(C.e1rm)); if (q > 0 && !l.deload) (best[e.n] ??= []).push(q); }));
    const weigh = Object.keys(x.dd).filter(d => x.dd[d].w || x.dd[d].bf || x.dd[d].mm).sort().reverse().slice(0, 12), out = C.odd(x.dd, C.addDays(x.T, -100), x.T);
    return `<section class="hero"><h1>${c ? `${signed(c.fat)} kg de gras, ${signed(c.lean)} kg de masse maigre` : 'Ton évolution'}</h1><p>${c ? `Estimation sur ${c.days} jours. ` : 'Quatre pesées avec masse grasse sur trois semaines suffisent pour séparer gras et masse maigre. '}Une balance à impédance varie avec l’eau du corps : pèse-toi le matin à jeun et regarde la tendance, pas la mesure du jour.</p></section>
      <section class="band"><label>Mesure<select id="metric" style="max-width:320px;display:block">${opt(M, metric)}</select></label><svg class="chart" id="chart" role="img" aria-label="${M[metric]}, 90 derniers jours" style="margin-top:14px"></svg></section>
      <section class="band"><h2>Ajouter une pesée</h2><form id="fbody"><div class="fields"><label>Date<input type="date" id="b-d" max="${x.T}" value="${x.T}"></label><label>Poids (kg)<input id="b-w" inputmode="decimal"></label><label>Masse grasse (%)<input id="b-bf" inputmode="decimal"></label><label>Muscle (kg)<input id="b-mm" inputmode="decimal"></label></div><button class="go">Enregistrer</button></form>
      ${weigh.length ? `<div style="margin-top:18px">${fold('weigh', 'Dernières pesées', `<ul class="list">${weigh.map(d => { const q = x.dd[d]; return `<li><span>${nice(d)}</span><small>${[q.w && fr(q.w) + ' kg', q.bf && fr(q.bf) + ' %', q.mm && fr(q.mm) + ' kg de muscle', out.has(d) && 'ignorée : trop loin des autres'].filter(Boolean).join(', ')}</small><button class="txt" data-delw="${esc(d)}">Supprimer</button></li>`; }).join('')}</ul>`)}</div>` : ''}</section>
      <section class="band"><h2>Force estimée (1 rép. max)</h2>${Object.keys(best).length ? `<ul class="list">${Object.entries(best).map(([n, a]) => `<li><span>${esc(n)}</span><b>${fr(a[a.length - 1], 0)} kg</b><small>${a.length > 1 ? signed(Math.round(a[a.length - 1] - a[0])) + ' kg' : 'premier relevé'}</small></li>`).join('')}</ul>` : '<p>Se remplit avec tes séries de 12 répétitions ou moins.</p>'}</section>`;
  },
  reglages(x) {
    const ds = Object.keys(x.dd).filter(d => Object.keys(x.dd[d]).some(k => k !== 't' && k !== 'x')).sort();
    const steps = (id, title, body) => ds.length < 3 ? `<h3 style="margin-top:24px">${title}</h3>${body}` : fold(id, title, body); // en clair tant que rien n'est importé
    return `<section class="hero"><h1>Relier tes données</h1><p>${ds.length ? `${plural(ds.length, 'jour')} de mesures, dernière le ${dot(nice(ds[ds.length - 1]))}` : 'Aucune mesure importée pour l’instant.'} <span id="status">${esc(status)}</span>.</p></section>
      <section class="band"><h2>Importer un fichier</h2><label>Export Santé, ou archive reçue de Zepp Life<input type="file" id="file" accept=".zip,.xml,.csv,application/zip,text/xml,text/csv"></label>
      ${pending?.groups ? `<div class="row" style="margin-top:14px">${pending.groups.map((g, i) => `<button data-who="${i}">Environ ${fr(g.w)} kg, ${plural(g.n, 'pesée')}</button>`).join('')}</div>` : ''}
      ${pending?.file ? `<form id="fpass" style="margin-top:14px"><label>Mot de passe reçu dans l’e-mail Zepp Life<input id="zip-pw" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" required></label><button class="go" style="margin-top:12px">Ouvrir l’archive</button></form>` : ''}
      <p id="prog" class="mute" role="status" style="margin-top:10px">${esc(note || 'Lu dans ton téléphone, sans envoi du fichier. L’app garde les 24 derniers mois. Réimporter ne crée pas de doublons.')}</p>
      ${steps('how-1', 'Exporter Santé', '<ol><li>Dans l’app Santé, touche ta photo ou tes initiales, en haut à droite.</li><li>Tout en bas, touche « Exporter toutes les données Santé ». La préparation peut prendre quelques minutes.</li><li>Choisis « Enregistrer dans Fichiers ».</li><li>Reviens ici, touche le champ ci-dessus et choisis le .zip tel quel, sans l’ouvrir.</li></ol><p>Poids, masse grasse, pas, sommeil, pouls au repos et séances sont lus d’un coup.</p>')}
      ${steps('how-2', 'Exporter Zepp Life, avec la masse grasse et le muscle', '<ol><li>Ouvre la <a href="https://user.huami.com/privacy2/index.html#/">page d’export de Zepp</a>, choisis « Export data » et connecte-toi comme dans Zepp Life.</li><li>Coche les données du corps (« Body ») et prends la période la plus longue.</li><li>Zepp t’envoie un e-mail avec l’archive et son mot de passe.</li><li>Enregistre l’archive dans Fichiers, puis choisis-la ci-dessus sans l’ouvrir : l’app te demandera le mot de passe.</li></ol><p>Aussi possible dans Zepp Life : Profil, Paramètres, Sécurité et confidentialité, puis « Exercice des droits d’utilisateur ». Sans export, recopie ta pesée dans « Corps ».</p>')}
      ${fold('how-3', 'Envoyer Zepp Life dans Santé', '<ol><li>Ouvre Santé, touche ta photo, puis Apps.</li><li>Choisis Zepp Life et active tout ce qu’il propose d’écrire.</li></ol><p>Ton poids arrivera alors dans Santé à chaque pesée. Des utilisateurs signalent que la masse grasse et le muscle n’y passent pas : pour eux, garde l’archive Zepp Life.</p>')}</section>
      <section class="band"><h2>Mise à jour rapide</h2><p>Pour éviter de tout réexporter, crée une fois ce Raccourci sur ton iPhone :</p><ol><li>« Rechercher des échantillons de Santé » : Poids, trié par date de début, le plus récent d’abord, limité à 1. Ajoute la même action pour la masse grasse et les pas si tu veux.</li><li>« Texte » : écris « poids » suivi du résultat, une ligne par mesure.</li><li>« Copier dans le presse-papiers ».</li></ol>
      <form id="fquick"><label>Colle le résultat ici<textarea id="q-t" rows="4" placeholder="poids 81,2&#10;masse grasse 18,4&#10;pas 9000&#10;sommeil 7,2"></textarea></label><button class="go" style="margin-top:12px">Importer</button></form></section>
      <section class="band"><h2>Ce que chaque donnée change</h2><ul class="list">${[['Poids et repas', 'Ta dépense réelle, donc tes calories'], ['Masse grasse', x.p?.sex === 'f' ? 'Ton objectif automatique : sèche au-dessus de 28 % et jusqu’à 23 %, prise de masse sous 21 % et jusqu’à 25 %' : 'Ton objectif automatique : sèche au-dessus de 20 % et jusqu’à 15 %, prise de masse sous 13 % et jusqu’à 17 %'], ['Pas et cardio', 'Ta dépense estimée tant qu’elle n’est pas mesurée'], ['Sommeil et pouls au repos', 'Une séance allégée quand ils se dégradent'], ['Séries notées', 'La charge et les répétitions de la séance suivante']].map(([a, b]) => `<li><span>${a}<br><small>${b}</small></span></li>`).join('')}</ul></section>
      ${x.p ? `<section class="band"><h2>Tes réglages</h2>${profileForm(x.p, x.st)}</section>` : ''}
      <section class="band"><h2>Tes données</h2><div class="row"><button data-a="backup">Copier une sauvegarde</button>${x.p ? '<button data-a="cycle">Recommencer le cycle de 5 semaines</button>' : ''}<button data-a="wipe">${wiping ? 'Confirmer : tout effacer' : 'Tout effacer'}</button></div>
      <p class="mute" style="margin-top:18px">Une sauvegarde se recolle dans « Mise à jour rapide ». Ces calculs sont des estimations et ne remplacent pas un avis médical. En cas de maladie, de blessure ou de trouble alimentaire, vois un professionnel avant de suivre le régime.</p></section>`;
  }
};

/* ---------- Repas : recherche, quantité, menus ---------- */
const own = () => once('own', () => latest().filter(q => q.g > 0 && !C.known(q.n)).map(q => { const k = 100 / q.g; return { n: q.n, kcal: Math.round(q.kcal * k), p: C.r1(q.p * k), c: C.r1(q.c * k), f: C.r1(q.f * k) }; }));
function suggest() {
  const q = $('f-n').value.trim(); found = C.search(q, own());
  $('sug').innerHTML = found.map((f, i) => `<button data-food="${i}"><span>${esc(f.n)}</span><small>${fr(f.kcal, 0)} kcal, ${fr(f.p, 0)} g prot.</small></button>`).join('') + (q.length > 1 ? `<button data-new="1"><span>Créer « ${esc(q)} »</span><small>avec son étiquette</small></button>` : '');
}
function foodForm() {
  const f = food, last = f.fresh ? null : latest().find(q => q.n === f.n && q.g > 0), u = f.u, grams = last?.g || (u ? u.g : 100), byUnit = u && Math.abs(grams / u.g - Math.round(grams / u.g)) < .02;
  return `<form id="ffood"><div class="row between"><h3>${esc(f.n)}</h3><button type="button" class="txt" data-a="nofood">Changer d’aliment</button></div>
    ${f.fresh ? `<p class="mute">Recopie l’étiquette, valeurs pour 100 g.</p><div class="fields">${[['kcal', 'Calories (kcal)'], ['p', 'Protéines (g)'], ['c', 'Glucides (g)'], ['f', 'Lipides (g)']].map(([k, n]) => `<label>${n}<input id="f-${k}" inputmode="decimal"${k === 'kcal' ? ' required' : ''}></label>`).join('')}</div>` : ''}
    <div class="fields"><label>Quantité<input id="f-g" inputmode="decimal" autocomplete="off" required value="${fr(byUnit ? grams / u.g : grams)}"></label><label>Unité<select id="f-u">${opt({ 1: 'grammes', ...(u ? { [u.g + ' ']: `${u.one} (${u.g} g)` } : {}) }, byUnit ? u.g + ' ' : 1)}</select></label><label>Repas<select id="f-m">${opt(Object.fromEntries(MEAL.map((m, i) => [i, m])), nowSlot())}</select></label></div>
    <p id="f-sum" class="mute">${f.fresh ? '' : '&nbsp;'}</p><button class="go">Ajouter</button></form>`;
}
function readFood() { // l'aliment et les grammes tels que saisis
  if (!$('ffood')) return null; const n = id => C.num($(id)?.value), g = n('f-g') * parseFloat($('f-u').value);
  const f = food.fresh ? { n: food.n, kcal: n('f-kcal'), p: n('f-p') || 0, c: n('f-c') || 0, f: n('f-f') || 0 } : food;
  return g > 0 && g < 5000 && f.kcal >= 0 && f.kcal <= 950 ? C.portion(f, g) : null;
}
const sumFood = () => { const e = $('f-sum'), q = readFood(); if (e) e.textContent = q ? `${q.g} g : ${q.kcal} kcal, ${fr(q.p)} g de protéines, ${fr(q.c)} g de glucides, ${fr(q.f)} g de lipides` : ''; };
function addFood(items, d, m) { const ids = items.map(q => { const id = uid(); put(mk('food-', d), id, { n: q.n, g: q.g || 0, kcal: q.kcal, p: q.p, c: q.c, f: q.f, d, m, at: Date.now() }); return id; }); toast(items.length > 1 ? `${items.length} aliments ajoutés` : `${items[0].n} ajouté`, () => ids.forEach(id => put(mk('food-', d), id, { del: 1 }))); }
const fday = () => foodDay || today(), relog = ({ id, ...q }) => put(mk('food-', q.d), id, q);
function unlog(id) { const q = meals()[id]; if (q) put(mk('food-', q.d), id, { del: 1 }); return { id, ...q }; }
const foodLine = (q, pre = '') => `<li><span>${esc(q.n)}<br><small>${q.g && C.units(q.n, q.g) ? C.units(q.n, q.g) + ', ' : ''}${fr(q.kcal, 0)}&nbsp;kcal, P&nbsp;${fr(q.p, 0)}, G&nbsp;${fr(q.c, 0)}, L&nbsp;${fr(q.f, 0)}</small></span>${q.g ? `<input id="${pre}g-${esc(q.id)}" data-fg="${esc(q.id)}" inputmode="numeric" aria-label="Grammes, ${esc(q.n)}" value="${esc(q.g)}"><small>g</small>` : ''}<button class="x" data-delf="${esc(q.id)}" aria-label="Supprimer : ${esc(q.n)}">×</button></li>`;
const scaled = (q, g) => { const k = g / q.g; return { ...q, g: Math.round(g), kcal: Math.round(q.kcal * k), p: C.r1(q.p * k), c: C.r1(q.c * k), f: C.r1(q.f * k) }; };
const turns = () => ui('shift')?.a || [], likes = p => ({ no: p.no, whey: latest().some(q => /whey|poudre/i.test(q.n)) });
function menuOf(x, d) { // rien de noté : la journée entière. Sinon ce qui reste, puis le menu du lendemain
  if (d !== x.T) return null;
  const list = mealsOf(d), last = Math.max(-1, ...list.map(slotOf)), open = [0, 1, 2, 3].filter(i => i > last), n = C.dayNum(d), left = x.t.kcal - x.eaten.kcal;
  if (!list.length) return { title: 'Menu proposé pour aujourd’hui', day: d, list: C.menu(x.t, likes(x.p), n, turns()) };
  if (open.length && left > 150) return { title: `Pour finir la journée : ${fr(left, 0)} kcal`, day: d, list: C.menu(x.t, likes(x.p), n, turns(), x.eaten, open) };
  return { title: 'Menu proposé pour demain', day: C.addDays(d, 1), list: C.menu(x.t, likes(x.p), n + 1, turns()) };
}
const shopList = x => C.shopping(Array.from({ length: 7 }, (_, i) => C.menu(x.t, likes(x.p), C.dayNum(x.T) + i, turns())));
const weight = g => g >= 1000 ? fr(g / 1000, 2) + ' kg' : g + ' g';
const shopHtml = x => `<p class="mute">Pour les menus proposés, à partir d’aujourd’hui. Poids crus à acheter.</p><ul class="list">${shopList(x).map(q => `<li><span>${esc(q.n)}</span><small>${q.u}</small><b>${weight(q.g)}</b></li>`).join('')}</ul><button data-a="shop">Copier la liste</button>`;

/* ---------- Photo de l'assiette ou capture d'une commande : Claude reconnaît, l'app note tout de suite, tu corriges au besoin ---------- */
// Une carte par envoi : { id, t : envoyée le, d et m : jour et repas, src : photo réduite, desc : repas écrit, photo : envoi d'une image, fix : correction, ids : aliments notés, same : ce repas était déjà noté, note, err, done, busy }
// Gardées dans ce navigateur le temps de servir : une photo prise ici n'est pas dans la pellicule, et l'iPhone peut recharger la page entre-temps
const AT = ['au petit-déjeuner', 'au déjeuner', 'à la collation', 'au dîner'], asks = new Map(), line = new Map(); // asks : appels en cours, pour pouvoir les arrêter. line : fin du dernier appel de chaque repas
let shots = (ls.json('shots') || []).map(s => s.busy ? { ...s, busy: false, err: 'Analyse interrompue.' } : s);
const alive = s => s.busy || Date.now() - (s.done || s.t) < (s.ids ? 18e5 : 864e5); // une demi-heure une fois notée, un jour si elle attend encore
const shotOf = id => shots.find(s => s.id === id), still = ids => (ids || []).filter(id => meals()[id]).map(id => ({ id, ...meals()[id] })), kept = s => still(s.ids); // still : ceux qui n'ont pas été effacés depuis
const keepShots = () => { try { if (shots.length) localStorage.setItem(LS + 'shots', JSON.stringify(shots)); else ls.del('shots'); } catch {} };
if (!shots.every(alive)) { shots = shots.filter(alive); keepShots(); } // les images périmées sont effacées à l'ouverture
const photoBar = (more = '') => sample !== null && canImg ? `<div class="row cam"><button class="go" data-a="cam"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3.5l1.7-2.5h5.6L16.5 8H20a1.5 1.5 0 011.5 1.5v9A1.5 1.5 0 0120 20H4a1.5 1.5 0 01-1.5-1.5v-9A1.5 1.5 0 014 8z"/><circle cx="12" cy="13.7" r="3.6"/></svg>Photographier mon assiette</button><button data-a="pics">Photo ou capture</button>${more}</div><p class="mute" style="margin-top:8px">Vue de dessus, assiette entière : les portions sont plus justes.</p>` : '';
function card(s) {
  const l = kept(s), t = C.total(l), when = MEAL[s.m] + (s.d === today() ? '' : ', ' + nice(s.d)), said = s.src || !s.desc ? '' : `<p class="mute">« ${esc(s.desc)} »</p>`;
  const box = body => `<div class="shot" id="shot-${s.id}">${body}</div>`, top = (h, body) => `<div class="top">${s.src ? `<img src="${esc(s.src)}" alt="Ton image">` : ''}<div><h3>${h}</h3>${body}</div></div>`;
  const say = (label, hint, go) => `<form data-shot="${s.id}"><label>${label}<input id="say-${s.id}" autocomplete="off" enterkeyhint="send" placeholder="${hint}" value="${esc(s.fix)}"></label><div class="row"><button${s.ids ? '' : ' class="go"'}>${go}</button>${s.ids ? '' : `<button type="button" class="txt" data-shut="${s.id}">Retirer</button>`}</div></form>`;
  if (s.busy) return box(`${top(s.photo ? 'Claude regarde ton image…' : 'Claude calcule…', said + '<p class="mute">En général moins d’une minute. Tu peux te servir du reste de l’app en attendant.</p>')}<button class="txt" data-stop="${s.id}">Arrêter</button>`);
  if (!s.ids) return box(`${top('Rien de noté', `${said}<p>${esc(s.err)}</p>`)}${say('Aide-le avec des mots, si tu veux', 'tajine de poulet, j’en ai mangé un tiers', 'Réessayer')}`);
  return box(`${top(l.length ? `${when} : ${fr(t.kcal, 0)} kcal` : 'Rien de gardé', l.length ? `<p>${fr(t.p, 0)}&nbsp;g de protéines, ${fr(t.c, 0)}&nbsp;g de glucides, ${fr(t.f, 0)}&nbsp;g de lipides</p>` : '')}
    ${s.err ? `<p><b>${esc(s.err)}</b></p>` : ''}${l.length ? `<p>${esc(l.map((q, i) => `${i ? q.n[0].toLowerCase() + q.n.slice(1) : q.n} ${q.g} g`).join(', '))}.</p><p class="mute">${s.same ? 'Ce repas était déjà noté : il est mis à jour, pas compté deux fois. ' : ''}${s.note ? esc(dot(s.note)) + ' ' : ''}C’est une estimation, corrige-la si tu en sais plus.</p>` : ''}
    ${fold('fix-' + s.id, 'Corriger', `${say('Dis ce qui change', 'c’était du bœuf, j’ai laissé la moitié du riz', 'Recalculer')}${l.length ? `<ul class="list">${l.map(q => foodLine(q, 'c')).join('')}</ul>` : ''}<div class="fields" style="margin-top:16px"><label>Repas<select id="shm-${s.id}" data-shm="${s.id}">${opt(Object.fromEntries(MEAL.map((m, i) => [i, m])), s.m)}</select></label><label>Jour<input type="date" id="shd-${s.id}" data-shd="${s.id}" value="${s.d}" max="${today()}"></label></div>${l.length ? `<button class="txt" data-none="${s.id}">Tout retirer</button>` : ''}`)}
    <button data-shut="${s.id}">C’est bon</button>`);
}
const cards = () => shots.filter(alive).map(card).join('');
function paint(s, show) { // la carte d'un envoi change : la page suit, sans couper une saisie en cours
  const a = document.activeElement, e = $('shot-' + s.id);
  if (!a?.matches?.(FIELD)) render();
  else { if (!e) $('shots')?.insertAdjacentHTML('afterbegin', card(s)); else if (!e.contains(a)) e.outerHTML = card(s); soft(); }
  if (show) $('shots')?.scrollIntoView({ block: 'nearest' });
}
function addShot(o) { const s = { id: uid(), t: Date.now(), busy: true, fix: '', ...o }; shots = [s, ...shots.filter(q => q.busy || !q.ids && alive(q))]; keepShots(); paint(s, true); return s; }
async function shrink(f) { // JPEG à la taille que Claude lit : 1 568 points de côté et 1,2 million en tout au plus. Une capture haute garde ainsi un texte net
  const u = URL.createObjectURL(f), i = new Image(), c = document.createElement('canvas');
  try { await new Promise((ok, no) => { i.onload = ok; i.onerror = no; i.src = u; }); const w = i.naturalWidth, h = i.naturalHeight, k = Math.min(1, 1568 / Math.max(w, h), Math.sqrt(12e5 / (w * h))), g = c.getContext('2d'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .85); }
  finally { URL.revokeObjectURL(u); }
}
async function snap(f) { // la date écrite dans la photo choisit le jour et le repas : une photo du midi envoyée le soir va au déjeuner
  const now = Date.now(), past = tab() === 'repas' ? foodDay : null; let at = now; try { at = C.takenAt(new TextDecoder('latin1').decode(await f.slice(0, 262144).arrayBuffer()), now); } catch {}
  const s = addShot({ photo: true, d: past || C.dayOf(at), m: slotOf({ at }) });
  try { s.src = await shrink(f); } catch { s.busy = false; s.err = AIERR.image_rejected; }
  if (s.busy && shots.includes(s)) ask(s); else { keepShots(); paint(s); } // illisible, ou arrêtée entre-temps
}
async function ask(s) { // une demande à la fois par repas : la suivante sait ainsi ce qui vient d'être noté, et ne le compte pas deux fois
  const ctl = new AbortController(), key = s.d + ' ' + s.m, prev = line.get(key); let end, r, had = []; line.set(key, new Promise(ok => end = ok)); ctl.signal.addEventListener('abort', () => end());
  asks.get(s.id)?.abort(); asks.set(s.id, ctl); s.busy = true; s.err = ''; keepShots(); paint(s);
  try {
    await asking; if (!sample) throw { code: 'sampling_disabled' }; await prev; if (ctl.signal.aborted) throw { code: 'cancelled' };
    const photo = !!s.src && canImg, l = kept(s); if (!l.length) had = mealsOf(s.d).filter(q => slotOf(q) === s.m);
    const q = C.plateAsk({ photo, desc: s.desc || s.fix, fix: s.fix, before: l, had, meal: MEAL[s.m], plate: profile()?.plate, usual: latest().filter(q => q.g > 0 && ![...l, ...had].some(k => k.n === q.n)).slice(0, 25) });
    r = C.plateRead(await sample.json(q, { signal: ctl.signal, ...(photo ? { images: [new Blob([Uint8Array.from(atob(s.src.split(',')[1]), c => c.charCodeAt(0))], { type: 'image/jpeg' })] } : {}) }));
  } catch (e) { if (asks.get(s.id) === ctl) s.err = aiError(e); }
  try {
    if (asks.get(s.id) !== ctl) return; // arrêté, effacé ou relancé entre-temps
    asks.delete(s.id); s.busy = false;
    if (r?.items.length) book(s, r, had.map(q => q.id)); else if (r) s.err = r.note || 'Rien à manger sur cette image.';
    keepShots(); paint(s);
  } finally { end(); }
}
function book(s, r, had) { // note les aliments. Après une correction, ou si ce repas était déjà noté (had), ils remplacent ceux d'avant
  const own = kept(s), note = s.note, old = r.same ? own.concat(still(had)) : own, same = old.length > own.length;
  const ids = r.items.map(q => { const id = uid(); relog({ id, ...q, d: s.d, m: s.m, at: Date.now() }); return id; }); old.forEach(q => unlog(q.id));
  Object.assign(s, { ids, same, note: r.note, fix: '', done: Date.now() }); if (same) shots = shots.filter(q => q === s || !q.ids || kept(q).length); opened.delete('fix-' + s.id); // une carte vidée s'en va
  toast(`${same ? 'Repas déjà noté, mis à jour' : `Noté ${AT[s.m]}${s.d === today() ? '' : ', ' + nice(s.d)}`} : ${fr(C.total(r.items).kcal, 0)} kcal`, () => { ids.forEach(unlog); old.forEach(relog); if (own.length) Object.assign(s, { ids: own.map(q => q.id), note }); else shots = shots.filter(q => q !== s); keepShots(); });
}
function stop(s) { asks.get(s.id)?.abort(); asks.delete(s.id); s.busy = false; if (!s.ids) s.err = 'Analyse arrêtée.'; keepShots(); render(); }
function shut(s) { shots = shots.filter(q => q !== s); keepShots(); render(); }
function moveShot(s, d, m) { for (const q of kept(s)) { if (mk('', q.d) !== mk('', d)) unlog(q.id); relog({ ...q, d, m }); } Object.assign(s, { d, m }); keepShots(); }

/* ---------- Affichage ---------- */
const initial = e => e.tagName === 'SELECT' ? ([...e.options].find(o => o.defaultSelected) || e.options[0])?.value : e.defaultValue;
const changed = e => e.type === 'checkbox' ? e.checked !== e.defaultChecked : e.type === 'file' ? !!e.files.length : e.value !== initial(e);
const typed = sel => Object.fromEntries([...main.querySelectorAll(sel)].filter(e => e.id && e.type !== 'file' && e.id !== 'zip-pw' && !e.dataset.d && changed(e)).map(e => [e.id, e.type === 'checkbox' ? e.checked : e.value]));
const refill = f => { for (const id in f) { const e = $(id); if (e) { e[e.type === 'checkbox' ? 'checked' : 'value'] = f[id]; e.dataset.was = f[id]; } } };
function render(top) {
  const x = X = ctx(), t = tab(), y = scrollY, a = document.activeElement?.id, kept = top ? {} : typed('form input,form textarea,form select'); if (shown !== x.T) foodDay = null; shown = x.T; // un jour passé choisi hier ne sert plus le lendemain
  $('nav').innerHTML = TABS.map(([id, n, p]) => `<a href="#${id}"${id === t ? ' aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${p}"/></svg>${n}</a>`).join('');
  main.innerHTML = V[loading && !x.p ? 'jour' : t](x); refill(kept); draw(); tick(); sumFood();
  scrollTo(0, top ? 0 : y); if (!top && a) $(a)?.focus({ preventScroll: true });
}
// Une mise à jour venue d'ailleurs attend la fin de la saisie
const FIELD = '#main input:not([type=checkbox]),#main textarea,#main select', typing = () => document.activeElement?.matches?.(FIELD) || [...main.querySelectorAll('form input,form textarea,form select')].some(changed);
let waiting = false; const soft = () => { if (typing()) waiting = true; else { waiting = false; render(); } };
setInterval(() => (waiting || shown !== today()) && soft(), 3000); // aussi au changement de jour
function draw() {
  const el = $('chart'); if (!el) return;
  const W = el.clientWidth, H = 220, T = today(), out = ['w', 'bf', 'mm'].includes(metric) ? C.odd(days(), C.addDays(T, -100), T) : new Set(), a = C.series(days(), metric, C.addDays(T, -90), T).filter(p => !out.has(p.d)); // une pesée ignorée écraserait l'échelle
  if (a.length < 2) { el.innerHTML = '<text x="0" y="40">Pas assez de mesures sur 90 jours.</text>'; return; }
  const x0 = C.dayNum(a[0].d), x1 = C.dayNum(T), vs = a.map(p => p.v), lo = Math.min(...vs), hi = Math.max(...vs), pad = (hi - lo) * .1 || 1;
  const X = d => 48 + (C.dayNum(d) - x0) / (x1 - x0 || 1) * (W - 60), Y = v => 14 + (hi + pad - v) / (hi - lo + 2 * pad) * (H - 46);
  const avg = a.map(p => ({ d: p.d, v: C.mean(a.filter(q => q.d <= p.d && q.d > C.addDays(p.d, -7)).map(q => q.v)) }));
  el.innerHTML = [...new Set([hi, (hi + lo) / 2, lo])].map(v => `<line x1="48" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="0" y="${Y(v) + 4}">${fr(v, hi > 99 ? 0 : 1)}</text>`).join('') + a.map(p => `<circle cx="${X(p.d)}" cy="${Y(p.v)}" r="2.5" fill="var(--mute)" opacity=".6"/>`).join('') +
    `<polyline points="${avg.map(p => X(p.d) + ',' + Y(p.v)).join(' ')}" fill="none" stroke="var(--redink)" stroke-width="3" stroke-linejoin="round"/><text x="48" y="${H - 4}">${nice(a[0].d)}</text><text x="${W}" y="${H - 4}" text-anchor="end">ligne : moyenne 7 jours</text>`;
}
function tick() { const e = $('restv'); if (!restT || !e) return; const s = Math.ceil((restT - Date.now()) / 1000); e.textContent = s > 0 ? `Repos ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'Repos terminé, série suivante'; }
setInterval(tick, 500);

/* ---------- Import de fichiers ---------- */
const say = m => { note = m; const p = $('prog'); if (p) p.textContent = m; };
async function importFile(f, password) { // pending : ce qu'il manque pour finir, un mot de passe ou « laquelle de ces personnes es-tu »
  say('Lecture en cours…'); const input = $('file'); if (input) input.disabled = true; pending = null;
  try {
    const st = C.stats(days(), today());
    imported(await Imports.read(f, { since: C.addDays(today(), -730), today: today(), ref: st.w && st.wd ? { w: st.w, ms: C.dayNum(st.wd) * 864e5 } : null, password, onProgress: (k, n) => say(`${Math.min(99, Math.round(k * 100))} % lu, ${fr(n, 0)} mesures trouvées`) }));
  } catch (e) {
    if (e.code === 'locked' || e.code === 'password') pending = { file: f }; if (e.code === 'who') pending = e;
    say(typeof e.code === 'string' || e.constructor === Error ? e.message : 'Fichier illisible. Relance l’export puis réessaie.');
  }
  render(); if (pending?.file) $('zip-pw')?.focus();
}
function imported(r) {
  const n = Object.keys(r.days).length, c = k => Object.values(r.days).filter(d => d[k] != null).length;
  if (!profile() && Object.values(r.me).some(Boolean)) setUi('me', { ...ui('me'), ...Object.fromEntries(Object.entries(r.me).filter(q => q[1])) });
  if (!n) throw Error('Aucune mesure des 24 derniers mois dans ce fichier.');
  addDays(r.days); const made = ready();
  say(`Importé : ${[[c('w'), 'pesée'], [c('bf'), 'mesure de masse grasse', 'mesures de masse grasse'], [c('mm'), 'mesure de muscle', 'mesures de muscle'], [c('steps'), 'jour de pas', 'jours de pas'], [c('sleep'), 'nuit'], [c('lift'), 'jour de musculation', 'jours de musculation']].filter(q => q[0]).map(([k, one, many]) => `${fr(k, 0)} ${k > 1 ? many || one + 's' : one}`).join(', ')}.${r.dropped ? ` ${plural(r.dropped, 'pesée')} d’une autre personne, laissée${r.dropped > 1 ? 's' : ''} de côté.` : ''}${made ? ' Ton programme est prêt dans « Jour ».' : profile() || loading ? '' : ' Il manque ta taille, ton âge ou ton poids : complète dans « Jour ».'}`);
  if (!made) toast('Import terminé');
}

/* ---------- Actions ---------- */
const AIERR = {
  not_granted: 'Claude n’est pas autorisé sur cette page. Recharge-la pour pouvoir l’autoriser.',
  rate_limited: 'Limite d’utilisation de Claude atteinte : réessaie plus tard.', session_expired: 'Reconnecte-toi à Claude, puis réessaie.',
  images_unavailable: 'Les images ne passent pas ici : décris le repas avec des mots.', image_rejected: 'Image illisible : essaie avec une autre.',
  invalid_json: 'Claude n’a pas su estimer ce repas : réessaie, ou aide-le avec des mots.', refused: 'Claude n’a pas répondu à cette demande : réessaie.', empty_completion: 'Claude n’a pas répondu à cette demande : réessaie.'
};
function aiError(e) { if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(e?.code)) sample = null; if (e?.code === 'images_unavailable') canImg = false; return AIERR[e?.code] || (sample ? 'Claude ne répond pas pour le moment : vérifie ta connexion, puis réessaie.' : 'Claude n’est pas disponible ici. Le reste de l’app marche sans lui.'); }
const copy = async (text, ok) => { try { await navigator.clipboard.writeText(text); toast(ok); } catch { toast('Copie refusée par le navigateur'); } };
const pick = id => { const e = $(id); e.value = ''; e.click(); }; // ouvre l'appareil photo ou la photothèque
const ACT = {
  cam() { pick('cam'); }, pics() { pick('pics'); },
  undo() { undo?.(); $('toast').className = ''; render(); },
  norest() { restT = null; render(); }, more() { restT = Math.max(restT, Date.now()) + 30000; tick(); },
  nofood() { food = null; render(); $('f-n')?.focus(); },
  clear() { const id = 's-' + X.key, old = ui(id); drop(id); restT = null; redo.clear(); render(); toast('Saisie effacée', () => setUi(id, old)); },
  cycle() { const old = profile().start; setProfile({ start: C.addDays(today(), lifts()[0]?.d === today() ? 1 : 0) }); render(); toast('Cycle redémarré en semaine 1', () => setProfile({ start: old })); },
  backup() { copy(JSON.stringify({ coach: 1, store }), 'Sauvegarde copiée : colle-la dans Notes'); },
  shop() { copy(shopList(ctx()).map(q => `${q.n} : ${weight(q.g)}${q.u ? ` (${q.u})` : ''}`).join('\n'), 'Liste copiée'); },
  async wipe() {
    if (!wiping) { wiping = true; render(); toast('Appuie encore une fois pour effacer mesures, repas, séances et profil'); setTimeout(() => { if (wiping) { wiping = false; soft(); } }, 6000); return; }
    wiping = false; const gone = Object.keys(store).filter(k => k !== 'profile'); coach = note = ''; food = foodDay = restT = pending = null; redo.clear(); asks.forEach(c => c.abort()); asks.clear(); shots = []; keepShots();
    (store.profile ??= {}).wipe = { t: Date.now() }; purge(); dirty.add('profile'); persist('profile'); flush(); location.hash = 'jour'; render(true); toast('Tout est effacé');
    if (remote) for (const k of gone) try { await remote.doc(k).delete(); } catch {} // en cas d'échec, la prochaine synchronisation recommence
  },
  savelift() {
    const x = X = ctx(), v = x.draft?.v || {}, d = x.sd, ex = [];
    for (const e of x.s.ex) {
      const sets = [], n = plan(x, e);
      for (let j = 0; j < 6; j++) {
        const q = v[`${e.id}-${j}`], reps = Math.round(C.num(q?.reps)); if (!(reps > 0)) continue;
        const kg = C.num(q.kg) ?? usual(v, e, n.kg, j) ?? 0, bad = kg < 0 || kg > 600 || reps > 100 ? `${fr(kg, 2)} kg × ${reps} semble faux, vérifie` : e.kind !== 'c' && !kg ? 'il manque la charge de' : '';
        if (bad) { redo.add(e.id); render(); $(`kg-${e.id}-${j}`)?.focus(); return toast(`${e.name} : ${bad} la série ${j + 1}`); }
        sets.push({ kg, reps });
      }
      if (sets.length) ex.push({ n: e.name, rir: e.rir, sets });
    }
    if (!ex.length) return toast('Valide au moins une série avant de terminer');
    const min = Math.round(C.num(v.tap?.reps) ?? (v.tap?.ok ? C.tread(x.s).min : 0)); if (min < 0 || min > 180) { redo.add('tap'); render(); $('reps-tap').focus(); return toast(`Tapis : ${fr(min, 0)} min semble faux, vérifie`); }
    const top = n => Math.max(0, ...histOf(x.L, n).filter(h => !h.deload).flatMap(h => h.sets.map(C.e1rm))), pr = x.prog.deload ? [] : ex.filter(e => C.KIND[e.n] !== 'c' && top(e.n) > 0 && Math.max(...e.sets.map(C.e1rm)) > top(e.n) + .01).map(e => e.n);
    const id = uid(), k = mk('lift-', d), old = ui('s-' + x.key); put(k, id, { d, at: Date.now(), name: x.s.name, idx: x.idx, freq: x.p.freq, ...(x.prog.deload ? { deload: true } : {}), ...(min ? { run: { min, inc: v.tap.inc || 0 } } : {}), ex });
    drop('s-' + x.key); drop('pick'); restT = null; redo.clear(); location.hash = 'jour'; render(true);
    toast(pr.length ? `Séance enregistrée. Record : ${pr[0]}${pr.length > 1 ? ` et ${plural(pr.length - 1, 'autre')}` : ''}` : 'Séance enregistrée', () => { put(k, id, { del: 1 }); setUi('s-' + x.key, old); setUi('pick', { d: today(), f: x.p.freq, i: x.idx }); });
  },
  async coach() {
    const x = ctx(), wk = Object.entries(x.intake).filter(([d]) => d > C.addDays(x.T, -14)).sort();
    const data = { date: x.T, profil: { sexe: x.p.sex, age: x.p.age, taille: x.p.height, annees_de_musculation: x.p.years ?? 3, seances_par_semaine: x.p.freq, materiel: x.p.equip }, mesures: { ...x.st, fat: undefined }, cible: x.t, repas_par_jour: Object.fromEntries(wk), cycle: { semaine: x.prog.week + 1, phase: x.prog.phase }, series_par_muscle: x.prog.volume, seances: x.L.slice(0, 8).map(l => ({ date: l.d, nom: l.name, decharge: !!l.deload, tapis: l.run, exercices: l.ex })) };
    busy = true; coach = ''; render();
    try { const r = await sample(`Tu es coach de musculation et de nutrition. Fais le bilan de cette personne en français, tutoiement, texte simple sans markdown, 180 mots au plus : 1) ce que disent les données, 2) les deux ou trois changements prioritaires pour les 7 prochains jours, chiffrés. N'invente aucune donnée ; dis ce qui manque. "cible" est calculée par l'app d'après ces mesures : reprends ses chiffres au lieu d'en donner d'autres, sauf si les données la contredisent, et dis alors pourquoi. L'impédancemétrie est imprécise. Pas de déficit agressif ni de diagnostic médical ; si un signe inquiète, conseille un professionnel. Dans "mesures" : rate = kg par semaine, comp = variation de masse grasse (fat) et maigre (lean) en kg, wd = date de la dernière pesée, sd = date des derniers pas connus, pulseUp = hausse du pouls au repos en deux mois (by, en battements). Dans "repas_par_jour" : p = protéines en g, n = nombre de repas notés, un jour avec peu de repas est incomplet. "rir" = répétitions en réserve prévues, "tapis" = marche en fin de séance (min = minutes, inc = 1 si incliné).\nDonnées : ${JSON.stringify(data)}`, { onText: ({ text }) => { coach = text; const e = $('coach'); if (e) e.textContent = text; } }); coach = r.text + (r.truncated ? '\n(réponse coupée)' : ''); }
    catch (e) { coach = e?.text ? e.text + '\n(réponse interrompue)' : aiError(e); if (!sample) toast(coach); }
    busy = false; soft();
  }
};
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (e.target.closest('#toast') && !b) $('toast').className = ''; if (!b) return; const D = b.dataset; // un toucher ferme le message
  if (D.a) return void ACT[D.a](); if (D.go) return void (location.hash = D.go);
  if (D.swap) { swapping = swapping === D.swap ? null : D.swap; render(); $('alt-' + swapping)?.focus(); }
  if (D.redo) { redo.add(D.redo); render(); }
  if (D.done) {
    const k = D.done, w = ui('s-' + X.key)?.v?.[k] || {}, ok = !w.ok, id = k.split('-')[0];
    if (ok && D.kind !== 'c' && !(C.num(w.kg) > 0) && !(+D.kg > 0)) { $('kg-' + k).focus(); return toast('Note d’abord la charge de cette série'); }
    edit(X.key, v => { const q = (v[k] ??= {}); q.ok = ok; if (ok) { if (C.num(q.kg) == null) q.kg = D.kg.replace('.', ','); if (!(C.num(q.reps) > 0)) q.reps = D.reps; } else { if (q.kg === D.kg.replace('.', ',')) delete q.kg; if (q.reps === D.reps) delete q.reps; } }); // dévalidée : ce que ✓ avait rempli s'en va, sinon la série serait quand même comptée
    if (ok) { restT = Date.now() + D.rest * 1000; if (D.last) redo.delete(id); } render();
    const card = $('ex-' + id); if (ok && card?.matches('.done')) card.nextElementSibling?.scrollIntoView({ block: 'start' }); // exercice terminé : passe au suivant
  }
  if (D.run) { // le même bouton une seconde fois l'enlève
    let on; edit(X.key, v => { const q = v.tap || {}; on = !(q.ok && q.inc === +D.run); if (on) v.tap = { reps: C.num(q.reps) > 0 ? q.reps : String(C.tread(X.s).min), inc: +D.run, ok: true }; else delete v.tap; });
    redo.delete('tap'); if (on) restT = null; render();
  }
  if (D.who) { const go = pending.done; pending = null; try { imported(go(+D.who)); } catch (e) { say(e.message); } render(); }
  if (D.dell) { const l = lifts().find(q => q.id === D.dell), k = mk('lift-', l.d), { id, ...v } = l; put(k, id, { del: 1 }); render(); toast('Séance supprimée', () => put(k, id, v)); }
  if (D.delf) { const q = unlog(D.delf); render(); toast('Aliment supprimé', () => relog(q)); }
  if (D.stop) stop(shotOf(D.stop)); if (D.shut) shut(shotOf(D.shut));
  if (D.none) { const s = shotOf(D.none), l = kept(s); l.forEach(q => unlog(q.id)); shut(s); toast('Repas retiré', () => l.forEach(relog)); }
  if (D.never) { const no = profile().no || []; setProfile({ no: [...no, D.never] }); render(); toast(`${D.never} : plus dans tes menus`, () => setProfile({ no })); }
  if (D.back) { setProfile({ no: profile().no.filter(n => n !== D.back) }); render(); }
  if (D.delw) { const d = D.delw, k = mk('body-', d), { t, ...old } = days()[d], { w, bf, mm, vf, ...rest } = old; put(k, d, { ...rest, x: 1 }); render(); toast('Pesée supprimée, un nouvel import ne la ramènera pas', () => put(k, d, old)); }
  if (D.food) { food = found[D.food]; render(); $('f-g').select(); $('f-g').focus(); }
  if (D.new) { food = { n: $('f-n').value.trim().slice(0, 60), fresh: true }; render(); $('f-kcal').focus(); }
  if (D.again) { const q = latest().find(q => q.n === D.again); addFood([q], fday(), nowSlot()); render(); }
  if (D.copy) { addFood(mealsOf(C.addDays(fday(), -1)).filter(q => slotOf(q) === +D.copy), fday(), +D.copy); render(); }
  if (D.ate) { const x = ctx(), q = menuOf(x, x.T).list.find(q => q.i === +D.ate); addFood(q.items, x.T, q.i); render(); }
  if (D.shift) { const a = turns(); setUi('shift', { a: [0, 1, 2, 3].map(i => (a[i] || 0) + (i === +D.shift ? 1 : 0)) }); render(); }
});
document.addEventListener('toggle', e => { if (e.target.id) opened[e.target.open ? 'add' : 'delete'](e.target.id); }, true);
document.addEventListener('input', e => {
  const D = e.target.dataset, id = e.target.id;
  if (D.d) edit(X.key, v => { (v[D.d] ??= {})[D.f] = e.target.value; }, true);
  if (id === 'f-n') suggest(); if (e.target.closest('#ffood')) sumFood();
});
document.addEventListener('change', e => {
  const el = e.target, D = el.dataset, now = () => { el.blur(); render(); };
  if (el.id === 'pick') { setUi('pick', { d: today(), f: profile().freq, i: +el.value }); redo.clear(); now(); }
  if (el.id === 'sdate') { setUi('s-' + X.key, { v: ui('s-' + X.key)?.v || {}, d: el.value && el.value <= today() ? el.value : today() }); now(); }
  if (el.id === 'low') { setUi('low', { d: today(), on: el.checked }); render(); }
  if (el.id === 'f-u') { const q = $('f-g'), g = C.num(q.value) * parseFloat(el.dataset.was || initial(el)) / parseFloat(el.value); if (g > 0) q.value = fr(parseFloat(el.value) === 1 ? Math.round(g) : C.round(g, .5) || .5); el.dataset.was = el.value; sumFood(); }
  if (el.id === 'metric') { metric = el.value; now(); }
  if (el.id === 'fday') { foodDay = !el.value || el.value >= today() ? null : el.value; now(); }
  if (D.alt) { if (ui('s-' + X.key)) edit(X.key, v => { for (const k in v) if (k.startsWith(D.alt + '-')) delete v[k]; }); swapping = null; setProfile({ swaps: { ...profile().swaps, [D.alt]: el.value } }); now(); }
  if (D.fg) { const q = meals()[D.fg], g = C.num(el.value); if (q && g > 0 && g < 5000) relog({ id: D.fg, ...scaled(q, g) }); now(); }
  if (D.shm) { const s = shotOf(D.shm); moveShot(s, s.d, +el.value); now(); }
  if (D.shd) { const s = shotOf(D.shd); if (el.value && el.value <= today()) moveShot(s, el.value, s.m); now(); }
  if ((el.id === 'cam' || el.id === 'pics') && el.files[0]) snap(el.files[0]);
  if (el.id === 'file' && el.files[0]) importFile(el.files[0]);
});
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target.id, v = id => $(id)?.value ?? '', n = id => C.num(v(id));
  if (f === 'fprofile') {
    const first = !!$('p-w'), w = n('p-w'), bf = n('p-bf'), years = n('p-years'), o = { age: Math.round(n('p-age')), height: n('p-height') };
    if (first) {
      if (profile()) { render(true); return toast('Ton programme existait déjà sur ton compte : le voici'); }
      if (!(w >= 30 && w <= 300)) return toast('Vérifie ton poids en kilos'); if (bf != null && (bf < 3 || bf > 65)) return toast('Vérifie ta masse grasse en %');
      if (changed($('p-w')) || changed($('p-bf'))) addDays({ [today()]: { w, ...(bf != null ? { bf } : {}) } }, true);
      setProfile({ ...BASE, ...o, sex: v('p-sex'), start: today() });
    } else {
      if (!(years >= 0 && years <= 60)) return toast('Vérifie tes années de musculation');
      setProfile({ ...o, years, freq: +v('p-freq'), goal: v('p-goal'), equip: v('p-equip'), plate: n('p-plate') });
    }
    e.target.reset(); render(first); toast(first ? 'Programme créé' : 'Réglages enregistrés');
  }
  if (f === 'fbody') {
    const o = {}, L = { w: [30, 300], bf: [3, 65], mm: [10, 150] }, d = $('b-d'); for (const k in L) { const q = n('b-' + k); if (q == null) continue; if (q < L[k][0] || q > L[k][1]) return toast('Une valeur semble fausse, vérifie-la'); o[k] = C.r1(q); }
    if (!Object.keys(o).length) return toast('Saisis au moins une valeur');
    const T = today(), day = changed(d) && d.value && d.value <= T ? d.value : T; addDays({ [day]: o }, true); e.target.reset(); render();
    toast(o.w && C.odd(days(), C.addDays(T, -365), T).has(day) ? 'Enregistrée, mais ignorée : trop loin de tes autres pesées' : 'Mesure enregistrée');
  }
  if (f === 'ffind') { const q = v('f-n').trim(); if (!q) return; food = found[0] || { n: q.slice(0, 60), fresh: true }; render(); $(food.fresh ? 'f-kcal' : 'f-g').focus(); }
  if (f === 'ffood') { const q = readFood(); if (!q) return toast(food.fresh ? 'Vérifie les valeurs et la quantité' : 'Vérifie la quantité'); addFood([q], fday(), +v('f-m')); food = null; render(); }
  if (f === 'fpass') importFile(pending.file, v('zip-pw').trim());
  if (f === 'fquick') {
    const s = v('q-t').trim(); let ok = 0;
    if (s[0] === '{') try { // sauvegarde : redatée après un éventuel « Tout effacer », sinon elle repartirait à la synchronisation
      const o = JSON.parse(s), cut = store.profile?.wipe?.t || 0;
      if (o.coach === 1) for (const k in o.store) if (/^(profile|(body|food|lift)-\d{4}-\d\d)$/.test(k)) {
        const items = {}; for (const id in o.store[k]) if (id !== 'wipe' && /^[\w-]+$/.test(id)) items[id] = { ...o.store[k][id], t: Math.max(o.store[k][id].t || 0, cut + 1) };
        merge(k, items); dirty.add(k); persist(k); ok++;
      }
      flush();
    } catch {}
    else { const o = Imports.parseQuick(s, today(), C.iso(new Date())); ok = Object.keys(o).length; addDays(o, true); }
    if (!ok) return toast('Texte non reconnu : suis le format de l’exemple'); e.target.reset(); render(); toast(s[0] === '{' ? 'Sauvegarde restaurée' : 'Données importées');
  }
  if (f === 'fai') { const desc = v('ai-t').trim().slice(0, 1000); if (!desc) return toast('Écris ce que tu as mangé'); e.target.reset(); document.activeElement?.blur(); ask(addShot({ ...placed(desc, fday(), nowSlot()), desc })); }
  const s = e.target.dataset.shot && shotOf(e.target.dataset.shot);
  if (s) { const t = v('say-' + s.id).trim().slice(0, 1000); if (!t && s.ids) return toast('Écris ce qui change'); if (!s.ids) Object.assign(s, placed(t, s.d, s.m)); s.fix = t; document.activeElement?.blur(); if (s.src && canImg || s.desc || t) ask(s); else toast('Écris ce que tu as mangé'); }
});
addEventListener('hashchange', () => { swapping = food = foodDay = null; render(true); }); addEventListener('resize', draw); addEventListener('online', flush);
document.addEventListener('visibilitychange', () => { flush(); if (!document.hidden && shown !== today()) soft(); }); // écran verrouillé : la saisie part tout de suite ; page rouverte le lendemain : la date suit
addEventListener('pagehide', flush);

/* ---------- Démarrage ---------- */
const keep = () => ({ foodDay, metric, food, fields: typed('input,textarea,select') });
const boot = d => { if (d?.fields) { ({ foodDay = null, metric = 'w', food = null } = d); render(); refill(d.fields); sumFood(); } }; // nouvelle version de la page : remet l'écran et la saisie en cours
loading = !!window.claude?.use && !profile(); render();
const hot = window.claude?.hot; hot?.snapshot?.(keep); if (hot?.ready) hot.ready(boot); else boot(hot?.data);
const asking = window.claude?.use ? claude.use('sample').then(async s => { sample = s || null; canImg = !!(await s?.limits().catch(() => null))?.images; }).catch(() => { sample = null; }).then(() => soft()) : null;
const ready = () => { if (!(synced || solo) || !autoProfile()) return false; toast('Programme créé avec tes données : 4 séances par semaine, en salle. À changer dans « Données » si besoin'); return true; };
if (solo && ready()) render();
if (window.claude?.use) {
  const done = s => { if (s) showStatus(s); if (loading) { loading = false; soft(); } };
  const slow = setTimeout(() => { late = !profile(); done('Connexion lente : ce qui s’affiche n’est peut-être pas à jour'); }, 10000);
  const alone = s => { clearTimeout(slow); remote = null; solo = true; const made = ready(); if (late || made) { late = false; soft(); } done(s); };
  Promise.all([claude.use('db'), claude.use('user')]).then(async ([db, user]) => {
    const id = user && await user.id(); if (!db || !id) return alone('Pas de lien avec ton compte Claude : ces données restent dans ce navigateur, qui peut les effacer');
    remote = db.collection('data/users/' + id);
    remote.onSnapshot(s => {
      const sure = !s.metadata?.fromCache, seen = new Set(); let ch = false; // une copie en cache s'affiche, mais rien ne s'écrit avant la réponse du serveur
      s.docs.forEach(d => { seen.add(d.id); const b = JSON.stringify(store[d.id]), ahead = merge(d.id, clone(d.data()?.items || {})); if (sure && ahead) dirty.add(d.id); if (JSON.stringify(store[d.id]) !== b) { ch = true; persist(d.id); } });
      const cut = purge(), was = loading || late;
      if (sure) {
        clearTimeout(slow); late = false;
        for (const k of cut) if (store[k]) dirty.add(k); else if (seen.has(k)) remote?.doc(k).delete().catch(() => {});
        if (!synced) for (const k in store) if (!seen.has(k)) dirty.add(k);
        synced = true; if (ready()) ch = true; if (!dirty.size) showStatus('Synchronisé avec ton compte Claude'); flush();
      }
      if (sure || profile()) loading = false; if (ch || was && !loading) soft();
    }, () => alone('Synchronisation indisponible, données gardées sur cet appareil'));
  }).catch(() => alone('Synchronisation indisponible, données gardées sur cet appareil'));
}
}
