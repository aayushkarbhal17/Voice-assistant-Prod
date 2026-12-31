# Architectural Decisions — Aria (Aura Skincare)

## Who Uses This Application

Aria is built around two very different people who share the same underlying data: the customer calling in for quick answers, and the support manager who has to supervise operations and step in when automation isn't enough.

On the customer side, the experience lives on a calm, single-screen voice desk where someone can speak naturally in English, Hindi, or Hinglish—whether they want to ask about a serum, place an order, check where a shipment is, or cancel something before it leaves the warehouse. Customers don't want dashboard chrome, configuration toggles, or robotic menus; they want Aria to pick up fast, understand interruptions when they talk over her, switch languages effortlessly mid-sentence, and give honest answers backed by real records.

On the operations side, managers work out of a structured console separated from the customer desk. A support manager needs to tune how fast Aria speaks, adjust her tone, add temporary custom instructions like an active promo code without breaking core brand rules, create or edit orders directly in PostgreSQL, review call transcripts with tool logs and quality scores, and receive real outbound phone handoffs when a customer needs human help. Treating those two roles as separate interfaces let us keep the customer call screen uncluttered while giving managers proper operational tooling.

---

## Key Technical Decisions & Alternatives We Rejected

### 1. Streaming Native Audio Over a Backend WebSocket Bridge vs. Chained STT-LLM-TTS

Instead of stitching together separate speech-to-text, text LLM, and browser `speechSynthesis` steps—or connecting directly from React to Google's API—we capture 16 kHz 16-bit PCM audio in the browser via an `AudioWorkletNode`, stream it over a FastAPI WebSocket to `LiveCallBridge`, and connect from the backend to `gemini-3.1-flash-live-preview` using the `google-genai` Live SDK. Gemini handles both voice activity detection and 24 kHz audio generation natively.

We rejected chaining Whisper or Web Speech API with text completions because every extra hop adds noticeable dead air before Aria replies, loses natural Hindi/Hinglish code-switching prosody, and breaks server-side barge-in (`interrupted`) when a customer cuts Aria off mid-sentence. Connecting directly from the browser was also a non-starter because it would leak `GEMINI_API_KEY` into client bundles and prevent us from running trusted backend tool calls and database writes.

### 2. Deterministic Server-Side Policy & Order Enforcement vs. Prompt-Only Instructions

All seven Aura Skincare brand rules, phone verification checks, product price lookups, COD caps, cancellation eligibility, and live phone escalations are enforced directly inside Python modules (`PolicyEngine`, `OrderService`, `ProductService`, and `ToolCallingService`). Manager custom instructions are placed strictly below those immutable rules in the system prompt, and even if the LLM attempts an invalid action—like cancelling an order that is `Out for Delivery` or changing a payment status—the backend function blocks it before any database write can happen.

Relying purely on system prompt instructions was rejected early on. Large language models can be persuaded by polite or persistent callers, or simply misread a status string. Enforcing business rules in backend Python guarantees that `ORD-101` (`Out for Delivery`) can never be cancelled by voice, `create_order` prices always come from the catalog rather than caller claims, and customer details stay hidden until verification actually succeeds.

### 3. Hybrid Persistence: Supabase PostgreSQL for Orders & Escalations, SQLite for Local Call Telemetry

Orders, line items, audit logs, authorized managers, product catalog items, and live manager escalations are designed to persist in Supabase PostgreSQL behind Row Level Security (`public.is_manager()`) and backend service-role tool execution, while call transcripts, latency samples, Voice Studio settings, and quality evaluations live in local SQLite (`aria.db`) with safe additive migrations (`run_safe_migrations()`), and SQLite can also stand in seamlessly for orders in offline local runs. Similarly, when Aria escalates a call to a human manager, the backend places a real outbound Twilio Voice call to the manager's phone with an `<Gather>` confirmation and media stream bridge rather than only popping up a dashboard alert.

We rejected storing operational orders only in browser state or unauthenticated local files because manager updates and voice tool calls have to share one durable source of truth across deployments on Render and Vercel. Equally, pretending a dashboard notification badge equals a human phone call would violate real customer expectations when someone asks for a manager on the phone.

---

## Real Engineering Mistakes We Caught Along the Way

Several subtle bugs surfaced only when testing the real voice pipeline, live Supabase REST calls, and Twilio integration rather than unit mocks.

First, during early voice verification tests, callers clearly spoke Order IDs like `ORD-103` and their last four digits `1177`, yet `get_order_details` kept failing with missing arguments. Inspecting the persisted `tool_call_logs` table showed Gemini was inventing argument names like `last_4_phone_digits`. Tracing the `google-genai` SDK payload revealed that passing `parameters_json_schema` on `FunctionDeclaration` emitted a field name the Gemini Live wire protocol ignored, whereas switching to typed `types.Schema(type=types.Type.OBJECT, ...)` fixed schema binding immediately.

Second, Aria initially dropped calls right after finishing her opening greeting—and again right after executing a database lookup. Reading `AsyncSession.receive()` in `google-genai` showed that its async iterator intentionally terminates on every `turn_complete=True`. Our bridge loop was interpreting the end of a single spoken turn as the end of the whole WebSocket session, so wrapping the receiver in an explicit session-lifetime loop kept conversations open across greetings, tool calls, and follow-up questions.

Third, when live Twilio manager handoffs were tested against Render with all environment variables loaded, Aria still reported the manager as unavailable while Twilio's call history stayed completely empty. Inspecting Supabase `manager_escalations` showed `twilio_network_error` even though no HTTP request had left the server. Reproducing the call locally proved that passing a `list[tuple]` directly to `httpx.Client.post(..., data=form_data)` in `httpx 0.28.1` triggers `TypeError: sequence item 0: expected a bytes-like object, tuple found` because `httpx` treats list payloads as raw byte streams. Encoding with `urllib.parse.urlencode` and separating network errors from Twilio HTTP rejections resolved it cleanly.

Finally, testing real Supabase PostgREST writes against an environment where migration `004` hadn't yet been applied caught a retry flaw: PostgREST `PGRST204` only names the first missing column in its error string, so stripping only that single column still failed on the second un-migrated column. Updating our helper to strip all optional migration-`004` columns when `PGRST204` hits ensured backward compatibility without losing audit logs.

---

## What Would Break First at 50 Concurrent Calls

If 50 customers connected simultaneously—generating roughly 500 WebSocket PCM frames per second alongside continuous Gemini audio streams, transcript commits, and tool calls—three bottlenecks would fail first.

The immediate failure would be SQLite write-lock contention (`database is locked`). Right now, every transcript turn, tool log, latency measurement, and call state transition commits to `aria.db`, which uses file-level write locking. Fifty concurrent audio sessions updating transcripts in parallel would quickly queue up commits and stall message forwarding. Moving call transcripts and Voice Studio state into PostgreSQL alongside orders, backed by an async driver (`asyncpg`), would eliminate that lock contention.

Right behind that, synchronous database and HTTP calls inside `LiveCallBridge` (`SessionLocal()` and synchronous Supabase/Twilio clients) run directly on FastAPI's asyncio event loop. Under heavy concurrent load, even a 200ms Supabase round trip or SQLite commit blocks the worker thread and causes choppy audio playback across all active calls on that process. Moving database I/O to async sessions or offloading blocking SDK calls cleanly into thread pools would keep audio forwarding non-blocking.

Finally, `ActiveSessionRegistry` lives purely in Python process memory to push live Voice Studio updates to active calls and match incoming Twilio Media Streams back to a caller's WebSocket. Scaling beyond a single Uvicorn worker or horizontal container instance would fail because a Twilio webhook or Voice Studio save landing on worker B wouldn't find a call living on worker A. Solving multi-worker scale requires Redis Pub/Sub for cross-worker control messages and sticky/shared routing (or dedicated conference rooms) for telephony media bridges, alongside monitoring Gemini Live and Twilio concurrent-session rate quotas.
