// Reçoit les mesures du raccourci iPhone et les range dans ton Gmail.
// N'envoie qu'à toi et ne touche qu'à ses propres e-mails « Coach muscu sante … » : le dernier est lu et archivé, les anciens vont à la corbeille.
const OBJET = 'Coach muscu sante ', A_MOI = /^Coach muscu sante \d{4}-\d\d-\d\d \d\d:\d\d$/;
function doPost(e) {
  const m = JSON.parse(e.postData.contents);
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(m.date) || !/^#poids/.test(m.texte)) return reponse('Mesures illisibles');
  if (!/\d{4}-\d\d-\d\d \d\d:\d\d/.test(m.texte)) return reponse('Aucune mesure reçue'); // Santé vide ou iPhone verrouillé : on garde l'e-mail d'avant
  const neuf = GmailApp.createDraft(Session.getEffectiveUser().getEmail(), OBJET + m.date, m.texte.slice(0, 50000)).send().getThread();
  try { ranger(neuf); } catch (x) { console.error(x); } // les mesures sont parties : un rangement raté se refait au prochain envoi
  return reponse('Mesures envoyées');
}
function ranger(neuf) {
  Utilities.sleep(2000); // le temps que l'e-mail arrive dans la boîte
  neuf.markRead(); neuf.moveToArchive();
  for (const f of GmailApp.search('from:me subject:"Coach muscu sante"', 0, 100)) if (f.getId() !== neuf.getId() && A_MOI.test(f.getFirstMessageSubject())) f.moveToTrash();
}
function doGet() { return reponse('Coach muscu : tout est prêt'); }
function reponse(t) { return ContentService.createTextOutput(t); }
