'use client';
/**
 * 渲染 AI 的输出。和 InsightPanel 的 AiContent 是同一套规则：
 * 只认整行的 **【标题】** 与行内 **加粗**，以「· 」开头的行当条目；别的 Markdown 原样显示，
 * 所以提示词里明确禁掉了别的写法。
 */
import type { ReactNode } from 'react';

function inline(text: string): ReactNode[] {
  return text.split(/\*\*(.+?)\*\*/).map((part, j) =>
    j % 2 === 0 ? part : <strong key={j} style={{ fontWeight: 600, color: 'var(--tx-0)' }}>{part}</strong>,
  );
}

export default function AiText({ text, streaming }: { text: string; streaming?: boolean }) {
  const lines = text.split('\n');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {lines.map((line, i) => {
        const section = line.match(/^\*\*【(.+?)】\*\*$/);
        if (section) {
          return (
            <div key={i} style={{ paddingTop: i === 0 ? 0 : 14, paddingBottom: 4 }}>
              <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--ac)', letterSpacing: '0.04em' }}>【{section[1]}】</span>
            </div>
          );
        }
        if (line.trim() === '') return <div key={i} style={{ height: 4 }} />;
        if (line.startsWith('· ')) {
          return (
            <div key={i} style={{ display: 'flex', gap: 8, fontSize: 14, lineHeight: 1.75, color: 'var(--tx-2)' }}>
              <span aria-hidden="true" style={{ color: 'var(--ac)', opacity: 0.7 }}>·</span>
              <span>{inline(line.slice(2))}</span>
            </div>
          );
        }
        return (
          <div key={i} style={{ fontSize: 14, lineHeight: 1.75, color: 'var(--tx-2)' }}>{inline(line)}</div>
        );
      })}
      {streaming ? (
        <span
          aria-hidden="true"
          className="inline-block animate-pulse motion-reduce:animate-none"
          style={{
            width: 7, height: 13, marginLeft: 2, borderRadius: 2,
            background: 'var(--ac)', opacity: 0.5, verticalAlign: 'middle',
          }}
        />
      ) : null}
    </div>
  );
}
