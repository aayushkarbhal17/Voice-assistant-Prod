# Aria — Aura Skincare Multilingual AI Voice Agent

A full-stack, browser-based multilingual AI voice customer support agent for **Aura Skincare**, built with React, TypeScript, Tailwind CSS, FastAPI, SQLite, SQLAlchemy, and the official **Google Gen AI SDK (`google-genai`)** for Gemini Live API audio streaming.

## Architecture Overview

- **Customer Call Interface (`/`)**: Warm ivory (`#F1EDE5`), deep charcoal (`#24221F`), and terracotta (`#A34B3D`) editorial interface featuring a live Web Audio API 16 kHz PCM microphone capture worklet, 24 kHz PCM playback with adjustable speed (`0.7x`–`1.3x`) and instant barge-in interruption stop, a real-time amplitude-driven SVG waveform, language indicator (`auto` / `en` / `hi` / `hinglish`), call duration, and live timestamped transcript.
- **Manager Operations Console (`/dashboard`)**:
  - **Overview**: Real SQLite call count, resolved calls, human handoffs, measured response latency, common intents, follow-up queue, and recent call activity.
  - **Live Agent**: Active call supervision, tool execution audit logs, and live transcript stream.
  - **Voice Studio**: Speed (`0.7x`–`1.3x`), Tone (`Friendly`, `Formal`, `Empathetic`), Gemini Voice selection (`Aoede`, `Kore`, `Puck`, `Charon`) with genuine Gemini WAV preview, Language mode, Reply Length (`Short`, `Detailed`), Custom Instructions (strictly lower priority than brand policies), and Reset to Defaults—explicitly marking immediate vs. next-call controls.
  - **Call History & Call Details**: Persisted metadata, customer intent, verification status, tools used, handoff details, sentiment, voice snapshot, latency, and timestamped transcripts.
  - **Quality Review (Option C)**: Evidence-backed Call Quality Score across 5 criteria (Factual Accuracy, Policy Compliance, Verification, Tool Execution, Communication) citing exact transcript entries for every deduction.
  - **Settings & Policies**: Provider health, 7 Aura Skincare deterministic policies, seeded orders inspector, and Demo Reset.

## Backend Services (`backend/app/`)

- `services/voice_provider.py`: `GeminiLiveVoiceProvider` using `google-genai` (`client.aio.live.connect`) + WAV preview generation.
- `services/live_session_manager.py`: Bidirectional WebSocket bridge, silence detection watchdog (check-in + polite hangup), barge-in handling, latency measurement, and live manager settings push.
- `services/tool_service.py`: Server-side validated `get_order_details`, `cancel_order` (strict `Processing` status & explicit confirmation enforcement), and `transfer_to_human` with duplicate execution protection and cancellation tracking.
- `services/policy_engine.py`: Independent Python enforcement of all 7 Aura Skincare rules and priority-layered system instruction builder.
- `services/quality_service.py`: Evidence-based Call Quality Score engine.
- `core/database.py`: Idempotent `run_safe_migrations` for SQLite schema upgrades without losing existing data.

## Required Environment Variables (`.env`)

Copy `.env.example` to `.env` and set your backend Gemini key:

```env
GEMINI_API_KEY=your_gemini_api_key_here
VOICE_PROVIDER=gemini_live
VOICE_MODEL=gemini-2.5-flash-native-audio-preview-12-2025
GEMINI_API_VERSION=v1beta
SILENCE_CHECKIN_SECONDS=15
SILENCE_END_SECONDS=30
```

> Never place `GEMINI_API_KEY` in `frontend/` or any `VITE_` variable.

## Setup & Run Commands (Windows PowerShell)

### 1. Backend
```powershell
cd c:\Users\Asus\Aria\backend
.\.venv\Scripts\uvicorn.exe app.main:app --reload --host 127.0.0.1 --port 8000
```

### 2. Frontend
```powershell
cd c:\Users\Asus\Aria\frontend
npm run dev
```

### 3. Tests
```powershell
cd c:\Users\Asus\Aria\backend
.\.venv\Scripts\pytest.exe -v
```
