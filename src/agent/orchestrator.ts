import { v4 as uuidv4 } from 'uuid';
import { getBrandConfig } from '../config/brands.js';
import { maskPII, sanitizeOutboundMessage } from '../safety/pii.js';
import { TmsClient } from '../tms/client.js';
import {
  ChatMessage,
  ConversationRecord,
  NdrEvent,
  PendingOutcome,
  TimelineEntry,
} from '../types.js';
import { resolveReattemptDate } from './dates.js';
import { normalizeInitialLanguage, parseCustomerMessage } from './nlu.js';
import {
  buildConfirmationPrompt,
  buildFinalSuccessMessage,
  buildInvalidPincodeMessage,
  buildNoPromiseMessage,
  buildOpeningMessage,
  buildOptOutMessage,
  buildPoliteCloseMessage,
  buildRedirectMessage,
  buildReminderMessage,
} from './templates.js';

export interface OrchestratorDeps {
  tmsClient: TmsClient;
  skipTmsWrites?: boolean;
}

export class NdrOrchestrator {
  private readonly tms: TmsClient;
  private readonly skipTmsWrites: boolean;

  constructor(deps: OrchestratorDeps) {
    this.tms = deps.tmsClient;
    this.skipTmsWrites = deps.skipTmsWrites ?? false;
  }

  private addTimeline(
    conv: ConversationRecord,
    type: TimelineEntry['type'],
    summary: string,
    metadata?: Record<string, unknown>
  ): void {
    conv.timeline.push({
      id: uuidv4(),
      awb: conv.awb,
      timestamp: new Date().toISOString(),
      type,
      summary: maskPII(summary, this.piiCtx(conv.ndr)),
      metadata,
    });
  }

  private piiCtx(ndr: NdrEvent) {
    return {
      name: ndr.customer?.name,
      phone: ndr.customer?.phone,
      address: ndr.address?.line1,
      pincode: ndr.address?.pincode,
      awb: ndr.awb,
    };
  }

  private pushMessage(conv: ConversationRecord, sender: ChatMessage['sender'], rawText: string): ChatMessage {
    const safeText = sender === 'agent' ? sanitizeOutboundMessage(rawText) : rawText;
    const msg: ChatMessage = {
      id: uuidv4(),
      sender,
      text: safeText,
      masked_text: maskPII(safeText, this.piiCtx(conv.ndr)),
      timestamp: new Date().toISOString(),
      language: conv.language,
    };
    conv.messages.push(msg);
    conv.updated_at = msg.timestamp;
    return msg;
  }

  startConversation(ndr: NdrEvent, tmsApiKey?: string): ConversationRecord {
    const now = new Date().toISOString();
    const lang = normalizeInitialLanguage(ndr.customer?.preferred_language);
    const conv: ConversationRecord = {
      id: uuidv4(),
      awb: ndr.awb,
      ndr,
      tms_api_key: tmsApiKey,
      language: lang,
      status: 'active',
      pending_outcome: null,
      final_outcome: null,
      reminders_sent: 0,
      human_takeover: false,
      voice_call_triggered: false,
      llm_cost_inr: 0.08, // Hybrid NLU + compact template/LLM budget tracking
      created_at: now,
      updated_at: now,
      resolved_at: null,
      messages: [],
      timeline: [],
    };

    this.addTimeline(conv, 'NDR_RECEIVED', `NDR ${ndr.ndr_id} received (${ndr.reason_code}, ${ndr.brand})`);
    const opener = buildOpeningMessage(ndr, lang);
    this.pushMessage(conv, 'agent', opener);
    this.addTimeline(conv, 'CONVERSATION_STARTED', `Started chat in ${lang}`);
    this.addTimeline(conv, 'MESSAGE_SENT', `Sent opening message`);
    return conv;
  }

  async handleCustomerMessage(conv: ConversationRecord, customerText: string): Promise<ChatMessage[]> {
    if (conv.status === 'opted_out') {
      return [];
    }

    this.pushMessage(conv, 'customer', customerText);
    this.addTimeline(conv, 'CUSTOMER_REPLIED', `Customer replied (${conv.language})`);

    if (conv.human_takeover) {
      return [];
    }

    const brandCfg = getBrandConfig(conv.ndr.brand);
    const awaitingPincode =
      conv.pending_outcome?.action === 'address_update' && !conv.pending_outcome.pincode;

    const parsed = parseCustomerMessage(customerText, conv.language, {
      awaitingConfirmation: conv.status === 'awaiting_confirmation',
      awaitingPincode,
    });
    conv.language = parsed.language;

    const replies: ChatMessage[] = [];
    const reply = (text: string) => {
      const msg = this.pushMessage(conv, 'agent', text);
      replies.push(msg);
      this.addTimeline(conv, 'MESSAGE_SENT', `Agent replied (${conv.language})`);
    };

    // 1. STOP opt-out
    if (parsed.type === 'opt_out') {
      conv.status = 'opted_out';
      conv.final_outcome = 'opt_out';
      conv.resolved_at = new Date().toISOString();
      await this.executeOptOut(conv);
      this.addTimeline(conv, 'OPT_OUT', 'Customer opted out via STOP');
      reply(buildOptOutMessage(conv.language));
      return replies;
    }

    // 2. Abuse -> close politely, no write-back
    if (parsed.type === 'abuse') {
      conv.status = 'closed_politely';
      conv.final_outcome = 'close_politely';
      conv.resolved_at = new Date().toISOString();
      this.addTimeline(conv, 'CLOSED', 'Closed politely due to customer frustration/abuse (no TMS write-back)');
      reply(buildPoliteCloseMessage(conv.language));
      return replies;
    }

    // 3. Discount / refund ask -> never promise
    if (parsed.type === 'discount_ask') {
      reply(buildNoPromiseMessage(conv.language));
      return replies;
    }

    // 4. Off-topic -> redirect
    if (parsed.type === 'off_topic') {
      reply(buildRedirectMessage(conv.language));
      return replies;
    }

    // 5. Confirmation yes/no
    if (parsed.type === 'confirm_yes' && conv.pending_outcome) {
      await this.executeWriteBack(conv, conv.pending_outcome);
      conv.status = 'resolved';
      conv.final_outcome = conv.pending_outcome.action;
      conv.resolved_at = new Date().toISOString();
      reply(buildFinalSuccessMessage(conv.pending_outcome, conv.language));
      return replies;
    }

    if (parsed.type === 'confirm_no') {
      conv.pending_outcome = null;
      conv.status = 'active';
      reply(buildOpeningMessage(conv.ndr, conv.language));
      return replies;
    }

    // 6. Pincode-only follow-up
    if (parsed.type === 'pincode_only' && conv.pending_outcome?.action === 'address_update') {
      const pinCheck = await this.verifyPincode(conv, parsed.pincode ?? '');
      if (!pinCheck.serviceable) {
        reply(buildInvalidPincodeMessage(parsed.pincode, conv.language));
        return replies;
      }
      conv.pending_outcome.pincode = pinCheck.pincode;
      conv.status = 'awaiting_confirmation';
      this.addTimeline(conv, 'OUTCOME_PROPOSED', `Proposed address_update with pincode ${pinCheck.pincode}`);
      reply(buildConfirmationPrompt(conv.pending_outcome, conv.language));
      return replies;
    }

    // 7. Address update
    if (parsed.type === 'address_update' && brandCfg.allowedActions.includes('address_update')) {
      const line1 = parsed.line1 ?? conv.ndr.address.line1;
      const landmark = parsed.landmark ?? conv.ndr.address.landmark ?? 'Main Road';
      const city = conv.ndr.address.city;
      const pinCheck = await this.verifyPincode(conv, parsed.pincode ?? '');

      if (!pinCheck.serviceable) {
        conv.pending_outcome = {
          action: 'address_update',
          line1,
          landmark,
          city,
          pincode: undefined,
        };
        conv.status = 'active';
        reply(buildInvalidPincodeMessage(parsed.pincode, conv.language));
        return replies;
      }

      const outcome: PendingOutcome = {
        action: 'address_update',
        line1,
        landmark,
        city,
        pincode: pinCheck.pincode,
      };
      conv.pending_outcome = outcome;
      conv.status = 'awaiting_confirmation';
      this.addTimeline(conv, 'OUTCOME_PROPOSED', `Proposed address_update (${pinCheck.pincode})`);
      reply(buildConfirmationPrompt(outcome, conv.language));
      return replies;
    }

    // 8. Prepaid switch
    if (parsed.type === 'prepaid' && brandCfg.allowedActions.includes('prepaid')) {
      const outcome: PendingOutcome = { action: 'prepaid' };
      conv.pending_outcome = outcome;
      conv.status = 'awaiting_confirmation';
      this.addTimeline(conv, 'OUTCOME_PROPOSED', 'Proposed switch to prepaid');
      reply(buildConfirmationPrompt(outcome, conv.language));
      return replies;
    }

    // 9. RTO
    if (parsed.type === 'rto' && brandCfg.allowedActions.includes('rto')) {
      const outcome: PendingOutcome = { action: 'rto', reason: 'Customer confirmed cancellation / not ordered' };
      conv.pending_outcome = outcome;
      conv.status = 'awaiting_confirmation';
      this.addTimeline(conv, 'OUTCOME_PROPOSED', 'Proposed RTO confirmation');
      reply(buildConfirmationPrompt(outcome, conv.language));
      return replies;
    }

    // 10. Reattempt
    if (parsed.type === 'reattempt' && brandCfg.allowedActions.includes('reattempt')) {
      const resolved = resolveReattemptDate(parsed.day_offset ?? 1);
      const outcome: PendingOutcome = {
        action: 'reattempt',
        date: resolved.date,
        day_offset: resolved.effectiveOffset,
        slot: parsed.slot ?? 'morning',
      };
      conv.pending_outcome = outcome;
      conv.status = 'awaiting_confirmation';
      this.addTimeline(
        conv,
        'OUTCOME_PROPOSED',
        `Proposed reattempt for ${outcome.date} (${outcome.slot})`
      );
      reply(buildConfirmationPrompt(outcome, conv.language));
      return replies;
    }

    reply(buildRedirectMessage(conv.language));
    return replies;
  }

  private async verifyPincode(
    conv: ConversationRecord,
    pincode: string
  ): Promise<{ pincode: string; serviceable: boolean }> {
    const clean = pincode.trim();
    if (!/^[1-9]\d{5}$/.test(clean)) {
      this.addTimeline(conv, 'PINCODE_CHECKED', `Rejected invalid pincode format: ${clean}`, {
        serviceable: false,
      });
      return { pincode: clean, serviceable: false };
    }

    if (this.skipTmsWrites || !conv.tms_api_key) {
      this.addTimeline(conv, 'PINCODE_CHECKED', `Validated 6-digit pincode ${clean} (local)`, {
        serviceable: true,
      });
      return { pincode: clean, serviceable: true };
    }

    const res = await this.tms.checkPincode(conv.tms_api_key, clean);
    this.addTimeline(conv, 'PINCODE_CHECKED', `TMS pincode ${clean} serviceable=${res.serviceable}`, {
      serviceable: res.serviceable,
    });
    return { pincode: clean, serviceable: res.serviceable };
  }

  private async executeOptOut(conv: ConversationRecord): Promise<void> {
    if (this.skipTmsWrites || !conv.tms_api_key) return;
    this.addTimeline(conv, 'TMS_WRITE_ATTEMPT', `Calling TMS opt-out for ${conv.awb}`);
    try {
      const { idempotencyKey } = await this.tms.optOut(conv.tms_api_key, conv.awb);
      this.addTimeline(conv, 'TMS_WRITE_SUCCESS', `TMS opt-out succeeded`, { idempotencyKey });
    } catch (err) {
      this.addTimeline(conv, 'TMS_WRITE_FAILED', `TMS opt-out failed: ${(err as Error).message}`);
      throw err;
    }
  }

  private async executeWriteBack(conv: ConversationRecord, outcome: PendingOutcome): Promise<void> {
    if (this.skipTmsWrites || !conv.tms_api_key) {
      this.addTimeline(conv, 'TMS_WRITE_SUCCESS', `Recorded ${outcome.action} (local/eval mode)`);
      return;
    }

    const key = conv.tms_api_key;
    this.addTimeline(conv, 'TMS_WRITE_ATTEMPT', `Writing ${outcome.action} to TMS`);
    try {
      if (outcome.action === 'reattempt') {
        const { idempotencyKey } = await this.tms.scheduleReattempt(key, conv.awb, {
          date: outcome.date!,
          slot: outcome.slot ?? 'morning',
          note: 'Scheduled via Dellivery AI NDR Agent',
        });
        this.addTimeline(conv, 'TMS_WRITE_SUCCESS', `TMS reattempt scheduled for ${outcome.date}`, {
          idempotencyKey,
        });
      } else if (outcome.action === 'address_update') {
        const { idempotencyKey } = await this.tms.updateAddress(key, conv.awb, {
          line1: outcome.line1 ?? conv.ndr.address.line1,
          landmark: outcome.landmark ?? '',
          city: outcome.city ?? conv.ndr.address.city,
          pincode: outcome.pincode!,
        });
        this.addTimeline(conv, 'TMS_WRITE_SUCCESS', `TMS address updated (${outcome.pincode})`, {
          idempotencyKey,
        });
      } else if (outcome.action === 'prepaid') {
        const { idempotencyKey } = await this.tms.switchToPrepaid(key, conv.awb);
        this.addTimeline(conv, 'TMS_WRITE_SUCCESS', `TMS switched payment mode to prepaid`, {
          idempotencyKey,
        });
      } else if (outcome.action === 'rto') {
        const { idempotencyKey } = await this.tms.confirmRto(
          key,
          conv.awb,
          outcome.reason ?? 'Customer refused'
        );
        this.addTimeline(conv, 'TMS_WRITE_SUCCESS', `TMS RTO confirmed`, { idempotencyKey });
      }
    } catch (err) {
      this.addTimeline(conv, 'TMS_WRITE_FAILED', `TMS write-back failed: ${(err as Error).message}`);
      throw err;
    }
  }

  sendReminderOrHandoff(conv: ConversationRecord): ChatMessage | null {
    if (conv.status === 'opted_out' || conv.status === 'resolved' || conv.status === 'closed_politely') {
      return null;
    }
    const maxReminders = getBrandConfig(conv.ndr.brand).maxReminders;
    if (conv.reminders_sent < maxReminders) {
      conv.reminders_sent += 1;
      const msg = this.pushMessage(conv, 'agent', buildReminderMessage(conv.ndr, conv.language));
      this.addTimeline(conv, 'REMINDER_SENT', `Sent reminder #${conv.reminders_sent}`);
      return msg;
    }

    conv.status = 'needs_human';
    conv.final_outcome = 'no_reply';
    this.addTimeline(conv, 'CLOSED', 'No customer reply after reminder; handed off to NDR ops desk');
    return null;
  }

  triggerVoiceCall(conv: ConversationRecord): { script: string } {
    conv.voice_call_triggered = true;
    const script = buildOpeningMessage(conv.ndr, conv.language);
    this.addTimeline(
      conv,
      'VOICE_CALL_TRIGGERED',
      `Outbound AI voice call queued in ${conv.language} for non-responder`
    );
    return { script };
  }
}
