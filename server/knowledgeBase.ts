import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import type { StoredMessage } from './store.ts';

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
}

const EMBEDDING_MODEL = 'gemini-embedding-2';

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'do', 'does', 'did',
  'how', 'what', 'when', 'where', 'who', 'which', 'why', 'i', 'you',
  'my', 'your', 'we', 'our', 'to', 'of', 'in', 'on', 'for', 'and', 'or',
  'with', 'can', 'will', 'be', 'it', 'this', 'that', 'about', 'me', 'us',
  'please', 'tell', 'need', 'want', 'get', 'have', 'has', 'if', 'am',
]);

/** Bilingual (Amharic + Afan Oromo) and English insurance synonym expansion rules. */
const QUERY_EXPANSIONS: Array<[RegExp, string]> = [
  // Amharic & Afan Oromo domain terms
  [/መኪና|ተሽከርካሪ|konkolaataa/i, 'motor vehicle car comprehensive accident'],
  [/ሶስተኛ\s*ወገን|sadaffaa/i, 'third party liability compulsory ctp proclamation'],
  [/ይገባኛል|ጥያቄ|ካሳ|himannaa|beenyaa/i, 'claim claims report file accident settlement'],
  [/ፖሊሲ|ውል|poolisii|waliigaltee/i, 'policy coverage status renewal active'],
  [/ሁኔታ|haala/i, 'status check active verification'],
  [/አረቦን|ዋጋ|ክፍያ|kaffaltii|gatii/i, 'premium price cost calculate payment etb'],
  [/ጤና|ህክምና|ሆስፒታል|fayyaa|yaala|hospitaala/i, 'health medical inpatient outpatient hospital reimbursement'],
  [/ህይወት|ሕይወት|jireenya/i, 'life term endowment family beneficiary protection'],
  [/ንብረት|ቤት|እሳት|qabeenya|mana|ibidda/i, 'property home fire lightning flood commercial asset'],
  [/ጉዞ|ቪዛ|imala|viizaa/i, 'travel trip schengen baggage evacuation'],
  [/ቅርንጫፍ|አድራሻ|ስልክ|damee|teessoo|bilbila/i, 'branch location address contact phone support churchill'],
  [/ሰነድ|ማስረጃ|ሊብሬ|ፖሊስ|sanada|ragaa|poolisii/i, 'documents required police report libre license'],
  [/ጊዜ|መቼ|ሰዓት|yeroo|sa'aatii/i, 'settlement time duration hours process waiting'],
  [/እድሳት|ማደስ|haaromsa|haaromsuu/i, 'renewal renew expiry ncd discount'],
  [/ስረዛ|መሰረዝ|ተመላሽ|haquu|deebii/i, 'cancel cancellation refund pro rata'],
  [/ማሻሻያ|ለውጥ|jijjiirama/i, 'endorsement modify update change'],
  [/ጭነት|መርከብ|ጉምሩክ|fe'umsa|doonii/i, 'marine cargo import export transit djibouti'],
  [/ግንባታ|ማሽን|ፋብሪካ|ijaarsa|maashinii/i, 'engineering construction contractors machinery'],
  [/ዋስትና|ቦንድ|ጨረታ|wabii|caalbaasii/i, 'bond bid performance guarantee fidelity'],
  [/ቅሬታ|komii/i, 'complaint escalate dispute manager nbe'],
  [/ኢንሹራንስ|መድን|inshuraansii/i, 'policy coverage'],
  // English synonym normalization
  [/\b(car|auto|automobile|truck|bus|taxi|driver|collision|crash)\b/i, 'motor vehicle accident'],
  [/\b(deductible|co-pay|contribution)\b/i, 'excess deductible'],
  [/\b(no claim bonus|ncb|claim free|discount)\b/i, 'no claim discount ncd renewal'],
  [/\b(hospital|clinic|doctor|surgery|medicine|pharmacy|sick|maternity)\b/i, 'health medical inpatient outpatient'],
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
  /^(\s*(what|how|when|where|can|does|is|are|and|also|what about|how about)\b.*\b(it|that|this|they|them|those|one)\b|.{1,35}$)|(\b(እሱ|ይህ|እነሱ|ስንት|መቼ|kun|kana|isa|meeqa|yoom)\b)/i;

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
    .replace(/[^a-z0-9\s]/g, ' ')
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

        const dept = row.department || row.type || 'General Insurance';
        const category = row.category || 'Coverage & Policy';
        const keywords = row.keywords || '';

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

        const questionTokens = tokenize(question);
        const keywordTokens = tokenize(keywords);
        const metaTokens = tokenize(`${dept} ${category}`);
        const answerTokens = tokenize(answer);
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
    mode: 'hybrid' | 'lexical'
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
      .map(
        (item, idx) =>
          `[Source #${idx + 1} | ${item.doc.sourceLabel} | Match: ${Math.round(item.displayScore * 100)}%]\n${item.doc.text}`
      )
      .join('\n\n');

    const sources: RetrievalSource[] = selected.slice(0, 3).map((item) => ({
      text: item.doc.text.slice(0, 320),
      score: Math.round(item.displayScore * 10000) / 10000,
      source: item.doc.sourceLabel,
      category: item.doc.category,
    }));

    return { context, sources, confidence, mode };
  }

  /** Synchronous lexical retrieval (BM25+ with field weights & bigrams). */
  retrieve(query: string, topK = 5): RetrievalResult {
    if (!this.docs.length) {
      return { context: '', sources: [], confidence: 'low', mode: 'lexical' };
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

    return this.finalizeRanking(lexical, topK, 'lexical');
  }

  /** Hybrid retrieval: combines gemini-embedding-2 cosine similarity + field-weighted BM25+ via RRF. */
  async retrieveHybrid(
    query: string,
    history: StoredMessage[] = [],
    topK = 5
  ): Promise<RetrievalResult> {
    if (!this.docs.length) {
      return { context: '', sources: [], confidence: 'low', mode: 'lexical' };
    }

    const effectiveQuery = buildContextualQuery(query, history);

    if (!this.embeddingsReady && getGeminiClient()) {
      await this.initEmbeddings();
    }

    const lexicalScored = this.scoreLexical(effectiveQuery);
    const queryVec = await this.embedQuery(effectiveQuery);

    if (!queryVec || !this.embeddingsReady) {
      return this.retrieve(effectiveQuery, topK);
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
    return this.finalizeRanking(fused, topK, 'hybrid');
  }
}

export const knowledgeBase = new KnowledgeBase();
