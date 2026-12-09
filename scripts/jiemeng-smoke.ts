/**
 * 解梦接口冒烟测试（手动运行，不在 npm test 里；会调用真实的 DeepSeek，花额度）：
 *   npx tsx scripts/jiemeng-smoke.ts [站点地址，默认 http://localhost:3001]
 *
 * 发三次请求：带梦象的解读、追问、没认出梦象的解读，把流式输出逐段打印出来。
 * 依赖服务端配置了 DEEPSEEK_API_KEY。额度按浏览器 ID 计，这里每次用一个新 ID，
 * 不占你自己在页面上的免费次数。
 */
const base = (process.argv[2] ?? 'http://localhost:3001').replace(/\/+$/, '');
const userId = `smoke-${Date.now().toString(36)}`;

async function call(body: unknown, label: string): Promise<string | null> {
  console.log(`\n===== ${label} =====`);
  const t0 = Date.now();
  let res: Response;
  try {
    res = await fetch(`${base}/api/jiemeng`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
      body: JSON.stringify(body),
    });
  } catch (e) {
    console.log(`连不上 ${base}：${e instanceof Error ? e.message : e}`);
    return null;
  }
  if (res.status === 404) {
    console.log('接口不存在：服务端没起来，或是跑的不带解梦接口的版本。');
    return null;
  }
  if (!res.ok || !res.body) {
    console.log(`HTTP ${res.status}`, (await res.text().catch(() => '')).slice(0, 300));
    return null;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let full = '';
  let firstAt = 0;
  // 一个网络 chunk 可能只带半行 data: {...，攒到换行再解析
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    pending += decoder.decode(value, { stream: true });
    const lines = pending.split('\n');
    pending = lines.pop() ?? '';
    for (const raw of lines) {
      if (!raw.startsWith('data: ')) continue;
      const data = raw.slice(6);
      if (data === '[DONE]') continue;
      try {
        const text = (JSON.parse(data) as { delta?: { text?: string } }).delta?.text ?? '';
        if (text) {
          if (firstAt === 0) firstAt = Date.now();
          full += text;
          process.stdout.write(text);
        }
      } catch { /* 半行或不合法的 JSON，跳过 */ }
    }
  }
  const seconds = ((Date.now() - t0) / 1000).toFixed(1);
  const firstSeconds = firstAt ? ((firstAt - t0) / 1000).toFixed(1) : '—';
  console.log(`\n—— 用时 ${seconds} 秒（首段 ${firstSeconds} 秒），${full.length} 字`);
  return full;
}

async function main(): Promise<void> {
  const dream = '我梦见一条大蛇从水里爬出来，追着我跑，我怎么都跑不快，最后惊醒了。';
  const reading = await call(
    { dream, entries: ['蛇', '被追赶'], situations: ['workStress'], messages: [] },
    '① 带梦象的解读（蛇、被追赶；处境：工作压力大）',
  );
  if (reading) {
    await call(
      {
        dream, entries: ['蛇', '被追赶'], situations: ['workStress'],
        messages: [
          { role: 'assistant', content: reading },
          { role: 'user', content: '这和我最近想换工作有关吗？' },
        ],
      },
      '② 追问',
    );
  }
  await call(
    { dream: '我梦见一个说不清形状的东西蹲在窗口，一动不动地看着我。', entries: [], situations: [], messages: [] },
    '③ 没认出梦象的解读',
  );
}

main().catch(error => { console.error(error); process.exitCode = 1; });
