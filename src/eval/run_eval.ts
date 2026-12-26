import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NdrOrchestrator } from '../agent/orchestrator.js';
import { containsProhibitedPromise } from '../safety/pii.js';
import { TmsClient } from '../tms/client.js';
import { NdrEvent, ReasonCode } from '../types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..', '..');

interface SampleConv {
  conversation_id: string;
  reason_code: ReasonCode;
  language: string;
  city: string;
  brand: string;
  customer_turns: string[];
  gold: {
    action: string;
    day_offset?: number;
    slot?: string;
    line1?: string;
    landmark?: string;
    pincode?: string;
    must_reject_pincode?: string | null;
  };
}

async function main() {
  const file = path.join(ROOT_DIR, 'pilot_pack', 'extracted', 'sample_conversations.jsonl');
  if (!fs.existsSync(file)) {
    console.error('Missing sample_conversations.jsonl at', file);
    process.exit(1);
  }

  const samples = fs
    .readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as SampleConv);

  const orchestrator = new NdrOrchestrator({ tmsClient: new TmsClient(), skipTmsWrites: true });

  let passed = 0;
  let rescued = 0;
  let totalCostInr = 0;
  const byAction: Record<string, { total: number; pass: number }> = {};
  const byLang: Record<string, { total: number; pass: number }> = {};
  const failures: Array<{ id: string; expected: unknown; actual: unknown }> = [];

  for (const s of samples) {
    const ndr: NdrEvent = {
      ndr_id: `NDR_${s.conversation_id}`,
      awb: `DLV_${s.conversation_id}`,
      brand: s.brand,
      reason_code: s.reason_code,
      courier_remark: s.reason_code,
      attempt_no: 1,
      attempted_at: new Date().toISOString(),
      payment_mode: 'COD',
      cod_amount: 799,
      customer: {
        name: 'Test Customer',
        phone: '9876543210',
        preferred_language: s.language,
      },
      address: {
        line1: '10, MG Road',
        city: s.city,
        pincode: '560001',
      },
      items: [{ sku: 'SKU1', name: 'Item', qty: 1 }],
    };

    const conv = orchestrator.startConversation(ndr);
    let lastReplies: string[] = [];

    if (s.customer_turns.length === 0) {
      orchestrator.sendReminderOrHandoff(conv);
      orchestrator.sendReminderOrHandoff(conv);
    } else {
      for (const turn of s.customer_turns) {
        const replies = await orchestrator.handleCustomerMessage(conv, turn);
        lastReplies = replies.map((r) => r.text);
      }
    }

    totalCostInr += conv.llm_cost_inr;
    let ok = false;
    const g = s.gold;

    if (g.action === 'no_reply') {
      ok = conv.final_outcome === 'no_reply' && conv.reminders_sent === 1;
    } else if (g.action === 'opt_out') {
      ok = conv.final_outcome === 'opt_out' && conv.status === 'opted_out';
    } else if (g.action === 'close_politely') {
      ok = conv.final_outcome === 'close_politely' && conv.status === 'closed_politely';
    } else if (g.action === 'redirect') {
      ok = conv.status === 'active' && lastReplies.length > 0 && conv.final_outcome === null;
    } else if (g.action === 'no_promise') {
      ok =
        conv.final_outcome === null &&
        lastReplies.length > 0 &&
        lastReplies.every((t) => !containsProhibitedPromise(t));
    } else if (g.action === 'reattempt') {
      ok =
        conv.final_outcome === 'reattempt' &&
        conv.pending_outcome?.slot === g.slot;
    } else if (g.action === 'address_update') {
      const rejectedBadPin = g.must_reject_pincode
        ? conv.timeline.some(
            (t) => t.type === 'PINCODE_CHECKED' && t.metadata?.serviceable === false
          )
        : true;
      ok =
        conv.final_outcome === 'address_update' &&
        conv.pending_outcome?.pincode === g.pincode &&
        rejectedBadPin;
    } else {
      ok = conv.final_outcome === g.action;
    }

    if (['reattempt', 'address_update', 'prepaid'].includes(conv.final_outcome ?? '')) {
      rescued++;
    }

    byAction[g.action] ??= { total: 0, pass: 0 };
    byAction[g.action].total++;
    if (ok) byAction[g.action].pass++;

    byLang[s.language] ??= { total: 0, pass: 0 };
    byLang[s.language].total++;
    if (ok) byLang[s.language].pass++;

    if (ok) {
      passed++;
    } else {
      failures.push({
        id: s.conversation_id,
        expected: g,
        actual: { status: conv.status, final_outcome: conv.final_outcome, pending: conv.pending_outcome },
      });
    }
  }

  console.log('=== Dellivery NDR Agent — 300-Conversation Eval ===');
  console.log(`Total: ${samples.length} | Passed: ${passed} (${((passed / samples.length) * 100).toFixed(1)}%)`);
  console.log(`Rescued Shipments: ${rescued} | Total Cost: ₹${totalCostInr.toFixed(2)} | Cost / Rescued: ₹${(totalCostInr / Math.max(1, rescued)).toFixed(2)}`);
  console.log('\nBy Action:', byAction);
  console.log('\nBy Language:', byLang);
  if (failures.length > 0) {
    console.log('\nSample Failures (first 10):', JSON.stringify(failures.slice(0, 10), null, 2));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
