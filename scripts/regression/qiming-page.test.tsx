/**
 * 起名页与合盘页的服务端渲染冒烟（不调用 AI、不依赖生成的字库）。
 * 抓的是「类型检查过了、一渲染就崩」的那类错误：未定义变量、错误 hook 用法、组件导入缺失。
 * 做法照 chart-demo-layout.test.tsx：把页面源码转译后用桩替换依赖，再真正渲染。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import NameCard from '../../components/qiming/NameCard';
import MethodNotes from '../../components/qiming/MethodNotes';
import NamingOptions, { DEFAULT_OPTIONS } from '../../components/qiming/NamingOptions';
import { namingRequestToParams, paramsToNamingRequest } from '../../lib/qiming/share';
import type { NameCandidate } from '../../lib/qiming/types';

Object.assign(globalThis, { React });
const require = createRequire(import.meta.url);

function loadPage(file: string, stubs: Record<string, unknown>, hooks: Record<string, unknown>) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports: { default?: () => React.ReactElement } = {};
  const stubRequire = (name: string) => {
    if (name === 'react') return { ...React, ...hooks };
    if (name in stubs) return stubs[name];
    return require(name);
  };
  new Function('require', 'exports', output)(stubRequire, exports);
  assert.ok(exports.default, `${file} 应有默认导出`);
  return exports.default;
}

// ─── 起名页：首屏（挂载前）──────────────────────────────────
{
  const noop = () => {};
  const page = loadPage('../../app/qiming/page.tsx', {
    'next/navigation': { useRouter: () => ({ push: noop }) },
    '@/components/BirthForm': { default: () => null },
    '@/components/qiming/NameCard': { default: NameCard },
    '@/components/qiming/MethodNotes': { default: MethodNotes },
    '@/components/qiming/NamingOptions': { default: NamingOptions, DEFAULT_OPTIONS },
    '@/components/ThemeProvider': { useTheme: () => ({ theme: 'light' }) },
    '@/lib/qiming/history': { useNamingHistory: () => ({ entries: [], favorites: [], favoriteNames: [], save: () => '', toggleFavorite: noop, saveExplain: noop, remove: noop, clear: noop }) },
    '@/lib/qiming/share': { namingRequestToParams, paramsToNamingRequest },
  }, {
    // 服务端渲染时：mounted=false，表单与条件区都不渲染
    useState: (initial: unknown) => [typeof initial === 'function' ? initial() : initial, noop],
    useRef: (v: unknown) => ({ current: v }),
    useMemo: (fn: () => unknown) => fn(),
    useCallback: (fn: unknown) => fn,
    useEffect: noop,
  });
  const html = renderToStaticMarkup(page());
  assert.match(html, /宝宝起名/, '应有页面标题');
  assert.match(html, /开始起名/, '应有开始按钮');
  assert.match(html, /方法说明/, '应有方法说明折叠块');
  assert.doesNotMatch(html, /爸爸/, '挂载前不渲染父母表单');
  console.log('Qiming page server-renders its first screen');
}

// ─── 起名页：挂载后（条件区 + 从网址参数还原）────────────────
// renderToStaticMarkup 是一次性渲染，effect 里的 setMounted 不会反映出来，
// 所以把 mounted 的初始值设为 true，直接渲染「挂载后」的那一帧。
{
  const noop = () => {};
  let hookIndex = 0;
  const page = loadPage('../../app/qiming/page.tsx', {
    'next/navigation': { useRouter: () => ({ push: noop }) },
    '@/components/BirthForm': { default: () => React.createElement('div', null, '爸爸表单') },
    '@/components/qiming/NameCard': { default: NameCard },
    '@/components/qiming/MethodNotes': { default: MethodNotes },
    '@/components/qiming/NamingOptions': { default: NamingOptions, DEFAULT_OPTIONS },
    '@/components/ThemeProvider': { useTheme: () => ({ theme: 'dark' }) },
    '@/lib/qiming/history': { useNamingHistory: () => ({ entries: [], favorites: [], favoriteNames: [], save: () => '', toggleFavorite: noop, saveExplain: noop, remove: noop, clear: noop }) },
    '@/lib/qiming/share': { namingRequestToParams, paramsToNamingRequest },
  }, {
    useState: (initial: unknown) => {
      const i = hookIndex++;
      // 第 1 个 useState 是 mounted
      const value = i === 0 ? true : typeof initial === 'function' ? initial() : initial;
      return [value, noop];
    },
    useRef: (v: unknown) => ({ current: v }),
    useMemo: (fn: () => unknown) => fn(),
    useCallback: (fn: unknown) => fn,
    useEffect: noop,
  });
  const html = renderToStaticMarkup(page());
  assert.equal((html.match(/爸爸表单/g) ?? []).length, 2, '挂载后渲染父母两张表单');
  assert.match(html, /起名条件/, '挂载后渲染条件区');
  assert.match(html, /还不知道/, '性别默认「还不知道」');
  assert.match(html, /双名/, '默认双名');
  assert.match(html, /按传统五格数理筛选/, '五格开关默认关闭但可见');
  // 顶栏颜色由 globals.css 的 .page-topbar / [data-theme=dark] .page-topbar 负责，组件只负责类名
  assert.match(html, /class="page-topbar"/, '顶栏用统一的 .page-topbar 类');
  console.log('Qiming page renders the form section once mounted');
}

// ─── 网址参数还原 → 条件表单能收到 ──────────────────────────
{
  const restored = paramsToNamingRequest(new URLSearchParams(
    'fy=1990&fm=1&fd=1&fh=8&fmi=0&fg=m&fn=%E5%BC%A0%E4%BC%9F&my=1992&mm=6&md=15&mu=1&mg=f&sn=%E5%BC%A0&gd=b&ds=2027-03-01&de=2027-04-15&st=shijing.tangsong&wg=1&nl=1&av=%E4%BC%9F&ah=1',
  ));
  assert.ok(restored, '参数能还原成请求');
  assert.equal(restored.surname, '张');
  assert.equal(restored.gender, 'boy');
  assert.equal(restored.dueStart, '2027-03-01');
  assert.deepEqual(restored.styles, ['shijing', 'tangsong']);
  assert.equal(restored.useWuge, true);
  assert.equal(restored.nameLength, 1);
  assert.equal(restored.avoidHomophone, true);
  assert.equal(restored.mother.unknownTime, true);
  // 往返：还原出的请求再编码，解回来一致
  const again = paramsToNamingRequest(namingRequestToParams(restored))!;
  assert.deepEqual(again, restored, '网址参数往返一致');
  console.log('Qiming URL params round-trip');
}
// ─── 候选卡片：渲染一个候选，含逐字说明的展开态 ──────────────
{
  const candidate: NameCandidate = {
    name: '子衿', fullName: '张子衿', pinyin: 'zhāng zǐ jīn', tag: 'neutral', meaning: '取自《诗经》「青青子衿」',
    source: { id: 'sj-012', collection: '诗经', title: '郑风·子衿', author: '', text: '青青子衿，悠悠我心。', match: 'contiguous' },
    stars: 4, scores: { source: 100, phonetics: 70, zodiac: 90, bazi: null, shape: 40, total: 79 },
    notes: ['「子」是多音字'],
    chars: [{ char: '子', kx: 3, bs: 3, wx: '水', rad: '子', st: '独体', def: '古代指儿女', pinyin: 'zǐ / zi', isPolyphonic: true,
      zodiac: [{ zodiac: '马', verdict: '宜', hardTaboo: false, reasons: ['子（水）：三合局'] }] }],
    wuge: null, bestHours: null,
  };
  const html = renderToStaticMarkup(<NameCard candidate={candidate} favorite={false} onToggleFavorite={() => {}} />);
  const tagArea = html.slice(html.indexOf('★★★★') , html.indexOf('★★★★') + 900);
  assert.match(html, /张子衿/);
  assert.match(html, /★★★★☆/);
  assert.match(html, /男女通用/);
  assert.match(html, /郑风·子衿/);
  // React 静态标记会在相邻的文本表达式之间插入 <!-- -->
  assert.match(tagArea, /出处.{0,12}优/, `各维度结论标签；实际渲染：${tagArea}`);
  assert.match(html, /音律.{0,12}良/, '音律 85 分记为「良」');
  assert.doesNotMatch(html, /八字/, '没填预产期时不显示八字标签');
  assert.doesNotMatch(html, /康熙笔画/, '逐字说明默认收起');
  console.log('NameCard renders stars, tags and source');
}

// ─── 合盘页：「给宝宝起名」按钮 ────────────────────────────
// 两个 BirthForm 桩在挂载时各自上报一份（不完整的）表单，模拟信息没填齐。
{
  const noop = () => {};
  let pushed: string | null = null;
  const page = loadPage('../../app/heming/page.tsx', {
    'next/navigation': { useRouter: () => ({ push: (url: string) => { pushed = url; } }) },
    '@/components/BirthForm': { default: () => null },
    '@/components/ThemeProvider': { useTheme: () => ({ theme: 'light' }) },
  }, {
    useState: (initial: unknown) => [typeof initial === 'function' ? initial() : initial, noop],
    useRef: (v: unknown) => ({ current: v }),
    useCallback: (fn: unknown) => fn,
    useEffect: noop,
  });
  const html = renderToStaticMarkup(page());
  assert.match(html, /给宝宝起名/, '合盘页应有「给宝宝起名」按钮');
  // 没填齐时 disabled：找到按钮起始标签，确认它带 disabled 属性
  const btnStart = html.lastIndexOf('<button', html.indexOf('给宝宝起名'));
  const btnTag = html.slice(btnStart, html.indexOf('>', btnStart));
  assert.ok(/\sdisabled=""/.test(btnTag), '信息没填齐时按钮禁用；实际：' + btnTag);
  assert.equal(pushed, null);
  console.log('Heming page exposes a disabled naming button until both forms are complete');
}

console.log('Qiming page render regressions passed');
