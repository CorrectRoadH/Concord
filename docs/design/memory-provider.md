# 多个 Issue 来源与单一 Memory 存储如何共存

一个团队同时跟进 GitHub 和 Linear 的问题，希望只去一个地方查找和维护工程经验。切换到 Nowledge Mem 后，旧 Issue 引用的根因仍需可辨认，离线检查也应可用。待决定的是远端 Memory 要承担哪些本地文档能力。

## 两种选择

- 保留本地 Markdown 为主，向 nmem 建检索副本。保留 Git 历史与完整关系检查，但要处理同步、删除和索引滞后，也无法让团队只维护 nmem。
- **建议按项目单选存储**。默认 local 保持现有行为。选 nmem 后只向该处检索，维护交给原生工具。代价是远端记录不随 Git 分发，也无法离线证明远端关系完整。

## 建议的配置与行为

沿用 [反馈连接](../feature/feedback/architecture.md) 的 `feedbackConnections` 数组。Local 始终可记录，GitHub 和 Linear 各自可配多个连接。新增可选的 `memory` 字段，以 `provider` 区分两种配置。数组和混用字段均报错。数量由各领域的配置结构表达，避免再维护一份注册表。

```ts
memory: { provider: "nmem", service: "team", spaceId: "engineering", projectLabel: "concord" }
```

- Issue 多源共存和并发抓取分开处理。保留按连接同步。若增加批量同步，从同一配置快照限并发读取。只纳入完整成功的连接，按配置顺序合并，按原有远端身份去重。
- 在写互斥下复核整份配置摘要，将所有成功连接的绑定与本地 Issue 合成一次 journal 发布，避免首次绑定互相覆盖。配置被外部改动、同一身份同版本内容冲突或不同对象争用同一路径时整批不发布，禁止按顺序覆盖。逐连接报告读取结果，共享一次发布结果，部分读取失败时整体退出非零，已发布项保留。关闭只处理本地 Issue，[远端写入](../feature/neutral-project-governance/use-case/mutate-remote-issue.md)仍需指定单个连接并单独授权。
- [Memory 操作](../feature/local-sdlc/use-case/recall-and-maintain-memory.md) 只路由到选中的存储。nmem 初期支持 search 和按 ID 读取。结果带来源、Space、ID，明确为相关性排序的有限命中。原生新增和编辑沿用同一 Space 与项目标签。全量 list、创建本地模板和修改 supports 返回能力不支持。CLI、Web 和 agent 指引保持一致。
- 只在用户本机信任该项目并明确启用远端查询后，由本机可信配置将 service 绑定到获准的 nmem 服务。仓库不能指定可执行程序、凭据或服务地址。search 固定 Space ID 与标签，show 固定 Space ID。标签只筛选项目，权限取决于 Space。两者均逐条核对返回的 space_id 和 labels，字段缺失或不符时拒绝整次结果。缺 CLI、超时、越界或响应异常均显式失败。查询词以参数传入，不经 shell，不上传仓库正文，不把返回内容写进 Git、日志或本地索引。
- 旧路径保留本地含义。即使选中 nmem，check 仍检查 Git 中已有的本地文件、supports 和入站引用。旧文件可直接编辑以修正或移除存量关系。trace 按引用类型展示来源。切换不复制、不删除、不双写，也不自动回退。
- 新增远端调查或根因引用时先验证项目范围，保存 provider、逻辑服务标识、Space ID 与记录 ID，避免把远端 ID 当路径。普通 check 和 trace 只离线校验远端引用结构，显式读取才验证远端存在性。当前为 local 或服务、Space 与本机批准的项目绑定不符时不发请求，旧引用保留为未验证，不阻断本地检查。失联不删除关系，远端存在性标为未验证。远端记录不声明指向本地 Issue 的入站关系，关闭仍只依赖完整的本地关系图。随 Issue 删除的远端引用只在本地清理。

## 验收问题

能否同时看到两个来源的同名 Issue，并在一方失败后安全重试？切换后，本地同名经验是否从搜索结果消失而旧引用仍保留？错误 Space、缺少标签、CLI 离线时是否拒绝返回结果？切回 local 后是否能在没有 nmem 的机器上完成本地检查？
