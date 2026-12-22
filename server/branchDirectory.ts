import fs from 'node:fs';
import path from 'node:path';

export interface BranchRecord {
  id: string;
  category: 'addisababa' | 'regional' | 'contact' | string;
  name: string;
  location: string;
  manager: string;
  phones: string[];
  emails: string[];
}

export interface BranchDirectoryData {
  sourceUrl: string;
  headOffice: {
    name: string;
    address: string;
    phones: string[];
    emails: string[];
  };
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

let cachedDirectory: BranchDirectoryData = {
  sourceUrl: 'https://awashinsurance.com/contact-us/',
  headOffice: {
    name: 'Awash Insurance S.C. Head Office',
    address: 'Ras Abebe Aregay Street, Awash Towers, Addis Ababa, Ethiopia',
    phones: ['+251 115 57 00 01', '9696'],
    emails: ['aic@awashinsurance.com', 'aic@ethionet.com'],
  },
  branches: [],
};

let knownBranchNameTokens = new Set<string>();

export function loadBranchDirectory(dataDir: string): BranchDirectoryData {
  const filePath = path.join(dataDir, 'branches.json');
  if (!fs.existsSync(filePath)) {
    return cachedDirectory;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as BranchDirectoryData;
    if (Array.isArray(raw.branches)) {
      cachedDirectory = raw;
      const tokens = new Set<string>();
      for (const b of raw.branches) {
        const words = `${b.name} ${b.location}`
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter(
            (w) =>
              w.length >= 4 &&
              !['branch', 'main', 'office', 'contact', 'building', 'bldg', 'floor', 'road', 'subcity', 'city', 'woreda', 'kebele', 'near', 'around', 'opposite', 'front', 'premium', 'life', 'health', 'takaful', 'addis', 'ababa'].includes(w)
          );
        words.forEach((w) => tokens.add(w));
      }
      knownBranchNameTokens = tokens;
    }
  } catch (err) {
    console.warn('Could not load data/branches.json:', err);
  }
  return cachedDirectory;
}

export function getBranchDirectory(): BranchDirectoryData & {
  counts: { all: number; addisababa: number; regional: number; contact: number };
} {
  const branches = cachedDirectory.branches;
  return {
    ...cachedDirectory,
    counts: {
      all: branches.length,
      addisababa: branches.filter((b) => b.category === 'addisababa').length,
      regional: branches.filter((b) => b.category === 'regional').length,
      contact: branches.filter((b) => b.category === 'contact').length,
    },
  };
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
  const expanded = normalizeQueryForBranches(query).toLowerCase();
  const words = expanded.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/);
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

  const normalized = normalizeQueryForBranches(trimmed).toLowerCase();
  const terms = normalized
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !['branch', 'branches', 'office', 'manager', 'location', 'contact', 'where', 'are', 'the', 'and', 'for', 'near', 'awash', 'insurance', 'smart'].includes(w));

  if (!terms.length) {
    return pool.slice(0, limit);
  }

  const scored = pool
    .map((branch) => {
      const nameLower = branch.name.toLowerCase();
      const locLower = branch.location.toLowerCase();
      const mgrLower = branch.manager.toLowerCase();
      const catLower = branch.category.toLowerCase();
      const contactLower = [...branch.phones, ...branch.emails].join(' ').toLowerCase();

      let score = 0;
      for (const term of terms) {
        if (nameLower.includes(term)) score += 6;
        if (locLower.includes(term)) score += 4;
        if (mgrLower.includes(term)) score += 5;
        if (catLower.includes(term)) score += 3;
        if (contactLower.includes(term)) score += 4;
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
  };
}
