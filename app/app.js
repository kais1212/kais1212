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
const cap = s => s[0].toUpperCase() + s.slice(1);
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
// Une seule chose par écran : le détail est sur une page à part, à un toucher. #repas est un onglet, #repas/menu une de ses pages
const TABS = [['jour', 'Jour', 'M4 11l8-7 8 7v9h-5v-6H9v6H4z'], ['seance', 'Séance', 'M2 12h20M6 7v10M9 5v14M15 5v14M18 7v10'], ['repas', 'Repas', 'M7 3v7a2 2 0 004 0V3M9 12v9M17 3c-3 2-3 8 0 9v9'], ['corps', 'Corps', 'M3 18l6-7 4 4 8-10M3 21h18']];
const PAGES = { jour: ['conseils'], seance: ['go', 'programme', 'historique'], repas: ['noter', 'menu', 'cible'], corps: ['pesee', 'force'], reglages: ['import', 'profil', 'copie'] };
const route = () => { const [t, s] = location.hash.slice(1).split('/'); return PAGES[t] ? [t, PAGES[t].includes(s) ? s : ''] : ['jour', '']; }, tab = () => route()[0];
let X = null, foodDay = null, food = null, found = [], coach = '', busy = false, sample = window.claude?.use ? undefined : null, canImg = true, solo = !window.claude?.use, metric = 'w', restT = null, undo = null, pending = null, note = '', loading = false, late = false, wiping = false, shown = today();
let at = null, fix = null, was = route(), after = null; // at : exercice choisi pendant la séance, sinon le premier qui n'est pas fini. fix : série notée que l'on corrige. after : à faire une fois la page changée
const opened = new Set(), spot = {};
function toast(msg, back) { const el = $('toast'); el.innerHTML = `<span>${esc(msg)}</span>${back ? '<button data-a="undo">Annuler</button>' : ''}`; undo = back || null; el.className = 'on'; clearTimeout(toast.t); toast.t = setTimeout(() => el.className = '', back ? 8000 : 5000); }
const goTo = (to, then) => { if (location.hash === '#' + to) { render(true); then?.(); } else { after = then; spot[location.hash || '#jour'] = scrollY; location.hash = to; } };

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
const setsOf = (e, v) => Array.from({ length: e.sets }, (_, j) => v[`${e.id}-${j}`] || {}), ended = (e, v) => setsOf(e, v).every(q => q.ok);
const here = x => { const l = x.s.ex; return at === 'tap' || l.some(e => e.id === at) ? at : l.find(e => !ended(e, x.draft?.v || {}))?.id || 'tap'; };
const later = (x, id) => { const l = x.s.ex; return l.slice(l.findIndex(e => e.id === id) + 1).find(e => !ended(e, x.draft?.v || {}))?.id; }; // le prochain qui n'est pas fini
const wrong = (e, kg, reps) => !(reps > 0) ? 'il manque les répétitions' : kg < 0 || kg > 600 || reps > 100 ? `${fr(kg, 2)} kg × ${reps} semble faux` : e.kind !== 'c' && !(kg > 0) ? 'il manque la charge' : '';
const show = sets => sets.map(q => q.kg ? `${fr(q.kg, 2)}×${q.reps}` : q.reps).join(', ');
const walked = r => `${fr(r.min, 0)} min de tapis ${r.inc ? 'incliné' : 'à plat'}`;
const lifted = l => `${plural(l.ex.length, 'exercice')}, ${plural(l.ex.reduce((a, e) => a + e.sets.length, 0), 'série')}${l.run ? ', ' + walked(l.run) : ''}`;

/* ---------- Dessins ---------- */
const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const I = { back: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', gear: 'M4 8h7M17 8h3M4 16h3M13 16h7M14 5.2a2.8 2.8 0 100 5.6 2.8 2.8 0 000-5.6M10 13.2a2.8 2.8 0 100 5.6 2.8 2.8 0 000-5.6', cam: 'M4 8h3.5l1.7-2.5h5.6L16.5 8H20a1.5 1.5 0 011.5 1.5v9A1.5 1.5 0 0120 20H4a1.5 1.5 0 01-1.5-1.5v-9A1.5 1.5 0 014 8zM12 10.1a3.6 3.6 0 100 7.2 3.6 3.6 0 000-7.2', pic: 'M7 2.5h10A1.5 1.5 0 0118.5 4v16a1.5 1.5 0 01-1.5 1.5H7A1.5 1.5 0 015.5 20V4A1.5 1.5 0 017 2.5zM5.5 16l4-4 3 3 2-2 4 4M14.5 7.5h.01', pen: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4', plus: 'M12 5v14M5 12h14', ok: 'M5 12.5l4.5 4.5L19 7' };
const PC = { 25: ['#e8505a', 144], 20: ['#2f6bc4', 144], 15: ['#f3b81f', 124], 10: ['#2f9a5e', 102], 5: ['#f6f1ee', 78], 2.5: ['#2b2325', 62], 1.25: ['#b9b3b2', 48] };
function barbell(kg, name) { // un côté de la barre, avec les disques à y mettre. Sans charge connue : un simple dessin
  const ps = !kg ? [20, 15, 10, 5] : kg > 20 ? C.plates(kg) : [], wide = p => p >= 10 ? 27 : 16, k = Math.min(1, 196 / ps.reduce((s, p) => s + wide(p) + 3, 1)); let x = 212;
  const discs = ps.map(p => { const [c, h] = PC[p], w = wide(p) * k, y = 78 - h / 2, o = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${5 * k}" fill="${c}"/><rect x="${x + w * .66}" y="${y + 4}" width="${w * .34}" height="${h - 8}" rx="2" fill="#000" opacity=".2"/><rect x="${x + 2}" y="${y + 6}" width="${2.5 * k}" height="${h - 12}" rx="1" fill="#fff" opacity=".45"/>`; x += w + 3 * k; return o; }).join('');
  return `<svg class="art" viewBox="0 0 440 156" ${kg ? `role="img" aria-label="Barre chargée à ${fr(kg, 2)} kg"` : 'aria-hidden="true"'}><rect x="-10" y="72" width="212" height="12" fill="#ece7e6"/><rect x="-10" y="79" width="212" height="5" fill="#a59c9b"/><rect x="206" y="67" width="214" height="22" rx="4" fill="#d3cccb"/><rect x="206" y="80" width="214" height="9" rx="3" fill="#958b8a"/><rect x="196" y="56" width="13" height="44" rx="3" fill="#f3eeed"/><rect x="204" y="58" width="5" height="40" rx="2" fill="#a59c9b"/>${discs}${kg ? `<text x="20" y="54" class="kg">${fr(kg, 2)} kg</text>` : ''}${kg && name ? `<text x="20" y="112">${esc(name.replace(/ barre$/, ''))}</text>` : ''}</svg>`;
}
const ring = (k, inner) => `<div class="ring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44"/>${k > 0 ? `<circle class="v" cx="50" cy="50" r="44" pathLength="100" stroke-dasharray="${Math.min(100, k * 100).toFixed(1)} 101" transform="rotate(-90 50 50)"/>` : ''}</svg><div>${inner}</div></div>`;

/* ---------- Morceaux de page ---------- */
const head = (title, to, from) => `<header><a class="back" href="#${to}">${svg(I.back)}${from}</a><h1>${title}</h1></header>`;
const link = (to, label, value = '') => `<a class="line" href="#${to}"><span>${label}</span><small>${value}</small>${svg(I.next)}</a>`;
const macros = (e, t) => `<div class="macros">${[['Protéines', 'p'], ['Glucides', 'c'], ['Lipides', 'f']].map(([n, k]) => `<div class="macro"><span>${n}</span><small>${fr(e[k], 0)} / ${t[k]} g</small><div class="bar"><i style="width:${C.clamp(e[k] / t[k] * 100, 0, 100)}%"></i></div></div>`).join('')}</div>`;
const opt = (o, v) => Object.entries(o).map(([k, n]) => `<option value="${esc(k)}"${k == v ? ' selected' : ''}>${esc(n)}</option>`).join('');
const fold = (id, title, body, value = '') => `<details id="${id}"${opened.has(id) ? ' open' : ''}><summary><span>${title}</span>${value ? `<small>${value}</small>` : ''}</summary><div>${body}</div></details>`;
// hint : la valeur proposée, comptée telle quelle si rien n'est tapé. from : rien à proposer, le premier appui sur + part de là
const stepper = (id, k, f, val, hint, by, unit, name, from = '') => `<div class="step${from ? ' new' : ''}"><button data-by="${-by}" data-for="${id}" aria-label="Moins : ${name}">−</button><label><input id="${id}" data-d="${k}" data-f="${f}" inputmode="${f === 'kg' ? 'decimal' : 'numeric'}" autocomplete="off" aria-label="${name}" placeholder="${hint}" value="${esc(val)}"><span>${unit}</span></label><button data-by="${by}" data-for="${id}" data-from="${from}" aria-label="Plus : ${name}">+</button></div>`;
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
    <button class="go">${p ? 'Enregistrer' : 'Créer mon programme'}</button></form>`;
}
function tips(x) { // h : le titre, seul visible dans « Jour ». t : le conseil. go : où agir
  const o = [], add = (h, t, go) => o.push({ h, t, go }), { st, t, L, T } = x, r = st.rate != null && st.w ? st.rate / st.w * 100 : null, did = n => L.some(l => l.d === C.addDays(T, -n));
  if (st.tired.length) add('Signes de fatigue', `${st.tired.join(' et ').replace(/^./, c => c.toUpperCase())}. ${x.prog.deload ? 'Tu es en semaine de décharge : ta séance est déjà légère.' : x.light ? 'Ta séance est allégée d’une série par exercice ; tu peux l’annuler dans « Séance ».' : 'Tu gardes ta séance complète : baisse les charges si ça ne va pas.'}`);
  else if (st.sleep && st.sleep < 6.5) add('Tu dors peu', `${fr(st.sleep)} h en moyenne. Vise 7 h : le muscle se construit surtout là.`);
  if (st.pulseUp) add('Pouls au repos en hausse', `Il est monté de ${st.pulseUp.by} battements en deux mois environ, à ${st.pulseUp.now}. Dors plus et garde des charges faciles cette semaine. Si ça dure ou si tu te sens mal, vois un médecin.`);
  if (did(1) && did(2) && did(3)) add('Prends un jour de repos', 'Trois jours d’affilée à la salle.');
  if (L[0] && x.prog.away >= 14) add('Le cycle repart au début', `${x.prog.away} jours sans séance : semaine 1, plus léger.`);
  const month = L.filter(l => l.d > C.addDays(T, -28)).length / 4, to = C.clamp(Math.round(month), 3, 5);
  if (L.some(l => l.d <= C.addDays(T, -28)) && month >= 2 && to !== x.p.freq && Math.abs(month - x.p.freq) >= .75) add(`Passe à ${to} séances par semaine`, `Tu en fais ${fr(month)} en ce moment. À ${to}, ${to < x.p.freq ? 'chaque muscle reviendra plus souvent' : 'le travail sera mieux réparti'}.`, ['reglages/profil', 'Changer']);
  if (t && r != null && !t.measured) {
    if (t.goal === 'seche' && r < -1) add('Tu perds trop vite', `${fr(-r)} % de ton poids par semaine : tu risques du muscle. Ajoute 150 à 200 kcal par jour.`);
    if (t.goal === 'seche' && r > -.2 && (x.p.start || '') <= C.addDays(T, -14)) add('Ton poids ne baisse presque pas', 'Note tous tes repas pendant deux semaines : l’app recalculera ta cible sur ta vraie dépense.');
    if (t.goal === 'masse' && r > .5) add('Tu prends trop vite', 'La part de gras augmente. Enlève 150 kcal par jour.');
  }
  if (st.comp && st.comp.lean < -1 && t?.goal === 'seche') add('Attention au muscle', `Masse maigre estimée à ${signed(st.comp.lean)} kg en ${st.comp.days} jours : garde les charges lourdes et les protéines hautes.`);
  if (t?.note) add('Pas de déficit', t.note);
  if (st.wd && C.gap(st.wd, T) > 10) add('Pèse-toi', `Ta dernière pesée date du ${dot(nice(st.wd))} Tes calories en dépendent.`, ['corps/pesee', 'Ajouter une pesée']);
  if (st.steps == null) add('Importe Santé', 'Tes calories tiendront compte de tes pas réels.', ['reglages/import', 'Importer']);
  else if (C.gap(st.sd, T) > 28) add('Réimporte Santé', `Tes derniers pas connus datent du ${dot(nice(st.sd))} Tes calories en dépendent.`, ['reglages/import', 'Importer']);
  return o;
}

/* ---------- Vues : une par onglet, puis ses pages ---------- */
const V = {
  jour(x) {
    const gear = `<a class="ico" href="#reglages" aria-label="Réglages">${svg(I.gear)}</a>`;
    if (!x.p && loading) return `<section class="hero"><h1>Chargement de tes données…</h1>${barbell()}</section>`;
    if (!x.p) return `<section class="hero"><h1>Ton programme part de tes données</h1><p>Importe Santé : tes séances et tes calories se règlent toutes seules.</p>${barbell()}${late ? '' : '<button class="go" data-go="reglages/import">Importer Santé ou Zepp Life</button>'}</section>
      <section>${late ? '<h2>Connexion lente</h2><p>Ton programme va apparaître ici tout seul dès que la connexion revient.</p>' : `<h2>Ou remplis ces cases</h2>${profileForm(null, x.st)}`}</section>`;
    const l = x.s.ex, e = l.find(q => q.kind === 'b'), done = !x.draft && x.L.find(l => l.d === x.T), id = here(x), todo = tips(x), top = done && Math.max(0, ...done.ex.filter(q => C.KIND[q.n] === 'b').flatMap(q => q.sets.map(v => v.kg)));
    return `<section class="hero"><div class="row between"><h1>${done ? `${esc(done.name)} : c’est fait` : esc(x.s.name)}</h1>${gear}</div>
      <p>${done ? `${lifted(done)}.` : !x.draft ? `Environ ${x.s.min} min` : id === 'tap' ? 'Il reste le tapis' : `Exercice ${l.findIndex(q => q.id === id) + 1} sur ${l.length}`}</p>
      ${done ? barbell(top) : barbell(e && plan(x, e).kg, e?.name)}
      ${done ? `<button data-go="seance">Prochaine : ${esc(x.s.name)}</button>` : `<button class="go" data-go="seance/go">${x.draft ? 'Reprendre' : 'Commencer'}</button>`}</section>
      ${x.t ? `<section><a class="food" href="#repas" aria-label="Repas du jour">${left(x.t, x.eaten)}</a>${quick()}<div id="shots">${cards()}</div></section>` : '<section><h2>Il manque ton poids</h2><p>Sans pesée, pas de calcul de calories.</p><button class="go" data-go="corps/pesee">Ajouter une pesée</button></section>'}
      ${todo.length || sample ? `<section><div class="rows">${link('jour/conseils', todo[0]?.h || 'Bilan avec Claude', todo.length > 1 ? `+ ${todo.length - 1}` : '')}</div></section>` : ''}`;
  },
  'jour/conseils'(x) {
    const l = tips(x);
    return `${head('Conseils', 'jour', 'Jour')}<section class="tips">${l.map(q => `<div><h2>${q.h}</h2><p>${esc(q.t)}</p>${q.go ? `<button data-go="${q.go[0]}">${q.go[1]}</button>` : ''}</div>`).join('') || '<p>Rien à signaler.</p>'}
      ${sample ? `<div><h2>Bilan avec Claude</h2><p>Il lit tes mesures, tes repas et tes séances, puis te dit quoi changer.</p><button data-a="coach"${busy ? ' disabled' : ''}>${busy ? 'Claude réfléchit…' : 'Demander un bilan'}</button><p class="pre" id="coach">${esc(coach)}</p></div>` : ''}
      <p class="mute">Ces calculs sont des estimations, pas un avis médical. En cas de maladie, de blessure ou de trouble alimentaire, vois un professionnel avant de suivre le régime.</p></section>`;
  },

  seance(x) { // la liste du jour. La séance elle-même se fait un exercice à la fois, dans #seance/go
    const s = x.s, v = x.draft?.v || {}, kg = e => { const n = plan(x, e); return n.kg ? `${fr(n.kg, 2)} kg` : ''; };
    const row = (id, name, ok, value) => `<button class="line" data-at="${id}"><span>${esc(name)}</span><small>${value}</small>${ok ? `<i class="ok">${svg(I.ok)}</i>` : svg(I.next)}</button>`;
    return `<header><div class="row between"><h1>${esc(s.name)}</h1><label class="pick">Changer<select id="pick" aria-label="Changer de séance">${opt(Object.fromEntries(x.prog.sessions.map((q, i) => [i, q.name])), x.idx)}</select></label></div><p class="mute">${plural(s.ex.length, 'exercice')} et le tapis, environ ${s.min} min</p></header>
      <section>${x.draft && x.sd !== x.T ? `<p>Séance commencée le ${dot(nice(x.sd))}</p><button data-a="now">La passer à aujourd’hui</button>` : ''}
      <button class="go" data-go="seance/go">${x.draft ? 'Reprendre' : 'Commencer'}</button>
      <div class="rows">${s.ex.map(e => { const l = setsOf(e, v), n = l.filter(q => q.ok).length; return row(e.id, e.name, n === e.sets, n && n < e.sets ? `${n} sur ${e.sets}` : n ? '' : kg(e)); }).join('')}${row('tap', 'Tapis', v.tap?.ok, v.tap?.ok ? '' : C.tread(s).min + ' min')}</div>
      ${x.draft ? '<button data-a="savelift">Terminer la séance</button><button class="txt" data-a="clear">Effacer la saisie</button>' : ''}
      <div class="rows"><label class="line"><span>Petite forme<small>Une série de moins, pas de hausse</small></span><input type="checkbox" id="low"${x.light ? ' checked' : ''}></label>${link('seance/programme', 'Programme')}${link('seance/historique', 'Séances passées')}</div></section>${rest()}`;
  },
  'seance/go'(x) {
    const s = x.s, v = x.draft?.v || {}, l = s.ex, id = here(x), i = l.findIndex(e => e.id === id), e = l[i];
    const top = `<header><div class="row between"><a class="back" href="#seance">${svg(I.back)}${esc(s.name)}</a><small>${e ? `${i + 1} sur ${l.length}` : 'Fin'}</small></div><div class="steps" aria-hidden="true">${[...l.map(e => [e.id, ended(e, v)]), ['tap', v.tap?.ok]].map(([k, ok]) => `<i class="${k === id ? 'on' : ok ? 'ok' : ''}"></i>`).join('')}</div>`;
    if (!e) { // la fin : un toucher pour le tapis, un autre pour enregistrer
      const q = v.tap || {}, r = C.tread(s, { deload: x.prog.deload, light: x.light, pulse: x.st.pulseUp }), todo = l.filter(e => !ended(e, v));
      return `${top}<h1>Tapis</h1><p>${r.why}.</p></header><section id="ex-tap">
        <div class="act">${stepper('reps-tap', 'tap', 'reps', q.reps, r.min, 5, 'minutes', 'Minutes de tapis')}<div class="two">${['À plat', 'Incliné'].map((n, i) => `<button${q.ok ? '' : ' class="go"'} data-run="${i}" aria-pressed="${!!q.ok && q.inc === i}">${n}</button>`).join('')}</div></div>
        <button${q.ok ? ' class="go"' : ''} data-a="savelift">${q.ok ? 'Terminer la séance' : 'Terminer sans le tapis'}</button>${todo.length ? `<div class="rows"><button class="line" data-a="back"><span>${todo.length > 1 ? `${todo.length} exercices pas finis` : `Pas fini : ${esc(todo[0].name)}`}</span>${svg(I.next)}</button></div>` : ''}
        <label class="pick">Séance du ${nice(x.sd)}<input type="date" id="sdate" aria-label="Date de la séance" value="${esc(x.sd)}" max="${x.T}"></label></section>${rest()}`;
    }
    const n = plan(x, e), q = setsOf(e, v), j = fix?.startsWith(e.id + '-') ? +fix.split('-')[1] : q.findIndex(q => !q.ok), k = `${e.id}-${j}`, fixing = j >= 0 && q[j]?.ok, kg = usual(v, e, n.kg, j), body = e.kind === 'c', any = q.some(q => q.ok);
    const up = i < 2 && !x.prog.deload && !any ? C.warmup(e, n.kg) : [], old = histOf(x.L, e.name)[0], hint = /réserve|échec|Décharge/.test(n.why) ? '' : ` Garde ${plural(e.rir, 'répétition')} en réserve.`;
    return `${top}<h1>${esc(e.name)}</h1><p>${esc(n.why)}.${hint}</p></header><section id="ex-${e.id}">
      ${j < 0 ? '<button class="go" data-a="next">Exercice suivant</button>' : `<div class="act"><h2>${fixing ? `Corriger la série ${j + 1}` : `Série ${j + 1} sur ${e.sets}`}</h2>
      ${stepper('kg-' + k, k, 'kg', q[j]?.kg, fr(kg || 0, 2), 1, body ? 'kg de lest' : 'kg', `${body ? 'Lest en kilos' : 'Kilos'}, série ${j + 1}`, kg || body ? '' : e.kind === 'b' ? 20 : C.step(e, 0, []))}${stepper('reps-' + k, k, 'reps', q[j]?.reps, n.reps, 1, 'répétitions', `Répétitions, série ${j + 1}`)}
      ${fixing ? `<button class="go" data-a="fixed">C’est bon</button><button class="txt" data-undone="${k}">Enlever cette série</button>` : `<button class="go" id="ok-${k}" data-done="${k}" data-kg="${kg ?? ''}" data-reps="${n.reps}" data-rest="${e.rest}">Série faite</button>`}</div>`}
      ${any ? `<div class="rows">${q.map((w, m) => w.ok && !(fixing && m === j) ? `<button class="line" data-fix="${e.id}-${m}" aria-label="Corriger la série ${m + 1}"><small>${m + 1}</small><span>${C.num(w.kg) ? `${fr(C.num(w.kg), 2)} kg × ` : ''}${fr(C.num(w.reps), 0)}${C.num(w.kg) ? '' : ' rép.'}</span><i class="ok">${svg(I.ok)}</i></button>` : '').join('')}</div>` : ''}
      ${up.length ? `<p class="mute">Échauffement : ${show(up)}</p>` : ''}${old ? `<p class="mute">Dernière fois : ${show(old.sets)}</p>` : ''}
      ${j < 0 || fixing ? '' : `<div class="row between">${!any && e.alts.length > 1 ? `<label class="pick">Remplacer<select id="alt-${e.id}" data-alt="${e.id}" aria-label="Remplacer cet exercice">${opt(Object.fromEntries(e.alts.map(a => [a, a])), e.name)}</select></label>` : ''}<button class="txt" data-a="next">${any ? 'Passer à la suite' : 'Plus tard'}</button></div>`}</section>${rest()}`;
  },
  'seance/programme'(x) {
    const P = x.prog, most = Math.max(...P.weeks.map(w => w.sets));
    return `${head('Programme', 'seance', 'Séance')}<section><div class="weeks" aria-hidden="true">${P.weeks.map((w, i) => { const h = Math.round(w.sets / most * 90); return `<div${i === P.week ? ' class="on"' : ''}><i style="height:${h}px;margin-top:${90 - h}px"></i>${i + 1}</div>`; }).join('')}</div>
      <p><b>Semaine ${P.week + 1} sur 5, ${P.phase.toLowerCase()}.</b> ${P.deload ? 'Moins de séries et des charges allégées : ton corps récupère.' : `Garde ${P.reserve} répétition${P.reserve > 1 ? 's' : ''} en réserve : pose la barre quand tu pourrais encore en faire ${P.reserve}.`}</p>
      <div class="rows">${P.sessions.map((q, i) => fold('prog-' + i, q.name, `<ul class="list">${q.ex.map(e => `<li><span>${esc(e.name)}</span><small>${e.sets} × ${e.lo} à ${e.hi}</small></li>`).join('')}<li><span>Tapis</span><small>${C.tread(q).min} min</small></li></ul>`, q.min + ' min')).join('')}
      ${fold('volume', 'Séries par muscle', `<div class="macros">${Object.entries(P.volume).sort((a, b) => b[1] - a[1]).map(([g, n]) => `<div class="macro"><span>${g}</span><small>${fr(n)}</small><div class="bar"><i style="width:${C.clamp(n / 20 * 100, 0, 100)}%"></i></div></div>`).join('')}</div><p class="mute">Par semaine. Un développé compte aussi pour moitié pour les triceps, un tirage pour les biceps.</p>`)}</div>
      </section>`;
  },
  'seance/historique': x => `${head('Séances passées', 'seance', 'Séance')}<section>${x.L.length ? `<div class="rows">${x.L.slice(0, 30).map(l => fold('l-' + esc(l.id), nice(l.d), `<ul class="list">${l.ex.map(e => `<li><span>${esc(e.n)}</span><small>${show(e.sets)}</small></li>`).join('')}${l.run ? `<li><span>Tapis</span><small>${fr(l.run.min, 0)} min ${l.run.inc ? 'incliné' : 'à plat'}</small></li>` : ''}</ul><button class="txt" data-dell="${esc(l.id)}">Supprimer cette séance</button>`, esc(l.name))).join('')}</div>` : '<p>Ta première séance terminée apparaîtra ici.</p>'}</section>`,

  repas(x) {
    if (!x.t) return V.jour(x);
    const d = foodDay || x.T, now = d === x.T, list = mealsOf(d), e = C.total(list), more = x.t.kcal - e.kcal, slots = MEAL.map((_, i) => list.filter(q => slotOf(q) === i)), before = mealsOf(C.addDays(d, -1)), idea = now ? ideas(x) : [];
    return `<header><div class="row between"><h1>${now ? 'Aujourd’hui' : nice(d)}</h1><label class="pick">Autre jour<input type="date" id="fday" aria-label="Jour affiché" value="${d}" max="${x.T}"></label></div></header>
      <section><div class="food">${ring(e.kcal / x.t.kcal, `<b class="num" id="kcal">${fr(now ? Math.abs(more) : e.kcal, 0)}</b><small>${!now ? 'kcal' : more < 0 ? 'kcal en trop' : 'kcal restantes'}</small>`)}${macros(e, x.t)}</div>
      ${quick()}<div id="shots">${cards()}</div>
      <div class="rows">${MEAL.map((name, i) => { const l = slots[i], q = idea.find(q => q.i === i), y = !l.length && before.some(q => slotOf(q) === i); return fold('m-' + i, name, (l.length ? `<ul class="list">${l.map(q => foodLine(q)).join('')}</ul>` : q ? dish(q, true) : '<p class="mute">Rien de noté.</p>') + (y ? `<button class="txt" data-copy="${i}">Comme la veille</button>` : ''), l.length ? `${fr(C.total(l).kcal, 0)} kcal` : q ? 'une idée' : '–'); }).join('')}</div>
      <div class="rows">${link('repas/menu', 'Menu de demain et courses')}${link('repas/cible', 'Ma cible', GOAL[x.t.goal])}</div></section>`;
  },
  'repas/noter'(x) {
    if (!x.t) return V.jour(x);
    const recent = latest().filter(q => q.kcal >= 80).slice(0, 5);
    if (food) return `<header><button class="back" data-a="nofood">${svg(I.back)}Chercher</button><h1>${esc(food.n)}</h1></header><section>${foodForm()}</section>`;
    return `${head(`Qu’as-tu mangé${foodDay ? ' ' + nice(foodDay) : ''} ?`, 'repas', 'Repas')}<section>${sample !== null ? '<form id="fai"><textarea id="ai-t" rows="3" aria-label="Ce que tu as mangé" placeholder="À midi, un couscous au poulet et un yaourt"></textarea><button class="go">Noter</button></form><h2>Ou cherche un aliment</h2>' : ''}
      <form id="ffind"><input id="f-n" aria-label="Aliment" autocomplete="off" autocapitalize="none" enterkeyhint="search" placeholder="riz, œufs, skyr"></form><div class="rows" id="sug"></div>
      ${recent.length ? `<h2>Comme d’habitude</h2><div class="rows">${recent.map(q => `<button class="line" data-again="${esc(q.n)}"><span>${esc(q.n)}</span><small>${q.g ? C.units(q.n, q.g) || q.g + ' g' : ''}</small>${svg(I.plus)}</button>`).join('')}</div>` : ''}</section>`;
  },
  'repas/menu'(x) {
    if (!x.t) return V.jour(x);
    return `${head('Menu de demain', 'repas', 'Repas')}<section><div class="rows">${C.menu(x.t, likes(x.p), C.dayNum(x.T) + 1, turns()).map(q => fold('n-' + q.i, `${q.name}<small>${esc(q.items.map(f => f.n.replace(/ cuit(e?s?)( |$)/, '$2').trim()).join(', '))}</small>`, dish(q), `${fr(q.total.kcal, 0)} kcal`)).join('')}</div>
      <div class="rows">${fold('shop', 'Courses pour 7 jours', shopHtml(x))}</div>
      ${x.p.no?.length ? `<h2>Retirés de tes menus</h2><div class="rows">${x.p.no.map(n => `<button class="line" data-back="${esc(n)}"><span>${esc(n)}</span><small>Remettre</small></button>`).join('')}</div>` : ''}</section>`;
  },
  'repas/cible'(x) {
    const t = x.t; if (!t) return V.jour(x);
    return `${head('Ma cible', 'repas', 'Repas')}<section><p class="big">${fr(t.kcal, 0)}<small> kcal par jour</small></p><p>${GOAL[t.goal]}${t.until ? ` jusqu’à ${t.until} % de masse grasse` : ''}.</p>
      <ul class="list"><li><span>Protéines</span><b>${t.p} g</b></li><li><span>Glucides</span><b>${t.c} g</b></li><li><span>Lipides</span><b>${t.f} g</b></li><li><span>Ta dépense, ${t.measured ? 'mesurée' : 'estimée'}</span><b>${fr(t.tdee, 0)} kcal</b></li></ul>
      <p class="mute">${t.measured ? 'Mesurée d’après tes repas et ton poids.' : `L’app mesurera ta vraie dépense avec 12 jours de repas notés en entier (${t.full} pour l’instant) et 6 pesées sur deux semaines.`}</p></section>`;
  },

  corps(x) {
    const [v, how] = level(x, metric), side = Object.keys(UNIT).slice(3), other = side.includes(metric);
    return `<header><div class="seg">${['w', 'bf', 'mm'].map(k => `<button data-metric="${k}" aria-pressed="${metric === k}">${UNIT[k][0]}</button>`).join('')}<label class="pick${other ? ' on' : ''}">${other ? UNIT[metric][0] : 'Autre'}<select id="metric" aria-label="Autre mesure">${other ? '' : '<option value="" disabled selected>Choisir</option>'}${opt(Object.fromEntries(side.map(k => [k, UNIT[k][0]])), metric)}</select></label></div>
      <h1 class="big">${v}</h1><p class="mute">${how}</p></header>
      <section><svg class="chart" id="chart" role="img" aria-label="${UNIT[metric][0]}, 90 derniers jours"></svg><button data-go="corps/pesee">Ajouter une pesée</button><div class="rows">${link('corps/force', 'Ma force')}</div></section>`;
  },
  'corps/pesee'(x) {
    const weigh = Object.keys(x.dd).filter(d => x.dd[d].w || x.dd[d].bf || x.dd[d].mm).sort().reverse().slice(0, 12), out = C.odd(x.dd, C.addDays(x.T, -100), x.T);
    return `${head('Ajouter une pesée', 'corps', 'Corps')}<section><form id="fbody"><div class="fields"><label>Poids (kg)<input id="b-w" inputmode="decimal" autocomplete="off"></label><label>Masse grasse (%)<input id="b-bf" inputmode="decimal" autocomplete="off"></label><label>Muscle (kg)<input id="b-mm" inputmode="decimal" autocomplete="off"></label><label>Date<input type="date" id="b-d" max="${x.T}" value="${x.T}"></label></div><button class="go">Enregistrer</button></form>
      <p class="mute">Le matin à jeun, c’est plus régulier : la balance varie avec l’eau du corps.</p>
      ${weigh.length ? `<div class="rows">${fold('weigh', 'Dernières pesées', `<ul class="list">${weigh.map(d => { const q = x.dd[d]; return `<li><span>${nice(d)}<small>${[q.w && fr(q.w) + ' kg', q.bf && fr(q.bf) + ' %', q.mm && fr(q.mm) + ' kg de muscle', out.has(d) && 'ignorée : trop loin des autres'].filter(Boolean).join(', ')}</small></span><button class="x" data-delw="${esc(d)}" aria-label="Supprimer la pesée du ${nice(d)}">×</button></li>`; }).join('')}</ul>`)}</div>` : ''}</section>`;
  },
  'corps/force'(x) {
    const best = {}; x.L.slice().reverse().forEach(l => l.ex.forEach(e => { const q = C.KIND[e.n] === 'c' ? 0 : Math.max(0, ...e.sets.filter(s => s.reps <= 12).map(C.e1rm)); if (q > 0 && !l.deload) (best[e.n] ??= []).push(q); }));
    return `${head('Ma force', 'corps', 'Corps')}<section>${Object.keys(best).length ? `<p class="mute">Le maximum que tu pourrais soulever une fois, d’après tes séries, et ce que tu as gagné.</p><ul class="list">${Object.entries(best).map(([n, a]) => `<li><span>${esc(n)}</span><b>${fr(a[a.length - 1], 0)} kg</b><small>${a.length > 1 ? signed(Math.round(a[a.length - 1] - a[0])) : ''}</small></li>`).join('')}</ul>` : '<p>Se remplit avec tes séries de 12 répétitions ou moins.</p>'}</section>`;
  },

  reglages(x) {
    const ds = measured(x);
    return `${head('Réglages', 'jour', 'Jour')}<section><div class="rows">${link('reglages/import', 'Importer Santé ou Zepp Life')}${x.p ? link('reglages/profil', 'Mon programme', `${x.p.freq} séances`) : ''}${link('reglages/copie', 'Sauvegarder ou effacer')}</div>
      <p class="mute">${ds.length ? `Dernière mesure : ${dot(nice(ds[ds.length - 1]))}` : 'Aucune mesure importée.'} <span id="status">${esc(status)}</span>.</p></section>`;
  },
  'reglages/import'(x) {
    const first = measured(x).length < 3, steps = (id, title, body) => first ? `<div class="how"><h2>${title}</h2>${body}</div>` : fold(id, title, body); // en clair tant que rien n'est importé
    return `${head('Importer', 'reglages', 'Réglages')}<section><label class="btn go">Choisir un fichier<input type="file" id="file" aria-label="Export Santé, ou archive reçue de Zepp Life" accept=".zip,.xml,.csv,application/zip,text/xml,text/csv"></label>
      <p id="prog" class="mute" role="status">${esc(note || 'Export Santé ou archive Zepp Life. Tout est lu dans ton téléphone, et réimporter ne crée pas de doublons.')}</p>
      ${pending?.groups ? pending.groups.map((g, i) => `<button data-who="${i}">Environ ${fr(g.w)} kg, ${plural(g.n, 'pesée')}</button>`).join('') : ''}
      ${pending?.file ? '<form id="fpass"><label>Mot de passe reçu dans l’e-mail Zepp Life<input id="zip-pw" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" required></label><button class="go">Ouvrir l’archive</button></form>' : ''}
      <div class="${first ? '' : 'rows'}">${steps('how-1', 'Exporter depuis Santé', '<ol><li>Dans l’app Santé, touche ta photo ou tes initiales, en haut à droite.</li><li>Tout en bas, touche « Exporter toutes les données Santé ». La préparation peut prendre quelques minutes.</li><li>Choisis « Enregistrer dans Fichiers ».</li><li>Reviens ici et choisis le .zip tel quel, sans l’ouvrir.</li></ol>')}
      ${steps('how-2', 'Exporter depuis Zepp Life', '<ol><li>Ouvre la <a href="https://user.huami.com/privacy2/index.html#/">page d’export de Zepp</a>, choisis « Export data » et connecte-toi comme dans Zepp Life.</li><li>Coche les données du corps (« Body ») et prends la période la plus longue.</li><li>Zepp t’envoie un e-mail avec l’archive et son mot de passe.</li><li>Enregistre l’archive dans Fichiers, puis choisis-la ici sans l’ouvrir : l’app te demandera le mot de passe.</li></ol><p class="mute">Pour que ton poids arrive tout seul dans Santé : app Santé, ta photo, Apps, Zepp Life, active tout. Des utilisateurs signalent que la masse grasse et le muscle n’y passent pas.</p>')}
      ${fold('how-3', 'Sans fichier, avec un raccourci', `<ol><li>« Rechercher des échantillons de Santé » : Poids, trié par date de début, le plus récent d’abord, limité à 1. Ajoute la même action pour la masse grasse et les pas si tu veux.</li><li>« Texte » : écris « poids » suivi du résultat, une ligne par mesure.</li><li>« Copier dans le presse-papiers ».</li></ol>${paste('Colle le résultat ici', 'poids 81,2&#10;masse grasse 18,4&#10;pas 9000&#10;sommeil 7,2', 'Importer')}`)}</div></section>`;
  },
  'reglages/profil': x => !x.p ? V.jour(x) : `${head('Mon programme', 'reglages', 'Réglages')}<section>${profileForm(x.p, x.st)}<button data-a="cycle">Recommencer le cycle de 5 semaines</button></section>`,
  'reglages/copie': x => `${head('Sauvegarde', 'reglages', 'Réglages')}<section><button class="go" data-a="backup">Copier une sauvegarde</button><p class="mute">Colle-la dans Notes. Pour la remettre, recolle-la ici.</p>${paste('Sauvegarde à remettre', '{"coach":1…', 'Remettre')}<button class="txt" data-a="wipe">${wiping ? 'Confirmer : tout effacer' : 'Tout effacer'}</button></section>`
};
const paste = (label, hint, go) => `<form id="fquick"><label>${label}<textarea id="q-t" rows="4" placeholder="${esc(hint).replace(/&#38;/g, '&')}"></textarea></label><button>${go}</button></form>`;
const measured = x => Object.keys(x.dd).filter(d => Object.keys(x.dd[d]).some(k => k !== 't' && k !== 'x')).sort();
const rest = () => restT ? '<div id="rest"><span id="restv" role="timer"></span><button data-a="more">+30 s</button><button data-a="norest">Passer</button></div>' : '';
const left = (t, e) => { const k = Math.round(t.kcal - e.kcal), p = Math.round(t.p - e.p); return `${ring(e.kcal / t.kcal, svg(TABS[2][2]))}<div><h2 class="num" id="kcal">${fr(Math.abs(k), 0)}<small> kcal</small></h2><p>${k < 0 ? 'au-dessus de ta cible' : p > 0 ? `et ${p} g de protéines à manger` : 'à manger encore'}</p></div>`; };
const quick = () => `<div class="quick">${sample !== null && canImg ? `<button class="go" data-a="cam" aria-label="Photo de mon assiette">${svg(I.cam)}Photo</button><button data-a="pics" aria-label="Capture d’une commande, ou photo déjà prise">${svg(I.pic)}Capture</button>` : ''}<button data-go="repas/noter" aria-label="Écrire ou chercher ce que j’ai mangé">${svg(I.pen)}Écrire</button></div>`;
// Corps : nom, unité, précision de chaque mesure. Les trois premières ont leur bouton
const UNIT = { w: ['Poids', ' kg', 'en moyenne sur 7 jours'], bf: ['Gras', ' %', 'en moyenne sur 14 jours'], mm: ['Muscle', ' kg', 'dernière mesure'], steps: ['Pas', '', 'par jour'], sleep: ['Sommeil', ' h', 'par nuit'], rhr: ['Pouls', '', 'battements par minute, au repos'], lift: ['Muscu', ' min', 'par séance, les 7 dernières'], cardio: ['Cardio', ' min', 'par jour de cardio, les 7 derniers'] };
function level(x, k) { // le chiffre du moment, et ce qu'il fait
  const { st } = x, c = st.comp, mean = C.mean(C.series(x.dd, k, '0000', x.T).slice(-7).map(p => p.v)), v = ['lift', 'cardio'].includes(k) ? mean : st[k] ?? mean;
  const how = v == null ? 'Pas encore de mesure' : k === 'w' && st.rate != null ? `${signed(C.r1(st.rate))} kg par semaine` : k === 'bf' && c ? `${signed(c.fat)} kg de gras en ${c.days} jours` : k === 'mm' && c ? `${signed(c.lean)} kg de masse maigre en ${c.days} jours` : UNIT[k][2];
  return [v == null ? '–' : fr(v, ['w', 'bf', 'mm', 'sleep'].includes(k) ? 1 : 0) + `<small>${UNIT[k][1]}</small>`, how];
}

/* ---------- Repas : recherche, quantité, menus ---------- */
const own = () => once('own', () => latest().filter(q => q.g > 0 && !C.known(q.n)).map(q => { const k = 100 / q.g; return { n: q.n, kcal: Math.round(q.kcal * k), p: C.r1(q.p * k), c: C.r1(q.c * k), f: C.r1(q.f * k) }; }));
function suggest() {
  const q = $('f-n').value.trim(); found = C.search(q, own());
  $('sug').innerHTML = found.map((f, i) => `<button class="line" data-food="${i}"><span>${esc(f.n)}</span>${svg(I.next)}</button>`).join('') + (q.length > 1 ? `<button class="line" data-new="1"><span>Créer « ${esc(q)} »<small>avec son étiquette</small></span>${svg(I.next)}</button>` : '');
}
function foodForm() {
  const f = food, last = f.fresh ? null : latest().find(q => q.n === f.n && q.g > 0), u = f.u, grams = last?.g || (u ? u.g : 100), byUnit = u && Math.abs(grams / u.g - Math.round(grams / u.g)) < .02;
  return `<form id="ffood">
    ${f.fresh ? `<p class="mute">Recopie l’étiquette, valeurs pour 100 g.</p><div class="fields">${[['kcal', 'Calories (kcal)'], ['p', 'Protéines (g)'], ['c', 'Glucides (g)'], ['f', 'Lipides (g)']].map(([k, n]) => `<label>${n}<input id="f-${k}" inputmode="decimal"${k === 'kcal' ? ' required' : ''}></label>`).join('')}</div>` : ''}
    <div class="fields"><label>Quantité<input id="f-g" inputmode="decimal" autocomplete="off" required value="${fr(byUnit ? grams / u.g : grams)}"></label><label>Unité<select id="f-u">${opt({ 1: 'grammes', ...(u ? { [u.g + ' ']: `${u.one} (${u.g} g)` } : {}) }, byUnit ? u.g + ' ' : 1)}</select></label><label>Repas<select id="f-m">${opt(Object.fromEntries(MEAL.map((m, i) => [i, m])), nowSlot())}</select></label></div>
    <p id="f-sum" class="mute">${f.fresh ? '' : '&nbsp;'}</p><button class="go">Ajouter</button></form>`;
}
const fresh = n => ({ n: cap(n.trim().slice(0, 60)), fresh: true }); // aliment à créer d'après son étiquette
function readFood() { // l'aliment et les grammes tels que saisis
  if (!$('ffood')) return null; const n = id => C.num($(id)?.value), g = n('f-g') * parseFloat($('f-u').value);
  const f = food.fresh ? { n: food.n, kcal: n('f-kcal'), p: n('f-p') || 0, c: n('f-c') || 0, f: n('f-f') || 0 } : food;
  return g > 0 && g < 5000 && f.kcal >= 0 && f.kcal <= 950 ? C.portion(f, g) : null;
}
const sumFood = () => { const e = $('f-sum'), q = readFood(); if (e) e.textContent = q ? `${fr(q.kcal, 0)} kcal, ${fr(q.p, 0)} g de protéines` : ''; };
function addFood(items, d, m) { const ids = items.map(q => { const id = uid(); put(mk('food-', d), id, { n: q.n, g: q.g || 0, kcal: q.kcal, p: q.p, c: q.c, f: q.f, d, m, at: Date.now() }); return id; }); toast(items.length > 1 ? `${items.length} aliments ajoutés` : `${items[0].n} ajouté`, () => ids.forEach(id => put(mk('food-', d), id, { del: 1 }))); }
const fday = () => foodDay || today(), relog = ({ id, ...q }) => put(mk('food-', q.d), id, q);
function unlog(id) { const q = meals()[id]; if (q) put(mk('food-', q.d), id, { del: 1 }); return { id, ...q }; }
const foodLine = (q, pre = '') => `<li><span>${esc(q.n)}<small>${fr(q.kcal, 0)} kcal</small></span>${q.g ? `<input id="${pre}g-${esc(q.id)}" data-fg="${esc(q.id)}" inputmode="numeric" aria-label="Grammes, ${esc(q.n)}" value="${esc(q.g)}"><small>g</small>` : ''}<button class="x" data-delf="${esc(q.id)}" aria-label="Supprimer : ${esc(q.n)}">×</button></li>`;
const scaled = (q, g) => { const k = g / q.g; return { ...q, g: Math.round(g), kcal: Math.round(q.kcal * k), p: C.r1(q.p * k), c: C.r1(q.c * k), f: C.r1(q.f * k) }; };
const turns = () => ui('shift')?.a || [], likes = p => ({ no: p.no, whey: latest().some(q => /whey|poudre/i.test(q.n)) });
function ideas(x) { // une idée par repas qui reste à prendre aujourd'hui. Rien de noté : la journée entière
  const list = mealsOf(x.T), last = Math.max(-1, ...list.map(slotOf)), open = [0, 1, 2, 3].filter(i => i > last), n = C.dayNum(x.T);
  return !list.length ? C.menu(x.t, likes(x.p), n, turns()) : open.length && x.t.kcal - x.eaten.kcal > 150 ? C.menu(x.t, likes(x.p), n, turns(), x.eaten, open) : [];
}
const dish = (q, now) => `<ul class="list">${q.items.map(f => { const u = C.units(f.n, f.g); return `<li><span>${esc(f.n)}</span><small>${u ? u + ', ' : ''}${f.g} g</small><button class="x" data-never="${esc(f.n)}" aria-label="Ne plus proposer : ${esc(f.n)}">×</button></li>`; }).join('')}</ul><div class="row">${now ? `<button class="go" data-ate="${q.i}">J’ai mangé ça</button>` : ''}<button data-shift="${q.i}">Autre idée</button></div>`;
const shopList = x => C.shopping(Array.from({ length: 7 }, (_, i) => C.menu(x.t, likes(x.p), C.dayNum(x.T) + i, turns())));
const weight = g => g >= 1000 ? fr(g / 1000, 2) + ' kg' : g + ' g';
const shopHtml = x => `<ul class="list">${shopList(x).map(q => `<li><span>${esc(q.n)}</span><small>${q.u}</small><b>${weight(q.g)}</b></li>`).join('')}</ul><button data-a="shop">Copier la liste</button>`; // poids crus

/* ---------- Photo de l'assiette ou capture d'une commande : Claude reconnaît, l'app note tout de suite, tu corriges au besoin ---------- */
// Une carte par envoi : { id, t : envoyée le, d et m : jour et repas, src : photo réduite, desc : repas écrit, photo : envoi d'une image, fix : correction, ids : aliments notés, same : ce repas était déjà noté, note, err, done, busy }
// Gardées dans ce navigateur le temps de servir : une photo prise ici n'est pas dans la pellicule, et l'iPhone peut recharger la page entre-temps
const AT = ['au petit-déjeuner', 'au déjeuner', 'à la collation', 'au dîner'], asks = new Map(), line = new Map(); // asks : appels en cours, pour pouvoir les arrêter. line : fin du dernier appel de chaque repas
let shots = (ls.json('shots') || []).map(s => s.busy ? { ...s, busy: false, err: 'Analyse interrompue.' } : s);
const alive = s => s.busy || Date.now() - (s.done || s.t) < (s.ids ? 18e5 : 864e5); // une demi-heure une fois notée, un jour si elle attend encore
const shotOf = id => shots.find(s => s.id === id), still = ids => (ids || []).filter(id => meals()[id]).map(id => ({ id, ...meals()[id] })), kept = s => still(s.ids); // still : ceux qui n'ont pas été effacés depuis
const keepShots = () => { try { if (shots.length) localStorage.setItem(LS + 'shots', JSON.stringify(shots)); else ls.del('shots'); } catch {} };
if (!shots.every(alive)) { shots = shots.filter(alive); keepShots(); } // les images périmées sont effacées à l'ouverture
function card(s) {
  const l = kept(s), t = C.total(l), when = MEAL[s.m] + (s.d === today() ? '' : ', ' + nice(s.d)), said = s.src || !s.desc ? '' : `<p class="mute">« ${esc(s.desc)} »</p>`;
  const box = body => `<div class="shot" id="shot-${s.id}">${body}</div>`, top = (h, body) => `<div class="top">${s.src ? `<img src="${esc(s.src)}" alt="Ton image">` : ''}<div><h3>${h}</h3>${body}</div></div>`;
  const say = (label, hint, go) => `<form data-shot="${s.id}"><label>${label}<input id="say-${s.id}" autocomplete="off" enterkeyhint="send" placeholder="${hint}" value="${esc(s.fix)}"></label><button${s.ids ? '' : ' class="go"'}>${go}</button>${s.ids ? '' : `<button type="button" class="txt" data-shut="${s.id}">Retirer</button>`}</form>`;
  if (s.busy) return box(`${top(s.photo ? 'Claude regarde ton image…' : 'Claude calcule…', said + '<p class="mute">Ça se note tout seul, tu peux continuer.</p>')}<button class="txt" data-stop="${s.id}">Arrêter</button>`);
  if (!s.ids) return box(`${top('Rien de noté', `${said}<p>${esc(s.err)}</p>`)}${say('Aide-le avec des mots', 'tajine de poulet, j’en ai mangé un tiers', 'Réessayer')}`);
  return box(`${top(l.length ? `${when} : ${fr(t.kcal, 0)} kcal` : 'Rien de gardé', l.length ? `<p>${esc(l.map((q, i) => `${i ? q.n[0].toLowerCase() + q.n.slice(1) : q.n} ${q.g} g`).join(', '))}.</p>` : '')}
    ${s.err ? `<p><b>${esc(s.err)}</b></p>` : ''}${l.length && (s.same || s.note) ? `<p class="mute">${s.same ? 'Ce repas était déjà noté : il est mis à jour, pas compté deux fois. ' : ''}${s.note ? esc(dot(s.note)) : ''}</p>` : ''}
    <button class="go" data-shut="${s.id}">C’est bon</button>
    ${fold('fix-' + s.id, 'Corriger', `${say('Dis ce qui change', 'c’était du bœuf, j’ai laissé la moitié du riz', 'Recalculer')}${l.length ? `<ul class="list">${l.map(q => foodLine(q, 'c')).join('')}</ul>` : ''}<div class="fields"><label>Repas<select id="shm-${s.id}" data-shm="${s.id}">${opt(Object.fromEntries(MEAL.map((m, i) => [i, m])), s.m)}</select></label><label>Jour<input type="date" id="shd-${s.id}" data-shd="${s.id}" value="${s.d}" max="${today()}"></label></div>${l.length ? `<button class="txt" data-none="${s.id}">Tout retirer</button>` : ''}${s.photo ? '<p class="mute">Portions plus justes avec une photo de dessus, assiette entière.</p>' : ''}`)}`);
}
const cards = () => shots.filter(alive).map(card).join('');
function paint(s, show) { // la carte d'un envoi change : la page suit, sans couper une saisie en cours
  const a = document.activeElement, e = $('shot-' + s.id);
  if (!a?.matches?.(FIELD)) render();
  else { if (!e) $('shots')?.insertAdjacentHTML('afterbegin', card(s)); else if (!e.contains(a)) e.outerHTML = card(s); soft(); }
  if (show) $('shots')?.scrollIntoView({ block: 'nearest' });
}
function addShot(o) { const s = { id: uid(), t: Date.now(), busy: true, fix: '', ...o }; shots = [s, ...shots.filter(q => q.busy || alive(q) && (!q.ids || $('say-' + q.id)?.value))]; keepShots(); paint(s, true); return s; }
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
  if (old.length || !$('shots')) toast(`${same ? 'Repas déjà noté, mis à jour' : `Noté ${AT[s.m]}${s.d === today() ? '' : ', ' + nice(s.d)}`} : ${fr(C.total(r.items).kcal, 0)} kcal`, () => { ids.forEach(unlog); old.forEach(relog); if (own.length) Object.assign(s, { ids: own.map(q => q.id), note }); else shots = shots.filter(q => q !== s); keepShots(); });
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
  const x = X = ctx(), [t, p] = route(), y = scrollY, a = document.activeElement?.id, kept = top ? {} : typed('form input,form textarea,form select'), on = t === 'reglages' ? 'jour' : t; if (shown !== x.T) foodDay = null; shown = x.T; // un jour passé choisi hier ne sert plus le lendemain
  $('nav').innerHTML = TABS.map(([id, n, d]) => `<a href="#${id === 'seance' && x.draft && t !== id ? 'seance/go' : id}" data-t="${id}"${id === on ? ` aria-current="${p || t !== on ? 'true' : 'page'}"` : ''}>${svg(d)}${n}</a>`).join(''); // séance commencée : l'onglet y ramène tout droit
  main.innerHTML = V[!x.p && !['corps', 'reglages'].includes(t) ? 'jour' : p ? t + '/' + p : t](x); refill(kept); draw(); tick(); sumFood();
  scrollTo(0, top ? 0 : y); if (!top && a) $(a)?.focus({ preventScroll: true });
}
// Une mise à jour venue d'ailleurs attend la fin de la saisie
const FIELD = '#main input:not([type=checkbox]),#main textarea,#main select', typing = () => document.activeElement?.matches?.(FIELD) || [...main.querySelectorAll('form input,form textarea,form select')].some(changed);
let waiting = false; const soft = () => { if (typing()) waiting = true; else { waiting = false; render(); } };
setInterval(() => (waiting || shown !== today()) && soft(), 3000); // aussi au changement de jour
function draw() {
  const el = $('chart'); if (!el) return;
  const W = el.clientWidth, H = 230, T = today(), out = ['w', 'bf', 'mm'].includes(metric) ? C.odd(days(), C.addDays(T, -100), T) : new Set(), a = C.series(days(), metric, C.addDays(T, -90), T).filter(p => !out.has(p.d)); // une pesée ignorée écraserait l'échelle
  if (a.length < 2) { el.innerHTML = '<text x="0" y="40">Pas assez de mesures sur 90 jours.</text>'; return; }
  const x0 = C.dayNum(a[0].d), x1 = C.dayNum(T), vs = a.map(p => p.v), lo = Math.min(...vs), hi = Math.max(...vs), pad = (hi - lo) * .1 || 1;
  const X = d => 48 + (C.dayNum(d) - x0) / (x1 - x0 || 1) * (W - 60), Y = v => 14 + (hi + pad - v) / (hi - lo + 2 * pad) * (H - 46);
  const avg = a.map(p => ({ d: p.d, v: C.mean(a.filter(q => q.d <= p.d && q.d > C.addDays(p.d, -7)).map(q => q.v)) }));
  el.innerHTML = [...new Set([hi, lo])].map(v => `<line x1="48" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="0" y="${Y(v) + 5}">${fr(v, hi > 99 ? 0 : 1)}</text>`).join('') + a.map(p => `<circle cx="${X(p.d)}" cy="${Y(p.v)}" r="2.5" fill="var(--mute)" opacity=".45"/>`).join('') +
    `<polyline points="${avg.map(p => X(p.d) + ',' + Y(p.v)).join(' ')}" fill="none" stroke="var(--hot)" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/><text x="48" y="${H - 4}">${nice(a[0].d)}</text><text x="${W}" y="${H - 4}" text-anchor="end">aujourd’hui</text>`;
}
function tick() { const e = $('restv'); if (!restT || !e) return; const s = Math.ceil((restT - Date.now()) / 1000); e.textContent = s > 0 ? `Repos ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'C’est reparti'; }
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
  next() { at = later(X, here(X)) || 'tap'; fix = null; render(true); }, back() { at = null; render(true); }, // back : du tapis aux exercices passés
  fixed() { const w = ui('s-' + X.key)?.v?.[fix] || {}, bad = wrong(X.s.ex.find(e => fix.startsWith(e.id + '-')), C.num(w.kg) ?? 0, Math.round(C.num(w.reps) ?? 0)); if (bad) return toast(cap(bad)); fix = null; render(); },
  now() { setUi('s-' + X.key, { v: ui('s-' + X.key).v, d: today() }); render(); },
  clear() { const id = 's-' + X.key, old = ui(id); drop(id); restT = at = fix = null; render(true); toast('Saisie effacée', () => setUi(id, old)); },
  cycle() { const old = profile().start; setProfile({ start: C.addDays(today(), lifts()[0]?.d === today() ? 1 : 0) }); render(); toast('Cycle redémarré en semaine 1', () => setProfile({ start: old })); },
  backup() { copy(JSON.stringify({ coach: 1, store }), 'Sauvegarde copiée : colle-la dans Notes'); },
  shop() { copy(shopList(ctx()).map(q => `${q.n} : ${weight(q.g)}${q.u ? ` (${q.u})` : ''}`).join('\n'), 'Liste copiée'); },
  async wipe() {
    if (!wiping) { wiping = true; render(); toast('Appuie encore une fois pour effacer mesures, repas, séances et profil'); setTimeout(() => { if (wiping) { wiping = false; soft(); } }, 6000); return; }
    wiping = false; const gone = Object.keys(store).filter(k => k !== 'profile'); coach = note = ''; food = foodDay = restT = pending = at = fix = null; asks.forEach(c => c.abort()); asks.clear(); shots = []; keepShots();
    (store.profile ??= {}).wipe = { t: Date.now() }; purge(); dirty.add('profile'); persist('profile'); flush(); goTo('jour'); toast('Tout est effacé');
    if (remote) for (const k of gone) try { await remote.doc(k).delete(); } catch {} // en cas d'échec, la prochaine synchronisation recommence
  },
  savelift() {
    const x = X = ctx(), v = x.draft?.v || {}, d = x.sd, ex = [];
    for (const e of x.s.ex) {
      const sets = [];
      for (let j = 0; j < 6; j++) { // seulement les séries validées
        const k = `${e.id}-${j}`, q = v[k]; if (!q?.ok) continue;
        const reps = Math.round(C.num(q.reps) ?? 0), kg = C.num(q.kg) ?? 0, bad = wrong(e, kg, reps);
        if (bad) { at = e.id; goTo('seance/go', () => { fix = k; render(true); }); return toast(`${e.name}, série ${j + 1} : ${bad}`); }
        sets.push({ kg, reps });
      }
      if (sets.length) ex.push({ n: e.name, rir: e.rir, sets });
    }
    if (!ex.length) return toast('Valide au moins une série avant de terminer');
    const min = v.tap?.ok ? Math.round(C.num(v.tap.reps) ?? C.tread(x.s).min) : 0; if (min < 0 || min > 180) { at = 'tap'; goTo('seance/go', () => $('reps-tap').focus()); return toast(`Tapis : ${fr(min, 0)} min semble faux`); }
    const top = n => Math.max(0, ...histOf(x.L, n).filter(h => !h.deload).flatMap(h => h.sets.map(C.e1rm))), pr = x.prog.deload ? [] : ex.filter(e => C.KIND[e.n] !== 'c' && top(e.n) > 0 && Math.max(...e.sets.map(C.e1rm)) > top(e.n) + .01).map(e => e.n);
    const id = uid(), k = mk('lift-', d), old = ui('s-' + x.key); put(k, id, { d, at: Date.now(), name: x.s.name, idx: x.idx, freq: x.p.freq, ...(x.prog.deload ? { deload: true } : {}), ...(min ? { run: { min, inc: v.tap.inc || 0 } } : {}), ex });
    drop('s-' + x.key); drop('pick'); restT = at = fix = null; goTo('jour');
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
  if (e.target.matches('.pick input') && matchMedia('(pointer:fine)').matches) try { e.target.showPicker(); } catch {} // à la souris, un champ date transparent ne s'ouvre pas tout seul
  if (e.target.closest('a[href^="#"]')) spot[location.hash || '#jour'] = scrollY;
  const f = e.target.closest('summary')?.parentElement; if (f) opened[f.open ? 'delete' : 'add'](f.id);
  const b = e.target.closest('button'); if (e.target.closest('#toast') && !b) $('toast').className = ''; if (!b) return; const D = b.dataset; // un toucher ferme le message
  if (D.a) return void ACT[D.a](); if (D.go) return void goTo(D.go);
  if (D.at) { at = D.at; fix = null; goTo('seance/go'); }
  if (D.fix) { fix = D.fix; render(true); }
  if (D.metric) { metric = D.metric; render(); }
  if (D.by) { // − et + partent de la valeur affichée, saisie ou proposée
    const q = $(D.for), v = C.num(q.value) ?? C.num(q.placeholder) ?? 0, e = q.dataset.f === 'kg' && X.s.ex.find(e => q.dataset.d.startsWith(e.id + '-')), by = D.by * (e ? C.step(e, v, histOf(X.L, e.name)) : 1), to = !v && D.from ? +D.from : Math.max(e ? 0 : 1, v + by); if (to === v) return;
    q.value = fr(to, 2); edit(X.key, v => { (v[q.dataset.d] ??= {})[q.dataset.f] = q.value; }, true);
  }
  if (D.done) {
    const k = D.done, w = ui('s-' + X.key)?.v?.[k] || {}, id = k.split('-')[0], reps = Math.round(C.num(w.reps) ?? +D.reps), bad = wrong(X.s.ex.find(e => e.id === id), C.num(w.kg) ?? +D.kg, reps);
    if (bad) { $((reps > 0 && reps <= 100 ? 'kg-' : 'reps-') + k).focus(); return toast(cap(bad)); }
    edit(X.key, v => { const q = (v[k] ??= {}); q.ok = true; if (C.num(q.kg) == null) q.kg = D.kg.replace('.', ','); if (C.num(q.reps) == null) q.reps = D.reps; });
    X = ctx(); const over = ended(X.s.ex.find(e => e.id === id), X.draft.v); if (over) at = later(X, id) || null; restT = over && here(X) === 'tap' ? null : Date.now() + D.rest * 1000; render(over); // exercice fini : passe au suivant
  }
  if (D.undone) { const k = D.undone, id = 's-' + X.key, old = ui(id); edit(X.key, v => { delete v[k]; }); fix = null; render(); toast('Série enlevée', () => setUi(id, old)); }
  if (D.run) { // le même bouton une seconde fois l'enlève
    edit(X.key, v => { const q = v.tap || {}; if (q.ok && q.inc === +D.run) delete v.tap; else v.tap = { reps: C.num(q.reps) > 0 ? q.reps : String(C.tread(X.s).min), inc: +D.run, ok: true }; }); at = 'tap'; restT = null; render();
  }
  if (D.who) { const go = pending.done; pending = null; try { imported(go(+D.who)); } catch (e) { say(e.message); } render(); }
  if (D.dell) { const l = lifts().find(q => q.id === D.dell), k = mk('lift-', l.d), { id, ...v } = l; put(k, id, { del: 1 }); render(); toast('Séance supprimée', () => put(k, id, v)); }
  if (D.delf) { const q = unlog(D.delf); render(); toast('Aliment supprimé', () => relog(q)); }
  if (D.stop) stop(shotOf(D.stop)); if (D.shut) shut(shotOf(D.shut));
  if (D.none) { const s = shotOf(D.none), l = kept(s); l.forEach(q => unlog(q.id)); shut(s); toast('Repas retiré', () => l.forEach(relog)); }
  if (D.never) { const no = profile().no || []; setProfile({ no: [...no, D.never] }); render(); toast(`${D.never} : plus dans tes menus`, () => setProfile({ no })); }
  if (D.back) { setProfile({ no: profile().no.filter(n => n !== D.back) }); render(); }
  if (D.delw) { const d = D.delw, k = mk('body-', d), { t, ...old } = days()[d], { w, bf, mm, vf, ...rest } = old; put(k, d, { ...rest, x: 1 }); render(); toast('Pesée supprimée, un nouvel import ne la ramènera pas', () => put(k, d, old)); }
  if (D.food) { food = found[D.food]; render(true); $('f-g').select(); $('f-g').focus(); }
  if (D.new) { food = fresh($('f-n').value); render(true); $('f-kcal').focus(); }
  if (D.again) { const q = latest().find(q => q.n === D.again); addFood([q], fday(), nowSlot()); render(); }
  if (D.copy) { opened.delete('m-' + D.copy); addFood(mealsOf(C.addDays(fday(), -1)).filter(q => slotOf(q) === +D.copy), fday(), +D.copy); render(); }
  if (D.ate) { const x = ctx(), q = ideas(x).find(q => q.i === +D.ate); opened.delete('m-' + q.i); addFood(q.items, x.T, q.i); render(); }
  if (D.shift) { const a = turns(); setUi('shift', { a: [0, 1, 2, 3].map(i => (a[i] || 0) + (i === +D.shift ? 1 : 0)) }); render(); }
});
document.addEventListener('focusin', e => { const q = e.target; if (q.matches('[data-d],[data-fg],#f-g')) setTimeout(() => document.activeElement === q && q.select()); }); // toucher un nombre le sélectionne : ce qu'on tape le remplace
document.addEventListener('toggle', e => { if (e.target.id) opened[e.target.open ? 'add' : 'delete'](e.target.id); }, true);
document.addEventListener('input', e => {
  const D = e.target.dataset, id = e.target.id;
  if (D.d) edit(X.key, v => { (v[D.d] ??= {})[D.f] = e.target.value; }, true);
  if (id === 'f-n') suggest(); if (e.target.closest('#ffood')) sumFood();
});
document.addEventListener('change', e => {
  const el = e.target, D = el.dataset, now = () => { el.blur(); render(); };
  if (el.id === 'pick') { setUi('pick', { d: today(), f: profile().freq, i: +el.value }); at = fix = null; now(); }
  if (el.id === 'sdate') { setUi('s-' + X.key, { v: ui('s-' + X.key)?.v || {}, d: el.value && el.value <= today() ? el.value : today() }); now(); }
  if (el.id === 'low') { setUi('low', { d: today(), on: el.checked }); render(); }
  if (el.id === 'f-u') { const q = $('f-g'), g = C.num(q.value) * parseFloat(el.dataset.was || initial(el)) / parseFloat(el.value); if (g > 0) q.value = fr(parseFloat(el.value) === 1 ? Math.round(g) : C.round(g, .5) || .5); el.dataset.was = el.value; sumFood(); }
  if (el.id === 'metric' && UNIT[el.value]) { metric = el.value; now(); }
  if (el.id === 'fday') { foodDay = !el.value || el.value >= today() ? null : el.value; now(); }
  if (D.alt) { if (ui('s-' + X.key)) edit(X.key, v => { for (const k in v) if (k.startsWith(D.alt + '-')) delete v[k]; }); at = D.alt; setProfile({ swaps: { ...profile().swaps, [D.alt]: el.value } }); now(); }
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
  if (f === 'ffind') { const q = v('f-n').trim(); if (!q) return; food = found[0] || fresh(q); render(true); $(food.fresh ? 'f-kcal' : 'f-g').focus(); }
  if (f === 'ffood') { const q = readFood(); if (!q) return toast(food.fresh ? 'Vérifie les valeurs et la quantité' : 'Vérifie la quantité'); addFood([q], fday(), +v('f-m')); food = null; goTo('repas'); }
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
  if (f === 'fai') { const desc = v('ai-t').trim().slice(0, 1000); if (!desc) return toast('Écris ce que tu as mangé'); e.target.reset(); document.activeElement?.blur(); const day = { ...placed(desc, fday(), nowSlot()), desc }; goTo('repas', () => ask(addShot(day))); }
  const s = e.target.dataset.shot && shotOf(e.target.dataset.shot);
  if (s) { const t = v('say-' + s.id).trim().slice(0, 1000); if (!t && s.ids) return toast('Écris ce qui change'); if (!s.ids) Object.assign(s, placed(t, s.d, s.m)); s.fix = t; document.activeElement?.blur(); if (s.src && canImg || s.desc || t) ask(s); else toast('Écris ce que tu as mangé'); }
});
addEventListener('hashchange', () => { // d'une page à son onglet : le jour choisi reste, et on retrouve sa place
  const old = was, then = after; was = route(); after = food = fix = null; if (old[0] !== was[0]) foodDay = null; render(true); if (old[0] === was[0] && old[1] && !was[1]) scrollTo(0, spot[location.hash] || 0); then?.();
  if (matchMedia('(prefers-reduced-motion:no-preference)').matches) main.animate?.({ opacity: [.3, 1] }, 160);
}); addEventListener('resize', draw); addEventListener('online', flush);
document.addEventListener('visibilitychange', () => { flush(); if (!document.hidden && shown !== today()) soft(); }); // écran verrouillé : la saisie part tout de suite ; page rouverte le lendemain : la date suit
addEventListener('pagehide', flush);

/* ---------- Démarrage ---------- */
const keep = () => ({ foodDay, metric, food, at, fields: typed('input,textarea,select') });
const boot = d => { if (d?.fields) { ({ foodDay = null, metric, food = null, at = null } = d); if (!UNIT[metric]) metric = 'w'; render(); refill(d.fields); sumFood(); } }; // nouvelle version de la page : remet l'écran et la saisie en cours
loading = !!window.claude?.use && !profile(); render();
const hot = window.claude?.hot; hot?.snapshot?.(keep); if (hot?.ready) hot.ready(boot); else boot(hot?.data);
const asking = window.claude?.use ? claude.use('sample').then(async s => { sample = s || null; canImg = !!(await s?.limits().catch(() => null))?.images; }).catch(() => { sample = null; }).then(() => soft()) : null;
const ready = () => { if (!(synced || solo) || !autoProfile()) return false; toast('Programme créé avec tes données : 4 séances par semaine, en salle. À changer dans « Réglages » si besoin'); return true; };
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
