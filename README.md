<div align="center">

<img src="assets/logo.svg" width="84" height="84" alt="Quick Restart Logo" />

# agy-quick-restart · 快捷重启按钮

**为 Google Antigravity 桌面端左上角工具栏增加一颗原生风格的一键重启 / 刷新按钮**

**简体中文** | [English](./README.en.md)

</div>

---

## 为什么需要它？

当你在 Antigravity 设置中开启了 **「在后台运行（Run in background）」** 时，点击窗口右上角 `×` 只会收进系统托盘而不会真正退出；每当新装插件、更新 MCP 或调试界面需要重启客户端时，都得去右下角托盘右键退出再手动重开，非常繁琐。

`agy-quick-restart` 通过本机 Sidecar + CDP 在左上角工具栏（`🔍 搜索` 按钮右侧；若当前布局无搜索按钮则自动紧贴 `→ 前进` 右侧）挂载一颗与原生图标尺寸、线宽、间距和明暗主题完全一致的 **↻** 按钮。

## 核心特性

- **双模式防误触弹窗**：单击 **↻** 弹出紧凑菜单（支持中英文自动适配与浅色/深色/黑曜棱镜主题自适应）：
  - **彻底重启客户端** 会先核实当前客户端的启动路径和调试端口参数，等待辅助程序就绪，再通过 CDP 请求正常退出。原实例退出后，插件使用同一应用和原来的 `--remote-debugging-port` 参数重开。
  - **仅刷新界面**：直接重载前端页面（`window.location.reload()`），不中断后台运行的 Agent。
- **极速快捷键**：按住 **`Shift + 左键`** 点击 **↻**，跳过弹窗直接执行彻底重启。
- **运行方式**
  - **0 常驻上下文 Token**（无 `rules/`、无常驻 MCP 工具）；
  - **不修改 `app.asar`**（纯本机 Sidecar + CDP）；
  - **零第三方依赖**（直接复用 Antigravity 内置 Node.js）；
  - 本机回环通信仅监听 `127.0.0.1` 随机端口，采用每次启动随机生成的 192-bit `X-Agy-Restart-Token` 与严格回环 `Origin` 校验。

### 重启失败时

请先保存工作。插件不会按进程名强制结束其他窗口或语言服务。如果无法识别当前实例，或辅助程序未能就绪，插件会保留当前窗口并提示重试。发起重启后，辅助程序最多等待约 20 秒。若应用仍在运行，插件会取消自动重开。请处理保存提示后再试，或从托盘退出后手动重开。

Windows 仅在开始菜单快捷方式的目标路径和参数都匹配时使用它，否则直接启动已核实的可执行文件。在 Linux 和 macOS 上，如果存在多个无法区分的实例，插件会停止本次操作。

## 安装方式

### 方式一：通过 AGY Market 一键安装（推荐）

打开 **AGY Market** 侧边栏 → 点击顶部 **「链接添加」** → 粘贴本仓库地址即可预检并安装，或使用命令行：

```bash
npx --yes github:azwosile/agy-market add https://github.com/caijm2002/agy-quick-restart
```

### 方式二：手动安装

将本仓库克隆或解压到 Antigravity 全局插件目录即可：

- **Windows**：`%USERPROFILE%\.gemini\config\plugins\agy-quick-restart`
- **macOS / Linux**：`~/.gemini/config/plugins/agy-quick-restart`

## 使用前提（CDP 调试端口）

Antigravity 2.33+ 默认关闭本机 DevTools 端口。为了让客户端支持本机 CDP 挂载，请在启动快捷方式参数中加上：

- **Windows**：右键 Antigravity 快捷方式 → 属性 → 目标末尾追加 ` --remote-debugging-port=0`（或 `9222`）
- **macOS**：`open -a Antigravity --args --remote-debugging-port=0`
- **Linux**：`antigravity --remote-debugging-port=0`

*(如果你已安装 `obsidian-prism`、`agy-capsule` 或 `agy-meme` 等 CDP 插件，说明调试端口已开启，安装本插件后会自动热挂载，无需额外配置。)*

## 开发与验证

使用 Node.js 22 或更高版本，在仓库根目录执行 `node --run check` 和 `node --test`。测试使用模拟窗口、进程和临时文件，不会关闭正在使用的客户端。手动更新时请复制完整的 `sidecars/restart_btn/` 目录。

维护者可在源码仓库运行 `node scripts/sync.mjs` 做完整检查。提交、同步和失败恢复步骤见 [开发指南](https://github.com/caijm2002/agy-quick-restart/blob/main/CONTRIBUTING.md)。

## 许可证

本项目采用 **[MIT + NO CLAUDE（MITNC-1.0）](./LICENSE)** 许可证。除 Anthropic, PBC 及第 2 条列明的其他被排除方外，使用者可按条款使用、修改、分发和销售本项目。再分发时须保留版权声明、许可声明和第 2 条的排除条款。

> 本项目由社区独立开发，与 Google LLC 及 Antigravity 官方团队无任何关联或背书关系。以及，纯vibe产品，有建议大大方方提！
