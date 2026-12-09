import { aiStreamHandler, RequestError } from '@/lib/ai/handler';
import { buildContext, NamingInputError } from '@/lib/qiming/context';
import { buildExplainMessages } from '@/lib/qiming/explain';
import { scanName } from '@/lib/qiming/scan';
import type { NameCandidate, NameTag, NamingContext, NamingRequest } from '@/lib/qiming/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 单个名字的解读分析（流式）。计入「解读」额度。
 * body: { request: NamingRequest, name: string, meaning?: string, tag?: NameTag }
 *
 * 服务端用 scanName 把这个名字的全部事实重算一遍，再交给 AI 在事实之上写文章；
 * 响应格式与 /api/interpret 相同：每行 data: {"delta":{"text":"…"}}，以 data: [DONE] 结束。
 *
 * 先校验、再扣额度：名字不符合当前条件、请求不合法时直接返回 400 { error }，
 * 不占用当天的解读次数（此前是先扣额度再校验，被拒绝的请求也花掉一次）。
 */
export async function POST(req: Request) {
  let prepared: { ctx: NamingContext; candidate: NameCandidate };
  try {
    const body = await req.clone().json();
    const { request, name, meaning, tag } = (body ?? {}) as {
      request?: unknown; name?: unknown; meaning?: unknown; tag?: unknown;
    };
    if (typeof name !== 'string' || !name.trim()) throw new RequestError('缺少要解读的名字');
    const ctx = buildContext(request as NamingRequest);
    const r = scanName(name.trim(), ctx);
    if (!r.ok) throw new RequestError(`这个名字不符合当前条件：${r.reasons.join('，')}`);
    const safeTag: NameTag = tag === 'boy' || tag === 'girl' ? tag : 'neutral';
    prepared = {
      ctx,
      candidate: {
        ...r.candidate,
        tag: safeTag,
        meaning: typeof meaning === 'string' ? meaning.slice(0, 120) : '',
      },
    };
  } catch (e) {
    const message = e instanceof RequestError || e instanceof NamingInputError
      ? e.message
      : '请求内容不是合法的 JSON，或格式不正确';
    return Response.json({ error: message }, { status: 400 });
  }
  const { ctx, candidate } = prepared;
  return aiStreamHandler(req, () => buildExplainMessages(ctx, candidate));
}
