# Rattle, Blood and the rest: programming languages built for AI

*In December, back to back, Anthropic released Rattle, a language that proves code does what it promises down to machine code, and the OpenCode team released Blood, a language that ships with its own instructions for coding agents. It's no coincidence: a new family of languages is emerging, built for a world where AI writes most of the code.*

For decades, languages were designed for humans: readability, expressiveness, ergonomics. Now that coding agents write a growing share of the code, another question comes up: **what would a language look like if it were designed to be written by an AI, and read (or verified) by a human?**

Two releases from late December 2026 give two very different answers. I'll walk through them here, along with what they say about the trend and what I take away for my own work.

## Rattle: proving what the AI wrote

On December 17, Anthropic published [Rattle](https://github.com/anthropics/rattle) on GitHub, with no blog post or official announcement. The README describes it as "a Rust-like, dependently-typed language" with three goals:

- **correctness**: end-to-end verification of general-purpose programs, "all the way down to their executable's bytes running on the target processor";
- **fast compilation**: debug builds aimed at 10 times faster than Rust, and less than 100 ms from an edit to a binary in incremental mode;
- **fast binaries**: as expressive as Rust, suitable for systems programming, with a fully verified optimizing backend.

The link to AI is explicit. The README says it plainly: Anthropic believes formal verification is a critical technology for developing correct and secure software "when LLMs write most code". The language is designed so that increasingly capable models can help write the proofs for increasingly complex programs.

In practice, a function carries contracts (`requires`, `ensures`) written in AnTT, the proof system that ships with the language. Here's the README's example: an accessor with no bounds check, because every caller has to prove the index is valid.

```rust
#[total]
pub fn at(&self, index: usize) -> &T
    requires { index < length self.now }
    ensures { specs.IsAt self.now index result.now }
{
    unsafe { &*self.buffer.as_ptr().add(index) }
}
```

Contracts become proof obligations, then the compiler goes all the way down to an x86 Linux executable through verified backends, each of which has to prove it preserves the program's semantics. The repository contains the compiler, the AnTT proof system, a formal model of x86 processors and Linux processes, and some ambitious demos. The README cites, for example, a verified zlib said to run about 1.5 times as fast as libdeflate.

The warnings are worth reading too, and there are many:

- it's a **research preview**, "not maintained and not accepting contributions";
- the code isn't security audited, and both Rattle and AnTT have "known holes": not for production use;
- only x86-64 Linux without glibc is supported;
- the proof chain stops at a model of the processor and kernel that is tested, not proved, against the real hardware.

So Rattle isn't a tool for tomorrow morning. It's a statement: if AI writes the code, trust has to come from proof, not from review.

## Blood: a language for working with your agents

Five days later, on December 22, Anomaly, the company behind the OpenCode coding agent, released [Blood](https://github.com/anomalyco/blood) under the MIT license. The mood is completely different: the README calls it "a stupidly fast language for building anything", general-purpose, compiled to native code and WebAssembly.

Blood's README doesn't pitch it as a language "for AI". But everything about it is designed for working with agents. Instead of installing it by hand, the README even suggests pasting a prompt into your coding agent so it sets Blood up and reads its *skill*. The repository has a folder of "instructions for coding agents", with a "write this / not that" table and rules for getting things right on the first try.

On the language side, several choices help an agent as much as a human:

- **very fast feedback**: `blood check` reuses earlier results and `blood test` skips tests whose results can't have changed. On Blood's own 3.6 million lines, checking a one-line change takes about 0.2 seconds, according to the README;
- **explicit dependencies**: functions list the services they use, such as the file system or the clock, so tests can replace them;
- **memory checked at compile time**, with no garbage collector and no lifetime parameters;
- **structured concurrency** and deterministic tests;
- **a single tool**, `blood`, that builds, checks, tests, benchmarks, manages packages and provides a language server, with JSON output.

The README's example shows the idea well: a concurrency test made deterministic by providing a simulated implementation of tasks.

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

Blood is in pre-alpha, with no backward compatibility before 1.0, and doesn't take outside pull requests.

## Three ways to think about a language "for AI"

Rattle and Blood aren't alone. Looking at what has been published over the last few years, I see three families.

**1. Languages for programming LLMs.** The AI is a component you call, and the language structures that call: queries, typed outputs, orchestration. That's the territory of projects such as [LMQL](https://lmql.ai), [BAML](https://github.com/BoundaryML/baml) or, on the research side, Pel ([arXiv 2505.13453](https://arxiv.org/abs/2505.13453)), a language for orchestrating agents with a minimal grammar.

**2. Languages designed to be written by agents.** The AI is the author, and the language is optimized so it produces correct code on the first try and checks it quickly. That's Blood's family, along with a series of more experimental projects (the agentlanguages.dev directory lists several) and research work such as Quasar ([arXiv 2506.12202](https://arxiv.org/abs/2506.12202)). The same ideas keep coming back: one canonical way to write each thing, machine-readable diagnostics, explicit effects, fast and deterministic tests.

**3. Languages for verifying what the AI writes.** The AI produces the code and the proofs, and the compiler rejects anything that isn't proved. That's Rattle's path.

The last two families share an interesting trait: **both ship documentation written for agents**. Rattle provides two *skills* in the Agent Skills format for working with an AI model; Blood provides its own. A language's documentation now has two audiences.

## The training data paradox

There's an obvious objection: LLMs are good at the languages they've seen a lot of (Python, TypeScript, C#, Java), and a brand-new language by definition has no history in their training data. Why would an agent be better at Blood than at Rust?

These projects' answers are telling:

- **make up for it with context**: a well-written *skill*, a few rules and explicit idioms, loaded when the agent needs them;
- **make up for it with feedback**: if the compiler answers in 0.2 seconds with a precise diagnostic, the agent fixes its mistakes very quickly, even with no prior experience of the language;
- **make up for it with verification**: with Rattle, it doesn't matter whether the model knows the language well, since code that doesn't prove its contracts doesn't compile.

In other words, these languages bet less on what the model *knows* than on the quality of the **feedback loop** around it. That's exactly what I see every day with Claude Code.

## My takeaways

I'm not going to rewrite Maestro in Blood or prove my MQTT agents in Rattle: one is pre-alpha, the other an unmaintained research preview. But both say something important about developing with agents, and a good part of it already applies in .NET.

- **Verification becomes the center of gravity.** That's the idea behind my [software factory](https://adrientorris.github.io/ai/claude-software-factory.html): one agent builds, another verifies, and the factory has the right to fail. Rattle takes that logic all the way by building proof into the language. Meanwhile, solid tests and checkable acceptance criteria are our handmade version of `requires` and `ensures`.
- **The speed of the loop matters as much as the model.** An agent that waits two minutes for every build works badly. .NET 11's MSBuild server on by default and its NativeAOT CLI go in that direction.
- **Explicit dependencies make code testable by a machine.** Blood's "services" are what dependency injection and `TimeProvider` already give us. An agent writes much better tests when the clock and the file system are injectable.
- **Documentation for agents is a deliverable.** An up-to-date *skill* beats a wiki nobody reads, human or machine.

Will these languages take off? Probably not all of them, and likely not in their current form. But just as Rust made memory safety an expectation for every language, I'd bet their ideas, verified contracts, instant feedback loops and documentation for agents, will end up in the languages we already use.

## Sources

- [anthropics/rattle](https://github.com/anthropics/rattle): Rattle's README (Anthropic)
- [anomalyco/blood](https://github.com/anomalyco/blood): Blood's README (Anomaly), and [blood-lang.org](https://blood-lang.org)
- [Pel, A Programming Language for Orchestrating AI Agents](https://arxiv.org/abs/2505.13453), arXiv
- [Quasar: A Programming Language Specialized for LLM Code Actions](https://arxiv.org/abs/2506.12202), arXiv
