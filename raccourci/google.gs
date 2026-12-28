// Reçoit les mesures du raccourci iPhone et les pose, déjà lues, dans le dossier « Coach » de ton Gmail : rien n'est envoyé, donc aucune notification.
// Ne touche qu'à ses propres e-mails « Coach muscu sante … » : à la corbeille au bout d'une semaine. Demande le service « Gmail API » (Services, +).
const DOSSIER = 'Coach', JOURS = 7, OBJET = 'Coach muscu sante ', A_MOI = /^Coach muscu sante \d{4}-\d\d-\d\d \d\d:\d\d$/;
function doPost(e) {
  const m = JSON.parse(e.postData.contents);
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(m.date) || !/^#poids/.test(m.texte)) return reponse('Mesures illisibles');
  if (!/\d{4}-\d\d-\d\d \d\d:\d\d/.test(m.texte)) return reponse('Aucune mesure reçue'); // Santé vide ou iPhone verrouillé
  const verrou = LockService.getScriptLock(); verrou.waitLock(20000);
  try {
    const dossier = GmailApp.getUserLabelByName(DOSSIER) || GmailApp.createLabel(DOSSIER), avant = dossier.getThreads(0, 1)[0];
    if (avant && A_MOI.test(avant.getFirstMessageSubject()) && Date.now() - avant.getLastMessageDate().getTime() < 36e5 && pesees(avant.getMessages()[0].getPlainBody()) === pesees(m.texte)) return reponse('Déjà envoyé'); // Zepp Life refermée plusieurs fois de suite
    const moi = Session.getEffectiveUser().getEmail(), corps = Utilities.base64Encode(m.texte.slice(0, 50000), Utilities.Charset.UTF_8).replace(/.{76}/g, '$&\r\n');
    const neuf = Gmail.Users.Messages.insert({ raw: Utilities.base64EncodeWebSafe(['From: ' + moi, 'To: ' + moi, 'Subject: ' + OBJET + m.date, 'Date: ' + new Date().toUTCString(), 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', corps].join('\r\n')) }, 'me');
    try { ranger(neuf.threadId, dossier); } catch (x) { console.error(x); } // les mesures sont là : un ménage raté se refait la fois d'après
    return reponse('Mesures envoyées');
  } finally { verrou.releaseLock(); }
}
function ranger(id, dossier) {
  GmailApp.getThreadById(id).addLabel(dossier);
  const limite = Date.now() - JOURS * 864e5;
  for (const f of GmailApp.search('from:me subject:"Coach muscu sante"', 0, 100)) if (f.getId() !== id && A_MOI.test(f.getFirstMessageSubject()) && f.getLastMessageDate().getTime() < limite) f.moveToTrash();
}
function pesees(t) { return t.split('#pas')[0].replace(/\s/g, ''); } // poids et masse grasse : les pas changent sans arrêt
function doGet() { Gmail.Users.Labels.list('me'); return reponse('Coach muscu : tout est prêt'); } // échoue si le service « Gmail API » manque
function reponse(t) { return ContentService.createTextOutput(t); }
