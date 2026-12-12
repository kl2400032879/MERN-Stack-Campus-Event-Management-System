import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Code2,
  Clock3,
  Compass,
  Music2,
  MapPin,
  Palette,
  Sparkles,
  UsersRound,
} from 'lucide-react'
import { getApiErrorMessage } from './api/client.js'
import { createRegistration, listEvents } from './api/events.js'
import { useSession } from './auth/useSession.js'
import { useStudentRegistrationIds } from './hooks/useStudentRegistrationIds.js'

function eventArt(category = '') {
  const value = category.toLowerCase()
  if (/music|concert|performance/.test(value)) {
    return { Icon: Music2, art: 'music' }
  }
  if (/tech|workshop|coding|science/.test(value)) {
    return { Icon: Code2, art: 'tech' }
  }
  return { Icon: Palette, art: 'art' }
}

function eventDate(value, options) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Date to be announced'
    : new Intl.DateTimeFormat('en', options).format(date)
}

export function EventCard({ event, registered = false, onRegistered }) {
  const { Icon, art } = eventArt(event.category)
  const { user } = useSession()
  const eventUrl = event._id ? `/events/${event._id}` : '/events'
  const [justRegistered, setJustRegistered] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [notice, setNotice] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const isRegistered = registered || justRegistered
  const registrationOpen = event.status === 'published'
    && new Date(event.registrationDeadline) > new Date()
    && new Date(event.startAt) > new Date()
    && event.registeredCount < event.capacity

  async function handleRegister() {
    if (!window.confirm(`Register for “${event.title}”?`)) return
    setSubmitting(true)
    setNotice('')
    setErrorMessage('')
    try {
      await createRegistration(event._id)
      setJustRegistered(true)
      onRegistered?.(String(event._id))
      setNotice('Registration confirmed.')
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Could not register for this event.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <article className={`event-card${event.featured ? ' event-card-featured' : ''}`}>
      <div className={`event-art event-art-${art}`}>
        {event.imageUrl && (
          <img className="event-art-image" src={event.imageUrl} alt="" loading="lazy" decoding="async" />
        )}
        <div className="event-art-shape" />
        <div className="event-art-icon"><Icon size={28} strokeWidth={1.7} /></div>
        {event.featured && <span className="featured-label"><Sparkles size={12} /> STUDENT PICK</span>}
        <span className="event-date">{eventDate(event.startAt, { month: 'short', day: '2-digit' })}</span>
      </div>
      <div className="event-card-body">
        <span className="event-category">{event.category}</span>
        <h3>{event.title}</h3>
        <p className="event-description">{event.description}</p>
        {event.organizer && <p className="event-organizer">Organized by {event.organizer}</p>}
        <div className="event-details">
          <span><MapPin size={14} /> {event.location}</span>
          <span><Clock3 size={14} /> {eventDate(event.startAt, { hour: 'numeric', minute: '2-digit' })}</span>
          <span>
            <UsersRound size={14} /> {event.registeredCount} / {event.capacity} registered · {Math.max(0, event.capacity - event.registeredCount)} seats
          </span>
        </div>
        <div className="event-card-actions">
          {user?.role === 'admin' ? (
            <Link className="button button-secondary button-small" to="/admin">Manage event</Link>
          ) : user?.role === 'student' ? (
            <button
              className="button button-primary button-small"
              type="button"
              onClick={handleRegister}
              disabled={isRegistered || !registrationOpen || submitting}
            >
              {submitting
                ? 'Registering…'
                : isRegistered
                  ? 'Registered'
                  : registrationOpen
                    ? 'Register'
                    : event.registeredCount >= event.capacity ? 'Event full' : 'Registration closed'}
            </button>
          ) : (
            <Link
              className="button button-primary button-small"
              to="/login"
              state={{ from: { pathname: eventUrl } }}
            >
              Log in to register
            </Link>
          )}
        </div>
        {notice && <p className="event-card-feedback" role="status">{notice}</p>}
        {errorMessage && <p className="event-card-feedback event-card-feedback-error" role="alert">{errorMessage}</p>}
        <Link className="event-link" to={eventUrl} aria-label={`Learn more about ${event.title}`}>
          Event details <ArrowRight size={15} />
        </Link>
      </div>
    </article>
  )
}

export function FeaturedEvents() {
  const [events, setEvents] = useState([])
  const [status, setStatus] = useState('loading')
  const [errorMessage, setErrorMessage] = useState('')
  const {
    registeredIds,
    registrationStatusError,
    markRegistered,
  } = useStudentRegistrationIds()

  useEffect(() => {
    const controller = new AbortController()
    listEvents({ from: new Date().toISOString() }, { signal: controller.signal })
      .then((upcomingEvents) => {
        setEvents(upcomingEvents.slice(0, 3).map((event, index) => ({
          ...event,
          featured: index === 0,
        })))
        setStatus('ready')
      })
      .catch((error) => {
        if (error.code !== 'ERR_CANCELED') {
          setErrorMessage(getApiErrorMessage(error, 'Featured events could not be loaded.'))
          setStatus('error')
        }
      })

    return () => controller.abort()
  }, [])

  return (
    <section className="events-section section-shell" id="events">
      <div className="section-heading">
        <div>
          <span className="eyebrow"><span className="eyebrow-dot" /> THE GOOD STUFF</span>
          <h2>Make a little <span>room for fun.</span></h2>
          <p>Some things are just better when you show up.</p>
        </div>
        <Link className="text-link" to="/events">See all events <ArrowRight size={16} /></Link>
      </div>
      {status === 'loading' && <p className="event-state" role="status">Loading campus events…</p>}
      {status === 'error' && <p className="event-state event-state-error" role="alert">{errorMessage}</p>}
      {registrationStatusError && <p className="event-state event-state-error" role="alert">{registrationStatusError}</p>}
      {status === 'ready' && events.length === 0 && (
        <p className="event-state">No upcoming events have been posted yet. Check back soon.</p>
      )}
      {status === 'ready' && events.length > 0 && (
        <div className="event-grid">
          {events.map((event) => (
            <EventCard
              key={event._id}
              event={event}
              registered={registeredIds.includes(String(event._id))}
              onRegistered={(eventId) => {
                markRegistered(eventId)
                setEvents((items) => items.map((item) => item._id === eventId
                  ? { ...item, registeredCount: item.registeredCount + 1 }
                  : item))
              }}
            />
          ))}
        </div>
      )}
      <div className="events-bottom">
        <span><Compass size={17} /> Your next favorite thing is out there.</span>
        <Link to="/events">Find your next event <ArrowRight size={15} /></Link>
      </div>
    </section>
  )
}
