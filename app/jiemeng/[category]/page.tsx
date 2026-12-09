import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChartNudge, JiemengTopbar, SourceNote } from '../_shared';
import { CATEGORIES, isCategorySlug } from '@/lib/jiemeng/types';
import { entriesIn, entryPath, summaryLead } from '@/lib/jiemeng/entries';
import { card, introText, mutedText, sectionHeading, sectionHeadingText } from '@/lib/jiemeng/styles';

/** 只为已经有词条的分类生成页面 */
export function generateStaticParams() {
  return CATEGORIES.filter(c => entriesIn(c.key).length > 0).map(c => ({ category: c.slug }));
}

/** 清单以外的地址一律 404 */
export const dynamicParams = false;

interface Props {
  params: Promise<{ category: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { category: slug } = await params;
  const key = isCategorySlug(slug);
  if (!key) return {};
  const list = entriesIn(key);
  return {
    title: `周公解梦：${key}类梦象大全（${list.length} 个） · 紫微命盘`,
    description: `${list.slice(0, 10).map(e => `梦见${e.name}`).join('、')}……${key}类共 ${list.length} 个梦象，每个都附民间本《周公解梦》的古籍原文和本站整理的白话。`,
    alternates: { canonical: `/jiemeng/${slug}` },
  };
}

/** 周公解梦 · 分类页（静态生成） */
export default async function CategoryPage({ params }: Props) {
  const { category: slug } = await params;
  const key = isCategorySlug(slug);
  const list = key ? entriesIn(key) : [];
  if (!key || list.length === 0) notFound();

  return (
    <>
      <JiemengTopbar crumb={key} />
      <main style={{ maxWidth: 900, margin: '0 auto', padding: '32px 24px 80px' }}>
        <div style={{ marginBottom: 28 }}>
          <h1 style={{ fontSize: 22, fontWeight: 600, letterSpacing: '0.12em', color: 'var(--tx-0)', margin: 0, marginBottom: 8 }}>
            {key}类梦象
          </h1>
          <p style={introText}>
            共 {list.length} 个，常见的排前面。点进去看民间本《周公解梦》里的旧说和本站整理的白话。
          </p>
        </div>

        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {list.map(entry => (
            <li key={entry.name}>
              <Link
                href={entryPath(entry)}
                className="jiemeng-cat"
                style={{
                  display: 'block', padding: '16px 18px', borderRadius: 'var(--r-md)', textDecoration: 'none',
                  border: '1px solid var(--bdr)', background: 'var(--bg-card)', color: 'var(--tx-1)',
                  transition: 'border-color 0.15s, transform 0.15s',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 16, fontWeight: 600, color: 'var(--tx-0)' }}>梦见{entry.name}</span>
                  <span style={{ fontSize: 12, color: 'var(--tx-3)' }}>
                    {entry.classical.length > 0 ? `古籍原文 ${entry.classical.length} 条` : '书里没有对应的句子'}
                  </span>
                </span>
                <span style={{ display: 'block', fontSize: 14, lineHeight: 1.7, color: 'var(--tx-2)', marginTop: 4 }}>
                  {summaryLead(entry.summary)}
                </span>
              </Link>
            </li>
          ))}
        </ul>

        <div style={{ ...card, marginTop: 24 }}>
          <div style={sectionHeading}>
            <span aria-hidden="true" style={{ color: 'var(--ac)', opacity: 0.6 }}>◉</span>
            <h2 style={sectionHeadingText}>想结合自己的情况来看</h2>
          </div>
          <p style={{ ...introText, marginBottom: 16 }}>
            每个梦象的说法吉凶并见，落到具体的人身上要看处境。<Link href="/jiemeng" style={{ color: 'var(--ac)' }}>写下你做的梦</Link>，
            程序会认出其中的梦象，再由 AI 结合你的处境来解。
          </p>
          <p style={{ ...mutedText, marginBottom: 0 }}>
            其他分类：
            {CATEGORIES.filter(c => c.key !== key && entriesIn(c.key).length > 0).map(c => (
              <Link key={c.key} href={`/jiemeng/${c.slug}`} style={{ color: 'var(--ac)', marginRight: 12 }}>{c.key}</Link>
            ))}
          </p>
        </div>

        <SourceNote chapters />
        <ChartNudge />
      </main>
    </>
  );
}
