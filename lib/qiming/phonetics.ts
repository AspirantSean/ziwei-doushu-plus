/**
 * 音律与谐音。拼音本身来自字库（pinyin-pro 在生成字库时算好）；
 * 这里只在需要给任意汉字取拼音时（如用户填的避讳字）才直接调用 pinyin-pro。
 */
import { pinyin } from 'pinyin-pro';
import { NEGATIVE_WORDS } from './data/negative-words';
import type { CharData } from './types';

/** 去声调的音节序列，如 ['zhang', 'zi', 'jin'] */
export function toneless(text: string): string[] {
  return pinyin(text, { toneType: 'none', type: 'array' }).map(s => String(s).toLowerCase());
}

let negativeSequencesCache: { word: string; seq: string[] }[] | null = null;
function negativeSequences(): { word: string; seq: string[] }[] {
  if (!negativeSequencesCache) {
    negativeSequencesCache = NEGATIVE_WORDS
      .map(word => ({ word, seq: toneless(word) }))
      .filter(item => item.seq.length >= 2);
  }
  return negativeSequencesCache;
}

function includesSequence(hay: string[], needle: string[]): boolean {
  if (needle.length > hay.length) return false;
  outer: for (let i = 0; i <= hay.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (hay[i + j] !== needle[j]) continue outer;
    }
    return true;
  }
  return false;
}

/**
 * 全名是否撞上负面词的谐音。传入全名的去声调音节序列，命中则返回那个负面词。
 * 姓氏一起参与——谐音本来就是连着姓读出来的。
 */
export function findNegativeHomophone(fullNameSyllables: string[]): string | null {
  for (const { word, seq } of negativeSequences()) {
    if (includesSequence(fullNameSyllables, seq)) return word;
  }
  return null;
}

export function fullNamesSyllables(chars: CharData[]): { plain: string[]; toned: string[]; tones: number[] } {
  return {
    plain: chars.map(c => c.py[0]?.plain ?? ''),
    toned: chars.map(c => c.py[0]?.py ?? c.c),
    tones: chars.map(c => c.py[0]?.tone ?? 0),
  };
}

// ─── 音律评分 ──────────────────────────────────────────────

export interface PhoneticsResult {
  score: number;
  notes: string[];
}

/**
 * 规则（都能在界面上说清楚）：
 *   · 相邻两字声调相同：每个 −15；全部同调：再 −25
 *   · 相邻两字声母相同（双声）：每个 −20
 *   · 相邻两字韵母相同（叠韵）：每个 −15
 *   · 名字里有多音字：每个 −10，并提示
 * 姓氏也参与比对（连读才顺口），但多音字只看名字。
 */
export function scorePhonetics(surname: CharData[], given: CharData[]): PhoneticsResult {
  const all = [...surname, ...given];
  const notes: string[] = [];
  let score = 100;
  const toneOf = (c: CharData) => c.py[0]?.tone ?? 0;
  const initialOf = (c: CharData) => c.py[0]?.initial ?? '';
  const finalOf = (c: CharData) => c.py[0]?.final ?? '';

  let sameTone = 0;
  for (let i = 1; i < all.length; i++) {
    if (toneOf(all[i]) === toneOf(all[i - 1])) {
      sameTone++;
      score -= 15;
    }
    if (initialOf(all[i]) && initialOf(all[i]) === initialOf(all[i - 1])) {
      score -= 20;
      notes.push(`「${all[i - 1].c}${all[i].c}」声母相同，连读略拗口`);
    }
    if (finalOf(all[i]) && finalOf(all[i]) === finalOf(all[i - 1])) {
      score -= 15;
      notes.push(`「${all[i - 1].c}${all[i].c}」韵母相同`);
    }
  }
  if (all.length >= 2 && sameTone === all.length - 1) {
    score -= 25;
    notes.push('姓名各字声调完全相同，读来平直');
  }
  for (const c of given) {
    if (c.py.length > 1) {
      score -= 10;
      notes.push(`「${c.c}」是多音字（${c.py.map(r => r.py).join(' / ')}），可能被读错`);
    }
  }
  return { score: Math.max(0, score), notes };
}
