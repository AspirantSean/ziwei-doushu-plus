/**
 * 从用户写下的梦里认出梦象，以及词条搜索。
 *
 * 这个文件会打进浏览器，只依赖清单（名称、别名、地址），不读白话和古籍原文。
 * 规则：
 *   - 长的匹配优先，被长匹配盖住的短匹配不算（「龙卷风」归「风」，不归「龙」；「生孩子」归「生孩子」，不归「婴儿」）；
 *   - 清单里各词条的「误认词」出现的地方不算（「药水」里的「水」、「仿佛」里的「佛」、「累死了」里的「死了」）。
 */
import { CATEGORIES, type CatalogItem } from './types';
import { CATALOG } from './data/catalog';
import { SLUGS } from './data/slugs.generated';
import { MAX_ENTRIES } from './limits';

export interface MatchIndexItem {
  name: string;
  category: CatalogItem['category'];
  slug: string;
  /** 词条名加别名，都是匹配词 */
  keywords: string[];
  /** 含有这些词的地方不算认出了它 */
  falseFriends: string[];
  hot: boolean;
}

/** 打进浏览器的那一份索引：只要认词和跳转用得到的字段 */
export const MATCH_INDEX: MatchIndexItem[] = CATALOG.map(item => ({
  name: item.name,
  category: item.category,
  slug: SLUGS[item.name] ?? item.slug ?? item.name,
  keywords: [item.name, ...item.aliases],
  falseFriends: item.falseFriends ?? [],
  hot: !!item.hot,
}));

const CATEGORY_PATH = new Map<string, string>(CATEGORIES.map(c => [c.key, c.slug]));

/** 词条页地址 */
export function entryUrl(item: { category: CatalogItem['category']; slug: string }): string {
  return `/jiemeng/${CATEGORY_PATH.get(item.category) ?? item.category}/${item.slug}`;
}

export interface DreamMatch {
  name: string;
  category: CatalogItem['category'];
  slug: string;
  /** 命中的那个词 */
  keyword: string;
  /** 在原文里的位置 */
  index: number;
}

/** 这一处命中是不是落在某个误认词里面 */
function insideFalseFriend(text: string, start: number, end: number, words: string[]): boolean {
  for (const w of words) {
    let from = 0;
    while (true) {
      const at = text.indexOf(w, from);
      if (at < 0) break;
      from = at + 1;
      if (at <= start && end <= at + w.length) return true;
    }
  }
  return false;
}

/** 从一段梦的文字里认出梦象，按在文中最先出现的位置排 */
export function matchDream(text: string, index: MatchIndexItem[] = MATCH_INDEX, limit = MAX_ENTRIES): DreamMatch[] {
  const found: { item: MatchIndexItem; keyword: string; start: number; end: number }[] = [];
  for (const item of index) {
    for (const keyword of item.keywords) {
      let from = 0;
      while (true) {
        const at = text.indexOf(keyword, from);
        if (at < 0) break;
        from = at + 1;
        if (insideFalseFriend(text, at, at + keyword.length, item.falseFriends)) continue;
        found.push({ item, keyword, start: at, end: at + keyword.length });
      }
    }
  }
  // 长的在前；一样长时靠前的在前
  found.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);

  const taken: [number, number][] = [];
  const seen = new Set<string>();
  const out: DreamMatch[] = [];
  for (const m of found) {
    if (seen.has(m.item.name)) continue;
    // 这一处被更长的匹配盖住了，不算；同一个词条在别处还有出现，后面还会轮到
    if (taken.some(([s, e]) => m.start < e && s < m.end)) continue;
    seen.add(m.item.name);
    taken.push([m.start, m.end]);
    out.push({ name: m.item.name, category: m.item.category, slug: m.item.slug, keyword: m.keyword, index: m.start });
    if (out.length >= limit) break;
  }
  return out.sort((a, b) => a.index - b.index);
}

export interface SearchHit {
  name: string;
  category: CatalogItem['category'];
  slug: string;
  hot: boolean;
}

/** 词条搜索：按「名称完全相同 → 名称开头 → 名称包含 → 别名 → 整句里带着词条名」的先后排 */
export function searchEntries(query: string, index: MatchIndexItem[] = MATCH_INDEX, limit = 12): SearchHit[] {
  const q = query.trim();
  if (!q) return [];
  const scored: { hit: SearchHit; score: number; order: number }[] = [];
  index.forEach((item, order) => {
    let score = -1;
    if (item.name === q) score = 0;
    else if (item.name.startsWith(q)) score = 1;
    else if (item.name.includes(q)) score = 2;
    else if (item.keywords.some(k => k === q)) score = 3;
    else if (item.keywords.some(k => k.startsWith(q))) score = 4;
    else if (item.keywords.some(k => k.includes(q))) score = 5;
    else if (q.includes(item.name)) score = 6; // 「梦见蛇是什么意思」
    if (score < 0) return;
    scored.push({ hit: { name: item.name, category: item.category, slug: item.slug, hot: item.hot }, score, order });
  });
  scored.sort((a, b) => a.score - b.score || Number(b.hit.hot) - Number(a.hit.hot) || a.order - b.order);
  return scored.slice(0, limit).map(s => s.hit);
}
