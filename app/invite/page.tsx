'use client';
import { Suspense, useState, useEffect } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';

/**
 * 邀请码输入页。网址带 ?invite=XXXX 时中间件已经直接放行并写 cookie，不会到这里；
 * 这里是兜底：链接被转发时丢了参数，手动输一次。
 */
export default function InvitePage() {
  return (
    <Suspense fallback={null}>
      <Form />
    </Suspense>
  );
}

function Form() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get('next') || '/';
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  // 网址带了 invite 但不对时，中间件会把它去掉再跳过来；这里只处理手动输入
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const c = code.trim();
    if (!c) return;
    setChecking(true);
    setError(null);
    // 带码访问目标地址：中间件验证通过会写 cookie 并跳转
    const target = new URL(next, window.location.origin);
    target.searchParams.set('invite', c);
    window.location.href = target.toString();
  };

  return (
    <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, background: 'var(--bg-0)' }}>
      <form onSubmit={submit} style={{ width: '100%', maxWidth: 380, padding: 28, borderRadius: 16, border: '1px solid var(--bdr)', background: 'var(--bg-card)' }}>
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          <div style={{ fontSize: 26, color: 'var(--ac)', opacity: 0.2 }}>✦</div>
          <h1 style={{ fontSize: 20, fontWeight: 600, letterSpacing: '0.15em', color: 'var(--tx-0)', margin: '8px 0 6px' }}>请输入邀请码</h1>
          <p style={{ fontSize: 12, color: 'var(--tx-3)', lineHeight: 1.7, margin: 0 }}>本站需要邀请码才能访问。邀请码由站点管理员提供。</p>
        </div>
        <input
          value={code}
          onChange={e => setCode(e.target.value)}
          placeholder="邀请码"
          autoFocus
          autoComplete="off"
          style={{
            width: '100%', fontSize: 16, letterSpacing: '0.2em', textAlign: 'center', padding: '10px 12px',
            borderRadius: 10, border: '1px solid var(--bdr-med)', background: 'var(--bg-1)', color: 'var(--tx-0)',
          }}
        />
        {error && <div role="alert" style={{ fontSize: 12, color: '#c8463c', marginTop: 8 }}>{error}</div>}
        <button
          type="submit"
          disabled={!code.trim() || checking}
          style={{
            width: '100%', marginTop: 14, padding: '11px 0', borderRadius: 999, border: 'none', cursor: 'pointer',
            background: 'linear-gradient(135deg, #9a6210, #c88020)', color: '#fff8e8', fontSize: 14, fontWeight: 600, letterSpacing: '0.15em',
            opacity: !code.trim() || checking ? 0.5 : 1,
          }}
        >
          {checking ? '验证中…' : '进入'}
        </button>
        <p style={{ fontSize: 11, color: 'var(--tx-3)', textAlign: 'center', marginTop: 14, marginBottom: 0 }}>
          首次输入后一年内不用再输。
        </p>
      </form>
    </main>
  );
}
