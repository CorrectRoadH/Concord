# Concord

**守住 AI 时代 SDLC 的意图层：人审阅 Spec，Agent 按 Spec 实现，各层专业工具分工证明与护栏。**

[English](README.md) · 简体中文

Concord 是面向开发者和 coding agent 的本地 Spec 驱动开发（SDD）工具，提供 CLI 与 Web 工作台。它把可读的 Spec、术语表、项目品味和源码双向映射全部保存为 Git 中的普通文件，不依赖云服务、账号或模型 API。

Concord 不试图取代你的测试框架、Linter 或 Agent 编排器，而是守住其它工具通常不覆盖的一层：**让产品意图读得懂、跨会话不漂移，并与代码和测试保持清晰映射**。

![Concord AI 时代 SDLC 五层工具组合](docs/assets/concord-sdlc.zh-CN.svg)

## 解决什么问题

Coding agent 把写代码的成本大幅压低后，研发真正的瓶颈转移到了**人类审阅带宽**和**多 Agent 跨会话协作时的意图漂移**：

- **Spec 没人读得懂，审阅流于形式。** 满篇字段和边界清单的文档没人愿意细看，很快腐烂。Concord 要求 Feature 像上手教程一样写，Use Case 逐步展示操作与输出，行为页与 `architecture.md` 分离，并在 Web 工作台循环播放 `p5` 动画说明复杂过程。
- **AI 随意换词，每次会话推翻旧决定。** 新对话经常把同一概念换个叫法或改写既定取舍。Concord 用 `concepts.md` 锁定一词一义，用 `writing.md` 约束清晰表达，用 `taste.md` 沉淀跨功能品味，把过程与历史留在 `memory/`，让 `docs/` 始终只声明系统现在必须怎样。
- **AI 堆出大量脱离业务意图的测试。** Agent 容易按函数和分支狂补单测，却说不清哪条用户旅程被守护。Concord 让代码和测试用源码标记指向 Use Case（`@concord-implements`、`@use-case`），自动推导反向映射与关系缺口。
- **结构对齐不等于行为正确。** `concord check` 通过只说明文档、术语和声明关系完整，不能替代真实功能验证，也拦不住满篇 mock 或固定等待的脆弱测试。因此 Concord 天生面向与专业验证和 Lint 工具正交组合。

## 在完整 SDLC 中的工具组合

可以把 AI 时代的开发流程拆成五个正交层次。Concord 负责最顶层的意图与领域语言，其余各层按需组合各自最强的专业工具：

| 层次 | 回答的核心问题 | 推荐工具与做法 |
| --- | --- | --- |
| **1. 意图与领域语言层** | 系统现在要做什么？词怎么叫？人怎么高效审阅？ | **Concord**（Feature、Use Case、`concepts.md`、`taste.md`、`writing.md`、双向追踪与带 `p5` 的 Web 工作台）+ 写前访谈对齐（如 `grill-me`）+ 高密度变更简报（`ketchup`） |
| **2. 可执行验证层** | 真实实现是否遵守承诺？边界和并发会不会破？ | 常规路径与交互：**Vitest**、**Playwright**；复杂状态机、缓存、解析器或增量逻辑：**TanStack Oracles**（独立参考模型 + `oracle-gaps` 变异缺口核查）；并发协议与不变量：**TLA+ / TLC**；公开接口：**OpenAPI** 与强类型 |
| **3. 结构化硬护栏层（Lint 与类型）** | 怎样用毫秒级机械检查挡住假测试、漂移和重复犯错？ | Spec 与术语 Lint（`concord check`）、各语言主力 Linter、测试反作弊 Lint（**Landmines**、`@tanstack/eslint-plugin-oracles` 与 `noInlineConfig`）、跨语言自定义 AST 规则（**ast-grep**）与类型检查 |
| **4. 编排执行与工程纪律层** | 怎样让多个 Agent 安全并行、远端跑重测试并实证评审？ | 多 Agent 终端调度（**herdr**）、远端隔离沙箱（**Crabbox**、**instabox**）、工作流 skill，以及实证工程思路（如 **pstack** 的 `arena` 竞争原型、`interrogate` 实证对抗评审、`blast-radius` 与反冗余清理） |
| **5. 度量与经验演进层** | 换模型、改 skill 或流程后有没有变好？同类错怎么根治？ | **NiceEval** 做可复现基准对比，仓库 `memory/` 沉淀测量结论与根因，并用复盘纠偏闭环（如 `pstack correct`、`benchmark-checklist`）把反复出现的教训沉到类型与 Lint |

### 多语言 Lint 硬护栏

只写在 `AGENTS.md` 里的文字约束，在上下文变长后很容易被遗忘或绕过。当你第二次纠正 Agent 的同类错误时，应按优先级把教训压成机械检查：**架构与类型 > Lint 与静态检查 > CI 与测试 > Skill 与提示词 > 文档**。

Oxlint 覆盖 JS/TS 生态（`.js`、`.ts`、`.jsx`、`.tsx` 及 `.vue`/`.svelte`/`.astro` 的 `<script>` 块）。多语言仓库按“各语言原生快 Linter + 跨语言自定义 AST 规则”组合最稳妥：

| 范围 | 推荐工具 | 针对 Coding Agent 最有用的硬护栏 |
| --- | --- | --- |
| **JS / TS** | **Oxlint**（+ **Landmines**） | 毫秒级执行；通过兼容 ESLint 的 `jsPlugins` 拦截条件断言、固定等待、测试替身滥用和超大模块；需要配置级 `noInlineConfig` 时可对 `*.oracle.ts` 局部补一层 ESLint |
| **Go** | **`golangci-lint`** | `errcheck`、`staticcheck`、`bodyclose`、`exhaustive`、`depguard`（锁包依赖边界）与 `forbidigo`（禁危险调用，例如测试里禁 `time.Sleep`） |
| **Rust** | **`clippy`**（`-D warnings`） | 显式禁止 `unwrap_used`、`expect_used`、`panic` 和 `todo`，防止 Agent 偷懒留崩溃路径 |
| **Python** | **`ruff`** + 类型检查 | Rust 实现、毫秒级覆盖 flake8、bugbear、bandit 与 import 规范，搭配 `pyright` 或 `ty` |
| **跨语言自定义规则** | **`ast-grep`（`sg`）** | 基于 tree-sitter 的多语言 AST 规则，声明式 YAML 自带 `sg test` 用例，适合 Agent 自己在 TS、Go、Rust、Python、SQL、YAML 上沉淀项目专属护栏 |
| **Spec 与文档** | **`concord check`** | 语言无关，统一检查文档结构、术语旧写法、写作规则与源码关联 |

### 按风险分级渐进启用

不要让维护流程的成本盖过业务本身。按项目阶段和模块风险逐级叠加即可：

| 级别 | 适用范围 | 建议启用的组合 |
| --- | --- | --- |
| **L1 探索原型期** | 方向未定的新想法与验证原型 | 轻量访谈对齐（或竞争原型对比）+ 最小可运行测试 + 基础类型与语言 Lint |
| **L2 常规演进期** | 持续迭代的应用与服务主体（约 80% 常规代码） | **Concord** 核心（Feature / Use Case、`concepts.md`、`taste.md`、`concord check`）+ Vitest/Playwright + Landmines / 原生 Lint / `ast-grep` + 并行 Agent 工作流 |
| **L3 高风险核心域** | 约 10%–20% 关键核心模块（账本、结算、并发协调、存储同步引擎、解析器） | 在 L2 基础上叠加 **TanStack Oracles**（`oracle-gaps`）检验复杂实现、用 **TLA+** 验证并发不变量，并配合实证对抗评审（`interrogate` / `blast-radius`） |

## 开发流程：Spec 先于实现

Concord 让 Spec 成为软件行为的唯一事实来源。项目的语言、包管理器和测试运行器均由项目自己决定。

1. **读懂现有意图。** 从相关 Feature、Use Case 和 `taste.md` 出发，沿着已有映射查看代码与测试。
2. **先在 Spec 中写清并审阅变化。** 写明用户做什么、看到什么、如何验收，先定下待决取舍再动代码。
3. **实现并给出证据。** 用源码标记把代码和测试关联到 Use Case；若实现中目标行为有变，先改 Spec 再继续。
4. **联合验证与验收。** 运行 `concord check`、Linter 和项目测试，把 Spec 差异、实现和实测结果放在一起审阅；关联有效本身不代表行为正确。

不同改动有不同的起点：

| 改动 | 怎样推进 |
| --- | --- |
| 新增或改变行为 | 先更新 Feature 与 Use Case，再[更新实现与测试](docs/feature/local-sdlc/use-case/evolve-existing-spec.md) |
| 实现违反 Spec 的缺陷 | 保留目标行为，先补失败的回归测试，再修复并核验（见[用项目自己的工具验证改动](docs/feature/local-sdlc/use-case/validate-change-with-project-tools.md)） |
| 保持行为不变的重构 | 保持行为页稳定；[更新 `architecture.md` 并验证既有行为](docs/feature/local-sdlc/use-case/refactor-preserving-behavior.md) |

修改某条 Use Case 后，可以直接从源码反查受影响的代码、测试和未关联缺口：

```sh
concord --fresh trace show docs/feature/greeting/use-case/greet-name.md
concord --fresh trace gaps
```

详见[关系缺口](docs/feature/local-sdlc/use-case/inspect-relationship-gaps.md)与[追踪和审阅](docs/feature/local-sdlc/use-case/review-traceability.md)。

## 安装

在 Linux x64 或 Apple Silicon macOS 上一条命令安装（只需要 Git，安装到用户目录）：

```sh
curl -fsSL https://github.com/CorrectRoadH/Concord/releases/latest/download/install.sh | sh
concord --help
```

也可以用 Homebrew 或 Nix 安装：

```sh
# Homebrew（Linux / Apple Silicon macOS）
brew install CorrectRoadH/tap/concord

# Nix（Linux）
nix profile install 'git+https://github.com/CorrectRoadH/homebrew-tap?ref=main#concord'
```

Concord 提供内嵌 Bun 与 ripgrep 的自包含编译 CLI，支持 glibc 2.39 及以上的 Linux x64（Ubuntu 24.04 及更新）与 macOS 15 及以上的 Apple Silicon macOS，不支持 Windows。

## 快速上手

在已有 Git 仓库中初始化 Concord，并创建第一个 Feature 与 Use Case：

```sh
concord init
concord new feature greeting --title "Greeting" --pages use-case
concord new use-case greet-name --feature greeting --title "Greet a name"
```

Concord 默认发现 `src/`、`test/` 与 `tests/`，`concord.config.ts` 可以省略。目录结构不同时传入 `--source-root`、`--test-root` 或 `--docs-only`。

在实现声明和测试文件中加上源码标记，让 Concord 自动推导反向关系：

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

运行检查并打开本地 Web 工作台：

```sh
concord doctor
concord check
concord show greeting
concord view
```

`concord view` 默认监听 `127.0.0.1:4317`，可在一个界面里浏览和编辑文档、`p5` 动画、代码与测试关系、Issue、Memory、反馈、术语表和 Git 差异。服务没有身份验证，只在可信网络中传 `--host 0.0.0.0`。

## 仓库里的核心文件

全部内容都是 Git 普通文件，文件路径与一级标题决定身份和种类（精确字段见[文档模型](docs/document-model.md)）：

| 路径 | 用途 |
| --- | --- |
| `docs/feature/<f>/README.md`、`use-case/<u>.md` | 功能上手教程、带 `{#step-id}` 锚点的用户旅程与行为规则 |
| `docs/feature/<f>/cli.md`、`api.md`、`library.md`、`format.md`、`ui.md`、`performance.md` | 命令、接口、文件格式、界面交互与性能预算 |
| `docs/feature/<f>/architecture.md`、`data-model.md`、`docs/architecture.md` | 技术架构与模块边界；行为不变的重构只改这些页 |
| `docs/taste.md`、`docs/**/concepts.md`、`docs/**/writing.md` | 跨功能品味、一词一义术语表（含旧写法拦截）与写作规则 |
| `docs/roadmap/<r>/`、`docs/design/<d>.md` | 尚未采用的方向与待决取舍（定稿写入 Spec 后删除） |
| `docs/issues/<i>.md`、`memory/<m>.md` | 待处理问题（`concord issue close` 原子关闭）与可复用的开发经验 |
| `AGENTS.md`、`concord.config.ts` | Agent 指引区块与可选的目录配置 |

## 与 Agent 协作

运行 `concord init`（或 `concord skills install`）后会安装四个对应流程的 skill（Claude Code 用 `/concord-spec`，Codex 用 `$concord-spec`）：

| skill | 做什么 |
| --- | --- |
| `concord-spec` | 把需求写成 Feature 与 Use Case，定下待决问题 |
| `concord-implement` | 照着 Spec 实现并关联代码与测试；Spec 缺失时带证据停下 |
| `concord-review` | 对照 Spec 与实际运行结果验收改动 |
| `concord-fix` | 按缺陷流程补回归测试、修复、核验并关闭 Issue |

无需初始化仓库，Agent 也可以直接读取随包附带的指引：

```sh
concord --skill
concord --skill document
concord --skill code
concord --skill test
concord --skill memory
```

用 `concord <command> --help` 查精确参数，用 `--json` 获取结构化输出，用 `--root <dir>` 指定其它 worktree。

## 深入使用

| 想做的事 | 阅读入口 |
| --- | --- |
| 理解工作流与事实归属 | [文档模型](docs/document-model.md) · [架构](docs/architecture.md) · [品味](docs/taste.md) · [Agent 工作流](skills/concord/SKILL.md) |
| 查阅命令与输出 | [CLI](docs/feature/local-sdlc/cli.md) |
| 标注文件、函数和代码段 | [代码指引](skills/concord/references/code.md) |
| 运行测试与核验修复 | [测试指引](skills/concord/references/test.md) · [项目测试接入边界](docs/feature/local-sdlc/README.md#测试的边界) |
| 记录可复用的知识 | [Memory 指引](skills/concord/references/memory.md) |
| 将 GitHub、Linear 反馈与本地 Issue 一起查看 | [反馈命令](docs/feature/feedback/cli.md) |
| 浏览全部产品 Spec 或参与开发 | [文档目录](docs/README.md) · [工程指南](docs/engineering/self-hosting/README.md) |

链接中的详细指引与 Spec 以中文为主。中英文两份 README 提供对应的定位介绍、工具组合说明与入门流程。
