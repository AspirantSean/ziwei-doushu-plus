'use client';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import BirthForm, { type BirthFormState } from '@/components/BirthForm';
import NameCard from '@/components/qiming/NameCard';
import MethodNotes from '@/components/qiming/MethodNotes';
import NamingOptions, { DEFAULT_OPTIONS, type NamingOptions as Options } from '@/components/qiming/NamingOptions';
import { useTheme } from '@/components/ThemeProvider';
import SettingsPanel from '@/components/SettingsPanel';
import { useNamingHistory, type NamingHistoryEntry } from '@/lib/qiming/history';
import { namingRequestToParams, paramsToNamingRequest } from '@/lib/qiming/share';
import { exportFilename, exportSheets } from '@/lib/qiming/export';
import { buildXlsx, downloadBlob } from '@/lib/qiming/xlsx';
import { postStream, jsonHeaders } from '@/lib/ai/stream-client';
import type { NameCandidate, NamingRequest, NamingResult, NameTag } from '@/lib/qiming/types';

/**
 * 宝宝起名页。
 *
 * 流程：填父母双方信息 + 起名条件 → POST /api/qiming（非流式 JSON）→ 展示候选卡片。
 * 结果与收藏只存浏览器本地；网址带全部输入条件，链接打开 = 同样条件重新起。
 */
const TAG_GROUP: { tag: NameTag; title: string }[] = [
  { tag: 'boy', title: '男孩名' },
  { tag: 'girl', title: '女孩名' },
  { tag: 'neutral', title: '男女通用' },
];
const REL_LABEL: Record<string, string> = { 合: '相合', 冲: '相冲', 刑: '相刑', 害: '相害', 平: '无明显刑冲' };
const SHICHEN = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];

const isFormReady = (f: BirthFormState | null): boolean =>
  !!(f && f.year && f.month && f.day && f.gender && (f.unknownTime || (f.clockHour !== '' && f.clockMinute !== '')));

const card = (extra?: CSSProperties): CSSProperties => ({
  background: 'var(--bg-card)', border: '1px solid var(--bdr)', borderRadius: 'var(--r-lg)', padding: 20, ...extra,
});
const secondaryButton: CSSProperties = {
  padding: '10px 22px', borderRadius: 'var(--r-pill)', border: '1px solid var(--ac-bdr)',
  background: 'transparent', color: 'var(--ac)', fontSize: 13, cursor: 'pointer', whiteSpace: 'nowrap',
};
const linkButton: CSSProperties = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 12, color: 'var(--ac)' };
const sectionLabel: CSSProperties = { fontSize: 10, letterSpacing: '0.4em', color: 'var(--ac)', opacity: 0.7, display: 'block', marginBottom: 16 };

function optionsFromRequest(req: NamingRequest): Options {
  return {
    surname: req.surname, gender: req.gender, dueStart: req.dueStart ?? '', dueEnd: req.dueEnd ?? '',
    avoidChars: req.avoidChars, avoidHomophone: req.avoidHomophone, generationChar: req.generationChar,
    siblingNames: req.siblingNames, styles: req.styles, nameLength: req.nameLength, useWuge: req.useWuge,
  };
}

function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
      <span style={{ fontSize: 11, letterSpacing: '0.3em', color: 'var(--tx-3)' }}>{children}</span>
      {right}
    </div>
  );
}

export default function QimingPage() {
  const router = useRouter();
  const { theme } = useTheme();
  const history = useNamingHistory();
  const resultsRef = useRef<HTMLDivElement>(null);

  const [mounted, setMounted] = useState(false);
  const [initialA, setInitialA] = useState<Partial<BirthFormState> | undefined>();
  const [initialB, setInitialB] = useState<Partial<BirthFormState> | undefined>();
  const [formVersion, setFormVersion] = useState(0);
  const [formA, setFormA] = useState<BirthFormState | null>(null);
  const [formB, setFormB] = useState<BirthFormState | null>(null);
  const [options, setOptions] = useState<Options>(DEFAULT_OPTIONS);
  const [result, setResult] = useState<NamingResult | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [exclude, setExclude] = useState<string[]>([]);
  const excludeRef = useRef<string[]>([]);
  const { save } = history;

  // 挂载后再读网址参数，避免服务端渲染与浏览器首次渲染不一致
  useEffect(() => {
    const req = typeof window === 'undefined' ? null : paramsToNamingRequest(new URLSearchParams(window.location.search));
    if (req) {
      setInitialA(req.father);
      setInitialB(req.mother);
      setOptions(optionsFromRequest(req));
    }
    setMounted(true);
  }, []);

  // 条件一变，「换一批」的排除名单就重新算
  const conditionsKey = useMemo(
    () => JSON.stringify({ a: isFormReady(formA) ? formA : null, b: isFormReady(formB) ? formB : null, o: options }),
    [formA, formB, options],
  );
  useEffect(() => {
    excludeRef.current = [];
    setExclude([]);
  }, [conditionsKey]);

  const buildRequest = useCallback((batch: 'first' | 'next'): NamingRequest | string => {
    if (!isFormReady(formA) || !isFormReady(formB)) return '请先填写父母双方完整的出生信息';
    const surname = options.surname.trim() || Array.from(formA!.name.trim())[0] || '';
    if (!surname) return '请填写姓氏，或先在爸爸的姓名里填上姓名';
    return {
      father: formA!, mother: formB!, surname,
      gender: options.gender,
      dueStart: options.dueStart || undefined,
      dueEnd: options.dueEnd || undefined,
      avoidChars: options.avoidChars,
      avoidHomophone: options.avoidHomophone,
      generationChar: options.generationChar,
      siblingNames: options.siblingNames,
      styles: options.styles,
      nameLength: options.nameLength,
      useWuge: options.useWuge,
      exclude: batch === 'next' ? excludeRef.current : [],
    };
  }, [formA, formB, options]);

  const runNaming = useCallback(async (batch: 'first' | 'next') => {
    setFormError(null);
    setError(null);
    const request = buildRequest(batch);
    if (typeof request === 'string') { setFormError(request); return; }
    setLoading(true);
    try {
      const res = await fetch('/api/qiming', {
        method: 'POST',
        headers: jsonHeaders(),
        body: JSON.stringify(request),
      });
      const data = (await res.json().catch(() => null)) as (NamingResult & { error?: string }) | null;
      if (!res.ok || !data || !Array.isArray(data.candidates)) {
        throw new Error(data?.error || `请求失败（HTTP ${res.status}）`);
      }
      setResult(data);
      setShowAll(false);
      excludeRef.current = [...excludeRef.current, ...data.candidates.map(c => c.name)];
      setExclude(excludeRef.current);
      if (batch === 'first') {
        window.history.replaceState(null, '', `/qiming?${namingRequestToParams({ ...request, exclude: [] }).toString()}`);
      }
      setCurrentId(save({ ...request, exclude: [] }, data));
      setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    } catch (e) {
      setError(e instanceof Error ? e.message : '起名失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  }, [buildRequest, save]);

  /**
   * 解读一个名字：POST /api/qiming/explain（流式），逐段回调。
   * 解析按行缓冲，一个网络 chunk 里的半行留到下一个 chunk 再解析。
   */
  /** 解读一个名字：POST /api/qiming/explain（流式），逐段回调。解析与错误识别见 stream-client */
  const explainName = useCallback(async (
    request: NamingRequest,
    cand: NameCandidate,
    cb: { onDelta: (t: string) => void; onDone: (full: string) => void; onError: (m: string) => void },
  ) => {
    await postStream('/api/qiming/explain', { request, name: cand.name, meaning: cand.meaning, tag: cand.tag }, cb);
  }, []);

  /** 把收藏的名字导出成 Excel（全局收藏，跨批次） */
  const exportFavorites = async () => {
    if (!history.favorites.length) return;
    setExporting(true);
    try {
      const bytes = await buildXlsx(exportSheets({ favorites: history.favorites, entries: history.entries }));
      downloadBlob(bytes, exportFilename(history.favorites));
    } catch (e) {
      console.error('[qiming export]', e);
      setError('导出失败：' + (e instanceof Error ? e.message : '浏览器不支持'));
    } finally {
      setExporting(false);
    }
  };

  const copyAll = async () => {    if (!result) return;
    const lines = result.candidates.map(c =>
      `${c.fullName}（${c.pinyin}）—— ${c.meaning}${c.source ? `　出处：${c.source.collection}·${c.source.title}「${c.source.text}」` : ''}`);
    try { await navigator.clipboard.writeText(lines.join('\n')); } catch { /* 剪贴板不可用时忽略 */ }
  };

  const viewEntry = (entry: NamingHistoryEntry) => {
    setResult(entry.result);
    setCurrentId(entry.id);
    setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  /** 把一条历史记录的条件还原到表单：换一个挂载键让表单组件重新读取初值 */
  const restoreEntry = (entry: NamingHistoryEntry) => {
    setInitialA(entry.request.father);
    setInitialB(entry.request.mother);
    setOptions(optionsFromRequest(entry.request));
    setFormVersion(v => v + 1);
    setResult(null);
    setCurrentId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  /** 收藏是全局的，换一批后仍在 */
  const favorites = history.favoriteNames;
  /** 当前结果对应的起名请求（解读接口要用它重算上下文） */
  const currentRequest = history.entries.find(e => e.id === currentId)?.request;
  // 性别未知时结果带 boy / girl / neutral 标签，分组展示；否则一列到底
  const grouped = !!result && result.candidates.some(c => c.tag !== 'neutral') && result.candidates.some(c => c.tag === 'neutral');
  // 候选默认只展开前 5 个，其余折叠（Q4）；点「展开全部」看剩下的
  const [showAll, setShowAll] = useState(false);
  const groupsFull = result && grouped
    ? TAG_GROUP.map(g => ({ ...g, list: result.candidates.filter(c => c.tag === g.tag) })).filter(g => g.list.length)
    : [{ tag: 'neutral' as NameTag, title: '', list: result?.candidates ?? [] }];
  const hiddenCount = result ? result.candidates.length - Math.min(result.candidates.length, 5) : 0;
  const groups = showAll ? groupsFull : groupsFull.map(g => ({ ...g, list: g.list.slice(0, 5) }));
  const ctx = result?.context;

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-0)' }}>
      <header style={{
        position: 'sticky', top: 0, zIndex: 50,
        background: theme === 'dark' ? 'rgba(2,8,16,0.88)' : 'rgba(250,245,235,0.92)',
        backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)',
        borderBottom: '1px solid var(--bdr)',
        display: 'flex', alignItems: 'center', padding: '0 24px', height: 52, gap: 16,
      }}>
        <button onClick={() => router.push('/')} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 13, color: 'var(--tx-3)', background: 'none', border: 'none', cursor: 'pointer' }}>
          <span style={{ fontSize: 16 }}>‹</span><span>返回</span>
        </button>
        <div style={{ width: 1, height: 20, background: 'var(--bdr-med)' }} />
        <span style={{ fontSize: 12, color: 'var(--ac)', letterSpacing: '0.2em' }}>宝宝起名</span>
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: 11, color: 'var(--tx-3)' }}>录父母信息 · 得候选好名</span>
        <SettingsPanel />
      </header>

      <div style={{ maxWidth: 1100, margin: '0 auto', padding: '32px 24px 80px' }}>
        <div style={{ textAlign: 'center', marginBottom: 36 }}>
          <div style={{ fontSize: 28, color: 'var(--ac)', opacity: 0.15, marginBottom: 12 }}>✦</div>
          <h1 style={{ fontSize: 22, fontWeight: 600, letterSpacing: '0.15em', color: 'var(--tx-0)', marginBottom: 8 }}>宝宝起名</h1>
          <p style={{ fontSize: 13, color: 'var(--tx-3)', lineHeight: 1.6 }}>
            填写父母双方信息与起名条件，AI 取意、程序校验，给出经得起核对的候选名字
          </p>
        </div>

        {/* 父母信息 */}
        <div className="grid grid-cols-1 md:grid-cols-2" style={{ gap: 20, marginBottom: 20 }}>
          {mounted && (
            <>
              <div style={card()}>
                <span style={sectionLabel}>爸爸</span>
                <BirthForm key={`a-${formVersion}`} hideSubmit onSubmit={() => {}} onFormSave={setFormA} initialData={initialA} />
              </div>
              <div style={card()}>
                <span style={sectionLabel}>妈妈</span>
                <BirthForm key={`b-${formVersion}`} hideSubmit onSubmit={() => {}} onFormSave={setFormB} initialData={initialB} />
              </div>
            </>
          )}
        </div>

        {/* 起名条件 */}
        {mounted && (
          <div style={card({ marginBottom: 20 })}>
            <span style={sectionLabel}>起名条件</span>
            <NamingOptions value={options} onChange={setOptions} />
          </div>
        )}

        {/* 操作 */}
        <div style={{ textAlign: 'center', margin: '8px 0 36px' }}>
          {formError && <div style={{ fontSize: 12, color: '#c0392b', marginBottom: 12 }}>{formError}</div>}
          <button
            type="button"
            onClick={() => runNaming('first')}
            disabled={loading}
            style={{
              padding: '14px 40px', borderRadius: 'var(--r-pill)', border: 'none',
              background: 'linear-gradient(135deg, #9a6210, #c88020)', color: '#fff8e8', fontSize: 14, fontWeight: 600,
              letterSpacing: '0.15em', boxShadow: '0 4px 16px rgba(140,100,20,0.25)',
              cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.6 : 1,
            }}
          >
            {loading ? '正在推演…' : '开始起名'}
          </button>
          <div style={{ fontSize: 11, color: 'var(--tx-3)', marginTop: 10 }}>
            AI 提名后，程序会逐个校验字库、生肖字根、谐音、五格等条件，通常需要 20–60 秒
          </div>
        </div>

        {error && (
          <div style={{ ...card(), borderColor: 'rgba(192,57,43,0.4)', marginBottom: 20, color: '#c0392b', fontSize: 13, lineHeight: 1.7 }}>
            {error}
          </div>
        )}

        {/* 已收藏：全局的，跨批次始终可见 */}
        {history.favorites.length > 0 && (
          <div style={{ marginBottom: 24 }}>
            <SectionTitle right={<button type="button" style={{ ...secondaryButton, padding: '6px 14px', fontSize: 12 }} onClick={() => exportFavorites()} disabled={exporting}>{exporting ? '正在生成…' : '导出收藏'}</button>}>
              已收藏 · {history.favorites.length} 个
            </SectionTitle>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3" style={{ gap: 14 }}>
              {history.favorites.map(f => (
                <NameCard
                  key={f.fullName}
                  candidate={f.candidate}
                  favorite
                  onToggleFavorite={() => history.toggleFavorite(f.candidate, f.request)}
                  onExplain={(cand, cb) => explainName(f.request, cand, {
                    onDelta: cb.onDelta,
                    onDone: full => { cb.onDone(full); },
                    onError: cb.onError,
                  })}
                />
              ))}
            </div>
          </div>
        )}

        {/* 结果 */}
        <div ref={resultsRef} style={{ marginBottom: 32 }}>
          {loading && !result && (
            <div style={{ ...card(), textAlign: 'center', padding: '48px 20px', color: 'var(--tx-3)', fontSize: 13 }}>
              <div style={{
                width: 14, height: 14, border: '2px solid var(--bdr-med)', borderTopColor: 'var(--ac)',
                borderRadius: '50%', margin: '0 auto 12px', animation: 'spin 0.8s linear infinite',
              }} />
              正在取名并逐个校验…
            </div>
          )}

          {result && ctx && (
            <>
              <div style={{ ...card(), marginBottom: 16 }}>
                <SectionTitle>起名背景</SectionTitle>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px 16px', fontSize: 12, color: 'var(--tx-2)', lineHeight: 1.7 }}>
                  <div>
                    宝宝生肖：<b style={{ color: 'var(--tx-0)' }}>{ctx.zodiacs.length ? ctx.zodiacs.join(' / ') : '未填预产期范围'}</b>
                    {ctx.zodiacs.length > 0 && <span style={{ color: 'var(--tx-3)' }}>（按预产期范围推算）</span>}
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    {ctx.bazi ? (
                      <>
                        <span style={{ color: 'var(--tx-3)' }}>喜用神参考（按范围内每天 × 十二时辰逐个估算）：</span>
                        <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap', marginTop: 6, verticalAlign: 'top' }}>
                          {ctx.bazi.byShichen.map((row, h) => {
                            const t = row[0];
                            if (!t) return null;
                            return (
                              <span key={h} style={{ fontSize: 11, padding: '2px 8px', borderRadius: 'var(--r-pill)', background: 'var(--bg-2)', color: 'var(--tx-2)' }}>
                                {SHICHEN[h]}时 <b style={{ color: 'var(--tx-0)' }}>{t.wx}</b>
                              </span>
                            );
                          })}
                        </span>
                        <span style={{ color: 'var(--tx-3)' }}>（简化扶抑法，时柱按时干时支全算；出生后需按实际时辰复核）</span>
                      </>
                    ) : '喜用神参考：未填预产期范围，未计八字'}
                  </div>
                  {ctx.parents.map(p => (
                    <div key={p.parent}>
                      {p.parent}属{p.zodiac ?? '—'}，与宝宝：<span style={{ color: p.label === '冲' || p.label === '刑' || p.label === '害' ? '#c0392b' : p.label === '合' ? 'var(--ac)' : 'var(--tx-2)' }}>{REL_LABEL[p.label]}</span>
                    </div>
                  ))}
                </div>
                {result.parentsNote && (
                  <p style={{ fontSize: 13, color: 'var(--tx-2)', lineHeight: 1.8, marginTop: 12, marginBottom: 0 }}>从父母命盘看：{result.parentsNote}</p>
                )}
                {result.note && <p style={{ fontSize: 12, color: 'var(--ac-dim)', marginTop: 8, marginBottom: 0 }}>{result.note}</p>}
                <p style={{ fontSize: 11, color: 'var(--tx-3)', marginTop: 8, marginBottom: 0 }}>谐音无法穷举，定名前请把姓名连着多读几遍。</p>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
                <span style={{ fontSize: 11, letterSpacing: '0.3em', color: 'var(--tx-3)', display: 'flex', alignItems: 'center', gap: 10 }}>
                  候选名字 · {result.candidates.length} 个
                  {!showAll && hiddenCount > 0 && (
                    <button type="button" onClick={() => setShowAll(true)} style={{ ...linkButton, letterSpacing: '0.05em', fontSize: 11 }}>
                      还有 {hiddenCount} 个，展开 ▾
                    </button>
                  )}
                  {showAll && hiddenCount > 0 && (
                    <button type="button" onClick={() => setShowAll(false)} style={{ ...linkButton, letterSpacing: '0.05em', fontSize: 11 }}>
                      收起 ▴
                    </button>
                  )}
                </span>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" style={secondaryButton} onClick={copyAll}>复制全部候选</button>
                  <button
                    type="button"
                    style={{ ...secondaryButton, opacity: favorites.length && !exporting ? 1 : 0.5 }}
                    onClick={() => exportFavorites()}
                    disabled={!favorites.length || exporting}
                    title={favorites.length ? '把收藏的名字导出成 Excel（含逐字详情、最宜时辰、已生成的解读）' : '先点名字旁的 ☆ 收藏，再导出'}
                  >
                    {exporting ? '正在生成…' : `导出收藏（${favorites.length}）`}
                  </button>
                  <button type="button" style={{ ...secondaryButton, opacity: loading ? 0.5 : 1 }} onClick={() => runNaming('next')} disabled={loading}>
                    {loading ? '正在推演…' : `换一批${exclude.length ? `（已排除 ${exclude.length} 个）` : ''}`}
                  </button>
                </div>
              </div>

              {groups.map(g => (
                <div key={g.title || 'all'} style={{ marginBottom: 18 }}>
                  {g.title && <div style={{ fontSize: 12, color: 'var(--ac)', letterSpacing: '0.2em', margin: '6px 0 10px' }}>{g.title} · {g.list.length}</div>}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3" style={{ gap: 14 }}>
                    {g.list.map(c => (
                      <NameCard
                        key={c.fullName}
                        candidate={c}
                        favorite={favorites.includes(c.fullName)}
                        onToggleFavorite={() => currentRequest && history.toggleFavorite(c, currentRequest)}
                        onExplain={currentRequest ? (cand, cb) => explainName(currentRequest, cand, {
                          onDelta: cb.onDelta,
                          onDone: full => { cb.onDone(full); if (currentId) history.saveExplain(currentId, cand.fullName, full); },
                          onError: cb.onError,
                        }) : undefined}
                        savedExplain={history.entries.find(e => e.id === currentId)?.explains?.[c.fullName]}
                      />
                    ))}
                  </div>
                </div>
              ))}            </>
          )}
        </div>

        {/* 最近起名 */}
        {history.entries.length > 0 && (
          <div style={{ ...card(), marginBottom: 20 }}>
            <SectionTitle right={<button type="button" style={{ ...linkButton, fontSize: 11, color: 'var(--tx-3)' }} onClick={history.clear}>清空</button>}>最近起名（只存在本浏览器）</SectionTitle>
            {history.entries.map(e => (
              <div key={e.id} style={{ borderTop: '1px solid var(--bdr)', padding: '10px 0', fontSize: 12, color: 'var(--tx-2)' }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ color: 'var(--tx-3)' }}>{new Date(e.savedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                  <span>姓 {e.request.surname}</span>
                  <span>{e.request.gender === 'unknown' ? '性别未知' : e.request.gender === 'boy' ? '男孩' : '女孩'}</span>
                  <span style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {e.result.candidates.slice(0, 8).map(c => {
                      const fav = history.favoriteNames.includes(c.fullName);
                      return (
                        <span key={c.fullName} style={{ fontSize: 11, padding: '1px 7px', borderRadius: 'var(--r-pill)', background: fav ? 'var(--ac-bg)' : 'var(--bg-2)', color: fav ? 'var(--ac)' : 'var(--tx-2)' }}>
                          {fav ? '★ ' : ''}{c.fullName}
                        </span>
                      );
                    })}
                    {e.result.candidates.length > 8 && <span style={{ color: 'var(--tx-3)' }}>+{e.result.candidates.length - 8}</span>}
                  </span>
                  <span style={{ flex: 1 }} />
                  <button type="button" style={linkButton} onClick={() => viewEntry(e)}>查看</button>
                  <button type="button" style={linkButton} onClick={() => restoreEntry(e)}>按此条件重新起</button>
                  <button type="button" style={{ ...linkButton, color: 'var(--tx-3)' }} onClick={() => history.remove(e.id)}>删除</button>
                </div>
              </div>
            ))}
          </div>
        )}

        <MethodNotes />
      </div>
    </div>
  );
}
