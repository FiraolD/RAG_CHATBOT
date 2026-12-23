import axios from 'axios';
import config, { getWebClientToken } from '../config';
import { ApiError } from './api';

// Held strictly in JS memory (never localStorage or sessionStorage)
let adminBearerToken = null;
let onUnauthorizedCallback = null;

export function setAdminToken(token) {
  adminBearerToken = token || null;
}

export function getAdminToken() {
  return adminBearerToken;
}

export function setOnAdminUnauthorized(cb) {
  onUnauthorizedCallback = typeof cb === 'function' ? cb : null;
}

const adminClient = axios.create({
  baseURL: `${config.api.baseUrl}/admin`,
  headers: {
    'Content-Type': 'application/json',
    ...(config.api.key ? { 'X-API-Key': config.api.key } : {}),
  },
});

adminClient.interceptors.request.use((reqConfig) => {
  if (adminBearerToken) {
    reqConfig.headers.Authorization = `Bearer ${adminBearerToken}`;
  }
  const webToken = getWebClientToken();
  if (webToken && !reqConfig.headers['X-Web-Token']) {
    reqConfig.headers['X-Web-Token'] = webToken;
  }
  return reqConfig;
});

adminClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status || 0;
    const body = error.response?.data;
    if (status === 401 && adminBearerToken) {
      adminBearerToken = null;
      onUnauthorizedCallback?.();
    }
    throw new ApiError({
      status,
      code: body?.error_code || (status === 0 ? 'NETWORK_ERROR' : 'ADMIN_API_ERROR'),
      detail: typeof body?.detail === 'string' ? body.detail : error.message,
      retryAfter: Number(error.response?.headers?.['retry-after']) || null,
    });
  }
);

export const adminAPI = {
  authStatus: async () => (await adminClient.get('/auth/status')).data,
  setup: async ({ email, displayName, password }) => {
    const data = (await adminClient.post('/auth/setup', { email, displayName, password })).data;
    if (data?.token) setAdminToken(data.token);
    return data;
  },
  login: async ({ email, password }) => {
    const data = (await adminClient.post('/auth/login', { email, password })).data;
    if (data?.token) setAdminToken(data.token);
    return data;
  },
  logout: async () => {
    try {
      await adminClient.post('/auth/logout');
    } finally {
      setAdminToken(null);
    }
  },

  overview: async () => (await adminClient.get('/overview')).data,

  getPagesAccess: async () => (await adminClient.get('/pages-access')).data,
  savePagesAccess: async (payload) => (await adminClient.put('/pages-access', payload)).data,

  listUsers: async () => (await adminClient.get('/users')).data,
  createUser: async (payload) => (await adminClient.post('/users', payload)).data,
  updateUser: async (id, payload) => (await adminClient.patch(`/users/${id}`, payload)).data,
  deleteUser: async (id) => (await adminClient.delete(`/users/${id}`)).data,

  listKnowledge: async (params = {}) => (await adminClient.get('/knowledge', { params })).data,
  createKnowledge: async (payload) => (await adminClient.post('/knowledge', payload)).data,
  updateKnowledge: async (id, payload) => (await adminClient.put(`/knowledge/${id}`, payload)).data,
  deleteKnowledge: async (id) => (await adminClient.delete(`/knowledge/${id}`)).data,
  reindexKnowledge: async () => (await adminClient.post('/knowledge/reindex')).data,
  testKnowledgeQuery: async ({ query, language }) =>
    (await adminClient.post('/knowledge/test-query', { query, language })).data,

  getContent: async () => (await adminClient.get('/content')).data,
  saveQuoteConfig: async (payload) => (await adminClient.put('/content/quote', payload)).data,
  saveGuideContent: async (items) => (await adminClient.put('/content/guide', { items })).data,

  listBranches: async () => (await adminClient.get('/branches')).data,
  createBranch: async (payload) => (await adminClient.post('/branches', payload)).data,
  updateBranch: async (id, payload) =>
    (await adminClient.put(`/branches/${encodeURIComponent(id)}`, payload)).data,
  deleteBranch: async (id) =>
    (await adminClient.delete(`/branches/${encodeURIComponent(id)}`)).data,
  updateHeadOffice: async (payload) => (await adminClient.put('/branches/head-office', payload)).data,
  resetBranches: async () => (await adminClient.post('/branches/reset')).data,

  listConversations: async (params = {}) =>
    (await adminClient.get('/conversations', { params })).data,
  getConversation: async (sessionId) =>
    (await adminClient.get(`/conversations/${encodeURIComponent(sessionId)}`)).data,
  deleteConversation: async (sessionId) =>
    (await adminClient.delete(`/conversations/${encodeURIComponent(sessionId)}`)).data,

  listFeedback: async (params = {}) => (await adminClient.get('/feedback', { params })).data,
  deleteFeedback: async (id) => (await adminClient.delete(`/feedback/${id}`)).data,

  listDocuments: async (params = {}) => (await adminClient.get('/documents', { params })).data,
  deleteDocument: async (id) => (await adminClient.delete(`/documents/${id}`)).data,

  getSystem: async () => (await adminClient.get('/system')).data,
  saveSystem: async (payload) => (await adminClient.put('/system', payload)).data,
  runRetentionPurge: async (payload) =>
    (await adminClient.post('/system/retention-purge', payload)).data,

  listAuditLogs: async (params = {}) => (await adminClient.get('/audit-logs', { params })).data,
};
