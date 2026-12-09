/**
 * 词条清单与内容的合并，以及页面要用的查询。
 *
 * 只在服务端用（页面、接口、测试）：会把全部词条的白话和古籍原文读进来。
 * 浏览器里要认词时用 match.ts，它只读清单，不带内容。
 */
import { CATEGORIES, CATEGORY_SLUG, type CatalogItem, type CategoryKey, type DreamEntry } from './types';
import { CATALOG } from './data/catalog';
import { ALL_CONTENT } from './data/entries';
import { SLUGS } from './data/slugs.generated';

const catalogNames = new Set(CATALOG.map(item => item.name));
const contentByName = new Map(ALL_CONTENT.map(content => [content.name, content]));

/** 词条的拼音 slug：预先算好存在 slugs.generated.ts（清单改动后跑 npm run jiemeng:slugs） */
export const entrySlug = (item: Pick<CatalogItem, 'name' | 'slug'>): string => SLUGS[item.name] ?? item.slug ?? item.name;

/** 写好的词条，顺序与清单一致（清单按分类排） */
export const ENTRIES: DreamEntry[] = CATALOG.flatMap(item => {
  const content = contentByName.get(item.name);
  return content ? [{ ...item, ...content }] : [];
});

/** 清单里还没写内容的词条 */
export const PLANNED: CatalogItem[] = CATALOG.filter(item => !contentByName.has(item.name));

/** 内容文件里写了、清单里却没有的名称：名称写错时测试会报出来 */
export const ORPHAN_CONTENT: string[] = ALL_CONTENT.filter(content => !catalogNames.has(content.name)).map(content => content.name);

/** 词条页地址：/jiemeng/分类/slug */
export function entryPath(item: Pick<CatalogItem, 'name' | 'category' | 'slug'>): string {
  return `/jiemeng/${CATEGORY_SLUG[item.category]}/${entrySlug(item)}`;
}

/** 按地址找词条；分类或 slug 不对就返回 undefined */
export function findEntry(categorySlug: string, slug: string): DreamEntry | undefined {
  return ENTRIES.find(e => CATEGORY_SLUG[e.category] === categorySlug && entrySlug(e) === slug);
}

export function entriesIn(category: CategoryKey): DreamEntry[] {
  return ENTRIES.filter(e => e.category === category);
}

/** 常见梦象：首页区块与总览页展示 */
export const HOT_ENTRIES: DreamEntry[] = ENTRIES.filter(e => e.hot);

/** 相关梦象：同类的其他词条，常见的排前面 */
export function relatedEntries(entry: DreamEntry, limit = 8): DreamEntry[] {
  const others = entriesIn(entry.category).filter(e => e.name !== entry.name);
  const hot = others.filter(e => e.hot);
  const rest = others.filter(e => !e.hot);
  return [...hot, ...rest].slice(0, limit);
}

/** 列表里用的一句话：取白话的第一句，太长就截断 */
export function summaryLead(summary: string, max = 56): string {
  const first = summary.split(/[。；]/)[0].trim();
  return first.length > max ? `${first.slice(0, max)}…` : first;
}

export interface CategoryCount {
  key: CategoryKey;
  slug: string;
  written: number;
  planned: number;
}

/** 每个分类已写、待写各多少条 */
export function categoryCounts(): CategoryCount[] {
  return CATEGORIES.map(c => ({
    key: c.key,
    slug: c.slug,
    written: ENTRIES.filter(e => e.category === c.key).length,
    planned: PLANNED.filter(e => e.category === c.key).length,
  }));
}
