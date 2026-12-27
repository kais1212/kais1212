# Coach muscu

Application web (iPhone, ordinateur) qui relie Apple Santé, Zepp Life et les repas pour proposer un programme de musculation et un régime. Faite pour une seule personne : pas de questionnaire, le programme se crée avec les données importées et se règle ensuite dans « Réglages ».

## Écrans

Une seule chose par écran, le détail à un toucher de là. Quatre onglets, et leurs pages :

| Onglet | Ce qu'il montre | À un toucher |
| --- | --- | --- |
| Jour | le poids et le chemin jusqu'au poids visé, ce qu'il reste à manger, la photo du repas, la séance à faire | pesée, objectifs du mois, conseils et bilan, réglages (en haut à droite) |
| Séance | la liste des exercices, puis un exercice et une série à la fois | programme, séances passées |
| Repas | calories et macros du jour, les quatre repas avec une idée pour chacun, ou ce qui a été mangé à la place | dire ou chercher ce qu'on a mangé, menu de demain et courses, cible |
| Corps | un chiffre et sa courbe : poids, gras, muscle, ou une autre mesure | ajouter une pesée, objectifs du mois et poids visé, force |

Chaque page a son adresse (`#repas/menu`) : le retour du téléphone marche, et ramène au même endroit.

## Ce que fait l'app

- **Import** : export Santé (`.zip` ou `.xml`), archive Zepp Life protégée par mot de passe ou son fichier `BODY…csv`, texte d'un Raccourci iOS, saisie manuelle. Tout est lu sur l'appareil, 24 derniers mois. Si le fichier contient les pesées de plusieurs personnes, l'app demande laquelle est la bonne.
- **Repas en une image** : photo de l'assiette, ou capture d'une commande, d'un ticket, d'une étiquette. Plusieurs images choisies d'un coup (un sachet et sa boîte) forment un seul repas, sauf si leurs dates en désignent plusieurs. Une commande et la photo du bol se complètent : l'une dit ce qu'il y a dedans, sauce comprise, l'autre combien. Quand la commande détaille ses ingrédients, aucun autre n'est compté dans le plat, même si la photo fait croire le contraire. Envoyées ensemble ou l'une après l'autre, elles ne comptent que pour un repas, même si 11 h 30 tombe entre les deux. « Ajouter une image », sur un repas déjà photographié, refait tout le calcul avec les deux ; le repas reste affiché trois heures dans « Repas », le temps de retrouver la commande. Un produit emballé compte pour le sachet vu à part, ou une portion, jamais pour toute la boîte ; si l'étiquette est trop petite pour être lue, l'app la montre à Claude en grand, à partir de la photo d'origine. Claude reconnaît les aliments et estime les quantités, l'app note tout de suite au bon repas (heure de la photo, la journée finissant à 4 h du matin), et on corrige avec des mots ou en grammes. Après un ajout, le repas s'ouvre sur ce qui vient d'être noté. Un café ou de la créatine ne comptent pas pour un repas (50 kcal au plus), l'alcool non plus : ses calories s'ajoutent, et l'idée du dîner reste. Il a sa propre ligne sous le dîner : un toucher par verre (bière 24 ou 33 cl, vin, pastis), un autre pour en enlever un. Juste dessous, les lignes « Café » et « Shaker » marchent pareil : un toucher par capsule ou par cuillère de sucre, un par dose de protéine (30 g) ou de créatine (5 g) ; ce qui y est noté compte dans la journée, sans entrer dans un repas. Les œufs se comptent aussi un par un, entiers ou blanc seul, en tête du petit-déjeuner, du déjeuner et du dîner, et ils font partie de ce repas. Au dîner, le pop-corn du soir se compte par bol (80 g) : ses calories s'ajoutent sans prendre la place du dîner, dont l'idée reste, plus légère. Un aliment connu prend les valeurs de la table, Claude n'en estime que le poids. Un repas déjà noté est mis à jour, pas compté deux fois.
- **Repas à la voix** : « Parler » ouvre un champ, et le micro du clavier de l'iPhone écrit ce qu'on dit. Un seul message suffit pour toute la journée : Claude range chaque chose dans le repas dit, au jour dit (« hier soir », « vendredi midi »), sinon au jour ouvert, boissons comprises. Le café et son sucre vont sur « Café », la protéine et la créatine sur « Shaker », l'alcool sur « Alcool », un jus ou un soda dans son repas. Si aucun moment n'est dit, c'est le repas ouvert dans la liste, sinon celui de l'heure. Claude voit ce qui est déjà noté : un oubli dit plus tard s'ajoute sans recompter le reste, une correction (« c'était deux verres », « en fait pas de dessert ») change la ligne concernée. L'app montre où tout est rangé, et « Annuler » remet exactement ce qu'il y avait avant. Un message commencé attend trois heures si la page se ferme.
- **Pesée en une image** : capture de Zepp Life (une pesée ou la liste), ou photo de la balance, depuis « Ta pesée » ou avec le bouton « Album » des repas. Claude relève ce qui est écrit : poids, masse grasse, muscle, graisse viscérale. L'app le note au jour écrit à l'écran, sinon à la date de l'image. Elle écarte les valeurs impossibles, prévient si le poids est trop loin des autres, et « Retirer » remet ce qu'il y avait avant. Le poids affiché partout est celui de la dernière pesée ; les calories, elles, partent de la moyenne sur 7 jours, qu'un repas salé ne fait pas bouger.
- **Programme** : Push, Pull, Legs, puis Haut le quatrième jour de la semaine, et Bas s'il y en a un cinquième. Une semaine finie, on repart à Push ; une semaine coupée, on reprend où elle s'est arrêtée ; et on peut toujours changer de séance. Les exercices sont rangés muscle par muscle : une séance ne revient jamais à un muscle déjà fini. Quand l'app commence en cours de semaine, par Legs par exemple, les séances d'avant comptent comme faites. Volume réglé sur l'ancienneté, cycle de 5 semaines dont une décharge. Il avance avec les séances faites, pas avec le calendrier. Charges proposées par double progression, réserve comprise. Si le poids suivant est trop loin (de 10 à 12 kg avec des haltères, 20 % d'un coup), l'app demande d'abord quelques répétitions de plus. Seules les séries validées comptent. « Remplacer » change un exercice à tout moment : les séries déjà notées passent sur le nouveau, et pour les jambes on peut aussi choisir un autre muscle (un hip thrust au lieu du leg extension), avec ses répétitions et son repos. Notées sous le mauvais exercice de la séance, elles passent sur le bon. Chaque séance finit par le tapis, que « Terminer la séance » ouvre depuis le dernier exercice, même s'il reste des séries : seulement les minutes, dix proposées, zéro s'il n'y en a pas eu, et elles se corrigent ensuite dans « Séances passées ». Pendant les exercices, l'écran du téléphone reste allumé ; il s'éteint comme d'habitude en quittant la page, ou après dix minutes sans rien toucher.
- **Dessin et réglage de chaque exercice** : le mouvement en deux positions, en petit dans la liste, en grand sur l'écran de l'exercice. Dessous, avant la première série, une ligne dit comment régler le banc, la prise ou les pieds. Le dessin donne le mouvement, la ligne donne l'angle. Sans réseau, ou pour les douze exercices qui n'ont pas de dessin juste (neuf à la maison, trois en salle : développé incliné machine, pull-over machine, mollets à la presse), l'icône du matériel prend sa place.
- **Poids visé** : proposé d'après la masse grasse du jour de départ (20 %, ou 15 % si elle en est déjà proche, en gardant tout le muscle), et modifiable. Avant d'enregistrer, l'app montre la date d'arrivée, le rythme, la masse grasse à l'arrivée et les calories. La date suit le rythme prévu par les calories pendant quatre semaines, puis le rythme réel, sans compter sur les premiers kilos d'eau. Une fois arrivé, l'app fait garder ce poids, avec 1,5 kg de marge. La montagne de « Jour » est dessinée avec les vraies pesées : l'ascension passée, le point du jour, le drapeau au poids visé.
- **Régime** : calories et macros selon la composition corporelle, menus (un aliment retiré n'y revient plus), liste de courses. Après environ trois semaines de repas notés en entier, avec au moins deux pesées par semaine, la dépense mesurée corrige l'estimation, puis se recalcule chaque lundi. Pesées et repas portent sur les mêmes jours, sans la première semaine du régime, où le poids bouge surtout avec l'eau. Sans nouvel import, les pas et le cardio gardent leur dernière valeur connue. Les protéines suivent la masse maigre quand la masse grasse est connue.
- **Objectifs du mois** : tant qu'il y a du poids à perdre, un chiffre rond pour la fin de chaque mois, environ 2 kg plus bas que le précédent (0,5 % du poids par semaine, un peu moins que le rythme prévu par les calories). Il est calculé sur les pesées d'avant et ne bouge plus de tout son mois. Une seule pesée à ce poids suffit ; le mois fini, un demi-kilo près compte aussi. Manqué, le suivant repart du vrai poids : rien à rattraper. L'étape est plantée sur la montagne de « Jour », en vert une fois atteinte, et tracée sur la courbe de « Corps ». Pas d'objectif par semaine : l'eau fait bouger la balance d'un jour à l'autre autant que ce qu'on perd en une semaine, il serait manqué environ une fois sur deux en faisant tout bien.
- **Garde-fous** : déficit de 20 % au plus et de 0,75 % du poids par semaine, jamais sous la dépense au repos ni sous 1 600 kcal (1 300 pour une femme), pas de poids visé sous un IMC de 20, pas de déficit avant 18 ans. Une perte trop rapide, un poids qui stagne ou trop peu de protéines sont signalés. Une pesée à plus de 4 % de ses voisines reste dans la liste mais ne compte pas (autre personne, autre balance), et une hausse lente du pouls au repos est signalée.

## Lancer

Ouvrir `app/index.html`, ou `npx serve app`. Aucune dépendance.

Publiée sur claude.ai, l'app garde les données dans le compte Claude de la personne et les synchronise entre ses appareils. Ouverte seule, elle les garde dans le navigateur et masque les fonctions Claude (photo ou récit d'un repas, capture d'une pesée, bilan).

Les images sont réduites dans le navigateur, sans date ni position, puis envoyées à Claude avec le compte de la personne. Elles ne vont pas dans la base : l'app les garde sur l'appareil, une demi-heure après avoir noté le repas ou la pesée, un jour au plus sinon, et efface les anciennes à l'ouverture.

| Fichier | Rôle |
| --- | --- |
| `app/core.js` | calculs sans interface : tendances, calories, programme, progression, menus |
| `app/import.js` | lecture des exports Santé et Zepp Life, déchiffrement compris |
| `app/foods.js` | base d'aliments, valeurs moyennes pour 100 g, et les autres mots que la recherche reconnaît |
| `app/app.js` | écrans, stockage, synchronisation |
| `app/img/` | dessins des exercices, chargés un par un quand ils s'affichent |
| `app/logo.svg`, `app/logo.png` | logo : la barre posée au sommet, devant le soleil. Pas chargé par l'app |

## Dessins

Exercise data by [RepDB (repdb.co)](https://repdb.co). Dessins recadrés, réduits et recolorés, comme leur licence le permet ; le détail est dans [`app/img/LISEZMOI.md`](img/LISEZMOI.md). Ne pas les reprendre comme jeu de données.

## Tests

`node --test`. Les tests d'interface demandent Playwright et sont sautés s'il manque. Toutes les données de test sont inventées.

## Limites

- Une page web ne peut pas lire Santé directement : il faut importer un fichier ou coller le texte d'un Raccourci.
- Imports vérifiés avec un vrai export Santé et un vrai export Zepp Life ; les fichiers de test, eux, sont fabriqués. `muscleRate` est lu en kg, ou en % si la valeur ne peut pas être en kg.
- Zepp Life n'envoie rien tout seul à une page web : entre deux imports, une capture de son écran suffit. La lecture a été essayée avec de vraies réponses de Claude, sur des écrans dessinés pour l'essai.
- La voix passe par la dictée du clavier : une page ouverte dans claude.ai n'a pas accès au micro de l'iPhone. Le rangement a été essayé avec de vraies réponses de Claude, sur 52 messages inventés (journées entières, oublis, corrections, boissons, jours passés).
- L'écran allumé demande iOS 16.4 ou plus récent. Sur claude.ai, Chrome sur ordinateur le refuse : l'app marche alors sans.
- Un `.zip` demande iOS 16.4 ou plus récent.
- L'icône posée sur l'écran d'accueil depuis Safari est choisie par claude.ai, dans sa propre liste de dessins. Pour y mettre `app/logo.png`, il faut un raccourci iOS (« Ouvrir les URL », puis « Ajouter à l'écran d'accueil » avec cette image) : l'app s'ouvre alors dans Safari, sans le plein écran.
- Les quantités lues sur une image sont des estimations : une photo cache l'huile et les épaisseurs, une commande donne rarement les poids. Les repères de portions donnés à Claude (grammes par cm²) viennent d'assiettes pesées de la base publique [Nutrition5k](https://github.com/google-research-datasets/Nutrition5k), puis ont été réglés sur de vraies réponses. Mesuré ensuite avec de vraies réponses sur 21 autres plats de cette base. Photo de dessus : 20 % d'écart moyen sur le poids, 32 % sur les calories. Photo de biais : 26 % et 42 %. Quelques fiches de la base ont des calories douteuses, le poids est la mesure la plus sûre. Les tests automatiques, eux, utilisent des réponses fabriquées.
- Estimations pour adulte en bonne santé, sans valeur médicale.
- Ce dépôt est public : ne jamais y déposer d'export de santé.
