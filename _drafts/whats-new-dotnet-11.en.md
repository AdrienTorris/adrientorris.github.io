# What's new in .NET 11: my takeaways

*Async handled by the runtime, a CLI that starts natively, unions in System.Text.Json, Zstandard almost everywhere and EF Core doing vector search: my tour of .NET 11, sorted by what will actually change a .NET developer's day-to-day work.*

.NET 11 is available. It's an STS release: if you run .NET 10 (LTS) in production, there's no rush. But this version has a lot worth a look, and a few behavior changes you should know about before migrating.

Microsoft's release notes are very thorough (and very long). I sorted through them: here is what I think matters, layer by layer, with a checklist of things to verify before migrating at the end. The C# 15 language features (unions, closed hierarchies, labeled `break`…) get [their own article](https://adrientorris.github.io/csharp/whats-new-in-csharp-15.html).

## The runtime: async moves from the compiler to the runtime

This is the deep change of this release. Until now, the C# compiler turned every `async` method into a state machine. With **Runtime Async**, the runtime itself handles suspending and resuming asynchronous methods.

Two things changed in .NET 11:

- the runtime libraries themselves are compiled with runtime async: they no longer contain compiler-generated state machines. So are the ASP.NET Core shared framework libraries. An application that targets `net11.0` benefits without changing anything, as soon as it calls into those libraries;
- for your own code, you no longer need to enable preview features (`EnablePreviewFeatures`). You turn it on per project:

```xml
<PropertyGroup>
  <Features>runtime-async=on</Features>
</PropertyGroup>
```

To opt a project out, the property is `<UseRuntimeAsync>false</UseRuntimeAsync>`. The old `DOTNET_RuntimeAsync` environment variables are gone.

### Stack traces you can finally read

The most visible effect is on live stack traces: the ones the debugger, profilers or a `new StackTrace()` see while the code runs. Microsoft's example uses three nested async methods, `OuterAsync` → `MiddleAsync` → `InnerAsync`. Without runtime async, the stack printed from `InnerAsync` has 13 frames, half of them state machine plumbing (`AsyncMethodBuilderCore.Start`…). With runtime async, it's down to 5:

```text
   at Program.<<Main>$>g__InnerAsync|0_2() in Program.cs:line 24
   at Program.<<Main>$>g__MiddleAsync|0_1() in Program.cs:line 14
   at Program.<<Main>$>g__OuterAsync|0_0() in Program.cs:line 8
   at Program.<Main>$(String[] args) in Program.cs:line 3
   at Program.<Main>(String[] args)
```

Stack traces of exceptions caught in a `catch` were already cleaned up; the gain is for everything that inspects the live stack. Breakpoints now bind correctly inside async methods, and stepping goes across `await` boundaries without landing in generated code.

### And performance gains

Runtime Async works with NativeAOT and ReadyToRun, and comes with a series of optimizations:

- continuations no longer capture the `ExecutionContext` when there's nothing to restore (no `AsyncLocal<T>` involved). This benefits `Task`, `Task<T>`, `ValueTask` and `ValueTask<T>`;
- async methods go through tiered compilation and get optimized once they're hot;
- the JIT recognizes `Task.FromResult`, `Task.CompletedTask` and `ValueTask.FromResult` and folds them into faster paths;
- continuation objects are reused more aggressively, which cuts allocations in async-heavy code.

I spend my days in asynchronous code: agents that receive MQTT messages, wait on I/O and publish more messages. This is exactly the kind of change I want to measure on a real service rather than take on faith.

## Higher minimum hardware requirements

Read this before migrating an older machine: .NET 11 requires newer instruction sets.

- **x86/x64**: the baseline moves from x86-64-v1 to **x86-64-v2** on all three OSes (POPCNT, SSE4.1, SSE4.2…). Windows 11 already requires it; the last affected chips dropped out of Intel and AMD support around 2013. ReadyToRun images now target x86-64-v3 (AVX2, BMI, FMA…) on Windows and Linux.
- **Arm64**: nothing changes for Apple or for the Linux minimum. A **Raspberry Pi** that only provides AdvSimd is still supported (which is a relief for me). On Windows Arm64, the LSE instruction set becomes mandatory.

On a processor that's too old, the application no longer starts and prints a message saying it lacks one or more baseline instruction sets.

## JIT and performance

As with every release, there's a long list of JIT optimizations you get without touching your code. The ones I'd point out:

- more bounds-check elimination, for example after a `!span.IsEmpty` test or on `values[^1]`;
- devirtualization of generic virtual methods and of default interface methods on generic interfaces;
- compile-time evaluation of `string.Equals` and `SequenceEqual` when both operands are constants known after inlining;
- `Math.BigMul` emits a single `MUL` instruction on x64;
- `Comparer<T>.Default` and `EqualityComparer<T>.Default` are specialized in ReadyToRun images, with up to 20× improvements on collection operations that rely on them;
- NativeAOT routes interface calls through a shared dispatch helper: smaller binaries and better throughput;
- on Linux, `Guid.NewGuid()` uses the `getrandom()` system call, for about 12% more throughput.

## A crash report written by the process itself

A discreet but valuable addition for anyone running applications on remote machines: an **in-process crash report**. Before it terminates, the process itself writes the managed stack, the module list and the runtime state to a predefined location. Until now, an out-of-process monitor collected this information, and it can't see everything.

The feature comes from the mobile platforms and is now available on Linux and macOS: set `DOTNET_EnableCrashReport=1` (or `DOTNET_EnableCrashReportOnly=1`) when minidumps aren't enabled.

## The libraries

### `Process` is finally pleasant to use

Who hasn't wired `OutputDataReceived` and `ErrorDataReceived` by hand to capture the output of `git` or a script? .NET 11 adds all-in-one methods:

```csharp
// One-shot capture: stdout and stderr together, plus exit code.
ProcessTextOutput result = await Process.RunAndCaptureTextAsync(
    "git", ["status", "--porcelain"]);

Console.WriteLine(result.StandardOutput);
Console.WriteLine($"Exit code: {result.ExitStatus.ExitCode}");
```

The API also grows for advanced scenarios: `Process.StartAndForget` to launch without waiting, `ProcessStartInfo.StartSuspended` to start a suspended process (Windows and macOS), `Process.TryGetProcessById` that no longer throws, and sending POSIX signals with an exit status that tells a normal exit from a signal termination:

```csharp
if (OperatingSystem.IsLinux() || OperatingSystem.IsMacOS())
{
    using Process process = Process.Start("sleep", "30")!;
    process.Signal(PosixSignal.SIGTERM);
    ProcessExitStatus status = await process.WaitForExitStatusAsync();
    Console.WriteLine(status);
}
```

### System.Text.Json: unions, JSON Lines and inferred polymorphism

System.Text.Json keeps up with C# 15. **Union types** serialize directly, with no wrapper and no `$type` discriminator: the value of the active case is written.

```csharp
public union Reading(int, string);

Reading reading = new("hello");
string json = JsonSerializer.Serialize(reading);
Reading copy = JsonSerializer.Deserialize<Reading>(json);
Console.WriteLine(json); // "hello"
Console.WriteLine(copy.Value); // hello
```

When deserializing, the case is picked from the JSON token type (number, string, object…). When two cases are objects, `[JsonUnion]` with `JsonUnionTypeStructuralClassifier` tells them apart by their property names.

For **closed hierarchies** (`closed`, another C# 15 feature), the serializer can infer the derived types on its own, with no `[JsonDerivedType]` list to maintain:

```csharp
[JsonPolymorphic(InferClosedTypePolymorphism = true)]
closed record Shape;
record Circle(double Radius) : Shape;
record Square(double Length) : Shape;
```

Other notable additions:

- **JSON Lines** output: `JsonSerializer.SerializeAsyncEnumerable(..., topLevelValues: true)` writes one value per line, streamed;
- a `JsonNamingPolicy.PascalCase` naming policy, and `[JsonNamingPolicy]` / `[JsonIgnore]` at the type level;
- `options.GetTypeInfo<T>()`, which returns a `JsonTypeInfo<T>` without a manual cast.

### Zstandard and archives

Zstandard officially joins `System.IO.Compression` (`ZstandardStream`, `ZstandardEncoder`), next to GZip and Brotli. On the ZIP side, two changes: the **CRC32 checksum is now validated** when reading (a corrupted archive throws an `InvalidDataException` instead of passing silently), and password-protected entries are supported. Deflate, ZLib and GZip also get `Span<byte>`-based encoders and decoders, with no `Stream`.

### LINQ: `FullJoin` and joins that return tuples

After `LeftJoin` and `RightJoin`, LINQ adds `FullJoin`, plus `Join` and `GroupJoin` overloads that return tuples directly, with no result selector:

```csharp
var products = new[] { (Id: 1, Name: "Laptop"), (Id: 2, Name: "Mouse") };
var orders = new[] { (ProductId: 1, Qty: 3), (ProductId: 1, Qty: 1) };

var result = products.Join(orders, p => p.Id, o => o.ProductId);
foreach (var (product, order) in result)
    Console.WriteLine($"{product.Name}: qty={order.Qty}");
// Laptop: qty=3
// Laptop: qty=1
```

These APIs exist on `Enumerable`, `Queryable` and `AsyncEnumerable`, and EF Core 11 translates `FullJoin` to `FULL JOIN` (see below).

### Async validation with DataAnnotations

A validation rule that has to query a database or an API no longer needs to block a thread. You derive from `AsyncValidationAttribute` and override `IsValidAsync`:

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

You run the validation with `Validator.ValidateObjectAsync`, and `IAsyncValidatableObject` covers rules that span the whole object. For options, `IAsyncStartupValidator` lets an application fail at startup when an option that needs a network check is misconfigured.

### And a handful of handy APIs

- `EqualityComparer<T>.Create`, to build a comparer from a key selector:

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

- `Random.Shared.NextInteger<T>()` and `NextBinaryFloat<T>()`, generic over every numeric type;
- `StringStream`, `ReadOnlyMemoryStream`, `WritableMemoryStream` and `ReadOnlySequenceStream`, to hand in-memory data to an API that expects a `Stream`, without copying;
- the IEEE 754 decimal types `Decimal32`, `Decimal64` and `Decimal128`, and a generic `Complex<T>`;
- `X25519DiffieHellman` for X25519 key exchange, and experimental ML-KEM and HPKE APIs (post-quantum);
- built-in OpenTelemetry metrics for `MemoryCache` (`TrackStatistics = true`);
- a typed DNS resolution API (`DnsResolver`) on Windows, Linux and macOS.

## The SDK and the CLI

### A CLI that starts natively

The `dotnet` command now uses a host compiled with **NativeAOT** by default. Commands that don't need the managed runtime (`dotnet --version`, `--info`, every command's `--help`, `dotnet sln list`…) run natively. Above all, tools and external commands such as `dotnet ef` or `dotnet dev-certs` are launched from that native path, which avoids the 600 to 700 ms startup of the managed CLI. You can turn it off with `DOTNET_CLI_ENABLEAOT=false`.

The **MSBuild server** is also on by default: an MSBuild process stays alive between two commands, which speeds up repeated `build` and `test` runs.

### File-based apps grow up

Single-file apps (`dotnet run app.cs`) can now be split across several files with `#:include`, which also accepts already-compiled DLLs:

```csharp
#:include helpers.cs
#:include models/customer.cs

Console.WriteLine(Helpers.FormatOutput(new Customer()));
```

`dotnet format app.cs` works too, and `dotnet user-jwts create --file app.cs` creates development JWTs for these apps.

### Small everyday things

- `dotnet run -e ASPNETCORE_ENVIRONMENT=Development` passes environment variables without touching your shell or launch profiles;
- `dotnet sln` can create and edit solution filters (`.slnf`);
- `dotnet watch` integrates with Aspire app hosts, restarts the app after a crash and can pick a device for MAUI projects;
- the SDK is lighter on Linux and macOS thanks to assembly deduplication: the linux-x64 tarball goes from 230 to 189 MB;
- `dotnet nuget add source --min-publish-age-hours 24` sets a minimum age for automatically selected package versions. It's a simple protection against compromised packages published in a hurry.

### `dotnet test` steps up

Through Microsoft Testing Platform, `dotnet test` gets options that apply to the whole run:

```bash
dotnet test --timeout 90s
dotnet test --maximum-failed-tests 5
```

There's also `--results-directory-layout per-module` so multi-project reports stop overwriting each other, support for traversal projects (`dotnet test dirs.proj`), a live view of running tests, and xUnit v3 and NUnit templates on Microsoft Testing Platform (`dotnet new xunit --xunit-version v3`).

### Containers

The SDK's container publishing can build multi-architecture images with **Podman**, prefers native engines (`wslc` on Windows, `container` on macOS) and produces reproducible images when you set `SOURCE_DATE_EPOCH`:

```bash
dotnet publish /t:PublishContainer \
  -p:ContainerRegistry=registry.example.com \
  -p:SOURCE_DATE_EPOCH="$(git log -1 --pretty=%ct)"
```

## ASP.NET Core

- **Union types**: everywhere System.Text.Json is used (JSON bodies in minimal APIs and MVC, SignalR, Blazor interop). OpenAPI describes them with an `anyOf` schema.

```csharp
public union UnionIntString(int, string);

app.MapGet("/value", () => new UnionIntString(42));
```

- **Async validation in minimal APIs**: with `builder.Services.AddValidation()`, `AsyncValidationAttribute` and `IAsyncValidatableObject` run before the endpoint. Validation message localization is built in.
- **OpenAPI 3.2 by default**. If a tool doesn't support it yet, go back to 3.1 with `options.OpenApiVersion` in `AddOpenApi`. Server-Sent Events (`TypedResults.ServerSentEvents`) are described with the new `itemSchema`.
- **Zstandard** for response compression and request decompression, on by default in the existing middleware.
- **Native OpenTelemetry tracing**: the HTTP server activity carries the semantic convention attributes directly (`http.request.method`, `url.path`…). You just subscribe to the `Microsoft.AspNetCore` source, no instrumentation package needed.
- **`[ShortCircuit]`** on a controller or endpoint, to respond right after routing (health checks, `robots.txt`).
- **Identity** uses `TimeProvider`, which makes token expiration and lockout durations testable.
- **Kestrel** no longer throws an exception for every malformed HTTP/1.1 request: 20 to 40% more throughput under malicious traffic or port scans.
- The **`dotnet new mcpserver`** template ships with the SDK, to build an MCP server in C#.
- **Blazor**: client-side validation in static SSR, `IHostedService` in Blazor WebAssembly, server-requested circuit pause (handy for deployments) and experimental components for AI agent interfaces (`Microsoft.AspNetCore.Components.AI`).

## EF Core 11

EF Core 11 requires .NET 11 (no .NET Framework, no .NET 10). On the menu:

- complex types and JSON columns on entities with TPT and TPC inheritance;
- `FullJoin` translated to `FULL JOIN`;
- `MaxByAsync` and `MinByAsync`:

```csharp
var blogWithMostPosts = await context.Blogs.MaxByAsync(b => b.Posts.Count());
```

- SQL Server 2025's approximate vector search (experimental): vector indexes through migrations (`HasVectorIndex`) and `VectorSearch(...).Take(5).WithApproximate()`;
- vector columns (`SqlVector<T>`) are **no longer loaded by default** when materializing entities, to avoid transferring hundreds of floats for nothing. An explicit projection still loads them;
- `JSON_CONTAINS` and JSON indexes on SQL Server, and cleaner SQL (pruned one-to-one joins, no-op casts removed);
- tooling: `dotnet ef database update InitialCreate --add` creates and applies a migration in one command, and `dotnet ef migrations remove --offline` works without a database connection.

## Before migrating: what to check

These are the changes that can surprise you during an upgrade:

1. **Minimum hardware**: x86-64-v2, and LSE on Windows Arm64.
2. **Conversions between `decimal`, `double` and `BigInteger`** are now correctly rounded. The same computation can produce different last digits, and there's no switch to restore the old behavior. Microsoft's example: converting the `double` literal `1.23` to `decimal` now keeps the exact binary value instead of producing `1.23`. Use a `1.23m` literal when you mean a decimal.
3. **ZIP**: corrupted archives now throw an `InvalidDataException` (CRC32 validation).
4. **`DeflateStream` and `GZipStream`** always write a header and a footer, even with no data: an empty stream is no longer empty.
5. **EF Core**: vector columns are no longer in entity `SELECT` statements.
6. **OpenAPI**: generated documents move to 3.2.
7. **Runtime async** in the framework libraries: if you notice a behavior difference (exception stacks, `AsyncLocal` flow), keep it in mind as a lead.
8. **iOS and tvOS**: advisory file locking is off by default, so `FileShare` is no longer enforced there.

## My takeaways

If I had to keep only five things:

1. **Runtime async**: a deep change with nothing to rewrite, readable stack traces and lighter async code.
2. **C# 15 unions** supported end to end, from the language to System.Text.Json, ASP.NET Core and OpenAPI.
3. **The NativeAOT CLI and the MSBuild server on by default**: seconds saved dozens of times a day.
4. **The `Process` APIs**: finally a simple, clean way to run a program and read its output.
5. **The in-process crash report** on Linux: precious when the machine that crashes is on the other side of the country (or of the Atlantic).

I'll start with a test branch on an existing service to measure runtime async, and with a search for `double` → `decimal` conversions in the code.

## Sources

- [What's new in .NET 11](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-11/overview)
- [What's new in the .NET 11 runtime](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-11/runtime)
- [What's new in the .NET 11 libraries](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-11/libraries)
- [What's new in the SDK for .NET 11](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-11/sdk)
- [What's new in ASP.NET Core in .NET 11](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-11)
- [What's new in EF Core 11](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-11.0/whatsnew)
