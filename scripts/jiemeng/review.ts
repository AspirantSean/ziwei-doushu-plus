/**
 * 生成词条审阅文档：清单（已写 / 待写）加已写词条的全文，写到 scripts/jiemeng/.cache/review.md。
 * 给人过目用的，不入库。
 *
 *   npx tsx scripts/jiemeng/review.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { ENTRIES, PLANNED, entrySlug } from '../../lib/jiemeng/entries';
import { CATEGORIES, CATEGORY_SLUG, SITUATION_LABEL, type CategoryKey, type DreamEntry } from '../../lib/jiemeng/types';
import { sourceLines, ALL_LINES } from '../../lib/jiemeng/text';

const OUT = resolve(import.meta.dirname, '.cache/review.md');

function renderEntry(e: DreamEntry, index: number): string {
  const out: string[] = [];
  out.push(`### ${index}. ${e.name}（${e.category}）　\`${CATEGORY_SLUG[e.category]}/${entrySlug(e)}\`${e.hot ? '　常见' : ''}`);
  out.push(`- 别名：${e.aliases.join('、')}`);
  out.push(`- **白话（本站整理，${e.summary.length} 字）**：${e.summary}`);
  if (e.classical.length === 0) {
    out.push('- **古籍原文**：书里没有直接对应的句子');
  } else {
    const byChapter = new Map<string, string[]>();
    for (const line of sourceLines(e.classical)) {
      const list = byChapter.get(line.chapter) ?? [];
      list.push(line.text);
      byChapter.set(line.chapter, list);
    }
    out.push(`- **古籍原文**（民间本《周公解梦》，${e.classical.length} 条）`);
    for (const [chapter, lines] of byChapter) {
      out.push(`  - 《${chapter}》`);
      for (const line of lines) {
        const note = e.notes?.[line];
        out.push(`    - ${line}${note ? `　〔注：${note}〕` : ''}`);
      }
    }
  }
  if (e.roles && e.roles.length > 0) {
    out.push('- **按处境分述**');
    for (const r of e.roles) {
      const basis = r.basis === 'classical' ? `古籍依据：${(r.lines ?? []).join('、')}` : '通行说法，无古籍出处';
      out.push(`  - ${SITUATION_LABEL[r.situation]}：${r.text}（${basis}）`);
    }
  } else {
    out.push('- **按处境分述**：无');
  }
  return out.join('\n');
}

const written = new Map<CategoryKey, DreamEntry[]>();
const planned = new Map<CategoryKey, typeof PLANNED>();
for (const c of CATEGORIES) {
  written.set(c.key, ENTRIES.filter(e => e.category === c.key));
  planned.set(c.key, PLANNED.filter(p => p.category === c.key));
}

const md: string[] = [];
md.push('# 周公解梦词条审阅（检查点②）');
md.push('');
md.push(`已写 ${ENTRIES.length} 条，待写 ${PLANNED.length} 条，合计 ${ENTRIES.length + PLANNED.length} 条。古籍原文取自民间本《周公解梦》（27 篇，${ALL_LINES.length} 条短句）。`);
md.push('');
md.push('## 一、清单');
md.push('');
md.push('| 分类 | 已写 | 待写 | 合计 |');
md.push('|---|---|---|---|');
for (const c of CATEGORIES) {
  const d = written.get(c.key)!.length;
  const p = planned.get(c.key)!.length;
  md.push(`| ${c.key} | ${d} | ${p} | ${d + p} |`);
}
md.push(`| **合计** | **${ENTRIES.length}** | **${PLANNED.length}** | **${ENTRIES.length + PLANNED.length}** |`);
md.push('');
for (const c of CATEGORIES) {
  const d = written.get(c.key)!.map(e => `**${e.name}**`).join('、') || '—';
  const p = planned.get(c.key)!.map(x => x.name).join('、') || '—';
  md.push(`- **${c.key}**（\`${c.slug}\`）`);
  md.push(`  - 已写：${d}`);
  md.push(`  - 待写：${p}`);
}
md.push('');
md.push('## 二、口径');
md.push('');
md.push('1. **两层分开**：古籍原文逐字取自民间本，篇名自动解析；白话是本站整理的通行说法，用「旧说……」「民间的讲法……」的句式，不冒充古籍。');
md.push('2. **原文只收「梦见 X」的句子**：X 出现在后半句、是征兆而不是梦象的不算。例如「狂风大雨人死亡」归「风」「下雨」，不归「死亡」。');
md.push('3. **同一梦象的原文全收，不挑吉凶**。一条原文可以同时属于两个梦象，如「火烧日月有人助」既在「火」也在「太阳」。');
md.push('4. **书里没有就不硬凑**：如「被追赶」，原文留空，白话里写明书里没有对应句子。');
md.push('5. **疑似讹字照录**，在后面括注，如「蛇蛟人」注「蛟」疑为「咬」，不擅自改字。');
md.push('6. **按处境分述只收有依据的**，并标明是古籍依据还是通行说法。');
md.push('7. **白话不下断语**，凶祸类在末尾说明不预示现实。');
md.push('');
md.push(`## 三、已写的 ${ENTRIES.length} 条`);
md.push('');
ENTRIES.forEach((e, i) => {
  md.push(renderEntry(e, i + 1));
  md.push('');
});

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, md.join('\n'), 'utf8');
console.log(`已写入 ${OUT}（${ENTRIES.length} 条已写，${PLANNED.length} 条待写）`);
