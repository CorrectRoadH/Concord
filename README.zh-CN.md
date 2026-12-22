# Concord

**以 Spec 驱动开发：人审阅意图，coding agent 负责实现与举证，每个真实问题交给最趁手的工具。**

[English](README.md) · 简体中文

![一句需求淹没在上万行生成代码里，随后每条需求连上代码和测试，漏测的那条变红](docs/assets/promo/concord.zh.webp)

Concord 是面向开发者和 coding agent 的本地 Spec 驱动开发（SDD）工具，提供 CLI 与 Web 工作台。它把可读的 Spec、术语表、项目品味和源码双向映射保存为 Git 中的普通文件，不需要云服务、账号或模型 API。

用 coding agent 做软件时，真正卡住我们的是一系列具体问题。Concord 专注解决“意图可读、术语一致、代码与测试可追踪”，并与专精的验证、Lint、并行执行和评测工具组合使用。

![用 Coding Agent 造软件遇到的问题、解决方式与工具组合](docs/assets/concord-sdlc.zh-CN.svg)

## 我们遇到了什么问题，用什么方式与工具解决

Coding agent 把写代码的速度拉高之后，实际反复撞上的主要是这六个问题：

| 遇到的问题 | 解决方式 | 使用的工具 |
| --- | --- | --- |
| **1. Spec 没人看懂，改需求找不到代码** | 把 Feature 写成上手教程，Use Case 逐步列出动作与输出，复杂过程配 `p5` 动画。行为页与 `architecture.md` 分离，从源码和测试标记推导反向映射与缺失项。 | **Concord**、Web 工作台（`p5`）、`concord trace`、`@concord-implements`、`@use-case` |
| **2. AI 随意换词，每次会话推翻旧决定** | 用 `concepts.md` 锁定一词一义，用 `writing.md` 拦截含糊词，用 `taste.md` 沉淀跨功能品味，过程留在 `memory/`。动笔前先访谈对齐，审阅时看高密度变更摘要。 | **Concord**、`concord check`、`grill-me`、`ketchup` |
| **3. 测试全绿，边界与并发依然出错** | 常规路径跑单测和浏览器测试。复杂状态机、缓存或解析器用独立参考模型对比真实实现并核查变异缺口；并发协议先做形式化模型检查。 | **Vitest**、**Playwright**、**TanStack Oracles**（`oracle-gaps`）、**TLA+ / TLC**、**OpenAPI** |
| **4. AI 写假绿测试，同类低级错反复犯** | 不再把注意事项越写越长地堆进 `AGENTS.md`，而是按 **架构与类型 > Lint > 测试 > Skill > 文档** 压成毫秒级机械检查，并堵死行内禁用后门。 | **Oxlint** + **Landmines**、`@tanstack/eslint-plugin-oracles`（`noInlineConfig`）、**`golangci-lint`**、**`clippy`**、**`ruff`**、**`ast-grep`** |
| **5. 多 Agent 并行互踩、产出补丁与套话** | 统一调度多 Agent 并把重测试挪到远端沙箱；遇到设计分歧先并发跑多路原型实测；diff 审查只保留跑得出来的真实反例，同时清理冗余注释与旧兼容分支。 | **herdr**、**Crabbox**、**instabox**、**pstack**（`arena`、`interrogate`、`blast-radius`、`no-comments`） |
| **6. 换模型或改流程后，分不清真假好坏** | 用固定任务集做可复现对比评测，核查性能基准真伪，在 `memory/` 留实测结论，并把高频纠偏反哺回 Lint、类型或 Spec。 | **NiceEval**、`memory/`、`pstack correct`、`benchmark-checklist` |

### 多语言项目怎么配 Lint 挡住反复犯错

只写在文档里的约束在上下文变长后总会被忘掉。快到每次编辑都能跑的机械 Lint，才是防止 Agent 反复踩同一个坑的有效办法。

Oxlint 覆盖 JS/TS 生态（`.js`、`.ts`、`.jsx`、`.tsx` 与 `.vue`/`.svelte`/`.astro` 的 `<script>` 块）。多语言仓库按“各语言原生快 Linter + 跨语言 AST 规则”组合最省心：

| 语言 / 范围 | 工具 | 挡住什么问题 |
| --- | --- | --- |
| **JS / TS** | **Oxlint**（+ **Landmines**） | 拦截条件断言、固定等待、测试替身滥用和超大模块；需要配置级 `noInlineConfig` 时可对 `*.oracle.ts` 局部补一层 ESLint |
| **Go** | **`golangci-lint`** | 防吞错（`errcheck`）、防资源泄漏（`bodyclose`）、锁包依赖边界（`depguard`）和禁危险调用，例如测试里禁 `time.Sleep`（`forbidigo`） |
| **Rust** | **`clippy`**（`-D warnings`） | 显式禁止 `unwrap_used`、`expect_used`、`panic` 和 `todo`，防止 Agent 偷懒留崩溃点 |
| **Python** | **`ruff`** + `pyright` / `ty` | Rust 实现、毫秒级覆盖常见缺陷、安全风险、import 规范与静态类型 |
| **跨语言自定义规则** | **`ast-grep`（`sg`）** | 用简洁 YAML 写项目专属 AST 规则并自带 `sg test`，覆盖 TS、Go、Rust、Python、SQL 和 YAML |
| **Spec 与文档** | **`concord check`** | 语言无关，统一检查术语旧写法、写作规则、断链与源码关联 |

### 按遇到的问题逐级加工具

不要让维护流程的成本盖过业务本身，只为真实痛点引入对应工具：

- **探索原型期**：轻量访谈对齐（或并发原型实测）+ 最小可运行测试 + 基础类型与语言 Lint。
- **常规演进期（约 80% 业务代码）**：加上 **Concord**（Feature、Use Case、`concepts.md`、`taste.md`、`concord check`）、Vitest / Playwright、**Landmines** / 原生 Lint / **`ast-grep`**，以及并行执行工具。
- **高风险核心域（约 10%–20%：账本、结算、并发协调、存储同步引擎、解析器）**：叠加 **TanStack Oracles**（`oracle-gaps`）、**TLA+** 并发模型检查，以及只认实证的对抗审查（`interrogate`、`blast-radius`）。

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

链接中的详细指引与 Spec 以中文为主。中英文两份 README 覆盖对应的问题拆解、工具组合与入门流程。

## 许可证

[MIT](LICENSE)。随包第三方组件保留各自的许可证，见[来源与第三方声明](docs/notices.md)。
