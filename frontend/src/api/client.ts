import type {
  CallDetail,
  CallRecord,
  DashboardMetrics,
  HealthResponse,
  Order,
  OrderDetailResponse,
  ResetDemoResponse,
  VoiceSettings,
  VoiceSettingsUpdatePayload,
} from '../types/api';

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') ||
  'http://127.0.0.1:8000/api/v1';

export const WS_BASE =
  (import.meta.env.VITE_WS_BASE_URL as string | undefined)?.replace(/\/+$/, '') ||
  'ws://127.0.0.1:8000/ws';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!response.ok) {
    let detail = `Request failed with status ${response.status}`;
    try {
      const body = (await response.json()) as { detail?: string };
      if (body.detail) detail = body.detail;
    } catch {
      // Ignore JSON parse errors on non-JSON error payloads
    }
    throw new Error(detail);
  }

  return (await response.json()) as T;
}

export const api = {
  getHealth: () => request<HealthResponse>('/health'),

  listOrders: (params?: { status?: string; search?: string }) => {
    const query = new URLSearchParams();
    if (params?.status && params.status !== 'All') query.set('status', params.status);
    if (params?.search?.trim()) query.set('search', params.search.trim());
    const qs = query.toString();
    return request<Order[]>(`/orders${qs ? `?${qs}` : ''}`);
  },

  getOrderDetail: (orderId: string) =>
    request<OrderDetailResponse>(`/orders/${encodeURIComponent(orderId)}`),

  resetDemoData: () =>
    request<ResetDemoResponse>('/demo/reset', {
      method: 'POST',
    }),

  getDashboardMetrics: () => request<DashboardMetrics>('/calls/metrics'),

  listCalls: (limit = 50) => request<CallRecord[]>(`/calls?limit=${limit}`),

  getCallDetail: (callId: string) =>
    request<CallDetail>(`/calls/${encodeURIComponent(callId)}`),

  createCall: (payload: { customer_name?: string; language: string; order_id?: string }) =>
    request<CallDetail>('/calls', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  endCall: (
    callId: string,
    payload: {
      outcome: 'resolved' | 'handoff_required' | 'disconnected' | 'unconfigured';
      handoff_reason?: string;
      summary?: string;
    },
  ) =>
    request<CallDetail>(`/calls/${encodeURIComponent(callId)}/end`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getVoiceSettings: () => request<VoiceSettings>('/settings/voice'),

  updateVoiceSettings: (payload: VoiceSettingsUpdatePayload) =>
    request<VoiceSettings>('/settings/voice', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
};
