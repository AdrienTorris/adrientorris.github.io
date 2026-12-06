# What's new in C# 15: unions, closed hierarchies and labeled break

*Discriminated unions finally arrive in C#, along with closed hierarchies, extension indexers and labeled `break` / `continue`. A tour of C# 15 with examples, and what these features change in the way I model code.*

C# 15 is the default language version for projects that target `net11.0` with the .NET 11 SDK (or a compatible version of Visual Studio 2026). All of its features are available right away, except memory safety, which is still in preview and requires `<LangVersion>preview</LangVersion>`.

Here's the list:

- union types;
- closed hierarchies;
- collection expression arguments;
- extension indexers;
- labeled `break` and `continue`;
- non-virtual static interface members on older runtimes;
- memory safety (preview).

The runtime, library and SDK changes are covered in [my article on .NET 11](https://adrientorris.github.io/dotnet/whats-new-in-dotnet-11.html).

## Union types

This is the feature we've been waiting on for years. A union type represents a value that is **one of the case types** it lists. You declare it with the `union` keyword:

```csharp
public record class Cat(string Name);
public record class Dog(string Name);
public record class Bird(string Name);

public union Pet(Cat, Dog, Bird);
```

Each case type converts implicitly to the union, and the compiler checks that a `switch` expression handles **every** case:

```csharp
Pet pet = new Dog("Rex");

string name = pet switch
{
    Dog d => d.Name,
    Cat c => c.Name,
    Bird b => b.Name,
};
```

No `_ =>` fallback arm: if I add a `Fish` case to `Pet` tomorrow, every `switch` that forgets it tells me at compile time. That's the whole point: the compiler keeps the list of cases up to date for me.

The cases don't need to be related. `public union Reading(int, string);` is a valid union, something no class hierarchy could express.

The rest of the ecosystem follows as of .NET 11:

- **System.Text.Json** serializes a union by writing the value of the active case directly, with no wrapper and no `$type` discriminator (`"hello"` or `42`). To tell apart two cases that are both objects, `[JsonUnion]` and its structural classifier rely on property names;
- **ASP.NET Core** accepts unions everywhere System.Text.Json is used: JSON bodies in minimal APIs and MVC, SignalR, Blazor interop. OpenAPI describes them with an `anyOf` schema.

In my day-to-day work, the messages flowing between agents are an obvious use case: a notification that is "a command, a state or an alert" used to be an abstract base class and a `switch` with a `default` that throws. A union says exactly that, and the compiler checks that I handle every case.

## Closed hierarchies

Unions combine existing types. When you own the hierarchy yourself, C# 15 offers another approach: the `closed` modifier.

```csharp
public closed record class GateState;
public record class Closed : GateState;
public record class Open(float Percent) : GateState;
```

A `closed` class can only be derived from **within its own assembly**. Its set of direct descendants is therefore known at compile time, and a `switch` expression that handles all of them is exhaustive, with no default arm:

```csharp
string Describe(GateState state) => state switch
{
    Closed => "closed",
    Open(var percent) => $"{percent}% open",
    // No warning: every direct descendant of 'GateState' is handled.
};
```

A few rules to know:

- a `closed` class is implicitly `abstract`, and can't be combined with `sealed`, `static` or an explicit `abstract`;
- closing isn't transitive: a non-closed derived class can still be used as a base in other assemblies. To extend the exhaustiveness check, mark the intermediate levels `closed` too.

System.Text.Json takes advantage of it as well: it can infer the derived types of a closed hierarchy on its own, with no `[JsonDerivedType]` list to maintain by hand.

```csharp
[JsonPolymorphic(InferClosedTypePolymorphism = true)]
closed record Shape;
record Circle(double Radius) : Shape;
record Square(double Length) : Shape;
```

Union or closed hierarchy? My rule of thumb: a **union** to group types that already exist and have nothing in common (an `int` or a `string`, three records from different modules). A **closed hierarchy** when the cases share an identity and you own their code, typically the states of a state machine.

## Collection expression arguments

Collection expressions (`[a, b, c]`) had one limitation: you couldn't pass an argument to the collection's constructor, such as a capacity or a comparer. C# 15 adds a `with(...)` element, placed first:

```csharp
string[] values = ["one", "two", "three"];

// Pass capacity argument to List<T> constructor
List<string> names = [with(capacity: values.Length * 2), .. values];

// Pass comparer argument to HashSet<T> constructor
HashSet<string> set = [with(StringComparer.OrdinalIgnoreCase), "Hello", "HELLO", "hello"];
// set contains only one element because all strings are equal with OrdinalIgnoreCase
```

A small addition, but it removes the last reason to go back to `new HashSet<string>(StringComparer.OrdinalIgnoreCase) { ... }`.

## Extension indexers

C# 14 introduced `extension` blocks, which let you declare extension properties and static extension members, not just methods. (I wrote about it [in 2024](https://adrientorris.github.io/csharp/csharp-13-extensions-improvment.html), when the feature was still called "extension types".) C# 15 completes the picture with **indexers**:

```csharp
public static class SequenceIndexer
{
    extension(IEnumerable<int> sequence)
    {
        public int this[int index] => sequence.ElementAt(index);
    }
}
```

Since indexers are always instance members, the block must name its receiver (`sequence`). At the call site, the indexer reads as if it belonged to the type:

```csharp
IEnumerable<int> numbers = Enumerable.Range(1, 10);
int third = numbers[2];
```

## Labeled `break` and `continue`

Getting out of two nested loops used to take a boolean checked at every level, or a `goto`. In C# 15, `break` and `continue` can target a label placed on an enclosing loop or `switch`:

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

The label goes directly on the loop (or `switch`) it identifies. Without a label, `break` and `continue` keep their usual behavior. The **IDE0410** style rule flags exit booleans and `goto` statements that a labeled statement can replace.

## Static interface members on older runtimes

One for authors of multi-targeted libraries: you can now declare and use **non-virtual static members** in an interface, even when the target runtime doesn't support default interface implementations:

```csharp
public interface IMeasurement
{
    public static double ToMeters(double centimeters) => centimeters / 100;
}
```

You call it on the interface: `IMeasurement.ToMeters(250)`. Default implementations of instance members, `static abstract` and `static virtual` members and protected members still require runtime support.

## Memory safety (preview)

This is the start of a multi-release effort: redefining what `unsafe` means. Today, merely handling a pointer type requires an `unsafe` context. The goal is to tie `unsafe` to the **operations that actually access unmanaged memory**, where most vulnerabilities come from, so reviewers and auditors know where to look.

With the preview language version, several operations no longer require an `unsafe` context:

- declaring a pointer type and taking the address of a variable with `&`;
- the `fixed` statement;
- converting a `stackalloc` expression to a pointer;
- `sizeof` on an unmanaged type.

```csharp
int number = 42;
int* pointer = &number;

int[] numbers = [10, 20, 30];
fixed (int* first = numbers)
{
    // Dereferencing the pointer still requires an unsafe context.
}
```

Dereferencing (`*p`, `p->member`, `p[i]`) and calls through a function pointer remain `unsafe`. C# 15 also adds an `unsafe(...)` **expression**, useful where an `unsafe` block can't appear, such as a field initializer:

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

With the updated rules (enabled by the `updated-memory-safety-rules` compiler feature), `unsafe` on a member marks it as **requires-unsafe**: the caller must then use it in an `unsafe` context, and so takes on the audit. A contextual `safe` keyword marks `extern` members and fields of explicit-layout types as safe. All of this requires `LangVersion` set to `preview` and the `AllowUnsafeBlocks` option.

I wouldn't turn it on in production today, but the direction is right: making the boundaries of risky code visible.

## My takeaways

- **Unions** are the big feature, and they're supported end to end as of .NET 11 (serialization, ASP.NET Core, OpenAPI). Enough to replace third-party libraries and `default => throw` arms in `switch` expressions.
- **`closed`** gives record hierarchies the exhaustiveness they were missing, without changing their shape.
- **`with(...)`, extension indexers and labeled `break`** are small improvements that fill annoying gaps.
- **Memory safety** is one to watch: it's a change of model more than a feature.

C# 15's breaking changes are listed in Microsoft's dedicated article, worth a read before moving an existing project to `net11.0`.

## Sources

- [What's new in C# 15](https://learn.microsoft.com/en-us/dotnet/csharp/whats-new/csharp-15)
- [What's new in the .NET 11 libraries](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-11/libraries) (serializing unions and closed hierarchies)
- [What's new in ASP.NET Core in .NET 11](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-11) (unions in APIs)
