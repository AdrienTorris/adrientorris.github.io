# Les nouveautés de C# 15 : unions, hiérarchies fermées et break étiquetés

*Les unions discriminées arrivent enfin dans C#, accompagnées des hiérarchies fermées, des indexeurs d'extension et de `break` / `continue` étiquetés. Tour d'horizon de C# 15, exemples à l'appui, et de ce que ces nouveautés changent dans ma façon de modéliser du code.*

C# 15 est la version du langage par défaut des projets qui ciblent `net11.0` avec le SDK .NET 11 (ou une version compatible de Visual Studio 2026). Toutes ses nouveautés sont utilisables directement, sauf la sécurité mémoire, qui reste en préversion et demande `<LangVersion>preview</LangVersion>`.

Au programme :

- les types union ;
- les hiérarchies fermées ;
- les arguments d'expression de collection ;
- les indexeurs d'extension ;
- `break` et `continue` étiquetés ;
- les membres statiques non virtuels d'interface sur les anciens runtimes ;
- la sécurité mémoire (préversion).

Les nouveautés du runtime, des bibliothèques et du SDK sont dans [mon article sur .NET 11](https://adrientorris.github.io/fr/dotnet/nouveautes-dotnet-11.html).

## Les types union

C'est la fonctionnalité qu'on attendait depuis des années. Un type union représente une valeur qui est **l'un des types de cas** qu'il énumère. On le déclare avec le mot-clé `union` :

```csharp
public record class Cat(string Name);
public record class Dog(string Name);
public record class Bird(string Name);

public union Pet(Cat, Dog, Bird);
```

Chaque type de cas se convertit implicitement en union, et le compilateur vérifie qu'une expression `switch` traite **tous** les cas :

```csharp
Pet pet = new Dog("Rex");

string name = pet switch
{
    Dog d => d.Name,
    Cat c => c.Name,
    Bird b => b.Name,
};
```

Pas de bras `_ =>` de secours : si demain j'ajoute un cas `Fish` à `Pet`, chaque `switch` qui l'oublie me le signale à la compilation. C'est tout l'intérêt : le compilateur garde la liste des cas à jour à ma place.

Les cas n'ont pas besoin d'être liés entre eux. `public union Reading(int, string);` est une union valide, ce que ne permettait aucune hiérarchie de classes.

Le reste de l'écosystème suit dès .NET 11 :

- **System.Text.Json** sérialise une union en écrivant directement la valeur du cas actif, sans enveloppe ni discriminateur `$type` (`"hello"` ou `42`). Pour distinguer deux cas qui sont tous deux des objets, `[JsonUnion]` et son classifieur structurel s'appuient sur les noms de propriétés ;
- **ASP.NET Core** accepte les unions partout où System.Text.Json est utilisé : corps JSON des API minimales et de MVC, SignalR, interop Blazor. OpenAPI les décrit avec un schéma `anyOf`.

Dans mon quotidien, les messages qui circulent entre agents sont un cas d'usage évident : une notification qui est « une commande, un état ou une alerte » était jusqu'ici une classe de base abstraite et un `switch` avec un `default` qui lève une exception. Une union exprime exactement ça, et le compilateur vérifie que je traite tous les cas.

## Les hiérarchies fermées

Les unions combinent des types existants. Quand on possède soi-même la hiérarchie, C# 15 propose une autre approche : le modificateur `closed`.

```csharp
public closed record class GateState;
public record class Closed : GateState;
public record class Open(float Percent) : GateState;
```

Une classe `closed` ne peut être dérivée **que dans son propre assembly**. L'ensemble de ses descendants directs est donc connu à la compilation, et une expression `switch` qui les traite tous est exhaustive, sans bras par défaut :

```csharp
string Describe(GateState state) => state switch
{
    Closed => "closed",
    Open(var percent) => $"{percent}% open",
    // No warning: every direct descendant of 'GateState' is handled.
};
```

Quelques règles à connaître :

- une classe `closed` est implicitement `abstract`, et ne se combine pas avec `sealed`, `static` ni un `abstract` explicite ;
- la fermeture n'est pas transitive : une classe dérivée non fermée peut à son tour servir de base dans d'autres assemblies. Pour étendre l'exhaustivité, marquez aussi les niveaux intermédiaires `closed`.

System.Text.Json en profite aussi : il peut déduire seul les types dérivés d'une hiérarchie fermée, sans liste de `[JsonDerivedType]` à maintenir à la main.

```csharp
[JsonPolymorphic(InferClosedTypePolymorphism = true)]
closed record Shape;
record Circle(double Radius) : Shape;
record Square(double Length) : Shape;
```

Union ou hiérarchie fermée ? Ma règle : une **union** pour regrouper des types qui existent déjà et n'ont rien en commun (un `int` ou une `string`, trois records issus de modules différents). Une **hiérarchie fermée** quand les cas partagent une identité et qu'on maîtrise leur code, typiquement les états d'une machine à états.

## Les arguments d'expression de collection

Les expressions de collection (`[a, b, c]`) avaient une limite : impossible de passer un argument au constructeur de la collection, par exemple une capacité ou un comparateur. C# 15 ajoute un élément `with(...)`, à placer en premier :

```csharp
string[] values = ["one", "two", "three"];

// Pass capacity argument to List<T> constructor
List<string> names = [with(capacity: values.Length * 2), .. values];

// Pass comparer argument to HashSet<T> constructor
HashSet<string> set = [with(StringComparer.OrdinalIgnoreCase), "Hello", "HELLO", "hello"];
// set contains only one element because all strings are equal with OrdinalIgnoreCase
```

Petit ajout, mais il supprime la dernière raison de revenir à `new HashSet<string>(StringComparer.OrdinalIgnoreCase) { ... }`.

## Les indexeurs d'extension

C# 14 a introduit les blocs `extension`, qui permettent de déclarer des propriétés et des membres statiques d'extension, pas seulement des méthodes. (J'en parlais [en 2024](https://adrientorris.github.io/csharp/csharp-13-extensions-improvment.html), quand la fonctionnalité s'appelait encore « extension types ».) C# 15 complète le tableau avec les **indexeurs** :

```csharp
public static class SequenceIndexer
{
    extension(IEnumerable<int> sequence)
    {
        public int this[int index] => sequence.ElementAt(index);
    }
}
```

Les indexeurs étant toujours des membres d'instance, le bloc doit nommer son récepteur (`sequence`). À l'utilisation, l'indexeur s'écrit comme s'il appartenait au type :

```csharp
IEnumerable<int> numbers = Enumerable.Range(1, 10);
int third = numbers[2];
```

## `break` et `continue` étiquetés

Sortir de deux boucles imbriquées demandait jusqu'ici un booléen vérifié à chaque niveau, ou un `goto`. En C# 15, `break` et `continue` peuvent viser une étiquette posée sur une boucle ou un `switch` englobant :

```csharp
outer: for (int row = 0; row < grid.Height; row++)
{
    for (int column = 0; column < grid.Width; column++)
    {
        if (grid[row, column].IsBlocked)
        {
            continue outer;
        }

        if (grid[row, column].IsGoal)
        {
            break outer;
        }
    }
}
```

L'étiquette se place directement sur la boucle (ou le `switch`) qu'elle désigne. Sans étiquette, `break` et `continue` gardent leur comportement habituel. La règle de style **IDE0410** repère les booléens de sortie et les `goto` qu'une instruction étiquetée peut remplacer.

## Des membres statiques d'interface sur les anciens runtimes

Une nouveauté qui intéressera les auteurs de bibliothèques multi-cibles : on peut désormais déclarer et utiliser des **membres statiques non virtuels** dans une interface, même quand le runtime cible ne gère pas les implémentations d'interface par défaut :

```csharp
public interface IMeasurement
{
    public static double ToMeters(double centimeters) => centimeters / 100;
}
```

L'appel se fait sur l'interface : `IMeasurement.ToMeters(250)`. Les implémentations par défaut de membres d'instance, les membres `static abstract` et `static virtual` et les membres protégés demandent toujours le support du runtime.

## La sécurité mémoire (préversion)

C'est le début d'un chantier sur plusieurs versions : redéfinir ce que `unsafe` veut dire. Aujourd'hui, le simple fait de manipuler un type pointeur impose un contexte `unsafe`. L'objectif est de lier `unsafe` aux **opérations qui accèdent réellement à la mémoire non managée**, d'où viennent la plupart des failles, pour que les relecteurs et les auditeurs sachent où regarder.

Avec la préversion du langage, plusieurs opérations ne demandent plus de contexte `unsafe` :

- déclarer un type pointeur et prendre l'adresse d'une variable avec `&` ;
- l'instruction `fixed` ;
- convertir une expression `stackalloc` en pointeur ;
- `sizeof` sur un type non managé.

```csharp
int number = 42;
int* pointer = &number;

int[] numbers = [10, 20, 30];
fixed (int* first = numbers)
{
    // Dereferencing the pointer still requires an unsafe context.
}
```

Le déréférencement (`*p`, `p->member`, `p[i]`) et les appels via pointeur de fonction restent `unsafe`. C# 15 ajoute aussi une **expression** `unsafe(...)`, utile là où un bloc `unsafe` est impossible, comme un initialiseur de champ :

```csharp
class Header
{
    // A field initializer can't contain an unsafe block, but it can contain an unsafe expression.
    static readonly int Signature = unsafe(ReadSignature());

    static unsafe int ReadSignature()
    {
        unsafe
        {
            int rawValue = 0x1234;
            int* pointer = &rawValue;
            return *pointer;
        }
    }
}
```

Avec les règles mises à jour (activées par la fonctionnalité de compilateur `updated-memory-safety-rules`), `unsafe` sur un membre le marque comme **requires-unsafe** : c'est alors à l'appelant de l'utiliser dans un contexte `unsafe`, et donc d'en assumer l'audit. Un mot-clé contextuel `safe` permet de déclarer sûrs les membres `extern` et les champs des types à disposition explicite. Tout cela demande `LangVersion` à `preview` et l'option `AllowUnsafeBlocks`.

Je ne l'activerais pas en production aujourd'hui, mais la direction est la bonne : rendre visibles les frontières du code risqué.

## Ce que j'en retiens

- **Les unions** sont la grande nouveauté, et elles sont prises en charge de bout en bout dès .NET 11 (sérialisation, ASP.NET Core, OpenAPI). De quoi remplacer les bibliothèques tierces et les `default => throw` dans les `switch`.
- **`closed`** donne aux hiérarchies de records l'exhaustivité qui leur manquait, sans changer leur forme.
- **`with(...)`, les indexeurs d'extension et `break` étiquetés** sont de petites améliorations qui comblent des manques agaçants.
- **La sécurité mémoire** est à suivre : c'est un changement de modèle plus qu'une fonctionnalité.

Les changements cassants de C# 15 sont listés dans l'article dédié de Microsoft, à parcourir avant de passer un projet existant en `net11.0`.

## Sources

- [Nouveautés de C# 15](https://learn.microsoft.com/fr-fr/dotnet/csharp/whats-new/csharp-15)
- [Nouveautés des bibliothèques .NET 11](https://learn.microsoft.com/fr-fr/dotnet/core/whats-new/dotnet-11/libraries) (sérialisation des unions et des hiérarchies fermées)
- [Nouveautés d'ASP.NET Core dans .NET 11](https://learn.microsoft.com/fr-fr/aspnet/core/release-notes/aspnetcore-11) (unions dans les API)
