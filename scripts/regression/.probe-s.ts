// 探针：标准扶抑法下的强弱分布与各时辰喜用神
import { summarizeRange, SHICHEN_NAMES } from '../../lib/qiming/bazi';

const ranges: [string, string][] = [
  ['2027-03-01', '2027-04-15'], ['2026-11-01', '2026-12-10'], ['2027-10-20', '2027-11-30'],
  ['2027-01-01', '2027-02-15'], ['2027-06-01', '2027-07-10'], ['2027-04-20', '2027-05-20'],
];
for (const [a, b] of ranges) {
  const p = (s: string) => { const [y, m, d] = s.split('-').map(Number); return { year: y, month: m, day: d }; };
  const r = summarizeRange(p(a), p(b))!;
  const n = r.slots;
  console.log(`${a} ~ ${b}  强弱 强${r.strengths.强} 中${r.strengths.中} 弱${r.strengths.弱}（共 ${n}）`);
  console.log('  各时辰首选：', r.byShichen.map((row, h) => SHICHEN_NAMES[h] + (row[0]?.wx ?? '—')).join(' '));
  console.log('  整体分布：', r.top.map(t => `${t.wx} ${Math.round(t.share * 100)}%`).join('、'));
  // 首选的份额有多集中
  const shares = r.byShichen.map(row => Math.round((row[0]?.share ?? 0) * 100));
  console.log('  各时辰首选份额：', shares.join(' ') + '%');
}
