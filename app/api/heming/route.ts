import { aiStreamHandler, asChart, asOptionalText } from '@/lib/ai/handler';
import { chartToText } from '@/lib/ai/chart-text';
import { buildHemingSystem } from '@/lib/ai/prompts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 合盘 AI 分析（流式）。
 * body: { chartA: ZiweiChart, chartB: ZiweiChart, question?: string }
 * 不带 question 时输出完整合盘；带上时针对问题作答（前端的追问也走这里）。
 */
export async function POST(req: Request) {
  return aiStreamHandler(req, body => {
    const { chartA, chartB, question } = (body ?? {}) as {
      chartA?: unknown; chartB?: unknown; question?: unknown;
    };
    const a = asChart(chartA, 'chartA');
    const b = asChart(chartB, 'chartB');
    const q = asOptionalText(question);
    const system = buildHemingSystem(a, b, chartToText(a, '甲方'), chartToText(b, '乙方'), q !== undefined);
    return [{ role: 'system', content: system }, { role: 'user', content: q ?? '请对这两张命盘做完整的合盘分析。' }];
  });
}
