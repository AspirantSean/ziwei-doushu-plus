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

/** 年份步进器的 ‹ › ：44px 高（手机上够点）；文字 14px 起，不再有 9px、10px 的字 */
const STEP_BTN = 'inline-flex items-center justify-center w-11 h-11 rounded-full text-[20px] leading-none transition-colors hover:bg-[color:var(--ac-bg)]';
const STEP_STYLE = { color: 'var(--t-text2)', background: 'transparent', border: 'none', cursor: 'pointer', padding: 0 } as React.CSSProperties;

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
  const birthYear = chart.birthInfo?.year ?? liunianYear;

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
  const stepYear = (delta: number) => {
    onYearChange(liunianYear + delta);
    if (view !== 'liunian') onViewChange('liunian');
  };
  const yearInput = (
    <YearInput
      value={liunianYear}
      min={birthYear}
      max={birthYear + 120}
      active={view === 'liunian'}
      onChange={y => { onYearChange(y); onViewChange('liunian'); }}
    />
  );

  return (
    <div className="mb-3">
      {/* Tab 行 */}
      <div
        className="flex items-center rounded-2xl p-1 gap-1"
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
        <div ref={dxRef} className="relative flex-1 min-w-0">
          <TabButton
            active={view === 'daxian'}
            onClick={() => { setDxOpen(o => !o); if (view !== 'daxian') onViewChange('daxian'); }}
            ariaExpanded={dxOpen}
          >
            {selectedDx ? `大限 ${selectedDx.startAge}–${selectedDx.endAge}` : '大限'}
            <span style={{ fontSize: 13, marginLeft: 4 }}>{dxOpen ? '▴' : '▾'}</span>
          </TabButton>
          {dxOpen && chart.daXians.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: -4, x: '-50%' }}
              animate={{ opacity: 1, y: 0, x: '-50%' }}
              transition={{ duration: 0.15 }}
              // 以大限 tab 为中心展开，宽度不限于 tab 本身（手机上 tab 只有三分之一屏宽）
              className="absolute left-1/2 z-20 mt-1 p-1.5 rounded-2xl w-[min(92vw,440px)]"
              style={{ background: 'var(--t-surface)', border: '1px solid var(--t-border)', boxShadow: 'var(--sh-md)' }}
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
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onClick={() => { onDaxianChange(i); onViewChange('daxian'); setDxOpen(false); }}
                      className="text-left px-2.5 py-2 min-h-[44px] rounded-xl transition-all duration-150"
                      style={{
                        fontSize: 14,
                        background: isActive ? 'var(--ac-bg)' : 'transparent',
                        border: `1px solid ${isActive ? 'var(--ac-bdr)' : isNow ? 'var(--t-border)' : 'transparent'}`,
                        color: isActive ? 'var(--ac)' : 'var(--t-text2)',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{dx.startAge}–{dx.endAge}</div>
                      <div style={{ fontSize: 13 }}>{dx.palaceName}{isNow ? ' · 现在' : ''}</div>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </div>

        {/* 流年 — 年份可直接输入，也可 ‹ ›；手机上步进器另起一行（见下） */}
        <div
          className="relative flex-1 min-w-0 flex items-center justify-center rounded-full px-1 transition-all duration-200"
          style={{
            minHeight: 44,
            background: view === 'liunian' ? 'var(--ac-bg)' : 'transparent',
            border: `1px solid ${view === 'liunian' ? 'var(--ac-bdr)' : 'transparent'}`,
          }}
        >
          <button
            type="button"
            onClick={() => onViewChange('liunian')}
            className="text-[14px] font-medium min-h-[44px] px-2 rounded-full whitespace-nowrap"
            style={{ color: view === 'liunian' ? 'var(--ac)' : 'var(--t-text2)', background: 'transparent', border: 'none', cursor: 'pointer' }}
          >
            流年
          </button>
          <div className="hidden sm:flex items-center gap-1">
            <button type="button" aria-label="上一年" className={STEP_BTN} style={STEP_STYLE} onClick={e => { e.stopPropagation(); stepYear(-1); }}>
              ‹
            </button>
            {yearInput}
            <button type="button" aria-label="下一年" className={STEP_BTN} style={STEP_STYLE} onClick={e => { e.stopPropagation(); stepYear(1); }}>
              ›
            </button>
          </div>
          <span className="sm:hidden text-[14px] font-mono tabular-nums" style={{ color: 'var(--t-text2)' }}>{liunianYear}</span>
        </div>
      </div>

      {/* 手机（<640）：流年视图下，年份步进器单独一行，按钮 44px 好点 */}
      {view === 'liunian' && (
        <div className="flex sm:hidden items-center justify-center gap-2 mt-2">
          <button type="button" aria-label="上一年" className={STEP_BTN} style={{ ...STEP_STYLE, background: 'var(--t-surface)' }} onClick={() => stepYear(-1)}>
            ‹
          </button>
          {yearInput}
          <button type="button" aria-label="下一年" className={STEP_BTN} style={{ ...STEP_STYLE, background: 'var(--t-surface)' }} onClick={() => stepYear(1)}>
            ›
          </button>
        </div>
      )}

      {/* 叠加四化说明行 */}
      {overlayInfo && (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="flex items-center gap-x-2 gap-y-1 mt-2 px-1 flex-wrap"
        >
          <span className="text-[14px]" style={{ color: 'var(--t-text2)' }}>
            {view === 'daxian' ? `${selectedDx?.startAge}–${selectedDx?.endAge}岁` : `${liunianYear}年`}·{overlayInfo.stemName}干四化：
          </span>
          {(['禄', '权', '科', '忌'] as const).map(sh => {
            const starName = Object.keys(overlayInfo.overlay).find(k => overlayInfo.overlay[k] === sh);
            if (!starName) return null;
            return (
              <span key={sh} className="text-[14px] font-medium" style={{ color: SIHUA_COLORS[sh] }}>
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
        className="text-[15px] font-mono tabular-nums min-w-[60px] md:min-w-[72px] min-h-[44px] inline-flex items-center justify-center text-center cursor-pointer rounded-full"
        style={{ color: active ? 'var(--ac)' : 'var(--t-text2)' }}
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
      className="text-[15px] font-mono w-[76px] h-[44px] text-center rounded-full"
      style={{ background: 'var(--t-card)', border: '1px solid var(--ac-bdr)', color: 'var(--t-text)' }}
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
      type="button"
      onClick={onClick}
      aria-expanded={ariaExpanded}
      className="flex-1 min-h-[44px] py-2 px-3 text-[14px] font-medium rounded-full transition-all duration-200 whitespace-nowrap"
      style={{
        background: active ? 'var(--ac-bg)' : 'transparent',
        color: active ? 'var(--ac)' : 'var(--t-text2)',
        border: `1px solid ${active ? 'var(--ac-bdr)' : 'transparent'}`,
        width: '100%',
        cursor: 'pointer',
      }}
    >
      {children}
    </button>
  );
}
