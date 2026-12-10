import type { Metadata } from 'next';
import AdminPanel from '@/components/admin/AdminPanel';

export const metadata: Metadata = {
  title: '邀请码管理 · 紫微命盘',
  robots: { index: false, follow: false },
};

/** 管理员用：生成、停用、删除邀请码。入口不进 sitemap，也不要被搜索引擎收录 */
export default function AdminPage() {
  return <AdminPanel />;
}
