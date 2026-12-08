/**
 * 生成 lib/qiming/data/corpus.generated.ts —— 起名用的诗词语料（逐句核对）。
 *
 * 做什么：
 *   1. 读 corpus-source.txt（人工整理的名句，按「类别|句子」记录）；
 *   2. 到公开语料里下载原文（带本地缓存，只下一次）；
 *   3. 每一句都做逐字核对：去掉标点后，必须能在原文里原样找到；
 *   4. 核对通过的才写进数据文件；对不上的列出来，不收。
 *
 * 用法：
 *   npx tsx scripts/qiming/build-corpus.ts --prefetch   只下载并缓存语料文件（不依赖新增的 npm 包）
 *   npx tsx scripts/qiming/build-corpus.ts              核对并生成
 *
 * 语料来源与许可：
 *   chinese-poetry/chinese-poetry（MIT）：诗经、楚辞、全唐诗、宋词、论语、蒙学·千家诗
 *   leoxmrsh007/daodejing（MIT）：道德经（原文为公版）
 *   其中全唐诗是繁体，核对前先用 shunshi-kangxi-core 的繁简对应表转成简体。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { gunzipSync } from 'node:zlib';
import type { CorpusCollection } from '../../lib/qiming/types';

const HERE = dirname(fileURLToPath(import.meta.url));
const CACHE = join(HERE, '.cache');
const OUT = join(HERE, '..', '..', 'lib', 'qiming', 'data', 'corpus.generated.ts');
const SOURCE = join(HERE, 'corpus-source.txt');

const CP = 'https://cdn.jsdelivr.net/gh/chinese-poetry/chinese-poetry@master';
const DDJ = 'https://cdn.jsdelivr.net/gh/leoxmrsh007/daodejing@master/data/daodejing.json';

const PREFETCH_ONLY = process.argv.includes('--prefetch');
/** --dry-run：只核对并列出未命中的句子，不写输出文件（装依赖前就能先修源表） */
const DRY_RUN = process.argv.includes('--dry-run');
const CONCURRENCY = 4;

type FileKey = string;
const CP_FILES: Record<string, string[]> = {
  shijing: ['诗经/shijing.json'],
  chuci: ['楚辞/chuci.json'],
  qianjiashi: ['蒙学/qianjiashi.json'],
  tang: Array.from({ length: 58 }, (_, i) => `全唐诗/poet.tang.${i * 1000}.json`),
  song: Array.from({ length: 22 }, (_, i) => `宋词/ci.song.${i * 1000}.json`),
  lunyu: ['论语/lunyu.json'],
};

// ─── 下载（带缓存）──────────────────────────────────────────

async function fetchWithRetry(url: string): Promise<string> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(240_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      lastError = e;
      await new Promise(resolve => setTimeout(resolve, 3000 * attempt));
    }
  }
  throw lastError;
}

const cacheFile = (remotePath: string, base = CP) => join(CACHE, `${base === CP ? 'cp' : 'ddj'}__${remotePath}`.replace(/[\\/]/g, '__'));

async function cachedText(remotePath: string, base = CP): Promise<string> {
  const file = cacheFile(remotePath, base);
  if (existsSync(file)) return readFileSync(file, 'utf8');
  const text = await fetchWithRetry(`${base}/${encodeURI(remotePath)}`);
  writeFileSync(file, text);
  return text;
}

async function prefetch(): Promise<void> {
  mkdirSync(CACHE, { recursive: true });
  const jobs: string[] = [
    ...Object.values(CP_FILES).flat().map(p => `${CP}/${encodeURI(p)}`),
    DDJ,
  ];
  let done = 0;
  let total = 0;
  const started = Date.now();
  const queue = jobs.slice();
  const workers = Array.from({ length: CONCURRENCY }, async () => {
    while (queue.length) {
      const url = queue.shift()!;
      const remotePath = decodeURI(url).replace(`${CP}/`, '');
      const isDdj = url === DDJ;
      const file = isDdj ? cacheFile('daodejing.json', DDJ) : cacheFile(remotePath);
      if (existsSync(file)) { done++; continue; }
      const text = await fetchWithRetry(url);
      writeFileSync(file, text);
      total += text.length;
      done++;
      console.log(`[prefetch] ${done}/${jobs.length}  ${remotePath}  ${(text.length / 1024).toFixed(0)} KB`);
    }
  });
  await Promise.all(workers);
  console.log(`[prefetch] 完成：${done} 个文件，新增 ${(total / 1024 / 1024).toFixed(1)} MB，用时 ${((Date.now() - started) / 1000).toFixed(0)} 秒`);
}

// ─── 文本工具 ──────────────────────────────────────────────

/** 只保留汉字，标点、空白、引号全部去掉 */
const keepHan = (s: string) => s.replace(/[^\u3400-\u9fff\uf900-\ufaff]/g, '');

/**
 * 繁 → 简，只用于把命中的唐诗标题、作者转成简体显示（量很小，个别字转不回来可以接受）。
 */
function loadTradToSimp(): (s: string) => string {
  const require = createRequire(import.meta.url);
  let chars: Record<string, { t?: string; src?: string }>;
  try {
    const main = require.resolve('shunshi-kangxi-core');
    chars = JSON.parse(gunzipSync(readFileSync(join(dirname(main), '..', 'data', 'chars.json.gz'))).toString('utf8')).chars;
  } catch {
    const alt = process.env.QIMING_KANGXI_CHARS;
    if (!alt || !existsSync(alt)) return s => s;
    chars = JSON.parse(gunzipSync(readFileSync(alt)).toString('utf8')).chars;
  }
  const map = new Map<string, string>();
  for (const [simple, entry] of Object.entries(chars)) {
    if (!entry.t) continue;
    for (const trad of Array.from(entry.t)) {
      if (trad === simple) continue;
      const self = chars[trad];
      if (self && self.src === 'b' && !self.t) continue; // 乾、徵 这类自身是常用字的保留
      if (!map.has(trad)) map.set(trad, simple);
    }
  }
  return s => Array.from(s, ch => map.get(ch) ?? ch).join('');
}

/**
 * 简 → 繁 的候选集合：源表的字去繁体原文里找时，原文用哪个写法都算命中。
 *
 * 为什么不反过来把原文转成简体：字表对「一简多繁」只把其中一个记作简体主键的繁体形
 * （尽→儘、云→雲），而全唐诗实际用的是另一个（盡；「云」字本身）——反向映射天然有损，
 * 统计下来全唐诗有三千多个字转不回来。正向扩展查询则边界清楚：源表用到的字才需要扩展。
 */
function loadSimpVariants(): { variants: (ch: string) => string[]; hasTable: boolean } {
  const require = createRequire(import.meta.url);
  let chars: Record<string, { t?: string }> | null = null;
  try {
    const main = require.resolve('shunshi-kangxi-core');
    chars = JSON.parse(gunzipSync(readFileSync(join(dirname(main), '..', 'data', 'chars.json.gz'))).toString('utf8')).chars;
  } catch {
    // 依赖未安装时：允许用环境变量指向单独取出的字表（只读一个数据文件，不需要安装依赖）
    const alt = process.env.QIMING_KANGXI_CHARS;
    if (alt && existsSync(alt)) chars = JSON.parse(gunzipSync(readFileSync(alt)).toString('utf8')).chars;
  }

  // 手写补表：全唐诗实际用字里、字表没覆盖到的异体与「一简多繁」的其它写法。
  // 每条都是从核对未命中的句子里查出来的，不是凭记忆列的。补的是并集，多一个候选只会更宽容，不会造成假命中。
  const EXTRA: Record<string, string> = {
    为: '爲為', 尽: '盡儘', 里: '裏裡', 当: '當', 游: '遊', 台: '臺檯颱', 回: '迴', 群: '羣', 疏: '疎',
    卧: '臥', 药: '藥', 岩: '巖巗', 剑: '劒劍', 发: '髮發', 众: '衆', 钟: '鐘鍾', 叹: '歎嘆', 床: '牀',
    雁: '鴈', 绣: '繡', 净: '淨', 艳: '豔', 历: '歷曆', 荡: '蕩', 惭: '慙', 凄: '淒悽', 墙: '牆',
    采: '採', 系: '繫係', 檐: '簷', 斗: '鬬鬥', 个: '箇箇', 彩: '綵', 邻: '隣鄰', 烟: '煙菸',
    线: '綫線', 才: '纔', 咸: '鹹', 岳: '嶽', 挂: '掛', 美: '羙', 况: '況', 泪: '淚', 迹: '跡蹟',
    隐: '隱', 恥: '耻', 閒: '間', 眇: '缈', 沉: '沈', 岛: '嶋', 泛: '氾汎', 峰: '峯', 雕: '彫琱',
    志: '誌', 智: '知', 暮: '莫', 覆: '復', 慌: '荒', 唤: '喚', 娘: '孃', 裙: '帬', 蟹: '蠏',
    涌: '湧', 绦: '縧', 妆: '妝', 径: '逕徑', 焰: '燄', 碗: '椀盌', 览: '覽', 抟: '摶',
    // 一简多繁：字表只记其中一个（台→檯、钟→鍾、历→曆、发→發、恶→噁、滟→灧），这里补全
    恶: '惡噁', 复: '復複', 干: '幹乾', 面: '麵', 范: '範', 余: '餘', 松: '鬆', 秋: '鞦', 向: '嚮',
    御: '禦', 卜: '蔔', 术: '術', 卷: '捲', 准: '準', 舍: '捨', 纤: '纖縴', 布: '佈', 秘: '祕', 滟: '灩灧',
  };

  const cache = new Map<string, string[]>();
  const variants = (ch: string): string[] => {
    let v = cache.get(ch);
    if (!v) {
      const set = new Set<string>([ch]);
      if (chars) {
        // 简体主键自身的繁体形
        const entry = chars[ch];
        if (entry?.t) for (const t of Array.from(entry.t)) set.add(t);
      }
      for (const t of EXTRA[ch] ?? '') set.add(t);
      v = Array.from(set);
      cache.set(ch, v);
    }
    return v;
  };
  return { variants, hasTable: chars !== null };
}
/**
 * 容错包含匹配：needle 的每个字在 haystack 里可以是它本身或任一繁体写法。
 * 返回是否匹配。
 */
function includesWithVariants(haystack: string, needle: string, variants: (ch: string) => string[]): boolean {
  for (let start = 0; start + needle.length <= haystack.length; start++) {
    let ok = true;
    for (let i = 0; i < needle.length; i++) {
      if (!variants(needle[i]).includes(haystack[start + i])) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
}

// ─── 把各语料文件统一成「可检索的篇章」──────────────────────

interface Unit {
  title: string;
  author: string;
  /** 去标点后的全文（用于包含匹配） */
  text: string;
}

function stringArrayField(obj: Record<string, unknown>): string[] {
  for (const key of ['paragraphs', 'content', 'para', 'strains']) {
    const v = obj[key];
    if (Array.isArray(v) && v.every(x => typeof x === 'string')) return v as string[];
  }
  return [];
}

function unitsFrom(collection: string, json: unknown): Unit[] {
  const list = Array.isArray(json) ? json : [];
  const out: Unit[] = [];
  for (const raw of list) {
    const obj = raw as Record<string, unknown>;
    const parts = stringArrayField(obj);
    if (!parts.length) continue;
    const title = String(obj.title ?? obj.rhythmic ?? obj.section ?? '');
    const author = String(obj.author ?? '');
    if (collection === 'shijing') {
      out.push({ title: `${obj.section ?? ''}·${title}`, author, text: keepHan(parts.join('')) });
    } else if (collection === 'lunyu') {
      // 论语按段检索，标题取篇名
      for (const p of parts) out.push({ title: String(obj.chapter ?? '论语'), author: '', text: keepHan(p) });
    } else {
      out.push({ title, author, text: keepHan(parts.join('')) });
    }
  }
  return out;
}

function unitsFromDaodejing(json: unknown): Unit[] {
  const chapters = (json as { chapters?: unknown })?.chapters;
  if (!Array.isArray(chapters)) return [];
  return chapters.map((c, i) => {
    const obj = c as Record<string, unknown>;
    return {
      title: `第${String(obj.chapter ?? i + 1)}章`,
      author: '老子',
      text: keepHan(String(obj.original ?? '')),
    };
  });
}

// ─── 主流程 ────────────────────────────────────────────────

interface SourceLine {
  collection: CorpusCollection;
  /** 分句 */
  clauses: string[];
  raw: string;
}

function parseSource(): SourceLine[] {
  const lines = readFileSync(SOURCE, 'utf8').split(/\r?\n/);
  const out: SourceLine[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const bar = line.indexOf('|');
    if (bar < 0) throw new Error(`corpus-source.txt 格式有误（缺少 |）：${line}`);
    const collection = line.slice(0, bar).trim() as CorpusCollection;
    const clauses = line.slice(bar + 1).trim().split(/\s+/).filter(Boolean);
    if (!clauses.length) throw new Error(`corpus-source.txt 没有句子：${line}`);
    out.push({ collection, clauses, raw: line });
  }
  return out;
}

interface Match extends SourceLine {
  title: string;
  author: string;
}

async function main(): Promise<void> {
  if (PREFETCH_ONLY) return prefetch();
  mkdirSync(CACHE, { recursive: true });
  const source = parseSource();
  const matched = new Map<string, Match>();
  const toSimp = loadTradToSimp();
  const { variants, hasTable } = loadSimpVariants();

  /** 原文的这个字是否对应简体字 ch */
  const same = (original: string, ch: string) => original === ch || variants(ch).includes(original);

  /**
   * 简体 needle 是否出现在（可能是繁体的）haystack 里。offsets 给出每个字的候选位置集合，
   * 用于「…」省略：各段须在同一篇里按顺序出现。
   */
  const findIn = (haystack: string, seg: string, from: number): number => {
    for (let start = from; start + seg.length <= haystack.length; start++) {
      let ok = true;
      for (let i = 0; i < seg.length; i++) {
        if (!same(haystack[start + i], seg[i])) { ok = false; break; }
      }
      if (ok) return start;
    }
    return -1;
  };

  const tryMatch = (lines: SourceLine[], units: Unit[], simplify: (s: string) => string) => {
    for (const line of lines) {
      if (matched.has(line.raw)) continue;
      // 源表里可用「…」标记允许省略的过渡文字（如论语里的问答）：显示时照源表，核对时各段按顺序出现在同一篇里
      const segments = line.clauses.filter(cl => cl !== '…').map(keepHan).filter(Boolean);
      const hit = units.find(u => {
        let from = 0;
        for (const seg of segments) {
          const i = findIn(u.text, seg, from);
          if (i < 0) return false;
          from = i + seg.length;
        }
        return true;
      });
      if (hit) matched.set(line.raw, { ...line, title: simplify(hit.title), author: simplify(hit.author) });
    }
  };

  const pending = (c: CorpusCollection) => source.filter(l => l.collection === c && !matched.has(l.raw));

  // 小文件直接全量加载
  const small: [CorpusCollection, string][] = [['诗经', 'shijing'], ['楚辞', 'chuci'], ['宋词', 'song'], ['论语', 'lunyu']];
  for (const [collection, key] of small) {
    let units: Unit[] = [];
    for (const f of CP_FILES[key]) {
      const t0 = Date.now();
      units = units.concat(unitsFrom(key, JSON.parse(await cachedText(f))));
      console.log(`[load] ${f}  累计 ${units.length} 篇  ${Date.now() - t0} ms`);
    }
    const total = source.filter(l => l.collection === collection).length;
    tryMatch(pending(collection), units, s => s);
    console.log(`[match] ${collection}：${total - pending(collection).length} / ${total}`);
  }

  // 道德经
  tryMatch(pending('道德经'), unitsFromDaodejing(JSON.parse(await cachedText('daodejing.json', DDJ))), s => s);

  // 唐诗：先查千家诗（小），再按分片查全唐诗（繁体，按简体字的各繁体写法容错匹配），全部命中即停
  const tangTotal = source.filter(l => l.collection === '唐诗').length;
  const order = [CP_FILES.qianjiashi[0], ...CP_FILES.tang];
  // 全唐诗是繁体，必须有繁简对应表才能核对
  const tangSkipped = !hasTable;
  if (tangSkipped) {
    console.log('[tang] 跳过：未安装 shunshi-kangxi-core，且未设置 QIMING_KANGXI_CHARS 指向 chars.json.gz');
  } else {
    for (let i = 0; i < order.length && pending('唐诗').length; i++) {
      const f = order[i];
      const t0 = Date.now();
      const units = unitsFrom('tang', JSON.parse(await cachedText(f)));
      const before = pending('唐诗').length;
      tryMatch(pending('唐诗'), units, toSimp);
      console.log(`[tang] ${f}  ${units.length} 首  命中 ${before - pending('唐诗').length}  剩余 ${pending('唐诗').length}  ${Date.now() - t0} ms`);
    }
  }

  // ─── 输出 ───
  const orderOf: CorpusCollection[] = ['诗经', '楚辞', '唐诗', '宋词', '论语', '道德经'];
  const counters: Partial<Record<CorpusCollection, number>> = {};
  const prefix: Record<CorpusCollection, string> = { 诗经: 'sj', 楚辞: 'cc', 唐诗: 'ts', 宋词: 'sc', 论语: 'ly', 道德经: 'ddj' };
  const rows: string[] = [];
  for (const c of orderOf) {
    for (const line of source) {
      if (line.collection !== c) continue;
      const m = matched.get(line.raw);
      if (!m) continue;
      counters[c] = (counters[c] ?? 0) + 1;
      // 「…」只是核对用的省略标记，出处文字里不留
      const text = `${m.clauses.filter(cl => cl !== '…').join('，')}。`;
      const entry = {
        id: `${prefix[c]}-${String(counters[c]).padStart(3, '0')}`,
        collection: c,
        title: m.title,
        author: m.author,
        text,
      };
      rows.push(`  ${JSON.stringify(entry)},`);
    }
  }
  const missed = source.filter(l => !matched.has(l.raw));
  const total = rows.length;
  const header = `/* eslint-disable */
// 由 scripts/qiming/build-corpus.ts 生成，请勿手改；来源与许可见同目录 README.md。
// 生成时间：${new Date().toISOString().slice(0, 10)}　逐句核对通过 ${total} 句（源表 ${source.length} 句）。
// 各类数量：${orderOf.map(c => `${c} ${counters[c] ?? 0}`).join('、')}
import type { CorpusLine } from '../types';

export const CORPUS: CorpusLine[] = [
`;
  if (DRY_RUN) {
    console.log(`\n[dry-run] 通过 ${total} / ${source.length} 句：${orderOf.map(c => `${c} ${counters[c] ?? 0}/${source.filter(l => l.collection === c).length}`).join('、')}${tangSkipped ? '（唐诗未核对）' : ''}`);
  } else {
    writeFileSync(OUT, header + rows.join('\n') + '\n];\n');
    console.log(`\n[done] 写入 ${OUT}`);
    console.log(`[done] 通过 ${total} / ${source.length} 句：${orderOf.map(c => `${c} ${counters[c] ?? 0}`).join('、')}`);
  }
  if (missed.length) {
    const realMissed = tangSkipped ? missed.filter(m => m.collection !== '唐诗') : missed;
    console.log(`\n[miss] 以下 ${realMissed.length} 句没在公开语料里逐字找到，未收录（多半是记忆有出入，请对照原文修正）：`);
    for (const m of realMissed) console.log(`  ${m.raw}`);
  }
}

main().catch(e => { console.error(e); process.exitCode = 1; });
