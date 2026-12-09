import Link from 'next/link';
import SettingsPanel from '@/components/SettingsPanel';
import { ZHOUGONG_TEXT } from '@/lib/jiemeng/data/zhougong.generated';

/**
 * 三个解梦页面共用的外壳：顶栏、底部的起盘引导、出处说明。
 * 文件名带下划线，Next 不把它当路由。
 */

export function JiemengTopbar({ crumb }: { crumb?: string }) {
  return (
    <header className="page-topbar">
      <a href="/" className="page-topbar-back">
        <span style={{ fontSize: '16px' }}>‹</span>
        <span>返回</span>
      </a>
      <div style={{ width: '1px', height: '20px', background: 'var(--bdr-med)' }} />
      {crumb ? (
        <Link href="/jiemeng" className="page-topbar-title" style={{ textDecoration: 'none' }}>周公解梦</Link>
      ) : (
        <span className="page-topbar-title">周公解梦</span>
      )}
      {crumb ? (
        <>
          <span aria-hidden="true" style={{ color: 'var(--tx-3)' }}>/</span>
          <span className="page-topbar-hint">{crumb}</span>
        </>
      ) : null}
      <div style={{ flex: 1 }} />
      <span className="page-topbar-hint">写下梦 · 认出梦象 · 旧说与今解</span>
      <SettingsPanel />
    </header>
  );
}

/** 页面底部的一行：把解梦的访客往排盘引 */
export function ChartNudge() {
  return (
    <p style={{ textAlign: 'center', fontSize: 14, color: 'var(--tx-3)', margin: '40px 0 0' }}>
      想看看你的命盘？<Link href="/chart" style={{ color: 'var(--ac)' }}>免费起盘 →</Link>
    </p>
  );
}

/** 出处说明：古籍从哪来、哪些是本站整理的 */
export function SourceNote({ chapters = false }: { chapters?: boolean }) {
  return (
    <p style={{ fontSize: 12, color: 'var(--tx-3)', lineHeight: 1.7, margin: '16px 0 0' }}>
      {chapters
        ? `古籍原文逐字取自民间流传本《周公解梦》（${ZHOUGONG_TEXT.chapters.length} 篇，据维基文库整理本，原文属公有领域）。`
        : '古籍原文逐字取自民间流传本《周公解梦》（据维基文库整理本，原文属公有领域）。'}
      白话是本站整理的通行说法。旧时说法吉凶并见，仅供参考，不预示现实。
    </p>
  );
}
