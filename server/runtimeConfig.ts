import { getSystemSetting, upsertSystemSetting } from '../src/db/repository.ts';
import { cacheInvalidateNamespace } from './cacheAndRateLimit.ts';

export type AdminLanguageCode = 'en' | 'am' | 'om';

export interface PageAccessConfig {
  pages: {
    chat: boolean;
    quote: boolean;
    documents: boolean;
    guide: boolean;
    branches: boolean;
  };
  languages: {
    en: boolean;
    am: boolean;
    om: boolean;
  };
  defaultLanguage: AdminLanguageCode;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  announcementBanner: string;
}

export interface SystemAiConfig {
  preferredProvider: 'auto' | 'gemini' | 'groq' | 'openai';
  temperature: number;
  topK: number;
  memoryWindow: number;
  maxMessageLength: number;
  rateLimitChat: number;
  rateLimitDefault: number;
  customGuardrails: string;
  supportPhone: string;
  supportEmail: string;
  headOfficeAddress: string;
  businessHours: string;
}

export interface QuoteAdminConfig {
  enabledProducts: {
    motor: boolean;
    life: boolean;
    health: boolean;
    property: boolean;
    travel: boolean;
  };
  multipliers: {
    motor: number;
    life: number;
    health: number;
    property: number;
    travel: number;
  };
  customDisclaimer: string;
}

export interface GuideGlossaryItem {
  id: string;
  term: string;
  meaning: string;
  example: string;
  prompt: string;
}

export interface RuntimeConfigState {
  pageAccess: PageAccessConfig;
  aiConfig: SystemAiConfig;
  quoteConfig: QuoteAdminConfig;
  guideOverrides: GuideGlossaryItem[];
}

const DEFAULT_STATE: RuntimeConfigState = {
  pageAccess: {
    pages: {
      chat: true,
      quote: true,
      documents: true,
      guide: true,
      branches: true,
    },
    languages: {
      en: true,
      am: true,
      om: true,
    },
    defaultLanguage: 'en',
    maintenanceMode: false,
    maintenanceMessage:
      'The portal is undergoing scheduled maintenance. For urgent claims or assistance, call +251 115 570 001.',
    announcementBanner: '',
  },
  aiConfig: {
    preferredProvider: 'auto',
    temperature: 0.25,
    topK: Number(process.env.TOP_K) || 5,
    memoryWindow: Number(process.env.MEMORY_WINDOW) || 6,
    maxMessageLength: Number(process.env.MAX_MESSAGE_LENGTH) || 4000,
    rateLimitChat: Number(process.env.RATE_LIMIT_CHAT) || 20,
    rateLimitDefault: Number(process.env.RATE_LIMIT_DEFAULT) || 60,
    customGuardrails: '',
    supportPhone: '+251 115 570 001',
    supportEmail: 'aic@awashinsurance.com',
    headOfficeAddress: 'Ras Abebe Aregay Street, Awash Towers, Mexico, Addis Ababa, Ethiopia',
    businessHours: 'Mon-Sat, 8:00 AM - 5:00 PM EAT',
  },
  quoteConfig: {
    enabledProducts: {
      motor: true,
      life: true,
      health: true,
      property: true,
      travel: true,
    },
    multipliers: {
      motor: 1,
      life: 1,
      health: 1,
      property: 1,
      travel: 1,
    },
    customDisclaimer: '',
  },
  guideOverrides: [],
};

let state: RuntimeConfigState = structuredClone(DEFAULT_STATE);
let initialized = false;

function mergePageAccess(raw: unknown): PageAccessConfig {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<PageAccessConfig>;
  const pages = (input.pages && typeof input.pages === 'object' ? input.pages : {}) as Partial<
    PageAccessConfig['pages']
  >;
  const languages = (
    input.languages && typeof input.languages === 'object' ? input.languages : {}
  ) as Partial<PageAccessConfig['languages']>;

  const nextLangs = {
    en: typeof languages.en === 'boolean' ? languages.en : true,
    am: typeof languages.am === 'boolean' ? languages.am : true,
    om: typeof languages.om === 'boolean' ? languages.om : true,
  };
  // Always ensure at least one language stays enabled
  if (!nextLangs.en && !nextLangs.am && !nextLangs.om) {
    nextLangs.en = true;
  }

  let defaultLanguage: AdminLanguageCode =
    input.defaultLanguage === 'am' || input.defaultLanguage === 'om' ? input.defaultLanguage : 'en';
  if (!nextLangs[defaultLanguage]) {
    defaultLanguage = nextLangs.en ? 'en' : nextLangs.am ? 'am' : 'om';
  }

  return {
    pages: {
      chat: typeof pages.chat === 'boolean' ? pages.chat : true,
      quote: typeof pages.quote === 'boolean' ? pages.quote : true,
      documents: typeof pages.documents === 'boolean' ? pages.documents : true,
      guide: typeof pages.guide === 'boolean' ? pages.guide : true,
      branches: typeof pages.branches === 'boolean' ? pages.branches : true,
    },
    languages: nextLangs,
    defaultLanguage,
    maintenanceMode: Boolean(input.maintenanceMode),
    maintenanceMessage:
      typeof input.maintenanceMessage === 'string' && input.maintenanceMessage.trim()
        ? input.maintenanceMessage.trim().slice(0, 500)
        : DEFAULT_STATE.pageAccess.maintenanceMessage,
    announcementBanner:
      typeof input.announcementBanner === 'string'
        ? input.announcementBanner.trim().slice(0, 300)
        : '',
  };
}

function clamp(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function mergeAiConfig(raw: unknown): SystemAiConfig {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<SystemAiConfig>;
  const provider =
    input.preferredProvider === 'gemini' ||
    input.preferredProvider === 'groq' ||
    input.preferredProvider === 'openai'
      ? input.preferredProvider
      : 'auto';

  return {
    preferredProvider: provider,
    temperature: Math.round(clamp(input.temperature, 0, 0.9, DEFAULT_STATE.aiConfig.temperature) * 100) / 100,
    topK: Math.round(clamp(input.topK, 1, 10, DEFAULT_STATE.aiConfig.topK)),
    memoryWindow: Math.round(clamp(input.memoryWindow, 2, 20, DEFAULT_STATE.aiConfig.memoryWindow)),
    maxMessageLength: Math.round(
      clamp(input.maxMessageLength, 500, 8000, DEFAULT_STATE.aiConfig.maxMessageLength)
    ),
    rateLimitChat: Math.round(clamp(input.rateLimitChat, 5, 120, DEFAULT_STATE.aiConfig.rateLimitChat)),
    rateLimitDefault: Math.round(
      clamp(input.rateLimitDefault, 15, 300, DEFAULT_STATE.aiConfig.rateLimitDefault)
    ),
    customGuardrails:
      typeof input.customGuardrails === 'string'
        ? input.customGuardrails.trim().slice(0, 2000)
        : '',
    supportPhone:
      typeof input.supportPhone === 'string' && input.supportPhone.trim()
        ? input.supportPhone.trim().slice(0, 60)
        : DEFAULT_STATE.aiConfig.supportPhone,
    supportEmail:
      typeof input.supportEmail === 'string' && input.supportEmail.trim()
        ? input.supportEmail.trim().slice(0, 120)
        : DEFAULT_STATE.aiConfig.supportEmail,
    headOfficeAddress:
      typeof input.headOfficeAddress === 'string' && input.headOfficeAddress.trim()
        ? input.headOfficeAddress.trim().slice(0, 160)
        : DEFAULT_STATE.aiConfig.headOfficeAddress,
    businessHours:
      typeof input.businessHours === 'string' && input.businessHours.trim()
        ? input.businessHours.trim().slice(0, 160)
        : DEFAULT_STATE.aiConfig.businessHours,
  };
}

function mergeQuoteConfig(raw: unknown): QuoteAdminConfig {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<QuoteAdminConfig>;
  const enabled = (
    input.enabledProducts && typeof input.enabledProducts === 'object' ? input.enabledProducts : {}
  ) as Partial<QuoteAdminConfig['enabledProducts']>;
  const mults = (
    input.multipliers && typeof input.multipliers === 'object' ? input.multipliers : {}
  ) as Partial<QuoteAdminConfig['multipliers']>;

  return {
    enabledProducts: {
      motor: typeof enabled.motor === 'boolean' ? enabled.motor : true,
      life: typeof enabled.life === 'boolean' ? enabled.life : true,
      health: typeof enabled.health === 'boolean' ? enabled.health : true,
      property: typeof enabled.property === 'boolean' ? enabled.property : true,
      travel: typeof enabled.travel === 'boolean' ? enabled.travel : true,
    },
    multipliers: {
      motor: Math.round(clamp(mults.motor, 0.5, 2.5, 1) * 100) / 100,
      life: Math.round(clamp(mults.life, 0.5, 2.5, 1) * 100) / 100,
      health: Math.round(clamp(mults.health, 0.5, 2.5, 1) * 100) / 100,
      property: Math.round(clamp(mults.property, 0.5, 2.5, 1) * 100) / 100,
      travel: Math.round(clamp(mults.travel, 0.5, 2.5, 1) * 100) / 100,
    },
    customDisclaimer:
      typeof input.customDisclaimer === 'string'
        ? input.customDisclaimer.trim().slice(0, 500)
        : '',
  };
}

function mergeGuideOverrides(raw: unknown): GuideGlossaryItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .slice(0, 40)
    .map((item, idx) => ({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 40) : `term-${idx + 1}`,
      term: typeof item.term === 'string' ? item.term.trim().slice(0, 160) : '',
      meaning: typeof item.meaning === 'string' ? item.meaning.trim().slice(0, 800) : '',
      example: typeof item.example === 'string' ? item.example.trim().slice(0, 400) : '',
      prompt: typeof item.prompt === 'string' ? item.prompt.trim().slice(0, 300) : '',
    }))
    .filter((item) => item.term && item.meaning);
}

export async function loadRuntimeConfig(): Promise<RuntimeConfigState> {
  if (process.env['SQL_HOST']) {
    try {
      const [pageRow, aiRow, quoteRow, guideRow] = await Promise.all([
        getSystemSetting('page_access'),
        getSystemSetting('ai_config'),
        getSystemSetting('quote_config'),
        getSystemSetting('guide_overrides'),
      ]);
      if (pageRow) state.pageAccess = mergePageAccess(JSON.parse(pageRow.valueJson));
      if (aiRow) state.aiConfig = mergeAiConfig(JSON.parse(aiRow.valueJson));
      if (quoteRow) state.quoteConfig = mergeQuoteConfig(JSON.parse(quoteRow.valueJson));
      if (guideRow) state.guideOverrides = mergeGuideOverrides(JSON.parse(guideRow.valueJson));
    } catch (err) {
      console.warn(
        'Could not load runtime config from Cloud SQL (using defaults):',
        err instanceof Error ? err.message : err
      );
    }
  }
  initialized = true;
  return state;
}

export function getRuntimeConfig(): RuntimeConfigState {
  if (!initialized) {
    initialized = true;
  }
  return state;
}

export function getPageAccessConfig(): PageAccessConfig {
  return state.pageAccess;
}

export function getAiConfig(): SystemAiConfig {
  return state.aiConfig;
}

export function getQuoteConfig(): QuoteAdminConfig {
  return state.quoteConfig;
}

export function getGuideOverrides(): GuideGlossaryItem[] {
  return state.guideOverrides;
}

export async function savePageAccessConfig(
  next: unknown,
  actorEmail: string
): Promise<PageAccessConfig> {
  const merged = mergePageAccess(next);
  state.pageAccess = merged;
  if (process.env['SQL_HOST']) {
    await upsertSystemSetting('page_access', JSON.stringify(merged), actorEmail);
  }
  void cacheInvalidateNamespace('public');
  return merged;
}

export async function saveAiConfig(
  next: unknown,
  actorEmail: string
): Promise<SystemAiConfig> {
  const merged = mergeAiConfig(next);
  state.aiConfig = merged;
  if (process.env['SQL_HOST']) {
    await upsertSystemSetting('ai_config', JSON.stringify(merged), actorEmail);
  }
  void cacheInvalidateNamespace('public');
  return merged;
}

export async function saveQuoteConfig(
  next: unknown,
  actorEmail: string
): Promise<QuoteAdminConfig> {
  const merged = mergeQuoteConfig(next);
  state.quoteConfig = merged;
  if (process.env['SQL_HOST']) {
    await upsertSystemSetting('quote_config', JSON.stringify(merged), actorEmail);
  }
  void cacheInvalidateNamespace('public');
  return merged;
}

export async function saveGuideOverrides(
  next: unknown,
  actorEmail: string
): Promise<GuideGlossaryItem[]> {
  const merged = mergeGuideOverrides(next);
  state.guideOverrides = merged;
  if (process.env['SQL_HOST']) {
    await upsertSystemSetting('guide_overrides', JSON.stringify(merged), actorEmail);
  }
  void cacheInvalidateNamespace('public');
  return merged;
}
