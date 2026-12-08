/**
 * 生肖：地支关系推算 + 字根判定。
 *
 * 规则来源见 data/zodiac-roots.ts。判定分两层并合并：
 *   地支层——两个地支三合 / 三会 / 六合为吉，六冲 / 六害 / 相刑为凶，由算术推出来；
 *   习性层——各生肖宜 / 忌哪类字根，只收无争议条目。
 * 同一字根两层结论相反时记为「参半」，不强行下结论；字的本命字根一律中性。
 */
import { Solar } from 'lunar-javascript';
import {
  BRANCH_ROOTS,
  ROOT_CATEGORIES,
  ZODIAC,
  ZODIAC_HABITS,
  ZHI,
} from './data/zodiac-roots';

export type Zodiac = typeof ZODIAC[number];
export type Verdict = '宜' | '忌' | '参半' | '平' | '本命';
export type Relation = '三合' | '三会' | '六合' | '六冲' | '六害' | '相刑';

const SANHE = [['申', '子', '辰'], ['亥', '卯', '未'], ['寅', '午', '戌'], ['巳', '酉', '丑']];
const SANHUI = [['亥', '子', '丑'], ['寅', '卯', '辰'], ['巳', '午', '未'], ['申', '酉', '戌']];
const LIUHE = [['子', '丑'], ['寅', '亥'], ['卯', '戌'], ['辰', '酉'], ['巳', '申'], ['午', '未']];
const LIUCHONG = [['子', '午'], ['丑', '未'], ['寅', '申'], ['卯', '酉'], ['辰', '戌'], ['巳', '亥']];
const LIUHAI = [['子', '未'], ['丑', '午'], ['寅', '巳'], ['卯', '辰'], ['申', '亥'], ['酉', '戌']];
const XING = [['子', '卯'], ['寅', '巳'], ['巳', '申'], ['寅', '申'], ['丑', '戌'], ['戌', '未'], ['丑', '未']];

const GOOD = new Set<Relation>(['三合', '三会', '六合']);
const REL_WHY: Record<Relation, string> = {
  三合: '三合局，同气相求，得人助',
  三会: '三会方局，同方相扶，根基稳',
  六合: '六合之谊，逢人相帮，人缘佳',
  六冲: '地支相冲，正面相克，多波折',
  六害: '地支相害，暗里损耗，易受牵累',
  相刑: '地支相刑，彼此刑伤，易起是非',
};

/** 两个地支之间的关系（可能同时有多种，例如巳与申既六合又相刑） */
export function relationsBetween(a: string, b: string): Relation[] {
  if (!ZHI.includes(a) || !ZHI.includes(b)) return [];
  const out: Relation[] = [];
  const inGroup = (groups: string[][], kind: Relation) => {
    if (groups.some(g => g.includes(a) && g.includes(b)) && a !== b) out.push(kind);
  };
  const inPair = (pairs: string[][], kind: Relation) => {
    if (pairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) out.push(kind);
  };
  inGroup(SANHE, '三合');
  inGroup(SANHUI, '三会');
  inPair(LIUHE, '六合');
  inPair(LIUCHONG, '六冲');
  inPair(LIUHAI, '六害');
  inPair(XING, '相刑');
  return out;
}

/** 把一组关系压成一个便于展示的结论：冲 > 刑 > 害 > 合 */
export function summarizeRelations(rels: Relation[]): { label: '合' | '冲' | '刑' | '害' | '平'; text: string } {
  if (!rels.length) return { label: '平', text: '无明显刑冲合害' };
  const has = (k: Relation) => rels.includes(k);
  const good = rels.filter(r => GOOD.has(r));
  const bad = rels.filter(r => !GOOD.has(r));
  let label: '合' | '冲' | '刑' | '害';
  if (has('六冲')) label = '冲';
  else if (has('相刑')) label = '刑';
  else if (has('六害')) label = '害';
  else label = '合';
  const text = rels.map(r => `${r}（${REL_WHY[r]}）`).join('；');
  return { label, text: good.length && bad.length ? `合中带刑：${text}` : text };
}

// ─── 字根规则 ──────────────────────────────────────────────

export interface RuleHit {
  root: string;
  cat: string;
  why: string;
}

interface RuleEntry extends RuleHit {
  /** 来自地支层（权重 2） */
  hard?: boolean;
}

export interface ZodiacRule {
  xi: Record<string, RuleEntry>;
  ji: Record<string, RuleEntry>;
  mixed: Record<string, RuleEntry>;
  own: Record<string, RuleEntry>;
}

function pairsOf(zhi: string): Record<string, Relation[]> {
  const out: Record<string, Relation[]> = {};
  for (const other of ZHI) {
    if (other === zhi) continue; // 本命字根中性
    const rels = relationsBetween(zhi, other);
    if (rels.length) out[other] = rels;
  }
  return out;
}

function buildRule(zodiac: Zodiac): ZodiacRule {
  const zhi = ZHI[ZODIAC.indexOf(zodiac)];
  const xi: Record<string, RuleEntry> = {};
  const ji: Record<string, RuleEntry> = {};
  const mixed: Record<string, RuleEntry> = {};
  const own: Record<string, RuleEntry> = {};
  for (const root of BRANCH_ROOTS[zhi]) {
    own[root] = { root, cat: '本命', why: `${zodiac}之本命字根，各派说法互斥，不判吉凶` };
  }
  for (const [other, rels] of Object.entries(pairsOf(zhi))) {
    const good = rels.filter(r => GOOD.has(r));
    const bad = rels.filter(r => !GOOD.has(r));
    const whyGood = good.map(r => REL_WHY[r]).join('；');
    const whyBad = bad.map(r => REL_WHY[r]).join('；');
    for (const root of BRANCH_ROOTS[other]) {
      if (root in own) continue;
      const cat = `${ZODIAC[ZHI.indexOf(other)]}（${other}）`;
      if (good.length && bad.length) {
        mixed[root] = { root, cat, why: `${whyGood}，但${whyBad}，合中带刑` };
      } else if (good.length) {
        xi[root] = { root, cat, why: whyGood, hard: true };
      } else if (bad.length) {
        ji[root] = { root, cat, why: whyBad, hard: true };
      }
    }
  }
  for (const [category, side, why] of ZODIAC_HABITS[zodiac]) {
    for (const root of ROOT_CATEGORIES[category] ?? []) {
      if (root in own) continue;
      const entry: RuleEntry = { root, cat: category, why };
      const [target, opposite] = side === '宜' ? [xi, ji] : [ji, xi];
      if (root in opposite) {
        const prev = opposite[root];
        delete opposite[root];
        mixed[root] = { root, cat: category, why: `${prev.why}；另一面：${why}` };
      } else if (!(root in mixed)) {
        target[root] = entry;
      }
    }
  }
  return { xi, ji, mixed, own };
}

export const ZODIAC_RULES: Record<Zodiac, ZodiacRule> = Object.fromEntries(
  ZODIAC.map(z => [z, buildRule(z)]),
) as Record<Zodiac, ZodiacRule>;

// ─── 单字判定 ──────────────────────────────────────────────

export interface CharJudgement {
  char: string;
  verdict: Verdict;
  xi: RuleHit[];
  ji: RuleHit[];
  mixed: RuleHit[];
  own: RuleHit[];
  /**
   * 是否命中地支层的忌（子午冲、丑未冲、相刑、相害这类命理上明确相冲的）。
   * 这类保持硬性淘汰；习性层的忌（牛见肉、马见田）只是扣分——
   * 它们按字形部件算，「明」含日、「德」含心就被忌，误伤面太大。
   */
  hardTaboo: boolean;
}

const VERDICT_POINTS: Record<Verdict, number> = { 宜: 100, 平: 65, 本命: 65, 参半: 55, 忌: 30 };

type Hit = RuleHit & { hard?: boolean };

/** `roots` 是该字经部件拆解后命中的字根（字库的 roots 字段） */
export function judgeChar(zodiac: Zodiac, char: string, roots: string): CharJudgement {
  const rule = ZODIAC_RULES[zodiac];
  const hitList = Array.from(new Set(Array.from(roots)));
  const pick = (table: Record<string, RuleEntry>): Hit[] =>
    hitList.filter(r => r in table).map(r => ({ root: r, cat: table[r].cat, why: table[r].why, hard: table[r].hard }));
  const xi = pick(rule.xi);
  const ji = pick(rule.ji);
  const mixed = pick(rule.mixed);
  const own = pick(rule.own);
  const sx = xi.reduce((a, h) => a + (h.hard ? 2 : 1), 0);
  const sj = ji.reduce((a, h) => a + (h.hard ? 2 : 1), 0);
  let verdict: Verdict;
  if (sx > sj) verdict = '宜';
  else if (sj > sx) verdict = '忌';
  else if (sx) verdict = '参半';
  else if (own.length) verdict = '本命';
  else verdict = '平';
  return { char, verdict, xi, ji, mixed, own, hardTaboo: ji.some(h => h.hard) };
}

export const verdictPoints = (v: Verdict) => VERDICT_POINTS[v];

// ─── 由日期取生肖 ──────────────────────────────────────────

export interface Ymd {
  year: number;
  month: number;
  day: number;
}

/** 生肖按正月初一换年（民俗起名的通行口径） */
export function zodiacOfDate(date: Ymd): Zodiac | null {
  try {
    const sx = Solar.fromYmd(date.year, date.month, date.day).getLunar().getYearShengXiao() as string;
    return (ZODIAC as readonly string[]).includes(sx) ? (sx as Zodiac) : null;
  } catch {
    return null;
  }
}

export const zhiOfZodiac = (z: Zodiac) => ZHI[ZODIAC.indexOf(z)];

export const ZODIAC_LIST: readonly Zodiac[] = ZODIAC;
