# 检索与维护工程知识

## 用户目标

Agent 和维护者在开始工作前，要找到以前开发中积累的经验：测量结论、根因、踩过的坑和做过的取舍，并在经验过时时改写或删掉它。

Memory 只保存可复用的经验，Issue 只保存还要处理的问题，Spec 声明目标、行为与约束。三者不复制同一事实，历史由 Git 保存。

## Nowledge Mem {#nmem}

在 `concord.config.ts` 中指定 `memory: { provider: "nmem", service: "team", spaceId: "engineering", projectLabel: "concord" }`。省略或指定 `{ provider: "local" }` 时使用下文的本地流程。拒绝数组和混用字段。切换不迁移、不双写、不回退。

仅在可信项目上，由启动 CLI 或工作台的用户在本机设置环境变量。root 为真实项目根目录，apiUrl 为已授权的 HTTPS 服务或本机回环 HTTP 地址。仓库不能选择可执行程序、地址或凭据。

```sh
export CONCORD_NMEM='{"root":"/work/app","service":"team","spaceId":"engineering","projectLabel":"concord","apiUrl":"https://mem.example.org"}'
concord memory search "token"
concord memory show 00000000-0000-4000-8000-000000000001
concord issue link retry --role root-cause nmem:team:engineering:00000000-0000-4000-8000-000000000001
```

工作台没有独立用户认证。启用 nmem 后，仅向获准读取该项目记忆的用户开放工作台。

CLI 和工作台只在显式查询或关联时调用本机 nmem。搜索固定 Space ID 和项目标签，按相关性最多返回十条。按 ID 读取固定 Space ID。逐条验证 Space、标签与身份，任一不符、授权不匹配、CLI 不可用、超时或响应异常时整次失败。标签只筛选，权限由服务控制。只发送查询或 ID，不发送项目正文，不持久化查询结果。

使用 nmem 原生工具在同一 Space 下带项目标签维护记录。全量 list、new memory 和 memory link 报能力不支持。旧文件仍可直接维护，仍参与离线检查。新关联在写入前核实归属并复核配置。切回 local 或更换 Space 后仍保留旧引用。check 只校验格式，trace 标记远端存在性未验证，解绑和关闭只操作本地关系。

## 本地模式的起始状态

- 项目已经初始化，Memory 位于仓库的 `memory/` 目录。

## 完整路径

新增命令的示例为预期输出。

1. 列出全部 Memory。 {#index}

   ```sh
   concord --json list memory
   ```

   ```json
   {"operation":"list","documents":[{"path":"memory/sku-merge.md","title":"按 SKU 合并购物车条目","digest":"sha256:28951a..."}]}
   ```

2. 按关键词检索。 {#recall}

   ```sh
   concord memory search "sku 合并"
   ```

   ```text
   memory search
   memory/sku-merge.md — 按 SKU 合并购物车条目
     同一 SKU 的条目在写入前合并，数量累加。
   ```

   查询按空白拆成词项。每个词项不区分大小写地匹配标题或正文，全部词项都命中的记录才返回，词项顺序不影响结果。人读输出列出标题和含首个命中词项的正文片段。`--json` 返回完整正文与 `digest`。`issue search` 使用同一规则。

3. 新建记录。 {#add}

   ```sh
   concord new memory sku-merge
   ```

   命令按模板创建 `memory/sku-merge.md`。也可以直接创建该文件，正文以唯一的一级标题开头。

4. 修改正文与 frontmatter。 {#edit}

   直接编辑 `memory/sku-merge.md`。字段与取值见[文档与标记格式](../format.md#memory)。

5. 经验过时就改写或删除。 {#lifecycle}

   直接改写正文，或删除文件；以前的内容从 Git 历史查。`memory link <m> <spec>` 增加一条 `supports` 关系，等同于直接编辑 frontmatter。

## 结果

`list memory` 与 `memory search` 只读，不写文件。`memory search` 返回记录原文与摘要。

`check` 校验每条 Memory 的 `supports` 指向存在的 Spec 或锚点。

| 错误 | 触发条件 |
| --- | --- |
| `InvalidInput` | 查询为空：`recall/search query must be non-empty` |
| 具名拒绝 | 短选择器匹配多条记录，需要改用完整路径 |

在本地模式下，`list memory` 与 `memory search` 核对 `memory/` 的完整记录集合。其中有坏记录或未完成的写入时，查询失败，不返回部分结果。搜索按[检索架构](../../local-data-engine/architecture.md#knowledge-search)复用已核验且来源身份未变化的记录，并由 HawDB 查询全部命中。

## 规则

- 不维护 `INDEX.md` 一类的人工索引；检索用 `memory search`，列表由 `list memory` 派生。
- 反向关系不写进 Memory，由 trace 派生。
- 本地模式的 `memory search` 是确定性的文本匹配，不调用模型或远端服务，不做向量或语义检索。
- 按完整路径读取时，只检查目标记录。按短选择器读取时，先读取全部候选，唯一匹配才返回。集合不完整或有歧义时拒绝，这样不会漏看一个解码失败的同名记录。

`init` 生成的 `AGENTS.md` 区块与随包 skill 都把 Agent 引到这些命令。

## Spec 来源

- 读取范围与失败边界：[架构](../architecture.md#操作依赖)
- Memory 的字段：[文档与标记格式](../format.md#memory)
