import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RotateCcw, ShieldCheck, Cpu, Sliders, ArrowRight, PhoneForwarded } from 'lucide-react';
import { api } from '../api/client';
import { useManagerAuth } from '../context/ManagerAuthContext';
import type { HealthResponse, ManagerEscalationPhoneConfig } from '../types/api';

export function SettingsPage() {
  const { authenticated } = useManagerAuth();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [escalationCfg, setEscalationCfg] = useState<ManagerEscalationPhoneConfig | null>(null);
  const [managerPhoneInput, setManagerPhoneInput] = useState('');
  const [savingPhone, setSavingPhone] = useState(false);
  const [loading, setLoading] = useState(true);
  const [resetting, setResetting] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadHealth = () => {
    setLoading(true);
    Promise.all([
      api.getHealth(),
      authenticated ? api.getManagerEscalationPhone().catch(() => null) : Promise.resolve(null),
    ])
      .then(([h, esc]) => {
        setHealth(h);
        if (esc) {
          setEscalationCfg(esc);
          setManagerPhoneInput(esc.manager_phone);
        }
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : 'Failed to fetch system settings.'),
      )
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadHealth();
  }, [authenticated]);

  const handleSaveManagerPhone = async () => {
    setSavingPhone(true);
    setBanner(null);
    setError(null);
    try {
      const updated = await api.updateManagerEscalationPhone(managerPhoneInput);
      setEscalationCfg(updated);
      setManagerPhoneInput(updated.manager_phone);
      setBanner(`Escalation manager phone updated to ${updated.manager_phone}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update manager phone number.');
    } finally {
      setSavingPhone(false);
    }
  };

  const handleResetDemo = async () => {
    setResetting(true);
    setBanner(null);
    setError(null);
    try {
      const res = await api.resetDemoData();
      setBanner(
        `Demo state restored: ${res.orders_seeded} Aura Skincare orders seeded, ${res.calls_cleared} call records cleared, Voice Studio restored to defaults.`,
      );
      loadHealth();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Demo reset failed.');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-[#D7C7B5] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#A34B3D]">
            System Configuration
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-[#24221F]">Settings</h1>
          <p className="mt-1 text-sm text-[#9A9A8A]">
            Backend voice provider status, silence watchdog thresholds, brand policy rules, and
            demo reset.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Link
            to="/dashboard/voice-studio"
            className="inline-flex items-center gap-2 border border-[#D7C7B5] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#24221F] hover:border-[#24221F]"
          >
            <Sliders className="h-3.5 w-3.5" />
            Voice Studio
          </Link>
          <button
            type="button"
            onClick={handleResetDemo}
            disabled={resetting}
            className="inline-flex items-center gap-2 border border-[#24221F] bg-[#24221F] px-3.5 py-2 text-xs font-medium text-[#F1EDE5] hover:bg-[#A34B3D] hover:border-[#A34B3D] disabled:opacity-50"
          >
            <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
            {resetting ? 'Resetting...' : 'Reset Demo Data'}
          </button>
        </div>
      </div>

      {banner && (
        <div className="border border-[#24221F] bg-[#FFFFFF] px-4 py-3 text-xs text-[#24221F]">
          {banner}
        </div>
      )}

      {error && (
        <div className="border border-[#A34B3D] bg-[#A34B3D]/10 px-4 py-3 text-xs text-[#A34B3D]">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-[#9A9A8A]">Checking backend health...</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="lg:col-span-5 border border-[#D7C7B5] bg-[#FFFFFF] p-6 space-y-4">
            <div className="flex items-center gap-2 border-b border-[#D7C7B5] pb-3">
              <Cpu className="h-4 w-4 text-[#A34B3D]" />
              <h2 className="font-serif text-xl font-semibold text-[#24221F]">
                Runtime & Voice Provider
              </h2>
            </div>

            <dl className="space-y-3 text-xs">
              <div className="flex justify-between border-b border-[#D7C7B5]/60 pb-2">
                <dt className="text-[#9A9A8A]">Environment</dt>
                <dd className="font-mono text-[#24221F]">{health?.environment}</dd>
              </div>
              <div className="flex justify-between border-b border-[#D7C7B5]/60 pb-2">
                <dt className="text-[#9A9A8A]">Database</dt>
                <dd className="font-mono text-[#24221F]">{health?.database}</dd>
              </div>
              <div className="flex justify-between border-b border-[#D7C7B5]/60 pb-2">
                <dt className="text-[#9A9A8A]">Orders Store</dt>
                <dd className="font-mono text-[#24221F]">
                  {health?.supabase?.mode === 'supabase'
                    ? health.supabase.connected
                      ? 'Supabase PostgreSQL (Connected)'
                      : 'Supabase (Connection Error)'
                    : 'SQLite Fallback'}
                </dd>
              </div>
              <div className="flex justify-between border-b border-[#D7C7B5]/60 pb-2">
                <dt className="text-[#9A9A8A]">Provider Adapter</dt>
                <dd className="font-mono text-[#24221F]">{health?.voice_provider.name}</dd>
              </div>
              <div className="flex justify-between border-b border-[#D7C7B5]/60 pb-2">
                <dt className="text-[#9A9A8A]">Gemini Live Model</dt>
                <dd className="font-mono text-[#24221F]">{health?.voice_provider.model}</dd>
              </div>
              <div className="flex justify-between border-b border-[#D7C7B5]/60 pb-2">
                <dt className="text-[#9A9A8A]">Silence Watchdog</dt>
                <dd className="font-mono text-[#24221F]">
                  {health?.silence_watchdog?.enabled
                    ? `Check-in ${health.silence_watchdog.checkin_seconds}s / End ${health.silence_watchdog.end_seconds}s`
                    : 'Disabled'}
                </dd>
              </div>
              <div className="flex justify-between border-b border-[#D7C7B5]/60 pb-2">
                <dt className="text-[#9A9A8A]">Outbound Telephony</dt>
                <dd className="font-mono text-[#24221F]">
                  {health?.telephony?.configured ? 'Twilio Voice (Ready)' : 'Twilio (Not Configured)'}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#9A9A8A]">API Key Security</dt>
                <dd className="text-[#24221F]">Backend `.env` only</dd>
              </div>
            </dl>

            <p className="border-t border-[#D7C7B5] pt-3 text-xs text-[#9A9A8A]">
              {health?.voice_provider.detail}
            </p>

            {/* Manager Escalation Phone Configuration (Authorized Manager Only) */}
            <div className="border-t border-[#D7C7B5] pt-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#24221F]">
                <PhoneForwarded className="h-3.5 w-3.5 text-[#A34B3D]" />
                Manager Handoff Phone
              </div>
              {authenticated && escalationCfg ? (
                <>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={managerPhoneInput}
                      onChange={(e) => setManagerPhoneInput(e.target.value)}
                      placeholder="10-digit or E.164 phone"
                      className="flex-1 border border-[#D7C7B5] bg-[#F1EDE5]/50 px-3 py-1.5 font-mono text-xs text-[#24221F] outline-none focus:border-[#24221F]"
                    />
                    <button
                      type="button"
                      disabled={savingPhone}
                      onClick={() => void handleSaveManagerPhone()}
                      className="bg-[#24221F] px-3 py-1.5 text-[11px] font-medium text-[#F1EDE5] hover:bg-[#A34B3D] disabled:opacity-50"
                    >
                      {savingPhone ? 'Saving...' : 'Save'}
                    </button>
                  </div>
                  <p className="text-[11px] text-[#9A9A8A]">
                    Used exclusively by backend handoff tools. Never exposed to customers.
                  </p>
                </>
              ) : (
                <p className="text-[11px] text-[#9A9A8A]">
                  Sign in as an authorized manager to view or update the escalation destination phone.
                </p>
              )}
            </div>
          </section>

          <section className="lg:col-span-7 border border-[#D7C7B5] bg-[#FFFFFF] p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#D7C7B5] pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#A34B3D]" />
                <h2 className="font-serif text-xl font-semibold text-[#24221F]">
                  Immutable Aura Skincare Policies
                </h2>
              </div>
              <Link
                to="/dashboard/orders"
                className="inline-flex items-center gap-1 font-mono text-xs text-[#A34B3D] hover:underline"
              >
                Inspect Orders
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>

            <ul className="space-y-2.5 text-xs leading-relaxed text-[#24221F]">
              {(health?.policy_rules ?? []).map((rule) => (
                <li key={rule} className="border border-[#D7C7B5]/70 bg-[#F1EDE5]/40 px-3.5 py-2.5">
                  {rule}
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
