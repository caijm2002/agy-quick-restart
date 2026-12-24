# 更新日志 · Changelog

## 未发布 · Unreleased

- 修复 Windows 未全局安装 Node.js 时同步脚本无法启动检查的问题
- 统一 Codex 与 Gemini 的开发流程，新增测试、更新日志、推送及本机备份安装脚本
- 许可证切换为 MIT + NO CLAUDE（MITNC-1.0），同步中英文许可说明。

## v1.0.1 (2026-12-24)

### 安全与稳定性重构
- **静态重启辅助脚本**：拆分出独立的 `sidecars/restart_btn/restart.mjs`、`relaunch.ps1` 与 `relaunch.sh`，不再在运行时动态拼接临时脚本。
- **两阶段握手与进程归属核验**：
  - Windows 端通过 `Get-NetTCPConnection` 反查监听 `127.0.0.1:<port>` 的唯一桌面进程，核验 `SessionId`、可执行文件路径与 `--remote-debugging-port` 参数，并钉住 OS 进程句柄以防 PID 复用；
  - 辅助进程写入 `ready-<PID>` 就绪信号后，主进程才写入 `armed` 标记并发起 CDP `Browser.close`；
  - 移除按进程名强杀逻辑，保护未保存内容与其他窗口；若客户端在 20 秒内未退出则自动取消重开并恢复按钮可重试状态。
- **清除 `ELECTRON_RUN_AS_NODE`**：重启客户端前在 Windows 与 macOS/Linux 辅助脚本中主动清除 `ELECTRON_RUN_AS_NODE`，防止继承边车的 Node 模式。
- **快捷方式严格匹配**：Windows 端仅在开始菜单 `Antigravity.lnk` 目标路径与参数均匹配当前实例时经由 `explorer.exe` 启动，否则直接以已核验的可执行文件与工作目录拉起。

### 修复与体验优化
- **修复 Windows PowerShell 执行策略拦截**：为 `restart.mjs` 与 `relaunch.ps1` 的 PowerShell 调用补充 `-ExecutionPolicy Bypass`，兼容默认 `Restricted` 与带 MOTW 下载标记的 `RemoteSigned` 环境。
- **日志路径加固**：`relaunch.ps1` 错误日志目录优先使用 `[Environment]::GetFolderPath('UserProfile')`。
- **热重载监控补全**：`main.mjs` 边车自重启监听同时覆盖 `main.mjs` 与 `restart.mjs`。
- **前端体验与测试**：新增重启防连点锁（`aria-busy`）与失败/超时提示条（`#agy-quick-restart-alert`）、修复中文「前进」按钮锚点兜底与样式复用，并补充完整的跨平台与渲染器回归测试套件（`test/`）。

---

## v1.0.0 (2026-12-24)

- 首个公开发布版本：在 Antigravity 左上角工具栏（搜索/前进按钮旁）挂载原生风格 **↻** 快捷重启/刷新按钮，支持双模式防误触弹窗、`Shift+点击` 直接重启、自动适配明暗/黑曜棱镜主题与中英文界面，0 常驻 Token、零 `app.asar` 修改。
