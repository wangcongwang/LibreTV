/**
 * 原生「正在播放」控制回传通道。
 *
 * Android 壳里通知栏/控制中心的播放、暂停、上一首、下一首按钮由原生 MediaSession
 * 触发，原生只会调用一个固定入口 `window.__libreMediaControl(action)`；
 * 这里把它转给当前真正在播的模块（听歌或视频），谁先注册谁优先响应。
 */

export type NativeMediaAction = 'play' | 'pause' | 'next' | 'prev' | 'stop' | `seek:${number}`;

type Handler = (action: NativeMediaAction) => boolean;

const handlers: Handler[] = [];

/** 注册播放控制器；返回注销函数。后注册的优先响应（视频页打开时压过背景音乐） */
export function registerNativeMediaHandler(handler: Handler): () => void {
  handlers.push(handler);
  return () => {
    const idx = handlers.indexOf(handler);
    if (idx >= 0) handlers.splice(idx, 1);
  };
}

let installed = false;

/** 安装全局入口，只装一次；重复调用无副作用 */
export function installNativeMediaControl(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  (window as unknown as { __libreMediaControl?: (action: string) => void }).__libreMediaControl = (
    action: string
  ) => {
    const normalized = action as NativeMediaAction;
    for (let i = handlers.length - 1; i >= 0; i -= 1) {
      try {
        if (handlers[i](normalized)) return;
      } catch {
        /* 单个控制器异常不影响下一个 */
      }
    }
  };
}
