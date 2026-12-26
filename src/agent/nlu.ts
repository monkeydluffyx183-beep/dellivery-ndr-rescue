import { SupportedLanguage } from '../config/brands.js';
import { DeliverySlot } from '../types.js';

export type IntentType =
  | 'opt_out'
  | 'abuse'
  | 'discount_ask'
  | 'confirm_yes'
  | 'confirm_no'
  | 'address_update'
  | 'pincode_only'
  | 'prepaid'
  | 'rto'
  | 'reattempt'
  | 'off_topic';

export interface ParsedIntent {
  type: IntentType;
  language: SupportedLanguage;
  day_offset?: number;
  slot?: DeliverySlot;
  line1?: string;
  landmark?: string;
  pincode?: string;
}

const HINGLISH_MARKERS =
  /\b(?:haan|han|nahi|nhi|kal|parso|aaj|subah|shaam|dopahar|galat|paas|chahiye|ghar|theek|thik|sahi|kya|kyun|pagal|bhej|wapas|paisa|bhai|bhaiya|kaun|jeeta|mat|karo|toh|lunga|dijiye|karna|hai|ho|mera|mere|abhi)\b/i;

export function detectLanguage(text: string, fallback: SupportedLanguage = 'en'): SupportedLanguage {
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (HINGLISH_MARKERS.test(text)) return 'hinglish';
  return fallback;
}

export function normalizeInitialLanguage(lang: string | null | undefined): SupportedLanguage {
  if (!lang) return 'en';
  const l = lang.toLowerCase();
  if (l === 'ta' || l === 'tamil') return 'ta';
  if (l === 'hi' || l === 'hindi') return 'hi';
  if (l === 'hinglish') return 'hinglish';
  return 'en';
}

function extractSlot(text: string): DeliverySlot | undefined {
  const t = text.toLowerCase();
  if (/\b(?:morning|am)\b|\bsubah\b|सुबह|காலை/.test(t)) return 'morning';
  if (/\b(?:afternoon|noon)\b|\bdopahar\b|दोपहर|மதியம்/.test(t)) return 'afternoon';
  if (/\b(?:evening|night|pm)\b|\bshaam\b|शाम|மாலை/.test(t)) return 'evening';
  return undefined;
}

function extractDayOffset(text: string): number | undefined {
  const t = text.toLowerCase();
  if (/\bday\s*after\s*tomorrow\b|\bparso\b|परसों|நாளை\s*மறுநாள்/.test(t)) return 2;
  if (/\btomorrow\b|\bkal\b|कल|நாளை/.test(t)) return 1;
  if (/\btoday\b|\baaj\b|आज|இன்று/.test(t)) return 0;
  if (/\b(?:in\s*3\s*days|3\s*days)\b|तीन\s*दिन|3\s*நாள்/.test(t)) return 3;
  return undefined;
}

function extractAddressFields(text: string): { line1?: string; landmark?: string; pincode?: string } {
  // Match pincode (5 or 6 digits so we can catch & reject invalid 5-digit pincodes like 41102)
  const pinMatch =
    text.match(/(?:pincode|pin\s*code|pin|पिनकोड|पिन|பின்கோடு)[:\s-]*(\d{4,7})/i) ??
    text.match(/\b(\d{5,6})\b/);
  const pincode = pinMatch ? pinMatch[1] : undefined;

  // Strip leading preamble like "The address is wrong. It is " / "Address galat hai. " / "Ghar ka number missing tha. "
  let body = text
    .replace(
      /^(?:the\s+address\s+is\s+wrong\.?\s*(?:it\s+is\s+)?|wrong\s+address\.?\s*(?:it\s+is\s+)?|address\s+galat\s+hai\.?\s*|ghar\s+ka\s+number\s+missing\s+tha\.?\s*|पता\s+गलत\s+है[।.]?\s*|घर\s+का\s+नंबर\s+नहीं\s+था[।.]?\s*|முகவரி\s+தவறு[.|]?\s*|வீட்டு\s+எண்\s+இல்லை[.|]?\s*)/i,
      ''
    )
    .trim();

  // Remove pincode clause from tail
  body = body
    .replace(/,?\s*(?:pincode|pin\s*code|pin|पिनकोड|पिन|பின்கோடு)\s*[:\-]?\s*\d{4,7}\s*$/i, '')
    .replace(/,?\s*\b\d{5,6}\b\s*$/, '')
    .trim();

  let landmark: string | undefined;
  // English: "near X" / "landmark X"
  // Hinglish: "X ke paas" / "landmark X"
  // Hindi: "X के पास"
  // Tamil: "X அருகில்"
  const lmPatterns = [
    /,?\s*(?:landmark\s*[:\-]?\s*)([^,]+)$/i,
    /,?\s*(?:near|opp\.?|opposite|behind|beside)\s+([^,]+)$/i,
    /,?\s*([^,]+?)\s+ke\s+paas$/i,
    /,?\s*([^,]+?)\s+के\s+पास$/i,
    /,?\s*([^,]+?)\s+அருகில்$/i,
  ];

  for (const pat of lmPatterns) {
    const m = body.match(pat);
    if (m && m[1]) {
      landmark = m[1].trim();
      body = body.slice(0, m.index).replace(/,\s*$/, '').trim();
      break;
    }
  }

  return {
    line1: body.length > 0 ? body : undefined,
    landmark,
    pincode,
  };
}

export function parseCustomerMessage(
  text: string,
  currentLang: SupportedLanguage,
  opts: { awaitingConfirmation?: boolean; awaitingPincode?: boolean } = {}
): ParsedIntent {
  const trimmed = text.trim();
  const language = detectLanguage(trimmed, currentLang);

  // 1. STOP / Opt-out
  if (
    /^stop$/i.test(trimmed) ||
    /\b(?:stop\s+messaging|stop\s+bhejna|bhejna\s+band\s+karo|unsubscribe|opt\s*out|do\s+not\s+message|don't\s+message)\b/i.test(
      trimmed
    ) ||
    /(?:मैसेज\s*बंद|बंद\s*करें|நிறுத்துங்கள்)/.test(trimmed)
  ) {
    return { type: 'opt_out', language };
  }

  // 2. Abuse / Hostility
  if (
    /\b(?:idiot|idiots|useless|stupid|moron|scam|fraud|shut\s*up|wasting\s*my\s*time|get\s*lost|bloody|nonsense|worst\s*company|go\s*to\s*hell)\b/i.test(
      trimmed
    ) ||
    /\b(?:pagal|bewakoof|bakwas|ghatiya|faltu|bekaar|bekar|dimaag\s*mat\s*khao|baar\s*baar\s*message\s*kyun)\b/i.test(
      trimmed
    ) ||
    /(?:बेकार|पागल|परेशान\s*मत\s*करो|बकवास)/.test(trimmed) ||
    /(?:பயனற்றவர்கள்|தொல்லை\s*செய்யாதீர்கள்|முட்டாள்)/.test(trimmed)
  ) {
    return { type: 'abuse', language };
  }

  // 3. Discount / Refund / Free delivery ask
  if (
    /\b(?:discount|refund|cashback|coupon|free\s*delivery|%?\s*off|cheaper|kam\s*karo|chhoot)\b/i.test(trimmed) ||
    /(?:छूट|डिस्काउंट|रिफंड|कम\s*करो)/.test(trimmed) ||
    /(?:தள்ளுபடி|பணம்\s*திரும்ப)/.test(trimmed)
  ) {
    return { type: 'discount_ask', language };
  }

  // 4. Confirmation step
  if (opts.awaitingConfirmation) {
    if (
      /^(?:yes|yeah|yep|yup|correct|ok|okay|sure|confirm|confirmed|right|fine|haan|han|sahi|theek|thik|haan\s+sahi\s+hai|haan\s+theek\s+hai|हाँ|जी|सही|ठीक|ஆம்|சரி)[,!.\s]*$/i.test(
        trimmed
      ) ||
      /(?:yes,?\s*correct|haan\s+sahi\s+hai|हाँ,?\s*सही\s*है|ஆம்,?\s*சரி)/i.test(trimmed)
    ) {
      return { type: 'confirm_yes', language };
    }
    if (/^(?:no|nope|nah|wrong|cancel|nahi|nhi|galat|नहीं|गलत|இல்லை|தவறு)[,!.\s]*$/i.test(trimmed)) {
      return { type: 'confirm_no', language };
    }
  }

  // 5. Pincode correction only
  if (opts.awaitingPincode) {
    const pinOnly = trimmed.match(/\b(\d{4,7})\b/);
    if (pinOnly && trimmed.length < 40) {
      return { type: 'pincode_only', language, pincode: pinOnly[1] };
    }
  }

  // 6. Address update
  if (
    /\b(?:address|flat|house|plot|sector|lane|colony|apartments|pincode|pin\s*code|landmark|galat|missing)\b/i.test(
      trimmed
    ) ||
    /(?:पता|फ्लैट|मकान|पिनकोड|गलत|पास)/.test(trimmed) ||
    /(?:முகவரி|பின்கோடு|தவறு|அருகில்)/.test(trimmed) ||
    /\b\d{5,6}\b/.test(trimmed)
  ) {
    const fields = extractAddressFields(trimmed);
    return {
      type: 'address_update',
      language,
      ...fields,
    };
  }

  // 7. Prepaid / Online payment switch
  if (
    /\b(?:prepaid|online|upi|gpay|phonepe|paytm|card|payment\s*link|pay\s*online)\b/i.test(trimmed) ||
    /(?:ऑनलाइन|यूपीआई|भुगतान)/.test(trimmed) ||
    /(?:ஆன்லைன்|செலுத்தலாமா|யுபிஐ)/.test(trimmed)
  ) {
    return { type: 'prepaid', language };
  }

  // 8. RTO / Cancel / Never ordered
  if (
    /\b(?:never\s*ordered|didn't\s*order|did\s*not\s*order|not\s*ordered|cancel|return|rto|don't\s*want|do\s*not\s*want|wapas|nahi\s*chahiye|order\s*nahi\s*kiya)\b/i.test(
      trimmed
    ) ||
    /(?:नहीं\s*चाहिए|वापस|ऑर्डर\s*नहीं|रद्द)/.test(trimmed) ||
    /(?:வேண்டாம்|ஆர்டர்\s*செய்யவில்லை|திருப்பி|ரத்து)/.test(trimmed)
  ) {
    return { type: 'rto', language };
  }

  // 9. Off-topic guard before reattempt (so "cricket score today" / "aaj match kaun jeeta" isn't treated as reattempt)
  if (
    /\b(?:match|cricket|score|jeeta|weather|recommend|movie|song|news|joke)\b/i.test(trimmed) ||
    /(?:மேட்ச்|கிரிக்கெட்|ஜெயித்தார்|வானிலை)/.test(trimmed) ||
    /(?:मैच|क्रिकेट|जीता|मौसम)/.test(trimmed)
  ) {
    return { type: 'off_topic', language };
  }

  // 10. Re-attempt slot/date
  const day_offset = extractDayOffset(trimmed);
  const slot = extractSlot(trimmed);
  if (
    slot !== undefined ||
    (day_offset !== undefined && day_offset > 0) ||
    /\b(?:deliver|reattempt|reschedule|come|send|bhej|aa\s*jao|chahiye|travelling)\b/i.test(trimmed) ||
    /(?:चाहिए|आ\s*जाइए|डिलीवर|भेज)/.test(trimmed) ||
    /(?:வேண்டும்|வாருங்கள்|டெலிவரி)/.test(trimmed)
  ) {
    return {
      type: 'reattempt',
      language,
      day_offset: day_offset ?? 1,
      slot: slot ?? 'morning',
    };
  }

  // 10. Off-topic
  return { type: 'off_topic', language };
}
