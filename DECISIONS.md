Your Ai Assistant — Technical Decisions

Product Overview

Your Ai Assistant is a real-time AI voice support agent built for Aura Skincare. It has two separate interfaces: a simple customer voice desk supporting English, Hindi and Hinglish, and a manager console for order management, call reviews, voice settings and human escalations.

Key Technical Decisions

Real-time voice with Gemini Live

I chose Gemini Live API with FastAPI WebSockets instead of chaining separate STT, LLM and TTS services. Browser audio is captured using AudioWorklet and streamed to the backend, which connects to Gemini. This reduces response delays and supports natural interruptions and multilingual conversations. Keeping Gemini on the backend also protects API credentials.

Backend-enforced business rules

I implemented order validation, phone verification, cancellation eligibility and product pricing in Python services. I didn't rely only on prompt instructions because an LLM can misunderstand or attempt invalid actions. The backend validates every important operation before allowing database changes.

Hybrid database architecture

I used Supabase PostgreSQL for orders, products, managers and escalations, while SQLite stores local call telemetry, transcripts and quality evaluations. This keeps operational data separate from development and call-monitoring data.

Issues Caught

One important issue occurred during Gemini function calling. The model received incorrect tool arguments because the schema declaration wasn't compatible with the Live API. I traced the tool-call logs and SDK payload, then replaced `parameters_json_schema` with typed `types.Schema` declarations.

I also fixed WebSocket sessions closing after individual completed turns and a Twilio form-data encoding issue that prevented outbound calls.

What Would Break at 50 Concurrent Calls?

I expect three main bottlenecks:

1.SQLite write contention:
Multiple calls updating transcripts and telemetry could cause database locks. Moving this data to PostgreSQL with async database access would help.

2.Blocking operations: 
Synchronous database and HTTP calls could block FastAPI's event loop and affect audio streaming. I would move these operations to async clients or thread pools.

3.Session management:
The current in-memory `ActiveSessionRegistry` would not reliably support multiple workers. Redis Pub/Sub and shared session coordination would be needed.

Conclusion

My main objective with Your Ai Assistant was to build more than a basic voice chatbot. I wanted a system that could interact with real business data, enforce operational rules and connect customers to human support when needed. Building it helped me understand real-time systems, backend reliability and the importance of handling failures beyond the happy path.