/**
 * 八字喜用神（简化扶抑法）——只用于起名的参考，不是完整的八字论命。
 *
 * 简化之处（界面与数据说明里都写明了）：
 *   · 孩子还没出生，没有时辰，所以只看年、月、日三柱；
 *   · 日主强弱只按「同我 + 生我」与「我生 / 我克 / 克我」两方的五行权重相比，
 *     月令权重加倍；不看藏干、不看合化、不看神煞；
 *   · 偏强取克我、我生、我克之中最弱的一行为喜用；偏弱取生我、同我之中最弱的一行；
 *     平衡则取全局最弱的一行。
 * 预产期是一个范围，范围内的日柱每天都在变，所以逐日推算再汇总，不取中间一天。
 */
import { Solar } from 'lunar-javascript';
import type { Ymd } from './zodiac';

export type Element = '木' | '火' | '土' | '金' | '水';
export const ELEMENTS: readonly Element[] = ['木', '火', '土', '金', '水'];

const STEMS = '甲乙丙丁戊己庚辛壬癸';
const BRANCHES = '子丑寅卯辰巳午未申酉戌亥';
const STEM_ELEMENT: Element[] = ['木', '木', '火', '火', '土', '土', '金', '金', '水', '水'];
const BRANCH_ELEMENT: Element[] = ['水', '土', '木', '木', '土', '火', '火', '土', '金', '金', '土', '水'];

/** A 生 B */
const GENERATES: Record<Element, Element> = { 木: '火', 火: '土', 土: '金', 金: '水', 水: '木' };
/** A 克 B */
const CONTROLS: Record<Element, Element> = { 木: '土', 火: '金', 土: '水', 金: '木', 水: '火' };

const generatedBy = (target: Element) => ELEMENTS.find(e => GENERATES[e] === target)!;
const controlledBy = (target: Element) => ELEMENTS.find(e => CONTROLS[e] === target)!;

const elementOfStem = (s: string): Element | null => {
  const i = STEMS.indexOf(s);
  return i < 0 ? null : STEM_ELEMENT[i];
};
const elementOfBranch = (b: string): Element | null => {
  const i = BRANCHES.indexOf(b);
  return i < 0 ? null : BRANCH_ELEMENT[i];
};

export interface DayAnalysis {
  date: string;
  /** 日主（日干）五行 */
  dayMaster: Element;
  /** 喜用神，按优先级 */
  yong: Element[];
  /** 日主偏强 / 偏弱 / 平衡 */
  strength: '强' | '弱' | '中';
  /** 时辰（0–11，子=0）；按日汇总时为 null */
  shichen: number | null;
}

/** 地支藏干（本气、中气、余气），取自 lunar-javascript 的 LunarUtil.ZHI_HIDE_GAN */
const ZHI_HIDE_GAN: Record<string, string[]> = {
  子: ['癸'], 丑: ['己', '癸', '辛'], 寅: ['甲', '丙', '戊'], 卯: ['乙'], 辰: ['戊', '乙', '癸'], 巳: ['丙', '庚', '戊'],
  午: ['丁', '己'], 未: ['己', '丁', '乙'], 申: ['庚', '壬', '戊'], 酉: ['辛'], 戌: ['戊', '辛', '丁'], 亥: ['壬', '甲'],
};
/** 藏干按本气、中气、余气的力量权重 */
const HIDE_WEIGHTS = [1, 0.5, 0.3];

/** 日主在某个时辰的得令 / 得地 / 得势 */
export interface StrengthCheck {
  /** 月支本气生助日主 */
  deLing: boolean;
  /** 四个地支的藏干里有日主的根 */
  deDi: boolean;
  /** 天干上有生助日主的 */
  deShi: boolean;
}

function elementOf(ch: string): Element | null {
  const s = STEMS.indexOf(ch);
  if (s >= 0) return STEM_ELEMENT[s];
  const b = BRANCHES.indexOf(ch);
  return b >= 0 ? BRANCH_ELEMENT[b] : null;
}

/** 生助日主（同我或生我） */
const helps = (el: Element | null, master: Element) => !!el && (el === master || GENERATES[el] === master);

/** 某一天的日主与喜用神（不含时柱；用于按日汇总） */
export function analyzeDay(date: Ymd): DayAnalysis | null {
  return analyze(date, null);
}

export const SHICHEN_NAMES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const;
export type Shichen = typeof SHICHEN_NAMES[number];

/**
 * 某一天某个时辰的日主与喜用神，时柱算全（时干 + 时支）。
 * 时辰取该时辰的中点时刻：子 0:30、丑 1:30 …… 亥 21:30。
 * 晚子时（23:00–23:59）按次日排盘，日柱会进位——那是「次日的子时」，属于另一天，这里不重复算。
 */
export function analyzeHour(date: Ymd, shichenIndex: number): DayAnalysis | null {
  if (shichenIndex < 0 || shichenIndex > 11) return null;
  return analyze(date, shichenIndex);
}

/**
 * 标准扶抑法：
 *   强弱看三样——得令（月支本气生助日主）、得地（地支藏干里有日主的根）、得势（天干上有生助日主的）。
 *   得令且（得地或得势）为强；失令且不得地、不得势为弱；其余为中和。
 *   五行力量按「天干 1.0，地支藏干按本气 / 中气 / 余气 1.0 / 0.5 / 0.3」计，月令不额外加倍——
 *   之前的简化法把月令乘 3，导致四分之三的日子判弱、整片偏向一种五行。
 */
function analyze(date: Ymd, shichenIndex: number | null): DayAnalysis | null {
  try {
    const lunar = Solar.fromYmd(date.year, date.month, date.day).getLunar();
    const hour = shichenIndex === null ? 12 : shichenIndex * 2 + 0.5;
    const ec = Solar.fromYmdHms(date.year, date.month, date.day, Math.floor(hour), hour % 1 ? 30 : 0, 0).getLunar().getEightChar();
    const yearGZ = ec.getYear();
    const monthGZ = ec.getMonth();
    const dayGan = lunar.getDayGan();
    const dayZhi = lunar.getDayZhi();
    const timeGZ = shichenIndex === null ? null : ec.getTime();
    const dayMaster = elementOfStem(dayGan);
    if (!dayMaster || !yearGZ || !monthGZ) return null;

    // 天干：年、月、（时）
    const stems = [yearGZ[0], monthGZ[0], ...(timeGZ ? [timeGZ[0]] : [])];
    // 地支：年、月、日、（时）
    const branches = [yearGZ[1], monthGZ[1], dayZhi, ...(timeGZ ? [timeGZ[1]] : [])];

    // 五行力量：天干各 1.0；地支按藏干权重
    const presence: Record<Element, number> = { 木: 0, 火: 0, 土: 0, 金: 0, 水: 0 };
    for (const s of stems) { const e = elementOfStem(s); if (e) presence[e] += 1; }
    for (const b of branches) {
      ZHI_HIDE_GAN[b]?.forEach((h, i) => { const e = elementOfStem(h); if (e) presence[e] += HIDE_WEIGHTS[i] ?? 0.3; });
    }

    // 得令：月支本气
    const monthMain = elementOfStem(ZHI_HIDE_GAN[monthGZ[1]]?.[0] ?? '');
    const deLing = helps(monthMain, dayMaster);
    // 得地：任一地支藏干生助日主
    const deDi = branches.some(b => (ZHI_HIDE_GAN[b] ?? []).some(h => helps(elementOfStem(h), dayMaster)));
    // 得势：天干（年、月、时）里有生助日主的
    const deShi = stems.some(s => helps(elementOfStem(s), dayMaster));

    let strength: DayAnalysis['strength'];
    if (deLing && (deDi || deShi)) strength = '强';
    else if (!deLing && !deDi && !deShi) strength = '弱';
    else strength = '中';

    let yong: Element[];
    if (strength === '强') {
      const pool = [controlledBy(dayMaster), GENERATES[dayMaster], CONTROLS[dayMaster]];
      yong = pool.slice().sort((a, b) => presence[a] - presence[b]).slice(0, 2);
    } else if (strength === '弱') {
      const pool = [generatedBy(dayMaster), dayMaster];
      yong = pool.slice().sort((a, b) => presence[a] - presence[b]);
    } else {
      const rest = ELEMENTS.filter(e => e !== dayMaster);
      yong = rest.slice().sort((a, b) => presence[a] - presence[b]).slice(0, 2);
    }
    return {
      date: `${date.year}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`,
      dayMaster,
      yong,
      strength,
      shichen: shichenIndex,
    };
  } catch {
    return null;
  }
}
export interface ElementShare {
  wx: Element;
  count: number;
  share: number;
}

export interface BaziSummary {
  days: number;
  /** 各「日 × 时辰」首选喜用神的频次，从高到低 */
  top: ElementShare[];
  /** 各「日 × 时辰」日主五行的频次，从高到低 */
  dayMasters: ElementShare[];
  /** 日主偏强 / 偏弱 / 平衡的个数 */
  strengths: Record<DayAnalysis['strength'], number>;
  /** 展开的「日 × 时辰」总数 */
  slots: number;
  /** 每个时辰首选喜用神的分布（下标 = 时辰 0–11）。时辰不同，喜用神可能不同 */
  byShichen: ElementShare[][];
  /**
   * 补益矩阵 [时辰][五行] = 0–100：在该时辰出生时，名字的这个五行能补多少。
   * 每个时辰内按首选喜用神的份额排序：份额最高的记 100，其余按相对份额折算、且次选封顶 50——
   * 这样「最宜时辰」的满格补益是 100，星级门槛才有区分度；份额的绝对值（喜用神本身的不确定性）
   * 通过 byShichen 暴露给界面说明。
   */
  affinity: Record<Element, number>[];
}

function shares(counter: Partial<Record<Element, number>>, n: number): ElementShare[] {
  return (Object.entries(counter) as [Element, number][])
    .map(([wx, count]) => ({ wx, count, share: n ? count / n : 0 }))
    .sort((a, b) => b.count - a.count);
}

export const MAX_RANGE_DAYS = 120;

/**
 * 逐「日 × 时辰」推算一段日期范围并汇总。范围非法或超出上限时返回 null。
 * 时辰完全未知，十二个等概率，所以不像按日那样取「最常见的」，而是把每个时辰单独汇总。
 */
export function summarizeRange(start: Ymd, end: Ymd): BaziSummary | null {
  const s = Date.UTC(start.year, start.month - 1, start.day);
  const e = Date.UTC(end.year, end.month - 1, end.day);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return null;
  const dayMs = 86_400_000;
  const days = Math.round((e - s) / dayMs) + 1;
  if (days > MAX_RANGE_DAYS) return null;

  const yongCount: Partial<Record<Element, number>> = {};
  const masterCount: Partial<Record<Element, number>> = {};
  const strengths = { 强: 0, 弱: 0, 中: 0 };
  const perShichen: Partial<Record<Element, number>>[] = Array.from({ length: 12 }, () => ({}));
  const perShichenN = new Array<number>(12).fill(0);
  let slots = 0;

  for (let i = 0; i < days; i++) {
    const d = new Date(s + i * dayMs);
    const date = { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
    for (let h = 0; h < 12; h++) {
      const a = analyzeHour(date, h);
      if (!a) continue;
      slots++;
      perShichenN[h]++;
      yongCount[a.yong[0]] = (yongCount[a.yong[0]] ?? 0) + 1;
      masterCount[a.dayMaster] = (masterCount[a.dayMaster] ?? 0) + 1;
      strengths[a.strength]++;
      perShichen[h][a.yong[0]] = (perShichen[h][a.yong[0]] ?? 0) + 1;
    }
  }
  if (!slots) return null;

  // 补益矩阵：每个时辰内，首选喜用神记 100，次选按相对份额折算且封顶 50，其余 0
  const affinity = perShichenN.map((n, h) => {
    const row = { 木: 0, 火: 0, 土: 0, 金: 0, 水: 0 } as Record<Element, number>;
    if (!n) return row;
    const sorted = shares(perShichen[h], n);
    const topShare = sorted[0]?.share ?? 0;
    sorted.forEach((s2, rank) => {
      if (rank === 0) row[s2.wx] = 100;
      else if (rank === 1 && topShare > 0) row[s2.wx] = Math.min(50, Math.round(50 * s2.share / topShare));
    });
    return row;
  });

  return {
    days, slots,
    top: shares(yongCount, slots),
    dayMasters: shares(masterCount, slots),
    strengths,
    byShichen: perShichen.map((c, h) => shares(c, perShichenN[h])),
    affinity,
  };
}

export interface HourFit {
  /** 时辰 0–11 */
  shichen: number;
  /** 名字五行在该时辰的补益（0–100） */
  score: number;
}

/**
 * 名字在各时辰的补益，从高到低。分数相同按传统上更常见的时辰顺序排。
 * 这就是「这个名字最宜哪个时辰」的答案。
 */
export function affinityByShichen(nameElements: Element[], summary: BaziSummary): HourFit[] {
  if (!nameElements.length) return [];
  return summary.affinity
    .map((row, shichen) => ({
      shichen,
      score: Math.round(nameElements.reduce<number>((a, el) => a + (row[el] ?? 0), 0) / nameElements.length),
    }))
    .sort((a, b) => b.score - a.score || a.shichen - b.shichen);
}

/**
 * 范围内喜用神的集中度：首选喜用神占全部时辰位的份额（0–1）。
 * 集中度高（≥ 0.6）时八字分有参考价值；分散时说明各时辰喜用神各不相同，
 * 没有一种五行能对范围内所有八字都「补」，这时不计分（scanName 按null 处理，权重分给其它维度）。
 */
export const BAZI_CONCENTRATION_THRESHOLD = 0.6;

export function concentration(summary: BaziSummary | null): number {
  if (!summary || !summary.slots) return 0;
  return summary.top[0]?.share ?? 0;
}

/** 集中度够不够格参与排序 */
export function baziReliable(summary: BaziSummary | null): boolean {
  return concentration(summary) >= BAZI_CONCENTRATION_THRESHOLD;
}

/**
 * 名字对喜用神的补益程度（0–100）：取它最宜时辰上的补益——
 * 孩子还没出生，时辰未知，按「生在最合适的时辰」来算，并把那个时辰标注出来。
 */
export function baziAffinity(nameElements: Element[], summary: BaziSummary): number {
  return affinityByShichen(nameElements, summary)[0]?.score ?? 0;
}
