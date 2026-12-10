/**
 * 解梦记录的本地存储（浏览器 localStorage，最多 20 条）。
 *
 * 梦往往涉及私密的事，所以只存在用户自己的浏览器里：不进找回码同步，也不进备份文件
 * （设置面板打包时按固定的几个键名取，见 components/SettingsPanel.tsx，这里不加进去）。
 * 记录带着格式版本号：以后字段变了，读不出旧格式就当空的，不报错。
 */
import { skey } from '@/lib/storage';
import { SITUATION_LABEL, type SituationKey } from './types';

// 记录按邀请码分开存（lib/storage.ts）
const key = () => skey('ziwei_jiemeng_history');
const VERSION = 1;
export const MAX_RECORDS = 20;

export interface DreamThreadMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface DreamRecord {
  id: string;
  /** 存入时间 */
  savedAt: number;
  dream: string;
  /** 认出并选中的梦象 */
  entries: string[];
  situations: SituationKey[];
  /** AI 解读正文 */
  reading: string;
  /** 这个梦自己的追问串 */
  thread: DreamThreadMessage[];
}

type Stored = { v: number; items: unknown[] };

function isRecord(value: unknown): value is DreamRecord {
  if (!value || typeof value !== 'object') return false;
  const r = value as Partial<DreamRecord>;
  return typeof r.id === 'string' && typeof r.savedAt === 'number' && typeof r.dream === 'string'
    && typeof r.reading === 'string' && Array.isArray(r.entries) && Array.isArray(r.situations) && Array.isArray(r.thread);
}

function read(): DreamRecord[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key()) ?? 'null') as Stored | null;
    if (!parsed || parsed.v !== VERSION || !Array.isArray(parsed.items)) return [];
    return parsed.items
      .filter(isRecord)
      .map(r => ({
        ...r,
        entries: r.entries.filter(x => typeof x === 'string'),
        situations: r.situations.filter((k): k is SituationKey => typeof k === 'string' && k in SITUATION_LABEL),
        thread: r.thread.filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string'),
      }));
  } catch {
    return []; // localStorage 不可用或内容坏了
  }
}

function write(items: DreamRecord[]): DreamRecord[] {
  const next = items.slice(0, MAX_RECORDS);
  try { localStorage.setItem(key(), JSON.stringify({ v: VERSION, items: next } satisfies Stored)); } catch { /* 存不下就算了 */ }
  return next;
}

/** 最近的在前 */
export function loadHistory(): DreamRecord[] {
  return read().sort((a, b) => b.savedAt - a.savedAt);
}

/** 新存一条，或按 id 更新已有的一条（追问之后回写）。返回更新后的全部记录 */
export function saveRecord(record: DreamRecord): DreamRecord[] {
  const others = read().filter(r => r.id !== record.id);
  return write([record, ...others]);
}

export function removeRecord(id: string): DreamRecord[] {
  return write(read().filter(r => r.id !== id));
}

export function clearHistory(): void {
  try { localStorage.removeItem(key()); } catch { /* 忽略 */ }
}
