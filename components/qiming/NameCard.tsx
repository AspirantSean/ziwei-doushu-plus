'use client';
import { useState, useRef, useEffect, type CSSProperties } from 'react';
import type { NameCandidate, NameTag } from '@/lib/qiming/types';

const TAG_LABEL: Record<NameTag, string> = { boy: '男孩名', girl: '女孩名', neutral: '男女通用' };
const DIMENSION_LABEL: Record<string, string> = {
  source: '出处', phonetics: '音律', zodiac: '生肖', bazi: '八字', shape: '字形',
};
const VERDICT_COLOR: Record<string, string> = { 宜: 'var(--ac)', 忌: 'var(--sihua-ji)', 参半: 'var(--tx-2)', 平: 'var(--tx-3)', 本命: 'var(--tx-3)' };
const SHICHEN = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];

/**
 * 把时辰编号写成给人看的文字。
 * 超过一半时辰并列时，改说「除 X 外均可」——一长串十个时辰对父母没有信息量；
 * 否则把连续的时段合并（子时–卯时），不连续的用顿号隔开。
 */
function shichenText(hours: number[]): string {
  if (!hours.length) return '';
  const sorted = hours.slice().sort((a, b) => a - b);
  if (sorted.length > 6) {
    const rest = SHICHEN.map((_, h) => h).filter(h => !sorted.includes(h));
    return `除${shichenText(rest)}外均可`;
  }
  const runs: [number, number][] = [];
  for (const h of sorted) {
    const last = runs[runs.length - 1];
    if (last && h === last[1] + 1) last[1] = h;
    else runs.push([h, h]);
  }
  return runs.map(([a, b]) => (a === b ? `${SHICHEN[a]}时` : `${SHICHEN[a]}时–${SHICHEN[b]}时`)).join('、');
}

interface Props {
  candidate: NameCandidate;
  favorite: boolean;
  onToggleFavorite: () => void;
  /** 请求解读分析；返回后卡片内展开并流式显示 */
  onExplain?: (candidate: NameCandidate, callbacks: { onDelta: (text: string) => void; onDone: (text: string) => void; onError: (msg: string) => void }) => void;
  /** 之前已生成并存下的解读正文；有则默认展开 */
  savedExplain?: string;
}

const pct = (n: number | null) => (n === null ? '—' : n >= 85 ? '优' : n >= 65 ? '良' : n >= 45 ? '中' : '弱');

const pillStyle = (tone: string = 'var(--tx-2)', bg: string = 'var(--bg-2)'): CSSProperties => ({
  fontSize: 13, padding: '2px 8px', borderRadius: 'var(--r-pill)', color: tone, background: bg, whiteSpace: 'nowrap',
});

/** 卡片上的动作按钮（复制 / 解读分析）：与 .btn-secondary 同一外观，44px 高，手机上够点 */
const actionBtn = (tone: string = 'var(--ac)', bg: string = 'transparent'): CSSProperties => ({
  fontSize: 14, fontWeight: 500, lineHeight: 1.3, minHeight: 44, padding: '8px 16px', borderRadius: 'var(--r-pill)',
  color: tone, background: bg, border: `1px solid ${tone}`, whiteSpace: 'nowrap', cursor: 'pointer', fontFamily: 'inherit',
});

/** 小标签。文字是必填 prop，避免写出没有内容的标签 */
function Pill({ text, tone, bg }: { text: string; tone?: string; bg?: string }) {
  return <span style={pillStyle(tone, bg)}>{text}</span>;
}

/** 与 InsightPanel 的 AiContent 一致：只认整行 **【标题】** 与行内 **加粗** */
function AiContent({ text, streaming }: { text: string; streaming?: boolean }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {text.split('\n').map((line, i) => {
        const section = line.match(/^\*\*【(.+?)】\*\*$/);
        if (section) {
          return (
            <div key={i} style={{ paddingTop: i === 0 ? 0 : 12, paddingBottom: 4 }}>
              <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--ac)', letterSpacing: '0.04em' }}>【{section[1]}】</span>
            </div>
          );
        }
        if (line.trim() === '') return <div key={i} style={{ height: 4 }} />;
        const parts = line.split(/\*\*(.+?)\*\*/);
        return (
          <div key={i} style={{ fontSize: 15, lineHeight: 1.8, color: 'var(--tx-1)' }}>
            {parts.map((part, j) => j % 2 === 0 ? part : <strong key={j} style={{ fontWeight: 600, color: 'var(--tx-0)' }}>{part}</strong>)}
          </div>
        );
      })}
      {streaming && (
        <span style={{ display: 'inline-block', width: 7, height: 13, background: 'var(--ac)', opacity: 0.6, borderRadius: 2, animation: 'pulse 1s ease-in-out infinite', verticalAlign: 'middle', marginLeft: 2 }} />
      )}
    </div>
  );
}

export default function NameCard({ candidate: c, favorite, onToggleFavorite, onExplain, savedExplain }: Props) {
  const [open, setOpen] = useState(false);
  // 解读状态：undefined 未请求；'loading' 请求中；'done' 完成；'error' 出错。已有存下的解读则直接是完成态
  const [explain, setExplain] = useState<{ status: 'loading' | 'done' | 'error'; text: string; error?: string } | undefined>(
    () => (savedExplain ? { status: 'done', text: savedExplain } : undefined),
  );
  const explainRef = useRef<HTMLDivElement>(null);

  const copy = async () => {
    const lines = [`${c.fullName}（${c.pinyin}）`, c.meaning];
    if (c.source) lines.push(`出处：${c.source.collection}·${c.source.title}${c.source.author ? `·${c.source.author}` : ''}「${c.source.text}」`);
    try { await navigator.clipboard.writeText(lines.join('\n')); } catch { /* 剪贴板不可用时忽略 */ }
  };

  const startExplain = () => {
    if (!onExplain || explain?.status === 'loading') return;
    setOpen(false);
    setExplain({ status: 'loading', text: '' });
    onExplain(c, {
      onDelta: text => setExplain(prev => (prev ? { ...prev, text: prev.text + text } : prev)),
      onDone: text => setExplain(prev => (prev ? { ...prev, status: 'done', text } : prev)),
      onError: msg => setExplain({ status: 'error', text: '', error: msg }),
    });
  };

  // 解读区出现时滚到可见
  useEffect(() => {
    if (explain && explain.status === 'loading') explainRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [explain?.status]);

  return (
    <div style={{
      background: 'var(--bg-card)', border: '1px solid var(--bdr)', borderRadius: 'var(--r-lg)',
      padding: 18, display: 'flex', flexDirection: 'column', gap: 10,
    }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 26, fontWeight: 600, color: 'var(--tx-0)', letterSpacing: '0.08em', lineHeight: 1.2 }}>
            {c.fullName}
          </div>
          <div style={{ fontSize: 14, color: 'var(--tx-3)', marginTop: 2 }}>{c.pinyin}</div>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={onToggleFavorite}
            aria-label={favorite ? `取消收藏 ${c.fullName}` : `收藏 ${c.fullName}`}
            title={favorite ? '取消收藏' : '收藏'}
            style={{ fontSize: 22, lineHeight: 1, cursor: 'pointer', background: 'none', border: '1px solid transparent', color: favorite ? 'var(--ac)' : 'var(--tx-2)', width: 44, height: 44, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 'var(--r-pill)', padding: 0 }}
          >
            {favorite ? '★' : '☆'}
          </button>
          <button type="button" onClick={copy} style={actionBtn()}>复制</button>
          {onExplain && (
            <button
              type="button"
              onClick={startExplain}
              disabled={explain?.status === 'loading'}
              style={actionBtn('var(--ac)', explain ? 'var(--ac-bg)' : 'transparent')}
            >
              {explain?.status === 'loading' ? '解读中…' : explain?.status === 'done' ? '重新解读' : '解读分析'}
            </button>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ color: 'var(--ac)', fontSize: 14, letterSpacing: 2 }} aria-label={`${c.stars} 星`}>{'★'.repeat(c.stars)}{'☆'.repeat(5 - c.stars)}</span>
        <Pill text={TAG_LABEL[c.tag]} />
      </div>

      <div style={{ fontSize: 15, color: 'var(--tx-1)', lineHeight: 1.75 }}>{c.meaning}</div>

      {/* 最宜的出生时辰：按「日 × 时辰」逐个推算范围内的喜用神，反查这个名字最配哪个时辰 */}
      {c.bestHours && (
        <div style={{ fontSize: 14, lineHeight: 1.7, color: 'var(--tx-2)', display: 'flex', gap: 6, alignItems: 'baseline' }}>
          <span style={{ color: 'var(--tx-3)', flexShrink: 0 }}>最宜时辰</span>
          {c.bestHours.hours.length ? (
            <span>
              <span style={{ color: 'var(--ac)', fontWeight: 600 }}>{shichenText(c.bestHours.hours)}</span>
              {c.bestHours.second.length > 0 && (
                <span style={{ color: 'var(--tx-3)' }}>　次宜 {shichenText(c.bestHours.second)}</span>
              )}
            </span>
          ) : (
            <span style={{ color: 'var(--tx-3)' }}>各时辰差别不大</span>
          )}
        </div>
      )}

      {c.source && (
        <div style={{ fontSize: 14, color: 'var(--tx-2)', lineHeight: 1.7, borderLeft: '2px solid var(--ac)', paddingLeft: 10 }}>
          {c.source.collection}·{c.source.title}{c.source.author ? `·${c.source.author}` : ''}：「{c.source.text}」
          <span style={{ marginLeft: 6, color: 'var(--tx-3)' }}>{c.source.match === 'contiguous' ? '名字连着出自此句' : '名字各字均见于此句'}</span>
        </div>
      )}

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {(['source', 'phonetics', 'zodiac', 'bazi', 'shape'] as const).map(k => {
          const v = c.scores[k];
          if (v === null) return null;
          const tone = v >= 85 ? 'var(--ac)' : v >= 65 ? 'var(--tx-2)' : 'var(--tx-3)';
          return <Pill key={k} text={`${DIMENSION_LABEL[k]} ${pct(v)}`} tone={tone} />;
        })}
        {c.wuge && <Pill text={c.wuge.ok ? '五格 吉' : '五格 不吉'} tone={c.wuge.ok ? 'var(--ac)' : 'var(--sihua-ji)'} />}
      </div>

      {c.notes.length > 0 && (
        <div style={{ fontSize: 14, color: 'var(--tx-2)', lineHeight: 1.65 }}>
          {c.notes.map((n, i) => <div key={i}>· {n}</div>)}
        </div>
      )}

      {/* 解读分析区 */}
      {explain && (
        <div ref={explainRef} style={{ borderTop: '1px solid var(--bdr)', paddingTop: 14, marginTop: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ fontSize: 13, letterSpacing: '0.2em', color: 'var(--tx-3)' }}>解读分析</span>
            <button type="button" onClick={() => setExplain(undefined)} style={{ background: 'none', border: 'none', padding: 10, margin: -10, cursor: 'pointer', fontSize: 14, fontFamily: 'inherit', color: 'var(--ac)' }}>收起</button>
          </div>
          {explain.status === 'error' ? (
            <div style={{ fontSize: 14, color: 'var(--sihua-ji)', lineHeight: 1.7 }}>{explain.error}</div>
          ) : (
            <AiContent text={explain.text} streaming={explain.status === 'loading'} />
          )}
        </div>
      )}

      {!explain && (
        <button type="button" onClick={() => setOpen(o => !o)} style={{ alignSelf: 'flex-start', background: 'none', border: 'none', minHeight: 36, padding: '6px 0', cursor: 'pointer', fontSize: 14, fontFamily: 'inherit', color: 'var(--ac)' }}>
          {open ? '收起逐字说明 ▴' : '逐字说明 ▾'}
        </button>
      )}

      {open && !explain && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, borderTop: '1px solid var(--bdr)', paddingTop: 12 }}>
          {c.chars.map(ch => (
            <div key={ch.char} style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: 12 }}>
              <div style={{ fontSize: 28, color: 'var(--tx-0)', fontWeight: 600 }}>{ch.char}</div>
              <div style={{ fontSize: 14, color: 'var(--tx-2)', lineHeight: 1.8 }}>
                <div>读音 {ch.pinyin}{ch.isPolyphonic ? '（多音字）' : ''}　五行 {ch.wx}　部首 {ch.rad}　{ch.st || '结构未收录'}</div>
                <div>康熙笔画 {ch.kx}　简体笔画 {ch.bs}{c.wuge ? '' : '（五格未开启，仅作参考）'}</div>
                {ch.def && <div style={{ color: 'var(--tx-3)' }}>释义：{ch.def}</div>}
                {ch.zodiac.map(z => (
                  <div key={z.zodiac} style={{ color: 'var(--tx-3)' }}>
                    属{z.zodiac}：
                    <span style={{ color: VERDICT_COLOR[z.verdict] || 'var(--tx-2)' }}>{z.verdict}</span>
                    {z.reasons.length > 0 && <span>　{z.reasons.join('；')}</span>}
                  </div>
                ))}
              </div>
            </div>
          ))}
          {c.wuge && (
            <div style={{ fontSize: 14, color: 'var(--tx-2)', lineHeight: 1.8 }}>
              五格：天格 {c.wuge.grids.tian}（{c.wuge.levels.tian}）　人格 {c.wuge.grids.ren}（{c.wuge.levels.ren}）　地格 {c.wuge.grids.di}（{c.wuge.levels.di}）　外格 {c.wuge.grids.wai}（{c.wuge.levels.wai}）　总格 {c.wuge.grids.zong}（{c.wuge.levels.zong}）　三才 {c.wuge.sancai.combo}（{c.wuge.sancai.level}）
            </div>
          )}
        </div>
      )}
    </div>
  );
}
