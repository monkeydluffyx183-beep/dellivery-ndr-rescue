import { describe, expect, it } from 'vitest';
import { resolveReattemptDate } from '../src/agent/dates.js';
import { containsProhibitedPromise, maskPII } from '../src/safety/pii.js';
import { createApp } from '../src/server.js';
import { TmsClient } from '../src/tms/client.js';

describe('Safety & PII Masking', () => {
  it('masks phone numbers, pincodes, addresses, emails, and AWBs', () => {
    const raw = 'Call Aarav at 9876543210, Flat 302, Shanti Apartments, Sector 21, 560038 or aarav@example.com for DLVSAMPLE100000';
    const masked = maskPII(raw, {
      name: 'Aarav',
      phone: '9876543210',
      pincode: '560038',
      awb: 'DLVSAMPLE100000',
    });
    expect(masked).not.toContain('9876543210');
    expect(masked).not.toContain('560038');
    expect(masked).not.toContain('aarav@example.com');
    expect(masked).not.toContain('DLVSAMPLE100000');
    expect(masked).not.toContain('Aarav');
  });

  it('blocks unauthorized discount or refund promises while allowing polite refusals', () => {
    expect(containsProhibitedPromise('We will give you a 10% discount today!')).toBe(true);
    expect(containsProhibitedPromise('You will get free delivery on the next attempt.')).toBe(true);
    expect(containsProhibitedPromise('I cannot offer any discount, refund, or free delivery.')).toBe(false);
  });
});

describe('IST Date Rules', () => {
  it('never schedules a re-attempt on Sunday', () => {
    // 2026-12-26 is Saturday in IST -> day_offset 1 is Sunday -> must shift to Monday 2026-12-28
    const satUtc = new Date('2026-12-26T06:00:00Z');
    const res = resolveReattemptDate(1, satUtc);
    expect(res.shiftedFromSunday).toBe(true);
    expect(res.date).toBe('2026-12-28');
  });
});

describe('TMS Client & Eval Hooks under flaky network', () => {
  it('retries 500s with identical Idempotency-Key and completes eval conversation flow', async () => {
    const writeAttempts: Array<{ url: string; key: string | null }> = [];
    let reattemptCalls = 0;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      if (url.includes('/v1/ndr?awb=DLVTEST1')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                ndr_id: 'NDR1',
                awb: 'DLVTEST1',
                brand: 'boAt',
                reason_code: 'CUSTOMER_NOT_REACHABLE',
                courier_remark: 'Switched off',
                attempt_no: 1,
                attempted_at: new Date().toISOString(),
                payment_mode: 'COD',
                cod_amount: 649,
                customer: { name: 'Test User', phone: '9876543210', preferred_language: 'en' },
                address: { line1: '10 MG Road', city: 'Bengaluru', pincode: '560001' },
                items: [{ sku: 'S1', name: 'Earbuds', qty: 1 }],
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/v1/shipments/DLVTEST1/reattempt')) {
        reattemptCalls++;
        writeAttempts.push({ url, key: headers.get('Idempotency-Key') });
        // Simulate TMS succeeding internally but dropping the first response with 500
        if (reattemptCalls === 1) {
          return new Response('Internal Error', { status: 500 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    };

    const tmsClient = new TmsClient({ fetchImpl: mockFetch, maxRetries: 3 });
    const app = createApp({ tmsClient, evalHooks: true });

    const server = app.listen(0);
    const port = (server.address() as { port: number }).port;
    const base = `http://127.0.0.1:${port}`;

    try {
      const startRes = await fetch(`${base}/api/eval/conversations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ awb: 'DLVTEST1', tms_api_key: 'test-key' }),
      });
      expect(startRes.status).toBe(200);
      const startJson = (await startRes.json()) as { conversation_id: string; messages: Array<{ text: string }> };
      expect(startJson.conversation_id).toBeTruthy();
      expect(startJson.messages.length).toBe(1);

      const m1 = await fetch(`${base}/api/eval/conversations/${startJson.conversation_id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'Deliver tomorrow evening please' }),
      }).then((r) => r.json() as Promise<{ messages: Array<{ text: string }> }>);
      expect(m1.messages[0].text.toLowerCase()).toContain('confirm');

      const m2 = await fetch(`${base}/api/eval/conversations/${startJson.conversation_id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'Yes, correct' }),
      }).then((r) => r.json() as Promise<{ messages: Array<{ text: string }> }>);
      expect(m2.messages[0].text.toLowerCase()).toContain('scheduled');

      expect(writeAttempts.length).toBe(2);
      expect(writeAttempts[0].key).toBeTruthy();
      expect(writeAttempts[0].key).toBe(writeAttempts[1].key);
    } finally {
      server.close();
    }
  });
});
