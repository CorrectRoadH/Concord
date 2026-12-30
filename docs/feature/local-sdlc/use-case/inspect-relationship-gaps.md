# 检查 Spec 与 CLI 页面的实现和测试关系缺口

## 用户目标

维护者和 Agent 在修改功能前，要一次看到哪些 Feature、Use Case 和 CLI 页面还没有实现或测试关联，先补 Spec，再规划实现与验收。

## 起始状态

- 项目已有 Feature 与 Use Case，部分源码与测试带有 Concord 标记。

## 完整路径

1. 列出缺口。 {#list-gaps}

   ```sh
   concord --fresh --json trace gaps
   ```

   只看单个 Feature 或 Use Case 的缺口时，传入它的路径或短选择器，例如 `concord --fresh --json trace gaps cart`。

   ```json
   {
     "operation": "trace-gaps",
     "semantics": "missing-explicit-relationships-not-coverage",
     "limitations": ["Only documented CLI pages are discoverable; undocumented commands require a product-owned inventory."],
     "contracts": [{"path": "docs/feature/cart/use-case/add-item.md", "title": "加入商品", "missing": ["code"], "relationships": {"code": 0, "test": 1}}],
     "featureAnchors": [{"ref": "docs/feature/cart/README.md#reference-deletion"}],
     "cliPages": [{"path": "docs/feature/cart/cli.md", "feature": "docs/feature/cart/README.md", "title": "购物车", "missing": ["code", "test"], "relationships": {"code": 0, "test": 0}}],
     "unmarkedLists": []
   }
   ```

   不加 `--fresh` 且尚无快照时，先等待后台刷新建成快照再输出（[首次运行](../../local-data-engine/use-case/query-asynchronous-projections.md#first-run)）。

2. 对 `contracts` 中的条目，补实现标记（`missing` 含 `code`）或测试标记（`missing` 含 `test`）。 {#fill-contracts}

3. 对 `featureAnchors` 中的每一项，查看[性质声明](../format.md#feature-性质锚点)，用 `concord test marker --contract 'docs/feature/cart/README.md#reference-deletion'` 为验证这条性质的测试生成标记。 {#fill-feature-anchors}

4. 对 `cliPages` 中的条目，让实现或测试直接指向该页面或页面内的 anchor，例如 `// @concord-implements docs/feature/cart/cli.md#<标题 anchor>`。 {#fill-cli}

5. 先改 Feature、Use Case、CLI 页面或必要的 Design，再改代码与测试，然后重新运行 `trace gaps`、`check` 和项目自己的质量检查。 {#recheck}

## 结果

- `contracts` 与 `cliPages` 分开列出，每项用 `missing` 说明缺少的是 `code` 还是 `test`，用 `relationships` 给出现有数量。
- 即使整个 Feature 已有测试关联，仍逐条检查性质。只有有效测试直接指向该性质的 ID 或唯一别名才消除对应缺口。整页标记、其它标题、实现声明和退役测试都保留该缺口。
- Feature 的计数包含自身、附页与所属 Use Case。Use Case 只计自身。CLI 页面只计直接指向该页面或其 anchor 的关系，指向 Feature 的关系不算。
- `cliPages` 覆盖每个 Feature 中种类为 cli 的全部页面：单页 `cli.md`，或 `cli/` 目录中的每个页面，包括入口 `cli/README.md`。每个页面按实际文件分别判定与计数，`feature` 给出所属 Feature 的 README，按路径排序。
- 退役（`@status retired`）的测试不算测试关系。无效的 owner 或标记先由 `check` 的 finding 报告。
- `unmarkedLists` 列出 Use Case 中含未标记步骤的有序列表。
- 收集过原生测试清单时，另有 `unlinkedTests`，列出没有任何标记覆盖的原生用例，见[找出没有关联 Use Case 的测试](find-unlinked-tests.md)。

## 边界

- 结果只表示 Concord 没有观察到显式关系。它不是代码覆盖率或命令覆盖率，也不说明功能缺失或测试未执行。`semantics` 字段固定说明这一点。
- 只能审计已有的 cli 种类页面。没有页面的命令不会出现，需要由产品自己的命令清单或评审补上，`limitations` 字段说明这一点。

## Spec 来源

[本地 SDLC 闭环](../README.md)。关系由实现与测试源码中的标记拥有，本页不维护反向登记表。
