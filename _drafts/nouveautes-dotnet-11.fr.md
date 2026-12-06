# Les nouveautés de .NET 11 : ce que je retiens

*Async géré par le runtime, une CLI qui démarre en natif, des unions dans System.Text.Json, Zstandard un peu partout et EF Core qui fait de la recherche vectorielle : mon tour d'horizon de .NET 11, trié par ce qui va vraiment changer le quotidien d'un développeur .NET.*

.NET 11 est disponible. C'est une version STS : si vous êtes en production sur .NET 10 (LTS), rien ne presse. Mais cette version contient beaucoup de choses qui valent le détour, et quelques changements de comportement à connaître avant de migrer.

Les notes de version de Microsoft sont très complètes (et très longues). J'ai fait le tri : voici ce qui me paraît important, par couche, avec à la fin la liste des points à vérifier avant une migration. Les nouveautés du langage C# 15 (unions, hiérarchies fermées, `break` étiquetés…) ont droit à [leur propre article](https://adrientorris.github.io/fr/csharp/nouveautes-csharp-15.html).

## Le runtime : l'async passe du compilateur au runtime

C'est le changement de fond de cette version. Jusqu'ici, chaque méthode `async` était transformée par le compilateur C# en machine à états. Avec **Runtime Async**, c'est le runtime qui gère la suspension et la reprise des méthodes asynchrones.

Deux choses ont changé dans .NET 11 :

- les bibliothèques du runtime sont elles-mêmes compilées en runtime async : elles ne contiennent plus de machines à états générées par le compilateur. Les bibliothèques du framework partagé d'ASP.NET Core aussi. Une application qui cible `net11.0` en profite donc sans rien changer, dès qu'elle appelle ces bibliothèques ;
- pour votre propre code, il n'est plus nécessaire d'activer les fonctionnalités en préversion (`EnablePreviewFeatures`). L'activation se fait par projet :

```xml
<PropertyGroup>
  <Features>runtime-async=on</Features>
</PropertyGroup>
```

Pour désactiver la fonctionnalité sur un projet, la propriété est `<UseRuntimeAsync>false</UseRuntimeAsync>`. Les anciennes variables d'environnement `DOTNET_RuntimeAsync` ont été supprimées.

### Des piles d'appels enfin lisibles

L'effet le plus visible concerne les piles d'appels observées en cours d'exécution : celles que voient le débogueur, les profileurs ou un `new StackTrace()`. Microsoft prend l'exemple de trois méthodes asynchrones imbriquées, `OuterAsync` → `MiddleAsync` → `InnerAsync`. Sans runtime async, la pile affichée depuis `InnerAsync` fait 13 lignes, dont la moitié pour l'infrastructure de la machine à états (`AsyncMethodBuilderCore.Start`…). Avec runtime async, elle n'en fait plus que 5 :

```text
   at Program.<<Main>$>g__InnerAsync|0_2() in Program.cs:line 24
   at Program.<<Main>$>g__MiddleAsync|0_1() in Program.cs:line 14
   at Program.<<Main>$>g__OuterAsync|0_0() in Program.cs:line 8
   at Program.<Main>$(String[] args) in Program.cs:line 3
   at Program.<Main>(String[] args)
```

Les piles des exceptions attrapées dans un `catch` étaient déjà nettoyées ; le gain concerne tout ce qui inspecte la pile en direct. Les points d'arrêt se posent aussi correctement dans les méthodes async, et le pas à pas traverse les `await` sans passer par le code généré.

### Et des gains de performance

Runtime Async fonctionne avec NativeAOT et ReadyToRun, et vient avec une série d'optimisations :

- les continuations ne capturent plus l'`ExecutionContext` quand il n'y a rien à restaurer (pas d'`AsyncLocal<T>` en jeu). Cela profite à `Task`, `Task<T>`, `ValueTask` et `ValueTask<T>` ;
- les méthodes async passent par la compilation hiérarchisée (tiering) et sont optimisées une fois « chaudes » ;
- le JIT reconnaît `Task.FromResult`, `Task.CompletedTask` ou `ValueTask.FromResult` et les intègre dans des chemins plus rapides ;
- les objets de continuation sont davantage réutilisés, ce qui réduit les allocations dans le code très asynchrone.

Je passe mes journées dans du code asynchrone : des agents qui reçoivent des messages MQTT, attendent des E/S et en publient d'autres. C'est exactement le genre de changement que j'ai envie de mesurer sur un vrai service, plutôt que de le croire sur parole.

## Configuration matérielle minimale relevée

À lire avant de migrer une machine un peu ancienne : .NET 11 exige des jeux d'instructions plus récents.

- **x86/x64** : la base passe de x86-64-v1 à **x86-64-v2** sur les trois OS (POPCNT, SSE4.1, SSE4.2…). C'est ce qu'exige déjà Windows 11 ; les dernières puces concernées ont quitté le support d'Intel et d'AMD vers 2013. Les images ReadyToRun ciblent désormais x86-64-v3 (AVX2, BMI, FMA…) sur Windows et Linux.
- **Arm64** : rien ne change pour Apple ni pour le minimum Linux. Un **Raspberry Pi** qui ne fournit qu'AdvSimd reste supporté (et ça, ça me rassure). Sur Windows Arm64, le jeu d'instructions LSE devient obligatoire.

Sur un processeur trop ancien, l'application ne démarre plus et affiche un message indiquant qu'il manque des jeux d'instructions de base.

## JIT et performances

Comme à chaque version, une longue liste d'optimisations du JIT, que vous récupérez sans toucher à votre code. Parmi celles que je retiens :

- plus d'éliminations de vérifications de bornes, par exemple après un test `!span.IsEmpty` ou sur `values[^1]` ;
- la dévirtualisation des méthodes virtuelles génériques et des méthodes d'interface par défaut des interfaces génériques ;
- l'évaluation à la compilation de `string.Equals` et `SequenceEqual` quand les deux opérandes sont des constantes connues après inlining ;
- `Math.BigMul` génère une seule instruction `MUL` sur x64 ;
- `Comparer<T>.Default` et `EqualityComparer<T>.Default` sont spécialisés dans les images ReadyToRun, avec jusqu'à 20× d'amélioration sur les opérations de collections qui s'appuient dessus ;
- NativeAOT route les appels d'interface via un assistant de répartition partagé : binaires plus petits et meilleur débit ;
- sur Linux, `Guid.NewGuid()` utilise l'appel système `getrandom()`, pour environ 12 % de débit en plus.

## Un rapport de plantage écrit par le processus lui-même

Une nouveauté discrète mais précieuse pour qui exploite des applications sur des machines lointaines : un mécanisme de **rapport de plantage interne au processus**. Avant de s'arrêter, le processus écrit lui-même la pile managée, la liste des modules et l'état du runtime à un emplacement prédéfini. Jusqu'ici, ces informations étaient collectées par un moniteur externe, qui ne voit pas tout.

Venue des plateformes mobiles, la fonctionnalité est maintenant disponible sur Linux et macOS : `DOTNET_EnableCrashReport=1` (ou `DOTNET_EnableCrashReportOnly=1`) quand les minidumps ne sont pas activés.

## Les bibliothèques

### `Process` devient enfin agréable à utiliser

Qui n'a jamais câblé `OutputDataReceived` et `ErrorDataReceived` à la main pour récupérer la sortie d'un `git` ou d'un script ? .NET 11 ajoute des méthodes « tout-en-un » :

```csharp
// One-shot capture: stdout and stderr together, plus exit code.
ProcessTextOutput result = await Process.RunAndCaptureTextAsync(
    "git", ["status", "--porcelain"]);

Console.WriteLine(result.StandardOutput);
Console.WriteLine($"Exit code: {result.ExitStatus.ExitCode}");
```

L'API s'étoffe aussi pour les cas avancés : `Process.StartAndForget` pour lancer sans attendre, `ProcessStartInfo.StartSuspended` pour démarrer un processus suspendu (Windows et macOS), `Process.TryGetProcessById` qui ne lève plus d'exception, et l'envoi de signaux POSIX avec un statut de sortie qui distingue une fin normale d'un arrêt par signal :

```csharp
if (OperatingSystem.IsLinux() || OperatingSystem.IsMacOS())
{
    using Process process = Process.Start("sleep", "30")!;
    process.Signal(PosixSignal.SIGTERM);
    ProcessExitStatus status = await process.WaitForExitStatusAsync();
    Console.WriteLine(status);
}
```

### System.Text.Json : unions, JSON Lines et polymorphisme déduit

System.Text.Json suit les nouveautés de C# 15. Les **types union** se sérialisent directement, sans enveloppe ni discriminateur `$type` : c'est la valeur du cas actif qui est écrite.

```csharp
public union Reading(int, string);

Reading reading = new("hello");
string json = JsonSerializer.Serialize(reading);
Reading copy = JsonSerializer.Deserialize<Reading>(json);
Console.WriteLine(json); // "hello"
Console.WriteLine(copy.Value); // hello
```

À la désérialisation, le cas est choisi d'après le type du jeton JSON (nombre, chaîne, objet…). Quand deux cas sont des objets, `[JsonUnion]` avec `JsonUnionTypeStructuralClassifier` les distingue par leurs noms de propriétés.

Pour les **hiérarchies fermées** (`closed`, autre nouveauté de C# 15), le sérialiseur peut déduire seul les types dérivés, sans liste de `[JsonDerivedType]` à maintenir :

```csharp
[JsonPolymorphic(InferClosedTypePolymorphism = true)]
closed record Shape;
record Circle(double Radius) : Shape;
record Square(double Length) : Shape;
```

Autres ajouts notables :

- la sortie **JSON Lines** : `JsonSerializer.SerializeAsyncEnumerable(..., topLevelValues: true)` écrit une valeur par ligne, en streaming ;
- une politique de nommage `JsonNamingPolicy.PascalCase`, et `[JsonNamingPolicy]` / `[JsonIgnore]` applicables au niveau d'un type ;
- `options.GetTypeInfo<T>()`, qui retourne un `JsonTypeInfo<T>` sans cast manuel.

### Zstandard et les archives

Zstandard rejoint officiellement `System.IO.Compression` (`ZstandardStream`, `ZstandardEncoder`), aux côtés de GZip et Brotli. Côté ZIP, deux changements : la **somme de contrôle CRC32 est désormais vérifiée** à la lecture (une archive corrompue lève une `InvalidDataException` au lieu de passer silencieusement) et les entrées protégées par mot de passe sont prises en charge. Deflate, ZLib et GZip gagnent aussi des encodeurs et décodeurs basés sur des `Span<byte>`, sans `Stream`.

### LINQ : `FullJoin` et des jointures qui retournent des tuples

Après `LeftJoin` et `RightJoin`, LINQ ajoute `FullJoin`, et des surcharges de `Join` et `GroupJoin` qui retournent directement des tuples, sans sélecteur de résultat :

```csharp
var products = new[] { (Id: 1, Name: "Laptop"), (Id: 2, Name: "Mouse") };
var orders = new[] { (ProductId: 1, Qty: 3), (ProductId: 1, Qty: 1) };

var result = products.Join(orders, p => p.Id, o => o.ProductId);
foreach (var (product, order) in result)
    Console.WriteLine($"{product.Name}: qty={order.Qty}");
// Laptop: qty=3
// Laptop: qty=1
```

Ces API existent sur `Enumerable`, `Queryable` et `AsyncEnumerable`, et EF Core 11 traduit `FullJoin` en `FULL JOIN` (voir plus bas).

### Validation asynchrone avec DataAnnotations

Une règle de validation qui doit interroger une base ou une API n'a plus besoin de bloquer un thread. On hérite d'`AsyncValidationAttribute` et on redéfinit `IsValidAsync` :

```csharp
public sealed class ValidVatNumberAttribute : AsyncValidationAttribute
{
    protected override ValidationResult? IsValid(object? value, ValidationContext context) =>
        throw new InvalidOperationException("Validate this attribute with IsValidAsync.");

    protected override async Task<ValidationResult?> IsValidAsync(
        object? value, ValidationContext context, CancellationToken cancellationToken)
    {
        var registry = context.GetRequiredService<IVatRegistry>();
        return await registry.IsRegisteredAsync((string?)value, cancellationToken)
            ? ValidationResult.Success
            : new ValidationResult("That VAT number isn't registered with the tax authority.");
    }
}
```

La validation se lance avec `Validator.ValidateObjectAsync`, et `IAsyncValidatableObject` couvre les règles qui portent sur tout l'objet. Côté options, `IAsyncStartupValidator` permet d'échouer au démarrage quand une option qui demande une vérification réseau est mal configurée.

### Et une poignée d'API bien pratiques

- `EqualityComparer<T>.Create`, pour créer un comparateur à partir d'un sélecteur de clé :

```csharp
var byName = EqualityComparer<(string Name, int Age)>.Create(p => p.Name);

var people = new HashSet<(string Name, int Age)>(byName)
{
    ("Alice", 30),
    ("Bob", 25),
    ("Alice", 40), // Duplicate by name — not added
};
Console.WriteLine(people.Count); // 2
```

- `Random.Shared.NextInteger<T>()` et `NextBinaryFloat<T>()`, génériques sur tous les types numériques ;
- `StringStream`, `ReadOnlyMemoryStream`, `WritableMemoryStream` et `ReadOnlySequenceStream`, pour passer des données en mémoire à une API qui attend un `Stream`, sans copie ;
- les types décimaux IEEE 754 `Decimal32`, `Decimal64` et `Decimal128`, et un `Complex<T>` générique ;
- `X25519DiffieHellman` pour l'échange de clés X25519, et des API expérimentales ML-KEM et HPKE (post-quantique) ;
- des métriques OpenTelemetry intégrées pour `MemoryCache` (`TrackStatistics = true`) ;
- une API typée de résolution DNS (`DnsResolver`) sur Windows, Linux et macOS.

## Le SDK et la CLI

### Une CLI qui démarre en natif

La commande `dotnet` utilise désormais par défaut un hôte compilé en **NativeAOT**. Les commandes qui n'ont pas besoin du runtime managé (`dotnet --version`, `--info`, `--help` de chaque commande, `dotnet sln list`…) s'exécutent en natif. Surtout, les outils et commandes externes comme `dotnet ef` ou `dotnet dev-certs` sont lancés depuis ce chemin natif, ce qui évite les 600 à 700 ms de démarrage de la CLI managée. On peut revenir en arrière avec `DOTNET_CLI_ENABLEAOT=false`.

Le **serveur MSBuild** est aussi activé par défaut : un processus MSBuild reste actif entre deux commandes, ce qui accélère les `build` et `test` répétés.

### Les applications basées sur un fichier grandissent

Les applications d'un seul fichier (`dotnet run app.cs`) peuvent maintenant être réparties sur plusieurs fichiers avec `#:include`, qui accepte aussi des DLL déjà compilées :

```csharp
#:include helpers.cs
#:include models/customer.cs

Console.WriteLine(Helpers.FormatOutput(new Customer()));
```

`dotnet format app.cs` fonctionne aussi, et `dotnet user-jwts create --file app.cs` génère des JWT de développement pour ces applications.

### Petites choses du quotidien

- `dotnet run -e ASPNETCORE_ENVIRONMENT=Development` passe des variables d'environnement sans toucher au shell ni aux profils de lancement ;
- `dotnet sln` sait créer et modifier des filtres de solution (`.slnf`) ;
- `dotnet watch` s'intègre aux hôtes Aspire, relance l'application après un plantage et sait choisir un appareil pour les projets MAUI ;
- le SDK est plus léger sur Linux et macOS grâce à la déduplication des assemblies : l'archive linux-x64 passe de 230 à 189 Mo ;
- `dotnet nuget add source --min-publish-age-hours 24` impose un âge minimal aux versions de packages sélectionnées automatiquement. C'est une protection simple contre les packages compromis publiés à la va-vite.

### `dotnet test` passe un cap

Via Microsoft Testing Platform, `dotnet test` gagne des options qui s'appliquent à toute l'exécution :

```bash
dotnet test --timeout 90s
dotnet test --maximum-failed-tests 5
```

On trouve aussi `--results-directory-layout per-module` pour ne plus écraser les rapports en multi-projets, le support des projets de traversée (`dotnet test dirs.proj`), l'affichage en direct des tests en cours, et des modèles xUnit v3 et NUnit sur Microsoft Testing Platform (`dotnet new xunit --xunit-version v3`).

### Conteneurs

La publication de conteneurs du SDK sait produire des images multi-architectures avec **Podman**, privilégie les moteurs natifs (`wslc` sur Windows, `container` sur macOS) et produit des images reproductibles quand on fixe `SOURCE_DATE_EPOCH` :

```bash
dotnet publish /t:PublishContainer \
  -p:ContainerRegistry=registry.example.com \
  -p:SOURCE_DATE_EPOCH="$(git log -1 --pretty=%ct)"
```

## ASP.NET Core

- **Types union** : partout où System.Text.Json est utilisé (corps JSON des API minimales et de MVC, SignalR, interop Blazor). OpenAPI les décrit avec un schéma `anyOf`.

```csharp
public union UnionIntString(int, string);

app.MapGet("/value", () => new UnionIntString(42));
```

- **Validation asynchrone dans les API minimales** : avec `builder.Services.AddValidation()`, les `AsyncValidationAttribute` et `IAsyncValidatableObject` s'exécutent avant le point de terminaison. La localisation des messages de validation est intégrée.
- **OpenAPI 3.2 par défaut**. Si un outil ne le supporte pas encore, on revient à la 3.1 via `options.OpenApiVersion` dans `AddOpenApi`. Les Server-Sent Events (`TypedResults.ServerSentEvents`) sont décrits avec le nouveau `itemSchema`.
- **Zstandard** pour la compression des réponses et la décompression des requêtes, activé par défaut dans les middlewares existants.
- **Traces OpenTelemetry natives** : l'activité du serveur HTTP porte directement les attributs de convention sémantique (`http.request.method`, `url.path`…). Il suffit de s'abonner à la source `Microsoft.AspNetCore`, sans package d'instrumentation.
- **`[ShortCircuit]`** sur un contrôleur ou un point de terminaison, pour répondre juste après le routage (health check, `robots.txt`).
- **Identity** utilise `TimeProvider`, ce qui rend testables l'expiration des jetons ou les durées de verrouillage.
- **Kestrel** ne lève plus d'exception pour chaque requête HTTP/1.1 mal formée : de 20 à 40 % de débit en plus face au trafic malveillant ou aux scans de ports.
- Le modèle **`dotnet new mcpserver`** est fourni avec le SDK, pour créer un serveur MCP en C#.
- **Blazor** : validation côté client en SSR statique, `IHostedService` dans Blazor WebAssembly, pause de circuit demandée par le serveur (pratique pour les déploiements) et des composants expérimentaux pour les interfaces d'agents IA (`Microsoft.AspNetCore.Components.AI`).

## EF Core 11

EF Core 11 nécessite .NET 11 (pas de .NET Framework, pas de .NET 10). Au programme :

- les types complexes et les colonnes JSON sur les entités en héritage TPT et TPC ;
- `FullJoin` traduit en `FULL JOIN` ;
- `MaxByAsync` et `MinByAsync` :

```csharp
var blogWithMostPosts = await context.Blogs.MaxByAsync(b => b.Posts.Count());
```

- la recherche vectorielle approximative de SQL Server 2025 (expérimentale) : index vectoriels via les migrations (`HasVectorIndex`) et `VectorSearch(...).Take(5).WithApproximate()` ;
- les colonnes vectorielles (`SqlVector<T>`) **ne sont plus chargées par défaut** lors de la matérialisation des entités, pour éviter de transférer des centaines de flottants inutiles. Une projection explicite les charge toujours ;
- `JSON_CONTAINS` et les index JSON sur SQL Server, du SQL plus propre (jointures one-to-one élaguées, casts inutiles supprimés) ;
- côté outillage, `dotnet ef database update InitialCreate --add` crée et applique une migration en une seule commande, et `dotnet ef migrations remove --offline` fonctionne sans connexion à la base.

## Avant de migrer : les points à vérifier

Voici les changements qui peuvent surprendre lors d'une montée de version :

1. **Le matériel minimal** : x86-64-v2, et LSE sur Windows Arm64.
2. **Les conversions entre `decimal`, `double` et `BigInteger`** sont désormais correctement arrondies. Un même calcul peut donner des derniers chiffres différents, sans option pour revenir à l'ancien comportement. Exemple donné par Microsoft : convertir le littéral `double` `1.23` en `decimal` conserve maintenant la valeur binaire exacte au lieu de produire `1.23`. Utilisez un littéral `1.23m` quand vous voulez un décimal.
3. **ZIP** : les archives corrompues lèvent désormais une `InvalidDataException` (vérification du CRC32).
4. **`DeflateStream` et `GZipStream`** écrivent toujours un en-tête et un pied de page, même sans données : un flux vide n'est plus vide.
5. **EF Core** : les colonnes vectorielles ne sont plus dans les `SELECT` des entités.
6. **OpenAPI** : les documents générés passent en 3.2.
7. **Runtime async** dans les bibliothèques du framework : si vous constatez une différence de comportement (piles d'exceptions, flux d'`AsyncLocal`), c'est une piste à garder en tête.
8. **iOS et tvOS** : le verrouillage consultatif des fichiers est désactivé par défaut, `FileShare` n'y est donc plus appliqué.

## Ce que je retiens

Si je ne devais garder que cinq nouveautés :

1. **Runtime async** : un changement profond, sans rien à réécrire, qui rend les piles d'appels lisibles et allège le code asynchrone.
2. **Les unions de C# 15** prises en charge de bout en bout, du langage jusqu'à System.Text.Json, ASP.NET Core et OpenAPI.
3. **La CLI en NativeAOT et le serveur MSBuild par défaut** : des secondes gagnées des dizaines de fois par jour.
4. **Les API `Process`** : enfin une façon simple et propre de lancer un programme et d'en lire la sortie.
5. **Le rapport de plantage interne au processus** sur Linux : précieux quand la machine qui plante est à l'autre bout du pays (ou de l'Atlantique).

Je commencerai par une branche de test sur un service existant, pour mesurer runtime async, et par la recherche des conversions `double` → `decimal` dans le code.

## Sources

- [Nouveautés de .NET 11](https://learn.microsoft.com/fr-fr/dotnet/core/whats-new/dotnet-11/overview)
- [Nouveautés du runtime .NET 11](https://learn.microsoft.com/fr-fr/dotnet/core/whats-new/dotnet-11/runtime)
- [Nouveautés des bibliothèques .NET 11](https://learn.microsoft.com/fr-fr/dotnet/core/whats-new/dotnet-11/libraries)
- [Nouveautés du SDK .NET 11](https://learn.microsoft.com/fr-fr/dotnet/core/whats-new/dotnet-11/sdk)
- [Nouveautés d'ASP.NET Core dans .NET 11](https://learn.microsoft.com/fr-fr/aspnet/core/release-notes/aspnetcore-11)
- [Nouveautés d'EF Core 11](https://learn.microsoft.com/fr-fr/ef/core/what-is-new/ef-core-11.0/whatsnew)
