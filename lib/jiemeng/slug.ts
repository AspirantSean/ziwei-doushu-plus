/**
 * 词条名 → URL 用的拼音 slug（如「掉牙」→ diao-ya）。
 * 与知识库的约定一致：URL 不用中文。去掉声调，字与字之间用连字符。
 * 多音字取错时，在词条里用 slug 字段写死。
 */
import { pinyin } from 'pinyin-pro';

export function slugify(text: string): string {
  const parts = pinyin(text, { toneType: 'none', type: 'array', nonZh: 'consecutive' }) as string[];
  return parts
    .map(s => s.trim().toLowerCase())
    .filter(s => s.length > 0)
    .join('-')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}
