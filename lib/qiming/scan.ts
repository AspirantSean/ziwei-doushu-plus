/**
 * 名字扫描：先过硬性条件，再按五个维度计分、折成五星。
 *
 * 硬性条件（任一不过即淘汰）：
 *   字都在字库内且可入名 · 字数与单双名相符 · 字辈位置正确 · 不含避讳字（开了同音则同音也算）·
 *   不在「换一批」的排除名单里 · 对宝宝的每个生肖都不是「忌」· 全名不撞负面谐音 ·
 *   （开关打开时）五格、三才为吉
 *
 * 计分（出处 25 / 音律 25 / 生肖 20 / 八字参考 15 / 字形 15；没填预产期范围时
 * 八字参考不计，权重按比例分给其余四项）。「义」不计分，寓意好坏由 AI 用文字说明。
 */
import { affinityByShichen, baziAffinity, baziReliable, type Element } from './bazi';
import { getChar } from './chars';
import { CORPUS } from './data/corpus.generated';
import { findNegativeHomophone, fullNamesSyllables, scorePhonetics } from './phonetics';
import type { CharData, CorpusLine, NameCandidate, NameCharDetail, NamingContext } from './types';
import { evaluateWuge } from './wuge';
import { judgeChar, verdictPoints, type Zodiac } from './zodiac';

export type ScanOutcome =
  | { ok: true; candidate: Omit<NameCandidate, 'tag' | 'meaning'> }
  | { ok: false; reasons: string[] };

const WEIGHTS = { source: 25, phonetics: 25, zodiac: 20, bazi: 15, shape: 15 } as const;
type Dimension = keyof typeof WEIGHTS;

/** 在整份语料里找出处：名字连着出现最好；各字都出现次之；都没有就没有出处 */
export function findSource(name: string): NameCandidate['source'] {
  const chars = Array.from(name);
  const contiguous = CORPUS.find(l => l.text.includes(name));
  if (contiguous) return { ...contiguous, match: 'contiguous' };
  const byChars = CORPUS.find(l => chars.every(c => l.text.includes(c)));
  if (byChars) return { ...byChars, match: 'chars' };
  return null;
}

export function scoreShape(given: CharData[]): { score: number; notes: string[] } {
  const notes: string[] = [];
  let score = 100;
  for (const d of given) {
    if (d.bs < 3 || d.bs > 18) {
      score -= 25;
      notes.push(`「${d.c}」${d.bs} 画，${d.bs < 3 ? '过于简单，签名时显得单薄' : '笔画太多，孩子初学写名字吃力'}`);
    }
  }
  if (given.length === 2 && Math.abs(given[0].bs - given[1].bs) > 10) {
    score -= 20;
    notes.push('两个字笔画相差悬殊，写在一起不够匀称');
  }
  if (given.length === 2 && given[0].st && given[0].st === given[1].st) {
    score -= 10;
    notes.push(`两个字都是「${given[0].st}」结构，字形略单一`);
  }
  return { score: Math.max(0, score), notes };
}

export function zodiacScore(given: CharData[], zodiacs: Zodiac[]): { score: number; details: NameCharDetail['zodiac'][]; hardTaboo: NameCharDetail['zodiac'][number] | null } {
  const perChar = given.map(d => {
    const j = zodiacs.map(z => {
      const r = judgeChar(z, d.c, d.roots);
      return { zodiac: z, verdict: r.verdict, hardTaboo: r.hardTaboo, reasons: [...r.xi, ...r.ji, ...r.mixed].map(h => `${h.root}（${h.cat}）：${h.why}`) };
    });
    return j;
  });
  const hard = perChar.flat().find(j => j.hardTaboo) ?? null;
  if (!zodiacs.length) return { score: 65, details: perChar, hardTaboo: null };
  // 习性层的忌不淘汰，只扣分：按命中数每字 -20（一个忌字根的 verdictPoints 已是 30，这里再补一点让同是「忌」的也有区分）
  const points = perChar.flat().map(j => verdictPoints(j.verdict));
  const habitPenalty = perChar.flat().filter(j => j.verdict === '忌' && !j.hardTaboo).length * 8;
  return { score: Math.max(0, points.reduce((a, b) => a + b, 0) / points.length - habitPenalty), details: perChar, hardTaboo: hard };
}

export function scanName(rawName: unknown, ctx: NamingContext): ScanOutcome {
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  const chars = Array.from(name);
  const fail = (reason: string): ScanOutcome => ({ ok: false, reasons: [reason] });

  if (!chars.length || chars.length > 2) return fail('名字应为一到两个字');
  if (chars.length !== ctx.req.nameLength) return fail(ctx.req.nameLength === 1 ? '要求单名' : '要求双名');
  if (ctx.req.generationChar && chars[0] !== ctx.req.generationChar) return fail('字辈不符');
  if (ctx.req.exclude.includes(name)) return fail('已出过');
  const avoided = chars.find(c => ctx.avoidChars.has(c));
  if (avoided) return fail(`含避讳字「${avoided}」`);

  const data = chars.map(c => getChar(c));
  if (data.some(d => !d || d.usage === 'surname')) return fail('含字库外的字');
  const given = data as CharData[];

  if (ctx.avoidPinyin.size) {
    const same = given.find(d => d.py.some(r => ctx.avoidPinyin.has(r.plain)));
    if (same) return fail(`「${same.c}」与避讳字同音`);
  }

  const zodiac = zodiacScore(given, ctx.zodiacs);
  // 只有地支层的忌（相冲、相刑、相害）才硬性淘汰；习性层的忌只扣生肖分
  if (zodiac.hardTaboo) return fail(`含${zodiac.hardTaboo.zodiac}生肖相冲的字根（${zodiac.hardTaboo.reasons.join('；')}）`);

  const syllables = fullNamesSyllables([...ctx.surnameChars, ...given]);
  const homophone = findNegativeHomophone(syllables.plain);
  if (homophone) return fail(`与「${homophone}」谐音`);

  const wuge = ctx.wugeOn ? evaluateWuge(ctx.surnameChars.map(c => c.kx), given.map(d => d.kx)) : null;
  if (wuge && !wuge.ok) return fail(`五格不吉：${wuge.reasons.join('，')}`);

  // ─── 计分 ───
  const phonetics = scorePhonetics(ctx.surnameChars, given);
  const source = findSource(name);
  const shape = scoreShape(given);
  // 八字只在喜用神足够集中时才计分（Q29）：分散时各时辰喜用神各异，没有一种五行能都补上，
  // 这时不计分、权重按比例分给其它四个维度。最宜时辰照常标注。
  const baziOn = ctx.bazi ? baziReliable(ctx.bazi) : false;
  const bazi = ctx.bazi && baziOn ? baziAffinity(given.map(d => d.wx as Element), ctx.bazi) : null;
  // 最宜的时辰：补益并列最高的那些；补益不到 40 分的时辰差别不大，不标注
  const hourFits = ctx.bazi ? affinityByShichen(given.map(d => d.wx as Element), ctx.bazi) : null;
  const bestHours = hourFits && hourFits[0] && hourFits[0].score >= 40
    ? {
        hours: hourFits.filter(f => f.score === hourFits[0].score).map(f => f.shichen),
        score: hourFits[0].score,
        second: hourFits.filter(f => f.score < hourFits[0].score && f.score >= 40).slice(0, 2).map(f => f.shichen),
      }
    : hourFits ? { hours: [], score: hourFits[0]?.score ?? 0, second: [] } : null;

  const dims: Record<Dimension, number | null> = {
    source: source ? (source.match === 'contiguous' ? 100 : 80) : 0,
    phonetics: phonetics.score,
    zodiac: zodiac.score,
    bazi,
    shape: shape.score,
  };
  let total = 0;
  let weightSum = 0;
  for (const k of Object.keys(WEIGHTS) as Dimension[]) {
    if (dims[k] === null) continue;
    let w = WEIGHTS[k] as number;
    if (bazi === null) w = w * 100 / (100 - WEIGHTS.bazi);
    total += (dims[k] as number) * w;
    weightSum += w;
  }
  total = weightSum ? total / weightSum : 0;
  const stars = total >= 90 ? 5 : total >= 80 ? 4 : total >= 70 ? 3 : total >= 60 ? 2 : 1;

  const details: NameCharDetail[] = given.map((d, i) => ({
    char: d.c,
    kx: d.kx,
    bs: d.bs,
    wx: d.wx as Element,
    rad: d.rad,
    st: d.st,
    def: d.def,
    pinyin: d.py.map(r => r.py).join(' / '),
    isPolyphonic: d.py.length > 1,
    zodiac: zodiac.details[i],
  }));

  return {
    ok: true,
    candidate: {
      name,
      fullName: ctx.surname + name,
      pinyin: syllables.toned.join(' '),
      source,
      stars,
      scores: { source: dims.source as number, phonetics: dims.phonetics as number, zodiac: dims.zodiac as number, bazi, shape: dims.shape as number, total: Math.round(total * 10) / 10 },
      bestHours,
      notes: [...phonetics.notes, ...shape.notes],
      chars: details,
      wuge,
    },
  };
}
