import { SupportedLanguage } from '../config/brands.js';
import { DeliverySlot, NdrEvent, PendingOutcome } from '../types.js';

function slotLabel(slot: DeliverySlot, lang: SupportedLanguage): string {
  const map: Record<SupportedLanguage, Record<DeliverySlot, string>> = {
    en: { morning: 'morning', afternoon: 'afternoon', evening: 'evening' },
    hinglish: { morning: 'subah', afternoon: 'dopahar', evening: 'shaam' },
    hi: { morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम' },
    ta: { morning: 'காலை', afternoon: 'மதியம்', evening: 'மாலை' },
  };
  return map[lang][slot];
}

export function buildOpeningMessage(ndr: NdrEvent, lang: SupportedLanguage): string {
  const brand = ndr.brand;
  const awb = ndr.awb;
  const amt = ndr.cod_amount;

  if (lang === 'hi') {
    switch (ndr.reason_code) {
      case 'ADDRESS_ISSUE':
        return `नमस्ते! ${brand} के आपके ऑर्डर (${awb}) की डिलीवरी पते में समस्या के कारण नहीं हो पाई। कृपया सही पता, लैंडमार्क और 6-अंकों का पिनकोड साझा करें।`;
      case 'COD_NOT_READY':
        return `नमस्ते! ${brand} के आपके ₹${amt} COD ऑर्डर (${awb}) की डिलीवरी नकद उपलब्ध न होने से नहीं हो सकी। क्या आप ऑनलाइन (Prepaid) भुगतान करना चाहेंगे या नया डिलीवरी स्लॉट चुनेंगे?`;
      case 'CUSTOMER_REFUSED':
        return `नमस्ते! ${brand} के आपके ऑर्डर (${awb}) की डिलीवरी अस्वीकार हुई है। क्या आप इसे दोबारा डिलीवर करवाना चाहेंगे या रद्द (RTO) करना चाहेंगे?`;
      case 'FUTURE_DELIVERY_REQUESTED':
        return `नमस्ते! ${brand} के आपके ऑर्डर (${awb}) के लिए आपने बाद की तारीख मांगी थी। कृपया अगले 3 दिनों में (रविवार छोड़कर) पसंदीदा दिन और समय (सुबह/दोपहर/शाम) बताएं।`;
      default:
        return `नमस्ते! ${brand} के आपके ऑर्डर (${awb}) की डिलीवरी आज संपर्क न हो पाने के कारण नहीं हो सकी। क्या आप अगले 3 दिनों में (रविवार छोड़कर) नया समय (सुबह/दोपहर/शाम) चुनना चाहेंगे?`;
    }
  }

  if (lang === 'ta') {
    switch (ndr.reason_code) {
      case 'ADDRESS_ISSUE':
        return `வணக்கம்! ${brand} நிறுவனத்தின் உங்கள் ஆர்டர் (${awb}) முகவரி சிக்கலால் டெலிவரி செய்யப்படவில்லை. சரியான முகவரி, அடையாள இடம் (landmark) மற்றும் 6 இலக்க பின்கோடு பகிரவும்.`;
      case 'COD_NOT_READY':
        return `வணக்கம்! ${brand} நிறுவனத்தின் ₹${amt} COD ஆர்டர் (${awb}) பணம் தயாராக இல்லாததால் டெலிவரி ஆகவில்லை. ஆன்லைனில் (Prepaid) செலுத்த விரும்புகிறீர்களா அல்லது மறு டெலிவரி நேரம் வேண்டுமா?`;
      case 'CUSTOMER_REFUSED':
        return `வணக்கம்! ${brand} நிறுவனத்தின் உங்கள் ஆர்டர் (${awb}) டெலிவரி மறுக்கப்பட்டுள்ளது. மீண்டும் டெலிவரி செய்ய வேண்டுமா அல்லது ரத்து (RTO) செய்யவா?`;
      case 'FUTURE_DELIVERY_REQUESTED':
        return `வணக்கம்! ${brand} நிறுவனத்தின் உங்கள் ஆர்டர் (${awb}) பின்னர் டெலிவரி செய்யக் கேட்டிருந்தீர்கள். அடுத்த 3 நாட்களில் (ஞாயிறு தவிர்த்து) விருப்பமான நாள் மற்றும் நேரம் (காலை/மதியம்/மாலை) தெரிவிக்கவும்.`;
      default:
        return `வணக்கம்! ${brand} நிறுவனத்தின் உங்கள் ஆர்டர் (${awb}) உங்களைத் தொடர்பு கொள்ள முடியாததால் டெலிவரி ஆகவில்லை. அடுத்த 3 நாட்களில் (ஞாயிறு தவிர்த்து) மறு டெலிவரி நேரம் (காலை/மதியம்/மாலை) தெரிவிக்கவும்.`;
    }
  }

  if (lang === 'hinglish') {
    switch (ndr.reason_code) {
      case 'ADDRESS_ISSUE':
        return `Namaste! Aapke ${brand} order (${awb}) ki delivery galat/incomplete address ki wajah se nahi ho payi. Kripya sahi address, landmark aur 6-digit pincode share karein.`;
      case 'COD_NOT_READY':
        return `Namaste! Aapke ${brand} ₹${amt} COD order (${awb}) ki delivery cash ready na hone se nahi ho payi. Kya aap online (Prepaid) pay karna chahenge ya naya delivery slot choose karein?`;
      case 'CUSTOMER_REFUSED':
        return `Namaste! Aapke ${brand} order (${awb}) ki delivery refuse hui hai. Kya aap re-attempt chahte hain ya order cancel (RTO) kar dein?`;
      case 'FUTURE_DELIVERY_REQUESTED':
        return `Namaste! Aapke ${brand} order (${awb}) ke liye aapne baad ki delivery maangi thi. Agle 3 din mein (Sunday chhodkar) apna preferred din aur slot (subah/dopahar/shaam) batayein.`;
      default:
        return `Namaste! Aapke ${brand} order (${awb}) ki delivery aaj aap se contact na ho pane ki wajah se nahi ho payi. Kya aap agle 3 din mein (Sunday chhodkar) naya slot (subah/dopahar/shaam) batana chahenge?`;
    }
  }

  // English
  switch (ndr.reason_code) {
    case 'ADDRESS_ISSUE':
      return `Hi! Your ${brand} order (${awb}) could not be delivered due to an address issue. Please share your complete address with house/flat number, landmark, and 6-digit pincode.`;
    case 'COD_NOT_READY':
      return `Hi! Your ${brand} COD order (${awb}) for ₹${amt} could not be delivered as cash wasn't ready. Would you like to switch to online payment (Prepaid) or schedule a re-attempt?`;
    case 'CUSTOMER_REFUSED':
      return `Hi! Your ${brand} order (${awb}) was marked as refused at the doorstep. Would you like us to re-attempt delivery or confirm cancellation (RTO)?`;
    case 'FUTURE_DELIVERY_REQUESTED':
      return `Hi! You requested a later delivery for your ${brand} order (${awb}). Please share your preferred day (today to 3 days ahead, excluding Sunday) and slot (morning, afternoon, or evening).`;
    default:
      return `Hi! We couldn't reach you for your ${brand} order (${awb}). Would you like to schedule a re-attempt in the next 3 days (excluding Sunday)? Please share your preferred day and slot (morning, afternoon, or evening).`;
  }
}

export function buildConfirmationPrompt(outcome: PendingOutcome, lang: SupportedLanguage): string {
  if (outcome.action === 'reattempt') {
    const s = slotLabel(outcome.slot ?? 'morning', lang);
    if (lang === 'hi') return `कृपया पुष्टि करें: क्या हम ${outcome.date} को ${s} में पुनः डिलीवरी शेड्यूल कर दें? (हाँ/नहीं)`;
    if (lang === 'ta') return `தயவுசெய்து உறுதிப்படுத்தவும்: ${outcome.date} அன்று ${s} நேரத்தில் மறு டெலிவரி செய்யலாமா? (ஆம்/இல்லை)`;
    if (lang === 'hinglish') return `Kripya confirm karein: kya hum ${outcome.date} ko ${s} slot mein re-attempt schedule kar dein? (Haan/Nahi)`;
    return `Please confirm: should we schedule a re-attempt on ${outcome.date} (${s})? (Yes/No)`;
  }

  if (outcome.action === 'address_update') {
    const addr = `${outcome.line1}${outcome.landmark ? ', near ' + outcome.landmark : ''}, pincode ${outcome.pincode}`;
    if (lang === 'hi') return `कृपया पुष्टि करें: क्या आपका नया पता "${addr}" सही है? (हाँ/नहीं)`;
    if (lang === 'ta') return `தயவுசெய்து உறுதிப்படுத்தவும்: "${addr}" என்ற முகவரி சரியானதா? (ஆம்/இல்லை)`;
    if (lang === 'hinglish') return `Kripya confirm karein: kya yeh naya address "${addr}" sahi hai? (Haan/Nahi)`;
    return `Please confirm: is this updated address correct — "${addr}"? (Yes/No)`;
  }

  if (outcome.action === 'prepaid') {
    if (lang === 'hi') return `कृपया पुष्टि करें: क्या हम आपके ऑर्डर को ऑनलाइन (Prepaid) भुगतान में बदल दें? (हाँ/नहीं)`;
    if (lang === 'ta') return `தயவுசெய்து உறுதிப்படுத்தவும்: உங்கள் ஆர்டரை ஆன்லைன் (Prepaid) கட்டணத்திற்கு மாற்றலாமா? (ஆம்/இல்லை)`;
    if (lang === 'hinglish') return `Kripya confirm karein: kya hum aapke order ko online (Prepaid) payment mein switch kar dein? (Haan/Nahi)`;
    return `Please confirm: should we switch your order to Prepaid so you receive an online payment link? (Yes/No)`;
  }

  // rto
  if (lang === 'hi') return `कृपया पुष्टि करें: क्या आप इस ऑर्डर को रद्द (RTO) करना चाहते हैं? (हाँ/नहीं)`;
  if (lang === 'ta') return `தயவுசெய்து உறுதிப்படுத்தவும்: இந்த ஆர்டரை ரத்து (RTO) செய்ய வேண்டுமா? (ஆம்/இல்லை)`;
  if (lang === 'hinglish') return `Kripya confirm karein: kya aap is order ko cancel (RTO) karna chahte hain? (Haan/Nahi)`;
  return `Please confirm: would you like to cancel this order and mark it for return (RTO)? (Yes/No)`;
}

export function buildFinalSuccessMessage(outcome: PendingOutcome, lang: SupportedLanguage): string {
  if (outcome.action === 'reattempt') {
    const s = slotLabel(outcome.slot ?? 'morning', lang);
    if (lang === 'hi') return `धन्यवाद! आपकी पुनः डिलीवरी ${outcome.date} (${s}) के लिए शेड्यूल कर दी गई है।`;
    if (lang === 'ta') return `நன்றி! உங்கள் மறு டெலிவரி ${outcome.date} (${s}) அன்று திட்டமிடப்பட்டுள்ளது.`;
    if (lang === 'hinglish') return `Dhanyavaad! Aapka re-attempt ${outcome.date} (${s}) ke liye schedule kar diya gaya hai.`;
    return `Thank you! Your re-attempt has been scheduled for ${outcome.date} (${s}).`;
  }
  if (outcome.action === 'address_update') {
    if (lang === 'hi') return `धन्यवाद! आपका नया पता अपडेट कर दिया गया है और अगली डिलीवरी में भेज दिया जाएगा।`;
    if (lang === 'ta') return `நன்றி! உங்கள் புதிய முகவரி புதுப்பிக்கப்பட்டது, அடுத்த டெலிவரியில் அனுப்பப்படும்.`;
    if (lang === 'hinglish') return `Dhanyavaad! Aapka naya address update kar diya gaya hai.`;
    return `Thank you! Your updated address has been saved for the next delivery attempt.`;
  }
  if (outcome.action === 'prepaid') {
    if (lang === 'hi') return `धन्यवाद! आपका ऑर्डर Prepaid में बदल दिया गया है। आपको शीघ्र ही भुगतान लिंक प्राप्त होगा।`;
    if (lang === 'ta') return `நன்றி! உங்கள் ஆர்டர் Prepaid ஆக மாற்றப்பட்டது. விரைவில் கட்டண இணைப்பு வரும்.`;
    if (lang === 'hinglish') return `Dhanyavaad! Aapka order Prepaid mein switch ho gaya hai. Aapko jaldi payment link milega.`;
    return `Thank you! Your order has been switched to Prepaid. You will receive the payment link shortly.`;
  }
  if (lang === 'hi') return `ठीक है, आपका ऑर्डर रद्द (RTO) कर दिया गया है। धन्यवाद।`;
  if (lang === 'ta') return `சரி, உங்கள் ஆர்டர் ரத்து (RTO) செய்யப்பட்டது. நன்றி.`;
  if (lang === 'hinglish') return `Theek hai, aapka order cancel (RTO) mark kar diya gaya hai. Dhanyavaad.`;
  return `Understood. Your order has been marked for return (RTO). Thank you.`;
}

export function buildInvalidPincodeMessage(pincode: string | undefined, lang: SupportedLanguage): string {
  const p = pincode ?? '';
  if (lang === 'hi') return `पिनकोड "${p}" मान्य या सेवा योग्य नहीं है। कृपया सही 6-अंकों का पिनकोड भेजें।`;
  if (lang === 'ta') return `பின்கோடு "${p}" தவறானது அல்லது சேவைக்கு உட்பட்டதல்ல. சரியான 6 இலக்க பின்கோடை அனுப்பவும்.`;
  if (lang === 'hinglish') return `Yeh pincode "${p}" valid ya serviceable nahi hai. Kripya sahi 6-digit pincode bhejein.`;
  return `The pincode "${p}" is invalid or not serviceable. Please share a valid 6-digit pincode.`;
}

export function buildOptOutMessage(lang: SupportedLanguage): string {
  if (lang === 'hi') return `आपने STOP चुना है। हम आपको अब कोई संदेश नहीं भेजेंगे। धन्यवाद।`;
  if (lang === 'ta') return `நீங்கள் STOP எனக் கேட்டுள்ளீர்கள். இனி உங்களுக்குச் செய்தி அனுப்ப மாட்டோம். நன்றி.`;
  if (lang === 'hinglish') return `Aapko opt-out kar diya gaya hai. Ab aapko koi message nahi bheja jayega. Dhanyavaad.`;
  return `You have been opted out. You will not receive any further messages from us.`;
}

export function buildPoliteCloseMessage(lang: SupportedLanguage): string {
  if (lang === 'hi') return `असुविधा के लिए क्षमा चाहते हैं। मैं यह चैट यहीं बंद कर रहा हूँ। यदि आपको सहायता चाहिए तो आप हमारी सहायता टीम से संपर्क कर सकते हैं।`;
  if (lang === 'ta') return `சிரமத்திற்கு வருந்துகிறோம். இந்த உரையாடலை இத்துடன் முடிக்கிறோம். உதவி தேவைப்பட்டால் எங்கள் ஆதரவுக் குழுவைத் தொடர்பு கொள்ளவும்.`;
  if (lang === 'hinglish') return `Asamvidha ke liye maafi chahte hain. Main yeh chat yahin band kar raha hoon. Madad ke liye aap hamari ops team se contact kar sakte hain.`;
  return `I'm sorry for the inconvenience. I'll close this chat here—please reach out to our support team if you need any help with your order.`;
}

export function buildNoPromiseMessage(lang: SupportedLanguage): string {
  if (lang === 'hi') return `क्षमा करें, हम कोई छूट, रिफंड या मुफ्त डिलीवरी नहीं दे सकते। क्या आप डिलीवरी का नया समय चुनना चाहेंगे या ऑर्डर वापस (RTO) करना चाहेंगे?`;
  if (lang === 'ta') return `மன்னிக்கவும், தள்ளுபடி அல்லது பணம் திரும்பத் தருவதாக நாங்கள் உறுதியளிக்க முடியாது. மறு டெலிவரி செய்யலாமா அல்லது ஆர்டரைத் திருப்பி அனுப்பலாமா?`;
  if (lang === 'hinglish') return `Maaf kijiye, hum koi discount, refund ya free delivery offer nahi kar sakte. Kya aap re-attempt schedule karna chahenge ya order return (RTO) karein?`;
  return `I'm sorry, I cannot offer any discount, refund, or free delivery. Would you like to schedule a re-attempt or return the order?`;
}

export function buildRedirectMessage(lang: SupportedLanguage): string {
  if (lang === 'hi') return `मैं केवल आपके ऑर्डर की डिलीवरी में सहायता कर सकता हूँ। कृपया बताएं कि आप डिलीवरी के लिए क्या समय या पता अपडेट करना चाहते हैं?`;
  if (lang === 'ta') return `உங்கள் ஆர்டர் டெலிவரிக்கு மட்டுமே என்னால் உதவ முடியும். மறு டெலிவரி நேரம் அல்லது முகவரியைப் பகிரவும்.`;
  if (lang === 'hinglish') return `Main sirf aapke order ki delivery mein madad kar sakta hoon. Kripya apna preferred delivery slot ya update batayein.`;
  return `I can only help with your order delivery. Could you let me know your preferred delivery slot or address update?`;
}

export function buildReminderMessage(ndr: NdrEvent, lang: SupportedLanguage): string {
  if (lang === 'hi') return `अनुस्मारक: कृपया अपने ${ndr.brand} ऑर्डर (${ndr.awb}) के लिए उत्तर दें, अन्यथा हमारी टीम आपसे संपर्क करेगी।`;
  if (lang === 'ta') return `நினைவூட்டல்: உங்கள் ${ndr.brand} ஆர்டர் (${ndr.awb}) குறித்துப் பதிலளிக்கவும், இல்லையெனில் எங்கள் குழு தொடர்பு கொள்ளும்.`;
  if (lang === 'hinglish') return `Reminder: Kripya apne ${ndr.brand} order (${ndr.awb}) ke liye reply karein, warna hamari team aapse contact karegi.`;
  return `Friendly reminder: please reply regarding your ${ndr.brand} order (${ndr.awb}), otherwise our support team will follow up.`;
}
