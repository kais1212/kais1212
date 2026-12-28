// Reçoit les mesures du raccourci iPhone et les range dans ton Gmail. N'envoie qu'à toi, ne lit aucun e-mail.
function doPost(e) {
  const m = JSON.parse(e.postData.contents);
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(m.date) || !/^#poids/.test(m.texte)) return reponse('Mesures illisibles');
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Coach muscu sante ' + m.date, m.texte.slice(0, 50000));
  return reponse('Mesures envoyées');
}
function doGet() { return reponse('Coach muscu : tout est prêt'); }
function reponse(t) { return ContentService.createTextOutput(t); }
