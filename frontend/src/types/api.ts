export interface HealthResponse {
  status: string;
  app: string;
  environment: string;
  database: string;
  voice_provider: {
    name: string;
    configured: boolean;
    supports_realtime_audio: boolean;
    detail: string;
  };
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
  timestamp: string;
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
}

export interface CallDetail extends CallRecord {
  transcripts: TranscriptEntry[];
}

export interface DashboardMetrics {
  total_calls: number;
  active_calls: number;
  resolved_calls: number;
  pending_handoffs: number;
  has_real_calls: boolean;
  voice_provider_name: string;
  voice_provider_configured: boolean;
  agent_active: boolean;
  recent_calls: CallRecord[];
}

export interface VoiceSettings {
  id: number;
  agent_name: string;
  brand_name: string;
  is_active: boolean;
  default_language: string;
  supported_languages: string[];
  voice_name: string;
  speaking_rate: number;
  tone: 'warm_professional' | 'concise_efficient' | 'empathetic_support';
  greeting_message: string;
  custom_instructions: string;
  handoff_enabled: boolean;
  max_call_duration_seconds: number;
  updated_at: string;
}

export type VoiceSettingsUpdatePayload = Partial<
  Omit<VoiceSettings, 'id' | 'brand_name' | 'updated_at'>
>;

export interface ResetDemoResponse {
  status: string;
  orders_seeded: number;
  calls_cleared: number;
  voice_settings_reset: boolean;
}
