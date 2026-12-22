# 跨平台标签发版

## 实体所有权

源码标签、应用的包元数据、GitHub Release 中的归档与安装脚本由 CorrectRoadH/Concord 拥有。CorrectRoadH/homebrew-tap 拥有 Formula、Nix 表达式、recipe 标签，以及 Nix 渠道修补后的安装身份。

运行时协调遵循[可移植协调架构](../portable-coordination/architecture.md)：写入经由工作区服务的写互斥，恢复使用同一 journal 协议。HawDB 是可丢弃缓存。不支持不同协议的服务同时协调同一项目目录。

## 数据流

标签工作流从校验后的标签派生版本。原生任务在各自目标系统上下载并校验固定的官方 HawDB 动态库归档；各目标宿主按同一 commit 构建 Bun 可执行文件并组装候选归档，核验版本、原生产物身份与摘要。两个目标构建与同一标签 commit 的完整检查通过后创建源码 Release。

tap 定期或经通知发现新的公开发版，核验标签、归档与资产身份，生成 Formula 与 Nix recipe，提交并打 recipe 标签，创建同版本渠道完成记录。日常发现、验证与更新不依赖 LLM。

## 不变量

- 普通运行时不探测文件系统名称，不调用外部锁或磁盘工具；支持的协调限于同一主机与 PID 命名空间。
- Darwin 保留路径段的精确拼写，别名不能产生第二个 owner 身份。
- 只有 ESRCH 证明所拥有的 POSIX 进程组已结束。清理不确定时不能产生 green 证据。
- 发版与渠道同步共享精确的候选归档和 SHA-256；发版的字节就是构建产出的候选。自动化成功不表示已完成渠道安装后的验收。
- 版本不回退，已有身份不能被不同字节覆盖。
- 应用使用 `bin/concord` 内嵌的 Bun 运行时与归档内 ripgrep，不读取 `PATH` 中的 `node`、`bun` 或 `rg`；Linux 上的动态库解析不依赖 `LD_LIBRARY_PATH`。

## 错误

不支持的主机、不可用的文件系统原语、不安全的别名与清理不确定都是具名运行时失败。源码发版失败归源码工作流，Formula 与 Nix 失败归 tap 同步。任何失败都不转换为发版成功的声明。

## 发版产物与渠道 {#发布产物与渠道}

### 归档构成

每个目标一个 `concord-<version>-<target>.tar.gz`，目录结构见 [CLI](cli.md#发布资产)。归档由同一个 TypeScript 打包入口组装，步骤见[归档组装](../../engineering/build/architecture.md#归档组装)；本地构建与发版调用同一入口，摘要只针对最终归档。本表是各部分来源与校验的唯一定义。

| 部分 | 来源 |
| --- | --- |
| `runtime/rg` | 仓库根目录的 `runtime-deps.json` 唯一记录 ripgrep 版本与每个目标的官方发行资产（文件名与 SHA-256），按它校验后取出 `rg` 与许可证；Linux 使用官方静态链接的 musl 版本，不设 RPATH；macOS 的 `rg` 由 macOS 原生任务校验、ad-hoc 签名后随原生产物交给组装，签名后的摘要记在该任务的产物清单 |
| `runtime/lib/` | 仅 Linux：Ubuntu 24.04 构建环境中的 `libatomic.so.1` 与 `libstdc++.so.6`，以及检查发现的其它 glibc 之外的 `DT_NEEDED` 库 |
| `app/` 中的资源 | Concord 的 `LICENSE`、包元数据、锁文件、docs、skills、templates、Web、预览、p5 类型与 Herdr mod；不保留应用模块 JS 作为另一套执行入口 |
| `app/` 中的依赖 | 只有 `bin/concord` 运行时从 `app/` 按包名加载的外置工具：TypeScript 与 esbuild，连同它们按目标平台选择的可选原生包。按 `bun.lock` 冻结、`--ignore-scripts` 安装；已编进 `bin/concord` 的模块不再随包安装 |
| `app/` 中的原生库 | 该目标经身份校验的官方 HawDB C ABI 动态库，连同原样保留的官方 `manifest.json`、头文件、许可证与 `artifact.json` 安装收据，见[原生绑定复用](../../engineering/build/architecture.md#原生绑定复用) |
| `licenses/` | 固定 Bun 发行版及其内嵌组件、ripgrep、`runtime/lib/` 中的运行库与运行依赖的许可证文本 |
| `bin/concord` | 固定 Bun 以 `--compile --bytecode --format=esm` 生成的目标原生可执行文件，包含应用与固定角色入口 |

`bin/concord` 从真实可执行文件位置解析归档根，支持符号链接与含空格路径。应用从 `app/` 读取版本、资源和经校验的原生绑定；只能从该目录解析外置工具依赖，不能命中消费者 cwd 的同名包。内部角色由同一可执行文件分派，见[编译入口](../../engineering/build/architecture.md#编译入口)。

目标编译与组装在目标宿主完成：Ubuntu 24.04 使用 `bun-linux-x64-baseline`，macOS arm64 使用 `bun-darwin-arm64`。bytecode 不在不同宿主之间复用。所有目标绑定同一标签 commit/version 与 `.bun-version`；目标、实际 Bun 版本、CPU 配置和构建输入共同参与编译缓存身份。候选任务先完成字节变换和签名再压缩；汇总任务只验证并收集候选、生成 SHA256SUMS，不重编译候选。

依赖树允许内部相对 symlink，链接目标必须仍在安装树内且不能形成环；外部链接、绝对链接与特殊文件被拒绝。实现身份包含实际可执行文件、运行时身份、资源、工具依赖、元数据、锁与 native 字节；模式和运行时版本也参与身份缓存命中条件。安装使用标记不参与身份。

### Linux 运行库

Linux 归档以 glibc 2.39 为基线：ELF 只能依赖 glibc 自身的库（`libc`、`libm`、`libdl`、`libpthread`、`librt` 与解释器 `/lib64/ld-linux-x86-64.so.2`）和 `runtime/lib/` 中的库。只有依赖 glibc 之外随包库的动态 ELF 才设置指向 `runtime/lib/` 的 `$ORIGIN` 相对 RPATH；`runtime/lib/` 中依赖其它随包库的文件同样处理。仅依赖 glibc 自身库且没有逃逸路径的 ELF 保持原字节，不为它新增 RPATH；静态 ELF 不设置。可执行入口不设置 `LD_LIBRARY_PATH`。

组装后检查归档内全部 ELF：解释器、`DT_NEEDED` 全部可在 glibc 或 `runtime/lib/` 中解析、引用的 GLIBC 符号版本不高于 2.39、RPATH 不指向归档之外。任一不满足即组装失败。目标构建在 Ubuntu 24.04 上完成，见[从标签发版](use-case/release-from-tag.md#package)。

### macOS 签名

`bin/concord` 在 macOS 目标任务完成编译与所有字节变换后 ad-hoc 签名，保留 Bun 所需 entitlements。官方 HawDB 动态库保留官方已签名的字节，`runtime/rg` 在 macOS 任务 ad-hoc 签名；随后才生成归档与摘要，发布与安装不改写签名字节。组装阶段核验可执行文件、HawDB 动态库与 ripgrep 的签名。安装脚本用 `curl` 下载，不产生 `com.apple.quarantine`；Concord 不做公证，不支持浏览器下载的安装。

### 版本与身份

发版版本只从规范标签写入。应用的 `app/package.json` 写入 `version`，并以 `gitHead` 记录标签 commit，各目标应用从同一 commit 构建。版本、源码标签 commit、各归档的 SHA-256 和 recipe commit 构成发版映射，只有这些身份完全一致时，重跑才能继续中断的阶段。Repository 实现身份包含实际可执行文件、包元数据、依赖锁、资源、外置工具与实际 Bun 版本。

### Homebrew

Formula 按平台引用对应归档与 SHA-256：macOS 用 `darwin-arm64`，Linux 用 `linux-x64`。没有 `depends_on` 的 node、pnpm、bun 或 ripgrep，也不编译原生引擎。安装把归档内容放入 `libexec`，在 `bin` 链接 `libexec/bin/concord`。

Linux 上 Formula 同样保留原生字节：Bun 编译的可执行文件被改写 ELF 头或 RPATH 后会崩溃，Homebrew 的 ELF 重定位不能作用于归档文件。安装时压缩归档内全部 ELF（`bin/concord`、HawDB 动态库、`runtime/rg` 与 `runtime/lib/` 中的库），post-install 解压还原。

macOS 上 Formula 保留原生字节：HawDB 动态库使用可重定位的 `@rpath` 标识，Formula 声明 `preserve_rpath`。安装时压缩包内全部 Mach-O 文件（HawDB 动态库、`bin/concord` 与 `runtime/rg`），待 Homebrew 链接处理结束后在 post-install 解压还原原始字节，不重签、不改写。

### Nix

Nix 只支持 `x86_64-linux`。原始发版身份与渠道安装身份分开：

1. 表达式用 `fetchurl` 按 Release 中的 SHA-256 取 `linux-x64` 归档，recipe 构建先核对官方 `manifest.json`、安装收据与动态库字节一致。
2. recipe 构建阶段用 `autoPatchelfHook` 修补 HawDB 动态库、`runtime/rg` 与 `runtime/lib/` 中的库，运行库取自 flake.lock 固定的 nixpkgs，至少包含 glibc、GCC 运行库与 libatomic。有库无法解析时构建失败。`bin/concord` 只依赖 glibc，不交给 `autoPatchelfHook`，只把解释器设为 nixpkgs glibc 的动态加载器，不加 RPATH；添加 RPATH 会破坏 Bun 可执行文件。修补只改 ELF 的解释器与运行库路径，不改应用逻辑与依赖；修补后必须实跑编译程序以验证内嵌载荷仍可加载。
3. 修补后只更新安装收据 `artifact.json` 的 `binarySha256` 为修补后字节的 SHA-256；`format`、`target` 与 `upstreamManifestSha256` 保持原值，官方 `manifest.json` 原样保留作为来源证据。修补后的安装目录与这个收据构成 Nix 渠道的安装身份。

运行时的摘要检查不放宽：Nix 安装的动态库与其它渠道一样，必须与所在安装的收据一致。

### 安装脚本

安装脚本把每个版本解压到 `~/.local/share/concord/<version>/`，链接 `concord` 指向当前版本的 `bin/concord`：

1. 开始前用 `mkdir` 原子创建 `~/.local/share/concord/.install-lock` 作为安装锁，退出时删除。目录已存在说明另一次安装正在进行，以非零退出并给出锁的路径；确认没有安装在运行时由用户删除它后重试。同一安装根不并发安装。
2. 先在同一父目录的临时目录中下载、校验与解压，成功后 rename 为版本目录，并在其中写入 `.archive-sha256`。下载或校验失败只删除自己的临时目录。
3. 版本目录已存在时比对 `.archive-sha256`：相同则复用；不同或缺失则以非零退出，提示删除该目录后重试，不覆盖已有目录。
4. 新链接先写到临时名，再 rename 到目标位置。每次链接指向某个版本，都更新该版本的 `.activated` 时间。旧版本目录不被改写。
5. 清理只考虑同一父目录下的版本目录：跳过当前版本与使用中的版本，其余按 `.activated` 时间保留最近两个。删除前先把版本目录 rename 为同一父目录下的隐藏临时名，再检查其中的 `.in-use/`：仍有存活标记就 rename 回原名并跳过，否则删除临时目录。保留哪两个按扫描时读到的 `.activated` 与标记决定；扫描之后其它版本的标记变化不重新排序，只有正在删除的目标会在改名后再查一次标记。

从安装目录运行的工作区服务启动时在其安装根下创建 `.in-use/<pid>`，正常退出时删除；安装根不可写（例如 Nix store）时不写标记，这些目录也不归安装脚本清理。安装根已经不存在（正被清理改名）时，服务以具名错误拒绝启动，不在别处写标记。安装脚本用 `kill -0` 判断标记中的进程是否存活：存活即视为使用中，进程已不存在时删除该标记。PID 被复用时只会多保留一个版本。`.archive-sha256`、`.activated` 与 `.in-use/` 不属于[安装身份](../../engineering/code/architecture.md#基础服务)摘要的内容。安装脚本不向任何服务发信号。

### tap 同步

同步入口用受版本管理的 Formula/Nix 模板生成 recipe，模板与当前发行 recipe 分开。生成前核验标签、资产 SHA-256、归档内的版本与源码提交。生成成功后直接更新渠道；tap 不运行 Homebrew、Nix 安装测试或单独的渠道验证工作流。

渠道准备不改写当前可安装版本。新资产存在后同步候选，沿用 base SHA 与已有标签比较，原子更新 recipe 与 recipe 标签。失败保留当前 recipe 和不可变资产，不覆盖既有发版。

## 生命周期

### 归属

Concord 拥有源码校验、归档字节与源码 Release，tap 拥有包管理器元数据与渠道同步。工作区服务拥有写互斥与外部观察任务槽位；外部观察任务另行拥有分离的 POSIX 进程组与清理状态。

### 创建

标签事件校验版本并调度默认分支的 Release 工作流，构建时始终检出显式标签。默认分支拥有跨版本可复用的缓存作用域，源码身份仍由标签拥有。tap 只接受固定的公开仓库、规范标签与唯一匹配的资产。

### 运行

Linux 与 macOS 原生任务分别在 Ubuntu 24.04 与 Apple Silicon macOS 15 上下载并验证固定版本的官方 HawDB 动态库。官方清单绑定发行版本、引擎提交、目标、普通 C ABI、特性、宿主要求与全部成员摘要，当前产物要求 macOS 11.0 或 glibc 2.34；本机 Nix 构建的原生产物不进入归档。

各目标宿主在原生任务之后构建应用，使用本目标经核验的原生产物组装候选归档并核验版本与摘要，把候选作为不可变产物上传。汇总任务收集两个目标的候选并生成摘要清单，不重编译或改写候选。

发版任务依赖打包汇总与同一标签 commit 的完整检查，发布汇总任务提供的原始归档字节，见[从标签发版](use-case/release-from-tag.md#publish)。构建命令的非零退出直接阻止发版；没有额外解压运行归档的验证任务。

CI 按[检查入口](../../engineering/testing/README.md#检查入口)分片运行完整套件；性能比较按[性能测量](../../engineering/performance/README.md)单独执行。手动可移植检查必须断言真实的 HawDB 缓存未命中后命中，只回源不算通过。

### 复用

重试任务可以复用成功的不可变产物；commit、版本或资产摘要变化时不能复用。已有源码资产仅在摘要相同时复用，不覆盖不同字节。tap 版本与摘要一致时不下载归档；中断的渠道完成记录可由后续发现修复。

原生库按固定发行版本缓存；命中后仍校验字节与身份，不编译。HawDB 的编译与发布只由官方项目拥有。

失败任务最多自动重试一次，复用同一运行中已成功的任务与产物。后续定时发现可以重新尝试未完成的元数据同步；同步失败保留当前 recipe。

### 清理

工作区服务退出时收拢它拥有的进程：依次收到 TERM、有界宽限期与 KILL；观察不到进程组消失即为清理失败。CI 临时的候选归档与候选 recipe 属于 CI 机器的本地资源，每个任务结束后删除。

### 失败归属

运行时清理失败使命令成功不能作为证据。源码矩阵失败阻止源码 Release。tap 验证失败时源码 Release 的归档仍可由安装脚本安装，但 Homebrew 与 Nix 不更新。
