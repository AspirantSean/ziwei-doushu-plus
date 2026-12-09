/**
 * 周公解梦各页面的服务端渲染冒烟（不调用 AI、不联网）。
 * 抓的是「类型检查过了、一渲染就崩」的那类错误：未定义变量、错误的 hook 用法、组件导入缺失。
 * 做法照 qiming-page.test.tsx：把页面源码转译后用桩替换依赖，再真正渲染。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { ENTRIES, findEntry } from '../../lib/jiemeng/entries';
import { publicPack } from '../../lib/jiemeng/pack';

Object.assign(globalThis, { React });
const require = createRequire(import.meta.url);

function load(file: string, stubs: Record<string, unknown>): Record<string, (...args: unknown[]) => unknown> {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports: Record<string, (...args: unknown[]) => unknown> = {};
  const stubRequire = (name: string) => {
    // 用和 react-dom 同一份 React（CommonJS 实例）：组件里的 hook 才能接到渲染器的调度器上
    if (name === 'react') return require('react');
    if (name in stubs) return stubs[name];
    return require(name);
  };
  new Function('require', 'exports', output)(stubRequire, exports);
  return exports;
}

const Link = ({ href, children }: { href: string; children?: React.ReactNode }) => React.createElement('a', { href }, children);
const render = (element: React.ReactElement): string => renderToStaticMarkup(element);

// 三个页面共用的外壳：这里换成最简版本，单独在后面测真的
const shell = {
  JiemengTopbar: ({ crumb }: { crumb?: string }) => React.createElement('header', null, '顶栏：', crumb ?? ''),
  ChartNudge: () => React.createElement('p', null, '想看看你的命盘？免费起盘 →'),
  SourceNote: () => React.createElement('p', null, '出处说明'),
};
const notFound = (): never => { throw new Error('NEXT_HTTP_ERROR_FALLBACK;404'); };

/** .tsx 文件按 CommonJS 处理，不能用顶层 await，所以整个流程放进 async 函数 */
async function main(): Promise<void> {
  // ─── 总览页 ─────────────────────────────────────────────────────
  {
    const page = load('../../app/jiemeng/page.tsx', {
      'next/link': { default: Link },
      './_shared': shell,
      '@/components/jiemeng/DreamReader': { default: () => React.createElement('div', null, '解梦流程') },
    });
    const html = render(page.default() as React.ReactElement);
    assert.match(html, /<h1[^>]*>周公解梦<\/h1>/, '页面标题');
    assert.match(html, /解梦流程/, '挂上解梦流程组件');
    assert.match(html, /常见梦象/, '有常见梦象');
    assert.match(html, /href="\/jiemeng\/dongwu\/she"/, '常见梦象链到词条页');
    assert.match(html, /按分类查/, '有分类入口');
    assert.match(html, /href="\/jiemeng\/dongwu"/, '分类链到分类页');
    assert.match(html, /古人怎么解梦/, '有「古人怎么解梦」');
    assert.match(html, /正梦/, '列出六梦');
    assert.match(html, /淫邪发梦/, '列出《灵枢》一篇');
    assert.match(html, /免费起盘/, '底部有起盘引导');
    assert.match(html, /不预示现实/, '写明旧时说法不预示现实');
    const meta = page.metadata as { title?: string; description?: string; alternates?: { canonical?: string } };
    assert.match(meta.title ?? '', /周公解梦/);
    assert.equal(meta.alternates?.canonical, '/jiemeng');
    assert.match(meta.description ?? '', new RegExp(`${ENTRIES.length} 个常见梦象`), '描述里的词条数跟着数据走');
    console.log('Jiemeng overview page server-renders');
  }
  
  // ─── 分类页 ─────────────────────────────────────────────────────
  {
    const page = load('../../app/jiemeng/[category]/page.tsx', {
      'next/link': { default: Link },
      'next/navigation': { notFound },
      '../_shared': shell,
    });
    const params = [...(page.generateStaticParams() as { category: string }[])];
    assert.equal(params.length, 12, '12 个分类都有页面');
    assert.ok(params.some(p => p.category === 'dongwu'));
  
    const html = render(await (page.default as (p: unknown) => Promise<React.ReactElement>)({ params: Promise.resolve({ category: 'dongwu' }) }));
    assert.match(html, /<h1[^>]*>动物类梦象<\/h1>/, '分类页标题');
    assert.match(html, /href="\/jiemeng\/dongwu\/she"[^>]*>[\s\S]{0,200}?梦见蛇/, '列到词条');
    assert.match(html, /古籍原文 15 条/, '标出每个词条的古籍原文条数');
    assert.match(html, /免费起盘/, '底部有起盘引导');
  
    const meta = await (page.generateMetadata as (p: unknown) => Promise<{ title?: string; alternates?: { canonical?: string } }>)({ params: Promise.resolve({ category: 'dongwu' }) });
    assert.match(meta.title ?? '', /动物类梦象大全（19 个）/);
    assert.equal(meta.alternates?.canonical, '/jiemeng/dongwu');
  
    await assert.rejects(
      () => (page.default as (p: unknown) => Promise<React.ReactElement>)({ params: Promise.resolve({ category: 'bu-cun-zai' }) }),
      /404/, '清单以外的分类是 404',
    );
    console.log('Jiemeng category page server-renders and 404s unknown categories');
  }
  
  // ─── 词条页 ─────────────────────────────────────────────────────
  {
    const page = load('../../app/jiemeng/[category]/[slug]/page.tsx', {
      'next/link': { default: Link },
      'next/navigation': { notFound },
      '../../_shared': shell,
    });
    const params = [...(page.generateStaticParams() as { category: string; slug: string }[])];
    assert.equal(params.length, ENTRIES.length, '每个写好的词条一页');
  
    const renderEntry = (category: string, slug: string) =>
      (page.default as (p: unknown) => Promise<React.ReactElement>)({ params: Promise.resolve({ category, slug }) });
    const html = render(await renderEntry('dongwu', 'she'));
    assert.match(html, /<h1[^>]*>梦见蛇是什么意思<\/h1>/, '词条页标题是搜索的说法');
    assert.match(html, /通行说法（本站整理）/, '白话标明是本站整理');
    assert.match(html, /《周公解梦 · 龙蛇禽兽等类》/, '古籍原文按篇分组');
    assert.match(html, /蛇蛟人主得大财/, '列出古籍原文');
    assert.match(html, /（注：「蛟」疑为「咬」）/, '疑似讹字有注');
    assert.match(html, /按处境分述/, '有按处境分述');
    assert.match(html, /<strong[^>]*>孕期<\/strong>：/, '处境显示的是中文名，不是内部代号');
    assert.doesNotMatch(html, />pregnant</, '不外露内部代号');
    assert.match(html, /古籍依据：蛇入怀中生贵子、蛇绕身者生贵子/, '分述标明古籍依据');
    assert.match(html, /不预示现实/, '写明旧时说法不预示现实');
    assert.match(html, /href="\/jiemeng\?e=%2Fjiemeng%2Fdongwu%2Fshe"/, '「放进我的梦」带着词条地址回到解梦页');
    assert.match(html, /相关的动物梦象/, '有相关梦象');
    assert.match(html, /免费起盘/, '底部有起盘引导');
  
    // 书里没有对应句子的词条
    const bare = render(await renderEntry('dongzuo', 'bei-zhui-gan'));
    assert.match(bare, /梦见被追赶是什么意思/);
    assert.match(bare, /没有直接对应「被追赶」的句子/, '写明书里没有');
  
    const meta = await (page.generateMetadata as (p: unknown) => Promise<{ title?: string; alternates?: { canonical?: string } }>)({ params: Promise.resolve({ category: 'dongwu', slug: 'she' }) });
    assert.equal(meta.title, '梦见蛇是什么意思？周公解梦 · 紫微命盘');
    assert.equal(meta.alternates?.canonical, '/jiemeng/dongwu/she');
  
    await assert.rejects(() => renderEntry('dongwu', 'bu-cun-zai'), /404/, '清单以外的词条是 404');
    await assert.rejects(() => renderEntry('shenti', 'she'), /404/, '分类对不上也是 404');
    console.log('Jiemeng entry pages server-render and 404 unknown slugs');
  }
  
  // ─── 共用的外壳 ─────────────────────────────────────────────────
  {
    const shared = load('../../app/jiemeng/_shared.tsx', {
      'next/link': { default: Link },
      '@/components/SettingsPanel': { default: () => null },
    });
    const html = render(React.createElement(shared.JiemengTopbar as React.ComponentType<{ crumb?: string }>, { crumb: '动物' }));
    assert.match(html, /class="page-topbar"/, '顶栏用统一的 .page-topbar 类');
    assert.match(html, /周公解梦/);
    assert.match(html, /动物/);
    assert.match(render(React.createElement(shared.ChartNudge as React.ComponentType)), /href="\/chart"/, '起盘引导链到排盘页');
    console.log('Jiemeng shared shell renders');
  }
  
  // ─── 解梦流程组件、首页输入框、AI 正文渲染 ──────────────────────
  {
    const ai = load('../../components/jiemeng/AiText.tsx', {});
    // DreamReader 用相对路径引 AiText；转译后的 require 以测试文件为基准解析，所以把真的 AiText 作为桩传进去
    const reader = load('../../components/jiemeng/DreamReader.tsx', {
      '@/lib/ai/stream-client': { postStream: async () => {} },
      './AiText': { default: ai.default },
    });
    // 组件要交给渲染器去调用，不能自己先调一遍（那样 hook 没有调度器）
    const html = render(React.createElement(reader.default as React.ComponentType));
    assert.match(html, /写下你的梦/, '有写梦的输入区');
    assert.match(html, /开始解读/, '有开始解读按钮');
    assert.match(html, /你目前的处境/, '有处境标签');
    assert.match(html, /会发送给 DeepSeek/, '按钮下常驻数据去向告知');
    assert.match(html, /最近记录（0）/);
  
    const teaser = load('../../components/jiemeng/DreamTeaser.tsx', {
      'next/navigation': { useRouter: () => ({ push: () => {} }) },
    });
    const teaserHtml = render(React.createElement(teaser.default as React.ComponentType));
    assert.match(teaserHtml, /解这个梦/);
    assert.match(teaserHtml, /for="home-dream"/, '输入框有可见的标签关联');
  
    const aiHtml = render(React.createElement(ai.default as React.ComponentType<{ text: string }>, { text: '**【梦象与传统释义】**\n旧说里**蛇**多主财。\n· 一条\n· 两条' }));
    assert.match(aiHtml, /【梦象与传统释义】/);
    assert.match(aiHtml, /<strong[^>]*>蛇<\/strong>/, '加粗认得出来');
    assert.match(aiHtml, /一条/);
    console.log('Jiemeng reader, teaser and AI text render');
  }
  
  // ─── 给浏览器的词条全文、地址表、首页写死的四个链接 ──────────────
  {
    const pack = publicPack();
    assert.equal(pack.v, 1);
    assert.equal(pack.entries.length, ENTRIES.length, '每个写好的词条都在全文里');
    assert.equal(typeof pack.freePerDay, 'number');
    const snake = pack.entries.find(e => e.name === '蛇');
    assert.equal(snake?.path, '/jiemeng/dongwu/she');
    assert.equal(snake?.classical[0]?.chapter, '龙蛇禽兽等类', '全文里的古籍原文带篇名');
    assert.equal(snake?.classical.find(l => l.text === '蛇蛟人主得大财')?.note, '「蛟」疑为「咬」');
  
    // 首页的四个示例胶囊是写死的链接，地址对不上就是死链
    for (const path of ['/jiemeng/dongwu/she', '/jiemeng/shenti/diao-ya', '/jiemeng/renwu/yi-gu-qin-ren', '/jiemeng/dongzuo/bei-zhui-gan']) {
      const [, , category, slug] = path.split('/');
      assert.ok(findEntry(category, slug), `首页链接 ${path} 指向一个真实的词条`);
    }
    console.log('Jiemeng public pack and homepage links are consistent with the dictionary');
  }
  
  // ─── sitemap ────────────────────────────────────────────────────
  {
    const sitemap = load('../../app/sitemap.ts', {});
    const urls = ((sitemap.default as () => { url: string }[])()).map(x => x.url);
    const jiemeng = urls.filter(u => u.includes('/jiemeng'));
    assert.equal(jiemeng.length, 1 + 12 + ENTRIES.length, '总览页 + 12 个分类页 + 每个词条一页');
    assert.ok(urls.some(u => u.endsWith('/jiemeng')));
    assert.ok(urls.some(u => u.endsWith('/jiemeng/dongwu')));
    assert.ok(urls.some(u => u.endsWith('/jiemeng/dongwu/she')));
    console.log('Sitemap lists the overview, category and entry pages');
  }
  
  console.log('Jiemeng page regressions passed');
}
  

main().catch(e => { console.error(e); process.exitCode = 1; });
