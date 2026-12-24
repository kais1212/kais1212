# Coach muscu

Application web (iPhone, ordinateur) qui relie Apple Santé, Zepp Life et les repas pour proposer un programme de musculation et un régime.

- **Import** : export Santé (`.zip` ou `.xml`), archive Zepp Life protégée par mot de passe ou son fichier `BODY…csv`, texte d'un Raccourci iOS, saisie manuelle. Tout est lu sur l'appareil, 24 derniers mois. Si le fichier contient les pesées de plusieurs personnes, l'app demande laquelle est la bonne.
- **Programme** : 3, 4 ou 5 séances, volume réglé sur l'ancienneté, cycle de 5 semaines dont une décharge. Il avance avec les séances faites, pas avec le calendrier. Charges proposées par double progression, réserve comprise.
- **Régime** : calories et macros selon la composition corporelle, menus, liste de courses. Après 12 jours de repas notés en entier et deux semaines de pesées, la dépense mesurée corrige l'estimation. Les protéines suivent la masse maigre quand la masse grasse est connue.
- **Garde-fous** : une pesée à plus de 4 % de ses voisines reste affichée mais ne compte pas (autre personne, autre balance), et une hausse lente du pouls au repos est signalée.

## Lancer

Ouvrir `app/index.html`, ou `npx serve app`. Aucune dépendance.

Publiée sur claude.ai, l'app garde les données dans le compte Claude de la personne et les synchronise entre ses appareils. Ouverte seule, elle les garde dans le navigateur et masque les fonctions Claude (estimation d'un repas, bilan).

| Fichier | Rôle |
| --- | --- |
| `app/core.js` | calculs sans interface : tendances, calories, programme, progression, menus |
| `app/import.js` | lecture des exports Santé et Zepp Life, déchiffrement compris |
| `app/foods.js` | base d'aliments, valeurs moyennes pour 100 g |
| `app/app.js` | écrans, stockage, synchronisation |

## Tests

`node --test`. Les tests d'interface demandent Playwright et sont sautés s'il manque. Toutes les données de test sont inventées.

## Limites

- Une page web ne peut pas lire Santé directement : il faut importer un fichier ou coller le texte d'un Raccourci.
- Imports vérifiés avec un vrai export Santé et un vrai export Zepp Life ; les fichiers de test, eux, sont fabriqués. `muscleRate` est lu en kg, ou en % si la valeur ne peut pas être en kg.
- Un `.zip` demande iOS 16.4 ou plus récent.
- Estimations pour adulte en bonne santé, sans valeur médicale.
- Ce dépôt est public : ne jamais y déposer d'export de santé.
