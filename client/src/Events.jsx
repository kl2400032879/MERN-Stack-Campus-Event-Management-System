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
} from 'lucide-react'
import { getApiErrorMessage } from './api/client.js'
import { listEvents } from './api/events.js'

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

export function EventCard({ event }) {
  const { Icon, art } = eventArt(event.category)
  const eventUrl = event._id ? `/events/${event._id}` : '/events'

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
        <div className="event-details">
          <span><MapPin size={14} /> {event.location}</span>
          <span><Clock3 size={14} /> {eventDate(event.startAt, { hour: 'numeric', minute: '2-digit' })}</span>
        </div>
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
      {status === 'ready' && events.length === 0 && (
        <p className="event-state">No upcoming events have been posted yet. Check back soon.</p>
      )}
      {status === 'ready' && events.length > 0 && (
        <div className="event-grid">
          {events.map((event) => <EventCard key={event._id} event={event} />)}
        </div>
      )}
      <div className="events-bottom">
        <span><Compass size={17} /> Your next favorite thing is out there.</span>
        <Link to="/events">Find your next event <ArrowRight size={15} /></Link>
      </div>
    </section>
  )
}
