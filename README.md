# Concord

**Own the intent layer of an AI-era SDLC: people review the Spec, agents implement it, and specialist tools prove and guard the result.**

English · [简体中文](README.zh-CN.md)

Concord is a local, spec-driven development (SDD) CLI and web workspace for developers and coding agents. It stores readable Specs, terminology, taste, and source-derived intent maps as plain Git files. No account, model API, or cloud service is required.

Concord does not replace your test runner, linter, or agent orchestrator. It owns the layer other tools leave open: **making product intent readable, consistent across sessions, and traceable to code and tests**.

![Concord Composable AI-Era SDLC Stack](docs/assets/concord-sdlc.svg)

## The problem Concord solves

Coding agents make writing code cheap. The real bottlenecks move to **human review bandwidth** and **intent drift across parallel agents and sessions**:

- **Specs nobody reads.** A dry dump of fields and edge cases goes unreviewed and rots. Concord formats Features as tutorials, writes Use Cases step by step, separates behavior from `architecture.md`, and plays `p5` animations in the web workspace.
- **AI that renames concepts and overturns decisions.** Fresh sessions invent new words or re-decide settled tradeoffs. Concord locks one term per concept in `concepts.md`, enforces `writing.md`, keeps shared rules in `taste.md`, and puts history in `memory/`.
- **Piles of tests disconnected from user intent.** Agents happily generate branch tests for every function without showing which user journey they guard. Concord connects code and tests to Use Cases via source annotations (`@concord-implements`, `@use-case`) and derives reverse links and relationship gaps automatically.
- **Structural links alone do not prove correctness.** A passing `concord check` guarantees that docs, terms, and links agree—not that the implementation is bug-free or that a test avoids mocks and fixed sleeps. That is why Concord is built to compose with dedicated verification and lint tools.

## The composable SDLC stack

Concord acts as Layer 1 in a five-layer, orthogonal SDLC stack. Each layer solves a distinct trust problem using the strongest tool for that job:

| Layer | Core question | Recommended tools & practices |
| --- | --- | --- |
| **1. Intent & Domain Language** | What must the system do now, what are concepts called, and how do people review changes? | **Concord** (Features, Use Cases, `concepts.md`, `taste.md`, `writing.md`, traceability, web workspace with `p5`) + pre-spec alignment interviews (such as `grill-me`) and concise review briefs (`ketchup`) |
| **2. Executable Verification** | Does the real code honor its promises across journeys, edge cases, and concurrency? | Routine flows: **Vitest**, **Playwright**. Complex state machines, caches, parsers, or incremental logic: **TanStack Oracles** (independent reference models + `oracle-gaps` mutation checks). Concurrent protocols and invariants: **TLA+ / TLC**. Public interfaces: **OpenAPI** and strict types |
| **3. Structural Guardrails (Lint & Types)** | How do we mechanically block fake tests, drift, and repeated agent mistakes in milliseconds? | Spec & term lint (`concord check`), language-native linters, test-hygiene linters (**Landmines**, `@tanstack/eslint-plugin-oracles` with `noInlineConfig`), and cross-language AST rules (**ast-grep**) |
| **4. Execution & Engineering Discipline** | How do parallel agents work safely, offload heavy suites, and challenge diffs? | Parallel agent runners (**herdr**), remote test sandboxes (**Crabbox**, **instabox**), workflow skills, and empirical engineering practices (such as **pstack**'s `arena` competing prototypes, `interrogate` proof-backed diff review, `blast-radius`, and anti-slop cleanup) |
| **5. Evaluation & Feedback** | Did changing models, skills, or rules actually improve outcomes, and how do we stop repeat bugs? | **NiceEval** for reproducible benchmarks, repository `memory/` for measured findings, and systematic correction loops (`pstack correct`, `benchmark-checklist`) that push repeat lessons down into types and lint |

### Multi-language lint guardrails

Prose rules in `AGENTS.md` fade as context grows. When you fix the same agent mistake twice, encode it in order: **architecture / types > lint > CI / tests > skills > prose**.

Oxlint covers JS/TS (`.js`, `.ts`, `.jsx`, `.tsx`, plus `<script>` blocks in `.vue`/`.svelte`/`.astro`). For multi-language repositories, combine fast native linters with a shared cross-language AST rule layer:

| Scope | Tool | High-value guardrails for coding agents |
| --- | --- | --- |
| **JS / TS** | **Oxlint** (+ **Landmines**) | Millisecond runs; ESLint-compatible `jsPlugins` catch conditional assertions, fixed sleeps, test-double abuse, and oversized modules; add scoped ESLint where config-level `noInlineConfig` is required |
| **Go** | **`golangci-lint`** | `errcheck`, `staticcheck`, `bodyclose`, `exhaustive`, `depguard` (package dependency boundaries), and `forbidigo` (ban risky calls such as `time.Sleep` in tests) |
| **Rust** | **`clippy`** (`-D warnings`) | Deny `unwrap_used`, `expect_used`, `panic`, and `todo` to prevent shortcut crash paths |
| **Python** | **`ruff`** + type checker | Fast Rust-based lint covering flake8, bugbear, bandit, and imports alongside `pyright` / `ty` |
| **Cross-language rules** | **`ast-grep` (`sg`)** | Tree-sitter AST lint in concise YAML with built-in `sg test`; lets agents author and test custom rules across TS, Go, Rust, Python, SQL, and YAML |
| **Specs & docs** | **`concord check`** | Language-agnostic validation for document structure, terminology, writing rules, and source links |

### Adopt progressively by risk

Avoid letting process overhead outweigh the software itself. Enable layers gradually:

| Level | Scope | What to enable |
| --- | --- | --- |
| **L1 Prototype** | Exploratory ideas and throwaway spikes | Quick requirement alignment (or competing prototypes) + minimal runnable test + base types and lint |
| **L2 Steady product** | Everyday application and service code (~80% of a repo) | **Concord** core (Feature / Use Case, `concepts.md`, `taste.md`, `concord check`) + Vitest/Playwright + Landmines / native lint / `ast-grep` + parallel agent workflows |
| **L3 Critical core** | High-stakes modules (~10%–20%: ledgers, settlement, distributed coordination, storage/sync engines, parsers) | Add **TanStack Oracles** (`oracle-gaps`) for stateful implementations, **TLA+** for concurrency invariants, and adversarial diff checks (`interrogate` / `blast-radius`) |

## How the workflow runs: Spec first

Concord keeps the Spec as the single source of truth for what the software must do. Your project chooses its own language, package manager, and test runner.

1. **Read current intent.** Start from the relevant Feature, Use Cases, and `taste.md`, then follow existing links to code and tests.
2. **Update and review the Spec first.** Describe what the user does, observes, and expects. Settle open design questions before writing code.
3. **Implement and prove.** Annotate code and tests with their Use Case. If behavior must change mid-task, update the Spec first.
4. **Verify and review together.** Run `concord check`, your linters, and your test suites. Review the Spec diff alongside implementation and real run evidence—valid links never replace execution proof.

Different changes start at different places:

| Change | How to proceed |
| --- | --- |
| New or changed behavior | Update the Feature and Use Cases first, then [implement and test them](docs/feature/local-sdlc/use-case/evolve-existing-spec.md) |
| Defect against the Spec | Keep intended behavior, add a failing regression test, then fix and verify ([details](docs/feature/local-sdlc/use-case/validate-change-with-project-tools.md)) |
| Behavior-preserving refactor | Keep behavior pages stable; [update `architecture.md` and verify existing behavior](docs/feature/local-sdlc/use-case/refactor-preserving-behavior.md) |

When a Use Case changes, trace the impacted code, tests, and unlinked gaps directly from source:

```sh
concord --fresh trace show docs/feature/greeting/use-case/greet-name.md
concord --fresh trace gaps
```

See [relationship gaps](docs/feature/local-sdlc/use-case/inspect-relationship-gaps.md) and [trace and review](docs/feature/local-sdlc/use-case/review-traceability.md).

## Install

Single-command install on Linux x64 or Apple Silicon macOS (requires only Git; installs to your home directory):

```sh
curl -fsSL https://github.com/CorrectRoadH/Concord/releases/latest/download/install.sh | sh
concord --help
```

Or install with Homebrew or Nix:

```sh
# Homebrew (Linux / Apple Silicon macOS)
brew install CorrectRoadH/tap/concord

# Nix (Linux)
nix profile install 'git+https://github.com/CorrectRoadH/homebrew-tap?ref=main#concord'
```

Concord ships as a self-contained compiled CLI with Bun and ripgrep embedded. It supports Linux x64 (glibc 2.39+, Ubuntu 24.04+) and Apple Silicon macOS 15+; Windows is not supported.

## Quick start

Initialize Concord in an existing Git repository and create your first Feature and Use Case:

```sh
concord init
concord new feature greeting --title "Greeting" --pages use-case
concord new use-case greet-name --feature greeting --title "Greet a name"
```

Concord discovers `src/`, `test/`, and `tests/` by default (`concord.config.ts` is optional). Pass `--source-root`, `--test-root`, or `--docs-only` when your layout differs.

Annotate the implementation and its test so Concord can derive reverse links:

```ts
// @concord-code
// @concord-implements docs/feature/greeting/use-case/greet-name.md
export function greet(name: string): string {
  return `Hello, ${name.trim() || 'world'}!`;
}
```

```ts
// @use-case docs/feature/greeting/use-case/greet-name.md
```

Run checks and launch the local web workspace:

```sh
concord doctor
concord check
concord show greeting
concord view
```

`concord view` listens on `127.0.0.1:4317` by default and renders docs, `p5` diagrams, source/test links, Issues, Memory, feedback, terminology, and Git diffs. It has no authentication; pass `--host 0.0.0.0` only on a trusted network.

## Repository layout

Every artifact is a plain Git file; directory paths and headings define identity (see the [document model](docs/document-model.md)):

| Path | Purpose |
| --- | --- |
| `docs/feature/<f>/README.md`, `use-case/<u>.md` | Product tutorial, user journeys with `{#step-id}` anchors, and behavior rules |
| `docs/feature/<f>/cli.md`, `api.md`, `library.md`, `format.md`, `ui.md`, `performance.md` | Public interfaces, file formats, UI interactions, and performance budgets |
| `docs/feature/<f>/architecture.md`, `data-model.md`, `docs/architecture.md` | Technical design and module boundaries; behavior-preserving refactors edit only these |
| `docs/taste.md`, `docs/**/concepts.md`, `docs/**/writing.md` | Cross-feature standards, single-name glossary with deprecated aliases, and enforced writing rules |
| `docs/roadmap/<r>/`, `docs/design/<d>.md` | Unadopted directions and open tradeoffs (deleted once decided and written into the Spec) |
| `docs/issues/<i>.md`, `memory/<m>.md` | Open work items (deleted on `concord issue close`) and reusable engineering findings |
| `AGENTS.md`, `concord.config.ts` | Agent guidance block and optional repository layout config |

## Work with coding agents

`concord init` (or `concord skills install`) installs four workflow skills (`/concord-spec` in Claude Code, `$concord-spec` in Codex):

| Skill | Role |
| --- | --- |
| `concord-spec` | Turn requirements into Features and Use Cases and settle open questions |
| `concord-implement` | Implement from the Spec and link code and tests; stop with evidence if the Spec falls short |
| `concord-review` | Accept changes against the Spec and real execution results |
| `concord-fix` | Add a failing regression test, fix the defect, verify, and close the Issue |

Agents can also inspect bundled instructions without initializing a repository:

```sh
concord --skill
concord --skill document
concord --skill code
concord --skill test
concord --skill memory
```

Use `concord <command> --help` for flags, `--json` for machine-readable output, and `--root <dir>` to target another worktree.

## Go further

| Task | Guide |
| --- | --- |
| Understand the workflow and data ownership | [Document model](docs/document-model.md) · [Architecture](docs/architecture.md) · [Taste](docs/taste.md) · [Agent workflow](skills/concord/SKILL.md) |
| Look up commands and outputs | [CLI](docs/feature/local-sdlc/cli.md) |
| Annotate files, functions, and code regions | [Code guide](skills/concord/references/code.md) |
| Run tests and verify fixes | [Test guide](skills/concord/references/test.md) · [Project test boundary](docs/feature/local-sdlc/README.md#测试的边界) |
| Record reusable knowledge | [Memory guide](skills/concord/references/memory.md) |
| View GitHub and Linear feedback alongside Issues | [Feedback commands](docs/feature/feedback/cli.md) |
| Explore all product Specs or contribute | [Documentation](docs/README.md) · [Engineering guide](docs/engineering/self-hosting/README.md) |

The linked detailed specs and guides are primarily in Chinese. Both README files cover the same overview, stack, and quick-start workflow.
