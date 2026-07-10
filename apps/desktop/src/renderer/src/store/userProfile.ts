import { create } from "zustand";

export interface ProfileAnchor {
  x: number;
  y: number;
}

interface UserProfileState {
  userId: string | null;
  anchor: ProfileAnchor | null;
  openProfile: (userId: string, anchor: ProfileAnchor) => void;
  closeProfile: () => void;
}

export const useUserProfileStore = create<UserProfileState>((set) => ({
  userId: null,
  anchor: null,
  openProfile(userId, anchor) {
    set({ userId, anchor });
  },
  closeProfile() {
    set({ userId: null, anchor: null });
  },
}));

export function profileAnchorFromEvent(event: React.MouseEvent): ProfileAnchor {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  return { x: rect.left, y: rect.bottom + 4 };
}
