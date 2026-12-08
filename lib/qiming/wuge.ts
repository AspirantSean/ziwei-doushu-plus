/**
 * 五格剖象（可选开关，默认关闭）。
 *
 * 立场说明：倪师在《天纪》第一讲里把流行的笔画姓名学当作待检验的假设，并举「同名同姓、
 * 同为三十五划而际遇不同」质疑它，明确表示「弄得很复杂，很繁」，主张看名字的意义而不看笔画。
 * 本功能默认不按五格判断；用户打开开关才计算，并作为硬性条件筛选。
 *
 * 算法：几条加法。81 数理与三才 125 组的吉凶查表（data/wuge-tables.generated.ts，
 * 取自 shunshi-naming-core@0.1.0，MIT），不能靠五行生克推导。
 */
import { SANCAI_LEVEL, SHULI_LEVEL } from './data/wuge-tables.generated';

export type GridKey = 'tian' | 'ren' | 'di' | 'wai' | 'zong';

export interface Grids extends Record<GridKey, number> {}

/** 数理五行：按尾数 1,2 木 · 3,4 火 · 5,6 土 · 7,8 金 · 9,0 水 */
export function shuliWuxing(n: number): string {
  return ({ 1: '木', 2: '木', 3: '火', 4: '火', 5: '土', 6: '土', 7: '金', 8: '金', 9: '水', 0: '水' } as Record<number, string>)[n % 10];
}

const GOOD_LEVELS = new Set(['大吉', '吉']);

/** 81 数理吉凶；超过 81 减 80 */
export function shuliLevel(n: number): string {
  const k = n > 81 ? n - 80 : n;
  return SHULI_LEVEL[k] ?? '半吉';
}

/** 五格。支持单姓 / 复姓 × 单名 / 双名 */
export function wuge(surnameStrokes: number[], givenStrokes: number[]): Grids {
  const s = surnameStrokes;
  const g = givenStrokes;
  const tian = s.length === 1 ? s[0] + 1 : s[0] + s[1];
  const ren = s[s.length - 1] + g[0];
  const di = g.length === 1 ? g[0] + 1 : g[0] + g[1];
  const zong = s.reduce((a, b) => a + b, 0) + g.reduce((a, b) => a + b, 0);
  let wai: number;
  if (s.length === 1 && g.length === 1) wai = 2;
  else if (s.length === 1) wai = g[g.length - 1] + 1;
  else if (g.length === 1) wai = s[0] + 1;
  else wai = s[0] + g[g.length - 1];
  return { tian, ren, di, wai, zong };
}

/** 三才配置（天 / 人 / 地格的数理五行），查表 */
export function sancai(tian: number, ren: number, di: number): { combo: string; level: string } {
  const combo = `${shuliWuxing(tian)}${shuliWuxing(ren)}${shuliWuxing(di)}`;
  return { combo, level: SANCAI_LEVEL[combo] ?? '半吉' };
}

export interface WugeResult {
  grids: Grids;
  levels: Record<GridKey, string>;
  sancai: { combo: string; level: string };
  /** 是否满足本功能的筛选口径 */
  ok: boolean;
  reasons: string[];
}

const ROLE: Record<GridKey, string> = { tian: '天格', ren: '人格', di: '地格', wai: '外格', zong: '总格' };

/**
 * 筛选口径（通行做法「三才优先」，并实测过通过率）：
 *   · 三才配置为大吉或吉——这是五格里最看重的一项；
 *   · 人格、地格、总格的数理不能是凶或大凶（半吉即可）；
 *   · 天格由姓氏决定、改不了，外格各派分歧大，都不论。
 * 张姓双名的 72 万个组合里，这个口径放行约 10%；若要求四格都吉且三才吉，只放行 4.3%，
 * AI 提的候选九成多会被淘汰，开开关后反而凑不出名字。
 */
export function evaluateWuge(surnameStrokes: number[], givenStrokes: number[]): WugeResult {
  const grids = wuge(surnameStrokes, givenStrokes);
  const keys: GridKey[] = ['tian', 'ren', 'di', 'wai', 'zong'];
  const levels = Object.fromEntries(keys.map(k => [k, shuliLevel(grids[k])])) as Record<GridKey, string>;
  const sc = sancai(grids.tian, grids.ren, grids.di);
  const reasons: string[] = [];
  const BAD = new Set(['凶', '大凶']);
  for (const k of ['ren', 'di', 'zong'] as GridKey[]) {
    if (BAD.has(levels[k])) reasons.push(`${ROLE[k]} ${grids[k]}（${levels[k]}）`);
  }
  if (!GOOD_LEVELS.has(sc.level)) reasons.push(`三才 ${sc.combo}（${sc.level}）`);
  return { grids, levels, sancai: sc, ok: reasons.length === 0, reasons };
}

/**
 * 开五格时，给 AI 用的「康熙笔画组合规则」：哪些（首字笔画, 次字笔画）能通过筛选。
 * 五格只看笔画，所以这份规则是确定的，AI 照着组合就不会被淘汰。
 * @param strokes 名字用字出现过的康熙笔画（去重）
 * @param givenLen 名字字数
 */
export function passingStrokePairs(surnameStrokes: number[], strokes: number[], givenLen: 1 | 2): { first: number[]; pairs: Map<number, number[]>; singles: number[] } {
  const sorted = Array.from(new Set(strokes)).sort((a, b) => a - b);
  if (givenLen === 1) {
    const singles = sorted.filter(n => evaluateWuge(surnameStrokes, [n]).ok);
    return { first: singles, pairs: new Map(), singles };
  }
  const pairs = new Map<number, number[]>();
  for (const a of sorted) {
    const ok = sorted.filter(b => evaluateWuge(surnameStrokes, [a, b]).ok);
    if (ok.length) pairs.set(a, ok);
  }
  return { first: Array.from(pairs.keys()), pairs, singles: [] };
}

/** 把笔画规则写成紧凑的一行：「4:1,9,12　5:1,8,11」= 首字 4 画时次字可为 1、9、12 画 */
export function strokePairsText(pairs: Map<number, number[]>): string {
  return Array.from(pairs.entries()).sort((a, b) => a[0] - b[0]).map(([a, bs]) => `${a}:${bs.join(',')}`).join('　');
}
