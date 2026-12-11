import axios from 'axios'

function getApiBaseUrl() {
  const configuredUrl = import.meta.env.VITE_API_BASE_URL?.trim()
  if (!configuredUrl) {
    return import.meta.env.DEV ? 'http://localhost:5000/api' : ''
  }

  let parsedUrl
  try {
    parsedUrl = new URL(configuredUrl)
  } catch {
    throw new Error('VITE_API_BASE_URL must be an absolute HTTP or HTTPS URL.')
  }
  if (!['http:', 'https:'].includes(parsedUrl.protocol)
    || parsedUrl.username
    || parsedUrl.password) {
    throw new Error('VITE_API_BASE_URL must be an absolute HTTP or HTTPS URL without credentials.')
  }
  if (import.meta.env.PROD
    && (parsedUrl.protocol !== 'https:'
      || ['localhost', '127.0.0.1', '[::1]'].includes(parsedUrl.hostname))) {
    throw new Error('VITE_API_BASE_URL must use a public HTTPS URL in production.')
  }

  return configuredUrl.replace(/\/+$/, '')
}

const apiBaseUrl = getApiBaseUrl()
const apiClient = axios.create({
  baseURL: apiBaseUrl || undefined,
  withCredentials: true,
})

if (!apiBaseUrl) {
  apiClient.interceptors.request.use(() => Promise.reject(Object.assign(
    new Error('VITE_API_BASE_URL is not configured for this deployment.'),
    { code: 'API_BASE_URL_MISSING' },
  )))
}

export function getApiErrorMessage(error, fallback) {
  if (error?.code === 'API_BASE_URL_MISSING') {
    return 'CampusConnect is not connected to its API. Configure VITE_API_BASE_URL and redeploy.'
  }
  if (axios.isAxiosError(error)) {
    if (error.response?.data?.error?.message) {
      return error.response.data.error.message
    }
    if (!error.response) {
      return 'Cannot reach the CampusConnect server. Check that the API is running and try again.'
    }
  }

  return fallback
}

export default apiClient
