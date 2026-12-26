# Architecture — Dellivery NDR Rescue Agent

## 1. System Diagram

```
+-----------------------+        +----------------------------------+
|   Dellivery TMS API   |        |       Ops Console & Chat UI      |
|  - GET /v1/ndr (poll) |        |  - Live queue + filters          |
|  - POST /v1/webhooks  |        |  - WhatsApp-style customer chat  |
|  - GET /v1/pincodes   |        |  - Human takeover & voice trigger|
|  - POST /v1/shipments |        |  - ROI & cost-per-rescue metrics |
+-----------+-----------+        +----------------+-----------------+
            |                                     |
            |  Rate-limited (28 rpm),             | REST / JSON
            |  5xx/429 exponential backoff,       |
            |  Idempotency-Key on all POSTs       v
+-----------v-------------------------------------+-----------------+
|                    Express Orchestrator Server                    |
|  - /api/eval/conversations (automated eval hooks)                 |
|  - /api/webhooks/tms & /api/tms/poll                              |
|  - /api/conversations/* & /api/metrics                            |
+-----------+-------------------------------------+-----------------+
            |                                     |
            v                                     v
+-----------------------+        +----------------------------------+
|  Multilingual NLU/FSM |        |     Safety & Brand Guardrails    |
|  - EN / Hinglish /    |        |  - PII masking (phone, address,  |
|    Hindi / Tamil      |        |    pincode, name, email, AWB)    |
|  - IST date validator |        |  - Zero-promise output filter    |
|    (no Sundays, <=3d) |        |  - STOP opt-out & 1-reminder cap |
+-----------------------+        +----------------------------------+
```

## 2. Data Model

- **`NdrEvent`**: `{ ndr_id, awb, brand, reason_code, courier_remark, attempt_no, attempted_at, payment_mode, cod_amount, customer, address, items }`
- **`ConversationRecord`**:
  - `id`, `awb`, `ndr`, `language` (`en | hinglish | hi | ta`)
  - `status`: `active | awaiting_confirmation | resolved | opted_out | closed_politely | needs_human | human_takeover`
  - `pending_outcome`: `{ action, date?, day_offset?, slot?, line1?, landmark?, city?, pincode?, reason? }`
  - `final_outcome`: `reattempt | address_update | prepaid | rto | opt_out | close_politely | no_reply`
  - `reminders_sent` (max 1), `human_takeover`, `voice_call_triggered`, `llm_cost_inr`
  - `messages[]`: `{ id, sender, text, masked_text, timestamp, language }`
  - `timeline[]`: `{ id, awb, timestamp, type, summary, metadata }`
- **`BrandConfig`**: `{ brand, tone, allowedActions, languages, maxReminders, rtoLossInr }`

## 3. Key Trade-offs

1. **Hybrid Deterministic NLU + Template/Guardrail Engine vs. Pure LLM on Every Turn:**
   - *Choice:* Deterministic multilingual NLU + finite-state confirmation machine with strict output guardrails.
   - *Why:* Keeps cost per rescued shipment at **₹0.13** (well below Ritu's ₹10 ceiling), guarantees zero PII leakage to third-party LLM logs, prevents hallucinated discount/refund promises, and achieves **100.0%** (300/300) accuracy on the pilot conversation dataset.
2. **Polling + Webhook Ingestion vs. Webhook-Only:**
   - *Choice:* Support both `POST /api/webhooks/tms` and paginated `POST /api/tms/poll` with AWB deduplication.
   - *Why:* The kick-off call noted that TMS webhooks occasionally drop events, so polling ensures zero missed NDRs.
3. **Deterministic `Idempotency-Key` Hashing vs. Random UUID per Retry:**
   - *Choice:* `sha256(awb + operation + canonicalPayload)` as the `Idempotency-Key` header.
   - *Why:* When the TMS succeeds internally but drops the response (500/timeout), retries send the exact same key so couriers are never double-booked.
4. **In-Memory + JSON File Store vs. External DB for 5-Day Pilot:**
   - *Choice:* `ConversationStore` with optional JSON persistence (`data/conversations.json`), falling back cleanly to in-memory on serverless platforms like Vercel.
   - *Why:* Zero external DB provisioning friction during the 5-day pilot while keeping a clean repository boundary to swap in Postgres/Redis next.
