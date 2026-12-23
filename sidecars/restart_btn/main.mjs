// agy-quick-restart sidecar
// Discovers Antigravity's local DevToolsActivePort and mounts a native-styled
// Restart / Reload button next to the top-left Search (or Forward) button.
// Zero app.asar patches, zero external dependencies, zero prompt tokens.

import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRestarter, REQUEST_MS, RETRY_MS } from './restart.mjs';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

function defaultPortFile() {
  if (process.env.AGY_DEVTOOLS_PORT_FILE) return process.env.AGY_DEVTOOLS_PORT_FILE;
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'Antigravity', 'DevToolsActivePort');
  }
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming');
    return join(appData, 'Antigravity', 'DevToolsActivePort');
  }
  const cfg = process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
  return join(cfg, 'Antigravity', 'DevToolsActivePort');
}

function readDevToolsPort(portFile = defaultPortFile()) {
  if (!existsSync(portFile)) return null;
  try {
    const firstLine = readFileSync(portFile, 'utf8').split(/\r?\n/)[0]?.trim();
    const port = Number(firstLine);
    return Number.isInteger(port) && port > 0 && port <= 65535 ? port : null;
  } catch {
    return null;
  }
}

function isAllowedOrigin(origin) {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    return (u.protocol === 'http:' || u.protocol === 'https:') && LOOPBACK_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

function filterChatPages(targets, port) {
  const expectedWsOrigin = `ws://127.0.0.1:${port}`;
  return targets.filter((t) => {
    if (!t || t.type !== 'page' || typeof t.id !== 'string' || !t.id) return false;
    try {
      const pageUrl = new URL(t.url);
      if ((pageUrl.protocol !== 'http:' && pageUrl.protocol !== 'https:') || !LOOPBACK_HOSTS.has(pageUrl.hostname)) {
        return false;
      }
      const wsUrl = new URL(t.webSocketDebuggerUrl);
      if (wsUrl.origin !== expectedWsOrigin || !wsUrl.pathname.startsWith('/devtools/page/')) {
        return false;
      }
      return !wsUrl.username && !wsUrl.password && !wsUrl.search && !wsUrl.hash;
    } catch {
      return false;
    }
  });
}

function cdpCall(wsUrl, method, params = {}, timeoutMs = 4000) {
  return new Promise((resolvePromise, reject) => {
    const ws = new WebSocket(wsUrl);
    let settled = false;
    let sent = false;
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch {}
      if (err) reject(err);
      else resolvePromise(val);
    };
    // A save dialog can hold the reply. Once a close has been sent, keep
    // the watcher alive until the process exits or its own deadline passes.
    const disconnect = (message) => {
      if (sent && method === 'Browser.close') finish(null);
      else finish(new Error(message));
    };
    const timer = setTimeout(() => disconnect(`CDP ${method} timeout`), timeoutMs);
    ws.addEventListener('open', () => {
      try {
        ws.send(JSON.stringify({ id: 1, method, params }));
        sent = true;
      } catch (err) {
        finish(err);
      }
    });
    ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(String(event.data));
        if (msg.id !== 1) return;
        if (msg.error) finish(new Error(msg.error.message || 'CDP error'));
        else if (msg.result?.exceptionDetails) finish(new Error(msg.result.exceptionDetails.text || 'Runtime exception'));
        else finish(null, msg.result?.result?.value ?? msg.result);
      } catch (err) {
        finish(err);
      }
    });
    ws.addEventListener('error', () => disconnect('CDP WebSocket error'));
    ws.addEventListener('close', () => disconnect('CDP WebSocket closed'));
  });
}

async function identifyBrowser() {
  const port = readDevToolsPort();
  if (!port) throw new Error('Antigravity port unavailable');
  const resp = await fetch('http://127.0.0.1:' + port + '/json/version', {
    signal: AbortSignal.timeout(2000), redirect: 'error',
  });
  if (!resp.ok) throw new Error('Cannot identify Antigravity');
  const url = new URL((await resp.json()).webSocketDebuggerUrl);
  if (url.origin !== 'ws://127.0.0.1:' + port || !url.pathname.startsWith('/devtools/browser/')) {
    throw new Error('Unexpected Antigravity instance');
  }
  return { port, wsUrl: url.href };
}

const triggerFullRestart = createRestarter({
  identify: identifyBrowser,
  async close({ port, wsUrl }) {
    if (readDevToolsPort() !== port) throw new Error('Antigravity instance changed');
    await cdpCall(wsUrl, 'Browser.close', {}, 3000);
  },
});

export function buildRendererScript({ apiOrigin, token }) {
  return `(() => {
  if (window !== window.top || !["localhost","127.0.0.1","[::1]"].includes(location.hostname)) return "skip-origin";
  const BTN_ID = "agy-quick-restart-btn";
  const POP_ID = "agy-quick-restart-popover";
  const STYLE_ID = "agy-quick-restart-style";
  const VERSION = 5;
  const ALERT_ID = "agy-quick-restart-alert";
  const API_ORIGIN = ${JSON.stringify(apiOrigin)};
  const API_TOKEN = ${JSON.stringify(token)};

  if (window.__AGY_QUICK_RESTART_STATE__?.version === VERSION) {
    window.__AGY_QUICK_RESTART_STATE__.apiOrigin = API_ORIGIN;
    window.__AGY_QUICK_RESTART_STATE__.apiToken = API_TOKEN;
    window.__AGY_QUICK_RESTART_STATE__.mount();
    return "updated";
  }

  function isZhLocale() {
    const lang = (document.documentElement.lang || navigator.language || "").toLowerCase();
    if (lang.startsWith("zh")) return true;
    const settingsBtn = document.querySelector('[data-testid="settings-button"]');
    if (settingsBtn && /[\\u4e00-\\u9fff]/.test(settingsBtn.textContent || "")) return true;
    return false;
  }

  function getStrings() {
    if (isZhLocale()) {
      return {
        aria: "重启或刷新 Antigravity",
        tip: "重启 / 刷新客户端（Shift+点击直接重启）",
        fullTitle: "彻底重启客户端",
        fullSub: "正常退出并重开，保留调试端口",
        failed: "重启失败，请检查客户端和插件后重试。",
        timeout: "客户端尚未退出。请先保存工作，再重试或从托盘退出。",
        reloadTitle: "仅刷新界面",
        reloadSub: "重载当前页面 · 不中断后台任务",
      };
    }
    return {
      aria: "Restart or Reload Antigravity",
      tip: "Restart / Reload client (Shift+Click to restart now)",
      fullTitle: "Full Restart",
      fullSub: "Quit normally and reopen with the same CDP setting",
      failed: "Restart failed. Check the app and plugin, then retry.",
      timeout: "Still running. Save your work and retry or quit from the tray.",
      reloadTitle: "Reload UI Only",
      reloadSub: "Refresh window without stopping agents",
    };
  }

  function ensureStyle() {
    const old = document.getElementById(STYLE_ID);
    if (old?.dataset.agyQuickRestart === String(VERSION)) return;
    if (old) old.remove();
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.dataset.agyQuickRestart = String(VERSION);
    style.textContent = \`
      #\${BTN_ID} {
        -webkit-app-region: no-drag !important;
        app-region: no-drag !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        position: relative;
        cursor: pointer;
        flex-shrink: 0;
        padding: 0 !important;
        box-sizing: border-box;
        transition: background-color 140ms ease, color 140ms ease, opacity 140ms ease;
      }
      #\${BTN_ID} svg {
        display: block !important;
        flex-shrink: 0 !important;
        pointer-events: none;
      }
      #\${BTN_ID}.agy-qr-spinning svg {
        animation: agy-qr-spin 0.8s linear infinite;
      }
      @keyframes agy-qr-spin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
      #\${ALERT_ID} {
        position: fixed;
        top: 52px;
        left: 12px;
        z-index: 2147483641;
        max-width: min(360px, 90vw);
        background: #782d26;
        color: white;
        padding: 9px 12px;
        font-size: 13px;
        border-radius: 8px;
        pointer-events: none;
      }
      #\${POP_ID} {
        position: fixed;
        z-index: 2147483640;
        min-width: 204px;
        padding: 5px;
        border-radius: 10px;
        border: 1px solid var(--agy-qr-border, rgba(128, 128, 128, 0.24));
        background: var(--agy-qr-bg, #ffffff);
        color: var(--agy-qr-fg, #1f2937);
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.22), 0 2px 6px rgba(0, 0, 0, 0.12);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei UI", sans-serif;
        font-size: 12.5px;
        line-height: 1.35;
        user-select: none;
        -webkit-app-region: no-drag;
        app-region: no-drag;
        backdrop-filter: blur(12px);
      }
      #\${POP_ID} .agy-qr-item {
        display: flex;
        align-items: flex-start;
        gap: 9px;
        width: 100%;
        padding: 7px 9px;
        border: 0;
        border-radius: 7px;
        background: transparent;
        color: inherit;
        text-align: left;
        cursor: pointer;
        transition: background-color 120ms ease;
      }
      #\${POP_ID} .agy-qr-item:hover {
        background: var(--agy-qr-hover, rgba(128, 128, 128, 0.14));
      }
      #\${POP_ID} .agy-qr-icon {
        width: 15px;
        height: 15px;
        margin-top: 1px;
        flex-shrink: 0;
        opacity: 0.88;
      }
      #\${POP_ID} .agy-qr-title {
        font-weight: 500;
        font-size: 12.5px;
        display: block;
      }
      #\${POP_ID} .agy-qr-sub {
        font-size: 11px;
        opacity: 0.65;
        display: block;
        margin-top: 1px;
      }
      #\${POP_ID} .agy-qr-sep {
        height: 1px;
        margin: 4px 6px;
        background: var(--agy-qr-border, rgba(128, 128, 128, 0.18));
      }
    \`;
    document.head.appendChild(style);
  }

  function detectDarkMode() {
    if (document.documentElement.classList.contains("dark")) return true;
    const bg = getComputedStyle(document.body).backgroundColor || "";
    const m = bg.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/);
    if (!m) return window.matchMedia?.("(prefers-color-scheme: dark)")?.matches || false;
    const lum = (0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3])) / 255;
    return lum < 0.5;
  }

  function closePopover() {
    const pop = document.getElementById(POP_ID);
    if (pop) pop.remove();
  }

  let restarting = false;
  function stopRestart(btn, message) {
    restarting = false;
    btn.classList.remove("agy-qr-spinning");
    btn.removeAttribute("aria-busy");
    document.getElementById(ALERT_ID)?.remove();
    const alert = document.createElement("div");
    alert.id = ALERT_ID;
    alert.setAttribute("role", "alert");
    alert.textContent = message;
    document.body.appendChild(alert);
    setTimeout(() => alert.remove(), 7000);
  }

  async function doFullRestart(btn) {
    closePopover();
    if (restarting) return;
    restarting = true;
    document.getElementById(ALERT_ID)?.remove();
    btn.classList.add("agy-qr-spinning");
    btn.setAttribute("aria-busy", "true");
    try {
      const state = window.__AGY_QUICK_RESTART_STATE__;
      const response = await fetch(state.apiOrigin + "/restart", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Agy-Restart-Token": state.apiToken,
        },
        body: JSON.stringify({ mode: "full" }),
        signal: AbortSignal.timeout(${REQUEST_MS}),
      });
      if (!response.ok || (await response.json()).ok !== true) throw new Error("Restart failed");
      // Normally this document disappears. If it survives, restore the button.
      setTimeout(() => stopRestart(btn, getStrings().timeout), ${RETRY_MS});
    } catch {
      stopRestart(btn, getStrings().failed);
    }
  }

  function openPopover(btn) {
    const existing = document.getElementById(POP_ID);
    if (existing) {
      existing.remove();
      return;
    }
    const t = getStrings();
    const dark = detectDarkMode();
    const pop = document.createElement("div");
    pop.id = POP_ID;
    pop.style.setProperty("--agy-qr-bg", dark ? "rgba(24, 24, 28, 0.96)" : "rgba(255, 255, 255, 0.97)");
    pop.style.setProperty("--agy-qr-fg", dark ? "#f3f4f6" : "#1f2937");
    pop.style.setProperty("--agy-qr-border", dark ? "rgba(255, 255, 255, 0.12)" : "rgba(15, 23, 42, 0.12)");
    pop.style.setProperty("--agy-qr-hover", dark ? "rgba(255, 255, 255, 0.09)" : "rgba(15, 23, 42, 0.07)");

    const makeItem = (svgPath, title, sub, onClick) => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "agy-qr-item";
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", "2");
      svg.setAttribute("stroke-linecap", "round");
      svg.setAttribute("stroke-linejoin", "round");
      svg.setAttribute("class", "agy-qr-icon");
      svgPath.forEach((d) => {
        const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
        p.setAttribute("d", d);
        svg.appendChild(p);
      });
      const textWrap = document.createElement("span");
      const titleEl = document.createElement("span");
      titleEl.className = "agy-qr-title";
      titleEl.textContent = title;
      const subEl = document.createElement("span");
      subEl.className = "agy-qr-sub";
      subEl.textContent = sub;
      textWrap.appendChild(titleEl);
      textWrap.appendChild(subEl);
      item.appendChild(svg);
      item.appendChild(textWrap);
      item.addEventListener("click", (ev) => {
        ev.stopPropagation();
        onClick();
      });
      return item;
    };

    pop.appendChild(
      makeItem(
        ["M21 12a9 9 0 1 1-2.64-6.36", "M21 3v6h-6"],
        t.fullTitle,
        t.fullSub,
        () => doFullRestart(btn),
      ),
    );
    const sep = document.createElement("div");
    sep.className = "agy-qr-sep";
    pop.appendChild(sep);
    pop.appendChild(
      makeItem(
        ["M13 2 3 14h9l-1 8 10-12h-9l1-8z"],
        t.reloadTitle,
        t.reloadSub,
        () => {
          closePopover();
          window.location.reload();
        },
      ),
    );

    const rect = btn.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - 220));
    pop.style.left = left + "px";
    pop.style.top = Math.round(rect.bottom + 6) + "px";
    document.body.appendChild(pop);
  }

  function findSearchAnchor() {
    const byTid = document.querySelector('[data-testid="sidebar-search-button"]');
    if (byTid) return byTid;
    const buttons = Array.from(document.querySelectorAll("button"));
    let forwardFallback = null;
    for (const b of buttons) {
      if (b.id === BTN_ID) continue;
      const r = b.getBoundingClientRect();
      if (r.width === 0 || r.top > 60 || r.left > 360) continue;
      const labels = ["aria-label", "title"].map((attr) => (b.getAttribute(attr) || "").trim().toLowerCase());
      if (labels.some((s) => s.includes("search") || s.includes("搜索"))) return b;
      if (labels.some((s) => s.includes("forward") || s.startsWith("前进"))) forwardFallback = b;
    }
    return forwardFallback;
  }

  function resolveInsertionTarget(anchor) {
    const parent = anchor.parentElement;
    if (
      parent &&
      parent.children.length === 1 &&
      parent.parentElement &&
      getComputedStyle(parent.parentElement).display.includes("flex")
    ) {
      return parent;
    }
    return anchor;
  }

  function measureMetrics(anchor) {
    const anchorRect = anchor.getBoundingClientRect();
    const anchorSvg = anchor.querySelector("svg");
    const svgRect = anchorSvg?.getBoundingClientRect();
    const btnW = anchorRect.width >= 18 && anchorRect.width <= 40 ? Math.round(anchorRect.width) : 28;
    const btnH = anchorRect.height >= 18 && anchorRect.height <= 40 ? Math.round(anchorRect.height) : 28;
    const rawSvg = svgRect && svgRect.width >= 10 && svgRect.width <= 24 ? svgRect.width : 15;
    const iconSize = Math.round(Math.min(16, Math.max(13, rawSvg - 0.5)) * 10) / 10;
    const strokeWidth = anchorSvg?.getAttribute("stroke-width") || "1.75";

    let targetGap = null;
    const rowButtons = Array.from(document.querySelectorAll("button"))
      .filter((b) => b !== anchor && b.id !== BTN_ID)
      .map((b) => ({ el: b, r: b.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && Math.abs(r.top - anchorRect.top) < 10 && r.right <= anchorRect.left + 2)
      .sort((a, b) => b.r.right - a.r.right);
    if (rowButtons.length > 0) {
      const gap = Math.round(anchorRect.left - rowButtons[0].r.right);
      if (gap >= 0 && gap <= 24) targetGap = gap;
    }

    return { btnW, btnH, iconSize, strokeWidth, targetGap };
  }

  function createRestartButton(anchor, metrics) {
    const t = getStrings();
    const btn = document.createElement("button");
    btn.id = BTN_ID;
    btn.type = "button";
    btn.className = anchor.className || "";
    btn.setAttribute("aria-label", t.aria);
    btn.setAttribute("title", t.tip);
    btn.dataset.agyQuickRestart = String(VERSION);
    btn.style.width = metrics.btnW + "px";
    btn.style.height = metrics.btnH + "px";

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(metrics.iconSize));
    svg.setAttribute("height", String(metrics.iconSize));
    svg.style.width = metrics.iconSize + "px";
    svg.style.height = metrics.iconSize + "px";
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", metrics.strokeWidth);
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");

    const p1 = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p1.setAttribute("d", "M21 12a9 9 0 1 1-2.64-6.36");
    const p2 = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p2.setAttribute("d", "M21 3v6h-6");
    svg.appendChild(p1);
    svg.appendChild(p2);
    btn.appendChild(svg);

    btn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (restarting) return;
      if (ev.shiftKey) {
        doFullRestart(btn);
      } else {
        openPopover(btn);
      }
    });

    return btn;
  }

  function syncGap(anchor, btn, targetGap) {
    if (targetGap == null) return;
    btn.style.marginLeft = "0px";
    const aRect = anchor.getBoundingClientRect();
    const bRect = btn.getBoundingClientRect();
    if (aRect.width === 0 || bRect.width === 0) return;
    const actualGap = Math.round(bRect.left - aRect.right);
    const delta = targetGap - actualGap;
    if (Math.abs(delta) >= 2 && delta > -12 && delta < 24) {
      btn.style.marginLeft = delta + "px";
    }
  }

  function mount() {
    ensureStyle();
    const anchor = findSearchAnchor();
    if (!anchor || !anchor.parentElement) return false;
    const target = resolveInsertionTarget(anchor);
    const existing = document.getElementById(BTN_ID);
    if (existing && existing.dataset.agyQuickRestart === String(VERSION) && existing.previousElementSibling === target) {
      return true;
    }
    if (existing) existing.remove();
    const metrics = measureMetrics(anchor);
    const btn = createRestartButton(anchor, metrics);
    target.insertAdjacentElement("afterend", btn);
    syncGap(anchor, btn, metrics.targetGap);
    return true;
  }

  if (!window.__AGY_QUICK_RESTART_LISTENERS__) {
    window.__AGY_QUICK_RESTART_LISTENERS__ = true;
    document.addEventListener("click", (ev) => {
      const pop = document.getElementById(POP_ID);
      const btn = document.getElementById(BTN_ID);
      if (!pop) return;
      if (pop.contains(ev.target) || (btn && btn.contains(ev.target))) return;
      closePopover();
    }, true);

    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") closePopover();
    });

    let scheduled = false;
    const obs = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        const st = window.__AGY_QUICK_RESTART_STATE__;
        if (st && typeof st.mount === "function") {
          const existing = document.getElementById(BTN_ID);
          if (!existing || existing.dataset.agyQuickRestart !== String(st.version)) {
            st.mount();
          }
        }
      });
    });
    obs.observe(document.body, { childList: true, subtree: true });
  }

  window.__AGY_QUICK_RESTART_STATE__ = {
    version: VERSION,
    apiOrigin: API_ORIGIN,
    apiToken: API_TOKEN,
    mount,
  };

  return mount() ? "mounted" : "waiting-anchor";
})();`;
}

function startApiServer() {
  const token = randomBytes(24).toString('hex');
  return new Promise((resolvePromise, reject) => {
    const server = createServer(async (req, res) => {
      const origin = req.headers.origin || '';
      if (isAllowedOrigin(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Agy-Restart-Token');
        res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }
      if (req.headers['x-agy-restart-token'] !== token) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'forbidden' }));
        return;
      }
      if (req.method === 'POST' && req.url === '/restart') {
        try {
          const result = await triggerFullRestart();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(result));
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: err?.message || String(err) }));
        }
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'not-found' }));
    });
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolvePromise({
        server,
        token,
        origin: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

async function syncOnce(script) {
  const port = readDevToolsPort();
  if (!port) return;
  let targets;
  try {
    const resp = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2000) });
    if (!resp.ok) return;
    targets = await resp.json();
  } catch {
    return;
  }
  const pages = filterChatPages(Array.isArray(targets) ? targets : [], port);
  for (const page of pages) {
    try {
      await cdpCall(page.webSocketDebuggerUrl, 'Runtime.evaluate', {
        expression: script,
        returnByValue: true,
        awaitPromise: false,
      });
    } catch {
      // Retry on next interval
    }
  }
}

async function main() {
  const api = await startApiServer();
  const script = buildRendererScript({ apiOrigin: api.origin, token: api.token });
  let running = false;
  let stopped = false;

  const selfPath = fileURLToPath(import.meta.url);
  const watchPaths = [selfPath, join(import.meta.dirname, 'restart.mjs')];
  const initialMtimes = watchPaths.map((p) => {
    try { return statSync(p).mtimeMs; } catch { return 0; }
  });

  const tick = async () => {
    if (stopped || running) return;
    running = true;
    try {
      const changed = watchPaths.some((p, idx) => {
        if (!initialMtimes[idx]) return false;
        try { return statSync(p).mtimeMs !== initialMtimes[idx]; } catch { return false; }
      });
      if (changed) {
        stopped = true;
        clearInterval(timer);
        api.close().finally(() => process.exit(0));
        return;
      }
      await syncOnce(script);
    } catch {
      // Quietly retry
    } finally {
      running = false;
    }
  };

  const timer = setInterval(tick, 2000);
  timer.unref?.();
  await tick();

  const shutdown = () => {
    stopped = true;
    clearInterval(timer);
    api.close().finally(() => process.exit(0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((err) => {
    console.error('[agy-quick-restart]', err?.message || err);
    process.exit(1);
  });
}
