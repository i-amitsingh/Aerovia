import { create } from 'zustand';

export type Panel = 'login' | 'register' | 'help' | 'preview';
export const usePanel = create<{
  active: Panel | null;
  show: (active: Panel | null) => void;
}>((set) => ({
  active: null,
  show: (active) => set({ active }),
}));
