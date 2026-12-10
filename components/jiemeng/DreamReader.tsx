'use client';
/**
 * 解梦流程（/jiemeng 页的上半部分）。
 *
 * 写下梦 → 程序立刻认出梦象（不走 AI、不计额度），可取消勾选、可手动添加 →
 * 点「开始解读」才调用 AI（流式）→ 解读出来后可以追问。
 *
 * 一次解梦是一份解读加它自己的追问串；再解一个梦另起一份，上一份留在本地记录里。
 * 认词只靠打进页面的清单（名称、别名）；白话和古籍原文在后台取一次（/api/jiemeng/entries），
 * 用来在认出的梦象旁边直接显示传统释义。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { skey } from '@/lib/storage';
import { postStream } from '@/lib/ai/stream-client';
import { MATCH_INDEX, entryUrl, matchDream, searchEntries } from '@/lib/jiemeng/match';
import { MAX_DREAM_CHARS, MAX_ENTRIES, MAX_SITUATIONS } from '@/lib/jiemeng/limits';
import { SITUATIONS, type SituationKey } from '@/lib/jiemeng/types';
import type { PublicEntry } from '@/lib/jiemeng/pack';
import {
  MAX_RECORDS, clearHistory, loadHistory, removeRecord, saveRecord,
  type DreamRecord, type DreamThreadMessage,
} from '@/lib/jiemeng/history';
import { card, sectionHeading, sectionHeadingText, smallLabel } from '@/lib/jiemeng/styles';
import AiText from './AiText';

/** 首页输入框带来的梦放在会话存储里（不进网址，网址会留在浏览器历史和访问日志里） */
const DRAFT_KEY = 'ziwei_jiemeng_draft';

const INDEX_BY_NAME = new Map(MATCH_INDEX.map(item => [item.name, item]));

interface Picked {
  name: string;
  category: (typeof MATCH_INDEX)[number]['category'];
  slug: string;
  /** 认出它的那个词；手动加入的就是词条名 */
  keyword: string;
  /** 在梦里的位置；手动加入的为 -1 */
  index: number;
}

function ErrorCard({ reason, onRetry }: { reason: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      style={{
        display: 'flex', alignItems: 'flex-start', gap: 12, padding: '14px 16px', marginTop: 12,
        borderRadius: 10, border: '1px solid rgba(200,70,60,0.45)', background: 'rgba(200,70,60,0.08)',
      }}
    >
      <span aria-hidden="true" style={{ color: 'var(--sihua-ji)', fontSize: 16, lineHeight: 1.3 }}>!</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--sihua-ji)', marginBottom: 4 }}>解读暂不可用</div>
        <div style={{ fontSize: 13, lineHeight: 1.7, color: 'var(--tx-2)' }}>{reason}</div>
        {onRetry ? (
          <button type="button" className="btn-secondary" style={{ marginTop: 10, minHeight: 36, padding: '4px 14px' }} onClick={onRetry}>
            重试
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** 认出的梦象旁边的一句传统释义：有古籍原文就引前两条，没有就取白话的第一句 */
function excerpt(entry: PublicEntry | undefined): { label: string; text: string } | null {
  if (!entry) return null;
  if (entry.classical.length > 0) {
    return { label: '旧说', text: entry.classical.slice(0, 2).map(line => line.text).join('　') };
  }
  const first = entry.summary.split(/[。；]/)[0];
  return { label: '通行说法', text: first.length > 44 ? `${first.slice(0, 44)}…` : first };
}

const patchLast = (list: DreamThreadMessage[], content: string): DreamThreadMessage[] =>
  list.map((m, i) => (i === list.length - 1 ? { ...m, content } : m));

const newId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const formatTime = (ms: number): string => {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export default function DreamReader() {
  const [dream, setDream] = useState('');
  /** 从词条页带进来的、或手动加入的梦象 */
  const [pinned, setPinned] = useState<string[]>([]);
  /** 认出来了但被取消勾选的 */
  const [unchecked, setUnchecked] = useState<string[]>([]);
  const [situations, setSituations] = useState<SituationKey[]>([]);
  const [full, setFull] = useState<PublicEntry[]>([]);
  /** 每天免费解梦几次：随词条全文一起取来，页面上的提示和实际额度不会对不上 */
  const [freePerDay, setFreePerDay] = useState<number | null>(null);
  const [phase, setPhase] = useState<'write' | 'reading' | 'done'>('write');
  const [reading, setReading] = useState('');
  const [thread, setThread] = useState<DreamThreadMessage[]>([]);
  const [threadBusy, setThreadBusy] = useState(false);
  const [question, setQuestion] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [history, setHistory] = useState<DreamRecord[]>([]);
  const [viewing, setViewing] = useState<DreamRecord | null>(null);
  const recordRef = useRef<DreamRecord | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const resultRef = useRef<HTMLElement | null>(null);

  const matches = useMemo(() => matchDream(dream), [dream]);
  const picked = useMemo<Picked[]>(() => {
    const seen = new Set<string>();
    const fromPinned: Picked[] = pinned.flatMap(name => {
      const item = INDEX_BY_NAME.get(name);
      return item ? [{ name, category: item.category, slug: item.slug, keyword: item.name, index: -1 }] : [];
    });
    return [...fromPinned, ...matches].filter(p => {
      if (seen.has(p.name)) return false;
      seen.add(p.name);
      return true;
    });
  }, [pinned, matches]);
  /** 交给 AI 的梦象：勾选的，最多 MAX_ENTRIES 个 */
  const selected = picked.filter(p => !unchecked.includes(p.name)).slice(0, MAX_ENTRIES);
  const fullByName = useMemo(() => new Map(full.map(e => [e.name, e])), [full]);
  const searchHits = useMemo(() => searchEntries(search, MATCH_INDEX, 6), [search]);

  useEffect(() => {
    let alive = true;
    setHistory(loadHistory());
    fetch('/api/jiemeng/entries')
      .then(res => (res.ok ? res.json() : null))
      .then((pack: { v?: number; entries?: PublicEntry[]; freePerDay?: number } | null) => {
        if (alive && pack?.v === 1 && Array.isArray(pack.entries)) {
          setFull(pack.entries);
          if (typeof pack.freePerDay === 'number') setFreePerDay(pack.freePerDay);
        }
      })
      .catch(() => { /* 取不到就不显示释义，流程照常 */ });

    try {
      const draft = sessionStorage.getItem(skey(DRAFT_KEY));
      if (draft) {
        setDream(draft.slice(0, MAX_DREAM_CHARS));
        sessionStorage.removeItem(skey(DRAFT_KEY));
      }
    } catch { /* 会话存储不可用 */ }

    // 从词条页「把这个梦象放进我的梦」进来：?e=词条页地址
    const e = new URLSearchParams(window.location.search).get('e');
    if (e) {
      const hit = MATCH_INDEX.find(item => entryUrl(item) === e);
      if (hit) setPinned([hit.name]);
    }

    return () => {
      alive = false;
      abortRef.current?.abort();
    };
  }, []);

  const togglePicked = (name: string): void => {
    setUnchecked(prev => (prev.includes(name) ? prev.filter(n => n !== name) : [...prev, name]));
  };

  const toggleSituation = (key: SituationKey): void => {
    setSituations(prev => {
      if (prev.includes(key)) return prev.filter(k => k !== key);
      return prev.length >= MAX_SITUATIONS ? prev : [...prev, key];
    });
  };

  const start = async (): Promise<void> => {
    setError(null);
    setFormError(null);
    setViewing(null);
    const text = dream.trim();
    if (text.length < 5) {
      setFormError('先把梦写下来，哪怕一两句');
      return;
    }
    const names = selected.map(s => s.name);
    const situationsNow = situations;
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('reading');
    setReading('');
    setThread([]);
    setTimeout(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);

    await postStream('/api/jiemeng', { dream: text, entries: names, situations: situationsNow, messages: [] }, {
      onDelta: t => setReading(prev => prev + t),
      onDone: fullText => {
        setReading(fullText);
        const record: DreamRecord = {
          id: newId(), savedAt: Date.now(), dream: text, entries: names, situations: situationsNow, reading: fullText, thread: [],
        };
        recordRef.current = record;
        setHistory(saveRecord(record));
        setPhase('done');
      },
      onError: msg => {
        setError(msg);
        setReading('');
        setPhase('write');
      },
    }, controller.signal);
  };

  const ask = async (raw: string): Promise<void> => {
    const text = raw.trim();
    const record = recordRef.current;
    if (!text || phase !== 'done' || threadBusy || !record) return;
    setError(null);
    const next: DreamThreadMessage[] = [...thread, { role: 'user', content: text }, { role: 'assistant', content: '' }];
    setThread(next);
    setQuestion('');
    setThreadBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;

    // 带上的历史只有这个梦自己的：那条解读，加上已有的问答
    const before = next.slice(0, -1).filter(m => m.content);
    await postStream('/api/jiemeng', {
      dream: record.dream, entries: record.entries, situations: record.situations,
      messages: [{ role: 'assistant', content: reading }, ...before],
    }, {
      onDelta: t => setThread(prev => patchLast(prev, `${prev[prev.length - 1]?.content ?? ''}${t}`)),
      onDone: fullText => {
        const done = patchLast(next, fullText);
        setThread(done);
        recordRef.current = { ...record, thread: done };
        setHistory(saveRecord(recordRef.current));
        setThreadBusy(false);
      },
      onError: msg => {
        setError(msg);
        setThread(prev => prev.slice(0, -2)); // 去掉这一问一答的占位
        setThreadBusy(false);
      },
    }, controller.signal);
  };

  /** 再解一个梦：另起一份，上一份已经留在记录里 */
  const reset = (): void => {
    setError(null);
    setFormError(null);
    setDream('');
    setPinned([]);
    setUnchecked([]);
    setSituations([]);
    setPhase('write');
    setReading('');
    setThread([]);
    setThreadBusy(false);
    recordRef.current = null;
    const url = new URL(window.location.href);
    if (url.searchParams.has('e')) {
      url.searchParams.delete('e');
      window.history.replaceState(null, '', `${url.pathname}${url.search}`);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const addPinned = (name: string): void => {
    setPinned(prev => (prev.includes(name) ? prev : [...prev, name]));
    setUnchecked(prev => prev.filter(n => n !== name));
    setSearch('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

      {/* ── 写梦、认梦象、处境 ── */}
      <section style={card} aria-labelledby="jiemeng-write-title">
        <div style={sectionHeading}>
          <span aria-hidden="true" style={{ color: 'var(--ac)', opacity: 0.6 }}>◉</span>
          <h2 id="jiemeng-write-title" style={sectionHeadingText}>写下你的梦</h2>
        </div>

        <label htmlFor="dream-text" style={smallLabel}>你梦到了什么</label>
        <textarea
          id="dream-text"
          value={dream}
          onChange={e => setDream(e.target.value.slice(0, MAX_DREAM_CHARS))}
          rows={5}
          maxLength={MAX_DREAM_CHARS}
          disabled={phase !== 'write'}
          placeholder="越具体越好，比如：我走在一条老街上，被一条大蛇追，怎么跑都跑不快。"
          className="input-base"
          style={{ minHeight: 120, lineHeight: 1.7, resize: 'vertical', fontSize: 15, flex: 'none', width: '100%' }}
        />
        <div style={{ fontSize: 12, color: 'var(--tx-3)', textAlign: 'right', marginTop: 4 }}>{dream.length}/{MAX_DREAM_CHARS}</div>

        {picked.length > 0 ? (
          <fieldset disabled={phase !== 'write'} style={{ border: '1px solid var(--bdr)', borderRadius: 'var(--r-md)', padding: '4px 14px 8px', margin: '12px 0 0' }}>
            <legend style={{ fontSize: 13, color: 'var(--tx-3)', padding: '0 6px' }}>
              在你的梦里认出了 {picked.length} 个梦象，不对的可以取消
            </legend>
            {picked.map(p => {
              const entry = fullByName.get(p.name);
              const line = excerpt(entry);
              const checked = !unchecked.includes(p.name);
              return (
                <div key={p.name} style={{ display: 'flex', alignItems: 'stretch', gap: 4, borderTop: '1px solid var(--bdr)' }}>
                  <label style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flex: 1, minWidth: 0, minHeight: 44, padding: '10px 0', cursor: phase === 'write' ? 'pointer' : 'default' }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => togglePicked(p.name)}
                      style={{ width: 18, height: 18, marginTop: 2, flex: 'none', accentColor: 'var(--ac)' }}
                    />
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--tx-0)' }}>梦见{p.name}</span>
                      <span style={{ fontSize: 12, color: 'var(--tx-3)', marginLeft: 8 }}>
                        {p.category}{p.index < 0 ? '（手动加入）' : `（认出「${p.keyword}」）`}
                      </span>
                      {line ? (
                        <span style={{ display: 'block', fontSize: 13, lineHeight: 1.6, color: 'var(--tx-2)', marginTop: 2 }}>
                          {line.label}：{line.text}
                        </span>
                      ) : null}
                    </span>
                  </label>
                  <a href={entryUrl(p)} className="jiemeng-chip" style={{ padding: '10px 12px', alignSelf: 'center' }}>
                    详情
                  </a>
                </div>
              );
            })}
          </fieldset>
        ) : null}

        {phase === 'write' ? (
          <div style={{ marginTop: 16 }}>
            <label htmlFor="jiemeng-add" style={smallLabel}>没认出来？搜一个梦象加进去</label>
            <input
              id="jiemeng-add"
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="如：蛇、掉牙、已故亲人"
              className="input-base"
              style={{ maxWidth: 320, minHeight: 44 }}
            />
            {search.trim() && searchHits.length === 0 ? (
              <p role="status" style={{ fontSize: 13, color: 'var(--tx-3)', margin: '8px 0 0' }}>词条库里还没有「{search.trim()}」，可以不选梦象直接解读。</p>
            ) : null}
            {searchHits.length > 0 ? (
              <div role="list" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                {searchHits.map(hit => {
                  const added = picked.some(p => p.name === hit.name);
                  return (
                    <span key={hit.name} role="listitem" style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="jiemeng-chip"
                        aria-pressed={added}
                        disabled={added}
                        onClick={() => addPinned(hit.name)}
                        style={{ padding: '6px 14px' }}
                      >
                        {added ? '已加入' : '＋'} 梦见{hit.name}
                        <span style={{ fontSize: 12, opacity: 0.8 }}>{hit.category}</span>
                      </button>
                      {/* 只想查词条、不让 AI 解的人走这里 */}
                      <a href={entryUrl(hit)} className="jiemeng-chip" style={{ padding: '6px 12px' }} aria-label={`梦见${hit.name}的词条页`}>
                        词条页
                      </a>
                    </span>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}

        <div style={{ marginTop: 16 }}>
          <span id="jiemeng-situation-label" style={smallLabel}>你目前的处境（选填，最多 {MAX_SITUATIONS} 个）</span>
          <div role="group" aria-labelledby="jiemeng-situation-label" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {SITUATIONS.map(s => {
              const on = situations.includes(s.key);
              return (
                <button
                  key={s.key}
                  type="button"
                  className="jiemeng-chip"
                  aria-pressed={on}
                  disabled={phase !== 'write' || (!on && situations.length >= MAX_SITUATIONS)}
                  onClick={() => toggleSituation(s.key)}
                >
                  {s.label}
                </button>
              );
            })}
          </div>
        </div>

        {formError ? <p role="alert" style={{ fontSize: 14, color: '#dc2626', marginTop: 12, marginBottom: 0 }}>{formError}</p> : null}

        {phase === 'write' ? (
          <>
            <div style={{ marginTop: 20 }}>
              <button type="button" className="btn-primary" onClick={start}>开始解读</button>
            </div>
            <p style={{ marginTop: 10, fontSize: 12, color: 'var(--tx-3)', lineHeight: 1.6, marginBottom: 0 }}>
              认梦象和看旧说不花额度；点「开始解读」才调用 AI{freePerDay !== null ? `，每天免费 ${freePerDay} 次` : ''}。
              点击即表示你知悉：你写下的梦、选中的处境和之后的追问会发送给 DeepSeek 用于生成解读。
              <a href="/privacy" target="_blank" rel="noopener" style={{ color: 'var(--ac)' }}>隐私政策</a>
            </p>
          </>
        ) : null}

        {error && phase === 'write' ? <ErrorCard reason={error} /> : null}
      </section>

      {/* ── 解读与追问 ── */}
      {phase !== 'write' ? (
        <section ref={resultRef} style={card} aria-label="解梦结果">
          <div style={sectionHeading}>
            <span aria-hidden="true" style={{ color: 'var(--ac)', opacity: 0.6 }}>◉</span>
            <h2 style={sectionHeadingText}>周公解梦</h2>
          </div>

          {phase === 'reading' && reading === '' ? (
            <p role="status" style={{ fontSize: 14, color: 'var(--tx-3)', padding: '24px 0' }}>
              {selected.length > 0 ? `正在结合「${selected.map(s => s.name).join('」「')}」的旧说来解这个梦…` : '正在解这个梦…'}
            </p>
          ) : (
            <AiText text={reading} streaming={phase === 'reading'} />
          )}

          {thread.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--bdr)' }}>
              {thread.map((m, i) => (
                m.role === 'user' ? (
                  <div key={i} style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <div style={{
                      maxWidth: '85%', padding: '8px 12px', borderRadius: 'var(--r-md)', fontSize: 14, lineHeight: 1.6,
                      background: 'var(--ac-bg)', border: '1px solid var(--ac-bdr)', color: 'var(--ac)',
                    }}>
                      {m.content}
                    </div>
                  </div>
                ) : (
                  <AiText key={i} text={m.content} streaming={threadBusy && i === thread.length - 1} />
                )
              ))}
            </div>
          ) : null}

          {error ? <ErrorCard reason={error} /> : null}

          {phase === 'done' ? (
            <>
              <div style={{ display: 'flex', gap: 8, marginTop: 20 }}>
                <label htmlFor="jiemeng-followup" className="sr-only">针对这个梦继续追问</label>
                <input
                  id="jiemeng-followup"
                  type="text"
                  value={question}
                  onChange={e => setQuestion(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void ask(question);
                    }
                  }}
                  placeholder="针对这个梦继续追问，如：这和最近换工作有关吗？"
                  disabled={threadBusy}
                  className="input-base"
                  style={{ flex: 1, minHeight: 44 }}
                />
                <button type="button" className="btn-primary" style={{ padding: '0 24px' }} disabled={threadBusy || !question.trim()} onClick={() => void ask(question)}>
                  {threadBusy ? '…' : '追问'}
                </button>
              </div>
              <div style={{ marginTop: 16 }}>
                <button type="button" className="btn-secondary" onClick={reset}>再解一个梦</button>
              </div>
            </>
          ) : null}
        </section>
      ) : null}

      {/* ── 最近记录：只在本浏览器 ── */}
      <details style={card}>
        <summary style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, letterSpacing: '0.2em', color: 'var(--tx-3)' }}>
          <span aria-hidden="true" style={{ color: 'var(--ac)', opacity: 0.6 }}>◉</span>
          最近记录（{history.length}）
        </summary>
        <p style={{ fontSize: 12, color: 'var(--tx-3)', margin: '8px 0 12px', lineHeight: 1.6 }}>
          只存在你这个浏览器里，不上传、不进备份，最多保留 {MAX_RECORDS} 条。
        </p>
        {history.length === 0 ? <p style={{ fontSize: 14, color: 'var(--tx-3)', margin: 0 }}>还没有记录。</p> : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {history.map(r => {
              const open = viewing?.id === r.id;
              return (
                <li key={r.id} style={{ padding: '10px 0', borderTop: '1px solid var(--bdr)' }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: 160 }}>
                      <div style={{ fontSize: 14, color: 'var(--tx-1)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.dream}</div>
                      <div style={{ fontSize: 12, color: 'var(--tx-3)', marginTop: 2 }}>
                        {formatTime(r.savedAt)} · {r.entries.length > 0 ? `认出：${r.entries.join('、')}` : '没有认出梦象'}
                      </div>
                    </div>
                    <button type="button" className="jiemeng-chip" style={{ padding: '6px 14px' }} aria-expanded={open} onClick={() => setViewing(open ? null : r)}>
                      {open ? '收起' : '回看'}
                    </button>
                    <button
                      type="button"
                      className="jiemeng-chip"
                      style={{ padding: '6px 14px' }}
                      aria-label={`删除这条记录：${r.dream.slice(0, 12)}`}
                      onClick={() => {
                        setHistory(removeRecord(r.id));
                        if (open) setViewing(null);
                      }}
                    >
                      删除
                    </button>
                  </div>
                  {open ? (
                    <div style={{ marginTop: 12, padding: '14px', borderRadius: 'var(--r-md)', background: 'var(--bg-2)' }}>
                      <p style={{ fontSize: 14, lineHeight: 1.7, color: 'var(--tx-1)', margin: '0 0 12px' }}>{r.dream}</p>
                      <AiText text={r.reading} />
                      {r.thread.map((m, i) => (
                        <div key={i} style={{ marginTop: 12 }}>
                          {m.role === 'user' ? (
                            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                              <div style={{ maxWidth: '85%', padding: '6px 12px', borderRadius: 'var(--r-md)', fontSize: 14, background: 'var(--ac-bg)', border: '1px solid var(--ac-bdr)', color: 'var(--ac)' }}>
                                {m.content}
                              </div>
                            </div>
                          ) : (
                            <AiText text={m.content} />
                          )}
                        </div>
                      ))}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {history.length > 0 ? (
          <div style={{ marginTop: 12 }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                clearHistory();
                setHistory([]);
                setViewing(null);
              }}
            >
              清空记录
            </button>
          </div>
        ) : null}
      </details>
    </div>
  );
}
