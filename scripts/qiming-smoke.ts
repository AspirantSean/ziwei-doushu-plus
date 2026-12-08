/**
 * 起名接口冒烟测试（手动运行，不在 npm test 里）：
 *   npx tsx scripts/qiming-smoke.ts [站点地址，默认 http://localhost:3001]
 *
 * 向 /api/qiming 发一次真实请求，打印背景、每个候选和各维度得分。
 * 依赖 DEEPSEEK_API_KEY（服务端读取）；需要先 npm run qiming:build 生成数据。
 */
import { namingRequestToParams } from '../lib/qiming/share';
import type { NamingRequest, NamingResult } from '../lib/qiming/types';

const base = (process.argv[2] ?? 'http://localhost:3001').replace(/\/+$/, '');

const parent = (o: Partial<NamingRequest['father']>) => ({
  name: '', year: '1990', month: '1', day: '1', clockHour: '8', clockMinute: '0', unknownTime: false,
  province: '', city: '', longitude: 120, gender: 'male' as const, ...o,
});

async function call(req: NamingRequest, label: string): Promise<void> {
  console.log(`\n===== ${label} =====`);
  console.log(`可分享链接：${base}/qiming?${namingRequestToParams({ ...req, exclude: [] }).toString()}`);
  const t0 = Date.now();
  const res = await fetch(`${base}/api/qiming`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  console.log(`HTTP ${res.status}　用时 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
  const data = (await res.json().catch(() => null)) as (NamingResult & { error?: string }) | null;
  if (!res.ok || !data || !Array.isArray(data.candidates)) {
    console.log('失败：', data?.error ?? res.statusText);
    return;
  }
  const { context: ctx } = data;
  console.log(`生肖：${ctx.zodiacs.join(' / ') || '（未填预产期）'}　姓氏：${ctx.surname}　轮次：${data.rounds}　淘汰：${data.dropped}`);
  if (ctx.bazi) console.log(`喜用神：${ctx.bazi.top.map(t => `${t.wx} ${Math.round(t.share * 100)}%`).join('、')}`);
  for (const p of ctx.parents) console.log(`${p.parent}属${p.zodiac}，与宝宝：${p.label}（${p.text}）`);
  if (data.parentsNote) console.log(`父母命盘取意：${data.parentsNote}`);
  if (data.note) console.log(`提示：${data.note}`);
  console.log(`\n候选 ${data.candidates.length} 个：`);
  for (const c of data.candidates) {
    const s = c.scores;
    console.log(
      `  ${'★'.repeat(c.stars)}${'☆'.repeat(5 - c.stars)}  ${c.fullName.padEnd(4, '　')} ${c.pinyin}  [${c.tag}]  总 ${s.total}` +
      `（出处 ${s.source} 音律 ${s.phonetics} 生肖 ${s.zodiac} 八字 ${s.bazi ?? '—'} 字形 ${s.shape}）`,
    );
    console.log(`      ${c.meaning}`);
    if (c.source) console.log(`      出处：${c.source.collection}·${c.source.title}「${c.source.text}」`);
    if (c.notes.length) console.log(`      备注：${c.notes.join('；')}`);
  }
}

async function main(): Promise<void> {
  const common = {
    father: parent({ name: '张伟' }), mother: parent({ name: '李娜', gender: 'female' }),
    surname: '张', avoidChars: '', avoidHomophone: false, generationChar: '', siblingNames: '',
    styles: [], nameLength: 2 as const, useWuge: false, exclude: [],
  };
  await call({ ...common, gender: 'unknown', dueStart: '2027-03-01', dueEnd: '2027-04-15', styles: ['shijing', 'tangsong'] }, '性别未知 + 预产期范围 + 诗经唐诗风格');
  await call({ ...common, gender: 'boy', avoidChars: '伟' }, '男孩 + 避讳「伟」+ 无预产期');
  await call({ ...common, gender: 'girl', useWuge: true }, '女孩 + 五格开关');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
