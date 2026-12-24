# Coach muscu

Application web (iPhone, ordinateur) qui relie Apple Santé, Zepp Life et les repas pour proposer un programme de musculation et un régime.

- **Import** : export Santé (`.zip`/`.xml`), CSV « BODY » de Zepp Life, texte d'un Raccourci iOS, saisie manuelle. Lecture locale, 24 derniers mois.
- **Programme** : 3, 4 ou 5 séances en rotation, cycle de 5 semaines dont une décharge, double progression des charges.
- **Régime** : calories et macros selon la composition corporelle, menus calculés. Après 12 jours de repas notés et 2 semaines de pesées, la dépense réelle corrige l'estimation.

## Lancer

Ouvrir `app/index.html`, ou `npx serve app`. Aucune dépendance. Tests : `node --test test/core.test.js`.

Hors de claude.ai, les données restent dans le navigateur et les fonctions Claude (estimation d'un repas, bilan) sont masquées.

## Limites

- Une page web ne peut pas lire Santé en continu : cela demande une app iOS native (HealthKit, Mac, Xcode). `app/core.js` contient toute la logique, sans interface, pour faciliter ce portage.
- Les noms de colonnes du CSV Zepp Life (`fatRate`, `muscleRate`…) n'ont pas été vérifiés sur un export réel ; `muscleRate` est lu en kg.
- Estimations pour adulte en bonne santé, sans valeur médicale. Ce dépôt est public : ne jamais y déposer d'export de santé.
