import fs from 'node:fs';
import path from 'node:path';
import { getSystemSetting, upsertSystemSetting } from '../src/db/repository.ts';
import { cacheInvalidateNamespace } from './cacheAndRateLimit.ts';

export type BranchCategory = 'addisababa' | 'regional' | 'contact';

export interface BranchRecord {
  id: string;
  category: BranchCategory | string;
  name: string;
  location: string;
  manager: string;
  phones: string[];
  emails: string[];
  lat?: number | null;
  lng?: number | null;
  placeId?: string;
  formattedAddress?: string;
}

export interface HeadOfficeRecord {
  name: string;
  address: string;
  phones: string[];
  emails: string[];
  lat?: number | null;
  lng?: number | null;
  placeId?: string;
  formattedAddress?: string;
}

export interface BranchDirectoryData {
  sourceUrl: string;
  headOffice: HeadOfficeRecord;
  branches: BranchRecord[];
}

const AMHARIC_OROMO_BRANCH_ALIASES: Array<[RegExp, string]> = [
  [/ቦሌ/i, 'bole'],
  [/መርካቶ/i, 'markato merkato'],
  [/አዳማ|adaamaa|ናዝሬት/i, 'adama'],
  [/ሃዋሳ|ሀዋሳ|hawaasa/i, 'hawassa awassa'],
  [/ባህር\s*ዳር|ባሕር\s*ዳር|baahir\s*daar/i, 'bahir dar'],
  [/ጅማ|jimmaa/i, 'jimma'],
  [/መቀሌ|መቐለ|maqalee/i, 'mekelle mekele'],
  [/ድሬ\s*ዳዋ|ድሬዳዋ|dirre\s*dhawaa/i, 'dire dawa'],
  [/ሻሸመኔ|shaashamannee/i, 'shashamene shashemene'],
  [/ጎንደር|gondor/i, 'gondar'],
  [/ደሴ/i, 'dessie'],
  [/ነቀምት|naqamtee/i, 'nekemte nekemt'],
  [/ቢሾፍቱ|ደብረ\s*ዘይት|bishooftuu/i, 'bishoftu'],
  [/አሰላ|asallaa/i, 'asella'],
  [/ወላይታ|ሶዶ|wolaytaa/i, 'wolaita sodo'],
  [/አርባ\s*ምንጭ|arbaa\s*minch/i, 'arba minch'],
  [/ሆሳዕና|ሆሳእና|hoosaanaa/i, 'hossana hosanna'],
  [/ጂግጂጋ|ጅግጅጋ|jigjigaa/i, 'jigjiga jijiga'],
  [/ሀረር|ሐረር|harar/i, 'harar'],
  [/ደብረ\s*ብርሃን/i, 'debre birhan'],
  [/ደብረ\s*ማርቆስ/i, 'debre markos'],
  [/ሰመራ|semeraa/i, 'semera'],
  [/አሶሳ|asoosaa/i, 'asosa assosa'],
  [/ጋምቤላ|gambeellaa/i, 'gambella'],
  [/አምቦ|amboo/i, 'ambo'],
  [/ዲላ|diillaa/i, 'dilla'],
  [/ሮቤ|roobee|ባሌ/i, 'robe bale'],
  [/አራት\s*ኪሎ|4\s*kilo/i, 'arat kilo'],
  [/ስድስት\s*ኪሎ|6\s*kilo/i, 'sidist kilo'],
  [/መገናኛ/i, 'megenagna'],
  [/ካዛንቺስ/i, 'kazanchis kasanchis'],
  [/ቃሊቲ/i, 'kaliti kality'],
  [/ጎፋ/i, 'gofa'],
  [/ፒያሳ/i, 'piassa piazza'],
  [/ቂርቆስ/i, 'kirkos'],
  [/ተክለ\s*ሃይማኖት|ተክለሃይማኖት/i, 'teklehaimanot'],
  [/ሳሪስ/i, 'saris'],
  [/ለቡ/i, 'lebu'],
  [/ጀሞ/i, 'jemo'],
  [/ገርጂ/i, 'gerji'],
  [/ወሎ\s*ሰፈር/i, 'wollo sefer'],
  [/ንፋስ\s*ስልክ/i, 'nifas silk nefas'],
  [/ሀያሁለት|22/i, 'hayahulet'],
  [/ፊንፊኔ|finfinnee/i, 'finfinnee addis ababa'],
  [/አዲስ\s*አበባ|finfinnee/i, 'addisababa addis ababa'],
  [/ክልል|naannoo|regional/i, 'regional'],
  [/ዋና\s*መስሪያ\s*ቤት|ዋና\s*መሥሪያ\s*ቤት|waajjira\s*muummee/i, 'head office awash towers ras abebe aregay'],
];

const GENERAL_BRANCH_KEYWORDS =
  /\b(branch|branches|office|offices|location|locations|where|address|manager|managers|director|contact|phone|tel|telephone|email|head office|headquarters|tower|towers|contact office)\b|ቅርንጫፍ|ቅርንጫፎች|አድራሻ|ስልክ|መሥሪያ\s*ቤት|መስሪያ\s*ቤት|ኃላፊ|ማናጀር|የት\s*ይገኛሉ|damee|dameewwan|teessoo|bilbila|waajjira|hogganaa|itti\s*gaafatamaa|eessatti\s*argamu/i;

const DEFAULT_HEAD_OFFICE: HeadOfficeRecord = {
  name: 'Awash Insurance S.C. Head Office',
  address: 'Ras Abebe Aregay Street, Awash Towers, Addis Ababa, Ethiopia',
  phones: ['+251 115 57 00 01', '9696'],
  emails: ['aic@awashinsurance.com', 'aic@ethionet.com'],
};

let cachedDirectory: BranchDirectoryData = {
  sourceUrl: 'https://awashinsurance.com/contact-us/',
  headOffice: { ...DEFAULT_HEAD_OFFICE },
  branches: [],
};

let knownBranchNameTokens = new Set<string>();
let activeDataDir = path.join(process.cwd(), 'data');

function cleanStringList(raw: unknown, maxItems = 12, maxLen = 120): string[] {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[\n,;]+/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, maxLen);
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

function normalizeCoordinates(latRaw: unknown, lngRaw: unknown): { lat: number; lng: number } | null {
  if (latRaw === null || latRaw === undefined || latRaw === '' || lngRaw === null || lngRaw === undefined || lngRaw === '') {
    return null;
  }
  const lat = Number(latRaw);
  const lng = Number(lngRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return {
    lat: Math.round(lat * 1_000_000) / 1_000_000,
    lng: Math.round(lng * 1_000_000) / 1_000_000,
  };
}

function normalizeCategory(raw: unknown): BranchCategory {
  if (raw === 'regional' || raw === 'contact') return raw;
  return 'addisababa';
}

function sanitizeHeadOffice(raw: unknown): HeadOfficeRecord {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<HeadOfficeRecord>;
  const coords = normalizeCoordinates(input.lat, input.lng);
  const next: HeadOfficeRecord = {
    name:
      typeof input.name === 'string' && input.name.trim()
        ? input.name.trim().slice(0, 160)
        : DEFAULT_HEAD_OFFICE.name,
    address:
      typeof input.address === 'string' && input.address.trim()
        ? input.address.trim().slice(0, 300)
        : DEFAULT_HEAD_OFFICE.address,
    phones: cleanStringList(input.phones, 8, 50),
    emails: cleanStringList(input.emails, 6, 120),
  };
  if (next.phones.length === 0) next.phones = [...DEFAULT_HEAD_OFFICE.phones];
  if (next.emails.length === 0) next.emails = [...DEFAULT_HEAD_OFFICE.emails];
  if (coords) {
    next.lat = coords.lat;
    next.lng = coords.lng;
  }
  if (typeof input.placeId === 'string' && input.placeId.trim()) {
    next.placeId = input.placeId.trim().slice(0, 160);
  }
  if (typeof input.formattedAddress === 'string' && input.formattedAddress.trim()) {
    next.formattedAddress = input.formattedAddress.trim().slice(0, 300);
  }
  return next;
}

function sanitizeBranchRecord(raw: unknown, fallbackId?: string): BranchRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const input = raw as Partial<BranchRecord>;
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 160) : '';
  if (!name) return null;

  const rawId = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : fallbackId || '';
  const id =
    rawId
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 100) || `branch-${Date.now()}`;

  const coords = normalizeCoordinates(input.lat, input.lng);
  const record: BranchRecord = {
    id,
    category: normalizeCategory(input.category),
    name,
    location: typeof input.location === 'string' ? input.location.trim().slice(0, 300) : '',
    manager: typeof input.manager === 'string' ? input.manager.trim().slice(0, 140) : '',
    phones: cleanStringList(input.phones, 10, 50),
    emails: cleanStringList(input.emails, 6, 120),
  };

  if (coords) {
    record.lat = coords.lat;
    record.lng = coords.lng;
  }
  if (typeof input.placeId === 'string' && input.placeId.trim()) {
    record.placeId = input.placeId.trim().slice(0, 160);
  }
  if (typeof input.formattedAddress === 'string' && input.formattedAddress.trim()) {
    record.formattedAddress = input.formattedAddress.trim().slice(0, 300);
  }
  return record;
}

const BRANCH_GENERIC_STOPWORDS = new Set<string>([
  'branch',
  'branches',
  'main',
  'office',
  'offices',
  'contact',
  'building',
  'bldg',
  'floor',
  'road',
  'street',
  'avenue',
  'square',
  'subcity',
  'city',
  'town',
  'area',
  'zone',
  'woreda',
  'kebele',
  'near',
  'around',
  'opposite',
  'front',
  'infront',
  'behind',
  'next',
  'beside',
  'side',
  'edge',
  'upper',
  'lower',
  'ground',
  'first',
  'second',
  'third',
  'fourth',
  'premium',
  'grand',
  'life',
  'health',
  'takaful',
  'salaam',
  'addis',
  'ababa',
  'abeba',
  'ethiopia',
  'awash',
  'insurance',
  'smart',
  'company',
  'tower',
  'towers',
  'mall',
  'plaza',
  'center',
  'centre',
  'complex',
  'real',
  'estate',
  'hotel',
  'cafe',
  'restaurant',
  'bank',
  'church',
  'hospital',
  'school',
  'market',
  'taxi',
  'terminal',
  'station',
  'cinema',
  'house',
  'shop',
  'hall',
  'gate',
  'site',
  'park',
  'selam',
  'united',
  'commercial',
  'head',
  'headquarters',
  'new',
  'old',
  'east',
  'west',
  'north',
  'south',
]);

const QUERY_STOPWORDS = new Set<string>([
  ...BRANCH_GENERIC_STOPWORDS,
  'location',
  'locations',
  'address',
  'manager',
  'managers',
  'director',
  'phone',
  'tel',
  'telephone',
  'email',
  'where',
  'when',
  'what',
  'which',
  'who',
  'whom',
  'whose',
  'why',
  'how',
  'are',
  'was',
  'were',
  'been',
  'being',
  'the',
  'and',
  'for',
  'but',
  'not',
  'you',
  'your',
  'yours',
  'our',
  'ours',
  'their',
  'his',
  'her',
  'its',
  'this',
  'that',
  'these',
  'those',
  'with',
  'from',
  'into',
  'onto',
  'about',
  'over',
  'under',
  'between',
  'after',
  'before',
  'can',
  'could',
  'would',
  'should',
  'does',
  'did',
  'done',
  'will',
  'shall',
  'have',
  'has',
  'had',
  'may',
  'might',
  'must',
  'also',
  'any',
  'all',
  'some',
  'file',
  'claim',
  'claims',
  'policy',
  'policies',
  'cover',
  'coverage',
  'covered',
  'help',
  'tell',
  'give',
  'show',
  'find',
  'list',
  'need',
  'want',
  'please',
  'thank',
  'thanks',
  'get',
  'pay',
  'buy',
  'renew',
  'renewal',
  'cancel',
  'submit',
  'report',
  'make',
  'take',
  'much',
  'many',
  'cost',
  'price',
  'quote',
  'motor',
  'car',
  'vehicle',
  'auto',
  'accident',
  'travel',
  'medical',
  'property',
  'fire',
  'theft',
  'bond',
  'bonds',
  'plan',
  'plans',
  'term',
  'whole',
  'endowment',
  'service',
  'services',
  'customer',
  'support',
  'time',
  'day',
  'days',
  'hour',
  'hours',
  'working',
  'open',
  'close',
  'status',
  'check',
  'number',
  'numbers',
  'detail',
  'details',
  'info',
  'information',
  'document',
  'documents',
  'required',
]);

const SHORT_DISTINCTIVE_BRANCH_TOKENS = new Set<string>(['cmc']);

function extractWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function rebuildKnownTokens(branches: BranchRecord[]): void {
  const tokens = new Set<string>();
  for (const b of branches) {
    const words = extractWords(`${b.name} ${b.location}`);
    for (const w of words) {
      if (SHORT_DISTINCTIVE_BRANCH_TOKENS.has(w)) {
        tokens.add(w);
        continue;
      }
      if (w.length >= 4 && !BRANCH_GENERIC_STOPWORDS.has(w)) {
        tokens.add(w);
      }
    }
  }
  knownBranchNameTokens = tokens;
}

export function applyBranchDirectoryData(raw: unknown): BranchDirectoryData {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<BranchDirectoryData>;
  const sourceUrl =
    typeof input.sourceUrl === 'string' && input.sourceUrl.trim()
      ? input.sourceUrl.trim().slice(0, 300)
      : cachedDirectory.sourceUrl;
  const headOffice = sanitizeHeadOffice(input.headOffice);

  const seenIds = new Set<string>();
  const branches: BranchRecord[] = [];
  if (Array.isArray(input.branches)) {
    for (let i = 0; i < input.branches.length; i++) {
      const rec = sanitizeBranchRecord(input.branches[i], `branch-${i + 1}`);
      if (!rec) continue;
      let uniqueId = rec.id;
      let suffix = 2;
      while (seenIds.has(uniqueId)) {
        uniqueId = `${rec.id}-${suffix++}`;
      }
      rec.id = uniqueId;
      seenIds.add(uniqueId);
      branches.push(rec);
    }
  }

  cachedDirectory = { sourceUrl, headOffice, branches };
  rebuildKnownTokens(branches);
  return cachedDirectory;
}

async function persistDirectory(next: BranchDirectoryData, actorEmail: string): Promise<BranchDirectoryData> {
  const applied = applyBranchDirectoryData(next);
  const customFilePath = path.join(activeDataDir, 'branches.custom.json');
  try {
    fs.mkdirSync(activeDataDir, { recursive: true });
    fs.writeFileSync(customFilePath, JSON.stringify(applied, null, 2), 'utf-8');
  } catch (err) {
    console.warn('Could not write data/branches.custom.json:', err);
  }

  if (process.env['SQL_HOST']) {
    await upsertSystemSetting('branch_directory', JSON.stringify(applied), actorEmail);
  }
  await cacheInvalidateNamespace('branches');
  await cacheInvalidateNamespace('rag');
  return applied;
}

export function loadBranchDirectory(dataDir: string): BranchDirectoryData {
  activeDataDir = dataDir;
  const customPath = path.join(dataDir, 'branches.custom.json');
  const seedPath = path.join(dataDir, 'branches.json');
  const targetPath = fs.existsSync(customPath) ? customPath : seedPath;

  if (!fs.existsSync(targetPath)) {
    return cachedDirectory;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(targetPath, 'utf-8')) as unknown;
    applyBranchDirectoryData(raw);
  } catch (err) {
    console.warn(`Could not load ${path.basename(targetPath)}:`, err);
  }
  return cachedDirectory;
}

export async function syncBranchDirectoryWithDatabase(): Promise<BranchDirectoryData> {
  if (!process.env['SQL_HOST']) {
    return cachedDirectory;
  }
  try {
    const row = await getSystemSetting('branch_directory');
    if (row?.valueJson) {
      applyBranchDirectoryData(JSON.parse(row.valueJson));
    }
  } catch (err) {
    console.warn(
      'Could not load branch_directory from Cloud SQL (using local file):',
      err instanceof Error ? err.message : err
    );
  }
  return cachedDirectory;
}

export function getBranchDirectory(): BranchDirectoryData & {
  counts: { all: number; addisababa: number; regional: number; contact: number; pinned: number };
} {
  const branches = cachedDirectory.branches;
  const pinnedCount =
    branches.filter((b) => typeof b.lat === 'number' && typeof b.lng === 'number').length +
    (typeof cachedDirectory.headOffice.lat === 'number' &&
    typeof cachedDirectory.headOffice.lng === 'number'
      ? 1
      : 0);

  return {
    ...cachedDirectory,
    counts: {
      all: branches.length,
      addisababa: branches.filter((b) => b.category === 'addisababa').length,
      regional: branches.filter((b) => b.category === 'regional').length,
      contact: branches.filter((b) => b.category === 'contact').length,
      pinned: pinnedCount,
    },
  };
}

function makeUniqueSlug(name: string): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 72) || 'branch';
  const existing = new Set(cachedDirectory.branches.map((b) => b.id));
  if (!existing.has(base)) return base;
  let counter = 2;
  while (existing.has(`${base}-${counter}`)) counter++;
  return `${base}-${counter}`;
}

export async function createBranchAdmin(
  input: Record<string, unknown>,
  actorEmail: string
): Promise<BranchRecord> {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name) {
    throw new Error('Branch name is required.');
  }
  const id =
    typeof input.id === 'string' && input.id.trim()
      ? input.id.trim().toLowerCase().replace(/[^a-z0-9-_]+/g, '-')
      : makeUniqueSlug(name);

  if (cachedDirectory.branches.some((b) => b.id === id)) {
    throw new Error('A branch with this identifier already exists.');
  }

  const record = sanitizeBranchRecord({ ...input, id });
  if (!record) {
    throw new Error('Invalid branch payload.');
  }

  const nextBranches = [record, ...cachedDirectory.branches];
  const updated = await persistDirectory(
    { ...cachedDirectory, branches: nextBranches },
    actorEmail
  );
  return updated.branches.find((b) => b.id === record.id) || record;
}

export async function updateBranchAdmin(
  branchId: string,
  input: Record<string, unknown>,
  actorEmail: string
): Promise<BranchRecord | null> {
  const index = cachedDirectory.branches.findIndex((b) => b.id === branchId);
  if (index === -1) return null;

  const existing = cachedDirectory.branches[index];
  const mergedInput: Record<string, unknown> = {
    ...existing,
    ...input,
    id: existing.id,
  };

  // Allow explicitly clearing coordinates when null/empty is passed
  if (input.lat === null || input.lng === null || input.clearPin === true) {
    delete mergedInput.lat;
    delete mergedInput.lng;
    delete mergedInput.placeId;
    delete mergedInput.formattedAddress;
  }

  const updatedRecord = sanitizeBranchRecord(mergedInput, existing.id);
  if (!updatedRecord) {
    throw new Error('Branch name cannot be empty.');
  }

  const nextBranches = [...cachedDirectory.branches];
  nextBranches[index] = updatedRecord;
  const updated = await persistDirectory(
    { ...cachedDirectory, branches: nextBranches },
    actorEmail
  );
  return updated.branches.find((b) => b.id === existing.id) || updatedRecord;
}

export async function deleteBranchAdmin(
  branchId: string,
  actorEmail: string
): Promise<boolean> {
  const nextBranches = cachedDirectory.branches.filter((b) => b.id !== branchId);
  if (nextBranches.length === cachedDirectory.branches.length) {
    return false;
  }
  await persistDirectory({ ...cachedDirectory, branches: nextBranches }, actorEmail);
  return true;
}

export async function updateHeadOfficeAdmin(
  input: Record<string, unknown>,
  actorEmail: string
): Promise<HeadOfficeRecord> {
  const mergedInput: Record<string, unknown> = {
    ...cachedDirectory.headOffice,
    ...input,
  };
  if (input.lat === null || input.lng === null || input.clearPin === true) {
    delete mergedInput.lat;
    delete mergedInput.lng;
    delete mergedInput.placeId;
    delete mergedInput.formattedAddress;
  }
  const headOffice = sanitizeHeadOffice(mergedInput);
  const updated = await persistDirectory(
    { ...cachedDirectory, headOffice },
    actorEmail
  );
  return updated.headOffice;
}

export async function resetBranchDirectoryAdmin(
  actorEmail: string
): Promise<BranchDirectoryData> {
  const customPath = path.join(activeDataDir, 'branches.custom.json');
  const seedPath = path.join(activeDataDir, 'branches.json');
  try {
    if (fs.existsSync(customPath)) {
      fs.unlinkSync(customPath);
    }
  } catch (err) {
    console.warn('Could not delete branches.custom.json:', err);
  }

  if (fs.existsSync(seedPath)) {
    const raw = JSON.parse(fs.readFileSync(seedPath, 'utf-8')) as unknown;
    const applied = applyBranchDirectoryData(raw);
    if (process.env['SQL_HOST']) {
      await upsertSystemSetting('branch_directory', JSON.stringify(applied), actorEmail);
    }
    await cacheInvalidateNamespace('branches');
    await cacheInvalidateNamespace('rag');
    return applied;
  }
  return cachedDirectory;
}

function normalizeQueryForBranches(query: string): string {
  const expansions: string[] = [];
  for (const [pattern, target] of AMHARIC_OROMO_BRANCH_ALIASES) {
    if (pattern.test(query)) {
      expansions.push(target);
    }
  }
  return expansions.length ? `${query} ${expansions.join(' ')}` : query;
}

export function isBranchQuery(query: string): boolean {
  if (GENERAL_BRANCH_KEYWORDS.test(query)) return true;
  const expanded = normalizeQueryForBranches(query);
  const words = extractWords(expanded);
  return words.some((w) => knownBranchNameTokens.has(w));
}

export function searchBranches(
  query: string,
  options?: { category?: string; limit?: number }
): BranchRecord[] {
  const category = options?.category;
  const limit = Math.max(1, Math.min(100, options?.limit ?? 8));
  let pool = cachedDirectory.branches;

  if (category && category !== 'all') {
    pool = pool.filter((b) => b.category === category);
  }

  const trimmed = query.trim();
  if (!trimmed) {
    return pool.slice(0, limit);
  }

  const emailTerms = trimmed
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.includes('@') && t.length >= 5)
    .map((t) => t.replace(/^[,;()]+|[,;()?!.]+$/g, ''));

  const rawDigits = trimmed.replace(/\D/g, '');
  const hasPhoneQuery = rawDigits.length >= 6 && /^[\d\s+\-()]+$/.test(trimmed);

  const normalized = normalizeQueryForBranches(trimmed);
  const uniqueTerms = Array.from(
    new Set(
      extractWords(normalized).filter(
        (w) =>
          (w.length >= 3 || SHORT_DISTINCTIVE_BRANCH_TOKENS.has(w)) &&
          !/^\d{1,3}$/.test(w) &&
          !QUERY_STOPWORDS.has(w)
      )
    )
  );

  if (!uniqueTerms.length && !emailTerms.length && !hasPhoneQuery) {
    return [];
  }

  const scored = pool
    .map((branch) => {
      const nameWords = new Set(extractWords(branch.name));
      const locWords = new Set(extractWords(branch.location));
      const mgrWords = new Set(extractWords(branch.manager));
      const catWords = new Set(extractWords(branch.category));
      const emailsLower = branch.emails.map((e) => e.toLowerCase());
      const phoneDigitsList = branch.phones.map((p) => p.replace(/\D/g, ''));

      let score = 0;
      for (const term of uniqueTerms) {
        if (nameWords.has(term)) score += 6;
        if (locWords.has(term)) score += 4;
        if (mgrWords.has(term)) score += 5;
        if (catWords.has(term)) score += 3;
      }
      for (const emailTerm of emailTerms) {
        if (emailsLower.some((e) => e === emailTerm)) score += 8;
      }
      if (hasPhoneQuery && phoneDigitsList.some((p) => p.includes(rawDigits))) {
        score += 8;
      }
      return { branch, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, limit).map((item) => item.branch);
}

export function formatBranchLine(b: BranchRecord): string {
  const categoryLabel =
    b.category === 'addisababa'
      ? 'Addis Ababa'
      : b.category === 'regional'
        ? 'Regional'
        : 'Contact Office';
  const phones = b.phones.length ? b.phones.join(', ') : 'N/A';
  const emails = b.emails.length ? b.emails.join(', ') : 'N/A';
  return `- ${b.name} (${categoryLabel}) | Location: ${b.location || 'See Head Office'} | Branch Manager: ${b.manager || 'Branch Desk'} | Phone: ${phones} | Email: ${emails}`;
}

export function buildBranchKnowledgeExcerpt(query: string): {
  contextBlock: string;
  sourceTitle: string;
  sourceSnippet: string;
  matchedCount: number;
  branches: BranchRecord[];
} | null {
  if (!cachedDirectory.branches.length || !isBranchQuery(query)) {
    return null;
  }

  const specificMatches = searchBranches(query, { limit: 8 });
  const dir = getBranchDirectory();
  const ho = dir.headOffice;
  const hoLine = `Head Office: ${ho.name} | Address: ${ho.address} | Tel: ${ho.phones.join(', ')} | Email: ${ho.emails.join(', ')}`;

  const listToInclude =
    specificMatches.length > 0
      ? specificMatches
      : [
          ...dir.branches.filter((b) => b.category === 'addisababa').slice(0, 4),
          ...dir.branches.filter((b) => b.category === 'regional').slice(0, 4),
        ];

  const lines = listToInclude.map(formatBranchLine).join('\n');
  const summaryNote =
    specificMatches.length > 0
      ? `Matched ${specificMatches.length} branch(es) out of ${dir.counts.all} total branches & contact offices (${dir.counts.addisababa} Addis Ababa, ${dir.counts.regional} Regional, ${dir.counts.contact} Contact Offices).`
      : `Total network: ${dir.counts.all} locations (${dir.counts.addisababa} Addis Ababa branches, ${dir.counts.regional} Regional branches, ${dir.counts.contact} Contact Offices). Featured branches & managers:`;

  return {
    contextBlock: `[Official Branch Directory | Source: ${dir.sourceUrl} | Match: 98%]\n${hoLine}\n${summaryNote}\n${lines}`,
    sourceTitle: 'Awash Insurance Branch Directory (awashinsurance.com/contact-us)',
    sourceSnippet: `${ho.address} · ${dir.counts.all} branches with Branch Manager names, phone numbers & emails.`,
    matchedCount: specificMatches.length,
    branches: listToInclude,
  };
}
