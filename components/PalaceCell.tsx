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

/**
 * 字号阶梯（全站不得小于 13px，见 globals.css）：
 *   16 主星　14 宫名　13 其余星曜、干支、大限年龄、四化徽标、十二神煞
 * 颜色全部走主题令牌，两套主题下每一种对宫格底色都 ≥4.5:1；
 * 文字上不再叠 opacity——此前「空宫」叠了 0.6 之后实际只有 1.9:1。
 */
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
        'inline-flex items-center text-[13px] leading-none px-[5px] py-[2px] rounded font-semibold ml-[3px] flex-shrink-0',
        onClick && 'cursor-pointer',
      )}
      style={{
        color: `var(${v})`,
        background: `color-mix(in srgb, var(${v}) 10%, transparent)`,
        border: `1px ${overlay ? 'dashed' : 'solid'} color-mix(in srgb, var(${v}) 50%, transparent)`,
      }}
      onClick={onClick}
    >
      {overlay && label && <span className="mr-[2px]">{label}</span>}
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

  const overlayBadge = (star: Star) => {
    const s = overlayStarSiHua?.[star.name];
    if (!s) return null;
    return (
      <SiHuaBadge
        siHua={s}
        overlay
        label={overlayLabel}
        onClick={e => {
          e.stopPropagation();
          onSiHuaClick?.(star.name, s);
        }}
      />
    );
  };

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.35, delay, ease: 'easeOut' }}
      onClick={onClick}
      className="palace-cell relative flex flex-col p-2 cursor-pointer transition-all duration-200 h-full"
      style={{
        minWidth: 0,
        background: isCurrentDaXian
          ? 'color-mix(in srgb, var(--hl-daxian) 10%, var(--t-bg))'
          : isSelected
          ? 'color-mix(in srgb, var(--hl-select) 14%, var(--t-bg))'
          : isSanFang
          ? 'color-mix(in srgb, var(--hl-sanfang) 7%, var(--t-bg))'
          : isMingGong
          ? 'color-mix(in srgb, var(--hl-ming) 5%, var(--t-bg))'
          : 'var(--t-bg)',
        boxShadow: isCurrentDaXian
          ? 'inset 3px 0 0 color-mix(in srgb, var(--hl-daxian) 70%, transparent)'
          : isSelected
          ? 'inset 0 0 0 1.5px color-mix(in srgb, var(--hl-select) 80%, transparent)'
          : isSanFang
          ? 'inset 0 0 0 1px color-mix(in srgb, var(--hl-sanfang) 45%, transparent)'
          : 'none',
      }}
    >
      {/* 宫名行：宫名在左，大限年龄在右 */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <div className="flex items-center gap-1 min-w-0">
          <span
            className="text-[14px] font-medium leading-tight"
            style={{ color: isMingGong ? 'var(--hl-ming)' : isShenGong ? 'var(--hl-shen)' : 'var(--t-text2)' }}
          >
            {name}
          </span>
          {isMingGong && (
            <span className="text-[13px] leading-none px-[3px] rounded" style={{ color: 'var(--hl-ming)', border: '1px solid var(--hl-ming)' }}>命</span>
          )}
          {isShenGong && (
            <span className="text-[13px] leading-none px-[3px] rounded" style={{ color: 'var(--hl-shen)', border: '1px solid var(--hl-shen)' }}>身</span>
          )}
        </div>
        {daXianAge && (
          <span
            className="text-[13px] font-mono tabular-nums leading-tight"
            style={{ color: isCurrentDaXian ? 'var(--hl-daxian)' : 'var(--t-faint)' }}
          >
            {daXianAge[0]}–{daXianAge[1]}
          </span>
        )}
      </div>

      {/* 干支 */}
      <div className="text-[13px] font-mono leading-tight mt-0.5" style={{ color: 'var(--t-faint)' }}>{ganzhi}</div>

      {/* 主星 */}
      <div className="flex flex-col gap-y-0.5 flex-1 mt-1">
        {majorStars.length === 0 && (
          <span className="text-[13px] leading-snug" style={{ color: 'var(--t-faint)' }}>空宫</span>
        )}
        {majorStars.map((star) => (
          <div
            key={star.name}
            className="flex flex-wrap items-center"
            onClick={e => { e.stopPropagation(); onStarClick?.(star); }}
          >
            <span
              className="text-[16px] leading-snug font-semibold tracking-tight cursor-pointer transition-all"
              style={{ color: star.brightness === 'dim' ? 'var(--star-major-dim)' : 'var(--star-major)' }}
            >
              {star.name}
            </span>
            {star.siHua && <SiHuaBadge siHua={star.siHua} />}
            {overlayBadge(star)}
          </div>
        ))}
      </div>

      {/* 吉星 */}
      {luckyStars.length > 0 && (
        <div className="flex flex-wrap gap-x-1.5 gap-y-0.5 mt-1">
          {luckyStars.map(s => (
            <span key={s.name} className="inline-flex items-center text-[13px] leading-[1.45]" style={{ color: 'var(--star-lucky)' }}>
              {s.name}
              {s.siHua && <SiHuaBadge siHua={s.siHua} />}
              {overlayBadge(s)}
            </span>
          ))}
        </div>
      )}

      {/* 煞星 */}
      {shaStars.length > 0 && (
        <div className="flex flex-wrap gap-x-1.5 gap-y-0.5 mt-0.5">
          {shaStars.map(s => (
            <span key={s.name} className="inline-flex items-center text-[13px] leading-[1.45]" style={{ color: 'var(--star-sha)' }}>
              {s.name}{s.siHua && <SiHuaBadge siHua={s.siHua} />}
            </span>
          ))}
        </div>
      )}

      {/* 杂曜 */}
      {minorStars.length > 0 && (
        <div className="flex flex-wrap gap-x-1.5 gap-y-0.5 mt-0.5">
          {minorStars.map(s => (
            <span key={s.name} className="inline-flex items-center text-[13px] leading-[1.45]" style={{ color: 'var(--star-minor)' }}>
              {s.name}{s.brightnessRaw ? `[${s.brightnessRaw}]` : ''}{s.siHua && <SiHuaBadge siHua={s.siHua} />}
            </span>
          ))}
        </div>
      )}

      {/* 十二神煞：博士、将前、岁前排成一行（放不下时自动换行），由 ChartBoard 按当前视图计算 */}
      {shierShen && (
        <div
          className="flex flex-wrap gap-x-2.5 gap-y-0.5 mt-1.5 pt-1 text-[13px] leading-tight"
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
