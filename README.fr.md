# Refract

**Vérifier que plusieurs applications respectent les mêmes règles métier tout en gardant leurs interfaces natives.**

[Documentation complète en anglais](README.md) · [Guide des agents](SKILL.md) · [Licence MIT](LICENSE)

Un utilisateur écrit une note hors connexion. Elle doit réapparaître à la
réouverture, que le client utilise SwiftUI ou Jetpack Compose. Chaque application
choisit son stockage et son geste pour fermer le clavier. Refract permet de
décrire cette intention, de documenter les différences acceptées et de relier
les règles à des vérifications reproductibles.

## Essayer les trois exemples

Depuis le dépôt, avec Node.js 22.14 ou plus récent et npm, lancez `npm ci`.
Les commandes suivantes fonctionnent indépendamment.

```sh
npm run parity -- check --root examples/mini-mobile --strict
npm run parity -- context resume_draft --root examples/mini-mobile
npm run parity -- diff-core --root examples/mini-json --matrix lengths.json --cand "node convert.mjs" --tolerance 1e-12
npm run parity -- check --root examples/mini-3os --strict
```

- [Notes sur mobile](examples/mini-mobile) vérifie deux clients indépendants. Le test modifie la clé de lecture Android sur une copie et isole l’écart.
- [Conversions JSON](examples/mini-json) compare des mesures à trois résultats attendus, sans interface ni cœur partagé. Ajoutez `--inject-bug` dans la commande du candidat pour provoquer un écart.
- [Migration desktop](examples/mini-3os) contient trois régressions volontaires. La dernière commande ci-dessus échoue sur une icône et une zone cliquable. Le différentiel reproduit un troisième défaut dans deux scénarios.

## Démarrer un projet

```sh
npm install --save-dev "git+https://github.com/EtienneLescot/refract.git#v0.1.0"
npx parity init
npx parity check --strict
npx parity audit --strict
```

Le premier contrôle porte sur la démo créée par `init`. Remplacez ses chemins
et ses règles dans `parity.config.json` et `parity/` par ceux de votre produit.
Le [guide du manifeste](docs/project.md) explique comment associer un état, un
contrôle et une vérification.

Le code de sortie `0` indique que la commande a abouti, `1` qu’un écart bloque
le contrôle et `2` qu’une erreur d’exécution ou de configuration empêche de conclure.
Avec `--json`, chaque commande produit un objet lisible par un agent.

La galerie accepte des images PNG existantes et des verdicts fournis par la revue.
Les images de démonstration sont fictives. Les vérifications statiques portent
sur le code source. Le comportement réel au toucher, le cycle de vie et
l’accessibilité restent à tester sur les appareils concernés.
