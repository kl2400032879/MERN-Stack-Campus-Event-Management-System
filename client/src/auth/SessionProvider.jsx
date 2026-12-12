import { useCallback, useEffect, useState } from 'react'
import apiClient from '../api/client.js'
import { isExpiredSessionResponse } from './sessionErrors.js'
import { SessionContext } from './session.js'

export function SessionProvider({ children }) {
  const [user, setUser] = useState(null)
  const [status, setStatus] = useState('loading')

  const invalidateSession = useCallback(() => {
    setUser(null)
    setStatus('anonymous')
  }, [])

  useEffect(() => {
    const interceptorId = apiClient.interceptors.response.use(
      (response) => response,
      (error) => {
        if (isExpiredSessionResponse(error)) {
          invalidateSession()
        }
        return Promise.reject(error)
      },
    )
    return () => apiClient.interceptors.response.eject(interceptorId)
  }, [invalidateSession])

  useEffect(() => {
    let active = true

    apiClient.get('/auth/me')
      .then(({ data }) => {
        if (active) {
          setUser(data.user)
          setStatus('authenticated')
        }
      })
      .catch((error) => {
        if (active) {
          setUser(null)
          setStatus(error.response?.status === 401 ? 'anonymous' : 'error')
        }
      })

    return () => {
      active = false
    }
  }, [])

  async function login(credentials) {
    const { data } = await apiClient.post('/auth/login', credentials)
    setUser(data.user)
    setStatus('authenticated')
    return data.user
  }

  async function register(details) {
    const { data } = await apiClient.post('/auth/register', details)
    setUser(data.user)
    setStatus('authenticated')
    return data
  }

  async function sendOtp(email) {
    const { data } = await apiClient.post('/auth/send-otp', { email })
    return data
  }

  async function verifyOtp(details) {
    const { data } = await apiClient.post('/auth/verify-otp', details)
    return data
  }

  async function verifyEmail(details) {
    const { data } = await apiClient.post('/auth/verify-email', details)
    setUser(data.user)
    setStatus('authenticated')
    return data.user
  }

  async function resendVerification(email) {
    const { data } = await apiClient.post('/auth/resend-verification', { email })
    return data
  }

  async function updateProfile(changes) {
    try {
      const { data } = await apiClient.patch('/auth/profile', changes)
      if (data.verificationRequired) {
        setUser(null)
        setStatus('anonymous')
      } else {
        setUser(data.user)
      }
      return data
    } catch (error) {
      if (error.response?.data?.verificationRequired) {
        setUser(null)
        setStatus('anonymous')
      }
      throw error
    }
  }

  async function logout() {
    await apiClient.post('/auth/logout')
    setUser(null)
    setStatus('anonymous')
  }

  const value = {
    user,
    status,
    login,
    register,
    sendOtp,
    verifyOtp,
    verifyEmail,
    resendVerification,
    updateProfile,
    logout,
  }

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}
