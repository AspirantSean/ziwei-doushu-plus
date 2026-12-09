import { aiStreamHandler } from '@/lib/ai/handler';
import { NamingInputError } from '@/lib/qiming/context';
import { analyzeName, buildInterpretMessages } from '@/lib/qiming/interpret';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 名字解读 · AI 解读（流式）。计入「解读」额度（每天 20 次里的一次）。
 *
 * 先校验、再扣额度：名字解析不了、出生信息不合法时直接返回 400 { error }，
 * 不占用当天的解读次数。校验通过才把请求交给流式处理器，由它在事实之上写文章。
 *
 * body: InterpretInput（与 /api/qiming/interpret 相同）。
 * 响应格式与 /api/interpret 相同：每行 data: {"delta":{"text":"…"}}，以 data: [DONE] 结束。
 */
export async function POST(req: Request) {
  let prepared: ReturnType<typeof analyzeName>;
  try {
    // 读副本，原始请求留给流式处理器
    prepared = analyzeName(await req.clone().json());
  } catch (e) {
    if (e instanceof NamingInputError) return Response.json({ error: e.message }, { status: 400 });
    return Response.json({ error: '请求内容不是合法的 JSON，或格式不正确' }, { status: 400 });
  }
  const result = prepared;
  return aiStreamHandler(req, () => buildInterpretMessages(result));
}
