/**
 * 写词条时找原文用的小工具：列出全书里含某个字的短句和所在篇名。
 *
 *   npx tsx scripts/jiemeng/find.ts 蛇 齿 坟
 */
import { ALL_LINES, chapterOf } from '../../lib/jiemeng/text';

const keywords = process.argv.slice(2).filter(a => !a.startsWith('-'));
if (keywords.length === 0) {
  console.log('用法：npx tsx scripts/jiemeng/find.ts <关键词> [关键词…]');
  process.exit(0);
}
for (const kw of keywords) {
  const hits = ALL_LINES.filter(line => line.includes(kw));
  console.log(`\n【${kw}】${hits.length} 条`);
  for (const line of hits) console.log(`${line}　—— ${chapterOf(line)}`);
}
