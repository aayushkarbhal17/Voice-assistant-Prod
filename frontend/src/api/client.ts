import type {
  CallDetail,
  CallQualityReview,
  CallRecord,
  DashboardMetrics,
  HealthResponse,
  LanguageModeOption,
  ManagerEscalation,
  ManagerEscalationPhoneConfig,
  ManagerLoginResponse,
  ManagerMeResponse,
  Order,
  OrderAuditLog,
  OrderCreatePayload,
  OrderDetailResponse,
  OrderStats,
  OrderUpdatePayload,
  ResetDemoResponse,
  ToneOption,
  VoiceCatalogItem,
  VoiceOption,
  VoiceSettings,
  VoiceSettingsUpdatePayload,
} from '../types/api';

const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') ||
  'http://127.0.0.1:8000/api/v1';

export const WS_BASE =
  (import.meta.env.VITE_WS_BASE_URL as string | undefined)?.replace(/\/+$/, '') ||
  'ws://127.0.0.1:8000/ws';

let authTokenGetter: (() => string | null) | null = null;

export function setAuthTokenGetter(getter: (() => string | null) | null): void {
  authTokenGetter = getter;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${API_BASE}${path}`;
  const method = (init?.method || 'GET').toUpperCase();
  const token = authTokenGetter ? authTokenGetter() : null;
  const authHeader: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};

  const maxAttempts = method === 'GET' ? 2 : 1;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(url, {
        mode: 'cors',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...authHeader,
          ...(init?.headers ?? {}),
        },
        signal: controller.signal,
        ...init,
      });

      if (!response.ok) {
        let detail = `Request failed (${response.status} ${response.statusText || 'Error'})`;
        try {
          const text = await response.text();
          if (text) {
            try {
              const parsed = JSON.parse(text) as { detail?: string; message?: string };
              if (parsed.detail) detail = parsed.detail;
              else if (parsed.message) detail = parsed.message;
            } catch {
              detail = `${detail}: ${text.slice(0, 140)}`;
            }
          }
        } catch {
          // Ignore body read error
        }
        console.error(`[API] ${method} ${url} failed -> ${response.status}: ${detail}`);
        throw new Error(detail);
      }

      return (await response.json()) as T;
    } catch (err: unknown) {
      lastError = err;
      const isNetworkOrAbort =
        err instanceof DOMException && err.name === 'AbortError'
          ? 'Request timed out (backend may be waking up—please retry).'
          : err instanceof TypeError
            ? `Network/CORS failure reaching ${url} (${err.message}).`
            : null;

      if (isNetworkOrAbort) {
        console.warn(`[API] Attempt ${attempt}/${maxAttempts} ${method} ${url}: ${isNetworkOrAbort}`);
        if (attempt < maxAttempts) {
          await new Promise((r) => window.setTimeout(r, 800));
          continue;
        }
        throw new Error(isNetworkOrAbort);
      }
      throw err;
    } finally {
      window.clearTimeout(timer);
    }
  }

  throw lastError instanceof Error ? lastError : new Error(`Request to ${url} failed.`);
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

  managerLogin: (email: string, password: string) =>
    request<ManagerLoginResponse>('/manager/login', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim(), password }),
    }),

  getManagerMe: () => request<ManagerMeResponse>('/manager/me'),

  getManagerOrderStats: () => request<OrderStats>('/manager/orders/stats'),

  listManagerOrders: (params?: { order_status?: string; payment_status?: string; search?: string }) => {
    const query = new URLSearchParams();
    if (params?.order_status && params.order_status !== 'All') {
      query.set('order_status', params.order_status);
    }
    if (params?.payment_status && params.payment_status !== 'All') {
      query.set('payment_status', params.payment_status);
    }
    if (params?.search?.trim()) query.set('search', params.search.trim());
    const qs = query.toString();
    return request<Order[]>(`/manager/orders${qs ? `?${qs}` : ''}`);
  },

  getManagerOrderDetail: (orderRef: string) =>
    request<OrderDetailResponse>(`/manager/orders/${encodeURIComponent(orderRef)}`),

  createManagerOrder: (payload: OrderCreatePayload) =>
    request<OrderDetailResponse>('/manager/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateManagerOrder: (orderRef: string, payload: OrderUpdatePayload) =>
    request<OrderDetailResponse>(`/manager/orders/${encodeURIComponent(orderRef)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  updateManagerOrderStatus: (
    orderRef: string,
    payload: { new_status: string; courier_name?: string; tracking_number?: string; notes?: string },
  ) =>
    request<OrderDetailResponse>(`/manager/orders/${encodeURIComponent(orderRef)}/status`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  cancelManagerOrder: (orderRef: string, reason?: string) =>
    request<OrderDetailResponse>(`/manager/orders/${encodeURIComponent(orderRef)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  getManagerOrderAuditLogs: (orderRef: string) =>
    request<OrderAuditLog[]>(`/manager/orders/${encodeURIComponent(orderRef)}/audit-logs`),

  listManagerEscalations: (status?: string) => {
    const qs = status && status !== 'All' ? `?status=${encodeURIComponent(status)}` : '';
    return request<ManagerEscalation[]>(`/manager/escalations${qs}`);
  },

  resolveManagerEscalation: (escalationId: string, resolution_notes?: string) =>
    request<ManagerEscalation>(
      `/manager/escalations/${encodeURIComponent(escalationId)}/resolve`,
      {
        method: 'POST',
        body: JSON.stringify({ resolution_notes }),
      },
    ),

  getManagerEscalationPhone: () =>
    request<ManagerEscalationPhoneConfig>('/manager/settings/escalation-phone'),

  updateManagerEscalationPhone: (manager_phone: string) =>
    request<ManagerEscalationPhoneConfig>('/manager/settings/escalation-phone', {
      method: 'PUT',
      body: JSON.stringify({ manager_phone }),
    }),

  resetDemoData: () =>
    request<ResetDemoResponse>('/demo/reset', {
      method: 'POST',
    }),

  getDashboardMetrics: () => request<DashboardMetrics>('/calls/metrics'),

  listActiveCalls: () => request<CallRecord[]>('/calls/active'),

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

  getVoiceCatalog: () => request<VoiceCatalogItem[]>('/settings/voices'),

  getVoiceSettings: () => request<VoiceSettings>('/settings/voice'),

  updateVoiceSettings: (payload: VoiceSettingsUpdatePayload) =>
    request<VoiceSettings>('/settings/voice', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  resetVoiceSettings: () =>
    request<VoiceSettings>('/settings/voice/reset', {
      method: 'POST',
    }),

  previewVoice: async (payload: {
    voice_name: VoiceOption;
    speaking_rate: number;
    tone: ToneOption;
    language_mode: LanguageModeOption;
  }): Promise<Blob> => {
    const response = await fetch(`${API_BASE}/settings/voice/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      let detail = `Voice preview failed (${response.status})`;
      try {
        const body = (await response.json()) as { detail?: string };
        if (body.detail) detail = body.detail;
      } catch {
        // Ignore parse error
      }
      throw new Error(detail);
    }
    return response.blob();
  },

  listQualityReviews: () => request<CallQualityReview[]>('/quality/reviews'),

  evaluateCallQuality: (callId: string) =>
    request<CallQualityReview>(`/quality/calls/${encodeURIComponent(callId)}/evaluate`, {
      method: 'POST',
    }),
};
