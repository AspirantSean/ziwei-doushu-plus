import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChartNudge, JiemengTopbar, SourceNote } from '../../_shared';
import { CATEGORY_SLUG, SITUATION_LABEL } from '@/lib/jiemeng/types';
import { ENTRIES, entryPath, entrySlug, findEntry, relatedEntries, summaryLead } from '@/lib/jiemeng/entries';
import { sourceLines } from '@/lib/jiemeng/text';
import { card, mutedText, sectionHeading, sectionHeadingText } from '@/lib/jiemeng/styles';

/** 每个写好的词条一页 */
export function generateStaticParams() {
  return ENTRIES.map(entry => ({ category: CATEGORY_SLUG[entry.category], slug: entrySlug(entry) }));
}

/** 清单以外的地址一律 404 */
export const dynamicParams = false;

interface Props {
  params: Promise<{ category: string; slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { category, slug } = await params;
  const entry = findEntry(category, slug);
  if (!entry) return {};
  return {
    title: `梦见${entry.name}是什么意思？周公解梦 · 紫微命盘`,
    description: summaryLead(entry.summary, 90),
    alternates: { canonical: entryPath(entry) },
  };
}

const bodyText = { fontSize: 15, lineHeight: 1.9, color: 'var(--tx-1)' } as const;

/**
 * 周公解梦 · 词条页（静态生成）。
 * 只放传统内容和相关梦象；「现代视角」只在 AI 解读里出现（见 lib/jiemeng/prompt.ts）。
 */
export default async function EntryPage({ params }: Props) {
  const { category, slug } = await params;
  const entry = findEntry(category, slug);
  if (!entry) notFound();

  // 古籍原文按篇分组
  const byChapter = new Map<string, { text: string; note?: string }[]>();
  for (const line of sourceLines(entry.classical)) {
    const list = byChapter.get(line.chapter) ?? [];
    list.push({ text: line.text, note: entry.notes?.[line.text] });
    byChapter.set(line.chapter, list);
  }
  const roles = entry.roles ?? [];
  const related = relatedEntries(entry, 8);
  const putPath = `/jiemeng?e=${encodeURIComponent(entryPath(entry))}`;
  // Map → 数组：不用展开语法，转译到旧目标时才不会悄悄变成空数组
  const groups = Array.from(byChapter, ([chapter, items]) => ({ chapter, items }));

  return (
    <>
      <JiemengTopbar crumb={entry.category} />
      <main style={{ maxWidth: 760, margin: '0 auto', padding: '32px 24px 80px' }}>
        <nav aria-label="位置" style={{ fontSize: 13, color: 'var(--tx-3)', marginBottom: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Link href="/jiemeng" style={{ color: 'var(--ac)' }}>周公解梦</Link>
          <span aria-hidden="true">/</span>
          <Link href={`/jiemeng/${category}`} style={{ color: 'var(--ac)' }}>{entry.category}</Link>
        </nav>
        <h1 style={{ fontSize: 24, fontWeight: 600, letterSpacing: '0.08em', color: 'var(--tx-0)', margin: 0 }}>
          梦见{entry.name}是什么意思
        </h1>

        <section style={{ ...card, marginTop: 20 }} aria-labelledby="jiemeng-summary-title">
          <div style={sectionHeading}>
            <span aria-hidden="true" style={{ color: 'var(--ac)', opacity: 0.6 }}>◉</span>
            <h2 id="jiemeng-summary-title" style={sectionHeadingText}>通行说法（本站整理）</h2>
          </div>
          <p style={{ ...bodyText, margin: 0 }}>{entry.summary}</p>
        </section>

        <section style={{ ...card, marginTop: 16 }} aria-labelledby="jiemeng-classical-title">
          <div style={sectionHeading}>
            <span aria-hidden="true" style={{ color: 'var(--ac)', opacity: 0.6 }}>◉</span>
            <h2 id="jiemeng-classical-title" style={sectionHeadingText}>古籍原文</h2>
          </div>
          {byChapter.size === 0 ? (
            <p style={{ ...bodyText, margin: 0 }}>
              民间本《周公解梦》里没有直接对应「{entry.name}」的句子。上面的说法来自民间流传，不是古籍。
            </p>
          ) : (
            groups.map(group => (
              <div key={group.chapter} style={{ marginBottom: 16 }}>
                <h3 style={{ fontSize: 13, color: 'var(--tx-3)', fontWeight: 500, letterSpacing: '0.08em', margin: '0 0 8px' }}>
                  《周公解梦 · {group.chapter}》
                </h3>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {group.items.map(line => (
                    <li key={line.text} style={{ ...bodyText, display: 'flex', gap: 8 }}>
                      <span aria-hidden="true" style={{ color: 'var(--ac)', opacity: 0.7 }}>·</span>
                      <span>
                        {line.text}
                        {line.note ? <span style={{ fontSize: 13, color: 'var(--tx-3)' }}>（注：{line.note}）</span> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
          {byChapter.size > 0 ? (
            <p style={{ ...mutedText, marginBottom: 0 }}>以上是旧时的说法，同一个梦象常吉凶并见，仅供参考，不预示现实。</p>
          ) : null}
        </section>

        {roles.length > 0 ? (
          <section style={{ ...card, marginTop: 16 }} aria-labelledby="jiemeng-roles-title">
            <div style={sectionHeading}>
              <span aria-hidden="true" style={{ color: 'var(--ac)', opacity: 0.6 }}>◉</span>
              <h2 id="jiemeng-roles-title" style={sectionHeadingText}>按处境分述</h2>
            </div>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {roles.map(role => (
                <li key={role.situation} style={{ ...bodyText }}>
                  <strong style={{ fontWeight: 600, color: 'var(--tx-0)' }}>{SITUATION_LABEL[role.situation]}</strong>：{role.text}
                  <span style={{ display: 'block', ...mutedText }}>
                    {role.basis === 'classical' ? `古籍依据：${(role.lines ?? []).join('、')}` : '通行说法，古籍里没有直接对应的句子'}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section style={{ ...card, marginTop: 16 }} aria-labelledby="jiemeng-try-title">
          <div style={sectionHeading}>
            <span aria-hidden="true" style={{ color: 'var(--ac)', opacity: 0.6 }}>◉</span>
            <h2 id="jiemeng-try-title" style={sectionHeadingText}>结合你的梦来看</h2>
          </div>
          <p style={{ ...bodyText, margin: '0 0 16px', fontSize: 14 }}>
            说法落到具体的人身上要看处境。把这个梦象带进解梦页，写下你做的梦，先看旧说，再由 AI 结合你的处境来解。
          </p>
          <Link href={putPath} className="btn-primary" style={{ textDecoration: 'none' }}>
            把这个梦象放进我的梦
          </Link>
          <p style={{ ...mutedText, marginTop: 10, marginBottom: 0 }}>认梦象和看旧说不花额度；让 AI 解读才计入每天的免费次数。</p>
        </section>

        {related.length > 0 ? (
          <section style={{ ...card, marginTop: 16 }} aria-labelledby="jiemeng-related-title">
            <div style={sectionHeading}>
              <span aria-hidden="true" style={{ color: 'var(--ac)', opacity: 0.6 }}>◉</span>
              <h2 id="jiemeng-related-title" style={sectionHeadingText}>相关的{entry.category}梦象</h2>
            </div>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {related.map(item => (
                <li key={item.name}>
                  <Link href={entryPath(item)} style={{ color: 'var(--ac)', fontSize: 15, fontWeight: 600, textDecoration: 'none' }}>
                    梦见{item.name}
                  </Link>
                  <span style={{ fontSize: 14, lineHeight: 1.7, color: 'var(--tx-2)' }}>　{summaryLead(item.summary, 40)}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <SourceNote chapters />
        <ChartNudge />
      </main>
    </>
  );
}
