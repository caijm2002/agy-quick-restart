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
  - **Full Restart** verifies the running app and its debugging argument, waits for the relaunch helper to be ready, then requests a normal exit via CDP. Once the original instance exits, the helper reopens the same app with its original `--remote-debugging-port` setting.
  - **Reload UI Only**: Calls `window.location.reload()` without interrupting background agent tasks.
- **Power Shortcut**: **`Shift + Click`** on **↻** triggers Full Restart immediately.
- **How it runs**
  - **0 prompt tokens** (no `rules/`, no MCP tools);
  - **Zero `app.asar` patching** (pure local Sidecar + CDP);
  - **Zero npm dependencies** (runs on Antigravity's built-in Node runtime);
  - Loopback-only (`127.0.0.1`) ephemeral port with a per-session 192-bit `X-Agy-Restart-Token` and strict loopback `Origin` check.

### If a restart fails

Save your work first. The plugin never force-quits applications or language servers by name. If the app cannot be identified or the helper fails to start, the window stays open and the button lets you retry. If the app is still running after about 20 seconds, automatic relaunch is cancelled. Resolve any save prompts and try again, or quit from the tray and reopen manually.

Windows uses the Start menu shortcut only if its target and arguments match. Otherwise it launches the verified executable directly. On Linux and macOS, the plugin stops if it cannot distinguish between multiple instances.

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

## Development and tests

With Node.js 22 or newer, run `node --run check` and `node --test` in the repository root. Tests use simulated windows, processes and temporary files, leaving the running client untouched. For manual updates, copy the entire `sidecars/restart_btn/` directory.

Maintainers can run `node scripts/sync.mjs` in the source checkout for all checks. See the [maintainer guide](https://github.com/caijm2002/agy-quick-restart/blob/main/CONTRIBUTING.md) for publishing, installation and recovery.

## License

This project uses the **[MIT + NO CLAUDE License (MITNC-1.0)](./LICENSE)**. You may use, modify, distribute, and sell the project under its terms unless you are Anthropic, PBC or another party excluded by Section 2. When redistributing the project, retain the copyright notice, permission notice, and Section 2.

> This independent community project has no affiliation with or endorsement from Google LLC or the Antigravity team.
