'use client';
import { motion } from 'framer-motion';
import type { Palace, Star } from '@/lib/ziwei/types';
import { STEMS, BRANCHES } from '@/lib/ziwei/constants';
import clsx from 'clsx';

interface ShierShenDisplay {
  boshi: string;
  jiangQian: string;
  suiQian: string;
}

interface PalaceCellProps {
  palace: Palace;
  shierShen?: ShierShenDisplay;
  onClick?: () => void;
  onStarClick?: (star: Star) => void;
  isSelected?: boolean;
  isSanFang?: boolean;
  delay?: number;
  /** 叠加四化：星名 → 四化类型（'禄'/'权'/'科'/'忌'） */
  overlayStarSiHua?: Record<string, string>;
  /** 叠加标签：'年'（流年）或 '限'（大限） */
  overlayLabel?: string;
  /** 点击叠加四化 badge 回调 */
  onSiHuaClick?: (starName: string, siHua: string) => void;
}

/** 四化徽标：颜色来自主题变量（--sihua-*），明暗各一套，不再写死 Tailwind 色 */
const SIHUA_VAR: Record<string, string> = {
  '禄': '--sihua-lu', '权': '--sihua-quan', '科': '--sihua-ke', '忌': '--sihua-ji',
};

const SiHuaBadge = ({
  siHua,
  overlay,
  label,
  onClick,
}: {
  siHua: string;
  overlay?: boolean;
  label?: string;
  onClick?: (e: React.MouseEvent) => void;
}) => {
  const v = SIHUA_VAR[siHua] ?? '--t-faint';
  return (
    <span
      className={clsx(
        'inline-flex items-center text-[8px] px-1 rounded-full border leading-none py-px font-bold ml-1 flex-shrink-0',
        overlay && 'border-dashed opacity-80',
        onClick && 'cursor-pointer hover:opacity-100',
      )}
      style={{
        color: `var(${v})`,
        background: `color-mix(in srgb, var(${v}) 12%, transparent)`,
        borderColor: `color-mix(in srgb, var(${v}) 35%, transparent)`,
      }}
      onClick={onClick}
    >
      {overlay && label && <span className="mr-px opacity-70">{label}</span>}
      {siHua}
    </span>
  );
};

export default function PalaceCell({
  palace, onClick, onStarClick, isSelected, isSanFang, delay = 0,
  overlayStarSiHua, overlayLabel, onSiHuaClick, shierShen,
}: PalaceCellProps) {
  const { branch, stem, name, stars, daXianAge, isCurrentDaXian, isMingGong, isShenGong } = palace;
  const ganzhi = `${STEMS[stem]}${BRANCHES[branch]}`;

  const majorStars = stars.filter(s => s.type === 'major');
  const luckyStars = stars.filter(s => s.type === 'lucky');
  const shaStars = stars.filter(s => s.type === 'sha');
  const minorStars = stars.filter(s => s.type === 'minor');

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.35, delay, ease: 'easeOut' }}
      onClick={onClick}
      className="palace-cell relative flex flex-col p-1.5 cursor-pointer transition-all duration-200 h-full"
      style={{
        minHeight: '90px',
        background: isCurrentDaXian
          ? 'color-mix(in srgb, var(--hl-daxian) 10%, var(--t-bg))'
          : isSelected
          ? 'color-mix(in srgb, var(--hl-select) 16%, var(--t-bg))'
          : isSanFang
          ? 'color-mix(in srgb, var(--hl-sanfang) 8%, var(--t-bg))'
          : isMingGong
          ? 'color-mix(in srgb, var(--hl-ming) 6%, var(--t-bg))'
          : 'var(--t-bg)',
        boxShadow: isCurrentDaXian
          ? 'inset 3px 0 0 color-mix(in srgb, var(--hl-daxian) 55%, transparent)'
          : isSelected
          ? 'inset 0 0 0 1.5px color-mix(in srgb, var(--hl-select) 70%, transparent)'
          : isSanFang
          ? 'inset 0 0 0 1px color-mix(in srgb, var(--hl-sanfang) 35%, transparent)'
          : 'none',
      }}
    >
      {/* 大限年龄 */}
      {daXianAge && (
        <div
          className="absolute top-1 right-1 text-[9px] font-mono tabular-nums"
          style={{ color: isCurrentDaXian ? 'var(--hl-daxian)' : 'var(--t-faint)', opacity: isCurrentDaXian ? 1 : 0.75 }}
        >
          {daXianAge[0]}–{daXianAge[1]}
        </div>
      )}

      {/* 宫名行 */}
      <div className="flex items-center gap-1 mb-0.5 pr-8">
        <span
          className="text-[10px] font-medium tracking-wide"
          style={{ color: isMingGong ? 'var(--hl-ming)' : isShenGong ? 'var(--hl-shen)' : 'var(--t-faint)' }}
        >
          {name}
        </span>
        {isMingGong && (
          <span className="text-[7px] px-0.5 rounded leading-tight" style={{ color: 'var(--hl-ming)', border: '1px solid color-mix(in srgb, var(--hl-ming) 35%, transparent)' }}>命</span>
        )}
        {isShenGong && (
          <span className="text-[7px] px-0.5 rounded leading-tight" style={{ color: 'var(--hl-shen)', border: '1px solid color-mix(in srgb, var(--hl-shen) 35%, transparent)' }}>身</span>
        )}
      </div>

      {/* 干支 */}
      <div className="text-[9px] font-mono mb-1" style={{ color: 'var(--t-faint)', opacity: 0.75 }}>{ganzhi}</div>

      {/* 主星 */}
      <div className="flex flex-col gap-0.5 flex-1">
        {majorStars.length === 0 && (
          <span className="text-[10px] italic" style={{ color: 'var(--t-faint)', opacity: 0.6 }}>空宫</span>
        )}
        {majorStars.map((star) => {
          const overlaySiHua = overlayStarSiHua?.[star.name];
          return (
            <div
              key={star.name}
              className="flex items-center"
              onClick={e => { e.stopPropagation(); onStarClick?.(star); }}
            >
              <span
                className="text-[13px] leading-tight font-bold tracking-tight cursor-pointer transition-all"
                style={{ color: star.brightness === 'dim' ? 'var(--star-major-dim)' : 'var(--star-major)' }}
              >
                {star.name}
              </span>
              {star.siHua && <SiHuaBadge siHua={star.siHua} />}
              {overlaySiHua && (
                <SiHuaBadge
                  siHua={overlaySiHua}
                  overlay
                  label={overlayLabel}
                  onClick={e => {
                    e.stopPropagation();
                    onSiHuaClick?.(star.name, overlaySiHua);
                  }}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* 吉星 */}
      {luckyStars.length > 0 && (
        <div className="flex flex-wrap gap-x-1 mt-0.5">
          {luckyStars.map(s => {
            const overlaySiHua = overlayStarSiHua?.[s.name];
            return (
              <span key={s.name} className="inline-flex items-center text-[9px] leading-tight" style={{ color: 'var(--star-lucky)' }}>
                {s.name}
                {s.siHua && <SiHuaBadge siHua={s.siHua} />}
                {overlaySiHua && (
                  <SiHuaBadge
                    siHua={overlaySiHua}
                    overlay
                    label={overlayLabel}
                    onClick={e => {
                      e.stopPropagation();
                      onSiHuaClick?.(s.name, overlaySiHua);
                    }}
                  />
                )}
              </span>
            );
          })}
        </div>
      )}

      {/* 煞星 */}
      {shaStars.length > 0 && (
        <div className="flex flex-wrap gap-x-1">
          {shaStars.map(s => (
            <span key={s.name} className="text-[9px] leading-tight" style={{ color: 'var(--star-sha)' }}>
              {s.name}{s.siHua && <SiHuaBadge siHua={s.siHua} />}
            </span>
          ))}
        </div>
      )}

      {/* 杂曜 */}
      {minorStars.length > 0 && (
        <div className="flex flex-wrap gap-x-1">
          {minorStars.map(s => (
            <span key={s.name} className="text-[9px] leading-tight" style={{ color: 'var(--star-minor)' }}>
              {s.name}{s.brightnessRaw ? `[${s.brightnessRaw}]` : ''}{s.siHua && <SiHuaBadge siHua={s.siHua} />}
            </span>
          ))}
        </div>
      )}

      {/* 宫底左下角竖排：博士、将前、岁前；三组数据均由 ChartBoard 按当前视图计算。 */}
      {shierShen && (
        <div
          className="flex flex-col items-start mt-1 pt-0.5 text-[8px] leading-tight"
          style={{ borderTop: '1px dashed var(--t-border)', color: 'var(--t-faint)' }}
        >
          <span data-shier-shen="boshi" style={{ color: 'var(--hl-daxian)' }}>{shierShen.boshi}</span>
          <span data-shier-shen="jiangQian">{shierShen.jiangQian}</span>
          <span data-shier-shen="suiQian">{shierShen.suiQian}</span>
        </div>
      )}

    </motion.div>
  );
}
