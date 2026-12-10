/**
 * 起名的本地历史（浏览器 localStorage，最多 10 条）与收藏。
 * 开源版没有后端存储，按约定不引入数据库。
 */
import { useCallback, useEffect, useState } from 'react';
import type { InterpretInput } from './interpret-types';
import { skey } from '@/lib/storage';
import type { NameCandidate, NamingHistoryEntry, NamingRequest, NamingResult } from './types';

export type { NamingHistoryEntry };

// 记录和收藏按邀请码分开存（lib/storage.ts）
const key = () => skey('ziwei_qiming_history');
const favKey = () => skey('ziwei_qiming_favorites');
const MAX_ENTRIES = 10;
const MAX_FAVORITES = 60;

/**
 * 收藏的一个名字。收藏是全局的，不跟着某次起名的批次走——换一批、换条件后仍然在。
 * 存的是完整候选数据，所以收藏区能直接显示卡片，不依赖那条历史记录还在。
 * 来源有两种：起名页的候选（带 request），「名字解读」页的名字（带 interpret）。
 */
export interface FavoriteName {
  fullName: string;
  candidate: NameCandidate;
  /** 收藏时的起名请求，解读时要用。来自「名字解读」页的收藏没有这个 */
  request?: NamingRequest;
  /** 来自「名字解读」页的收藏：解读时用的输入（名字、出生信息、带入的父母信息） */
  interpret?: InterpretInput;
  savedAt: number;
}

function readFavorites(): FavoriteName[] {
  try {
    const raw = localStorage.getItem(favKey());
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}

function readAll(): NamingHistoryEntry[] {
  try {
    const raw = localStorage.getItem(key());
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return []; // localStorage 不可用时静默失败
  }
}

export function useNamingHistory() {
  const [entries, setEntries] = useState<NamingHistoryEntry[]>([]);
  const [favorites, setFavorites] = useState<FavoriteName[]>([]);

  useEffect(() => {
    setEntries(readAll());
    setFavorites(readFavorites());
  }, []);

  const persist = useCallback((next: NamingHistoryEntry[]) => {
    setEntries(next);
    try { localStorage.setItem(key(), JSON.stringify(next)); } catch { /* 存不下就算了 */ }
  }, []);

  const persistFav = useCallback((next: FavoriteName[]) => {
    setFavorites(next);
    try { localStorage.setItem(favKey(), JSON.stringify(next)); } catch { /* 存不下就算了 */ }
  }, []);

  const save = useCallback((request: NamingRequest, result: NamingResult): string => {
    const id = Date.now().toString();
    persist([{ id, savedAt: Date.now(), request, result, favorites: [], explains: {} }, ...readAll()].slice(0, MAX_ENTRIES));
    return id;
  }, [persist]);

  /** 收藏 / 取消收藏一个名字。全局的，跨批次保留。来自「名字解读」页的传 interpret 而不是 request */
  const toggleFavorite = useCallback((candidate: NameCandidate, request?: NamingRequest, interpret?: InterpretInput) => {
    const all = readFavorites();
    const exists = all.some(f => f.fullName === candidate.fullName);
    persistFav(exists
      ? all.filter(f => f.fullName !== candidate.fullName)
      : [{ fullName: candidate.fullName, candidate, request, interpret, savedAt: Date.now() }, ...all].slice(0, MAX_FAVORITES));
  }, [persistFav]);

  /** 已收藏的全名，供卡片判断星标状态 */
  const favoriteNames = favorites.map(f => f.fullName);

  const remove = useCallback((id: string) => {
    persist(readAll().filter(e => e.id !== id));
  }, [persist]);

  /** 记下某个名字的解读正文（流式写完后调用），导出时带上 */
  const saveExplain = useCallback((id: string, fullName: string, text: string) => {
    persist(readAll().map(e => (e.id === id ? { ...e, explains: { ...(e.explains ?? {}), [fullName]: text } } : e)));
  }, [persist]);

  const clear = useCallback(() => persist([]), [persist]);

  return { entries, save, toggleFavorite, favoriteNames, favorites, remove, saveExplain, clear };
}
