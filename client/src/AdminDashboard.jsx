import { useCallback, useEffect, useState } from 'react'
import { CalendarDays, ClipboardList, Pencil, Plus, Trash2, UsersRound, X } from 'lucide-react'
import apiClient, { getApiErrorMessage } from './api/client.js'
import './AdminDashboard.css'

const emptyForm = {
  title: '',
  description: '',
  category: '',
  location: '',
  organizer: '',
  imageUrl: '',
  startAt: '',
  registrationDeadline: '',
  capacity: '',
  status: 'draft',
}

function localDateTime(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function formFromEvent(event) {
  return {
    title: event.title,
    description: event.description,
    category: event.category,
    location: event.location,
    organizer: event.organizer || '',
    imageUrl: event.imageUrl || '',
    startAt: localDateTime(event.startAt),
    registrationDeadline: localDateTime(event.registrationDeadline),
    capacity: String(event.capacity),
    status: event.status,
  }
}

function formatDate(value) {
  return new Date(value).toLocaleString()
}

export function AdminDashboardPage() {
  const [events, setEvents] = useState([])
  const [form, setForm] = useState(emptyForm)
  const [editingId, setEditingId] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [participants, setParticipants] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [participantsLoading, setParticipantsLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [notice, setNotice] = useState('')

  const loadEvents = useCallback(async () => {
    try {
      const { data } = await apiClient.get('/events/manage')
      setEvents(data.events)
      setErrorMessage('')
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Could not load events.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    apiClient.get('/events/manage')
      .then(({ data }) => {
        if (active) {
          setEvents(data.events)
          setErrorMessage('')
        }
      })
      .catch((error) => {
        if (active) {
          setErrorMessage(getApiErrorMessage(error, 'Could not load events.'))
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  function resetForm() {
    setEditingId('')
    setForm(emptyForm)
  }

  function updateField(event) {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: value }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setErrorMessage('')
    setNotice('')
    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
      category: form.category.trim(),
      location: form.location.trim(),
      organizer: form.organizer.trim(),
      imageUrl: form.imageUrl.trim(),
      startAt: new Date(form.startAt).toISOString(),
      registrationDeadline: new Date(form.registrationDeadline).toISOString(),
      capacity: Number(form.capacity),
      status: form.status,
    }

    try {
      if (editingId) {
        await apiClient.patch(`/events/${editingId}`, payload)
        setNotice('Event updated.')
      } else {
        await apiClient.post('/events', payload)
        setNotice('Event created.')
      }
      resetForm()
      await loadEvents()
      if (selectedId) await loadParticipants(selectedId)
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Could not save this event.'))
    } finally {
      setSaving(false)
    }
  }

  function editEvent(event) {
    setEditingId(event._id)
    setForm(formFromEvent(event))
    setNotice('')
    setErrorMessage('')
  }

  async function deleteEvent(event) {
    if (!window.confirm(`Delete “${event.title}”? Events with registration history cannot be deleted.`)) {
      return
    }
    setErrorMessage('')
    setNotice('')
    try {
      await apiClient.delete(`/events/${event._id}`)
      setNotice('Event deleted.')
      if (selectedId === event._id) {
        setSelectedId('')
        setParticipants(null)
      }
      await loadEvents()
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Could not delete this event.'))
    }
  }

  async function loadParticipants(eventId) {
    setSelectedId(eventId)
    setParticipantsLoading(true)
    setErrorMessage('')
    try {
      const { data } = await apiClient.get(`/events/${eventId}/participants`)
      setParticipants(data)
    } catch (error) {
      setParticipants(null)
      setErrorMessage(getApiErrorMessage(error, 'Could not load event participants.'))
    } finally {
      setParticipantsLoading(false)
    }
  }

  const publishedCount = events.filter((event) => event.status === 'published').length
  const activeRegistrations = events.reduce((total, event) => total + event.registeredCount, 0)

  return (
    <section className="route-page admin-page">
      <div className="section-shell route-content">
        <div className="admin-heading">
          <div>
            <span className="eyebrow"><span className="eyebrow-dot" /> CAMPUSCONNECT ADMIN</span>
            <h1>Event <span>management.</span></h1>
            <p>Create events, manage their status, and review participant activity.</p>
          </div>
          <span className="admin-badge"><UsersRound size={16} /> Administrator</span>
        </div>

        {errorMessage && <p className="form-notice form-notice-error" role="alert">{errorMessage}</p>}
        {notice && <p className="form-notice" role="status">{notice}</p>}

        <div className="admin-summary">
          <article><CalendarDays size={19} /><span>All events</span><strong>{events.length}</strong></article>
          <article><ClipboardList size={19} /><span>Published</span><strong>{publishedCount}</strong></article>
          <article><UsersRound size={19} /><span>Active registrations</span><strong>{activeRegistrations}</strong></article>
        </div>

        <div className="admin-layout">
          <section className="dashboard-card admin-editor">
            <div className="dashboard-card-heading">
              <span className="about-icon">{editingId ? <Pencil size={20} /> : <Plus size={21} />}</span>
              <div>
                <h2>{editingId ? 'Edit event' : 'Create an event'}</h2>
                <p>Event details are validated before they are saved.</p>
              </div>
            </div>
            <form className="auth-form admin-form" onSubmit={handleSubmit}>
              <label className="form-field">
                <span>Event title</span>
                <input name="title" value={form.title} onChange={updateField} maxLength={160} required />
              </label>
              <label className="form-field">
                <span>Description</span>
                <textarea name="description" value={form.description} onChange={updateField} maxLength={5000} rows={4} required />
              </label>
              <div className="form-row">
                <label className="form-field">
                  <span>Category</span>
                  <input name="category" value={form.category} onChange={updateField} maxLength={80} required />
                </label>
                <label className="form-field">
                  <span>Location</span>
                  <input name="location" value={form.location} onChange={updateField} maxLength={200} required />
                </label>
              </div>
              <div className="form-row">
                <label className="form-field">
                  <span>Organizer</span>
                  <input name="organizer" value={form.organizer} onChange={updateField} maxLength={120} />
                </label>
                <label className="form-field">
                  <span>Image URL</span>
                  <input type="url" name="imageUrl" value={form.imageUrl} onChange={updateField} maxLength={2048} placeholder="https://example.com/event.jpg" />
                </label>
              </div>
              <label className="form-field">
                <span>Starts at</span>
                <input type="datetime-local" name="startAt" value={form.startAt} onChange={updateField} required />
              </label>
              <label className="form-field">
                <span>Registration deadline</span>
                <input type="datetime-local" name="registrationDeadline" value={form.registrationDeadline} onChange={updateField} required />
              </label>
              <div className="form-row">
                <label className="form-field">
                  <span>Capacity</span>
                  <input type="number" name="capacity" min="1" step="1" value={form.capacity} onChange={updateField} required />
                </label>
                <label className="form-field">
                  <span>Status</span>
                  <select name="status" value={form.status} onChange={updateField}>
                    <option value="draft">Draft</option>
                    <option value="published">Published</option>
                    <option value="cancelled">Cancelled</option>
                    <option value="completed">Completed</option>
                  </select>
                </label>
              </div>
              <div className="admin-form-actions">
                <button className="button button-primary" type="submit" disabled={saving}>
                  {saving ? 'Saving…' : editingId ? 'Save changes' : 'Create event'}
                </button>
                {editingId && (
                  <button className="button button-secondary" type="button" onClick={resetForm}>
                    <X size={15} /> Cancel edit
                  </button>
                )}
              </div>
            </form>
          </section>

          <section className="dashboard-card admin-events">
            <div className="dashboard-card-heading">
              <span className="about-icon"><CalendarDays size={21} /></span>
              <div><h2>Manage events</h2><p>Draft, publish, and maintain campus events.</p></div>
            </div>
            {loading && <p className="event-state" role="status">Loading events…</p>}
            {!loading && events.length === 0 && <p className="event-state">No events have been created yet.</p>}
            {!loading && events.length > 0 && (
              <div className="admin-event-list">
                {events.map((event) => (
                  <article className="admin-event-row" key={event._id}>
                    <div className="admin-event-details">
                      <strong>{event.title}</strong>
                      <span>{formatDate(event.startAt)} · {event.location}</span>
                      {event.organizer && <span>Organized by {event.organizer}</span>}
                      <span>{event.registeredCount} / {event.capacity} registered</span>
                    </div>
                    <span className={`event-status event-status-${event.status}`}>{event.status}</span>
                    <div className="admin-row-actions">
                      <button type="button" className="button button-secondary button-small" onClick={() => loadParticipants(event._id)}>
                        Participants
                      </button>
                      <button type="button" className="icon-action" aria-label={`Edit ${event.title}`} onClick={() => editEvent(event)}>
                        <Pencil size={16} />
                      </button>
                      <button type="button" className="icon-action icon-action-danger" aria-label={`Delete ${event.title}`} onClick={() => deleteEvent(event)}>
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>

        {(participantsLoading || participants) && (
          <section className="dashboard-card participants-panel">
            <div className="dashboard-card-heading">
              <span className="about-icon"><UsersRound size={21} /></span>
              <div><h2>Participants</h2><p>Registration counts and attendee details for the selected event.</p></div>
            </div>
            {participantsLoading && <p className="event-state" role="status">Loading participants…</p>}
            {participants && (
              <>
                <h3>{participants.event.title}</h3>
                <div className="participant-stats">
                  <span>{participants.stats.registered} registered</span>
                  <span>{participants.stats.cancelled} cancelled</span>
                  <span>{participants.stats.remaining} spots remaining</span>
                </div>
                {participants.participants.length === 0 ? (
                  <p className="event-state">No students have registered yet.</p>
                ) : (
                  <div className="participant-list">
                    {participants.participants.map((registration) => (
                      <div className="participant-row" key={registration._id}>
                        <span>{registration.user?.name || 'Unknown student'}</span>
                        <span>{registration.user?.email || 'Email unavailable'}</span>
                        <span className={`registration-status registration-status-${registration.status}`}>
                          {registration.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </div>
    </section>
  )
}
