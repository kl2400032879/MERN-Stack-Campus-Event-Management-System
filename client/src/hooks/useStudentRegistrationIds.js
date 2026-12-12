import { useEffect, useState } from 'react'
import { getApiErrorMessage } from '../api/client.js'
import { listRegistrations } from '../api/events.js'
import { useSession } from '../auth/useSession.js'

export function useStudentRegistrationIds() {
  const { user } = useSession()
  const userId = String(user?.id || user?._id || '')
  const [registrationState, setRegistrationState] = useState({
    userId: '',
    ids: [],
    errorMessage: '',
  })

  useEffect(() => {
    if (user?.role !== 'student' || !userId) return undefined
    let active = true

    listRegistrations()
      .then((registrations) => {
        if (active) {
          setRegistrationState({
            userId,
            ids: registrations
              .filter((registration) => registration.status === 'registered')
              .map((registration) => String(registration.event?._id || registration.event)),
            errorMessage: '',
          })
        }
      })
      .catch((error) => {
        if (active) {
          setRegistrationState({
            userId,
            ids: [],
            errorMessage: getApiErrorMessage(error, 'Your registration status could not be loaded.'),
          })
        }
      })

    return () => { active = false }
  }, [user?.role, userId])

  const currentState = registrationState.userId === userId
    ? registrationState
    : { ids: [], errorMessage: '' }

  function markRegistered(eventId) {
    setRegistrationState((current) => ({
      userId,
      ids: current.userId === userId && current.ids.includes(eventId)
        ? current.ids
        : [...(current.userId === userId ? current.ids : []), eventId],
      errorMessage: current.userId === userId ? current.errorMessage : '',
    }))
  }

  return {
    registeredIds: user?.role === 'student' ? currentState.ids : [],
    registrationStatusError: user?.role === 'student' ? currentState.errorMessage : '',
    markRegistered,
  }
}
