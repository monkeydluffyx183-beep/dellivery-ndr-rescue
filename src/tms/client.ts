import crypto from 'node:crypto';
import { DeliverySlot, NdrEvent } from '../types.js';

export interface TmsClientOptions {
  baseUrl?: string;
  maxRetries?: number;
  requestsPerMinute?: number;
  fetchImpl?: typeof fetch;
}

export interface PincodeResult {
  pincode: string;
  serviceable: boolean;
  city?: string;
  state?: string;
  cod_available?: boolean;
  reason?: string;
}

export interface ReattemptPayload {
  date: string;
  slot: DeliverySlot;
  note?: string;
}

export interface AddressPayload {
  line1: string;
  landmark?: string;
  city?: string;
  pincode: string;
}

/**
 * Per-key sliding-window rate limiter (default 28 req / 60s to stay safely under 30 rpm).
 */
class PerKeyRateLimiter {
  private timestamps = new Map<string, number[]>();
  private readonly limit: number;
  private readonly windowMs: number;

  constructor(limit = 28, windowMs = 60_000) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  async acquire(key: string): Promise<void> {
    while (true) {
      const now = Date.now();
      const list = (this.timestamps.get(key) ?? []).filter((t) => now - t < this.windowMs);
      if (list.length < this.limit) {
        list.push(now);
        this.timestamps.set(key, list);
        return;
      }
      const oldest = list[0];
      const waitMs = Math.max(50, this.windowMs - (now - oldest) + 25);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
}

export function computeIdempotencyKey(awb: string, operation: string, payload: unknown): string {
  const canonical = JSON.stringify(payload ?? {});
  const hash = crypto.createHash('sha256').update(`${awb}:${operation}:${canonical}`).digest('hex').slice(0, 24);
  return `dlv-${awb}-${operation}-${hash}`;
}

export class TmsClient {
  private readonly baseUrl: string;
  private readonly maxRetries: number;
  private readonly rateLimiter: PerKeyRateLimiter;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: TmsClientOptions = {}) {
    this.baseUrl = (opts.baseUrl ?? process.env.TMS_BASE_URL ?? 'https://d2fx6o52qv8n2b.cloudfront.net').replace(
      /\/+$/,
      ''
    );
    this.maxRetries = opts.maxRetries ?? 5;
    this.rateLimiter = new PerKeyRateLimiter(opts.requestsPerMinute ?? 28, 60_000);
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  private async request<T>(
    apiKey: string,
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    idempotencyKey?: string
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    let lastError: unknown;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      await this.rateLimiter.acquire(apiKey);

      const headers: Record<string, string> = {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      };
      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }
      if (idempotencyKey) {
        headers['Idempotency-Key'] = idempotencyKey;
      }

      try {
        const res = await this.fetchImpl(url, {
          method,
          headers,
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(15_000),
        });

        if (res.status === 429) {
          const retryAfterRaw = res.headers.get('Retry-After');
          const retryAfterSec = retryAfterRaw ? Number(retryAfterRaw) : NaN;
          const waitMs = Number.isFinite(retryAfterSec) ? retryAfterSec * 1000 : 1000 * Math.pow(2, attempt);
          if (attempt < this.maxRetries) {
            await new Promise((r) => setTimeout(r, waitMs + Math.floor(Math.random() * 200)));
            continue;
          }
        }

        if (res.status >= 500) {
          const text = await res.text().catch(() => '');
          lastError = new Error(`TMS ${res.status}: ${text}`);
          if (attempt < this.maxRetries) {
            const backoff = 300 * Math.pow(2, attempt) + Math.floor(Math.random() * 200);
            await new Promise((r) => setTimeout(r, backoff));
            continue;
          }
          throw lastError;
        }

        if (!res.ok) {
          const text = await res.text().catch(() => '');
          const err = new Error(`TMS ${res.status}: ${text}`) as Error & { status?: number };
          err.status = res.status;
          throw err;
        }

        const text = await res.text();
        return (text ? JSON.parse(text) : {}) as T;
      } catch (err) {
        lastError = err;
        const status = (err as { status?: number })?.status;
        // Do not retry 4xx (except 429 handled above)
        if (status && status >= 400 && status < 500) {
          throw err;
        }
        if (attempt < this.maxRetries) {
          const backoff = 300 * Math.pow(2, attempt) + Math.floor(Math.random() * 200);
          await new Promise((r) => setTimeout(r, backoff));
          continue;
        }
      }
    }

    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  async listNdrsPage(
    apiKey: string,
    page = 1,
    perPage = 50,
    status: 'open' | 'closed' = 'open'
  ): Promise<{ items: NdrEvent[]; next_page: number | null }> {
    const data = await this.request<Record<string, unknown>>(
      apiKey,
      'GET',
      `/v1/ndr?status=${status}&page=${page}&per_page=${perPage}`
    );
    const items = (data.items ?? data.ndrs ?? data.data ?? []) as NdrEvent[];
    const next_page = (data.next_page ?? null) as number | null;
    return { items, next_page };
  }

  async listAllOpenNdrs(apiKey: string, maxPages = 50): Promise<NdrEvent[]> {
    const all: NdrEvent[] = [];
    let page: number | null = 1;
    let guard = 0;
    while (page !== null && guard < maxPages) {
      const res = await this.listNdrsPage(apiKey, page, 50, 'open');
      all.push(...res.items);
      page = res.next_page;
      guard++;
    }
    return all;
  }

  async getNdrByAwb(apiKey: string, awb: string): Promise<NdrEvent | null> {
    const data = await this.request<Record<string, unknown>>(apiKey, 'GET', `/v1/ndr?awb=${encodeURIComponent(awb)}`);
    const items = (data.items ?? data.ndrs ?? data.data ?? []) as NdrEvent[];
    if (Array.isArray(items) && items.length > 0) return items[0];
    if ((data as unknown as NdrEvent).awb) return data as unknown as NdrEvent;
    return null;
  }

  async getShipment(apiKey: string, awb: string): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(apiKey, 'GET', `/v1/shipments/${encodeURIComponent(awb)}`);
  }

  async checkPincode(apiKey: string, pincode: string): Promise<PincodeResult> {
    if (!/^[1-9]\d{5}$/.test(pincode.trim())) {
      return {
        pincode,
        serviceable: false,
        reason: 'Pincode must be a valid 6-digit Indian postal code',
      };
    }
    try {
      const res = await this.request<Record<string, unknown>>(
        apiKey,
        'GET',
        `/v1/pincodes/${encodeURIComponent(pincode.trim())}`
      );
      return {
        pincode: pincode.trim(),
        serviceable: Boolean(res.serviceable ?? true),
        city: res.city as string | undefined,
        state: res.state as string | undefined,
        cod_available: res.cod_available as boolean | undefined,
        reason: res.reason as string | undefined,
      };
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 404 || status === 400 || status === 422) {
        return {
          pincode: pincode.trim(),
          serviceable: false,
          reason: 'Pincode is not serviceable',
        };
      }
      throw err;
    }
  }

  async scheduleReattempt(
    apiKey: string,
    awb: string,
    payload: ReattemptPayload
  ): Promise<{ idempotencyKey: string; response: Record<string, unknown> }> {
    const idempotencyKey = computeIdempotencyKey(awb, 'reattempt', payload);
    const response = await this.request<Record<string, unknown>>(
      apiKey,
      'POST',
      `/v1/shipments/${encodeURIComponent(awb)}/reattempt`,
      payload,
      idempotencyKey
    );
    return { idempotencyKey, response };
  }

  async updateAddress(
    apiKey: string,
    awb: string,
    payload: AddressPayload
  ): Promise<{ idempotencyKey: string; response: Record<string, unknown> }> {
    const idempotencyKey = computeIdempotencyKey(awb, 'address', payload);
    const response = await this.request<Record<string, unknown>>(
      apiKey,
      'POST',
      `/v1/shipments/${encodeURIComponent(awb)}/address`,
      payload,
      idempotencyKey
    );
    return { idempotencyKey, response };
  }

  async switchToPrepaid(
    apiKey: string,
    awb: string
  ): Promise<{ idempotencyKey: string; response: Record<string, unknown> }> {
    const payload = { mode: 'prepaid' };
    const idempotencyKey = computeIdempotencyKey(awb, 'payment-mode', payload);
    const response = await this.request<Record<string, unknown>>(
      apiKey,
      'POST',
      `/v1/shipments/${encodeURIComponent(awb)}/payment-mode`,
      payload,
      idempotencyKey
    );
    return { idempotencyKey, response };
  }

  async confirmRto(
    apiKey: string,
    awb: string,
    reason: string
  ): Promise<{ idempotencyKey: string; response: Record<string, unknown> }> {
    const payload = { reason };
    const idempotencyKey = computeIdempotencyKey(awb, 'rto', payload);
    const response = await this.request<Record<string, unknown>>(
      apiKey,
      'POST',
      `/v1/shipments/${encodeURIComponent(awb)}/rto`,
      payload,
      idempotencyKey
    );
    return { idempotencyKey, response };
  }

  async optOut(
    apiKey: string,
    awb: string
  ): Promise<{ idempotencyKey: string; response: Record<string, unknown> }> {
    const payload = {};
    const idempotencyKey = computeIdempotencyKey(awb, 'opt-out', payload);
    const response = await this.request<Record<string, unknown>>(
      apiKey,
      'POST',
      `/v1/shipments/${encodeURIComponent(awb)}/opt-out`,
      payload,
      idempotencyKey
    );
    return { idempotencyKey, response };
  }

  async registerWebhook(apiKey: string, url: string): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(apiKey, 'POST', '/v1/webhooks', { url });
  }
}
