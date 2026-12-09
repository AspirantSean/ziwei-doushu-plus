import type { Metadata } from 'next';
import Link from 'next/link';
import DreamReader from '@/components/jiemeng/DreamReader';
import { ChartNudge, JiemengTopbar, SourceNote } from './_shared';
import { CATEGORIES } from '@/lib/jiemeng/types';
import { ENTRIES, HOT_ENTRIES, categoryCounts, entriesIn, entryPath } from '@/lib/jiemeng/entries';
import { LINGSHU_DREAMS, SIX_DREAM_NAMES, ZHOULI_SIX_DREAMS } from '@/lib/jiemeng/data/ancient';
import { card, introText, mutedText, sectionHeading, sectionHeadingText } from '@/lib/jiemeng/styles';

export const metadata: Metadata = {
  title: '周公解梦：梦见蛇、掉牙、被追赶是什么意思 · 紫微命盘',
  description: `写下你做的梦，先看民间本《周公解梦》里的旧说，再由 AI 结合你的处境来解。${ENTRIES.length} 个常见梦象，按动物、人物、身体、生活等 ${CATEGORIES.length} 类整理，每个都附古籍原文。`,
  alternates: { canonical: '/jiemeng' },
};

/**
 * 周公解梦 · 总览页（静态生成）。
 * 上半是解梦流程（客户端组件），下半是给人和搜索引擎看的入口：常见梦象、分类、古人怎么解梦。
 */
export default function JiemengPage() {
  const counts = categoryCounts();
  const examples = HOT_ENTRIES.slice(0, 8);

  return (
    <>
      <JiemengTopbar />
      <main style={{ maxWidth: 1100, margin: '0 auto', padding: '32px 24px 80px' }}>
        <div style={{ textAlign: 'center', marginBottom: 36 }}>
          <div aria-hidden="true" style={{ fontSize: 28, color: 'var(--ac)', opacity: 0.15, marginBottom: 12 }}>☯</div>
          <h1 style={{ fontSize: 22, fontWeight: 600, letterSpacing: '0.15em', color: 'var(--tx-0)', margin: 0, marginBottom: 8 }}>周公解梦</h1>
          <p style={{ ...introText, maxWidth: 640, marginLeft: 'auto', marginRight: 'auto' }}>
            梦见蛇、梦见掉牙、梦见已故亲人、梦见被追赶……写下你做的梦，程序先从民间本《周公解梦》里找出对应的梦象和旧说，
            再由 AI 结合你的处境来解，先传统后现代，两条线分开讲。
          </p>
        </div>

        <DreamReader />

        {/* ── 常见梦象 ── */}
        <section style={{ ...card, marginTop: 16 }} aria-labelledby="jiemeng-hot-title">
          <div style={sectionHeading}>
            <span aria-hidden="true" style={{ color: 'var(--ac)', opacity: 0.6 }}>◉</span>
            <h2 id="jiemeng-hot-title" style={sectionHeadingText}>常见梦象</h2>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {examples.map(entry => (
              <Link key={entry.name} href={entryPath(entry)} className="jiemeng-chip" style={{ padding: '6px 16px' }}>
                梦见{entry.name}
              </Link>
            ))}
          </div>
        </section>

        {/* ── 分类 ── */}
        <section style={{ ...card, marginTop: 16 }} aria-labelledby="jiemeng-cats-title">
          <div style={sectionHeading}>
            <span aria-hidden="true" style={{ color: 'var(--ac)', opacity: 0.6 }}>◉</span>
            <h2 id="jiemeng-cats-title" style={sectionHeadingText}>按分类查</h2>
          </div>
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
            {counts.filter(c => c.written > 0).map(c => {
              const names = entriesIn(c.key).slice(0, 5).map(e => `梦见${e.name}`);
              const more = entriesIn(c.key).length - names.length;
              return (
                <Link
                  key={c.key}
                  href={`/jiemeng/${c.slug}`}
                  style={{
                    display: 'block', padding: '14px 16px', borderRadius: 'var(--r-md)', textDecoration: 'none',
                    border: '1px solid var(--bdr)', background: 'var(--bg-1)', color: 'var(--tx-1)',
                    transition: 'border-color 0.15s, transform 0.15s',
                  }}
                  className="jiemeng-cat"
                >
                  <span style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ fontSize: 16, fontWeight: 600, color: 'var(--tx-0)' }}>{c.key}</span>
                    <span style={{ fontSize: 12, color: 'var(--tx-3)' }}>{c.written} 个梦象</span>
                  </span>
                  <span style={{ display: 'block', fontSize: 13, lineHeight: 1.6, color: 'var(--tx-2)', marginTop: 4 }}>
                    {names.join('、')}{more > 0 ? ` 等 ${entriesIn(c.key).length} 个` : ''}
                  </span>
                </Link>
              );
            })}
          </div>
        </section>

        {/* ── 古人怎么解梦 ── */}
        <section style={{ ...card, marginTop: 16 }} aria-labelledby="jiemeng-ancient-title">
          <div style={sectionHeading}>
            <span aria-hidden="true" style={{ color: 'var(--ac)', opacity: 0.6 }}>◉</span>
            <h2 id="jiemeng-ancient-title" style={sectionHeadingText}>古人怎么解梦</h2>
          </div>
          <div style={{ display: 'grid', gap: 24, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
            <div>
              <h3 style={{ fontSize: 15, fontWeight: 600, color: 'var(--tx-0)', margin: '0 0 8px' }}>
                {ZHOULI_SIX_DREAMS.book} · {ZHOULI_SIX_DREAMS.chapter}
              </h3>
              <p style={{ ...mutedText, margin: '0 0 8px' }}>最早的分类：把梦分成六类，由占梦官「以日月星辰占六梦之吉凶」。</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                {SIX_DREAM_NAMES.map(name => (
                  <span key={name} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 32, padding: '4px 12px', borderRadius: 'var(--r-pill)', border: '1px solid var(--bdr-med)', fontSize: 14, color: 'var(--tx-2)' }}>{name}</span>
                ))}
              </div>
              <blockquote style={{ margin: 0, paddingLeft: 12, borderLeft: '2px solid var(--bdr-med)', fontSize: 14, lineHeight: 1.9, color: 'var(--tx-1)' }}>
                {ZHOULI_SIX_DREAMS.text}
              </blockquote>
            </div>
            <div>
              <h3 style={{ fontSize: 15, fontWeight: 600, color: 'var(--tx-0)', margin: '0 0 8px' }}>
                {LINGSHU_DREAMS.book} · {LINGSHU_DREAMS.chapter}
              </h3>
              <p style={{ ...mutedText, margin: '0 0 12px' }}>中医古籍里谈梦最多的一篇：把梦和身体的盛衰联系起来。下面是节选。</p>
              <blockquote style={{ margin: 0, paddingLeft: 12, borderLeft: '2px solid var(--bdr-med)', fontSize: 14, lineHeight: 1.9, color: 'var(--tx-1)' }}>
                {LINGSHU_DREAMS.text}
              </blockquote>
            </div>
          </div>
          <p style={{ ...mutedText, marginTop: 16, marginBottom: 0 }}>
            以上两段原文属公有领域，据维基文库整理本。它们是旧时的说法，只作了解，不预示现实，也不作诊病之用。
          </p>
        </section>

        <SourceNote chapters />
        <ChartNudge />
      </main>
    </>
  );
}
