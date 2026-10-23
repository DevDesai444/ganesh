"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { User } from "@/types";

interface AuthState {
  user: User;
}

const defaultUser: User = {
  id: "00000000-0000-0000-0000-000000000001",
  email: "",
  displayName: "Dev",
  avatar: null,
  isAnonymous: false,
};

const AuthContext = createContext<AuthState>({ user: defaultUser });

export function AuthProvider({ children }: { children: ReactNode }) {
  return (
    <AuthContext value={{ user: defaultUser }}>
      {children}
    </AuthContext>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
