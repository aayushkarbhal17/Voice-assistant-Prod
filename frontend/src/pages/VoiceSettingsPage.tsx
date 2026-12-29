import { useEffect, useState } from 'react';
import { Save, ShieldAlert, Sliders } from 'lucide-react';
import { api } from '../api/client';
import type { VoiceSettings } from '../types/api';

const AVAILABLE_LANGUAGES = [
  { code: 'en-IN', label: 'English (India)' },
  { code: 'hi-IN', label: 'Hindi' },
  { code: 'ta-IN', label: 'Tamil' },
  { code: 'bn-IN', label: 'Bengali' },
  { code: 'mr-IN', label: 'Marathi' },
];

export function VoiceSettingsPage() {
  const [settings, setSettings] = useState<VoiceSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getVoiceSettings()
      .then(setSettings)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : 'Failed to load voice settings.'),
      )
      .finally(() => setLoading(false));
  }, []);

  const handleToggleLanguage = (code: string) => {
    if (!settings) return;
    const exists = settings.supported_languages.includes(code);
    if (exists && settings.supported_languages.length === 1) return;

    const updated = exists
      ? settings.supported_languages.filter((c) => c !== code)
      : [...settings.supported_languages, code];

    setSettings({
      ...settings,
      supported_languages: updated,
      default_language: updated.includes(settings.default_language)
        ? settings.default_language
        : updated[0],
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setSavedBanner(null);
    setError(null);
    try {
      const updated = await api.updateVoiceSettings({
        agent_name: settings.agent_name,
        is_active: settings.is_active,
        default_language: settings.default_language,
        supported_languages: settings.supported_languages,
        voice_name: settings.voice_name,
        speaking_rate: settings.speaking_rate,
        tone: settings.tone,
        greeting_message: settings.greeting_message,
        custom_instructions: settings.custom_instructions,
        handoff_enabled: settings.handoff_enabled,
        max_call_duration_seconds: settings.max_call_duration_seconds,
      });
      setSettings(updated);
      setSavedBanner('Voice settings saved to SQLite.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !settings) {
    return <div className="text-sm text-zinc-400">Loading voice settings...</div>;
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">Voice Settings</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Central configuration controlling Aria&apos;s voice profile, languages, and manager rules.
          </p>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-violet-500 disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" />
          {saving ? 'Saving...' : 'Save Configuration'}
        </button>
      </div>

      {savedBanner && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          {savedBanner}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <section className="lg:col-span-7 space-y-5 rounded-xl border border-zinc-800/90 bg-[#121218] p-5">
          <div className="flex items-center justify-between border-b border-zinc-800/80 pb-4">
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">Agent Availability</h2>
              <p className="text-xs text-zinc-500">
                Pause or enable Aria on the customer-facing call portal.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSettings({ ...settings, is_active: !settings.is_active })}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                settings.is_active
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  : 'bg-zinc-800 text-zinc-400 border border-zinc-700'
              }`}
            >
              {settings.is_active ? 'Active' : 'Paused'}
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">Agent Name</label>
              <input
                type="text"
                value={settings.agent_name}
                onChange={(e) => setSettings({ ...settings, agent_name: e.target.value })}
                className="w-full rounded-lg border border-zinc-800 bg-[#16161f] px-3 py-2 text-sm text-zinc-100 outline-none focus:border-violet-500"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                Voice Profile
              </label>
              <select
                value={settings.voice_name}
                onChange={(e) => setSettings({ ...settings, voice_name: e.target.value })}
                className="w-full rounded-lg border border-zinc-800 bg-[#16161f] px-3 py-2 text-sm text-zinc-100 outline-none focus:border-violet-500"
              >
                <option value="Aria-Warm">Aria-Warm</option>
                <option value="Aria-Crisp">Aria-Crisp</option>
                <option value="Aria-Calm">Aria-Calm</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                Conversational Tone
              </label>
              <select
                value={settings.tone}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    tone: e.target.value as VoiceSettings['tone'],
                  })
                }
                className="w-full rounded-lg border border-zinc-800 bg-[#16161f] px-3 py-2 text-sm text-zinc-100 outline-none focus:border-violet-500"
              >
                <option value="warm_professional">Warm & Professional</option>
                <option value="concise_efficient">Concise & Efficient</option>
                <option value="empathetic_support">Empathetic Support</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                Speaking Rate ({settings.speaking_rate.toFixed(2)}x)
              </label>
              <input
                type="range"
                min={0.7}
                max={1.4}
                step={0.05}
                value={settings.speaking_rate}
                onChange={(e) =>
                  setSettings({ ...settings, speaking_rate: Number(e.target.value) })
                }
                className="mt-2 w-full accent-violet-500"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">
              Greeting Message
            </label>
            <textarea
              rows={2}
              value={settings.greeting_message}
              onChange={(e) => setSettings({ ...settings, greeting_message: e.target.value })}
              className="w-full rounded-lg border border-zinc-800 bg-[#16161f] px-3 py-2 text-sm text-zinc-100 outline-none focus:border-violet-500"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">
              Manager Custom Instructions
            </label>
            <textarea
              rows={4}
              placeholder="Optional instructions (e.g. active promo codes or seasonal notes)..."
              value={settings.custom_instructions}
              onChange={(e) => setSettings({ ...settings, custom_instructions: e.target.value })}
              className="w-full rounded-lg border border-zinc-800 bg-[#16161f] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-violet-500"
            />
            <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-indigo-300/90">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              Policy Rule #6: Aria will only mention discounts if explicitly specified here.
            </p>
          </div>
        </section>

        <section className="lg:col-span-5 space-y-5 rounded-xl border border-zinc-800/90 bg-[#121218] p-5">
          <div className="flex items-center gap-2 border-b border-zinc-800/80 pb-4">
            <Sliders className="h-4 w-4 text-violet-400" />
            <h2 className="text-sm font-semibold text-zinc-100">Languages & Guardrails</h2>
          </div>

          <div>
            <label className="mb-2 block text-xs font-medium text-zinc-400">
              Supported Languages
            </label>
            <div className="space-y-2">
              {AVAILABLE_LANGUAGES.map((lang) => {
                const checked = settings.supported_languages.includes(lang.code);
                return (
                  <label
                    key={lang.code}
                    className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-800/80 bg-[#16161f] px-3 py-2 text-xs text-zinc-200"
                  >
                    <span>
                      {lang.label}{' '}
                      <span className="font-mono text-zinc-500">({lang.code})</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggleLanguage(lang.code)}
                      className="accent-violet-500"
                    />
                  </label>
                );
              })}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-400">
              Default Language
            </label>
            <select
              value={settings.default_language}
              onChange={(e) => setSettings({ ...settings, default_language: e.target.value })}
              className="w-full rounded-lg border border-zinc-800 bg-[#16161f] px-3 py-2 text-sm text-zinc-100 outline-none focus:border-violet-500"
            >
              {settings.supported_languages.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
            <label className="flex items-center justify-between rounded-lg border border-zinc-800/80 bg-[#16161f] px-3 py-2.5 text-xs text-zinc-200">
              <span>Allow Human Handoff Escalation</span>
              <input
                type="checkbox"
                checked={settings.handoff_enabled}
                onChange={(e) =>
                  setSettings({ ...settings, handoff_enabled: e.target.checked })
                }
                className="accent-violet-500"
              />
            </label>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                Max Call Duration (seconds)
              </label>
              <input
                type="number"
                min={60}
                max={3600}
                value={settings.max_call_duration_seconds}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    max_call_duration_seconds: Number(e.target.value) || 600,
                  })
                }
                className="w-full rounded-lg border border-zinc-800 bg-[#16161f] px-3 py-2 text-sm text-zinc-100 outline-none focus:border-violet-500"
              />
            </div>
          </div>
        </section>
      </div>
    </form>
  );
}
