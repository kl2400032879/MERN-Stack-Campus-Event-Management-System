export function isExpiredSessionResponse(error) {
  const url = error?.config?.url || ''
  return error?.response?.status === 401
    && !url.endsWith('/auth/login')
    && !url.endsWith('/auth/logout')
}
