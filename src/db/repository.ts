import { and, count, desc, eq, ilike, lt, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  adminAuditLogs,
  adminUsers,
  conversations,
  documentAnalyses,
  feedbackEntries,
  knowledgeEntries,
  messages,
  systemSettings,
  users,
} from './schema.ts';

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string | null
) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email: email || `${uid}@awash.local`,
        displayName: displayName ?? null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: email || `${uid}@awash.local`,
          ...(displayName !== undefined ? { displayName } : {}),
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listUserConversations(uid: string) {
  try {
    const rows = await db
      .select({
        id: conversations.id,
        sessionId: conversations.sessionId,
        title: conversations.title,
        updatedAt: conversations.updatedAt,
        messageCount: count(messages.id),
      })
      .from(conversations)
      .innerJoin(users, eq(conversations.userId, users.id))
      .leftJoin(messages, eq(messages.conversationId, conversations.id))
      .where(eq(users.uid, uid))
      .groupBy(conversations.id, conversations.sessionId, conversations.title, conversations.updatedAt)
      .orderBy(desc(conversations.updatedAt))
      .limit(30);

    return rows.map((r) => ({
      ...r,
      messageCount: Number(r.messageCount) || 0,
    }));
  } catch (error) {
    console.error('Failed to list user conversations:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getConversationMessagesForUser(uid: string, sessionId: string) {
  try {
    const convRows = await db
      .select({
        id: conversations.id,
        sessionId: conversations.sessionId,
        title: conversations.title,
      })
      .from(conversations)
      .innerJoin(users, eq(conversations.userId, users.id))
      .where(and(eq(users.uid, uid), eq(conversations.sessionId, sessionId)))
      .limit(1);

    if (convRows.length === 0) return [];

    const msgRows = await db
      .select({
        id: messages.id,
        role: messages.role,
        content: messages.content,
        sourcesJson: messages.sourcesJson,
        feedback: messages.feedback,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .where(eq(messages.conversationId, convRows[0].id))
      .orderBy(messages.id);

    return msgRows.map((m) => ({
      id: `db-${m.id}`,
      role: m.role === 'assistant' ? 'bot' : 'user',
      content: m.content,
      sources: m.sourcesJson ? JSON.parse(m.sourcesJson) : [],
      feedback: m.feedback,
      created_at: m.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to fetch conversation messages:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function saveConversationTurnForUser(
  uid: string,
  email: string,
  sessionId: string,
  userMessage: string,
  assistantMessage: string,
  sources: Array<{ text: string; score: number; source: string }> = []
) {
  try {
    const user = await getOrCreateUser(uid, email);
    const trimmedTitle = userMessage.trim().replace(/\s+/g, ' ');
    const title = trimmedTitle.length > 48 ? `${trimmedTitle.slice(0, 48)}…` : trimmedTitle || 'New inquiry';

    const existing = await db
      .select({ id: conversations.id, userId: conversations.userId })
      .from(conversations)
      .where(eq(conversations.sessionId, sessionId))
      .limit(1);

    let conversationId: number;
    if (existing.length === 0) {
      const inserted = await db
        .insert(conversations)
        .values({
          sessionId,
          userId: user.id,
          title,
        })
        .returning({ id: conversations.id });
      conversationId = inserted[0].id;
    } else {
      if (existing[0].userId !== user.id) {
        throw new Error('Access denied for conversation session.');
      }
      conversationId = existing[0].id;
      await db
        .update(conversations)
        .set({ updatedAt: new Date() })
        .where(eq(conversations.id, conversationId));
    }

    await db.insert(messages).values([
      {
        conversationId,
        role: 'user',
        content: userMessage,
      },
      {
        conversationId,
        role: 'assistant',
        content: assistantMessage,
        sourcesJson: sources.length > 0 ? JSON.stringify(sources) : null,
      },
    ]);
  } catch (error) {
    console.error('Failed to persist conversation turn:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function deleteUserConversation(uid: string, sessionId: string) {
  try {
    const convRows = await db
      .select({ id: conversations.id })
      .from(conversations)
      .innerJoin(users, eq(conversations.userId, users.id))
      .where(and(eq(users.uid, uid), eq(conversations.sessionId, sessionId)))
      .limit(1);

    if (convRows.length === 0) return false;

    await db.delete(conversations).where(eq(conversations.id, convRows[0].id));
    return true;
  } catch (error) {
    console.error('Failed to delete conversation:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function saveUserFeedback(
  uid: string | null,
  email: string | null,
  sessionId: string | null,
  rating: number,
  comment: string | null
) {
  try {
    let userId: number | null = null;
    if (uid) {
      const user = await getOrCreateUser(uid, email || '');
      userId = user.id;
    }
    await db.insert(feedbackEntries).values({
      userId,
      sessionId,
      rating,
      comment,
    });
  } catch (error) {
    console.error('Failed to save feedback:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function saveDocumentAnalysisRecord(
  uid: string,
  email: string,
  params: {
    fileName: string;
    mimeType: string;
    fileSize: number;
    summary: string;
    structuredData: Record<string, unknown>;
  }
) {
  try {
    const user = await getOrCreateUser(uid, email);
    const inserted = await db
      .insert(documentAnalyses)
      .values({
        userId: user.id,
        fileName: params.fileName,
        mimeType: params.mimeType,
        fileSize: params.fileSize,
        summary: params.summary,
        structuredDataJson: JSON.stringify(params.structuredData),
      })
      .returning();
    return inserted[0];
  } catch (error) {
    console.error('Failed to save document analysis:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listUserDocumentAnalyses(uid: string) {
  try {
    const rows = await db
      .select({
        id: documentAnalyses.id,
        fileName: documentAnalyses.fileName,
        mimeType: documentAnalyses.mimeType,
        fileSize: documentAnalyses.fileSize,
        summary: documentAnalyses.summary,
        structuredDataJson: documentAnalyses.structuredDataJson,
        createdAt: documentAnalyses.createdAt,
      })
      .from(documentAnalyses)
      .innerJoin(users, eq(documentAnalyses.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(documentAnalyses.createdAt))
      .limit(20);

    return rows.map((r) => ({
      id: r.id,
      fileName: r.fileName,
      mimeType: r.mimeType,
      fileSize: r.fileSize,
      summary: r.summary,
      structuredData: r.structuredDataJson ? JSON.parse(r.structuredDataJson) : null,
      createdAt: r.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Failed to fetch document analyses:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

// ============================================================
// Admin Users & Access Control
// ============================================================

export async function countAdminUsers(): Promise<number> {
  const rows = await db.select({ total: count(adminUsers.id) }).from(adminUsers);
  return Number(rows[0]?.total || 0);
}

export async function findAdminUserByEmail(email: string) {
  const rows = await db
    .select()
    .from(adminUsers)
    .where(eq(adminUsers.email, email.toLowerCase()))
    .limit(1);
  return rows[0] || null;
}

export async function findAdminUserById(id: number) {
  const rows = await db.select().from(adminUsers).where(eq(adminUsers.id, id)).limit(1);
  return rows[0] || null;
}

export async function listAdminUsers() {
  const rows = await db
    .select({
      id: adminUsers.id,
      email: adminUsers.email,
      displayName: adminUsers.displayName,
      role: adminUsers.role,
      status: adminUsers.status,
      lastLoginAt: adminUsers.lastLoginAt,
      createdAt: adminUsers.createdAt,
      updatedAt: adminUsers.updatedAt,
    })
    .from(adminUsers)
    .orderBy(adminUsers.id);

  return rows.map((r) => ({
    ...r,
    lastLoginAt: r.lastLoginAt ? r.lastLoginAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function createAdminUser(params: {
  email: string;
  displayName: string;
  role: string;
  passwordHash: string;
  status?: string;
}) {
  const inserted = await db
    .insert(adminUsers)
    .values({
      email: params.email.toLowerCase(),
      displayName: params.displayName,
      role: params.role,
      passwordHash: params.passwordHash,
      status: params.status || 'active',
    })
    .returning({
      id: adminUsers.id,
      email: adminUsers.email,
      displayName: adminUsers.displayName,
      role: adminUsers.role,
      status: adminUsers.status,
      createdAt: adminUsers.createdAt,
    });
  return inserted[0];
}

export async function updateAdminUser(
  id: number,
  patch: {
    displayName?: string;
    role?: string;
    status?: string;
    passwordHash?: string;
  }
) {
  const updated = await db
    .update(adminUsers)
    .set({
      ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
      ...(patch.role !== undefined ? { role: patch.role } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.passwordHash !== undefined ? { passwordHash: patch.passwordHash } : {}),
      updatedAt: new Date(),
    })
    .where(eq(adminUsers.id, id))
    .returning({
      id: adminUsers.id,
      email: adminUsers.email,
      displayName: adminUsers.displayName,
      role: adminUsers.role,
      status: adminUsers.status,
      lastLoginAt: adminUsers.lastLoginAt,
      createdAt: adminUsers.createdAt,
      updatedAt: adminUsers.updatedAt,
    });
  return updated[0] || null;
}

export async function deleteAdminUser(id: number): Promise<boolean> {
  const deleted = await db
    .delete(adminUsers)
    .where(eq(adminUsers.id, id))
    .returning({ id: adminUsers.id });
  return deleted.length > 0;
}

export async function updateAdminLastLogin(id: number): Promise<void> {
  await db
    .update(adminUsers)
    .set({ lastLoginAt: new Date() })
    .where(eq(adminUsers.id, id));
}

// ============================================================
// Knowledge Base CMS
// ============================================================

export interface KnowledgeEntryInput {
  slug: string;
  department: string;
  category: string;
  keywords?: string;
  questionEn: string;
  answerEn: string;
  questionAm?: string;
  answerAm?: string;
  questionOm?: string;
  answerOm?: string;
  status?: string;
  owner?: string;
  updatedBy?: string;
}

export async function countKnowledgeEntries(): Promise<number> {
  const rows = await db.select({ total: count(knowledgeEntries.id) }).from(knowledgeEntries);
  return Number(rows[0]?.total || 0);
}

export async function seedKnowledgeEntriesIfEmpty(items: KnowledgeEntryInput[]): Promise<number> {
  const existingCount = await countKnowledgeEntries();
  if (existingCount > 0 || items.length === 0) return 0;

  let insertedCount = 0;
  for (const item of items) {
    try {
      await db
        .insert(knowledgeEntries)
        .values({
          slug: item.slug,
          department: item.department,
          category: item.category,
          keywords: item.keywords || '',
          questionEn: item.questionEn,
          answerEn: item.answerEn,
          questionAm: item.questionAm || '',
          answerAm: item.answerAm || '',
          questionOm: item.questionOm || '',
          answerOm: item.answerOm || '',
          status: item.status || 'published',
          owner: item.owner || 'Admin Desk',
          updatedBy: item.updatedBy || 'seed',
        })
        .onConflictDoNothing({ target: knowledgeEntries.slug });
      insertedCount++;
    } catch {
      // Skip duplicate slug collisions
    }
  }
  return insertedCount;
}

export async function listKnowledgeEntries(filters?: {
  search?: string;
  department?: string;
  status?: string;
}) {
  const conditions = [];
  if (filters?.department && filters.department !== 'all') {
    conditions.push(eq(knowledgeEntries.department, filters.department));
  }
  if (filters?.status && filters.status !== 'all') {
    conditions.push(eq(knowledgeEntries.status, filters.status));
  }
  if (filters?.search?.trim()) {
    const term = `%${filters.search.trim()}%`;
    conditions.push(
      or(
        ilike(knowledgeEntries.questionEn, term),
        ilike(knowledgeEntries.answerEn, term),
        ilike(knowledgeEntries.questionAm, term),
        ilike(knowledgeEntries.questionOm, term),
        ilike(knowledgeEntries.keywords, term),
        ilike(knowledgeEntries.category, term)
      )
    );
  }

  const rows = await db
    .select()
    .from(knowledgeEntries)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(knowledgeEntries.updatedAt), knowledgeEntries.id);

  return rows.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function createKnowledgeEntry(input: KnowledgeEntryInput) {
  const inserted = await db
    .insert(knowledgeEntries)
    .values({
      slug: input.slug,
      department: input.department,
      category: input.category,
      keywords: input.keywords || '',
      questionEn: input.questionEn,
      answerEn: input.answerEn,
      questionAm: input.questionAm || '',
      answerAm: input.answerAm || '',
      questionOm: input.questionOm || '',
      answerOm: input.answerOm || '',
      status: input.status || 'published',
      owner: input.owner || 'Admin Desk',
      updatedBy: input.updatedBy || 'admin',
    })
    .returning();

  const r = inserted[0];
  return {
    ...r,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

export async function updateKnowledgeEntry(
  id: number,
  patch: Partial<KnowledgeEntryInput>
) {
  const updated = await db
    .update(knowledgeEntries)
    .set({
      ...(patch.department !== undefined ? { department: patch.department } : {}),
      ...(patch.category !== undefined ? { category: patch.category } : {}),
      ...(patch.keywords !== undefined ? { keywords: patch.keywords } : {}),
      ...(patch.questionEn !== undefined ? { questionEn: patch.questionEn } : {}),
      ...(patch.answerEn !== undefined ? { answerEn: patch.answerEn } : {}),
      ...(patch.questionAm !== undefined ? { questionAm: patch.questionAm } : {}),
      ...(patch.answerAm !== undefined ? { answerAm: patch.answerAm } : {}),
      ...(patch.questionOm !== undefined ? { questionOm: patch.questionOm } : {}),
      ...(patch.answerOm !== undefined ? { answerOm: patch.answerOm } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.owner !== undefined ? { owner: patch.owner } : {}),
      ...(patch.updatedBy !== undefined ? { updatedBy: patch.updatedBy } : {}),
      updatedAt: new Date(),
    })
    .where(eq(knowledgeEntries.id, id))
    .returning();

  if (!updated[0]) return null;
  const r = updated[0];
  return {
    ...r,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

export async function deleteKnowledgeEntry(id: number): Promise<boolean> {
  const deleted = await db
    .delete(knowledgeEntries)
    .where(eq(knowledgeEntries.id, id))
    .returning({ id: knowledgeEntries.id });
  return deleted.length > 0;
}

// ============================================================
// System Settings & Audit Logs
// ============================================================

export async function getSystemSetting(key: string) {
  const rows = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, key))
    .limit(1);
  return rows[0] || null;
}

export async function listSystemSettings() {
  const rows = await db.select().from(systemSettings).orderBy(systemSettings.key);
  return rows.map((r) => ({
    ...r,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function upsertSystemSetting(
  key: string,
  valueJson: string,
  updatedBy: string
) {
  const rows = await db
    .insert(systemSettings)
    .values({
      key,
      valueJson,
      updatedBy,
    })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: {
        valueJson,
        updatedBy,
        updatedAt: new Date(),
      },
    })
    .returning();
  return rows[0];
}

export async function insertAuditLog(entry: {
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  summary: string;
  ipAddress?: string | null;
}) {
  try {
    await db.insert(adminAuditLogs).values({
      actorEmail: entry.actorEmail,
      actorRole: entry.actorRole,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId ?? null,
      summary: entry.summary.slice(0, 500),
      ipAddress: entry.ipAddress ?? null,
    });
  } catch (err) {
    console.warn('Failed to write audit log:', err instanceof Error ? err.message : err);
  }
}

export async function listAuditLogs(filters?: { action?: string; limit?: number }) {
  const limit = Math.min(200, Math.max(10, filters?.limit || 80));
  const whereClause =
    filters?.action && filters.action !== 'all'
      ? eq(adminAuditLogs.action, filters.action)
      : undefined;

  const rows = await db
    .select()
    .from(adminAuditLogs)
    .where(whereClause)
    .orderBy(desc(adminAuditLogs.createdAt), desc(adminAuditLogs.id))
    .limit(limit);

  return rows.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
  }));
}

// ============================================================
// Admin Overview, Conversations, Feedback & Documents
// ============================================================

export async function getAdminDashboardStats() {
  const [
    convRows,
    msgRows,
    docRows,
    kbRows,
    adminRows,
    fbStatsRows,
    recentConvRows,
  ] = await Promise.all([
    db.select({ total: count(conversations.id) }).from(conversations),
    db.select({ total: count(messages.id) }).from(messages),
    db.select({ total: count(documentAnalyses.id) }).from(documentAnalyses),
    db
      .select({
        status: knowledgeEntries.status,
        total: count(knowledgeEntries.id),
      })
      .from(knowledgeEntries)
      .groupBy(knowledgeEntries.status),
    db
      .select({
        status: adminUsers.status,
        total: count(adminUsers.id),
      })
      .from(adminUsers)
      .groupBy(adminUsers.status),
    db
      .select({
        total: count(feedbackEntries.id),
        avgRating: sql<string>`COALESCE(AVG(${feedbackEntries.rating}), 0)`,
        positiveCount: sql<number>`COUNT(*) FILTER (WHERE ${feedbackEntries.rating} >= 4)`,
        negativeCount: sql<number>`COUNT(*) FILTER (WHERE ${feedbackEntries.rating} <= 2)`,
      })
      .from(feedbackEntries),
    db
      .select({
        day: sql<string>`TO_CHAR(DATE_TRUNC('day', ${messages.createdAt}), 'YYYY-MM-DD')`,
        total: count(messages.id),
      })
      .from(messages)
      .where(sql`${messages.createdAt} >= NOW() - INTERVAL '7 days'`)
      .groupBy(sql`DATE_TRUNC('day', ${messages.createdAt})`)
      .orderBy(sql`DATE_TRUNC('day', ${messages.createdAt})`),
  ]);

  const kbByStatus: Record<string, number> = {};
  for (const row of kbRows) {
    kbByStatus[row.status] = Number(row.total) || 0;
  }
  const adminsByStatus: Record<string, number> = {};
  for (const row of adminRows) {
    adminsByStatus[row.status] = Number(row.total) || 0;
  }

  const fb = fbStatsRows[0];
  return {
    totalConversations: Number(convRows[0]?.total || 0),
    totalMessages: Number(msgRows[0]?.total || 0),
    totalDocuments: Number(docRows[0]?.total || 0),
    kbPublished: kbByStatus.published || 0,
    kbDraft: kbByStatus.draft || 0,
    kbArchived: kbByStatus.archived || 0,
    activeAdmins: adminsByStatus.active || 0,
    suspendedAdmins: adminsByStatus.suspended || 0,
    feedbackTotal: Number(fb?.total || 0),
    feedbackAvgRating: Math.round(Number(fb?.avgRating || 0) * 100) / 100,
    feedbackPositive: Number(fb?.positiveCount || 0),
    feedbackNegative: Number(fb?.negativeCount || 0),
    dailyMessages: recentConvRows.map((r) => ({
      day: r.day,
      count: Number(r.total) || 0,
    })),
  };
}

export async function listAllConversationsAdmin(filters?: { search?: string; limit?: number }) {
  const limit = Math.min(100, Math.max(10, filters?.limit || 50));
  const searchTerm = filters?.search?.trim();
  const whereClause = searchTerm
    ? or(
        ilike(conversations.title, `%${searchTerm}%`),
        ilike(conversations.sessionId, `%${searchTerm}%`),
        ilike(users.email, `%${searchTerm}%`)
      )
    : undefined;

  const rows = await db
    .select({
      id: conversations.id,
      sessionId: conversations.sessionId,
      title: conversations.title,
      userEmail: users.email,
      createdAt: conversations.createdAt,
      updatedAt: conversations.updatedAt,
      messageCount: count(messages.id),
    })
    .from(conversations)
    .innerJoin(users, eq(conversations.userId, users.id))
    .leftJoin(messages, eq(messages.conversationId, conversations.id))
    .where(whereClause)
    .groupBy(
      conversations.id,
      conversations.sessionId,
      conversations.title,
      users.email,
      conversations.createdAt,
      conversations.updatedAt
    )
    .orderBy(desc(conversations.updatedAt))
    .limit(limit);

  return rows.map((r) => ({
    ...r,
    messageCount: Number(r.messageCount) || 0,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function getConversationDetailAdmin(sessionId: string) {
  const convRows = await db
    .select({
      id: conversations.id,
      sessionId: conversations.sessionId,
      title: conversations.title,
      createdAt: conversations.createdAt,
      updatedAt: conversations.updatedAt,
    })
    .from(conversations)
    .where(eq(conversations.sessionId, sessionId))
    .limit(1);

  if (convRows.length === 0) return null;

  const msgRows = await db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, convRows[0].id))
    .orderBy(messages.id);

  return {
    ...convRows[0],
    createdAt: convRows[0].createdAt.toISOString(),
    updatedAt: convRows[0].updatedAt.toISOString(),
    messages: msgRows.map((m) => ({
      id: m.id,
      role: m.role === 'assistant' ? 'bot' : 'user',
      content: m.content,
      sources: m.sourcesJson ? JSON.parse(m.sourcesJson) : [],
      feedback: m.feedback,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}

export async function deleteConversationAdmin(sessionId: string): Promise<boolean> {
  const deleted = await db
    .delete(conversations)
    .where(eq(conversations.sessionId, sessionId))
    .returning({ id: conversations.id });
  return deleted.length > 0;
}

export async function listAllFeedbackAdmin(filters?: { ratingFilter?: 'all' | 'positive' | 'negative' }) {
  const whereClause =
    filters?.ratingFilter === 'positive'
      ? sql`${feedbackEntries.rating} >= 4`
      : filters?.ratingFilter === 'negative'
      ? sql`${feedbackEntries.rating} <= 2`
      : undefined;

  const rows = await db
    .select()
    .from(feedbackEntries)
    .where(whereClause)
    .orderBy(desc(feedbackEntries.createdAt), desc(feedbackEntries.id))
    .limit(100);

  return rows.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function deleteFeedbackAdmin(id: number): Promise<boolean> {
  const deleted = await db
    .delete(feedbackEntries)
    .where(eq(feedbackEntries.id, id))
    .returning({ id: feedbackEntries.id });
  return deleted.length > 0;
}

export async function listAllDocumentsAdmin(filters?: { search?: string }) {
  const searchTerm = filters?.search?.trim();
  const whereClause = searchTerm
    ? or(
        ilike(documentAnalyses.fileName, `%${searchTerm}%`),
        ilike(documentAnalyses.summary, `%${searchTerm}%`)
      )
    : undefined;

  const rows = await db
    .select()
    .from(documentAnalyses)
    .where(whereClause)
    .orderBy(desc(documentAnalyses.createdAt), desc(documentAnalyses.id))
    .limit(60);

  return rows.map((r) => ({
    id: r.id,
    fileName: r.fileName,
    mimeType: r.mimeType,
    fileSize: r.fileSize,
    summary: r.summary,
    structuredData: r.structuredDataJson ? JSON.parse(r.structuredDataJson) : null,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function deleteDocumentAdmin(id: number): Promise<boolean> {
  const deleted = await db
    .delete(documentAnalyses)
    .where(eq(documentAnalyses.id, id))
    .returning({ id: documentAnalyses.id });
  return deleted.length > 0;
}

export async function purgeExpiredRecords(policy: {
  chatDays: number;
  docsDays: number;
  auditDays: number;
}): Promise<{ conversationsPurged: number; documentsPurged: number; auditLogsPurged: number }> {
  const now = Date.now();
  let conversationsPurged = 0;
  let documentsPurged = 0;
  let auditLogsPurged = 0;

  if (policy.chatDays > 0) {
    const cutoff = new Date(now - policy.chatDays * 86_400_000);
    const deleted = await db
      .delete(conversations)
      .where(lt(conversations.updatedAt, cutoff))
      .returning({ id: conversations.id });
    conversationsPurged = deleted.length;
  }

  if (policy.docsDays > 0) {
    const cutoff = new Date(now - policy.docsDays * 86_400_000);
    const deleted = await db
      .delete(documentAnalyses)
      .where(lt(documentAnalyses.createdAt, cutoff))
      .returning({ id: documentAnalyses.id });
    documentsPurged = deleted.length;
  }

  if (policy.auditDays > 0) {
    const cutoff = new Date(now - policy.auditDays * 86_400_000);
    const deleted = await db
      .delete(adminAuditLogs)
      .where(lt(adminAuditLogs.createdAt, cutoff))
      .returning({ id: adminAuditLogs.id });
    auditLogsPurged = deleted.length;
  }

  return { conversationsPurged, documentsPurged, auditLogsPurged };
}


