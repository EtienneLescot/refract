# Refract

*One spec, refracted into pure native apps.*

Refract aide à vérifier les fonctionnalités, les interactions et la cohérence visuelle de plusieurs applications, en respectant les conventions de chaque plateforme.

[Documentation complète en anglais](README.md) · [Guide des agents](SKILL.md) · [Licence MIT](LICENSE)

Un utilisateur écrit une note hors connexion. Elle doit réapparaître à la
réouverture, que le client utilise SwiftUI ou Jetpack Compose. Chaque application
choisit son stockage et son geste pour fermer le clavier. Refract permet de
décrire cette intention, de documenter les différences acceptées et de relier
les règles à des vérifications reproductibles.

## Essayer les exemples sans appareil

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
npm install --save-dev "git+https://github.com/EtienneLescot/refract.git#v0.2.0"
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

## Automatiser les captures

Un état décrit le résultat à atteindre. Le pilote de test du projet prépare
l’application et signale qu’elle est prête. Refract capture alors la fenêtre,
la région ou l’appareil choisi. Les clients peuvent avoir des technologies et
des méthodes de navigation entièrement différentes.

Pour examiner deux états sans lancer de programme externe, exécutez cette
commande à la racine du dépôt.

```sh
npm run parity -- capture --root examples/capture-mobile --plan plan.json --platform ios --states oslo,paris --out .parity/demo --dry-run --json
```

Le [guide de capture](docs/capture.md) détaille les pilotes et les commandes
personnalisées. Les exemples [desktop](examples/capture-desktop) et
[mobile](examples/capture-mobile) pilotent de véritables fenêtres et des
appareils virtuels en CI. Les illustrations du cas de migration restent fictives.

![Athènes sur Android et iOS dans la galerie de Refract](docs/mobile-review.png)

Pour ouvrir les deux galeries sans compiler les applications, téléchargez
`offline-galleries` dans les artefacts d’une [exécution réussie](https://github.com/EtienneLescot/refract/actions/workflows/capture.yml).
Décompressez l’archive, puis ouvrez `desktop/index.html` ou `mobile/index.html`.

`parity gallery --after after --out review` permet de consulter une première
série. Ajoutez `--before before` pour comparer deux versions. Une capture
manquante est signalée séparément. La réussite de la capture laisse à la
revue et aux tests produit le soin de juger l’écran.
