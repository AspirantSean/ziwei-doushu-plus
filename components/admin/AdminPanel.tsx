'use client';
/**
 * 邀请码管理页（/admin）。
 *
 * 用管理密码进入（环境变量 ADMIN_PASSWORD）。密码只放在这个标签页的 sessionStorage 里，
 * 关掉标签页就没了；每次请求随 x-admin-password 请求头发出，服务端校验（lib/server/admin.ts）。
 *
 * 能做的事：生成邀请码（填个备注，比如「张三」）、停用 / 恢复、改备注、删除、复制邀请链接；
 * 每个码能看到最近一次使用的时间和今天的额度用量。
 */
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';

export interface AdminInvite {
  code: string;
  name: string;
  disabled: boolean;
  createdAt: number;
  lastUsedAt: number | null;
  today: Record<string, number>;
}
interface State { invites: AdminInvite[]; quotas: Record<string, number> }

const PW_KEY = 'ziwei_admin_pw';
const KIND_LABEL: Record<string, string> = { qiming: '起名', interpret: '解读', jiemeng: '解梦' };

const card = (extra?: CSSProperties): CSSProperties => ({
  background: 'var(--bg-card)', border: '1px solid var(--bdr)', borderRadius: 'var(--r-lg)', padding: 20, ...extra,
});
const SMALL: CSSProperties = { fontSize: 13, color: 'var(--tx-3)', lineHeight: 1.65 };
const input: CSSProperties = {
  fontSize: 15, lineHeight: 1.3, minHeight: 44, padding: '10px 12px', borderRadius: 'var(--r-sm)', width: '100%', fontFamily: 'inherit',
  border: '1px solid var(--bdr-heavy)', background: 'var(--bg-card)', color: 'var(--tx-0)',
};

function fmt(ts: number | null): string {
  if (!ts) return '还没用过';
  return new Date(ts).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** 列表里的小按钮 */
const actBtn: CSSProperties = { minHeight: 44, padding: '4px 12px', fontSize: 13 };

function Notice({ kind, children }: { kind: 'ok' | 'err' | 'info'; children: ReactNode }) {
  const tone = kind === 'err' ? 'var(--sihua-ji)' : kind === 'ok' ? 'var(--ac)' : 'var(--tx-2)';
  return (
    <div role={kind === 'err' ? 'alert' : 'status'} style={{ fontSize: 14, lineHeight: 1.7, padding: '10px 12px', borderRadius: 8, border: `1px solid ${tone}`, color: 'var(--tx-1)', background: 'var(--bg-1)' }}>
      {children}
    </div>
  );
}

export default function AdminPanel() {
  const [pw, setPw] = useState('');
  const [loggedIn, setLoggedIn] = useState(false);
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notConfigured, setNotConfigured] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [created, setCreated] = useState<AdminInvite | null>(null);
  const [copied, setCopied] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  useEffect(() => {
    const saved = sessionStorage.getItem(PW_KEY);
    if (saved) { setPw(saved); setLoggedIn(true); }
  }, []);

  const call = useCallback(async (method: string, body?: unknown): Promise<(State & { invite?: AdminInvite }) | null> => {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/invites', {
        method,
        headers: { 'Content-Type': 'application/json', 'x-admin-password': pw },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const j = (await res.json().catch(() => null)) as (State & { error?: string; invite?: AdminInvite }) | null;
      if (res.status === 503) { setNotConfigured(true); setLoggedIn(false); throw new Error(j?.error || '服务端没有配置管理密码'); }
      if (res.status === 401 || res.status === 429) { setLoggedIn(false); sessionStorage.removeItem(PW_KEY); throw new Error(j?.error || '管理密码不正确'); }
      if (!res.ok || !j) throw new Error(j?.error || `请求失败（HTTP ${res.status}）`);
      setState(j);
      setError(null);
      return j;
    } catch (e) {
      setError(e instanceof Error ? e.message : '请求失败');
      return null;
    } finally {
      setBusy(false);
    }
  }, [pw]);

  // 登录后先拉一次列表
  useEffect(() => {
    if (loggedIn && pw) void call('GET');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn]);

  const login = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pw.trim()) return;
    sessionStorage.setItem(PW_KEY, pw);
    setLoggedIn(true);
    setError(null);
  };

  const logout = () => {
    sessionStorage.removeItem(PW_KEY);
    setPw('');
    setLoggedIn(false);
    setState(null);
    setCreated(null);
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setError('先填一个备注，比如这个名字给谁'); return; }
    const j = await call('POST', { name: name.trim() });
    if (j?.invite) { setCreated(j.invite); setName(''); }
  };

  const toggle = (inv: AdminInvite) => void call('PATCH', { code: inv.code, disabled: !inv.disabled });
  const remove = (inv: AdminInvite) => { if (window.confirm(`删除邀请码 ${inv.code}（${inv.name || '无备注'}）？\n这个人会立刻进不来，他名下的额度计数和同步过的备份也会一并删除。`)) void call('DELETE', { code: inv.code }); };
  const saveName = (inv: AdminInvite) => { void call('PATCH', { code: inv.code, name: editName }); setEditing(null); };

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(''), 1500);
    } catch { /* 剪贴板不可用 */ }
  };

  const link = (code: string) => `${window.location.origin}/?invite=${code}`;

  return (
    <main style={{ maxWidth: 880, margin: '0 auto', padding: '24px 16px 48px', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <h1 style={{ fontSize: 24, fontWeight: 600, letterSpacing: '0.1em', color: 'var(--tx-0)', margin: '0 0 6px' }}>邀请码管理</h1>
        <p style={{ fontSize: 15, lineHeight: 1.7, color: 'var(--tx-2)', margin: 0 }}>一人一个邀请码。把生成的链接发给对方，点开就能进；停用后对方立刻进不来。</p>
      </div>

      {error && <Notice kind="err">{error}</Notice>}

      {!loggedIn && (
        <section style={card()}>
          {notConfigured ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <h2 style={{ fontSize: 16, fontWeight: 600, color: 'var(--tx-0)', margin: 0 }}>还没有设置管理密码</h2>
              <p style={{ fontSize: 14, lineHeight: 1.7, color: 'var(--tx-2)', margin: 0 }}>
                在服务器的 <code>.env.local</code> 里加一行 <code>ADMIN_PASSWORD=一个够长的密码</code>，重启容器（<code>docker compose up -d</code>），再刷新这个页面。
              </p>
            </div>
          ) : (
            <form onSubmit={login} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <label htmlFor="admin-pw" style={{ ...SMALL, width: '100%' }}>管理密码</label>
              <input
                id="admin-pw"
                type="password"
                value={pw}
                onChange={e => setPw(e.target.value)}
                autoComplete="current-password"
                autoFocus
                style={{ ...input, flex: '1 1 220px' }}
              />
              <button type="submit" className="btn-primary" disabled={!pw.trim()}>进入</button>
              <p style={{ ...SMALL, width: '100%', margin: 0 }}>密码只留在当前这个标签页里，关掉就没了。</p>
            </form>
          )}
        </section>
      )}

      {loggedIn && (
        <>
          <section aria-label="生成邀请码" style={card()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              <h2 style={{ fontSize: 14, fontWeight: 500, letterSpacing: '0.12em', color: 'var(--tx-2)', margin: 0 }}>生成邀请码</h2>
              <button type="button" className="btn-secondary" style={{ minHeight: 44, padding: '4px 12px', fontSize: 13 }} onClick={logout}>退出管理</button>
            </div>
            <form onSubmit={create} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <label htmlFor="invite-name" style={{ ...SMALL, width: '100%' }}>备注（这个名字给谁）</label>
              <input id="invite-name" value={name} onChange={e => setName(e.target.value)} placeholder="例如：张三" maxLength={40} style={{ ...input, flex: '1 1 220px' }} />
              <button type="submit" className="btn-primary" disabled={busy || !name.trim()}>{busy ? '处理中…' : '生成'}</button>
            </form>
            {created && (
              <div role="status" style={{ marginTop: 14, padding: '12px 14px', borderRadius: 'var(--r-md)', border: '1px solid var(--ac-bdr)', background: 'var(--ac-bg)' }}>
                <div style={{ ...SMALL }}>刚生成的邀请码（{created.name}）</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', margin: '4px 0 8px' }}>
                  <code style={{ fontSize: 24, fontWeight: 600, letterSpacing: '0.2em', color: 'var(--ac)' }}>{created.code}</code>
                  <button type="button" className="btn-secondary" style={{ minHeight: 44, padding: '4px 12px', fontSize: 13 }} onClick={() => void copy(created.code, 'code')}>{copied === 'code' ? '✓ 已复制' : '复制码'}</button>
                </div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                  <code style={{ ...SMALL, wordBreak: 'break-all', flex: '1 1 240px' }}>{link(created.code)}</code>
                  <button type="button" className="btn-primary" style={{ padding: '0 18px' }} onClick={() => void copy(link(created.code), 'link')}>{copied === 'link' ? '✓ 已复制链接' : '复制邀请链接'}</button>
                </div>
                <div style={SMALL}>把这个链接发给对方即可。链接丢了也不要紧，在下面随时能再复制。</div>
              </div>
            )}
          </section>

          <section aria-label="全部邀请码" style={card()}>
            <h2 style={{ fontSize: 14, fontWeight: 500, letterSpacing: '0.12em', color: 'var(--tx-2)', margin: '0 0 4px' }}>
              全部邀请码 · {state ? state.invites.length : '…'}
              {state && state.invites.some(i => i.disabled) && <span style={{ fontWeight: 400, letterSpacing: 0 }}>（{state.invites.filter(i => i.disabled).length} 个已停用）</span>}
            </h2>
            <p style={{ ...SMALL, margin: '0 0 10px' }}>用量是今天的；每人每天起名 {state?.quotas.qiming ?? 3} 次、解读 {state?.quotas.interpret ?? 20} 次、解梦 {state?.quotas.jiemeng ?? 5} 次。</p>
            {state && state.invites.length === 0 && <Notice kind="info">还没有邀请码。在上面填个备注，点「生成」。</Notice>}
            <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
              {state?.invites.map(inv => (
                <li key={inv.code} style={{ borderTop: '1px solid var(--bdr)', padding: '14px 0', display: 'flex', flexDirection: 'column', gap: 8, opacity: inv.disabled ? 0.6 : 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <code style={{ fontSize: 18, fontWeight: 600, letterSpacing: '0.16em', color: inv.disabled ? 'var(--tx-2)' : 'var(--ac)' }}>{inv.code}</code>
                    {editing === inv.code ? (
                      <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                        <input value={editName} onChange={e => setEditName(e.target.value)} maxLength={40} aria-label="新的备注" style={{ ...input, width: 160, minHeight: 44, padding: '4px 8px', fontSize: 14 }} />
                        <button type="button" className="btn-secondary" style={{ minHeight: 44, padding: '4px 10px', fontSize: 13 }} onClick={() => saveName(inv)}>保存</button>
                        <button type="button" className="btn-secondary" style={{ minHeight: 44, padding: '4px 10px', fontSize: 13 }} onClick={() => setEditing(null)}>取消</button>
                      </span>
                    ) : (
                      <span style={{ fontSize: 15, color: 'var(--tx-1)' }}>{inv.name || <span style={{ color: 'var(--tx-3)' }}>（无备注）</span>}</span>
                    )}
                    {inv.disabled && <span style={{ fontSize: 13, color: 'var(--tx-2)', border: '1px solid var(--bdr-heavy)', borderRadius: 'var(--r-pill)', padding: '1px 8px' }}>已停用</span>}
                  </div>
                  <div style={{ ...SMALL }}>
                    {Object.entries(KIND_LABEL).map(([k, label]) => `${label} ${inv.today[k] ?? 0}/${state?.quotas[k] ?? '?'}`).join('　')}
                    <span style={{ whiteSpace: 'pre' }}>　·　</span>最近使用 {fmt(inv.lastUsedAt)}
                    <span style={{ whiteSpace: 'pre' }}>　·　</span>{new Date(inv.createdAt).toLocaleDateString('zh-CN')} 生成
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="btn-secondary" style={actBtn} disabled={inv.disabled} onClick={() => void copy(link(inv.code), inv.code + 'l')}>{copied === inv.code + 'l' ? '✓ 已复制链接' : '复制邀请链接'}</button>
                    <button type="button" className="btn-secondary" style={actBtn} onClick={() => { setEditing(inv.code); setEditName(inv.name); }}>改备注</button>
                    <button type="button" className="btn-secondary" style={actBtn} disabled={busy} onClick={() => toggle(inv)}>{inv.disabled ? '恢复' : '停用'}</button>
                    <button type="button" className="btn-secondary" style={{ ...actBtn, color: 'var(--sihua-ji)', borderColor: 'var(--sihua-ji)' }} disabled={busy} onClick={() => remove(inv)}>删除</button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
