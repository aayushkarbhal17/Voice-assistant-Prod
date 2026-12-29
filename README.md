# Aria — Aura Skincare Multilingual AI Voice Agent

A production-oriented, browser-based multilingual AI voice customer support system for **Aura Skincare**, built for the Datastraw engineering assessment.

Customers speak naturally with **Aria** in **English, Hindi, or Hinglish** over real-time bidirectional audio powered by the **Google Gemini Live API (`google-genai`)**, while support managers supervise live calls, tune voice behaviour in **Voice Studio**, enforce deterministic brand policies, and audit **Option C Call Quality Scores** from a dedicated Operations Console.

---

## Architecture Diagram

```text
+--------------------------------------+          REST (/api/v1/*) + WS (/ws/calls/{id})         +----------------------------------------+
|          React + Vite UI             | <------------------------------------------------------> |           FastAPI Backend              |
|                                      |     16 kHz PCM Mic  -->   <-- 24 kHz PCM Aria Audio      |                                        |
|  1. Customer Call Desk (/)           |                                                          |  - LiveCallBridge + Silence Watchdog   |
|     - AudioWorklet 16kHz PCM         |                                                          |  - PolicyEngine (7 immutable rules)    |
|     - AudioBufferSource 24kHz        |                                                          |  - ToolCallingService (DB-verified)    |
|     - Live Playback Rate (0.7x-1.3x) |                                                          |  - QualityScoreService (Option C QA)   |
|     - Instant Barge-In Stop          |                                                          +-------------------+--------------------+
|     - Custom SVG Amplitude Waveform  |                                                                              |
|                                      |                                                                   google-genai Live SDK
|  2. Operations Console (/dashboard)  |                                                                 (v1beta BidiGenerateContent)
|     - Overview & Intent Analytics    |                                                                              |
|     - Live Agent Monitor             |                                                                              v
|     - Voice Studio (Immediate/Next)  |                                                          +----------------------------------------+
|     - Call History & Details         |                                                          |   Gemini Live Native Audio Model       |
|     - Orders & Policy Inspector      |                                                          |   gemini-2.5-flash-native-audio-...    |
|     - Quality Review (Transcript QA) |                                                          +----------------------------------------+
|     - Settings & Demo Reset          |                                                                              ^
+--------------------------------------+                                                                              |
                                                                                                           SQLAlchemy ORM (SQLite)
                                                                                                           backend/aria.db
```

---

## Core Features

- **Real-Time Bidirectional Voice (`Gemini Live API`)**: Native audio input/output with server-side VAD, automatic English/Hindi/Hinglish detection and mid-call language switching, barge-in interruption, response latency measurement, and silence check-in + polite auto-termination.
- **Voice Studio**: Live-applied playback speed (`0.7x–1.3x`), tone (`Friendly`, `Formal`, `Empathetic`), language mode (`Auto-detect`, `English`, `Hindi`, `Hinglish`), reply length (`Short`, `Detailed`), policy-bounded custom instructions, reset to defaults, and genuine Gemini WAV voice previews (`Aoede`, `Kore`, `Puck`, `Charon` — locked per session, clearly labeled *Applies from next call*).
- **Server-Side Validated Tool Calling**:
  - `get_order_details(order_id, phone_last_four)`: Normalizes typed and spoken IDs/digits (`"O R D one zero one"` → `ORD-101`) and enforces verification before disclosing any data.
  - `cancel_order(order_id, phone_last_four, customer_confirmed)`: Enforces `Processing` status and explicit confirmation in backend code, persisting `Cancelled` to SQLite.
  - `transfer_to_human(...)`: Escalates damaged items, explicit human requests, or unsupported queries with structured handoff details.
- **Deterministic Brand Policy Engine**: Enforces all 7 Aura Skincare policies independently of the LLM (free shipping ≥ ₹499, 7-day unopened returns, 48-hour damaged item replacement with photos, `Processing`-only cancellation, COD ≤ ₹2,500, manager-only discounts, medical referral to doctor).
- **Option C Call Quality Review**: Evaluates calls across Factual Accuracy, Policy Compliance, Verification Compliance, Tool Execution, and Communication—citing exact transcript entry IDs and quotes for deductions.

---

## Technology Stack

- **Frontend**: React 19, TypeScript, Vite 6, Tailwind CSS v4, React Router v7, Lucide Icons, Web Audio API (`AudioWorkletNode`, `AnalyserNode`, `AudioBufferSourceNode`)
- **Backend**: Python 3.14, FastAPI, Uvicorn, SQLAlchemy 2, Pydantic v2, Google Gen AI SDK (`google-genai`), WebSockets
- **Database**: SQLite (`backend/aria.db`) with idempotent `run_safe_migrations()`

---

## Demo Credentials & Seeded Aura Skincare Orders

| Order ID | Customer | Phone Last 4 | Product | Amount | Status |
|---|---|---|---|---|---|
| `ORD-101` | Priya Sharma | `4321` | Vitamin C Serum (30ml) | ₹699 | Out for Delivery |
| `ORD-102` | Rahul Verma | `8890` | Hydrating Sunscreen SPF 50 | ₹499 | Delivered |
| `ORD-103` | Ananya Patel | `1177` | Green Tea Face Wash + Toner | ₹850 | Processing |
| `ORD-104` | Karan Mehta | `5602` | Night Repair Cream | ₹1,250 | Delivered |
| `ORD-105` | Sneha Iyer | `7345` | Skincare Gift Box | ₹2,799 | Shipped |
| `ORD-106` | Imran Khan | `2468` | Rose Toner (glass bottle) | ₹450 | Delivered |

Use **Reset Demo Data** in the Dashboard Overview or Settings page (`POST /api/v1/demo/reset`) to restore these 6 orders at any time.

---

## Setup & Run Instructions (Windows PowerShell)

### 1. Environment Variables
Copy `.env.example` to `.env` in the repository root and set your backend Gemini API key:

```powershell
Copy-Item .env.example .env
```

Required backend variables in `.env`:
- `GEMINI_API_KEY` — Google AI Studio API key (kept strictly on the backend; never expose in `frontend/`)
- `VOICE_PROVIDER=gemini_live`
- `VOICE_MODEL=gemini-2.5-flash-native-audio-preview-12-2025`
- `GEMINI_API_VERSION=v1beta`
- `SILENCE_AUTO_END_ENABLED=true`
- `SILENCE_CHECKIN_SECONDS=15`
- `SILENCE_END_SECONDS=30`

### 2. Backend Setup & Run
```powershell
cd c:\Users\Asus\Aria\backend
python -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements.txt
.\.venv\Scripts\uvicorn.exe app.main:app --reload --host 127.0.0.1 --port 8000
```

### 3. Frontend Setup & Run
```powershell
cd c:\Users\Asus\Aria\frontend
npm install
npm run dev
```

- **Customer Call Desk**: `http://127.0.0.1:5173/`
- **Manager Operations Console**: `http://127.0.0.1:5173/dashboard`
- **API Docs (Swagger)**: `http://127.0.0.1:8000/docs`

### 4. Automated Tests & Production Build
```powershell
cd c:\Users\Asus\Aria\backend
.\.venv\Scripts\pytest.exe -v

cd c:\Users\Asus\Aria\frontend
npm run build
```

See [DECISIONS.md](file:///c:/Users/Asus/Aria/DECISIONS.md) for architecture tradeoffs, real bug postmortems, and scaling limits.
