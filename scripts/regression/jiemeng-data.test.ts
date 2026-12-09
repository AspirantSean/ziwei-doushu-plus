/**
 * 周公解梦词条数据回归。
 *
 * 规则只有一份，写在 scripts/jiemeng/validate.ts（写词条时的自查 check.ts 用的也是它）：
 *   民间本全文：27 篇、无重复短句、每条 5–20 字；
 *   清单：名称唯一、同一分类下地址唯一、分类合法；
 *   内容：名称在清单里、白话 80–220 字且不用断语、古籍原文逐条能在全文里找到、
 *         身份说法的依据对得上；
 *   覆盖：每个分类都有写好的词条，清单里的 150 条全部写完。
 *
 * 不打网络、不调模型。写错一个字都会在这里被拦下，不让它悄悄上页。
 */
import assert from 'node:assert/strict';
import { ZHOUGONG_TEXT } from '../../lib/jiemeng/data/zhougong.generated';
import { CATALOG } from '../../lib/jiemeng/data/catalog';
import { SLUGS } from '../../lib/jiemeng/data/slugs.generated';
import { ALL_CONTENT } from '../../lib/jiemeng/data/entries';
import { ENTRIES, PLANNED, ORPHAN_CONTENT, categoryCounts, HOT_ENTRIES } from '../../lib/jiemeng/entries';
import { chapterOf } from '../../lib/jiemeng/text';
import { validateCatalog, validateContent, validateCoverage, validateSlugs, validateText } from '../jiemeng/validate';

const errors = [
  ...validateText(ZHOUGONG_TEXT),
  ...validateCatalog(CATALOG),
  ...validateSlugs(CATALOG, SLUGS),
  ...validateContent(ALL_CONTENT, CATALOG, chapterOf),
  ...validateCoverage(CATALOG, ALL_CONTENT),
];
for (const e of errors) console.error(`  ✗ ${e}`);
assert.deepEqual(errors, [], `词条数据有 ${errors.length} 处问题（见上）`);
assert.deepEqual(ORPHAN_CONTENT, [], '内容文件里的名称都要能在清单里找到');
assert.equal(PLANNED.length, 0, `清单里还有 ${PLANNED.length} 条没写：${PLANNED.map(p => p.name).join('、')}`);

const lines = ZHOUGONG_TEXT.chapters.reduce((s, c) => s + c.lines.length, 0);
console.log(`民间本：${ZHOUGONG_TEXT.chapters.length} 篇，${lines} 条短句，版本 ${ZHOUGONG_TEXT.source.oldid}`);
console.log(`词条：清单 ${CATALOG.length} 条，已写 ${ENTRIES.length} 条`);
for (const c of categoryCounts()) console.log(`  ${c.key}：${c.written} 条`);
const noClassical = ENTRIES.filter(e => e.classical.length === 0).map(e => e.name);
console.log(`常见梦象：${HOT_ENTRIES.map(e => e.name).join('、')}`);
console.log(`书里没有对应句子的词条：${noClassical.join('、')}`);
console.log('Jiemeng entry data regressions passed');
