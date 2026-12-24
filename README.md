<div align="center">

<img src="frontend/public/icons/icon-512.png" width="112" alt="Riesz Manager">

# Riesz Manager

**把一台 Linux 主机上的全部 AI 编程代理收进浏览器**

统一管理 Claude Code、Codex、DeepSeek Harness、Gemini CLI 与 Antigravity 会话。<br>
支持桌面与手机 PWA、跨工具交接、多代理协作，以及长周期无人值守自动运行。

[中文文档](https://rieszprojects.github.io/RieszManager/) · [English Docs](https://rieszprojects.github.io/RieszManager/en/) · [快速上手](https://rieszprojects.github.io/RieszManager/quickstart.html) · [使用指南](https://rieszprojects.github.io/RieszManager/guide.html) · [部署教程](https://rieszprojects.github.io/RieszManager/deploy.html)

</div>

<br>

| 桌面端界面 | 手机端 PWA |
| :---: | :---: |
| ![主界面](docs/assets/shots/chat.webp) | ![手机界面](docs/assets/shots/mobile.webp) |

---

## 支持的代理工具

一台主机上装了哪些工具就能用哪些，按项目统一归类，模型、推理强度和权限模式各自独立保存。

| 工具 | 接入方式 | 可用线路（按优先级） | 亮点能力 |
| :--- | :--- | :--- | :--- |
| **Claude Code** | `stream-json` | Claude 订阅 · Anthropic API · DeepSeek API | 接管终端会话、额度耗尽自动切 DeepSeek 兜底 |
| **Codex** | `codex app-server` | ChatGPT 订阅 · OpenAI API · DeepSeek API | 运行中插话引导（steer）、沙箱权限控制 |
| **DeepSeek Harness (`dsh`)** | `--profile sdk` | DeepSeek · OpenAI · Anthropic · Gemini API | 原生 `/plan` 与 `/goal`、后台任务跟踪 |
| **Gemini CLI** | `gemini --acp` | Gemini API | 隔离系统配置、支持会话级放行 |
| **Antigravity (`agy`)** | `agy acp` | Google AI 订阅 · Gemini API | 内置子代理实时追踪、多条排队消息自动合并 |
| **MiniMax Code (`mcode`)** | `mcode acp` | MiniMax 订阅 | 原生权限模式、模型与思考强度切换、ACP 工具与会话恢复 |

**跨工具交接**

选择「转到其他工具继续」后，原对话仍能在网页里查看。Claude、Codex 和支持导入的 DSH 可以直接接收历史消息。AGY 等工具会在首条消息中收到整理后的历史。交接时会按目标模型的上下文窗口和压缩阈值估算可用空间，优先保留最近的原文。较早的内容如果放不下，会改用摘要或摘录，并附上文本记录路径。工具调用只保留文字摘录。

**共享记忆**

代理可用 `memory_write` 保存长期约定，用 `memory_search`、`memory_read` 和 `memory_delete` 查询和维护。默认只在当前项目共享，`session` 随会话交接，`user` 对所有项目可见。恢复会话、更新记忆或压缩后，下一条普通消息会带上适用的记忆，超长内容可按 ID 读取。共享库不会批量同步各工具的私有记忆。不要写入密钥和密码。

**压缩上下文**

用户可输入 `/compact`，代理可调用 `compact` 并附上进展摘要。代理发起的请求会等当前会话空闲后执行。优先使用工具的原生压缩能力。工具未提供该能力时，管理器会在同一工具里创建新会话并接续历史。生成摘要可能消耗原线路的额度，无法生成时使用本地摘录。

---

## 核心特性

### 无人值守与自动兜底

- **订阅额度自动切换与切回**：Claude 订阅用满后自动原地切到 DeepSeek API 继续跑，额度恢复后在空闲时自动切回原线路与原模型。
- **异常中断自动继续**：服务器重启、OOM 强杀、网络闪断或限流后自动按退避策略自动继续，无需守在屏幕前。
- **全工具僵尸轮次看门狗**：监控进程协议输出与真实子命令树，连续 20 分钟无活动且无待办任务时自动重启恢复，不误杀长耗时命令。
- **通用权限与提问超时**：六种工具统一受超时保护，无人回应时自动拒绝并提示代理换方案继续，避免流程卡死。
- **子代理瞬时故障自愈**：子代理遇到网络抖动、服务端报错或 OOM 时先快速重试，多次仍失败再汇总上报父会话。

### 多代理协作与外设扩展

- **跨工具子代理**：任何会话都可以调用 `subagent_start` / `subagent_send` 启动其他工具的子代理，网页端可实时展开只读过程并单独停止。
- **持久化定时唤醒**：支持固定时间（含星期与随机推迟）或固定间隔唤醒会话，统一汇聚展示内置定时器，服务器重启后照常生效。
- **服务器常驻浏览器**：宿主机维护独立持久化 Chrome，网页侧栏可直接实时投屏手动登录，全部六种工具共享同一登录态。
- **受控个人电脑节点（`riesz-node`）**：用一次性配对码把自己的 Windows / macOS / Linux 电脑临时接入单个会话；零私钥落盘，权限与目录白名单完全由本地端把关，支持命令执行与双向大文件流式传输。
- **会话浮动便签**：代理可通过便签工具在顶栏维护精简的待办、待审阅和关键结论，不随长对话滚走。

### 顺手的对话与移动体验

- **自动压缩阈值**可在「设置 → 通用」中按工具设置。Claude Code 和 Codex 填 token 数，Gemini CLI 和 DSH 填百分比，Antigravity 两种都可选。留空恢复默认。设置对下一次启动的托管进程生效，包括重新启动的旧会话。实际压缩点受模型窗口、工具预留空间和 CLI 版本限制。
- **完整富媒体对话**：Markdown、代码高亮、数学公式、思考块、diff 卡片与上下文用量环；`Read` 工具展开即可直接内联预览图片、音频、PDF、HTML 和代码，`send_file` 每次保留独立快照防缓存串图。
- **随时排队与终端互通**：运行中随时发消息排队、`Esc` 中断并立刻发送、`@` 引用文件、`/` 调斜杠命令；终端里的 Claude 会话可实时旁观、一键接管或分叉。
- **推送通知与手机 PWA**：支持端到端加密 Web Push（不依赖第三方账号）、横滑抽屉手势、相册多图上传、HEIC 自动转码与服务端语音转写。
- **莉思玩偶（可选）**：桌面角落与手机边缘的看板娘，集中展示各订阅用量、第三方 API 余额（DeepSeek / OpenRouter / NovelAI）与多设备共享快捷短语。

---

## 代理自带的统一工具（MCP）

由 Riesz Manager 托管的六种工具均自动挂载同一套 MCP 工具：

| 类别 | 工具名 | 用途 |
| :--- | :--- | :--- |
| **子代理** | `subagent_start` · `subagent_send` | 启动跨工具子代理并持续对话，完成后自动回调 |
| **共享记忆** | `memory_write` · `memory_search` · `memory_read` · `memory_delete` | 跨工具保存、检索和维护记忆 |
| **压缩上下文** | `compact` | 在会话空闲后压缩，可附带进展摘要 |
| **跨会话** | `session_list` · `session_new` · `session_send` · `session_reply` | 查看在线会话、新开托管会话、互发消息并取回回复 |
| **定时唤醒** | `schedule_add` · `schedule_list` · `schedule_change` | 创建、查看、暂停、立即触发或删除持久化定时 |
| **文件与便签** | `send_file` · `note_write` · `note_list` · `note_delete` | 向对话发送文件快照；在会话顶栏读写浮动便签 |
| **个人电脑节点** | `node_info` · `node_exec` · `node_push` · `node_pull` | 查看已绑定的本地电脑，受控执行命令与收发大文件 |
| **服务器浏览器** | `chrome-devtools-mcp`（全局挂载） | 操作宿主机常驻 Chrome 浏览网页、截图与交互 |

### 关闭重复的内置工具

在「设置 → 工具 → Harness 内置工具」可按功能关闭，也可用总开关一次关闭下表中的全部功能。默认沿用各 CLI 的设置。变更在托管进程下次启动时生效，包括恢复旧会话。独立运行的终端和 Riesz 的 MCP 工具开关不受影响。

| 功能 | 适用范围 |
| :--- | :--- |
| 内置子代理 | Claude Code、Codex、DSH、Gemini CLI。包含 Claude 的 `SendMessage` 和 Claude、DSH 的子代理工作流 |
| 内置定时唤醒 | Claude Code、DSH |
| 内置自动记忆 | Claude Code、Codex、Gemini CLI。关闭后交接也会跳过 Claude 和 Codex 的私有记忆，保留项目规则和共享记忆 |
| Claude in Chrome | Claude Code |

关闭开关不会清除历史、私有记忆或已有定时任务。统一压缩仍会调用原生压缩。Antigravity 和 MiniMax Code 的 ACP 主会话暂未接入这些开关。

---

## 快速开始

提供**两种启动模式**，互不干扰，按需选择：

### 模式 A：Docker 隔离模式（Linux / macOS / Windows 通用）

`runner` 与全部 Web 服务均运行在 Docker 中，容器只访问你显式挂载的 `WORKSPACE_ROOT` 目录，天然隔离宿主机其他文件，且支持 Apple Silicon Mac 与 Windows Docker Desktop。只需安装 **Docker 与 Docker Compose v2**：

```bash
git clone https://github.com/RieszProjects/RieszManager.git && cd RieszManager
./rieszctl init --docker     # 生成 .env（RIESZ_MODE=docker，自动生成随机密钥与临时密码）
$EDITOR .env                 # 设置 WORKSPACE_ROOT（本机代码目录）和 RIESZ_PUBLIC_ORIGIN
./rieszctl up                # 构建并启动全部 4 个容器（runner + backend + frontend + gateway）
./rieszctl status            # 检查健康状态
```

> Windows（无 Bash 时）可直接从 `.env.example` 复制为 `.env`，设 `RIESZ_MODE=docker`、`WORKSPACE_ROOT` 与随机密钥后执行 `docker compose -f docker-compose.docker.yml up -d --build`。如需在容器内登录 Claude / Codex 订阅，执行 `./rieszctl runner shell` 即可进入容器完成登录（持久化保存在 `./data/runner/`）；只用 API key 则直接在网页「设置 → 模型 API」中配置。

### 模式 B：Linux 宿主机直启模式（默认，完整宿主机环境）

`runner` 直接运行在 Linux 宿主机（`systemd` 用户服务），可直接使用宿主机全部工具链、凭据，并与终端里的 Claude Code 会话无缝互通。需要 **Linux（带 systemd）**、**Python ≥ 3.10**、**Docker 与 Docker Compose v2** 及至少一个代理 CLI：

```bash
git clone https://github.com/RieszProjects/RieszManager.git && cd RieszManager
./rieszctl init              # 生成 .env（RIESZ_MODE=host，随机密钥与临时密码）
$EDITOR .env                 # 至少设置 WORKSPACE_ROOT 和 RIESZ_PUBLIC_ORIGIN
./rieszctl runner install    # 安装并启动宿主机 runner（systemd 用户服务）
./rieszctl up                # 构建并启动 Web 容器
./rieszctl status            # 检查各组件与健康状态
```

本机试用可将 `RIESZ_PUBLIC_ORIGIN` 设为 `http://127.0.0.1:18573`；外网或手机访问请配合 Cloudflare Tunnel、Caddy 或 nginx 配置 HTTPS。完整步骤见 [快速上手](https://rieszprojects.github.io/RieszManager/quickstart.html) 与 [部署教程](https://rieszprojects.github.io/RieszManager/deploy.html)。

---

## 架构与目录

```text
浏览器 / 手机 PWA ──HTTPS──▶ TLS 终端（Cloudflare Tunnel / Caddy / nginx）
                                   │
                                   ▼  127.0.0.1:18573
                     ┌─────── gateway (nginx) ────────┐    Docker
                     │   /             /api, /ws      │
                     ▼                  ▼             │
                frontend         backend (Django ASGI)│
               (静态 PWA)        认证 / TOTP / 推送 / 代理
                                        │ Unix socket │
                     └──────────────────┼─────────────┘
                                        ▼
                       runner（宿主机 systemd 用户服务）
            Claude · Codex · dsh · Gemini · Antigravity · MiniMax Code
            定时唤醒 · 自动继续 · 常驻 Chrome · riesz-node 网关
```

| 目录 | 说明 |
| :--- | :--- |
| `runner/` | 宿主机守护进程（Python + aiohttp），驱动六种代理、MCP 工具、浏览器与节点网关 |
| `backend/` | Django ASGI 后端：认证、TOTP、接口与 WebSocket 代理、Web Push、语音转写 |
| `frontend/` | Vite + React + MUI 前端，支持桌面端与手机 PWA |
| `client/riesz-node/` | 跨平台受控个人电脑节点客户端（Windows / macOS / Linux / WSL） |
| `nginx/` | 容器网关配置 |
| `docker-compose.yml` / `docker-compose.docker.yml` | Linux 宿主机模式与跨平台全 Docker 隔离模式的编排文件 |
| `docs/` | GitHub Pages 中英双语文档站（源文件在 `docs/_src/`） |
| `rieszctl` | 一体化安装、双模式管理、平滑重载与运维脚本 |

---

## 常用命令

```bash
./rieszctl runner reload     # 等所有托管会话空闲后平滑重载 runner（两种模式均支持）
./rieszctl runner shell      # （Docker 模式）进入 runner 容器交互终端，用于登录订阅等
./rieszctl runner logs       # 查看 runner 日志
./rieszctl logs backend      # 查看后端容器日志
./rieszctl hash-password     # 生成密码哈希写入 RIESZ_PASSWORD_HASH
./rieszctl reset-totp        # 丢失验证器时关闭两步验证
./rieszctl revoke-sessions   # 强制所有设备重新登录
./rieszctl session --help    # 在脚本或终端中创建会话、发消息、设定定时
```

---

## 安全与开发

- **访问安全**：单用户自托管设计，密码与密钥保存在服务器 `.env`，支持 TOTP 两步验证与设备管理；网关默认只监听 `127.0.0.1`，runner 仅暴露同用户可访问的 Unix socket 并校验令牌。
- **预览与节点隔离**：HTML 预览运行在匿名沙箱中并拦截 `.env` / `.git` / 密钥文件；`riesz-node` 每次启动生成内存临时密钥对，具备服务端硬熔断与本地端目录白名单多层防护。详见 [部署教程：安全说明](https://rieszprojects.github.io/RieszManager/deploy.html#security)。
- **本地开发**：分别运行 `runner`、`backend`、`frontend` 即可联调；接入新代理工具的完整规范见 [`runner/riesz_runner/drivers/README.md`](runner/riesz_runner/drivers/README.md)，前端设计原则见 [`frontend/DESIGN.md`](frontend/DESIGN.md)；修改文档站后运行 `python3 docs/_src/build.py` 重新生成静态页。

<details>
<summary>展开查看本地开发启动命令</summary>

```bash
# 1. runner
cd runner && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m riesz_runner --env-file ../.env

# 2. backend（RIESZ_ENV_FILE 指向开发用 .env，RUNNER_CONTAINER_SOCKET 指向 runner socket）
cd backend && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
RIESZ_ENV_FILE=../.env.dev .venv/bin/python manage.py migrate
RIESZ_ENV_FILE=../.env.dev .venv/bin/uvicorn riesz.asgi:application --port 18601 --lifespan on

# 3. frontend（/api 与 /ws 代理到 RIESZ_DEV_BACKEND，默认 http://127.0.0.1:18601）
cd frontend && npm install && npm run dev
```

开发服务器不启用 Service Worker；测试推送通知与应用自动更新请使用 `npm run build && npx vite preview`。

前端单测与类型检查（Node 测试直接运行 `.ts` 源码并依赖 `module.registerHooks`，需 **Node ≥ 22.18**；Node 22.15–22.17 可改用 `node --experimental-strip-types --test tests/*.test.mjs`）：

```bash
cd frontend && npm test && npm run typecheck
```

</details>

---

## 许可

本项目以 [Apache License 2.0](LICENSE) 发布。莉思玩偶的捏捏音效来源于 [Freesound](https://freesound.org/) 的 CC0 录音，详见 [`frontend/public/doll/sounds/CREDITS.md`](frontend/public/doll/sounds/CREDITS.md)。
