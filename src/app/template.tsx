/**
 * 全站路由转场：切换页面时统一淡入上移，和安卓 App 的页面切换手感一致。
 * Next.js 会在每次导航时重新挂载 template，因此动画只播一次。
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="app-page-enter">{children}</div>;
}
