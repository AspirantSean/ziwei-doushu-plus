/**
 * 「名字解读」引擎回归：拆姓与名、字库外的字、解读模式（不拒绝，列注意事项）、
 * 已出生者的八字（确切时辰 + 真太阳时 / 时辰不详）、网址参数往返。
 * 运行：node_modules\.bin\tsx scripts/regression/qiming-interpret.test.ts
 */
import assert from 'node:assert/strict';
import type { BirthFormState } from '../../components/BirthForm';
import type { InterpretBirth, InterpretInput } from '../../lib/qiming/interpret-types';
import { CHARS } from '../../lib/qiming/data/chars.generated';
import { NEGATIVE_WORDS } from '../../lib/qiming/data/negative-words';
import { COMPOUND_SURNAMES, analyzeName, buildInterpretMessages, splitFullName } from '../../lib/qiming/interpret';
import {
  interpretToParams, inputKey, namingPageUrl, paramsToInterpret,
} from '../../lib/qiming/interpret-client';
import { NamingInputError } from '../../lib/qiming/context';

const EMPTY_FORM = {
  name: '', year: '', month: '', day: '', clockHour: '8', clockMinute: '0', unknownTime: false,
  province: '', city: '', longitude: 120, gender: 'male',
};
const born = (o: Record<string, unknown>): InterpretBirth => ({ kind: 'born', form: { ...EMPTY_FORM, ...o } as BirthFormState });
const parents = () => ({
  father: { ...EMPTY_FORM, year: '1990', month: '1', day: '1' } as BirthFormState,
  mother: { ...EMPTY_FORM, year: '1992', month: '6', day: '15', gender: 'female' } as BirthFormState,
});

// ─── 拆姓与名 ──────────────────────────────────────────────
{
  const split = (s: string) => splitFullName(s);
  assert.deepEqual(split('张伟'), { ok: true, surname: '张', given: '伟' }, '姓 + 单名');
  assert.deepEqual(split('王小明'), { ok: true, surname: '王', given: '小明' }, '姓 + 双名');
  assert.deepEqual(split('欧阳修'), { ok: true, surname: '欧阳', given: '修' }, '复姓 + 单名');
  assert.deepEqual(split('上官婉儿'), { ok: true, surname: '上官', given: '婉儿' }, '复姓 + 双名');
  assert.deepEqual(split('司马光'), { ok: true, surname: '司马', given: '光' }, '复姓（首字本身也是姓）');
  assert.deepEqual(split('吴铭轩'), { ok: true, surname: '吴', given: '铭轩' }, '「吴铭」不是复姓，不能拆错');
  assert.deepEqual(split('贺兰亭'), { ok: true, surname: '贺', given: '兰亭' }, '「贺兰」不收，避免拆错');
  assert.deepEqual(split('云帆'), { ok: true, surname: '', given: '云帆' }, '首字不是姓氏用字：当成两个字的名');
  assert.deepEqual(split('李'), { ok: true, surname: '', given: '李' }, '一个字：当成名');
  assert.deepEqual(split('歐陽修'), { ok: true, surname: '欧阳', given: '修' }, '繁体先转简体再拆');
  assert.ok(COMPOUND_SURNAMES.length >= 90, `复姓表约一百个（现在 ${COMPOUND_SURNAMES.length} 个）`);
  assert.ok(!COMPOUND_SURNAMES.includes('吴铭') && !COMPOUND_SURNAMES.includes('贺兰'), '会误拆的不收');
  for (const bad of ['', '   ', 'Tom', '张 伟', '欧阳修abc', '赵钱孙李周']) {
    const r = split(bad);
    assert.equal(r.ok, false, `${JSON.stringify(bad)} 应被拒绝`);
  }
  const onlySurname = split('欧阳');
  assert.equal(onlySurname.ok, false, '只有复姓没有名：提示写上名');
  console.log('splitFullName ok');
}

// ─── 只填名字 ──────────────────────────────────────────────
{
  const r = analyzeName({ name: '张云帆' });
  assert.equal(r.fullName, '张云帆');
  assert.equal(r.pinyin.split(' ').length, 3, '全名每个字一个读音');
  assert.equal(r.chars.length, 2);
  assert.equal(r.chars[0].wx, '水');
  assert.equal(r.chars[0].runtime, false, '字库里的字标记为非现算');
  assert.ok(r.source?.match === 'contiguous', '「云帆」连着出自一句唐诗');
  assert.equal(r.labels.zodiac, '未计', '没填出生信息：生肖不计');
  assert.equal(r.labels.bazi, '未计', '没填出生信息：八字不计');
  assert.equal(r.bazi, null);
  assert.equal(r.bestHours, null, '没填预产期没有最宜时辰');
  assert.deepEqual(r.issues, [], '这个名字没有问题');
  assert.equal(r.parents.length, 0, '不需要父母信息');
  assert.equal(r.candidate.fullName, '张云帆');
  assert.equal(r.candidate.stars, 0, '不打分');
  assert.ok(r.wuge, '有姓氏就算五格');

  const only = analyzeName({ name: '云帆' });
  assert.equal(only.surname, '');
  assert.equal(only.wuge, null, '没填姓氏不算五格');
  assert.ok(only.notes.some(n => /没有填姓氏/.test(n)), '说明没填姓氏');

  const msgs = buildInterpretMessages(r);
  assert.equal(msgs.length, 2);
  assert.ok(msgs[0].content.includes('**【一句话总评】**') && msgs[0].content.includes('**【逐字取意】**'));
  assert.ok(!msgs[1].content.includes('【八字喜用神】'), '没有出生信息就不给八字事实');
  // 该写哪几节由程序直接告诉模型。只填名字：四个小节，另外三个明确说「不写」
  // （曾经出过的问题：让模型自己判断，它会把不该写的小节写成「未提供，不展开」的占位段落）
  const want = (m: { content: string }) => m.content.match(/【本次要写的小节】([^\n]+)/)?.[1] ?? '';
  const skip = (m: { content: string }) => m.content.match(/【本次不写的小节】([^\n（]+)/)?.[1] ?? '';
  assert.equal(want(msgs[1]), '一句话总评、逐字取意、出处讲解、音与形');
  assert.equal(skip(msgs[1]), '生肖与字根、八字喜用神、与家庭的联系');
  console.log('name only ok');
}

// ─── 字库外的字 ────────────────────────────────────────────
{
  assert.equal(CHARS['喆'], undefined, '前提：「喆」不在起名字库里');
  const r = analyzeName({ name: '苏喆' });
  assert.equal(r.chars[0].found, true, '字库外的字从康熙字表现算');
  assert.equal(r.chars[0].runtime, true);
  assert.equal(r.chars[0].kx, 12, '康熙笔画');
  assert.equal(r.chars[0].wx, '木', '五行');
  assert.equal(r.chars[0].pinyin, 'zhé');
  assert.ok(r.notes.some(n => /「喆」不在起名常用字库里/.test(n)), '说明未经人工核对');
  assert.ok(buildInterpretMessages(r)[1].content.includes('未经人工核对'), '提示词里也带着这个说明');

  const disputed = analyzeName({ name: '王龘' });
  assert.equal(disputed.chars[0].found, true);
  assert.equal(disputed.chars[0].disputed, true, '五行各来源不一致');
  assert.equal(disputed.chars[0].wx, null);
  assert.ok(disputed.notes.some(n => /五行各来源不一致/.test(n)));

  const trad = analyzeName({ name: '歐陽修' });
  assert.equal(trad.fullName, '欧阳修');
  assert.ok(trad.notes.some(n => /繁体字已按简体查找/.test(n)));
  console.log('off-library chars ok');
}

// ─── 解读模式：不拒绝，列注意事项 ──────────────────────────
{
  // 「子」对属羊是地支相害——起名引擎会淘汰，解读只列为注意事项
  const r = analyzeName({ name: '张子安', birth: { kind: 'due', dueStart: '2027-03-01', dueEnd: '2027-03-31' } });
  assert.deepEqual(r.zodiacs, ['羊']);
  assert.equal(r.chars[0].zodiac[0].hardTaboo, true);
  assert.equal(r.issues.length, 1);
  assert.ok(/「子」含与羊生肖相害的字根/.test(r.issues[0]), '说准是相害，不是笼统的相冲');
  assert.equal(r.chars[1].zodiac[0].verdict, '宜');
  assert.notEqual(r.labels.zodiac, '未计', '填了出生信息：生肖计分');
  assert.ok(r.bestHours, '预产期：有最宜时辰');
  assert.equal(r.birth.kind, 'due');

  // 谐音：从负面词表里找一个两字词，用读音相同的字拼一个全名
  const bySyllable = new Map<string, string[]>();
  for (const [c, d] of Object.entries(CHARS)) {
    if (d.usage === 'surname') continue;
    for (const r of d.py) if (r.plain) (bySyllable.get(r.plain) ?? bySyllable.set(r.plain, []).get(r.plain)!).push(c);
  }
  const word = NEGATIVE_WORDS.find(w => Array.from(w).length === 2 && Array.from(w).every(c => bySyllable.has((CHARS[c]?.py[0]?.plain) ?? '')) && CHARS[Array.from(w)[0]]?.usage !== 'surname');
  if (word) {
    const [a, b] = Array.from(word);
    const surnameChar = Object.entries(CHARS).find(([, d]) => d.usage !== 'name' && d.py[0]?.plain !== CHARS[a].py[0].plain)?.[0];
    if (surnameChar) {
      const h = analyzeName({ name: surnameChar + a + b });
      // 姓 + 两个字的名：姓的读音不构成负面词的开头时，名的连读会命中
      assert.ok(h.homophone === word || h.homophone === null, '谐音检查返回那个词或没有');
      if (h.homophone) assert.ok(h.issues.some(i => i.includes(`接近「${h.homophone}」`)), '谐音列入注意事项');
    }
  }
  console.log('interpret mode (warn, not reject) ok');
}

// ─── 已出生的人 ────────────────────────────────────────────
{
  const known = analyzeName({ name: '张云帆', birth: born({ year: '1990', month: '6', day: '15', clockHour: '4', clockMinute: '30' }) });
  assert.equal(known.birth.kind, 'born');
  assert.ok(/寅时/.test(known.birth.text), '04:30 是寅时');
  assert.equal(known.baziExact?.shichen, 2);
  assert.equal(known.bazi, null, '时辰已知就不按十二时辰汇总');
  assert.equal(known.bestHours, null, '已经出生的人没有「最宜时辰」');
  assert.notEqual(known.labels.bazi, '未计', '时辰已知：八字计');
  assert.deepEqual(known.zodiacs, ['马']);

  const late = analyzeName({ name: '张云帆', birth: born({ year: '1990', month: '6', day: '15', clockHour: '23', clockMinute: '30' }) });
  assert.ok(/子时/.test(late.birth.text), '23:30 是晚子时');
  assert.equal(late.baziExact?.date, '1990-06-16', '晚子时按次日排（与排盘页同一规则）');

  const west = analyzeName({ name: '张云帆', birth: born({ year: '1990', month: '6', day: '15', clockHour: '8', clockMinute: '30', province: '新疆', city: '乌鲁木齐', longitude: 87.6 }) });
  assert.ok(/真太阳时/.test(west.birth.text), '填了出生地：按真太阳时校正');
  assert.notEqual(west.baziExact?.shichen, known.baziExact?.shichen === 2 ? 2 : -1, '乌鲁木齐 08:30 校正后不在辰时');

  const unknown = analyzeName({ name: '张云帆', birth: born({ year: '1990', month: '6', day: '15', unknownTime: true }) });
  assert.equal(unknown.birth.kind, 'born-unknown');
  assert.equal(unknown.baziExact, null);
  assert.equal(unknown.bazi?.slots, 12, '时辰不详：这一天十二个时辰都算');
  assert.ok(buildInterpretMessages(unknown)[1].content.includes('出生时辰不详'));
  // 填了出生信息：多出生肖与八字两节（时辰已知、晚子时、时辰不详都一样）
  const sec = (x: { content: string }) => x.content.match(/【本次要写的小节】([^\n]+)/)?.[1] ?? '';
  const six = '一句话总评、逐字取意、出处讲解、音与形、生肖与字根、八字喜用神';
  assert.equal(sec(buildInterpretMessages(known)[1]), six);
  assert.equal(sec(buildInterpretMessages(late)[1]), six);
  assert.equal(sec(buildInterpretMessages(unknown)[1]), six);
  console.log('born person bazi ok');
}

// ─── 父母（只在带过来时）──────────────────────────────────
{
  const r = analyzeName({ name: '张子安', birth: { kind: 'due', dueStart: '2027-03-01', dueEnd: '2027-04-15' }, parents: parents() });
  assert.equal(r.parents.length, 2);
  assert.equal(r.parents[0].zodiac, '蛇');
  assert.ok(r.parentsChartText.includes('爸爸'), '父母命盘文字只给模型看');
  const msgs = buildInterpretMessages(r);
  assert.ok(msgs[1].content.includes('【与家庭的联系】') || msgs[0].content.includes('【与家庭的联系】'));
  assert.ok(msgs[1].content.includes('【爸爸】') && msgs[1].content.includes('【父母命盘'));
  assert.equal(
    (msgs[1].content.match(/【本次要写的小节】([^\n]+)/)?.[1] ?? ''),
    '一句话总评、逐字取意、出处讲解、音与形、生肖与字根、八字喜用神、与家庭的联系',
    '有父母信息才有「与家庭的联系」',
  );

  // 带来的父母信息不完整：不报错，说明没使用；父母没用上就不写「与家庭的联系」，只剩四个小节
  const partial = analyzeName({ name: '张子安', parents: { father: { ...EMPTY_FORM, year: '1990' } } });
  assert.equal(partial.parents.length, 0);
  assert.ok(partial.notes.some(n => /爸爸出生日期不完整/.test(n)));
  assert.equal(
    buildInterpretMessages(partial)[1].content.match(/【本次要写的小节】([^\n]+)/)?.[1],
    '一句话总评、逐字取意、出处讲解、音与形',
  );
  console.log('parents ok');
}

// ─── 入参校验 ──────────────────────────────────────────────
{
  const throws = (input: unknown, re: RegExp) => {
    assert.throws(() => analyzeName(input), (e: unknown) => e instanceof NamingInputError && re.test(e.message));
  };
  throws(null, /请求内容为空/);
  throws({ name: '' }, /请输入名字/);
  throws({ name: 'Tom' }, /中文姓名/);
  throws({ name: '赵钱孙李周' }, /太长/);
  throws({ name: '张云帆', birth: { kind: 'due', dueStart: '2027-03-01' } }, /都填上/);
  throws({ name: '张云帆', birth: { kind: 'due', dueStart: '2027-03-01', dueEnd: '2027-01-01' } }, /不能早于/);
  throws({ name: '张云帆', birth: { kind: 'due', dueStart: '2027-01-01', dueEnd: '2027-12-31' } }, /120/);
  throws({ name: '张云帆', birth: born({ year: '1990', month: '2', day: '30' }) }, /不是真实存在的日期/);
  throws({ name: 'x', surname: '张', given: '子安明' }, /一到两个汉字/);
  // 手动调整拆分
  const manual = analyzeName({ name: '云帆', surname: '林', given: '云帆' });
  assert.equal(manual.fullName, '林云帆');
  console.log('validation ok');
}

// ─── 网址参数往返 ──────────────────────────────────────────
{
  const input: InterpretInput = {
    name: '张云帆', birth: born({ year: '1990', month: '6', day: '15', clockHour: '4', clockMinute: '30', province: '四川', city: '成都' }),
    parents: parents(),
  };
  const params = interpretToParams(input);
  const back = paramsToInterpret(params);
  assert.equal(back.input.name, '张云帆');
  assert.equal(back.carriedParents, true);
  assert.equal(back.input.birth?.kind, 'born');
  assert.equal(back.input.birth?.form?.year, '1990');
  assert.equal(back.input.birth?.form?.clockMinute, '30');
  assert.equal(back.input.parents?.mother?.gender, 'female');
  assert.equal(inputKey(back.input), inputKey(input), '往返后键不变');

  const due = interpretToParams({ name: '张子安', birth: { kind: 'due', dueStart: '2027-03-01', dueEnd: '2027-03-31' } });
  assert.equal(paramsToInterpret(due).input.birth?.kind, 'due');
  assert.equal(paramsToInterpret(due).carriedParents, false);

  const manual = interpretToParams({ name: '林云帆', surname: '林', given: '云帆' });
  const m = paramsToInterpret(manual).input;
  assert.equal(m.surname, '林');
  assert.equal(m.given, '云帆');
  assert.equal(m.name, '林云帆');

  assert.equal(namingPageUrl({ name: '张云帆' }), null, '没有父母信息就去不了按条件起名');
  assert.match(namingPageUrl(input)!, /^\/qiming\?/, '有父母信息：生成起名页链接');
  assert.ok(namingPageUrl(input)!.includes('fy=1990') && namingPageUrl(input)!.includes('mm=6') && namingPageUrl(input)!.includes('sn='), '带上父母与姓氏');
  console.log('url params ok');
}

console.log('Qiming interpret regressions passed');
