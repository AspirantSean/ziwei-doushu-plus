import type { Metadata } from 'next';
import NameInterpret from '@/components/qiming/NameInterpret';

export const metadata: Metadata = {
  title: '名字解读 · 紫微命盘',
  description: '输入一个名字，先看程序核实的字义、出处、读音、五行与笔画，再看一篇解读；可选填出生信息，加入生肖与八字喜用神。',
};

/**
 * 「名字解读」：发来一个名字，帮你看清它。
 * 交互在 NameInterpret（客户端组件）；这里只负责页面的标题与描述。
 */
export default function JieduPage() {
  return <NameInterpret />;
}
