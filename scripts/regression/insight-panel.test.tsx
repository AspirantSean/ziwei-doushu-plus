/**
 * InsightPanel 回归：宫位点击防抖 + 取消、解读缓存、错误卡片。
 * 不打真实模型：用桩替换 fetch 与 React hooks，验证行为而不是渲染细节。
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

Object.assign(globalThis, { React });
const require = createRequire(import.meta.url);

// ─── 桩：hooks / fetch / localStorage / AbortController ───────────
type Effect = () => void | (() => void);
// useState 按调用位置存值：每次渲染从头按位置读，set 时写回同一位置——和 React 的行为一致
let hookIndex = 0;
const hookValues: unknown[] = [];
const effects: Effect[] = [];
let fetchCalls: { url: string; body: string; signal?: AbortSignal | null }[] = [];
let fetchResponder: ((body: string) => Response) | null = null;
const store = new Map<string, string>();
const resetHooks = () => { hookValues.length = 0; effects.length = 0; };

const ReactStub = {
  ...React,
  useState: (initial: unknown) => {
    const i = hookIndex++;
    if (!(i in hookValues)) hookValues[i] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
    return [hookValues[i], (next: unknown) => {
      hookValues[i] = typeof next === 'function' ? (next as (p: unknown) => unknown)(hookValues[i]) : next;
    }];
  },
  useRef: (v: unknown) => {
    const i = hookIndex++;
    if (!(i in hookValues)) hookValues[i] = { current: v };
    return hookValues[i] as { current: unknown };
  },
  useEffect: (fn: () => void) => { effects.push(fn); },
  useCallback: (fn: unknown) => fn,
};
const flush = () => { for (const e of effects.splice(0)) e(); };
/** 渲染一次：重置位置计数、调用组件、跑完 effect */
const render = (p: React.ReactElement) => { hookIndex = 0; const html = renderToStaticMarkup(p); flush(); return html; };

(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
};
(globalThis as Record<string, unknown>).fetch = async (url: string, init: RequestInit) => {
  fetchCalls.push({ url, body: String(init.body), signal: init.signal ?? null });
  if (!fetchResponder) throw new Error('no responder');
  return fetchResponder(String(init.body));
};

function sseResponse(chunks: string[]): Response {
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(c) { for (const ch of chunks) c.enqueue(enc.encode(ch)); c.close(); },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}
const ok = (text: string) => sseResponse([`data: ${JSON.stringify({ delta: { text } })}\n\n`, 'data: [DONE]\n\n']);
const err = (reason: string) => ok('**【暂不可用】**\n' + reason);

// ─── 加载组件 ────────────────────────────────────────────────
const src = require('node:fs').readFileSync(new URL('../../components/InsightPanel.tsx', import.meta.url), 'utf8');
const ts = require('typescript');
const output = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const mod: { default?: (p: Record<string, unknown>) => React.ReactElement } = {};
new Function('require', 'exports', output)((name: string) => {
  if (name === 'react') return ReactStub;
  if (name === 'framer-motion') {
    const passthrough = (props: object) => React.createElement('div', props, (props as { children?: React.ReactNode }).children);
    return { motion: new Proxy({}, { get: () => passthrough }), AnimatePresence: (p: { children?: React.ReactNode }) => React.createElement(React.Fragment, null, p.children) };
  }
  return require(name);
}, mod);
const InsightPanel = mod.default!;

const chart = require('../../lib/ziwei/algorithm').generateChart({ year: 1990, month: 6, day: 15, hour: 4, gender: 'male' });
const palaceAt = (b: number) => chart.palaces.find((p: { branch: number }) => p.branch === b);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function main(): Promise<void> {
// ─── 1. 首次挂载：自动发一次总览请求；命中缓存后不再发 ─────────
{
  fetchCalls = []; fetchResponder = () => ok('总览正文'); store.clear(); resetHooks();
  const p1 = React.createElement(InsightPanel, { chart, selectedPalace: null, selectedSiHua: null });
  render(p1);
  await sleep(20);
  assert.equal(fetchCalls.length, 1, '挂载后自动请求一次命格总览');
  const html1 = render(p1);
  assert.match(html1, /总览正文/, '总览正文显示出来');

  // 同一张盘再挂载一次：命中缓存，不发请求
  fetchCalls = []; resetHooks();
  const p2 = React.createElement(InsightPanel, { chart, selectedPalace: null, selectedSiHua: null });
  render(p2);
  await sleep(20);
  assert.equal(fetchCalls.length, 0, '同一张盘再打开：命中缓存，不发请求');
  assert.match(render(p2), /总览正文/, '缓存的总览正文显示出来');

  // 换一张盘：缓存键不同，重新请求
  const other = require('../../lib/ziwei/algorithm').generateChart({ year: 1991, month: 6, day: 15, hour: 4, gender: 'male' });
  fetchCalls = []; resetHooks();
  render(React.createElement(InsightPanel, { chart: other, selectedPalace: null, selectedSiHua: null }));
  await sleep(20);
  assert.equal(fetchCalls.length, 1, '换一张盘：缓存不命中，重新请求');
  console.log('InsightPanel caches overview per chart');
}

// ─── 2. 宫位防抖：300ms 内连点三个宫位，只发一次请求（最后那个）─────────
{
  fetchCalls = []; fetchResponder = () => ok('宫位解读'); store.clear(); resetHooks();
  const renderSel = (sel: unknown) => render(React.createElement(InsightPanel, { chart, selectedPalace: sel, selectedSiHua: null }));
  renderSel(null);
  await sleep(20);
  const before = fetchCalls.length;
  renderSel(palaceAt(0)); renderSel(palaceAt(1)); renderSel(palaceAt(2));
  await sleep(50);
  assert.equal(fetchCalls.length, before, '300ms 内不发请求（防抖中）');
  await sleep(400);
  assert.equal(fetchCalls.length, before + 1, '防抖结束只发一次');
  assert.match(fetchCalls[fetchCalls.length - 1].body, /命宫/, '发的是最后点的那个宫位');
  console.log('InsightPanel debounces rapid palace clicks to the last one');
}

// ─── 3. 错误走流：显示成错误卡片，原因保留，带重试 ──────────────
{
  fetchCalls = []; fetchResponder = () => err('DeepSeek 账户余额不足，请前往 DeepSeek 平台充值'); store.clear(); resetHooks();
  render(React.createElement(InsightPanel, { chart, selectedPalace: null, selectedSiHua: null }));
  await sleep(20);
  const html = render(React.createElement(InsightPanel, { chart, selectedPalace: null, selectedSiHua: null }));
  assert.match(html, /解读暂不可用/, '显示错误卡片标题');
  assert.match(html, /余额不足/, '错误原因保留，不被丢弃');
  assert.match(html, /重试/, '有重试按钮');
  assert.equal(html.includes('【暂不可用】'), false, '内部标记不外露');
  assert.doesNotMatch(html, /role="alert"[^>]*>[\s\S]*命理解读/, '错误卡片不冒充 AI 回复');
  console.log('InsightPanel renders streamed errors as actionable cards');
}

// ─── 4. 错误后的缓存：出错的内容不进缓存 ─────────────────────
{
  fetchCalls = []; fetchResponder = () => ok('重试后的正文'); resetHooks();
  render(React.createElement(InsightPanel, { chart, selectedPalace: null, selectedSiHua: null }));
  await sleep(20);
  assert.equal(fetchCalls.length, 1, '上次出错没进缓存，这次仍会请求');
  console.log('InsightPanel does not cache error responses');
}


}

main().catch(e => { console.error(e); process.exitCode = 1; });
