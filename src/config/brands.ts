export type SupportedLanguage = 'en' | 'hinglish' | 'hi' | 'ta';
export type AllowedAction = 'reattempt' | 'address_update' | 'prepaid' | 'rto';

export interface BrandConfig {
  brand: string;
  tone: 'friendly' | 'professional' | 'youthful' | 'empathetic';
  allowedActions: AllowedAction[];
  languages: SupportedLanguage[];
  maxReminders: number;
  rtoLossInr: number;
}

export const DEFAULT_BRAND_CONFIG: BrandConfig = {
  brand: 'Default',
  tone: 'friendly',
  allowedActions: ['reattempt', 'address_update', 'prepaid', 'rto'],
  languages: ['en', 'hinglish', 'hi', 'ta'],
  maxReminders: 1,
  rtoLossInr: 175,
};

export const BRAND_CONFIGS: Record<string, BrandConfig> = {
  Wakefit: {
    brand: 'Wakefit',
    tone: 'professional',
    allowedActions: ['reattempt', 'address_update', 'prepaid', 'rto'],
    languages: ['en', 'hinglish', 'hi', 'ta'],
    maxReminders: 1,
    rtoLossInr: 200,
  },
  Plum: {
    brand: 'Plum',
    tone: 'friendly',
    allowedActions: ['reattempt', 'address_update', 'prepaid', 'rto'],
    languages: ['en', 'hinglish', 'hi', 'ta'],
    maxReminders: 1,
    rtoLossInr: 160,
  },
  boAt: {
    brand: 'boAt',
    tone: 'youthful',
    allowedActions: ['reattempt', 'address_update', 'prepaid', 'rto'],
    languages: ['en', 'hinglish', 'hi', 'ta'],
    maxReminders: 1,
    rtoLossInr: 175,
  },
  'Sugar Cosmetics': {
    brand: 'Sugar Cosmetics',
    tone: 'friendly',
    allowedActions: ['reattempt', 'address_update', 'prepaid', 'rto'],
    languages: ['en', 'hinglish', 'hi', 'ta'],
    maxReminders: 1,
    rtoLossInr: 165,
  },
  Mamaearth: {
    brand: 'Mamaearth',
    tone: 'empathetic',
    allowedActions: ['reattempt', 'address_update', 'prepaid', 'rto'],
    languages: ['en', 'hinglish', 'hi', 'ta'],
    maxReminders: 1,
    rtoLossInr: 160,
  },
  Bewakoof: {
    brand: 'Bewakoof',
    tone: 'youthful',
    allowedActions: ['reattempt', 'address_update', 'prepaid', 'rto'],
    languages: ['en', 'hinglish', 'hi', 'ta'],
    maxReminders: 1,
    rtoLossInr: 155,
  },
  'Lenskart Lite': {
    brand: 'Lenskart Lite',
    tone: 'professional',
    allowedActions: ['reattempt', 'address_update', 'prepaid', 'rto'],
    languages: ['en', 'hinglish', 'hi', 'ta'],
    maxReminders: 1,
    rtoLossInr: 185,
  },
  'Bombay Shaving Co': {
    brand: 'Bombay Shaving Co',
    tone: 'professional',
    allowedActions: ['reattempt', 'address_update', 'prepaid', 'rto'],
    languages: ['en', 'hinglish', 'hi', 'ta'],
    maxReminders: 1,
    rtoLossInr: 170,
  },
  Snitch: {
    brand: 'Snitch',
    tone: 'youthful',
    allowedActions: ['reattempt', 'address_update', 'prepaid', 'rto'],
    languages: ['en', 'hinglish', 'hi', 'ta'],
    maxReminders: 1,
    rtoLossInr: 175,
  },
  'The Souled Store': {
    brand: 'The Souled Store',
    tone: 'youthful',
    allowedActions: ['reattempt', 'address_update', 'prepaid', 'rto'],
    languages: ['en', 'hinglish', 'hi', 'ta'],
    maxReminders: 1,
    rtoLossInr: 170,
  },
};

export function getBrandConfig(brand?: string | null): BrandConfig {
  if (!brand) return DEFAULT_BRAND_CONFIG;
  return BRAND_CONFIGS[brand] ?? { ...DEFAULT_BRAND_CONFIG, brand };
}
