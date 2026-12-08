/**
 * 开五格时的候选池：由程序预先算出符合五格的名字，交给 AI 从中挑选、写寓意。
 *
 * 为什么不让 AI 自己按笔画约束取名：五格只看康熙笔画，模型几乎做不到按笔画约束选字——
 * 实测 24 个候选里 23 个因五格被淘汰。而「枚举字对、算五格」正是程序擅长的事。
 *
 * 候选池怎么排：直接复用 scanName——它已经实现了出处、音律、生肖、八字、字形五个维度的打分，
 * 这里的名字就是「按约定规则已经很好的名字」，不再另造一套启发式。
 * 有出处的优先全部保留；其余按总分补到 total 个。
 */
import { evaluateWuge } from './wuge';
import { CORPUS } from './data/corpus.generated';
import type { CharData } from './types';

export interface WugePoolItem {
  name: string;
  /** 按五个维度算出的总分（0–100） */
  score: number;
}

/**
 * @param score 名字的打分函数，由调用方传入 scanName（避免这里重复实现一遍规则）
 */
export function buildWugePool(
  allowed: CharData[],
  givenLen: 1 | 2,
  passWuge: (kx: number[]) => boolean,
  score: (name: string) => number | null,
  total = 300,
): WugePoolItem[] {
  const kxOf = new Map(allowed.map(d => [d.c, d.kx]));
  const scored = new Map<string, number>();

  const consider = (name: string) => {
    if (scored.has(name)) return;
    const kx = Array.from(name).map(c => kxOf.get(c));
    if (kx.some(n => n === undefined) || !passWuge(kx as number[])) return;
    const s = score(name);
    if (s !== null) scored.set(name, s);
  };

  if (givenLen === 1) {
    for (const d of allowed) consider(d.c);
  } else {
    // 1. 两字连着出现在语料里的：这是真正的出处，数量有限（千余个），全部打分
    for (const l of CORPUS) {
      const t = l.text.replace(/[，。]/g, '');
      for (let i = 0; i + 1 < t.length; i++) consider(t.slice(i, i + 2));
    }
    // 2. 其余字对不穷举（72 万个要跑 8 秒）：只看「两字同见于一句诗」的组合——意象相配，才像个名字
    const pairs = new Set<string>();
    for (const l of CORPUS) {
      const chars = Array.from(new Set(Array.from(l.text.replace(/[，。]/g, '')))).filter(c => kxOf.has(c));
      for (const a of chars) for (const b of chars) if (a !== b) pairs.add(a + b);
    }
    for (const p of pairs) consider(p);
  }
  return Array.from(scored.entries())
    .map(([name, s]) => ({ name, score: s }))
    .sort((x, y) => y.score - x.score)
    .slice(0, total);
}
