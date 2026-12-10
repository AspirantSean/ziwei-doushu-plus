export const metadata = { title: '隐私政策 · 紫微命盘', description: '紫微命盘隐私政策' };

/**
 * 隐私政策。每一节都要能在代码里找到对应，不写没有的功能：
 *   - 收集的信息   ← BirthForm / NamingOptions 表单字段
 *   - 本地存储     ← localStorage 各键（lib/qiming/history.ts、lib/ai/stream-client.ts、
 *                    components/SettingsPanel.tsx、InsightPanel 缓存、lib/jiemeng/history.ts）
 *   - 发给 AI 的   ← lib/ai/prompts.ts、lib/qiming/prompt.ts、lib/qiming/explain.ts、lib/jiemeng/prompt.ts
 *   - 服务端存储   ← lib/server/db.ts（records / usage 两张表）
 *   - cookie       ← proxy.ts（邀请码）
 * 改动这些代码时，同步改这页。
 */
export default function PrivacyPage() {
  return (
    <>
      <header className="page-topbar">
        <a href="/" className="page-topbar-back">
          <span style={{ fontSize: '16px' }}>‹</span>
          <span>返回首页</span>
        </a>
        <div style={{ width: '1px', height: '20px', background: 'var(--bdr-med)' }} />
        <span className="page-topbar-title">紫微命盘</span>
      </header>
      <main style={{ maxWidth: 800, margin: '0 auto', padding: '60px 24px 80px', color: 'var(--tx-1)', lineHeight: 1.8 }}>
        <h1 style={{ fontSize: 28, fontWeight: 600, marginBottom: 8 }}>隐私政策</h1>
        <p style={{ fontSize: 12, color: 'var(--tx-3)', marginBottom: 32 }}>最后更新：2026年12月</p>

        <p style={{ padding: '12px 16px', borderRadius: 'var(--r-md)', background: 'var(--ac-bg)', border: '1px solid var(--ac-bdr)', fontSize: 14 }}>
          <strong>请先看这一条：</strong>排盘本身完全在你的浏览器里完成，不联网。
          但只要你点了「AI 解读」「开始合盘」「开始起名」，你填写的出生信息（起名时包括<strong>父母双方</strong>的出生日期、姓名）
          就会<strong>原样发送给 DeepSeek</strong> 用于生成内容。我们不做匿名化，因为去掉这些信息就算不出结果。
          用「周公解梦」时，发送的是你写下的梦、选中的处境和之后的追问。
          不想发送的话，只用排盘、不用 AI 功能即可。
        </p>

        <h2 style={{ fontSize: 18, marginTop: 32, marginBottom: 12 }}>1. 我们收集的信息</h2>
        <p>全部由你主动填写，没有账号、手机号、支付，也不做任何追踪统计：</p>
        <ul style={{ paddingLeft: 24 }}>
          <li><strong>排盘</strong>：姓名（选填）、出生公历年月日、出生时间、性别、出生省市</li>
          <li><strong>合盘</strong>：两个人的上述信息</li>
          <li><strong>起名</strong>：父母双方的出生信息与姓名、姓氏、宝宝性别与预产期、避讳字、字辈、已有子女名字、风格偏好</li>
          <li><strong>名字解读</strong>：你输入的名字，以及选填的出生日期、时间、出生地；从起名页点过去时会带上那边填好的父母出生信息</li>
          <li><strong>解梦</strong>：你写下的梦、选中的处境标签（如孕期、求职或备考）、之后的追问</li>
          <li><strong>可选</strong>：你自己的 DeepSeek 密钥（见第 5 节）</li>
          <li><strong>邀请码</strong>：一人一个。管理员生成时可以填一个备注（比如名字），并记录它最近一次使用的时间和每天的用量</li>
        </ul>

        <h2 style={{ fontSize: 18, marginTop: 32, marginBottom: 12 }}>2. 信息存在哪里</h2>
        <p><strong>大部分只存在你自己的浏览器里</strong>（localStorage），换浏览器或清除站点数据就没了：</p>
        <ul style={{ paddingLeft: 24 }}>
          <li>最近的排盘、起名记录、收藏的名字、已生成的解读。<strong>这些记录按邀请码分开存</strong>：同一台设备上，用不同邀请码登录的人互相看不到对方的记录</li>
          <li>排盘解读的缓存（同一张盘不重复请求）</li>
          <li>最近的解梦记录（最多 20 条）。梦往往涉及私密的事，所以只存在这里，不上传，也不进找回码同步和备份文件</li>
          <li>主题偏好等这台设备上的设置</li>
          <li>你自己填的 DeepSeek 密钥（如果填了）</li>
        </ul>
        <p>
          <strong>下面这些会存到服务器</strong>：
        </p>
        <ul style={{ paddingLeft: 24 }}>
          <li><strong>找回码同步</strong>（需要你主动点「上传」）：你浏览器里的排盘 / 起名记录、收藏会以一个 8 位找回码为索引存在服务器的 SQLite 数据库里，用于换设备时取回，<strong>并绑定你的邀请码</strong>：只有用同一个邀请码登录的人能取回。找回码丢了，我们也找不回来。</li>
          <li><strong>每日额度计数</strong>：记录「这个邀请码今天用了几次起名 / 解读 / 解梦」，不含出生信息。</li>
          <li><strong>邀请码本身</strong>：码、备注、是否停用、最近一次使用的时间。</li>
        </ul>
        <p>服务器上的数据<strong>没有加密存储</strong>，由站点管理员保管；管理员能看到邀请码的备注和使用情况，也能看到找回码同步的内容。它会保留到你不再使用或管理员删除为止。</p>

        <h2 style={{ fontSize: 18, marginTop: 32, marginBottom: 12 }}>3. 哪些信息会发给 DeepSeek</h2>
        <p>本站没有自己的 AI 模型，所有解读都调用 DeepSeek 的接口。以下操作会把数据发送出去：</p>
        <ul style={{ paddingLeft: 24 }}>
          <li><strong>排盘解读</strong>：整张命盘（由出生信息排出）与你的追问</li>
          <li><strong>合盘分析</strong>：两个人的命盘与你的追问</li>
          <li><strong>起名</strong>：父母双方的出生信息、据此排出的命盘摘要、姓氏与各项偏好</li>
          <li><strong>名字解读</strong>：你输入的名字、选填的出生信息，以及从起名页带过去时带上的父母出生信息</li>
          <li><strong>周公解梦</strong>：你写下的梦、选中的处境、追问，以及词条库里对应梦象的古籍原文和白话（服务器从词条库取出后一并发出）</li>
        </ul>
        <p>数据受 DeepSeek 自身的隐私政策约束。我们只发送生成内容所需的最少字段，但如前所述<strong>不做匿名化</strong>。</p>

        <h2 style={{ fontSize: 18, marginTop: 32, marginBottom: 12 }}>4. Cookie</h2>
        <p>
          本站只使用一个 cookie：你的邀请码（输入或点开邀请链接后记录，一年有效）。页面脚本需要读它，才能把你的记录按邀请码分开存，
          所以它没有设成脚本不可读；这个码本来也会出现在发给你的邀请链接里。没有广告 cookie，没有第三方统计。
          管理页用的管理密码不写 cookie，只留在那个标签页的会话存储里，关掉标签页就没了。
        </p>

        <h2 style={{ fontSize: 18, marginTop: 32, marginBottom: 12 }}>5. 自带密钥</h2>
        <p>如果你在「设置」里填了自己的 DeepSeek 密钥，它只存在你的浏览器里，随每次 AI 请求发送给本站服务器，服务器原样转发给 DeepSeek、<strong>不会记录或保存</strong>。这种方式花的是你自己的 DeepSeek 账户额度。</p>

        <h2 style={{ fontSize: 18, marginTop: 32, marginBottom: 12 }}>6. 你的权利</h2>
        <ul style={{ paddingLeft: 24 }}>
          <li><strong>查看 / 导出</strong>：「设置」里可导出全部本地数据为备份文件</li>
          <li><strong>删除本地数据</strong>：清除浏览器的站点数据，或用各页面的「清空」按钮</li>
          <li><strong>删除服务器数据</strong>：联系站点管理员，说明你的邀请码或找回码</li>
        </ul>

        <h2 style={{ fontSize: 18, marginTop: 32, marginBottom: 12 }}>7. 未成年人</h2>
        <p>本站面向 18 岁以上用户。命理内容仅供参考与娱乐，不构成医疗、法律、投资或人生决策建议。</p>

        <h2 style={{ fontSize: 18, marginTop: 32, marginBottom: 12 }}>8. 政策变更</h2>
        <p>功能变化时本页会同步更新。</p>

        <p style={{ marginTop: 48, fontSize: 12, color: 'var(--tx-3)' }}>
          <a href="/terms" style={{ color: 'var(--ac)' }}>服务条款</a> · <a href="/" style={{ color: 'var(--ac)' }}>返回首页</a>
        </p>
      </main>
    </>
  );
}
