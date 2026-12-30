import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Lock, ArrowLeft, ShieldAlert } from 'lucide-react';
import { useManagerAuth } from '../context/ManagerAuthContext';

export function ManagerAuthGuard({ children }: { children: ReactNode }) {
  const { supabaseConfigured, loading, authenticated, authError, authDiagnostic, signIn } =
    useManagerAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // When Supabase Auth keys are not configured yet (offline/fallback preview), allow console view
  if (!supabaseConfigured) {
    return <>{children}</>;
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F1EDE5] px-4">
        <div className="border border-[#D7C7B5] bg-[#FFFFFF] px-8 py-6 text-center">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-[#9A9A8A]">
            Verifying Manager Session
          </p>
          <p className="mt-2 font-serif text-xl font-semibold text-[#24221F]">
            Checking Supabase Auth...
          </p>
        </div>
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
    <div className="flex min-h-screen flex-col justify-center bg-[#F1EDE5] px-4 py-10 text-[#24221F]">
      <div className="mx-auto w-full max-w-md border border-[#D7C7B5] bg-[#FFFFFF] p-8">
        <div className="border-b border-[#D7C7B5] pb-5">
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#A34B3D]">
            Aura Skincare Operations
          </p>
          <h1 className="mt-1.5 font-serif text-3xl font-semibold tracking-tight text-[#24221F]">
            Manager Sign In
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-[#9A9A8A]">
            Protected console. Sign in with an authorized manager account provisioned in Supabase
            Auth.
          </p>
        </div>

        {(formError || authError) && (
          <div className="mt-5 space-y-2 border border-[#A34B3D] bg-[#A34B3D]/10 px-3.5 py-3 text-xs text-[#A34B3D]">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formError || authError}</span>
            </div>
            {authDiagnostic && (
              <div className="border-t border-[#A34B3D]/25 pt-2 font-mono text-[10px] leading-relaxed text-[#24221F] break-all">
                <div>Req: {authDiagnostic.requestId} ({authDiagnostic.startedAt})</div>
                <div>Target: {authDiagnostic.method} {authDiagnostic.url}</div>
                <div>
                  Result: {authDiagnostic.status ?? authDiagnostic.errorName} ({authDiagnostic.durationMs}ms) — {authDiagnostic.errorMessage}
                </div>
                <div>Health probe: {authDiagnostic.healthProbe}</div>
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block font-mono text-[10px] uppercase tracking-wider text-[#9A9A8A]">
              Manager Email
            </label>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="manager@auraskincare.com"
              className="mt-1.5 w-full border border-[#D7C7B5] bg-[#F1EDE5]/50 px-3.5 py-2.5 text-sm text-[#24221F] outline-none focus:border-[#24221F]"
            />
          </div>

          <div>
            <label className="block font-mono text-[10px] uppercase tracking-wider text-[#9A9A8A]">
              Password
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter manager password"
              className="mt-1.5 w-full border border-[#D7C7B5] bg-[#F1EDE5]/50 px-3.5 py-2.5 text-sm text-[#24221F] outline-none focus:border-[#24221F]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 bg-[#24221F] px-4 py-2.5 text-xs font-medium text-[#F1EDE5] transition-colors hover:bg-[#A34B3D] disabled:opacity-50"
          >
            <Lock className="h-3.5 w-3.5" />
            {submitting ? 'Signing In...' : 'Access Operations Console'}
          </button>
        </form>

        <div className="mt-6 border-t border-[#D7C7B5] pt-4">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#9A9A8A] hover:text-[#24221F]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Return to Customer Call Desk
          </Link>
        </div>
      </div>
    </div>
  );
}
