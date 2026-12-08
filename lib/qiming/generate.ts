/**
 * 起名主流程：组装背景 → 让 AI 提交候选 → 程序逐个校验、计分 → 不够数自动再要 → 按配额挑选并排序。
 */
import { AiConfigError, AiUpstreamError, chatJson, getAiConfig } from '@/lib/ai/deepseek';
import { buildContext, NamingInputError } from './context';
import { buildNamingMessages, parseNamingResponse, quotaFor } from './prompt';
import { fallbackCandidates } from './fallback';
import { scanName } from './scan';
import type { NameCandidate, NamingContext, NamingRequest, NamingResult, NameTag } from './types';

export { NamingInputError };

export const TARGET_COUNT = 12;
/** 性别未知时的分组配额 */
export const UNKNOWN_QUOTA = { boy: 6, girl: 6, neutral: 4 } as const;
const MAX_ROUNDS = 3;

type Accepted = Omit<NameCandidate, 'tag' | 'meaning'> & { tag: NameTag; meaning: string };

const TAG_OK: Record<NamingRequest['gender'], (tag: NameTag) => boolean> = {
  boy: tag => tag !== 'girl',
  girl: tag => tag !== 'boy',
  unknown: () => true,
};

/**
 * 已知性别：按总分取前 N。
 * 性别未知：先按 男孩 6 / 女孩 6 / 通用 4 各取前几名；某组不够时，用其余候选按分数把总数补到 16。
 * 所以各组是「至少」拿到配额，补进来的可能落在任何组。
 */
export function pickFinal(list: Accepted[], gender: NamingRequest['gender']): NameCandidate[] {
  const sorted = list.slice().sort((a, b) => b.scores.total - a.scores.total);
  if (gender !== 'unknown') return sorted.slice(0, TARGET_COUNT);

  const cap = TARGET_COUNT + UNKNOWN_QUOTA.neutral;
  const chosen = new Set<Accepted>();
  for (const [tag, n] of Object.entries(UNKNOWN_QUOTA) as [NameTag, number][]) {
    for (const c of sorted.filter(c => c.tag === tag).slice(0, n)) chosen.add(c);
  }
  for (const c of sorted) {
    if (chosen.size >= cap) break;
    chosen.add(c);
  }
  // 分组展示：男孩 / 女孩 / 通用，组内按分数
  const order: NameTag[] = ['boy', 'girl', 'neutral'];
  return Array.from(chosen).sort((a, b) => order.indexOf(a.tag) - order.indexOf(b.tag) || b.scores.total - a.scores.total);
}

export async function generateNames(req: NamingRequest, userKey?: string | null): Promise<NamingResult> {
  const ctx = buildContext(req);
  const cfg = getAiConfig(userKey);

  const want = req.gender === 'unknown' ? TARGET_COUNT + UNKNOWN_QUOTA.neutral : TARGET_COUNT;
  const accepted: Accepted[] = [];
  const seen = new Set<string>(ctx.req.exclude);
  let dropped = 0;
  let rounds = 0;
  let parentsNote = '';
  let lastError: unknown = null;

  while (rounds < MAX_ROUNDS && accepted.length < want) {
    rounds++;
    const quota = quotaFor(req.gender, want - accepted.length);
    const messages = buildNamingMessages(ctx, quota, Array.from(seen));
    let raw: unknown;
    try {
      raw = await chatJson(messages, cfg, { maxTokens: 6000, timeoutMs: 180_000, temperature: 0.9 });
    } catch (e) {
      // 模型输出不合规格（非法 JSON、超时）是偶发的：手上已有候选就用手上的，否则继续下一轮，
      // 三轮都不行最后由 fallbackCandidates 兜底。只有密钥、余额这类配置问题才直接抛出。
      if (e instanceof AiConfigError) throw e;
      lastError = e;
      continue;
    }
    const parsed = parseNamingResponse(raw);
    if (!parentsNote) parentsNote = parsed.parentsNote;
    for (const c of parsed.candidates) {
      if (seen.has(c.name)) continue;
      seen.add(c.name);
      if (!c.homophoneOk || !TAG_OK[req.gender](c.tag)) { dropped++; continue; }
      const scan = scanName(c.name, ctx);
      if (!scan.ok) { dropped++; continue; }
      accepted.push({ ...scan.candidate, tag: c.tag, meaning: c.meaning });
    }
  }

  // 模型连续几轮都没给出可用候选：用程序自己按分数挑出来的名字兜底，不让用户空手而归
  if (!accepted.length) {
    for (const c of fallbackCandidates(ctx, seen, want)) accepted.push(c);
    if (!accepted.length) {
      if (lastError instanceof AiUpstreamError) throw lastError;
      const hint = dropped > 0 ? 'AI 提交的候选都没能通过校验' : 'AI 没有提交任何候选';
      throw new AiUpstreamError(`${hint}，请放宽条件后重试`);
    }
  }

  // 开五格时模型仍会提不少清单外的名字而被淘汰；不够数的直接用候选池里分最高的补齐（都是过了五格的）。
  // 排除集只用「已接受」的名字：被淘汰的不能再出现在结果里，但也不该挡住候选池里的高分名字。
  if (ctx.wugeOn && accepted.length < want) {
    const taken = new Set(accepted.map(c => c.name));
    for (const c of fallbackCandidates(ctx, taken, want - accepted.length)) accepted.push(c);
  }

  const final = pickFinal(accepted, req.gender);
  const note = final.length < want
    ? `符合全部条件的候选只有 ${final.length} 个。可以点「换一批」，或放宽避讳、生肖、五格等条件。`
    : '';

  return {
    candidates: final,
    context: { zodiacs: ctx.zodiacs, bazi: ctx.bazi, parents: ctx.parents, surname: ctx.surname },
    parentsNote,
    rounds,
    dropped,
    note,
  };
}

export type { NamingContext };
