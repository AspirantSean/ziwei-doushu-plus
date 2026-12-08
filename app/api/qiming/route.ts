import { AiConfigError, AiUpstreamError, userKeyFrom } from '@/lib/ai/deepseek';
import { consumeQuota, quotaMessage } from '@/lib/ai/quota';
import { generateNames, NamingInputError } from '@/lib/qiming/generate';
import type { NamingRequest } from '@/lib/qiming/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 宝宝起名。非流式：一次请求返回结构化 JSON。
 * body: NamingRequest（见 lib/qiming/types.ts）
 * 返回 NamingResult；出错时 { error: 给用户看的原因 }。
 *
 * 按约定不做限流（自用）。程序先按硬性条件逐个校验 AI 提交的候选，不够数自动补要。
 */
export async function POST(req: Request) {
  let body: unknown;
  try {
    const text = await req.text();
    if (text.length > 40_000) return Response.json({ error: '请求体过大' }, { status: 413 });
    body = JSON.parse(text);
  } catch {
    return Response.json({ error: '请求体不是合法的 JSON' }, { status: 400 });
  }

  try {
    const userKey = userKeyFrom(req);
    // 每日免费额度：起名 3 次/日；自带密钥的不计
    if (!consumeQuota(req, 'qiming', !!userKey)) {
      return Response.json({ error: quotaMessage('qiming') }, { status: 429 });
    }
    return Response.json(await generateNames(body as NamingRequest, userKey));
  } catch (e) {
    if (e instanceof NamingInputError) return Response.json({ error: e.message }, { status: 400 });
    const friendly = e instanceof AiConfigError || e instanceof AiUpstreamError
      ? e.message
      : '起名服务出现内部错误，请稍后再试';
    if (!(e instanceof AiConfigError || e instanceof AiUpstreamError)) {
      console.error('[qiming]', (e as Error)?.message ?? e);
    }
    return Response.json({ error: friendly }, { status: 502 });
  }
}
