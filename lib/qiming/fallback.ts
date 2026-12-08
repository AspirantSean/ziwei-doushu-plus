/**
 * 兜底候选：模型连续几轮都没给出可用候选时，由程序直接按五个维度的总分挑出名字。
 * 这是最后一道保险，保证接口不会因为模型输出的随机性而空手而归（实测偶发：模型返回不合规格的 JSON）。
 * 寓意按字义拼一句，并注明出处；这些候选都是真出处、过了全部硬性条件，只是没有 AI 润色。
 */
import { allowedCharsByElement, getChar } from './chars';
import { scanName } from './scan';
import { buildWugePool } from './wuge-pool';
import { evaluateWuge } from './wuge';
import { CORPUS } from './data/corpus.generated';
import type { NameCandidate, NameTag, NamingContext } from './types';

type Accepted = Omit<NameCandidate, 'tag' | 'meaning'> & { tag: NameTag; meaning: string };

const meaningOf = (name: string): string => {
  const defs = Array.from(name).map(c => getChar(c)?.def?.split(/[；;]/)[0].replace(/…$/, '') ?? '').filter(Boolean);
  return defs.length ? defs.join('；') + '。' : '';
};

/** 候选来源：两字连着出现在某句语料里的名字（开五格时再加候选池里的） */
function poolFor(ctx: NamingContext, exclude: Set<string>): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  const push = (n: string) => { if (!seen.has(n) && !exclude.has(n)) { seen.add(n); names.push(n); } };
  for (const l of CORPUS) {
    const t = l.text.replace(/[，。]/g, '');
    for (let i = 0; i + 1 < t.length; i++) push(t.slice(i, i + 2));
  }
  if (ctx.wugeOn) {
    const allowed = Object.values(allowedCharsByElement(ctx.zodiacs, ctx.avoidChars)).flat();
    const surnameKx = ctx.surnameChars.map(c => c.kx);
    for (const p of buildWugePool(allowed, ctx.req.nameLength, kx => evaluateWuge(surnameKx, kx).ok, n => { const r = scanName(n, ctx); return r.ok ? r.candidate.scores.total : null; })) push(p.name);
  }
  if (ctx.req.nameLength === 1) {
    for (const d of Object.values(allowedCharsByElement(ctx.zodiacs, ctx.avoidChars)).flat()) push(d.c);
  }
  return names;
}

export function fallbackCandidates(ctx: NamingContext, exclude: Set<string>, want: number): Accepted[] {
  const out: Accepted[] = [];
  for (const name of poolFor(ctx, exclude)) {
    if (out.length >= want) break;
    const r = scanName(name, ctx);
    if (!r.ok) continue;
    const src = r.candidate.source;
    const meaning = [meaningOf(name), src ? `出自${src.collection}·${src.title}「${src.text}」` : ''].filter(Boolean).join('。');
    out.push({ ...r.candidate, tag: 'neutral', meaning });
  }
  return out.sort((a, b) => b.scores.total - a.scores.total);
}
