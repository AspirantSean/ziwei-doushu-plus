/**
 * InsightPanel 回归。
 *
 * 一直要守住的：挂载自动生成命格并按盘缓存、宫位点击防抖、流内错误显示成带重试的错误卡片、出错不进缓存。
 * 「标签即视图」之后的：切换不往下堆、追问只属于自己那个视图、宫位解读单独成视图不盖主题解读、
 * 生成期间可以切换并在后台写完、同时最多三个其余排队。
 *
 * 不打真实模型：用桩替换 fetch 与 React hooks，验证行为而不是渲染细节。
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Palace, ZiweiChart } from '../../lib/ziwei/types';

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

/** 一个先不结束的流：模拟「还在写」的解读，之后由测试决定何时写一段、何时结束 */
interface Held { push: (text: string) => void; finish: () => void }
function heldStream(): { response: Response; held: Held } {
  const enc = new TextEncoder();
  let ctrl: ReadableStreamDefaultController<Uint8Array> | null = null;
  const stream = new ReadableStream<Uint8Array>({ start(c) { ctrl = c; } });
  return {
    response: new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } }),
    held: {
      push: text => ctrl?.enqueue(enc.encode(`data: ${JSON.stringify({ delta: { text } })}\n\n`)),
      finish: () => { try { ctrl?.enqueue(enc.encode('data: [DONE]\n\n')); ctrl?.close(); } catch { /* 已经关了 */ } },
    },
  };
}

// ─── 加载组件 ────────────────────────────────────────────────
const src = require('node:fs').readFileSync(new URL('../../components/InsightPanel.tsx', import.meta.url), 'utf8');
const ts = require('typescript');
const output = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const mod: { default?: (p: Record<string, unknown>) => React.ReactElement } = {};
new Function('require', 'exports', output)((name: string) => {
  if (name === 'react') return ReactStub;
  if (name === 'framer-motion') {
    // 动效组件一律透传：只验证行为。动效专用的属性不带到元素上，免得 React 报不认识的属性
    const passthrough = (props: object) => {
      const { initial, animate, exit, transition, ...rest } = props as Record<string, unknown>;
      void initial; void animate; void exit; void transition;
      return React.createElement('div', rest, (rest as { children?: React.ReactNode }).children);
    };
    return {
      motion: new Proxy({}, { get: () => passthrough }),
      MotionConfig: (p: { children?: React.ReactNode }) => React.createElement(React.Fragment, null, p.children),
      AnimatePresence: (p: { children?: React.ReactNode }) => React.createElement(React.Fragment, null, p.children),
    };
  }
  return require(name);
}, mod);
const InsightPanel = mod.default!;

const chart = require('../../lib/ziwei/algorithm').generateChart({ year: 1990, month: 6, day: 15, hour: 4, gender: 'male' }) as ZiweiChart;
const palaceAt = (b: number) => chart.palaces.find((p: { branch: number }) => p.branch === b) as Palace;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// ─── 操作面板：直接调用组件拿元素树，找到控件后触发它 ─────────────────
type AnyProps = Record<string, unknown>;
type El = React.ReactElement<AnyProps & { children?: React.ReactNode }>;

/** 铺平元素树；函数组件（错误卡片、等待提示、动效透传）就地调用一层，它们都不用 hooks */
function flatten(node: React.ReactNode, out: El[]): void {
  if (node === null || node === undefined || typeof node === 'boolean') return;
  if (Array.isArray(node)) { for (const n of node) flatten(n, out); return; }
  if (typeof node !== 'object') return; // 文本
  const el = node as El;
  out.push(el);
  if (typeof el.type === 'function') {
    flatten((el.type as (p: AnyProps) => React.ReactNode)(el.props), out);
    return;
  }
  flatten(el.props?.children, out);
}

function textOf(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return textOf((node as El).props?.children);
}

/** 调用一次组件拿元素树：不渲染，也不把它登记的 effect 留到下次渲染去跑 */
function controls(props: AnyProps): El[] {
  const mark = effects.length;
  hookIndex = 0;
  const out: El[] = [];
  flatten(InsightPanel(props), out);
  effects.length = mark;
  return out;
}

function findControl(props: AnyProps, pred: (el: El) => boolean, what: string): El {
  const el = controls(props).find(pred);
  assert.ok(el, `找不到${what}`);
  return el;
}
const buttonWith = (text: string) => (e: El): boolean => e.type === 'button' && textOf(e) === text;
const tabWith = (label: string) => (e: El): boolean => e.type === 'button' && textOf(e).startsWith(label);
const onClick = (el: El) => (el.props as { onClick: () => void }).onClick();
const clickTab = (props: AnyProps, label: string) => onClick(findControl(props, tabWith(label), `标签「${label}」`));
const clickButton = (props: AnyProps, text: string) => onClick(findControl(props, buttonWith(text), `按钮「${text}」`));
const clickClose = (props: AnyProps) =>
  onClick(findControl(props, e => e.type === 'button' && e.props['aria-label'] === '收起这段解读', '收起按钮'));
const tabDisabled = (props: AnyProps, label: string) =>
  Boolean(findControl(props, tabWith(label), `标签「${label}」`).props.disabled);
const typeFollowUp = (props: AnyProps, text: string) => {
  const input = findControl(props, e => e.type === 'input' && e.props.id === 'insight-followup', '追问输入框');
  (input.props as unknown as { onChange: (e: { target: { value: string } }) => void }).onChange({ target: { value: text } });
};

/** 渲染一次：重置位置计数、出 HTML、跑完 effect */
const render = (p: React.ReactElement): string => { hookIndex = 0; const html = renderToStaticMarkup(p); flush(); return html; };
type PanelProps = { chart: ZiweiChart; selectedPalace?: Palace | null; selectedSiHua?: null };
const P = (over: Partial<PanelProps> = {}): PanelProps => ({ chart, selectedPalace: null, selectedSiHua: null, ...over });
const show = (props: PanelProps): string => render(React.createElement(InsightPanel, props));
const lastBody = () => (JSON.parse(fetchCalls[fetchCalls.length - 1].body) as { messages: { role: string; content: string }[] }).messages;

async function main(): Promise<void> {
// ─── 1. 首次挂载：自动发一次总览请求；命中缓存后不再发 ─────────
{
  fetchCalls = []; fetchResponder = () => ok('总览正文'); store.clear(); resetHooks();
  show(P());
  await sleep(20);
  assert.equal(fetchCalls.length, 1, '挂载后自动请求一次命格总览');
  assert.match(show(P()), /总览正文/, '总览正文显示出来');

  // 同一张盘再挂载一次：命中缓存，不发请求
  fetchCalls = []; resetHooks();
  show(P());
  await sleep(20);
  assert.equal(fetchCalls.length, 0, '同一张盘再打开：命中缓存，不发请求');
  assert.match(show(P()), /总览正文/, '缓存的总览正文显示出来');

  // 换一张盘：缓存键不同，重新请求
  const other = require('../../lib/ziwei/algorithm').generateChart({ year: 1991, month: 6, day: 15, hour: 4, gender: 'male' }) as ZiweiChart;
  fetchCalls = []; resetHooks();
  show({ chart: other, selectedPalace: null, selectedSiHua: null });
  await sleep(20);
  assert.equal(fetchCalls.length, 1, '换一张盘：缓存不命中，重新请求');
  console.log('InsightPanel caches overview per chart');
}

// ─── 2. 宫位防抖：300ms 内连点三个宫位，只发一次请求（最后那个）─────────
{
  fetchCalls = []; fetchResponder = () => ok('宫位解读'); store.clear(); resetHooks();
  const renderSel = (sel: Palace | null) => show(P({ selectedPalace: sel }));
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
  show(P());
  await sleep(20);
  const html = show(P());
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
  show(P());
  await sleep(20);
  assert.equal(fetchCalls.length, 1, '上次出错没进缓存，这次仍会请求');
  console.log('InsightPanel does not cache error responses');
}

// ─── 5. 标签即视图：切到感情只显示感情，切回命格还在，都不重新请求 ────
{
  fetchCalls = []; fetchResponder = body => ok(body.includes('感情婚姻运') ? '感情正文' : '总览正文'); store.clear(); resetHooks();
  const p = P();
  show(p);
  await sleep(20);
  clickTab(p, '感情'); show(p);
  await sleep(20);
  let html = show(p);
  assert.match(html, /感情正文/, '感情的解读显示出来');
  assert.doesNotMatch(html, /总览正文/, '命格的解读不跟在下面堆着');
  assert.equal(fetchCalls.length, 2, '点了感情：只多发一次请求');

  clickTab(p, '命格');
  html = show(p);
  assert.match(html, /总览正文/, '切回命格：原来的解读还在');
  assert.doesNotMatch(html, /感情正文/, '感情的解读不跟着过来');
  assert.equal(fetchCalls.length, 2, '切回来不重新请求');
  console.log('InsightPanel switches topics as views instead of stacking messages');
}

// ─── 6. 宫位单独成视图：不盖主题解读；收起或取消选中都回到主题 ────────
{
  fetchCalls = []; fetchResponder = body => ok(body.includes('重点分析【') ? '宫位正文' : '总览正文'); store.clear(); resetHooks();
  const p = P();
  show(p);
  await sleep(20);

  const ps = P({ selectedPalace: palaceAt(2) });
  show(ps);
  await sleep(400);
  let html = show(ps);
  assert.match(html, /宫位正文/, '显示这个宫的解读');
  assert.match(html, /宫位 · 命宫/, '头部一行写明看的是哪个宫');
  assert.doesNotMatch(html, /总览正文/, '正文区只有宫位解读');

  clickTab(ps, '命格');
  html = show(ps);
  assert.match(html, /总览正文/, '宫位解读没有盖掉命格解读');
  assert.equal(fetchCalls.length, 2, '切回主题不重新请求');

  // 点了一个宫马上又收起：不为这个宫花调用
  const p0 = P({ selectedPalace: palaceAt(0) });
  show(p0);
  clickClose(p0);
  await sleep(400);
  html = show(p0);
  assert.match(html, /总览正文/, '点收起：回到刚才的主题');
  assert.equal(fetchCalls.length, 2, '收起得比防抖还快：这个宫不请求');

  const p1 = P({ selectedPalace: palaceAt(1) });
  show(p1);
  await sleep(400);
  assert.match(show(p1), /宫位正文/, '点另一个宫：切到它的解读');
  assert.match(show(p1), /宫位 · 兄弟宫/, '引擎给的宫名不带「宫」字，行标签里补齐');
  show(P({ selectedPalace: null }));
  html = show(P({ selectedPalace: null }));
  assert.match(html, /总览正文/, '在盘上取消选中：收起宫位解读');
  assert.doesNotMatch(html, /宫位正文/, '正文区不再有宫位解读');
  console.log('InsightPanel keeps palace readings in their own view');
}

// ─── 7. 生成期间可以切换：命格还在写就点感情；命格在后台写完 ───────────
{
  fetchCalls = []; store.clear(); resetHooks();
  const overview = heldStream();
  fetchResponder = body => (body.includes('感情婚姻运') ? ok('感情正文') : overview.response);
  const p = P();
  show(p);
  await sleep(20);
  assert.equal(fetchCalls.length, 1, '命格在写');
  assert.equal(tabDisabled(p, '感情'), false, '命格还在写，标签也照常可点');

  clickTab(p, '感情'); show(p);
  await sleep(20);
  let html = show(p);
  assert.match(html, /感情正文/, '不用等命格写完，立刻切到感情');
  assert.equal(fetchCalls.length, 2, '只多发感情的请求');

  overview.held.push('总览前半');
  await sleep(20);
  overview.held.finish();
  await sleep(30);
  clickTab(p, '命格');
  html = show(p);
  assert.match(html, /总览前半/, '命格在后台写完了，切回去就是写完的那篇');
  assert.doesNotMatch(html, /感情正文/, '感情的解读不跟着过来');
  assert.equal(fetchCalls.length, 2, '后台写完不另发请求');
  console.log('InsightPanel lets the user switch topics while another reading streams');
}

// ─── 8. 并发上限：同时最多三个在写，其余排队等位置 ────────────────
{
  fetchCalls = []; store.clear(); resetHooks();
  const open: { body: string; held: Held }[] = [];
  fetchResponder = body => { const h = heldStream(); open.push({ body, held: h.held }); return h.response; };
  const p = P();
  show(p);
  await sleep(20);
  for (const label of ['感情', '事业', '财运', '健康', '性格']) { clickTab(p, label); show(p); }
  await sleep(30);
  assert.equal(fetchCalls.length, 3, '同时只写三个：命格、感情、事业');
  assert.equal(tabDisabled(p, '财运'), false, '排队的标签也照常可点');

  const career = open.find(h => h.body.includes('事业运'));
  assert.ok(career, '事业的请求已经发出');
  career.held.finish();
  await sleep(30);
  assert.equal(fetchCalls.length, 4, '空出一个位置，排队的财运开始');

  for (const h of open) h.held.finish();
  await sleep(30);
  console.log('InsightPanel caps concurrent readings and queues the rest');
}

// ─── 9. 追问只属于自己那个视图：历史不带别的主题，回答也不串 ────────────
{
  fetchCalls = []; store.clear(); resetHooks();
  fetchResponder = body => ok(body.includes('今年有桃花') ? '桃花回答' : body.includes('感情婚姻运') ? '感情正文' : '总览正文');
  const p = P();
  show(p);
  await sleep(20);
  clickTab(p, '感情'); show(p);
  await sleep(20);

  typeFollowUp(p, '今年有桃花吗');
  clickButton(p, '追问'); show(p);
  await sleep(20);
  let html = show(p);
  const sent = lastBody();
  assert.deepEqual(sent.map(m => m.role), ['user', 'assistant', 'user'], '历史是：感情的提示词、感情的解读、这次的问题');
  assert.match(sent[0].content, /感情婚姻运/, '带的是感情的提示词');
  assert.equal(sent[1].content, '感情正文', '带的是感情的解读');
  assert.equal(sent[2].content, '今年有桃花吗', '最后是这次的问题');
  assert.doesNotMatch(JSON.stringify(sent), /命格总览|总览正文/, '不夹带命格那一篇');
  assert.match(html, /桃花回答/, '回答显示在感情下面');

  clickTab(p, '命格');
  html = show(p);
  assert.match(html, /总览正文/, '命格的解读还在');
  assert.doesNotMatch(html, /今年有桃花吗|桃花回答/, '感情下面的追问不串到命格里');
  console.log('InsightPanel scopes follow-up threads to their own view');
}

// ─── 10. 解读出错后点重试：重新请求，成功后错误卡片消失 ─────────────
{
  let calls = 0;
  fetchCalls = []; fetchResponder = () => (calls++ === 0 ? err('请求过于频繁，请稍后再试') : ok('重试后正文')); store.clear(); resetHooks();
  const p = P();
  show(p);
  await sleep(20);
  assert.match(show(p), /解读暂不可用/, '先出错');

  clickButton(p, '重试'); show(p);
  await sleep(20);
  const html = show(p);
  assert.match(html, /重试后正文/, '重试后正文显示出来');
  assert.doesNotMatch(html, /解读暂不可用/, '错误卡片消失');
  console.log('InsightPanel retries a failed reading on request');
}

// ─── 11. 追问出错：解读正文还在，卡片可以重试，重发的是同一个问题 ──────
{
  let asks = 0;
  fetchCalls = []; store.clear(); resetHooks();
  fetchResponder = body => (body.includes('今年如何') ? (asks++ === 0 ? err('请求过于频繁，请稍后再试') : ok('二次回答')) : ok('总览正文'));
  const p = P();
  show(p);
  await sleep(20);

  typeFollowUp(p, '今年如何');
  clickButton(p, '追问'); show(p);
  await sleep(20);
  let html = show(p);
  assert.match(html, /解读暂不可用/, '追问的回答显示成错误卡片');
  assert.match(html, /总览正文/, '解读正文不受影响');

  clickButton(p, '重试'); show(p);
  await sleep(20);
  html = show(p);
  assert.match(html, /二次回答/, '重试后回答显示出来');
  assert.doesNotMatch(html, /解读暂不可用/, '错误卡片消失');
  const sent = lastBody();
  assert.equal(sent[sent.length - 1].content, '今年如何', '重发的是同一个问题');
  assert.equal(sent.filter(m => m.content === '今年如何').length, 1, '问题只带一次');
  console.log('InsightPanel retries a failed follow-up answer');
}
}

main().catch(e => { console.error(e); process.exitCode = 1; });
