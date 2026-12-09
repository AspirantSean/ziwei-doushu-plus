'use client';
/**
 * 名字解读 · 事实层。程序核实的全部事实，不经过 AI：
 *   需要注意的地方 → 分项标签 → 逐字事实（含姓）→ 出处、谐音、音律、字形、五格 → 出生信息与生肖、八字 → 父母关系 → 说明
 */
import type { CSSProperties } from 'react';
import { SHICHEN_NAMES } from '@/lib/qiming/bazi';
import type { DimensionLabel, InterpretChar, InterpretResult } from '@/lib/qiming/interpret-types';

const SECTION: CSSProperties = { fontSize: 14, fontWeight: 500, letterSpacing: '0.12em', color: 'var(--tx-2)', margin: '0 0 10px' };
const ROW: CSSProperties = { display: 'flex', gap: 12, padding: '9px 0', borderTop: '1px solid var(--bdr)', fontSize: 14, lineHeight: 1.7, color: 'var(--tx-1)' };
const ROW_LABEL: CSSProperties = { flex: '0 0 96px', color: 'var(--tx-3)', flexShrink: 0 };
const SMALL: CSSProperties = { fontSize: 13, color: 'var(--tx-3)', lineHeight: 1.65 };
const BOX: CSSProperties = { border: '1px solid var(--bdr)', borderRadius: 'var(--r-md)', padding: '14px 16px', background: 'var(--bg-card)' };

/** 分项标签的颜色：好与差都只用深浅表示，不用红绿——不打分，不做评判 */
const LABEL_TONE: Record<DimensionLabel, string> = {
  优: 'var(--ac)', 良: 'var(--ac)', 中: 'var(--tx-1)', 弱: 'var(--tx-1)', 未计: 'var(--tx-3)',
};

function Pill({ children, tone, dashed }: { children: string; tone: string; dashed?: boolean }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', fontSize: 13, lineHeight: 1.3, padding: '3px 10px', borderRadius: 'var(--r-pill)',
      color: tone, border: `1px ${dashed ? 'dashed' : 'solid'} color-mix(in srgb, ${tone} 45%, transparent)`, background: 'transparent', whiteSpace: 'nowrap',
    }}>
      {children}
    </span>
  );
}

/** 一个字的一格事实：「标签 值」 */
function Fact({ k, v, title }: { k: string; v: string; title?: string }) {
  return (
    <span title={title} style={{ display: 'inline-flex', alignItems: 'baseline', gap: 5, fontSize: 13, lineHeight: 1.6, color: 'var(--tx-1)', whiteSpace: 'nowrap' }}>
      <span style={{ color: 'var(--tx-3)' }}>{k}</span>{v}
    </span>
  );
}

const dash = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? '—' : String(v));

function CharRow({ ch, isSurname }: { ch: InterpretChar; isSurname?: boolean }) {
  const zodiacLine = ch.zodiac.length
    ? ch.zodiac.map(z => `属${z.zodiac}：${z.verdict}${z.reasons.length ? `（${z.reasons.join('；')}）` : ''}`).join('　')
    : '';
  return (
    <div style={{ display: 'flex', gap: 16, padding: '14px 0', borderTop: '1px solid var(--bdr)' }}>
      <div style={{ flex: '0 0 auto', textAlign: 'center', minWidth: 56 }}>
        <div style={{ fontSize: 36, fontWeight: 600, lineHeight: 1.15, color: 'var(--tx-0)' }} lang="zh-Hans">{ch.char}</div>
        <div style={{ fontSize: 12, color: 'var(--tx-3)', marginTop: 4 }}>{isSurname ? '姓' : '名'}</div>
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px' }}>
          <Fact k="读音" v={ch.found ? `${ch.pinyin}${ch.isPolyphonic ? '（多音字）' : ''}` : '未收录'} />
          <Fact
            k="五行"
            v={ch.wx ?? (ch.disputed ? '各来源不一致' : '未收录')}
            title={ch.disputed ? '不同的来源对这个字的五行归类不一致，没有计入五行相关的判断' : undefined}
          />
          <Fact k="康熙笔画" v={dash(ch.kx)} />
          <Fact k="简体笔画" v={dash(ch.bs)} />
          <Fact k="部首" v={dash(ch.rad)} />
          <Fact k="结构" v={dash(ch.st)} />
          {ch.runtime && ch.found && <Fact k="" v="†" title="不在起名常用字库里，取自康熙字表，未经人工核对" />}
        </div>
        {ch.def && <div style={{ fontSize: 14, lineHeight: 1.7, color: 'var(--tx-1)', marginTop: 6 }}>释义：{ch.def}</div>}
        {zodiacLine && <div style={{ ...SMALL, marginTop: 6 }}>生肖字根：{zodiacLine}</div>}
      </div>
    </div>
  );
}

function baziText(r: InterpretResult): string {
  if (r.baziExact) {
    const a = r.baziExact;
    const strength = a.strength === '中' ? '中和' : `偏${a.strength}`;
    const wx = r.chars.map(ch => ch.wx ?? '未知').join('') || '未知';
    return `出生时辰的日主属${a.dayMaster}，${strength}；喜用神为 ${a.yong.join('、')}。名字用字的五行为 ${wx}${r.affinity !== null ? `，对喜用神的补益 ${r.affinity} / 100` : '（五行未知，未计）'}。`;
  }
  if (!r.bazi) return '';
  const top = r.bazi.top.slice(0, 2).map(t => `${t.wx}（约 ${Math.round(t.share * 100)}%）`).join('、');
  const name = r.chars.map(ch => ch.wx ?? '未知').join('') || '未知';
  if (r.birth.kind === 'born-unknown') {
    return `时辰不详，这一天十二个时辰的喜用神：${top}。只作参考。`;
  }
  const hours = r.bestHours?.hours.length
    ? `这个名字最宜的出生时辰：${r.bestHours.hours.map(h => SHICHEN_NAMES[h] + '时').join('、')}${r.bestHours.second.length ? `；次宜 ${r.bestHours.second.map(h => SHICHEN_NAMES[h] + '时').join('、')}` : ''}。`
    : '各时辰的补益差别不大，没有特别宜的时辰。';
  const spread = r.affinity === null ? '各时辰的喜用神不够集中，八字这一项只作参考。' : '';
  return `范围内最常见的喜用神：${top}。名字用字的五行为 ${name}。${hours}${spread}`;
}

export default function InterpretFacts({ r }: { r: InterpretResult }) {
  const anyRuntime = [...r.surnameChars, ...r.chars].some(ch => ch.runtime && ch.found);
  const labels: Array<[string, DimensionLabel]> = [
    ['出处', r.labels.source], ['音律', r.labels.phonetics], ['字形', r.labels.shape], ['生肖', r.labels.zodiac], ['八字', r.labels.bazi],
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      {/* 需要注意的地方 */}
      {r.issues.length > 0 && (
        <section role="note" aria-label="需要注意的地方" style={{ ...BOX, borderColor: 'color-mix(in srgb, var(--ac) 50%, transparent)', background: 'var(--ac-bg)' }}>
          <h3 style={{ ...SECTION, color: 'var(--ac)', marginBottom: 6 }}>需要注意的地方</h3>
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {r.issues.map((s, i) => (
              <li key={i} style={{ fontSize: 14, lineHeight: 1.7, color: 'var(--tx-1)', display: 'flex', gap: 8 }}>
                <span aria-hidden="true" style={{ color: 'var(--ac)' }}>·</span>{s}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 分项标签 */}
      <section aria-label="分项判断">
        <h3 style={SECTION}>分项判断</h3>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {labels.map(([k, v]) => (
            <Pill key={k} tone={LABEL_TONE[v]} dashed={v === '未计'}>{`${k} ${v}`}</Pill>
          ))}
        </div>
        <p style={{ ...SMALL, margin: '8px 0 0' }}>只分项、不打总分。没填出生信息时，生肖与八字两项不计。</p>
      </section>

      {/* 逐字事实 */}
      <section aria-label="逐字事实">
        <h3 style={SECTION}>逐字事实{anyRuntime && <span style={{ fontWeight: 400, letterSpacing: 0 }}>　<small>† 不在起名常用字库里，取自康熙字表，未经人工核对</small></span>}</h3>
        <div style={{ borderTop: '1px solid var(--bdr)' }}>
          {r.surnameChars.map(ch => <CharRow key={`s-${ch.char}`} ch={ch} isSurname />)}
          {r.chars.map(ch => <CharRow key={ch.char} ch={ch} />)}
        </div>
      </section>

      {/* 出处、谐音、音律、字形、五格 */}
      <section aria-label="出处与音形">
        <h3 style={{ ...SECTION, marginBottom: 0 }}>出处与音形</h3>
        <dl style={{ margin: 0 }}>
          <div style={ROW}>
            <dt style={ROW_LABEL}>出处</dt>
            <dd style={{ margin: 0, flex: 1, minWidth: 0 }}>
              {r.source ? (
                <>
                  <div style={{ color: 'var(--tx-0)' }}>「{r.source.text}」</div>
                  <div style={SMALL}>{r.source.collection}·{r.source.title}{r.source.author ? `　${r.source.author}` : ''}　·　{r.source.match === 'contiguous' ? '名字连着出自此句' : '名字各字均见于此句'}</div>
                </>
              ) : (
                <span style={{ color: 'var(--tx-2)' }}>在已收录的诗文里没有找到出处</span>
              )}
            </dd>
          </div>
          <div style={ROW}>
            <dt style={ROW_LABEL}>谐音检查</dt>
            <dd style={{ margin: 0, flex: 1 }}>{r.homophone ? <>全名连读接近「<strong style={{ color: 'var(--tx-0)' }}>{r.homophone}</strong>」</> : r.surname ? '全名连读没有撞上负面词' : '没有填姓氏，只查了名的连读，没有撞上负面词'}</dd>
          </div>
          <div style={ROW}>
            <dt style={ROW_LABEL}>音律</dt>
            <dd style={{ margin: 0, flex: 1 }}>{r.phonetics.summary}{r.phonetics.score < 100 ? `（得分 ${r.phonetics.score}）` : ''}</dd>
          </div>
          <div style={ROW}>
            <dt style={ROW_LABEL}>字形</dt>
            <dd style={{ margin: 0, flex: 1 }}>{r.shape.summary}{r.shape.score < 100 ? `（得分 ${r.shape.score}）` : ''}</dd>
          </div>
          {r.wuge && (
            <div style={ROW}>
              <dt style={ROW_LABEL}>五格</dt>
              <dd style={{ margin: 0, flex: 1 }}>
                天格 {r.wuge.grids.tian}（{r.wuge.levels.tian}）　人格 {r.wuge.grids.ren}（{r.wuge.levels.ren}）　地格 {r.wuge.grids.di}（{r.wuge.levels.di}）　总格 {r.wuge.grids.zong}（{r.wuge.levels.zong}）　三才 {r.wuge.sancai.combo}（{r.wuge.sancai.level}）
                <span style={SMALL}>　按康熙笔画，仅供参考</span>
              </dd>
            </div>
          )}
        </dl>
      </section>

      {/* 出生信息、生肖、八字 */}
      {r.birth.kind !== 'none' && (
        <section aria-label="生肖与八字">
          <h3 style={{ ...SECTION, marginBottom: 0 }}>生肖与八字</h3>
          <dl style={{ margin: 0 }}>
            <div style={ROW}>
              <dt style={ROW_LABEL}>出生信息</dt>
              <dd style={{ margin: 0, flex: 1 }}>{r.birth.text}{r.zodiacs.length ? `　生肖：${r.zodiacs.join('、')}${r.birth.kind === 'due' ? '（按预产期推算，跨春节时是其中之一）' : ''}` : ''}</dd>
            </div>
            {r.parents.map(p => (
              <div key={p.parent} style={ROW}>
                <dt style={ROW_LABEL}>{p.parent}</dt>
                <dd style={{ margin: 0, flex: 1 }}>{p.zodiac ? `属${p.zodiac}` : ''}{r.zodiacs.length ? `，与这个名字的主人的生肖${p.label}${p.text ? `：${p.text}` : ''}` : ''}</dd>
              </div>
            ))}
            <div style={ROW}>
              <dt style={ROW_LABEL}>八字喜用神</dt>
              <dd style={{ margin: 0, flex: 1 }}>{baziText(r)}</dd>
            </div>
          </dl>
        </section>
      )}

      {/* 说明 */}
      {r.notes.length > 0 && (
        <p style={{ ...SMALL, margin: 0 }}>
          说明：{r.notes.join('；')}。
        </p>
      )}
    </div>
  );
}
