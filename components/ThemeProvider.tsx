'use client';
import { createContext, useContext, useEffect, useLayoutEffect, useState } from 'react';

export type Theme = 'dark' | 'light';

/** 服务端和客户端首次渲染都用这个默认值：两边一致，才不会触发 React #418（水合文字不一致） */
const DEFAULT_THEME: Theme = 'dark';

const ThemeContext = createContext<{
  theme: Theme;
  toggle: () => void;
}>({ theme: DEFAULT_THEME, toggle: () => {} });

/** <html data-theme> 上当前有效的主题（由 layout 里的内联脚本在首帧前写好） */
function attrTheme(): Theme | null {
  const attr = document.documentElement.getAttribute('data-theme');
  return attr === 'light' || attr === 'dark' ? attr : null;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // 首次渲染不读浏览器状态——否则服务端（默认暗色）和客户端（网址或存下来的主题）渲染结果不同
  const [theme, setTheme] = useState<Theme>(DEFAULT_THEME);
  const [mounted, setMounted] = useState(false);

  // 挂载时把真实主题同步进状态。网址带了 ?theme= 时内联脚本已经把它写在属性上，
  // 以它为准，不再被之前存下来的主题盖掉。用 useLayoutEffect：在浏览器绘制前完成，不闪一帧默认主题。
  useLayoutEffect(() => {
    setMounted(true);
    const current = attrTheme();
    if (current) setTheme(current);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    localStorage.setItem('ziwei-theme', theme);
  }, [theme, mounted]);

  const toggle = () => {
    const root = document.documentElement;
    root.classList.add('theme-transitioning');
    setTheme(t => t === 'dark' ? 'light' : 'dark');
    setTimeout(() => root.classList.remove('theme-transitioning'), 420);
  };

  return (
    <ThemeContext.Provider value={{ theme, toggle }}>
      {children}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
