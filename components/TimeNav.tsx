'use client';
import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { STEMS, SI_HUA_TABLE } from '@/lib/ziwei/constants';
import type { ZiweiChart } from '@/lib/ziwei/types';

export type TimeView = 'mingpan' | 'daxian' | 'liunian';

interface TimeNavProps {
  chart: ZiweiChart;
  view: TimeView;
  liunianYear: number;
  /** 当前选中的大限下标（不一定是「现在所在」的那个） */
  daxianIndex: number;
  onViewChange: (view: TimeView) => void;
  onYearChange: (year: number) => void;
  onDaxianChange: (index: number) => void;
}

/** 由年份计算天干索引 (0-9) */
export function getYearStemIndex(year: number): number {
  return ((year - 4) % 10 + 10) % 10;
}

/** 根据天干索引返回四化映射：starName → SiHua */
export function buildSiHuaOverlay(stemIndex: number): Record<string, string> {
  const stars = SI_HUA_TABLE[stemIndex];
  if (!stars) return {};
  return {
    [stars[0]]: '禄',
    [stars[1]]: '权',
    [stars[2]]: '科',
    [stars[3]]: '忌',
  };
}

const SIHUA_COLORS: Record<string, string> = {
  '禄': 'var(--sihua-lu)',
  '权': 'var(--sihua-quan)',
  '科': 'var(--sihua-ke)',
  '忌': 'var(--sihua-ji)',
};

export default function TimeNav({
  chart,
  view,
  liunianYear,
  daxianIndex,
  onViewChange,
  onYearChange,
  onDaxianChange,
}: TimeNavProps) {
  // 大限选择列表：点大限 tab 时展开；点外面收起
  const [dxOpen, setDxOpen] = useState(false);
  const dxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!dxOpen) return;
    const close = (e: MouseEvent) => { if (dxRef.current && !dxRef.current.contains(e.target as Node)) setDxOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [dxOpen]);

  const selectedDx = chart.daXians[daxianIndex];
  const currentDx = chart.daXians[chart.currentDaXianIndex];

  // 计算当前叠加四化信息
  const getOverlayInfo = (): { stemName: string; overlay: Record<string, string> } | null => {
    if (view === 'mingpan') return null;

    if (view === 'daxian' && selectedDx) {
      const dxPalace = chart.palaces.find(p => p.branch === selectedDx.palaceBranch);
      if (!dxPalace) return null;
      const stemIndex = dxPalace.stem;
      return {
        stemName: STEMS[stemIndex],
        overlay: buildSiHuaOverlay(stemIndex),
      };
    }

    if (view === 'liunian') {
      const stemIndex = getYearStemIndex(liunianYear);
      return {
        stemName: STEMS[stemIndex],
        overlay: buildSiHuaOverlay(stemIndex),
      };
    }

    return null;
  };

  const overlayInfo = getOverlayInfo();
  const birthYear = chart.birthInfo?.year ?? liunianYear;

  return (
    <div className="mb-3">
      {/* Tab 行 */}
      <div
        className="flex items-center rounded-xl p-1 gap-1"
        style={{ background: 'var(--t-surface)', border: '1px solid var(--t-border)' }}
      >
        {/* 本命 */}
        <TabButton
          active={view === 'mingpan'}
          onClick={() => onViewChange('mingpan')}
        >
          本命
        </TabButton>

        {/* 大限：点击展开十二个大限的列表，选哪个看哪个 */}
        <div ref={dxRef} className="relative flex-1">
          <TabButton
            active={view === 'daxian'}
            onClick={() => { setDxOpen(o => !o); if (view !== 'daxian') onViewChange('daxian'); }}
            ariaExpanded={dxOpen}
          >
            {selectedDx ? `大限 ${selectedDx.startAge}–${selectedDx.endAge}` : '大限'}
            <span style={{ fontSize: 8, marginLeft: 4, opacity: 0.7 }}>{dxOpen ? '▴' : '▾'}</span>
          </TabButton>
          {dxOpen && chart.daXians.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.15 }}
              className="absolute left-0 right-0 z-20 mt-1 p-1.5 rounded-xl"
              style={{ background: 'var(--t-card)', border: '1px solid var(--t-border)', boxShadow: 'var(--sh-md)' }}
              role="listbox"
              aria-label="选择大限"
            >
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-1">
                {chart.daXians.map((dx, i) => {
                  const isActive = view === 'daxian' && i === daxianIndex;
                  const isNow = i === chart.currentDaXianIndex;
                  return (
                    <button
                      key={i}
                      role="option"
                      aria-selected={isActive}
                      onClick={() => { onDaxianChange(i); onViewChange('daxian'); setDxOpen(false); }}
                      className="text-left px-2 py-1.5 rounded-lg transition-all duration-150"
                      style={{
                        fontSize: 10,
                        background: isActive ? 'rgba(212,168,67,0.14)' : 'transparent',
                        border: `1px solid ${isActive ? 'rgba(212,168,67,0.35)' : isNow ? 'var(--t-border)' : 'transparent'}`,
                        color: isActive ? 'var(--t-gold)' : 'var(--t-text2)',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{dx.startAge}–{dx.endAge}</div>
                      <div style={{ fontSize: 9, opacity: 0.8 }}>{dx.palaceName}{isNow ? ' · 现在' : ''}</div>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </div>

        {/* 流年 — 年份可直接输入，也可 +/- */}
        <div
          className="relative flex-1 flex items-center justify-center rounded-lg py-1.5 gap-1 transition-all duration-200"
          style={{
            background: view === 'liunian'
              ? 'rgba(212,168,67,0.12)'
              : 'transparent',
            border: view === 'liunian'
              ? '1px solid rgba(212,168,67,0.25)'
              : '1px solid transparent',
          }}
        >
          <button
            onClick={() => onViewChange('liunian')}
            className="text-[10px] font-medium"
            style={{ color: view === 'liunian' ? 'var(--t-gold)' : 'var(--t-faint)' }}
          >
            流年
          </button>
          <div className="flex items-center gap-0.5">
            <button
              aria-label="上一年"
              onClick={e => { e.stopPropagation(); onYearChange(liunianYear - 1); if (view !== 'liunian') onViewChange('liunian'); }}
              className="text-[9px] w-4 h-4 flex items-center justify-center rounded"
              style={{ color: 'var(--t-faint)' }}
            >
              ‹
            </button>
            <YearInput
              value={liunianYear}
              min={birthYear}
              max={birthYear + 120}
              active={view === 'liunian'}
              onChange={y => { onYearChange(y); onViewChange('liunian'); }}
            />
            <button
              aria-label="下一年"
              onClick={e => { e.stopPropagation(); onYearChange(liunianYear + 1); if (view !== 'liunian') onViewChange('liunian'); }}
              className="text-[9px] w-4 h-4 flex items-center justify-center rounded"
              style={{ color: 'var(--t-faint)' }}
            >
              ›
            </button>
          </div>
        </div>
      </div>

      {/* 叠加四化说明行 */}
      {overlayInfo && (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="flex items-center gap-2 mt-1.5 px-1 flex-wrap"
        >
          <span className="text-[9px]" style={{ color: 'var(--t-faint)' }}>
            {view === 'daxian' ? `${selectedDx?.startAge}–${selectedDx?.endAge}岁` : `${liunianYear}年`}·{overlayInfo.stemName}干四化：
          </span>
          {(['禄', '权', '科', '忌'] as const).map(sh => {
            const starName = Object.keys(overlayInfo.overlay).find(k => overlayInfo.overlay[k] === sh);
            if (!starName) return null;
            return (
              <span key={sh} className="text-[9px] font-medium" style={{ color: SIHUA_COLORS[sh] }}>
                {starName}化{sh}
              </span>
            );
          })}
        </motion.div>
      )}
    </div>
  );
}

/** 年份：显示时是文字，点一下变成输入框，回车或失焦提交。范围外的年份夹到范围内 */
function YearInput({ value, min, max, active, onChange }: { value: number; min: number; max: number; active: boolean; onChange: (y: number) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editing) { inputRef.current?.focus(); inputRef.current?.select(); } }, [editing]);

  const commit = () => {
    setEditing(false);
    const n = parseInt(draft, 10);
    if (!Number.isFinite(n)) return;
    onChange(Math.min(max, Math.max(min, n)));
  };

  if (!editing) {
    return (
      <span
        role="button"
        tabIndex={0}
        aria-label={`流年 ${value}，点击修改`}
        className="text-[10px] font-mono min-w-[28px] text-center cursor-pointer"
        style={{ color: active ? 'var(--t-gold)' : 'var(--t-faint)' }}
        onClick={e => { e.stopPropagation(); setDraft(String(value)); setEditing(true); }}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDraft(String(value)); setEditing(true); } }}
      >
        {value}
      </span>
    );
  }
  return (
    <input
      ref={inputRef}
      type="number"
      inputMode="numeric"
      value={draft}
      min={min}
      max={max}
      aria-label="输入流年年份"
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } if (e.key === 'Escape') setEditing(false); }}
      onClick={e => e.stopPropagation()}
      className="text-[10px] font-mono w-[52px] text-center rounded"
      style={{ background: 'var(--t-card)', border: '1px solid var(--ac-bdr)', color: 'var(--t-text)', padding: '1px 2px' }}
    />
  );
}

function TabButton({
  active,
  onClick,
  children,
  ariaExpanded,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  ariaExpanded?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      aria-expanded={ariaExpanded}
      className="flex-1 py-1.5 text-[10px] font-medium rounded-lg transition-all duration-200"
      style={{
        background: active ? 'rgba(212,168,67,0.12)' : 'transparent',
        color: active ? 'var(--t-gold)' : 'var(--t-faint)',
        border: active ? '1px solid rgba(212,168,67,0.25)' : '1px solid transparent',
        width: '100%',
      }}
    >
      {children}
    </button>
  );
}
