/**
 * 解梦各页面共用的几组样式。都是现有的主题令牌，亮暗主题自动跟着变。
 * 服务端页面和解梦流程组件（客户端）都用它，两边的卡片才是同一副样子。
 */
import type { CSSProperties } from 'react';

/** 卡片 */
export const card: CSSProperties = {
  background: 'var(--bg-card)',
  border: '1px solid var(--bdr)',
  borderRadius: 'var(--r-lg)',
  padding: 24,
};

/** 卡片里的小节标题： ◉ 标题 */
export const sectionHeading: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  margin: '0 0 20px',
};

export const sectionHeadingText: CSSProperties = {
  fontSize: 14,
  letterSpacing: '0.3em',
  color: 'var(--tx-3)',
  margin: 0,
  fontWeight: 500,
};

/** 表单上方的小标签 */
export const smallLabel: CSSProperties = {
  display: 'block',
  fontSize: 13,
  letterSpacing: '0.15em',
  color: 'var(--tx-3)',
  marginBottom: 10,
};

/** 说明性的小字 */
export const mutedText: CSSProperties = {
  fontSize: 12,
  color: 'var(--tx-3)',
  lineHeight: 1.6,
};

/** 页面标题下的引言 */
export const introText: CSSProperties = {
  fontSize: 14,
  color: 'var(--tx-3)',
  lineHeight: 1.7,
  margin: '8px 0 0',
};

export const linkStyle: CSSProperties = {
  color: 'var(--ac)',
};
