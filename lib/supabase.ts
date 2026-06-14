import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

// ─── Secure Storage Adapter ────────────────────────────────────
// Since SecureStore has a 2048-byte limit on Android, we slim down the
// session object before saving to ensure it stays well under the limit.
const ExpoSecureStoreAdapter = {
  getItem: async (key: string): Promise<string | null> => {
    if (Platform.OS === 'web') {
      return localStorage.getItem(key);
    }
    return SecureStore.getItemAsync(key);
  },
  setItem: async (key: string, value: string): Promise<void> => {
    let finalValue = value;
    if (key.includes('-auth-token')) {
      try {
        const session = JSON.parse(value);
        if (session && session.user) {
          // Keep only essential fields of the user object to stay well below 2048 bytes
          const slimSession = {
            access_token: session.access_token,
            refresh_token: session.refresh_token,
            expires_at: session.expires_at,
            expires_in: session.expires_in,
            token_type: session.token_type,
            user: {
              id: session.user.id,
              email: session.user.email,
            },
          };
          finalValue = JSON.stringify(slimSession);
        }
      } catch (e) {
        console.error('[SecureStore] Failed to slim down session:', e);
      }
    }
    if (Platform.OS === 'web') {
      localStorage.setItem(key, finalValue);
      return;
    }
    await SecureStore.setItemAsync(key, finalValue);
  },
  removeItem: async (key: string): Promise<void> => {
    if (Platform.OS === 'web') {
      localStorage.removeItem(key);
      return;
    }
    await SecureStore.deleteItemAsync(key);
  },
};

// ─── Supabase Client ───────────────────────────────────────────
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error("Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_ANON_KEY environment variables");
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: ExpoSecureStoreAdapter,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
