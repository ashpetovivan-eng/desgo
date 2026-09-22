import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { User } from "./types";
interface Auth {
  user: User | null;
  access_token: string;
  refresh_token: string;
  setSession: (data: {
    user: User;
    access_token: string;
    refresh_token: string;
  }) => void;
  setUser: (user: User) => void;
  clear: () => void;
}
export const useAuth = create<Auth>()(
  persist(
    (set) => ({
      user: null,
      access_token: "",
      refresh_token: "",
      setSession: (data) => set(data),
      setUser: (user) => set({ user }),
      clear: () => set({ user: null, access_token: "", refresh_token: "" }),
    }),
    { name: "desgo-auth" },
  ),
);
