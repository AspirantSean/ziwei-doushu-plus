/**
 * 字库存取。数据来自 data/chars.generated.ts（由 scripts/qiming/build-chars.ts 生成）。
 */
import { CHARS } from './data/chars.generated';
import type { CharData } from './types';
import { judgeChar, type Zodiac } from './zodiac';

export function getChar(c: string): CharData | undefined {
  return CHARS[c];
}

/** 能否用于名字 */
export function isNameChar(c: string): boolean {
  const d = CHARS[c];
  return !!d && d.usage !== 'surname';
}

/** 可用于名字的字，按五行分组 */
export const NAME_CHARS_BY_ELEMENT: Record<string, CharData[]> = {};
for (const d of Object.values(CHARS)) {
  if (d.usage === 'surname') continue;
  (NAME_CHARS_BY_ELEMENT[d.wx] ??= []).push(d);
}

/** 给 AI 看的可用字清单：「木：……」每行一行 */
export function nameCharsText(): string {
  return Object.entries(NAME_CHARS_BY_ELEMENT)
    .map(([wx, list]) => `${wx}：${list.map(d => d.c).join('')}`)
    .join('\n');
}

/**
 * 给 AI 的可用字表，已剔除对给定生肖判「忌」的字。
 * 用的是和硬性条件同一个 judgeChar，所以这里剔掉的正是程序校验时会淘汰的——
 * 从源头减少无效候选，少跑几轮补要。避讳字也一并剔除。
 */
export function allowedCharsByElement(zodiacs: readonly Zodiac[], avoidChars: ReadonlySet<string>): Record<string, CharData[]> {
  const out: Record<string, CharData[]> = {};
  for (const [wx, list] of Object.entries(NAME_CHARS_BY_ELEMENT)) {
    const kept = list.filter(d => {
      if (avoidChars.has(d.c)) return false;
      return zodiacs.every(z => judgeChar(z, d.c, d.roots).verdict !== '忌');
    });
    if (kept.length) out[wx] = kept;
  }
  return out;
}

/** 若字辈已定，可用字表就只剩「字辈 + 能与它搭配的字」里真正会用到的那部分 */
export function charsTextByElement(table: Record<string, CharData[]>): string {
  return Object.entries(table).map(([wx, list]) => `${wx}：${list.map(d => d.c).join('')}`).join('\n');
}

/** 常见复姓（长的在前，便于前缀匹配） */
export const COMPOUND_SURNAMES: readonly string[] = [
  '欧阳', '司马', '上官', '诸葛', '东方', '独孤', '南宫', '万俟', '闻人', '夏侯', '尉迟', '公羊',
  '赫连', '澹台', '公孙', '仲孙', '轩辕', '令狐', '钟离', '宇文', '长孙', '慕容', '鲜于', '闾丘',
  '司徒', '司空',
];

/**
 * 拆出姓氏并校验每个字都在字库里。支持复姓；也允许用户填「双姓」（两个姓连写）。
 * 返回 null 表示含字库不认识的字（提示用户，不猜）。
 */
export function splitSurname(input: string): { surname: string; chars: CharData[] } | null {
  const s = (input ?? '').replace(/\s+/g, '');
  if (!s || Array.from(s).length > 2) return null;
  const lookup = (str: string): CharData[] | null => {
    const chars = Array.from(str).map(c => CHARS[c]);
    return chars.every(d => d && d.usage !== 'name') ? (chars as CharData[]) : null;
  };
  for (const compound of COMPOUND_SURNAMES) {
    if (s === compound) {
      const chars = lookup(s);
      if (chars) return { surname: s, chars };
    }
  }
  const chars = lookup(s);
  return chars ? { surname: s, chars } : null;
}
