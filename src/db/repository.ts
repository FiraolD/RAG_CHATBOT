import { and, count, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  conversations,
  documentAnalyses,
  feedbackEntries,
  messages,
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
