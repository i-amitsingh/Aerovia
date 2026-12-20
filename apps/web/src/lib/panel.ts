import { create } from 'zustand';

export type Panel = 'login' | 'register' | 'profile' | 'help' | 'trips' | 'preview';
export const usePanel = create<{
  active: Panel | null;
  show: (active: Panel | null) => void;
}>((set) => ({
  active: null,
  show: (active) => set({ active }),
}));
