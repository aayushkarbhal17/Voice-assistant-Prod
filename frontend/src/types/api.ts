export interface HealthResponse {
  status: string;
  app: string;
  environment: string;
  database: string;
  active_sessions?: number;
  silence_watchdog?: {
    enabled: boolean;
    checkin_seconds: number;
    end_seconds: number;
  };
  voice_provider: {
    name: string;
    configured: boolean;
    supports_realtime_audio: boolean;
    model: string;
    detail: string;
  };
  policy_rules: string[];
}

export interface Order {
  order_id: string;
  customer_name: string;
  phone_last4: string;
  product_name: string;
  amount_inr: number;
  shipping_fee_inr: number;
  payment_method: string;
  status: string;
  courier_name: string | null;
  tracking_number: string | null;
  delivery_notes: string | null;
  ordered_at: string;
  delivered_at: string | null;
  updated_at: string;
}

export interface OrderPolicyEvaluation {
  order_id: string;
  free_shipping_eligible: boolean;
  shipping_fee_inr: number;
  cod_eligible: boolean;
  cancellation_allowed: boolean;
  return_eligible: boolean;
  damage_claim_eligible: boolean;
  notes: string[];
}

export interface OrderDetailResponse {
  order: Order;
  policy_summary: OrderPolicyEvaluation;
}

export interface TranscriptEntry {
  id: number;
  call_id: string;
  speaker: 'customer' | 'aria' | 'system' | string;
  text: string;
  language: string | null;
  latency_ms?: number | null;
  interrupted?: boolean;
  timestamp: string;
}

export interface ToolCallLog {
  id: number;
  call_id: string;
  tool_call_id: string;
  tool_name: string;
  arguments: Record<string, unknown>;
  result: Record<string, unknown>;
  success: boolean;
  cancelled: boolean;
  executed_at: string;
}

export interface QualityDeduction {
  category: string;
  points_deducted: number;
  reason: string;
  transcript_entry_id: number | null;
  evidence_quote: string | null;
  timestamp: string | null;
}

export interface CallQualityReview {
  id: number;
  call_id: string;
  status: 'scored' | 'insufficient_transcript' | string;
  overall_score: number | null;
  factual_accuracy_score: number | null;
  policy_compliance_score: number | null;
  verification_compliance_score: number | null;
  tool_execution_score: number | null;
  communication_score: number | null;
  deductions: QualityDeduction[];
  evaluated_at: string;
}

export interface HandoffDetails {
  customer_name?: string;
  verified_order?: string;
  reason?: string;
  conversation_summary?: string;
}

export interface CallRecord {
  id: string;
  customer_name: string | null;
  language: string;
  status: string;
  outcome: string | null;
  handoff_reason: string | null;
  order_id: string | null;
  provider_name: string;
  started_at: string;
  ended_at: string | null;
  duration_seconds: number | null;
  summary: string | null;
  customer_intent: string | null;
  verification_status: string;
  resolution_status: string;
  tools_used: string[];
  human_handoff: boolean;
  handoff_details: HandoffDetails | null;
  customer_sentiment: string;
  voice_settings_snapshot: Record<string, unknown> | null;
  avg_response_latency_ms: number | null;
  max_response_latency_ms: number | null;
  silence_checkins: number;
  interruption_count: number;
}

export interface CallDetail extends CallRecord {
  transcripts: TranscriptEntry[];
  tool_logs: ToolCallLog[];
  quality_review: CallQualityReview | null;
}

export interface IntentCount {
  intent: string;
  count: number;
}

export interface DashboardMetrics {
  total_calls: number;
  active_calls: number;
  resolved_calls: number;
  pending_handoffs: number;
  has_real_calls: boolean;
  voice_provider_name: string;
  voice_provider_configured: boolean;
  voice_model: string;
  agent_active: boolean;
  avg_response_latency_ms: number | null;
  common_intents: IntentCount[];
  followup_calls: CallRecord[];
  recent_calls: CallRecord[];
}

export type VoiceOption = 'Aoede' | 'Kore' | 'Puck' | 'Charon';
export type ToneOption = 'friendly' | 'formal' | 'empathetic';
export type LanguageModeOption = 'auto' | 'en' | 'hi' | 'hinglish';
export type ReplyLengthOption = 'short' | 'detailed';

export interface VoiceSettings {
  id: number;
  agent_name: string;
  brand_name: string;
  is_active: boolean;
  default_language: string;
  language_mode: LanguageModeOption;
  supported_languages: string[];
  voice_name: VoiceOption;
  speaking_rate: number;
  tone: ToneOption;
  reply_length: ReplyLengthOption;
  greeting_message: string;
  custom_instructions: string;
  handoff_enabled: boolean;
  max_call_duration_seconds: number;
  updated_at: string;
}

export type VoiceSettingsUpdatePayload = Partial<
  Omit<VoiceSettings, 'id' | 'brand_name' | 'updated_at'>
>;

export interface VoiceCatalogItem {
  id: VoiceOption;
  label: string;
  description: string;
  applies: 'next_call';
}

export interface ResetDemoResponse {
  status: string;
  orders_seeded: number;
  calls_cleared: number;
  voice_settings_reset: boolean;
}
