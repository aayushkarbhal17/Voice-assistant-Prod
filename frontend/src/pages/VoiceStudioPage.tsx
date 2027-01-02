import { useEffect, useRef, useState } from 'react';
import { Play, RotateCcw, Save, Volume2 } from 'lucide-react';
import { api } from '../api/client';
import { useToast } from '../components/ToastProvider';
import { AlertBanner, Button, PageHeader, Panel } from '../components/ui';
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
  const { showToast } = useToast();
  const [settings, setSettings] = useState<VoiceSettings | null>(null);
  const [catalog, setCatalog] = useState<VoiceCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [previewingVoice, setPreviewingVoice] = useState<VoiceOption | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const loadStudio = () => {
    setLoading(true);
    setError(null);
    Promise.all([api.getVoiceSettings(), api.getVoiceCatalog()])
      .then(([cfg, voices]) => {
        setSettings(cfg);
        setCatalog(voices);
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : 'Failed to load Voice Studio.'),
      )
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadStudio();
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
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
      showToast(
        'Voice Studio saved. Immediate controls pushed to active calls; voice identity applies on next call.',
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save Voice Studio settings.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    setError(null);
    try {
      const reset = await api.resetVoiceSettings();
      setSettings(reset);
      showToast('Voice Studio reset to default Aura Skincare configuration.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to reset settings.';
      setError(msg);
      showToast(msg, 'error');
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
      const msg = err instanceof Error ? err.message : 'Voice preview failed.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setPreviewingVoice(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-20 animate-pulse rounded-[6px] border border-[#DDD1C2] bg-[#FFFFFF]" />
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7 h-96 animate-pulse rounded-[6px] border border-[#DDD1C2] bg-[#FFFFFF]" />
          <div className="lg:col-span-5 h-96 animate-pulse rounded-[6px] border border-[#DDD1C2] bg-[#FFFFFF]" />
        </div>
      </div>
    );
  }

  if (!settings) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Manager Voice Controls"
          title="Voice Studio"
          description="Configure Your Ai Assistant's live playback speed, conversational tone, Gemini voice profile, language behaviour, and policy-bounded instructions."
          actions={
            <Button variant="secondary" size="md" onClick={loadStudio}>
              Retry
            </Button>
          }
        />
        <AlertBanner tone="error">
          {error || 'Unable to load Voice Studio configuration.'}
        </AlertBanner>
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <PageHeader
        eyebrow="Manager Voice Controls"
        title="Voice Studio"
        description="Configure Your Ai Assistant's live playback speed, conversational tone, Gemini voice profile, language behaviour, and policy-bounded instructions."
        actions={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={handleReset}
              disabled={resetting}
            >
              <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
              Reset to Defaults
            </Button>

            <Button type="submit" variant="accent" size="md" disabled={saving}>
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving...' : 'Save & Apply'}
            </Button>
          </>
        }
      />

      {error && (
        <AlertBanner tone="error" onDismiss={() => setError(null)}>
          {error}
        </AlertBanner>
      )}

      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* Immediate Live Controls */}
        <Panel className="lg:col-span-7 space-y-6 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DDD1C2] pb-4">
            <div>
              <h2 className="font-serif text-xl font-semibold text-[#24221F]">
                Live Conversational Controls
              </h2>
              <p className="mt-0.5 text-xs text-[#5E5C54]">
                All settings in this panel apply immediately, including during an active call.
              </p>
            </div>
            <ApplyTag timing="immediate" />
          </div>

          {/* 1. Speed Slider (0.7x - 1.3x) */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="rate-slider" className="text-xs font-medium text-[#24221F]">
                Playback Speed ({settings.speaking_rate.toFixed(2)}x)
              </label>
              <ApplyTag timing="immediate" />
            </div>
            <input
              id="rate-slider"
              type="range"
              min={0.7}
              max={1.3}
              step={0.05}
              value={settings.speaking_rate}
              onChange={(e) =>
                setSettings({ ...settings, speaking_rate: Number(e.target.value) })
              }
              className="h-2 w-full cursor-pointer accent-[#A34B3D]"
            />
            <div className="flex justify-between font-mono text-[10px] text-[#5E5C54] tabular-nums">
              <span>0.7x (Slower)</span>
              <span>1.0x (Natural)</span>
              <span>1.3x (Brisk)</span>
            </div>
          </div>

          {/* 2. Tone */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#24221F]">Conversational Tone</span>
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
                    className={`rounded-[6px] border p-3.5 text-left transition-colors duration-150 ${
                      active
                        ? 'border-[#A34B3D] bg-[#F7F4EE]'
                        : 'border-[#DDD1C2] bg-[#FFFFFF] hover:border-[#24221F]'
                    }`}
                  >
                    <p className="text-xs font-semibold text-[#24221F]">{opt.label}</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#5E5C54]">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 5. Language */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#24221F]">Language Mode</span>
              <ApplyTag timing="immediate" />
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {LANGUAGE_MODES.map((lang) => {
                const active = settings.language_mode === lang.id;
                return (
                  <button
                    key={lang.id}
                    type="button"
                    onClick={() => setSettings({ ...settings, language_mode: lang.id })}
                    className={`min-h-[38px] rounded-[4px] border px-3 py-2 text-xs font-medium transition-colors duration-150 ${
                      active
                        ? 'border-[#24221F] bg-[#24221F] text-[#F1EDE5]'
                        : 'border-[#DDD1C2] bg-[#FFFFFF] text-[#24221F] hover:border-[#24221F]'
                    }`}
                  >
                    {lang.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 6. Reply Length */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#24221F]">Reply Length</span>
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
                    className={`rounded-[6px] border p-3.5 text-left transition-colors duration-150 ${
                      active
                        ? 'border-[#A34B3D] bg-[#F7F4EE]'
                        : 'border-[#DDD1C2] bg-[#FFFFFF] hover:border-[#24221F]'
                    }`}
                  >
                    <p className="text-xs font-semibold text-[#24221F]">{rl.label}</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#5E5C54]">{rl.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 7. Custom Instructions */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="custom-instructions" className="text-xs font-medium text-[#24221F]">
                Custom Manager Instructions
              </label>
              <ApplyTag timing="immediate" />
            </div>
            <textarea
              id="custom-instructions"
              rows={4}
              value={settings.custom_instructions}
              onChange={(e) => setSettings({ ...settings, custom_instructions: e.target.value })}
              placeholder="Optional guidance (e.g., approved promotional offer). Cannot override verification, cancellation, return, or medical policies."
              className="w-full rounded-[4px] border border-[#DDD1C2] bg-[#F7F4EE] p-3 text-sm sm:text-xs text-[#24221F] placeholder:text-[#76736A] focus:border-[#24221F] focus:outline-none"
            />
            <p className="font-mono text-[10px] leading-relaxed text-[#5E5C54]">
              Enforced priority: Brand Policies & Security Rules &gt; Voice Style &gt; Custom
              Instructions.
            </p>
          </div>
        </Panel>

        {/* Right Panel: Gemini Voices + Preview + Availability */}
        <div className="lg:col-span-5 space-y-6">
          <Panel className="space-y-4 p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#DDD1C2] pb-3.5">
              <div>
                <h2 className="font-serif text-xl font-semibold text-[#24221F]">Gemini Voice</h2>
                <p className="mt-0.5 text-xs text-[#5E5C54]">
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
                    className={`rounded-[6px] border p-3.5 transition-colors duration-150 ${
                      selected
                        ? 'border-[#A34B3D] bg-[#F7F4EE]'
                        : 'border-[#DDD1C2] bg-[#FFFFFF]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setSettings({ ...settings, voice_name: voice.id })}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="text-xs font-semibold text-[#24221F]">{voice.label}</p>
                        <p className="mt-1 text-[11px] leading-relaxed text-[#5E5C54]">
                          {voice.description}
                        </p>
                      </button>

                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={previewing}
                        onClick={() => void handlePreviewVoice(voice.id)}
                        className="shrink-0 font-mono text-[10px] uppercase tracking-wider"
                      >
                        {previewing ? (
                          <Volume2 className="h-3 w-3 animate-pulse" />
                        ) : (
                          <Play className="h-3 w-3" />
                        )}
                        {previewing ? 'Playing' : 'Preview'}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </Panel>

          <Panel className="space-y-4 p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#24221F]">Customer Call Desk Status</p>
                <p className="mt-0.5 text-[11px] text-[#5E5C54]">
                  Pause or resume incoming customer voice calls.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSettings({ ...settings, is_active: !settings.is_active })}
                className={`min-h-[34px] shrink-0 rounded-[4px] border px-3 py-1.5 font-mono text-[11px] uppercase transition-colors ${
                  settings.is_active
                    ? 'border-[#24221F] bg-[#24221F] text-[#F1EDE5]'
                    : 'border-[#A34B3D] bg-[#A34B3D]/10 text-[#A34B3D]'
                }`}
              >
                {settings.is_active ? 'Active' : 'Paused'}
              </button>
            </div>

            <div>
              <label htmlFor="opening-greeting" className="mb-1.5 block text-xs font-medium text-[#24221F]">
                Opening Greeting
              </label>
              <textarea
                id="opening-greeting"
                rows={2}
                value={settings.greeting_message}
                onChange={(e) => setSettings({ ...settings, greeting_message: e.target.value })}
                className="w-full rounded-[4px] border border-[#DDD1C2] bg-[#F7F4EE] p-2.5 text-sm sm:text-xs text-[#24221F] focus:border-[#24221F] focus:outline-none"
              />
            </div>
          </Panel>
        </div>
      </div>
    </form>
  );
}

function ApplyTag({ timing }: { timing: 'immediate' | 'next_call' }) {
  return timing === 'immediate' ? (
    <span className="inline-flex shrink-0 items-center rounded-[4px] border border-[#24221F] bg-[#24221F] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#F1EDE5]">
      Applies immediately
    </span>
  ) : (
    <span className="inline-flex shrink-0 items-center rounded-[4px] border border-[#A34B3D]/50 bg-[#A34B3D]/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#8C3D31]">
      Applies from next call
    </span>
  );
}
