'use strict';
{
const C = Core, $ = id => document.getElementById(id), main = $('main');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fr = (v, d = 1) => v == null ? '–' : Number(v).toLocaleString('fr-FR', { maximumFractionDigits: d });
const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + fr(Math.abs(v), 2);
const plural = (n, w) => `${fr(n, 0)} ${w}${n > 1 ? 's' : ''}`;
const today = () => C.dayOf(Date.now()), uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const nice = d => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const glue = s => s.replace(/« /g, '«\u00a0').replace(/ (?=[»:?!])/g, '\u00a0'); // un guillemet ou deux-points ne passe pas seul à la ligne
const dot = s => s.endsWith('.') ? s : s + '.'; // « 24 déc. » porte déjà son point, « 24 mai » non
const cap = s => s[0].toUpperCase() + s.slice(1);
const clone = o => JSON.parse(JSON.stringify(o));
const GOAL = { seche: 'Perte de poids', maintien: 'Maintien', masse: 'Prise de masse' }, AIM = { seche: 'Cible pour perdre du poids', maintien: 'Cible pour garder ton poids', masse: 'Cible pour prendre du poids' };
const moon = d => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { month: 'long', ...(C.gap(today(), d) > 300 ? { year: 'numeric' } : {}) }), goalOf = d => `Objectif ${/^[ao]/.test(moon(d)) ? 'd’' : 'de '}${moon(d)}`;
const month = d => { const n = +d.slice(8); return (n < 11 ? 'début ' : n < 21 ? 'mi-' : 'fin ') + moon(d); }; // une date lointaine n'est jamais au jour près
const MEAL = C.MEALS.map(m => m[0]), SIP = 50; // jusqu'à 50 kcal, un café ou de la créatine : pas encore un repas. L'alcool et le pop-corn du soir non plus, quelles que soient leurs calories

/* ---------- Stockage : documents { items: { id: { …, t } } }. Le plus récent gagne, élément par élément ---------- */
// Un document par mois pour les mesures (body-), les repas (food-) et les séances (lift-), plus profile et ui (séance en cours, choix d'écran).
// Safari peut vider la mémoire locale d'une page intégrée : la copie de référence est celle du compte Claude.
const store = {}, dirty = new Set(), LS = 'coach:';
let remote = null, synced = false, flushing = false, tries = 0, warned = false, status = 'Enregistré sur cet appareil';
const ls = {
  get(k) { try { return localStorage.getItem(LS + k); } catch { return null; } },
  set(k, v) { const put = () => localStorage.setItem(LS + k, v); try { try { put(); } catch { ls.del('shots'); ls.del('joint'); put(); } } catch { if (!remote && !warned) { warned = true; setTimeout(() => toast('Ce navigateur refuse d’enregistrer : tes données seront perdues en fermant la page')); } } },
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
const WAS = { 'Élévations latérales haltères': 'Élévations latérales assis' }; // un exercice renommé garde ses séries et ses charges
const days = () => all('body-'), meals = () => all('food-'), lifts = () => once('lifts', () => Object.entries(all('lift-')).map(([id, v]) => ({ id, ...v, ex: (v.ex || []).map(e => WAS[e.n] ? { ...e, n: WAS[e.n] } : e) })).sort((a, b) => b.d === a.d ? b.at - a.at : b.d > a.d ? 1 : -1));
const mk = (p, d) => p + d.slice(0, 7);
const mealsOf = d => Object.entries(store[mk('food-', d)] || {}).filter(([, m]) => m.d === d && !m.del).map(([id, m]) => ({ id, ...m })).sort((a, b) => a.at - b.at);
const slotOf = m => { if (m.m != null) return m.m; const h = new Date(m.at); return C.mealAt(h.getHours() + h.getMinutes() / 60); };
const rowOf = q => q.cup ? 4 + q.cup : C.booze(q.n) ? 4 : slotOf(q), eats = (d, i) => mealsOf(d).filter(q => rowOf(q) === i); // les lignes de « Repas » : les quatre repas, puis l'alcool (4), le café (5) et le shaker (6). cup : touché sur la ligne du café (1) ou du shaker (2), il y reste
const apart = q => rowOf(q) > 3 || q.n === 'Pop-corn' && slotOf(q) === 3; // compte dans la journée, sans prendre la place d'un repas : après un bol de pop-corn, le dîner reste à noter
const latest = () => once('latest', () => [...new Map(Object.values(meals()).filter(q => !q.cup).sort((a, b) => a.at - b.at).map(q => [q.n, q])).values()].reverse().sort((a, b) => b.at - a.at)); // dernière fois que chaque aliment a été noté
const habits = () => once('habits', () => { // ce qui se reprend d'un toucher : ses derniers repas entiers, puis ce qu'il a pris seul. Les ingrédients d'une salade ne se proposent pas un par un
  const sets = {}; for (const q of Object.values(meals())) if (!apart(q)) (sets[q.d + slotOf(q)] ??= []).push(q);
  const all = Object.values(sets), alone = new Set(all.filter(l => l.length < 3).flat().map(q => q.n)), last = {}; for (const k of Object.keys(sets).sort()) if (sets[k].length > 2) last[sets[k].map(q => q.n).sort().join()] = k; // le même repas, une seule fois
  const dishes = Object.values(last).sort().reverse().slice(0, 2); return { sets, dishes, recent: latest().filter(q => q.kcal >= 80 && alone.has(q.n) && !C.booze(q.n)).slice(0, 5 - dishes.length) };
});
const named = l => { const a = [...l].sort((a, b) => b.kcal - a.kcal).slice(0, 3).map(q => { const n = plain(q.n); return n[0].toLowerCase() + n.slice(1); }).join(', '); return cap(a).replace(/ %/g, '\u00a0%') + (l.length > 3 ? '…' : ''); }; // un repas, par ce qui y pèse le plus
function again(m, d, n = 2) { // ce qu'il prend d'habitude à ce moment : le plus fréquent d'abord, puis celui de la veille
  const { sets } = habits(), l = C.usual(sets, m, d).filter(q => C.total(sets[q.k]).kcal >= 100).map(q => ({ ...q, eve: q.k.startsWith(C.addDays(d, -1)) })), eve = l.find(q => q.eve);
  return [...new Set([l[0], eve, l[1]])].filter(Boolean).slice(0, n);
}
const same = ({ k, n, eve }, m) => { const l = habits().sets[k]; return `<button class="line same" data-same="${k}" data-in="${m}">${svg(I.redo)}<span>${esc(named(l))}<small>${n > 1 ? 'Comme d’habitude' : eve ? tab() === 'jour' || fday() === today() ? 'Comme hier' : 'Comme la veille' : cap(nice(k.slice(0, 10)))}</small></span><small>${fr(C.total(l).kcal, 0)} kcal</small></button>`; };
const noted = (d, i) => C.total(eats(d, i).filter(q => !apart(q))).kcal > SIP; // ce repas est-il noté ? Un café ou un bol de pop-corn n'y suffisent pas
const nowSlot = () => foodMeal ?? slotOf({ at: Date.now() }); // le repas ouvert dans la liste, sinon celui de l'heure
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

/* ---------- État d'écran ---------- */
// Une seule chose par écran : le détail est sur une page à part, à un toucher. #repas est un onglet, #repas/menu une de ses pages
const TABS = [['jour', 'Jour', 'M2.5 19.5l6.7-11 3.9 6.2 2.6-3.7 5.8 8.5zM17.4 3.9a1.9 1.9 0 100 3.8 1.9 1.9 0 000-3.8'], ['seance', 'Séance', 'M6.5 12h11M6.5 6v12M17.5 6v12M3.2 9v6M20.8 9v6'], ['repas', 'Repas', 'M5 3v5.5a3 3 0 006 0V3M8 3v18M17.5 21v-7.5h-3.2C14 8.5 15 4.5 17.5 3z'], ['corps', 'Corps', 'M6 3.5h12A2.5 2.5 0 0120.5 6v12a2.5 2.5 0 01-2.5 2.5H6A2.5 2.5 0 013.5 18V6A2.5 2.5 0 016 3.5zM7.5 10.5a4.6 4.6 0 019 0zM12 10.5l1.5-2.7']];
const PAGES = { jour: ['conseils'], seance: ['go', 'bilan', 'programme', 'historique'], repas: ['semaine', 'mois', 'noter', 'menu', 'cible'], corps: ['bilan', 'pesee', 'sante', 'mois', 'objectif', 'force'], reglages: ['sante', 'import', 'profil', 'copie'] };
const route = () => { const [t, s] = location.hash.slice(1).split('/'); return PAGES[t] ? [t, PAGES[t].includes(s) ? s : ''] : ['jour', '']; }, tab = () => route()[0];
let X = null, foodDay = null, foodMeal = null, weighDay = null, span = 0, picked = null, food = null, found = [], coach = '', busy = false, sample = window.claude?.use ? undefined : null, canImg = 4, solo = !window.claude?.use, metric = 'w', restT = null, restAll = 1, undo = null, pending = null, note = '', loading = false, late = false, wiping = false, shown = today();
let at = null, fix = null, was = route(), from = 'corps', after = null, page = location.hash, week = null, plan3 = null, saved = null, sure = ''; // at : exercice choisi pendant la séance, sinon le premier qui n'est pas fini. fix : série notée que l'on corrige. from : onglet d'où l'on vient. after : à faire une fois la page changée. page : l'adresse affichée. week : semaines en arrière dans le bilan. plan3 : repas dont on montre les trois idées. saved : séance qui vient d'être terminée. sure : valeur étonnante qui attend un deuxième toucher
const opened = new Set(), spot = {};
function toast(msg, back) { const el = $('toast'); el.innerHTML = `<span>${esc(msg)}</span>${back ? '<button data-a="undo">Annuler</button>' : ''}`; undo = back || null; el.className = 'on'; clearTimeout(toast.t); toast.t = setTimeout(() => el.className = '', back ? 8000 : Math.max(2500, msg.length * 70)); }
const goTo = (to, then, now) => { if (location.hash === '#' + to) { render(true); then?.(); } else { after = then; spot[location.hash || '#jour'] = scrollY; location.hash = to; if (now) turned(); } }; // now : tout de suite, sans attendre l'évènement. L'iPhone n'ouvre le clavier que si le champ est choisi dans le geste même

function ctx() {
  const me = profile(), T = today(), dd = days(), L = lifts(), st = once('st' + T, () => C.stats(dd, T)), intake = once('intake', () => {
    const o = {}; for (const m of Object.values(meals())) { const q = (o[m.d] ??= { kcal: 0, p: 0, a: 0, s: [0, 0, 0, 0] }); q.kcal += m.kcal; q.p += m.p || 0; if (rowOf(m) === 4) q.a += m.kcal; if (!apart(m)) q.s[slotOf(m)] += m.kcal; }
    for (const d in o) o[d] = { kcal: o[d].kcal, p: Math.round(o[d].p), n: o[d].s.filter(k => k > SIP).length, ...(o[d].a && { alcool: o[d].a }) }; return o;
  });
  if (!me) return { T, dd, st, intake, L };
  // Sans choix de sa part, l'objectif se calcule sur les mesures du jour de départ : il ne bouge plus ensuite
  const aim = st.w ? me.aim || once('aim', () => { const w = Object.keys(dd).filter(d => dd[d].w).sort()[0], d = w > me.start ? w : me.start; return { kg: C.firstAim(me, C.stats(dd, d)), d }; }) : null;
  const p = { ...me, ...(aim ? C.phase(aim, st) : { goal: 'maintien' }) }, t = C.targets(p, st, intake, T), road = t && C.road(aim, st, t, T), goal = t?.goal || 'maintien', prog = C.program(p, goal, T, L), names = prog.sessions.map(s => s.name), pick = ui('pick'), low = ui('low');
  const begun = n => { const q = ui('s-' + n); return q && Object.values(q.v || {}).some(v => v.ok || v.kg || v.reps) ? q : null; };
  const live = names.filter(n => begun(n)?.t > Date.now() - 36 * 36e5).sort((a, b) => begun(b).t - begun(a).t)[0]; // séance commencée, pas terminée
  const due = C.next(L, T), key = pick?.d === T && names.includes(pick.n) ? pick.n : live ?? due, extra = key === due && names.indexOf(key) >= p.freq; // extra : la semaine habituelle est finie, celle-ci est en plus
  const light = low?.d === T ? low.on : st.tired.length > 0, raw = ui('s-' + key), draft = begun(key);
  const sd = draft ? draft.d : raw && C.dayOf(raw.t) === T ? raw.d : T; // date de la séance
  const goals = goal === 'seche' ? C.months(aim, st, p.since, T) : null; // ses objectifs du mois
  return { p, T, dd, st, intake, L, t, road, goals, prog, light, key, extra, draft, sd, week: once('week' + T, () => C.streak(L, me.freq, T)), s: (light ? C.program(p, goal, T, L, true) : prog).sessions.find(s => s.name === key), eaten: C.total(mealsOf(T)) };
}
function edit(key, fn, typing) { const old = ui('s-' + key), v = clone(old?.v || {}); fn(v); const a = old?.a || Object.values(v).some(q => q.ok) && Date.now(); setUi('s-' + key, { v, d: X.sd, ...(a && { a }) }, typing); } // a : l'heure de la première série
const usual = (v, e, kg, j) => { for (let i = 0; i < j; i++) { const w = v[`${e.id}-${i}`], k = C.num(w?.kg); if (k != null && (w.ok || C.num(w.reps) > 0)) kg = k; } return kg; }; // la charge de la série précédente devient la proposition
const plan = (x, e) => C.nextLoad(e, C.hist(x.L, e.name), { deload: x.prog.deload, light: x.light, today: x.T });
const setsOf = (e, v) => { let n = e.sets; while (n < 6 && v[`${e.id}-${n}`]?.ok) n++; return Array.from({ length: n }, (_, j) => v[`${e.id}-${j}`] || {}); }, ended = (e, v) => setsOf(e, v).every(q => q.ok);
const here = x => { const l = x.s.ex; return at === 'tap' || l.some(e => e.id === at) ? at : l.find(e => !ended(e, x.draft?.v || {}))?.id || 'tap'; };
const later = (x, id) => { const l = x.s.ex; return l.slice(l.findIndex(e => e.id === id) + 1).find(e => !ended(e, x.draft?.v || {}))?.id; }; // le prochain qui n'est pas fini
const wrong = (e, kg, reps) => !(reps > 0) ? 'il manque les répétitions' : kg < 0 || kg > 600 || reps > 100 ? `${fr(kg, 2)} kg × ${reps} semble faux` : e.kind !== 'c' && !(kg > 0) ? 'il manque la charge' : '';
const doubt = (k, msg) => { if (sure === k) { sure = ''; return false; } sure = k; toast(`${msg} Touche encore pour confirmer.`); return true; }; // une valeur étonnante passe, mais au deuxième toucher
const tops = (L, n) => Math.max(0, ...C.hist(L, n).flatMap(h => h.sets.map(q => q.kg || 0))); // sa plus grosse charge sur un exercice
function much(e, kg, reps, k) { // très loin de ce qu'il a déjà soulevé : sans doute une virgule oubliée
  const top = tops(X.L, e.name), big = kg > (top ? Math.max(top * 1.5, top + 15) : { b: 200, d: 60, c: 60 }[e.kind] || 250);
  return big ? doubt(`${k} ${kg}`, `${fr(kg, 2)} kg ? ${top ? `Ta plus grosse charge ici est ${fr(top, 2)} kg.` : 'C’est très lourd.'}`) : reps > 40 && doubt(`${k} x${reps}`, `${reps} répétitions ?`);
}
const near2 = d => !d || d >= C.addDays(today(), -730) || (toast('Cette date est trop ancienne'), false); // une année tapée de travers ne crée pas un mois en 1999
const load = q => q.kg ? `${fr(q.kg, 2)}\u00a0kg ×\u00a0${q.reps}` : `${q.reps} répétitions`;
const show = sets => sets.map(q => q.kg ? `${fr(q.kg, 2)}×${q.reps}` : q.reps).join(', ');
const walked = v => C.num(v.tap?.reps) ?? C.RUN; // les minutes de tapis de la séance en cours
const worked = l => `${plural(l.ex.reduce((a, e) => a + e.sets.length, 0), 'série')}${l.run ? ` et ${fr(l.run.min, 0)} min de tapis` : ''}`;

/* ---------- Dessins ---------- */
const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const I = { steps: 'M8 4c2 0 3 2 3 4.5 0 1.5-.5 2.5-.5 4h-4.5c0-1.5-1-2.5-1-4.5C5 5.5 6 4 8 4M6 15h4.5c0 2-.7 3-2.200 3S6 17 6 15M16 7c2 0 3 1.5 3 4 0 2-1 3-1 4.5h-4.5c0-1.5-.5-2.5-.5-4C13 9 14 7 16 7M13.5 18H18c0 2-.8 3-2.300 3s-2.200-1-2.200-3', sleep: 'M20 14.5A8.5 8.5 0 119.5 4a7 7 0 0010.5 10.5', rhr: 'M12 20.5S3.5 15.5 3.5 9.5A4.700 4.700 0 0112 6.700a4.700 4.700 0 018.5 2.800C20.5 15.5 12 20.5 12 20.5', back: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', down: 'M6 9.5l6 6 6-6', gear: 'M4 8h7M17 8h3M4 16h3M13 16h7M14 5.2a2.8 2.8 0 100 5.6 2.8 2.8 0 000-5.6M10 13.2a2.8 2.8 0 100 5.6 2.8 2.8 0 000-5.6', cam: 'M4 8h3.5l1.7-2.5h5.6L16.5 8H20a1.5 1.5 0 011.5 1.5v9A1.5 1.5 0 0120 20H4a1.5 1.5 0 01-1.5-1.5v-9A1.5 1.5 0 014 8zM12 10.1a3.6 3.6 0 100 7.2 3.6 3.6 0 000-7.2', pic: 'M7 2.5h10A1.5 1.5 0 0118.5 4v16a1.5 1.5 0 01-1.5 1.5H7A1.5 1.5 0 015.5 20V4A1.5 1.5 0 017 2.5zM5.5 16l4-4 3 3 2-2 4 4M14.5 7.5h.01', pen: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4', mic: 'M12 3a3 3 0 00-3 3v5.5a3 3 0 006 0V6a3 3 0 00-3-3zM5.5 11a6.5 6.5 0 0013 0M12 17.5V21M9 21h6', plus: 'M12 5v14M5 12h14', less: 'M5 12h14', ok: 'M5 12.5l4.5 4.5L19 7', redo: 'M4.5 12a7.5 7.5 0 107.5-7.5H7M10 1.5l-3 3 3 3', bars: 'M5 20v-6M12 20V4.5M19 20V10', cup1: 'M7.5 4h9v5.5a4.5 4.5 0 01-9 0zM7.5 6H4.3v.8a3.4 3.4 0 003.4 3.4M16.5 6h3.2v.8a3.4 3.4 0 01-3.4 3.4M12 14v3.5M8.2 20.5h7.6M9.8 20.5a2.2 2.2 0 014.4 0', fire: 'M12 3c.6 3.2 5.5 5.2 5.5 10.2a5.5 5.5 0 01-11 0c0-1.9.8-3.3 1.9-4.4.3 1.4 1 2.2 1.9 2.4C10 8.4 10.2 5.4 12 3z', egg: 'M12 3.5c3.2 0 6 5 6 9.2a6 6 0 01-12 0c0-4.2 2.8-9.2 6-9.2z',
  b: 'M2.5 12h19M6.5 5.5v13M9.7 8v8M17.5 5.5v13M14.3 8v8', d: 'M8.5 12h7M8.5 7v10M15.5 7v10M5 9v6M19 9v6', m: 'M5 3.5h14M6.5 3.5v17M17.5 3.5v17M12 3.5v5M9.5 8.5h5M9.5 12h5M9.5 15.5h5M4 20.5h16', c: 'M3.5 3.5h17M8 3.5v4.2l4 2.8 4-2.8V3.5M12 10.5v5M12 15.5l-2.5 5M12 15.5l2.5 5M12 6.6v.01', tap: 'M3.5 19.5h13l3-13H17M12.3 4.3v.01M11.5 8l-3 2.5 2.8 2.4-1.8 3.6M11.5 8l2.3 2.3h2.2',
  glass: 'M7.5 3.5h9c.7 5.2-.9 9.2-4.5 9.2S6.8 8.7 7.5 3.5zM12 12.7v7.8M8.5 20.5h7', cup: 'M4.5 9.5h11.5v4.5a5 5 0 01-5 5H9.5a5 5 0 01-5-5zM16 11h1.4a2.4 2.4 0 010 4.8H15.6M8.3 3.8v2.4M12.2 3.8v2.4', shake: 'M7 8.5h10l-1.1 10.8a1.4 1.4 0 01-1.4 1.2h-5a1.4 1.4 0 01-1.4-1.2zM8.3 8.5V6h7.4v2.5M10.3 6V3.5h3.4V6M7.5 13.2h3.3',
  meal: ['M3 18.5h18M6.5 14.5a5.5 5.5 0 0111 0M12 3.5v2.7M4.2 8.2l1.9 1.5M19.8 8.2l-1.9 1.5', 'M12 8a4 4 0 100 8 4 4 0 000-8M12 2.5v1.8M12 19.7v1.8M2.5 12h1.8M19.7 12h1.8M5.3 5.3l1.3 1.3M17.4 17.4l1.3 1.3M18.7 5.3l-1.3 1.3M6.6 17.4l-1.3 1.3', 'M12 8c-2-1.6-6.5-1.4-6.5 4 0 4 2.6 8 4.7 8 .8 0 1.1-.4 1.8-.4s1 .4 1.8.4c2.1 0 4.7-4 4.7-8 0-5.4-4.5-5.6-6.5-4zM12 8c0-2 .8-3.6 2.6-4.5', 'M19.5 14.5a8 8 0 11-10-10 6.5 6.5 0 0010 10z'] };
const PC = { 25: ['#e2434f', 144], 20: ['#2f6fd0', 144], 15: ['#f5b822', 124], 10: ['#2fa065', 102], 5: ['#efe7e4', 78], 2.5: ['#7a6a72', 62], 1.25: ['#b9aeb1', 48] };
const roll = (x, y, w, h, r, c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"/><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="url(#roll)"/>`; // une pièce ronde vue de côté : la même lumière sur toutes les couleurs
function barbell(kg, box = '62 0 378 158') { // un côté de la barre, avec les disques à y mettre. Sans charge connue : un simple dessin
  const ps = !kg ? [20, 15, 10, 5] : kg > 20 ? C.plates(kg) : [], wide = p => p >= 10 ? 28 : 16, k = Math.min(1, 196 / ps.reduce((s, p) => s + wide(p) + 3, 1)); let x = 212;
  const discs = ps.map(p => { const [c, h] = PC[p], w = wide(p) * k, y = 78 - h / 2, o = roll(x, y, w, h, 6 * k, c) + `<rect x="${x + 1.5}" y="${y + 7}" width="${2 * k}" height="${h - 14}" rx="1" fill="#fff" opacity=".4"/><rect x="${x + w - 3.5 * k}" y="${y + 5}" width="${3 * k}" height="${h - 10}" rx="1" opacity=".22"/>`; x += w + 3 * k; return o; }).join(''), tall = ps.length ? PC[ps[0]][1] / 2 : 24;
  return `<svg class="art" viewBox="${box}" ${kg ? `role="img" aria-label="Barre chargée à ${fr(kg, 2)} kg"` : 'aria-hidden="true"'}><ellipse cx="${(209 + x) / 2}" cy="${80 + tall}" rx="${(x - 209) * .62 + 10}" ry="4.5" fill="var(--shade)"/>${roll(-300, 72, 504, 12, 2, 'var(--steel)')}${roll(206, 67, 214, 22, 5, 'var(--steel)')}${discs}${roll(196, 54, 13, 48, 4, 'var(--steel)')}</svg>`;
}
function tool(e, kg) { // ce qu'on a en main, à la charge affichée
  if (e.kind === 'b') return barbell(kg, '-184 0 624 158');
  if (e.kind === 'd') { const h = kg ? C.clamp(46 + kg * 1.3, 50, 96) : 76, y = 52 - h / 2, t = (x, a) => `<text x="${x}" y="59" text-anchor="middle" fill="#fff" style="font:800 20px Archivo,system-ui,sans-serif">${a}</text>`; return `<svg class="art" viewBox="0 0 260 104" aria-hidden="true">${roll(92, 44, 76, 16, 5, 'var(--steel)')}${[[36, 58], [166, 58]].map(([x, w]) => roll(x, y, w, h, 13, '#5b4852')).join('')}${roll(25, y + 11, 13, h - 22, 5, '#7a6470')}${roll(222, y + 11, 13, h - 22, 5, '#7a6470')}${kg ? t(65, fr(kg, 2)) + t(195, fr(kg, 2)) : ''}</svg>`; }
  if (e.kind === 'm') { const n = kg ? C.clamp(Math.ceil(kg / 12), 1, 8) : 0; return `<svg class="art" viewBox="0 0 170 104" aria-hidden="true"><path d="M37 0v104M133 0v104" stroke="var(--track)" stroke-width="7"/><path d="M85 0v14" stroke="var(--steel)" stroke-width="4"/>${Array.from({ length: 8 }, (_, i) => `<rect x="47" y="${12 + i * 11 + (i >= n ? 4 : 0)}" width="76" height="9" rx="3" fill="${i < n ? 'url(#ember)' : 'var(--raise)'}"/>`).join('')}${n ? `<path d="M123 ${16.5 + (n - 1) * 11}h16" stroke="var(--ink)" stroke-width="5" stroke-linecap="round"/>` : ''}</svg>`; }
  return '';
}
const BELT = `<svg class="art" viewBox="0 -16 260 146" aria-hidden="true"><ellipse cx="130" cy="122" rx="112" ry="4.5" fill="var(--shade)"/><path d="M196 102l14-72h-34" fill="none" stroke="var(--steel)" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>${roll(24, 98, 192, 20, 9, '#5b4852')}<path d="M36 98h164" stroke="var(--steel)" stroke-width="5" stroke-linecap="round"/>${roll(192, 18, 36, 20, 7, '#e2434f')}</svg>`;
// Le dessin d'un exercice : départ et fin du mouvement côte à côte dans la même image. En petit, on n'en montre que la fin. Introuvable, ou réseau coupé : l'icône ou l'objet dessiné reprend sa place
const lost = new Set(), warm = {}, src = n => C.PIC[n] && !lost.has(C.PIC[n]) ? `img/${C.PIC[n]}.webp` : '';
const pic = (n, k, ok, lazy) => src(n) ? `<i class="pic"><img src="${src(n)}" alt="" decoding="sync"${lazy ? ' loading="lazy"' : ''}>${ok ? svg(I.ok) : ''}</i>` : kind(ok ? I.ok : I[k]);
const view = (n, k, art) => { const gear = art ? `<div class="gear" id="gear">${art}</div>` : '', im = src(n) && `<img class="view" src="${src(n)}" alt="Départ et fin du mouvement" decoding="sync">`; return !im ? gear : k === 'b' ? `<div class="load">${gear}${im}</div>` : im; }; // à la barre, les disques à mettre dépassent du dessin
const preload = l => l.forEach(n => { const s = src(n); if (s && !warm[s]) (warm[s] = new Image()).src = s; }); // ceux de la séance sont chargés d'avance : rien à attendre entre deux exercices
let hunt; document.addEventListener('error', e => { const f = e.target.src?.match(/img\/([\w-]+)\.webp$/)?.[1]; if (f) { lost.add(f); clearTimeout(hunt); hunt = setTimeout(soft, 200); } }, true); addEventListener('online', () => lost.clear());
const arc = (id, k, r, w, x, y) => { const n = (Math.min(1, k) * 2 * Math.PI * r).toFixed(1); return `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="var(--track)" stroke-width="${w}"/>${k > 0 ? `<circle class="v" data-k="${n}" data-id="${id}" cx="${x}" cy="${y}" r="${r}" fill="none" stroke="url(#ember)" stroke-width="${w}" stroke-linecap="round" stroke-dasharray="${n} 999" transform="rotate(-90 ${x} ${y})"/>` : ''}`; };
const ring = (k, inner) => `<div class="ring"><svg viewBox="0 0 100 100" aria-hidden="true">${arc('ring', k, 43, 13, 50, 50)}</svg><div>${inner}</div></div>`;
// L'assiette du jour, entre sa fourchette et son couteau : son bord se remplit
const dial = (k, inner) => `<div class="dial"><svg viewBox="0 0 296 216" aria-hidden="true"><circle cx="148" cy="108" r="106" fill="var(--card)"/>${arc('dial', k, 97, 14, 148, 108)}<circle cx="148" cy="108" r="80" fill="none" stroke="var(--line)" stroke-width="2"/>
  <g fill="none" stroke="var(--steel)" stroke-linecap="round"><path d="M5 40v30M13.5 40v34M22 40v34M30.5 40v30" stroke-width="4.5"/><path d="M17.8 104v72" stroke-width="8"/></g><path d="M2.8 68h30c0 20-5 31-15 33-10-2-15-13-15-33z" fill="var(--steel)"/><path d="M284 37.5c-14 9-20 38-17 66h17z" fill="var(--steel)"/><path d="M280 108v68" stroke="var(--steel)" stroke-width="8" stroke-linecap="round"/></svg><div>${inner}</div></div>`;

/* ---------- Morceaux de page ---------- */
const head = (title, to, from) => `<header><a class="back" href="#${to}">${svg(I.back)}${from}</a><h1>${title}</h1></header>`;
const link = (to, label, value = '') => `<a class="line" href="#${to}"><span>${label}</span><small>${value}</small>${svg(I.next)}</a>`;
const bar = k => `<div class="bar"><i style="width:${C.clamp(k * 100, 0, 100)}%"></i></div>`;
const macros = (e, t) => `<div class="trio">${[['Protéines', 'p'], ['Glucides', 'c'], ['Lipides', 'f']].map(([n, k]) => `<div><span>${n}</span><b>${fr(e[k], 0)}<small> / ${t[k]} g</small></b>${bar(e[k] / t[k])}</div>`).join('')}</div>`;
// Sept jours, du lundi au dimanche : ceux où il s'est entraîné sont pleins
const seven = w => `<span class="seven" aria-hidden="true">${w.week.map((on, i) => `<i class="${on ? 'on' : i === w.now ? 'now' : ''}">${on ? svg(I.ok) : 'LMMJVSD'[i]}</i>`).join('')}</span>`;
const kept7 = w => w.weeks > 1 ? `${w.weeks} semaines tenues` : ''; // une semaine compte dès qu'il ne manque qu'une séance
const opt = (o, v) => Object.entries(o).map(([k, n]) => `<option value="${esc(k)}"${k == v ? ' selected' : ''}>${esc(n)}</option>`).join('');
const group = (label, l, v) => `<optgroup label="${label}">${opt(Object.fromEntries(l.map(a => [a, a])), v)}</optgroup>`;
const kind = d => `<i class="kind">${svg(d)}</i>`;
const fold = (id, title, body, value = '', icon) => `<details id="${id}"${opened.has(id) ? ' open' : ''}><summary>${icon ? kind(icon) : ''}<span>${title}</span>${value ? `<small>${value}</small>` : ''}</summary><div>${body}</div></details>`;
// hint : la valeur proposée, comptée telle quelle si rien n'est tapé. from : rien à proposer, le premier appui sur + part de là
const stepper = (id, k, f, val, hint, by, unit, name, from = '') => `<div class="step${from ? ' new' : ''}"><button type="button" data-by="${-by}" data-for="${id}" aria-label="Moins : ${name}">${svg(I.less)}</button><label><input id="${id}" data-d="${k}" data-f="${f}" inputmode="${f === 'kg' ? 'decimal' : 'numeric'}" autocomplete="off" aria-label="${name}" placeholder="${hint}" value="${esc(val)}"><span>${unit}</span></label><button type="button" data-by="${by}" data-for="${id}" data-from="${from}" aria-label="Plus : ${name}">${svg(I.plus)}</button></div>`;
// L'app est faite pour une seule personne : 3 ans de pratique, 4 séances par semaine en moyenne. Santé donne le reste, sans questionnaire
const BASE = { years: 3, freq: 4, equip: 'salle' };
function autoProfile() {
  const m = ui('me'); if (profile() || !m?.sex || !m.age || !m.height || !C.stats(days(), today()).w) return false;
  const o = store.profile ??= {}; o.me = { ...BASE, sex: m.sex, age: m.age, height: m.height, start: today(), t: (o.wipe?.t || 0) + 1 }; // date la plus ancienne possible : un profil réglé sur un autre appareil l'emporte
  dirty.add('profile'); persist('profile'); flush(); return true;
}
function profileForm(p, st) {
  const q = p || ui('me') || {}, age = `<label>Âge<input id="p-age" type="number" inputmode="numeric" min="14" max="90" required value="${q.age || ''}"></label><label>Taille (cm)<input id="p-height" type="number" inputmode="numeric" min="130" max="220" required value="${q.height || ''}"></label>`;
  return `<form id="fprofile"><div class="fields">${p ? `
    <label>Séances par semaine<select id="p-freq">${opt({ 3: '3', 4: '4', 5: '5' }, q.freq)}</select></label>
    <label>Où tu t’entraînes<select id="p-equip">${opt({ salle: 'Salle de sport', halteres: 'Maison, avec haltères', corps: 'Maison, sans matériel' }, q.equip)}</select></label>
    <label>Années de musculation<input id="p-years" inputmode="decimal" required value="${fr(q.years ?? 3)}"></label>${age}
    <label>Ton assiette (cm)<input id="p-plate" type="number" inputmode="numeric" min="15" max="40" placeholder="26" value="${q.plate || ''}"></label>` : `
    <label>Sexe (pour le calcul)<select id="p-sex" required>${opt({ '': 'Choisir', m: 'Homme', f: 'Femme' }, q.sex || '')}</select></label>${age}
    <label>Poids (kg)<input id="p-w" inputmode="decimal" required value="${st.now ? fr(st.now) : ''}"></label><label>Masse grasse (%)<input id="p-bf" inputmode="decimal" placeholder="selon Zepp Life" value="${st.fat ? fr(st.fat) : ''}"></label>`}</div>
    <button class="go">${p ? 'Enregistrer' : 'Créer mon programme'}</button></form>`;
}
function tips(x) { // h : le titre. Seul le premier est visible dans « Jour » : d'abord ce qui demande un geste, à la fin ce qui dure. t : le conseil. go : où agir
  const o = [], add = (h, t, go) => o.push({ h, t, go }), { st, t, L, T } = x, r = st.rate != null && st.w ? st.rate / st.w * 100 : null, did = n => L.some(l => l.d === C.addDays(T, -n));
  if (st.tired.length) add('Signes de fatigue', `${st.tired.join(' et ').replace(/^./, c => c.toUpperCase())}. ${x.prog.deload ? 'Tu es en semaine de décharge : ta séance est déjà légère.' : x.light ? 'Ta séance est allégée d’une série par exercice ; tu peux l’annuler dans « Séance ».' : 'Tu gardes ta séance complète : baisse les charges si ça ne va pas.'}`);
  if (did(1) && did(2) && did(3)) add('Prends un jour de repos', 'Trois jours d’affilée à la salle.');
  else if (x.key === 'Haut' && !x.draft && ui('pick')?.d !== T && L[0]?.d === C.addDays(T, -1) && ['Push', 'Pull'].includes(L[0].name)) add('Fais Haut demain', `${L[0].name === 'Pull' ? 'Ton dos et tes biceps ont' : 'Tes pectoraux et tes triceps ont'} travaillé hier : un jour de repos, et Haut sera meilleur.`); // une semaine commencée par Legs finit par Pull puis Haut
  if (L[0] && x.prog.away >= 14) add('Le cycle repart au début', `${x.prog.away} jours sans séance : semaine 1, plus léger.`);
  const wk = t && lately(x), since = t ? C.gap(x.road.d, T) : 0, now = t ? C.gap(x.p.since, T) : 0; // jours depuis le départ, et depuis que l'app fait perdre, prendre ou garder du poids
  if (t?.goal === 'maintien' && now < 14 && x.road.lost >= 1) add('Objectif atteint', `${fr(x.road.lost)} kg perdus. L’app te fait maintenant garder ce poids. Pour descendre encore, change le poids visé.`, ['corps/objectif', 'Changer d’objectif']);
  if (t && !(t.measured && t.full > 9)) { // dépense mesurée et repas toujours notés : la cible se corrige toute seule
    if (t.goal === 'seche' && now >= 34 && r != null && r < -1) add('Tu perds trop vite', `${fr(-r)} % de ton poids par semaine : tu risques du muscle. Ajoute 150 à 200 kcal par jour.`); // r porte sur 28 jours : plus tôt, il compterait l'eau perdue la première semaine
    if (t.goal === 'seche' && since >= 14 && x.road.lost < (t.tdee - t.kcal) / 1100 * since / 7 * .3) add('Ton poids ne baisse presque pas', `${t.full > 9 ? 'Continue à noter tous tes repas et à te peser' : 'Note tous tes repas pendant trois semaines et pèse-toi souvent'} : l’app recalculera ta cible sur ta vraie dépense.`);
    if (t.goal === 'masse' && r != null && r > .5) add('Tu prends trop vite', 'La part de gras augmente. Enlève 150 kcal par jour.');
  }
  if (t?.goal === 'seche' && wk.n > 3 && wk.p < t.p * .8) add('Pas assez de protéines', `${fr(wk.p, 0)} g par jour en moyenne pour ${t.p} g visés : c’est ce qui garde ton muscle pendant que tu maigris. Ajoute des œufs, un skyr ou une dose de whey.`, ['repas/semaine', 'Voir ma semaine']);
  if (t?.note) add('Pas de déficit', t.note);
  if (st.wd && C.gap(st.wd, T) > (t?.goal === 'seche' ? 6 : 10)) add('Ajoute ta pesée', `La dernière ici date du ${dot(nice(st.wd))} Zepp Life ne l’envoie pas tout seul : une capture de son écran suffit, et tes calories en dépendent.`, ['corps/pesee', 'Ajouter une pesée']);
  if (st.steps == null) add('Importe Santé', 'Tes calories tiendront compte de tes pas réels.', ['reglages/import', 'Importer']);
  else if (C.gap(st.sd, T) > 28) add('Réimporte Santé', `Tes derniers pas connus datent du ${dot(nice(st.sd))} Tes calories en dépendent.`, ['reglages/import', 'Importer']);
  const month = L.filter(l => l.d > C.addDays(T, -28)).length / 4, to = C.clamp(Math.round(month), 3, 5);
  if (L.some(l => l.d <= C.addDays(T, -28)) && month >= 2 && to !== x.p.freq && Math.abs(month - x.p.freq) >= .75) add(`Règle l’app sur ${to} séances`, `Tu en fais ${fr(month)} par semaine en ce moment : tes calories et ton cycle suivront.`, ['reglages/profil', 'Changer']);
  if (st.pulseUp) add('Pouls au repos en hausse', `Il est monté de ${st.pulseUp.by} battements en deux mois environ, à ${st.pulseUp.now}. Dors plus et garde des charges faciles cette semaine. Si ça dure ou si tu te sens mal, vois un médecin.`);
  if (st.comp && st.comp.lean < -1 && t?.goal === 'seche' && C.gap(x.p.since, st.comp.from) >= 7) add('Attention au muscle', `Masse maigre estimée à ${signed(st.comp.lean)} kg en ${st.comp.days} jours : garde les charges lourdes et les protéines hautes.`); // la balance prend l'eau perdue la première semaine pour du muscle
  if (!st.tired.length && st.sleep && st.sleep < 6.5) add('Tu dors peu', `${fr(st.sleep)} h en moyenne. Vise 7 h : le muscle se construit surtout là.`);
  return o;
}

const lately = x => C.review(x.intake, ...SPAN.semaine(0), x.T, x.t.kcal); // la même moyenne que dans « Semaine »
// « Semaine » et « Mois » : span compte les périodes en arrière. La semaine, ce sont 7 jours qui finissent aujourd'hui : elle n'est jamais vide un lundi. Le mois est celui du calendrier, comme ses objectifs
const SPAN = { semaine: n => { const b = C.addDays(today(), -7 * n); return [C.addDays(b, -6), b]; }, mois: n => { const [y, m] = today().split('-'), at = k => new Date(Date.UTC(+y, m - 1 - n + k, 1)).toISOString().slice(0, 10); return [at(0), C.addDays(at(1), -1)]; } };
const long = ([t, p]) => t === 'repas' && SPAN[p] ? p : ''; // « Corps » a aussi sa page « mois »
const spanOf = (k, d) => { let n = 0; while (SPAN[k](n)[0] > d) n++; return n; }, older = (x, k) => Object.keys(x.intake).some(d => d < SPAN[k](span)[0]); // rien de noté avant : on ne remonte pas dans du vide
const spans = on => `<div class="seg three">${[['repas', 'Jour'], ['repas/semaine', 'Semaine'], ['repas/mois', 'Mois']].map(([to, n]) => `<button data-go="${to}" aria-pressed="${to === on}">${n}</button>`).join('')}</div>`;
const short = (d, by) => new Date(d + 'T12:00').toLocaleDateString('fr-FR', by);
function period(x, k) { // une barre par jour, la cible en travers. On touche une barre : le grand chiffre devient celui de ce jour, et mène à ses repas
  if (!x.t) return V.jour(x);
  const [a, b] = SPAN[k](span), r = C.review(x.intake, a, b, x.T, x.t.kcal), one = r.days.find(q => q.d === picked), week = k === 'semaine', full = Math.max(x.t.kcal * 1.12, ...r.days.map(q => q.kcal)), px = v => Math.round(v / full * 136), more = Math.round(r.kcal - x.t.kcal), w = C.balance(x.dd, a, b, x.T), pale = r.days.some(q => q.kcal && !q.on);
  const title = week ? span ? `${a.slice(5, 7) === b.slice(5, 7) ? +a.slice(8) : short(a, { day: 'numeric', month: 'short' })} au ${short(b, { day: 'numeric', month: 'short' })}` : '7 derniers jours' : cap(moon(a)), of = week ? 'Semaine' : 'Mois';
  return `<header>${spans('repas/' + k)}<div class="row between"><h1 class="when">${title}</h1><div class="row">${older(x, k) ? `<button class="ico" data-span="1" aria-label="${of} d’avant">${svg(I.back)}</button>` : ''}${span ? `<button class="ico" data-span="-1" aria-label="${of} d’après">${svg(I.next)}</button>` : ''}</div></div></header>
    <section><div class="mean"><p class="big" id="mean">${one ? one.kcal ? fr(one.kcal, 0) : '–' : r.n ? fr(r.kcal, 0) : '–'}<small>${one ? 'kcal' : 'kcal par jour'}</small></p>${one ? `<button class="txt" data-day="${one.d}">${cap(nice(one.d))}${svg(I.next)}</button>` : `<p>${!r.n ? 'Pas encore de jour noté en entier' : `${Math.abs(more) < 50 ? 'Pile ta cible' : `${fr(Math.abs(more), 0)} de ${more < 0 ? 'moins' : 'plus'} que ta cible`}, sur ${plural(r.n, 'jour')}`}</p>`}</div>
    <div><p class="keys">${r.alcool ? '<span><i></i>Repas</span><span><i class="b"></i>Alcool</span>' : ''}<span><i class="t"></i>Cible ${fr(x.t.kcal, 0)}</span></p>
    <div class="days${week ? '' : ' many'}" id="days">${r.days.map(q => { const d = +q.d.slice(8), now = q.d === x.T, name = week ? short(q.d, { weekday: 'short' }) : d % 7 === 1 ? d : ''; return `<button id="b-${q.d}" data-bar="${q.d}" aria-pressed="${q === one}"${q.on ? '' : ' class="off"'}${q.d > x.T ? ' disabled' : ''} aria-label="${cap(nice(q.d))} : ${q.kcal ? `${fr(q.kcal, 0)} kcal${q.alcool ? `, dont ${fr(q.alcool, 0)} d’alcool` : ''}` : 'rien de noté'}">${week && q.kcal ? `<b>${fr(q.kcal, 0)}</b>` : ''}${q.alcool ? `<i class="b" style="height:${px(q.alcool)}px"></i>` : ''}${q.kcal > q.alcool ? `<i style="height:${px(q.kcal - q.alcool)}px"></i>` : ''}<small${now ? ' class="now"' : ''}>${name}</small></button>`; }).join('')}<hr style="bottom:${px(x.t.kcal) + 26}px"></div></div>
    <div class="rows"><ul class="list"><li><span>Protéines<small>par jour, pour ${x.t.p} g visés</small></span><b>${r.n ? `${fr(r.p, 0)} g` : '–'}</b></li><li><span>Alcool${r.wet ? `<small>en tout, sur ${plural(r.wet, 'jour')}</small>` : ''}</span><b>${r.alcool ? `${fr(r.alcool, 0)} kcal` : 'aucun'}</b></li>${w ? `<li><span>Poids${w.by == null ? '' : `<small>${w.by ? `${signed(w.by)} kg` : 'stable'}</small>`}</span><b>${fr(w.v)} kg</b></li>` : ''}</ul></div>
    ${pale || r.n && r.kcal < x.t.kcal * .75 ? `<p class="mute">${r.n && r.kcal < x.t.kcal * .75 ? 'C’est bien en dessous : mange ta cible, ou vérifie que tout est noté. ' : ''}${pale ? 'Les barres pâles ne comptent pas dans la moyenne : aujourd’hui et les jours à peine notés.' : ''}</p>` : ''}</section>`;
}
const aimFor = (x, kg) => { const way = v => Math.abs(x.st.w - v) <= .5 ? 0 : Math.sign(x.st.w - v); return { kg, d: way(kg) === way(x.road.kg) ? x.road.d : x.T }; }; // changer de sens fait repartir le chemin d'aujourd'hui
function aimed(x, kg) { // ce que donne ce poids visé
  const min = C.lowest(x.p); if (!(kg >= min && kg <= 200)) return `<p class="line">${kg < min ? `${min} kg au minimum pour ta taille` : 'Vérifie ce poids'}</p>`;
  const aim = aimFor(x, kg), t = C.targets({ ...x.p, ...C.phase(aim, x.st) }, x.st, x.intake, x.T), r = C.road(aim, x.st, t, x.T), li = (n, v) => v ? `<li><span>${n}</span><b>${v}</b></li>` : '';
  return `<ul class="list">${t.goal === 'maintien' ? li('Ton poids', 'à garder') : li('Arrivée prévue', r.eta ? cap(month(r.eta)) : r.days > 400 && 'dans plus d’un an') + li('Rythme', `${signed(C.r1(-r.pace))} kg par semaine`) + li('Masse grasse à l’arrivée', x.st.bf && t.goal === 'seche' && `environ ${fr(100 - x.st.w * (100 - x.st.bf) / kg, 0)} %`) + li('Déjà perdu', t.goal === 'seche' && r.lost >= .3 && `${fr(r.lost)} kg`)}${li('Tes calories', `${fr(t.kcal, 0)} par jour`)}</ul>`;
}

/* ---------- Vues : une par onglet, puis ses pages ---------- */
const askCoach = () => sample ? `<div class="card"><h2>L’avis de Claude</h2><button data-a="coach"${busy ? ' disabled' : ''}>${busy ? 'Claude réfléchit…' : 'Lui demander quoi changer'}</button><p class="pre" id="coach">${esc(coach)}</p></div>` : '';
const hero = (body, cls = '') => `<section class="hero${cls}"><svg id="peak"></svg>${body}</section>`;
const step = x => x.goals?.find(q => q.end >= x.T), ahead = x => x.goals?.find(q => q.end >= x.T && !q.done); // l'objectif du mois, et le premier qui reste à atteindre
const togo = (x, q) => `Encore ${fr(Math.max(.1, C.r1(x.st.now - q.kg)))} kg`;
const way = x => { const { left, kg } = x.road, more = { seche: left, masse: -left }[x.t.goal], g = step(x); return more <= 0 ? 'Poids visé atteint' : g && ahead(x) ? g.done ? `<i class="ok">${svg(I.ok)}</i>${goalOf(g.end)} atteint` : `${togo(x, g)} d’ici ${month(g.end)}` : more ? `Encore ${fr(more)} kg${x.t.goal === 'masse' ? ' à prendre' : ''}` : x.t.note ? 'Garde ce poids' : `Objectif : garder ${fr(kg)} kg`; };
// D'où il vient, où il en est, où il va : tout le chemin sur une barre
const trail = x => { const r = x.road; if (!r || x.t.goal === 'maintien' || Math.abs(r.from - r.kg) < 1) return ''; const did = C.r1(r.from - x.st.now), k = (r.from - x.st.now) / (r.from - r.kg), good = did * (r.from - r.kg) > 0; return `<div class="trail"><div class="bar"><i style="width:${C.clamp(k * 100, 0, 100)}%"></i></div><p><span>${fr(r.from)}</span><b${good ? ' class="good"' : ''}>${Math.abs(did) < .1 ? 'Départ' : `${signed(-did)} kg depuis le départ`}</b><span>${fr(r.kg)} kg</span></p></div>`; };
const back = () => from === 'jour' ? ['jour', 'Jour'] : ['corps', 'Corps']; // la pesée et l'objectif s'ouvrent aussi depuis « Jour »
// Une séance passée se corrige : on touche l'exercice, puis la charge ou les répétitions. at : séance, exercice et série
const setsHtml = (id, e, i) => `<ul class="list sets">${e.sets.map((v, j) => { const at = `${esc(id)}|${i}|${j}`; return `<li><span>${j + 1}</span><input id="kg|${at}" data-set="kg|${at}" inputmode="decimal" autocomplete="off" aria-label="Charge, série ${j + 1}" value="${fr(v.kg, 2)}"><small>kg</small><input id="reps|${at}" data-set="reps|${at}" inputmode="numeric" autocomplete="off" aria-label="Répétitions, série ${j + 1}" value="${v.reps}"><small>fois</small><button class="x" data-delset="${at}" aria-label="Enlever la série ${j + 1}">×</button></li>`; }).join('')}</ul><button class="txt" data-addset="${esc(id)}|${i}">Ajouter une série</button>`;
// Un record : jamais une série aussi forte sur cet exercice, séries du jour comprises. top : une charge jamais soulevée, le grand moment. Rien en semaine de décharge, ni la première fois
const sayd = w => ({ kg: C.num(w.kg) || 0, reps: Math.round(C.num(w.reps) || 0) });
function feat(x, e, j, set) {
  if (x.prog.deload) return null; const old = C.hist(x.L, e.name), was = C.record(e.kind, old, set), before = setsOf(e, x.draft?.v || {}).slice(0, j).filter(q => q.ok).map(sayd); if (!was || before.length && !C.record(e.kind, [{ sets: before }], set)) return null;
  return { was, top: set.kg > Math.max(...old.filter(h => !h.deload).flatMap(h => h.sets.map(q => q.kg || 0))) || !set.kg };
}
function cheer(name, set, was) { // le temps d'un souffle, par-dessus l'écran : les boutons dessous restent utilisables
  const e = $('cheer'); e.innerHTML = `<div><svg class="rays" viewBox="-100 -100 200 200" aria-hidden="true">${Array.from({ length: 18 }, (_, i) => `<path d="M0 -${i % 2 ? 70 : 62}V-${i % 2 ? 92 : 78}" transform="rotate(${i * 20})"/>`).join('')}</svg><i>${svg(I.cup1)}</i></div><p>Record</p><b class="num">${load(set)}</b><small>${esc(name)}, avant : ${load(was)}</small>`;
  e.className = ''; void e.offsetWidth; e.className = 'on'; clearTimeout(cheer.t); cheer.t = setTimeout(() => { e.className = ''; e.innerHTML = ''; }, 2400);
}
function mend(id, change) { // change reçoit une copie des exercices, et renvoie ce qui cloche s'il y a lieu
  const { id: k, ...v } = lifts().find(l => l.id === id), ex = structuredClone(v.ex), bad = change(ex); if (!bad) put(mk('lift-', v.d), id, { ...v, ex: ex.filter(e => e.sets.length) }); return bad ? toast(cap(bad)) : () => put(mk('lift-', v.d), id, v);
}
/* ---------- « Jour » : la seule chose à faire maintenant ---------- */
const ASK = ['ce matin', 'ce midi', 'cet après-midi', 'ce soir'], putOff = () => { const q = ui('skip'); return q?.d === today() ? q.a || [] : []; }; // ce qu'il a remis à plus tard aujourd'hui
function lack(x) { // ce qu'il reste à manger aujourd'hui, et les repas où le prendre : jamais un repas noté ni dont l'heure est passée. all : ceux qui se partagent le reste. Un petit-déjeuner ou un déjeuner oublié garde sa part, une collation sautée la laisse au dîner
  const last = Math.max(-1, ...[0, 1, 2, 3].filter(i => noted(x.T, i))), soon = slotOf({ at: Date.now() }), open = [0, 1, 2, 3].filter(i => i > last && i >= soon), all = [0, 1, 2, 3].filter(i => i > last && (i >= soon || i !== 2)), kcal = Math.round(x.t.kcal - x.eaten.kcal);
  if (!open.length && kcal > 150) { open.push(2); all.splice(0, 4, 2); } // tout est noté mais la cible est loin : une collation finit la journée
  return { all, open, i: open[0] === 2 && open[1] && kcal < 250 ? 3 : open[0], kcal, p: Math.round(x.t.p - x.eaten.p) };
}
const three = (x, l, i) => C.options(x.t, likes(x.p), C.dayNum(x.T), turns(), x.eaten, l.all, i); // trois idées pour ce repas, avec ce qu'il reste
const extra = x => { const n = likes(x.p).whey ? 'Whey, protéine en poudre' : ['Skyr nature', 'Fromage blanc 0 %', 'Thon au naturel'].find(n => !x.p.no?.includes(n)), f = n && C.known(n); return f && { ...C.portion(f, f.u?.g || 150), say: { W: 'une dose de whey', S: 'un skyr', F: 'du fromage blanc', T: 'du thon' }[n[0]] }; }; // de quoi finir les protéines pour peu de calories
function moment(x) {
  const h = new Date(), done = x.L.some(l => l.d === x.T), busy = i => shots.some(s => s.busy && !s.weigh && s.d === x.T && s.m === i), l = lack(x);
  return { ...C.moment({ h: h.getHours() + h.getMinutes() / 60, eaten: [0, 1, 2, 3].map(i => noted(x.T, i) || busy(i)), live: !!x.draft, weigh: !x.st.wd || C.gap(x.st.wd, x.T) > 2, train: !done && C.gymDay(x.L, x.p.freq, x.T), start: C.gymHour(x.L), left: l, skip: putOff() }), done, l };
}
function doNow(x) { // une carte, un gros bouton. Tout le reste de « Jour » se lit, sans rien demander
  const m = moment(x), later = (k, t = 'Plus tard') => `<button class="txt" data-skip="${k}">${t}</button>`, box = (title, body, off = '', cls = '') => `<div class="card now${cls}" id="now"><div class="row between"><h2>${title}</h2>${off}</div>${body}</div>`;
  if (m.k === 'resume' || m.k === 'train') {
    const l = x.s.ex, id = here(x), b = l.find(q => q.kind === 'b');
    return `<div class="card now train" id="now">${barbell(b && plan(x, b).kg, '148 0 292 158')}<div><h2>${esc(x.s.name)}</h2><p class="mute">${!x.draft ? `Environ ${x.s.min} min` : id === 'tap' ? 'Il reste le tapis' : `Exercice ${l.findIndex(q => q.id === id) + 1} sur ${l.length}`}</p></div>
      <button class="go" data-go="seance/go">${x.draft ? 'Reprendre' : 'Commencer'}</button>${x.draft ? '' : later('train', 'Pas maintenant')}</div>`;
  }
  if (m.k === 'weigh') return box('Pèse-toi à jeun', `<button class="go" data-go="corps/pesee">Noter mon poids</button>`, later('weigh'));
  if (m.k === 'meal' && m.early) return box(`${MEAL[m.m]}\u00a0: ${m.l.p > 0 ? `encore ${m.l.p}\u00a0g de protéines` : `encore ${fr(m.l.kcal, 0)}\u00a0kcal`}`, `<button class="go" data-idea="${m.m}">3 idées ${m.m === 3 ? 'de dîner' : m.m === 2 ? 'de collation' : 'de déjeuner'}</button>${quick(true)}`, later('m' + m.m));
  if (m.k === 'meal' || m.k === 'missed') return box(`Qu’as-tu mangé ${ASK[m.m]}\u00a0?`, `${again(m.m, x.T, 1).map(q => same(q, m.m)).join('')}${quick(false, m.m)}`, later('m' + m.m, m.k === 'missed' ? 'Passer' : 'Plus tard'));
  const q = m.top && extra(x); // tout est noté : de quoi finir les protéines, ou rien
  return q ? box(`Encore ${m.l.p}\u00a0g de protéines`, `<button class="go" data-top="1">J’ai pris ${q.say}</button>`, later('top')) : box(`<i class="tick">${svg(I.ok)}</i>${m.done ? 'Séance faite' : 'Tout est à jour'}`, `<p class="mute">Prochaine séance\u00a0: ${esc(x.s.name)}</p>`);
}
const newRecap = x => { const from = C.addDays(C.monday(x.T), -7); return C.gap(C.monday(x.T), x.T) < 3 && ui('seen')?.w !== from && recap(x, 1).any; }; // du lundi au mercredi, le bilan de la semaine finie attend d'être lu
const recap = (x, n) => C.recap(x.dd, x.intake, x.L, x.t, x.p.freq, C.addDays(C.monday(x.T), -7 * n), x.T);
// Le raccourci signé, rangé dans le dépôt : l'iPhone l'ouvre directement dans l'app Raccourcis
const SHORTCUT = 'https://github.com/kais1212/kais1212/raw/claude/dazzling-brown-o0uckz/raccourci/Sante%20Coach.shortcut';
const V = {
  jour(x) {
    if (!x.p && loading) return hero('<h1>Chargement de tes données…</h1>', ' talk');
    if (!x.p) return `${hero(`<h1>Ton programme part de tes données</h1><p>Importe Santé : tes séances et tes calories se règlent toutes seules.</p>${late ? '' : '<button class="go" data-go="reglages/import">Importer Santé ou Zepp Life</button>'}`, ' talk')}
      <section>${late ? '<h2>Connexion lente</h2><p>Ton programme va apparaître ici tout seul dès que la connexion revient.</p>' : `<h2>Ou remplis ces cases</h2>${profileForm(null, x.st)}`}</section>`;
    const tip = x.t && newRecap(x) ? ['corps/bilan', 'Ton bilan de la semaine'] : tips(x).slice(0, 1).map(q => ['jour/conseils', q.h])[0], gear = `<a class="ico" href="#reglages" aria-label="Réglages">${svg(I.gear)}</a>`;
    if (!x.t) return `${hero(`<div class="row between"><h1>Il manque ton poids</h1>${gear}</div><p>Sans pesée, pas de calcul de calories.</p><button class="go" data-go="corps/pesee">Ajouter une pesée</button>`, ' talk')}<section><button data-go="seance">Séance : ${esc(x.s.name)}</button></section>`;
    const card = doNow(x);
    return `${hero(`<div class="row between"><h1>${fr(x.st.now)}<small>kg</small></h1><div class="row"><a class="ico" href="#corps/pesee" aria-label="Ajouter une pesée">${svg(I.plus)}</a>${gear}</div></div><p><a href="#corps/${x.goals ? 'mois' : 'objectif'}">${way(x)}</a></p>${tip ? `<a class="tip" href="#${tip[0]}">${tip[1]}${svg(I.next)}</a>` : ''}`)}
      <section><div id="shots">${cards(false, 18e5)}</div>${card}
      <div class="rows sum"><div class="line"><a class="food" href="#repas" aria-label="Repas du jour">${left(x.t, x.eaten, /data-idea|data-top/.test(card))}</a>${/data-go="repas\/noter"/.test(card) ? '' : `<button class="ico" data-go="repas/noter" aria-label="Noter un repas">${svg(I.plus)}</button>`}</div>
      <a class="line" href="#seance" aria-label="${plural(x.week.done, 'séance')} sur ${x.week.goal} cette semaine${kept7(x.week) && ', ' + kept7(x.week)}">${seven(x.week)}<small><b>${x.week.done} sur ${x.week.goal}</b>${kept7(x.week)}</small></a></div></section>`;
  },
  'jour/conseils'(x) {
    const l = tips(x);
    return `${head('Conseils', 'jour', 'Jour')}<section class="tips">${l.map(q => `<div class="card"><h2>${q.h}</h2><p>${esc(q.t)}</p>${q.go ? `<button data-go="${q.go[0]}">${q.go[1]}</button>` : ''}</div>`).join('') || '<p>Rien à signaler.</p>'}
      ${askCoach()}
      <p class="mute">Ces calculs sont des estimations, pas un avis médical. En cas de maladie, de blessure ou de trouble alimentaire, vois un professionnel avant de suivre le régime.</p></section>`;
  },

  seance(x) { // la liste du jour. La séance elle-même se fait un exercice à la fois, dans #seance/go
    const s = x.s, v = x.draft?.v || {}, b = s.ex.find(q => q.kind === 'b'), kg = e => { const n = plan(x, e); return n.kg ? `${fr(n.kg, 2)} kg` : ''; };
    const row = (id, k, name, ok, value) => `<button class="line${ok ? ' did' : ''}" data-at="${id}">${pic(name, k, ok)}<span>${esc(name)}</span><small>${ok ? 'fait' : value}</small>${svg(I.next)}</button>`;
    return `<section class="hero bench"><div class="row between"><h1>${esc(s.name)}</h1><label class="pick">Changer<select id="pick" aria-label="Changer de séance">${opt(Object.fromEntries(x.prog.sessions.map(q => [q.name, q.name])), x.key)}</select></label></div><p>${x.extra ? 'Séance en plus, environ' : 'Environ'} ${s.min} min</p>${barbell(b && plan(x, b).kg)}</section>
      <section><button class="go" data-go="seance/go">${x.draft ? 'Reprendre' : 'Commencer'}</button>
      ${x.draft && x.sd !== x.T ? `<p>Séance commencée le ${dot(nice(x.sd))}</p><button data-a="now">La passer à aujourd’hui</button>` : ''}
      <div class="rows">${s.ex.map(e => { const n = setsOf(e, v).filter(q => q.ok).length; return row(e.id, e.kind, e.name, n >= e.sets, n ? `${n} sur ${e.sets}` : kg(e)); }).join('')}${row('tap', 'tap', 'Tapis', false, walked(v) + ' min')}</div>
      ${x.draft ? '<button data-at="tap">Terminer la séance</button><button class="txt" data-a="clear">Effacer la saisie</button>' : ''}
      <div class="rows"><label class="line"><span>Petite forme<small>Une série de moins, pas de hausse</small></span><input type="checkbox" id="low"${x.light ? ' checked' : ''}></label>${link('seance/programme', 'Programme')}${link('seance/historique', 'Séances passées')}</div></section>${rest()}`;
  },
  'seance/go'(x) {
    const s = x.s, v = x.draft?.v || {}, l = s.ex, id = here(x), i = l.findIndex(e => e.id === id), e = l[i]; preload([...l.map(e => e.name), 'Tapis']); // records : la meilleure série du jour, si elle bat toutes celles d'avant
    const top = `<header><div class="bar0"><a class="back" href="#seance" aria-label="Quitter, sans rien perdre">${svg(I.back)}</a><div class="steps" aria-hidden="true">${[...l.map(e => [e.id, ended(e, v)]), ['tap']].map(([k, ok]) => `<i class="${k === id ? 'on' : ok ? 'ok' : ''}"></i>`).join('')}</div><small>${e ? `${i + 1} sur ${l.length}` : 'Fin'}</small></div>`;
    if (!e) { // la fin : les minutes de tapis, 0 s'il n'en fait pas, et un toucher pour enregistrer
      const todo = l.filter(e => !ended(e, v));
      return `${top}<h1>Tapis</h1><p>Combien de minutes ?</p></header><section id="ex-tap">${view('Tapis', 'tap', BELT)}
        <div class="act">${stepper('reps-tap', 'tap', 'reps', v.tap?.reps, C.RUN, 5, 'minutes', 'Minutes de tapis')}<button class="go" data-a="savelift">Terminer la séance</button></div>
        ${todo.length ? `<div class="rows"><button class="line" data-a="back"><span>${todo.length > 1 ? `${todo.length} exercices pas finis` : `Pas fini : ${esc(todo[0].name)}`}</span>${svg(I.next)}</button></div>` : ''}
        <label class="pick">Séance du ${nice(x.sd)}<input type="date" id="sdate" aria-label="Date de la séance" value="${esc(x.sd)}" min="${C.addDays(x.T, -730)}" max="${x.T}"></label></section>${rest()}`;
    }
    const n = plan(x, e), q = setsOf(e, v), j = fix?.startsWith(e.id + '-') ? +fix.split('-')[1] : q.findIndex(q => !q.ok), k = `${e.id}-${j}`, fixing = j >= 0 && q[j]?.ok, kg = usual(v, e, n.kg, j), body = e.kind === 'c', any = q.some(q => q.ok), last = !later(x, e.id);
    const up = e.warm && !x.prog.deload && !any ? C.warmup(e, n.kg) : [], old = C.hist(x.L, e.name)[0], hint = /réserve|échec|Décharge/.test(n.why) ? '' : ` Garde ${plural(e.rir, 'répétition')} en réserve.`, art = tool(e, j < 0 ? usual(v, e, n.kg, e.sets) : C.num(q[j]?.kg) ?? kg);
    const best = q.findIndex((w, m) => w.ok && feat(x, e, m, sayd(w)) && !q.some((o, n) => n > m && o.ok && feat(x, e, n, sayd(o))));
    const why = body || kg || C.num(q[j]?.kg) ? n.why : n.why.replace('prends une charge', 'touche le 0 et tape une charge');
    const near = any || last, leave = `<button class="txt" data-a="next">${last ? 'Terminer la séance' : any ? 'Passer à la suite' : 'Plus tard'}</button>`; // s'arrêter avant la fin : juste sous « Série faite », sinon la liste des séries le pousse hors de l'écran
    return `${top}<h1>${esc(e.name)}</h1><p>${esc(why)}.${hint}</p></header><section id="ex-${e.id}">${view(e.name, e.kind, art)}${C.HOW[e.name] && !any ? `<p class="pose">${C.HOW[e.name]}</p>` : ''}
      ${j < 0 ? '<button class="go" data-a="next">Exercice suivant</button>' : `<div class="act"><h2>${fixing ? `Corriger la série ${j + 1}` : `Série ${j + 1} sur ${e.sets}`}</h2>
      ${stepper('kg-' + k, k, 'kg', q[j]?.kg, fr(kg || 0, 2), 1, body ? 'kg de lest' : e.kind === 'b' ? 'kg, barre comprise' : 'kg', `${body ? 'Lest en kilos' : e.kind === 'b' ? 'Kilos, barre comprise' : 'Kilos'}, série ${j + 1}`, kg || body ? '' : e.kind === 'b' ? 20 : C.step(e, 0, []))}${stepper('reps-' + k, k, 'reps', q[j]?.reps, n.reps, 1, 'répétitions', `Répétitions, série ${j + 1}`)}
      ${fixing ? `<button class="go" data-a="fixed">C’est bon</button><button class="txt" data-undone="${k}">Enlever cette série</button>` : `<button class="go" id="ok-${k}" data-done="${k}" data-kg="${kg ?? ''}" data-reps="${n.reps}" data-rest="${e.rest}">Série faite</button>${near ? leave : ''}`}</div>`}
      ${any ? `<div class="rows">${q.map((w, m) => w.ok && !(fixing && m === j) ? ((rec = m === best) => `<button class="line" data-fix="${e.id}-${m}" aria-label="Corriger la série ${m + 1}"><i class="ok">${svg(I.ok)}</i><span>${C.num(w.kg) ? `${fr(C.num(w.kg), 2)} kg × ` : ''}${fr(C.num(w.reps), 0)}${C.num(w.kg) ? '' : ' rép.'}</span><small${rec ? ' class="rec"' : ''}>${rec ? `${svg(I.cup1)}record` : `série ${m + 1}`}</small></button>`)() : '').join('')}</div>` : ''}
      ${up.length ? `<p class="mute">Échauffement : ${show(up)}</p>` : ''}${old ? `<p class="mute">Dernière fois : ${show(old.sets)}</p>` : ''}
      ${fixing ? '' : `<div class="row between">${e.alts.length + e.more.length > 1 ? `<label class="pick">Remplacer<select id="alt-${e.id}" data-alt="${e.id}" aria-label="Remplacer cet exercice">${group('Même muscle', e.alts, e.name)}${e.more.length ? group('Autre muscle', e.more, e.name) : ''}${any ? group('Déjà dans la séance', l.filter(o => o !== e).map(o => o.name)) : ''}</select></label>` : ''}${j < 0 || near ? '' : leave}</div>`}</section>${rest()}`;
  },
  'seance/bilan'(x) { // juste après « Terminer la séance » : ce qu'elle a donné, en un écran
    const l = x.L.find(q => q.id === saved) || x.L[0]; if (!l) return V.seance(x);
    const o = C.outcome(l, x.L), n = o.pr.length, cell = (v, w) => `<div><b class="num" data-up="${v}">${fr(v, 0)}</b><small>${w}</small></div>`;
    return `<header class="end"><i class="medal${n ? ' won' : ''}">${svg(n ? I.cup1 : I.ok)}</i><h1>${n ? `${n > 1 ? n + ' records' : 'Un record'} battu${n > 1 ? 's' : ''}` : 'Séance faite'}</h1><p class="mute">${esc(l.name)}, ${nice(l.d)}</p></header><section>
      <div class="stats">${cell(o.kg, `kg soulevés${o.more > 0 ? `, <b class="good">+${fr(o.more, 0)}</b>` : ''}`)}${cell(o.sets, o.sets > 1 ? 'séries' : 'série')}${l.dur ? cell(l.dur, 'minutes') : l.run ? cell(l.run.min, 'min de tapis') : ''}</div>
      ${n ? `<div class="rows"><ul class="list prs">${o.pr.slice(0, 3).map(q => `<li><i class="cup">${svg(I.cup1)}</i><span>${esc(q.n)}<small>avant : ${load(q.was)}</small></span><b>${load(q.set)}</b></li>`).join('')}</ul></div>` : ''}
      <div class="rows sum"><div class="line">${seven(x.week)}<small><b>${x.week.done} sur ${x.week.goal}</b>${kept7(x.week)}</small></div></div>
      <button class="go" data-go="jour">Terminé</button></section>`;
  },
  'seance/programme'(x) {
    const P = x.prog, most = Math.max(...P.weeks.map(w => w.sets));
    return `${head('Programme', 'seance', 'Séance')}<section><div class="card"><div class="weeks" aria-hidden="true">${P.weeks.map((w, i) => { const h = Math.round(w.sets / most * 90); return `<div${i === P.week ? ' class="on"' : ''}><i style="height:${h}px;margin-top:${90 - h}px"></i>${i + 1}</div>`; }).join('')}</div>
      <p><b>Semaine ${P.week + 1} sur 5, ${P.phase.toLowerCase()}.</b> ${P.deload ? 'Moins de séries et des charges allégées : ton corps récupère.' : `Garde ${P.reserve} répétition${P.reserve > 1 ? 's' : ''} en réserve : pose la barre quand tu pourrais encore en faire ${P.reserve}.`}</p></div>
      <div class="rows">${P.sessions.map((q, i) => fold('prog-' + i, q.name + (i > 2 ? `, ${i + 1}e jour` : ''), `<ul class="list">${q.ex.map(e => `<li>${pic(e.name, e.kind, false, true)}<span>${esc(e.name)}</span><small>${e.sets} × ${e.lo} à ${e.hi}</small></li>`).join('')}<li>${pic('Tapis', 'tap', false, true)}<span>Tapis</span><small>${C.RUN} min</small></li></ul>`, q.min + ' min')).join('')}
      ${fold('volume', 'Séries par muscle', `<div class="macros">${Object.entries(P.volume).sort((a, b) => b[1] - a[1]).map(([g, n]) => `<div class="macro"><span>${g}</span><small>${fr(n)}</small>${bar(n / 20)}</div>`).join('')}</div><p class="mute">Par semaine. Un développé compte aussi pour moitié pour les triceps, un tirage pour les biceps, un squat pour les fessiers.</p>`)}</div>
      <p class="mute">Dessins : <a href="https://repdb.co" target="_blank" rel="noopener">Exercise data by RepDB (repdb.co)</a></p></section>`;
  },
  'seance/historique': x => `${head('Séances passées', 'seance', 'Séance')}<section>${x.L.length ? `<div class="rows">${x.L.slice(0, 30).map(l => fold('l-' + esc(l.id), cap(nice(l.d)), `<div class="past">${l.ex.map((e, i) => fold(`e-${esc(l.id)}-${i}`, esc(e.n), setsHtml(l.id, e, i), show(e.sets))).join('')}</div><ul class="list"><li><span>Tapis</span><input id="run-${esc(l.id)}" data-run="${esc(l.id)}" inputmode="numeric" autocomplete="off" aria-label="Minutes de tapis" value="${l.run?.min || 0}"><small>min</small></li></ul><button class="txt" data-dell="${esc(l.id)}">Supprimer cette séance</button>`, esc(l.name))).join('')}</div>` : '<p>Ta première séance terminée apparaîtra ici.</p>'}</section>`,

  repas(x) {
    if (!x.t) return V.jour(x);
    const d = foodDay || x.T, now = d === x.T, e = C.total(mealsOf(d)), more = x.t.kcal - e.kcal, l = now && lack(x), i = l && l.i;
    const kcal = l => l.length ? `${fr(C.total(l).kcal, 0)} kcal` : '';
    return `<header><div class="row between"><h1><label class="day">${now ? 'Aujourd’hui' : cap(nice(d))}${svg(I.down)}<input type="date" id="fday" aria-label="Jour affiché" value="${d}" min="${C.addDays(x.T, -730)}" max="${x.T}"></label></h1><div class="row"><button class="ico" data-day="${C.addDays(d, -1)}" aria-label="Jour d’avant">${svg(I.back)}</button>${now ? '' : `<button class="ico" data-day="${C.addDays(d, 1)}" aria-label="Jour d’après">${svg(I.next)}</button>`}<button class="ico" data-go="repas/semaine" aria-label="Semaine et mois">${svg(I.bars)}</button></div></div></header>
      <section><div class="plate">${dial(e.kcal / x.t.kcal, `<b class="num" id="kcal">${fr(now ? Math.abs(more) : e.kcal, 0)}</b><small>${!now ? 'kcal' : more < 0 ? 'kcal<br>en trop' : 'kcal<br>restantes'}</small>`)}${macros(e, x.t)}</div>
      ${quick()}<div id="shots">${cards()}</div>
      ${i != null && l.kcal > 150 ? `<button class="need" data-idea="${i}"><span>${l.p > 0 ? `Il te manque ${l.p}\u00a0g de protéines` : `Il te reste ${fr(l.kcal, 0)}\u00a0kcal`}<small>Voici 3 ${['petits-déjeuners', 'déjeuners', 'collations', 'dîners'][i]}</small></span>${svg(I.next)}</button>` : ''}
      <div class="rows">${MEAL.map((name, i) => { const l = eats(d, i), old = l.length ? [] : again(i, d); return fold('m-' + i, name, sips(l, i) + old.map(q => same(q, i)).join('') + `<button data-else="${i}">${l.length ? 'Ajouter autre chose' : old.length ? 'Autre chose' : 'Noter ce repas'}</button>`, kcal(l) || '–', I.meal[i]); }).join('')}
      <div><div class="tiles">${[['Alcool', I.glass], ['Café', I.cup], ['Shaker', I.shake]].map(([name, icon], j) => `<button data-tile="${j + 4}" aria-expanded="${opened.has('m-' + (j + 4))}" aria-controls="m-${j + 4}">${svg(icon)}<span>${name}<small>${kcal(eats(d, j + 4))}</small></span></button>`).join('')}</div>${[4, 5, 6].filter(i => opened.has('m-' + i)).map(i => `<div class="tray0" id="m-${i}">${sips(eats(d, i), i)}</div>`).join('')}</div></div>
      <div class="rows">${link('repas/semaine', 'Semaine et mois')}${link('repas/menu', 'Idées et courses')}${link('repas/cible', AIM[x.t.goal], `${fr(x.t.kcal, 0)} kcal`)}</div></section>`;
  },
  'repas/semaine': x => period(x, 'semaine'), 'repas/mois': x => period(x, 'mois'),
  'repas/noter'(x) {
    if (!x.t) return V.jour(x);
    const { sets, dishes, recent } = habits();
    if (food) return `<header><button class="back" data-a="nofood">${svg(I.back)}Chercher</button><h1>${esc(food.n)}</h1></header><section>${foodForm()}</section>`;
    return `${head(`Qu’as-tu mangé${foodMeal == null ? '' : `${foodMeal === 2 ? ' à la ' : ' au '}${MEAL[foodMeal].toLowerCase()}`}${foodDay ? `${foodMeal == null ? '' : ','} ${nice(foodDay)}` : ''} ?`, 'repas', 'Repas')}<section>${sample !== null ? `<form id="fai"><label for="ai-t">Touche le micro en bas à droite du clavier et parle.${canImg ? '<br>Une capture\u00a0? Ajoute-la avec «\u00a0Photo\u00a0».' : ''}</label><textarea id="ai-t" rows="3" aria-label="Ce que tu as mangé" placeholder="${['4 biscuits et 2 cafés avec un sucre', 'Un couscous au poulet et un yaourt', 'Un shaker de whey et une banane', 'Une omelette et une salade'][foodMeal] || (foodDay ? 'Le matin deux œufs et un café, à midi la salade de l’image avec du poulet en plus' : 'Ce matin deux œufs et un café, à midi la salade de l’image avec du poulet en plus')}">${esc(unsent())}</textarea><div id="joint">${trayHtml()}</div></form><h2>Ou cherche un aliment</h2>` : ''}
      <form id="ffind"><input id="f-n" aria-label="Aliment" autocomplete="off" autocapitalize="none" enterkeyhint="search" placeholder="riz, œufs, skyr"></form><div class="rows" id="sug"></div>
      ${recent.length || dishes.length ? `<h2>Comme d’habitude</h2><div class="rows">${dishes.map(k => { const l = sets[k]; return `<button class="line" data-same="${k}"><span>${esc(named(l))}<small>${MEAL[k.slice(10)]}, ${nice(k.slice(0, 10))}</small></span><small>${fr(C.total(l).kcal, 0)} kcal</small>${svg(I.plus)}</button>`; }).join('')}${recent.map(q => `<button class="line" data-again="${esc(q.n)}"><span>${esc(q.n)}</span><small>${q.g ? C.units(q.n, q.g) || q.g + ' g' : ''}</small>${svg(I.plus)}</button>`).join('')}</div>` : ''}</section>`;
  },
  'repas/menu'(x) {
    if (!x.t) return V.jour(x);
    const l = lack(x), i = l.open.includes(plan3) ? plan3 : l.i, names = q => `${q.name}<small>${esc(q.items.map(f => plain(f.n)).join(', '))}</small>`, one = q => q.items.map((f, j) => { const n = plain(f.n); return `${j ? n[0].toLowerCase() + n.slice(1) : n}\u00a0<small>${C.units(f.n, f.g) || f.g + '\u00a0g'}</small>`; }).join(', ');
    const full = i == null || l.kcal <= 150, list = full ? [] : three(x, l, i), title = full ? l.kcal < -50 ? 'Cible dépassée' : 'Tu as assez mangé' : l.p > 0 ? `Il te manque ${l.p}\u00a0g de protéines` : `Il te reste ${fr(l.kcal, 0)}\u00a0kcal`;
    return `${head(title, 'repas', 'Repas').replace('</header>', full ? '</header>' : `<p class="mute">${l.p > 0 ? `et ${fr(l.kcal, 0)}\u00a0kcal` : 'protéines atteintes'} pour ${l.open.length > 1 ? 'le reste de la journée' : ASK[i]}. Voici ${list.length} ${['petits-déjeuners', 'déjeuners', 'collations', 'dîners'][i]}.</p></header>`)}<section>${full ? '' : `${l.open.length > 1 ? `<div class="seg fit">${l.open.map(k => `<button data-idea="${k}" aria-pressed="${k === i}">${MEAL[k]}</button>`).join('')}</div>` : ''}
      ${list.map(q => `<div class="card idea"><p>${one(q)}</p><div class="row between"><b>${fr(q.total.p, 0)}\u00a0g <small>de protéines, ${fr(q.total.kcal, 0)}\u00a0kcal</small></b><button data-ate="${i}|${q.s}">J’ai mangé ça</button></div></div>`).join('')}<button class="txt" data-shift="${i}">${svg(I.redo)}Trois autres idées</button>`}
      <div class="rows">${fold('tom', 'Demain', `<div class="sub">${C.menu(x.t, likes(x.p), C.dayNum(x.T) + 1, turns()).map(q => fold('n-' + q.i, names(q), dish(q), `${fr(q.total.kcal, 0)} kcal`, I.meal[q.i])).join('')}</div>`)}${fold('shop', 'Courses pour 7 jours', shopHtml(x))}</div>
      ${x.p.no?.length ? `<div class="row between"><h2>Retirés de tes idées</h2>${x.p.no.length > 1 ? '<button class="txt" data-a="allback">Tout remettre</button>' : ''}</div><div class="rows">${x.p.no.map(n => `<button class="line" data-back="${esc(n)}"><span>${esc(n)}</span><small>Remettre</small></button>`).join('')}</div>` : ''}</section>`;
  },
  'repas/cible'(x) {
    const t = x.t; if (!t) return V.jour(x);
    return `${head('Ma cible', 'repas', 'Repas')}<section><p class="big">${fr(t.kcal, 0)}<small>kcal par jour</small></p>
      <div class="rows"><ul class="list"><li><span>Protéines</span><b>${t.p} g</b></li><li><span>Glucides</span><b>${t.c} g</b></li><li><span>Lipides</span><b>${t.f} g</b></li><li><span>Ta dépense, ${t.measured ? 'mesurée' : 'estimée'}</span><b>${fr(t.tdee, 0)} kcal</b></li></ul></div>
      <div class="rows">${link('corps/objectif', GOAL[t.goal], fr(x.road.kg) + ' kg')}</div>
      <p class="mute">${t.measured ? 'Mesurée d’après tes repas et ton poids, et recalculée chaque lundi.' : `L’app mesurera ta vraie dépense après environ trois semaines de repas notés en entier (${plural(t.full, 'jour')} pour l’instant) et au moins deux pesées par semaine.`}</p></section>`;
  },

  corps(x) {
    const [v, how] = level(x, metric), side = Object.keys(UNIT).slice(3), other = side.includes(metric);
    return `<header><h1 class="big" id="lv">${v}</h1><p class="mute" id="lh">${how}</p></header>
      <section>${metric === 'w' ? trail(x) : ''}<div class="seg">${['w', 'bf', 'mm'].map(k => `<button data-metric="${k}" aria-pressed="${metric === k}">${UNIT[k][0]}</button>`).join('')}<label class="pick${other ? ' on' : ''}">${other ? UNIT[metric][0] : 'Autre'}<select id="metric" aria-label="Autre mesure">${other ? '' : '<option value="" disabled selected>Choisir</option>'}${opt(Object.fromEntries(side.map(k => [k, UNIT[k][0]])), metric)}</select></label></div>
      <svg class="chart" id="chart" role="img" aria-label="${UNIT[metric][0]}, 90 derniers jours"></svg><button class="go" data-go="corps/pesee">Ajouter une pesée</button><div class="rows">${x.t ? link('corps/bilan', 'Bilan de la semaine', `${x.week.done} sur ${x.week.goal} séances`) : ''}${x.goals ? link('corps/mois', 'Mes objectifs', `${fr((ahead(x) || step(x)).kg)} kg ${month((ahead(x) || step(x)).end)}`) : x.t ? link('corps/objectif', 'Objectif', `${fr(x.road.kg)} kg${x.road.eta ? ', ' + month(x.road.eta) : ''}`) : ''}${vital(x).length ? link('corps/sante', 'Pas, sommeil, pouls') : ''}${link('corps/force', 'Ma force')}</div></section>`;
  },
  'corps/sante'(x) { // la dernière valeur de chacun, et sa moyenne
    const l = vital(x), when = (k, d) => k === 'sleep' && d === x.T ? 'cette nuit' : d === x.T ? 'aujourd’hui' : d === C.addDays(x.T, -1) ? 'hier' : nice(d);
    return `${head('Pas, sommeil, pouls', 'corps', 'Corps')}<section>${l.map(q => `<div class="card vital"><i>${svg(I[q.k])}</i><div><b class="num">${fr(q.v, q.k === 'sleep' ? 1 : 0)}<small>${VITAL[q.k][0]}</small></b><small>${VITAL[q.k][1]}, ${when(q.k, q.d)}</small></div><p><b>${fr(q.mean, q.k === 'sleep' ? 1 : 0)}</b><small>en moyenne</small></p></div>`).join('') || '<p>Pas encore de mesure.</p>'}</section>`;
  },
  'corps/bilan'(x) { // une semaine, du lundi au dimanche : quatre pastilles, et une seule chose à changer
    if (!x.t) return V.jour(x);
    const n = week ?? (C.gap(C.monday(x.T), x.T) < 3 && recap(x, 1).any ? 1 : 0), r = recap(x, n), l = x.L.find(l => l.d < r.from) || Object.keys(x.intake).some(d => d < r.from), big = r.pr[0], w = r.w; week = n;
    const pill = (ok, icon, v, name) => `<div class="${ok ? 'yes' : ok == null ? 'none' : ''}"><i>${svg(ok ? I.ok : icon)}</i><b>${v}</b><small>${name}</small></div>`, more = Math.round(r.kcal - x.t.kcal);
    const say = { note: ['Note tes repas', 'Il en faut trois jours complets pour un bilan juste.'], eat: ['Mange ta cible', `${fr(x.t.kcal, 0)} kcal par jour. En dessous, tu perds du muscle.`], p: [`${x.t.p} g de protéines par jour`, `Tu en ${n ? 'étais' : 'es'} à ${fr(r.p, 0)} g. ${x.t.p - r.p > 45 ? 'Double la viande, le poisson ou les œufs au repas où il y en a le moins.' : 'Un skyr et une dose de whey suffisent presque.'}`], drink: ['Un peu moins d’alcool', `Il a pesé ${fr(r.alcool, 0)} kcal : c’est lui qui dépasse ta cible, pas tes repas.`], less: [`${fr(x.t.kcal, 0)} kcal par jour`, `Tu ${n ? 'étais' : 'es'} ${fr(more, 0)} au-dessus. Commence par les portions du soir.`], lift: [`${x.p.freq} séances`, `Tu en as fait ${r.lifts}. Même courte, elle compte.`], go: ['Continue comme ça', 'Rien à changer.'] }[r.focus];
    return `<header id="wk"><a class="back" href="#corps">${svg(I.back)}Corps</a><div class="row between"><h1>${n ? n === 1 ? 'Semaine dernière' : `${+r.from.slice(8)} au ${short(r.to, { day: 'numeric', month: 'short' })}` : 'Cette semaine'}</h1><div class="row">${l ? `<button class="ico" data-week="1" aria-label="Semaine d’avant">${svg(I.back)}</button>` : ''}${n ? `<button class="ico" data-week="-1" aria-label="Semaine d’après">${svg(I.next)}</button>` : ''}</div></div></header>
      <section><div class="card pills">${pill(r.ok.lift, I.b, `${r.lifts} sur ${r.goal}`, 'séances')}${pill(r.ok.w, TABS[3][2], w ? w.by == null ? fr(w.v) : w.by ? signed(w.by) : '=' : '–', 'kg')}${pill(r.ok.kcal, I.fire, r.n ? fr(r.kcal, 0) : '–', 'kcal par jour')}${pill(r.ok.p, I.egg, r.n ? fr(r.p, 0) + ' g' : '–', 'protéines')}</div>
      <div class="card aimnext"><small>${n > 1 ? 'Ce qui comptait' : n ? 'Cette semaine, une seule chose' : 'La seule chose à viser'}</small><h2>${say[0]}</h2><p>${say[1]}</p></div>
      ${big ? `<div class="rows"><ul class="list prs">${r.pr.slice(0, 3).map(q => `<li><i class="cup">${svg(I.cup1)}</i><span>${esc(q.n)}</span><b>${load(q.set)}</b></li>`).join('')}</ul></div>` : ''}
      ${askCoach()}</section>`;
  },
  'corps/pesee'(x) { // la dernière pesée est déjà là : il reste à l'ajuster
    const weigh = Object.keys(x.dd).filter(d => x.dd[d].w || x.dd[d].bf || x.dd[d].mm).sort().reverse(), out = C.odd(x.dd, C.addDays(x.T, -100), x.T), d = weighDay && weighDay < x.T ? weighDay : x.T, near = weigh.filter(k => k <= d && !out.has(k)), at = k => x.dd[d]?.[k] ?? x.dd[near.find(q => x.dd[q][k])]?.[k];
    const sent = shots.filter(s => s.weigh && alive(s)), form = !sent.length || sent.some(s => !s.busy && !s.ids);
    return `${head('Ta pesée', ...back())}<section><div id="shots" class="only">${cards(true)}</div>${form ? `<form id="fbody"><div class="act">${stepper('b-w', '', '', '', at('w') ? fr(at('w')) : '0', .1, 'kg', 'Poids en kilos', at('w') ? '' : 80)}
      <label class="pick">${d === x.T ? 'Aujourd’hui' : cap(nice(d))}<input type="date" id="b-d" aria-label="Date de la pesée" min="${C.addDays(x.T, -730)}" max="${x.T}" value="${d}"></label>
      ${fold('fat', 'Masse grasse et muscle', `<div class="fields"><label>Masse grasse (%)<input id="b-bf" inputmode="decimal" autocomplete="off" placeholder="${at('bf') ? fr(at('bf')) : ''}"></label><label>Muscle (kg)<input id="b-mm" inputmode="decimal" autocomplete="off" placeholder="${at('mm') ? fr(at('mm')) : ''}"></label></div>`)}<button class="go">Enregistrer</button></div></form>
      ${sample !== null && canImg ? `<button data-a="scale">${svg(I.pic)}Capture de Zepp Life</button>` : ''}
      <p class="mute">Le matin à jeun, c’est plus régulier : la balance varie avec l’eau du corps.</p>` : ''}
      ${weigh.length ? `<div class="rows">${fold('weigh', 'Dernières pesées', `<ul class="list">${weigh.slice(0, 12).map(d => { const q = x.dd[d]; return `<li><span>${nice(d)}<small>${[q.w && fr(q.w) + ' kg', fatty(q), out.has(d) && 'ignorée : trop loin des autres'].filter(Boolean).join(', ')}</small></span><button class="x" data-delw="${esc(d)}" aria-label="Supprimer la pesée du ${nice(d)}">×</button></li>`; }).join('')}</ul>`)}</div>` : ''}</section>`;
  },
  'corps/mois'(x) { // l'objectif du mois en grand, puis tout le chemin : les mois passés, ceux qui viennent, le poids visé
    if (!x.goals) return V['corps/objectif'](x);
    const g = step(x), l = x.goals.filter(q => q !== g && (q.kg > x.road.kg || q.end < x.T)), past = q => q.end < x.T;
    return `${head('Mes objectifs', ...back())}<section><div class="card${g.done ? ' won' : ''}"><p class="big">${fr(g.kg)}<small>kg ${month(g.end)}</small></p><p>${g.done ? `Atteint le ${nice(g.done)}` : togo(x, g)}</p>${bar(g.done ? 1 : (g.start - x.st.now) / (g.start - g.kg))}</div>
      <div class="rows">${l.length ? `<ul class="list">${l.map(q => `<li><span>${cap(moon(q.end))}${past(q) && !q.done ? `<small>visé : ${fr(q.kg)} kg</small>` : ''}</span>${q.done ? `<i class="ok" role="img" aria-label="atteint">${svg(I.ok)}</i>` : ''}<b>${!past(q) ? `${fr(q.kg)} kg` : q.low ? `${fr(q.low)} kg` : '–'}</b></li>`).join('')}</ul>` : ''}${link('corps/objectif', 'Poids visé', `${fr(x.road.kg)} kg${x.road.eta ? ', ' + month(x.road.eta) : ''}`)}</div>
      <p class="mute">Un chiffre par mois, fixé d’avance. S’il est manqué, le suivant repart de ton poids : rien à rattraper.</p></section>`;
  },
  'corps/objectif'(x) {
    if (!x.t) return V.jour(x);
    return `${head('Poids visé', ...(x.goals ? ['corps/mois', 'Objectifs'] : back()))}<section><form id="faim"><div class="act">${stepper('a-kg', '', '', '', fr(x.road.kg), 1, 'kg', 'Poids visé en kilos')}<button class="go">Enregistrer</button></div></form><div class="rows" id="aimed">${aimed(x, x.road.kg)}</div></section>`;
  },
  'corps/force'(x) {
    const best = {}; x.L.slice().reverse().forEach(l => l.ex.forEach(e => { const q = C.KIND[e.n] === 'c' ? 0 : Math.max(0, ...e.sets.filter(s => s.reps <= 12).map(C.e1rm)); if (q > 0 && !l.deload) (best[e.n] ??= []).push(q); }));
    return `${head('Ma force', 'corps', 'Corps')}<section>${Object.keys(best).length ? `<p class="mute">Le maximum que tu pourrais soulever une fois, d’après tes séries, et ce que tu as gagné.</p><div class="rows"><ul class="list gains">${Object.entries(best).map(([n, a]) => `<li><span>${esc(n)}</span><b>${fr(a[a.length - 1], 0)} kg</b><small>${a.length > 1 ? signed(Math.round(a[a.length - 1] - a[0])) : ''}</small></li>`).join('')}</ul></div>` : '<p>Se remplit avec tes séries de 12 répétitions ou moins.</p>'}</section>`;
  },

  reglages(x) {
    const ds = measured(x);
    return `${head('Réglages', 'jour', 'Jour')}<section><div class="rows">${link('reglages/sante', 'Santé automatique', ui('mail') ? 'Relié' : '')}${link('reglages/import', 'Importer Santé ou Zepp Life')}${x.t ? link('corps/objectif', 'Objectif', fr(x.road.kg) + ' kg') : ''}${x.p ? link('reglages/profil', 'Mon programme', `${x.p.freq} séances`) : ''}${link('reglages/copie', 'Sauvegarder ou effacer')}</div>
      <p class="mute">${ds.length ? `Dernière mesure : ${dot(nice(ds[ds.length - 1]))}` : 'Aucune mesure importée.'} <span id="status">${esc(status)}</span>.</p></section>`;
  },
  'reglages/sante'() {
    const on = ui('mail'), step = (id, n, title, body) => on ? fold(id, title, body) : `<div class="how card"><h2>${n}. ${title}</h2>${body}</div>`, go = `<button class="go" data-a="mail"${mailing ? ' disabled' : ''}>${on ? 'Vérifier maintenant' : 'Relier Gmail'}</button>`, said = `<p id="mailsaid" role="status">${mailSaid ? `<b>${esc(mailSaid)}</b>` : ''}</p>`;
    return glue(`${head('Santé automatique', 'reglages', 'Réglages')}<section><p>${on ? 'Relié. L’app cherche tes mesures dans Gmail à chaque ouverture.' : 'Ton iPhone t’envoie poids, masse grasse, pas, sommeil et pouls par e-mail. L’app les note.'}</p>${on ? said + go : ''}
      <div class="${on ? 'rows' : ''}">${step('ms-1', 1, 'Ajoute le raccourci', `<a class="btn" href="${SHORTCUT}" target="_blank" rel="noopener">Télécharger le raccourci</a><ol><li>Ouvre le fichier téléchargé : l’app Raccourcis s’affiche.</li><li>Touche « Ajouter le raccourci » et colle ton code Google, qui commence par « AKfy ».</li><li>Dans Raccourcis, lance « Sante Coach » et choisis « Toujours autoriser ». « Mesures envoyées » s’affiche.</li></ol><p class="mute">Ton code est sur script.google.com : ouvre ton projet, puis Déployer, Gérer les déploiements.</p>`)}
      ${step('ms-2', 2, 'Fais-le partir tout seul', '<ol><li>Dans Raccourcis, ouvre « Sante Coach » et touche « Modifier ».</li><li>Remonte le panneau « Rechercher », touche « Automatisation », puis « App ».</li><li>Choisis Zepp Life et « Fermée ». Laisse « Activé » allumé et « Notifier » éteint.</li></ol>')}</div>
      ${on ? '<button class="txt" data-a="unmail">Ne plus relier</button>' : `<div class="how card"><h2>3. Relie Gmail</h2><p>Claude te demande ton accord. L’app ouvre seulement les e-mails « Coach muscu » et n’y touche pas.</p>${said}${go}</div>`}</section>`);
  },
  'reglages/import'(x) {
    const first = measured(x).length < 3, steps = (id, title, body) => first ? `<div class="how card"><h2>${title}</h2>${body}</div>` : fold(id, title, body); // en clair tant que rien n'est importé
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
const rest = () => restT ? '<div id="rest"><i></i><span id="restv" role="timer"></span><button data-a="more">+30 s</button><button data-a="norest">Passer</button></div>' : '';
const left = (t, e, said) => { const k = Math.round(t.kcal - e.kcal), p = Math.round(t.p - e.p); return `${ring(e.kcal / t.kcal, svg(TABS[2][2]))}<div><b class="num" id="kcal">${fr(Math.abs(k), 0)}<small> kcal</small></b><small>${k < 0 ? 'au-dessus de ta cible' : p > 0 && !said ? `à manger, dont ${p}\u00a0g de protéines` : 'à manger encore'}</small></div>`; };
const fatty = q => [q.bf && fr(q.bf) + '\u00a0% de gras', q.mm && fr(q.mm) + '\u00a0kg de muscle'].filter(Boolean).join(', ');
// Deux façons d'ajouter, qui ne se ressemblent pas : dire, ou montrer. « Photo » laisse l'iPhone proposer l'appareil ou la photothèque. soft : la carte a déjà son gros bouton
const quick = (soft, m) => { const im = sample !== null && canImg, to = m == null ? 'data-go="repas/noter"' : `data-else="${m}"`; return `<div class="quick"><button${soft ? '' : ' class="go"'} ${to} aria-label="${sample === null ? 'Chercher' : 'Dire ou écrire'} ce que j’ai mangé">${sample === null ? `${svg(I.pen)}Écrire` : `${svg(I.mic)}Parler`}</button>${im ? `<button data-a="pics" aria-label="Photo de mon assiette, ou capture d’une commande">${svg(I.cam)}Photo</button>` : ''}</div>`; };
// Corps : nom, unité, précision de chaque mesure. Les trois premières ont leur bouton
const UNIT = { w: ['Poids', 'kg', 'dernière pesée'], bf: ['Gras', '%', 'dernière mesure'], mm: ['Muscle', 'kg', 'dernière mesure'], steps: ['Pas', '', 'par jour'], sleep: ['Sommeil', 'h', 'par nuit'], rhr: ['Pouls', '', 'battements par minute, au repos'], lift: ['Muscu', 'min', 'par séance, les 7 dernières'], cardio: ['Cardio', 'min', 'par jour de cardio, les 7 derniers'] };
const VITAL = { steps: ['', 'pas'], sleep: ['h', 'sommeil'], rhr: ['', 'pouls au repos'] }, vital = x => Object.keys(VITAL).map(k => ({ k, l: C.series(x.dd, k, C.addDays(x.T, -13), x.T).slice(-7) })).filter(q => q.l.length).map(({ k, l }) => ({ k, d: l.at(-1).d, v: l.at(-1).v, mean: C.mean(l.map(p => p.v)) }));
function level(x, k) { // le chiffre du moment, et ce qu'il fait. Poids, gras et muscle : ce qu'a dit la balance, pas une moyenne
  const { st } = x, c = st.comp, mean = C.mean(C.series(x.dd, k, '0000', x.T).slice(-7).map(p => p.v)), v = { w: st.now, bf: st.fat }[k] ?? (['lift', 'cardio'].includes(k) ? mean : st[k] ?? mean);
  const how = v == null ? 'Pas encore de mesure' : k === 'w' && st.wd ? `${st.wd === x.T ? 'aujourd’hui' : nice(st.wd)}${st.rate == null ? '' : `, ${signed(C.r1(st.rate))} kg par semaine`}` : k === 'bf' && c ? `${signed(c.fat)} kg de gras en ${c.days} jours` : k === 'mm' && c ? `${signed(c.lean)} kg de masse maigre en ${c.days} jours` : UNIT[k][2];
  return [v == null ? '–' : fr(v, ['w', 'bf', 'mm', 'sleep'].includes(k) ? 1 : 0) + `<small>${UNIT[k][1]}</small>`, how];
}

/* ---------- Repas : recherche, quantité, menus ---------- */
const own = () => once('own', () => latest().filter(q => q.g > 0 && !C.known(q.n)).map(q => { const k = 100 / q.g; return { n: q.n, kcal: Math.round(q.kcal * k), p: C.r1(q.p * k), c: C.r1(q.c * k), f: C.r1(q.f * k) }; }));
function suggest() {
  const q = $('f-n').value.trim(); found = C.search(q, own());
  $('sug').innerHTML = found.map((f, i) => `<button class="line" data-food="${i}"><span>${esc(f.n)}</span>${svg(I.next)}</button>`).join('') + (q.length > 1 ? `${sample !== null ? `<button class="line" data-say="1"><span>Noter « ${esc(q)} »<small>Claude compte les calories</small></span>${svg(I.next)}</button>` : ''}<button class="line" data-new="1"><span>Créer « ${esc(q)} »<small>avec son étiquette</small></span>${svg(I.next)}</button>` : '');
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
const mealDone = (m, l) => `${MEAL[m]} noté${m === 2 ? 'e' : ''}\u00a0: ${fr(C.total(l).kcal, 0)} kcal`;
function addFood(items, d, m, say) { const ids = items.map(q => { const id = uid(); put(mk('food-', d), id, { n: q.n, g: q.g || 0, kcal: q.kcal, p: q.p, c: q.c, f: q.f, d, m, at: Date.now() }); return id; }); toast(say || (items.length > 1 ? `${items.length} aliments ajoutés` : `Ajouté\u00a0: ${items[0].n}`), () => ids.forEach(id => put(mk('food-', d), id, { del: 1 }))); }
// Images jointes au message en cours : { u : réduite, f : le fichier d'origine, tant que la page reste ouverte }. Elles l'attendent trois heures, comme ses mots
let tray = (q => q?.l && Date.now() - q.t < 108e5 ? q.l.map(u => ({ u })) : [])(ls.json('joint')), clipping = 0; if (!tray.length) ls.del('joint');
const keepTray = () => { ls.del('joint'); if (tray.length) try { localStorage.setItem(LS + 'joint', JSON.stringify({ t: Date.now(), l: tray.map(q => q.u) })); } catch {} }; // plus de place : elles restent dans la page
const trayHtml = () => `${tray.length || clipping ? `<div class="tray">${tray.map((q, i) => `<button type="button" data-unclip="${i}" aria-label="Enlever l’image ${i + 1}"><img src="${esc(q.u)}" alt=""><i>×</i></button>`).join('')}${clipping ? '<span role="status" aria-label="Image en préparation"></span>' : ''}</div>` : ''}<div class="send">${canImg > tray.length ? `<button type="button" data-a="clip" aria-label="Joindre une photo, ou une capture de ta commande">${svg(I.cam)}Photo</button>` : ''}<button class="go"${clipping ? ' disabled' : ''}>Noter</button></div>`;
const showTray = () => { const e = $('joint'); if (e) e.innerHTML = trayHtml(); }; // sans redessiner la page : le champ garde ses mots et son clavier
async function clip(files) {
  clipping++; showTray(); for (const f of files) if (tray.length < canImg) try { tray.push({ u: await shrink(f), f }); } catch { toast(AIERR.image_rejected); }
  clipping--; keepTray(); showTray();
}
function tell(t, l = []) { // l : ses images
  const desc = t.trim().slice(0, 4000), m = foodMeal, s = { d: fday(), m: nowSlot(), desc, ...(l.length && { src: l.map(q => q.u), photo: l.length }) }, files = l.map(q => q.f || blob(q.u)); if (!desc && !l.length) return toast('Dis ou écris ce que tu as mangé'); document.activeElement?.blur();
  if (l.length) { tray = []; keepTray(); } goTo('repas', () => { if (!desc) return snap(files, false, m); const q = addShot(s); raw.set(q, files); ask(q); }); // une image sans un mot : comme avec « Album »
} // un message dit ou écrit, d'un repas ou de toute la journée : Claude range chaque chose. d et m : pour ce qui n'a pas de moment dit
const unsent = () => { const q = ls.json('dit'); return q?.s && Date.now() - q.t < 108e5 ? q.s : ''; }; // un message commencé et pas envoyé attend trois heures : l'iPhone peut recharger la page entre-temps
const grow = e => { if (e) { e.style.height = ''; if (e.scrollHeight > e.clientHeight) e.style.height = e.scrollHeight + 'px'; } }; // le champ suit ce qui se dicte
const dictate = () => { const e = $('ai-t'); e?.focus(); e?.setSelectionRange(e.value.length, e.value.length); };
const fday = () => foodDay || today(), relog = ({ id, ...q }) => put(mk('food-', q.d), id, q);
function unlog(id) { const q = meals()[id]; if (q) put(mk('food-', q.d), id, { del: 1 }); return { id, ...q }; }
const foodLine = (q, pre = '') => `<li><span>${esc(q.n)}<small>${fr(q.kcal, 0)} kcal</small></span>${q.g ? `<input id="${pre}g-${esc(q.id)}" data-fg="${esc(q.id)}" inputmode="numeric" aria-label="Grammes, ${esc(q.n)}" value="${esc(q.g)}"><small>g</small>` : ''}<button class="x" data-delf="${esc(q.id)}" aria-label="Supprimer : ${esc(q.n)}">×</button></li>`;
const plain = n => n.replace(/ cuit(e?s?)( |$)/, '$2').trim(); // le nom, sans « cuit »
const scaled = (q, g) => { const k = g / q.g; return { ...q, g: Math.round(g), kcal: Math.round(q.kcal * k), p: C.r1(q.p * k), c: C.r1(q.c * k), f: C.r1(q.f * k) }; };
const turns = () => ui('shift')?.a || [], likes = p => ({ no: p.no, whey: latest().some(q => /whey|poudre/i.test(q.n)) });
// Ce qui se compte un par un : un toucher par œuf, par verre, par capsule, par cuillère de sucre, par dose de protéine ou de créatine. at : ses lignes (rowOf). n et g : l'aliment de la table et ses grammes, quand ils ne vont pas de soi. each : seulement des bols entiers, celui d'une photo garde ses grammes
const EGG = [0, 1, 3], SIPS = { 'Œuf entier': { at: EGG, n: 'Œufs' }, 'Blanc seul': { at: EGG, n: 'Blanc d’œuf' }, 'Bol de pop-corn': { at: [3], n: 'Pop-corn', cl: '80 g, ', each: 1 }, 'Bière 24 cl': { at: [4] }, 'Bière 33 cl': { at: [4] }, Vin: { at: [4], cl: '12,5 cl, ' }, Pastis: { at: [4], cl: '2 cl, ' }, 'Gin tonic': { at: [4], cl: '4 cl de gin, ' }, Capsule: { at: [5], n: 'Café ou thé sans sucre', g: 40 }, 'Cuillère de sucre': { at: [5], n: 'Sucre' }, Protéine: { at: [6], n: 'Whey, protéine en poudre', cl: '30 g, ' }, Créatine: { at: [6], cl: '5 g, ' } };
const sip = k => { const { at, n = k, g } = SIPS[k], f = C.known(n); return { ...C.portion(f, g || f.u.g), ...(at[0] > 4 && { cup: at[0] - 4 }) }; };
const isSip = (q, k) => { const { n, g } = sip(k); return q.n === n && q.g > 0 && !(SIPS[k].each && q.g % g); };
function sips(l, i) { // la liste d'une ligne : seulement ce qui est noté, ce qui se compte d'abord, puis le reste avec ses grammes. Dessous, en boutons, ce qui peut s'ajouter d'un toucher : rangé dans la liste, un œuf jamais mangé passait pour noté
  const all = Object.keys(SIPS).filter(k => SIPS[k].at.includes(i)), n = k => l.reduce((a, q) => a + (isSip(q, k) ? q.g : 0), 0) / sip(k).g, some = all.filter(n), none = all.filter(k => !n(k)), rows = some.map(k => // des œufs pesés par une photo : au demi près
    `<li><span>${k}<small>${SIPS[k].cl || ''}${sip(k).kcal} kcal</small></span><button class="sip" data-unsip="${k}" data-in="${i}" aria-label="Un de moins : ${k}">${svg(I.less)}</button><b>${fr(i < 4 ? Math.max(.5, C.round(n(k), .5)) : n(k))}</b><button class="sip" data-sip="${k}" data-in="${i}" aria-label="Un de plus : ${k}">${svg(I.plus)}</button></li>`
  ).concat(l.filter(q => !all.some(k => isSip(q, k))).map(q => foodLine(q)));
  return (rows.length ? `<ul class="list">${rows.join('')}</ul>` : '<p class="mute">Rien de noté.</p>') + (none.length ? `<div class="taps">${none.map(k => `<button data-sip="${k}" data-in="${i}" aria-label="Ajouter : ${k}">${svg(I.plus)}${k}</button>`).join('')}</div>` : '');
}
const dish = q => `<ul class="list">${q.items.map(f => { const u = C.units(f.n, f.g); return `<li><span>${esc(f.n)}</span><small>${u ? u + ', ' : ''}${f.g} g</small><button class="x" data-never="${esc(f.n)}" aria-label="Ne plus proposer : ${esc(f.n)}">×</button></li>`; }).join('')}</ul><button class="txt" data-shift="${q.i}">Autre idée</button>`;
const shopList = x => C.shopping(Array.from({ length: 7 }, (_, i) => C.menu(x.t, likes(x.p), C.dayNum(x.T) + i, turns())));
const weight = g => g >= 1000 ? fr(g / 1000, 2) + ' kg' : g + ' g';
const shopHtml = x => `<ul class="list">${shopList(x).map(q => `<li><span>${esc(q.n)}</span><small>${q.u}</small><b>${weight(q.g)}</b></li>`).join('')}</ul><button data-a="shop">Copier la liste</button>`; // poids crus

/* ---------- Photo de l'assiette, capture d'une commande ou d'une pesée : Claude reconnaît, l'app note tout de suite, tu corriges au besoin ---------- */
// Une carte par envoi : { id, t : envoyée le, d et m : jour et repas, at : heure de l'image, src : images réduites, desc : message dit ou écrit, off : lignes d'avant qu'il a corrigées ou retirées, idle : rien à en tirer, photo : envoi d'une image, fix : correction, told : corrections déjà faites, seen : ce que Claude a trouvé, avant qu'il y touche, pre : combien d'images avant celle qu'il vient d'ajouter, null une fois lue, ids : aliments notés, same : ce repas était déjà noté, note, err, done, busy }
// Une pesée : weigh, puis got : ce qui est noté, par jour, et was : ce qu'il y avait avant
// Gardées dans ce navigateur le temps de servir : une photo prise ici n'est pas dans la pellicule, et l'iPhone peut recharger la page entre-temps
const AT = ['au petit-déjeuner', 'au déjeuner', 'à la collation', 'au dîner'], asks = new Map(), line = new Map(); // asks : appels en cours, pour pouvoir les arrêter. line : les mêmes, chacun avec sa fin
const close = (a, b) => Math.abs(a - b) < 9e6; // deux images à moins de 2 h 30 : une commande passée à 11 h 20 et son bol à 12 h 10 sont le même repas, de part et d'autre de 11 h 30
let shots = (ls.json('shots') || []).map(s => s.busy ? { ...s, busy: false, err: 'Analyse interrompue.' } : s);
const alive = s => s.busy || Date.now() - (s.done || s.t) < (!s.ids && !s.idle ? 864e5 : s.weigh || s.idle ? 18e5 : 108e5); // un jour si elle attend encore. Une fois notée, trois heures : sa commande peut s'ajouter après coup. Une pesée, ou un message sans rien à ajouter, une demi-heure
const shotOf = id => shots.find(s => s.id === id), still = ids => (ids || []).filter(id => meals()[id]).map(id => ({ id, ...meals()[id] })), kept = s => still(s.ids); // still : ceux qui n'ont pas été effacés depuis
const keepShots = () => { for (const l of [shots, shots.map(s => ({ ...s, src: '' }))]) try { if (l.length) localStorage.setItem(LS + 'shots', JSON.stringify(l)); else ls.del('shots'); return; } catch {} }; // plus de place : les cartes restent, sans leurs images
const pics = s => [].concat(s.src || []), raw = new WeakMap(); // raw : les fichiers d'origine, tant que la page reste ouverte, pour agrandir une étiquette
const blob = u => new Blob([Uint8Array.from(atob(u.split(',')[1]), c => c.charCodeAt(0))], { type: 'image/jpeg' }), crop = (s, n) => { Object.assign(s, { src: n ? pics(s).slice(0, n) : '', photo: n, pre: null }); raw.set(s, (raw.get(s) || []).slice(0, n)); }; // crop : les images ajoutées repartent
if (!shots.every(alive)) { shots = shots.filter(alive); keepShots(); } // les images périmées sont effacées à l'ouverture
const spoken = s => !!s.desc || !s.photo; // un message, avec ou sans image : il peut toucher plusieurs repas
const ROWS = [...MEAL, 'Alcool', 'Café', 'Shaker'], where = q => ROWS[q.i] + (q.d !== today() ? ', ' + nice(q.d) : foodDay ? ', aujourd’hui' : '');
const what = l => l.map(q => { const k = (q.cup || rowOf(q) === 4) && Object.keys(SIPS).find(k => isSip(q, k) && (q.cup || !(q.g % sip(k).g))), n = k || q.n; return `${n[0].toLowerCase() + n.slice(1)} ${k ? '× ' + fr(q.g / sip(k).g) : q.g + '\u00a0g'}`; }).join(', ');
const spread = l => { const o = {}; for (const q of l) (o[q.d + rowOf(q)] ??= []).push(q); return Object.keys(o).sort().map(k => ({ d: k.slice(0, 10), i: +k.slice(10), l: o[k] })); }; // par jour, puis dans l'ordre des lignes de « Repas »
const follow = s => { const l = spread(kept(s)); if (l.length === 1) Object.assign(s, { d: l[0].d, m: slotOf(l[0].l[0]) }); }; // il ne reste qu'un repas de ce message : la carte et ses choix sont les siens
function card(s) { // plusieurs repas d'un coup : une ligne de texte chacun, les grammes se changent dans la liste juste en dessous
  follow(s);
  const l = kept(s), t = C.total(l), by = spread(l), only = new Set(l.map(q => q.d)).size === 1 && l[0].d, many = spoken(s) && by.length > 1, when = where(by.length === 1 ? by[0] : { d: s.d, i: s.m }), said = !s.desc ? '' : `<p class="mute said">« ${esc(s.desc)} »</p>`;
  const box = body => `<div class="shot${s.weigh ? ' kg' : ''}" id="shot-${s.id}">${body}</div>`, top = (h, body) => `<div class="top">${s.src ? `<span class="pics n${pics(s).length}">${pics(s).map(u => `<img src="${esc(u)}" alt="Ton image">`).join('')}</span>` : ''}<div><h3>${h}</h3>${body}</div></div>`;
  const say = (label, hint, go) => `<form data-shot="${s.id}"><label>${label}<input id="say-${s.id}" autocomplete="off" enterkeyhint="send" placeholder="${hint}" value="${esc(s.fix)}"></label><button${s.ids || s.idle ? '' : ' class="go"'}>${go}</button>${s.ids || s.idle ? '' : `<button type="button" class="txt" data-shut="${s.id}">Retirer</button>`}</form>`;
  const add = s.weigh || sample === null || canImg <= pics(s).length ? '' : s.pre != null && s.ids && !s.busy ? `<button data-redo="${s.id}">Réessayer</button>` : pics(s).length === 1 || s.desc && !s.src ? `<button data-add="${s.id}">${svg(I.cam)}Ajouter une photo</button>` : ''; // la commande après la photo du bol, ou l'inverse
  if (s.busy) return box(`${top(s.weigh ? 'Claude lit ta pesée…' : s.photo ? `Claude regarde ${s.photo > 1 ? 'tes images' : 'ton image'}…` : 'Claude calcule…', said + '<p class="mute">Ça se note tout seul, tu peux continuer.</p>')}${s.weigh || !s.photo || s.desc ? '' : `<form class="add" data-shot="${s.id}"><label>Quelque chose à préciser\u00a0?<input id="say-${s.id}" autocomplete="off" enterkeyhint="send" placeholder="avec du blanc de poulet en plus" value="${esc(s.fix)}"></label><button>Envoyer</button></form>`}${add}<button class="txt" data-stop="${s.id}">Arrêter</button>`);
  if (!s.ids && s.weigh) return box(`${top('Rien de noté', `<p>${esc(s.err)}</p>`)}<form data-shot="${s.id}"><button class="go">Réessayer</button><button type="button" class="txt" data-shut="${s.id}">Retirer</button></form>`);
  if (!s.ids && s.idle) return box(`${top('Rien à ajouter', `${said}<p>${esc(s.err)}</p>`)}<button class="go" data-shut="${s.id}">C’est bon</button>${fold('fix-' + s.id, 'Corriger', say('Dis-le autrement', 'à midi j’ai oublié un yaourt', 'Réessayer'))}`);
  if (!s.ids && s.desc) return box(`${top('Pas encore noté', `${said}<p>${esc(s.err)}</p>`)}<button class="go" data-redo="${s.id}">Réessayer</button>${add}<div class="row"><button class="txt" data-edit="${s.id}">Modifier</button><button class="txt" data-shut="${s.id}">Retirer</button></div>`); // son message est gardé
  if (!s.ids) return box(`${top('Rien de noté', `<p>${esc(s.err)}</p>`)}${say('Aide-le avec des mots', 'tajine de poulet, j’en ai mangé un tiers', 'Réessayer')}`);
  if (s.weigh) {
    const ds = Object.keys(s.got).sort().reverse(), one = s.got[ds[0]], out = C.odd(days(), C.addDays(today(), -100), today()), far = ds.some(d => out.has(d)), hit = reached(ds), day = d => d === today() ? 'aujourd’hui' : nice(d);
    return box(`${top(ds.length > 1 ? `${ds.length} pesées notées` : `Pesée\u00a0: ${fr(one.w)}\u00a0kg`, ds.length > 1 ? `<ul class="list">${ds.map(d => `<li><span>${day(d)}</span><small>${fr(s.got[d].w)} kg</small></li>`).join('')}</ul>` : `<p>${cap(dot([day(ds[0]), fatty(one)].filter(Boolean).join(', ')))}</p>`)}
    ${far ? `<p><b>${ds.length > 1 ? 'Une pesée est trop loin des autres : elle' : 'Trop loin de tes autres pesées : elle'} ne compte pas.</b></p>` : hit ? `<p class="won"><i class="ok">${svg(I.ok)}</i><b>${hit}</b></p>` : ''}<button class="go" data-shut="${s.id}">C’est bon</button><button class="txt" data-none="${s.id}">Retirer</button>`);
  }
  return box(`${top(l.length ? `${many ? 'Noté' : when}\u00a0: ${fr(t.kcal, 0)}\u00a0kcal` : s.off?.length ? 'C’est corrigé' : 'Rien de gardé', many ? by.map(q => `<p><b>${where(q)}\u00a0:</b> ${esc(what(q.l))}</p>`).join('') : l.length ? `<p>${esc(cap(what(l)))}.</p>` : '')}
    ${s.err ? `<p><b>${esc(s.err)}</b></p>` : ''}${(l.length || s.off?.length) && (s.same || s.note) ? `<p class="mute">${s.same ? 'Ce repas était déjà noté : il est mis à jour, pas compté deux fois. ' : ''}${s.note ? esc(dot(s.note)) : ''}</p>` : ''}
    <button class="go" data-shut="${s.id}">C’est bon</button>${only && only !== (tab() === 'repas' && foodDay || today()) ? `<button data-day="${only}" data-in="${by.length === 1 ? by[0].i : ''}">Voir ${only === today() ? 'aujourd’hui' : nice(only)}</button>` : ''}${add}
    ${fold('fix-' + s.id, 'Corriger', `${say('Dis ce qui change', 'c’était du bœuf, j’ai laissé la moitié du riz', 'Recalculer')}${l.length && !many ? `<ul class="list">${l.map(q => foodLine(q, 'c')).join('')}</ul>` : ''}${many || !l.length && s.off ? '' : `<div class="fields">${by[0]?.i > 4 ? '' : `<label>Repas<select id="shm-${s.id}" data-shm="${s.id}">${opt(Object.fromEntries(MEAL.map((m, i) => [i, m])), s.m)}</select></label>`}<label>Jour<input type="date" id="shd-${s.id}" data-shd="${s.id}" value="${s.d}" min="${C.addDays(today(), -730)}" max="${today()}"></label></div>`}${l.length || s.off?.length ? `<button class="txt" data-none="${s.id}">${s.off?.length ? 'Annuler ce message' : 'Tout retirer'}</button>` : ''}${s.photo && !s.desc ? '<p class="mute">Portions plus justes avec une photo de dessus, assiette entière.</p>' : ''}`)}`);
}
const cards = (weigh, max = 1 / 0) => shots.filter(s => alive(s) && (!weigh || s.weigh) && (s.busy || !s.ids || Date.now() - s.done < max)).map(card).join(''), board = s => main.querySelector(s.weigh ? '#shots' : '#shots:not(.only)'); // board : où sa carte s'affiche. « Ta pesée » ne montre que les pesées
function paint(s, show) { // la carte d'un envoi change : la page suit, sans couper une saisie en cours
  const a = document.activeElement, e = $('shot-' + s.id);
  if (!a?.matches?.(FIELD)) render();
  else { if (!e) board(s)?.insertAdjacentHTML('afterbegin', card(s)); else if (!e.contains(a)) e.outerHTML = card(s); soft(); }
  if (show) board(s)?.scrollIntoView({ block: 'nearest' });
}
function addShot(o) { const s = { id: uid(), t: Date.now(), busy: true, fix: '', ...o }; shots = [s, ...shots.filter(q => q.busy || alive(q) && (!q.ids || $('say-' + q.id)?.value))]; keepShots(); paint(s, true); return s; }
async function shrink(f, z = { x: 0, y: 0, w: 1, h: 1, turn: 0 }) { // JPEG à la taille que Claude lit : 1 568 points de côté et 1,2 million en tout au plus. Une capture haute garde ainsi un texte net. z : seulement cette zone, remise droite
  const u = URL.createObjectURL(f), i = new Image(), c = document.createElement('canvas'), px = v => Math.max(1, Math.round(v));
  try {
    await new Promise((ok, no) => { i.onload = ok; i.onerror = no; i.src = u; }); const W = i.naturalWidth, H = i.naturalHeight, w = W * z.w, h = H * z.h, k = Math.min(z.w < 1 || z.h < 1 ? 3 : 1, 1568 / Math.max(w, h), Math.sqrt(12e5 / (w * h))), a = px(w * k), b = px(h * k), side = z.turn % 2, g = c.getContext('2d');
    c.width = side ? b : a; c.height = side ? a : b; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.translate(c.width / 2, c.height / 2); g.rotate(z.turn * Math.PI / 2); g.translate(-a / 2, -b / 2);
    g.drawImage(i, -a * z.x / z.w, -b * z.y / z.h, a / z.w, b / z.h); return c.toDataURL('image/jpeg', .85); // image entière, le cadre coupe le reste : Safari se trompe de zone dans une photo que l'iPhone a rangée couchée
  } finally { URL.revokeObjectURL(u); }
}
async function snap(files, weigh, meal) { // meal : le repas ouvert dans la liste, s'il y en a un. Sinon, la date écrite dans la photo choisit le jour et le repas : une photo du midi envoyée le soir va au déjeuner. Plusieurs images du même repas partent ensemble, une sans date suit les autres. À moins d'une heure et demie l'une de l'autre, c'est le même repas : le déjeuner ou le dîner, pas ce qui le touche. Une capture dit quand elle a été faite, pas quand il a mangé : elle va avec la photo la plus proche
  const now = Date.now(), past = tab() === 'repas' ? foodDay : null, sets = [];
  const caps = new Set(), at = await Promise.all(files.map(async f => { try { const s = new TextDecoder('latin1').decode(await f.slice(0, 262144).arrayBuffer()); if (f.type === 'image/png' || /Screenshot/.test(s)) caps.add(f); return C.takenAt(s, now, weigh ? 730 : 3); } catch { return now; } })), other = at.find(t => t !== now) ?? now;
  files.map((f, i) => ({ f, t: at[i] === now ? other : at[i] })).sort((a, b) => a.t - b.t).forEach(({ f, t }) => {
    const d = past || C.dayOf(t), m = meal ?? slotOf({ at: t }), q = sets.at(-1); if (q && q.d === d && q.l.length < canImg && (q.m === m || t - q.at < 54e5)) { q.l.push(f); q.at = t; if (m % 2) q.m = m; } else sets.push({ d, m, at: t, l: [f] });
  });
  const seen = q => q.l.some(f => !caps.has(f)); if (!weigh) for (const q of sets.filter(q => !seen(q))) { const [to] = sets.filter(seen).sort((a, b) => Math.abs(a.at - q.at) - Math.abs(b.at - q.at)); if (to && to.l.length + q.l.length <= canImg) { to.l.push(...q.l); sets.splice(sets.indexOf(q), 1); } }
  for (const q of sets) q.s = addShot({ photo: q.l.length, d: q.d, m: q.m, at: q.at, ...(weigh && { weigh: 1 }) });
  for (const { s, l } of sets) { // une image à la fois : le téléphone n'a pas la mémoire d'en ouvrir plusieurs
    const src = [], ok = []; for (const f of l) try { src.push(await shrink(f)); ok.push(f); } catch {}
    if (src.length) { s.src = src; raw.set(s, ok); } else { s.busy = false; s.err = AIERR.image_rejected; }
    if (s.busy && shots.includes(s)) ask(s); else { keepShots(); paint(s); } // illisible, ou arrêtée entre-temps
  }
}
async function join(s, files) { // une image de plus pour ce repas, sa commande par exemple. Claude refait le calcul avec toutes, comme si elles étaient parties ensemble
  const src = pics(s), n = src.length, was = src.map((u, i) => raw.get(s)?.[i] || blob(u)), ok = [], t = $('say-' + s.id)?.value.trim().slice(0, 1000); if (t) s.fix = t; // des mots déjà tapés comptent aussi
  document.activeElement?.blur(); asks.get(s.id)?.abort(); asks.delete(s.id); Object.assign(s, { busy: true, err: '' }); paint(s);
  for (const f of files.slice(0, canImg - n)) try { src.push(await shrink(f)); ok.push(f); } catch {}
  if (!s.busy || !shots.includes(s)) return; // arrêtée ou effacée entre-temps
  if (ok.length) { raw.set(s, [...was, ...ok]); Object.assign(s, { src, photo: src.length, pre: s.pre ?? n }); } else toast(AIERR.image_rejected);
  if (ok.length || !s.ids) ask(s); else { s.busy = false; keepShots(); paint(s); }
}
const within = (p, stop) => new Promise((ok, no) => { let n = 0; const t = setInterval(() => { if (++n > 20) { no({ code: 'slow' }); stop?.(); } }, 5000); Promise.resolve(p).then(ok, no).finally(() => clearInterval(t)); }); // cent secondes, téléphone allumé : verrouillé, le compte s'arrête
async function ask(s, again) { // une demande à la fois par repas, et pour des images proches : la suivante sait ainsi ce qui vient d'être noté, et ne le compte pas deux fois. again : il réessaie, or claude.ai redonne la même réponse à la même demande pendant 5 minutes
  const ctl = new AbortController(), prev = [...line.values()].filter(({ s: q }) => q.weigh || s.weigh ? q.weigh && s.weigh : spoken(q) || spoken(s) || q.d === s.d && (q.m === s.m || close(q.at, s.at))).map(q => q.wait); // un message dit peut toucher n'importe quel repas : il attend tout le monde
  let end, r, had = [], day = [], on = null; // day : les lignes que Claude a eues sous les yeux, dans l'ordre de leurs numéros. on : pour un message, les jours dont il parle
  line.set(ctl, { s, wait: new Promise(ok => end = () => { line.delete(ctl); ok(); }) }); ctl.signal.addEventListener('abort', () => end());
  asks.get(s.id)?.abort(); asks.set(s.id, ctl); s.busy = true; s.err = ''; s.idle = false; keepShots(); paint(s);
  try {
    await within(asking); if (!sample) throw { code: 'sampling_disabled' }; await Promise.all(prev); if (ctl.signal.aborted) throw { code: 'cancelled' };
    const src = pics(s).slice(0, canImg), photo = src.length, own = kept(s), anew = s.pre != null && photo, l = anew ? [] : own, near = mealsOf(s.d).filter(q => !q.cup && !own.some(k => k.id === q.id)), far = q => Math.abs(q.pic - s.at), by = near.filter(q => slotOf(q) !== s.m && close(q.pic, s.at)), pic = Math.min(...by.map(far)); // anew : une image s'est ajoutée, tout se recompte. by : l'image la plus proche, notée à un autre repas. Les cafés touchés un par un n'y sont pour rien
    if (!l.length) had = near.filter(q => slotOf(q) === s.m || by.includes(q) && far(q) === pic);
    const say = (text, l) => within(sample.json(text, { signal: ctl.signal, ...(again && { cache: false }), ...(photo ? { images: l.map(blob) } : {}) }), () => ctl.abort()).catch(e => { const r = e?.code === 'invalid_json' && C.salvage(e.text); if (r) return r; throw e; }), send = async (o, l) => C.plateRead(await say(o.desc ? C.sayAsk(o) : C.plateAsk(o), l)); // réponse abîmée : l'app garde tout ce qui s'y lit
    const usual = l => latest().filter(q => q.g > 0 && !l.some(k => k.n === q.n)).slice(0, 25), files = raw.get(s) || []; let o = { photo, zoom: !!files.length && photo < canImg, fix: anew ? told(s).join(' ; ') : s.fix, before: l, note: l.length ? s.note : '', had, meal: MEAL[s.m], plate: profile()?.plate, usual: usual([...own, ...had]) };
    if (!s.weigh && (s.desc || !photo)) { // un message : Claude a sous les yeux tout ce qui est noté ce jour-là, et les jours qu'il nomme. Rien ne se compte deux fois. Les autres jours, il les a aussi, pour comprendre « comme hier »
      const desc = s.desc || s.fix, fix = s.desc ? s.fix : '', named = C.daysIn(`${desc} ${fix}`), days = Object.keys(named).length || s.d !== today() && /aujourd.?hui/i.test(desc + fix) ? { 'aujourd’hui': today(), ...named } : null; on = [...new Set([s.d, ...own.map(q => q.d), ...Object.values(days || {})])].sort(); day = on.flatMap(d => mealsOf(d).sort((a, b) => rowOf(a) - rowOf(b)));
      const noted = [...new Set(Object.values(meals()).map(q => q.d))].sort(), first = noted[0], past = [...new Set([first, ...noted.filter(d => !on.includes(d)).slice(-10)])].filter(d => d && !on.includes(d)).flatMap(d => spread(mealsOf(d)));
      o = { desc, fix, meal: MEAL[s.m], mine: fix || anew ? own.map(q => day.findIndex(k => k.id === q.id) + 1) : [], list: day.map(q => ({ ...q, row: ROWS[rowOf(q)] })), usual: usual([...day, ...past.flatMap(q => q.l)]), past: past.map(q => ({ ...q, row: ROWS[q.i] })), first: first < s.d ? first : '', day: s.d, days, photo, added: anew ? photo - s.pre : 0, zoom: o.zoom, plate: o.plate };
    }
    if (!s.weigh) r = await send(o, src);
    if (r && o.zoom && r.zoom.length && !r.items.length) { const near = []; for (const z of r.zoom.slice(0, canImg - photo)) try { near.push(await shrink(files[z.n] || files[0], z)); } catch {} r = await send({ ...o, zoom: false, near: near.length }, [...src, ...near]); } // étiquette trop petite : Claude la revoit en grand, une seule fois
    if (r?.weigh && !r.items.length && !s.ids) s.weigh = 1; if (s.weigh) r = C.weighRead(await say(C.weighAsk(s.d), src), s.d, today()); // une pesée envoyée avec le bouton des repas est relue comme telle. Ajoutée à un repas déjà noté, elle a sa propre carte
  } catch (e) { if (asks.get(s.id) === ctl) { const m = aiError(e), t = e?.code === 'invalid_json' && C.spoke(e.text); s.err = s.weigh && WEIGHERR[e?.code] || (t ? `Claude répond\u00a0: «\u00a0${t}\u00a0»` : s.desc && e?.code === 'invalid_json' ? 'Claude a mal répondu. Ton message est gardé : réessaie.' : m); } r = null; }
  try {
    if (asks.get(s.id) !== ctl) return; // arrêté, effacé ou relancé entre-temps
    asks.delete(s.id); s.busy = false; const too = !s.weigh && r?.weigh && addShot({ weigh: 1, photo: s.photo, d: s.d, m: s.m, src: s.src }); // un repas et une pesée envoyés ensemble
    if (s.weigh) { if (r && Object.keys(r.days).length) weighed(s, r.days); else if (r) s.err = r.note || 'Aucun poids lu sur cette image.'; }
    else if (r && on) { if (!jot(s, r, day, on)) { s.err = r.note || 'Rien à noter là-dedans.'; s.idle = true; } }
    else if (r?.items.length) book(s, r, had.map(q => q.id)); else if (r) s.err = r.note || 'Rien à manger sur cette image.';
    const e = $('shot-' + s.id)?.getBoundingClientRect(); keepShots(); paint(s, !!e && e.bottom > 0 && e.top < innerHeight - 120); if (too) ask(too);
  } finally { end(); }
}
const told = s => [...(s.told || []), ...(s.seen || []).map(([n, g], i) => { const now = meals()[s.ids[i]]?.g || 0; return now !== g && `${n} : ${now} g`; }), s.fix].filter(Boolean); // tout ce qu'il a précisé : ses mots, et les poids changés ou retirés au doigt
function book(s, r, had) { // note les aliments. Après une correction, ou si ce repas était déjà noté (had), ils remplacent ceux d'avant
  const twin = (q, l) => C.booze(q.n) && l.some(k => k.n === q.n && k.g === q.g), drunk = r.same ? still(had).filter(q => twin(q, r.items)) : []; if (drunk.length && r.items.some(q => !twin(q, drunk))) { r.items = r.items.filter(q => !twin(q, drunk)); had = had.filter(id => !drunk.some(q => q.id === id)); } // les verres déjà notés, que Claude redonne tels quels, restent sur leur ligne : ce n'est pas le plat
  const own = kept(s), n = s.pre, all = told(s), was = { ids: s.ids, note: s.note, told: s.told, seen: s.seen }, wine = r.items.some(q => C.booze(q.n)), old = r.same ? own.concat(still(had).filter(q => C.booze(q.n) ? wine : !apart(q) || r.items.some(k => k.n === q.n))) : own, same = old.length > own.length; if (same) s.m = [s.m, ...old.map(slotOf)].find(m => m % 2) ?? s.m; // entre deux repas : le déjeuner ou le dîner
  const ids = r.items.map(q => { const id = uid(); relog({ id, ...q, d: s.d, m: s.m, at: Date.now(), ...(s.at && { pic: s.at }) }); return id; }); old.forEach(q => unlog(q.id));
  Object.assign(s, { ids, same, note: r.note, told: all, seen: r.items.map(q => [q.n, q.g]), fix: '', pre: null, done: Date.now() }); if (same) shots = shots.filter(q => q === s || !q.ids || kept(q).length); opened.delete('fix-' + s.id); // une carte vidée s'en va
  if (old.length || !board(s)) toast(`${same ? 'Repas déjà noté, mis à jour' : `Noté ${AT[s.m]}${s.d === today() ? '' : ', ' + nice(s.d)}`} : ${fr(C.total(r.items).kcal, 0)} kcal`, () => { ids.forEach(unlog); old.forEach(relog); if (own.length) { Object.assign(s, was); if (n != null) crop(s, n); } else shots = shots.filter(q => q !== s); keepShots(); });
}
function jot(s, r, day, on) { // un message : chaque chose va au repas et au jour nommés. Seules les lignes qu'il corrige ou retire s'en vont ; effacées à la main entre-temps, elles ne reviennent pas
  const nth = i => day[i - 1], now = i => still([nth(i)?.id])[0], own = kept(s), items = r.items.filter(q => !nth(q.of) || now(q.of)), old = still([...new Set([...(r.out || []), ...items.map(q => q.of)].map(i => nth(i)?.id))]); if (!items.length && !old.length) return false;
  const w = placed(`${s.desc || ''} ${s.fix}`, s.d, s.m), was = { ids: s.ids, off: s.off, note: s.note, d: s.d, m: s.m, done: s.done }, n = s.pre;
  const ids = items.map(({ of, m, d, ...q }) => { const id = uid(), k = now(of); relog({ id, ...q, d: on.includes(d) ? d : k?.d ?? w.d, m: m ?? (k ? slotOf(k) : w.m), at: Date.now() }); return id; }); old.forEach(q => unlog(q.id));
  Object.assign(s, { ids: [...own.filter(q => !old.some(k => k.id === q.id)).map(q => q.id), ...ids], off: [...(s.off || []), ...old.filter(q => !own.some(k => k.id === q.id))], note: r.note, fix: '', pre: null, done: Date.now() });
  const l = still(ids), by = spread(l), one = by.length === 1 && by[0].i < 4;
  if (old.length) shots = shots.filter(q => q === s || !q.ids || q.weigh || kept(q).length); opened.delete('fix-' + s.id);
  if (own.length || !board(s)) toast(l.length && by.length === 1 && !one ? `${old.length ? 'Corrigé' : 'Noté'} : ${what(l)}` : l.length ? `${old.length ? 'Corrigé' : 'Noté'}${one ? ` ${AT[by[0].i]}${by[0].d === today() ? '' : ', ' + nice(by[0].d)}` : ''} : ${fr(C.total(l).kcal, 0)} kcal` : `Enlevé : ${old.length > 2 ? old.length + ' aliments' : what(old)}`, () => { ids.forEach(unlog); old.forEach(relog); if (was.ids) { Object.assign(s, was); if (n != null) crop(s, n); } else shots = shots.filter(q => q !== s); keepShots(); }); return true;
}
const reached = d => { const q = ctx().goals?.find(q => q.done && d.includes(q.done) && q.end >= today()); return q ? `${goalOf(q.end)} atteint` : ''; }; // d : les jours des pesées qui viennent d'être notées
function weighed(s, got) { // note la pesée lue. Une liste de pesées ne ramène pas celles supprimées à la main
  const l = Object.keys(got), cur = days(), was = Object.fromEntries(l.map(d => { const { t, ...o } = cur[d] || {}; return [d, o]; })); addDays(got, l.length === 1);
  const now = days(); got = Object.fromEntries(l.filter(d => now[d]?.w === got[d].w).map(d => [d, got[d]])); if (!Object.keys(got).length) { s.err = 'Ces pesées ont été supprimées à la main.'; return; }
  Object.assign(s, { ids: [], got, was, done: Date.now() }); if (!board(s)) toast(reached(Object.keys(got)) || 'Pesée notée', () => { unweigh(s); shut(s); });
}
function unweigh(s) { for (const d in s.got) { const { t, ...o } = days()[d] || {}; for (const k in s.got[d]) if (o[k] === s.got[d][k]) { delete o[k]; if (s.was[d][k] != null) o[k] = s.was[d][k]; } if (s.was[d].x) o.x = 1; put(mk('body-', d), d, o); } } // ce qui a changé depuis reste
function stop(s) { asks.get(s.id)?.abort(); asks.delete(s.id); s.busy = false; if (!s.ids) s.err = 'Analyse arrêtée.'; else if (s.pre != null) crop(s, s.pre); keepShots(); render(); }
function shut(s) { shots = shots.filter(q => q !== s); keepShots(); render(); }
function moveShot(s, d, m) { for (const q of kept(s)) { if (mk('', q.d) !== mk('', d)) unlog(q.id); relog({ ...q, d, m }); } Object.assign(s, { d, m }); keepShots(); }

/* ---------- Affichage ---------- */
const initial = e => e.tagName === 'SELECT' ? ([...e.options].find(o => o.defaultSelected) || e.options[0])?.value : e.defaultValue;
const changed = e => e.type === 'checkbox' ? e.checked !== e.defaultChecked : e.type === 'file' ? !!e.files.length : e.value !== initial(e);
const typed = sel => Object.fromEntries([...main.querySelectorAll(sel)].filter(e => e.id && e.type !== 'file' && e.id !== 'zip-pw' && !e.dataset.d && changed(e)).map(e => [e.id, e.type === 'checkbox' ? e.checked : e.value]));
const refill = f => { for (const id in f) { const e = $(id); if (e) { e[e.type === 'checkbox' ? 'checked' : 'value'] = f[id]; e.dataset.was = f[id]; } } grow($('ai-t')); };
function render(top) {
  const x = X = ctx(), [t, p] = route(), y = scrollY, a = document.activeElement?.id, kept = top ? {} : typed('form input,form textarea,form select'), on = t === 'reglages' ? 'jour' : t; if (shown !== x.T) foodDay = picked = null; shown = x.T; // un jour passé choisi hier ne sert plus le lendemain
  $('nav').innerHTML = TABS.map(([id, n, d]) => `<a href="#${id === 'seance' && x.draft && t !== id ? 'seance/go' : id}" data-t="${id}"${id === on ? ` aria-current="${p || t !== on ? 'true' : 'page'}"` : ''}>${svg(d)}${n}</a>`).join(''); // séance commencée : l'onglet y ramène tout droit
  document.body.className = t === 'seance' && x.p ? `${p === 'go' ? 'solo' : ''}${restT && (!p || p === 'go') ? ' rest' : ''}`.trim() : ''; // solo : pendant la séance, rien d'autre à l'écran
  main.innerHTML = V[!x.p && !['corps', 'reglages'].includes(t) ? 'jour' : p ? t + '/' + p : t](x); refill(kept); draw(); fill(); tick(); sumFood(); if (x.p) hold();
  scrollTo(0, top ? 0 : y); if (!top && a) $(a)?.focus({ preventScroll: true });
}
const calm = matchMedia('(prefers-reduced-motion:reduce)'), gauge = {};
function fill() { for (const e of main.querySelectorAll('.v')) { const { id, k } = e.dataset, old = gauge[id]; gauge[id] = k; if (old != null && old !== k && !calm.matches) e.animate?.({ strokeDasharray: [`${old} 999`, `${k} 999`] }, { duration: 700, easing: 'cubic-bezier(.2,.8,.2,1)' }); } } // la jauge part de sa valeur d'avant : on voit ce que le repas ajoute
// Une mise à jour venue d'ailleurs attend la fin de la saisie
const FIELD = '#main input:not([type=checkbox]),#main textarea,#main select', typing = () => document.activeElement?.matches?.(FIELD) || [...main.querySelectorAll('form input,form textarea,form select')].some(changed);
let waiting = false; const soft = () => { if (typing()) waiting = true; else { waiting = false; render(); } };
setInterval(() => (waiting || shown !== today()) && soft(), 3000); // aussi au changement de jour
const mix = (a, k) => a.reduce((o, [p, v]) => { const i = Math.floor(p / k); (o[i] ??= []).push([p, v]); return o; }, {}); // regroupe les points voisins
const line2 = l => l.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ');
// La montagne de « Jour » : ses pesées de l'année montent jusqu'au départ, puis la pente mène au poids visé, là où le soleil se couche. Le paysage reste, c'est lui qui avance
function peak() {
  const el = $('peak'); if (!el) return;
  const W = el.clientWidth, H = el.clientHeight, r = X.road, T = X.T, up = H - 128, down = H - 76, col = Math.min(W, 560), gx = (W + col) / 2 - Math.max(58, col * .14), sx = (W - col) / 2 + col * .37, S = r?.d ?? T, now = X.st.w;
  const log = r ? X.st.kg.filter(q => C.gap(q.d, S) <= 365) : [], past = C.clamp(log.length ? C.gap(log[0].d, S) : 0, 45, 365), total = r ? Math.max(1, C.gap(S, T) + (r.days ?? 0)) : 1, px = d => d <= S ? sx * (1 - C.gap(d, S) / past) : sx + (gx - sx) * C.gap(S, d) / total;
  const smooth = (l, k) => Object.values(mix(l.map(q => [px(q.d), q.v]), k)).map(g => [C.mean(g.map(q => q[0])), C.mean(g.map(q => q[1]))]);
  const old = smooth(log.filter(q => q.d < S), 6), done = smooth(log.filter(q => q.d > S && q.d < T), 4), to = r?.kg ?? 0, at = r ? now : 1, first = r?.from ?? 1, vs = [...old, ...done].map(q => q[1]).concat(at, to, first), hi = Math.max(...vs), span = Math.max(hi - Math.min(...vs), r ? 5 : 1), Y = v => up + (hi - v) / span * (down - up);
  const me = [r ? px(T) : sx, Y(at)], goal = [gx, Y(to)], climb = old.length > 3 ? old.map(([p, v]) => [p, Y(v)]) : [[0, down - 6], [sx * .3, down - 34], [sx * .48, down - 30], [sx * .8, up + 26]], walk = [[sx, Y(first)], ...done.map(([p, v]) => [p, Y(v)]), me].filter((q, i, a) => !i || q[0] > a[i - 1][0]);
  const road = Array.from({ length: 24 }, (_, i) => { const k = (i + 1) / 24; return [me[0] + (goal[0] - me[0]) * k, me[1] + (goal[1] - me[1]) * (1 - (1 - k) ** 1.35) + (k < 1 ? Math.sin(k * 23) * 1.8 + Math.sin(k * 51) : 0)]; }).filter(q => q[0] > me[0]);
  const on = (l, p) => { const i = l.findIndex(q => q[0] >= p), a = l[i - 1], b = l[i]; return a && b ? a[1] + (b[1] - a[1]) * (p - a[0]) / (b[0] - a[0]) : (b || l[l.length - 1])[1]; }, pin = (p, y, c) => `<path d="M${p} ${y}v-25" stroke="var(--pole)" stroke-width="2.4" stroke-linecap="round"/><path d="M${p} ${y - 25}c-6-3-10 2.5-17 0v11c7 2.5 11-3 17 0z" fill="var(--${c})"/>`;
  const next = X.goals && ahead(X), nx = next && next.kg > r.kg ? px(next.end) : W, ny = nx < gx - 30 ? on([me, ...road], nx) : null, won = (X.goals || []).filter(q => q.done && q.kg > r.kg).map(q => px(q.done)); // les objectifs du mois : celui qui vient, sauf tout près de l'arrivée, et ceux qu'il a atteints
  const far = (y, a, s, n) => Array.from({ length: n + 1 }, (_, i) => { const p = i / n * W; return [p, y - a * (.55 + Math.sin(s + i * 2.4) * .28 + Math.sin(s * 1.7 + i * 5.1) * .2) * (1 - .8 * Math.exp(-(((p - gx) / (W * .2)) ** 2)))]; });
  const end = [W + 4, goal[1] + (goal[1] < me[1] ? 26 : 5)], base = l => `0,${H} ${line2(l)} ${W},${H}`, face = [me, ...road, end, [W, H], [me[0] + 58, H], [me[0] + 30, me[1] + 104], [me[0] + 38, me[1] + 74], [me[0] + 12, me[1] + 52], [me[0] + 16, me[1] + 30], [me[0] - 3, me[1] + 16]], when = r?.eta && r.days ? month(r.eta) : '', drop = goal[0] - me[0] < 34 ? 15 : 0, lx = Math.min(gx, (W + col) / 2 - 10 - when.length * 3.6), pt = (d, o) => `<path d="M${line2(d).replace(/ /g, 'L')}" ${o}/>`;
  el.setAttribute('viewBox', `0 0 ${W} ${H}`); el.setAttribute('role', 'img'); el.setAttribute('aria-label', r ? `De ${fr(first)} à ${fr(to)} kg${when ? `, arrivée prévue ${when}` : ''}${ny == null ? '' : `. Prochaine étape : ${fr(next.kg)} kg ${month(next.end)}`}` : 'Montagne au soleil couchant');
  const stop = (o, c, a = 1) => `<stop offset="${o}" style="stop-color:${c};stop-opacity:${a}"/>`, lin = (id, y1, y2, s) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${y1}" x2="0" y2="${y2}">${s}</linearGradient>`;
  el.innerHTML = `<defs>${lin('sky', 0, down + 6, stop(0, 'var(--s0)') + stop(.42, 'var(--s1)') + stop(.7, 'var(--s2)') + stop(.88, 'var(--s3)') + stop(1, 'var(--s4)'))}<radialGradient id="glow">${stop(0, 'var(--sun)', .95) + stop(.32, 'var(--s4)', .6) + stop(1, 'var(--s3)', 0)}</radialGradient>
    ${lin('mass', up, H, stop(0, 'var(--m3)') + stop(1 - 26 / (H - up), 'var(--m3)') + stop(1, 'var(--bg)'))}${lin('lit', up, down + 40, stop(0, 'var(--lit)') + stop(1, 'var(--lit)', 0))}${lin('mist', H - 26, H, stop(0, 'var(--bg)', 0) + stop(1, 'var(--bg)'))}</defs>
    <rect width="${W}" height="${H}" fill="url(#sky)"/><circle cx="${gx}" cy="${goal[1] - 26}" r="120" fill="url(#glow)"/><circle cx="${gx}" cy="${goal[1] - 24}" r="31" fill="var(--sun)"/>
    <polygon points="${base(far(down + 4, 74, 2.2, 9))}" fill="var(--m1)" opacity=".8"/><polygon points="${base(far(down + 12, 56, 5.1, 13))}" fill="var(--m2)"/>
    <polygon points="${base([[0, climb[0][1]], ...climb, ...walk, ...road, end])}" fill="url(#mass)"/><polygon points="${line2(face)}" fill="url(#lit)"/><rect y="${H - 26}" width="${W}" height="26" fill="url(#mist)"/>
    ${old.length > 3 ? pt([...climb, walk[0]], 'fill="none" stroke="var(--trail)" stroke-width="2.5" stroke-linejoin="round" opacity=".5"') : ''}${walk.length > 1 ? pt(walk, 'fill="none" stroke="var(--trail)" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"') : ''}${road.length > 1 ? pt([me, ...road], 'fill="none" stroke="var(--trail)" stroke-width="3.4" stroke-linecap="round" stroke-dasharray=".1 8.5"') : ''}
    ${won.map(p => pin(p, on(walk, p), 'good')).join('')}${ny == null ? '' : `${pin(nx, ny, 'camp')}${nx < gx - 62 ? `<text class="next" x="${nx - 9}" y="${ny + (nx - me[0] < 34 ? 37 : 24)}">${fr(next.kg)} kg</text>` : ''}`}
    <path d="M${gx} ${goal[1] + 1}v-46" stroke="var(--pole)" stroke-width="3" stroke-linecap="round"/><path d="M${gx} ${goal[1] - 45}c-9-5-17 4-29 0v18c12 4 20-5 29 0z" fill="var(--flag)"/>
    ${r ? `<circle class="halo" cx="${me[0]}" cy="${me[1]}" r="18" fill="var(--trail)" opacity=".28"/><circle cx="${me[0]}" cy="${me[1]}" r="9" fill="var(--trail)"/><circle cx="${me[0]}" cy="${me[1]}" r="5" fill="var(--flag)"/><text x="${gx}" y="${goal[1] + 24 + drop}">${fr(to)} kg</text>${when ? `<text class="when" x="${lx}" y="${goal[1] + 42 + drop}">${when}</text>` : ''}` : ''}`;
}
// La courbe de « Corps » : la tendance (moyenne sur 7 jours), et chaque mesure en point pâle. Tous les chiffres écrits sont de vraies mesures : le plus haut, le plus bas, et le jour où le doigt se pose. Celle de la balance finit sur la dernière pesée, le grand chiffre
function draw() {
  peak(); const el = $('chart'); if (!el) return;
  const W = el.clientWidth, H = el.clientHeight, side = Math.max(18, W / 2 - 280), T = today(), scale = ['w', 'bf', 'mm'].includes(metric), out = scale ? C.odd(days(), C.addDays(T, -100), T) : new Set(), a = C.series(days(), metric, C.addDays(T, -90), T).filter(p => !out.has(p.d)); // une pesée ignorée écraserait l'échelle
  el.setAttribute('viewBox', `0 0 ${W} ${H}`); el.onpointerdown = el.onpointermove = el.onpointerup = el.onpointerleave = el.onpointercancel = null;
  if (a.length < 2) { el.innerHTML = `<text x="${side}" y="40">Pas assez de mesures sur 90 jours.</text>`; return; }
  const x0 = C.dayNum(a[0].d), x1 = C.dayNum(T), avg = a.map(p => ({ d: p.d, v: C.mean(a.filter(q => q.d <= p.d && q.d > C.addDays(p.d, -7)).map(q => q.v)) })), mark0 = X.goals && ahead(X), to = metric === 'w' && X.road ? mark0?.kg ?? X.road.kg : null, aim = to != null && Math.abs(to - X.st.now) < 3 ? to : null, vs = a.map(p => p.v).concat(aim ?? []), lo = Math.min(...vs), hi = Math.max(...vs), room = (hi - lo) || 1;
  const px = d => (C.dayNum(d) - x0) / (x1 - x0 || 1) * (W - side - 12), Y = v => 30 + (hi - v) / room * (H - 92), dots = a.map(p => [px(p.d), Y(p.v)]), pts = avg.map((p, i) => scale && i === a.length - 1 ? dots[i] : [px(p.d), Y(p.v)]), last = pts[pts.length - 1], dp = hi > 99 ? 0 : 1, foot = H - 30;
  const spot = aim == null ? null : [[0, -8], [1, -8], [0, 19], [1, 19]].map(([r, dy]) => ({ r, dy, k: Math.min(26, ...pts.concat(dots).filter(q => r ? q[0] > W - side - 125 : q[0] < side + 125).map(q => Math.abs(q[1] - Y(aim) - dy + 5))) })).reduce((a, b) => b.k > a.k ? b : a); // le nom de la ligne à atteindre se met là où la courbe passe le plus loin : à gauche ou à droite, dessus ou dessous
  const mark = (f, dy) => { const i = dots.indexOf(dots.reduce((m, q) => f(q[1], m[1]) ? q : m)); return i > dots.length - 4 || aim != null && Math.abs(dots[i][1] + dy - 5 - Y(aim)) < 13 ? '' : `<text x="${C.clamp(dots[i][0], side + 16, W - side - 20)}" y="${dots[i][1] + dy}" text-anchor="middle">${fr(a[i].v, dp)}</text>`; };
  el.innerHTML = `<defs><linearGradient id="wash" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--curve);stop-opacity:.34"/><stop offset="1" style="stop-color:var(--curve);stop-opacity:0"/></linearGradient></defs><polygon points="${line2([[pts[0][0], foot], ...pts, [last[0], foot]])}" fill="url(#wash)"/>
    ${aim == null ? '' : `<path d="M0 ${Y(aim)}H${W}" stroke="var(--mute)" stroke-width="1.5" stroke-dasharray="6 4"/><text class="aim" x="${spot.r ? W - side : side}" y="${Y(aim) + spot.dy}"${spot.r ? ' text-anchor="end"' : ''}>${mark0 ? cap(month(mark0.end)) : 'Objectif'} ${fr(aim)} kg</text>`}${dots.map(q => `<circle cx="${q[0]}" cy="${q[1]}" r="2.2" fill="var(--mute)" opacity=".4"/>`).join('')}
    <polyline points="${line2(pts)}" fill="none" stroke="var(--curve)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>${mark((q, m) => q < m, -10)}${mark((q, m) => q > m, 20)}<circle cx="${last[0]}" cy="${last[1]}" r="7" fill="var(--curve)" stroke="var(--bg)" stroke-width="3"/>
    <text x="${side}" y="${H - 8}">${nice(a[0].d)}</text><text x="${W - side}" y="${H - 8}" text-anchor="end">aujourd’hui</text><g id="read"></g>`;
  const v0 = $('lv').innerHTML, h0 = $('lh').textContent, off = () => { $('read').innerHTML = ''; $('lv').innerHTML = v0; $('lh').textContent = h0; };
  el.onpointerdown = el.onpointermove = e => { if (e.pointerType !== 'mouse' && !e.buttons) return; const p = e.clientX - el.getBoundingClientRect().left, i = dots.reduce((m, q, i) => Math.abs(q[0] - p) < Math.abs(dots[m][0] - p) ? i : m, 0); $('read').innerHTML = `<path d="M${dots[i][0]} 8V${foot}" stroke="var(--ink)" stroke-width="1" opacity=".5"/><circle cx="${dots[i][0]}" cy="${dots[i][1]}" r="6" fill="var(--ink)" stroke="var(--bg)" stroke-width="3"/>`; $('lv').innerHTML = fr(a[i].v, dp) + `<small>${UNIT[metric][1].trim()}</small>`; $('lh').textContent = cap(nice(a[i].d)); };
  el.onpointerup = el.onpointerleave = el.onpointercancel = off;
}
// Le repos et l'exercice en cours survivent à une page rechargée en pleine séance
let held = ''; function hold() { const v = restT || at ? JSON.stringify({ restT, restAll, at, key: X.key }) : ''; if (v === held) return; held = v; if (v) ls.set('repos', v); else ls.del('repos'); }
function resume() { const q = ls.json('repos'); if (!q) return; if (q.restT > Date.now() - 3e5) { restT = q.restT; restAll = q.restAll || 1; } if (q.at && ctx().key === q.key) at = q.at; }
function tick() { const e = $('restv'); if (!restT || !e) return; const s = Math.ceil((restT - Date.now()) / 1000); e.textContent = s > 0 ? `Repos ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'C’est reparti'; e.previousElementSibling.style.transform = `scaleX(${C.clamp((restT - Date.now()) / restAll, 0, 1)})`; }
setInterval(() => { tick(); asleep(); }, 500);
// Pendant un exercice, l'écran reste allumé : plus à déverrouiller le téléphone entre deux séries. Dix minutes sans y toucher, et il se verrouille comme d'habitude
let lock = null, touched = 0; const training = () => location.hash === '#seance/go' && !document.hidden && Date.now() - touched < 6e5;
function awake() { // Safari ne l'accorde qu'au moment d'un toucher : tant qu'il manque, chaque toucher le redemande
  touched = Date.now(); if (lock || !training() || !navigator.wakeLock) return; const l = lock = {}, off = () => { if (lock === l) lock = null; };
  navigator.wakeLock.request('screen').then(w => { l.w = w; w.addEventListener('release', off); if (lock !== l) w.release().catch(() => {}); }).catch(off);
}
function asleep() { if (lock && !training()) { lock.w?.release().catch(() => {}); lock = null; } }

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

/* ---------- Mesures envoyées par le raccourci de l'iPhone ---------- */
// L'app interroge Gmail elle-même, sans passer par Claude : cela n'entame pas la limite d'utilisation. Elle cherche un seul objet, n'ouvre que ces e-mails-là, et ne modifie rien dans la boîte
const MAIL = { query: 'subject:"Coach muscu" newer_than:30d', pageSize: 40 }, DENIED = ['consent_denied', 'not_in_manifest'], NOMAIL = [...DENIED, 'not_granted', 'consent_required', 'cancelled'], CUT = ['server_not_connected', 'needs_reauth'], HELD = ['approval_required', 'blocked_by_policy'];
const SENT = { w: 'poids', bf: 'masse grasse', steps: 'pas', sleep: 'sommeil', rhr: 'pouls' }, and = l => l.length > 1 ? `${l.slice(0, -1).join(', ')} et ${l.at(-1)}` : l[0];
let mailAt = 0, mailing = false, mailSaid = '';
const noWeigh = d => { const k = mk('body-', d), { t, ...old } = days()[d], { w, bf, mm, vf, ...rest } = old; put(k, d, { ...rest, x: 1 }); return () => put(k, d, old); }; // rend de quoi annuler
const unsend = add => { for (const d in add) { const { t, ...cur } = days()[d] || {}; for (const k in add[d]) if (cur[k] === add[d][k]) { delete cur[k]; if (k === 'w') cur.x = 1; } put(mk('body-', d), d, cur); } }; // « Annuler » : ce qui a changé depuis reste
const mailText = r => { let s = ''; (function walk(q) { if (typeof q === 'string') s ||= q; else if (typeof q?.plaintextBody === 'string') s = q.plaintextBody; else if (q && typeof q === 'object') Object.values(q).forEach(v => typeof v === 'object' && walk(v)); })(r?.payload ?? r); return s; };
async function openMails(mcp, list) { // les e-mails complets pas encore lus, du plus récent au plus ancien, un par jour d'envoi : chacun raconte plusieurs jours
  const key = q => `${q.d} ${String(q.m).padStart(4, '0')}`, l = list.sort((a, b) => key(a) < key(b) ? 1 : -1), seen = ui('mail')?.at || '', out = [];
  for (const q of l.filter((q, i) => key(q) > seen && l.findIndex(o => o.d === q.d) === i).slice(0, 8)) out.push(Imports.parseHealth(mailText(await mcp.callTool('Gmail', 'get_message', { messageId: q.id, messageFormat: 'PLAIN_TEXT' })), q));
  return { read: out, at: out.length ? key(l[0]) : seen, last: l[0] };
}
async function readMail(asked) { // asked : par le bouton. Sinon à l'ouverture, au plus toutes les dix minutes, et jamais avant d'avoir reçu les données du compte
  if (mailing || !asked && (!ui('mail') || !synced || document.hidden || Date.now() - mailAt < 6e5)) return;
  if (!synced) { mailSaid = window.claude?.use && !solo ? 'Tes données arrivent. Réessaie dans un instant.' : 'Ça ne marche que dans l’app ouverte depuis Claude.'; return render(); }
  mailing = true; mailAt = Date.now(); if (asked) { mailSaid = 'Recherche dans Gmail…'; render(); }
  try {
    const mcp = await claude.use('mcp'); if (!mcp) throw { code: 'not_granted' };
    const r = await mcp.callTool('Gmail', 'search_threads', MAIL), got = Imports.parseMails(r?.payload ?? r, C.iso(new Date())), box = await openMails(mcp, got.health), day = d => d === today() ? 'aujourd’hui' : nice(d), all = {}, add = {}, had = days();
    for (const o of [...box.read, got.days]) for (const d in o) all[d] = { ...o[d], ...all[d] }; // l'e-mail le plus récent a raison
    for (const d in all) for (const k in all[d]) if (!(had[d]?.[k] ?? 0) && !(had[d]?.x && (k === 'w' || k === 'bf'))) (add[d] ??= {})[k] = all[d][k]; // une valeur déjà notée, corrigée ou supprimée à la main reste telle quelle
    if (asked || ui('mail')) { // coupé pendant la recherche : rien ne se note
      if (!ui('mail') || box.read.length) setUi('mail', { on: 1, ...(box.at && { at: box.at }) });
      const l = Object.keys(add).sort(), ws = l.filter(d => add[d].w), ks = Object.keys(SENT).filter(k => l.some(d => add[d][k] != null)), only = ks.length === 1 && ws.length > 0, old = Object.keys(got.days).sort().pop();
      const names = ks.map(k => k === 'w' && ws.length === 1 ? `${fr(add[ws[0]].w)} kg` : SENT[k]), miss = box.read[0] ? Object.keys(SENT).filter(k => !Object.values(box.read[0]).some(o => o[k] != null)) : [], none = miss.length === 5;
      addDays(add); ready();
      mailSaid = none && !l.length ? 'E-mail reçu, mais vide. Ouvre l’app Santé, touche ta photo en haut, « Apps », « Raccourcis », et autorise tout. Puis relance le raccourci.'
        : (only ? ws.length > 1 ? `${ws.length} pesées notées.` : dot(`Noté : ${fr(add[ws[0]].w)} kg, ${day(ws[0])}`) : l.length ? `Noté : ${and(names)}.` : box.last ? dot(`Rien de nouveau. Dernier e-mail : ${day(box.last.d)}`) : old ? dot(`Rien de nouveau. Dernière reçue : ${fr(got.days[old].w)} kg, ${day(old)}`) : got.bare ? 'E-mail reçu, mais sans la date : ajoute un espace puis « Date de début » dans l’objet.' : got.n ? 'E-mail reçu, mais illisible : supprime le raccourci, puis ajoute-le de nouveau.' : 'Relié. Aucun e-mail du raccourci pour l’instant : lance-le une fois, puis vérifie.') + (miss.length && !none ? ` Rien pour : ${and(miss.map(k => SENT[k]))}.` : '');
      if (l.length) toast(reached(ws) || (only ? ws.length > 1 ? `${ws.length} pesées reçues de Santé` : `Pesée reçue de Santé : ${fr(add[ws[0]].w)} kg` : `Reçu de Santé : ${and(names)}`), () => unsend(add));
    }
  } catch (e) {
    if (DENIED.includes(e?.code) && ui('mail')) { drop('mail'); if (!asked) toast('Santé automatique arrêtée : Gmail n’est plus autorisé'); } // accès retiré : ne plus rien demander tout seul, mais le dire
    mailSaid = NOMAIL.includes(e?.code) ? 'Gmail n’est pas autorisé. Touche « ••• » tout en haut, « Plus », « Autorisations » (ou « Permissions »), active Gmail, puis touche encore ce bouton.' : CUT.includes(e?.code) ? 'Gmail n’est plus relié à Claude : reconnecte-le dans les réglages de Claude, rubrique Connecteurs.' : HELD.includes(e?.code) ? 'Claude bloque cette recherche : autorise Gmail dans les réglages de Claude, rubrique Connecteurs.' : 'Gmail ne répond pas. Réessaie plus tard.';
  }
  mailing = false; asked && ui('mail') ? render(true) : soft();
}

/* ---------- Actions ---------- */
const AIERR = {
  not_granted: 'Claude n’est pas autorisé sur cette page. Recharge-la pour pouvoir l’autoriser.',
  rate_limited: 'Limite d’utilisation de Claude atteinte : réessaie plus tard.', session_expired: 'Reconnecte-toi à Claude, puis réessaie.',
  images_unavailable: 'Les images ne passent pas ici : décris le repas avec des mots.', image_rejected: 'Image illisible : essaie avec une autre.',
  slow: 'Claude met trop de temps à répondre. Ton envoi est gardé : réessaie.',
  invalid_json: 'Claude n’a pas su estimer ce repas : réessaie, ou aide-le avec des mots.', refused: 'Claude n’a pas répondu à cette demande : réessaie.', empty_completion: 'Claude n’a pas répondu à cette demande : réessaie.'
};
const WEIGHERR = { images_unavailable: 'Les images ne passent pas ici : tape ton poids.', invalid_json: 'Claude n’a pas su lire cette image : réessaie, ou tape ton poids.' };
function aiError(e) { if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(e?.code)) sample = null; if (e?.code === 'images_unavailable') canImg = 0; return AIERR[e?.code] || (sample ? 'Claude ne répond pas pour le moment : vérifie ta connexion, puis réessaie.' : 'Claude n’est pas disponible ici. Le reste de l’app marche sans lui.'); }
const copy = async (text, ok) => { try { await navigator.clipboard.writeText(text); toast(ok); } catch { toast('Copie refusée par le navigateur'); } };
let onto = null; // la carte qui attend une image de plus, ou 'joint' : le message en cours
const pick = id => { const e = $(id); e.value = ''; e.click(); }; // ouvre l'appareil photo ou la photothèque
const ACT = {
  mail() { readMail(true); }, unmail() { const old = ui('mail'); drop('mail'); mailSaid = ''; render(true); toast('L’app ne cherche plus dans Gmail', () => setUi('mail', { on: 1, ...(old.at && { at: old.at }) })); },
  pics() { onto = null; pick('pics'); }, clip() { onto = 'joint'; pick('pics'); }, scale() { pick('scale'); },
  undo() { undo?.(); $('toast').className = ''; render(); },
  norest() { restT = null; render(); }, more() { restT = Math.max(restT, Date.now()) + 30000; restAll = Math.max(restAll, restT - Date.now()); tick(); hold(); },
  allback() { const { no } = profile(); setProfile({ no: [] }); render(); toast('Tout est remis', () => setProfile({ no })); },
  nofood() { food = null; render(); $('f-n')?.focus(); },
  next() { at = later(X, here(X)) || 'tap'; fix = null; render(true); }, back() { at = null; render(true); }, // back : du tapis aux exercices passés
  fixed() { const w = ui('s-' + X.key)?.v?.[fix] || {}, bad = wrong(X.s.ex.find(e => fix.startsWith(e.id + '-')), C.num(w.kg) ?? 0, Math.round(C.num(w.reps) ?? 0)); if (bad) return toast(cap(bad)); if (much(X.s.ex.find(e => fix.startsWith(e.id + '-')), C.num(w.kg) ?? 0, Math.round(C.num(w.reps) ?? 0), fix)) return; fix = null; render(); },
  now() { setUi('s-' + X.key, { v: ui('s-' + X.key).v, d: today() }); render(); },
  clear() { const id = 's-' + X.key, old = ui(id); drop(id); restT = at = fix = null; render(true); toast('Saisie effacée', () => setUi(id, old)); },
  cycle() { const old = profile().start, r = ctx().road, aim = r ? { kg: r.kg, d: r.d } : profile().aim; setProfile({ start: C.addDays(today(), lifts()[0]?.d === today() ? 1 : 0), aim }); render(); toast('Cycle redémarré en semaine 1', () => setProfile({ start: old })); }, // l'objectif, lui, ne bouge pas
  backup() { copy(JSON.stringify({ coach: 1, store }), 'Sauvegarde copiée : colle-la dans Notes'); },
  shop() { copy(shopList(ctx()).map(q => `${q.n} : ${weight(q.g)}${q.u ? ` (${q.u})` : ''}`).join('\n'), 'Liste copiée'); },
  async wipe() {
    if (!wiping) { wiping = true; render(); toast('Appuie encore une fois pour effacer mesures, repas, séances et profil'); setTimeout(() => { if (wiping) { wiping = false; soft(); } }, 6000); return; }
    wiping = false; const gone = Object.keys(store).filter(k => k !== 'profile'); coach = note = ''; food = foodDay = restT = pending = at = fix = null; asks.forEach(c => c.abort()); asks.clear(); shots = []; keepShots(); ls.del('dit'); tray = []; keepTray();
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
    const min = Math.round(walked(v)); if (min < 0 || min > 180) { at = 'tap'; goTo('seance/go', () => $('reps-tap').focus()); return toast(`Tapis : ${fr(min, 0)} min semble faux`); }
    const id = uid(), k = mk('lift-', d), old = ui('s-' + x.key), dur = old.a && d === x.T ? Math.round((Date.now() - old.a) / 6e4) : 0; put(k, id, { d, at: Date.now(), name: x.key, ...(x.prog.deload ? { deload: true } : {}), ...(min ? { run: { min } } : {}), ...(dur >= 15 && dur <= 240 && { dur }), ex }); // dur : de la première série au dernier bouton, si tout a été noté sur place
    drop('s-' + x.key); drop('pick'); restT = at = fix = null; saved = id; goTo('seance/bilan');
    toast('Séance enregistrée', () => { put(k, id, { del: 1 }); setUi('s-' + x.key, old); setUi('pick', { d: today(), n: x.key }); saved = null; goTo('seance/go'); });
  },
  async coach() {
    const x = ctx(), wk = Object.entries(x.intake).filter(([d]) => d > C.addDays(x.T, -14)).sort();
    const data = { date: x.T, profil: { sexe: x.p.sex, age: x.p.age, taille: x.p.height, annees_de_musculation: x.p.years ?? 3, seances_par_semaine: x.p.freq, repartition: 'Push, Pull, Legs, puis Haut le quatrième jour de la semaine, Bas s’il y en a un cinquième', materiel: x.p.equip }, mesures: { ...x.st, kg: undefined, log: undefined }, objectif: x.road && { poids_vise: x.road.kg, depuis: x.road.d, poids_au_depart: x.road.from, reste_kg: x.road.left, arrivee_prevue: x.road.eta }, objectif_du_mois: x.goals && { poids: step(x).kg, avant_le: step(x).end, atteint_le: step(x).done }, cible: x.t, repas_par_jour: Object.fromEntries(wk), cycle: { semaine: x.prog.week + 1, phase: x.prog.phase }, series_par_muscle: x.prog.volume, seances: x.L.slice(0, 8).map(l => ({ date: l.d, nom: l.name, decharge: !!l.deload, tapis: l.run?.min || 0, exercices: l.ex })) };
    busy = true; coach = ''; render();
    try { const r = await within(sample(`Tu es coach de musculation et de nutrition. Fais le bilan de cette personne en français, tutoiement, texte simple sans markdown, 180 mots au plus : 1) ce que disent les données, 2) les deux ou trois changements prioritaires pour les 7 prochains jours, chiffrés. N'invente aucune donnée ; dis ce qui manque. "cible" est calculée par l'app d'après ces mesures : reprends ses chiffres au lieu d'en donner d'autres, sauf si les données la contredisent, et dis alors pourquoi. "objectif" est le poids visé, "objectif_du_mois" l'étape en cours : dis où elle en est de cette étape et ce qui l'en rapproche le plus, sans pousser à perdre plus vite pour tenir la date. L'impédancemétrie est imprécise. Pas de déficit agressif ni de diagnostic médical ; si un signe inquiète, conseille un professionnel. Dans "mesures" : now = dernière pesée en kg, le jour wd ; c'est le poids que l'app lui montre, cite celui-là. w = moyenne sur 7 jours, fat = dernière masse grasse en %, bf = moyenne sur 14 jours, rate = kg par semaine, comp = variation de masse grasse (fat) et maigre (lean) en kg, sd = date des derniers pas connus, pulseUp = hausse du pouls au repos en deux mois (by, en battements). La semaine qui suit "depuis", le poids perdu est surtout de l'eau, que la balance compte en masse maigre. Dans "repas_par_jour" : p = protéines en g, n = nombre de repas notés, un jour avec peu de repas est incomplet. "rir" = répétitions en réserve prévues, "tapis" = minutes de marche en fin de séance.\nDonnées : ${JSON.stringify(data)}`, { onText: ({ text }) => { coach = text; const e = $('coach'); if (e) e.textContent = text; } })); coach = r.text + (r.truncated ? '\n(réponse coupée)' : ''); }
    catch (e) { coach = e?.text ? e.text + '\n(réponse interrompue)' : aiError(e); if (!sample) toast(coach); }
    busy = false; soft();
  }
};
function tuned(q) { // le dessin et les prévisions suivent le nombre
  const kg = C.num(q.value) ?? C.num(q.placeholder), e = $('gear') && q.dataset.f === 'kg' && X.s.ex.find(e => q.dataset.d.startsWith(e.id + '-')); if (e) $('gear').innerHTML = tool(e, kg);
  if (q.id === 'a-kg') $('aimed').innerHTML = aimed(X, kg);
}
const showMeal = m => { opened.add('m-' + m); return () => { const el = $('m-' + m); el?.scrollIntoView({ block: 'nearest' }); el?.querySelector('.list')?.lastElementChild.scrollIntoView({ block: 'nearest' }); }; }; // après un ajout, le repas s'ouvre sur ce qui vient d'être noté
const bring = e => e?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); // ce qui vient de s'ouvrir ne reste pas sous la barre du bas
const reach = () => main.querySelector('.act .go')?.scrollIntoView({ block: 'nearest' }); // le bouton de la série ne reste jamais sous la barre du repos
// Un doigt qui touche deux fois ne valide pas deux séries et ne note pas deux repas : au même endroit, un autre bouton vient de prendre la place
let last = 0; const twice = () => Date.now() - last < 350, took = () => { last = Date.now(); };
document.addEventListener('click', e => {
  if (e.target.matches('.pick input') && matchMedia('(pointer:fine)').matches) try { e.target.showPicker(); } catch {} // à la souris, un champ date transparent ne s'ouvre pas tout seul
  if (e.target.closest('a[href^="#"]')) spot[location.hash || '#jour'] = scrollY;
  const f = e.target.closest('summary')?.parentElement; if (f) { opened[f.open ? 'delete' : 'add'](f.id); if (!f.open) requestAnimationFrame(() => bring(f)); }
  const b = e.target.closest('button'); if (e.target.closest('#toast') && !b) $('toast').className = ''; if (!b) return; const D = b.dataset; // un toucher ferme le message
  if (D.a) return void ACT[D.a](); if (D.go) return void (D.go === 'repas/noter' ? goTo(D.go, dictate, true) : goTo(D.go));
  if (D.at) { at = D.at; fix = null; goTo('seance/go'); }
  if (D.fix) { fix = D.fix; render(true); reach(); }
  if (D.metric) { metric = D.metric; render(); }
  if (D.by) { // − et + partent de la valeur affichée, saisie ou proposée
    const q = $(D.for), v = C.num(q.value) ?? C.num(q.placeholder) ?? 0, e = q.dataset.f === 'kg' && X.s.ex.find(e => q.dataset.d.startsWith(e.id + '-')), by = D.by * (e ? C.step(e, v, C.hist(X.L, e.name)) : 1), to = !v && D.from ? +D.from : Math.max(e || q.id === 'reps-tap' ? 0 : 1, v + by); if (to === v) return;
    q.value = fr(to, 2); if (q.dataset.d) edit(X.key, v => { (v[q.dataset.d] ??= {})[q.dataset.f] = q.value; }, true); tuned(q);
  }
  if (D.done) {
    if (twice()) return;
    const k = D.done, w = ui('s-' + X.key)?.v?.[k] || {}, id = k.split('-')[0], reps = Math.round(C.num(w.reps) ?? +D.reps), bad = wrong(X.s.ex.find(e => e.id === id), C.num(w.kg) ?? +D.kg, reps);
    if (bad) { $((reps > 0 && reps <= 100 ? 'kg-' : 'reps-') + k).focus(); return toast(cap(bad)); }
    const e = X.s.ex.find(e => e.id === id), set = { kg: C.num(w.kg) ?? +D.kg, reps }; if (much(e, set.kg, reps, k)) return;
    edit(X.key, v => { const q = (v[k] ??= {}); q.ok = true; if (C.num(q.kg) == null) q.kg = D.kg.replace('.', ','); if (C.num(q.reps) == null) q.reps = D.reps; });
    X = ctx(); const over = ended(X.s.ex.find(e => e.id === id), X.draft.v); if (over) at = later(X, id) || null; restAll = D.rest * 1000; restT = over && here(X) === 'tap' ? null : Date.now() + restAll; took(); render(over); if (!over) reach(); // exercice fini : passe au suivant
    const won = feat(X, e, +k.split('-')[1], set); if (won?.top) cheer(e.name, set, won.was);
  }
  if (D.undone) { const k = D.undone, id = 's-' + X.key, old = ui(id); edit(X.key, v => { delete v[k]; }); fix = null; render(); toast('Série enlevée', () => setUi(id, old)); }
  if (D.who) { const go = pending.done; pending = null; try { imported(go(+D.who)); } catch (e) { say(e.message); } render(); }
  if (D.dell) { const l = lifts().find(q => q.id === D.dell), k = mk('lift-', l.d), { id, ...v } = l; put(k, id, { del: 1 }); render(); toast('Séance supprimée', () => put(k, id, v)); }
  if (D.addset) { const [id, i] = D.addset.split('|'); mend(id, ex => { ex[i].sets.push({ ...ex[i].sets.at(-1) }); }); render(); }
  if (D.delset) { const [id, i, j] = D.delset.split('|'), back = mend(id, ex => { if (ex.length < 2 && ex[i].sets.length < 2) return 'c’est la dernière série : supprime plutôt la séance'; ex[i].sets.splice(j, 1); }); render(); if (back) toast('Série enlevée', back); }
  if (D.idea) { const i = +D.idea; if (location.hash === '#repas/menu') { plan3 = i; render(); } else goTo('repas/menu', () => { plan3 = i; render(true); }); }
  if (D.skip) { const old = ui('skip'); setUi('skip', { d: today(), a: [...putOff(), D.skip] }); render(); toast('Remis à plus tard', () => setUi('skip', old || { d: '', a: [] })); }
  if (D.top) { if (twice()) return; const { say, ...q } = extra(ctx()), id = uid(); relog({ id, ...q, d: today(), m: nowSlot(), at: Date.now() }); took(); render(); toast(`Noté\u00a0: ${q.n}`, () => unlog(id)); }
  if (D.tile) { const id = 'm-' + D.tile, on = !opened.has(id); for (const i of [4, 5, 6]) opened.delete('m-' + i); if (on) opened.add(id); render(); bring($(id)); }
  if (D.week) { week = Math.max(0, week + +D.week); render(true); }
  if (D.delf) { const q = unlog(D.delf); render(); toast('Aliment supprimé', () => relog(q)); }
  if (D.add) { onto = D.add; pick('pics'); }
  if (D.unclip) { tray.splice(+D.unclip, 1); keepTray(); showTray(); }
  if (D.edit) { const s = shotOf(D.edit); ls.set('dit', JSON.stringify({ t: Date.now(), s: s.desc })); tray = pics(s).map((u, i) => ({ u, f: raw.get(s)?.[i] })); keepTray(); shots = shots.filter(q => q !== s); keepShots(); goTo('repas/noter', () => { foodDay = s.d === today() ? null : s.d; foodMeal = null; render(true); dictate(); }, true); } // le message revient dans son champ, avec ses images
  if (D.redo) ask(shotOf(D.redo), true);
  if (D.stop) stop(shotOf(D.stop));
  if (D.shut) { const s = shotOf(D.shut); shut(s); if (s.weigh && s.ids && location.hash === '#corps/pesee' && !shots.some(q => q.weigh)) goTo(back()[0]); } // comme « Enregistrer »
  if (D.none && shotOf(D.none).weigh) { const s = shotOf(D.none); unweigh(s); shut(s); toast('Pesée retirée', () => addDays(s.got, true)); }
  else if (D.none) { const s = shotOf(D.none), l = kept(s), off = (s.off || []).filter(q => !meals()[q.id]); l.forEach(q => unlog(q.id)); off.forEach(relog); shut(s); toast(off.length ? 'Tout est comme avant ce message' : spread(l).length > 1 ? 'Repas retirés' : 'Repas retiré', () => { l.forEach(relog); off.forEach(q => unlog(q.id)); }); }
  if (D.never) { const no = profile().no || []; setProfile({ no: [...no, D.never] }); render(); toast(`${D.never} : plus dans tes idées`, () => setProfile({ no })); }
  if (D.back) { setProfile({ no: profile().no.filter(n => n !== D.back) }); render(); }
  if (D.delw) { const back = noWeigh(D.delw); render(); toast('Pesée supprimée, un nouvel import ne la ramènera pas', back); }
  if (D.food) { food = found[D.food]; render(true); $('f-g').select(); $('f-g').focus(); }
  if (D.new) { food = fresh($('f-n').value); render(true); $('f-kcal').focus(); }
  if (D.span) { span += +D.span; picked = null; return render(); } if (D.bar) { picked = picked === D.bar ? null : D.bar; return render(); }
  if (D.day) { const kept = typed('form input'); goTo('repas', () => { foodDay = D.day >= today() ? null : D.day; if (D.in) opened.add('m-' + D.in); render(true); refill(kept); if (D.in) $('m-' + D.in).scrollIntoView({ block: 'nearest' }); }); }
  if (D.same) { if (twice()) return; const [d, m] = [D.same.slice(0, 10), +D.same.slice(10)], to = D.in ? +D.in : nowSlot(), l = eats(d, m).filter(q => !apart(q)), on = tab() === 'jour' ? today() : fday(); addFood(l, on, to, mealDone(to, l)); took(); if (tab() === 'jour') render(); else goTo('repas', showMeal(to)); } // depuis « Jour », on y reste : la carte passe à la suite
  if (D.again) { if (twice()) return; const q = latest().find(q => q.n === D.again), m = nowSlot(); addFood([q], fday(), m); took(); after = showMeal(m); render(); }
  if (D.sip) { relog({ id: uid(), ...sip(D.sip), d: fday(), m: D.in < 4 ? +D.in : nowSlot(), at: Date.now() }); render(); }
  if (D.unsip) { const { g } = sip(D.unsip), q = eats(fday(), +D.in).filter(q => isSip(q, D.unsip)).at(-1); if (q?.g > g * 1.5) relog(scaled(q, q.g - g)); else if (q) unlog(q.id); render(); } // deux bières notées d'un coup : une de moins
  if (D.else) goTo('repas/noter', () => { foodMeal = +D.else; render(true); dictate(); }, true);
  if (D.say) tell($('f-n').value);
  if (D.ate) { if (twice()) return; const x = ctx(), [i, n] = D.ate.split('|').map(Number), q = three(x, lack(x), i).find(q => q.s === n); addFood(q.items, x.T, i, mealDone(i, q.items)); took(); goTo('repas', showMeal(i)); }
  if (D.shift) { const a = turns(), n = main.querySelector('.idea') ? 3 : 1; setUi('shift', { a: [0, 1, 2, 3].map(i => (a[i] || 0) + (i === +D.shift ? n : 0)) }); render(); }
});
document.addEventListener('focusin', e => { const q = e.target, was = q.value; if (q.matches('[data-d],[data-fg],[data-run],[data-set],#f-g')) setTimeout(() => document.activeElement === q && q.value === was && q.select()); }); // toucher un nombre le sélectionne : ce qu'on tape le remplace. Déjà tapé : on n'y touche plus
document.addEventListener('toggle', e => { if (e.target.id) opened[e.target.open ? 'add' : 'delete'](e.target.id); }, true);
document.addEventListener('input', e => {
  const D = e.target.dataset, id = e.target.id;
  if (D.d) edit(X.key, v => { (v[D.d] ??= {})[D.f] = e.target.value; }, true); if (D.f != null) tuned(e.target);
  if (id === 'ai-t') { const t = e.target.value.slice(0, 4000); grow(e.target); if (t.trim()) ls.set('dit', JSON.stringify({ t: Date.now(), s: t })); else ls.del('dit'); }
  if (id === 'f-n') suggest(); if (e.target.closest('#ffood')) sumFood();
});
document.addEventListener('change', e => {
  const el = e.target, D = el.dataset, now = () => { el.blur(); render(); };
  if (el.id === 'pick') { setUi('pick', { d: today(), n: el.value }); at = fix = null; now(); }
  if (el.id === 'sdate') { setUi('s-' + X.key, { v: ui('s-' + X.key)?.v || {}, d: el.value && el.value <= today() && near2(el.value) ? el.value : today() }); now(); }
  if (el.id === 'low') { setUi('low', { d: today(), on: el.checked }); render(); }
  if (el.id === 'f-u') { const q = $('f-g'), g = C.num(q.value) * parseFloat(el.dataset.was || initial(el)) / parseFloat(el.value); if (g > 0) q.value = fr(parseFloat(el.value) === 1 ? Math.round(g) : C.round(g, .5) || .5); el.dataset.was = el.value; sumFood(); }
  if (el.id === 'metric' && UNIT[el.value]) { metric = el.value; now(); }
  if (el.id === 'b-d') { if (near2(el.value)) weighDay = el.value; now(); }
  if (el.id === 'fday') { if (near2(el.value)) foodDay = !el.value || el.value >= today() ? null : el.value; now(); }
  if (D.alt) { // les séries déjà faites le suivent : seul le nom était faux. Ce qui n'est que proposé ou tapé valait pour l'autre exercice
    const to = X.s.ex.find(e => e.id !== D.alt && e.name === el.value)?.id, pair = { [D.alt]: to || D.alt, [to]: D.alt }; let n = 0; // to : notées sous le mauvais exercice de la séance, elles changent de place, avec celles de l'autre s'il en a
    if (ui('s-' + X.key)) edit(X.key, v => { const l = Object.entries(v).filter(([k]) => pair[k.split('-')[0]]); for (const [k] of l) delete v[k]; for (const [k, q] of l) if (q.ok) { const [i, j] = k.split('-'); v[pair[i] + '-' + j] = q; n += i === D.alt; } });
    at = D.alt; if (!to) setProfile({ swaps: { ...profile().swaps, [D.alt]: el.value } }); now(); if (n) toast(`${n > 1 ? `Tes ${n} séries passent` : 'Ta série passe'} sur « ${el.value} »`);
  }
  if (D.fg) { const q = meals()[D.fg], g = C.num(el.value); if (q && g > 0 && g <= 3000) relog({ id: D.fg, ...scaled(q, g) }); now(); if (!(g > 0 && g <= 3000)) toast('Entre 1 et 3 000 g'); }
  if (D.set) { const [k, id, i, j] = D.set.split('|'), v0 = C.num(el.value), back = mend(id, ex => { const q = ex[i].sets[j], v = C.num(el.value); if (v == null) return 'ce nombre n’est pas lisible'; q[k] = Math.round(v * (k === 'kg' ? 100 : 1)) / (k === 'kg' ? 100 : 1); return wrong({ kind: C.KIND[ex[i].n] }, q.kg, q.reps); }); now(); const top = back && k === 'kg' ? tops(lifts().filter(l => l.id !== id), lifts().find(l => l.id === id).ex[i].n) : 0; if (top && v0 > Math.max(top * 1.5, top + 15)) toast(`${fr(v0, 2)} kg ? Vérifie cette charge`, back); }
  if (D.run) { const { id, run, ...v } = lifts().find(l => l.id === D.run), min = Math.round(C.num(el.value) ?? -1); if (min >= 0 && min <= 180) put(mk('lift-', v.d), id, { ...v, ...(min && { run: { min } }) }); now(); if (min < 0 || min > 180) toast('Entre 0 et 180 minutes'); }
  if (D.shm) { const s = shotOf(D.shm); moveShot(s, s.d, +el.value); now(); }
  if (D.shd) { const s = shotOf(D.shd); if (el.value && el.value <= today() && near2(el.value)) moveShot(s, el.value, s.m); now(); }
  if (['pics', 'scale'].includes(el.id) && el.files[0]) { const s = el.id === 'pics' && shotOf(onto); if (s) join(s, [...el.files]); else if (el.id === 'pics' && onto === 'joint') clip([...el.files]); else snap([...el.files], el.id === 'scale'); }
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
      setProfile({ ...o, years, freq: +v('p-freq'), equip: v('p-equip'), plate: n('p-plate') });
    }
    e.target.reset(); render(first); toast(first ? 'Programme créé' : 'Réglages enregistrés');
  }
  if (f === 'fbody') { // le poids affiché compte tel quel
    const o = {}, L = { w: [30, 300], bf: [3, 65], mm: [10, 150] }, T = today(), odd = Object.keys(L).find(k => v('b-' + k).trim() && n('b-' + k) == null); if (odd) { $('b-' + odd).focus(); return toast('Ce nombre n’est pas lisible'); }
    const day = weighDay && weighDay < T ? weighDay : T; for (const k in L) { const q = n('b-' + k) ?? (k === 'w' && C.num($('b-w').placeholder) || null); if (q == null) continue; if (q < L[k][0] || q > L[k][1]) return toast('Une valeur semble fausse, vérifie-la'); o[k] = C.r1(q); }
    if (!Object.keys(o).length) return toast('Saisis ton poids');
    const was = X.st.wd && C.gap(X.st.wd, T) < 45 ? X.st.now : null; if (o.w && was && Math.abs(o.w - was) > Math.max(5, was * .07) && doubt(`w ${day} ${o.w}`, `${fr(o.w)} kg ? Ta dernière pesée est de ${fr(was)} kg.`)) return;
    addDays({ [day]: o }, true); opened.delete('fat'); goTo(back()[0]);
    toast(o.w && C.odd(days(), C.addDays(T, -365), T).has(day) ? 'Enregistrée, mais ignorée : trop loin de tes autres pesées' : o.w && reached([day]) || 'Pesée enregistrée');
  }
  if (f === 'faim') {
    const kg = C.r1(n('a-kg') ?? 0), old = profile().aim, min = C.lowest(X.p); if (kg < min || kg > 200) return toast(kg < min ? `${min} kg au minimum pour ta taille` : 'Vérifie ce poids');
    setProfile({ aim: aimFor(X, kg) }); goTo(ctx().goals ? 'corps/mois' : back()[0]); toast(`Poids visé : ${fr(kg)} kg`, () => setProfile({ aim: old }));
  }
  if (f === 'ffind') { const q = v('f-n').trim(); if (!q) return; if (!found[0] && sample !== null) return tell(q); food = found[0] || fresh(q); render(true); $(food.fresh ? 'f-kcal' : 'f-g').focus(); }
  if (f === 'ffood') { const q = readFood(); if (!q) return toast(food.fresh ? 'Vérifie les valeurs et la quantité' : 'Vérifie la quantité'); const m = +v('f-m'); addFood([q], fday(), m); food = null; goTo('repas', showMeal(C.booze(q.n) ? 4 : m)); }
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
  if (f === 'fai') { const t = v('ai-t'); if (clipping) return; if (t.trim()) { ls.del('dit'); e.target.reset(); } tell(t, tray); }
  const s = e.target.dataset.shot && shotOf(e.target.dataset.shot);
  if (s) { const t = v('say-' + s.id).trim().slice(0, 1000); if (!t && (s.ids || s.busy)) return toast(s.ids ? 'Dis ou écris ce qui change' : 'Dis ou écris ce qu’il faut savoir'); if (!s.ids && !spoken(s) && !s.weigh) Object.assign(s, placed(t, s.d, s.m)); s.fix = t; document.activeElement?.blur(); if (pics(s).length && canImg || s.desc || t) ask(s, true); else toast(s.weigh ? 'Renvoie la capture' : 'Dis ou écris ce que tu as mangé'); }
});
function turned() { // d'une page à son onglet : le jour choisi reste, et on retrouve sa place
  page = location.hash; const old = was, then = after; was = route(); after = food = foodMeal = fix = weighDay = week = plan3 = null; sure = ''; if (location.hash !== '#seance/bilan') saved = null; if (location.hash === '#corps/bilan') setUi('seen', { w: C.addDays(C.monday(today()), -7) }); if (was[1] && (old[0] !== was[0] || !old[1])) from = old[0]; if (old[0] !== was[0]) foodDay = null; if (long(was)) { const k = long(old), d = k ? span ? SPAN[k](span)[1] : today() : fday(); picked = null; span = spanOf(was[1], d); } render(true); if (old[0] === was[0] && old[1] && !was[1]) scrollTo(0, spot[location.hash] || 0); then?.();
  if (calm.matches) return;
  [...main.children].forEach((e, i) => e.id !== 'rest' && e.animate?.({ opacity: [0, 1], transform: ['translateY(10px)', 'none'] }, { duration: 220, delay: i * 30, fill: 'backwards', easing: 'cubic-bezier(.2,.8,.2,1)' }));
  for (const e of main.querySelectorAll('[data-up]')) { const to = +e.dataset.up, t0 = performance.now(), go = t => { const k = C.clamp((t - t0) / 600, 0, 1); if (!e.isConnected) return; e.textContent = fr(to * (1 - (1 - k) ** 3), 0); if (k < 1) requestAnimationFrame(go); }; requestAnimationFrame(go); } // les chiffres du résumé montent
}
// « Repas » se change de jour au doigt, « Semaine » et « Mois » de période : de gauche à droite on remonte le temps, de droite à gauche on revient, jamais plus loin qu'aujourd'hui. La page suit le doigt, puis l'autre jour arrive en face
const can = by => { const k = long(route()); return k ? by > 0 ? older(X, k) : span > 0 : by > 0 || !!foodDay; }; // y a-t-il quelque chose de ce côté
let glide = null; const slide = (from, o) => { glide?.cancel(); main.style.transform = ''; glide = calm.matches ? null : main.animate?.({ transform: [`translateX(${from}px)`, 'none'], opacity: [o, 1] }, { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' }); };
document.addEventListener('touchstart', e => { // tout l'écran : pendant que le jour arrive, une partie est encore vide, et un deuxième geste peut en partir
  const el = e.target, { clientX: x0, clientY: y0 } = e.touches[0], t0 = e.timeStamp; let dx = 0, by = 0, on = false; if (e.touches.length > 1 || !$('fday') && !$('days') || el.matches(FIELD) && el === document.activeElement || el.closest('nav,#toast')) return; // dans un champ en cours de saisie, le doigt déplace le curseur
  const all = f => { el[f]('touchmove', move, { passive: false }); el[f]('touchend', end); el[f]('touchcancel', end); }; // posés sur l'élément touché : ils arrivent encore si la page se redessine sous le doigt
  const move = e => {
    const q = e.touches[0], dy = q.clientY - y0; dx = q.clientX - x0; if (e.touches.length > 1) return end(e); // deux doigts : un zoom
    if (!on) { if (Math.hypot(dx, dy) < 10) return; if (Math.abs(dx) < Math.abs(dy) * 1.5) return all('removeEventListener'); on = true; glide?.cancel(); } // plutôt vers le haut ou le bas : la page défile, comme d'habitude
    if (e.cancelable) e.preventDefault(); by = dx * (can(dx) ? .6 : .15); if (!calm.matches) main.style.transform = `translateX(${by}px)`;
  };
  const end = e => {
    all('removeEventListener'); if (!on) return; if (e.cancelable) e.preventDefault(); // le bouton sous le doigt n'est pas touché
    const far = Math.abs(dx), d = C.addDays(fday(), dx > 0 ? -1 : 1); if (e.type !== 'touchend' || !can(dx) || far < 60 && !(far > 25 && far / (e.timeStamp - t0) > .4)) return slide(by, 1);
    if (document.activeElement?.matches(FIELD)) document.activeElement.blur(); const kept = typed('form input'); if ($('days')) { span += dx > 0 ? 1 : -1; picked = null; } else foodDay = d === today() ? null : d; render(true); refill(kept); slide(Math.sign(-dx) * innerWidth * .4, 0);
  };
  all('addEventListener');
}, { passive: true });
addEventListener('hashchange', () => { if (page !== location.hash) turned(); }); addEventListener('resize', draw); addEventListener('online', flush);
document.addEventListener('click', awake); // après l'autre écouteur : la page est déjà la nouvelle
document.addEventListener('visibilitychange', () => { flush(); if (!document.hidden && shown !== today()) soft(); readMail(); }); // écran verrouillé : la saisie part tout de suite ; page rouverte le lendemain : la date suit
addEventListener('pagehide', flush);

/* ---------- Démarrage ---------- */
const keep = () => ({ foodDay, foodMeal, weighDay, span, picked, metric, food, at, fields: typed('input,textarea,select') });
const boot = d => { if (d?.fields) { ({ foodDay = null, foodMeal = null, weighDay = null, span = 0, picked = null, metric, food = null, at = null } = d); if (!UNIT[metric]) metric = 'w'; render(); refill(d.fields); sumFood(); } }; // nouvelle version de la page : remet l'écran et la saisie en cours
loading = !!window.claude?.use && !profile(); if (profile()) resume(); render();
const hot = window.claude?.hot; hot?.snapshot?.(keep); if (hot?.ready) hot.ready(boot); else boot(hot?.data);
const asking = window.claude?.use ? claude.use('sample').then(async s => { sample = s || null; const q = (await s?.limits().catch(() => null))?.images; canImg = q ? C.clamp(q.maxCount || 1, 1, 4) : 0; }).catch(() => { sample = null; }).then(() => soft()) : null;
const ready = () => { if (!(synced || solo) || !autoProfile()) return false; toast('Programme créé avec tes données : Push, Pull, Legs, Haut, en salle. À changer dans « Réglages » si besoin'); return true; };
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
        synced = true; if (ready()) ch = true; if (!dirty.size) showStatus('Synchronisé avec ton compte Claude'); flush(); readMail();
      }
      if (sure || profile()) loading = false; if (ch || was && !loading) soft();
    }, () => alone('Synchronisation indisponible, données gardées sur cet appareil'));
  }).catch(() => alone('Synchronisation indisponible, données gardées sur cet appareil'));
}
}
