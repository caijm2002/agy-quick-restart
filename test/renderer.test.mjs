import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { setImmediate as flush } from 'node:timers/promises';
import { buildRendererScript } from '../sidecars/restart_btn/main.mjs';
import { RETRY_MS } from '../sidecars/restart_btn/restart.mjs';

// Small DOM fixture for the real injected script. No browser, service or network.
function render(labels, fetch) {
  const nodes = new Map(), timers = new Map();
  let reloads = 0;
  function element() {
    const attrs = new Map(), classes = new Set(), listeners = new Map();
    return {
      dataset: {}, style: { setProperty() {} }, children: [],
      classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) },
      setAttribute: (k,v) => attrs.set(k,v), getAttribute: k => attrs.get(k),
      removeAttribute: k => attrs.delete(k), querySelector: () => null,
      getBoundingClientRect: () => ({ width: 26, height: 26, top: 6, bottom: 32, left: 40, right: 66 }),
      addEventListener: (k,fn) => listeners.set(k,fn),
      click(shiftKey = false) { listeners.get('click')({ shiftKey, preventDefault() {}, stopPropagation() {} }); },
      appendChild(child) {
        if (child.id) nodes.set(child.id, child);
        child.parentElement = this;
        this.children.push(child);
      },
      insertAdjacentElement(where, button) {
        assert.equal(where, 'afterend');
        this.parentElement.appendChild(button);
        button.previousElementSibling = this;
      },
      remove() { nodes.delete(this.id); },
    };
  }
  const head = element(), body = element();
  const buttons = labels.map(([aria, title]) => {
    const b = element();
    if (aria) b.setAttribute('aria-label', aria);
    if (title) b.setAttribute('title', title);
    body.appendChild(b);
    return b;
  });
  const document = {
    head, body, documentElement: Object.assign(element(), { lang: 'zh' }),
    querySelector: () => null, querySelectorAll: () => buttons,
    createElement: element, createElementNS: element,
    getElementById: (id) => nodes.get(id), addEventListener() {},
  };
  const window = { innerWidth: 800, location: { hostname: 'localhost', reload: () => reloads++ } };
  window.top = window;
  const context = {
    window, document, location: window.location, fetch, AbortSignal,
    MutationObserver: class { observe() {} },
    getComputedStyle: () => ({ backgroundColor: 'rgb(255, 255, 255)' }),
    setTimeout: (fn, ms) => timers.set(ms, fn),
  };
  const script = buildRendererScript({ apiOrigin: 'http://localhost', token: 'test' });
  const mount = () => runInNewContext(script, context);
  assert.equal(mount(), 'mounted');
  const get = (name) => nodes.get('agy-quick-restart-' + name);
  return { buttons, get, mount, timers, reloads: () => reloads };
}

test('Forward as title, aria-label or both works in Chinese and English', () => {
  for (const labels of [[' 前进 '], [null, '前进'], ['前进', '前进'], ['Forward'], [null, '前进 (Alt+→)']]) {
    const { buttons, get } = render([labels]);
    assert.equal(get('btn').previousElementSibling, buttons[0]);
  }
});

test('search wins, repeated mounts preserve the button and CSS, and missing CSS recovers', () => {
  const { buttons, get, mount } = render([['前进'], ['搜索']]);
  const btn = get('btn'), style = get('style');
  assert.equal(btn.previousElementSibling, buttons[1]);
  assert.equal(mount(), 'updated');
  assert.equal(get('style'), style);
  assert.equal(get('btn'), btn);
  style.remove();
  mount();
  assert.ok(get('style'));
  assert.notEqual(get('style'), style);
});

test('HTTP, application and network errors all stop the spinner and allow retry', async () => {
  const failures = [
    () => Response.json({ ok: true }, { status: 500 }),
    () => Response.json({ ok: false }),
    () => { throw new Error('offline'); },
  ];
  let requests = 0;
  const { get } = render([['搜索']], async () => failures[requests++]());
  const btn = get('btn');
  for (const _ of failures) {
    btn.click(true);
    assert.ok(btn.classList.contains('agy-qr-spinning'));
    await flush();
    assert.equal(btn.classList.contains('agy-qr-spinning'), false);
    assert.equal(get('alert').getAttribute('role'), 'alert');
    assert.match(get('alert').textContent, /重启失败/);
  }
  assert.equal(requests, 3);
});

test('repeated clicks during restart are ignored, but a surviving window unlocks', async () => {
  let count = 0;
  const { get, timers } = render([['搜索']], async () => { count++; return Response.json({ ok: true }); });
  const btn = get('btn');
  btn.click(true);
  btn.click(true);
  await flush();
  assert.equal(count, 1);
  assert.equal(btn.getAttribute('aria-busy'), 'true');
  timers.get(RETRY_MS)();
  assert.match(get('alert').textContent, /尚未退出/);
  btn.click(true);
  await flush();
  assert.equal(count, 2);
});

test('reload from the menu only refreshes the current page', () => {
  const { get, reloads } = render([['搜索']]);
  get('btn').click();
  get('popover').children[2].click();
  assert.equal(reloads(), 1);
  assert.equal(get('popover'), undefined);
});
