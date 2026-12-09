# 起名数据说明

本目录是「宝宝起名」功能用到的数据。手写的三份，脚本生成的三份。

| 文件 | 来源 | 许可 |
|---|---|---|
| `zodiac-roots.ts` | 生肖字根表，自 [shunshi-naming-core](https://www.npmjs.com/package/shunshi-naming-core)@0.1.0 的 `dist/lib/zodiac.js` 转写 | MIT © Shunshi.AI |
| `negative-words.ts` | 谐音检查用的负面词表，本仓库人工整理 | 随代码 MIT |
| `chars.generated.ts` | 字库：康熙笔画、简体笔画、五行、部首、字形结构、释义取自 [shunshi-kangxi-core](https://www.npmjs.com/package/shunshi-kangxi-core)@0.1.1；字根取自 shunshi-naming-core；读音取自 [pinyin-pro](https://www.npmjs.com/package/pinyin-pro) | MIT；《康熙字典》原文为公版 |
| `wuge-tables.generated.ts` | 81 数理、三才 125 组的吉凶，取自 shunshi-naming-core@0.1.0 | MIT |
| `corpus.generated.ts` | 诗词语料：[chinese-poetry](https://github.com/chinese-poetry/chinese-poetry)（诗经、楚辞、全唐诗、宋词、论语、蒙学·千家诗）与 [leoxmrsh007/daodejing](https://github.com/leoxmrsh007/daodejing)（道德经） | 两个仓库均为 MIT；诗文本身为公版 |
| `trad-simp.generated.ts` | 繁 → 简对照表（2538 组），取自 shunshi-kangxi-core@0.1.1 的字表；「名字解读」用它把繁体输入先转成简体。由 `scripts/qiming/build-trad-simp.ts` 生成 | MIT |

## 口径

- **字的五行**直接采用康熙字典引擎的归类（来源不一致的字它留空，我们不收），不在本仓库另行归类。少数字与常见起名网站不同（如「李」归火、「明」归水），以此为准。
- **生肖字根**只收各来源一致的条目，有分歧的记中性；字的本命字根一律中性。刻意不收：牛忌车、龙忌门、鸡宜小、蛇忌水、鼠忌山、猪忌辶。
- **五格**只收吉凶档位，不收解释文字；只在用户打开开关时使用。倪师对笔画姓名学持保留态度，见 `lib/qiming/wuge.ts` 文件头。
- **语料**每一句都在公开原文里逐字核对过，对不上的不收。全唐诗是繁体，核对时把源表的每个字扩展成它所有的繁体写法再去原文里找（字表对「一简多繁」只记其中一个，所以另外手写了一张补表，每条都是从核对未命中的句子里查出来的）。`build-corpus.ts --dry-run` 只核对不写文件，装依赖前就能先跑；未安装字表来源包时可用环境变量 `QIMING_KANGXI_CHARS` 指向单独取出的 `chars.json.gz`。源表里用 `…` 标记允许省略的过渡文字（如论语里的问答）。

## 核对记录（2026-12-08）

源表 641 句全部通过：诗经 105、楚辞 63、唐诗 126、宋词 52、论语 145、道德经 150。过程中按语料库的版本改写了 50 余句（异体、异文，如「它山之石」作「他山之石」、「路曼曼」作「路漫漫」、「客舍青青柳色新」作「杨柳春」），删除了语料库未收录的 21 句（苏轼《定风波》、李清照《醉花阴》、秦观《鹊桥仙》、刘禹锡《陋室铭》、杜牧《清明》、岑参《白雪歌》等）。

## 重新生成

```bash
npm install                      # 需要开发依赖 shunshi-kangxi-core、shunshi-naming-core、pinyin-pro
npm run qiming:build             # 字库 + 五格表 + 语料（语料会先下载到 scripts/qiming/.cache/，已加入忽略清单）
```

选字表在 `scripts/qiming/naming-chars.txt`、`scripts/qiming/surname-chars.txt`，语料源表在 `scripts/qiming/corpus-source.txt`。加字、加句子后重跑即可；生成时会列出被剔除的字和核对不上的句子。
