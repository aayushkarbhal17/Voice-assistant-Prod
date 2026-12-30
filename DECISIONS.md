# Architectural Decisions — Aria (Aura Skincare)

## 1. Who Uses the Application

Aria serves two distinct user personas with intentionally separated interfaces:

1. **Aura Skincare Customer (`/` — Customer Call Desk)**
   - **Goal**: Speak naturally in English, Hindi, or Hinglish to check order status, verify delivery/courier notes, cancel an eligible order, clarify shipping/COD/return rules, or escalate a damaged product to a human specialist.
   - **Needs**: Sub-2-second conversational response latency, real barge-in interruption handling, live captions/transcript, clear microphone permission guidance, and zero-clutter editorial UX.

2. **Customer Support Manager (`/dashboard` — Operations Console)**
   - **Goal**: Supervise live conversations, tune Aria's voice and behaviour in **Voice Studio** (speed `0.7x–1.3x`, tone, Gemini voice, language mode, reply length, and policy-bounded custom instructions), audit persisted call history and tool calls, inspect **Option C Call Quality Scores** with exact transcript evidence, and manage demo/order state.
   - **Needs**: Truthful database-backed KPIs (no fabricated metrics), clear separation between controls that apply immediately mid-call versus from the next call, and verifiable policy compliance.

---

## 2. Three Technical Decisions & Rejected Alternatives

### Decision 1: Gemini Live Native Audio via Backend WebSocket Bridge vs. Chained STT → LLM → TTS (or Browser-Side SDK)
- **Chosen**: Browser Web Audio `AudioWorkletNode` (`16 kHz` 16-bit PCM capture / `24 kHz` PCM playback) streaming over a FastAPI WebSocket to a backend `LiveCallBridge` connected to `gemini-2.5-flash-native-audio-preview-12-2025` via `google-genai`.
- **Rejected Alternatives**:
  1. *Chaining Whisper/Web Speech STT + Text Gemini + browser `speechSynthesis`*: Higher turn latency (multiple network hops), loses native prosody and Gemini Live server-side barge-in (`interrupted`), and relies on inconsistent browser voices.
  2. *Connecting directly from React to Gemini Live*: Would expose `GEMINI_API_KEY` in browser network/bundle code and bypass server-side tool execution and persistence.

### Decision 2: Deterministic Server-Side `PolicyEngine` + `ToolCallingService` vs. Prompt-Only Rules
- **Chosen**: All 7 brand policies, phone last-4 verification, `Processing`-only cancellation checks, and structured human handoffs are enforced in Python (`PolicyEngine` and `ToolCallingService`) with SQLite persistence and `ToolCallLog` auditing. Manager `custom_instructions` are explicitly placed below Priority 1 immutable rules in `PolicyEngine.build_system_instruction()`.
- **Rejected Alternative**: Relying solely on system prompt instructions and trusting the LLM to refuse cancellations or guard customer details. LLMs can be socially engineered or misread statuses; backend enforcement guarantees `ORD-101` (`Out for Delivery`) can never be cancelled even if an instruction tells Aria otherwise.

### Decision 3: SQLite + Idempotent `run_safe_migrations()` + In-Process Session Registry vs. External PostgreSQL + Redis
- **Chosen**: Local SQLite (`backend/aria.db`) with `run_safe_migrations()` (`PRAGMA table_info` + `ALTER TABLE ADD COLUMN`) and an in-process `ActiveSessionRegistry` for pushing Voice Studio changes to active calls.
- **Rejected Alternative**: Requiring Docker, PostgreSQL, Alembic migrations, and Redis for a single-node assessment environment on Windows. SQLite keeps setup to two commands (`uvicorn` + `npm run dev`) while preserving Phase 1 data across Phase 2/3 schema additions.

---

## 3. One AI / Integration Mistake & How It Was Caught

During real voice testing, customers spoke their Order ID (`ORD-101`, `ORD-103`) and 4-digit phone suffix (`4321`, `1177`), yet every `get_order_details` call failed with `MISSING_VERIFICATION_INPUT`.

- **How it was caught**: Inspecting the persisted `tool_call_logs` table in `backend/aria.db` showed Gemini was invoking `get_order_details` with hallucinated argument names like `{"last_4_phone_digits": "1177", "order_id": "ORD-103"}` and `{"last_4_phone": "4321", "order_id": "101"}`. Inspecting `google-genai`'s serialized `BidiGenerateContent` setup JSON revealed that passing `parameters_json_schema={...}` on `types.FunctionDeclaration` emitted `"parameters_json_schema"` literally on the wire instead of `"parameters"`, so Gemini Live ignored the parameter schema and guessed field names.
- **Fix**: Switched all `FunctionDeclaration` schemas to `parameters=types.Schema(type=types.Type.OBJECT, ...)` with explicit `phone_last_four`, added spoken Order ID & digit normalization (`"O R D one zero one"` → `ORD-101`, `"four three two one"` → `4321`) in `order_service.py`, and verified end-to-end against `aria.db`.
- *(Related SDK catch)*: Inspecting `AsyncSession.receive()` source also caught why calls ended right after the greeting—`google-genai`'s `receive()` exits its `async for` loop on `turn_complete=True` after every single model turn, requiring an outer `while not self.closed:` loop in `LiveCallBridge._forward_gemini_to_client()`.

---

## 4. What Would Break First at 50 Concurrent Calls

With 50 simultaneous live voice sessions (~500 WebSocket PCM frames/sec + concurrent transcript/tool writes), three bottlenecks would fail first:

1. **SQLite Write-Lock Contention (`OperationalError: database is locked`)**: Each active session writes `TranscriptEntry`, `ToolCallLog`, and `Call` updates to `aria.db`. Under 50 concurrent writers, SQLite's file-level write lock would cause timeouts and latency spikes.
   - *Fix*: Migrate to PostgreSQL with async connection pooling (`asyncpg` + SQLAlchemy async engine).
2. **Synchronous DB Calls Blocking the FastAPI Event Loop**: `LiveCallBridge` currently uses synchronous `SessionLocal()` inside async coroutines. At 50 calls, slow DB commits would stall WebSocket frame forwarding across all calls on the single `uvicorn` worker.
   - *Fix*: Move to async SQLAlchemy sessions (`AsyncSession`) or offload DB writes to a bounded worker pool.
3. **Single-Process `ActiveSessionRegistry` & Unscaled Worker**: `ActiveSessionRegistry` is an in-memory Python dict, so scaling `uvicorn` to multiple workers (`--workers 4`) would break live Voice Studio broadcasts (`PUT /api/v1/settings/voice`) to calls handled by other workers.
   - *Fix*: Back live settings propagation with Redis Pub/Sub and run multiple ASGI workers behind a WebSocket-capable reverse proxy (e.g., Nginx / Cloud Run / Envoy).
