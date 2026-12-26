export interface PiiContext {
  name?: string;
  phone?: string;
  address?: string;
  pincode?: string;
  awb?: string;
}

/**
 * Masks PII (phone numbers, addresses, pincodes, emails, names, AWBs)
 * before sending any text to an external LLM or writing to logs.
 */
export function maskPII(text: string, ctx?: PiiContext): string {
  if (!text) return text;
  let masked = text;

  if (ctx?.phone) {
    const cleanPhone = ctx.phone.replace(/\D/g, '');
    if (cleanPhone.length >= 6) {
      masked = masked.split(ctx.phone).join('[PHONE]');
      masked = masked.split(cleanPhone).join('[PHONE]');
    }
  }
  if (ctx?.name && ctx.name.trim().length > 1) {
    const escaped = ctx.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    masked = masked.replace(new RegExp(escaped, 'gi'), '[NAME]');
  }
  if (ctx?.address && ctx.address.trim().length > 3) {
    const escaped = ctx.address.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    masked = masked.replace(new RegExp(escaped, 'gi'), '[ADDRESS]');
  }
  if (ctx?.pincode && /^\d{6}$/.test(ctx.pincode)) {
    masked = masked.replace(new RegExp(`\\b${ctx.pincode}\\b`, 'g'), '[PINCODE]');
  }
  if (ctx?.awb && ctx.awb.trim().length > 3) {
    masked = masked.split(ctx.awb).join('[AWB]');
  }

  // Generic regex fallbacks
  // Indian mobile numbers (+91 / 91 / 0 followed by 6-9xxxxxxxxx, or standalone 10-digit starting 6-9)
  masked = masked.replace(/(?:\+?91[\s-]?)?[6-9]\d{9}\b/g, '[PHONE]');
  // Emails
  masked = masked.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[EMAIL]');
  // 6-digit Indian pincodes
  masked = masked.replace(/\b[1-9]\d{5}\b/g, '[PINCODE]');
  // Common Indian address prefixes (Flat 302, ..., Plot 9, ..., B-17, ...)
  masked = masked.replace(
    /\b(?:Flat|House|H\.?\s*No\.?|Plot|Door|Room|Apt)\s*[#:\-]?\s*[A-Za-z0-9\-\/]+(?:,\s*[^,\n]{2,40}){1,3}/gi,
    '[ADDRESS]'
  );

  return masked;
}

const PROMISE_PATTERNS = [
  /\b(?:refund|cashback|discount|coupon|promo\s*code|free\s*delivery|waive\s*(?:off|fee)|%?\s*off)\b/i,
  /(?:रिफंड|छूट|कैशबैक|मुफ्त\s*डिलीवरी)/,
  /(?:தள்ளுபடி|பணம்\s*திரும்ப|இலவச\s*டெலிவரி)/,
];

/**
 * Checks whether an outbound message violates the brand safety rule
 * against promising refunds, discounts, or free delivery.
 */
export function containsProhibitedPromise(text: string): boolean {
  // Allow explicit refusals like "cannot offer a discount" / "no discount"
  const safeNegations =
    /\b(?:cannot|can't|unable to|do not|don't|no|not able to)\s+(?:offer|give|provide|promise)\s+(?:any\s+)?(?:refund|discount|cashback|free\s*delivery)/i;
  if (safeNegations.test(text)) {
    return false;
  }
  if (/(?:छूट|रिफंड|डिस्काउंट).{0,20}(?:नहीं|असमर्थ)|(?:नहीं|असमर्थ).{0,20}(?:छूट|रिफंड|डिस्काउंट)/.test(text)) {
    return false;
  }
  if (/(?:தள்ளுபடி|பணம்\s*திரும்ப).{0,20}(?:முடியாது|இல்லை)|(?:முடியாது|இல்லை).{0,20}(?:தள்ளுபடி|பணம்\s*திரும்ப)/.test(text)) {
    return false;
  }
  return PROMISE_PATTERNS.some((re) => re.test(text));
}

export function sanitizeOutboundMessage(text: string): string {
  if (!containsProhibitedPromise(text)) return text;
  return 'I cannot offer any discounts, refunds, or free delivery. Would you like to schedule a re-attempt or cancel the order?';
}
