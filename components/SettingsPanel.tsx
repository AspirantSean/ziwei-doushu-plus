'use client';
/**
 * 备份与设置面板：找回码同步、导出/导入备份、自带 DeepSeek 密钥。
 * 一个独立的按钮 + 弹层，可以挂到任何页面。
 *
 * 数据的「真相」在浏览器 localStorage；找回码同步是把本地打包存到服务端，
 * 换设备时凭码取回。找回码丢了就找不回来——页面上明确说了，并给导出备份兜底。
 */
import { useState, useEffect, useCallback } from 'react';
import { useTheme } from '@/components/ThemeProvider';
import { resetStorageOwner, skey, storageOwner } from '@/lib/storage';

const CODE_KEY = 'ziwei_sync_code';
const KEY_KEY = 'ziwei_user_api_key';

/** 打包浏览器里所有用户数据 */
function collectLocalData(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of ['ziwei_qiming_history', 'ziwei_qiming_favorites', 'ziwei_history']) {
    // 备份文件里用不带后缀的名字，取回时再放进当前这个人的格子
    const v = localStorage.getItem(skey(k));
    if (v) out[k] = v;
  }
  return out;
}

/** 把打包的数据写回浏览器（只覆盖备份里有的键） */
function restoreLocalData(data: Record<string, unknown>): number {
  let n = 0;
  for (const [k, v] of Object.entries(data)) {
    if (typeof v !== 'string') continue;
    try { localStorage.setItem(skey(k), v); n++; } catch { /* 存不下 */ }
  }
  return n;
}

export default function SettingsPanel() {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  /** 当前登录的邀请码（门卫没启用时为空）。记录都按它分开存 */
  const [owner, setOwner] = useState('');

  useEffect(() => {
    // 换过邀请码后再打开面板，要按新的那个人重新读，所以先丢掉缓存的邀请码
    resetStorageOwner();
    try {
      setCode(localStorage.getItem(skey(CODE_KEY)));
      setApiKey(localStorage.getItem(skey(KEY_KEY)) ?? '');
      setOwner(storageOwner());
    } catch { /* ignore */ }
  }, [open]);

  const flash = (kind: 'ok' | 'err', text: string) => setMsg({ kind, text });

  /** 上传本地数据；有码就更新，没码就新建 */
  const upload = useCallback(async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code ?? undefined, data: collectLocalData() }),
      });
      const j = (await res.json().catch(() => null)) as { code?: string; error?: string } | null;
      if (!res.ok || !j?.code) throw new Error(j?.error || `HTTP ${res.status}`);
      localStorage.setItem(skey(CODE_KEY), j.code);
      setCode(j.code);
      flash('ok', `已上传，找回码 ${j.code}。请记下来，丢了无法找回。`);
    } catch (e) {
      flash('err', e instanceof Error ? e.message : '上传失败');
    } finally { setBusy(false); }
  }, [code]);

  /** 用找回码取回并覆盖本地 */
  const download = useCallback(async () => {
    const c = codeInput.trim().toUpperCase();
    if (!c) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/sync?code=${encodeURIComponent(c)}`);
      const j = (await res.json().catch(() => null)) as { data?: Record<string, unknown>; error?: string } | null;
      if (!res.ok || !j?.data) throw new Error(j?.error || `HTTP ${res.status}`);
      const n = restoreLocalData(j.data);
      localStorage.setItem(skey(CODE_KEY), c);
      setCode(c);
      setCodeInput('');
      flash('ok', `已取回（写入 ${n} 项）。刷新页面即可看到。`);
    } catch (e) {
      flash('err', e instanceof Error ? e.message : '取回失败');
    } finally { setBusy(false); }
  }, [codeInput]);

  /** 导出为 JSON 文件 */
  const exportFile = () => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), code, data: collectLocalData() }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ziwei-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    flash('ok', '已导出备份文件');
  };

  /** 从 JSON 文件导入 */
  const importFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const j = JSON.parse(String(reader.result)) as { data?: Record<string, unknown>; code?: string };
        if (!j.data || typeof j.data !== 'object') throw new Error('不是有效的备份文件');
        const n = restoreLocalData(j.data);
        if (j.code) { localStorage.setItem(skey(CODE_KEY), j.code); setCode(j.code); }
        flash('ok', `已导入（写入 ${n} 项）。刷新页面即可看到。`);
      } catch (e) {
        flash('err', e instanceof Error ? e.message : '导入失败');
      }
    };
    reader.readAsText(file);
  };

  const saveKey = () => {
    const k = apiKey.trim();
    if (k) localStorage.setItem(skey(KEY_KEY), k); else localStorage.removeItem(skey(KEY_KEY));
    flash('ok', k ? '已保存密钥，之后的 AI 请求优先使用它' : '已清除密钥，使用站点提供的额度');
  };

  const panel = (extra?: React.CSSProperties): React.CSSProperties => ({
    background: isDark ? 'rgba(14,21,36,0.98)' : 'rgba(255,253,248,0.98)',
    border: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : 'rgba(140,100,20,0.25)'}`,
    borderRadius: 12, ...extra,
  });
  const label: React.CSSProperties = { fontSize: 13, fontWeight: 500, letterSpacing: '0.15em', color: 'var(--tx-2)', marginBottom: 10 };
  // 面板里的按钮都是次按钮：描边、44px 高，与 .btn-secondary 同一外观
  const btn: React.CSSProperties = {
    fontSize: 14, fontWeight: 500, lineHeight: 1.3, minHeight: 44, padding: '8px 16px', borderRadius: 'var(--r-pill)', cursor: 'pointer', fontFamily: 'inherit',
    border: '1px solid var(--ac)', background: 'transparent', color: 'var(--ac)',
  };
  const input: React.CSSProperties = {
    fontSize: 15, lineHeight: 1.3, minHeight: 44, padding: '10px 12px', borderRadius: 'var(--r-sm)', width: '100%', fontFamily: 'inherit',
    border: '1px solid var(--bdr-heavy)', background: 'var(--bg-card)', color: 'var(--tx-0)',
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-label="备份与设置"
        title="备份与设置"
        className="btn-secondary"
        style={{ fontSize: 14, fontFamily: 'inherit' }}
      >
        ⚙ 设置
      </button>

      {open && (
        <>
          {/* 点外面关闭 */}
          <div onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 90 }} />
          <div
            role="dialog"
            aria-label="备份与设置"
            style={panel({ position: 'fixed', top: 60, right: 16, width: 'min(420px, calc(100vw - 24px))', maxWidth: 420, padding: 18, zIndex: 100, maxHeight: '85vh', overflowY: 'auto' })}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--tx-0)', letterSpacing: '0.1em' }}>备份与设置</span>
              <button type="button" onClick={() => setOpen(false)} aria-label="关闭" style={{ background: 'none', border: 'none', fontSize: 24, lineHeight: 1, cursor: 'pointer', color: 'var(--tx-2)', width: 44, height: 44, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', margin: -10 }}>×</button>
            </div>

            {/* 消息 */}
            {owner && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 13, color: 'var(--tx-3)', marginBottom: 12 }}>
                <span>
                  你的邀请码 <code style={{ fontSize: 15, fontWeight: 600, letterSpacing: '0.12em', color: 'var(--ac)' }}>{owner}</code>
                </span>
                <a href="/invite?switch=1" style={{ color: 'var(--ac)' }}>更换邀请码</a>
              </div>
            )}
            {msg && (
              <div
                role={msg.kind === 'err' ? 'alert' : 'status'}
                style={{
                  fontSize: 14, lineHeight: 1.6, padding: '8px 10px', borderRadius: 8, marginBottom: 12,
                  border: `1px solid ${msg.kind === 'err' ? 'rgba(200,70,60,0.4)' : 'rgba(45,122,74,0.35)'}`,
                  background: msg.kind === 'err' ? 'rgba(200,70,60,0.08)' : 'rgba(45,122,74,0.08)',
                  color: msg.kind === 'err' ? 'var(--sihua-ji)' : 'var(--tx-1)',
                }}
              >
                {msg.text}
              </div>
            )}

            {/* 找回码同步 */}
            <div style={label}>云同步 · 找回码</div>
            <p style={{ fontSize: 14, lineHeight: 1.7, color: 'var(--tx-2)', margin: '0 0 10px' }}>
              把命盘、起名记录、收藏上传到服务器，换设备时凭 8 位找回码取回。<strong style={{ color: 'var(--tx-0)' }}>找回码丢了就无法找回</strong>，请记在安全的地方，或用下面的导出备份兜底。
              {owner && '备份跟着邀请码走：换设备时先用同一个邀请码登录，再输入找回码。'}
            </p>
            {code && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                <span style={{ fontSize: 13, color: 'var(--tx-3)' }}>你的找回码</span>
                <code style={{ fontSize: 18, letterSpacing: '0.15em', fontWeight: 600, color: 'var(--ac)' }}>{code}</code>
                <button type="button" style={{ ...btn, padding: '4px 10px' }} onClick={() => { void navigator.clipboard?.writeText(code); flash('ok', '已复制找回码'); }}>复制</button>
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
              <button type="button" style={btn} onClick={upload} disabled={busy}>{busy ? '处理中…' : code ? '上传更新' : '上传并生成找回码'}</button>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <input
                value={codeInput}
                onChange={e => setCodeInput(e.target.value)}
                placeholder="输入找回码取回数据"
                maxLength={8}
                style={{ ...input, flex: 1, textTransform: 'uppercase', letterSpacing: '0.1em' }}
              />
              <button type="button" style={btn} onClick={download} disabled={busy || !codeInput.trim()}>取回</button>
            </div>
            <p style={{ fontSize: 13, color: 'var(--tx-3)', margin: '6px 0 0' }}>取回会覆盖本浏览器里现有的记录。</p>

            {/* 导出 / 导入 */}
            <div style={{ ...label, marginTop: 18 }}>备份文件</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" style={btn} onClick={exportFile}>导出备份文件</button>
              <label style={{ ...btn, display: 'inline-block' }}>
                导入备份文件
                <input type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; if (f) importFile(f); e.target.value = ''; }} />
              </label>
            </div>

            {/* 自带密钥 */}
            <div style={{ ...label, marginTop: 18 }}>自带 DeepSeek 密钥（可选）</div>
            <p style={{ fontSize: 14, lineHeight: 1.7, color: 'var(--tx-2)', margin: '0 0 10px' }}>
              免费额度用完后，可以填入自己的 DeepSeek 密钥继续使用。密钥只存在你这个浏览器里，随请求发送，服务器不保存。
            </p>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={e => setApiKey(e.target.value)}
                placeholder="sk-..."
                autoComplete="off"
                style={{ ...input, flex: 1, fontFamily: 'var(--font-mono)' }}
              />
              <button type="button" style={btn} onClick={() => setShowKey(s => !s)}>{showKey ? '隐藏' : '显示'}</button>
              <button type="button" style={btn} onClick={saveKey}>保存</button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
