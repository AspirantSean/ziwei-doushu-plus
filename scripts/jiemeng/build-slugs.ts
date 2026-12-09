/**
 * 生成词条地址对照表：lib/jiemeng/data/slugs.generated.ts（词条名 → 拼音 slug）。
 *
 * 拼音库（pinyin-pro）带着一部字典，不能打进浏览器；所以在构建之外先算好，
 * 浏览器里的认词索引（match.ts）只读这张小表。
 *
 *   npx tsx scripts/jiemeng/build-slugs.ts        # 或 npm run jiemeng:slugs
 *
 * 清单改动后重跑。多音字取错音时，在清单的对应词条上用 slug 字段写死。
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CATALOG } from '../../lib/jiemeng/data/catalog';
import { slugify } from '../../lib/jiemeng/slug';

const OUT = resolve(import.meta.dirname, '../../lib/jiemeng/data/slugs.generated.ts');

const slugs = new Map<string, string>();
for (const item of CATALOG) slugs.set(item.name, item.slug ?? slugify(item.name));

const q = (s: string): string => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const lines = [
  '/**',
  ' * 词条名 → 拼音 slug。由 scripts/jiemeng/build-slugs.ts 生成，勿手改；清单改动后重跑 `npm run jiemeng:slugs`。',
  ' * 浏览器里的认词索引要用它，而拼音库太重，不能打进浏览器，所以先在这里算好。',
  ' */',
  '',
  'export const SLUGS: Record<string, string> = {',
];
for (const [name, slug] of slugs) lines.push(`  ${q(name)}: ${q(slug)},`);
lines.push('};', '');
writeFileSync(OUT, lines.join('\n'), 'utf8');
console.log(`已写入 ${OUT}（${slugs.size} 条）`);
