import fs from 'node:fs';
import path from 'node:path';

export interface KnowledgeDoc {
  text: string;
  source: string;
  type: string;
  category: string;
  tokens: string[];
}

export interface RetrievalSource {
  text: string;
  score: number;
  source: string;
}

export interface RetrievalResult {
  context: string;
  sources: RetrievalSource[];
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'do', 'does', 'did',
  'how', 'what', 'when', 'where', 'who', 'which', 'why', 'i', 'you',
  'my', 'your', 'we', 'our', 'to', 'of', 'in', 'on', 'for', 'and', 'or',
  'with', 'can', 'will', 'be', 'it', 'this', 'that',
]);

const MULTILINGUAL_EXPANSIONS: Array<[RegExp, string]> = [
  [/መኪና|ተሽከርካሪ|konkolaataa/i, 'motor vehicle car comprehensive accident'],
  [/ይገባኛል|ጥያቄ|himannaa/i, 'claim claims report file accident'],
  [/ፖሊሲ|ውል|poolisii/i, 'policy coverage status renewal active'],
  [/ሁኔታ|haala/i, 'status check active verification'],
  [/አረቦን|ዋጋ|ክፍያ|kaffaltii|gatii/i, 'premium price cost calculate payment'],
  [/ጤና|ህክምና|fayyaa|yaala/i, 'health medical pre existing hospital'],
  [/ህይወት|ሕይወት|jireenya/i, 'life term family protection'],
  [/ንብረት|ቤት|qabeenya|mana/i, 'property home fire commercial asset'],
  [/ጉዞ|imala/i, 'travel trip baggage'],
  [/ቅርንጫፍ|አድራሻ|ስልክ|damee|teessoo|bilbila/i, 'branch location address contact phone support'],
  [/ሰነድ|ማስረጃ|sanada|ragaa/i, 'documents required police report libre license'],
  [/ጊዜ|መቼ|yeroo/i, 'settlement time duration hours process'],
  [/ኢንሹራንስ|መድን|inshuraansii/i, 'insurance awash coverage'],
];

function expandMultilingualQuery(query: string): string {
  const extras: string[] = [];
  for (const [pattern, keywords] of MULTILINGUAL_EXPANSIONS) {
    if (pattern.test(query)) {
      extras.push(keywords);
    }
  }
  return extras.length > 0 ? `${query} ${extras.join(' ')}` : query;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

/** Simple RFC-4180 CSV parser supporting quoted fields with commas/newlines. */
function parseCsv(content: string): Record<string, string>[] {
  const rows: string[][] = [];
  let current: string[] = [];
  let field = '';
  let inQuotes = false;

  const clean = content.replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      current.push(field);
      field = '';
    } else if (ch === '\r' && next === '\n') {
      current.push(field);
      rows.push(current);
      current = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      current.push(field);
      rows.push(current);
      current = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || current.length > 0) {
    current.push(field);
    rows.push(current);
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).reduce<Record<string, string>[]>((acc, cols) => {
    if (cols.every((c) => !c.trim())) return acc;
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = (cols[idx] || '').trim();
    });
    acc.push(obj);
    return acc;
  }, []);
}

class KnowledgeBase {
  private docs: KnowledgeDoc[] = [];
  private docFreq: Map<string, number> = new Map();
  private avgDocLen = 1;
  private loaded = false;

  load(dataDir: string): void {
    const loadedDocs: KnowledgeDoc[] = [];
    if (!fs.existsSync(dataDir)) {
      this.docs = [];
      this.loaded = true;
      return;
    }

    const files = fs
      .readdirSync(dataDir)
      .filter((name) => name.endsWith('.csv'))
      .sort();

    for (const fileName of files) {
      const fullPath = path.join(dataDir, fileName);
      const raw = fs.readFileSync(fullPath, 'utf-8');
      const records = parseCsv(raw);

      for (const row of records) {
        const question = row.question || '';
        const answer = row.answer || '';
        if (!question && !answer) continue;

        const parts: string[] = [];
        if (question) parts.push(`Question: ${question}`);
        if (answer) parts.push(`Answer: ${answer}`);
        if (row.keywords) parts.push(`Keywords: ${row.keywords}`);

        const text = parts.join('\n');
        const tokens = tokenize(text);
        loadedDocs.push({
          text,
          source: fileName,
          type: row.department || row.type || 'general',
          category: row.category || 'insurance',
          tokens,
        });
      }
    }

    this.docs = loadedDocs;
    this.docFreq.clear();
    let totalTokens = 0;

    for (const doc of this.docs) {
      totalTokens += doc.tokens.length;
      const seen = new Set(doc.tokens);
      for (const tok of seen) {
        this.docFreq.set(tok, (this.docFreq.get(tok) || 0) + 1);
      }
    }

    this.avgDocLen = this.docs.length > 0 ? totalTokens / this.docs.length : 1;
    this.loaded = true;
  }

  isReady(): boolean {
    return this.loaded && this.docs.length > 0;
  }

  retrieve(query: string, topK = 5): RetrievalResult {
    if (!this.docs.length) {
      return { context: '', sources: [] };
    }

    const expandedQuery = expandMultilingualQuery(query);
    const queryTokens = tokenize(expandedQuery);
    if (!queryTokens.length) {
      return { context: '', sources: [] };
    }

    const k1 = 1.5;
    const b = 0.75;
    const n = this.docs.length;

    const scored = this.docs.map((doc) => {
      const tfMap = new Map<string, number>();
      for (const t of doc.tokens) {
        tfMap.set(t, (tfMap.get(t) || 0) + 1);
      }

      let rawScore = 0;
      let matchedCount = 0;
      for (const qt of queryTokens) {
        const tf = tfMap.get(qt) || 0;
        if (tf === 0) continue;
        matchedCount++;
        const df = this.docFreq.get(qt) || 0;
        const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
        const denom = tf + k1 * (1 - b + b * (doc.tokens.length / this.avgDocLen));
        rawScore += idf * ((tf * (k1 + 1)) / denom);
      }

      // Normalize to [0, 1] confidence for UI display
      const coverage = matchedCount / queryTokens.length;
      const normalized = rawScore > 0 ? Math.min(0.99, 0.35 + 0.64 * Math.min(1, coverage * 0.7 + rawScore / 6)) : 0;

      return { doc, rawScore, normalized };
    });

    const top = scored
      .filter((item) => item.rawScore > 0)
      .sort((a, bItem) => bItem.rawScore - a.rawScore)
      .slice(0, topK);

    if (!top.length) {
      return { context: '', sources: [] };
    }

    const context = top
      .map((item, idx) => `[Relevant Info #${idx + 1}]\n${item.doc.text}`)
      .join('\n\n');

    const sources: RetrievalSource[] = top.slice(0, 3).map((item) => ({
      text: item.doc.text.slice(0, 300),
      score: Math.round(item.normalized * 10000) / 10000,
      source: item.doc.source,
    }));

    return { context, sources };
  }
}

export const knowledgeBase = new KnowledgeBase();
