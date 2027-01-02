# Your Ai Assistant — Aura Skincare Multilingual AI Voice Agent

A production-oriented, browser-based multilingual AI voice customer support system for **Aura Skincare**, built for the Datastraw engineering assessment.

Customers speak naturally with **Your Ai Assistant** in **English, Hindi, or Hinglish** over real-time bidirectional audio powered by the **Google Gemini Live API (`google-genai`)**, while support managers supervise live calls, tune voice behaviour in **Voice Studio**, enforce deterministic brand policies, and audit **Option C Call Quality Scores** from a dedicated Operations Console.

---

## Architecture Diagram

```text
+--------------------------------------+          REST (/api/v1/*) + WS (/ws/calls/{id})         +----------------------------------------+
|          React + Vite UI             | <------------------------------------------------------> |           FastAPI Backend              |
|                                      |     16 kHz PCM Mic  -->   <-- 24 kHz PCM Audio                 |                                        |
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
|     - Orders & Policy Inspector      |                                                          |   gemini-3.1-flash-live-preview        |
|     - Quality Review (Transcript QA) |                                                          +----------------------------------------+
|     - Settings & Demo Reset          |                                                                              ^
+--------------------------------------+                                                                              |
                                                                                           Supabase PostgreSQL (orders / audit_logs)
                                                                                           + SQLite Call Telemetry (backend/aria.db)
```

---

## Core Features

- **Real-Time Bidirectional Voice (`Gemini Live API`)**: Native audio input/output with server-side VAD, automatic English/Hindi/Hinglish detection and mid-call language switching, barge-in interruption, response latency measurement, and silence check-in + polite auto-termination.
- **Voice Studio**: Live-applied playback speed (`0.7x–1.3x`), tone (`Friendly`, `Formal`, `Empathetic`), language mode (`Auto-detect`, `English`, `Hindi`, `Hinglish`), reply length (`Short`, `Detailed`), policy-bounded custom instructions, reset to defaults, and genuine Gemini WAV voice previews (`Aoede`, `Kore`, `Puck`, `Charon` — locked per session, clearly labeled *Applies from next call*).
- **Server-Side Validated Tool Calling (`Your Ai Assistant` → Backend → Supabase)**:
  - `get_products(search, available_only)`: Queries the Aura Skincare catalog and stock availability.
  - `create_order(...)`: Validates product availability & pricing server-side, computes shipping & COD eligibility, enforces idempotency keys, and persists new orders + line items + audit logs to Supabase.
  - `get_order_details(order_number, customer_phone)`: Normalizes typed and spoken IDs/digits (`"O R D one zero one"` → `ORD-101`, `"AURA1025"` → `AURA-1025`) and enforces verification before disclosing any data.
  - `get_customer_orders(customer_phone)`: Verifies full 10-digit phone ownership before returning customer order summaries.
  - `update_order_status(order_number, new_status, ...)`: Updates permitted pre-dispatch statuses after confirmation and logs changes in `audit_logs`.
  - `cancel_order(order_number, customer_phone, customer_confirmed)`: Enforces pre-dispatch cancellation rules (`Pending`, `Confirmed`, `Processing` only) and persists `Cancelled` + `audit_logs`.
  - `update_customer_information(...)`: Allows pre-dispatch address/email/notes updates after explicit confirmation without altering `payment_status` or shipped orders.
  - `transfer_to_human(...)`: Escalates damaged items, explicit human requests, or unsupported queries with structured handoff details.
- **Manager Order Panel + Supabase Auth & RLS (`/dashboard/orders`)**:
  - Protected via **Supabase Auth** (`ManagerAuthGuard` + backend JWT/role check against `public.managers` / `app_metadata.role`) with Row Level Security (`public.is_manager()`).
  - Order overview KPIs, Create Order builder (auto-calculated totals & shipping policy), search/filter table, status & tracking updates, cancel with confirmation, modification `audit_logs`, and **Supabase Realtime** synchronization.
- **Deterministic Brand Policy Engine**: Enforces all 7 Aura Skincare policies independently of the LLM (free shipping ≥ ₹499, 7-day unopened returns, 48-hour damaged item replacement with photos, `Processing`-only cancellation, COD ≤ ₹2,500, manager-only discounts, medical referral to doctor).
- **Option C Call Quality Review**: Evaluates calls across Factual Accuracy, Policy Compliance, Verification Compliance, Tool Execution, and Communication—citing exact transcript entry IDs and quotes for deductions.

---

## Technology Stack

- **Frontend**: React 19, TypeScript, Vite 6, Tailwind CSS v4, React Router v7, Lucide Icons, Web Audio API (`AudioWorkletNode`, `AnalyserNode`, `AudioBufferSourceNode`)
- **Backend**: Python 3.14, FastAPI, Uvicorn, SQLAlchemy 2, Pydantic v2, Google Gen AI SDK (`google-genai`), WebSockets
- **Database**: Supabase PostgreSQL (orders, line items, audit logs, product catalog, authorized managers, live escalations) + SQLite (`backend/aria.db`) for local call telemetry & fallback with idempotent `run_safe_migrations()`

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

Required environment variables in `.env`:
- `GEMINI_API_KEY` — Google AI Studio API key (kept strictly on the backend; never expose in `frontend/`)
- `VOICE_PROVIDER=gemini_live`
- `VOICE_MODEL=gemini-3.1-flash-live-preview`
- `GEMINI_API_VERSION=v1beta`
- `SUPABASE_URL` — Supabase project URL
- `SUPABASE_ANON_KEY` — Supabase public anon key
- `SUPABASE_SERVICE_ROLE_KEY` — Supabase service role key (backend only; NEVER expose in `frontend/`)
- `VITE_SUPABASE_URL` — Same Supabase project URL for frontend Supabase Auth & Realtime
- `VITE_SUPABASE_ANON_KEY` — Same Supabase anon key for frontend Auth/Realtime
- `SILENCE_AUTO_END_ENABLED=true`
- `SILENCE_CHECKIN_SECONDS=15`
- `SILENCE_END_SECONDS=30`
- `DEFAULT_MANAGER_PHONE=9892409460`
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `PUBLIC_WEBHOOK_BASE_URL` — Backend-only Twilio Voice credentials for live manager handoff calls

### 1b. Supabase Schema, RLS & Manager Provisioning
Run the SQL migration scripts in your **Supabase SQL Editor** in order:
1. [001_supabase_orders_schema.sql](file:///c:/Users/Asus/Aria/supabase/migrations/001_supabase_orders_schema.sql) — creates `managers`, `orders`, `order_items`, `audit_logs`, `public.is_manager()`, strict RLS policies, and `supabase_realtime` publication.
2. [002_seed_aura_orders.sql](file:///c:/Users/Asus/Aria/supabase/migrations/002_seed_aura_orders.sql) — idempotently seeds the 6 canonical Aura Skincare orders (`ORD-101`..`ORD-106`), `order_items`, and initial `audit_logs`.
3. [003_manager_escalations.sql](file:///c:/Users/Asus/Aria/supabase/migrations/003_manager_escalations.sql) — creates `manager_escalations` with RLS and Realtime publication.
4. [004_products_and_order_cancellation.sql](file:///c:/Users/Asus/Aria/supabase/migrations/004_products_and_order_cancellation.sql) — creates/seeds `public.products`, adds `cancelled_at`, `cancellation_reason`, and `idempotency_key` on `orders`, and allows `'aria'` in `audit_logs.actor_role`.
5. Create a manager user in **Supabase Auth → Users**, then authorize them in SQL Editor:
```sql
INSERT INTO public.managers (user_id, email, full_name, role)
SELECT id, email, 'Operations Manager', 'manager'
FROM auth.users
WHERE email = 'manager@auraskincare.com';
```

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
