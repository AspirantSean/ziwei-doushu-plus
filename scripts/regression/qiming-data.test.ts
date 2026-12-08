/**
 * 起名数据回归：字库完整性、语料、谐音匹配、名字扫描、排序挑选。
 *
 * 依赖 scripts/qiming/*.ts 生成的数据文件。数据还没生成时（克隆后尚未执行
 * npm run qiming:build）明确提示并跳过，不让整条 npm test 链在这里失败。
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const ready = ['chars.generated.ts', 'corpus.generated.ts', 'wuge-tables.generated.ts'].every(f =>
  existsSync(new URL(`../../lib/qiming/data/${f}`, import.meta.url)),
);

async function run(): Promise<void> {
  const { CHARS } = await import('../../lib/qiming/data/chars.generated');
  const { CORPUS } = await import('../../lib/qiming/data/corpus.generated');
  const { SANCAI_LEVEL, SHULI_LEVEL } = await import('../../lib/qiming/data/wuge-tables.generated');
  const { wuge, evaluateWuge, shuliLevel } = await import('../../lib/qiming/wuge');
  const { findNegativeHomophone, scorePhonetics, toneless } = await import('../../lib/qiming/phonetics');
  const { splitSurname } = await import('../../lib/qiming/chars');
  const { scanName, findSource } = await import('../../lib/qiming/scan');
  const { buildContext, pickCorpusLines, NamingInputError } = await import('../../lib/qiming/context');
  const { concentration, BAZI_CONCENTRATION_THRESHOLD, summarizeRange } = await import('../../lib/qiming/bazi');
  const { pickFinal, TARGET_COUNT, UNKNOWN_QUOTA } = await import('../../lib/qiming/generate');
  const { parseNamingResponse, quotaFor } = await import('../../lib/qiming/prompt');
  type CharData = import('../../lib/qiming/types').CharData;
  type NameCandidate = import('../../lib/qiming/types').NameCandidate;
  type NamingRequest = import('../../lib/qiming/types').NamingRequest;

  // ─── 字库完整性 ──────────────────────────────────────────
  const all = Object.values(CHARS) as CharData[];
  assert.ok(all.length >= 1000, `字库应有 1000 字以上，实际 ${all.length}`);
  const nameChars = all.filter(d => d.usage !== 'surname');
  assert.ok(nameChars.length >= 800, `可用于名字的字应有 800 以上，实际 ${nameChars.length}`);
  const seen = new Set<string>();
  for (const d of all) {
    assert.equal(d.c.length, 1, '每条记录是一个字');
    assert.ok(!seen.has(d.c), `字 ${d.c} 重复`);
    seen.add(d.c);
    assert.ok(Number.isInteger(d.kx) && d.kx >= 1 && d.kx <= 48, `${d.c} 康熙笔画异常：${d.kx}`);
    assert.ok(Number.isInteger(d.bs) && d.bs >= 1 && d.bs <= 48, `${d.c} 简体笔画异常：${d.bs}`);
    assert.ok(['木', '火', '土', '金', '水'].includes(d.wx), `${d.c} 五行异常：${d.wx}`);
    assert.ok(Array.isArray(d.py) && d.py.length >= 1 && /^[a-zü]+[1-5]?$/.test(d.py[0].plain), `${d.c} 拼音异常：${JSON.stringify(d.py[0])}`);
    assert.ok(['name', 'surname', 'both'].includes(d.usage), `${d.c} usage 异常`);
  }
  // 康熙笔画与简体笔画的对应（姓名学的通行例）
  for (const [c, kx, bs] of [['张', 11, 7], ['刘', 15, 6], ['陈', 16, 7], ['万', 15, 3], ['学', 16, 8]] as const) {
    const d = CHARS[c];
    if (d) {
      assert.equal(d.kx, kx, `${c} 康熙笔画`);
      assert.equal(d.bs, bs, `${c} 简体笔画`);
    }
  }
  assert.equal(CHARS['张'].usage, 'surname', '张 只作姓氏');
  assert.equal(CHARS['李'].usage, 'both', '李 既作姓氏也可入名');

  // 姓氏拆分
  assert.equal(splitSurname('张')?.surname, '张');
  assert.equal(splitSurname('欧阳')?.surname, '欧阳', '复姓');
  assert.equal(splitSurname('张李')?.surname, '张李', '双姓');
  assert.equal(splitSurname('R'), null, '非汉字');
  assert.equal(splitSurname('张三丰'), null, '超过两个字');

  // ─── 给 AI 的字库与程序校验必须同一口径 ─────────────────
  // 提示词里的字库已经剔除了生肖忌用字；校验时 scanName 也会淘汰忌用字。
  // 两者用的是同一个 judgeChar，这里直接对照：凡是进了给 AI 的字库的字，都不会被判「忌」。
  {
    const { allowedCharsByElement } = await import('../../lib/qiming/chars');
    const { judgeChar, ZODIAC_LIST } = await import('../../lib/qiming/zodiac');
    for (const z of ZODIAC_LIST) {
      const allowed = Object.values(allowedCharsByElement([z], new Set())).flat();
      assert.ok(allowed.length > 300, `属${z}：剔除忌用字后可用字应仍有 300 以上，实际 ${allowed.length}`);
      const taboo = allowed.filter(d => judgeChar(z, d.c, d.roots).verdict === '忌');
      assert.equal(taboo.length, 0, `属${z}：给 AI 的字库里不应有忌用字，却有 ${taboo.map(d => d.c).join('')}`);
    }
    // 没有生肖信息时一个字都不剔；避讳字要从给 AI 的字库里消失
    const all = Object.values(allowedCharsByElement([], new Set())).flat().length;
    assert.equal(all, nameChars.length, '没有生肖、没有避讳时，给 AI 的字库等于全部可用名字');
    const withAvoid = Object.values(allowedCharsByElement([], new Set(['明']))).flat().map(d => d.c);
    assert.ok(!withAvoid.includes('明'), '避讳字「明」不应出现在给 AI 的字库里');
  }

  // ─── 语料 ────────────────────────────────────────────────
  assert.ok(CORPUS.length >= 250, `语料应有 250 句以上，实际 ${CORPUS.length}`);
  const ids = new Set<string>();
  const collections = new Set<string>();
  for (const l of CORPUS) {
    assert.ok(!ids.has(l.id), `语料编号重复：${l.id}`);
    ids.add(l.id);
    collections.add(l.collection);
    assert.ok(l.title && l.text, `${l.id} 缺标题或正文`);
    assert.ok(!/[，。]/.test(l.title), `${l.id} 标题里不应有标点`);
  }
  for (const c of ['诗经', '楚辞', '唐诗', '宋词', '论语', '道德经']) {
    assert.ok(collections.has(c), `语料应包含 ${c}`);
  }
  const s = pickCorpusLines(['shijing'], 0);
  assert.ok(s.length > 0 && s.every(l => l.collection === '诗经' || l.collection === '楚辞'), '按风格筛语料');
  assert.deepEqual(pickCorpusLines(['modern'], 0), [], '现代清新不提供出处语料');
  const s2 = pickCorpusLines(['shijing'], 7);
  assert.notDeepEqual(s.map(l => l.id), s2.map(l => l.id), '换种子换一批语料');

  // ─── 谐音 ────────────────────────────────────────────────
  assert.deepEqual(toneless('张子瑾'), ['zhang', 'zi', 'jin']);
  assert.equal(findNegativeHomophone(['wu', 'de']), '无德');
  assert.equal(findNegativeHomophone(['li', 'shi', 'cai']), '失财', '连续子序列匹配');
  assert.equal(findNegativeHomophone(['ning', 'jing']), null, '干净的音节不命中');
  assert.equal(findNegativeHomophone(['shi']), null, '单词节不匹配，避免误杀');

  // 音律：全同调扣分、多音字提示
  const flat = scorePhonetics([CHARS['张']], [CHARS['思'], CHARS['诗']]);
  assert.ok(flat.score < 80, `全同调应明显扣分，实际 ${flat.score}`);
  const mixed = scorePhonetics([CHARS['张']], [CHARS['子'], CHARS['瑾']]);
  assert.ok(mixed.score > flat.score, '声调有起伏的分应更高');

  // ─── 找出处 ──────────────────────────────────────────────
  const cont = findSource('子衿');
  assert.ok(cont && cont.match === 'contiguous' && cont.collection === '诗经', '「子衿」连着出自诗经');
  assert.equal(findSource('犇羴'), null, '语料里没有的字组合没有出处');

  // ─── 上下文 + 扫描 ───────────────────────────────────────
  const parent = (o: Record<string, unknown>): NamingRequest['father'] => ({
    name: '', year: '1990', month: '1', day: '1', clockHour: '8', clockMinute: '0', unknownTime: false,
    province: '', city: '', longitude: 120, gender: 'male', ...o,
  } as NamingRequest['father']);
  const baseReq: NamingRequest = {
    father: parent({ name: '张伟' }), mother: parent({ name: '李娜', gender: 'female' }),
    surname: '张', gender: 'unknown', avoidChars: '', avoidHomophone: false, generationChar: '',
    siblingNames: '', styles: [], nameLength: 2, useWuge: false, exclude: [],
  };
  const ctx = buildContext(baseReq);
  assert.equal(ctx.surname, '张');
  assert.equal(ctx.surnameChars.length, 1);
  assert.deepEqual(ctx.zodiacs, [], '没填预产期范围就没有生肖');
  assert.equal(ctx.bazi, null);
  assert.equal(ctx.parents.length, 2);
  assert.ok(ctx.parents[0].zodiac, '爸爸的生肖能算出来');
  assert.ok(ctx.parentsChartText.includes('爸爸'), '父母命盘文字');
  assert.ok(ctx.corpusLines.length > 0, '不给风格时也有默认语料');

  const ctxHorse = buildContext({ ...baseReq, dueStart: '2026-03-01', dueEnd: '2026-03-31' });
  assert.deepEqual(ctxHorse.zodiacs, ['马'], '2026 年 3 月是马年（丙午）');
  assert.ok(ctxHorse.bazi && ctxHorse.bazi.days === 31, '逐日推算 31 天');
  const ctxCross = buildContext({ ...baseReq, dueStart: '2027-02-04', dueEnd: '2027-02-08' });
  assert.deepEqual(ctxCross.zodiacs, ['马', '羊'], '2027 年春节（2 月 6 日）前后跨两个生肖');
  assert.throws(() => buildContext({ ...baseReq, dueStart: '2027-01-01', dueEnd: '2027-07-01' }), NamingInputError, '超过 120 天');
  assert.throws(() => buildContext({ ...baseReq, dueStart: '2027-02-30', dueEnd: '2027-03-01' }), NamingInputError, '不存在的日期');
  assert.throws(() => buildContext({ ...baseReq, surname: '魑' }), NamingInputError, '字库外的姓氏');
  assert.throws(() => buildContext({ ...baseReq, generationChar: '魑' }), NamingInputError, '字库外的字辈');

  // 扫描：每个硬性条件各一例。ok() 只看是否通过。
  // 预期里的生肖、谐音、字根都是用农历库和实际判定核实过的，不凭记忆。
  const ok = (name: string, c: typeof ctx) => { const r = scanName(name, c); return r.ok; };
  assert.equal(ok('安宁', ctx), true, '正常名字通过');
  assert.equal(ok('张安宁', ctx), false, '名字不能带姓');
  assert.equal(ok('安', ctx), false, '要求双名时单名不过');
  assert.equal(ok('安', buildContext({ ...baseReq, nameLength: 1 })), true, '单名在要求单名时通过');
  assert.equal(ok('魑魅', ctx), false, '字库外的字');
  assert.equal(ok('子衿', ctx), false, '「衿」不在字库');
  assert.equal(ok('伟明', ctx), true);
  assert.equal(ok('伟明', buildContext({ ...baseReq, avoidChars: '明' })), false, '避讳字');
  assert.equal(ok('伟明', buildContext({ ...baseReq, avoidChars: '鸣', avoidHomophone: true })), false, '开了同音：与避讳字同音也不过');
  assert.equal(ok('伟明', buildContext({ ...baseReq, avoidChars: '鸣' })), true, '没开同音：同音字可以用');
  assert.equal(ok('安宁', buildContext({ ...baseReq, exclude: ['安宁'] })), false, '换一批排除');
  assert.equal(ok('承安', buildContext({ ...baseReq, generationChar: '承' })), true, '字辈相符');
  assert.equal(ok('子安', buildContext({ ...baseReq, generationChar: '承' })), false, '字辈不符');
  // 属马（2026-03，丙午）：忌「田」（下田耕作）、「心/忄」（当肉）、「月」（当肉）、「子」（子午冲）
  // 忌字根分两档：习性层的忌（马忌田/心/月）只扣分不淘汰；地支层的忌（子午冲）才淘汰
  assert.equal(ok('思田', ctxHorse), true, '属马忌「田」「心」是习性层：不淘汰，只扣分');
  assert.equal(ok('明哲', ctxHorse), true, '属马忌「月」是习性层：不淘汰，只扣分');
  assert.equal(ok('芳华', ctxHorse), true, '属马宜「艹」');
  assert.equal(ok('子安', ctxHorse), false, '属马见「子」是子午相冲（地支层）：淘汰');
  const siTian = scanName('思田', ctxHorse);
  const fangHua = scanName('芳华', ctxHorse);
  assert.ok(siTian.ok && fangHua.ok);
  assert.ok(siTian.candidate.scores.zodiac < fangHua.candidate.scores.zodiac, '习性忌的名字生肖分低于宜的名字');
  assert.ok(siTian.candidate.chars.some(ch => ch.zodiac.some(z => z.verdict === '忌' && !z.hardTaboo)), '思田的忌标为习性层（hardTaboo=false）');
  const ziAn = scanName('子安', ctxHorse);
  assert.ok(!ziAn.ok && /相冲/.test(ziAn.reasons.join('')), '淘汰原因写明是相冲');
  // 八字集中度：这段范围（2026-03）喜用神集中度不够，八字不计分
  assert.equal(concentration(ctxHorse.bazi) >= BAZI_CONCENTRATION_THRESHOLD, false, '2026-03 喜用神分散');
  assert.equal(siTian.candidate.scores.bazi, null, '分散时八字不计分');
  assert.ok(siTian.candidate.bestHours, '最宜时辰照常标注');
  assert.equal(ok('德华', buildContext({ ...baseReq, useWuge: true })), false, '五格打开后总格 44 不过');
  assert.equal(ok('德华', ctx), true, '五格关闭时同一个名字通过');
  // 八字计分看集中度：2026-03 分散（38%）不计；2027-03~04 集中（60%）才计
  const withBazi = scanName('芳华', ctxHorse);
  assert.ok(withBazi.ok && withBazi.candidate.scores.bazi === null, '喜用神分散的范围：八字不计分');
  const ctxConc = buildContext({ ...baseReq, dueStart: '2027-03-01', dueEnd: '2027-04-15' });
  const concentrated = scanName('芳华', ctxConc);
  assert.ok(concentrated.ok && typeof concentrated.candidate.scores.bazi === 'number', '喜用神集中的范围：八字计分');
  const noBazi = scanName('芳华', ctx);
  assert.ok(noBazi.ok && noBazi.candidate.scores.bazi === null, '没填范围时八字分为 null');
  // 最宜时辰：填了范围就有；没填为 null
  assert.ok(withBazi.ok && withBazi.candidate.bestHours, '填了预产期范围就标注最宜时辰');
  if (withBazi.ok && withBazi.candidate.bestHours) {
    const bh = withBazi.candidate.bestHours;
    assert.ok(bh.hours.every(h => h >= 0 && h <= 11), '时辰编号 0–11');
    assert.ok(bh.score >= 40 || bh.hours.length === 0, '补益不足门槛时不标注');
    if (concentrated.ok && concentrated.candidate.bestHours) {
      assert.equal(concentrated.candidate.scores.bazi, concentrated.candidate.bestHours.score, '计分时：八字分 = 最宜时辰的补益');
    }
  }
  assert.ok(noBazi.ok && noBazi.candidate.bestHours === null, '没填范围时 bestHours 为 null');
  const c1 = withBazi.candidate;
  assert.equal(c1.fullName, '张芳华');
  assert.ok(c1.stars >= 1 && c1.stars <= 5);
  assert.equal(c1.chars.length, 2, '逐字说明两字');
  assert.equal(c1.chars[0].char, '芳');
  assert.equal(c1.pinyin.split(' ').length, 3, '拼音含姓氏');

  // ─── 排序挑选 ────────────────────────────────────────────
  const mk = (i: number, total: number, tag: NameCandidate['tag']): NameCandidate => ({
    name: `名${i}`, fullName: `张名${i}`, pinyin: 'ming', tag, meaning: '', source: null, stars: 3,
    scores: { source: 0, phonetics: 0, zodiac: 0, bazi: null, shape: 0, total }, notes: [], chars: [], wuge: null, bestHours: null,
  });
  const pool: NameCandidate[] = [
    ...Array.from({ length: 9 }, (_, i) => mk(i, 90 - i, 'boy')),
    ...Array.from({ length: 4 }, (_, i) => mk(20 + i, 70 - i, 'girl')),
    ...Array.from({ length: 3 }, (_, i) => mk(40 + i, 60 - i, 'neutral')),
  ];
  assert.equal(pickFinal(pool, 'boy').length, TARGET_COUNT);
  const unk = pickFinal(pool, 'unknown');
  assert.ok(unk.filter(c => c.tag === 'boy').length >= UNKNOWN_QUOTA.boy, '男孩名至少 6 个');
  assert.equal(unk.filter(c => c.tag === 'girl').length, 4, '女孩名只有 4 个，都保留');
  assert.equal(unk.filter(c => c.tag === 'neutral').length, 3, '通用名只有 3 个，都保留');
  assert.equal(unk.length, TARGET_COUNT + UNKNOWN_QUOTA.neutral, '不足的由其余候选按分数补齐到 16');
  // 补进来的只能是分数最高的男孩名（90、89、88…），不能是分数低的
  const boys = unk.filter(c => c.tag === 'boy').map(c => c.scores.total).sort((a, b) => b - a);
  assert.deepEqual(boys, [90, 89, 88, 87, 86, 85, 84, 83, 82], '补进来的男孩名按分数取，共 9 个');
  const order = unk.map(c => c.tag);
  assert.deepEqual([...order].sort(), order, '男孩 → 女孩 → 通用 分组排列');

  // ─── AI 返回解析与配额 ────────────────────────────────────
  const parsed = parseNamingResponse({
    parents_note: '愿孩子温厚明朗。',
    candidates: [
      { name: '子衿', tag: 'neutral', meaning: '思念与期许', source_id: 'sj-012', homophone_ok: true },
      { name: '张子衿', tag: 'boy', meaning: '带姓', source_id: null, homophone_ok: true },
      { name: '', tag: 'boy' },
      { name: 'xyz' },
      { name: '思齐', tag: 'weird', meaning: 'x'.repeat(100), source_id: '', homophone_ok: 'yes' },
    ],
  });
  assert.equal(parsed.parentsNote, '愿孩子温厚明朗。');
  assert.equal(parsed.candidates.length, 2, '带姓的、空的、非汉字的都丢弃');
  assert.deepEqual(parsed.candidates[0], { name: '子衿', tag: 'neutral', meaning: '思念与期许', sourceId: 'sj-012', homophoneOk: true });
  assert.equal(parsed.candidates[1].tag, 'neutral', '非法 tag 归为通用');
  assert.equal(parsed.candidates[1].meaning.length, 80, '寓意截到 80 字');
  assert.equal(parsed.candidates[1].sourceId, null, '空字符串的 source_id 归为 null');
  assert.equal(parsed.candidates[1].homophoneOk, false, '只有 true 才算自查通过');

  assert.deepEqual(quotaFor('unknown', 16), { boy: 12, girl: 12, neutral: 8 }, '性别未知各给两倍余量');
  assert.deepEqual(quotaFor('boy', 12), { boy: 24, girl: 0, neutral: 8 });
  assert.deepEqual(quotaFor('girl', 5), { boy: 0, girl: 16, neutral: 6 }, '缺口很小时至少按 8 算');

  // ─── 兜底候选：模型空手而归时程序自己挑 ──────────────────
  {
    const { fallbackCandidates } = await import('../../lib/qiming/fallback');
    const fb = fallbackCandidates(ctx, new Set(), 16);
    assert.ok(fb.length >= 12, `兜底应能给出至少 12 个候选，实际 ${fb.length}`);
    for (const c of fb) {
      const r = scanName(c.name, ctx);
      assert.ok(r.ok, `兜底候选 ${c.name} 必须通过全部校验`);
      assert.ok(c.meaning.length > 0, `兜底候选 ${c.name} 要有寓意`);
    }
    assert.ok(fb.every((c, i) => i === 0 || fb[i - 1].scores.total >= c.scores.total), '兜底候选按分数降序');
    // 开五格时兜底候选必须都过五格
    const ctxW = buildContext({ ...baseReq, useWuge: true });
    const fbW = fallbackCandidates(ctxW, new Set(), 16);
    assert.ok(fbW.length >= 12, `开五格时兜底也应给出候选，实际 ${fbW.length}`);
    for (const c of fbW) assert.ok(c.wuge?.ok, `开五格时兜底候选 ${c.name} 必须通过五格`);
    // 排除名单生效
    const excl = new Set(fb.slice(0, 5).map(c => c.name));
    const fb2 = fallbackCandidates(ctx, excl, 16);
    assert.ok(fb2.every(c => !excl.has(c.name)), '兜底候选不与排除名单重复');
  }

  // ─── 五格 ────────────────────────────────────────────────
  assert.equal(Object.keys(SHULI_LEVEL).length, 81, '81 数理');
  assert.equal(Object.keys(SANCAI_LEVEL).length, 125, '三才 125 组');
  assert.ok(['大吉', '吉', '半吉', '凶', '大凶'].includes(SHULI_LEVEL[24]));
  // 熊崎式：刘(15) 德(15) 华(14)
  assert.deepEqual(wuge([15], [15, 14]), { tian: 16, ren: 30, di: 29, wai: 15, zong: 44 });
  assert.deepEqual(wuge([15], [14]), { tian: 16, ren: 29, di: 15, wai: 2, zong: 29 }, '单姓单名');
  assert.deepEqual(wuge([15, 7], [14]), { tian: 22, ren: 21, di: 15, wai: 16, zong: 36 }, '复姓单名');
  assert.equal(shuliLevel(1), '吉');
  assert.equal(shuliLevel(4), '凶');
  assert.equal(shuliLevel(82), SHULI_LEVEL[2], '超过 81 减 80：82 按 2 查');
  assert.equal(shuliLevel(83), '大吉', '83 按 3 查，3 为大吉');
  assert.notEqual(shuliLevel(1), shuliLevel(82), '1 与 82 档位不同，说明确实减了 80');
  assert.equal(evaluateWuge([4], [3, 4]).ok, true, '王 + 3 画 + 4 画：人 7 地 7 总 11 外 5，三才土金金，全部为吉');
  const zong12 = evaluateWuge([4], [3, 5]);
  assert.equal(zong12.ok, false, '王 + 3 画 + 5 画：总格 12 为凶');
  assert.deepEqual(zong12.reasons, ['总格 12（凶）'], '原因里只列不吉的那一格');
  const bad = evaluateWuge([15], [15, 14]);
  assert.equal(bad.ok, false, '总格 44 为凶');
  assert.ok(bad.reasons.some(r => r.includes('总格 44')), '原因里要写明哪一格不吉');

  console.log(`Qiming data regressions passed (${all.length} chars, ${CORPUS.length} corpus lines)`);
}

if (!ready) {
  console.log('Qiming data regressions SKIPPED: run `npm run qiming:build` to generate lib/qiming/data/*.generated.ts');
} else {
  run().catch(error => { console.error(error); process.exitCode = 1; });
}
