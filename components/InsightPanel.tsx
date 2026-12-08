'use client';
import { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { ZiweiChart, Palace } from '@/lib/ziwei/types';
import type { TimeView } from './TimeNav';
import { jsonHeaders } from '@/lib/ai/stream-client';

interface Message {
  role: 'user' | 'assistant';
  content: string;
  hidden?: boolean; // don't show user bubble for auto/topic messages
  /** 这条是错误卡片（不是 AI 回复） */
  error?: { reason: string; retry?: () => void };
}

interface SelectedSiHua {
  starName: string;
  siHua: string;
  view: TimeView;
}

/** 解读结果的本地缓存：同一张盘 + 同一提示词只请求一次 */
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

interface InsightPanelProps {
  chart: ZiweiChart;
  selectedPalace?: Palace | null;
  selectedSiHua?: SelectedSiHua | null;
}

const TOPICS = [
  { key: 'overview',     label: '命格' },
  { key: 'love',        label: '感情' },
  { key: 'career',      label: '事业' },
  { key: 'wealth',      label: '财运' },
  { key: 'health',      label: '健康' },
  { key: 'personality', label: '性格' },
] as const;

const TOPIC_PROMPTS: Record<string, string> = {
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
              <span className="text-[11px] font-semibold tracking-wide" style={{ color: 'var(--t-gold)' }}>
                【{sectionMatch[1]}】
              </span>
            </div>
          );
        }
        if (line.trim() === '') return <div key={i} className="h-1" />;
        const parts = line.split(/\*\*(.+?)\*\*/);
        return (
          <div key={i} className="text-[11px] leading-relaxed" style={{ color: 'var(--t-text2)' }}>
            {parts.map((part, j) =>
              j % 2 === 0
                ? part
                : <strong key={j} className="font-medium" style={{ color: 'var(--t-text)' }}>{part}</strong>
            )}
          </div>
        );
      })}
      {streaming && (
        <span
          className="inline-block w-1.5 h-3 ml-0.5 animate-pulse rounded-sm align-middle"
          style={{ background: 'var(--t-gold)', opacity: 0.6 }}
        />
      )}
    </div>
  );
}

export default function InsightPanel({ chart, selectedPalace, selectedSiHua }: InsightPanelProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [activeTopic, setActiveTopic] = useState<string>('overview');
  const messagesRef = useRef<Message[]>([]); // always-current copy for closures
  const loadingRef = useRef(false);
  const autoLoaded = useRef(false);
  const lastPalaceBranch = useRef<number | undefined>(undefined);
  const lastSiHuaKey = useRef<string | undefined>(undefined);
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);       // 当前请求的中止器
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null); // 宫位点击防抖

  // Keep refs in sync
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  useEffect(() => { loadingRef.current = loading; }, [loading]);

  // 卸载时中止请求、清掉防抖计时器
  useEffect(() => () => { abortRef.current?.abort(); if (debounceRef.current) clearTimeout(debounceRef.current); }, []);

  // Auto-scroll
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  // Auto-generate 命格总览 on mount
  useEffect(() => {
    if (autoLoaded.current) return;
    autoLoaded.current = true;
    sendMessage(TOPIC_PROMPTS.overview, true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Inject palace analysis when palace selected
  // 防抖 300ms：快速连点多个宫位只解读最后点的那个，不白白花调用；期间再点会取消上一个
  useEffect(() => {
    if (!selectedPalace || selectedPalace.branch === lastPalaceBranch.current) return;
    lastPalaceBranch.current = selectedPalace.branch;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;

      const majorStars = selectedPalace.stars.filter(s => s.type === 'major');
      const starDesc = majorStars.length > 0
        ? majorStars.map(s => `${s.name}${s.siHua ? '化' + s.siHua : ''}`).join('、')
        : '空宫（借对宫）';
      const role = PALACE_ROLES[selectedPalace.name] ?? '';

      const prompt = `请重点分析【${selectedPalace.name}】（主管：${role}），该宫主星为${starDesc}，按以下结构输出：

**【宫位定性】**
${selectedPalace.name}在命盘中的意义，以及这种星曜配置的整体判断。

**【主星解读】**
主星在此宫的倪海厦体系解读，引用具体观点。

**【三方四正联动】**
三方四正宫位对此宫的影响。

**【实际建议】**
基于此宫的具体建议。`;

      sendMessage(prompt, true, { replaceLast: true });
    }, 300);
    return () => { if (debounceRef.current) { clearTimeout(debounceRef.current); debounceRef.current = null; } };
  }, [selectedPalace]); // eslint-disable-line react-hooks/exhaustive-deps

  // 注入四化飞化分析
  useEffect(() => {
    if (!selectedSiHua) return;
    const key = `${selectedSiHua.starName}-${selectedSiHua.siHua}-${selectedSiHua.view}`;
    if (key === lastSiHuaKey.current) return;
    lastSiHuaKey.current = key;

    // 找出该星所在宫位
    const palaceOfStar = chart.palaces.find(p =>
      p.stars.some(s => s.name === selectedSiHua.starName)
    );
    const palaceName = palaceOfStar?.name ?? '未知宫位';
    const viewLabel = selectedSiHua.view === 'daxian' ? '大限' : '流年';

    const prompt = `请分析【${viewLabel}${selectedSiHua.starName}化${selectedSiHua.siHua}】的飞化影响，按以下结构输出：

**【化${selectedSiHua.siHua}基本含义】**
化${selectedSiHua.siHua}在倪海厦体系中的核心含义，以及${selectedSiHua.starName}化${selectedSiHua.siHua}的特殊含义。

**【落宫影响】**
${selectedSiHua.starName}化${selectedSiHua.siHua}落在【${palaceName}】，该宫主管的领域受到何种影响，倪师如何解读。

**【三方四正飞化路径】**
化${selectedSiHua.siHua}入${palaceName}后，对其三方四正（对宫、两个三合宫）的联动影响。

**【当前运势影响】**
在${viewLabel}时间维度下，此化${selectedSiHua.siHua}对命主近期运势的具体影响。

**【实际建议】**
基于此四化的具体可操作建议。`;

    sendMessage(prompt, true);
  }, [selectedSiHua]); // eslint-disable-line react-hooks/exhaustive-deps

  const streamResponse = async (
    apiMessages: { role: 'user' | 'assistant'; content: string }[],
    prompt: string,
    replaceLast: boolean,
  ) => {
    // 缓存命中：同一张盘的同一提示词直接显示，不再请求
    const cached = cacheGet(chart, prompt);
    if (cached !== null) {
      setMessages(prev => (replaceLast ? [...prev.slice(0, -1), { role: 'assistant', content: cached }] : [...prev, { role: 'assistant', content: cached }]));
      setLoading(false);
      loadingRef.current = false;
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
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
      let assistantText = '';
      // 一个网络 chunk 可能只带半行 data: {...，要攒到换行再解析，否则会丢字
      let pendingLine = '';
      let sawError = false;
      let errorText = ''; // 错误段的原因文字单独收集，不能丢

      setMessages(prev => (replaceLast ? [...prev.slice(0, -1), { role: 'assistant', content: '' }] : [...prev, { role: 'assistant', content: '' }]));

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
            const delta = JSON.parse(data).delta?.text ?? '';
            // 服务端的业务错误走流返回，首段带「【暂不可用】」：改成错误卡片，不当 AI 回复显示
            if (delta.includes(ERROR_MARKER)) { sawError = true; errorText += delta; continue; }
            if (sawError) { errorText += delta; continue; }
            assistantText += delta;
            const snapshot = assistantText;
            setMessages(prev => {
              const updated = [...prev];
              updated[updated.length - 1] = { role: 'assistant', content: snapshot };
              return updated;
            });
          } catch { /* skip */ }
        }
      }
      if (sawError) {
        // 原因在首段标题之后；把标题去掉、取正文
        const reason = errorText.replace(/\*\*【暂不可用】\*\*/, '').trim() || '服务暂不可用';
        const retryFn = () => sendMessage(prompt, true, { replaceLast });
        setMessages(prev => { const u = [...prev]; u[u.length - 1] = { role: 'assistant', content: '', error: { reason, retry: retryFn } }; return u; });
      } else if (assistantText) {
        cacheSet(chart, prompt, assistantText);
      }
    } catch (e) {
      if (controller.signal.aborted) return; // 用户切换宫位，静默
      const missing = e instanceof Error && e.message === 'api-missing';
      const reason = missing
        ? '解读接口不存在'
        : e instanceof Error && e.message === 'Failed to fetch'
        ? '网络连接失败，请检查网络后重试'
        : `请求失败（${e instanceof Error ? e.message : '未知错误'}）`;
      const retryFn = () => sendMessage(prompt, true, { replaceLast });
      setMessages(prev => {
        // 已经放了一个空的 assistant 占位，替换它；否则追加
        const last = prev[prev.length - 1];
        if (last && last.role === 'assistant' && last.content === '' && !last.error) { const u = [...prev]; u[u.length - 1] = { role: 'assistant', content: '', error: { reason, retry: retryFn } }; return u; }
        return [...prev, { role: 'assistant', content: '', error: { reason, retry: retryFn } }];
      });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setLoading(false);
      loadingRef.current = false;
    }
  };

  /**
   * 发起一次解读。replaceLast=true 时替换最后一条（宫位解读用：切换宫位不堆积消息），
   * 并且会中止正在进行的前一个请求——用户永远看到最后点的那一个。
   */
  const sendMessage = (text: string, hidden = false, opts: { replaceLast?: boolean } = {}) => {
    if (!text.trim()) return;
    if (opts.replaceLast) {
      abortRef.current?.abort();
    } else if (loadingRef.current) {
      return; // 自由追问：等上一条结束
    }
    loadingRef.current = true;
    setLoading(true);

    const userMsg: Message = { role: 'user', content: text, hidden };
    // 历史只带最近几轮、且不带错误卡片；服务端也会截，这里先截省上传
    const apiMessages = [...messagesRef.current.filter(m => !m.error), userMsg]
      .map(m => ({ role: m.role, content: m.content }))
      .slice(-8);

    // 宫位切换：把上一条宫位解读的 user 消息一起换掉，不堆积
    setMessages(prev => {
      if (opts.replaceLast) {
        const last = prev[prev.length - 1];
        if (last && last.role === 'assistant') return [...prev.slice(0, -1), userMsg];
        if (last && last.role === 'user' && last.hidden) return [...prev.slice(0, -1), userMsg];
      }
      return [...prev, userMsg];
    });
    setInput('');
    streamResponse(apiMessages, text, opts.replaceLast ?? false);
  };

  const retry = (m: Message) => {
    if (!m.error?.retry) return;
    // 去掉错误卡片后重发
    setMessages(prev => prev.filter(x => x !== m));
    m.error.retry();
  };

  const handleTopicClick = (topicKey: string) => {
    if (loadingRef.current) return;
    setActiveTopic(topicKey);
    sendMessage(TOPIC_PROMPTS[topicKey], true);
  };

  const handleSend = () => {
    sendMessage(input);
  };

  return (
    <div className="flex flex-col h-[min(44rem,80dvh)] min-h-0 min-w-0 rounded-xl overflow-hidden card-glass">

      {/* ── Topic buttons ── */}
      <div className="flex-shrink-0 px-2 pt-2.5 pb-2" style={{ borderBottom: '1px solid var(--t-border)' }}>
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1">
          {TOPICS.map(t => {
            const isActive = activeTopic === t.key;
            return (
              <button
                key={t.key}
                onClick={() => handleTopicClick(t.key)}
                disabled={loading}
                className="py-1.5 text-[10px] font-medium rounded-lg transition-all duration-150 disabled:opacity-40"
                style={{
                  background: isActive ? 'rgba(212,168,67,0.12)' : 'transparent',
                  border: `1px solid ${isActive ? 'rgba(212,168,67,0.3)' : 'var(--t-border)'}`,
                  color: isActive ? 'var(--t-gold)' : 'var(--t-faint)',
                }}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        {/* 解读是自动生成的，这里常驻一行告知数据去向 */}
        <div className="mt-1.5 px-0.5" style={{ fontSize: 9, lineHeight: 1.5, color: 'var(--t-faint)' }}>
          解读由 DeepSeek 生成，命盘会发送给它。
          <a href="/privacy" target="_blank" rel="noopener" style={{ color: 'var(--t-gold)', opacity: 0.85, textDecoration: 'underline', textUnderlineOffset: 2 }}>隐私政策</a>
        </div>
      </div>

      {/* ── Messages ── */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-4 min-h-0">

        {/* Loading state before first message */}
        {messages.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <div className="text-4xl mb-3" style={{ color: 'var(--t-gold)', opacity: 0.1 }}>✦</div>
            <p className="text-[10px] animate-pulse" style={{ color: 'var(--t-faint)' }}>命格解读生成中…</p>
          </div>
        )}

        <AnimatePresence initial={false}>
          {messages.map((msg, i) => {
            if (msg.role === 'user' && msg.hidden) return null;

            // 错误卡片：红框、写清原因、给重试。不混在 AI 回复里
            if (msg.error) {
              return (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex items-start gap-3 rounded-xl px-3.5 py-3"
                  style={{ border: '1px solid rgba(200,70,60,0.45)', background: 'rgba(200,70,60,0.08)' }}
                  role="alert"
                >
                  <span style={{ color: '#c8463c', fontSize: 14, lineHeight: 1.4 }}>!</span>
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] font-medium mb-0.5" style={{ color: '#c8463c' }}>解读暂不可用</div>
                    <div className="text-[11px] leading-relaxed" style={{ color: 'var(--t-text2)' }}>{msg.error.reason}</div>
                    {msg.error.retry && (
                      <button
                        type="button"
                        onClick={() => retry(msg)}
                        disabled={loading}
                        className="mt-2 text-[11px] px-3 py-1 rounded-lg transition-all disabled:opacity-40"
                        style={{ border: '1px solid rgba(200,70,60,0.5)', color: '#c8463c', background: 'transparent', cursor: 'pointer' }}
                      >
                        重试
                      </button>
                    )}
                  </div>
                </motion.div>
              );
            }

            if (msg.role === 'user') {
              return (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex justify-end"
                >
                  <div
                    className="max-w-[85%] rounded-xl px-3 py-2 text-[11px]"
                    style={{
                      background: 'rgba(212,168,67,0.08)',
                      border: '1px solid rgba(212,168,67,0.18)',
                      color: 'var(--t-gold)',
                    }}
                  >
                    {msg.content}
                  </div>
                </motion.div>
              );
            }

            // Assistant message
            const isLastMsg = i === messages.length - 1;
            return (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
              >
                <div
                  className="text-[9px] tracking-widest mb-2 flex items-center gap-1.5"
                  style={{ color: 'var(--t-faint)' }}
                >
                  <span style={{ color: 'var(--t-gold)', opacity: 0.4 }}>✦</span>
                  命理解读
                </div>
                <AiContent text={msg.content} streaming={loading && isLastMsg} />
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>

      {/* ── Input ── */}
      <div className="flex-shrink-0 px-3 pb-3 pt-2" style={{ borderTop: '1px solid var(--t-border)' }}>
        <div className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && !e.shiftKey && handleSend()}
            placeholder="继续追问，如：今年适合换工作吗？"
            disabled={loading}
            className="flex-1 rounded-lg px-3 py-2 text-[11px] focus:outline-none transition-colors"
            style={{
              background: 'var(--t-card)',
              border: '1px solid var(--t-border)',
              color: 'var(--t-text)',
            }}
          />
          <button
            onClick={handleSend}
            disabled={loading || !input.trim()}
            className="px-3 py-2 rounded-lg text-[11px] font-medium transition-all disabled:opacity-30 disabled:cursor-not-allowed"
            style={{
              background: 'rgba(212,168,67,0.15)',
              border: '1px solid rgba(212,168,67,0.25)',
              color: 'var(--t-gold)',
            }}
          >
            {loading ? '…' : '追问'}
          </button>
        </div>
      </div>

    </div>
  );
}
