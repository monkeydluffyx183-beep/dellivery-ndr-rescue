# Dellivery NDR Rescue Pilot — Discovery & Scoping Note

**Prepared by:** Forward Deployed Engineer (5-Day Placement)  
**Sponsor:** Ritu Malhotra (Head of Last-Mile Operations) & Fatima (NDR Desk Lead)  
**Date:** December 2026  

---

## 1. Users & Stakeholders

| Stakeholder | Role & Pain Point |
|---|---|
| **Ritu Malhotra (Ops Head)** | Accountable for retention across 2,000 D2C brands. Needs RTO rate down from 31% to <24% and cost per rescued shipment well under ₹10. |
| **Fatima & 40-person Gurugram NDR Desk** | Calls customers manually from spreadsheets; reaches only ~35% before couriers mark RTO. Needs live visibility, automated first-contact, and one-click human takeover for edge cases. |
| **Couriers (Last-Mile Riders)** | Penalised when a vendor double-books a re-attempt or sends an unserviceable pincode. Need clean, deduplicated, validated TMS updates. |
| **D2C Brands (2,000 merchants)** | Lose ₹150–200 in two-way freight per RTO. Strictly forbid unauthorised discounts, refunds, or free-delivery promises. |
| **End Customers** | Prefer WhatsApp-style chat in English, Hinglish (Roman), Hindi (Devanagari), or Tamil; expect respectful handling and immediate opt-out on `STOP`. |

---

## 2. Today's Process vs. Target Workflow

**Today:**  
1. ~18% of COD orders fail first delivery (`CUSTOMER_NOT_REACHABLE`, `ADDRESS_ISSUE`, `COD_NOT_READY`, `CUSTOMER_REFUSED`, `FUTURE_DELIVERY_REQUESTED`).  
2. NDRs sit in a spreadsheet; the Gurugram desk calls manually during business hours (~35% reach rate), often after the courier has already initiated RTO.  
3. Ops manually updates the legacy TMS, which occasionally returns 500s or drops responses, causing accidental double-bookings.

**Target (Pilot):**  
`TMS Polling (paginated, rate-limited) + Webhook` → `AI Orchestrator (PII-masked, multilingual)` → `WhatsApp-style Chat` → `Confirmed Structured Outcome` → `Idempotent TMS Write-Back + Pincode Check` → `Ops Console (live feed, metrics, human takeover)`.

---

## 3. Success Metrics (4-Week Pilot)

| Metric | Baseline | 4-Week Target |
|---|---|---|
| **RTO Rate (Pilot Brands)** | 31% | **< 24%** |
| **Re-attempt Delivery Success** | ~55% | **> 70%** |
| **Customer Reach Rate** | 35% | **> 75%** (within 30 min of NDR) |
| **Median Time to Resolve (TTR)** | > 18 hours | **< 2 hours** |
| **Cost per Rescued Shipment** | ~₹45 (manual desk) | **< ₹10** (target < ₹1 with hybrid NLU+LLM) |

---

## 4. Scope & Non-Scope

### In Scope (5-Day Pilot)
- **TMS Integration:** Poller (`GET /v1/ndr`, 50/page) + webhook receiver, token-bucket rate limiter (≤30 req/min), exponential backoff on 5xx/429, and `Idempotency-Key` on all writes.
- **Multilingual Chat Agent:** Reason-specific openers in English, Hinglish, Hindi, and Tamil; collects & confirms re-attempt slot (today to +3 days IST, no Sundays), corrected address + landmark + 6-digit pincode (validated via `GET /v1/pincodes/{pincode}`), COD-to-prepaid switch, or confirmed RTO.
- **Safety & Compliance:** PII masking in all logs and LLM prompts; hard guardrail blocking refund/discount/free-delivery promises; immediate `STOP` opt-out (`POST /v1/shipments/{awb}/opt-out`); max 1 reminder before human handoff; polite closure on abuse.
- **Ops Console & Channel:** WhatsApp-style customer chat UI, live filterable NDR queue, per-shipment timeline, human takeover, brand config, and ROI/cost metrics.
- **Bonus:** Outbound voice call fallback script/trigger for non-responders after reminder; native Hindi/Tamil script replies; live pincode serviceability check.

### Out of Scope (Explicit Trade-offs)
- **Bulk WhatsApp Business API (BSP) procurement & DLT template approval:** Simulated via our WhatsApp-style web chat + evaluation hooks; production cutover swaps only the channel adapter.
- **Payment gateway / UPI link generation:** Handled by the TMS when `POST /v1/shipments/{awb}/payment-mode {"mode":"prepaid"}` is called.
- **Automated courier route re-optimisation & partial-order edits:** Out of scope; agent only writes standard TMS outcomes.
- **Proactive outbound campaigns or promotional messaging:** Strictly reactive to NDR events.

---

## 5. Key Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| **TMS drops write response after succeeding** | Double-booked re-attempt, courier penalty | Deterministic `Idempotency-Key` per `(awb, action, payload)` on every `POST`; safe retries on 5xx/timeout. |
| **30 req/min rate limit exhaustion** | Delayed NDR ingestion or write-backs | Per-key token-bucket queue with priority for write-backs and `Retry-After` handling on `429`. |
| **PII leakage to third-party LLM logs** | Legal/compliance violation | Regex + entity PII masker strips phones, addresses, pincodes, names, and AWBs before any LLM call or log write. |
| **Unauthorised discount/refund promises** | Brand chargebacks to Dellivery | Deterministic policy guardrail + post-generation output filter blocks any promise language. |
| **Invalid dates (Sundays / >3 days) or unserviceable pincodes** | Courier rejection / wasted attempt | IST calendar validator skips Sundays & enforces `[today, +3d]`; `GET /v1/pincodes/{pincode}` gates all address writes. |
