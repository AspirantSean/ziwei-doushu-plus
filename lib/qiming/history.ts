/**
 * 起名的本地历史（浏览器 localStorage，最多 10 条）与收藏。
 * 开源版没有后端存储，按约定不引入数据库。
 */
import { useCallback, useEffect, useState } from 'react';
import type { NamingRequest, NamingResult } from './types';
import type { NamingHistoryEntry } from './types';

export type { NamingHistoryEntry };

const STORAGE_KEY = 'ziwei_qiming_history';
const MAX_ENTRIES = 10;

function readAll(): NamingHistoryEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return []; // localStorage 不可用时静默失败
  }
}

export function useNamingHistory() {
  const [entries, setEntries] = useState<NamingHistoryEntry[]>([]);

  useEffect(() => {
    setEntries(readAll());
  }, []);

  const persist = useCallback((next: NamingHistoryEntry[]) => {
    setEntries(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* 存不下就算了 */ }
  }, []);

  const save = useCallback((request: NamingRequest, result: NamingResult): string => {
    const id = Date.now().toString();
    persist([{ id, savedAt: Date.now(), request, result, favorites: [], explains: {} }, ...readAll()].slice(0, MAX_ENTRIES));
    return id;
  }, [persist]);

  const toggleFavorite = useCallback((id: string, fullName: string) => {
    const next = readAll().map(e => {
      if (e.id !== id) return e;
      const favorites = e.favorites.includes(fullName)
        ? e.favorites.filter(f => f !== fullName)
        : [...e.favorites, fullName];
      return { ...e, favorites };
    });
    persist(next);
  }, [persist]);

  const remove = useCallback((id: string) => {
    persist(readAll().filter(e => e.id !== id));
  }, [persist]);

  /** 记下某个名字的解读正文（流式写完后调用），导出时带上 */
  const saveExplain = useCallback((id: string, fullName: string, text: string) => {
    persist(readAll().map(e => (e.id === id ? { ...e, explains: { ...(e.explains ?? {}), [fullName]: text } } : e)));
  }, [persist]);

  const clear = useCallback(() => persist([]), [persist]);

  return { entries, save, toggleFavorite, remove, saveExplain, clear };
}
