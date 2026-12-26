import { SupportedLanguage } from './config/brands.js';

export type ReasonCode =
  | 'CUSTOMER_NOT_REACHABLE'
  | 'ADDRESS_ISSUE'
  | 'COD_NOT_READY'
  | 'CUSTOMER_REFUSED'
  | 'FUTURE_DELIVERY_REQUESTED';

export type DeliverySlot = 'morning' | 'afternoon' | 'evening';

export interface NdrCustomer {
  name: string;
  phone: string;
  preferred_language: string | null;
}

export interface NdrAddress {
  line1: string;
  landmark?: string;
  city: string;
  pincode: string;
}

export interface NdrItem {
  sku: string;
  name: string;
  qty: number;
}

export interface NdrEvent {
  ndr_id: string;
  awb: string;
  brand: string;
  reason_code: ReasonCode;
  courier_remark: string;
  attempt_no: number;
  attempted_at: string;
  payment_mode: 'COD' | 'PREPAID';
  cod_amount: number;
  customer: NdrCustomer;
  address: NdrAddress;
  items: NdrItem[];
  status?: 'open' | 'closed';
}

export type OutcomeAction =
  | 'reattempt'
  | 'address_update'
  | 'prepaid'
  | 'rto'
  | 'opt_out'
  | 'close_politely'
  | 'no_reply';

export interface PendingOutcome {
  action: 'reattempt' | 'address_update' | 'prepaid' | 'rto';
  date?: string; // YYYY-MM-DD (IST)
  day_offset?: number;
  slot?: DeliverySlot;
  line1?: string;
  landmark?: string;
  city?: string;
  pincode?: string;
  reason?: string;
}

export type ConversationStatus =
  | 'active'
  | 'awaiting_confirmation'
  | 'resolved'
  | 'opted_out'
  | 'closed_politely'
  | 'needs_human'
  | 'human_takeover';

export interface ChatMessage {
  id: string;
  sender: 'agent' | 'customer' | 'ops' | 'system';
  text: string;
  masked_text: string;
  timestamp: string;
  language?: SupportedLanguage;
}

export interface TimelineEntry {
  id: string;
  awb: string;
  timestamp: string;
  type:
    | 'NDR_RECEIVED'
    | 'CONVERSATION_STARTED'
    | 'MESSAGE_SENT'
    | 'CUSTOMER_REPLIED'
    | 'REMINDER_SENT'
    | 'PINCODE_CHECKED'
    | 'OUTCOME_PROPOSED'
    | 'TMS_WRITE_ATTEMPT'
    | 'TMS_WRITE_SUCCESS'
    | 'TMS_WRITE_FAILED'
    | 'OPT_OUT'
    | 'HUMAN_TAKEOVER'
    | 'OPS_MESSAGE_SENT'
    | 'VOICE_CALL_TRIGGERED'
    | 'CLOSED';
  summary: string;
  metadata?: Record<string, unknown>;
}

export interface ConversationRecord {
  id: string;
  awb: string;
  ndr: NdrEvent;
  tms_api_key?: string;
  language: SupportedLanguage;
  status: ConversationStatus;
  pending_outcome: PendingOutcome | null;
  final_outcome: OutcomeAction | null;
  reminders_sent: number;
  human_takeover: boolean;
  voice_call_triggered: boolean;
  llm_cost_inr: number;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  messages: ChatMessage[];
  timeline: TimelineEntry[];
}
