import { useEffect, useRef, useState } from 'react';
import { Play, RotateCcw, Save, Volume2 } from 'lucide-react';
import { api } from '../api/client';
import type {
  LanguageModeOption,
  ReplyLengthOption,
  ToneOption,
  VoiceCatalogItem,
  VoiceOption,
  VoiceSettings,
} from '../types/api';

const TONE_OPTIONS: { id: ToneOption; label: string; desc: string }[] = [
  { id: 'friendly', label: 'Friendly', desc: 'Warm, welcoming, approachable tone.' },
  { id: 'formal', label: 'Formal', desc: 'Measured, crisp, respectful concierge tone.' },
  { id: 'empathetic', label: 'Empathetic', desc: 'Acknowledges frustration before resolving.' },
];

const LANGUAGE_MODES: { id: LanguageModeOption; label: string }[] = [
  { id: 'auto', label: 'Auto-detect' },
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'Hindi' },
  { id: 'hinglish', label: 'Hinglish' },
];

const REPLY_LENGTHS: { id: ReplyLengthOption; label: string; desc: string }[] = [
  { id: 'short', label: 'Short', desc: '1–3 concise spoken sentences per turn.' },
  { id: 'detailed', label: 'Detailed', desc: '3–5 clear sentences with helpful context.' },
];

export function VoiceStudioPage() {
  const [settings, setSettings] = useState<VoiceSettings | null>(null);
  const [catalog, setCatalog] = useState<VoiceCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [previewingVoice, setPreviewingVoice] = useState<VoiceOption | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    Promise.all([api.getVoiceSettings(), api.getVoiceCatalog()])
      .then(([cfg, voices]) => {
        setSettings(cfg);
        setCatalog(voices);
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : 'Failed to load Voice Studio.'),
      )
      .finally(() => setLoading(false));

    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setBanner(null);
    setError(null);
    try {
      const updated = await api.updateVoiceSettings({
        agent_name: settings.agent_name,
        is_active: settings.is_active,
        speaking_rate: settings.speaking_rate,
        tone: settings.tone,
        voice_name: settings.voice_name,
        language_mode: settings.language_mode,
        default_language: settings.language_mode,
        reply_length: settings.reply_length,
        greeting_message: settings.greeting_message,
        custom_instructions: settings.custom_instructions,
        handoff_enabled: settings.handoff_enabled,
      });
      setSettings(updated);
      setBanner(
        'Voice Studio saved to SQLite. Speed, Tone, Language, Reply Length, and Custom Instructions pushed immediately to any active call; Voice profile applies from next call.',
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save Voice Studio settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    setBanner(null);
    setError(null);
    try {
      const reset = await api.resetVoiceSettings();
      setSettings(reset);
      setBanner('Voice Studio reset to default Aura Skincare configuration.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to reset settings.');
    } finally {
      setResetting(false);
    }
  };

  const handlePreviewVoice = async (voiceId: VoiceOption) => {
    if (!settings) return;
    setPreviewingVoice(voiceId);
    setError(null);
    try {
      const wavBlob = await api.previewVoice({
        voice_name: voiceId,
        speaking_rate: settings.speaking_rate,
        tone: settings.tone,
        language_mode: settings.language_mode,
      });
      const url = URL.createObjectURL(wavBlob);
      audioRef.current?.pause();
      const audio = new Audio(url);
      audio.playbackRate = settings.speaking_rate;
      audioRef.current = audio;
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Voice preview failed.');
    } finally {
      setPreviewingVoice(null);
    }
  };

  if (loading || !settings) {
    return <p className="text-sm text-[#9A9A8A]">Loading Voice Studio...</p>;
  }

  return (
    <form onSubmit={handleSave} className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-[#D7C7B5] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#A34B3D]">
            Manager Voice Controls
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-[#24221F]">Voice Studio</h1>
          <p className="mt-1 text-sm text-[#9A9A8A]">
            Configure Aria&apos;s live speed, tone, Gemini voice profile, language behaviour, and
            policy-bounded instructions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleReset}
            disabled={resetting}
            className="inline-flex items-center gap-2 border border-[#D7C7B5] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#24221F] hover:border-[#24221F] disabled:opacity-50"
          >
            <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
            Reset to Defaults
          </button>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 bg-[#A34B3D] px-4 py-2 text-xs font-medium text-[#FFFFFF] hover:bg-[#8c3d31] disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save & Apply'}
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

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Immediate Live Controls */}
        <section className="lg:col-span-7 space-y-6 border border-[#D7C7B5] bg-[#FFFFFF] p-6">
          <div className="flex items-center justify-between border-b border-[#D7C7B5] pb-4">
            <div>
              <h2 className="font-serif text-xl font-semibold text-[#24221F]">
                Live Conversational Controls
              </h2>
              <p className="text-xs text-[#9A9A8A]">
                All settings in this panel apply immediately, including during an active call.
              </p>
            </div>
            <ApplyTag timing="immediate" />
          </div>

          {/* 1. Speed Slider (0.7x - 1.3x) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-[#24221F]">
                Playback Speed ({settings.speaking_rate.toFixed(2)}x)
              </label>
              <ApplyTag timing="immediate" />
            </div>
            <input
              type="range"
              min={0.7}
              max={1.3}
              step={0.05}
              value={settings.speaking_rate}
              onChange={(e) =>
                setSettings({ ...settings, speaking_rate: Number(e.target.value) })
              }
              className="w-full accent-[#A34B3D]"
            />
            <div className="flex justify-between font-mono text-[10px] text-[#9A9A8A]">
              <span>0.7x (Slower)</span>
              <span>1.0x (Natural)</span>
              <span>1.3x (Brisk)</span>
            </div>
          </div>

          {/* 2. Tone */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-[#24221F]">Conversational Tone</label>
              <ApplyTag timing="immediate" />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {TONE_OPTIONS.map((opt) => {
                const active = settings.tone === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSettings({ ...settings, tone: opt.id })}
                    className={`border p-3 text-left transition-colors ${
                      active
                        ? 'border-[#A34B3D] bg-[#F1EDE5]'
                        : 'border-[#D7C7B5] bg-[#FFFFFF] hover:border-[#24221F]'
                    }`}
                  >
                    <p className="text-xs font-semibold text-[#24221F]">{opt.label}</p>
                    <p className="mt-1 text-[11px] text-[#9A9A8A]">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 5. Language */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-[#24221F]">Language Mode</label>
              <ApplyTag timing="immediate" />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {LANGUAGE_MODES.map((lang) => {
                const active = settings.language_mode === lang.id;
                return (
                  <button
                    key={lang.id}
                    type="button"
                    onClick={() => setSettings({ ...settings, language_mode: lang.id })}
                    className={`border px-3 py-2 text-xs font-medium transition-colors ${
                      active
                        ? 'border-[#24221F] bg-[#24221F] text-[#F1EDE5]'
                        : 'border-[#D7C7B5] bg-[#FFFFFF] text-[#24221F] hover:border-[#24221F]'
                    }`}
                  >
                    {lang.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 6. Reply Length */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-[#24221F]">Reply Length</label>
              <ApplyTag timing="immediate" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {REPLY_LENGTHS.map((rl) => {
                const active = settings.reply_length === rl.id;
                return (
                  <button
                    key={rl.id}
                    type="button"
                    onClick={() => setSettings({ ...settings, reply_length: rl.id })}
                    className={`border p-3 text-left transition-colors ${
                      active
                        ? 'border-[#A34B3D] bg-[#F1EDE5]'
                        : 'border-[#D7C7B5] bg-[#FFFFFF] hover:border-[#24221F]'
                    }`}
                  >
                    <p className="text-xs font-semibold text-[#24221F]">{rl.label}</p>
                    <p className="mt-1 text-[11px] text-[#9A9A8A]">{rl.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 7. Custom Instructions */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-[#24221F]">
                Custom Manager Instructions
              </label>
              <ApplyTag timing="immediate" />
            </div>
            <textarea
              rows={4}
              value={settings.custom_instructions}
              onChange={(e) => setSettings({ ...settings, custom_instructions: e.target.value })}
              placeholder="Optional guidance (e.g., approved promotional offer). Cannot override verification, cancellation, return, or medical policies."
              className="w-full border border-[#D7C7B5] bg-[#F1EDE5]/50 p-3 text-xs text-[#24221F] placeholder:text-[#9A9A8A] outline-none focus:border-[#24221F]"
            />
            <p className="font-mono text-[10px] text-[#9A9A8A]">
              Enforced priority: Brand Policies & Security Rules &gt; Voice Style &gt; Custom
              Instructions.
            </p>
          </div>
        </section>

        {/* Right Panel: Gemini Voices + Preview + Availability */}
        <section className="lg:col-span-5 space-y-6">
          <div className="border border-[#D7C7B5] bg-[#FFFFFF] p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#D7C7B5] pb-3">
              <div>
                <h2 className="font-serif text-xl font-semibold text-[#24221F]">Gemini Voice</h2>
                <p className="text-xs text-[#9A9A8A]">
                  Live API locks voice identity at session start.
                </p>
              </div>
              <ApplyTag timing="next_call" />
            </div>

            <div className="space-y-3">
              {catalog.map((voice) => {
                const selected = settings.voice_name === voice.id;
                const previewing = previewingVoice === voice.id;
                return (
                  <div
                    key={voice.id}
                    className={`border p-3.5 transition-colors ${
                      selected
                        ? 'border-[#A34B3D] bg-[#F1EDE5]'
                        : 'border-[#D7C7B5] bg-[#FFFFFF]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSettings({ ...settings, voice_name: voice.id })}
                        className="text-left flex-1"
                      >
                        <p className="text-xs font-semibold text-[#24221F]">{voice.label}</p>
                        <p className="mt-1 text-[11px] text-[#9A9A8A]">{voice.description}</p>
                      </button>

                      <button
                        type="button"
                        disabled={previewing}
                        onClick={() => void handlePreviewVoice(voice.id)}
                        className="inline-flex items-center gap-1 border border-[#24221F] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-wider text-[#24221F] hover:bg-[#24221F] hover:text-[#F1EDE5] disabled:opacity-50"
                      >
                        {previewing ? (
                          <Volume2 className="h-3 w-3 animate-pulse" />
                        ) : (
                          <Play className="h-3 w-3" />
                        )}
                        {previewing ? 'Loading' : 'Preview'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="border border-[#D7C7B5] bg-[#FFFFFF] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-[#24221F]">Customer Call Desk Status</p>
                <p className="text-[11px] text-[#9A9A8A]">
                  Pause or resume incoming customer voice calls.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSettings({ ...settings, is_active: !settings.is_active })}
                className={`border px-3 py-1.5 font-mono text-[11px] uppercase ${
                  settings.is_active
                    ? 'border-[#24221F] bg-[#24221F] text-[#F1EDE5]'
                    : 'border-[#A34B3D] bg-[#A34B3D]/10 text-[#A34B3D]'
                }`}
              >
                {settings.is_active ? 'Active' : 'Paused'}
              </button>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#24221F]">
                Opening Greeting
              </label>
              <textarea
                rows={2}
                value={settings.greeting_message}
                onChange={(e) => setSettings({ ...settings, greeting_message: e.target.value })}
                className="w-full border border-[#D7C7B5] bg-[#F1EDE5]/50 p-2.5 text-xs text-[#24221F] outline-none focus:border-[#24221F]"
              />
            </div>
          </div>
        </section>
      </div>
    </form>
  );
}

function ApplyTag({ timing }: { timing: 'immediate' | 'next_call' }) {
  return timing === 'immediate' ? (
    <span className="border border-[#24221F] bg-[#24221F] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#F1EDE5]">
      Applies immediately
    </span>
  ) : (
    <span className="border border-[#A34B3D] bg-[#A34B3D]/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#A34B3D]">
      Applies from next call
    </span>
  );
}
