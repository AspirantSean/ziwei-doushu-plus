'use client';
import { skey } from '@/lib/storage';
/**
 * 首页「周公解梦」区块里的输入框和按钮。
 * 输入的梦放进会话存储再跳到解梦页——不放进网址，网址会留在浏览器历史和访问日志里。
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export const DRAFT_KEY = 'ziwei_jiemeng_draft';

export default function DreamTeaser() {
  const router = useRouter();
  const [text, setText] = useState('');

  const go = (): void => {
    const draft = text.trim();
    if (draft) {
      try { sessionStorage.setItem(skey(DRAFT_KEY), draft.slice(0, 500)); } catch { /* 会话存储不可用就只跳转 */ }
    }
    router.push('/jiemeng');
  };

  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        go();
      }}
      style={{ display: 'flex', gap: 8, maxWidth: 560, margin: '0 auto', flexWrap: 'wrap', justifyContent: 'center' }}
    >
      <label htmlFor="home-dream" className="sr-only">写下你梦到的</label>
      <input
        id="home-dream"
        type="text"
        value={text}
        onChange={e => setText(e.target.value)}
        maxLength={500}
        placeholder="写下你梦到的，比如：被一条大蛇追"
        style={{
          flex: '1 1 280px', minHeight: 46, padding: '10px 16px', borderRadius: 'var(--r-pill)',
          border: '1px solid var(--dream-input-border)', background: 'var(--dream-input-bg)',
          color: 'var(--dream-input-text)', fontFamily: 'inherit', fontSize: 15, outline: 'none',
        }}
      />
      <button
        type="submit"
        className="home-dream-button"
        style={{
          minHeight: 46, padding: '12px 28px', borderRadius: 'var(--r-pill)', cursor: 'pointer',
          border: `1px solid var(--dream-line)`, background: 'var(--dream-btn-bg)', color: 'var(--dream-btn-text)',
          fontFamily: 'inherit', fontSize: 14, fontWeight: 500, letterSpacing: '0.1em',
          transition: 'transform 0.15s, filter 0.15s',
        }}
      >
        解这个梦
      </button>
    </form>
  );
}
