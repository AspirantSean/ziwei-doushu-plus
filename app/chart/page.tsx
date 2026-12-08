'use client';
import { useEffect, useState } from 'react';
import BirthForm from '@/components/BirthForm';
import ChartBoard from '@/components/ChartBoard';
import InsightPanel from '@/components/InsightPanel';
import { generateChart } from '@/lib/ziwei/algorithm';
import { formToBirthInfo, formToSearchParams, searchParamsToForm } from '@/lib/ziwei/share';
import { useHistory } from '@/lib/ziwei/history';
import SettingsPanel from '@/components/SettingsPanel';
import type { BirthInfo, ZiweiChart, Palace } from '@/lib/ziwei/types';

/**
 * 命盘页 —— 开源版「排盘引擎 Demo」
 *
 * 这是一个最小可运行示例：用本仓库的排盘引擎 generateChart() 配合基础 UI
 * 组件，渲染一张完整紫微命盘 + 基础解读，并支持本命 / 大限 / 流年切换。
 *
 * 网址带出生参数时（如 /chart?y=1990&m=1&d=1&h=4&g=m，键名见 share.ts）自动起盘，
 * 方便从别的页面带参跳转或分享排盘链接。
 *
 * 说明：线上商业版的完整交互界面（重设计的新 UI、AI 流式解读、合盘、分享
 * 卡片等）不在开源范围内；但排盘内核——安星算法、四化、格局识别、古籍库——
 * 完全开放（见 lib/ziwei/*），可自由二次开发出你自己的界面。
 */
export default function ChartPage() {
  const [chart, setChart] = useState<ZiweiChart | null>(null);
  const [selectedPalace, setSelectedPalace] = useState<Palace | null>(null);
  const [initial, setInitial] = useState<Partial<import('@/components/BirthForm').BirthFormState> | undefined>(undefined);
  const [currentForm, setCurrentForm] = useState<import('@/components/BirthForm').BirthFormState | null>(null);
  const [copied, setCopied] = useState(false);
  const { history, save } = useHistory();

  // 挂载后读网址参数：有完整出生信息就直接起盘，没有则预填表单
  useEffect(() => {
    const form = searchParamsToForm(new URLSearchParams(window.location.search));
    if (!form) return;
    try {
      const full = { ...form, clockHour: form.clockHour ?? '8', clockMinute: form.clockMinute ?? '0' } as import('@/components/BirthForm').BirthFormState;
      setChart(generateChart(formToBirthInfo(full)));
      setCurrentForm(full);
    } catch {
      setInitial(form);
    }
  }, []);

  // ── 未起盘：展示出生信息表单 ──
  if (!chart) {
    return (
      <main style={{ maxWidth: 720, margin: '0 auto', padding: '48px 20px' }}>
        <h1 style={{ fontSize: 28, fontWeight: 700, marginBottom: 8 }}>紫微斗数排盘</h1>
        <p style={{ color: '#888', marginBottom: 32, fontSize: 14, lineHeight: 1.7 }}>
          输入出生年月日时，开源排盘引擎即时生成命盘。
          <br />
          （本页为引擎 Demo，完整商业版界面不在开源范围；排盘内核完全开放。）
        </p>
        <BirthForm
          initialData={initial}
          onFormSave={setCurrentForm}
          onSubmit={(info: BirthInfo) => {
            setChart(generateChart(info));
            // 写进网址：这页就能直接分享、刷新也在
            if (currentForm) {
              window.history.replaceState(null, '', `/chart?${formToSearchParams(currentForm).toString()}`);
              save(currentForm);
            }
          }}
        />
      </main>
    );
  }

  // ── 已起盘：命盘 + 解读 ──
  return (
    <main style={{ maxWidth: 1280, margin: '0 auto', padding: '24px 16px' }} className="chart-page-root">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <button
          type="button"
          onClick={() => { setChart(null); setSelectedPalace(null); }}
          style={{
            padding: '6px 14px', cursor: 'pointer',
            border: '1px solid #ccc', borderRadius: 8, background: 'transparent',
          }}
        >
          ← 重新起盘
        </button>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={async () => {
              try { await navigator.clipboard.writeText(window.location.href); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* 剪贴板不可用 */ }
            }}
            style={{ padding: '6px 14px', cursor: 'pointer', border: '1px solid var(--bdr-med)', borderRadius: 8, background: 'transparent', color: copied ? 'var(--ac)' : 'var(--tx-2)', fontSize: 12 }}
          >
            {copied ? '✓ 已复制' : '复制分享链接'}
          </button>
          <SettingsPanel />
        </div>
      </div>

      {/* 最近排盘：存在本浏览器 */}
      {history.length > 0 && (
        <div style={{ marginBottom: 12, fontSize: 12, color: 'var(--tx-3)', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span>最近排盘：</span>
          {history.slice(0, 6).map(e => (
            <button
              key={e.id}
              type="button"
              onClick={() => { window.location.href = `/chart?${formToSearchParams(e.form).toString()}`; }}
              style={{ fontSize: 11, padding: '3px 10px', borderRadius: 'var(--r-pill)', border: '1px solid var(--bdr)', background: 'transparent', color: 'var(--tx-2)', cursor: 'pointer' }}
            >
              {e.label}
            </button>
          ))}
        </div>
      )}

      <div
        className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)]"
        style={{
          gap: 20, marginTop: 16, alignItems: 'start',
        }}
      >
        <ChartBoard chart={chart} onPalaceSelect={setSelectedPalace} />
        <InsightPanel chart={chart} selectedPalace={selectedPalace} />
      </div>
    </main>
  );
}
