import { adminPassword } from '@/lib/server/admin';
import { hasAnyInvite } from '@/lib/server/invites';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 邀请页用的公开信息：站点现在有没有邀请码、管理密码配了没有。
 * 只用来决定邀请页上显示哪句提示（比如「还没有生成任何邀请码」），不透露任何码。
 */
export async function GET() {
  return Response.json({ hasInvites: hasAnyInvite(), adminConfigured: !!adminPassword() });
}
