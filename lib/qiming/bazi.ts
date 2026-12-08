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
}

/** 某一天的日主与喜用神 */
export function analyzeDay(date: Ymd): DayAnalysis | null {
  try {
    const lunar = Solar.fromYmd(date.year, date.month, date.day).getLunar();
    const ec = Solar.fromYmdHms(date.year, date.month, date.day, 12, 0, 0).getLunar().getEightChar();
    const yearGZ = ec.getYear();
    const monthGZ = ec.getMonth();
    const dayGan = lunar.getDayGan();
    const dayZhi = lunar.getDayZhi();
    const dayMaster = elementOfStem(dayGan);
    if (!dayMaster || !yearGZ || !monthGZ) return null;

    // [五行, 权重]；月令权重加倍
    const weighted: [Element | null, number][] = [
      [elementOfStem(yearGZ[0]), 1],
      [elementOfBranch(yearGZ[1]), 1],
      [elementOfStem(monthGZ[0]), 1],
      [elementOfBranch(monthGZ[1]), 3],
      [elementOfBranch(dayZhi), 1],
    ];
    const presence: Record<Element, number> = { 木: 0, 火: 0, 土: 0, 金: 0, 水: 0 };
    for (const [el, w] of weighted) if (el) presence[el] += w;

    const total = Object.values(presence).reduce((a, b) => a + b, 0);
    const support = presence[dayMaster] + presence[generatedBy(dayMaster)];
    const diff = support - (total - support);

    let yong: Element[];
    let strength: DayAnalysis['strength'];
    if (diff > 0) {
      strength = '强';
      const pool = [controlledBy(dayMaster), GENERATES[dayMaster], CONTROLS[dayMaster]];
      yong = pool.slice().sort((a, b) => presence[a] - presence[b]).slice(0, 2);
    } else if (diff < 0) {
      strength = '弱';
      const pool = [generatedBy(dayMaster), dayMaster];
      yong = pool.slice().sort((a, b) => presence[a] - presence[b]);
    } else {
      strength = '中';
      const rest = ELEMENTS.filter(e => e !== dayMaster);
      yong = rest.slice().sort((a, b) => presence[a] - presence[b]).slice(0, 2);
    }
    return {
      date: `${date.year}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`,
      dayMaster,
      yong,
      strength,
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
  /** 各天首选喜用神的频次，从高到低 */
  top: ElementShare[];
  /** 各天日主五行的频次，从高到低 */
  dayMasters: ElementShare[];
  /** 日主偏强 / 偏弱 / 平衡的天数 */
  strengths: Record<DayAnalysis['strength'], number>;
}

function shares(counter: Partial<Record<Element, number>>, days: number): ElementShare[] {
  return (Object.entries(counter) as [Element, number][])
    .map(([wx, count]) => ({ wx, count, share: days ? count / days : 0 }))
    .sort((a, b) => b.count - a.count);
}

export const MAX_RANGE_DAYS = 120;

/**
 * 逐日推算一段日期范围并汇总。范围非法或超出上限时返回 null。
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
  let counted = 0;
  for (let i = 0; i < days; i++) {
    const d = new Date(s + i * dayMs);
    const a = analyzeDay({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
    if (!a) continue;
    counted++;
    yongCount[a.yong[0]] = (yongCount[a.yong[0]] ?? 0) + 1;
    masterCount[a.dayMaster] = (masterCount[a.dayMaster] ?? 0) + 1;
    strengths[a.strength]++;
  }
  if (!counted) return null;
  return { days: counted, top: shares(yongCount, counted), dayMasters: shares(masterCount, counted), strengths };
}

/**
 * 名字对喜用神的补益程度（0–100）：每字 100 分（首选喜用）、50 分（次选）、0 分，取平均。
 */
export function baziAffinity(nameElements: Element[], summary: BaziSummary): number {
  if (!nameElements.length) return 0;
  const first = summary.top[0]?.wx;
  const second = summary.top[1]?.wx;
  const per = nameElements.map(el => (el === first ? 100 : el === second ? 50 : 0));
  return per.reduce<number>((a, b) => a + b, 0) / per.length;
}
