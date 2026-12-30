import { createContext, useContext, type ReactNode } from 'react';
import type { ServerSafeAccount } from '../services/api';

export interface AuthContextValue {
  account: ServerSafeAccount | null;
  isSignedIn: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  setAccount: (account: ServerSafeAccount | null) => void;
  signOut: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  value,
  children,
}: {
  value: AuthContextValue;
  children: ReactNode;
}) {
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return ctx;
}
