# Dellivery NDR Rescue Agent

AI-powered Non-Delivery Report (NDR) rescue orchestrator, WhatsApp-style customer chat, and Ops Console for Dellivery.

## Setup

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000` (no login required for the pilot Ops Console):
- Click **Load Demo NDRs** to seed sample shipments across `en`, `hinglish`, `hi`, and `ta`.
- Or paste a TMS sandbox API key (`POST https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/tenants`) and click **Poll TMS**.

### Environment Variables (`.env.example`)
- `PORT=3000`
- `TMS_BASE_URL=https://d2fx6o52qv8n2b.cloudfront.net`
- `TMS_API_KEY=` (optional default key for webhook/poll flows)
- `ENABLE_EVAL_HOOKS=true` (enables `/api/eval/conversations` and `/api/eval/conversations/:id/messages`)

## Feature Status

| Requirement | Status | Implementation |
|---|---|---|
| **M1** Discovery note | Done | [`docs/discovery.md`](docs/discovery.md) |
| **M2** TMS client (retries, 28 rpm limit, pagination, idempotency) | Done | [`src/tms/client.ts`](src/tms/client.ts) |
| **M3** Multilingual agent (`en`, `hinglish`, `hi`, `ta`) + confirmation + 1 reminder | Done | [`src/agent/`](src/agent/) |
| **M4** TMS write-back & per-shipment timeline | Done | [`src/agent/orchestrator.ts`](src/agent/orchestrator.ts) |
| **M5** Ops console (filters, chat, human takeover, metrics) | Done | [`public/`](public/) |
| **M6** Safety (PII masking, no discount/refund promises, `STOP` opt-out) | Done | [`src/safety/pii.ts`](src/safety/pii.ts) |
| **G1** 300-conversation eval harness & ₹ cost/rescued | Done | `npm run eval` → **300/300 (100.0%)**, **₹0.13/rescued** |
| **G2** Per-brand configuration | Done | [`src/config/brands.ts`](src/config/brands.ts) |
| **Bonus** Pincode check, Hindi/Tamil scripts, outbound voice call trigger | Done | `GET /v1/pincodes/{pincode}`, native scripts, `/voice-call` |

## Tests & Evaluation

- `npm run build` — TypeScript check (`tsc --noEmit`)
- `npm test` — Vitest unit & integration tests (4/4 passing, including flaky-500 TMS retry idempotency)
- `npm run eval` — 300-conversation pilot pack evaluation (**300/300 passed, 183 rescued, ₹0.13/rescued**)

## Automated Test Hooks (`ENABLE_EVAL_HOOKS=true`)

- `POST /api/eval/conversations` `{ "awb", "tms_api_key" }` → `{ "conversation_id", "messages": [{ "text" }] }`
- `POST /api/eval/conversations/:id/messages` `{ "text" }` → `{ "messages": [{ "text" }] }`

## AI Usage Log

- Used AI coding assistance (Antigravity) to scaffold the Express/TypeScript backend, Ops Console UI, multilingual NLU rules, PII masker, and Vitest/eval scripts, and to analyze the 2,000 NDR events and 300 sample conversations in the pilot pack. All code, tests, and eval results were verified locally.
