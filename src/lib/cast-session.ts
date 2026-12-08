import { create } from 'zustand';

export interface ActiveCastSession {
  deviceId: string;
  deviceName: string;
  title: string;
  watchPath: string;
  isNative: boolean;
  mode?: 'direct' | 'direct-http' | 'proxy';
}

interface CastSessionState {
  activeCast: ActiveCastSession | null;
  setActiveCast: (session: ActiveCastSession | null) => void;
}

export const useCastSession = create<CastSessionState>((set) => ({
  activeCast: null,
  setActiveCast: (activeCast) => set({ activeCast }),
}));
