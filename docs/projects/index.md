---
title: 关于 · About
aside: false
---

你好，我是 **whatevertogo**，2027 届计算机方向本科在读（常驻成都），专注 **AI Agent Infra、大模型应用运行时与高并发 Rust 后端系统**。

写代码时偏爱边界清晰、状态可重放、经得起真实基准与压测检验的工程底座。曾主责消费级具身机器人对话 Agent 后端的 Rust 事件溯源重构、跨语言进程隔离插件 SDK、端侧单进程长期记忆引擎，以及 `Qwen3-Omni-30B-A3B` 亚秒级全双工流式语音系统落地。这个博客主要记录我在做这些系统时的架构取舍、性能排障与证伪复盘。

## 代表项目 · Featured Projects

| 项目 | 简介 |
| :--- | :--- |
| **[AstrCode (`astrcodey`)](https://github.com/whatevertogo/astrcodey)**<br>`Rust · TypeScript · Tauri v2` | 独立开源的全栈 Coding Agent 平台（27-crate 单向依赖 Workspace，npm [`@whatevertogo/astrcode`](https://www.npmjs.com/package/@whatevertogo/astrcode)）。以 append-only JSONL 事件日志为唯一事实源构建无状态运行时，支持三层前缀友好上下文压缩、SQLite WAL/FTS5 会话索引、最小权限安全沙箱与自研 S5R 跨语言进程隔离扩展协议，一套内核直驱 TUI、Web 工作台、Tauri 桌面端与 ACP 协议。 |
| **[AstrCode PR Review Agent](https://github.com/whatevertogo/astrcode-pr-review-agent)**<br>`Rust · GitHub Automation` | 多会话隔离的自动化大 PR 审查流水线。通过“分片探查 → 候选校验 → 全局终审”三阶段解耦与 `≤ 8KB` 源码锚定契约突破 GitHub 两万行 Diff 截断上限，由确定性插件硬校验行号以消除评论幻觉。 |
| **[astrbot_plugin_acp](https://github.com/whatevertogo/astrbot_plugin_acp)**<br>`Python · ACP` | 基于 Agent Client Protocol（ACP）的控制面插件，支持从 AstrBot 统一调度 Claude Code、Codex CLI 等编码智能体并提供可视化管理台。 |
| **[AstrBot 开源社区贡献](https://github.com/AstrBotDevs/AstrBot/pulls?q=is%3Apr+author%3Awhatevertogo+is%3Amerged)**<br>`Top 18 Contributor · 25+ Merged PRs` | 持续参与 `48k+ ★` 开源 Agent 框架的核心性能与工程基建治理，覆盖长上下文差量截断（`77×` 提速）、重型 SDK 延迟导入（冷启动 `-51%`）、容器僵尸进程与跨事件循环锁修复、基于 Python AST 反向依赖图的选择性 CI 及跨进程插件隔离提案。 |

## 核心文章索引 · Selected Writing

如果你第一次来到这里，可以从下面几篇系统复盘开始读起：

- **性能基准与工程门禁**：[给 Rust Agent Harness 抄一套性能门禁：移植 DeepSeek Harness 内部评测与同硬件实测对照](/blog/posts/astrcode-internal-benchmarks-dsh)
- **端侧存储与混合检索**：[把 Agent 长期记忆塞进端侧单进程：知识图谱、向量聚类画像与百微秒混合召回](/blog/posts/embedded-agent-memory-architecture)
- **全双工后训练与双卡推理**：[把 30B 全模态模型改造成全双工语音助手：十天实测、工程拆解与自我推翻](/blog/posts/qwen3-omni-full-duplex-journey)
- **多会话代码审查架构**：[PR Review Agent 的设计：模型负责提意见，插件负责不让它乱发评论](/blog/posts/pr-review-agent-design)
- **运行时基础设计**：[二、Agent 运行时应当是无状态的](/blog/posts/agent-runtime-should-be-stateless) · [一、agentloop 智能体循环](/blog/posts/agent-loop)

## 技术栈 · Core Stack

- **Agent Infra**：无状态事件溯源运行时 · 跨进程插件隔离 SDK（Rust / PyO3 / UDS IPC） · 长上下文异步压缩与 Prefix KV Cache 保护 · MCP / LSP / ACP 协议 · SWE-bench 与确定性性能门禁
- **Memory & Multimodal**：单文件 SQLite 端侧长期记忆（双时态知识图谱 PPR、`i8 + mmap` 静态向量与 CSR Radix Trie 分词缓存） · 实时全双工语音（`Qwen3-Omni-30B-A3B`、`80 ms` 控制词元 FSM、LoRA + SFT / GRPO、因果频域 NLMS AEC、双卡 `CUDA-Graph` 与增量 KV 预填）
- **Systems & Languages**：`Rust`（Tokio, Axum, PyO3, `ArcSwap`, `mmap`, Profiling） · `Python`（Asyncio, PyTorch） · `TypeScript` / `React 19` / `Tauri v2` · `Docker` / `GitHub Actions`

## 联系 · Contact

- **GitHub**：[github.com/whatevertogo](https://github.com/whatevertogo)
- **Email**：[1879483647@qq.com](mailto:1879483647@qq.com)
