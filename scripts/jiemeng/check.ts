/**
 * 写词条时的自查：核对指定分类的内容文件，逐句比对古籍原文。
 *
 *   npx tsx scripts/jiemeng/check.ts dongwu guishen      # 核对这几个分类
 *   npx tsx scripts/jiemeng/check.ts                     # 核对全部
 *
 * 规则和回归测试是同一份（validate.ts）。有错误时逐条列出来，退出码 1。
 */
import { CATEGORIES, isCategorySlug } from '../../lib/jiemeng/types';
import { CATALOG } from '../../lib/jiemeng/data/catalog';
import { chapterOf } from '../../lib/jiemeng/text';
import { validateCatalog, validateContent, validateCoverage } from './validate';

const wanted = process.argv.slice(2).filter(a => !a.startsWith('-'));

async function main(): Promise<void> {
  const slugs = wanted.length > 0 ? wanted : CATEGORIES.map(c => c.slug);
  const errors: string[] = [];
  const allContent: import('../../lib/jiemeng/types').EntryContent[] = [];
  for (const slug of slugs) {
    const category = typeof slug === 'string' ? isCategorySlug(slug) : undefined;
    if (category === undefined) {
      errors.push(`没有「${slug}」这个分类`);
      continue;
    }
    // 只读这一个分类的内容文件：别的分类还在写的时候也能核对
    const mod = (await import(`../../lib/jiemeng/data/entries/${slug}`)) as { CONTENT: import('../../lib/jiemeng/types').EntryContent[] };
    const catalog = CATALOG.filter(item => item.category === category);
    const content = mod.CONTENT ?? [];
    allContent.push(...content);
    const found = validateContent(content, catalog, chapterOf);
    const planned = catalog.filter(item => !content.some(c => c.name === item.name));
    console.log(`【${category}】已写 ${content.length} / ${catalog.length} 条${planned.length > 0 ? `，待写：${planned.map(item => item.name).join('、')}` : ''}`);
    errors.push(...found);
  }
  if (wanted.length === 0) errors.push(...validateCatalog(CATALOG), ...validateCoverage(CATALOG, allContent));
  else errors.push(...validateCatalog(CATALOG.filter(item => slugs.some(s => s === item.category || isCategorySlug(s) === item.category))));

  if (errors.length > 0) {
    console.error(`\n发现 ${errors.length} 处问题：`);
    for (const e of errors) console.error(`  ✗ ${e}`);
    process.exitCode = 1;
    return;
  }
  console.log('\n全部通过');
}

main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
