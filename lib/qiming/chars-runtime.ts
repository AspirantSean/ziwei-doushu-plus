/**
 * 运行时查字。
 *
 * 字库（data/chars.generated.ts）是人工核对的约 1100 个起名常用字；「名字解读」里用户会输入任意名字，
 * 不能因为某个字不在这张表里就拒绝。这里先查字库，没有再从康熙字表现算：
 * 康熙笔画、简体笔画、五行、部首、结构、释义取自 shunshi-kangxi-core，生肖字根取自 shunshi-naming-core，
 * 读音用 pinyin-pro——口径与生成字库的脚本（scripts/qiming/build-chars.ts）完全一致。
 *
 * 用 lookupChar / definitionOf / structOf，不用 charDetail：后者会去读 3 MB 的康熙原文，这里用不上。
 * 两个包都是运行时才读自己的数据文件，打包时要显式带上（见 next.config.js）。
 */
import { pinyin } from 'pinyin-pro';
import { definitionOf, lookupChar, structOf } from 'shunshi-kangxi-core';
import { rootsOf } from 'shunshi-naming-core';
import { ELEMENTS, type Element } from './bazi';
import { getChar } from './chars';
import { TRAD_TO_SIMP } from './data/trad-simp.generated';
import type { CharData, CharReading } from './types';

/** 去掉声调符号：ǐ → i 、ā → a 、ü 记作 v（与 build-chars.ts 相同） */
const stripTone = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u032f]/g, '').replace(/ü/g, 'v');

/** 一个字的全部读音，多音字全收，第一个为姓名中的常用读法 */
function readings(ch: string): CharReading[] {
  const all = pinyin(ch, { type: 'all', multiple: true }) as {
    pinyin: string; initial: string; final: string; num: number; isZh: boolean;
  }[];
  const seen = new Set<string>();
  const out: CharReading[] = [];
  for (const r of all) {
    if (!r.isZh || !r.pinyin || seen.has(r.pinyin)) continue;
    seen.add(r.pinyin);
    out.push({
      py: r.pinyin.toLowerCase(),
      plain: stripTone(r.pinyin).toLowerCase(),
      tone: typeof r.num === 'number' ? r.num : 0,
      initial: (r.initial ?? '').toLowerCase(),
      final: stripTone(r.final ?? '').toLowerCase(),
    });
  }
  return out;
}

/** 释义只留前两条、每条不超过 20 字 */
function briefDefinition(text: string | null): string {
  if (!text) return '';
  const senses = text.split(/[；。\n]/).map(s => s.trim()).filter(Boolean).slice(0, 2);
  return senses.map(s => (s.length > 20 ? s.slice(0, 20) + '…' : s)).join('；');
}

export const isElement = (wx: unknown): wx is Element =>
  typeof wx === 'string' && (ELEMENTS as readonly string[]).includes(wx);

export interface CharInfo {
  /** 字库或康熙字表里的事实；两处都没有时为 null */
  data: CharData | null;
  /** 不在人工核对的字库里：事实由康熙字表现算，未经人工核对 */
  runtime: boolean;
  /** 五行各来源不一致，或字表里没有归类 */
  disputed: boolean;
}

const runtimeCache = new Map<string, CharInfo>();

function fromRuntime(c: string): CharInfo {
  const hit = runtimeCache.get(c);
  if (hit) return hit;
  let info: CharInfo = { data: null, runtime: true, disputed: false };
  const e = lookupChar(c);
  if (e) {
    const py = readings(c);
    if (py.length) {
      info = {
        runtime: true,
        disputed: !e.wx,
        data: {
          c,
          kx: e.kx,
          // 上游有个别字的简体笔画缺失：记 0 表示未知，界面显示「—」
          bs: Number.isInteger(e.bs) ? e.bs : 0,
          wx: e.wx ?? '',
          rad: e.rad || '',
          st: structOf(c) ?? '',
          roots: safeRoots(c),
          def: briefDefinition(definitionOf(c)),
          py,
          usage: 'both',
        },
      };
    }
  }
  runtimeCache.set(c, info);
  return info;
}

function safeRoots(c: string): string {
  try {
    return rootsOf(c).join('');
  } catch {
    return '';
  }
}

/** 查一个字：先查人工核对的字库，没有再从康熙字表现算 */
export function charInfo(c: string): CharInfo {
  const lib = getChar(c);
  if (lib) return { data: lib, runtime: false, disputed: false };
  return fromRuntime(c);
}

/** 这个字是不是字库里登记过的姓氏用字 */
export function isKnownSurnameChar(c: string): boolean {
  const d = getChar(c);
  return !!d && d.usage !== 'name';
}

// 繁 → 简：每两个字一组「繁简繁简…」，按「字」切（表里有超出基本平面的字，不能按编码单元切）
const TRAD_TO_SIMP_MAP = new Map<string, string>();
for (let i = 0; i < TRAD_TO_SIMP.length; ) {
  const trad = String.fromCodePoint(TRAD_TO_SIMP.codePointAt(i)!);
  const simple = String.fromCodePoint(TRAD_TO_SIMP.codePointAt(i + trad.length)!);
  TRAD_TO_SIMP_MAP.set(trad, simple);
  i += trad.length + simple.length;
}

/**
 * 繁 → 简。表由 scripts/qiming/build-trad-simp.ts 从康熙字表生成：
 * 乾、徵、於 这类繁体形自身也是常用字的没有收，原样保留。
 */
export function toSimplified(text: string): string {
  return Array.from(text, ch => TRAD_TO_SIMP_MAP.get(ch) ?? ch).join('');
}
