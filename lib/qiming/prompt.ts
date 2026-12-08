/**
 * 起名的提示词与返回解析。
 *
 * 分工：AI 负责「义」——取意、写寓意、挑它认为合适的字组合；程序负责一切可以核实的事
 * （字是否在字库、出处是否逐字存在、笔画、五行、生肖字根、谐音、五格）。
 * 所以提示词只把规则和数据交给 AI，不让它自评分数。
 */
import type { ChatMessage } from '@/lib/ai/deepseek';
import { allowedCharsByElement, charsTextByElement, NAME_CHARS_BY_ELEMENT } from './chars';
import { CORPUS } from './data/corpus.generated';
import type { CorpusLine, NamingContext, NameStyle, NameTag } from './types';
import { buildWugePool } from './wuge-pool';
import { evaluateWuge } from './wuge';
import { scanName } from './scan';
import { ZODIAC_RULES, type Zodiac } from './zodiac';

const LABEL: Record<NameStyle, string> = { shijing: '诗经楚辞', tangsong: '唐诗宋词', classics: '经典典籍', modern: '现代清新' };
const GENDER_LABEL = { boy: '男孩', girl: '女孩', unknown: '还不知道' } as const;

const nameCharSet = new Set(Object.values(NAME_CHARS_BY_ELEMENT).flat().map(d => d.c));
const SHICHEN = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];

/** 一句语料里能入名的字（去重、保序），给 AI 标出可取的字 */
function usableCharsIn(line: CorpusLine): string {
  const seen = new Set<string>();
  for (const c of line.text) if (nameCharSet.has(c) && !seen.has(c)) seen.add(c);
  return Array.from(seen).join('');
}

/** 某生肖宜用 / 忌用 / 参半的字根，按类别归并后给 AI 看的文字版 */
function rootsText(table: Record<string, { cat: string }>): string {
  const byCat = new Map<string, string[]>();
  for (const [root, e] of Object.entries(table)) byCat.set(e.cat, [...(byCat.get(e.cat) ?? []), root]);
  return Array.from(byCat.entries()).map(([cat, roots]) => `${cat.replace(/[（(].*$/, '')}（${roots.join('')}）`).join('、') || '—';
}

function zodiacGuide(z: Zodiac): string {
  const rule = ZODIAC_RULES[z];
  return `${z}：宜用 ${rootsText(rule.xi)}；忌用 ${rootsText(rule.ji)}；参半（尽量避开）${rootsText(rule.mixed)}`;
}

export interface ParsedCandidate {
  name: string;
  tag: NameTag;
  meaning: string;
  sourceId: string | null;
  homophoneOk: boolean;
}

export interface ParsedNamingResponse {
  parentsNote: string;
  candidates: ParsedCandidate[];
}

const HAN = /^[\u3400-\u9fff]{1,2}$/;

export function parseNamingResponse(raw: unknown): ParsedNamingResponse {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as { parents_note?: unknown; candidates?: unknown };
  const parentsNote = typeof obj.parents_note === 'string' ? obj.parents_note.trim().slice(0, 400) : '';
  const list = Array.isArray(obj.candidates) ? obj.candidates : [];
  const candidates: ParsedCandidate[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    const name = typeof c.name === 'string' ? c.name.trim() : '';
    if (!HAN.test(name)) continue;
    const tag: NameTag = c.tag === 'boy' || c.tag === 'girl' ? c.tag : 'neutral';
    const meaning = typeof c.meaning === 'string' ? c.meaning.trim().slice(0, 80) : '';
    const sourceId = typeof c.source_id === 'string' && c.source_id.trim() ? c.source_id.trim().slice(0, 16) : null;
    candidates.push({ name, tag, meaning, sourceId, homophoneOk: c.homophone_ok === true });
  }
  return { parentsNote, candidates };
}

export interface Quota {
  boy: number;
  girl: number;
  neutral: number;
}

/** 本次需要 AI 提交的数量（已留出校验淘汰的余量） */
export function quotaFor(gender: NamingContext['req']['gender'], shortfall: number): Quota {
  if (gender === 'unknown') {
    const unit = Math.max(1, Math.ceil(shortfall / 16));
    return { boy: 6 * unit * 2, girl: 6 * unit * 2, neutral: 4 * unit * 2 };
  }
  const n = Math.max(8, shortfall) * 2;
  return gender === 'boy' ? { boy: n, girl: 0, neutral: Math.ceil(n / 3) } : { boy: 0, girl: n, neutral: Math.ceil(n / 3) };
}

export function buildNamingMessages(ctx: NamingContext, quota: Quota, exclude: string[]): ChatMessage[] {
  const { req } = ctx;
  const lines = [
    '【姓氏】' + ctx.surname,
    req.gender === 'unknown'
      ? `【宝宝性别】还不知道。请分三组提交：男孩名 ${quota.boy} 个、女孩名 ${quota.girl} 个、男女通用名 ${quota.neutral} 个。每个名字只归一组——通用的不要同时算进男孩名或女孩名。`
      : `【宝宝性别】${GENDER_LABEL[req.gender]}。请提交 ${quota.boy || quota.girl} 个名字（男女通用的也可以，标 neutral）。`,
    `【名字字数】${req.nameLength === 1 ? '单名（只有一个字）' : '双名（两个字）'}`,
  ];
  if (req.generationChar) lines.push(`【字辈】名字的第一个字必须是「${req.generationChar}」`);
  if (ctx.avoidChars.size) lines.push(`【避讳字（已从字库中剔除，另请勿使用同音字）】${Array.from(ctx.avoidChars).join('')}${req.avoidHomophone ? '（同音字也绝不能用）' : ''}`);
  if (req.siblingNames?.trim()) lines.push(`【已有子女的名字（仅供风格协调参考，不要照搬）】${req.siblingNames.trim().slice(0, 60)}`);
  if (ctx.zodiacs.length) {
    lines.push(`【宝宝生肖】${ctx.zodiacs.join('、')}（按预产期范围推算）。下面的字库已经剔除了忌用字，剩下的都可用；请优先选用宜用的字根。`);
    for (const z of ctx.zodiacs) lines.push(zodiacGuide(z));
  }
  if (ctx.bazi) {
    // 时辰不同，喜用神可能不同：把每个时辰的首选告诉 AI，让它取的字尽量在多数时辰都补得上
    const top = ctx.bazi.top.slice(0, 2).map(t => `${t.wx}（约 ${Math.round(t.share * 100)}% 的时辰位）`).join('、');
    const byHour = ctx.bazi.byShichen.map((row, h) => `${SHICHEN[h]}时${row[0]?.wx ?? '—'}`).join('　');
    lines.push(`【八字喜用神（按预产期范围内每天 × 十二时辰逐个估算，仅供参考）】整体最常见：${top}。各时辰的首选喜用神：${byHour}。名字用字的五行优先取整体最常见的，其次是能在较多时辰补上的。`);
  }
  if (ctx.parents.length) {
    const rel = ctx.parents
      .filter(p => p.label !== '平' && p.zodiac)
      .map(p => `${p.parent}属${p.zodiac}，与宝宝${p.label}（${p.text}）`);
    if (rel.length) lines.push(`【宝宝与父母的生肖关系】${rel.join('；')}。若相冲、相刑、相害，请优先选用宝宝生肖「宜用」里的六合、三合字根调和`);
  }
  const styles = req.styles.length ? req.styles.map(s => LABEL[s]).join('、') : '不限定';
  lines.push(`【风格偏好】${styles}`);
  const allowed = allowedCharsByElement(ctx.zodiacs, ctx.avoidChars);
  const allowedList = Object.values(allowed).flat();
  lines.push(`【字库（只能从这些字里选）】\n${charsTextByElement(allowed)}`);
  if (ctx.wugeOn) {
    // 五格只看笔画，模型做不到按笔画约束选字（实测 24 个候选 23 个被淘汰）。
    // 所以改为程序先算出已通过五格的名字清单（按五个维度的总分排好序），AI 只负责从清单里挑、写寓意。
    const surnameKx = ctx.surnameChars.map(c => c.kx);
    const pool = buildWugePool(
      allowedList,
      req.nameLength,
      kx => evaluateWuge(surnameKx, kx).ok,
      name => { const r = scanName(name, ctx); return r.ok ? r.candidate.scores.total : null; },
    ).filter(p => !exclude.includes(p.name));
    // 两字连着出现在某句里的，才是拿得出手的出处；各字分散见于一句的不算
    const contiguous = new Map<string, CorpusLine>();
    for (const l of CORPUS) {
      const t = l.text.replace(/[，。]/g, '');
      for (let i = 0; i + 1 < t.length; i++) { const pair = t.slice(i, i + 2); if (!contiguous.has(pair)) contiguous.set(pair, l); }
    }
    // 打乱顺序：程序的分数量不了「像不像名字」，不让清单顺序暗示模型该挑哪些
    const shuffled = pool.slice().sort(() => Math.random() - 0.5);
    const withSource = shuffled.filter(p => contiguous.has(p.name));
    const withoutSource = shuffled.filter(p => !contiguous.has(p.name));
    const srcLine = (p: { name: string }) => { const s = contiguous.get(p.name)!; return `${p.name}｜${s.id}｜${s.collection}·${s.title}「${s.text}」`; };
    lines.push(req.nameLength === 1
      ? `【五格数理（已开启，硬性条件）】下面的单名都已通过五格筛选，名字只能从这里选，清单外的会被淘汰：\n${pool.map(p => p.name).join('、')}`
      : `【五格数理（已开启，硬性条件）】名字只能从下面两个清单里选，清单外的会被淘汰——它们都已通过五格筛选，。带出处的请照填 source_id，没带的填 null。清单里的名字都已经通过了五格筛选和出处、读音的核对。但程序不会判断「像不像个好名字」——这一步交给你：请从清单里挑真正适合做名字的，跳过不像名字的（比如「木春」「草心」这类只是碰巧连在一起的两个字）。男孩名、女孩名、通用名都要有。` +
        `\n有出处的（${withSource.length} 个）：\n${withSource.map(srcLine).join('\n') || '（无）'}` +
        `\n无出处的（${Math.min(withoutSource.length, 150)} 个）：\n${withoutSource.slice(0, 150).map(p => p.name).join('、') || '（无）'}`);
  }
  if (ctx.corpusLines.length) {
    lines.push(
      `【可引用的出处（只能引用这里的句子，按编号引用）】每句后面标出了句中能入名的字，名字的字只能从这些字里取。`,
      ctx.corpusLines
        .map(l => `${l.id}｜${l.collection}·${l.title}${l.author ? `·${l.author}` : ''}｜${l.text}｜可取字：${usableCharsIn(l)}`)
        .join('\n'),
    );
  } else {
    lines.push('【出处】本次没有提供可引用的语料，所有名字的 source_id 一律填 null，不要编造出处。');
  }
  if (ctx.parentsChartText) lines.push(`【父母命盘（取意用：看这家人的气质取向，不要照搬星曜名词）】\n${ctx.parentsChartText}`);
  if (exclude.length) lines.push(`【已出过的名字（不要重复）】${exclude.join('、')}`);

  // 示例跟随名字字数，避免单名场景被示例带成双名
  const example = req.nameLength === 1
    ? '{ "name": "衿", "tag": "neutral", "meaning": "……", "source_id": "sj-012", "homophone_ok": true }'
    : '{ "name": "子衿", "tag": "neutral", "meaning": "……", "source_id": "sj-012", "homophone_ok": true }';

  const system = `你是一位精通紫微斗数与传统起名的起名师，师承倪海厦《天纪》对姓名的看法：名字的价值在于意义与呼应，不在笔画数；取名取义要守中道，避开意思太过、过满的字（如霸、最、圣、狂）。

请根据下面给出的条件为一位即将出生的宝宝拟定候选名字。要求：
1. 名字里的每个字都必须取自【字库】，一个都不能例外；字库里没有的字不要用。若给出了【五格数理】，名字只能从那个清单里选，这是硬性条件，清单外的会被淘汰。
2. 生肖忌用字已经从字库里剔除，不必再担心；请尽量选用生肖宜用的字根。喜用神有说明时，优先选对应五行的字。
3. 名字要连着姓氏一起读，避开不良谐音；每个候选你都要自己默读一遍，确认没有谐音问题才把 homophone_ok 设为 true。
4. 有出处语料时，尽量从句子中取字组合成名字，并用 source_id 注明编号；名字的字必须都出现在该句的「可取字」里。男孩名、女孩名、通用名三组都要有从语料取字的名字，不要只给某一组。没有合适出处就填 null，绝不编造。
5. 寓意用一句通俗的话说清（不超过 40 字），不要堆砌辞藻，不要解释命理术语。
6. 候选之间要有区分度：用字、意象不要雷同；同一批里不要出现相同的字组合。
7. 名字字数要严格按【名字字数】来：要求单名就只给一个字的名字，要求双名就只给两个字的。
8. 读起来要顺口：相邻的字尽量避免声母相同、韵母相同、声调完全一样；尽量少用多音字。候选会按「有无出处」和「读起来是否顺口」这两项排在最前面，其次是生肖字根、五行和字形。
9. 另写一段 parents_note（两到三句、不超过 120 字），根据父母命宫、福德宫、子女宫的气质，说说这个家庭对孩子的期望——用生活语言，不复述星曜名称。

只输出一个 JSON 对象，不要任何多余文字，格式如下：
{
  "parents_note": "……",
  "candidates": [
    ${example}
  ]
}
其中 tag 只能是 boy、girl、neutral 之一，每个名字只标一个；source_id 没有就写 null。`;

  return [
    { role: 'system', content: system },
    { role: 'user', content: lines.join('\n\n') },
  ];
}
