import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RotateCcw, ShieldCheck, Cpu, Sliders, ArrowRight, PhoneForwarded } from 'lucide-react';
import { api } from '../api/client';
import { useToast } from '../components/ToastProvider';
import { AlertBanner, Button, INPUT_CLASS, PageHeader, Panel } from '../components/ui';
import { useManagerAuth } from '../context/ManagerAuthContext';
import type { HealthResponse, ManagerEscalationPhoneConfig } from '../types/api';

export function SettingsPage() {
  const { authenticated } = useManagerAuth();
  const { showToast } = useToast();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [escalationCfg, setEscalationCfg] = useState<ManagerEscalationPhoneConfig | null>(null);
  const [managerPhoneInput, setManagerPhoneInput] = useState('');
  const [savingPhone, setSavingPhone] = useState(false);
  const [loading, setLoading] = useState(true);
  const [resetting, setResetting] = useState(false);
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
    setError(null);
    try {
      const updated = await api.updateManagerEscalationPhone(managerPhoneInput);
      setEscalationCfg(updated);
      setManagerPhoneInput(updated.manager_phone);
      showToast(`Escalation manager phone updated to ${updated.manager_phone}.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to update manager phone number.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setSavingPhone(false);
    }
  };

  const handleResetDemo = async () => {
    setResetting(true);
    setError(null);
    try {
      const res = await api.resetDemoData();
      showToast(
        `Demo state restored: ${res.orders_seeded} orders seeded, ${res.calls_cleared} calls cleared.`,
      );
      loadHealth();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Demo reset failed.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="System Configuration"
        title="Settings"
        description="Backend voice provider status, silence watchdog thresholds, manager escalation destination, brand policy rules, and demo reset."
        actions={
          <>
            <Link
              to="/dashboard/voice-studio"
              className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-[4px] border border-[#DDD1C2] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#24221F] transition-colors hover:border-[#24221F]"
            >
              <Sliders className="h-3.5 w-3.5" />
              Voice Studio
            </Link>
            <Button
              variant="primary"
              size="md"
              onClick={handleResetDemo}
              disabled={resetting}
            >
              <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
              {resetting ? 'Resetting...' : 'Reset Demo Data'}
            </Button>
          </>
        }
      />

      {error && (
        <AlertBanner tone="error" onDismiss={() => setError(null)}>
          {error}
        </AlertBanner>
      )}

      {loading ? (
        <Panel className="p-8 text-sm text-[#5E5C54]">Checking backend health...</Panel>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
          <Panel className="lg:col-span-5 space-y-4 p-5 sm:p-6">
            <div className="flex items-center gap-2 border-b border-[#DDD1C2] pb-3.5">
              <Cpu className="h-4 w-4 text-[#A34B3D]" />
              <h2 className="font-serif text-xl font-semibold text-[#24221F]">
                Runtime & Voice Provider
              </h2>
            </div>

            <dl className="space-y-3 text-xs">
              <div className="flex justify-between gap-3 border-b border-[#DDD1C2]/60 pb-2">
                <dt className="text-[#5E5C54]">Environment</dt>
                <dd className="font-mono text-[#24221F]">{health?.environment}</dd>
              </div>
              <div className="flex justify-between gap-3 border-b border-[#DDD1C2]/60 pb-2">
                <dt className="text-[#5E5C54]">Database</dt>
                <dd className="font-mono text-[#24221F]">{health?.database}</dd>
              </div>
              <div className="flex justify-between gap-3 border-b border-[#DDD1C2]/60 pb-2">
                <dt className="text-[#5E5C54]">Orders Store</dt>
                <dd className="text-right font-mono text-[#24221F]">
                  {health?.supabase?.mode === 'supabase'
                    ? health.supabase.connected
                      ? 'Supabase PostgreSQL'
                      : 'Supabase Error'
                    : 'SQLite Fallback'}
                </dd>
              </div>
              <div className="flex justify-between gap-3 border-b border-[#DDD1C2]/60 pb-2">
                <dt className="text-[#5E5C54]">Provider Adapter</dt>
                <dd className="font-mono text-[#24221F]">{health?.voice_provider.name}</dd>
              </div>
              <div className="flex justify-between gap-3 border-b border-[#DDD1C2]/60 pb-2">
                <dt className="text-[#5E5C54]">Gemini Live Model</dt>
                <dd className="break-all text-right font-mono text-[#24221F]">
                  {health?.voice_provider.model}
                </dd>
              </div>
              <div className="flex justify-between gap-3 border-b border-[#DDD1C2]/60 pb-2">
                <dt className="text-[#5E5C54]">Silence Watchdog</dt>
                <dd className="text-right font-mono text-[#24221F] tabular-nums">
                  {health?.silence_watchdog?.enabled
                    ? `${health.silence_watchdog.checkin_seconds}s / ${health.silence_watchdog.end_seconds}s`
                    : 'Disabled'}
                </dd>
              </div>
              <div className="flex justify-between gap-3 border-b border-[#DDD1C2]/60 pb-2">
                <dt className="text-[#5E5C54]">Outbound Telephony</dt>
                <dd className="text-right font-mono text-[#24221F]">
                  {health?.telephony?.configured ? 'Twilio Voice (Ready)' : 'Not Configured'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#5E5C54]">API Key Security</dt>
                <dd className="text-[#24221F]">Backend .env only</dd>
              </div>
            </dl>

            <p className="border-t border-[#DDD1C2] pt-3 text-xs leading-relaxed text-[#5E5C54]">
              {health?.voice_provider.detail}
            </p>

            {/* Manager Escalation Phone Configuration */}
            <div className="space-y-2.5 border-t border-[#DDD1C2] pt-4">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#24221F]">
                <PhoneForwarded className="h-3.5 w-3.5 text-[#A34B3D]" />
                Manager Handoff Phone
              </div>
              {authenticated && escalationCfg ? (
                <>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      value={managerPhoneInput}
                      onChange={(e) => setManagerPhoneInput(e.target.value)}
                      placeholder="10-digit or E.164 phone"
                      className={`${INPUT_CLASS} flex-1 font-mono`}
                    />
                    <Button
                      variant="primary"
                      size="md"
                      disabled={savingPhone}
                      onClick={() => void handleSaveManagerPhone()}
                    >
                      {savingPhone ? 'Saving...' : 'Save'}
                    </Button>
                  </div>
                  <p className="text-[11px] leading-relaxed text-[#5E5C54]">
                    Used exclusively by backend handoff tools. Never exposed to customers.
                  </p>
                </>
              ) : (
                <p className="text-[11px] leading-relaxed text-[#5E5C54]">
                  Sign in as an authorized manager to view or update the escalation destination
                  phone.
                </p>
              )}
            </div>
          </Panel>

          <Panel className="lg:col-span-7 space-y-4 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD1C2] pb-3.5">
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
                <li
                  key={rule}
                  className="rounded-[4px] border border-[#DDD1C2] bg-[#F7F4EE] px-3.5 py-2.5"
                >
                  {rule}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      )}
    </div>
  );
}
