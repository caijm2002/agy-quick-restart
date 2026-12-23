<div align="center">

<img src="assets/logo.svg" width="84" height="84" alt="Quick Restart Logo" />

# agy-quick-restart

**A native-styled Restart & Reload button next to the top-left Search/Forward icon in Google Antigravity Desktop**

[简体中文](./README.md) | **English**

</div>

---

## Why?

When **Run in background** is enabled in Antigravity Desktop, clicking the window close button (`×`) only minimizes the app to the system tray. Whenever you install a plugin, reload MCP servers, or recover a UI glitch, quitting from the tray and relaunching with `--remote-debugging-port` takes multiple clicks.

`agy-quick-restart` mounts a crisp, native-matched **↻** icon right beside the top-left **Search** button (or beside the **Forward** button when Search is absent), auto-matching icon sizing, stroke width, flex spacing, and light/dark/Obsidian Prism themes.

## Features

- **Anti-Misclick Two-Option Popover** (auto-detects EN / ZH UI and light/dark theme):
  - **Full Restart**: Attempts graceful `Browser.close`, ensures foreground/tray processes exit cleanly, and relaunches Antigravity while preserving your `--remote-debugging-port` argument (on Windows, spawns out-of-tree via `Win32_Process.Create` and launches via `explorer.exe` shortcut when available to escape the Electron/Sidecar Job Object cleanly).
  - **Reload UI Only**: Calls `window.location.reload()` without interrupting background agent tasks.
- **Power Shortcut**: **`Shift + Click`** on **↻** triggers Full Restart immediately.
- **Zero Overhead & Zero Patching**:
  - **0 prompt tokens** (no `rules/`, no MCP tools);
  - **Zero `app.asar` patching** (pure local Sidecar + CDP);
  - **Zero npm dependencies** (runs on Antigravity's built-in Node runtime);
  - Loopback-only (`127.0.0.1`) ephemeral port with a per-session 192-bit `X-Agy-Restart-Token` and strict loopback `Origin` check.

## Installation

### Via AGY Market (Recommended)

Open **AGY Market** → click **Add URL** → paste this repository URL, or run:

```bash
npx --yes github:azwosile/agy-market add https://github.com/caijm2002/agy-quick-restart
```

### Manual Installation

Clone or extract this repository into your Antigravity plugins folder:

- **Windows**: `%USERPROFILE%\.gemini\config\plugins\agy-quick-restart`
- **macOS / Linux**: `~/.gemini/config/plugins/agy-quick-restart`

## Prerequisite (Local CDP Port)

Antigravity 2.33+ requires launching with `--remote-debugging-port=0` (or `9222`) for local CDP UI plugins:

- **Windows**: Append ` --remote-debugging-port=0` to the Target of your Antigravity shortcut.
- **macOS**: `open -a Antigravity --args --remote-debugging-port=0`
- **Linux**: `antigravity --remote-debugging-port=0`

## License

Licensed under the **[MIT Non-Commercial License (MIT-NC)](./LICENSE)** — free for personal, educational, research, and non-commercial use; commercial use requires prior written permission.

> **Disclaimer**: Independent community open-source project, not affiliated with or endorsed by Google LLC.
