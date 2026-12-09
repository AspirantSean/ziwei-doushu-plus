import { NamingInputError } from '@/lib/qiming/context';
import { analyzeName } from '@/lib/qiming/interpret';
import type { InterpretResult } from '@/lib/qiming/interpret-types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 名字解读 · 事实（不算 AI、不占额度）。
 *
 * 算出一个名字的全部事实——逐字读音、五行、笔画、结构，出处，谐音检查，需要注意的地方，
 * 分项标签，以及（填了出生信息时的）生肖与八字喜用神。页面拿到后先把这一层显示出来，
 * 再去请求流式解读（/api/qiming/interpret/stream）。
 *
 * body: InterpretInput（见 lib/qiming/interpret-types.ts）→ InterpretResult。
 * 入参不合法返回 400 { error }，error 直接给用户看。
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
    // 父母命盘的文字只给模型看，不发到浏览器
    const { parentsChartText: _forModelOnly, ...result } = analyzeName(body);
    return Response.json(result satisfies InterpretResult);
  } catch (e) {
    if (e instanceof NamingInputError) return Response.json({ error: e.message }, { status: 400 });
    console.error('[qiming/interpret]', (e as Error)?.message ?? e);
    return Response.json({ error: '解读服务出现内部错误，请稍后再试' }, { status: 500 });
  }
}
