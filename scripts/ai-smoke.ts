/**
 * AI 接口冒烟测试（手动运行，不在 npm test 里）：
 *   npx tsx scripts/ai-smoke.ts [站点地址，默认 http://localhost:3001]
 *
 * 用排盘引擎生成两张真实命盘，分别请求 /api/interpret 与 /api/heming，
 * 把流式返回的解读拼起来打印。不需要密钥——密钥由服务端读取。
 */
import { generateChart } from '../lib/ziwei/algorithm';

const base = (process.argv[2] ?? 'http://localhost:3001').replace(/\/+$/, '');

async function stream(path: string, body: unknown): Promise<void> {
  const res = await fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  console.log(`\n===== ${path} → HTTP ${res.status}（${res.headers.get('content-type')}）=====`);
  if (!res.ok || !res.body) {
    console.log(await res.text());
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let text = '';
  let chunks = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks++;
    pending += decoder.decode(value, { stream: true });
    const lines = pending.split('\n');
    pending = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const data = line.slice(6);
      if (data === '[DONE]') continue;
      try { text += JSON.parse(data).delta?.text ?? ''; } catch { /* 半行，忽略 */ }
    }
  }
  console.log(text);
  console.log(`----- 共 ${text.length} 字，${chunks} 个网络 chunk -----`);
}

async function main() {
  const chart = generateChart({ year: 1990, month: 1, day: 1, hour: 5, gender: 'male' });
  const chartA = chart;
  const chartB = generateChart({ year: 1992, month: 6, day: 15, hour: 8, gender: 'female' });

  await stream('/api/interpret', {
    chart,
    messages: [{ role: 'user', content: '我的事业方向适合什么？请简短回答。' }],
  });
  await stream('/api/heming', { chartA, chartB, question: '两人相处最需要注意什么？请简短回答。' });
}

main().catch(error => { console.error(error); process.exitCode = 1; });
