import { create } from 'zustand';

export interface ActiveCastSession {
  deviceId: string;
  deviceName: string;
  title: string;
  watchPath: string;
  isNative: boolean;
  mode?: 'direct' | 'direct-http' | 'proxy';
  /** 起播位置（秒）：用于遥控面板显示与 ±15s 跳转 */
  startPosition?: number;
  /** 起播时刻（毫秒时间戳）：本地推算当前进度 */
  startedAt?: number;
  /** 是否已被遥控暂停 */
  paused?: boolean;
}

interface CastSessionState {
  activeCast: ActiveCastSession | null;
  setActiveCast: (session: ActiveCastSession | null) => void;
}

export const useCastSession = create<CastSessionState>((set) => ({
  activeCast: null,
  setActiveCast: (activeCast) => set({ activeCast }),
}));
