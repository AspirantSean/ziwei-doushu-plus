/**
 * 「名字解读」的共享类型。只有类型，引擎、接口、页面和测试都能引用，不会把字库数据带进浏览器。
 */
import type { BirthFormState } from '@/components/BirthForm';
import type { BaziSummary, DayAnalysis, Element } from './bazi';
import type { NameCandidate, ParentNote } from './types';
import type { Verdict, Zodiac } from './zodiac';
import type { WugeResult } from './wuge';

// ─── 输入 ──────────────────────────────────────────────────

/** 出生信息：还没出生填预产期范围；已出生填出生信息表单 */
export interface InterpretBirth {
  kind: 'due' | 'born';
  dueStart?: string;
  dueEnd?: string;
  form?: BirthFormState;
}

/** 父母的出生信息。解读页不问，只在从起名页带过来时有 */
export interface InterpretParents {
  father?: BirthFormState;
  mother?: BirthFormState;
}

export interface InterpretInput {
  /** 完整姓名；也可以只有名 */
  name: string;
  /** 手动调整过拆分时才有：姓与名分开给 */
  surname?: string;
  given?: string;
  birth?: InterpretBirth | null;
  parents?: InterpretParents | null;
}

// ─── 结果 ──────────────────────────────────────────────────

export interface InterpretChar {
  char: string;
  /** 查不到任何事实 */
  found: boolean;
  /** 不在人工核对的字库里：事实由康熙字表现算，未经人工核对 */
  runtime: boolean;
  /** 五行各来源不一致 */
  disputed: boolean;
  /** 全部读音，多音字才有多个 */
  readings: string[];
  pinyin: string;
  isPolyphonic: boolean;
  wx: Element | null;
  /** 康熙笔画 / 简体笔画；未知为 null */
  kx: number | null;
  bs: number | null;
  rad: string;
  st: string;
  def: string;
  /** 生肖判定；填了出生信息才有 */
  zodiac: { zodiac: Zodiac; verdict: Verdict; hardTaboo: boolean; reasons: string[] }[];
}

/** 分项标签：不给总分，每个维度一个 */
export type DimensionLabel = '优' | '良' | '中' | '弱' | '未计';

export type BirthKind = 'none' | 'due' | 'born-unknown' | 'born';

export interface InterpretResult {
  surname: string;
  given: string;
  fullName: string;
  pinyin: string;
  chars: InterpretChar[];
  surnameChars: InterpretChar[];
  /** 需要注意的地方 */
  issues: string[];
  /** 说明（不是问题）：哪些没算、哪些未经人工核对 */
  notes: string[];
  labels: { source: DimensionLabel; phonetics: DimensionLabel; shape: DimensionLabel; zodiac: DimensionLabel; bazi: DimensionLabel };
  source: NameCandidate['source'];
  phonetics: { score: number; notes: string[]; summary: string };
  shape: { score: number; notes: string[]; summary: string };
  /** 全名连读撞上的负面词；没有就是 null */
  homophone: string | null;
  wuge: WugeResult | null;
  zodiacs: Zodiac[];
  birth: { kind: BirthKind; text: string };
  /** 预产期范围，或已出生但时辰不详：按「日 × 时辰」汇总的喜用神 */
  bazi: BaziSummary | null;
  /** 已出生且时辰已知：出生时辰的日主与喜用神 */
  baziExact: DayAnalysis | null;
  /** 名字五行对喜用神的补益（0–100）；没填出生信息或名字五行未知时为 null */
  affinity: number | null;
  /** 最宜的出生时辰；只对「还没出生」有意义 */
  bestHours: { hours: number[]; score: number; second: number[] } | null;
  parents: ParentNote[];
  /** 与起名页同一结构的候选，收藏与导出用 */
  candidate: NameCandidate;
}

// ─── 本地历史 ──────────────────────────────────────────────

/** 一条解读记录：输入、拆分结果、已生成的正文（没解读过就没有） */
export interface InterpretHistoryEntry {
  id: string;
  savedAt: number;
  input: InterpretInput;
  surname: string;
  given: string;
  fullName: string;
  text?: string;
}
