import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Lock, ArrowLeft, ShieldAlert, ChevronDown } from 'lucide-react';
import { useManagerAuth } from '../context/ManagerAuthContext';
import { Button, INPUT_CLASS, LABEL_CLASS, Panel } from './ui';

export function ManagerAuthGuard({ children }: { children: ReactNode }) {
  const { supabaseConfigured, loading, authenticated, authError, authDiagnostic, signIn } =
    useManagerAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [showDiag, setShowDiag] = useState(false);

  if (!supabaseConfigured) {
    return <>{children}</>;
  }

  if (loading) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#F1EDE5] px-4">
        <Panel className="w-full max-w-sm px-7 py-6 text-center">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#5E5C54]">
            Verifying Manager Session
          </p>
          <p className="mt-2 font-serif text-xl font-semibold text-[#24221F]">
            Checking Authorization...
          </p>
        </Panel>
      </div>
    );
  }

  if (authenticated) {
    return <>{children}</>;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      await signIn(email, password);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Manager sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#F1EDE5] px-4 py-8 text-[#24221F]">
      <div className="w-full max-w-md space-y-4">
        <Panel className="p-6 sm:p-8">
          <div className="border-b border-[#DDD1C2] pb-5">
            <p className="font-mono text-[10px] font-medium uppercase tracking-[0.18em] text-[#A34B3D]">
              Aura Skincare Operations
            </p>
            <h1 className="mt-1.5 font-serif text-3xl font-semibold tracking-tight text-[#24221F]">
              Manager Sign In
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-[#5E5C54]">
              Protected operations console. Sign in with an authorized manager account provisioned
              in Supabase Auth.
            </p>
          </div>

          {(formError || authError) && (
            <div
              role="alert"
              className="mt-5 rounded-[6px] border border-[#A34B3D]/55 bg-[#A34B3D]/8 px-3.5 py-3 text-xs text-[#8C3D31]"
            >
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#A34B3D]" />
                <span className="min-w-0 flex-1 break-words leading-relaxed">
                  {formError || authError}
                </span>
              </div>
              {authDiagnostic && (
                <div className="mt-2.5 border-t border-[#A34B3D]/20 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowDiag((v) => !v)}
                    className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-[#24221F] hover:underline"
                  >
                    Connection Diagnostics
                    <ChevronDown
                      className={`h-3 w-3 transition-transform ${showDiag ? 'rotate-180' : ''}`}
                    />
                  </button>
                  {showDiag && (
                    <div className="mt-2 space-y-1 font-mono text-[10px] leading-relaxed text-[#24221F] break-all">
                      <div>
                        Req: {authDiagnostic.requestId} ({authDiagnostic.startedAt})
                      </div>
                      <div>
                        Target: {authDiagnostic.method} {authDiagnostic.url}
                      </div>
                      <div>
                        Result: {authDiagnostic.status ?? authDiagnostic.errorName} (
                        {authDiagnostic.durationMs}ms) — {authDiagnostic.errorMessage}
                      </div>
                      <div>Health probe: {authDiagnostic.healthProbe}</div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="mgr-email" className={LABEL_CLASS}>
                Manager Email
              </label>
              <input
                id="mgr-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="manager@auraskincare.com"
                className={`${INPUT_CLASS} mt-1.5 min-h-[42px] text-base sm:text-sm`}
              />
            </div>

            <div>
              <label htmlFor="mgr-password" className={LABEL_CLASS}>
                Password
              </label>
              <input
                id="mgr-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter manager password"
                className={`${INPUT_CLASS} mt-1.5 min-h-[42px] text-base sm:text-sm`}
              />
            </div>

            <div className="pt-1">
              <Button
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                disabled={submitting}
              >
                <Lock className="h-3.5 w-3.5" />
                {submitting ? 'Signing In...' : 'Access Operations Console'}
              </Button>
            </div>
          </form>

          <div className="mt-4 rounded-[4px] border border-[#DDD1C2] bg-[#F7F4EE] px-3.5 py-2.5 text-xs">
            <p className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-[#A34B3D]">
              Demo Credentials
            </p>
            <p className="mt-1 font-mono text-[11px] text-[#24221F]">
              Email: demo@aura.in
            </p>
            <p className="font-mono text-[11px] text-[#24221F]">
              Password: Demo123
            </p>
          </div>

          <div className="mt-5 border-t border-[#DDD1C2] pt-4">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#5E5C54] transition-colors hover:text-[#24221F]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Return to Customer Call Desk
            </Link>
          </div>
        </Panel>
      </div>
    </div>
  );
}
