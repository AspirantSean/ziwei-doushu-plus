'use client';
import { useState, type CSSProperties } from 'react';

/**
 * 「方法说明」折叠块：写清每个维度怎么算、哪里是简化推算、五格开关的立场。
 * 这个功能的可信度全靠把口径摊开说清楚，不能省。
 */
export default function MethodNotes() {
  const [open, setOpen] = useState(false);
  const h: CSSProperties = { fontSize: 13, fontWeight: 600, color: 'var(--tx-1)', margin: '14px 0 4px' };
  const p: CSSProperties = { fontSize: 12, color: 'var(--tx-2)', lineHeight: 1.8, margin: 0 };
  return (
    <div style={{ background: 'var(--bg-card)', border: '1px solid var(--bdr)', borderRadius: 'var(--r-lg)', padding: '18px 20px' }}>
      <button type="button" onClick={() => setOpen(o => !o)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 13, color: 'var(--ac)', letterSpacing: '0.1em' }}>
        {open ? '收起方法说明 ▴' : '方法说明：每个维度怎么算、哪里是简化推算 ▾'}
      </button>
      {open && (
        <div style={{ marginTop: 8 }}>
          <div style={h}>总原则</div>
          <p style={p}>
            孩子还没出生，八字、紫微这类依赖准确出生时间的方法现在只能预推。所以候选名的排序主干只用不依赖出生时间的方法；
            依赖出生时间的只作参考，并标明「按预产期范围估算，出生后需复核」。不给孩子排紫微盘——时辰不确定，排出来没有意义。
          </p>
          <div style={h}>排序怎么来的</div>
          <p style={p}>
            先过硬性条件，不过即淘汰：字都在字库内；不含避讳字；字辈位置正确；不含宝宝生肖的忌字根；全名不撞负面谐音；五格开关打开时五格、三才为吉。
            通过的再按五个维度计分，折成五星：出处 25、音律 25、生肖字根 20、八字参考 15、字形 15；没填预产期范围时，八字参考不计，权重分给其余四项。
            「寓意」好坏没有客观标准，不计分，由 AI 用文字说明。
          </p>
          <div style={h}>各维度口径</div>
          <p style={p}>
            · 出处：名字必须能在内置的公版诗文语料里逐字找到才给分（连着出现满分，各字分散出现八成）；语料外没有出处，AI 编的出处一律不显示。<br />
            · 音律：相邻字同声调、同声母、同韵母会扣分，姓名各字声调完全相同再扣；多音字会扣分并提示。谐音无法穷举，请自行朗读确认。<br />
            · 生肖：只收各来源一致的宜忌字根，有分歧的记中性；字的本命字根不判吉凶。对任一生肖判「忌」即淘汰。<br />
            · 八字参考：简化扶抑法——看年月日时四柱，按五行权重判断日主强弱取喜用神（月令权重加倍）。预产期是一个范围、时辰完全未知，所以把范围内「每天 × 十二时辰」逐个推算，再按时辰汇总。每个候选名字标注「最宜时辰」：该名字用字的五行在哪个时辰最能补益喜用神；排序时按最宜时辰的补益计分。时柱按时干、时支全算；晚子时按次日排盘，归入次日。<br />
            · 字形：看简体笔画的繁简与匀称，只关乎书写，不论吉凶。<br />
            · 五格（开关）：按康熙笔画算五格与三才，查 81 数理与三才 125 组的吉凶表。筛选按通行的「三才优先」：三才须为大吉或吉，人格、地格、总格不能是凶；天格由姓氏决定、外格各派分歧大，不论。
          </p>
          <div style={h}>关于五格与倪师的态度</div>
          <p style={p}>
            倪师在《天纪》第一讲把流行的笔画姓名学当作待检验的假设，以「同名同姓、同为三十五划而际遇不同」质疑它，认为名字的价值在意义而不在笔画。
            本功能默认不按五格判断；打开开关后才计算，并在筛选时作为硬性条件。
          </p>
          <div style={h}>父母信息怎么用</div>
          <p style={p}>
            父母的紫微盘只取命宫、福德宫、子女宫，写成一段气质描述供 AI 取意，不参与排序。
            宝宝与父母的生肖关系（六合、六冲、相刑等）只按出生年份推算，作为家庭提示；若相冲、相刑、相害，AI 会优先用宝宝生肖的六合、三合字根调和。
            孩子出生后，可用「合盘分析」做完整的紫微合盘。
          </p>
          <div style={h}>字库与五行</div>
          <p style={p}>
            字的五行采用《康熙字典》引擎（shunshi-kangxi-core，MIT）的归类，来源不一致的字不收；少数字与常见起名网站不同。数据来源与许可详见仓库 lib/qiming/data/README.md。
          </p>
        </div>
      )}
    </div>
  );
}
