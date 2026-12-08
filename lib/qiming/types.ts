/**
 * 起名功能的共享类型。纯数据与接口契约都在这里，方便引擎、接口、页面和测试共用。
 */
import type { BirthFormState } from '@/components/BirthForm';
import type { Element, BaziSummary } from './bazi';
import type { Relation, Zodiac, CharJudgement, Verdict } from './zodiac';
import type { WugeResult } from './wuge';

// ─── 请求 ──────────────────────────────────────────────────

export type NameGender = 'boy' | 'girl' | 'unknown';
/** 风格偏好：诗经楚辞 / 唐诗宋词 / 经典典籍 / 现代清新 */
export type NameStyle = 'shijing' | 'tangsong' | 'classics' | 'modern';
export const NAME_STYLES: readonly { key: NameStyle; label: string }[] = [
  { key: 'shijing', label: '诗经楚辞' },
  { key: 'tangsong', label: '唐诗宋词' },
  { key: 'classics', label: '经典典籍' },
  { key: 'modern', label: '现代清新' },
];

export interface NamingRequest {
  father: BirthFormState;
  mother: BirthFormState;
  /** 姓氏，1–2 个字 */
  surname: string;
  gender: NameGender;
  /** 预产期范围，YYYY-MM-DD，可选 */
  dueStart?: string;
  dueEnd?: string;
  /** 避讳字 */
  avoidChars: string;
  /** 连同同音字一起避（拼音相同、不计声调） */
  avoidHomophone: boolean;
  /** 字辈：固定在名字第一位的那个字 */
  generationChar: string;
  /** 已有子女的名字，供 AI 参考风格 */
  siblingNames: string;
  styles: NameStyle[];
  /** 名字字数：单名 1 / 双名 2 */
  nameLength: 1 | 2;
  /** 按传统五格数理筛选 */
  useWuge: boolean;
  /** 换一批：排除已经出过的名字 */
  exclude: string[];
}

export interface ParentNote {
  parent: '爸爸' | '妈妈';
  zodiac: Zodiac | null;
  relations: Relation[];
  label: '合' | '冲' | '刑' | '害' | '平';
  text: string;
}

/** 服务端由请求算出的全部背景，评分与提示词都从这里取 */
export interface NamingContext {
  req: NamingRequest;
  surname: string;
  surnameChars: CharData[];
  /** 宝宝生肖，预产期跨春节时两个 */
  zodiacs: Zodiac[];
  /** 没填预产期范围时为空数组 */
  bazi: BaziSummary | null;
  parents: ParentNote[];
  /** 父母命盘里命宫、福德宫、子女宫的简要文字，供 AI 取意 */
  parentsChartText: string;
  avoidChars: Set<string>;
  avoidPinyin: Set<string>;
  /** 本次给 AI 的语料（已按风格筛选、限量、轮换） */
  corpusLines: CorpusLine[];
  wugeOn: boolean;
  styleModern: boolean;
}

// ─── 候选 ──────────────────────────────────────────────────

export type NameTag = 'boy' | 'girl' | 'neutral';

export interface NameCharDetail {
  char: string;
  kx: number;
  bs: number;
  wx: Element;
  rad: string;
  st: string;
  /** 释义 */
  def: string;
  pinyin: string;
  isPolyphonic: boolean;
  /** 生肖判定，按宝宝的每个生肖各一条 */
  zodiac: { zodiac: Zodiac; verdict: Verdict; hardTaboo: boolean; reasons: string[] }[];
}

export interface NameCandidate {
  name: string;
  fullName: string;
  pinyin: string;
  tag: NameTag;
  /** AI 写的寓意 */
  meaning: string;
  source: (CorpusLine & { match: 'contiguous' | 'chars' }) | null;
  stars: number;
  scores: { source: number; phonetics: number; zodiac: number; bazi: number | null; shape: number; total: number };
  /**
   * 最宜的出生时辰（按喜用神补益）。没填预产期范围时为 null。
   * 补益不足门槛时 hours 为空数组，表示「各时辰差别不大」。
   */
  bestHours: { hours: number[]; score: number; second: number[] } | null;
  notes: string[];
  chars: NameCharDetail[];
  wuge: WugeResult | null;
}

export interface NamingResult {
  candidates: NameCandidate[];
  /** 生肖、喜用神、父母关系等背景，供页面展示 */
  context: {
    zodiacs: Zodiac[];
    bazi: BaziSummary | null;
    parents: ParentNote[];
    surname: string;
  };
  /** AI 写的「从父母命盘看」一段话 */
  parentsNote: string;
  rounds: number;
  /** 校验时丢掉的候选数 */
  dropped: number;
  note: string;
}

// ─── 本地历史 ──────────────────────────────────────────────

/** 一条起名记录：请求、结果、收藏、已生成的解读 */
export interface NamingHistoryEntry {
  id: string;
  savedAt: number;
  request: NamingRequest;
  result: NamingResult;
  /** 收藏的全名 */
  favorites: string[];
  /** 已生成的解读正文：名字 → 文本。旧记录没有这个字段，按空对象处理 */
  explains?: Record<string, string>;
}

// ─── 语料 ──────────────────────────────────────────────────

export type CorpusCollection = '诗经' | '楚辞' | '唐诗' | '宋词' | '论语' | '道德经';

export interface CorpusLine {
  /** 稳定编号，如 sj-001 */
  id: string;
  collection: CorpusCollection;
  /** 篇名 / 词牌 / 篇章 */
  title: string;
  author: string;
  /** 已核对的原句，分句以逗号分隔 */
  text: string;
}

// ─── 字库 ──────────────────────────────────────────────────

export interface CharReading {
  /** 带声调，如 zhāng */
  py: string;
  /** 不带声调，如 zhang */
  plain: string;
  /** 声调 1–4，轻声 0 */
  tone: number;
  /** 声母（零声母为空串） */
  initial: string;
  /** 韵母 */
  final: string;
}

export interface CharData {
  /** 字 */
  c: string;
  /** 康熙笔画（五格用） */
  kx: number;
  /** 简体笔画（字形均衡用） */
  bs: number;
  /** 五行，取自康熙字典引擎的归类 */
  wx: string;
  /** 部首 */
  rad: string;
  /** 字形结构：左右 / 上下 / 独体 … */
  st: string;
  /** 生肖字根（部件拆解后的命中项，已按白名单过滤） */
  roots: string;
  /** 释义（截短，供 AI 取意） */
  def: string;
  /** 读音（多音字全收，第一个为姓名中的常用读法） */
  py: CharReading[];
  /** 可用于名字 / 姓氏 / 两者 */
  usage: 'name' | 'surname' | 'both';
}
