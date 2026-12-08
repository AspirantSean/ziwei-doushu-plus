'use client';
import type { CSSProperties } from 'react';
import { NAME_STYLES, type NameGender, type NameStyle } from '@/lib/qiming/types';

export interface NamingOptions {
  surname: string;
  gender: NameGender;
  dueStart: string;
  dueEnd: string;
  avoidChars: string;
  avoidHomophone: boolean;
  generationChar: string;
  siblingNames: string;
  styles: NameStyle[];
  nameLength: 1 | 2;
  useWuge: boolean;
}

export const DEFAULT_OPTIONS: NamingOptions = {
  surname: '',
  gender: 'unknown',
  dueStart: '',
  dueEnd: '',
  avoidChars: '',
  avoidHomophone: false,
  generationChar: '',
  siblingNames: '',
  styles: [],
  nameLength: 2,
  useWuge: false,
};

interface Props {
  value: NamingOptions;
  onChange: (next: NamingOptions) => void;
}

const GENDERS: { key: NameGender; label: string }[] = [
  { key: 'boy', label: '男孩' },
  { key: 'girl', label: '女孩' },
  { key: 'unknown', label: '还不知道' },
];

export default function NamingOptions({ value, onChange }: Props) {
  const set = <K extends keyof NamingOptions>(key: K, v: NamingOptions[K]) => onChange({ ...value, [key]: v });
  const toggleStyle = (s: NameStyle) =>
    set('styles', value.styles.includes(s) ? value.styles.filter(x => x !== s) : [...value.styles, s]);

  const pill = (active: boolean): CSSProperties => ({
    fontSize: 14, padding: '6px 14px', borderRadius: 'var(--r-pill)', cursor: 'pointer',
    border: `1px solid ${active ? 'var(--ac-bdr)' : 'var(--bdr-med)'}`,
    background: active ? 'var(--ac-bg)' : 'transparent',
    color: active ? 'var(--ac)' : 'var(--tx-2)',
    transition: 'all .15s',
  });
  const row: CSSProperties = { display: 'grid', gridTemplateColumns: '96px 1fr', gap: 12, alignItems: 'start' };
  const label: CSSProperties = { fontSize: 14, color: 'var(--tx-3)', letterSpacing: '0.1em', paddingTop: 8 };
  const hint: CSSProperties = { fontSize: 13, color: 'var(--tx-3)', marginTop: 6, lineHeight: 1.6 };
  const input = { className: 'input-base', style: { fontSize: 14, padding: '7px 10px', borderRadius: 'var(--r-sm)', width: '100%' } };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={row}>
        <label htmlFor="no-surname" style={label}>姓氏</label>
        <div>
          <input
            {...input}
            id="no-surname"
            value={value.surname}
            onChange={e => set('surname', e.target.value)}
            placeholder="默认取爸爸姓名的第一个字，可改；双姓直接连写，如「张李」"
            maxLength={2}
          />
        </div>
      </div>

      <div style={row}>
        <span style={label}>宝宝性别</span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {GENDERS.map(g => (
            <button key={g.key} type="button" style={pill(value.gender === g.key)} onClick={() => set('gender', g.key)}>
              {g.label}
            </button>
          ))}
        </div>
        <div style={{ gridColumn: 2, ...hint, marginTop: -6 }}>
          选「还不知道」时，男孩名、女孩名、男女通用名各给一组。
        </div>
      </div>

      <div style={row}>
        <label htmlFor="no-dueStart" style={label}>预产期范围</label>
        <div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input {...input} id="no-dueStart" type="date" value={value.dueStart} onChange={e => set('dueStart', e.target.value)} max={value.dueEnd || undefined} />
            <span style={{ color: 'var(--tx-3)', fontSize: 14 }}>至</span>
            <input {...input} type="date" value={value.dueEnd} onChange={e => set('dueEnd', e.target.value)} min={value.dueStart || undefined} />
          </div>
          <div style={hint}>可留空。填了才算生肖宜忌和八字喜用神；最长 120 天。</div>
        </div>
      </div>

      <div style={row}>
        <span style={label}>名字字数</span>
        <div style={{ display: 'flex', gap: 8 }}>
          {([2, 1] as const).map(n => (
            <button key={n} type="button" style={pill(value.nameLength === n)} onClick={() => set('nameLength', n)}>
              {n === 2 ? '双名' : '单名'}
            </button>
          ))}
        </div>
      </div>

      <div style={row}>
        <span style={label}>风格偏好</span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {NAME_STYLES.map(s => (
            <button key={s.key} type="button" style={pill(value.styles.includes(s.key))} onClick={() => toggleStyle(s.key)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div style={row}>
        <label htmlFor="no-avoidChars" style={label}>避讳字</label>
        <div>
          <input {...input} id="no-avoidChars" value={value.avoidChars} onChange={e => set('avoidChars', e.target.value)} placeholder="长辈名字里要避开的字，如：德 明 华" maxLength={40} />
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8, fontSize: 14, color: 'var(--tx-2)', cursor: 'pointer' }}>
            <input type="checkbox" checked={value.avoidHomophone} onChange={e => set('avoidHomophone', e.target.checked)} />
            连同同音字一起避（拼音相同、不计声调）
          </label>
        </div>
      </div>

      <div style={row}>
        <label htmlFor="no-generationChar" style={label}>字辈</label>
        <div>
          <input {...input} id="no-generationChar" value={value.generationChar} onChange={e => set('generationChar', e.target.value)} placeholder="可选。固定放在名字的第一个字" maxLength={1} />
        </div>
      </div>

      <div style={row}>
        <label htmlFor="no-siblingNames" style={label}>已有子女</label>
        <div>
          <input {...input} id="no-siblingNames" value={value.siblingNames} onChange={e => set('siblingNames', e.target.value)} placeholder="可选。哥哥姐姐的名字，供参考风格" maxLength={60} />
        </div>
      </div>

      <div style={row}>
        <span style={label}>五格数理</span>
        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 14, color: 'var(--tx-2)', cursor: 'pointer', lineHeight: 1.6 }}>
          <input type="checkbox" style={{ marginTop: 3 }} checked={value.useWuge} onChange={e => set('useWuge', e.target.checked)} />
          <span>按传统五格数理筛选（默认关闭）。倪师对按笔画数论吉凶的姓名学持保留态度，认为名字的价值在意义不在笔画；打开后只保留五格、三才为吉的名字。</span>
        </label>
      </div>
    </div>
  );
}
