import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Phone,
  PhoneOff,
  Mic,
  MicOff,
  Globe,
  Clock,
  Wifi,
  WifiOff,
  AlertTriangle,
  ArrowUpRight,
  Send,
  Activity,
} from 'lucide-react';
import { api, WS_BASE } from '../api/client';
import { describeMicrophoneError, VoiceAudioEngine } from '../audio/voiceAudioEngine';
import { EditorialWaveform } from '../components/EditorialWaveform';
import { StatusBadge } from '../components/StatusBadge';
import type {
  CallDetail,
  HandoffDetails,
  HealthResponse,
  LanguageModeOption,
  TranscriptEntry,
  VoiceSettings,
} from '../types/api';

const LANGUAGE_LABELS: Record<string, string> = {
  auto: 'Auto-detect (EN / HI / Hinglish)',
  en: 'English',
  hi: 'Hindi (हिन्दी)',
  hinglish: 'Hinglish',
};

type AriaConvState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'interrupted'
  | 'ended';

interface DiagnosticEventItem {
  event: string;
  detail: string;
  timestamp: string;
}

export function CustomerCallPage() {
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [languageMode, setLanguageMode] = useState<LanguageModeOption>('auto');
  const [detectedLanguage, setDetectedLanguage] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [orderId, setOrderId] = useState('');
  const [textDraft, setTextDraft] = useState('');

  const [activeCall, setActiveCall] = useState<CallDetail | null>(null);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [ariaState, setAriaState] = useState<AriaConvState>('idle');
  const [wsStatus, setWsStatus] = useState<'disconnected' | 'connecting' | 'connected'>('disconnected');
  const [micStatus, setMicStatus] = useState<'idle' | 'active' | 'error'>('idle');
  const [micError, setMicError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [latestLatencyMs, setLatestLatencyMs] = useState<number | null>(null);
  const [handoffInfo, setHandoffInfo] = useState<HandoffDetails | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [waveLevels, setWaveLevels] = useState<number[]>(Array.from({ length: 36 }, () => 0.08));

  // Diagnostic telemetry (Step 4)
  const [geminiConnStatus, setGeminiConnStatus] = useState<string>('disconnected');
  const [micTrackState, setMicTrackState] = useState<string>('none');
  const [workletState, setWorkletState] = useState<string>('idle');
  const [pcmChunksSent, setPcmChunksSent] = useState<number>(0);
  const [geminiEvents, setGeminiEvents] = useState<DiagnosticEventItem[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const audioEngineRef = useRef<VoiceAudioEngine | null>(null);
  const ariaStateRef = useRef<AriaConvState>('idle');
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const pcmCountRef = useRef<number>(0);

  useEffect(() => {
    ariaStateRef.current = ariaState;
  }, [ariaState]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript]);

  useEffect(() => {
    let mounted = true;
    Promise.all([api.getVoiceSettings(), api.getHealth()])
      .then(([cfg, healthData]) => {
        if (!mounted) return;
        setVoiceSettings(cfg);
        setHealth(healthData);
        setLanguageMode((cfg.language_mode as LanguageModeOption) || 'auto');
      })
      .catch((err: unknown) => {
        if (!mounted) return;
        setError(err instanceof Error ? err.message : 'Unable to reach Aria backend.');
      });

    return () => {
      mounted = false;
      wsRef.current?.close();
      void audioEngineRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    if (!activeCall || activeCall.ended_at) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
      if (audioEngineRef.current) {
        const diag = audioEngineRef.current.getDiagnostics();
        setMicTrackState(diag.micTrackState);
        setWorkletState(diag.workletState);
      }
      setPcmChunksSent(pcmCountRef.current);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeCall]);

  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      const engine = audioEngineRef.current;
      const state = ariaStateRef.current;
      if (engine && (state === 'listening' || state === 'speaking')) {
        setWaveLevels(engine.getAmplitudeBars(36, state === 'speaking' ? 'speaking' : 'listening'));
      } else if (state === 'thinking') {
        setWaveLevels(
          Array.from({ length: 36 }, (_, i) => 0.14 + 0.08 * Math.sin(Date.now() / 220 + i * 0.4)),
        );
      } else {
        setWaveLevels(Array.from({ length: 36 }, () => 0.08));
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const formatDuration = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60)
      .toString()
      .padStart(2, '0');
    const secs = (totalSeconds % 60).toString().padStart(2, '0');
    return `${mins}:${secs}`;
  };

  const pushDiagEvent = (event: string, detail = '') => {
    setGeminiEvents((prev) => [
      { event, detail, timestamp: new Date().toLocaleTimeString() },
      ...prev.slice(0, 14),
    ]);
  };

  const handleStartCall = async () => {
    setError(null);
    setMicError(null);
    setHandoffInfo(null);
    setLatestLatencyMs(null);
    setDetectedLanguage(null);
    setGeminiEvents([]);
    pcmCountRef.current = 0;
    setPcmChunksSent(0);
    setGeminiConnStatus('connecting');
    setIsBusy(true);
    setAriaState('connecting');
    setWsStatus('connecting');

    try {
      const engine = new VoiceAudioEngine();
      engine.setPlaybackRate(voiceSettings?.speaking_rate ?? 1.0);
      audioEngineRef.current = engine;

      try {
        await engine.startCapture((pcm16Buffer) => {
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.send(pcm16Buffer);
            pcmCountRef.current += 1;
            if (pcmCountRef.current === 1) {
              setPcmChunksSent(1);
            }
          }
        });
        setMicStatus('active');
        const diag = engine.getDiagnostics();
        setMicTrackState(diag.micTrackState);
        setWorkletState(diag.workletState);
      } catch (micErr: unknown) {
        setMicStatus('error');
        setWorkletState('error');
        setGeminiConnStatus('disconnected');
        setMicError(describeMicrophoneError(micErr));
        await engine.stop();
        audioEngineRef.current = null;
        setAriaState('idle');
        setWsStatus('disconnected');
        setIsBusy(false);
        return;
      }

      const created = await api.createCall({
        customer_name: customerName.trim() || undefined,
        language: languageMode,
        order_id: orderId.trim() || undefined,
      });
      setActiveCall(created);
      setTranscript(created.transcripts ?? []);
      setElapsedSeconds(0);

      const ws = new WebSocket(`${WS_BASE}/calls/${encodeURIComponent(created.id)}`);
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;

      ws.onopen = () => {
        setWsStatus('connected');
        pushDiagEvent('ws_open', `Connected to /ws/calls/${created.id}`);
      };

      ws.onclose = (ev) => {
        setWsStatus('disconnected');
        setGeminiConnStatus('closed');
        pushDiagEvent('ws_closed', `code=${ev.code} reason=${ev.reason || 'normal'}`);
        void audioEngineRef.current?.stop().then(() => {
          setMicTrackState('ended');
          setWorkletState('stopped');
        });
        audioEngineRef.current = null;
        setMicStatus('idle');
        setAriaState((prev) => (prev === 'idle' ? 'idle' : 'ended'));
      };

      ws.onerror = () => {
        setError('WebSocket connection encountered an interruption.');
        pushDiagEvent('ws_error', 'Transport error');
      };

      ws.onmessage = (event) => {
        if (event.data instanceof ArrayBuffer) {
          audioEngineRef.current?.enqueueOutputPcm24k(event.data);
          return;
        }
        try {
          const msg = JSON.parse(event.data as string) as {
            type?: string;
            state?: AriaConvState;
            entry?: TranscriptEntry;
            latency_ms?: number;
            speaking_rate?: number;
            details?: HandoffDetails;
            detail?: string;
            event?: string;
            model?: string;
          };

          if (msg.type === 'session_ready') {
            setGeminiConnStatus(`connected (${msg.model ?? 'gemini_live'})`);
            if (typeof msg.speaking_rate === 'number') {
              audioEngineRef.current?.setPlaybackRate(msg.speaking_rate);
            }
            setAriaState('listening');
          } else if (msg.type === 'gemini_event' && msg.event) {
            pushDiagEvent(msg.event, msg.detail ?? '');
            if (msg.event === 'session_closed' || msg.event === 'provider_exception') {
              setGeminiConnStatus(msg.event);
            }
          } else if (msg.type === 'aria_state' && msg.state) {
            setAriaState(msg.state);
          } else if (msg.type === 'barge_in') {
            audioEngineRef.current?.bargeInStop();
            setAriaState('interrupted');
          } else if (msg.type === 'transcript' && msg.entry) {
            const entry = msg.entry;
            if (entry.language) setDetectedLanguage(entry.language);
            setTranscript((prev) =>
              prev.some((p) => p.id === entry.id) ? prev : [...prev, entry],
            );
          } else if (msg.type === 'latency' && typeof msg.latency_ms === 'number') {
            setLatestLatencyMs(msg.latency_ms);
          } else if (msg.type === 'settings_applied' && typeof msg.speaking_rate === 'number') {
            audioEngineRef.current?.setPlaybackRate(msg.speaking_rate);
          } else if (msg.type === 'handoff' && msg.details) {
            setHandoffInfo(msg.details);
          } else if (msg.type === 'handoff_connected') {
            setGeminiConnStatus('manager_bridged');
            pushDiagEvent('handoff_connected', msg.detail ?? 'Bridged directly with manager');
          } else if (msg.type === 'handoff_failed') {
            pushDiagEvent('handoff_failed', msg.detail ?? 'Manager unavailable');
          } else if (msg.type === 'call_ended') {
            setAriaState('ended');
            ws.close();
          } else if (msg.type === 'error' && msg.detail) {
            setError(msg.detail);
            setGeminiConnStatus('error');
          }
        } catch {
          // Ignore malformed JSON frames
        }
      };
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to start voice call.');
      await audioEngineRef.current?.stop();
      audioEngineRef.current = null;
      setMicStatus('idle');
      setAriaState('idle');
      setWsStatus('disconnected');
      setGeminiConnStatus('error');
    } finally {
      setIsBusy(false);
    }
  };

  const handleEndCall = async () => {
    if (!activeCall) return;
    setIsBusy(true);
    try {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'end_call' }));
        wsRef.current.close();
      }
      wsRef.current = null;
      await audioEngineRef.current?.stop();
      audioEngineRef.current = null;
      setMicStatus('idle');
      setMicTrackState('stopped');
      setWorkletState('stopped');
      setWsStatus('disconnected');
      setGeminiConnStatus('disconnected');

      const outcome = handoffInfo
        ? 'handoff_required'
        : health?.voice_provider.configured
          ? 'resolved'
          : 'unconfigured';

      const ended = await api.endCall(activeCall.id, { outcome });
      setActiveCall(ended);
      setTranscript(ended.transcripts ?? []);
      setAriaState('ended');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to close call session.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleSendTextTurn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!textDraft.trim() || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: 'text_input', text: textDraft.trim() }));
    setTextDraft('');
  };

  const isCallInProgress = Boolean(activeCall && !activeCall.ended_at && ariaState !== 'ended');

  const statusText: Record<AriaConvState, string> = {
    idle: voiceSettings?.is_active === false ? 'Concierge Paused' : 'Ready to Speak',
    connecting: 'Establishing Voice Session',
    listening: 'Listening to You',
    thinking: 'Checking Aura Records',
    speaking: 'Aria is Speaking',
    interrupted: 'Listening (Interrupted)',
    ended: 'Call Completed',
  };

  return (
    <div className="min-h-screen bg-[#F1EDE5] text-[#24221F] flex flex-col">
      {/* Editorial Top Header */}
      <header className="border-b border-[#D7C7B5] bg-[#F1EDE5]">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-8">
          <div className="flex items-baseline gap-4">
            <span className="font-serif text-2xl font-semibold tracking-tight text-[#24221F]">
              Aura Skincare
            </span>
            <span className="hidden font-mono text-[11px] uppercase tracking-[0.18em] text-[#9A9A8A] sm:inline">
              Voice Concierge • {voiceSettings?.agent_name ?? 'Aria'}
            </span>
          </div>

          <Link
            to="/dashboard"
            className="inline-flex items-center gap-1.5 border border-[#24221F] bg-[#FFFFFF] px-3.5 py-1.5 text-xs font-medium text-[#24221F] transition-colors hover:bg-[#24221F] hover:text-[#F1EDE5]"
          >
            Operations Console
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-8">
        <div className="grid gap-8 lg:grid-cols-12">
          {/* Left Column: Voice Stage & Controls */}
          <section className="lg:col-span-7 border border-[#D7C7B5] bg-[#FFFFFF] p-6 sm:p-8 flex flex-col justify-between">
            <div>
              {/* Status Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D7C7B5] pb-4">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      ariaState === 'speaking'
                        ? 'bg-[#A34B3D]'
                        : ariaState === 'listening'
                          ? 'bg-[#24221F]'
                          : 'bg-[#9A9A8A]'
                    }`}
                  />
                  <span className="font-mono text-xs uppercase tracking-[0.12em] text-[#24221F]">
                    {statusText[ariaState]}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#9A9A8A]">
                  <span className="inline-flex items-center gap-1">
                    {wsStatus === 'connected' ? (
                      <Wifi className="h-3.5 w-3.5 text-[#24221F]" />
                    ) : (
                      <WifiOff className="h-3.5 w-3.5 text-[#9A9A8A]" />
                    )}
                    {wsStatus}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    {micStatus === 'active' ? (
                      <Mic className="h-3.5 w-3.5 text-[#A34B3D]" />
                    ) : (
                      <MicOff className="h-3.5 w-3.5 text-[#9A9A8A]" />
                    )}
                    mic {micStatus}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[#24221F]">
                    <Clock className="h-3.5 w-3.5 text-[#9A9A8A]" />
                    {formatDuration(elapsedSeconds)}
                  </span>
                </div>
              </div>

              {/* Editorial Title & Custom Waveform */}
              <div className="py-6 text-center">
                <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#A34B3D]">
                  Multilingual Support
                </p>
                <h1 className="mt-2 font-serif text-4xl font-semibold tracking-tight text-[#24221F] sm:text-5xl">
                  Speak with {voiceSettings?.agent_name ?? 'Aria'}
                </h1>
                <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[#9A9A8A]">
                  {voiceSettings?.greeting_message ??
                    'Ask about order tracking, cancellations, returns, or delivery details in English, Hindi, or Hinglish.'}
                </p>

                <div className="mt-6">
                  <EditorialWaveform levels={waveLevels} state={ariaState} />
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-center gap-4 font-mono text-[11px] text-[#9A9A8A]">
                  <span className="inline-flex items-center gap-1.5">
                    <Globe className="h-3.5 w-3.5 text-[#24221F]" />
                    {detectedLanguage
                      ? `Detected: ${detectedLanguage}`
                      : LANGUAGE_LABELS[languageMode]}
                  </span>
                  {latestLatencyMs !== null && (
                    <span>Response latency: {Math.round(latestLatencyMs)} ms</span>
                  )}
                </div>
              </div>

              {/* Warnings & Errors */}
              {health && !health.voice_provider.configured && (
                <div className="mb-5 border border-[#A34B3D]/40 bg-[#F1EDE5] p-3.5 text-xs text-[#24221F]">
                  <p className="font-medium text-[#A34B3D]">
                    Gemini Live API Key Not Configured
                  </p>
                  <p className="mt-1 text-[#24221F]/80">
                    {health.voice_provider.detail}
                  </p>
                </div>
              )}

              {micError && (
                <div className="mb-5 flex items-start gap-2.5 border border-[#A34B3D] bg-[#A34B3D]/10 p-3.5 text-xs text-[#24221F]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#A34B3D]" />
                  <div>
                    <p className="font-semibold text-[#A34B3D]">Microphone Permission Required</p>
                    <p className="mt-0.5">{micError}</p>
                  </div>
                </div>
              )}

              {error && (
                <div className="mb-5 border border-[#A34B3D] bg-[#A34B3D]/10 p-3.5 text-xs text-[#A34B3D]">
                  {error}
                </div>
              )}

              {handoffInfo && (
                <div className="mb-5 border border-[#24221F] bg-[#F1EDE5] p-4 text-xs">
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#A34B3D]">
                    Escalated to Human Specialist
                  </p>
                  <p className="mt-1 font-medium text-[#24221F]">
                    Customer: {handoffInfo.customer_name} • Order: {handoffInfo.verified_order}
                  </p>
                  <p className="mt-1 text-[#24221F]/80">Reason: {handoffInfo.reason}</p>
                  <p className="mt-1 text-[#9A9A8A]">{handoffInfo.conversation_summary}</p>
                </div>
              )}

              {/* Call Pre-Settings */}
              <div className="grid gap-4 border-t border-[#D7C7B5] pt-5 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-[#9A9A8A]">
                    Language
                  </label>
                  <select
                    value={languageMode}
                    disabled={isCallInProgress}
                    onChange={(e) => setLanguageMode(e.target.value as LanguageModeOption)}
                    className="w-full border border-[#D7C7B5] bg-[#F1EDE5]/60 px-2.5 py-2 text-xs text-[#24221F] outline-none focus:border-[#24221F] disabled:opacity-60"
                  >
                    <option value="auto">Auto-detect</option>
                    <option value="en">English</option>
                    <option value="hi">Hindi</option>
                    <option value="hinglish">Hinglish</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-[#9A9A8A]">
                    Your Name
                  </label>
                  <input
                    type="text"
                    placeholder="Optional"
                    value={customerName}
                    disabled={isCallInProgress}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full border border-[#D7C7B5] bg-[#F1EDE5]/60 px-2.5 py-2 text-xs text-[#24221F] placeholder:text-[#9A9A8A] outline-none focus:border-[#24221F] disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-wider text-[#9A9A8A]">
                    Order ID
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. ORD-101"
                    value={orderId}
                    disabled={isCallInProgress}
                    onChange={(e) => setOrderId(e.target.value)}
                    className="w-full border border-[#D7C7B5] bg-[#F1EDE5]/60 px-2.5 py-2 font-mono text-xs text-[#24221F] placeholder:text-[#9A9A8A] outline-none focus:border-[#24221F] disabled:opacity-60"
                  />
                </div>
              </div>
            </div>

            {/* Start / End Controls */}
            <div className="mt-6 flex items-center gap-3 pt-2">
              {!isCallInProgress ? (
                <button
                  type="button"
                  disabled={isBusy || voiceSettings?.is_active === false}
                  onClick={handleStartCall}
                  className="inline-flex flex-1 items-center justify-center gap-2.5 bg-[#A34B3D] px-6 py-3.5 text-sm font-medium text-[#FFFFFF] transition-colors hover:bg-[#8c3d31] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Phone className="h-4 w-4" />
                  {isBusy ? 'Connecting Microphone & Session...' : 'Start Call'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleEndCall}
                  className="inline-flex flex-1 items-center justify-center gap-2.5 border border-[#24221F] bg-[#24221F] px-6 py-3.5 text-sm font-medium text-[#F1EDE5] transition-colors hover:bg-[#A34B3D] hover:border-[#A34B3D] disabled:opacity-50"
                >
                  <PhoneOff className="h-4 w-4" />
                  {isBusy ? 'Ending Call...' : 'End Call'}
                </button>
              )}
            </div>
          </section>

          {/* Right Column: Live Transcript, Diagnostics & Policy Summary */}
          <aside className="lg:col-span-5 flex flex-col gap-5">
            <div className="border border-[#D7C7B5] bg-[#FFFFFF] p-6 flex flex-col h-[390px]">
              <div className="flex items-center justify-between border-b border-[#D7C7B5] pb-3">
                <h2 className="font-serif text-xl font-semibold text-[#24221F]">
                  Live Transcript
                </h2>
                <div className="flex items-center gap-2">
                  {activeCall && <StatusBadge value={activeCall.status} />}
                </div>
              </div>

              <div className="mt-4 flex-1 space-y-3 overflow-y-auto pr-1">
                {transcript.length === 0 ? (
                  <div className="flex h-full items-center justify-center border border-dashed border-[#D7C7B5] bg-[#F1EDE5]/50 p-6 text-center">
                    <p className="text-xs leading-relaxed text-[#9A9A8A]">
                      Press Start Call and allow microphone access. Spoken utterances from you and
                      Aria appear here in real time.
                    </p>
                  </div>
                ) : (
                  transcript.map((entry) => (
                    <div
                      key={`${entry.id}-${entry.timestamp}`}
                      className={`border p-3 ${
                        entry.speaker === 'aria'
                          ? 'border-[#D7C7B5] bg-[#F1EDE5]/60'
                          : entry.speaker === 'customer'
                            ? 'border-[#24221F]/25 bg-[#FFFFFF]'
                            : 'border-[#D7C7B5] bg-[#F1EDE5]/30'
                      }`}
                    >
                      <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-[#9A9A8A]">
                        <span
                          className={
                            entry.speaker === 'aria' ? 'text-[#A34B3D] font-semibold' : 'text-[#24221F]'
                          }
                        >
                          {entry.speaker === 'aria' ? 'Aria' : entry.speaker}
                          {entry.interrupted ? ' (interrupted)' : ''}
                        </span>
                        <span>
                          {entry.latency_ms ? `${Math.round(entry.latency_ms)}ms • ` : ''}
                          {new Date(entry.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#24221F]">{entry.text}</p>
                    </div>
                  ))
                )}
                <div ref={transcriptEndRef} />
              </div>

              {isCallInProgress && wsStatus === 'connected' && health?.voice_provider.configured && (
                <form onSubmit={handleSendTextTurn} className="mt-3 flex gap-2 border-t border-[#D7C7B5] pt-3">
                  <input
                    type="text"
                    placeholder="Optional typed message..."
                    value={textDraft}
                    onChange={(e) => setTextDraft(e.target.value)}
                    className="flex-1 border border-[#D7C7B5] bg-[#F1EDE5]/50 px-3 py-1.5 text-xs text-[#24221F] placeholder:text-[#9A9A8A] outline-none focus:border-[#24221F]"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 border border-[#24221F] bg-[#24221F] px-3 py-1.5 text-xs text-[#F1EDE5] hover:bg-[#A34B3D] hover:border-[#A34B3D]"
                  >
                    <Send className="h-3 w-3" />
                  </button>
                </form>
              )}
            </div>

            {/* Step 4 Live Diagnostic Panel */}
            <div className="border border-[#D7C7B5] bg-[#FFFFFF] p-5">
              <div className="flex items-center justify-between border-b border-[#D7C7B5] pb-2.5">
                <div className="flex items-center gap-2">
                  <Activity className="h-3.5 w-3.5 text-[#A34B3D]" />
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#24221F]">
                    Session Diagnostics
                  </p>
                </div>
                <span className="font-mono text-[10px] text-[#9A9A8A]">
                  {health?.silence_watchdog?.enabled
                    ? `Silence ${health.silence_watchdog.checkin_seconds}s / ${health.silence_watchdog.end_seconds}s`
                    : 'Silence timer off'}
                </span>
              </div>

              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 font-mono text-[11px]">
                <div>
                  <dt className="text-[#9A9A8A]">Gemini</dt>
                  <dd className="text-[#24221F] truncate">{geminiConnStatus}</dd>
                </div>
                <div>
                  <dt className="text-[#9A9A8A]">State</dt>
                  <dd className="text-[#24221F]">{ariaState}</dd>
                </div>
                <div>
                  <dt className="text-[#9A9A8A]">Mic Track</dt>
                  <dd className="text-[#24221F] truncate">{micTrackState}</dd>
                </div>
                <div>
                  <dt className="text-[#9A9A8A]">AudioWorklet</dt>
                  <dd className="text-[#24221F]">{workletState}</dd>
                </div>
                <div className="col-span-2 flex justify-between border-t border-[#D7C7B5]/60 pt-2">
                  <dt className="text-[#9A9A8A]">PCM Chunks Sent</dt>
                  <dd className="font-semibold text-[#A34B3D]">{pcmChunksSent}</dd>
                </div>
              </dl>

              {geminiEvents.length > 0 && (
                <div className="mt-3 max-h-28 space-y-1 overflow-y-auto border-t border-[#D7C7B5]/60 pt-2 font-mono text-[10px]">
                  {geminiEvents.map((ev, idx) => (
                    <div key={idx} className="flex justify-between gap-2 text-[#24221F]/80">
                      <span className="truncate">
                        <strong className="text-[#A34B3D]">{ev.event}</strong>{' '}
                        {ev.detail ? `• ${ev.detail}` : ''}
                      </span>
                      <span className="shrink-0 text-[#9A9A8A]">{ev.timestamp}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
