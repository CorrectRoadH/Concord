# Concord

**Develop from specs: people review intent, coding agents build and prove it, and each real problem gets the right tool.**

English · [简体中文](README.zh-CN.md)

![One requirement is lost in thousands of generated lines, then every requirement links to its code and tests and the untested one turns red](docs/assets/promo/concord.en.webp)

Concord is a local spec-driven development (SDD) CLI and web workspace for developers and coding agents. It keeps readable Specs, terminology, project taste, and source-derived intent maps as plain Git files. No account, model API, or cloud service is required.

Building software with coding agents hits six concrete failure modes. Concord handles intent, terminology, and traceability, and pairs with specialist tools for the rest.

![Problems When Building with Coding Agents — Approaches & Tools](docs/assets/concord-sdlc.svg)

## What breaks — and how we solve each problem

Coding agents make generating code cheap. What breaks first is **human review bandwidth**, **cross-session consistency**, and **trusting that green tests mean working software**:

| Problem we hit | How we solve it | Tools we combine |
| --- | --- | --- |
| **1. Specs nobody reads; changes lose code links** | Write Features as tutorials, Use Cases step by step, and complex flows as `p5` animations. Separate behavior from `architecture.md`, and derive reverse links and gaps from source annotations. | **Concord**, Web workspace (`p5`), `concord trace`, `@concord-implements`, `@use-case` |
| **2. AI renames concepts and overturns settled decisions** | Lock one term per concept in `concepts.md`, ban vague words in `writing.md`, keep shared rules in `taste.md`, and move history to `memory/`. Interview before writing Specs and review concise briefs. | **Concord**, `concord check`, `grill-me`, `ketchup` |
| **3. Green tests still miss edge cases and race bugs** | Keep example tests for routine journeys. For complex state machines, caches, or parsers, compare real code against simple models and check mutation gaps. Model concurrent protocols formally before coding. | **Vitest**, **Playwright**, **TanStack Oracles** (`oracle-gaps`), **TLA+ / TLC**, **OpenAPI** |
| **4. Agents write fake tests and repeat the same mistakes** | Stop piling prose into `AGENTS.md`. Turn repeat corrections into millisecond checks in priority order: **types > lint > tests > skills > docs**, and block inline disable comments. | **Oxlint** + **Landmines**, `@tanstack/eslint-plugin-oracles` (`noInlineConfig`), **`golangci-lint`**, **`clippy`**, **`ruff`**, **`ast-grep`** |
| **5. Parallel agents collide, choke laptops, and ship slop** | Dispatch workers cleanly, move heavy test runs to remote sandboxes, run competing prototypes on open design questions, and keep only review findings backed by runnable proof. | **herdr**, **Crabbox**, **instabox**, **pstack** (`arena`, `interrogate`, `blast-radius`, `no-comments`) |
| **6. Hard to tell if changing models or workflows actually helps** | Measure real tasks with reproducible evals, audit benchmark numbers, retain root causes in `memory/`, and feed recurring mistakes back into lint and Specs. | **NiceEval**, `memory/`, `pstack correct`, `benchmark-checklist` |

### Why multi-language lint matters

Rules written only in prose fade as context windows fill up. Fast, mechanical lint turns hard-won lessons into immediate errors that agents cannot talk around.

Oxlint covers JS/TS (`.js`, `.ts`, `.jsx`, `.tsx`, plus `<script>` blocks in `.vue`/`.svelte`/`.astro`). Across multi-language repos, pair fast native linters with one shared AST rule tool:

| Language / Scope | Tool | What problem it blocks |
| --- | --- | --- |
| **JS / TS** | **Oxlint** (+ **Landmines**) | Conditional assertions, fixed sleeps, mock abuse, and oversized files; add scoped ESLint where config-level `noInlineConfig` is needed |
| **Go** | **`golangci-lint`** | Ignored errors (`errcheck`), leaked resources (`bodyclose`), broken package boundaries (`depguard`), and banned calls such as `time.Sleep` in tests (`forbidigo`) |
| **Rust** | **`clippy`** (`-D warnings`) | Shortcut crash paths by denying `unwrap_used`, `expect_used`, `panic`, and `todo` |
| **Python** | **`ruff`** + `pyright` / `ty` | Fast Rust-based lint for bugs, security footguns, imports, and static types |
| **Cross-language rules** | **`ast-grep` (`sg`)** | Project-specific AST rules in concise YAML with `sg test` across TS, Go, Rust, Python, SQL, and YAML |
| **Specs & docs** | **`concord check`** | Deprecated terms, vague wording, broken references, and unlinked specs in any language |

### Add tools only when the problem hurts

Process overhead should never outweigh the software itself. Adopt pieces gradually as the project grows:

- **Prototype / spike**: Quick alignment interview (or competing prototypes), minimal runnable test, and base types and lint.
- **Steady product (~80% of code)**: Add **Concord** (`concepts.md`, `taste.md`, `concord check`), Vitest/Playwright, **Landmines**, native lint, **`ast-grep`**, and parallel runners.
- **Critical core (~10%–20%: ledgers, settlement, sync engines, parsers)**: Add **TanStack Oracles** (`oracle-gaps`), **TLA+** for concurrency invariants, and proof-backed review (`interrogate`, `blast-radius`).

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

When a Use Case changes, trace impacted code, tests, and unlinked gaps directly from source:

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

The linked detailed specs and guides are primarily in Chinese. Both README files cover the same problems, tools, and quick-start workflow.

## License

[MIT](LICENSE). Bundled third-party components keep their own licenses; see [notices](docs/notices.md).
