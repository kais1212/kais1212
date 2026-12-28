// Aliments, valeurs moyennes pour 100 g : nom | kcal | protéines | glucides | lipides | rôle | étiquettes | unité | autres mots
// Rôle dans les menus : P protéine, C féculent, F matière grasse, V légume, R fruit, X jamais proposé (mais disponible dans la recherche)
// Étiquettes des menus : d matin et collation, r déjeuner et dîner, l laitage (portion plus petite)
// Unité : grammes : singulier : pluriel ; « ! » arrondit les menus à l'unité entière
// À la fin, d'autres mots que la recherche reconnaît. Pour une boisson, 1 cl compte 10 g
const Foods = `
Blanc de poulet cuit|160|31|0|3.6|P|r
Cuisse de poulet sans peau cuite|190|27|0|8.5|X|
Poulet rôti avec peau|225|26|0|13.5|X|
Dinde cuite|150|30|0|3|P|r
Steak haché 5 % cuit|155|26|0|5.5|P|r
Steak haché 15 % cuit|235|25|0|15|X|
Bœuf maigre cuit|180|29|0|7|P|r
Veau cuit|170|29|0|6|X|
Filet de porc cuit|150|28|0|4|X|
Agneau cuit|230|26|0|14|X|
Merguez cuite|300|17|2|25|X||50:merguez:merguez
Jambon blanc|115|20|1|3.5|X||45:tranche:tranches
Jambon de dinde|105|20|1.5|2|X||40:tranche:tranches
Thon au naturel|112|26|0|1|P|r
Thon à l’huile égoutté|190|27|0|9|X|
Saumon cuit|206|22|0|13|P|r
Saumon fumé|180|23|0.5|9.5|X|
Cabillaud cuit|95|22|0|0.8|P|r
Sardines en boîte|200|24|0|11|X|
Maquereau cuit|240|24|0|16|X|
Crevettes cuites|99|23|0.3|0.6|P|r
Surimi|100|8|13|2|X||16:bâtonnet:bâtonnets
Œufs|143|12.6|0.7|9.9|P|d|50:œuf:œufs:!
Blanc d’œuf|48|10.5|0.8|0.2|X||33:blanc:blancs|sans jaune
Omelette|155|10.8|0.8|12|X|
Tofu ferme|140|15|2|8|X|
Tempeh|190|19|9|11|X|
Seitan|140|25|6|2|X|
Skyr nature|60|10.5|4|0.2|P|ld|150:pot:pots
Fromage blanc 0 %|48|8|4|0.1|P|ld
Yaourt nature|60|4|5|3|X||125:pot:pots
Yaourt à la grecque|118|4.5|4|9.5|X||150:pot:pots
Cottage cheese|98|12|3|4.2|X|
Whey, protéine en poudre|390|78|7|6|P|ld|30:dose:doses|shaker isolate
Protéine de soja en poudre|380|82|4|3|X||30:dose:doses
Créatine|0|0|0|0|X||5:dose:doses|shaker
Lait demi-écrémé|46|3.3|4.8|1.5|X|
Lait entier|64|3.2|4.7|3.6|X|
Lait fermenté, lben|42|3.3|4.2|1.3|X|
Boisson au soja nature|40|3.6|2|2|X|
Fromage type emmental|380|28|1|29|X|
Comté|415|27|0.5|34|X|
Parmesan|395|33|1|29|X|
Mozzarella|250|18|2|19|X|
Feta|268|14|1.5|23|X|
Camembert|285|20|0.5|22.5|X|
Fromage de chèvre frais|200|12|2|16|X|
Riz cuit|130|2.7|28|0.3|C|r
Pâtes cuites|157|5.8|31|0.9|C|r
Pommes de terre cuites|80|2|17|0.1|C|r
Patate douce cuite|86|1.6|20|0.1|C|r
Semoule de couscous cuite|112|3.8|23|0.2|C|r
Boulgour cuit|95|3.3|18.5|0.4|C|r
Quinoa cuit|120|4.4|21|1.9|C|r
Lentilles cuites|116|9|18|0.4|X|
Pois chiches cuits|164|8.9|25|2.6|X|
Haricots rouges cuits|115|8|17|0.5|X|
Petits pois cuits|78|5.4|10.5|0.4|X|
Maïs en boîte|95|3|17|1.5|X|
Flocons d’avoine|370|13|59|7|C|d
Muesli|385|9.5|63|9|X|
Céréales type corn flakes|378|7|84|0.9|X|
Pain complet|247|9|43|3.5|C|d|35:tranche:tranches:!
Baguette|270|9|55|1.5|X|
Pain de mie|275|8|49|4.5|X||28:tranche:tranches
Pain khobz ou pita|265|9|54|1.2|X|
Tortilla de blé|310|8|50|8|X||62:tortilla:tortillas
Galettes de riz|385|8|81|3|C|d|9:galette:galettes:!
Frites|312|3.4|41|15|X|
Purée de pommes de terre|95|2|14|3.3|X|
Croissant|412|7.5|45|22|X||55:croissant:croissants
Pain au chocolat|420|7|46|23|X||70:pain:pains
Haricots verts|31|1.8|5|0.2|V|
Brocoli|34|2.8|4|0.4|V|
Courgettes|17|1.2|2.5|0.3|V|
Tomates et concombre|17|0.8|3|0.2|V|
Épinards|23|2.9|1.5|0.4|V|
Carottes|41|0.9|8|0.2|V|
Chou-fleur|25|2|3|0.3|V|
Poivrons|27|1|4.6|0.3|V|
Champignons|25|2.8|2|0.4|V|
Salade verte|15|1.3|1.5|0.2|X|
Aubergine cuite|33|0.8|5.5|0.2|X|
Ratatouille|60|1.2|4.5|3.8|X|
Soupe de légumes|35|0.9|5|1.1|X|
Banane|89|1.1|21|0.3|R||120:banane:bananes
Pomme|52|0.3|12|0.2|R||150:pomme:pommes
Poire|55|0.4|12|0.2|R||150:poire:poires
Orange|47|0.9|10|0.1|R||150:orange:oranges
Clémentine|48|0.8|10|0.2|R||70:clémentine:clémentines
Kiwi|58|1|11|0.6|R||80:kiwi:kiwis
Fruits rouges|45|1|8|0.4|R|
Fraises|33|0.7|6|0.3|X|
Raisin|69|0.7|16|0.2|X|
Mangue|62|0.7|13.5|0.3|X|
Pastèque|32|0.6|7|0.1|X|
Melon|34|0.8|7|0.2|X|
Compote sans sucre ajouté|52|0.3|12|0.2|X||100:gourde:gourdes
Dattes|282|2.5|68|0.4|X||8:datte:dattes
Raisins secs|300|3|70|0.5|X|
Huile d’olive|884|0|0|100|F|r|13:cuillère à soupe:cuillères à soupe
Avocat|160|2|3|15|F|r|140:avocat:avocats
Amandes|600|21|9|51|F|d
Noix|670|15|7|65|F|d
Noix de cajou|590|18|27|45|F|d
Pistaches|580|21|17|46|X|
Beurre de cacahuète|600|25|14|50|F|d|15:cuillère à soupe:cuillères à soupe
Beurre|745|0.7|0.6|82|X||10:noisette:noisettes
Crème fraîche 30 %|290|2.4|2.8|30|X|
Crème légère 15 %|165|2.9|4|15|X|
Mayonnaise|715|1.2|1.5|78|X||15:cuillère à soupe:cuillères à soupe
Houmous|280|7|12|22|X|
Vinaigrette|450|0.5|3|48|X||15:cuillère à soupe:cuillères à soupe
Falafels|330|13|32|18|X|
Nuggets de poulet|265|15|16|15.5|X|
Poisson pané|215|13|18|10|X|
Couscous au poulet|130|8.5|15|3.6|X|
Tajine de poulet|110|9|6|5.5|X|
Chakchouka|75|4|4|4.6|X|
Pâtes bolognaise|130|7|16|4|X|
Lasagnes bolognaise|140|7.5|13|6.5|X|
Hachis parmentier|125|7|10|6|X|
Pizza margherita|250|11|31|9|X|
Quiche lorraine|270|9|18|18|X|
Burger|255|13|25|11.5|X|
Kebab, sandwich|215|11|20|10|X|
Tacos français|220|10|20|11|X|
Sushis et makis|145|6|25|2.5|X|
Riz cantonais|165|5.5|24|5|X|
Salade César|150|9|5|10.5|X|
Chocolat noir 70 %|580|8|36|42|X||10:carré:carrés
Chocolat au lait|540|7.5|57|31|X||10:carré:carrés
Pâte à tartiner|540|6|57|31|X||15:cuillère à soupe:cuillères à soupe
Barre protéinée|360|33|35|11|X||50:barre:barres
Biscuits secs|440|7|72|13|X|
Gâteau au chocolat|400|6|45|22|X|
Glace|200|3.5|23|10.5|X|
Chips|540|6|50|34|X|
Pop-corn|500|9|50|28|X||80:bol:bols|bol popcorn maïs soufflé
Miel|320|0.3|80|0|X|
Confiture|245|0.4|60|0.1|X|
Sucre|400|0|100|0|X||5:cuillère à café:cuillères à café|brun roux blanc cassonade canne cuillère morceau
Ketchup|105|1.2|24|0.1|X|
Sauce tomate|45|1.4|6|1.4|X|
Soda|42|0|10.6|0|X||330:canette:canettes
Jus d’orange|43|0.7|9.5|0.1|X||200:verre:verres
Café ou thé sans sucre|2|0.1|0.3|0|X||150:tasse:tasses|capsule dosette expresso espresso allongé noir tisane infusion
Thé à la menthe sucré|30|0|7.5|0|X||120:verre:verres
Bière 24 cl|42|0.4|3|0|X||240:bière:bières|24cl 25cl demi canette bouteille blonde brune pression alcool
Bière 33 cl|42|0.4|3|0|X||330:bière:bières|33cl canette bouteille blonde brune pression alcool
Vin|84|0.1|2.5|0|X||125:verre:verres|verre rouge blanc rosé champagne alcool
Pastis|270|0|2|0|X||20:dose de 2 cl:doses de 2 cl|verre ricard anisette alcool
Gin tonic|74|0|6.8|0|X||190:verre:verres|verre gintonic tonique schweppes cocktail alcool
Whisky, rhum, vodka ou gin|222|0|0|0|X||40:verre:verres|alcool fort
`.trim().split('\n').map(l => {
  const [n, kcal, p, c, f, role, tag, unit, alt] = l.split('|'), [g, one, many, strict] = (unit || '').split(':');
  return { n, kcal: +kcal, p: +p, c: +c, f: +f, role, tag, ...(unit ? { u: { g: +g, one, many, strict: !!strict } } : {}), ...(alt && { alt }) };
});
if (typeof module !== 'undefined') module.exports = Foods;
