'use client';
/**
 * 渲染 AI 写的解读正文：只认整行 **【标题】** 与行内 **加粗**，其余按纯文本显示。
 * 名字卡片的「解读分析」和「名字解读」页共用。
 */
export default function AiContent({ text, streaming }: { text: string; streaming?: boolean }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {text.split('\n').map((line, i) => {
        // 小节标题：整行的 **【标题】**。模型偶尔会漏掉方括号，只写成整行的 **标题**（短、不带标点）——也算标题
        const section = line.match(/^\*\*【(.+?)】\*\*$/) ?? line.match(/^\*\*([^*【】，。；：、！？…]{1,12})\*\*$/);
        if (section) {
          return (
            <div key={i} style={{ paddingTop: i === 0 ? 0 : 12, paddingBottom: 4 }}>
              <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--ac)', letterSpacing: '0.04em' }}>【{section[1]}】</span>
            </div>
          );
        }
        if (line.trim() === '') return <div key={i} style={{ height: 4 }} />;
        const parts = line.split(/\*\*(.+?)\*\*/);
        return (
          <div key={i} style={{ fontSize: 15, lineHeight: 1.8, color: 'var(--tx-1)' }}>
            {parts.map((part, j) => j % 2 === 0 ? part : <strong key={j} style={{ fontWeight: 600, color: 'var(--tx-0)' }}>{part}</strong>)}
          </div>
        );
      })}
      {streaming && (
        <span
          aria-label="正在生成"
          style={{ display: 'inline-block', width: 7, height: 13, background: 'var(--ac)', opacity: 0.6, borderRadius: 2, animation: 'pulse 1s ease-in-out infinite', verticalAlign: 'middle', marginLeft: 2 }}
        />
      )}
    </div>
  );
}
