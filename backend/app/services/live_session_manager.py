from array import array
import asyncio
import base64
from datetime import datetime, timezone
import json
import logging
import math
import re
import time
from typing import Any
from fastapi import WebSocket, WebSocketDisconnect
from google.genai import types
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import SessionLocal
from app.models.call import Call, TranscriptEntry
from app.models.voice_settings import VoiceSettings
from app.services import call_service, quality_service, settings_service
from app.services.policy_engine import PolicyEngine
from app.services.telephony_service import mulaw_8k_to_pcm16_24k, pcm16_16k_to_mulaw_8k
from app.services.tool_service import ToolCallingService
from app.services.voice_provider import GeminiLiveVoiceProvider, get_voice_provider

logger = logging.getLogger("aria.live_session")

INPUT_AUDIO_SAMPLE_RATE = 16000
INPUT_AUDIO_MIME_TYPE = f"audio/pcm;rate={INPUT_AUDIO_SAMPLE_RATE}"
OUTPUT_AUDIO_SAMPLE_RATE = 24000
AUDIO_PAYLOAD_TYPE = "pcm16_le_mono_bytes"


def _pcm16_rms(raw_bytes: bytes) -> float:
    """Compute RMS amplitude of 16-bit signed little-endian PCM bytes using stdlib array."""
    usable = len(raw_bytes) - (len(raw_bytes) % 2)
    if usable <= 0:
        return 0.0
    samples = array("h")
    samples.frombytes(raw_bytes[:usable])
    if not samples:
        return 0.0
    mean_sq = sum(s * s for s in samples) / len(samples)
    return math.sqrt(mean_sq)


def _infer_language_from_text(text: str, current: str | None) -> str | None:
    if re.search(r"[\u0900-\u097F]", text):
        return "hi"
    lower = text.lower()
    hinglish_markers = ("kya", "mera", "aap", "nahi", "haan", "order", "hai", "karna", "kab", "batao")
    if sum(1 for w in hinglish_markers if re.search(rf"\b{w}\b", lower)) >= 2:
        return "hinglish"
    if current:
        return current
    if re.search(r"[a-zA-Z]", text):
        return "en"
    return current


class ActiveSessionRegistry:
    """Tracks live WebSocket bridges so manager updates push immediately to active calls."""

    def __init__(self) -> None:
        self._bridges: dict[str, "LiveCallBridge"] = {}

    def register(self, call_id: str, bridge: "LiveCallBridge") -> None:
        self._bridges[call_id] = bridge

    def unregister(self, call_id: str) -> None:
        self._bridges.pop(call_id, None)

    def get(self, call_id: str) -> "LiveCallBridge | None":
        return self._bridges.get(call_id)

    def active_call_ids(self) -> list[str]:
        return list(self._bridges.keys())

    async def broadcast_settings_update(self, voice_settings: VoiceSettings) -> int:
        updated = 0
        for bridge in list(self._bridges.values()):
            await bridge.apply_live_settings(voice_settings)
            updated += 1
        return updated


session_registry = ActiveSessionRegistry()


class LiveCallBridge:
    """Bidirectional WebSocket bridge between the browser mic/speaker and Gemini Live API."""

    def __init__(self, websocket: WebSocket, call_id: str) -> None:
        self.websocket = websocket
        self.call_id = call_id
        self.session: Any = None
        self.closed = False

        self._last_activity_monotonic = time.monotonic()
        self._last_customer_activity_monotonic = time.monotonic()
        self._last_user_speech_end_monotonic: float | None = None
        self._awaiting_first_audio_chunk = False
        self._latency_samples_ms: list[float] = []
        self._silence_checkin_sent = False
        self._pcm_chunks_received = 0
        self._greeting_completed = False
        self._turn_audio_started = False

        self._pending_input_text: list[str] = []
        self._pending_output_text: list[str] = []
        self._current_turn_latency_ms: float | None = None
        self._detected_language: str | None = None
        self._cancelled_tool_ids: set[str] = set()
        self._ws_send_lock = asyncio.Lock()
        self._gemini_send_lock = asyncio.Lock()
        self._in_tool_execution = False
        self._handoff_bridged = False
        self._awaiting_manager_handoff = False
        self._handoff_event = asyncio.Event()
        self._manager_ws: WebSocket | None = None
        self._manager_stream_sid: str | None = None

    async def attach_manager_bridge(self, manager_ws: WebSocket, stream_sid: str) -> None:
        """Bridge the active customer WebSocket audio directly to Twilio Media Stream and exit Gemini."""
        self._manager_ws = manager_ws
        self._manager_stream_sid = stream_sid
        self._awaiting_manager_handoff = False
        self._handoff_bridged = True
        self._handoff_event.set()
        logger.info(
            "[handoff call=%s] stage=bridge_established stream_sid=%s",
            self.call_id,
            stream_sid,
        )
        with SessionLocal() as db:
            entry_out = self._record_transcript(
                db,
                "system",
                "Manager answered and accepted transfer. Your Ai Assistant exited; customer and manager are connected directly.",
            )
        await self.send_json_safe({"type": "transcript", "entry": entry_out})
        await self.send_json_safe(
            {
                "type": "handoff_connected",
                "message": "Connected directly with our manager. Your Ai Assistant has left the call.",
            }
        )
        await self.send_json_safe({"type": "aria_state", "state": "speaking"})

    async def forward_manager_mulaw_to_customer(self, mulaw_bytes: bytes) -> None:
        """Decode manager mu-law 8kHz audio to 24kHz PCM16 for customer browser playback."""
        if self.closed or not self._handoff_bridged or not mulaw_bytes:
            return
        pcm24k = mulaw_8k_to_pcm16_24k(mulaw_bytes)
        if pcm24k:
            await self.send_bytes_safe(pcm24k)

    async def detach_manager_bridge(self, reason: str = "Manager call ended") -> None:
        """Cleanly close the customer call after a bridged manager session finishes."""
        self._manager_ws = None
        self._manager_stream_sid = None
        await self.send_json_safe({"type": "call_ended", "reason": reason})
        self.closed = True

    async def notify_handoff_failed(self, reason: str) -> None:
        """Notify customer UI and ask Your Ai Assistant to deliver the manager-unavailable fallback cleanly."""
        self._awaiting_manager_handoff = False
        if self.closed or self._handoff_bridged:
            return
        await self._emit_diag("manager_handoff_failed", reason)
        await self.send_json_safe({"type": "handoff_failed", "reason": reason})
        if self.session is not None:
            try:
                async with self._gemini_send_lock:
                    await self.session.send_client_content(
                        turns=types.Content(
                            role="user",
                            parts=[
                                types.Part(
                                    text=(
                                        f"[SYSTEM: Manager call could not connect ({reason}). "
                                        'Speak naturally to the customer and say: "I\'m sorry, our manager is unavailable right now. '
                                        'I can record your request so our team can contact you."]'
                                    )
                                )
                            ],
                        ),
                        turn_complete=True,
                    )
            except Exception as exc:
                logger.warning("[call=%s] Failed pushing handoff fallback to Gemini: %s", self.call_id, exc)

    async def send_json_safe(self, payload: dict[str, Any]) -> None:
        if self.closed:
            return
        try:
            async with self._ws_send_lock:
                await self.websocket.send_json(payload)
        except Exception:
            self.closed = True

    async def send_bytes_safe(self, data: bytes) -> None:
        if self.closed:
            return
        try:
            async with self._ws_send_lock:
                await self.websocket.send_bytes(data)
        except Exception:
            self.closed = True

    async def _emit_diag(self, event: str, detail: str = "") -> None:
        logger.info("[call=%s] GEMINI_EVENT %s %s", self.call_id, event, detail)
        await self.send_json_safe(
            {
                "type": "gemini_event",
                "event": event,
                "detail": detail,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
        )

    def _record_transcript(
        self,
        db: Session,
        speaker: str,
        text: str,
        language: str | None = None,
        latency_ms: float | None = None,
        interrupted: bool = False,
    ) -> dict[str, Any]:
        entry = TranscriptEntry(
            call_id=self.call_id,
            speaker=speaker,
            text=text.strip(),
            language=language,
            latency_ms=latency_ms,
            interrupted=interrupted,
        )
        db.add(entry)
        db.commit()
        db.refresh(entry)
        return {
            "id": entry.id,
            "call_id": entry.call_id,
            "speaker": entry.speaker,
            "text": entry.text,
            "language": entry.language,
            "latency_ms": entry.latency_ms,
            "interrupted": entry.interrupted,
            "timestamp": entry.timestamp.isoformat(),
        }

    async def apply_live_settings(self, voice_settings: VoiceSettings) -> None:
        """Apply immediate runtime updates (speed, tone, language, reply_length, custom instructions) to an active call."""
        with SessionLocal() as db:
            call = db.query(Call).filter(Call.id == self.call_id).first()
            if call:
                call.voice_settings_snapshot = {
                    "voice_name": voice_settings.voice_name,
                    "speaking_rate": voice_settings.speaking_rate,
                    "tone": voice_settings.tone,
                    "language_mode": voice_settings.language_mode,
                    "reply_length": voice_settings.reply_length,
                    "custom_instructions": voice_settings.custom_instructions,
                }
                db.commit()

                new_instruction = PolicyEngine.build_system_instruction(
                    voice_settings=voice_settings,
                    call_language=voice_settings.language_mode,
                    customer_name=call.customer_name,
                    initial_order_id=call.order_id,
                    call_session_id=self.call_id,
                )
            else:
                new_instruction = PolicyEngine.build_system_instruction(voice_settings=voice_settings)

        if self.session is not None and not self.closed:
            async with self._gemini_send_lock:
                try:
                    await self.session.send_context_update(system_instruction=new_instruction)
                    logger.info("[call=%s] Live context update sent (model=%s)", self.call_id, settings.resolved_voice_model)
                except Exception as exc:
                    logger.warning("send_context_update fallback for call=%s: %s", self.call_id, exc)
                    if not self.closed:
                        try:
                            await self.session.send_client_content(
                                turns=types.Content(
                                    role="user",
                                    parts=[
                                        types.Part(
                                            text=(
                                                f"[SYSTEM UPDATE — APPLY IMMEDIATELY] Tone={voice_settings.tone}, "
                                                f"Language={voice_settings.language_mode}, ReplyLength={voice_settings.reply_length}. "
                                                f"CustomInstructions={voice_settings.custom_instructions or 'None'}"
                                            )
                                        )
                                    ],
                                ),
                                turn_complete=False,
                            )
                        except Exception as inner_exc:
                            logger.error("Failed pushing live settings update for call=%s: %s", self.call_id, inner_exc)

        await self.send_json_safe(
            {
                "type": "settings_applied",
                "speaking_rate": voice_settings.speaking_rate,
                "tone": voice_settings.tone,
                "language_mode": voice_settings.language_mode,
                "reply_length": voice_settings.reply_length,
                "voice_name": voice_settings.voice_name,
                "voice_applies_next_call": True,
            }
        )

    async def run(self) -> None:
        await self.websocket.accept()
        logger.info("[call=%s] Browser WebSocket accepted", self.call_id)
        provider = get_voice_provider()
        provider_status = provider.get_status()

        with SessionLocal() as db:
            call = db.query(Call).filter(Call.id == self.call_id).first()
            if call is None:
                await self.send_json_safe(
                    {"type": "error", "code": "CALL_NOT_FOUND", "detail": f"Call '{self.call_id}' not found."}
                )
                await self.websocket.close()
                return

            voice_settings = settings_service.get_voice_settings(db)
            if not voice_settings.is_active:
                await self.send_json_safe(
                    {"type": "error", "code": "AGENT_PAUSED", "detail": "Your Ai Assistant is currently paused by the manager."}
                )
                await self.websocket.close()
                return

            call.voice_settings_snapshot = {
                "voice_name": voice_settings.voice_name,
                "speaking_rate": voice_settings.speaking_rate,
                "tone": voice_settings.tone,
                "language_mode": voice_settings.language_mode,
                "reply_length": voice_settings.reply_length,
                "custom_instructions": voice_settings.custom_instructions,
            }
            db.commit()

            system_instruction = PolicyEngine.build_system_instruction(
                voice_settings=voice_settings,
                call_language=call.language,
                customer_name=call.customer_name,
                initial_order_id=call.order_id,
                call_session_id=self.call_id,
            )

        await self.send_json_safe(
            {
                "type": "provider_status",
                "call_id": self.call_id,
                "provider": provider_status.provider_name,
                "configured": provider_status.is_configured,
                "model": provider_status.model,
                "detail": provider_status.detail,
            }
        )

        if not provider_status.is_configured or not isinstance(provider, GeminiLiveVoiceProvider):
            await self._wait_without_provider()
            return

        client = provider.create_client()
        tools = ToolCallingService.get_gemini_tools()
        config = types.LiveConnectConfig(
            response_modalities=[types.Modality.AUDIO],
            system_instruction=system_instruction,
            tools=tools,
            speech_config=types.SpeechConfig(
                voice_config=types.VoiceConfig(
                    prebuilt_voice_config=types.PrebuiltVoiceConfig(
                        voice_name=voice_settings.voice_name
                    )
                )
            ),
            input_audio_transcription=types.AudioTranscriptionConfig(),
            output_audio_transcription=types.AudioTranscriptionConfig(),
            realtime_input_config=types.RealtimeInputConfig(
                automatic_activity_detection=types.AutomaticActivityDetection(
                    disabled=False,
                    silence_duration_ms=700,
                )
            ),
        )

        logger.info(
            "[call=%s] Opening Gemini Live session: model=%s api_version=%s modalities=%s "
            "voice=%s tools=%s input_mime=%s input_rate=%d output_rate=%d payload_type=%s",
            self.call_id,
            provider_status.model,
            settings.gemini_api_version,
            ["AUDIO"],
            voice_settings.voice_name,
            [d.name for t in tools for d in (t.function_declarations or [])],
            INPUT_AUDIO_MIME_TYPE,
            INPUT_AUDIO_SAMPLE_RATE,
            OUTPUT_AUDIO_SAMPLE_RATE,
            AUDIO_PAYLOAD_TYPE,
        )

        session_registry.register(self.call_id, self)
        try:
            async with client.aio.live.connect(model=provider_status.model, config=config) as live_session:
                self.session = live_session
                await self._emit_diag(
                    "session_connected",
                    f"model={provider_status.model} mime={INPUT_AUDIO_MIME_TYPE} rate={INPUT_AUDIO_SAMPLE_RATE}Hz",
                )

                with SessionLocal() as db:
                    call = db.query(Call).filter(Call.id == self.call_id).first()
                    if call:
                        call.status = "active"
                        db.commit()

                await self.send_json_safe(
                    {
                        "type": "session_ready",
                        "call_id": self.call_id,
                        "voice_name": voice_settings.voice_name,
                        "speaking_rate": voice_settings.speaking_rate,
                        "tone": voice_settings.tone,
                        "language_mode": voice_settings.language_mode,
                        "reply_length": voice_settings.reply_length,
                        "model": provider_status.model,
                        "silence_auto_end_enabled": settings.silence_auto_end_enabled,
                        "silence_checkin_seconds": settings.silence_checkin_seconds,
                        "silence_end_seconds": settings.silence_end_seconds,
                    }
                )
                await self.send_json_safe({"type": "aria_state", "state": "listening"})

                # Trigger initial warm greeting
                async with self._gemini_send_lock:
                    await live_session.send_client_content(
                        turns=types.Content(
                            role="user",
                            parts=[
                                types.Part(
                                    text="The customer has just connected to the call. Greet them warmly now using your greeting, then wait for their response."
                                )
                            ],
                        ),
                        turn_complete=True,
                    )
                await self._emit_diag("greeting_prompt_sent", "waiting for greeting turn")

                client_task = asyncio.create_task(self._forward_client_to_gemini(), name="client_to_gemini")
                gemini_task = asyncio.create_task(self._forward_gemini_to_client(), name="gemini_to_client")
                handoff_task = asyncio.create_task(self._handoff_event.wait(), name="handoff_bridged")
                tasks = {client_task, gemini_task, handoff_task}
                if settings.silence_auto_end_enabled:
                    tasks.add(asyncio.create_task(self._silence_watchdog(), name="silence_watchdog"))

                done, pending = await asyncio.wait(
                    tasks,
                    return_when=asyncio.FIRST_COMPLETED,
                )

                if self._handoff_bridged and handoff_task in done:
                    logger.info("[call=%s] Manager bridge established; Your Ai Assistant exiting Gemini session", self.call_id)
                    for task in pending:
                        if task is not client_task:
                            task.cancel()
                else:
                    for finished in done:
                        exc = finished.exception() if not finished.cancelled() else None
                        logger.info(
                            "[call=%s] Task %s finished first (exc=%r)",
                            self.call_id,
                            finished.get_name(),
                            exc,
                        )
                        if exc is not None:
                            logger.error(
                                "[call=%s] Task %s raised exception (model=%s, pending_tool_call=%s)",
                                self.call_id,
                                finished.get_name(),
                                provider_status.model,
                                self._in_tool_execution,
                                exc_info=exc,
                            )
                            await self._emit_diag(
                                "provider_exception",
                                f"{finished.get_name()} (pending_tool={self._in_tool_execution}): {exc}",
                            )
                            await self.send_json_safe(
                                {
                                    "type": "error",
                                    "code": "GEMINI_LIVE_ERROR",
                                    "detail": f"Voice session interrupted ({finished.get_name()}): {exc}",
                                }
                            )
                    for task in pending:
                        task.cancel()

            # Outside `async with client.aio.live.connect`: Your Ai Assistant has exited cleanly.
            # Keep the customer<->manager audio bridge alive until either party disconnects.
            if self._handoff_bridged and not self.closed:
                try:
                    await client_task
                except asyncio.CancelledError:
                    pass

        except Exception as exc:
            logger.exception(
                "[call=%s] Gemini Live session exception (model=%s, pending_tool_call=%s): %s",
                self.call_id,
                provider_status.model,
                self._in_tool_execution,
                exc,
            )
            await self._emit_diag("provider_exception", f"pending_tool={self._in_tool_execution}: {exc}")
            await self.send_json_safe(
                {
                    "type": "error",
                    "code": "GEMINI_LIVE_ERROR",
                    "detail": f"Voice session error: {exc}",
                }
            )
        finally:
            self.closed = True
            logger.info(
                "[call=%s] Finalizing Gemini Live session (model=%s, pcm_chunks=%d, pending_tool_call=%s)",
                self.call_id,
                provider_status.model,
                self._pcm_chunks_received,
                self._in_tool_execution,
            )
            await self._emit_diag("session_closed", "WebSocket/Gemini session finalized")
            session_registry.unregister(self.call_id)
            self._finalize_call_metrics()
            try:
                await self.websocket.close(code=1000)
            except Exception:
                pass

    async def _wait_without_provider(self) -> None:
        """Honest idle loop when GEMINI_API_KEY is not configured yet."""
        try:
            while True:
                msg = await self.websocket.receive()
                if msg.get("type") == "websocket.disconnect":
                    break
                if msg.get("text"):
                    try:
                        payload = json.loads(msg["text"])
                    except json.JSONDecodeError:
                        payload = {}
                    if payload.get("type") == "end_call":
                        break
                await self.send_json_safe(
                    {
                        "type": "error",
                        "code": "VOICE_PROVIDER_UNCONFIGURED",
                        "detail": "Add GEMINI_API_KEY in .env and restart backend to stream live voice.",
                    }
                )
        except WebSocketDisconnect:
            return

    async def _forward_client_to_gemini(self) -> None:
        try:
            while not self.closed:
                msg = await self.websocket.receive()
                if msg.get("type") == "websocket.disconnect":
                    logger.info("[call=%s] Browser WebSocket disconnected", self.call_id)
                    break

                raw_bytes = msg.get("bytes")
                if raw_bytes:
                    usable_len = len(raw_bytes) - (len(raw_bytes) % 2)
                    if usable_len <= 0:
                        continue
                    pcm_bytes = raw_bytes[:usable_len]
                    self._pcm_chunks_received += 1
                    # Only reset silence timer when non-silent speech energy is detected
                    if _pcm16_rms(pcm_bytes) >= 350.0:
                        now_m = time.monotonic()
                        self._last_activity_monotonic = now_m
                        self._last_customer_activity_monotonic = now_m
                        self._silence_checkin_sent = False
                    if self._handoff_bridged and self._manager_ws is not None and self._manager_stream_sid:
                        mulaw_bytes = pcm16_16k_to_mulaw_8k(pcm_bytes)
                        if mulaw_bytes:
                            try:
                                await self._manager_ws.send_json(
                                    {
                                        "event": "media",
                                        "streamSid": self._manager_stream_sid,
                                        "media": {
                                            "payload": base64.b64encode(mulaw_bytes).decode("ascii")
                                        },
                                    }
                                )
                            except Exception as exc:
                                logger.warning("[call=%s] Failed forwarding audio to Twilio manager stream: %s", self.call_id, exc)
                        continue
                    if self._in_tool_execution:
                        # Avoid interleaving realtime audio while a tool_call -> tool_response handshake is in flight
                        continue
                    if self._pcm_chunks_received == 1 or self._pcm_chunks_received % 50 == 0:
                        logger.info(
                            "[call=%s] Forwarded %d PCM chunks (%d bytes, mime=%s, payload=%s) to Gemini",
                            self.call_id,
                            self._pcm_chunks_received,
                            len(pcm_bytes),
                            INPUT_AUDIO_MIME_TYPE,
                            AUDIO_PAYLOAD_TYPE,
                        )
                    async with self._gemini_send_lock:
                        await self.session.send_realtime_input(
                            audio=types.Blob(data=pcm_bytes, mime_type=INPUT_AUDIO_MIME_TYPE)
                        )
                    continue

                text_data = msg.get("text")
                if text_data:
                    payload = json.loads(text_data)
                    msg_type = payload.get("type")
                    if msg_type == "audio_end":
                        if self._handoff_bridged:
                            continue
                        self._last_user_speech_end_monotonic = time.monotonic()
                        self._awaiting_first_audio_chunk = True
                        async with self._gemini_send_lock:
                            await self.session.send_realtime_input(audio_stream_end=True)
                    elif msg_type == "text_input" and payload.get("text"):
                        if self._handoff_bridged:
                            continue
                        now_m = time.monotonic()
                        self._last_activity_monotonic = now_m
                        self._last_customer_activity_monotonic = now_m
                        self._silence_checkin_sent = False
                        self._last_user_speech_end_monotonic = time.monotonic()
                        self._awaiting_first_audio_chunk = True
                        user_text = str(payload["text"]).strip()
                        with SessionLocal() as db:
                            entry_out = self._record_transcript(db, "customer", user_text, self._detected_language)
                        await self.send_json_safe({"type": "transcript", "entry": entry_out})
                        async with self._gemini_send_lock:
                            await self.session.send_client_content(
                                turns=types.Content(role="user", parts=[types.Part(text=user_text)]),
                                turn_complete=True,
                            )
                    elif msg_type == "update_settings":
                        with SessionLocal() as db:
                            cfg = settings_service.get_voice_settings(db)
                        await self.apply_live_settings(cfg)
                    elif msg_type == "end_call":
                        logger.info("[call=%s] Customer manually ended call", self.call_id)
                        break
        except WebSocketDisconnect:
            logger.info("[call=%s] WebSocketDisconnect caught in client_to_gemini", self.call_id)
            return

    async def _forward_gemini_to_client(self) -> None:
        # IMPORTANT: google-genai's session.receive() yields messages for ONE model turn
        # and breaks when turn_complete=True. Keep looping across turns until call ends!
        while not self.closed and not self._handoff_bridged:
            received_any = False
            async for message in self.session.receive():
                received_any = True
                if self.closed or self._handoff_bridged:
                    break

                self._last_activity_monotonic = time.monotonic()

                if message.go_away:
                    logger.warning("[call=%s] Gemini go_away received: %s", self.call_id, message.go_away)
                    await self._emit_diag("go_away", str(message.go_away))

                if message.tool_call_cancellation and message.tool_call_cancellation.ids:
                    for cancelled_id in message.tool_call_cancellation.ids:
                        self._cancelled_tool_ids.add(cancelled_id)
                        with SessionLocal() as db:
                            ToolCallingService.mark_tool_cancelled(db, self.call_id, cancelled_id)
                        await self._emit_diag("tool_call_cancellation", cancelled_id)
                        await self.send_json_safe(
                            {"type": "tool_event", "tool_call_id": cancelled_id, "status": "cancelled"}
                        )

                if message.tool_call and message.tool_call.function_calls:
                    await self.send_json_safe({"type": "aria_state", "state": "thinking"})
                    function_responses: list[types.FunctionResponse] = []
                    self._in_tool_execution = True
                    try:
                        for fc in message.tool_call.function_calls:
                            fc_id = fc.id or f"tool-{int(time.monotonic() * 1000)}"
                            if fc_id in self._cancelled_tool_ids:
                                continue

                            sanitized_args = ToolCallingService._sanitize_args_for_log(dict(fc.args or {}))
                            await self._emit_diag("tool_call", f"{fc.name}({sanitized_args})")
                            await self.send_json_safe(
                                {
                                    "type": "tool_event",
                                    "tool_call_id": fc_id,
                                    "tool_name": fc.name,
                                    "status": "started",
                                    "arguments": sanitized_args,
                                }
                            )

                            with SessionLocal() as db:
                                call = db.query(Call).filter(Call.id == self.call_id).first()
                                if call is None:
                                    break
                                result = ToolCallingService.execute_tool(
                                    db=db,
                                    call=call,
                                    tool_call_id=fc_id,
                                    tool_name=fc.name or "",
                                    arguments=dict(fc.args or {}),
                                )

                            if fc_id in self._cancelled_tool_ids:
                                with SessionLocal() as db:
                                    ToolCallingService.mark_tool_cancelled(db, self.call_id, fc_id)
                                continue

                            await self.send_json_safe(
                                {
                                    "type": "tool_event",
                                    "tool_call_id": fc_id,
                                    "tool_name": fc.name,
                                    "status": "completed",
                                    "result": result,
                                }
                            )

                            if fc.name in ("transfer_to_human", "request_manager_handoff") and result.get("handoff"):
                                await self.send_json_safe({"type": "handoff", "details": result["handoff"]})
                            if fc.name == "request_manager_handoff" and result.get("call_initiated"):
                                self._awaiting_manager_handoff = True
                                self._last_customer_activity_monotonic = time.monotonic()

                            function_responses.append(
                                types.FunctionResponse(
                                    name=fc.name,
                                    id=fc_id,
                                    response={"result": result},
                                )
                            )

                        if function_responses:
                            async with self._gemini_send_lock:
                                await self.session.send_tool_response(function_responses=function_responses)
                            await self._emit_diag(
                                "tool_response_sent",
                                ", ".join(f"{fr.name}({fr.id})" for fr in function_responses),
                            )
                    finally:
                        self._in_tool_execution = False

                sc = message.server_content
                if not sc:
                    continue

                if sc.interrupted:
                    self._turn_audio_started = False
                    await self._emit_diag("interrupted", "barge-in detected by Gemini")
                    with SessionLocal() as db:
                        call = db.query(Call).filter(Call.id == self.call_id).first()
                        if call:
                            call.interruption_count += 1
                            db.commit()
                    self._flush_pending_output(interrupted=True)
                    await self.send_json_safe({"type": "barge_in"})
                    await self.send_json_safe({"type": "aria_state", "state": "interrupted"})

                if sc.input_transcription and sc.input_transcription.text:
                    self._pending_input_text.append(sc.input_transcription.text)
                    now_m = time.monotonic()
                    self._last_customer_activity_monotonic = now_m
                    self._silence_checkin_sent = False
                    self._last_user_speech_end_monotonic = now_m
                    self._awaiting_first_audio_chunk = True
                    if sc.input_transcription.language_code:
                        self._detected_language = sc.input_transcription.language_code
                    if sc.input_transcription.finished:
                        self._flush_pending_input()

                if sc.output_transcription and sc.output_transcription.text:
                    self._pending_output_text.append(sc.output_transcription.text)

                if sc.model_turn:
                    chunk_bytes = 0
                    for part in sc.model_turn.parts:
                        if part.inline_data and part.inline_data.data:
                            chunk_bytes += len(part.inline_data.data)
                            if (
                                self._awaiting_first_audio_chunk
                                and self._last_user_speech_end_monotonic is not None
                            ):
                                latency_ms = round(
                                    (time.monotonic() - self._last_user_speech_end_monotonic) * 1000.0, 1
                                )
                                self._latency_samples_ms.append(latency_ms)
                                self._current_turn_latency_ms = latency_ms
                                self._awaiting_first_audio_chunk = False
                                await self.send_json_safe({"type": "latency", "latency_ms": latency_ms})
                            await self.send_json_safe({"type": "aria_state", "state": "speaking"})
                            await self.send_bytes_safe(part.inline_data.data)
                    if chunk_bytes > 0 and not self._turn_audio_started:
                        self._turn_audio_started = True
                        await self._emit_diag("model_turn", f"audio stream started ({chunk_bytes} bytes)")

                if sc.turn_complete:
                    turn_label = "greeting_turn_complete" if not self._greeting_completed else "turn_complete"
                    self._greeting_completed = True
                    self._turn_audio_started = False
                    if not self._silence_checkin_sent:
                        self._last_customer_activity_monotonic = time.monotonic()
                    await self._emit_diag(turn_label, "returning to listening state")
                    self._flush_pending_input()
                    self._flush_pending_output(interrupted=False)
                    await self.send_json_safe({"type": "aria_state", "state": "listening"})

            if not received_any:
                logger.warning("[call=%s] session.receive() yielded zero messages; ending receive loop", self.call_id)
                await self._emit_diag("session_stream_ended", "Gemini receive iterator closed")
                break

    def _flush_pending_input(self) -> None:
        text = "".join(self._pending_input_text).strip()
        self._pending_input_text.clear()
        if not text:
            return
        self._detected_language = _infer_language_from_text(text, self._detected_language)
        with SessionLocal() as db:
            entry_out = self._record_transcript(db, "customer", text, self._detected_language)
            if self._detected_language:
                call = db.query(Call).filter(Call.id == self.call_id).first()
                if call and call.language == "auto":
                    call.language = self._detected_language
                    db.commit()
        asyncio.create_task(self.send_json_safe({"type": "transcript", "entry": entry_out}))

    def _flush_pending_output(self, interrupted: bool) -> None:
        text = "".join(self._pending_output_text).strip()
        self._pending_output_text.clear()
        latency = self._current_turn_latency_ms
        self._current_turn_latency_ms = None
        if not text:
            return
        lang = _infer_language_from_text(text, self._detected_language)
        with SessionLocal() as db:
            entry_out = self._record_transcript(
                db,
                "aria",
                text,
                lang,
                latency_ms=latency,
                interrupted=interrupted,
            )
        asyncio.create_task(self.send_json_safe({"type": "transcript", "entry": entry_out}))

    async def _silence_watchdog(self) -> None:
        checkin_after = max(5, settings.silence_checkin_seconds)
        end_after = max(checkin_after + 5, settings.silence_end_seconds)

        while not self.closed and not self._handoff_bridged:
            await asyncio.sleep(2.0)
            if self._awaiting_manager_handoff:
                self._last_customer_activity_monotonic = time.monotonic()
                continue
            elapsed = time.monotonic() - self._last_customer_activity_monotonic

            if elapsed >= checkin_after and not self._silence_checkin_sent:
                self._silence_checkin_sent = True
                with SessionLocal() as db:
                    call = db.query(Call).filter(Call.id == self.call_id).first()
                    if call:
                        call.silence_checkins += 1
                        db.commit()
                await self._emit_diag("silence_checkin", f"no customer speech for {int(elapsed)}s")
                await self.send_json_safe({"type": "silence_checkin"})
                if self.session is not None:
                    async with self._gemini_send_lock:
                        await self.session.send_client_content(
                            turns=types.Content(
                                role="user",
                                parts=[
                                    types.Part(
                                        text="[SYSTEM: The customer has been silent. Gently check in once in 1 short sentence to ask if they are still there.]"
                                    )
                                ],
                            ),
                            turn_complete=True,
                        )
            elif elapsed >= end_after and self._silence_checkin_sent:
                await self._emit_diag("silence_auto_end", f"ending call politely after {int(elapsed)}s silence")
                if self.session is not None:
                    try:
                        async with self._gemini_send_lock:
                            await self.session.send_client_content(
                                turns=types.Content(
                                    role="user",
                                    parts=[
                                        types.Part(
                                            text="[SYSTEM: There is still no response. Say a brief, polite goodbye in 1 sentence and end the call.]"
                                        )
                                    ],
                                ),
                                turn_complete=True,
                            )
                        await asyncio.sleep(3.5)
                    except Exception:
                        pass
                with SessionLocal() as db:
                    call = db.query(Call).filter(Call.id == self.call_id).first()
                    if call and call.ended_at is None:
                        call.resolution_status = "abandoned"
                        call.outcome = "disconnected"
                        call.status = "ended"
                        call.summary = "Call ended politely after continued customer silence."
                        self._record_transcript(
                            db,
                            "system",
                            "Call ended politely after continued customer silence.",
                        )
                        db.commit()
                await self.send_json_safe(
                    {"type": "call_ended", "reason": "Continued silence after check-in"}
                )
                break

    def _finalize_call_metrics(self) -> None:
        with SessionLocal() as db:
            call = db.query(Call).filter(Call.id == self.call_id).first()
            if call is None:
                return
            if self._latency_samples_ms:
                call.avg_response_latency_ms = round(
                    sum(self._latency_samples_ms) / len(self._latency_samples_ms), 1
                )
                call.max_response_latency_ms = round(max(self._latency_samples_ms), 1)
            transcripts = (
                db.query(TranscriptEntry)
                .filter(TranscriptEntry.call_id == self.call_id)
                .order_by(TranscriptEntry.timestamp.asc())
                .all()
            )
            intent, sentiment = call_service.derive_intent_and_sentiment(call, transcripts)
            call.customer_intent = intent
            call.customer_sentiment = sentiment
            if not call.summary:
                aria_turns = [t for t in transcripts if t.speaker == "aria"]
                if aria_turns:
                    call.summary = f"Intent: {intent.replace('_', ' ')}. {len(aria_turns)} Your Ai Assistant turn(s) recorded."
            if call.ended_at is None:
                now = datetime.now(timezone.utc)
                started = (
                    call.started_at.replace(tzinfo=timezone.utc)
                    if call.started_at.tzinfo is None
                    else call.started_at
                )
                call.ended_at = now
                call.duration_seconds = max(0, int((now - started).total_seconds()))
                if call.status == "active":
                    call.status = "pending_handoff" if call.human_handoff else "resolved"
                if call.resolution_status == "pending":
                    call.resolution_status = "escalated" if call.human_handoff else "resolved"
            db.commit()
            quality_service.evaluate_call_quality(db, call)
