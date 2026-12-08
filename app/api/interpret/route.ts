import { aiStreamHandler, asChart, asHistory } from '@/lib/ai/handler';
import { chartToText } from '@/lib/ai/chart-text';
import { buildInterpretSystem } from '@/lib/ai/prompts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 命盘 AI 解读（流式）。
 * body: { chart: ZiweiChart, messages: { role: 'user' | 'assistant', content: string }[] }
 * 命盘由前端排盘引擎生成并随请求带上；这里只负责把它转成文本交给模型。
 */
export async function POST(req: Request) {
  return aiStreamHandler(req, body => {
    const { chart, messages } = (body ?? {}) as { chart?: unknown; messages?: unknown };
    const system = buildInterpretSystem(chartToText(asChart(chart, 'chart')));
    return [{ role: 'system', content: system }, ...asHistory(messages)];
  });
}
