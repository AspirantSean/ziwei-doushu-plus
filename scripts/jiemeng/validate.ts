/**
 * 词条数据的校验，回归测试（scripts/regression/jiemeng-data.test.ts）和
 * 写词条时的自查（scripts/jiemeng/check.ts）共用这一份规则。
 *
 * 返回错误列表，空数组就是全部通过。
 */
import { CATEGORIES, SITUATION_LABEL, type CatalogItem, type DreamText, type EntryContent } from '../../lib/jiemeng/types';
import { chapterOf } from '../../lib/jiemeng/text';
import { slugify } from '../../lib/jiemeng/slug';

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** 白话里不用的断语 */
const BANNED_PHRASES = ['预示你将', '一定会', '注定'];
/** 这两个处境下不配凶的说法 */
const SENSITIVE_SITUATIONS = new Set<string>(['illness', 'bereaved']);
/** 「亡」只认作征兆的写法（妻亡、子亡），不认「先亡尊长」里的「亡」——那是吉句 */
const HARSH_OMEN = /必主死|大凶|主凶|死亡|主丧|必死|有死伤|[妻子儿]亡|主死/;

function checkAliases(name: string, aliases: string[], what: string, errors: string[]): void {
  if (!Array.isArray(aliases) || aliases.length === 0) {
    errors.push(`${what}「${name}」要有别名`);
    return;
  }
  const seen = new Set<string>();
  for (const a of aliases) {
    if (typeof a !== 'string' || a.trim().length === 0) errors.push(`${what}「${name}」的别名不能是空的`);
    else if (a === name) errors.push(`${what}「${name}」的别名里不必再写词条名`);
    else if (seen.has(a)) errors.push(`${what}「${name}」的别名重复：「${a}」`);
    seen.add(a);
  }
}

// ─── 民间本全文 ──────────────────────────────────────────────────

export function validateText(text: DreamText): string[] {
  const errors: string[] = [];
  if (text.chapters.length !== 27) errors.push(`民间本应是 27 篇，实际 ${text.chapters.length}`);
  if (text.preface.length === 0) errors.push('没有读到卷首「诗曰」');
  if (!Number.isInteger(text.source.oldid)) errors.push('没有记下取文时的版本号');
  const all = text.chapters.flatMap(c => c.lines);
  if (all.length < 900) errors.push(`全书短句应不少于 900 条，实际 ${all.length}`);
  for (const c of text.chapters) if (c.lines.length === 0) errors.push(`「${c.title}」不是空的`);
  for (const line of all) {
    if (line.length < 5 || line.length > 20) errors.push(`短句长度应在 5–20 字：「${line}」`);
    if (chapterOf(line) === undefined) errors.push(`这条短句解析不出篇名：「${line}」`);
  }
  if (new Set(all).size !== all.length) errors.push('全书有重复的短句');
  return errors;
}

// ─── 清单 ────────────────────────────────────────────────────────

export function validateCatalog(catalog: CatalogItem[]): string[] {
  const errors: string[] = [];
  const names = new Set<string>();
  const addresses = new Map<string, string>();
  for (const item of catalog) {
    const what = '清单词条';
    if (typeof item.name !== 'string' || item.name.length < 1 || item.name.length > 6) errors.push(`${what}名称应在 1–6 个字：${String(item.name)}`);
    if (!CATEGORIES.some(c => c.key === item.category)) errors.push(`${what}「${item.name}」分类不合法：${String(item.category)}`);
    checkAliases(item.name, item.aliases, what, errors);
    if (names.has(item.name)) errors.push(`词条名重复：「${item.name}」`);
    names.add(item.name);
    // 地址是「分类/slug」：同一分类里不能重复，「树」和「书」同为 shu 但分属不同分类，不冲突
    const slug = item.slug ?? slugify(item.name);
    if (!SLUG_RE.test(slug)) errors.push(`${what}「${item.name}」的 slug 只能是小写拼音、数字和连字符：${slug}`);
    const key = `${item.category}/${slug}`;
    const other = addresses.get(key);
    if (other !== undefined) errors.push(`同一个分类下地址重复「${key}」：「${item.name}」和「${other}」`);
    addresses.set(key, item.name);
    // 误认词要真的含有一个匹配词才起作用（「药水」含「水」）
    for (const w of item.falseFriends ?? []) {
      if (![item.name, ...item.aliases].some(m => w.includes(m))) {
        errors.push(`${what}「${item.name}」的误认词「${w}」里没有它的任何匹配词，写了也不起作用`);
      }
    }
  }
  return errors;
}

/** 地址对照表要与清单一致：清单改了却没重跑 npm run jiemeng:slugs 时报出来 */
export function validateSlugs(catalog: CatalogItem[], slugs: Record<string, string>): string[] {
  const errors: string[] = [];
  for (const item of catalog) {
    const expected = item.slug ?? slugify(item.name);
    if (slugs[item.name] !== expected) errors.push(`「${item.name}」的地址对照表不是最新的（应为 ${expected}，表里是 ${String(slugs[item.name])}）：重跑 npm run jiemeng:slugs`);
  }
  for (const name of Object.keys(slugs)) {
    if (!catalog.some(item => item.name === name)) errors.push(`地址对照表里多了一条清单里没有的「${name}」：重跑 npm run jiemeng:slugs`);
  }
  return errors;
}

// ─── 内容 ────────────────────────────────────────────────────────

/**
 * @param lookupLine 查一句原文在全书里的篇名；测试传 chapterOf，单独核对一个分类时传按需读取的版本
 */
export function validateContent(
  content: EntryContent[],
  catalog: CatalogItem[],
  lookupLine: (line: string) => string | undefined,
): string[] {
  const errors: string[] = [];
  const catalogByName = new Map(catalog.map(item => [item.name, item]));
  const seenNames = new Set<string>();
  for (const c of content) {
    const what = '词条';
    if (!catalogByName.has(c.name)) errors.push(`内容里的「${c.name}」不在清单里：名称是不是写错了`);
    if (seenNames.has(c.name)) errors.push(`「${c.name}」的内容写了两遍`);
    seenNames.add(c.name);

    if (typeof c.summary !== 'string' || c.summary.length < 80) errors.push(`${what}「${c.name}」的白话不少于 80 字，实际 ${c.summary?.length ?? 0}`);
    else if (c.summary.length > 220) errors.push(`${what}「${c.name}」的白话不超过 220 字，实际 ${c.summary.length}`);
    for (const banned of BANNED_PHRASES) {
      if (c.summary.includes(banned)) errors.push(`${what}「${c.name}」的白话不用「${banned}」这样的断语`);
    }

    if (!Array.isArray(c.classical)) {
      errors.push(`${what}「${c.name}」的 classical 应是数组`);
      continue;
    }
    const seenLines = new Set<string>();
    for (const line of c.classical) {
      if (seenLines.has(line)) errors.push(`${what}「${c.name}」的原文重复：「${line}」`);
      seenLines.add(line);
      if (lookupLine(line) === undefined) errors.push(`${what}「${c.name}」的这句不在民间本全文里：「${line}」`);
    }
    for (const key of Object.keys(c.notes ?? {})) {
      if (!seenLines.has(key)) errors.push(`${what}「${c.name}」的注所指的那句不在它的原文列表里：「${key}」`);
    }

    for (const r of c.roles ?? []) {
      if (!(r.situation in SITUATION_LABEL)) errors.push(`${what}「${c.name}」的身份说法用了未定义的处境：${String(r.situation)}`);
      if (typeof r.text !== 'string' || r.text.trim().length === 0) errors.push(`${what}「${c.name}」的身份说法不能是空的`);
      if (r.basis === 'classical') {
        if (!Array.isArray(r.lines) || r.lines.length === 0) errors.push(`${what}「${c.name}」标了古籍依据，就要列出对应的原文`);
        for (const line of r.lines ?? []) {
          if (lookupLine(line) === undefined) errors.push(`${what}「${c.name}」身份说法引用的这句不在民间本全文里：「${line}」`);
          // 养病中、近期丧亲不配凶的说法：古籍里的凶句照常收在词条原文里，但不拿来对着病人、丧亲的人作分述
          if (SENSITIVE_SITUATIONS.has(r.situation) && HARSH_OMEN.test(line)) {
            errors.push(`${what}「${c.name}」给「${SITUATION_LABEL[r.situation]}」配了凶的说法：「${line}」`);
          }
        }
      } else if (r.basis === 'folk') {
        if (r.lines !== undefined && r.lines.length > 0) errors.push(`${what}「${c.name}」标了通行说法，就不该带古籍原文`);
      } else {
        errors.push(`${what}「${c.name}」的身份说法要标明依据：classical 或 folk`);
      }
    }
  }
  return errors;
}

/** 清单里每一个分类都至少写了一条 */
export function validateCoverage(catalog: CatalogItem[], content: EntryContent[]): string[] {
  const written = new Set(content.map(c => c.name));
  return CATEGORIES
    .filter(c => !catalog.some(item => item.category === c.key && written.has(item.name)))
    .map(c => `「${c.key}」类下还没有写好的词条`);
}
