const rawApiUrl = import.meta.env.VITE_API_URL;
const baseUrl =
  typeof rawApiUrl === 'string' &&
  rawApiUrl.trim() &&
  !rawApiUrl.startsWith('VITE_API_URL=') &&
  !rawApiUrl.includes('localhost:8000')
    ? rawApiUrl.trim()
    : '/api/v1';

const rawApiKey = import.meta.env.VITE_API_KEY;
const apiKey =
  typeof rawApiKey === 'string' && rawApiKey.trim()
    ? rawApiKey.replace(/^VITE_API_KEY=/, '').trim()
    : '';

export function getWebClientToken() {
  if (typeof document === 'undefined') return '';
  return document.querySelector('meta[name="awash-web-token"]')?.getAttribute('content') || '';
}

export default {
  api: {
    baseUrl,
    key: apiKey,
  },
  colors: {
    primary: '#004d99',
    secondary: '#c8102e'
  },
  support: {
    phone: '+251 115 570 001',
    email: 'aic@awashinsurance.com',
    address: 'Ras Abebe Aregay Street, Awash Towers, Mexico, Addis Ababa, Ethiopia'
  }
};