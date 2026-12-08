/**
 * 起名引擎回归（不依赖生成数据与新增依赖的部分）：生肖地支关系、字根判定、八字、五格、网址参数。
 * 依赖字库与 pinyin-pro 的用例在 qiming-data.test.ts。
 */
import assert from 'node:assert/strict';
import { relationsBetween, summarizeRelations, judgeChar, ZODIAC_RULES, ZODIAC_LIST } from '../../lib/qiming/zodiac';
import { analyzeDay, analyzeHour, summarizeRange, baziAffinity, affinityByShichen, MAX_RANGE_DAYS } from '../../lib/qiming/bazi';
import { namingRequestToParams, paramsToNamingRequest } from '../../lib/qiming/share';
import type { NamingRequest } from '../../lib/qiming/types';

// ─── 地支关系 ──────────────────────────────────────────────
{
  const rel = (a: string, b: string) => relationsBetween(a, b).slice().sort().join(',');
  assert.equal(rel('子', '丑'), '三会,六合', '子丑：既六合，又在亥子丑三会里');
  assert.equal(rel('丑', '子'), '三会,六合', '关系是对称的');
  assert.equal(rel('子', '午'), '六冲', '子午六冲');
  assert.equal(rel('子', '未'), '六害', '子未六害');
  assert.equal(rel('子', '卯'), '相刑', '子卯相刑');
  assert.equal(rel('子', '辰'), '三合', '申子辰三合');
  assert.equal(rel('巳', '申'), '六合,相刑', '巳申既六合又相刑（合中带刑）');
  assert.equal(rel('子', '子'), '', '本命不判关系');
  assert.equal(rel('X', '子'), '', '非法地支');

  const s = summarizeRelations(['六合', '相刑']);
  assert.equal(s.label, '刑', '冲刑害优先于合');
  assert.ok(s.text.includes('合中带刑'), '合中带刑要写明');
  assert.equal(summarizeRelations(['六合']).label, '合');
  assert.equal(summarizeRelations(['六害']).label, '害');
  assert.equal(summarizeRelations([]).label, '平');
}

// ─── 字根判定 ──────────────────────────────────────────────
{
  assert.equal(ZODIAC_LIST.length, 12);
  for (const z of ZODIAC_LIST) {
    const r = ZODIAC_RULES[z];
    // 两层结论相反的字根必须落到 mixed，不能留在 xi 或 ji 里
    for (const root of Object.keys(r.mixed)) {
      assert.ok(!(root in r.xi) && !(root in r.ji), `${z}：${root} 已判参半，就不能再判宜或忌`);
    }
    for (const root of Object.keys(r.own)) {
      assert.ok(!(root in r.xi) && !(root in r.ji) && !(root in r.mixed), `${z}：本命字根 ${root} 应保持中性`);
    }
  }
  // 鼠：宀 宜（有洞可栖）；日 忌（见日不宁）
  assert.equal(judgeChar('鼠', '宇', '宀').verdict, '宜');
  assert.equal(judgeChar('鼠', '晨', '日').verdict, '忌');
  // 龙：氵 宜、得水而腾；「辰」是龙的本命字根，中性
  assert.equal(judgeChar('龙', '泽', '氵').verdict, '宜');
  assert.equal(judgeChar('龙', '辰', '辰').verdict, '本命');
  // 牛为素食：肉（月/心/忄）忌
  assert.equal(judgeChar('牛', '慧', '心').verdict, '忌');
  // 没有任何字根命中 → 平
  assert.equal(judgeChar('牛', '甲', '').verdict, '平');
  // 地支层权重 2：兔见「未」（三合，习性层无条目）为 宜
  assert.equal(judgeChar('兔', '味', '未口').verdict, '宜');
}

// ─── 八字（简化扶抑法）──────────────────────────────────────
{
  const d = analyzeDay({ year: 2027, month: 2, day: 10 });
  assert.ok(d, '能分析 2027-02-10');
  assert.equal(d.date, '2027-02-10');
  assert.ok(['木', '火', '土', '金', '水'].includes(d.dayMaster));
  assert.ok(d.yong.length >= 1 && d.yong.length <= 2);
  assert.equal(analyzeDay({ year: 2027, month: 13, day: 40 })?.date ?? null, null, '非法日期返回 null');

  // 时辰：同一天的时柱随时辰变化，晚子时按次日排盘
  const h0 = analyzeHour({ year: 2027, month: 3, day: 1 }, 0);
  const h11 = analyzeHour({ year: 2027, month: 3, day: 1 }, 11);
  assert.ok(h0 && h11, '能按时辰分析');
  assert.equal(h0.shichen, 0);
  assert.equal(h0.dayMaster, h11.dayMaster, '同一天不同时辰，日主不变');
  assert.equal(analyzeHour({ year: 2027, month: 3, day: 1 }, 12), null, '非法时辰返回 null');
  const d0 = analyzeDay({ year: 2027, month: 3, day: 1 });
  assert.equal(d0?.shichen, null, '按日汇总不带时辰');

  const r = summarizeRange({ year: 2027, month: 2, day: 1 }, { year: 2027, month: 2, day: 28 })!;
  assert.equal(r.days, 28, '二月 28 天');
  assert.equal(r.slots, 28 * 12, '每天 × 十二时辰 = 336 个时辰位');
  const total = r.top.reduce((a, t) => a + t.count, 0);
  assert.equal(total, 336, '首选喜用神计数之和等于时辰位总数');
  assert.ok(r.top.every((t, i) => i === 0 || r.top[i - 1].count >= t.count), '按频次降序');
  assert.equal(r.byShichen.length, 12, '十二个时辰各一份分布');
  assert.equal(r.affinity.length, 12, '补益矩阵十二行');
  for (let h = 0; h < 12; h++) {
    assert.equal(r.byShichen[h].reduce((a, t) => a + t.count, 0), 28, `时辰 ${h} 的计数等于天数`);
    const max = Math.max(...Object.values(r.affinity[h]));
    assert.equal(max, 100, `时辰 ${h} 的首选喜用神补益为 100`);
  }
  assert.equal(summarizeRange({ year: 2027, month: 3, day: 1 }, { year: 2027, month: 2, day: 1 }), null, '结束早于开始');
  assert.equal(
    summarizeRange({ year: 2027, month: 1, day: 1 }, { year: 2027, month: 5, day: 1 }),
    null,
    `超过 ${MAX_RANGE_DAYS} 天返回 null`,
  );

  // 最宜时辰：用 2027-03-01 ~ 04-15 这段核实过的范围
  // （标准扶抑法下：酉时首选水，其余十一个时辰首选金）
  const r2 = summarizeRange({ year: 2027, month: 3, day: 1 }, { year: 2027, month: 4, day: 15 })!;
  const topOf = (h: number) => r2.byShichen[h][0].wx;
  assert.equal(topOf(9), '水', '酉时首选水');
  assert.equal(topOf(8), '金', '申时首选金');
  assert.equal(topOf(0), '金', '子时首选金');
  const fits = affinityByShichen(['水', '水'], r2);
  assert.equal(fits[0].score, 100, '水水名字在最宜时辰补益为 100');
  assert.equal(fits[0].shichen, 9, '水水名字最宜酉时');
  assert.equal(fits[fits.length - 1].score, 0, '最不宜的时辰补益为 0');
  assert.equal(baziAffinity(['水', '水'], r2), 100, '按最宜时辰计分');
  assert.ok(fits.every((f, i) => i === 0 || fits[i - 1].score >= f.score), '按时辰补益降序');
  // 强弱三档都有可能出现（不再像简化法那样几乎全是弱或全是中）
  const allStrengths = Object.values(r2.strengths);
  assert.ok(r2.strengths.中 > 0, '中和的时辰位存在');
}

// ─── 网址参数往返// ─── 网址参数往返 ──────────────────────────────────────────
{
  const base = {
    name: '张伟', year: '1990', month: '1', day: '1', clockHour: '8', clockMinute: '0', unknownTime: false,
    province: '浙江', city: '杭州', longitude: 120, gender: 'male',
  } as const;
  const req: NamingRequest = {
    father: { ...base },
    mother: { ...base, name: '李娜', year: '1992', month: '6', day: '15', gender: 'female', unknownTime: true },
    surname: '张', gender: 'girl', dueStart: '2027-03-01', dueEnd: '2027-04-15',
    avoidChars: '伟明', avoidHomophone: true, generationChar: '承', siblingNames: '张承安',
    styles: ['shijing', 'tangsong'], nameLength: 2, useWuge: true, exclude: ['承安', '承乐'],
  };
  const params = namingRequestToParams(req);
  assert.ok(!params.toString().includes('exclude'), '排除名单不进网址');
  const back = paramsToNamingRequest(params)!;
  assert.ok(back, '能还原');
  assert.equal(back.father.name, '张伟');
  assert.equal(back.mother.name, '李娜');
  assert.equal(back.mother.unknownTime, true, '妈妈的时辰未知要保留');
  assert.equal(back.mother.gender, 'female');
  assert.equal(back.surname, '张');
  assert.equal(back.gender, 'girl');
  assert.equal(back.dueStart, '2027-03-01');
  assert.deepEqual(back.styles, ['shijing', 'tangsong']);
  assert.equal(back.useWuge, true);
  assert.deepEqual(back.exclude, [], '还原后排除名单为空（同样条件重新起）');
  assert.equal(paramsToNamingRequest(new URLSearchParams('sn=张')), null, '父母信息不全时返回 null');
}

console.log('Qiming engine regressions passed');
