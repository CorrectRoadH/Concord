# 文档目录的实现

本页声明文档目录的归属与编辑期间合并检查的重试实现。可观察行为见 [README](README.md)与[编辑期间的合并检查](../documentation-quality/use-case/inspect-writing.md#编辑期间的合并检查)。

## 目录归属

Feature、Engineering 与 Roadmap 的 owner 是目录的 README，附页按最深的合法 owner 归属；嵌套 owner 截断祖先归属。顶层文档包只从物理目录派生，不建立注册表。Design 与 Issue 各是单个文件。

## 编辑期间的检查

公共 `check` 由工作区服务在[计算进程](../local-data-engine/architecture.md#computation-processes)中执行关系与写作检查：每次读取当前来源并校验摘要，内容未变的文件复用解析缓存。

检查期间若检测到正在进行的并发修改，重新读取来源后返回一致结论；中断的 `journal.json` 由服务在应答请求前恢复，检查不会遇到未完成的写入。
