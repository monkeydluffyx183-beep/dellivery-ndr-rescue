# Dellivery NDR Rescue Agent

AI-powered Non-Delivery Report (NDR) rescue orchestrator, WhatsApp-style customer chat, and Ops Console for Dellivery.

## Architecture

```
TMS (Paginated Poll + Webhook)
  │  └─ Token-bucket rate limiter (28 rpm), 5xx/429 backoff, Idempotency-Key writes
  ▼
Agent Orchestrator (Multilingual NLU + FSM)
  │  └─ English, Hinglish, Hindi (Devanagari), Tamil (script)
  │  └─ PII Masking (phones, addresses, pincodes, names, AWBs) & Zero-Promise Guardrail
  ▼
WhatsApp-style Customer Chat + Ops Console (Express + Vanilla JS)
  │  └─ Live queue & filters, human takeover, 1-reminder handoff, outbound voice call trigger
  │  └─ Full per-shipment event timeline + ROI & cost-per-rescued-shipment metrics
  ▼
Automated Eval Hooks (/api/eval/conversations)
```

## Quick Start

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000` and click **Load Demo NDRs** (or enter a TMS sandbox key and click **Poll TMS**).

## Scripts

- `npm run build` — TypeScript typecheck (`tsc --noEmit`)
- `npm test` — Vitest unit & integration tests (TMS retries, idempotency, PII masking, eval hooks)
- `npm run eval` — Run the 300-conversation pilot pack evaluation harness (`100.0%` accuracy, `₹0.13` cost/rescued shipment)

## Automated Test Hooks (`ENABLE_EVAL_HOOKS=true`)

- `POST /api/eval/conversations` `{ "awb", "tms_api_key" }` → `{ "conversation_id", "messages": [{ "text" }] }`
- `POST /api/eval/conversations/:id/messages` `{ "text" }` → `{ "messages": [{ "text" }] }`

## Documentation

- [Discovery & Scoping Note](docs/discovery.md)
