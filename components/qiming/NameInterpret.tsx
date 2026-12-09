'use client';
/**
 * 「名字解读」页。任何人发来一个名字，先看到程序核实的事实，再看 AI 写的解读。
 *
 * 流程：输入 → 事实层（不算 AI、不占额度）→ AI 解读（流式，计入「解读」额度）。
 * 同一个输入如果在本浏览器里已经存有解读正文，直接看存下来的，不再花额度；「重新解读」才重新生成。
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import BirthForm, { type BirthFormState } from '@/components/BirthForm';
import SettingsPanel from '@/components/SettingsPanel';
import AiContent from '@/components/qiming/AiContent';
import InterpretFacts from '@/components/qiming/InterpretFacts';
import { useNamingHistory } from '@/lib/qiming/history';
import {
  birthBrief, fetchInterpretFacts, interpretToParams, namingPageUrl, paramsToInterpret,
  readInterpretHistory, requestInterpret, savedTextFor, useInterpretHistory,
} from '@/lib/qiming/interpret-client';
import type { InterpretHistoryEntry, InterpretInput, InterpretParents, InterpretResult } from '@/lib/qiming/interpret-types';

type Phase = 'idle' | 'facts' | 'streaming' | 'done' | 'error';

const card = (extra?: CSSProperties): CSSProperties => ({
  background: 'var(--bg-card)', border: '1px solid var(--bdr)', borderRadius: 'var(--r-lg)', padding: 20, ...extra,
});
const SECTION: CSSProperties = { fontSize: 14, fontWeight: 500, letterSpacing: '0.12em', color: 'var(--tx-2)', margin: '0 0 10px' };
const SMALL: CSSProperties = { fontSize: 13, color: 'var(--tx-3)', lineHeight: 1.65 };
const actionBtn: CSSProperties = {
  fontSize: 14, fontWeight: 500, lineHeight: 1.3, minHeight: 44, padding: '8px 16px', borderRadius: 'var(--r-pill)',
  color: 'var(--ac)', background: 'transparent', border: '1px solid var(--ac)', whiteSpace: 'nowrap', cursor: 'pointer', fontFamily: 'inherit',
};
const linkBtn: CSSProperties = { background: 'none', border: 'none', padding: '8px 6px', margin: -4, cursor: 'pointer', fontSize: 13, color: 'var(--ac)', fontFamily: 'inherit', textDecoration: 'underline', textUnderlineOffset: 3 };

function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
      <h2 style={{ ...SECTION, marginBottom: 0 }}>{children}</h2>
      {right}
    </div>
  );
}

/** AI 正文的第一段话（跳过小节标题），收藏时当「寓意」用 */
function firstParagraph(text: string): string {
  for (const line of text.split('\n')) {
    const t = line.replace(/\*\*/g, '').trim();
    if (t && !/^【.+】$/.test(t)) return t.length > 80 ? t.slice(0, 80) + '…' : t;
  }
  return '';
}

export default function NameInterpret() {
  const router = useRouter();
  const interpretHistory = useInterpretHistory();
  const { save, setText: saveText } = interpretHistory;
  const namingHistory = useNamingHistory();

  // ── 输入 ──
  const [nameText, setNameText] = useState('');
  /** 用户手动调整过「姓 / 名」的拆分 */
  const [manual, setManual] = useState<{ surname: string; given: string } | null>(null);
  const [birthOpen, setBirthOpen] = useState(false);
  const [birthMode, setBirthMode] = useState<'due' | 'born'>('due');
  const [dueStart, setDueStart] = useState('');
  const [dueEnd, setDueEnd] = useState('');
  const [bornForm, setBornForm] = useState<Partial<BirthFormState>>({});
  const [parents, setParents] = useState<InterpretParents | null>(null);
  const [carried, setCarried] = useState(false);

  // ── 结果 ──
  const [facts, setFacts] = useState<InterpretResult | null>(null);
  const [resultInput, setResultInput] = useState<InterpretInput | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [text, setText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  /** 正在看的是之前存下来的正文（没有花额度） */
  const [stored, setStored] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editSurname, setEditSurname] = useState('');
  const [editGiven, setEditGiven] = useState('');

  const nameRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLElement>(null);
  /** 用来丢弃过期的请求（比如连点两次） */
  const runRef = useRef(0);

  const buildInput = useCallback((): InterpretInput => {
    const input: InterpretInput = { name: nameText.trim() };
    if (manual) {
      input.surname = manual.surname.trim();
      input.given = manual.given.trim();
    }
    if (birthOpen) {
      if (birthMode === 'due') {
        if (dueStart || dueEnd) input.birth = { kind: 'due', dueStart, dueEnd };
      } else if (bornForm.year && bornForm.month && bornForm.day) {
        input.birth = { kind: 'born', form: bornForm as BirthFormState };
      }
    }
    if (parents) input.parents = parents;
    return input;
  }, [nameText, manual, birthOpen, birthMode, dueStart, dueEnd, bornForm, parents]);

  const applyInput = useCallback((input: InterpretInput) => {
    const given = (input.given ?? '').trim();
    setNameText(given ? (input.surname ?? '') + given : input.name);
    setManual(given ? { surname: (input.surname ?? '').trim(), given } : null);
    const b = input.birth;
    setBirthOpen(!!b);
    setDueStart(''); setDueEnd(''); setBornForm({});
    if (b?.kind === 'due') {
      setBirthMode('due');
      setDueStart(b.dueStart ?? ''); setDueEnd(b.dueEnd ?? '');
    } else if (b?.kind === 'born') {
      setBirthMode('born');
      setBornForm({ ...(b.form ?? {}) });
    } else {
      setBirthMode('due');
    }
    setParents(input.parents ?? null);
  }, []);

  /** 请求 AI 解读（流式）。计入「解读」额度 */
  const stream = useCallback(async (input: InterpretInput, f: InterpretResult) => {
    const my = ++runRef.current;
    const id = save(input, f.surname, f.given);
    setPhase('streaming');
    setText('');
    setStored(false);
    setErrorMsg(null);
    let full = '';
    await requestInterpret(input, {
      onDelta: t => { if (my !== runRef.current) return; full += t; setText(full); },
      onDone: done => {
        if (my !== runRef.current) return;
        full = done;
        setText(done);
        setPhase('done');
        saveText(id, done);
      },
      onError: m => {
        if (my !== runRef.current) return;
        setErrorMsg(m);
        // 已经收到一部分正文就留着，只把错误提示出来
        setPhase(full ? 'done' : 'error');
        if (full) saveText(id, full);
      },
    });
  }, [save, saveText]);

  /**
   * 解读一个输入：先拿事实层，再看有没有存下来的正文。
   *   input       直接给输入（打开链接、点历史时用）；不给就用表单里的
   *   regenerate  强制重新生成（「重新解读」）
   *   savedText   已知的存档正文（点历史时带上，省得再查）
   */
  const run = useCallback(async (opts: { input?: InterpretInput; regenerate?: boolean; savedText?: string } = {}) => {
    const input = opts.input ?? buildInput();
    if (!input.name.trim()) {
      setFormError('请先输入一个名字');
      nameRef.current?.focus();
      return;
    }
    const b = input.birth;
    if (b?.kind === 'due' && (!b.dueStart || !b.dueEnd)) {
      setFormError('请把预产期的开始和结束日期都填上，或者清空');
      return;
    }
    setFormError(null);
    setEditing(false);
    const my = ++runRef.current;
    const saved = opts.regenerate ? undefined : (opts.savedText ?? savedTextFor(input, readInterpretHistory()));
    setPhase('facts');
    let f: InterpretResult;
    try {
      f = await fetchInterpretFacts(input);
    } catch (e) {
      if (my !== runRef.current) return;
      setFacts(null);
      setResultInput(null);
      setPhase('idle');
      setFormError(e instanceof Error ? e.message : '请求失败，请稍后再试');
      return;
    }
    if (my !== runRef.current) return;
    setFacts(f);
    setResultInput(input);
    // 写进网址：刷新还在，也能直接分享
    const qs = interpretToParams(input).toString();
    window.history.replaceState(null, '', `/jiedu${qs ? `?${qs}` : ''}`);
    if (saved) {
      setText(saved);
      setStored(true);
      setErrorMsg(null);
      setPhase('done');
      return;
    }
    if (my === runRef.current) await stream(input, f);
  }, [buildInput, stream]);

  // 挂载：读网址参数。带了名字就直接解读；只带了出生信息或父母信息就填进表单、等用户输名字
  useEffect(() => {
    const { input, carriedParents } = paramsToInterpret(new URLSearchParams(window.location.search));
    setCarried(carriedParents);
    if (input.name.trim() || input.birth || input.parents) applyInput(input);
    if (input.name.trim()) void run({ input });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 结果出现时滚到结果
  useEffect(() => {
    if (facts) resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [facts !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  const openHistory = (e: InterpretHistoryEntry) => {
    applyInput(e.input);
    void run({ input: e.input, savedText: e.text });
  };

  const isFavorite = !!facts && namingHistory.favoriteNames.includes(facts.fullName);
  const toggleFavorite = () => {
    if (!facts || !resultInput) return;
    namingHistory.toggleFavorite({ ...facts.candidate, meaning: text ? firstParagraph(text) : '' }, undefined, resultInput);
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* 剪贴板不可用 */ }
  };

  const applyEdit = () => {
    const surname = editSurname.trim();
    const given = editGiven.trim();
    if (!given) { setFormError('名不能为空'); return; }
    if (Array.from(given).length > 2) { setFormError('名应为一到两个字'); return; }
    if (Array.from(surname).length > 2) { setFormError('姓应为一到两个字'); return; }
    setFormError(null);
    setManual({ surname, given });
    setNameText(surname + given);
    // 只换事实层（不花额度），正文清掉，等用户点「开始解读」
    const input: InterpretInput = { ...buildInput(), name: surname + given, surname, given };
    setEditing(false);
    void (async () => {
      setPhase('facts');
      try {
        const f = await fetchInterpretFacts(input);
        setFacts(f);
        setResultInput(input);
        setText(''); setStored(false); setErrorMsg(null); setPhase('idle');
        window.history.replaceState(null, '', `/jiedu?${interpretToParams(input).toString()}`);
      } catch (e) {
        setFormError(e instanceof Error ? e.message : '请求失败');
        setPhase('idle');
      }
    })();
  };

  const another = () => {
    runRef.current++;
    setNameText('');
    setManual(null);
    setFacts(null);
    setResultInput(null);
    setText('');
    setErrorMsg(null);
    setFormError(null);
    setPhase('idle');
    setStored(false);
    // 出生信息保留；网址清掉名字
    const qs = interpretToParams({ ...buildInput(), name: '', surname: undefined, given: undefined }).toString();
    window.history.replaceState(null, '', `/jiedu${qs ? `?${qs}` : ''}`);
    window.scrollTo({ top: 0 });
    nameRef.current?.focus();
  };

  const goNaming = () => router.push(namingPageUrl(buildInput()) ?? '/qiming');

  const bornIncomplete = birthOpen && birthMode === 'born' && !(bornForm.year && bornForm.month && bornForm.day);
  const busy = phase === 'facts' || phase === 'streaming';

  return (
    <main style={{ maxWidth: 880, margin: '0 auto', padding: '24px 16px 48px', display: 'flex', flexDirection: 'column', gap: 20 }} className="page-topbar-offset">
      <header className="page-topbar" style={{ position: 'static', margin: '0 -16px 4px' }}>
        <button type="button" className="page-topbar-back" onClick={() => router.push('/')}><span style={{ fontSize: 16 }}>‹</span><span>返回</span></button>
        <span className="page-topbar-title">名字解读</span>
        <div style={{ flex: 1 }} />
        <SettingsPanel />
      </header>

      <div>
        <h1 style={{ fontSize: 24, fontWeight: 600, letterSpacing: '0.1em', color: 'var(--tx-0)', margin: '0 0 6px' }}>名字解读</h1>
        <p style={{ fontSize: 15, lineHeight: 1.7, color: 'var(--tx-2)', margin: 0 }}>
          输入一个名字——给宝宝起的备选，或者已经在用的名字都行。先看程序核实的事实，再看一篇解读。
        </p>
      </div>

      {/* ── 输入 ── */}
      <section aria-label="输入名字" style={card()}>
        {carried && parents && (
          <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, lineHeight: 1.6, color: 'var(--tx-2)', border: '1px solid var(--ac-bdr)', background: 'var(--ac-bg)', borderRadius: 'var(--r-md)', padding: '8px 12px', marginBottom: 14 }}>
            <span style={{ flex: 1 }}>已带入起名页的父母信息{parents.father && parents.mother ? '（爸爸、妈妈）' : parents.father ? '（爸爸）' : '（妈妈）'}，用来写「与家庭的联系」一段。</span>
            <button type="button" onClick={() => { setParents(null); setCarried(false); }} style={{ ...linkBtn, textDecoration: 'none', padding: 6, margin: -6 }}>不用了</button>
          </div>
        )}

        <label htmlFor="interpret-name" style={{ display: 'block', fontSize: 14, fontWeight: 500, color: 'var(--tx-2)', marginBottom: 6 }}>名字</label>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'stretch' }}>
          <input
            ref={nameRef}
            id="interpret-name"
            type="text"
            value={nameText}
            onChange={e => { setNameText(e.target.value); setManual(null); }}
            onKeyDown={e => { if (e.key === 'Enter' && !busy) void run(); }}
            placeholder="如：张云帆、欧阳修"
            autoComplete="off"
            maxLength={8}
            className="flex-1"
            style={{ minWidth: 0, fontSize: 20, padding: '12px 16px', borderRadius: 'var(--r-md)', border: '1px solid var(--bdr-heavy)', background: 'var(--bg-card)', color: 'var(--tx-0)', fontFamily: 'inherit' }}
          />
          <button type="button" className="btn-primary" onClick={() => void run()} disabled={busy} style={{ paddingLeft: 32, paddingRight: 32 }}>
            {phase === 'streaming' ? '正在解读…' : phase === 'facts' ? '正在核实…' : '开始解读'}
          </button>
        </div>
        {formError && <div role="alert" style={{ fontSize: 14, color: 'var(--sihua-ji)', marginTop: 10 }}>{formError}</div>}

        {/* 选填：出生信息 */}
        <div style={{ marginTop: 14 }}>
          <button
            type="button"
            className="btn-secondary"
            aria-expanded={birthOpen}
            onClick={() => setBirthOpen(o => !o)}
          >
            选填：出生信息{birthOpen ? ' ▴' : ' ▾'}
          </button>
          {!birthOpen && <span style={{ ...SMALL, marginLeft: 10 }}>不填也能解读；填了多出生肖与八字两项</span>}
        </div>

        <p style={{ ...SMALL, margin: '14px 0 0' }}>
          点击「开始解读」即表示你知悉：名字与填写的出生信息会发送给 DeepSeek 用于生成解读。每次解读计入每天 20 次的免费额度。
          <a href="/privacy" target="_blank" rel="noopener" style={{ color: 'var(--ac)' }}>隐私政策</a>
        </p>
      </section>

      {/* 选填：出生信息（展开时单独一块，不嵌在输入卡片里——手机上才放得下出生表单） */}
      {birthOpen && (
        <section aria-label="出生信息" style={{ maxWidth: 660 }}>
            <div role="radiogroup" aria-label="这个名字的主人" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
              {([['due', '还没出生，填预产期'], ['born', '已经出生，填生日']] as const).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={birthMode === k}
                  onClick={() => setBirthMode(k)}
                  className="btn-secondary"
                  style={{ background: birthMode === k ? 'var(--ac-bg)' : 'transparent', fontWeight: birthMode === k ? 600 : 500 }}
                >
                  {label}
                </button>
              ))}
            </div>

            {birthMode === 'due' ? (
              <div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                  <label htmlFor="interpret-due-start" style={SMALL}>预产期</label>
                  <input id="interpret-due-start" type="date" className="input-base" value={dueStart} onChange={e => setDueStart(e.target.value)} style={{ width: 170, padding: '9px 12px' }} />
                  <span style={SMALL}>至</span>
                  <input id="interpret-due-end" type="date" className="input-base" value={dueEnd} onChange={e => setDueEnd(e.target.value)} style={{ width: 170, padding: '9px 12px' }} />
                </div>
                <p style={{ ...SMALL, margin: '8px 0 0' }}>范围可以留空；最多 120 天。还没出生没有确切时辰，八字按范围内的「每天 × 十二时辰」推算。</p>
              </div>
            ) : (
              <div>
                <BirthForm
                  hideSubmit
                  hideName
                  hideGender
                  initialData={bornForm}
                  onFormSave={setBornForm}
                  onSubmit={() => {}}
                />
                {bornIncomplete && <p style={{ ...SMALL, margin: '8px 0 0' }}>出生日期还没填完整，这次不会按出生信息解读。</p>}
              </div>
            )}
        </section>
      )}

      {/* ── 结果 ── */}
      {facts && (
        <section ref={resultRef} aria-label="解读结果" style={{ display: 'flex', flexDirection: 'column', gap: 20, scrollMarginTop: 16 }}>
          <div style={card({ scrollMarginTop: 16 })}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                <h2 lang="zh-Hans" style={{ fontSize: 30, fontWeight: 600, letterSpacing: '0.08em', lineHeight: 1.2, color: 'var(--tx-0)', margin: 0 }}>{facts.fullName}</h2>
                <div style={{ fontSize: 14, color: 'var(--tx-3)', marginTop: 4 }}>{facts.pinyin}</div>
                {!editing && (
                  <div style={{ fontSize: 13, color: 'var(--tx-2)', marginTop: 6 }}>
                    {facts.surname ? <>姓「{facts.surname}」· 名「{facts.given}」</> : '只有名，没有填姓'}
                    <button type="button" style={linkBtn} onClick={() => { setEditSurname(facts.surname); setEditGiven(facts.given); setEditing(true); }}>拆得不对？调整</button>
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" onClick={toggleFavorite} style={actionBtn} aria-pressed={isFavorite} aria-label={isFavorite ? `取消收藏 ${facts.fullName}` : `收藏 ${facts.fullName}`}>
                  {isFavorite ? '★ 已收藏' : '☆ 收藏'}
                </button>
                <button type="button" onClick={copyLink} style={{ ...actionBtn, color: copied ? 'var(--tx-2)' : 'var(--ac)' }}>{copied ? '✓ 已复制链接' : '复制链接'}</button>
                {(phase === 'done' || phase === 'error') && (
                  <button type="button" className="btn-primary" style={{ padding: '0 22px' }} disabled={busy} onClick={() => void stream(resultInput!, facts)}>重新解读</button>
                )}
              </div>
            </div>

            {editing && (
              <div style={{ marginTop: 14, borderTop: '1px solid var(--bdr)', paddingTop: 14 }}>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                  <label htmlFor="edit-surname" style={SMALL}>姓</label>
                  <input id="edit-surname" className="input-base" value={editSurname} onChange={e => setEditSurname(e.target.value)} maxLength={2} style={{ width: 96, padding: '9px 12px' }} />
                  <label htmlFor="edit-given" style={SMALL}>名</label>
                  <input id="edit-given" className="input-base" value={editGiven} onChange={e => setEditGiven(e.target.value)} maxLength={2} style={{ width: 96, padding: '9px 12px' }} />
                  <button type="button" className="btn-secondary" onClick={applyEdit}>确定</button>
                  <button type="button" className="btn-secondary" onClick={() => setEditing(false)}>取消</button>
                </div>
                <p style={{ ...SMALL, margin: '8px 0 0' }}>调整后只更新事实，正文需要重新点「开始解读」。</p>
              </div>
            )}
          </div>

          {phase === 'facts' && <div style={card({ textAlign: 'center', padding: '40px 20px', color: 'var(--tx-3)', fontSize: 14 })}>正在核实这个名字的事实…</div>}

          {phase !== 'facts' && (
            <>
              <div style={card()}><InterpretFacts r={facts} /></div>

              <div style={card()}>
                <h3 style={{ ...SECTION, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <span>AI 解读</span>
                  {stored && phase === 'done' && <span style={{ ...SMALL, fontWeight: 400, letterSpacing: 0 }}>这是之前存下的解读，没有消耗额度</span>}
                </h3>
                {phase === 'streaming' && !text && <p style={{ fontSize: 14, color: 'var(--tx-3)', margin: 0 }}>正在生成…</p>}
                {text && <AiContent text={text} streaming={phase === 'streaming'} />}
                {phase === 'idle' && (
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span style={{ fontSize: 14, color: 'var(--tx-2)' }}>事实已经核实好了，还没有生成解读。</span>
                    <button type="button" className="btn-primary" onClick={() => void stream(resultInput!, facts)}>开始解读</button>
                  </div>
                )}
                {errorMsg && (
                  <div role="alert" style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginTop: 14, padding: '12px 16px', borderRadius: 'var(--r-md)', border: '1px solid color-mix(in srgb, var(--sihua-ji) 45%, transparent)', background: 'color-mix(in srgb, var(--sihua-ji) 8%, transparent)' }}>
                    <span aria-hidden="true" style={{ color: 'var(--sihua-ji)', fontSize: 16, lineHeight: 1.3 }}>!</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 500, color: 'var(--sihua-ji)', marginBottom: 4 }}>解读暂不可用</div>
                      <div style={{ fontSize: 14, lineHeight: 1.7, color: 'var(--tx-2)' }}>{errorMsg}</div>
                      <button type="button" className="btn-secondary" style={{ marginTop: 10 }} disabled={busy} onClick={() => void stream(resultInput!, facts)}>重试</button>
                    </div>
                  </div>
                )}
                <p style={{ ...SMALL, margin: '12px 0 0' }}>解读由 DeepSeek 在上面这些事实之上写成。标了「未收录」「未经人工核对」的部分，请自行核对。</p>
              </div>

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button type="button" className="btn-secondary" onClick={another}>换个名字再解读</button>
                <button type="button" className="btn-secondary" onClick={goNaming} title={namingPageUrl(buildInput()) ? '带上这次的出生信息和父母信息去起名页' : '去起名页（没有带入的父母信息时需要在那里填写）'}>去起名页看看别的名字</button>
              </div>
              <p style={{ ...SMALL, textAlign: 'center', margin: 0 }}>
                分享链接里有名字和填写的出生信息；对方打开会重新生成，消耗对方自己的额度。「重新解读」会消耗一次你的额度。
              </p>
            </>
          )}
        </section>
      )}

      {/* ── 最近解读 ── */}
      {interpretHistory.entries.length > 0 && (
        <section aria-label="最近解读" style={card()}>
          <SectionTitle right={<button type="button" style={{ ...linkBtn, textDecoration: 'none', color: 'var(--tx-3)', fontSize: 13 }} onClick={interpretHistory.clear}>清空</button>}>
            最近解读（只存在本浏览器）
          </SectionTitle>
          <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
            {interpretHistory.entries.map(e => (
              <li key={e.id} style={{ borderTop: '1px solid var(--bdr)', padding: '8px 0', fontSize: 14, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', color: 'var(--tx-2)' }}>
                <button type="button" onClick={() => openHistory(e)} style={{ fontSize: 16, fontWeight: 600, color: 'var(--tx-0)', background: 'none', border: 'none', padding: '6px 0', cursor: 'pointer', fontFamily: 'inherit' }}>
                  {e.fullName}
                </button>
                {namingHistory.favoriteNames.includes(e.fullName) && <span aria-label="已收藏" style={{ color: 'var(--ac)' }}>★</span>}
                <span style={SMALL}>{birthBrief(e.input.birth)}</span>
                <span style={{ flex: 1 }} />
                <span style={SMALL}>{e.text ? '' : '未解读 · '}{new Date(e.savedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                <button type="button" style={{ ...linkBtn, textDecoration: 'none' }} onClick={() => openHistory(e)}>查看</button>
                <button type="button" style={{ ...linkBtn, textDecoration: 'none', color: 'var(--tx-3)' }} onClick={() => interpretHistory.remove(e.id)} aria-label={`删除 ${e.fullName} 的记录`}>删除</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
