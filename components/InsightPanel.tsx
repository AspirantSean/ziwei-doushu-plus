'use client';
/**
 * 命盘解读面板：标签即视图。
 *
 * 六个主题（命格 / 感情 / 事业 / 财运 / 健康 / 性格）各自是一份解读，加它自己的追问串。
 * 点标签是整块切换，不往同一个聊天记录里追加。点宫位（或四化）另成一个视图，
 * 不覆盖任何主题的解读；收起它就回到刚才的主题。
 *
 * 生成期间可以随便切：正在写的那篇在后台写完，同时最多跑 MAX_CONCURRENT 个，其余排队。
 * 解读正文按「命盘 + 提示词」缓存在 localStorage，切回来立刻显示、不再请求；
 * 追问只在当前页面会话里保留，刷新后没有了。
 *
 * 输出格式与 lib/ai/prompts.ts 约定一致：界面只认整行的 **【标题】** 与行内 **加粗**。
 */
import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import type { ZiweiChart, Palace } from '@/lib/ziwei/types';
import type { TimeView } from './TimeNav';
import { jsonHeaders } from '@/lib/ai/stream-client';

type ChatTurn = { role: 'user' | 'assistant'; content: string };

interface Message {
  role: 'user' | 'assistant';
  content: string;
  /** 这条是错误卡片（不是 AI 回复） */
  error?: { reason: string };
}

interface SelectedSiHua {
  starName: string;
  siHua: string;
  view: TimeView;
}

interface InsightPanelProps {
  chart: ZiweiChart;
  /** 盘上选中的宫位；取消选中时为 null */
  selectedPalace?: Palace | null;
  selectedSiHua?: SelectedSiHua | null;
}

type Status = 'queued' | 'loading' | 'done' | 'error';
type Target = 'reading' | 'thread';

/** 一个视图：一份解读正文，加它自己的追问串 */
interface View {
  /** 头部那一行的标签（「宫位 · 财帛宫」）；主题视图没有 */
  label?: string;
  /** 解读用的提示词；追问时作为对话的第一条带上 */
  prompt: string;
  status: Status;
  reading: string;
  /** 出错时的原因（status === 'error'） */
  reason?: string;
  thread: Message[];
  /** 追问正在生成或排队 */
  busy: boolean;
}

type ViewSpec = Pick<View, 'prompt'> & Partial<Pick<View, 'label'>>;

const EMPTY_VIEW: View = { prompt: '', status: 'queued', reading: '', thread: [], busy: false };

/** 同时最多几个解读在写；其余按点击的先后排队 */
const MAX_CONCURRENT = 3;
/** 追问只带这个视图最近几轮；服务端还会再截一次 */
const HISTORY_TURNS = 8;
/** 快速连点宫位时，只为最后点的那个宫发请求 */
const DEBOUNCE_MS = 300;

const TOPICS = [
  { key: 'overview',     label: '命格' },
  { key: 'love',        label: '感情' },
  { key: 'career',      label: '事业' },
  { key: 'wealth',      label: '财运' },
  { key: 'health',      label: '健康' },
  { key: 'personality', label: '性格' },
] as const;

type TopicKey = (typeof TOPICS)[number]['key'];

const TOPIC_KEYS = new Set<string>(TOPICS.map(t => t.key));

const TOPIC_PROMPTS: Record<TopicKey, string> = {
  overview: `请生成命格总览，按以下结构输出：

**【命格定性】**
用一句话概括这个命盘的核心格局与命主气质。

**【主星解读】**
命宫主星的核心特质，引用倪海厦原话或观点。

**【三方四正】**
财、官、迁三宫的联动分析及整体格局。

**【当前大限】**
当下大限运势方向与最值得关注的事项。

**【优势与注意】**
命盘天赋优势，以及需要注意的风险或功课。`,

  love: `请深度分析感情婚姻运，按以下结构输出：

**【感情格局】**
一句话定性感情命格。

**【夫妻宫分析】**
夫妻宫主星、四化，以及倪海厦体系的具体解读。

**【三方联动】**
相关宫位对感情的影响。

**【当前大限感情运】**
当下10年感情走向与关键节点。

**【实际建议】**
具体可行的感情建议。`,

  career: `请深度分析事业运，按以下结构输出：

**【事业格局】**
一句话定性事业命格，宜任职或宜创业。

**【官禄宫分析】**
官禄宫主星、四化，以及倪师对这种配置的判断。

**【财帛宫联动】**
财运与事业的关系，财路来源分析。

**【当前大限事业运】**
当下10年事业走向。

**【实际建议】**
适合的方向、行业与策略。`,

  wealth: `请深度分析财运，按以下结构输出：

**【财运格局】**
一句话定性财运模式，是主动财还是被动财。

**【财帛宫分析】**
财帛宫主星、四化，财富来源与流动模式。

**【田宅宫（财库）】**
积蓄能力与不动产运势分析。

**【当前大限财运】**
当下财运走向与注意事项。

**【理财建议】**
具体的财务建议。`,

  health: `请分析健康运势，按以下结构输出：

**【疾厄宫主星】**
疾厄宫星曜与健康含义。

**【主要风险】**
结合倪海厦子午流注理论，分析主要健康隐患与需关注的部位。

**【大限健康走势】**
当下健康趋势与关键时间段。

**【预防建议】**
具体注意事项与养生方向。`,

  personality: `请深度解析性格特质，按以下结构输出：

**【命宫主星性格】**
命宫主星的核心性格特质，引用倪师原话。

**【三方性格综合】**
财、官、迁三宫对性格的影响，全貌描绘。

**【人际关系模式】**
与他人互动方式、待人处世风格。

**【优势与人生课题】**
天赋优势，以及需要面对的人生功课。`,
};

const PALACE_ROLES: Record<string, string> = {
  '命宫':   '自我、性格、先天格局',
  '兄弟宫': '兄弟关系、合伙人',
  '夫妻宫': '感情关系、婚姻状态',
  '子女宫': '子女缘分、下属关系',
  '财帛宫': '财运来源、收入方式',
  '疾厄宫': '身体健康、意外',
  '迁移宫': '外出机遇、人际格局',
  '交友宫': '朋友圈、贵人、小人',
  '官禄宫': '事业成就、社会地位',
  '田宅宫': '不动产、家庭环境',
  '福德宫': '精神享受、内心福分',
  '父母宫': '父母关系、文书契约',
};

const palaceKey = (branch: number): string => `palace:${branch}`;
const sihuaKey = (sel: SelectedSiHua): string => `sihua:${sel.starName}-${sel.siHua}-${sel.view}`;

/** 引擎给的宫名只有命宫带「宫」字（兄弟、夫妻、仆役……），展示和提示词里补齐 */
const palaceTitle = (name: string): string => (name.endsWith('宫') ? name : `${name}宫`);

/** 引擎把交友宫叫「仆役」 */
const PALACE_ROLE_ALIASES: Record<string, string> = { 仆役宫: '交友宫' };

function palaceRole(name: string): string {
  const title = palaceTitle(name);
  return PALACE_ROLES[title] ?? PALACE_ROLES[PALACE_ROLE_ALIASES[title] ?? ''] ?? '';
}

function palacePrompt(palace: Palace): string {
  const majorStars = palace.stars.filter(s => s.type === 'major');
  const starDesc = majorStars.length > 0
    ? majorStars.map(s => `${s.name}${s.siHua ? '化' + s.siHua : ''}`).join('、')
    : '空宫（借对宫）';
  const title = palaceTitle(palace.name);
  return `请重点分析【${title}】（主管：${palaceRole(palace.name)}），该宫主星为${starDesc}，按以下结构输出：

**【宫位定性】**
${title}在命盘中的意义，以及这种星曜配置的整体判断。

**【主星解读】**
主星在此宫的倪海厦体系解读，引用具体观点。

**【三方四正联动】**
三方四正宫位对此宫的影响。

**【实际建议】**
基于此宫的具体建议。`;
}

function sihuaSpec(chart: ZiweiChart, sel: SelectedSiHua): ViewSpec {
  // 找出该星所在宫位
  const palaceOfStar = chart.palaces.find(p => p.stars.some(s => s.name === sel.starName));
  const palaceName = palaceOfStar?.name ?? '未知宫位';
  const viewLabel = sel.view === 'daxian' ? '大限' : '流年';
  return {
    label: `四化 · ${viewLabel}${sel.starName}化${sel.siHua}`,
    prompt: `请分析【${viewLabel}${sel.starName}化${sel.siHua}】的飞化影响，按以下结构输出：

**【化${sel.siHua}基本含义】**
化${sel.siHua}在倪海厦体系中的核心含义，以及${sel.starName}化${sel.siHua}的特殊含义。

**【落宫影响】**
${sel.starName}化${sel.siHua}落在【${palaceName}】，该宫主管的领域受到何种影响，倪师如何解读。

**【三方四正飞化路径】**
化${sel.siHua}入${palaceName}后，对其三方四正（对宫、两个三合宫）的联动影响。

**【当前运势影响】**
在${viewLabel}时间维度下，此化${sel.siHua}对命主近期运势的具体影响。

**【实际建议】**
基于此四化的具体可操作建议。`,
  };
}

// ─── 解读结果的本地缓存：同一张盘 + 同一提示词只请求一次 ───────────

const CACHE_PREFIX = 'ziwei_insight_cache_';
const CACHE_MAX_ENTRIES = 60;

/** 命盘指纹：只取影响解读的字段，不含大限流年之类的展示状态 */
function chartKey(chart: ZiweiChart): string {
  const b = chart.birthInfo;
  const palaces = chart.palaces.map(p => `${p.branch}:${p.stem}:${p.name}:${p.stars.map(s => s.name + (s.siHua ?? '')).join(',')}`).join('|');
  return `${b.year}-${b.month}-${b.day}-${b.hour}-${b.gender}|${chart.mingGongBranch}|${palaces}`;
}

function cacheGet(chart: ZiweiChart, prompt: string): string | null {
  try {
    const all = JSON.parse(localStorage.getItem(CACHE_PREFIX + 'index') ?? '{}') as Record<string, string>;
    const key = `${chartKey(chart).length}:${chartKey(chart)}::${prompt}`;
    return all[key] ?? null;
  } catch { return null; }
}

function cacheSet(chart: ZiweiChart, prompt: string, text: string): void {
  try {
    const k = chartKey(chart);
    const key = `${k.length}:${k}::${prompt}`;
    const all = JSON.parse(localStorage.getItem(CACHE_PREFIX + 'index') ?? '{}') as Record<string, string>;
    all[key] = text;
    // 条数封顶：超出时删最早的（对象键按插入顺序）
    const keys = Object.keys(all);
    for (const old of keys.slice(0, Math.max(0, keys.length - CACHE_MAX_ENTRIES))) delete all[old];
    try { localStorage.setItem(CACHE_PREFIX + 'index', JSON.stringify(all)); } catch { /* 存满了就算了 */ }
  } catch { /* localStorage 不可用 */ }
}

/** 服务端把业务错误（没配密钥、限流、余额不足）也走流返回，首段带这个标题 */
const ERROR_MARKER = '【暂不可用】';

// ─── 展示用的小组件（定义在组件外，不跟着面板一起重建）────────────────

/** Render AI markdown: **【Title】** → gold header, **bold** → strong */
function AiContent({ text, streaming }: { text: string; streaming?: boolean }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-0.5">
      {lines.map((line, i) => {
        const sectionMatch = line.match(/^\*\*【(.+?)】\*\*$/);
        if (sectionMatch) {
          return (
            <div key={i} className="pt-3 pb-0.5 first:pt-0">
              <span className="text-[14px] font-semibold tracking-wide" style={{ color: 'var(--t-gold)' }}>
                【{sectionMatch[1]}】
              </span>
            </div>
          );
        }
        if (line.trim() === '') return <div key={i} className="h-1" />;
        const parts = line.split(/\*\*(.+?)\*\*/);
        return (
          <div key={i} className="text-[15px] leading-[1.85]" style={{ color: 'var(--t-text1)' }}>
            {parts.map((part, j) =>
              j % 2 === 0
                ? part
                : <strong key={j} className="font-medium" style={{ color: 'var(--t-text)' }}>{part}</strong>
            )}
          </div>
        );
      })}
      {streaming ? (
        <span
          className="inline-block w-1.5 h-3 ml-0.5 animate-pulse motion-reduce:animate-none rounded-sm align-middle"
          style={{ background: 'var(--t-gold)', opacity: 0.6 }}
        />
      ) : null}
    </div>
  );
}

/** 等待生成：转圈 + 一句说明 */
function Pending({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
      <span
        aria-hidden="true"
        className="h-4 w-4 animate-spin motion-reduce:animate-none rounded-full"
        style={{ border: '2px solid var(--t-border)', borderTopColor: 'var(--ac)' }}
      />
      <p role="status" className="text-[14px]" style={{ color: 'var(--t-faint)' }}>{text}</p>
    </div>
  );
}

/** 错误卡片：红框、写清原因、给重试。不混在 AI 回复里 */
function ErrorCard({ reason, onRetry }: { reason: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-xl px-3.5 py-3"
      style={{ border: '1px solid rgba(200,70,60,0.45)', background: 'rgba(200,70,60,0.08)' }}
    >
      <span aria-hidden="true" style={{ color: 'var(--sihua-ji)', fontSize: 14, lineHeight: 1.4 }}>!</span>
      <div className="flex-1 min-w-0">
        <div className="text-[14px] font-medium mb-0.5" style={{ color: 'var(--sihua-ji)' }}>解读暂不可用</div>
        <div className="text-[14px] leading-relaxed" style={{ color: 'var(--t-text2)' }}>{reason}</div>
        <button type="button" onClick={onRetry} className="btn-secondary" style={{ marginTop: 8 }}>
          重试
        </button>
      </div>
    </div>
  );
}

/** 等待时的那句话 */
function pendingText(key: string): string {
  if (key === 'overview') return '命格解读生成中…';
  if (key.startsWith('palace:')) return '宫位解读生成中…';
  if (key.startsWith('sihua:')) return '四化解读生成中…';
  return '解读生成中…';
}

type Job = () => Promise<void>;

// ─── 面板 ──────────────────────────────────────────────────────────

export default function InsightPanel({ chart, selectedPalace, selectedSiHua }: InsightPanelProps) {
  const [views, setViews] = useState<Record<string, View>>({});
  const [activeKey, setActiveKey] = useState<string>(TOPICS[0].key);
  const [input, setInput] = useState('');

  // 视图的「真相」在 ref 里，state 只是它的一份快照，用来触发渲染。
  // 改视图一律走 patch()：ref 同步更新，紧接着的读取才不会读到旧值。
  const viewsRef = useRef<Record<string, View>>({});
  const activeKeyRef = useRef<string>(TOPICS[0].key);
  /** 最近看过的主题标签：收起宫位 / 四化视图时回到它 */
  const lastTopicRef = useRef<string>(TOPICS[0].key);
  const queueRef = useRef<Job[]>([]);
  const inflightRef = useRef(0);
  /** 每一轮「挂载 → 卸载」一个编号：卸载时被中止的请求回来后，凭它知道不必再记账 */
  const genRef = useRef(0);
  const deadRef = useRef(false);
  const controllers = useRef<Record<string, AbortController>>({});
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bootedRef = useRef(false);
  const chartKeyRef = useRef<string | undefined>(undefined);
  const lastPalaceRef = useRef<Palace | null | undefined>(undefined);
  const lastPalaceKeyRef = useRef<string | undefined>(undefined);
  const lastSihuaRef = useRef<SelectedSiHua | null | undefined>(undefined);
  const lastSihuaKeyRef = useRef<string | undefined>(undefined);
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollKeyRef = useRef<string>('');
  const scrollLenRef = useRef(-1);

  const patch = (key: string, partial: Partial<View>): void => {
    const prev = viewsRef.current;
    const next: View = { ...(prev[key] ?? EMPTY_VIEW), ...partial };
    viewsRef.current = { ...prev, [key]: next };
    setViews(viewsRef.current);
  };

  const activate = (key: string): void => {
    activeKeyRef.current = key;
    setActiveKey(key);
    if (TOPIC_KEYS.has(key)) lastTopicRef.current = key;
  };

  /** 切到一个视图。第一次见到时按 spec 建出来，但先不发请求 */
  const openView = (key: string, spec: ViewSpec): View => {
    const existing = viewsRef.current[key];
    if (existing) {
      activate(key);
      return existing;
    }
    patch(key, { ...spec, status: 'queued', reading: '', thread: [], busy: false });
    activate(key);
    return viewsRef.current[key];
  };

  /** 切到视图并保证它有解读：缓存命中立刻显示，没命中排队请求。出过错的不自动重发，等用户点重试 */
  const ensureReading = (key: string, spec: ViewSpec): void => {
    if (openView(key, spec).status !== 'queued') return;
    startReading(key);
  };

  const startReading = (key: string): void => {
    const v = viewsRef.current[key];
    if (!v) return;
    const cached = cacheGet(chart, v.prompt);
    if (cached !== null) {
      patch(key, { reading: cached, status: 'done' });
      return;
    }
    patch(key, { status: 'loading', reading: '', reason: undefined });
    enqueue(() => streamInto(key, [{ role: 'user', content: v.prompt }], 'reading'));
  };

  // ─── 排队：同时最多 MAX_CONCURRENT 个请求，其余按先后等位置 ──────────

  const settle = (gen: number): void => {
    if (gen !== genRef.current) return; // 是卸载前发出的请求，位置已经另行清零
    inflightRef.current = Math.max(0, inflightRef.current - 1);
    pump();
  };

  const pump = (): void => {
    if (deadRef.current) return;
    while (inflightRef.current < MAX_CONCURRENT && queueRef.current.length > 0) {
      const job = queueRef.current.shift();
      if (!job) break;
      const gen = genRef.current;
      inflightRef.current += 1;
      // 成功、失败都算跑完，把位置让给下一个
      job().then(() => settle(gen), () => settle(gen));
    }
  };

  const enqueue = (job: Job): void => {
    queueRef.current.push(job);
    pump();
  };

  /** 追问串的最后一条是 AI 的那条：把增量或错误写进去 */
  const patchReply = (key: string, reply: Message): void => {
    const v = viewsRef.current[key];
    if (!v || v.thread.length === 0) return;
    patch(key, { thread: [...v.thread.slice(0, -1), reply] });
  };

  const fail = (key: string, target: Target, reason: string): void => {
    if (target === 'reading') patch(key, { status: 'error', reason });
    else patchReply(key, { role: 'assistant', content: '', error: { reason } });
  };

  /**
   * 发一次请求，把流式结果写进 key 这个视图：target 是解读正文或追问回答。
   * 一个视图同一时间只会有一个请求（追问要等解读写完才能发）。
   */
  const streamInto = async (key: string, apiMessages: ChatTurn[], target: Target): Promise<void> => {
    const v = viewsRef.current[key];
    if (!v) return;
    const controller = new AbortController();
    controllers.current[key] = controller;
    // 被中止（页面卸载）之后，回来的一切都不再写
    const alive = (): boolean => !controller.signal.aborted;

    try {
      const res = await fetch('/api/interpret', {
        method: 'POST',
        headers: jsonHeaders(),
        body: JSON.stringify({ chart, messages: apiMessages }),
        signal: controller.signal,
      });
      if (res.status === 404) throw new Error('api-missing');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (!res.body) throw new Error('无响应流');

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let text = '';
      // 一个网络 chunk 可能只带半行 data: {...，要攒到换行再解析，否则会丢字
      let pendingLine = '';
      let sawError = false;
      let errorText = ''; // 错误段的原因文字单独收集，不能丢

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        pendingLine += decoder.decode(value, { stream: true });
        const lines = pendingLine.split('\n');
        pendingLine = lines.pop() ?? '';
        for (const rawLine of lines) {
          const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
          if (!line.startsWith('data: ')) continue;
          const data = line.slice(6);
          if (data === '[DONE]') break;
          try {
            const delta = (JSON.parse(data) as { delta?: { text?: unknown } }).delta?.text;
            if (typeof delta !== 'string' || !delta) continue;
            // 服务端的业务错误走流返回，首段带「【暂不可用】」：改成错误卡片，不当 AI 回复显示
            if (sawError || delta.includes(ERROR_MARKER)) { sawError = true; errorText += delta; continue; }
            text += delta;
            if (alive()) {
              if (target === 'reading') patch(key, { reading: text });
              else patchReply(key, { role: 'assistant', content: text });
            }
          } catch { /* 不是合法 JSON 的行跳过 */ }
        }
      }
      if (!alive()) return;
      if (sawError) {
        // 原因在首段标题之后；把标题去掉、取正文
        fail(key, target, errorText.replace(/\*\*【暂不可用】\*\*/, '').trim() || '服务暂不可用');
      } else if (text) {
        if (target === 'reading') {
          cacheSet(chart, v.prompt, text);
          patch(key, { status: 'done' });
        }
      } else {
        fail(key, target, 'DeepSeek 返回了空内容');
      }
    } catch (e) {
      if (!alive()) return; // 页面卸载时被中止，静默
      const missing = e instanceof Error && e.message === 'api-missing';
      const reason = missing
        ? '解读接口不存在'
        : e instanceof Error && e.message === 'Failed to fetch'
        ? '网络连接失败，请检查网络后重试'
        : `请求失败（${e instanceof Error ? e.message : '未知错误'}）`;
      fail(key, target, reason);
    } finally {
      if (controllers.current[key] === controller) delete controllers.current[key];
      if (target === 'thread' && alive()) patch(key, { busy: false });
    }
  };

  // ─── 追问：每个视图一条自己的串 ──────────────────────────────────

  /** 追问带的历史只有这个视图：它的提示词、它的解读、已有的问答，最后是这次的问题 */
  const buildHistory = (v: View, threadBefore: Message[], question: Message): ChatTurn[] => {
    const turns: ChatTurn[] = [
      { role: 'user', content: v.prompt },
      { role: 'assistant', content: v.reading },
      ...threadBefore.filter(m => !m.error && m.content).map(m => ({ role: m.role, content: m.content })),
      { role: 'user', content: question.content },
    ];
    const recent = turns.slice(-HISTORY_TURNS);
    // 截断后若开头是 AI 的话，去掉它，让对话从提问开始
    while (recent.length > 0 && recent[0].role === 'assistant') recent.shift();
    return recent;
  };

  const ask = (raw: string): void => {
    const text = raw.trim();
    const key = activeKeyRef.current;
    const v = viewsRef.current[key];
    // 解读还没写完、或这个视图已有一条追问在等回答：先不接
    if (!text || !v || v.status !== 'done' || v.busy) return;
    patch(key, { thread: [...v.thread, { role: 'user', content: text }, { role: 'assistant', content: '' }], busy: true });
    setInput('');
    enqueue(() => streamInto(key, buildHistory(v, v.thread, { role: 'user', content: text }), 'thread'));
  };

  /** 追问回答出错后重试：去掉出错的那条回答，把它上面的问题再发一次 */
  const retryReply = (key: string): void => {
    const v = viewsRef.current[key];
    if (!v || v.busy) return;
    const question = v.thread[v.thread.length - 2];
    if (!question || question.role !== 'user') return;
    const before = v.thread.slice(0, -2);
    patch(key, { thread: [...before, question, { role: 'assistant', content: '' }], busy: true });
    enqueue(() => streamInto(key, buildHistory(v, before, question), 'thread'));
  };

  const handleTopicClick = (key: TopicKey): void => {
    ensureReading(key, { prompt: TOPIC_PROMPTS[key] });
  };

  /** 收起头部带标签的那一行（宫位 / 四化），回到刚才的主题 */
  const closeExtra = (): void => activate(lastTopicRef.current);

  // ─── 生命周期 ────────────────────────────────────────────────────

  /** 卸载（或换盘）时：中止所有请求、清空队列。之后回来的响应一律不再记账 */
  const teardown = (): void => {
    deadRef.current = true;
    genRef.current += 1;
    if (debounceRef.current) { clearTimeout(debounceRef.current); debounceRef.current = null; }
    queueRef.current = [];
    inflightRef.current = 0;
    for (const c of Object.values(controllers.current)) c.abort();
    controllers.current = {};
  };

  /** 开发模式下 React 会把同一个组件挂载 → 卸载 → 再挂载跑一遍：被卸载打断的请求在这里补发 */
  const revive = (): void => {
    deadRef.current = false;
    for (const key of Object.keys(viewsRef.current)) {
      const v = viewsRef.current[key];
      if (v.status === 'loading') startReading(key);
      else if (v.busy) {
        patchReply(key, { role: 'assistant', content: '', error: { reason: '回答被中断，请重试' } });
        patch(key, { busy: false });
      }
    }
  };

  // 挂载：自动生成命格总览；卸载：中止请求
  useEffect(() => {
    if (bootedRef.current) {
      if (deadRef.current) revive();
    } else {
      bootedRef.current = true;
      chartKeyRef.current = chartKey(chart);
      handleTopicClick('overview');
    }
    return teardown;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 换了一张盘：各视图的解读都是为前一张盘生成的，全部作废重来
  useEffect(() => {
    const k = chartKey(chart);
    if (k === chartKeyRef.current) return;
    chartKeyRef.current = k;
    if (!bootedRef.current) return; // 首次渲染：挂载时已经按这张盘开了命格
    teardown();
    deadRef.current = false;
    viewsRef.current = {};
    setViews({});
    handleTopicClick('overview');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart]);

  // 盘上点了宫位：立刻切到这个宫位视图；请求等 DEBOUNCE_MS，快速连点时只为最后点的那个宫花调用。
  // 期间再点会取消上一个的计时；取消选中时，如果正看着这个宫位，回到刚才的主题。
  useEffect(() => {
    const sel = selectedPalace ?? null;
    if (sel === lastPalaceRef.current) return;
    lastPalaceRef.current = sel;
    if (debounceRef.current) { clearTimeout(debounceRef.current); debounceRef.current = null; }
    if (!sel) {
      if (lastPalaceKeyRef.current && activeKeyRef.current === lastPalaceKeyRef.current) closeExtra();
      return;
    }
    const key = palaceKey(sel.branch);
    lastPalaceKeyRef.current = key;
    const spec: ViewSpec = { prompt: palacePrompt(sel), label: `宫位 · ${palaceTitle(sel.name)}` };
    openView(key, spec);
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      // 等的这 300ms 里用户已经看别处去了（收起、切了标签）：这个宫先不写，等再点开时再说
      if (activeKeyRef.current !== key) return;
      ensureReading(key, spec);
    }, DEBOUNCE_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPalace]);

  // 盘上点了四化：同样单独成一个视图（/chart 目前没有接这个入口）
  useEffect(() => {
    const sel = selectedSiHua ?? null;
    if (sel === lastSihuaRef.current) return;
    lastSihuaRef.current = sel;
    if (!sel) {
      if (lastSihuaKeyRef.current && activeKeyRef.current === lastSihuaKeyRef.current) closeExtra();
      return;
    }
    const key = sihuaKey(sel);
    lastSihuaKeyRef.current = key;
    ensureReading(key, sihuaSpec(chart, sel));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSiHua]);

  // 滚动：换了视图就回到顶部；当前视图的内容长了就跟着到底部。
  // 后台别的视图在写，不动当前这个的滚动位置。
  useEffect(() => {
    const v = views[activeKey];
    const len = (v?.reading.length ?? 0) + (v?.thread.reduce((s, m) => s + m.content.length, 0) ?? 0);
    const switched = scrollKeyRef.current !== activeKey;
    const grew = len !== scrollLenRef.current;
    scrollKeyRef.current = activeKey;
    scrollLenRef.current = len;
    const el = scrollRef.current;
    if (!el) return;
    if (switched) el.scrollTop = 0;
    else if (grew) el.scrollTop = el.scrollHeight;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey, views]);

  // ─── 渲染 ────────────────────────────────────────────────────────

  const active = views[activeKey];
  const canAsk = active !== undefined && active.status === 'done' && !active.busy;

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex flex-col h-[min(44rem,80dvh)] min-h-0 min-w-0 rounded-xl overflow-hidden card-glass [@media(max-width:639px)]:h-auto [@media(max-width:639px)]:min-h-[22rem]">

        {/* ── 头部：宫位 / 四化行、主题标签、数据去向 ── */}
        <div className="flex-shrink-0 px-2 pt-2.5 pb-2" style={{ borderBottom: '1px solid var(--t-border)' }}>
          {active?.label ? (
            <div
              role="group"
              aria-label="当前解读"
              className="mb-2 flex items-center gap-2 rounded-full pl-3 pr-0.5"
              style={{ minHeight: 44, border: '1px solid var(--ac-bdr)', background: 'var(--ac-bg)' }}
            >
              <span aria-hidden="true" style={{ color: 'var(--ac)', opacity: 0.6 }}>◉</span>
              <span className="text-[14px] font-medium" style={{ color: 'var(--ac)' }}>{active.label}</span>
              <button type="button" className="insight-close ml-auto" aria-label="收起这段解读" onClick={closeExtra}>
                ✕
              </button>
            </div>
          ) : null}

          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1">
            {TOPICS.map(t => {
              const isActive = activeKey === t.key;
              // 不在当前视图里写的那些：标签上用一个小点表示「在写」或「排队」
              const background = !isActive ? views[t.key]?.status : undefined;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => handleTopicClick(t.key)}
                  aria-pressed={isActive}
                  className="insight-tab relative min-h-[44px] px-1 py-1.5 text-[14px] font-medium rounded-full transition-all duration-150"
                  style={{
                    background: isActive ? 'var(--ac-bg)' : 'transparent',
                    border: `1px solid ${isActive ? 'var(--ac-bdr)' : 'transparent'}`,
                    color: isActive ? 'var(--ac)' : 'var(--t-text2)',
                    cursor: 'pointer',
                  }}
                >
                  {t.label}
                  {background === 'loading' ? (
                    <>
                      <span
                        aria-hidden="true"
                        className="absolute top-1.5 right-2 h-1.5 w-1.5 rounded-full animate-pulse motion-reduce:animate-none"
                        style={{ background: 'var(--ac)' }}
                      />
                      <span className="sr-only">（生成中）</span>
                    </>
                  ) : null}
                  {background === 'queued' ? (
                    <span aria-hidden="true" className="absolute top-1.5 right-2 h-1.5 w-1.5 rounded-full" style={{ background: 'var(--ac)', opacity: 0.45 }} />
                  ) : null}
                </button>
              );
            })}
          </div>
          {/* 解读是自动生成的，这里常驻一行告知数据去向 */}
          <div className="mt-1.5 px-0.5" style={{ fontSize: 9, lineHeight: 1.5, color: 'var(--t-faint)' }}>
            解读由 DeepSeek 生成，命盘会发送给它。
            <a href="/privacy" target="_blank" rel="noopener" style={{ color: 'var(--ac)', textDecoration: 'underline', textUnderlineOffset: 2 }}>隐私政策</a>
          </div>
        </div>

        {/* ── 正文：只显示当前视图 ── */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto overscroll-contain p-4 min-h-0">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeKey}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="space-y-4"
            >
              {active === undefined || active.status === 'queued' ? (
                <Pending text={pendingText(activeKey)} />
              ) : active.status === 'error' ? (
                <ErrorCard reason={active.reason ?? '请稍后重试'} onRetry={() => startReading(activeKey)} />
              ) : active.reading === '' ? (
                <Pending text={pendingText(activeKey)} />
              ) : (
                <>
                  <div>
                    <div
                      className="text-[14px] tracking-widest mb-2 flex items-center gap-1.5"
                      style={{ color: 'var(--t-faint)' }}
                    >
                      <span aria-hidden="true" style={{ color: 'var(--t-gold)', opacity: 0.4 }}>✦</span>
                      命理解读
                    </div>
                    <AiContent text={active.reading} streaming={active.status === 'loading'} />
                  </div>

                  {active.thread.length > 0 ? (
                    <div className="space-y-3 border-t pt-4" style={{ borderColor: 'var(--t-border)' }}>
                      {active.thread.map((m, i) => {
                        if (m.error) return <ErrorCard key={i} reason={m.error.reason} onRetry={() => retryReply(activeKey)} />;
                        if (m.role === 'user') {
                          return (
                            <motion.div
                              key={i}
                              initial={{ opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              className="flex justify-end"
                            >
                              <div
                                className="max-w-[85%] rounded-xl px-3 py-2 text-[14px]"
                                style={{
                                  background: 'rgba(212,168,67,0.08)',
                                  border: '1px solid rgba(212,168,67,0.18)',
                                  color: 'var(--t-gold)',
                                }}
                              >
                                {m.content}
                              </div>
                            </motion.div>
                          );
                        }
                        return (
                          <AiContent
                            key={i}
                            text={m.content}
                            streaming={active.busy && i === active.thread.length - 1}
                          />
                        );
                      })}
                    </div>
                  ) : null}
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* ── 追问：属于当前视图 ── */}
        <div className="flex-shrink-0 px-3 pb-3 pt-2" style={{ borderTop: '1px solid var(--t-border)' }}>
          <label htmlFor="insight-followup" style={{ display: 'block', fontSize: 13, color: 'var(--t-faint)', marginBottom: 6 }}>继续追问</label>
          <div className="flex gap-2">
            <input
              type="text"
              id="insight-followup"
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  ask(input);
                }
              }}
              placeholder="继续追问，如：今年适合换工作吗？"
              disabled={!canAsk}
              className="flex-1 min-h-[44px] rounded-full px-3 py-2 text-[14px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ac)] disabled:cursor-not-allowed"
              style={{
                background: 'var(--t-card)',
                border: '1px solid var(--t-border)',
                color: 'var(--t-text)',
              }}
            />
            <button
              type="button"
              onClick={() => ask(input)}
              disabled={!canAsk || !input.trim()}
              className="btn-primary"
              style={{ padding: '0 28px' }}
            >
              {active?.busy ? '…' : '追问'}
            </button>
          </div>
        </div>

      </div>
    </MotionConfig>
  );
}
