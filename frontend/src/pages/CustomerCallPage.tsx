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
  ChevronDown,
} from 'lucide-react';
import { api, WS_BASE } from '../api/client';
import { describeMicrophoneError, VoiceAudioEngine } from '../audio/voiceAudioEngine';
import { EditorialWaveform } from '../components/EditorialWaveform';
import { StatusBadge } from '../components/StatusBadge';
import { INPUT_CLASS, LABEL_CLASS, Panel, SELECT_CLASS } from '../components/ui';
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
  const [showDiagnostics, setShowDiagnostics] = useState<boolean>(false);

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
        setError(err instanceof Error ? err.message : 'Unable to reach Your Ai Assistant backend.');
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
    speaking: 'Your Ai Assistant is Speaking',
    interrupted: 'Listening (Interrupted)',
    ended: 'Call Completed',
  };

  return (
    <div className="flex min-h-[100dvh] flex-col bg-[#F1EDE5] text-[#24221F]">
      {/* Refined Customer Header */}
      <header className="border-b border-[#DDD1C2] bg-[#F1EDE5]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-baseline gap-3">
            <span className="font-serif text-xl font-semibold tracking-tight text-[#24221F] sm:text-2xl">
              Aura Skincare
            </span>
            <span className="hidden truncate font-mono text-[10px] uppercase tracking-[0.16em] text-[#5E5C54] sm:inline">
              Voice Concierge • {voiceSettings?.agent_name ?? 'Your Ai Assistant'}
            </span>
          </div>

          <Link
            to="/dashboard"
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-[4px] border border-[#24221F] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#24221F] transition-colors hover:bg-[#24221F] hover:text-[#F1EDE5]"
          >
            <span>Operations</span>
            <span className="hidden sm:inline">Console</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Column: Voice Stage & Controls */}
          <Panel className="lg:col-span-7 flex flex-col justify-between p-5 sm:p-7">
            <div>
              {/* Status Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#DDD1C2] pb-3.5">
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      ariaState === 'speaking'
                        ? 'bg-[#A34B3D]'
                        : ariaState === 'listening'
                          ? 'bg-[#24221F]'
                          : 'bg-[#76736A]'
                    }`}
                  />
                  <span className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[#24221F]">
                    {statusText[ariaState]}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#5E5C54] tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    {wsStatus === 'connected' ? (
                      <Wifi className="h-3.5 w-3.5 text-[#24221F]" />
                    ) : (
                      <WifiOff className="h-3.5 w-3.5 text-[#76736A]" />
                    )}
                    {wsStatus}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    {micStatus === 'active' ? (
                      <Mic className="h-3.5 w-3.5 text-[#A34B3D]" />
                    ) : (
                      <MicOff className="h-3.5 w-3.5 text-[#76736A]" />
                    )}
                    mic {micStatus}
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium text-[#24221F]">
                    <Clock className="h-3.5 w-3.5 text-[#5E5C54]" />
                    {formatDuration(elapsedSeconds)}
                  </span>
                </div>
              </div>

              {/* Editorial Title & Waveform */}
              <div className="py-5 text-center sm:py-6">
                <p className="font-mono text-[10px] font-medium uppercase tracking-[0.18em] text-[#A34B3D]">
                  Multilingual Support
                </p>
                <h1 className="mt-1.5 font-serif text-3xl font-semibold tracking-tight text-[#24221F] sm:text-4xl">
                  Speak with {voiceSettings?.agent_name ?? 'Your Ai Assistant'}
                </h1>
                <p className="mx-auto mt-2.5 max-w-md text-sm leading-relaxed text-[#5E5C54]">
                  {voiceSettings?.greeting_message ??
                    'Ask about products, new orders, tracking, cancellations, or returns in English, Hindi, or Hinglish.'}
                </p>

                <div className="mt-5">
                  <EditorialWaveform levels={waveLevels} state={ariaState} />
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 font-mono text-[11px] text-[#5E5C54]">
                  <span className="inline-flex items-center gap-1.5">
                    <Globe className="h-3.5 w-3.5 text-[#24221F]" />
                    {detectedLanguage
                      ? `Detected: ${detectedLanguage}`
                      : LANGUAGE_LABELS[languageMode]}
                  </span>
                  {latestLatencyMs !== null && (
                    <span className="tabular-nums">
                      Response latency: {Math.round(latestLatencyMs)} ms
                    </span>
                  )}
                </div>
              </div>

              {/* Warnings & Errors */}
              {health && !health.voice_provider.configured && (
                <div className="mb-4 rounded-[6px] border border-[#A34B3D]/45 bg-[#F7F4EE] p-3.5 text-xs text-[#24221F]">
                  <p className="font-semibold text-[#A34B3D]">
                    Gemini Live API Key Not Configured
                  </p>
                  <p className="mt-1 text-[#5E5C54]">{health.voice_provider.detail}</p>
                </div>
              )}

              {micError && (
                <div className="mb-4 flex items-start gap-2.5 rounded-[6px] border border-[#A34B3D] bg-[#A34B3D]/8 p-3.5 text-xs text-[#24221F]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#A34B3D]" />
                  <div className="min-w-0">
                    <p className="font-semibold text-[#8C3D31]">Microphone Permission Required</p>
                    <p className="mt-0.5 text-[#24221F]/90">{micError}</p>
                  </div>
                </div>
              )}

              {error && (
                <div className="mb-4 rounded-[6px] border border-[#A34B3D] bg-[#A34B3D]/8 p-3.5 text-xs text-[#8C3D31]">
                  {error}
                </div>
              )}

              {handoffInfo && (
                <div className="mb-4 rounded-[6px] border border-[#24221F]/40 bg-[#F7F4EE] p-4 text-xs">
                  <p className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[#A34B3D]">
                    Escalated to Human Specialist
                  </p>
                  <p className="mt-1 font-medium text-[#24221F]">
                    Customer: {handoffInfo.customer_name} • Order: {handoffInfo.verified_order}
                  </p>
                  <p className="mt-1 text-[#24221F]/85">Reason: {handoffInfo.reason}</p>
                  <p className="mt-1 text-[#5E5C54]">{handoffInfo.conversation_summary}</p>
                </div>
              )}

              {/* Call Pre-Settings */}
              <div className="grid gap-3 border-t border-[#DDD1C2] pt-5 sm:grid-cols-3">
                <div>
                  <label htmlFor="call-language" className={LABEL_CLASS}>
                    Language
                  </label>
                  <select
                    id="call-language"
                    value={languageMode}
                    disabled={isCallInProgress}
                    onChange={(e) => setLanguageMode(e.target.value as LanguageModeOption)}
                    className={`${SELECT_CLASS} mt-1.5`}
                  >
                    <option value="auto">Auto-detect</option>
                    <option value="en">English</option>
                    <option value="hi">Hindi</option>
                    <option value="hinglish">Hinglish</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="call-name" className={LABEL_CLASS}>
                    Your Name
                  </label>
                  <input
                    id="call-name"
                    type="text"
                    placeholder="Optional"
                    value={customerName}
                    disabled={isCallInProgress}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className={`${INPUT_CLASS} mt-1.5`}
                  />
                </div>

                <div>
                  <label htmlFor="call-order-id" className={LABEL_CLASS}>
                    Order ID
                  </label>
                  <input
                    id="call-order-id"
                    type="text"
                    placeholder="e.g. ORD-101"
                    value={orderId}
                    disabled={isCallInProgress}
                    onChange={(e) => setOrderId(e.target.value)}
                    className={`${INPUT_CLASS} mt-1.5 font-mono`}
                  />
                </div>
              </div>
            </div>

            {/* Start / End Controls */}
            <div className="mt-6 flex items-center gap-3 pt-1">
              {!isCallInProgress ? (
                <button
                  type="button"
                  disabled={isBusy || voiceSettings?.is_active === false}
                  onClick={handleStartCall}
                  className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2.5 rounded-[4px] bg-[#A34B3D] px-6 py-3 text-sm font-medium text-[#FFFFFF] transition-colors duration-150 hover:bg-[#8C3D31] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Phone className="h-4 w-4" />
                  {isBusy ? 'Connecting Microphone & Session...' : 'Start Call'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleEndCall}
                  className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2.5 rounded-[4px] border border-[#24221F] bg-[#24221F] px-6 py-3 text-sm font-medium text-[#F1EDE5] transition-colors duration-150 hover:border-[#A34B3D] hover:bg-[#A34B3D] disabled:opacity-50"
                >
                  <PhoneOff className="h-4 w-4" />
                  {isBusy ? 'Ending Call...' : 'End Call'}
                </button>
              )}
            </div>
          </Panel>

          {/* Right Column: Live Transcript & Collapsible Diagnostics */}
          <aside className="lg:col-span-5 flex flex-col gap-5">
            <Panel className="flex h-[340px] flex-col p-5 sm:h-[420px] sm:p-6">
              <div className="flex items-center justify-between border-b border-[#DDD1C2] pb-3">
                <h2 className="font-serif text-xl font-semibold text-[#24221F]">
                  Live Transcript
                </h2>
                {activeCall && <StatusBadge value={activeCall.status} />}
              </div>

              <div
                className={`mt-4 flex-1 space-y-2.5 ${
                  transcript.length === 0 ? 'overflow-hidden' : 'overflow-y-auto pr-1'
                }`}
              >
                {transcript.length === 0 ? (
                  <div className="flex h-full items-center justify-center rounded-[6px] border border-dashed border-[#C9B9A5] bg-[#F7F4EE]/70 p-6 text-center">
                    <p className="max-w-xs text-xs leading-relaxed text-[#5E5C54]">
                      Press <strong className="font-medium text-[#24221F]">Start Call</strong> and
                      allow microphone access. Spoken utterances from you and Your Ai Assistant appear here in
                      real time.
                    </p>
                  </div>
                ) : (
                  transcript.map((entry) => (
                    <div
                      key={`${entry.id}-${entry.timestamp}`}
                      className={`rounded-[6px] border p-3 ${
                        entry.speaker === 'aria'
                          ? 'border-[#DDD1C2] bg-[#F7F4EE]'
                          : entry.speaker === 'customer'
                            ? 'border-[#24221F]/25 bg-[#FFFFFF]'
                            : 'border-[#DDD1C2] bg-[#F7F4EE]/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-wider text-[#5E5C54]">
                        <span
                          className={
                            entry.speaker === 'aria'
                              ? 'font-semibold text-[#A34B3D]'
                              : 'font-semibold text-[#24221F]'
                          }
                        >
                          {entry.speaker === 'aria' ? 'Your Ai Assistant' : entry.speaker}
                          {entry.interrupted ? ' (interrupted)' : ''}
                        </span>
                        <span className="tabular-nums">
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
                <form
                  onSubmit={handleSendTextTurn}
                  className="mt-3 flex gap-2 border-t border-[#DDD1C2] pt-3"
                >
                  <input
                    type="text"
                    placeholder="Optional typed message..."
                    value={textDraft}
                    onChange={(e) => setTextDraft(e.target.value)}
                    className={INPUT_CLASS}
                  />
                  <button
                    type="submit"
                    aria-label="Send message"
                    className="inline-flex min-h-[38px] shrink-0 items-center justify-center rounded-[4px] border border-[#24221F] bg-[#24221F] px-3.5 text-xs text-[#F1EDE5] transition-colors hover:border-[#A34B3D] hover:bg-[#A34B3D]"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </form>
              )}
            </Panel>

            {/* Compact / Collapsible Session Diagnostics */}
            <Panel className="p-4 sm:p-5">
              <button
                type="button"
                onClick={() => setShowDiagnostics((v) => !v)}
                className="flex w-full items-center justify-between gap-2 text-left"
                aria-expanded={showDiagnostics}
              >
                <div className="flex items-center gap-2">
                  <Activity className="h-3.5 w-3.5 text-[#A34B3D]" />
                  <span className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[#24221F]">
                    Session Diagnostics
                  </span>
                </div>
                <div className="flex items-center gap-2.5 font-mono text-[10px] text-[#5E5C54]">
                  <span className="tabular-nums">
                    {geminiConnStatus} • {pcmChunksSent} PCM
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform duration-150 ${
                      showDiagnostics ? 'rotate-180' : ''
                    }`}
                  />
                </div>
              </button>

              {showDiagnostics && (
                <div className="mt-3 border-t border-[#DDD1C2] pt-3">
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 font-mono text-[11px]">
                    <div>
                      <dt className="text-[#5E5C54]">Gemini</dt>
                      <dd className="truncate text-[#24221F]">{geminiConnStatus}</dd>
                    </div>
                    <div>
                      <dt className="text-[#5E5C54]">State</dt>
                      <dd className="text-[#24221F]">{ariaState}</dd>
                    </div>
                    <div>
                      <dt className="text-[#5E5C54]">Mic Track</dt>
                      <dd className="truncate text-[#24221F]">{micTrackState}</dd>
                    </div>
                    <div>
                      <dt className="text-[#5E5C54]">AudioWorklet</dt>
                      <dd className="text-[#24221F]">{workletState}</dd>
                    </div>
                    <div className="col-span-2 flex justify-between border-t border-[#DDD1C2]/70 pt-2">
                      <dt className="text-[#5E5C54]">Silence Watchdog</dt>
                      <dd className="text-[#24221F]">
                        {health?.silence_watchdog?.enabled
                          ? `${health.silence_watchdog.checkin_seconds}s / ${health.silence_watchdog.end_seconds}s`
                          : 'Disabled'}
                      </dd>
                    </div>
                  </dl>

                  {geminiEvents.length > 0 && (
                    <div className="mt-3 max-h-28 space-y-1 overflow-y-auto border-t border-[#DDD1C2]/70 pt-2 font-mono text-[10px]">
                      {geminiEvents.map((ev, idx) => (
                        <div key={idx} className="flex justify-between gap-2 text-[#24221F]/85">
                          <span className="truncate">
                            <strong className="text-[#A34B3D]">{ev.event}</strong>{' '}
                            {ev.detail ? `• ${ev.detail}` : ''}
                          </span>
                          <span className="shrink-0 tabular-nums text-[#5E5C54]">
                            {ev.timestamp}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </Panel>
          </aside>
        </div>
      </main>
    </div>
  );
}
