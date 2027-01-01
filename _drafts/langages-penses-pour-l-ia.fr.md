# Rattle, Blood et les autres : des langages de programmation pensés pour l'IA

*En décembre, coup sur coup, Anthropic a publié Rattle, un langage qui prouve que le code fait ce qu'il promet jusqu'au code machine, et l'équipe d'OpenCode a publié Blood, un langage livré avec ses instructions pour agents de code. Ce n'est pas un hasard : une nouvelle famille de langages apparaît, pensée pour un monde où l'IA écrit l'essentiel du code.*

Pendant des décennies, on a conçu les langages pour les humains : lisibilité, expressivité, ergonomie. Depuis que les agents de code écrivent une part croissante du code, une autre question se pose : **à quoi ressemblerait un langage conçu pour être écrit par une IA, et relu (ou vérifié) par un humain ?**

Deux annonces de fin décembre 2026 donnent deux réponses très différentes à cette question. Je les présente ici, avec ce qu'elles disent de la tendance, et ce que j'en retiens pour mon propre travail.

## Rattle : prouver ce que l'IA a écrit

Le 17 décembre, Anthropic a publié sur GitHub [Rattle](https://github.com/anthropics/rattle), sans billet de blog ni annonce officielle. Le README le présente comme « un langage de type Rust, à types dépendants », avec trois objectifs :

- **la correction** : permettre la vérification de bout en bout de programmes généralistes, « jusqu'aux octets de l'exécutable qui tourne sur le processeur cible » ;
- **une compilation rapide** : des builds de debug visés 10 fois plus rapides que Rust, et moins de 100 ms entre une modification et un binaire en mode incrémental ;
- **des binaires rapides** : un langage aussi expressif que Rust, adapté à la programmation système, avec un backend optimisé et entièrement vérifié.

Le lien avec l'IA est explicite. Le README l'écrit en toutes lettres : Anthropic considère la vérification formelle comme une technologie essentielle pour développer un logiciel correct et sûr « quand les LLM écrivent l'essentiel du code ». Le langage est conçu pour que des modèles de plus en plus capables aident à écrire les preuves de programmes de plus en plus complexes.

Concrètement, une fonction porte des contrats (`requires`, `ensures`) écrits dans AnTT, le système de preuve livré avec le langage. Voici l'exemple du README : un accesseur sans vérification de bornes, parce que chaque appelant doit prouver que l'index est valide.

```rust
#[total]
pub fn at(&self, index: usize) -> &T
    requires { index < length self.now }
    ensures { specs.IsAt self.now index result.now }
{
    unsafe { &*self.buffer.as_ptr().add(index) }
}
```

Les contrats deviennent des obligations de preuve, puis le compilateur descend jusqu'à un exécutable x86 Linux via des backends vérifiés, chacun devant prouver qu'il préserve la sémantique du programme. Le dépôt contient le compilateur, le système de preuve AnTT, un modèle formel des processeurs x86 et des processus Linux, et des démonstrations ambitieuses. Le README cite par exemple un zlib vérifié, annoncé environ 1,5 fois plus rapide que libdeflate.

Il faut aussi lire les avertissements, qui sont nombreux :

- c'est une **preview de recherche**, « non maintenue et qui n'accepte pas de contributions » ;
- le code n'est pas audité, et Rattle comme AnTT ont « des failles connues » : à ne pas utiliser en production ;
- seule la plateforme x86-64 Linux sans glibc est prise en charge ;
- la chaîne de preuve s'arrête à un modèle du processeur et du noyau qui est testé, pas prouvé, face au vrai matériel.

Rattle n'est donc pas un outil pour demain matin. C'est une prise de position : si l'IA écrit le code, la confiance doit venir de la preuve, pas de la relecture.

## Blood : un langage pour travailler avec ses agents

Cinq jours plus tard, le 22 décembre, Anomaly, l'entreprise derrière l'agent de code OpenCode, a publié [Blood](https://github.com/anomalyco/blood) sous licence MIT. L'ambiance est toute autre : le README le présente comme « un langage stupidement rapide pour construire n'importe quoi », généraliste, compilé en natif et en WebAssembly.

Blood ne se revendique pas, dans son README, comme un langage « pour l'IA ». Mais tout y est pensé pour travailler avec des agents. Plutôt que de l'installer à la main, le README propose même de coller une consigne dans son agent de code pour qu'il installe Blood et lise sa *skill*. Le dépôt contient un dossier d'« instructions pour les agents de code », avec un tableau « écrivez ceci / pas cela » et des règles pour réussir du premier coup.

Côté langage, on retrouve plusieurs choix qui aident autant un agent qu'un humain :

- **un retour ultra-rapide** : `blood check` réutilise les résultats précédents et `blood test` saute les tests dont le résultat ne peut pas avoir changé. Sur les 3,6 millions de lignes de Blood lui-même, vérifier une modification d'une ligne prend environ 0,2 seconde, selon le README ;
- **des dépendances explicites** : les fonctions déclarent les services qu'elles utilisent, comme le système de fichiers ou l'horloge, pour que les tests puissent les remplacer ;
- **la mémoire vérifiée à la compilation**, sans ramasse-miettes ni paramètres de durée de vie ;
- **la concurrence structurée** et des tests déterministes ;
- **un seul outil**, `blood`, qui compile, vérifie, teste, mesure, gère les paquets et fournit un serveur de langage, avec une sortie JSON.

L'exemple du README montre bien l'idée : un test de concurrence rendu déterministe en fournissant une implémentation simulée des tâches.

```text
test "the faster replica responds first" {
    provide { std.tasks.Tasks.Deterministic } {
        let source = race {
            { std.tasks.sleep(std.time.millis(40))?; "primary" },
            { std.tasks.sleep(std.time.millis(10))?; "replica" },
        }
        assert source == "replica"
    }
}
```

Blood est en pré-alpha, sans compatibilité garantie avant la version 1.0, et n'accepte pas de pull requests externes.

## Trois façons de penser un langage « pour l'IA »

Rattle et Blood ne sont pas seuls. En regardant ce qui s'est publié ces dernières années, je distingue trois familles.

**1. Des langages pour programmer les LLM.** L'IA est un composant qu'on appelle, et le langage structure cet appel : requêtes, sorties typées, orchestration. C'est le terrain de projets comme [LMQL](https://lmql.ai), [BAML](https://github.com/BoundaryML/baml) ou, côté recherche, Pel ([arXiv 2505.13453](https://arxiv.org/abs/2505.13453)), un langage pensé pour orchestrer des agents avec une grammaire minimale.

**2. Des langages pensés pour être écrits par des agents.** L'IA est l'auteur, et le langage est optimisé pour qu'elle produise du code correct du premier coup et le vérifie vite. C'est la famille de Blood, et d'une série de projets plus expérimentaux (l'annuaire agentlanguages.dev en recense plusieurs) ou de recherche, comme Quasar ([arXiv 2506.12202](https://arxiv.org/abs/2506.12202)). Leurs idées reviennent souvent : une seule façon canonique d'écrire chaque chose, des diagnostics lisibles par une machine, des effets explicites, des tests rapides et déterministes.

**3. Des langages pour vérifier ce que l'IA écrit.** L'IA produit le code et les preuves, et le compilateur refuse tout ce qui n'est pas prouvé. C'est la voie de Rattle.

Les deux dernières familles partagent un point intéressant : **toutes deux livrent de la documentation écrite pour les agents**. Rattle fournit deux *skills* au format Agent Skills pour travailler avec un modèle d'IA ; Blood fournit la sienne. La documentation d'un langage s'adresse désormais à deux publics.

## Le paradoxe des données d'entraînement

Il y a une objection évidente : les LLM sont bons dans les langages qu'ils ont beaucoup vus (Python, TypeScript, C#, Java), et un langage tout neuf n'a, par définition, aucun historique dans leurs données d'entraînement. Pourquoi un agent serait-il meilleur en Blood qu'en Rust ?

Les réponses de ces projets sont instructives :

- **compenser par le contexte** : une *skill* bien écrite, quelques règles et des idiomes explicites, chargés au moment où l'agent en a besoin ;
- **compenser par le retour** : si le compilateur répond en 0,2 seconde avec un diagnostic précis, l'agent corrige ses erreurs très vite, même sans expérience préalable du langage ;
- **compenser par la vérification** : avec Rattle, peu importe que le modèle connaisse mal le langage, puisque le code qui ne prouve pas ses contrats ne compile pas.

Autrement dit, ces langages parient moins sur ce que le modèle *sait* que sur la qualité de la **boucle de rétroaction** qui l'entoure. C'est exactement ce que j'observe au quotidien avec Claude Code.

## Ce que j'en retiens

Je ne vais pas réécrire Maestro en Blood, ni prouver mes agents MQTT en Rattle : l'un est en pré-alpha, l'autre est une preview de recherche non maintenue. Mais les deux disent quelque chose d'important sur la façon de développer avec des agents, et une bonne partie s'applique déjà en .NET.

- **La vérification devient le centre de gravité.** C'est l'idée de mon [usine logicielle](https://adrientorris.github.io/fr/ai/usine-logicielle-claude.html) : un agent qui construit, un autre qui vérifie, et le droit d'échouer. Rattle pousse cette logique jusqu'au bout en intégrant la preuve au langage. En attendant, des tests solides et des critères d'acceptation vérifiables sont notre version artisanale de `requires` et `ensures`.
- **La vitesse de la boucle compte autant que le modèle.** Un agent qui attend deux minutes chaque build travaille mal. Le serveur MSBuild activé par défaut et la CLI en NativeAOT de .NET 11 vont dans ce sens.
- **Les dépendances explicites rendent le code testable par une machine.** Les « services » de Blood, c'est ce que l'injection de dépendances et `TimeProvider` nous apportent déjà. Un agent écrit de bien meilleurs tests quand l'horloge et le système de fichiers sont injectables.
- **La documentation pour agents est un livrable.** Une *skill* à jour vaut mieux qu'un wiki que personne ne lit, humain ou machine.

Est-ce que ces langages vont percer ? Probablement pas tous, et sans doute pas sous leur forme actuelle. Mais comme Rust a fait entrer la sûreté mémoire dans les attentes de tous les langages, je parie que leurs idées, les contrats vérifiés, les boucles de rétroaction instantanées et la documentation pour agents, finiront dans les langages que nous utilisons déjà.

## Sources

- [anthropics/rattle](https://github.com/anthropics/rattle) : README de Rattle (Anthropic)
- [anomalyco/blood](https://github.com/anomalyco/blood) : README de Blood (Anomaly), et [blood-lang.org](https://blood-lang.org)
- [Pel, A Programming Language for Orchestrating AI Agents](https://arxiv.org/abs/2505.13453), arXiv
- [Quasar: A Programming Language Specialized for LLM Code Actions](https://arxiv.org/abs/2506.12202), arXiv
