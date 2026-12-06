---
publish: true
title: "给 Rust Agent Harness 抄一套性能门禁：移植 DeepSeek Harness 内部评测与同硬件实测对照"
date: 2026-12-07
category: "Astrcodey"
tags:
  - AI 编程工具
  - 性能基准
  - Rust
  - SQLite
  - CI
description: "借鉴 DeepSeek Harness（MIT）的内部性能评测体系，在 AstrCode 中零新增 crate 落地 6 条后端用户路径赛道、子进程隔离 Peak RSS（Linux VmHWM）、确定性不变量门禁、17 机型跨机缩放报告与前端重连/渲染压测，并给出同硬件、同 2 核 AMD EPYC 7763 的客观实测对照与踩坑实录。"
---

## 为什么还要做一套「内部性能评测」

聊起 Coding Agent 的评测，多数人第一反应是 SWE-bench、Terminal-Bench 这类跑大模型的外部榜单。AstrCode 自己的 `astrcode-eval` 里其实早就有这套东西：能拉起内嵌 server 跑 TOML 任务集、从 event log 抽指标，也能对接官方 SWE-bench Docker 镜像逐例判分。

但模型能力榜单测不到另一类天天在退化、单测又很难抓住的问题：Harness 自己的工程性能。

比如一个会话聊到 200 轮、中间还夹着上百次 API 503 重试，重新打开要等多久；本地攒了 1,000 个跨项目会话，列出历史和搜一句话会不会把机器卡住；800 轮长历史里，每新走一步组装 LLM 请求有没有人不小心把 5,600 条消息深拷贝了一遍；工具一次吐出 5 MiB 编译日志，或者 SSE 断线重连瞬间灌进来 10 万条 delta、页面翻出近两千条工具行，前后端内存和延迟扛不扛得住。

之前 `astrcode-storage` 和 `astrcode-context` 里各放了几个 Criterion 微基准，它们适合盯着单个函数有没有变慢，但覆盖不到跨层链路，也没办法拿去回答「在 2015 年老笔记本或者云盘 VM 上跑起来大概什么体感」。

翻完 [DeepSeek Harness（`deepseek-ai/deepseek-harness`，MIT License）](https://github.com/deepseek-ai/deepseek-harness) 的源码后，我觉得它最值得直接抄的不是某个功能模块，而是仓库里那套 `benchmarks/` 内部性能评测体系。我把这套方法论、模型和主要赛道移植进了 `astrcode-eval`，接上了 GitHub Actions，也在同一款 `AMD EPYC 7763` 机型上把核数通过 `taskset -c 0,1` 锁到跟 DSH 一致的 2 核，拉了一轮 1,000 会话完整语料与 800 轮前置历史冷恢复的实测对照。这篇文章记录整套移植的取舍、踩出来的几个真实坑，以及对齐负载和核数后的客观数据。

## 一、DSH 内部评测里真正值钱的四块设计

看 DSH 的 `benchmarks/` 目录，它没有在「造更炫酷的评测框架」上花精力，而是把四个非常实际的工程问题想透了。

第一，**按用户感知路径组织赛道，不按包结构切片**。微基准测 `append_events` 每秒能写多少次，但用户关心的是「打开一个重会话要等多久」「搜一次历史要等多久」「在 800 轮历史后面续跑 20 轮工具调用会不会越来越慢」。每一条记录都绑定一个 `BenchmarkCase`，强制写明 `measures`（测什么）和 `affects`（影响哪个真实体验），免得过半年没人记得某个数字代表什么。

第二，**用真实会话的 22 分位分布合成语料**。多数人写压测习惯造 1,000 个一模一样的中等会话，结果一到线上就被那 1% 的超长会话打爆内存。DSH 统计了本地 1,650 个真实会话（主会话与子 Agent 合并，只保留计数与字节数，不含任何内容与路径），整理出从 `p10` 到 `p100` 的 22 个锚点：中位数只有 53 条事件、86 KiB，到了 `p99` 跳到 7,229 条事件、8.5 MiB，`p100` 直接干到 84,467 条事件、48.1 MiB。拿这套分布合成出来的语料，既零隐私风险，又能把长尾压力原样复现出来。

第三，**17 种机型跨机缩放与单文件交互式 `report.html`**。在 16 核高配开发机上测出 `5 ms` 意义有限，用户可能跑在低配云服务器或者老旧笔记本上。DSH 维护了一张 17 种常见机型的校准表（包含 PassMark 单核分、核数以及默认磁盘 4 KiB QD1 随机延迟，从 2015 年 SATA 笔记本到 AWS EBS gp3、Azure 托管盘、GitHub Runner 到 Apple M4/M5）。每个端点同时采集墙钟耗时和进程 CPU 时间，用 `1 - cpuMs / ms` 推算出存储等待占比，在零外链的单文件 `report.html` 里实时折算出 17 台机器的预期耗时，并把峰值 RSS 直接对照到 4 GB 和 8 GB 可用内存的压力表里。

第四，**不靠放宽预算掩盖抖动，而是把预算校准写进纪律**。参考机预期统一乘 `CI_TIME_SCALE = 2.0` 和 `PERFORMANCE_BUDGET_HEADROOM = 1.25` 换算成 CI 预算；共享 Runner 偶发邻居抢占时，CI 保持预算不变整套重跑一次，偶发抖动重跑能过，真退化两次必挂。

## 二、移植进 AstrCode：零新增 crate，六条后端赛道 + 前端重连与渲染压测

AstrCode 的 Rust workspace 有 8 层严格的依赖方向检查（`scripts/check-deps.py`）。`astrcode-eval` 本来就在最顶层的 L8，可以直接依赖 `astrcode-storage`、`astrcode-session-projection`、`astrcode-context` 和 `astrcode-session`，所以整个移植没有新加任何 crate，只在 `astrcode-storage` 里公开了一个 `FileSystemSessionRepository::with_storage_root(PathBuf)` 构造函数，让评测套件能在临时目录里直接驱动完整的生产级存储与 SQLite WAL/FTS5 索引。

整体结构如下：

```text
astrcode-eval --internal-bench [--bench-suite ...] [--bench-scale standard|full]
  │
  ├── 父协调进程（默认开启隔离子进程；--bench-in-process 可关）
  │     ├── 预置 session-corpus 语料（256 事件分块写入 + 每 32 会话轮转 repo）
  │     ├── 逐赛道派生冷子进程（--bench-worker-out / --bench-fixture-root）
  │     │     ├── 1. session-open       200 轮重会话冷/热/只读重放 + 20×100 重试链
  │     │     ├── 2. session-corpus     22 分位多项目语料：冷建库 / 稳态列表 / FTS5 / p50 & p99 Fork
  │     │     ├── 3. agent-continuation 800 轮零拷贝请求组装 / 800 轮冷恢复 + 20×8 续跑 / 800 步单轮 Compact / 16 子会话
  │     │     ├── 4. terminal-io        1 MiB & 5 MiB 输出 zstd 压缩落盘 + 首中尾 20 KiB 切片
  │     │     ├── 5. blob-io            1 MiB & 4 MiB 附件 SHA-256 去重读写 + 8×1 MiB Fork 复制
  │     │     └── 6. stream-reconnect   50,000 事件全量 replay vs 增量投影等价校验
  │     └── 汇总 results.jsonl + environment.json + 单文件交互式 report.html
  │
  └── 前端对照（frontend/scripts/）
        ├── conversation-performance.mjs  10,000 历史块下 4,000 delta 流式归并 + 100,000 delta 断线重连突发
        └── ui-render-performance.mjs     120 轮 × 1,920 工具行分页窗口与 React 静态标记渲染
```

除了 DSH 的四条核心后端赛道，我顺手补了两条紧贴 AstrCode 近期改动的新赛道：一条 `blob-io` 对应 DSH 的 `historical-image`，压测 `<session>/blobs/` 内容寻址附件存储和 fork 复制；一条 `stream-reconnect` 压测 `astrcode-session-projection` 在 50,000 条密集持久事件下的全量重放与逐条增量归并。两条新赛道的预算也按实测 Linux CI 中位数收紧到了 `30 / 88 / 150 ms` 与 `113 / 88 ms`，并全部纳入了校准自检单测（当前基线必过、退化 26% 必挂）。

前端这边沿用了仓库里已有的 `frontend/scripts/conversation-performance.mjs`（补齐 100,000 条突发重连与 `--enforce-budgets`），并新增 `frontend/scripts/ui-render-performance.mjs`，用真实 `conversationHistory.ts` 分页窗口（`MAX_TIMELINE_PAGES = 8`）、`getToolRenderer`、`ToolApprovalCard` 和 `react-dom/server` `renderToStaticMarkup` 压测 120 轮 × 1,920 条工具行的分页与 React 渲染耗时及堆增量。

CI 侧落了两条工作流：

- `.github/workflows/internal-benchmarks.yml` 在涉及核心 crate 或前端状态/渲染路径变更时随 PR / `main` 触发，每周日 UTC `02:17` 定时巡检；先单独 `cargo build --release -p astrcode-eval` 再跑基准，沿用 DSH 单次失败重试纪律，并在 `workflow_dispatch` 上支持切换 `--bench-scale full` 和 `cpu_pin`（通过 `taskset -c 0,1` 做 2 核同核数对照）。
- `.github/workflows/real-api-eval.yml` 照搬 DSH `.github/workflows/e2e.yml` 的防窃密模型（绝不用 `pull_request_target`、跳过 fork 和 `dependabot[bot]` PR、`baseUrl` 显式写死、密钥只注入评测步骤、受要求时 `preflight` 强校验防假绿），用于在夜间 UTC `00:17` 与手动触发时跑 `eval-tasks/` 真实 API 冒烟用例。

## 三、实跑过程中踩出来的四个真坑

代码编译通过只算走完一半，真正把这套基准拉到 GitHub `ubuntu-latest` 上跑通，连着暴露出了四个挺有意思的问题。

### 1. Peak RSS 连踩两层坑：从 `1,396.4 MB` 到 `373.5 MB`，再到真正的 `124.1 MB`

第一次把 `session-corpus --bench-scale full` 推到 `ubuntu-latest` 跑完，延迟数据挺好看：1,000 个未裁剪会话冷建 SQLite FTS5 不到一秒。结果往底下一看内存表，Peak RSS 写着 `1,396.4 MB`，差点以为索引代码写漏了内存。

第一层坑出在同进程串行预置：生成 1,000 个会话时，一个 `FileSystemSessionRepository` 从 `rank = 0` 一路写到 `rank = 999`。`FileSystemSessionRepository` 默认维护 64 槽热会话缓存，而 22 分位分布是按长度升序排的，写到最后缓存里正好滞留了 `p94` 到 `p100` 那批几十兆的尾部 `SessionReadModel`，再加上单次 `Vec<DurableEvent>` 直接装满 84,467 条事件，把预置阶段堆内存顶上了 1.3 GB。改成 256 事件分块写入、每 32 会话轮转 repo，并按赛道派生独立的 `astrcode-eval` 子进程（通过 `--bench-worker-out` / `--bench-fixture-root` 隔离子进程）后，水位立刻掉到了 `373.5 MB`。

本以为这就结束了，结果再仔细看 `scale=full` 的完整内存表时发现不对劲：跑在 `session-corpus` 之前的 `session-open` 是 `19.3 MB`，而排在 `session-corpus` 后面的 `agent-continuation`、`terminal-io`、`blob-io`、`stream-reconnect` 四个独立子进程，报出来的 Peak RSS **一字不差全是 `375.0 MB`（另一次运行里全是 `380.5 MB`）**。

排查后确认是 Linux 内核的一处经典行为：父协调进程在预置 1,000 个会话时自身 RSS 涨到了 `375 MB`，随后 `fork() + execve()` 派生后续子进程。Linux 在 `exec_mmap()` 销毁 `fork()` 继承来的旧地址空间时，会把旧 `mm->hiwater_rss` 写进子进程的 `signal->maxrss`，导致新二进制进程调用 `getrusage(RUSAGE_SELF).ru_maxrss` 时永远不会低于父进程的峰值，连 `session-corpus` 自己的冷子进程都被父进程掩盖了。

把 Linux 下的 `process_peak_rss_mb()` 改为优先解析 `/proc/self/status` 里的 `VmHWM`（只统计 `execve` 之后当前 `mm_struct` 的真实高水位，读取失败再回退 `getrusage`），重跑 `scale=full` 后真相才彻底出来：1,000 会话完整语料的真实运行态 Peak RSS 只有 **`124.1 MB`**，`agent-continuation` 是 `56.9 MB`，`terminal-io` 是 `29.3 MB`，`blob-io` 是 `30.8 MB`。

### 2. Windows `GetProcessTimes` 的 15.625 ms 节拍，把纯 CPU 端点算成了 100% 磁盘受限

在 Windows 本机跑出第一版 `results.jsonl` 时，`cold_open_read_model` 耗时 `5.3 ms`，`cpuMs` 却是 `0.0`；`compact_800_step_split` 耗时 `0.4 ms`，`cpuMs` 也是 `0.0`；而 `retry-heavy` 耗时 `7.8 ms`，`cpuMs` 却跳到了 `15.625 ms`。

原因是 Windows 的 `GetProcessTimes` 底层按 15.625 ms 系统时钟滴答记账。单次执行不到 15 ms 的操作，采样结果要么掉进 0，要么凑巧跨过一个滴答变成 15.625 ms。放到 `report.html` 的缩放公式里，`cpuMs = 0` 会让 `1 - cpuMs / ms = 100%`，报告误以为 0.4 ms 的内存 compact 切分是 100% 磁盘 I/O 绑定，一旦用户在页面里切到云盘 VM，预测耗时立刻放大十几倍。

处理方式写在统一的样本构造函数里：

```rust
fn build_timing_sample(
    wall_samples: &[f64],
    cpu_samples: &[f64],
    fallback_io_share: f64,
) -> TimingSample {
    let ms = median_f64(wall_samples);
    // Windows 的 GetProcessTimes 步进为 15.625 ms，低于 ~25 ms 的单次样本会严重失真
    let min_wall_for_cpu_ms = if cfg!(windows) { 25.0 } else { 1.0 };
    if cpu_samples.len() == wall_samples.len() && ms >= min_wall_for_cpu_ms {
        let cpu_ms = median_f64(cpu_samples);
        if cpu_ms > 0.0 {
            return TimingSample::WithCpu { ms, cpu_ms };
        }
    }
    TimingSample::WithIoShare {
        ms,
        io_share: fallback_io_share,
    }
}
```

Linux 和 macOS 走 `libc::getrusage`，精度到微秒级，基本所有非亚毫秒端点都能拿到真实 CPU 占比；Windows 上短于 25 ms 的端点乖乖回退到显式声明的 `io_share`，不再污染跨机缩放图。

### 3. 光靠墙钟预算不够，确定性不变量当场拦下了一次假跑

在共享 CI 上，为了不频繁误报，墙钟预算总得留出 2.5 倍以上的余量。如果只盯着墙钟，很多算法级退化甚至基准本身跑偏都会被快 CPU 掩盖过去。

借鉴 DSH `workspace-startup.bench.ts` 断言 `readdir`/`realpath` 次数上界的思路，我给六条后端赛道和两个前端脚本各加了与机器速度无关的硬断言：

- `agent-continuation/request-history` 在首轮对全部 5,600 条历史消息逐一断言 `Arc::ptr_eq(&orig.message, req)`，只要出现一次隐式深拷贝立刻失败。
- `agent-continuation/tool-heavy-live` 断言全部 40 次真实 LLM 请求收到的上下文消息数都不少于 800 轮历史底线，且最终读模型完整保留 800 轮历史与 20 轮新增工具调用。
- `agent-continuation/single-turn-compact` 断言 800 步单轮自主历史至少移除 790 条消息，且保留区首条消息绝对不能是失去配对调用的孤儿 `LlmRole::Tool`。
- `session-corpus` 断言冷重建后坏日志数与不兼容日志数均为 0、`.astrcode-session-index.sqlite3` 真实落盘且非空、FTS5 精确命中预设的 `astrcode_bench_needle` 数量。
- `terminal-io` 断言 5 MiB 重复终端日志落盘文件必须以 `.zst` 结尾且压缩比不低于 4 倍，同时 5 MiB 与 1 MiB 耗时比值不超过 `10.0x`。
- `blob-io` 断言相同 1 MiB / 4 MiB 二进制载荷二次写入返回完全一致的 `blob_id`（内容寻址去重），读回字节逐位相等。
- `stream-reconnect` 断言 50,000 条密集事件经由 `SessionReadModelProjection` 逐条增量 `apply` 后，产出的 `last_seq`、消息数与会话阶段跟批量 `replay` 完全一致。
- 前端压测断言 10 万条 delta 归并后 `patch.blocks[0] === state.blocks[0]`（未改动历史块保持引用身份），分页窗口严格受 `MAX_TIMELINE_PAGES = 8` 约束。

这套不变量刚上线就立了功：把 `tool-heavy-live` 升级成先冷恢复 800 轮前置历史再续跑 20 轮时，mock provider 的 `context_limit` 最初设成了 `2,000,000`，而 800 轮 × 4 工具 × 2 KiB 的文本本地估算约 240 万 token，结果第一轮还没发给模型就触发了反应式压缩，把 800 轮历史压成了 3 条消息。如果没有 `min_req_msgs` 和 `llm_calls == 40` 的不变量门禁，基准就会拿着 3 条消息跑出假快的绿灯；门禁当场报错拦下，把 mock 窗口提到 `16M` 才测出了真正的 800 轮续跑开销。

### 4. 贴着真实生产路径跑，顺手暴露的几个集成细节

写基准时没有绕开生产约束，反而帮着检验了一遍宿主自己的边界保护：

- `BenchToolCatalog` 最初忘了对齐 `ToolCatalogProvider::revision()`（trait 默认返回 `0`，我随手在快照里填了 `1`），结果 `Session::create_with_params` 认为扩展运行时正在热重载，触发稳定窗口重试 279 次后直接报错退出。
- 造 16 个嵌套子会话夹具时忘了填 `source_extension`，直接被存储层拦截（子会话必须显式归属扩展目录才能放进 `subagents/`）。
- `terminal-io` 检查磁盘压缩文件时多拼了一层 `.txt.zst`，单元测试一秒揪出来：`ToolResultArtifactRef.artifact_id` 本身就已经带了 `.txt.zst` 后缀。
- 前端基准 job 推上 GitHub Actions 首跑 12 秒就红了。那个 job 没跑 `cargo`，仓库根目录下根本还没有 `target/`，重定向 `> target/frontend-bench-summary.json` 直接 `No such file or directory`，补上 `mkdir -p target` 和 `npm run --silent` 后彻底干净。

## 四、同硬件、同 2 核（GitHub `ubuntu-latest` AMD EPYC 7763）与 DSH 的正面对照

本机 16 核开发机去比别人 2 核云端 Runner 没太大说服力。GitHub 现在默认给 `ubuntu-latest` 分配 4 核，而 DSH 源码里的基线注释记录于 2 核 `ubuntu-24.04`（AMD EPYC 7763）。为了把核数和前置负载这两个变量一起对齐，我在 CI 里通过 `taskset -c 0,1` 把进程和全部子 worker 绑定到精确的 2 核（`environment.json` 实报 `cores: 2`），同时把 `tool-heavy-live` 改成跟 DSH 一致的「先冷恢复 800 轮 × 4 工具 × 2 KiB 历史，再续跑 20 轮 × 8 并行工具」。

下表里 DSH 的数字全部取自 `deepseek-ai/deepseek-harness` 仓库 `benchmarks/*.bench.ts` 源码中记录的 2 核 `ubuntu-24.04`（AMD EPYC 7763）CI 实测中位数；AstrCode 的数字全部来自同一款 **AMD EPYC 7763 2 核绑定**的 CI 运行 `47710611598`（`scale=full`，1,000 会话未裁剪，`VmHWM` 隔离峰值内存）：

| 赛道 / 场景（同为 2 核 `AMD EPYC 7763` / `ubuntu-latest`） | DSH（Node.js / TS） | AstrCode（Rust / 前端） | 倍率参考 |
|---|---:|---:|---:|
| 1,000 会话完整未裁剪语料：冷建索引 / 首次搜索 | 首次建索引 **144,359 ms** | 2 核冷建 SQLite FTS5 **1,325.0 ms**（4 核 `744.1 ms`） | 快 **109×** |
| 1,000 会话全文检索（稳态复查） | 复查 **3,426.3 ms** | FTS5 查询 **2.5 ms** | 快 **1,370×** |
| 会话列举（稳态） | 3,000 会话复查 **2,636.4 ms** | 1,000 会话稳态 **1.3 ms** | 按会话折算快 >670× |
| 1,000 会话 Fork（p50 / p99 7,229 事件） | **95.5 ms / 1,066.2 ms** | **1.1 ms / 86.5 ms** | 快 **87× / 12.3×** |
| 1,000 会话语料峰值内存（隔离 `VmHWM` Peak RSS） | 列表 **742.7 MB** / 搜索 **1,197.8 MB** | 隔离 `VmHWM` **124.1 MB** | 省 **6.0× – 9.7×** |
| 800 轮 × 4 工具历史：准备 40 轮请求 | **183.4 – 265.8 ms** | **150.0 ms**（含 0 拷贝断言） | 快 **1.2× – 1.8×** |
| 800 轮冷恢复 + 20 轮 × 8 并行工具实时续跑（`tool-heavy-live`） | **898.3 ms** | **402.1 ms**（CPU `416.5 ms`，Peak RSS `56.9 MB`） | 快 **2.2×** |
| 16 个嵌套子会话（各 80 轮）目录发现 | **858.4 ms** | **1.4 ms** | 快 **613×** |
| 1 MiB / 5 MiB 大输出处理 | 纯内存参考 50 / 120 ms（M5 Pro） | **2.9 ms / 12.1 ms**（含 zstd 落盘与 3 次切片，`29.3 MB` RSS） | 含磁盘 I/O 仍快 >10× |
| 1 MiB / 4 MiB 附件 Blob（SHA-256 去重读写） | base64 解码预算 10 / 30 ms | **3.8 ms / 15.2 ms**（8×1 MiB Fork `22.6 ms`，`30.8 MB` RSS） | 含磁盘 I/O 仍快 ~2×+ |
| 50,000 事件重放 / 增量投影 | — | **26.8 ms / 16.8 ms**（`77.2 MB` RSS） | 约 298 万事件/秒 |
| 前端 10k 历史块 + 4k / 100k 重连 delta 归并 | — | **1.08 ms / 2.80 ms**（`89.5 MB` RSS） | 零历史块拷贝 |
| 前端 120 轮 × 1,920 工具行分页与 React 渲染 | — | 分页 **1.61 ms** / 1,920 行渲染 **78.0 ms**（堆增量 `5.33 MB`） | 1.89 MB 静态标记 |

把核数和 800 轮前置负载真正拉齐后，有两个特别值得记录的实测结论，还有两处架构级口径差异需要摊开讲清楚：

1. **对齐 800 轮冷恢复后，`tool-heavy-live` 从空会话的 `45.5 ms` 涨到了 `402.1 ms`**。之前凭直觉估「把冷开 800 轮的 ~30 ms 加回去大概 75 ms」其实严重低估了真实开销：20 轮实时续跑一共会走 40 次完整的 `TurnLoop` 请求周期，每一步都要在 5,600+ 条消息上做 token 估算、上下文投影与请求装配。拉齐负载后，AstrCode 在 2 核 EPYC 7763 上仍比 DSH（`898.3 ms`）快 **2.2×**，峰值内存压在 **`56.9 MB`**，但这个数字才是真实可信的工程基线。
2. **锁到 2 核后，1,000 会话冷建库从 4 核的 `744.1 ms` 变为 `1,325.0 ms`（CPU 时间 `2,498.0 ms`）**。多线程并行扫盘在 4 核上确实吃到了 ~1.78× 的多核加速；锁回跟 DSH 相同的 2 核之后，单线程赛道（`prepare_40_turns` `150.0 ms`、`replay_and_snapshot_p99` `86.5 ms`）几乎不受影响，而 1,000 会话冷建库依然比 DSH（`144,359 ms`）快 **109×**，真实 `VmHWM` 峰值内存只有 **`124.1 MB`**（省 6.0× – 9.7×）。
3. **最大差距来自存储架构，不只是 Rust 比 Node.js 快**。DSH 在 1,000 会话搜索赛道里是每次冷启动在进程内全量重建内存搜索索引（所以首次搜索花了 2.4 分钟、吃掉 1.2 GB RSS，复查也要 3.4 秒）；AstrCode 把 JSONL 当唯一事实源，同时在旁边维护了一层可随时销毁重建的 SQLite WAL + FTS5 派生索引。稳态列举 `1.3 ms` 和 FTS5 搜索 `2.5 ms` 本质上是 `O(log N)` 索引查询对全量扫描的代差。
4. **日志事件粒度不同**。在 `session-open` 里，DSH 把逐 token 的 SSE 文本与推理 delta 都写进了日志（200 轮展开成 127,400 条事件，重开 48.6 ms）；AstrCode 刻意只持久化结算后的完整消息和工具调用（200 轮约 1,400 条事件，冷开 `3.1 ms`）。这属于架构取舍带来的瘦身，不能全算成语言优势。

这套内部评测的设计方法、17 机型缩放档案、22 分位经验语料分布、夜间真实 API CI 安全模型与交互式 HTML 报告模板均借鉴并移植自 [DeepSeek Harness（`deepseek-ai/deepseek-harness`，MIT License）](https://github.com/deepseek-ai/deepseek-harness)，完整实现与 CI 配置位于 [whatevertogo/astrcodey](https://github.com/whatevertogo/astrcodey) 的 `crates/astrcode-eval/src/internal_bench/`、`.github/workflows/internal-benchmarks.yml` 与 `.github/workflows/real-api-eval.yml`。
