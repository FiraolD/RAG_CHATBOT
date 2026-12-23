import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import type { StoredMessage } from './store.ts';
import {
  listKnowledgeEntries,
  seedKnowledgeEntriesIfEmpty,
  type KnowledgeEntryInput,
} from '../src/db/repository.ts';
import {
  buildBranchKnowledgeExcerpt,
  loadBranchDirectory,
  type BranchRecord,
} from './branchDirectory.ts';
import {
  cacheGetJson,
  cacheInvalidateNamespace,
  cacheSetJson,
} from './cacheAndRateLimit.ts';

export type RetrievalLanguage = 'en' | 'am' | 'om';

export interface KnowledgeDoc {
  id: string;
  question: string;
  answer: string;
  keywords: string;
  text: string;
  embedText: string;
  sourceFile: string;
  sourceLabel: string;
  type: string;
  category: string;
  questionAm?: string;
  answerAm?: string;
  sourceAm?: string;
  questionOm?: string;
  answerOm?: string;
  sourceOm?: string;
  questionTokens: string[];
  keywordTokens: string[];
  metaTokens: string[];
  answerTokens: string[];
  allTokens: Set<string>;
  bigrams: Set<string>;
  docLength: number;
}

export interface RetrievalSource {
  text: string;
  score: number;
  source: string;
  category?: string;
}

export interface RetrievalResult {
  context: string;
  sources: RetrievalSource[];
  confidence: 'high' | 'medium' | 'low';
  mode: 'hybrid' | 'lexical';
  branches?: BranchRecord[];
}

const EMBEDDING_MODEL = 'gemini-embedding-2';

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'do', 'does', 'did',
  'how', 'what', 'when', 'where', 'who', 'which', 'why', 'i', 'you',
  'my', 'your', 'we', 'our', 'to', 'of', 'in', 'on', 'for', 'and', 'or',
  'with', 'can', 'will', 'be', 'it', 'this', 'that', 'about', 'me', 'us',
  'please', 'tell', 'need', 'want', 'get', 'have', 'has', 'if', 'am',
]);

/** Bilingual (Amharic + Afaan Oromo) and English insurance synonym expansion rules. */
const QUERY_EXPANSIONS: Array<[RegExp, string]> = [
  // Amharic & Afaan Oromo domain terms
  [/መኪና|ተሽከርካሪ|konkolaataa|bajaajii|mootora/i, 'motor vehicle car comprehensive accident'],
  [/ሶስተኛ\s*ወገን|የግዴታ|sadaffaa|dirqamaa/i, 'third party liability compulsory ctp proclamation'],
  [/ሁሉን\s*አቀፍ|guutuu/i, 'comprehensive accidents theft fire natural disasters'],
  [/ይገባኛል|ጥያቄ|ካሳ|himannaa|beenyaa|kaffaltii\s*beenyaa/i, 'claim claims report file accident settlement'],
  [/ፖሊሲ|ውል|poolisii|waliigaltee/i, 'policy coverage status renewal active'],
  [/ሁኔታ|አረጋግጥ|ማረጋገጥ|haala|sakatta|mirkaneess/i, 'status check active verification'],
  [/አረቦን|ዋጋ|ክፍያ|ብር|kaffaltii|gatii|qarshii/i, 'premium price cost calculate payment etb'],
  [/ጤና|ህክምና|ሕክምና|ሆስፒታል|በሽታ|ሕመም|ጥርስ|ዓይን|ወሊድ|ላቦራቶሪ|መድኃኒት|fayyaa|yaala|hospitaala|dhukkub|dhibee|ilkaan|ijaa|da['ʼ]?ums|laaboraatoorii|qoricha|dawaa/i, 'health medical inpatient outpatient hospital reimbursement pre existing dental optical maternity laboratory'],
  [/ህይወት|ሕይወት|ሞት|ተጠቃሚ|ወራሽ|jireenya|du['ʼ]?a|dhaaltuu|fayyadamaa/i, 'life term endowment family beneficiary protection death'],
  [/ንብረት|ቤት|እሳት|መጋዘን|qabeenya|mana|ibidda|kuusaa/i, 'property home fire lightning flood commercial asset warehouse'],
  [/ጉዞ|ቪዛ|ሻንጣ|በረራ|imala|viizaa|boorsaa|balallii/i, 'travel trip schengen baggage evacuation'],
  [/ቅርንጫፍ|አድራሻ|ስልክ|መስሪያ\s*ቤት|መሥሪያ\s*ቤት|damee|teessoo|bilbila|waajjira/i, 'branch location address contact phone support churchill addis ababa'],
  [/ሰነድ|ማስረጃ|ሊብሬ|ፖሊስ|መንጃ\s*ፈቃድ|sanada|ragaa|liibree|eyyama|hayyama|poolisii\s*tiraafikaa/i, 'documents required police report libre license'],
  [/ጊዜ|መቼ|ሰዓት|ቀናት|yeroo|sa['ʼ]?aatii|guyyoota|yoom/i, 'settlement time duration hours process working days waiting period'],
  [/እድሳት|ማደስ|ቅናሽ|haaromsa|haaromsuu|hir['ʼ]?ifama/i, 'renewal renew expiry ncd no claim discount'],
  [/ስረዛ|መሰረዝ|ተመላሽ|haquu|deebii\s*maallaqaa/i, 'cancel cancellation refund pro rata'],
  [/ማሻሻያ|ለውጥ|fooyya['ʼ]?iinsa|fooyyess|jijjiirama/i, 'endorsement modify update change'],
  [/ተቀናሽ|qooda\s*hir['ʼ]?ifamaa/i, 'excess deductible own damage'],
  [/ጭነት|መርከብ|ጉምሩክ|fe['ʼ]?umsa|doonii|gomruka/i, 'marine cargo import export transit djibouti'],
  [/ግንባታ|ማሽን|ፋብሪካ|ijaarsa|maashinii|warshaa/i, 'engineering construction contractors machinery'],
  [/ዋስትና|ቦንድ|ጨረታ|wabii|boondii|caalbaasii/i, 'bond bid performance guarantee fidelity'],
  [/ቅሬታ|አቤቱታ|komii|iyyannoo/i, 'complaint escalate dispute manager nbe'],
  [/ስርቆት|hanna|hatamuu/i, 'theft vandalism burglary'],
  [/ግብርና|ሰብል|እንስሳት|ከብት|qonnaa|beeylada|midhaan|loon/i, 'agricultural livestock crop weather index'],
  [/ኢንሹራንስ|መድን|inshuraansii/i, 'policy coverage'],
  // English synonym normalization
  [/\b(car|auto|automobile|truck|bus|taxi|driver|collision|crash)\b/i, 'motor vehicle accident'],
  [/\b(deductible|co-pay|contribution)\b/i, 'excess deductible'],
  [/\b(no claim bonus|ncb|claim free|discount)\b/i, 'no claim discount ncd renewal'],
  [/\b(hospital|clinic|doctor|surgery|medicine|pharmacy|sick|maternity|dental|optical)\b/i, 'health medical inpatient outpatient'],
  [/\b(shipment|freight|import|export|container|sea|port)\b/i, 'marine cargo transit'],
  [/\b(schengen|flight|airline|trip|baggage|luggage|visa)\b/i, 'travel'],
  [/\b(factory|machinery|contractor|building site|civil works)\b/i, 'engineering construction'],
  [/\b(tender|bid|performance guarantee|contractor bond)\b/i, 'bond guarantee'],
  [/\b(cancel|terminate|refund|stop policy)\b/i, 'cancellation refund'],
  [/\b(change|update|modify|transfer|add driver)\b/i, 'endorsement'],
  [/\b(house|apartment|warehouse|shop|theft|burglary|fire|flood)\b/i, 'property'],
  [/\b(death|beneficiary|lapse|grace period|term)\b/i, 'life'],
];

const FOLLOW_UP_PATTERN =
  /^(\s*(what|how|when|where|can|does|is|are|and|also|what about|how about)\b.*\b(it|that|this|they|them|those|one)\b|.{1,35}$)|(እሱ|ይህ|እነሱ|ስንት|መቼ|ስለዚህ|በተጨማሪ|kun|kana|isa|meeqa|yoom|dabalataan)/i;

function expandQuery(query: string): string {
  const extras: string[] = [];
  for (const [pattern, keywords] of QUERY_EXPANSIONS) {
    if (pattern.test(query)) {
      extras.push(keywords);
    }
  }
  return extras.length > 0 ? `${query} ${extras.join(' ')}` : query;
}

export function buildContextualQuery(query: string, history: StoredMessage[] = []): string {
  const trimmed = query.trim();
  if (!history.length) return trimmed;
  if (!FOLLOW_UP_PATTERN.test(trimmed)) return trimmed;

  const recentUsers = history
    .filter((m) => m.role === 'user')
    .slice(-2)
    .map((m) => m.content.trim())
    .filter(Boolean);

  if (!recentUsers.length) return trimmed;
  return `${recentUsers.join(' ')} — ${trimmed}`;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/['ʼ]/g, '')
    .replace(/[^\u1200-\u137Fa-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

function makeBigrams(tokens: string[]): Set<string> {
  const bigrams = new Set<string>();
  for (let i = 0; i < tokens.length - 1; i++) {
    bigrams.add(`${tokens[i]}_${tokens[i + 1]}`);
  }
  return bigrams;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom === 0 ? 0 : dot / denom;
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

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

class KnowledgeBase {
  private docs: KnowledgeDoc[] = [];
  private docFreq: Map<string, number> = new Map();
  private avgDocLen = 1;
  private loaded = false;
  private cacheFilePath = '';
  private docEmbeddings: Map<string, number[]> = new Map();
  private queryEmbeddingCache: Map<string, number[]> = new Map();
  private embeddingsReady = false;
  private embeddingInitPromise: Promise<void> | null = null;

  load(dataDir: string): void {
    this.cacheFilePath = path.resolve(dataDir, '..', '.cache', 'kb-embeddings.json');
    loadBranchDirectory(dataDir);
    const loadedDocs: KnowledgeDoc[] = [];
    if (!fs.existsSync(dataDir)) {
      this.docs = [];
      this.loaded = true;
      return;
    }

    let translationsMap: Record<
      string,
      {
        source_am?: string;
        source_om?: string;
        question_am?: string;
        answer_am?: string;
        question_om?: string;
        answer_om?: string;
      }
    > = {};
    const translationsPath = path.join(dataDir, 'knowledge_translations.json');
    if (fs.existsSync(translationsPath)) {
      try {
        translationsMap = JSON.parse(fs.readFileSync(translationsPath, 'utf-8'));
      } catch (err) {
        console.warn('Could not parse knowledge_translations.json:', err);
      }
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

        const dept = row.department || row.type || 'General Insurance';
        const category = row.category || 'Coverage & Policy';
        const keywords = row.keywords || '';
        const tr = translationsMap[question];

        const parts: string[] = [];
        if (question) parts.push(`Question: ${question}`);
        if (answer) parts.push(`Answer: ${answer}`);
        if (keywords) parts.push(`Keywords: ${keywords}`);

        const text = parts.join('\n');
        const embedText = `[${dept} - ${category}]\n${text}`;
        const id = crypto
          .createHash('sha256')
          .update(`${EMBEDDING_MODEL}|${embedText}`)
          .digest('hex')
          .slice(0, 24);

        const questionTokens = tokenize(`${question} ${tr?.question_am || ''} ${tr?.question_om || ''}`);
        const keywordTokens = tokenize(keywords);
        const metaTokens = tokenize(`${dept} ${category} ${tr?.source_am || ''} ${tr?.source_om || ''}`);
        const answerTokens = tokenize(`${answer} ${tr?.answer_am || ''} ${tr?.answer_om || ''}`);
        const combinedTokens = [
          ...questionTokens,
          ...keywordTokens,
          ...metaTokens,
          ...answerTokens,
        ];

        const sourceLabel =
          dept && category && dept !== category ? `${dept} · ${category}` : dept || fileName;

        loadedDocs.push({
          id,
          question,
          answer,
          keywords,
          text,
          embedText,
          sourceFile: fileName,
          sourceLabel,
          type: dept,
          category,
          questionAm: tr?.question_am,
          answerAm: tr?.answer_am,
          sourceAm: tr?.source_am,
          questionOm: tr?.question_om,
          answerOm: tr?.answer_om,
          sourceOm: tr?.source_om,
          questionTokens,
          keywordTokens,
          metaTokens,
          answerTokens,
          allTokens: new Set(combinedTokens),
          bigrams: makeBigrams([...questionTokens, ...answerTokens]),
          docLength: Math.max(1, combinedTokens.length),
        });
      }
    }

    this.rebuildIndex(loadedDocs);
  }

  private rebuildIndex(loadedDocs: KnowledgeDoc[]): void {
    this.docs = loadedDocs;
    this.docFreq.clear();
    let totalTokens = 0;

    for (const doc of this.docs) {
      totalTokens += doc.docLength;
      for (const tok of doc.allTokens) {
        this.docFreq.set(tok, (this.docFreq.get(tok) || 0) + 1);
      }
    }

    this.avgDocLen = this.docs.length > 0 ? totalTokens / this.docs.length : 1;
    this.loaded = true;
    this.embeddingsReady = false;
    this.loadCachedEmbeddings();
    void cacheInvalidateNamespace('rag');
  }

  async syncWithDatabase(dataDir: string): Promise<void> {
    if (!process.env['SQL_HOST']) return;
    try {
      if (!this.loaded) {
        this.load(dataDir);
      }
      const seeds: KnowledgeEntryInput[] = this.docs.map((d, idx) => ({
        slug: `kb-${idx + 1}-${crypto
          .createHash('md5')
          .update(d.question || d.id)
          .digest('hex')
          .slice(0, 8)}`,
        department: d.type,
        category: d.category,
        keywords: d.keywords,
        questionEn: d.question,
        answerEn: d.answer,
        questionAm: d.questionAm || '',
        answerAm: d.answerAm || '',
        questionOm: d.questionOm || '',
        answerOm: d.answerOm || '',
        status: 'published',
        owner: 'Knowledge Desk',
        updatedBy: 'system-seed',
      }));
      await seedKnowledgeEntriesIfEmpty(seeds);
      await this.reloadFromDatabase();
    } catch (err) {
      console.warn(
        'KnowledgeBase DB sync skipped (using disk CSV):',
        err instanceof Error ? err.message : err
      );
    }
  }

  async reloadFromDatabase(): Promise<number> {
    if (!process.env['SQL_HOST']) return this.docs.length;
    const rows = await listKnowledgeEntries({ status: 'published' });
    if (!rows.length) {
      this.rebuildIndex([]);
      return 0;
    }

    const loadedDocs: KnowledgeDoc[] = rows.map((row) => {
      const dept = row.department || 'General Insurance';
      const category = row.category || 'Coverage & Policy';
      const keywords = row.keywords || '';
      const parts: string[] = [];
      if (row.questionEn) parts.push(`Question: ${row.questionEn}`);
      if (row.answerEn) parts.push(`Answer: ${row.answerEn}`);
      if (keywords) parts.push(`Keywords: ${keywords}`);

      const text = parts.join('\n');
      const embedText = `[${dept} - ${category}]\n${text}`;
      const id = crypto
        .createHash('sha256')
        .update(`${EMBEDDING_MODEL}|${embedText}`)
        .digest('hex')
        .slice(0, 24);

      const questionTokens = tokenize(
        `${row.questionEn} ${row.questionAm || ''} ${row.questionOm || ''}`
      );
      const keywordTokens = tokenize(keywords);
      const metaTokens = tokenize(`${dept} ${category}`);
      const answerTokens = tokenize(
        `${row.answerEn} ${row.answerAm || ''} ${row.answerOm || ''}`
      );
      const combinedTokens = [
        ...questionTokens,
        ...keywordTokens,
        ...metaTokens,
        ...answerTokens,
      ];

      const sourceLabel =
        dept && category && dept !== category ? `${dept} · ${category}` : dept;

      return {
        id,
        question: row.questionEn,
        answer: row.answerEn,
        keywords,
        text,
        embedText,
        sourceFile: `db:${row.slug}`,
        sourceLabel,
        type: dept,
        category,
        questionAm: row.questionAm || undefined,
        answerAm: row.answerAm || undefined,
        sourceAm: sourceLabel,
        questionOm: row.questionOm || undefined,
        answerOm: row.answerOm || undefined,
        sourceOm: sourceLabel,
        questionTokens,
        keywordTokens,
        metaTokens,
        answerTokens,
        allTokens: new Set(combinedTokens),
        bigrams: makeBigrams([...questionTokens, ...answerTokens]),
        docLength: Math.max(1, combinedTokens.length),
      };
    });

    this.rebuildIndex(loadedDocs);
    return loadedDocs.length;
  }

  async forceReindexEmbeddings(): Promise<{
    doc_count: number;
    bm25_ready: boolean;
    semantic_embeddings_ready: boolean;
    embedded_count: number;
  }> {
    this.docEmbeddings.clear();
    this.queryEmbeddingCache.clear();
    this.embeddingsReady = false;
    if (process.env['SQL_HOST']) {
      await this.reloadFromDatabase();
    }
    await this.initEmbeddings();
    return this.getStats();
  }

  private loadCachedEmbeddings(): void {
    try {
      if (!this.cacheFilePath || !fs.existsSync(this.cacheFilePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.cacheFilePath, 'utf-8')) as Record<
        string,
        number[]
      >;
      let hits = 0;
      for (const doc of this.docs) {
        const vec = raw[doc.id];
        if (Array.isArray(vec) && vec.length > 0) {
          this.docEmbeddings.set(doc.id, vec);
          hits++;
        }
      }
      if (this.docs.length > 0 && hits === this.docs.length) {
        this.embeddingsReady = true;
      }
    } catch {
      // Corrupt or missing cache is harmless; will re-embed
    }
  }

  private persistCachedEmbeddings(): void {
    try {
      if (!this.cacheFilePath) return;
      const dir = path.dirname(this.cacheFilePath);
      fs.mkdirSync(dir, { recursive: true });
      const payload: Record<string, number[]> = {};
      for (const doc of this.docs) {
        const vec = this.docEmbeddings.get(doc.id);
        if (vec) payload[doc.id] = vec;
      }
      fs.writeFileSync(this.cacheFilePath, JSON.stringify(payload), 'utf-8');
    } catch (err) {
      console.warn('Could not persist KB embeddings cache:', err instanceof Error ? err.message : err);
    }
  }

  async initEmbeddings(): Promise<void> {
    if (this.embeddingsReady || !this.docs.length) return;
    if (this.embeddingInitPromise) return this.embeddingInitPromise;

    const ai = getGeminiClient();
    if (!ai) return;

    this.embeddingInitPromise = (async () => {
      try {
        const missing = this.docs.filter((doc) => !this.docEmbeddings.has(doc.id));
        if (missing.length > 0) {
          const batchSize = 16;
          for (let i = 0; i < missing.length; i += batchSize) {
            const batch = missing.slice(i, i + batchSize);
            const res = await ai.models.embedContent({
              model: EMBEDDING_MODEL,
              contents: batch.map((d) => d.embedText),
            });
            const embeddings = res.embeddings || [];
            batch.forEach((doc, idx) => {
              const values = embeddings[idx]?.values;
              if (Array.isArray(values) && values.length > 0) {
                this.docEmbeddings.set(doc.id, values);
              }
            });
          }
          this.persistCachedEmbeddings();
        }
        this.embeddingsReady = this.docs.every((d) => this.docEmbeddings.has(d.id));
      } catch (err) {
        console.warn(
          'Semantic embedding initialization skipped (falling back to BM25+):',
          err instanceof Error ? err.message : err
        );
      } finally {
        this.embeddingInitPromise = null;
      }
    })();

    return this.embeddingInitPromise;
  }

  private async embedQuery(query: string): Promise<number[] | null> {
    if (!this.embeddingsReady) return null;
    const normalized = query.trim().toLowerCase();
    const cached = this.queryEmbeddingCache.get(normalized);
    if (cached) return cached;

    const ai = getGeminiClient();
    if (!ai) return null;

    try {
      const res = await ai.models.embedContent({
        model: EMBEDDING_MODEL,
        contents: [query.trim()],
      });
      const values = res.embeddings?.[0]?.values;
      if (Array.isArray(values) && values.length > 0) {
        if (this.queryEmbeddingCache.size >= 200) {
          const oldest = this.queryEmbeddingCache.keys().next().value;
          if (oldest) this.queryEmbeddingCache.delete(oldest);
        }
        this.queryEmbeddingCache.set(normalized, values);
        return values;
      }
    } catch {
      // Fallback cleanly to lexical ranking
    }
    return null;
  }

  isReady(): boolean {
    return this.loaded && this.docs.length > 0;
  }

  getStats(): {
    doc_count: number;
    bm25_ready: boolean;
    semantic_embeddings_ready: boolean;
    embedded_count: number;
  } {
    return {
      doc_count: this.docs.length,
      bm25_ready: this.isReady(),
      semantic_embeddings_ready: this.embeddingsReady,
      embedded_count: this.docEmbeddings.size,
    };
  }

  private scoreLexical(query: string): Array<{ doc: KnowledgeDoc; rawScore: number; coverage: number }> {
    const expanded = expandQuery(query);
    const queryTokens = tokenize(expanded);
    if (!queryTokens.length) return [];

    const uniqueQueryTokens = Array.from(new Set(queryTokens));
    const queryBigrams = makeBigrams(tokenize(query));
    const k1 = 1.5;
    const b = 0.75;
    const n = this.docs.length;

    const countTokens = (arr: string[]): Map<string, number> => {
      const m = new Map<string, number>();
      for (const t of arr) m.set(t, (m.get(t) || 0) + 1);
      return m;
    };

    return this.docs.map((doc) => {
      const qTf = countTokens(doc.questionTokens);
      const kTf = countTokens(doc.keywordTokens);
      const mTf = countTokens(doc.metaTokens);
      const aTf = countTokens(doc.answerTokens);

      let rawScore = 0;
      let matchedCount = 0;

      for (const qt of uniqueQueryTokens) {
        const weightedTf =
          (qTf.get(qt) || 0) * 2.2 +
          (kTf.get(qt) || 0) * 2.0 +
          (mTf.get(qt) || 0) * 1.5 +
          (aTf.get(qt) || 0) * 1.0;

        if (weightedTf === 0) continue;
        matchedCount++;
        const df = this.docFreq.get(qt) || 0;
        const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
        const denom = weightedTf + k1 * (1 - b + b * (doc.docLength / this.avgDocLen));
        rawScore += idf * ((weightedTf * (k1 + 1)) / denom);
      }

      if (queryBigrams.size > 0) {
        let bigramHits = 0;
        for (const bg of queryBigrams) {
          if (doc.bigrams.has(bg)) bigramHits++;
        }
        rawScore += bigramHits * 0.45;
      }

      const coverage = matchedCount / uniqueQueryTokens.length;
      return { doc, rawScore, coverage };
    });
  }

  private formatDocForLanguage(
    doc: KnowledgeDoc,
    language: RetrievalLanguage
  ): { source: string; text: string } {
    if (language === 'am' && doc.questionAm && doc.answerAm) {
      return {
        source: doc.sourceAm || doc.sourceLabel,
        text: `ጥያቄ: ${doc.questionAm}\nመልስ: ${doc.answerAm}`,
      };
    }
    if (language === 'om' && doc.questionOm && doc.answerOm) {
      return {
        source: doc.sourceOm || doc.sourceLabel,
        text: `Gaaffii: ${doc.questionOm}\nDeebii: ${doc.answerOm}`,
      };
    }
    return {
      source: doc.sourceLabel,
      text: doc.text,
    };
  }

  private finalizeRanking(
    candidates: Array<{
      doc: KnowledgeDoc;
      lexicalScore: number;
      lexicalCoverage: number;
      semanticScore: number;
      fusedScore: number;
      displayScore: number;
    }>,
    topK: number,
    mode: 'hybrid' | 'lexical',
    language: RetrievalLanguage = 'en'
  ): RetrievalResult {
    const selected: typeof candidates = [];
    for (const candidate of candidates) {
      if (candidate.displayScore < 0.28) continue;
      const isDuplicate = selected.some(
        (chosen) => jaccardSimilarity(chosen.doc.allTokens, candidate.doc.allTokens) > 0.72
      );
      if (isDuplicate) continue;
      selected.push(candidate);
      if (selected.length >= topK) break;
    }

    if (!selected.length) {
      return { context: '', sources: [], confidence: 'low', mode };
    }

    const topScore = selected[0].displayScore;
    const confidence: 'high' | 'medium' | 'low' =
      topScore >= 0.72 ? 'high' : topScore >= 0.48 ? 'medium' : 'low';

    const context = selected
      .map((item, idx) => {
        const localized = this.formatDocForLanguage(item.doc, language);
        return `[Source #${idx + 1} | ${localized.source} | Match: ${Math.round(item.displayScore * 100)}%]\n${localized.text}`;
      })
      .join('\n\n');

    const sources: RetrievalSource[] = selected.slice(0, 3).map((item) => {
      const localized = this.formatDocForLanguage(item.doc, language);
      return {
        text: localized.text.slice(0, 320),
        score: Math.round(item.displayScore * 10000) / 10000,
        source: localized.source,
        category: item.doc.category,
      };
    });

    return { context, sources, confidence, mode };
  }

  private applyBranchOverlay(query: string, base: RetrievalResult): RetrievalResult {
    const excerpt = buildBranchKnowledgeExcerpt(query);
    if (!excerpt) return base;

    const branchSource: RetrievalSource = {
      text: excerpt.sourceSnippet,
      score: excerpt.matchedCount > 0 ? 0.98 : 0.93,
      source: excerpt.sourceTitle,
      category: 'Branches',
    };

    const mergedContext = base.context
      ? `${excerpt.contextBlock}\n\n${base.context}`
      : excerpt.contextBlock;

    const mergedSources = [branchSource, ...base.sources].slice(0, 3);
    const nextConfidence =
      excerpt.matchedCount > 0 || base.confidence === 'low' ? 'high' : base.confidence;

    return {
      ...base,
      context: mergedContext,
      sources: mergedSources,
      confidence: nextConfidence,
      branches: excerpt.branches,
    };
  }

  /** Synchronous lexical retrieval (BM25+ with field weights & bigrams). */
  retrieve(query: string, topK = 5, language: RetrievalLanguage = 'en'): RetrievalResult {
    if (!this.docs.length) {
      return this.applyBranchOverlay(query, {
        context: '',
        sources: [],
        confidence: 'low',
        mode: 'lexical',
      });
    }

    const lexical = this.scoreLexical(query)
      .filter((item) => item.rawScore > 0.35)
      .sort((a, b) => b.rawScore - a.rawScore)
      .map((item) => {
        const displayScore = Math.min(
          0.99,
          0.18 + 0.81 * Math.min(1, item.coverage * 0.48 + item.rawScore / 9.5)
        );
        return {
          doc: item.doc,
          lexicalScore: item.rawScore,
          lexicalCoverage: item.coverage,
          semanticScore: 0,
          fusedScore: item.rawScore,
          displayScore,
        };
      });

    return this.applyBranchOverlay(query, this.finalizeRanking(lexical, topK, 'lexical', language));
  }

  /** Hybrid retrieval: combines gemini-embedding-2 cosine similarity + field-weighted BM25+ via RRF. */
  async retrieveHybrid(
    query: string,
    history: StoredMessage[] = [],
    topK = 5,
    language: RetrievalLanguage = 'en'
  ): Promise<RetrievalResult> {
    if (!this.docs.length) {
      return this.applyBranchOverlay(query, {
        context: '',
        sources: [],
        confidence: 'low',
        mode: 'lexical',
      });
    }

    const effectiveQuery = buildContextualQuery(query, history);
    const cacheable = history.length === 0 && effectiveQuery.length > 0 && effectiveQuery.length <= 280;
    const cacheKey = cacheable ? `${language}:${topK}:${effectiveQuery.toLowerCase()}` : '';

    if (cacheable) {
      const cached = await cacheGetJson<RetrievalResult>('rag', cacheKey);
      if (cached) {
        return cached;
      }
    }

    if (!this.embeddingsReady && getGeminiClient()) {
      await this.initEmbeddings();
    }

    const lexicalScored = this.scoreLexical(effectiveQuery);
    const queryVec = await this.embedQuery(effectiveQuery);

    if (!queryVec || !this.embeddingsReady) {
      const lexicalResult = this.retrieve(effectiveQuery, topK, language);
      if (cacheable) {
        await cacheSetJson('rag', cacheKey, lexicalResult, 180);
      }
      return lexicalResult;
    }

    const lexicalRanked = [...lexicalScored]
      .filter((x) => x.rawScore > 0)
      .sort((a, b) => b.rawScore - a.rawScore);
    const lexicalRankMap = new Map<string, number>();
    lexicalRanked.forEach((item, idx) => lexicalRankMap.set(item.doc.id, idx + 1));

    const lexicalDataMap = new Map<string, { rawScore: number; coverage: number }>();
    lexicalScored.forEach((item) =>
      lexicalDataMap.set(item.doc.id, { rawScore: item.rawScore, coverage: item.coverage })
    );

    const semanticRanked = this.docs
      .map((doc) => {
        const vec = this.docEmbeddings.get(doc.id);
        return {
          doc,
          sim: vec ? cosineSimilarity(queryVec, vec) : 0,
        };
      })
      .sort((a, b) => b.sim - a.sim);

    const semanticRankMap = new Map<string, number>();
    const semanticScoreMap = new Map<string, number>();
    semanticRanked.forEach((item, idx) => {
      semanticRankMap.set(item.doc.id, idx + 1);
      semanticScoreMap.set(item.doc.id, item.sim);
    });

    const RRF_K = 24;
    const fused = this.docs.map((doc) => {
      const semRank = semanticRankMap.get(doc.id) ?? 999;
      const lexRank = lexicalRankMap.get(doc.id);
      const semSim = semanticScoreMap.get(doc.id) ?? 0;
      const lexData = lexicalDataMap.get(doc.id) ?? { rawScore: 0, coverage: 0 };

      const semRrf = 0.58 / (RRF_K + semRank);
      const lexRrf = lexRank ? 0.42 / (RRF_K + lexRank) : 0;
      const fusedScore = semRrf + lexRrf;

      const lexNorm =
        lexData.rawScore > 0
          ? Math.min(1, lexData.coverage * 0.6 + lexData.rawScore / 7.5)
          : 0;
      const semNorm = Math.max(0, Math.min(1, (semSim - 0.25) / 0.55));
      const displayScore = Math.min(0.99, 0.25 + 0.74 * Math.max(semNorm * 0.75 + lexNorm * 0.25, semNorm));

      return {
        doc,
        lexicalScore: lexData.rawScore,
        lexicalCoverage: lexData.coverage,
        semanticScore: semSim,
        fusedScore,
        displayScore,
      };
    });

    fused.sort((a, b) => b.fusedScore - a.fusedScore);
    const result = this.applyBranchOverlay(
      effectiveQuery,
      this.finalizeRanking(fused, topK, 'hybrid', language)
    );
    if (cacheable) {
      await cacheSetJson('rag', cacheKey, result, 180);
    }
    return result;
  }
}

export const knowledgeBase = new KnowledgeBase();
