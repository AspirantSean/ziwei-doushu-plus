/**
 * 民间本《周公解梦》全文导入。
 *
 * 来源：维基文库「周公解梦」——托名周公旦的民间流传本，27 篇，每篇是一批「X 主 Y」式的短句。
 * 原文属公有领域；这里取的是维基文库整理本的简体转换版（整理文本层为 CC BY-SA 4.0），
 * 生成文件里带着署名和版本号。
 *
 *   npx tsx scripts/jiemeng/import-text.ts             # 有缓存就用缓存
 *   npx tsx scripts/jiemeng/import-text.ts --refresh   # 重新去维基文库取
 *
 * 输出 lib/jiemeng/data/zhougong.generated.ts：27 篇、逐条短句（原文用全角空格分条）。
 * 原始响应缓存在 scripts/jiemeng/.cache/（不入库）。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { DreamText } from '../../lib/jiemeng/types';

const API = 'https://zh.wikisource.org/w/api.php';
const PAGE = '周公解夢';
/** 维基媒体要求请求带可识别的 User-Agent，否则可能被拒 */
const USER_AGENT = 'ziwei-doushu-jiemeng-import/1.0 (site maintainer script)';

const ROOT = resolve(import.meta.dirname, '../..');
const CACHE_FILE = resolve(ROOT, 'scripts/jiemeng/.cache/zhougong-parse.json');
const OUT_FILE = resolve(ROOT, 'lib/jiemeng/data/zhougong.generated.ts');

const EXPECTED_CHAPTERS = 27;
/** 取文时是 988 条；这个下限只防页面被截断，不是精确数 */
const EXPECTED_MIN_LINES = 900;
/** 一条短句最长十来个字（「此作品在全世界…」那种版权说明不算） */
const MAX_LINE_CHARS = 20;

interface Parsed {
  parse: { revid: number; title: string; text: string };
}

/** 去标签、解最基本的实体 */
function plain(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

/** 把正文 HTML 切成「卷首」和「篇 → 短句」。只认 <h2>（篇名）和 <p>（正文） */
function splitChapters(html: string): { preface: string[]; chapters: { title: string; lines: string[] }[] } {
  // 页脚的许可框（版权说明）里也是 <p>，连同它的样式一起切掉
  const body = html.split(/licenseContainer|licensetpl/)[0];
  const preface: string[] = [];
  const chapters: { title: string; lines: string[] }[] = [];
  let current: { title: string; lines: string[] } | null = null;

  const blockRe = /<h2\b[^>]*>([\s\S]*?)<\/h2>|<p\b[^>]*>([\s\S]*?)<\/p>/g;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(body)) !== null) {
    if (m[1] !== undefined) {
      const id = /id="([^"]*)"/.exec(m[0])?.[1] ?? '';
      if (id === 'mw-toc-heading') continue; // 目录自己的标题
      // 篇名后面跟着「编辑」链接，只取前面的标题文字
      const title = plain(m[1].split('<span class="mw-editsection"')[0]);
      if (!title) continue;
      current = { title, lines: [] };
      chapters.push(current);
      continue;
    }
    const text = m[2];
    if (current === null) {
      // 卷首「诗曰」：句间是普通空格
      for (const line of plain(text).split(/\r?\n/)) {
        const t = line.trim();
        if (t) preface.push(t);
      }
      continue;
    }
    // 正文：原文用全角空格分条，一段最多三条。短句最长十来个字，过长的多半是没切干净的说明文字
    for (const line of plain(text).split(/[\u3000\r\n]+/)) {
      const t = line.trim();
      if (!t) continue;
      if (t.length > MAX_LINE_CHARS) {
        console.warn(`跳过一条过长的内容（${t.length} 字）：${t.slice(0, 24)}…`);
        continue;
      }
      current.lines.push(t);
    }
  }
  return { preface, chapters };
}

async function fetchParse(): Promise<Parsed> {
  const url = `${API}?action=parse&page=${encodeURIComponent(PAGE)}&prop=text%7Crevid&format=json&formatversion=2&variant=zh-hans`;
  // 偶尔会连不上，重试三次
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(30_000) });
      if (res.status === 429 || res.status >= 500) throw new Error(`维基文库返回 HTTP ${res.status}`);
      if (!res.ok) throw new Error(`维基文库返回 HTTP ${res.status}`);
      const json = (await res.json()) as Parsed | { error?: { info?: string } };
      if (!('parse' in json)) {
        const info = 'error' in json ? json.error?.info : undefined;
        throw new Error(`维基文库接口出错：${info ?? '未知'}`);
      }
      return json;
    } catch (e) {
      lastError = e;
      if (attempt < 3) {
        console.log(`第 ${attempt} 次没取到，稍后重试`);
        await new Promise(r => setTimeout(r, 2000 * attempt));
      }
    }
  }
  throw lastError;
}

async function main(): Promise<void> {
  let parsed: Parsed;
  if (process.argv.includes('--refresh')) {
    parsed = await fetchParse();
    mkdirSync(dirname(CACHE_FILE), { recursive: true });
    writeFileSync(CACHE_FILE, JSON.stringify(parsed), 'utf8');
    console.log('已从维基文库取回并缓存');
  } else {
    parsed = JSON.parse(readFileSync(CACHE_FILE, 'utf8')) as Parsed;
    console.log('使用缓存');
  }

  const { preface, chapters } = splitChapters(parsed.parse.text);
  const total = chapters.reduce((s, c) => s + c.lines.length, 0);
  console.log(`篇数 ${chapters.length}，短句 ${total} 条，卷首 ${preface.length} 行，版本 ${parsed.parse.revid}`);
  if (chapters.length !== EXPECTED_CHAPTERS) throw new Error(`篇数应为 ${EXPECTED_CHAPTERS}，实际 ${chapters.length}`);
  if (total < EXPECTED_MIN_LINES) throw new Error(`短句应不少于 ${EXPECTED_MIN_LINES} 条，实际 ${total}`);
  if (preface.length === 0) throw new Error('没有读到卷首');

  const text: DreamText = {
    title: '周公解梦',
    attribution: '民间流传本《周公解梦》（托名周公旦）。原文属公有领域；简体转换与分段沿用维基文库整理本，整理文本层以 CC BY-SA 4.0 提供。',
    source: {
      page: parsed.parse.title,
      url: `https://zh.wikisource.org/zh-hans/${encodeURIComponent(parsed.parse.title)}`,
      oldid: parsed.parse.revid,
      retrievedAt: new Date().toISOString().slice(0, 10),
      license: '原文公有领域；整理文本层 CC BY-SA 4.0（维基文库）',
    },
    preface,
    chapters,
  };

  const banner = `/**
 * 民间本《周公解梦》全文：27 篇、逐条短句。
 *
 * 由 scripts/jiemeng/import-text.ts 生成，勿手改；要更新请重跑 \`npm run jiemeng:import\`。
 * 原文属公有领域；简体转换与分段沿用维基文库整理本（整理文本层 CC BY-SA 4.0），版本见 source.oldid。
 */
import type { DreamText } from '../types';

`;
  mkdirSync(dirname(OUT_FILE), { recursive: true });
  writeFileSync(OUT_FILE, banner + `export const ZHOUGONG_TEXT: DreamText = ${JSON.stringify(text, null, 2)};\n`, 'utf8');
  console.log(`已写入 ${OUT_FILE}`);
}

main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
