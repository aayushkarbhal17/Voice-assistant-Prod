import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Phone,
  PhoneOff,
  Sparkles,
  Globe,
  ShieldCheck,
  Sliders,
  AlertCircle,
  Radio,
  Package,
} from 'lucide-react';
import { api, WS_BASE } from '../api/client';
import type { CallDetail, HealthResponse, TranscriptEntry, VoiceSettings } from '../types/api';
import { StatusBadge } from '../components/StatusBadge';

const LANGUAGE_LABELS: Record<string, string> = {
  'en-IN': 'English (India)',
  'hi-IN': 'Hindi (हिन्दी)',
  'ta-IN': 'Tamil (தமிழ்)',
  'bn-IN': 'Bengali (বাংলা)',
  'mr-IN': 'Marathi (मराठी)',
};

export function CustomerCallPage() {
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [language, setLanguage] = useState('en-IN');
  const [customerName, setCustomerName] = useState('');
  const [orderId, setOrderId] = useState('');

  const [activeCall, setActiveCall] = useState<CallDetail | null>(null);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let mounted = true;
    Promise.all([api.getVoiceSettings(), api.getHealth()])
      .then(([cfg, healthData]) => {
        if (!mounted) return;
        setVoiceSettings(cfg);
        setHealth(healthData);
        setLanguage(cfg.default_language);
      })
      .catch((err: unknown) => {
        if (!mounted) return;
        setError(err instanceof Error ? err.message : 'Unable to reach Aria backend.');
      });

    return () => {
      mounted = false;
      wsRef.current?.close();
    };
  }, []);

  useEffect(() => {
    if (!activeCall || activeCall.ended_at) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeCall]);

  const formatDuration = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60)
      .toString()
      .padStart(2, '0');
    const secs = (totalSeconds % 60).toString().padStart(2, '0');
    return `${mins}:${secs}`;
  };

  const handleStartCall = async () => {
    setError(null);
    setIsBusy(true);
    try {
      const created = await api.createCall({
        customer_name: customerName.trim() || undefined,
        language,
        order_id: orderId.trim() || undefined,
      });
      setActiveCall(created);
      setTranscript(created.transcripts ?? []);
      setElapsedSeconds(0);

      const ws = new WebSocket(`${WS_BASE}/calls/${encodeURIComponent(created.id)}`);
      wsRef.current = ws;

      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => setWsConnected(false);
      ws.onerror = () => setWsConnected(false);
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            type?: string;
            detail?: string;
            provider?: string;
            configured?: boolean;
          };
          if (msg.type === 'provider_status' && msg.detail) {
            setTranscript((prev) => [
              ...prev,
              {
                id: Date.now(),
                call_id: created.id,
                speaker: 'system',
                text: `WebSocket ready (${msg.provider ?? 'unconfigured'}): ${msg.detail}`,
                language,
                timestamp: new Date().toISOString(),
              },
            ]);
          }
        } catch {
          // Ignore non-JSON frames
        }
      };
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to initialize call session.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleEndCall = async () => {
    if (!activeCall) return;
    setError(null);
    setIsBusy(true);
    try {
      wsRef.current?.close();
      wsRef.current = null;
      setWsConnected(false);

      const outcome = health?.voice_provider.configured ? 'disconnected' : 'unconfigured';
      const ended = await api.endCall(activeCall.id, {
        outcome,
        summary: health?.voice_provider.configured
          ? 'Call ended by customer.'
          : 'Session closed in Phase 1 (voice provider not yet configured).',
      });
      setActiveCall(ended);
      setTranscript(ended.transcripts ?? []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to end call session.');
    } finally {
      setIsBusy(false);
    }
  };

  const isCallInProgress = Boolean(activeCall && !activeCall.ended_at);
  const supportedLanguages = voiceSettings?.supported_languages ?? ['en-IN', 'hi-IN'];

  return (
    <div className="min-h-screen bg-[#09090d] text-zinc-100 flex flex-col">
      {/* Consumer Top Bar */}
      <header className="border-b border-zinc-800/70 bg-[#0b0b10]/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-md shadow-violet-950/50">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-tight text-zinc-100">
                {voiceSettings?.brand_name ?? 'Aura Skincare'}
              </h1>
              <p className="text-xs text-zinc-400">
                {voiceSettings?.agent_name ?? 'Aria'} • Multilingual Customer Support
              </p>
            </div>
          </div>

          <Link
            to="/dashboard"
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-[#121218] px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-violet-500/40 hover:text-white"
          >
            <Sliders className="h-3.5 w-3.5 text-violet-400" />
            Manager Dashboard
          </Link>
        </div>
      </header>

      {/* Main Centered Customer Call Stage */}
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 lg:grid lg:grid-cols-12 lg:items-start">
        {/* Call Control Card */}
        <section className="lg:col-span-7 rounded-2xl border border-zinc-800/80 bg-[#101016] p-6 sm:p-8 shadow-xl shadow-black/40">
          <div className="flex items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-[#15151e] px-3 py-1 text-xs text-zinc-300">
              <Radio
                className={`h-3 w-3 ${
                  isCallInProgress
                    ? 'text-violet-400 animate-pulse'
                    : voiceSettings?.is_active
                      ? 'text-emerald-400'
                      : 'text-amber-400'
                }`}
              />
              {isCallInProgress
                ? `Session Active • ${formatDuration(elapsedSeconds)}`
                : voiceSettings?.is_active === false
                  ? 'Aria is Currently Paused'
                  : 'Ready to Connect'}
            </div>

            {activeCall && <StatusBadge value={activeCall.status} />}
          </div>

          {/* Ambient Voice Orb */}
          <div className="my-8 flex flex-col items-center text-center">
            <div className="relative flex h-36 w-36 items-center justify-center">
              <div
                className={`absolute inset-0 rounded-full bg-gradient-to-tr from-violet-600/25 via-indigo-500/20 to-fuchsia-500/15 blur-xl transition-all duration-500 ${
                  isCallInProgress ? 'scale-110 opacity-100 animate-orb-idle' : 'opacity-60'
                }`}
              />
              <div
                className={`relative flex h-28 w-28 items-center justify-center rounded-full border transition-colors ${
                  isCallInProgress
                    ? 'border-violet-400/60 bg-gradient-to-b from-violet-500/20 to-indigo-950/50'
                    : 'border-zinc-800 bg-[#14141d]'
                }`}
              >
                <Sparkles
                  className={`h-8 w-8 transition-colors ${
                    isCallInProgress ? 'text-violet-300' : 'text-zinc-400'
                  }`}
                />
              </div>
            </div>

            <h2 className="mt-4 text-xl font-semibold tracking-tight text-zinc-100">
              Speak with {voiceSettings?.agent_name ?? 'Aria'}
            </h2>
            <p className="mt-2 max-w-md text-sm text-zinc-400">
              {voiceSettings?.greeting_message ??
                'Ask about order tracking, shipping, returns, or cancellations.'}
            </p>
          </div>

          {/* Honest Phase 1 Provider Banner */}
          {health && !health.voice_provider.configured && (
            <div className="mb-6 flex items-start gap-3 rounded-xl border border-indigo-500/25 bg-indigo-500/10 p-3.5 text-xs text-indigo-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400" />
              <div>
                <p className="font-medium text-indigo-100">
                  Phase 1 Voice Adapter: {health.voice_provider.name}
                </p>
                <p className="mt-0.5 text-indigo-200/80">
                  Call session creation, database persistence, and WebSocket transport are active.
                  Live AI speech streaming will connect in Phase 2 when a voice provider key is configured.
                </p>
              </div>
            </div>
          )}

          {error && (
            <div className="mb-6 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          {/* Pre-call Options */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-400">
                <Globe className="h-3.5 w-3.5 text-violet-400" />
                Preferred Language
              </label>
              <select
                value={language}
                disabled={isCallInProgress}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-[#15151d] px-3 py-2 text-sm text-zinc-100 outline-none focus:border-violet-500 disabled:opacity-60"
              >
                {supportedLanguages.map((code) => (
                  <option key={code} value={code}>
                    {LANGUAGE_LABELS[code] ?? code}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-400">
                <Package className="h-3.5 w-3.5 text-indigo-400" />
                Order ID (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. ORD-101"
                value={orderId}
                disabled={isCallInProgress}
                onChange={(e) => setOrderId(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-[#15151d] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-violet-500 disabled:opacity-60"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                Your Name (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. Priya Sharma"
                value={customerName}
                disabled={isCallInProgress}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-[#15151d] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-violet-500 disabled:opacity-60"
              />
            </div>
          </div>

          {/* Start / End Controls */}
          <div className="mt-6 flex flex-wrap items-center gap-3">
            {!isCallInProgress ? (
              <button
                type="button"
                disabled={isBusy || voiceSettings?.is_active === false}
                onClick={handleStartCall}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-5 py-3 text-sm font-medium text-white shadow-lg shadow-violet-950/40 transition-all hover:from-violet-500 hover:to-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Phone className="h-4 w-4" />
                {isBusy ? 'Connecting...' : 'Start Call'}
              </button>
            ) : (
              <button
                type="button"
                disabled={isBusy}
                onClick={handleEndCall}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-5 py-3 text-sm font-medium text-rose-200 transition-colors hover:bg-rose-500/25 disabled:opacity-50"
              >
                <PhoneOff className="h-4 w-4" />
                {isBusy ? 'Ending...' : 'End Call'}
              </button>
            )}
          </div>
        </section>

        {/* Live Transcript & Policy Highlights */}
        <aside className="lg:col-span-5 flex flex-col gap-5">
          <div className="rounded-2xl border border-zinc-800/80 bg-[#101016] p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-100">Live Session Log</h3>
              <span className="font-mono text-[11px] text-zinc-500">
                {wsConnected ? 'WS Connected' : activeCall ? activeCall.id : 'Idle'}
              </span>
            </div>

            <div className="mt-4 max-h-72 space-y-3 overflow-y-auto pr-1">
              {transcript.length === 0 ? (
                <div className="rounded-xl border border-dashed border-zinc-800 bg-[#0d0d12] p-6 text-center">
                  <p className="text-xs text-zinc-400">
                    Start a call to initialize a real session record and inspect live transcript events.
                  </p>
                </div>
              ) : (
                transcript.map((entry) => (
                  <div
                    key={`${entry.id}-${entry.timestamp}`}
                    className="rounded-xl border border-zinc-800/80 bg-[#15151d] p-3"
                  >
                    <div className="flex items-center justify-between text-[11px] text-zinc-500">
                      <span className="font-medium uppercase tracking-wider text-violet-300">
                        {entry.speaker}
                      </span>
                      <span>{new Date(entry.timestamp).toLocaleTimeString()}</span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-zinc-200">{entry.text}</p>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-800/80 bg-[#101016] p-5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <ShieldCheck className="h-4 w-4 text-violet-400" />
              Aura Skincare Support Policies
            </div>
            <ul className="mt-3 space-y-2 text-xs text-zinc-400">
              <li>• Free shipping on orders ₹499+ (otherwise ₹50).</li>
              <li>• Unopened returns accepted within 7 days of delivery.</li>
              <li>• Damaged items: report within 48 hours with photos.</li>
              <li>• Cancellations available only while order is Processing.</li>
              <li>• Cash or UPI on Delivery up to ₹2,500.</li>
            </ul>
          </div>
        </aside>
      </main>
    </div>
  );
}
