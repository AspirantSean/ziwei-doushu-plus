/**
 * 「名字解读」在浏览器这一侧的东西：网址参数、本地历史、请求解读。
 * 只依赖类型和几个纯函数，不会把字库数据带进浏览器。
 */
import { useCallback, useEffect, useState } from 'react';
import type { BirthFormState } from '@/components/BirthForm';
import { jsonHeaders, postStream } from '@/lib/ai/stream-client';
import { skey } from '@/lib/storage';
import { formToSearchParams, searchParamsToForm } from '@/lib/ziwei/share';
import type { InterpretBirth, InterpretHistoryEntry, InterpretInput, InterpretParents, InterpretResult } from './interpret-types';

/** 记录按邀请码分开存：实际键名是 skey(skey(INTERPRET_HISTORY_KEY))，见 lib/storage.ts */
export const INTERPRET_HISTORY_KEY = 'ziwei_name_interpret_history';
export const MAX_INTERPRET_HISTORY = 30;

// ─── 网址参数 ──────────────────────────────────────────────
// nm 完整姓名｜sx 姓、gm 名（手动调整过拆分时才带）｜bt 出生信息类型 due / born｜ds、de 预产期
// b* 已出生者的出生信息｜f*、m* 带入的父母信息（与起名页的链接同一套前缀）

const EMPTY_FORM: BirthFormState = {
  name: '', year: '', month: '', day: '', clockHour: '8', clockMinute: '0', unknownTime: false,
  province: '', city: '', longitude: 120, gender: 'male',
};

function fromPrefix(params: URLSearchParams, prefix: string): BirthFormState | null {
  const sub = new URLSearchParams();
  for (const [k, v] of params.entries()) {
    if (k.length > prefix.length && k.startsWith(prefix)) sub.set(k.slice(prefix.length), v);
  }
  const form = searchParamsToForm(sub);
  return form ? { ...EMPTY_FORM, ...form } : null;
}

export function interpretToParams(input: InterpretInput): URLSearchParams {
  const p = new URLSearchParams();
  const given = (input.given ?? '').trim();
  if (given) {
    p.set('sx', (input.surname ?? '').trim());
    p.set('gm', given);
  } else if (input.name.trim()) {
    p.set('nm', input.name.trim());
  }
  const b = input.birth;
  if (b?.kind === 'due') {
    p.set('bt', 'due');
    if (b.dueStart) p.set('ds', b.dueStart);
    if (b.dueEnd) p.set('de', b.dueEnd);
  } else if (b?.kind === 'born' && b.form) {
    p.set('bt', 'born');
    for (const [k, v] of formToSearchParams(b.form).entries()) p.set('b' + k, v);
  }
  for (const [key, prefix] of [['father', 'f'], ['mother', 'm']] as const) {
    const form = input.parents?.[key];
    if (form) for (const [k, v] of formToSearchParams(form).entries()) p.set(prefix + k, v);
  }
  return p;
}

export function paramsToInterpret(params: URLSearchParams): { input: InterpretInput; carriedParents: boolean } {
  const input: InterpretInput = { name: '' };
  const sx = params.get('sx');
  const gm = params.get('gm');
  if (gm) {
    input.name = (sx ?? '') + gm;
    input.surname = sx ?? '';
    input.given = gm;
  } else {
    input.name = (params.get('nm') ?? '').trim();
  }
  const bt = params.get('bt');
  if (bt === 'due') {
    input.birth = { kind: 'due', dueStart: params.get('ds') ?? undefined, dueEnd: params.get('de') ?? undefined };
  } else if (bt === 'born') {
    const form = fromPrefix(params, 'b');
    input.birth = form ? { kind: 'born', form } : null;
  }
  const father = fromPrefix(params, 'f');
  const mother = fromPrefix(params, 'm');
  const carriedParents = !!(father || mother);
  if (carriedParents) input.parents = { father: father ?? undefined, mother: mother ?? undefined };
  return { input, carriedParents };
}

/** 同一个名字、同一份出生信息、同一份父母信息 → 同一个键。顺序固定，所以稳定 */
export function inputKey(input: InterpretInput): string {
  return interpretToParams(input).toString();
}

// ─── 本地历史 ──────────────────────────────────────────────

export function readInterpretHistory(): InterpretHistoryEntry[] {
  try {
    const raw = localStorage.getItem(skey(INTERPRET_HISTORY_KEY));
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return []; // localStorage 不可用时静默失败
  }
}

export function useInterpretHistory() {
  const [entries, setEntries] = useState<InterpretHistoryEntry[]>([]);

  useEffect(() => { setEntries(readInterpretHistory()); }, []);

  const persist = useCallback((next: InterpretHistoryEntry[]) => {
    setEntries(next);
    try { localStorage.setItem(INTERPRET_HISTORY_KEY, JSON.stringify(next)); } catch { /* 存不下就算了 */ }
  }, []);

  /** 记下一次解读。同一个输入已经记过就提到最前面，不重复占位 */
  const save = useCallback((input: InterpretInput, surname: string, given: string): string => {
    const key = inputKey(input);
    const kept = readInterpretHistory().filter(e => inputKey(e.input) !== key);
    const id = Date.now().toString();
    persist([{ id, savedAt: Date.now(), input, surname, given, fullName: surname + given }, ...kept]
      .slice(0, MAX_INTERPRET_HISTORY));
    return id;
  }, [persist]);

  /** 解读正文写完后存下来；以后点开这条记录直接看，不再花额度 */
  const setText = useCallback((id: string, text: string) => {
    persist(readInterpretHistory().map(e => (e.id === id ? { ...e, text } : e)));
  }, [persist]);

  const remove = useCallback((id: string) => {
    persist(readInterpretHistory().filter(e => e.id !== id));
  }, [persist]);

  const clear = useCallback(() => persist([]), [persist]);

  return { entries, save, setText, remove, clear };
}

/** 这个输入已经存下来的解读正文；没有就 undefined */
export function savedTextFor(input: InterpretInput, entries: InterpretHistoryEntry[]): string | undefined {
  const key = inputKey(input);
  return entries.find(e => e.text && inputKey(e.input) === key)?.text;
}

// ─── 请求 ──────────────────────────────────────────────────

export interface InterpretCallbacks {
  onDelta: (t: string) => void;
  onDone: (full: string) => void;
  onError: (m: string) => void;
}

/** 事实层：不算 AI、不占额度 */
export async function fetchInterpretFacts(input: InterpretInput): Promise<InterpretResult> {
  const res = await fetch('/api/qiming/interpret', {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => null)) as (InterpretResult & { error?: string }) | null;
  if (!res.ok) throw new Error(data?.error || `请求失败（HTTP ${res.status}）`);
  return data as InterpretResult;
}

/** AI 解读（流式）。计入「解读」额度 */
export function requestInterpret(input: InterpretInput, cb: InterpretCallbacks): Promise<void> {
  return postStream('/api/qiming/interpret/stream', input, cb);
}

/** 起名页必须有父母双方的信息；没带父母就去不了「按这个条件起名」，返回 null */
export function namingPageUrl(input: InterpretInput): string | null {
  const father = input.parents?.father;
  const mother = input.parents?.mother;
  if (!father || !mother) return null;
  const p = new URLSearchParams();
  for (const [k, v] of formToSearchParams(father).entries()) p.set('f' + k, v);
  for (const [k, v] of formToSearchParams(mother).entries()) p.set('m' + k, v);
  if (input.birth?.kind === 'due' && input.birth.dueStart && input.birth.dueEnd) {
    p.set('ds', input.birth.dueStart);
    p.set('de', input.birth.dueEnd);
  }
  p.set('sn', input.surname ?? '');
  return `/qiming?${p.toString()}`;
}

/** 一条历史记录的简短说明：出生信息那一栏怎么显示 */
export function birthBrief(birth?: InterpretBirth | null): string {
  if (!birth) return '未填出生信息';
  if (birth.kind === 'due') return birth.dueStart ? `预产期 ${birth.dueStart}${birth.dueEnd && birth.dueEnd !== birth.dueStart ? ` ~ ${birth.dueEnd}` : ''}` : '预产期';
  const f = birth.form;
  return f?.year ? `${f.year}-${f.month}-${f.day}${f.unknownTime ? '' : ` ${f.clockHour!.padStart(2, '0')}:${f.clockMinute!.padStart(2, '0')}`}` : '已出生';
}

export type { InterpretParents };
