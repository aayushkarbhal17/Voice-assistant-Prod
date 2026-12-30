import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api, setAuthTokenGetter } from '../api/client';
import { isSupabaseFrontendConfigured, supabase } from '../lib/supabaseClient';
import type { ManagerProfile } from '../types/api';

interface ManagerAuthContextValue {
  supabaseConfigured: boolean;
  loading: boolean;
  authenticated: boolean;
  manager: ManagerProfile | null;
  accessToken: string | null;
  storageMode: string;
  authError: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const ManagerAuthContext = createContext<ManagerAuthContextValue | null>(null);

export function ManagerAuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(isSupabaseFrontendConfigured);
  const [manager, setManager] = useState<ManagerProfile | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [storageMode, setStorageMode] = useState<string>('sqlite');
  const [authError, setAuthError] = useState<string | null>(null);

  const tokenRef = useRef<string | null>(null);
  useEffect(() => {
    tokenRef.current = accessToken;
    setAuthTokenGetter(() => tokenRef.current);
    return () => setAuthTokenGetter(null);
  }, [accessToken]);

  const verifyBackendManager = useCallback(async (token: string | null) => {
    if (!token) {
      tokenRef.current = null;
      setAccessToken(null);
      setManager(null);
      setLoading(false);
      return;
    }

    tokenRef.current = token;
    setAccessToken(token);
    try {
      const me = await api.getManagerMe();
      setManager(me.manager);
      setStorageMode(me.storage_mode);
      setAuthError(null);
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'This account is not authorized as an Aura Skincare manager.';
      setAuthError(msg);
      setManager(null);
      setAccessToken(null);
      tokenRef.current = null;
      if (supabase) {
        await supabase.auth.signOut();
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!supabase || !isSupabaseFrontendConfigured) {
      setLoading(false);
      return;
    }

    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      void verifyBackendManager(data.session?.access_token ?? null);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      void verifyBackendManager(session?.access_token ?? null);
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [verifyBackendManager]);

  const signIn = async (email: string, password: string) => {
    if (!supabase) {
      throw new Error('Supabase Auth is not configured in frontend environment variables.');
    }
    setAuthError(null);
    setLoading(true);
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) {
      setLoading(false);
      setAuthError(error.message);
      throw new Error(error.message);
    }
    await verifyBackendManager(data.session?.access_token ?? null);
  };

  const signOut = async () => {
    tokenRef.current = null;
    setAccessToken(null);
    setManager(null);
    setAuthError(null);
    if (supabase) {
      await supabase.auth.signOut();
    }
  };

  return (
    <ManagerAuthContext.Provider
      value={{
        supabaseConfigured: isSupabaseFrontendConfigured,
        loading,
        authenticated: Boolean(manager && accessToken),
        manager,
        accessToken,
        storageMode,
        authError,
        signIn,
        signOut,
      }}
    >
      {children}
    </ManagerAuthContext.Provider>
  );
}

export function useManagerAuth(): ManagerAuthContextValue {
  const ctx = useContext(ManagerAuthContext);
  if (!ctx) {
    throw new Error('useManagerAuth must be used inside ManagerAuthProvider.');
  }
  return ctx;
}
