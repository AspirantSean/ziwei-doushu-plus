import { aiStreamHandler, RequestError } from '@/lib/ai/handler';
import { buildContext } from '@/lib/qiming/context';
import { buildExplainMessages } from '@/lib/qiming/explain';
import { scanName } from '@/lib/qiming/scan';
import type { NameCandidate, NameTag, NamingRequest } from '@/lib/qiming/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 单个名字的解读分析（流式）。
 * body: { request: NamingRequest, name: string, meaning?: string, tag?: NameTag }
 *
 * 服务端用 scanName 把这个名字的全部事实重算一遍，再交给 AI 在事实之上写文章；
 * 响应格式与 /api/interpret 相同：每行 data: {"delta":{"text":"…"}}，以 data: [DONE] 结束。
 * 名字未通过当前条件的校验时返回 400（比如改了条件后名字已不合规）。
 */
export async function POST(req: Request) {
  return aiStreamHandler(req, body => {
    const { request, name, meaning, tag } = (body ?? {}) as {
      request?: unknown; name?: unknown; meaning?: unknown; tag?: unknown;
    };
    if (typeof name !== 'string' || !name.trim()) throw new RequestError('缺少要解读的名字');
    const ctx = buildContext(request as NamingRequest);
    const r = scanName(name.trim(), ctx);
    if (!r.ok) throw new RequestError(`这个名字不符合当前条件：${r.reasons.join('，')}`);
    const safeTag: NameTag = tag === 'boy' || tag === 'girl' ? tag : 'neutral';
    const candidate: NameCandidate = {
      ...r.candidate,
      tag: safeTag,
      meaning: typeof meaning === 'string' ? meaning.slice(0, 120) : '',
    };
    return buildExplainMessages(ctx, candidate);
  });
}
