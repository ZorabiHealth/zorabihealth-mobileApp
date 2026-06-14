import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  type PropsWithChildren,
} from 'react';
import * as SecureStore from 'expo-secure-store';
import { supabase } from './supabase';
import type { Session, User } from '@supabase/supabase-js';

const LOGIN_TIME_KEY = 'zh_login_time';

// ─── Types ─────────────────────────────────────────────────────
interface AuthContextType {
  session: Session | null;
  user: User | null;
  loading: boolean;
  loginTime: string | null;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  session: null,
  user: null,
  loading: true,
  loginTime: null,
  signIn: async () => ({ error: null }),
  signUp: async () => ({ error: null }),
  signOut: async () => {},
});

// ─── Provider ──────────────────────────────────────────────────
export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [loginTime, setLoginTime] = useState<string | null>(null);

  useEffect(() => {
    // Load saved login time
    SecureStore.getItemAsync(LOGIN_TIME_KEY).then((saved) => {
      if (saved) setLoginTime(saved);
    }).catch(() => {});

    // Fetch the initial session
    supabase.auth.getSession().then(({ data: { session: s } }) => {
      setSession(s);
      setLoading(false);
    }).catch(() => {
      // Invalid/expired refresh token – clear the stored session
      supabase.auth.signOut();
      setSession(null);
      setLoading(false);
    });

    // Listen for auth state changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'SIGNED_IN') {
        const now = new Date().toISOString();
        setLoginTime(now);
        SecureStore.setItemAsync(LOGIN_TIME_KEY, now).catch(() => {});
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error as Error | null };
  };

  const signUp = async (email: string, password: string) => {
    const { error } = await supabase.auth.signUp({ email, password });
    return { error: error as Error | null };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        loading,
        loginTime,
        signIn,
        signUp,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// ─── Hook ──────────────────────────────────────────────────────
export const useAuth = () => useContext(AuthContext);
