import apiClient from './client.js'

export async function listEvents(params = {}, options = {}) {
  const { data } = await apiClient.get('/events', { params, signal: options.signal })
  return data.events
}

export async function listManagedEvents() {
  const { data } = await apiClient.get('/events/manage')
  return data.events
}

export async function getEvent(eventId) {
  const { data } = await apiClient.get(`/events/${eventId}`)
  return data.event
}

export async function listRegistrations() {
  const { data } = await apiClient.get('/registrations')
  return data.registrations
}

export async function createRegistration(eventId) {
  const { data } = await apiClient.post(`/registrations/${eventId}`)
  return data.registration
}

export async function cancelRegistration(eventId) {
  const { data } = await apiClient.delete(`/registrations/${eventId}`)
  return data.registration
}
