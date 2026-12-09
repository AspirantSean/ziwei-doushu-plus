/**
 * 由请求算出评分与提示词所需的全部背景（NamingContext），并做入参校验。
 */
import type { BirthFormState } from '@/components/BirthForm';
import { generateChart } from '@/lib/ziwei/algorithm';
import { BRANCHES, STEMS } from '@/lib/ziwei/constants';
import { formToBirthInfo } from '@/lib/ziwei/share';
import type { ZiweiChart } from '@/lib/ziwei/types';
import { summarizeRange, MAX_RANGE_DAYS } from './bazi';
import { NAME_CHARS_BY_ELEMENT, splitSurname } from './chars';
import { CORPUS } from './data/corpus.generated';
import { toneless } from './phonetics';
import type { CorpusCollection, CorpusLine, NamingContext, NamingRequest, NameStyle, ParentNote } from './types';
import { relationsBetween, summarizeRelations, zhiOfZodiac, zodiacOfDate, type Zodiac } from './zodiac';

/** 入参不合法。message 直接给用户看。 */
export class NamingInputError extends Error {}

const YMD = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;

export function parseYmd(s: string | undefined, label: string): { year: number; month: number; day: number } {
  const m = YMD.exec((s ?? '').trim());
  if (!m) throw new NamingInputError(`${label}格式应为 YYYY-MM-DD`);
  const d = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  const probe = new Date(Date.UTC(d.year, d.month - 1, d.day));
  if (probe.getUTCFullYear() !== d.year || probe.getUTCMonth() !== d.month - 1 || probe.getUTCDate() !== d.day) {
    throw new NamingInputError(`${label}不是真实存在的日期`);
  }
  if (d.year < 1901 || d.year > 2099) throw new NamingInputError(`${label}超出支持范围（1901–2099）`);
  return d;
}

function requireParent(form: BirthFormState | undefined, label: string): BirthFormState {
  if (!form) throw new NamingInputError(`请填写${label}的出生信息`);
  parseYmd(form.year && form.month && form.day ? `${form.year}-${form.month}-${form.day}` : '', `${label}出生日期`);
  if (form.gender !== 'male' && form.gender !== 'female') throw new NamingInputError(`请选择${label}的性别`);
  return form;
}

const addDays = (d: { year: number; month: number; day: number }, n: number) => {
  const t = new Date(Date.UTC(d.year, d.month - 1, d.day + n));
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() };
};

function dayList(start: { year: number; month: number; day: number }, end: { year: number; month: number; day: number }) {
  const s = Date.UTC(start.year, start.month - 1, start.day);
  const e = Date.UTC(end.year, end.month - 1, end.day);
  const n = Math.round((e - s) / 86_400_000) + 1;
  return Array.from({ length: n }, (_, i) => addDays(start, i));
}

// ─── 父母命盘取意 ──────────────────────────────────────────

function palaceBrief(chart: ZiweiChart, name: string): string {
  const p = chart.palaces.find(x => x.name === name);
  if (!p) return '';
  const stars = p.stars.map(s => `${s.name}${s.brightnessRaw ? `(${s.brightnessRaw})` : ''}${s.siHua ? `[化${s.siHua}]` : ''}`).join(' ');
  return `${name}（${STEMS[p.stem]}${BRANCHES[p.branch]}）：${p.isEmpty ? '空宫，借对宫主星；' : ''}${stars}`;
}

/** 父母命盘里命宫、福德宫、子女宫的简要文字，供 AI 取意。排不出盘的跳过，不影响主流程 */
export function parentsChartText(forms: ReadonlyArray<readonly [label: string, form: BirthFormState]>): string {
  const parts: string[] = [];
  for (const [label, form] of forms) {
    try {
      const chart = generateChart(formToBirthInfo(form));
      parts.push(`${label}：五行局${chart.wuxingJuName}；${palaceBrief(chart, '命宫')}；${palaceBrief(chart, '福德宫')}；${palaceBrief(chart, '子女宫')}`);
    } catch {
      /* 父母的盘排不出来不影响起名，只是少一段取意 */
    }
  }
  return parts.join('\n');
}

// ─── 语料挑选 ──────────────────────────────────────────────

const STYLE_COLLECTIONS: Record<NameStyle, CorpusCollection[]> = {
  shijing: ['诗经', '楚辞'],
  tangsong: ['唐诗', '宋词'],
  classics: ['论语', '道德经'],
  modern: [],
};

const nameCharSet = new Set(
  Object.values(NAME_CHARS_BY_ELEMENT).flat().map(d => d.c),
);

/**
 * 一句语料里至少有两个字能用来做名字（能从中取出一对字组成双名），才拿给 AI。
 * 不要求整句每个字都能入名——AI 是从句里挑字组合，不是用整句。
 */
const usableCorpus = CORPUS.filter(line => {
  const usable = Array.from(line.text.replace(/[，。]/g, '')).filter(c => nameCharSet.has(c));
  return new Set(usable).size >= 2;
});

const LINES_PER_CALL = 60;

export function pickCorpusLines(styles: NameStyle[], seed: number): CorpusLine[] {
  if (styles.includes('modern') && styles.length === 1) return [];
  const active = styles.length ? styles.filter((s): s is Exclude<NameStyle, 'modern'> => s !== 'modern') : (['shijing', 'tangsong', 'classics'] as NameStyle[]);
  const collections = Array.from(new Set(active.flatMap(s => STYLE_COLLECTIONS[s])));
  const pool = usableCorpus.filter(l => collections.includes(l.collection));
  if (!pool.length) return [];
  const per = Math.max(1, Math.floor(LINES_PER_CALL / collections.length));
  const out: CorpusLine[] = [];
  for (const c of collections) {
    const lines = pool.filter(l => l.collection === c);
    const offset = Math.abs(seed) % Math.max(1, lines.length);
    for (let i = 0; i < Math.min(per, lines.length); i++) out.push(lines[(offset + i) % lines.length]);
  }
  return out;
}

// ─── 主入口 ────────────────────────────────────────────────

export function buildContext(req: NamingRequest): NamingContext {
  if (!req || typeof req !== 'object') throw new NamingInputError('请求内容为空');
  requireParent(req.father, '爸爸');
  requireParent(req.mother, '妈妈');
  const surnameInfo = splitSurname(req.surname ?? '');
  if (!surnameInfo) throw new NamingInputError('请填写一至两个字的姓氏；生僻姓氏暂不支持');
  if (!['boy', 'girl', 'unknown'].includes(req.gender)) throw new NamingInputError('请选择宝宝性别');
  if (req.nameLength !== 1 && req.nameLength !== 2) throw new NamingInputError('名字字数应为单名或双名');
  const styles = Array.isArray(req.styles) ? req.styles.filter(s => ['shijing', 'tangsong', 'classics', 'modern'].includes(s)) : [];
  const generationChar = Array.from((req.generationChar ?? '').trim())[0] ?? '';
  if (generationChar && !nameCharSet.has(generationChar)) {
    throw new NamingInputError(`字辈「${generationChar}」不在起名字库内，暂不支持`);
  }

  // 预产期范围 → 生肖、喜用神
  let zodiacs: Zodiac[] = [];
  let bazi = null;
  if (req.dueStart || req.dueEnd) {
    const start = parseYmd(req.dueStart, '预产期开始日期');
    const end = parseYmd(req.dueEnd, '预产期结束日期');
    const days = dayList(start, end);
    if (days.length > MAX_RANGE_DAYS) throw new NamingInputError(`预产期范围请不要超过 ${MAX_RANGE_DAYS} 天`);
    if (days.length <= 0) throw new NamingInputError('预产期结束日期不能早于开始日期');
    zodiacs = Array.from(new Set(days.map(zodiacOfDate).filter((z): z is Zodiac => !!z)));
    bazi = summarizeRange(start, end);
  }

  // 父母与宝宝的生肖关系
  const parents: ParentNote[] = [];
  for (const [parent, form] of [['爸爸', req.father], ['妈妈', req.mother]] as const) {
    const birth = parseYmd(`${form.year}-${form.month}-${form.day}`, `${parent}出生日期`);
    const zodiac = zodiacOfDate(birth);
    const relations = zodiac && zodiacs.length
      ? zodiacs.map(z => relationsBetween(zhiOfZodiac(zodiac), zhiOfZodiac(z))).flat()
      : [];
    const rel = Array.from(new Set(relations));
    const summary = summarizeRelations(rel);
    parents.push({ parent, zodiac, relations: rel, label: summary.label, text: summary.text });
  }

  // 避讳
  const avoidChars = new Set(Array.from((req.avoidChars ?? '').replace(/[^\u3400-\u9fff]/g, '')));
  const avoidPinyin = new Set<string>();
  if (req.avoidHomophone) {
    for (const c of avoidChars) for (const s of toneless(c)) if (s && /^[a-z]+$/.test(s)) avoidPinyin.add(s);
  }

  const exclude = Array.isArray(req.exclude) ? req.exclude.map(n => String(n).slice(0, 4)) : [];
  const seed = exclude.length + zodiacs.length * 7 + req.surname.length;

  return {
    req: { ...req, styles, generationChar, exclude },
    surname: surnameInfo.surname,
    surnameChars: surnameInfo.chars,
    zodiacs,
    bazi,
    parents,
    parentsChartText: parentsChartText([['爸爸', req.father], ['妈妈', req.mother]]),
    avoidChars,
    avoidPinyin,
    corpusLines: pickCorpusLines(styles, seed),
    wugeOn: !!req.useWuge,
    styleModern: styles.includes('modern'),
  };
}
