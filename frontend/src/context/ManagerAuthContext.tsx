import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api, ApiRequestError, setAuthTokenGetter, type RequestDiagnostic } from '../api/client';
import {
  isSupabaseFrontendConfigured,
  safeBrowserStorage,
  supabase,
} from '../lib/supabaseClient';
import type { ManagerProfile } from '../types/api';

const MANAGER_SESSION_KEY = 'aura_manager_session_v1';

interface StoredManagerSession {
  access_token: string;
  refresh_token?: string;
}

interface ManagerAuthContextValue {
  supabaseConfigured: boolean;
  loading: boolean;
  authenticated: boolean;
  manager: ManagerProfile | null;
  accessToken: string | null;
  storageMode: string;
  authError: string | null;
  authDiagnostic: RequestDiagnostic | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const ManagerAuthContext = createContext<ManagerAuthContextValue | null>(null);

function readStoredToken(): string | null {
  const raw = safeBrowserStorage.getItem(MANAGER_SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredManagerSession;
    return parsed.access_token || null;
  } catch {
    return null;
  }
}

export function ManagerAuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(isSupabaseFrontendConfigured);
  const [manager, setManager] = useState<ManagerProfile | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [storageMode, setStorageMode] = useState<string>('sqlite');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authDiagnostic, setAuthDiagnostic] = useState<RequestDiagnostic | null>(null);

  const tokenRef = useRef<string | null>(null);
  const verifyingTokenRef = useRef<string | null>(null);

  useEffect(() => {
    tokenRef.current = accessToken;
    setAuthTokenGetter(() => tokenRef.current);
    return () => setAuthTokenGetter(null);
  }, [accessToken]);

  const clearSessionState = useCallback(async () => {
    tokenRef.current = null;
    verifyingTokenRef.current = null;
    setAccessToken(null);
    setManager(null);
    safeBrowserStorage.removeItem(MANAGER_SESSION_KEY);
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } catch {
        // Best-effort cleanup when direct Supabase Auth host is unreachable on mobile
      }
    }
  }, []);

  const verifyBackendManager = useCallback(
    async (token: string | null) => {
      if (!token) {
        tokenRef.current = null;
        verifyingTokenRef.current = null;
        setAccessToken(null);
        setManager(null);
        setLoading(false);
        return;
      }

      // Avoid duplicate concurrent /manager/me requests for the same token
      if (verifyingTokenRef.current === token) {
        return;
      }
      verifyingTokenRef.current = token;
      tokenRef.current = token;
      setAccessToken(token);

      try {
        const me = await api.getManagerMe();
        setManager(me.manager);
        setStorageMode(me.storage_mode);
        setAuthError(null);
        setAuthDiagnostic(null);
      } catch (err: unknown) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to verify manager session with backend.';
        console.error('[Auth] /manager/me verification error:', msg);
        setAuthError(msg);
        setAuthDiagnostic(err instanceof ApiRequestError ? err.diagnostic : null);
        await clearSessionState();
      } finally {
        verifyingTokenRef.current = null;
        setLoading(false);
      }
    },
    [clearSessionState],
  );

  useEffect(() => {
    if (!isSupabaseFrontendConfigured) {
      setLoading(false);
      return;
    }

    let active = true;
    const bootstrap = async () => {
      let token = readStoredToken();
      if (!token && supabase) {
        try {
          const { data } = await supabase.auth.getSession();
          token = data.session?.access_token ?? null;
        } catch (err) {
          console.warn('[Auth] supabase.auth.getSession failed:', err);
        }
      }
      if (!active) return;
      await verifyBackendManager(token);
    };

    void bootstrap();

    if (!supabase) {
      return () => {
        active = false;
      };
    }

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'SIGNED_OUT') {
        void verifyBackendManager(null);
        return;
      }
      const nextToken = session?.access_token ?? null;
      if (nextToken && nextToken !== tokenRef.current) {
        void verifyBackendManager(nextToken);
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [verifyBackendManager]);

  const signIn = async (email: string, password: string) => {
    setAuthError(null);
    setAuthDiagnostic(null);
    try {
      // Authenticate via our deployed backend (/api/v1/manager/login) so mobile carriers
      // that block direct *.supabase.co requests or experience CORS/ITP issues still sign in cleanly.
      const res = await api.managerLogin(email.trim(), password);
      tokenRef.current = res.access_token;
      setAccessToken(res.access_token);
      setManager(res.manager);
      setStorageMode(res.storage_mode);
      setAuthDiagnostic(null);
      safeBrowserStorage.setItem(
        MANAGER_SESSION_KEY,
        JSON.stringify({
          access_token: res.access_token,
          refresh_token: res.refresh_token,
        } satisfies StoredManagerSession),
      );

      // Best-effort sync to supabase-js client for Realtime subscriptions (non-blocking)
      if (supabase && res.access_token && res.refresh_token) {
        void supabase.auth
          .setSession({
            access_token: res.access_token,
            refresh_token: res.refresh_token,
          })
          .catch((err: unknown) => {
            console.warn('[Auth] Non-fatal supabase.auth.setSession warning:', err);
          });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Manager sign-in failed.';
      console.error('[Auth] Manager sign-in failed:', msg);
      setAuthError(msg);
      if (err instanceof ApiRequestError) {
        setAuthDiagnostic(err.diagnostic);
      }
      throw err instanceof Error ? err : new Error(msg);
    }
  };

  const signOut = async () => {
    setAuthError(null);
    setAuthDiagnostic(null);
    await clearSessionState();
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
        authDiagnostic,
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
