import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Compass,
  GraduationCap,
  Heart,
  ShieldCheck,
  UsersRound,
} from 'lucide-react'
import { EventCard } from './Events.jsx'
import { getApiErrorMessage } from './api/client.js'
import {
  cancelRegistration,
  createRegistration,
  getEvent,
  listEvents,
  listRegistrations,
} from './api/events.js'
import { useSession } from './auth/useSession.js'
import { useStudentRegistrationIds } from './hooks/useStudentRegistrationIds.js'
import './RoutePages.css'

function PageIntro({ eyebrow, title, description }) {
  return (
    <div className="route-intro">
      <span className="eyebrow"><span className="eyebrow-dot" /> {eyebrow}</span>
      <h1>{title}</h1>
      <p>{description}</p>
    </div>
  )
}

function getOtpRetryAfterSeconds(error) {
  const bodySeconds = Number(error.response?.data?.retryAfterSeconds)
  if (Number.isFinite(bodySeconds) && bodySeconds > 0) return Math.ceil(bodySeconds)

  const headerSeconds = Number(error.response?.headers?.['retry-after'])
  return Number.isFinite(headerSeconds) && headerSeconds > 0
    ? Math.ceil(headerSeconds)
    : 0
}

export function EventsPage() {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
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
    listEvents({
      ...(search.trim() ? { search: search.trim() } : {}),
      ...(category ? { category } : {}),
      from: new Date().toISOString(),
    }, { signal: controller.signal })
      .then((results) => {
        setEvents(results)
        setStatus('ready')
      })
      .catch((error) => {
        if (error.code !== 'ERR_CANCELED') {
          setErrorMessage(getApiErrorMessage(error, 'Events could not be loaded.'))
          setStatus('error')
        }
      })

    return () => controller.abort()
  }, [category, search])

  const categories = [...new Set(events.map((event) => event.category))].sort()

  function updateSearch(event) {
    setSearch(event.target.value)
    setStatus('loading')
  }

  function updateCategory(event) {
    setCategory(event.target.value)
    setStatus('loading')
  }

  return (
    <section className="route-page events-page">
      <div className="section-shell route-content">
        <PageIntro
          eyebrow="YOUR CAMPUS, YOUR CALENDAR"
          title={<>Find your next <span>favorite thing.</span></>}
          description="Meet new people, learn something unexpected, and make the most of every week on campus."
        />
        <div className="events-page-toolbar">
          <span><CalendarDays size={17} /> Upcoming on campus</span>
          <label className="event-search">
            <span className="sr-only">Search events</span>
            <input
              type="search"
              value={search}
              onChange={updateSearch}
              placeholder="Search events"
              maxLength={120}
            />
          </label>
          <label className="event-category-filter">
            <span className="sr-only">Filter by category</span>
            <select value={category} onChange={updateCategory}>
              <option value="">All categories</option>
              {categories.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <span className="events-count">{events.length} events</span>
        </div>
        {status === 'loading' && <p className="event-state" role="status">Loading events…</p>}
        {status === 'error' && <p className="event-state event-state-error" role="alert">{errorMessage}</p>}
        {registrationStatusError && <p className="event-state event-state-error" role="alert">{registrationStatusError}</p>}
        {status === 'ready' && events.length === 0 && (
          <p className="event-state">No events match those filters. Try another search or check back soon.</p>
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
      </div>
    </section>
  )
}

export function EventDetailsPage() {
  const { eventId } = useParams()
  const { user } = useSession()
  const [event, setEvent] = useState(null)
  const [loadedId, setLoadedId] = useState('')
  const [registered, setRegistered] = useState(false)
  const [status, setStatus] = useState('loading')
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState('')
  const [errorMessage, setErrorMessage] = useState('')

  useEffect(() => {
    let active = true
    getEvent(eventId)
      .then((eventData) => {
        if (!active) return
        setEvent(eventData)
        setLoadedId(eventId)
        setErrorMessage('')
        setMessage('')
        setRegistered(false)
        setStatus('ready')

        if (user?.role === 'student') {
          listRegistrations()
            .then((registrations) => {
              if (active) {
                setRegistered(registrations.some((registration) =>
                  registration.status === 'registered'
                  && String(registration.event?._id || registration.event) === eventId))
              }
            })
            .catch((error) => {
              if (!active) return
              if (error.response?.status === 401) return
              setErrorMessage(getApiErrorMessage(error, 'Your registration status could not be loaded.'))
            })
        }
      })
      .catch((error) => {
        if (active) {
          setErrorMessage(getApiErrorMessage(error, 'Event details could not be loaded.'))
          setLoadedId(eventId)
          setStatus('error')
        }
      })
    return () => { active = false }
  }, [eventId, user?.role])

  async function handleRegister() {
    if (!window.confirm(`Register for “${event.title}”?`)) return
    setSubmitting(true)
    setErrorMessage('')
    setMessage('')
    try {
      await createRegistration(eventId)
      setRegistered(true)
      setEvent((current) => ({
        ...current,
        registeredCount: current.registeredCount + 1,
      }))
      setMessage('You are registered for this event.')
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Could not register for this event.'))
    } finally {
      setSubmitting(false)
    }
  }

  if (status === 'loading' || loadedId !== eventId) {
    return <p className="session-loading" role="status">Loading event details…</p>
  }
  if (status === 'error') {
    return <section className="route-page route-content"><p className="event-state event-state-error" role="alert">{errorMessage}</p></section>
  }

  const registrationOpen = event.status === 'published'
    && new Date(event.registrationDeadline) > new Date()
    && new Date(event.startAt) > new Date()
    && event.registeredCount < event.capacity

  return (
    <section className="route-page event-detail-page">
      <div className="section-shell route-content">
        <Link className="text-link event-back-link" to="/events"><ArrowLeft size={16} /> All events</Link>
        <div className="event-detail-card">
          {event.imageUrl && <img className="event-detail-image" src={event.imageUrl} alt="" />}
          <span className="eyebrow"><span className="eyebrow-dot" /> {event.category}</span>
          <h1>{event.title}</h1>
          <p className="event-detail-description">{event.description}</p>
          <div className="event-detail-facts">
            <span><CalendarDays size={17} /> {new Date(event.startAt).toLocaleString()}</span>
            <span><Compass size={17} /> {event.location}</span>
            {event.organizer && <span>Organized by {event.organizer}</span>}
            <span><UsersRound size={17} /> {event.registeredCount} / {event.capacity} registered · {Math.max(0, event.capacity - event.registeredCount)} seats available</span>
            <span>Registration closes {new Date(event.registrationDeadline).toLocaleString()}</span>
          </div>
          {user?.role === 'student' ? (
            <button
              className="button button-primary"
              type="button"
              onClick={handleRegister}
              disabled={registered || !registrationOpen || submitting}
            >
              {submitting
                ? 'Registering…'
                : registered
                  ? 'You’re registered'
                  : registrationOpen
                    ? 'Register for event'
                    : event.registeredCount >= event.capacity ? 'Event full' : 'Registration closed'}
              {!registered && registrationOpen && <ArrowRight size={16} />}
            </button>
          ) : user?.role === 'admin' ? (
            <Link className="button button-primary" to="/admin">Manage events <ArrowRight size={16} /></Link>
          ) : (
            <Link className="button button-primary" to="/login" state={{ from: { pathname: `/events/${eventId}` } }}>
              Log in to register <ArrowRight size={16} />
            </Link>
          )}
          {message && <p className="form-notice" role="status">{message}</p>}
          {errorMessage && <p className="form-notice form-notice-error" role="alert">{errorMessage}</p>}
        </div>
      </div>
    </section>
  )
}

export function AboutPage() {
  return (
    <section className="route-page about-page">
      <div className="section-shell route-content">
        <PageIntro
          eyebrow="ABOUT CAMPUSCONNECT"
          title={<>Campus life is better <span>together.</span></>}
          description="We're here to make it easier for every student to find their people and feel at home on campus."
        />
        <div className="about-page-grid">
          <article className="about-story-card">
            <span className="about-icon"><GraduationCap size={24} /></span>
            <h2>More than just a calendar.</h2>
            <p>
              CampusConnect brings campus events into one welcoming place.
              Discover the music, ideas, clubs, and communities that make your
              college experience your own.
            </p>
            <p>
              Whether you're new on campus or looking for something different,
              there's always a reason to show up and get involved.
            </p>
            <Link className="button button-primary" to="/events">
              Explore events <ArrowRight size={16} />
            </Link>
          </article>
          <div className="about-values">
            <div className="about-value-card">
              <span className="about-value-icon"><Compass size={20} /></span>
              <div><h3>Find your thing</h3><p>Explore what your campus has to offer, all in one place.</p></div>
            </div>
            <div className="about-value-card">
              <span className="about-value-icon"><UsersRound size={20} /></span>
              <div><h3>Find your people</h3><p>Make meaningful connections through shared experiences.</p></div>
            </div>
            <div className="about-value-card">
              <span className="about-value-icon"><Heart size={20} /></span>
              <div><h3>Feel at home</h3><p>Make campus feel a little smaller and a lot more yours.</p></div>
            </div>
          </div>
        </div>
        <div className="about-page-cta">
          <div><h2>Your campus story starts here.</h2><p>Take a look around and find something you can't wait to be part of.</p></div>
          <Link className="button button-primary" to="/register">Get started <ArrowRight size={16} /></Link>
        </div>
      </div>
    </section>
  )
}

function FormField({ id, label, type = 'text', autoComplete, ...inputProps }) {
  return (
    <label className="form-field" htmlFor={id}>
      <span>{label}</span>
      <input id={id} name={id} type={type} autoComplete={autoComplete} {...inputProps} />
    </label>
  )
}

function AuthLayout({ eyebrow, title, description, children, footer }) {
  return (
    <section className="route-page auth-page">
      <div className="auth-card">
        <div className="auth-card-heading">
          <span className="auth-mark"><GraduationCap size={23} /></span>
          <span className="eyebrow"><span className="eyebrow-dot" /> {eyebrow}</span>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        {children}
        <div className="auth-switch">{footer}</div>
      </div>
      <p className="auth-note"><ShieldCheck size={14} /> Your campus community starts with a connection.</p>
    </section>
  )
}

export function LoginPage({ role = 'student' }) {
  const [errorMessage, setErrorMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const { login, user, status } = useSession()
  const navigate = useNavigate()
  const location = useLocation()
  const isAdminLogin = role === 'admin'

  async function handleSubmit(event) {
    event.preventDefault()
    setErrorMessage('')
    setSubmitting(true)
    const formData = new FormData(event.currentTarget)

    try {
      const loggedInUser = await login({
        email: formData.get('login-email'),
        password: formData.get('login-password'),
        expectedRole: role,
      })
      const destination = location.state?.from?.pathname
        || (loggedInUser.role === 'admin' ? '/admin' : '/dashboard')
      navigate(destination, { replace: true })
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Could not log in. Please check your details and try again.'))
    } finally {
      setSubmitting(false)
    }
  }

  if (status === 'loading') {
    return <p className="session-loading" role="status">Checking your account…</p>
  }
  if (status === 'authenticated' && user) {
    return <Navigate to={user.role === 'admin' ? '/admin' : '/dashboard'} replace />
  }

  return (
    <AuthLayout
      eyebrow={isAdminLogin ? 'ADMINISTRATOR ACCESS' : 'STUDENT ACCESS'}
      title={isAdminLogin ? 'Admin login' : 'Student login'}
      description={isAdminLogin
        ? 'Sign in with your administrator account to manage campus events.'
        : 'Sign in to find your next campus moment.'}
      footer={isAdminLogin
        ? <>Not an administrator? <Link to="/login">Student login <ArrowRight size={14} /></Link></>
        : <>New to CampusConnect? <Link to="/register">Create an account <ArrowRight size={14} /></Link><br />Need to verify your email? <Link to="/verify-email">Enter an OTP <ArrowRight size={14} /></Link><br />Administrator? <Link to="/admin/login">Admin login <ArrowRight size={14} /></Link></>}
    >
      <form className="auth-form" onSubmit={handleSubmit}>
        <FormField
          id="login-email"
          label={isAdminLogin ? 'Administrator email' : 'Student email'}
          type="email"
          autoComplete="email"
          placeholder={isAdminLogin ? 'admin@college.edu' : 'you@college.edu'}
          required
        />
        <FormField
          id="login-password"
          label="Password"
          type="password"
          autoComplete="current-password"
          placeholder="Enter your password"
          minLength={8}
          required
        />
        <button className="button button-primary auth-submit" type="submit" disabled={submitting}>
          {submitting ? 'Signing in…' : isAdminLogin ? 'Admin log in' : 'Student log in'} {!submitting && <ArrowRight size={16} />}
        </button>
        {errorMessage && <p className="form-notice form-notice-error" role="alert">{errorMessage}</p>}
      </form>
    </AuthLayout>
  )
}

export function RegisterPage() {
  const [errorMessage, setErrorMessage] = useState('')
  const [message, setMessage] = useState('')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [registrationToken, setRegistrationToken] = useState('')
  const [otpSent, setOtpSent] = useState(false)
  const [otpExpiresAt, setOtpExpiresAt] = useState(0)
  const [resendAvailableAt, setResendAvailableAt] = useState(0)
  const [clockNow, setClockNow] = useState(0)
  const [password, setPassword] = useState('')
  const [sendingOtp, setSendingOtp] = useState(false)
  const [verifyingOtp, setVerifyingOtp] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const { register, sendOtp, verifyOtp, user, status } = useSession()
  const navigate = useNavigate()

  useEffect(() => {
    if (registrationToken) return undefined
    const timerEnd = Math.max(resendAvailableAt, otpSent ? otpExpiresAt : 0)
    if (!timerEnd || timerEnd <= Date.now()) return undefined

    const timer = window.setInterval(() => {
      const now = Date.now()
      setClockNow(now)
      if (now >= timerEnd) window.clearInterval(timer)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [otpSent, otpExpiresAt, registrationToken, resendAvailableAt])

  const otpSecondsRemaining = Math.max(0, Math.ceil((otpExpiresAt - clockNow) / 1000))
  const resendSecondsRemaining = Math.max(0, Math.ceil((resendAvailableAt - clockNow) / 1000))

  async function handleSendOtp() {
    setErrorMessage('')
    setMessage('')
    setSendingOtp(true)
    try {
      const result = await sendOtp(email.trim())
      setOtpSent(true)
      setRegistrationToken('')
      setCode('')
      setOtpExpiresAt(Date.now() + result.expiresInSeconds * 1000)
      setResendAvailableAt(Date.now() + result.resendAfterSeconds * 1000)
      setClockNow(Date.now())
      setMessage(result.message)
    } catch (error) {
      const retryAfterSeconds = getOtpRetryAfterSeconds(error)
      if (retryAfterSeconds > 0) {
        const now = Date.now()
        setResendAvailableAt(now + retryAfterSeconds * 1000)
        setClockNow(now)
      }
      if (error.response?.status === 503) {
        setOtpSent(false)
        setCode('')
        setOtpExpiresAt(0)
      }
      setErrorMessage(getApiErrorMessage(error, 'Could not send a verification code. Please try again.'))
    } finally {
      setSendingOtp(false)
    }
  }

  async function handleVerifyOtp() {
    setErrorMessage('')
    setMessage('')
    setVerifyingOtp(true)
    try {
      const result = await verifyOtp({ email: email.trim(), code })
      setRegistrationToken(result.registrationToken)
      setMessage('')
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Verification code is invalid or expired.'))
    } finally {
      setVerifyingOtp(false)
    }
  }

  function changeRegistrationEmail() {
    setOtpSent(false)
    setRegistrationToken('')
    setCode('')
    setOtpExpiresAt(0)
    setResendAvailableAt(0)
    setMessage('')
    setErrorMessage('')
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (!registrationToken) return
    setErrorMessage('')
    setSubmitting(true)
    const formData = new FormData(event.currentTarget)

    try {
      await register({
        name: `${formData.get('first-name')} ${formData.get('last-name')}`.trim(),
        email: email.trim(),
        password: formData.get('register-password'),
        registrationToken,
      })
      navigate('/dashboard', { replace: true })
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Could not create your account. Please try again.'))
    } finally {
      setSubmitting(false)
    }
  }

  function validateConfirmation(event) {
    event.target.setCustomValidity(
      event.target.value === password ? '' : 'Passwords must match.',
    )
  }

  function updatePassword(event) {
    const nextPassword = event.target.value
    setPassword(nextPassword)
    const confirmation = event.currentTarget.form?.elements.namedItem('confirm-password')
    if (confirmation instanceof HTMLInputElement && confirmation.value) {
      confirmation.setCustomValidity(
        confirmation.value === nextPassword ? '' : 'Passwords must match.',
      )
    }
  }

  if (status === 'loading') {
    return <p className="session-loading" role="status">Checking your account…</p>
  }
  if (status === 'authenticated' && user) {
    return <Navigate to="/dashboard" replace />
  }

  return (
    <AuthLayout
      eyebrow="YOUR CAMPUS, MORE CONNECTED"
      title="Create your account"
      description="Join your campus community and start finding your thing."
      footer={<>Already have an account? <Link to="/login">Log in <ArrowRight size={14} /></Link></>}
    >
      <form className="auth-form" onSubmit={handleSubmit}>
        <div className="form-row">
          <FormField id="first-name" label="First name" autoComplete="given-name" placeholder="First name" maxLength={50} required />
          <FormField id="last-name" label="Last name" autoComplete="family-name" placeholder="Last name" maxLength={50} required />
        </div>
        <FormField
          id="register-email"
          label="Student email"
          type="email"
          autoComplete="email"
          placeholder="you@college.edu"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          disabled={otpSent || sendingOtp || verifyingOtp || submitting || resendSecondsRemaining > 0}
          required
        />
        {!otpSent && (
          <button
            className="button button-primary auth-submit"
            type="button"
            onClick={handleSendOtp}
            disabled={sendingOtp || verifyingOtp || submitting || !email.trim() || resendSecondsRemaining > 0}
          >
            {sendingOtp
              ? 'Sending code…'
              : resendSecondsRemaining > 0
                ? `Try again in ${resendSecondsRemaining}s`
                : 'Send Verification Code'}
          </button>
        )}
        {!otpSent && resendSecondsRemaining > 0 && (
          <p className="otp-timer" role="status">You can request another code in {resendSecondsRemaining}s.</p>
        )}
        {otpSent && !registrationToken && (
          <>
            <FormField
              id="registration-otp"
              label="Six-digit OTP"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="Enter the code from your email"
              pattern="[0-9]{6}"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              disabled={sendingOtp || verifyingOtp || submitting}
              required
            />
            <p className="otp-timer" role="status">
              {otpSecondsRemaining > 0
                ? `Code expires in ${Math.floor(otpSecondsRemaining / 60)}:${String(otpSecondsRemaining % 60).padStart(2, '0')}.`
                : 'This code has expired. Request a new one.'}
              {resendSecondsRemaining > 0
                ? ` You can resend in ${resendSecondsRemaining}s.`
                : ''}
            </p>
            <button
              className="button button-primary auth-submit"
              type="button"
              onClick={handleVerifyOtp}
              disabled={sendingOtp || verifyingOtp || submitting || code.length !== 6 || otpSecondsRemaining === 0}
            >
              {verifyingOtp ? 'Verifying…' : 'Verify Email'}
            </button>
            <button
              className="button button-secondary auth-submit"
              type="button"
              onClick={handleSendOtp}
              disabled={sendingOtp || verifyingOtp || submitting || resendSecondsRemaining > 0}
            >
              {sendingOtp ? 'Sending code…' : 'Resend Verification Code'}
            </button>
          </>
        )}
        {registrationToken && (
          <>
            <div className="otp-verified">
              <p className="form-notice" role="status">Email verified successfully.</p>
              <button
                className="button button-secondary"
                type="button"
                onClick={changeRegistrationEmail}
                disabled={submitting}
              >
                Change email
              </button>
            </div>
            <FormField
              id="register-password"
              label="Password"
              type="password"
              autoComplete="new-password"
              placeholder="At least 8 characters"
              minLength={8}
              maxLength={72}
              required
              value={password}
              onChange={updatePassword}
            />
            <FormField
              id="confirm-password"
              label="Confirm password"
              type="password"
              autoComplete="new-password"
              placeholder="Enter your password again"
              minLength={8}
              maxLength={72}
              required
              onChange={validateConfirmation}
            />
            <label className="form-checkbox">
              <input type="checkbox" name="terms" required />
              <span>I agree to the campus community guidelines.</span>
            </label>
            <button className="button button-primary auth-submit" type="submit" disabled={submitting}>
              {submitting ? 'Creating account…' : 'Create account'} {!submitting && <ArrowRight size={16} />}
            </button>
          </>
        )}
        {message && <p className="form-notice" role="status">{message}</p>}
        {errorMessage && <p className="form-notice form-notice-error" role="alert">{errorMessage}</p>}
      </form>
    </AuthLayout>
  )
}

export function VerifyEmailPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const { status, user, verifyEmail, resendVerification } = useSession()
  const [email, setEmail] = useState(location.state?.email || '')
  const [code, setCode] = useState('')
  const [errorMessage, setErrorMessage] = useState(location.state?.deliveryError || '')
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [resending, setResending] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setErrorMessage('')
    setMessage('')
    setSubmitting(true)
    try {
      await verifyEmail({ email: email.trim(), code })
      navigate('/dashboard', { replace: true })
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Could not verify this email. Please try again.'))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleResend() {
    setErrorMessage('')
    setMessage('')
    setResending(true)
    try {
      await resendVerification(email.trim())
      setMessage('If this address has an unverified account and a new code is available, we will email it.')
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Could not resend the verification code.'))
    } finally {
      setResending(false)
    }
  }

  if (status === 'loading') {
    return <p className="session-loading" role="status">Checking your account…</p>
  }
  if (status === 'authenticated' && user) {
    return <Navigate to={user.role === 'admin' ? '/admin' : '/dashboard'} replace />
  }

  return (
    <AuthLayout
      eyebrow="EMAIL VERIFICATION"
      title="Verify your email"
      description="Enter the six-digit code we sent you. Codes expire after 5 minutes."
      footer={<>Back to <Link to="/register">student registration <ArrowRight size={14} /></Link></>}
    >
      <form className="auth-form" onSubmit={handleSubmit}>
        <FormField
          id="verification-email"
          label="Email address"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />
        <FormField
          id="verification-code"
          label="Six-digit code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
          required
        />
        <button className="button button-primary auth-submit" type="submit" disabled={submitting}>
          {submitting ? 'Verifying…' : 'Verify email'} {!submitting && <ArrowRight size={16} />}
        </button>
        <button className="button button-secondary auth-submit" type="button" onClick={handleResend} disabled={resending || !email.trim()}>
          {resending ? 'Sending…' : 'Resend code'}
        </button>
        {message && <p className="form-notice" role="status">{message}</p>}
        {errorMessage && <p className="form-notice form-notice-error" role="alert">{errorMessage}</p>}
      </form>
    </AuthLayout>
  )
}

export function DashboardPage() {
  const { user, updateProfile } = useSession()
  const navigate = useNavigate()
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [errorMessage, setErrorMessage] = useState('')

  async function handleProfileSubmit(event) {
    event.preventDefault()
    setMessage('')
    setErrorMessage('')
    setSaving(true)
    const formData = new FormData(event.currentTarget)

    try {
      const result = await updateProfile({
        name: formData.get('profile-name'),
        email: formData.get('profile-email'),
      })
      if (result.verificationRequired) {
        navigate('/verify-email', { replace: true, state: { email: result.email } })
        return
      }
      setMessage('Your profile has been updated.')
    } catch (error) {
      if (error.response?.data?.verificationRequired && error.response.data.email) {
        navigate('/verify-email', {
          replace: true,
          state: {
            email: error.response.data.email,
            deliveryError: getApiErrorMessage(error, 'Verification email could not be sent.'),
          },
        })
        return
      }
      setErrorMessage(getApiErrorMessage(error, 'Could not update your profile. Please try again.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="route-page dashboard-page">
      <div className="section-shell route-content">
        <PageIntro
          eyebrow="YOUR CAMPUSCONNECT ACCOUNT"
          title={<>Welcome, <span>{user.name.split(' ')[0]}.</span></>}
          description="Manage your account details and find your next campus moment."
        />
        <div className="dashboard-grid">
          <article className="dashboard-card">
            <div className="dashboard-card-heading">
              <span className="about-icon"><GraduationCap size={24} /></span>
              <div>
                <h2>Your profile</h2>
                <p>Update the name and email address on your account.</p>
              </div>
            </div>
            <form className="auth-form dashboard-form" onSubmit={handleProfileSubmit}>
              <FormField
                id="profile-name"
                label="Full name"
                autoComplete="name"
                defaultValue={user.name}
                maxLength={100}
                required
              />
              <FormField
                id="profile-email"
                label="Email address"
                type="email"
                autoComplete="email"
                defaultValue={user.email}
                maxLength={254}
                required
              />
              <div className="dashboard-role">
                <span>Account type</span>
                <strong>{user.role === 'admin' ? 'Campus administrator' : 'Student'}</strong>
              </div>
              <button className="button button-primary auth-submit" type="submit" disabled={saving}>
                {saving ? 'Saving…' : 'Save profile'}
              </button>
              {message && <p className="form-notice" role="status">{message}</p>}
              {errorMessage && <p className="form-notice form-notice-error" role="alert">{errorMessage}</p>}
            </form>
          </article>
          <aside className="dashboard-card dashboard-discover">
            <span className="about-value-icon"><CalendarDays size={20} /></span>
            <h2>Make the most of campus</h2>
            <p>Find an event, meet someone new, or explore what's happening this week.</p>
            <Link className="button button-primary" to="/events">Explore events <ArrowRight size={16} /></Link>
          </aside>
        </div>
        <StudentRegistrations />
      </div>
    </section>
  )
}

function StudentRegistrations() {
  const [registrations, setRegistrations] = useState([])
  const [status, setStatus] = useState('loading')
  const [errorMessage, setErrorMessage] = useState('')
  const [notice, setNotice] = useState('')
  const [cancellingId, setCancellingId] = useState('')

  useEffect(() => {
    let active = true
    listRegistrations()
      .then((rows) => {
        if (active) {
          setRegistrations(rows)
          setStatus('ready')
        }
      })
      .catch((error) => {
        if (active) {
          setErrorMessage(getApiErrorMessage(error, 'Your registrations could not be loaded.'))
          setStatus('error')
        }
      })
    return () => { active = false }
  }, [])

  async function handleCancel(registration) {
    const eventId = registration.event?._id || registration.event
    if (!window.confirm(`Cancel your registration for “${registration.event?.title || 'this event'}”?`)) {
      return
    }
    setCancellingId(registration.id)
    setErrorMessage('')
    setNotice('')
    try {
      await cancelRegistration(eventId)
      setRegistrations((rows) => rows.map((row) =>
        row.id === registration.id ? { ...row, status: 'cancelled' } : row))
      setNotice('Registration cancelled.')
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Could not cancel this registration.'))
    } finally {
      setCancellingId('')
    }
  }

  return (
    <section className="registrations-panel">
      <div className="dashboard-card-heading">
        <span className="about-icon"><CalendarDays size={22} /></span>
        <div><h2>My registrations</h2><p>Keep track of event details, registration status, and cancellations.</p></div>
      </div>
      {status === 'loading' && <p className="event-state" role="status">Loading your registrations…</p>}
      {status === 'error' && <p className="event-state event-state-error" role="alert">{errorMessage}</p>}
      {notice && <p className="form-notice" role="status">{notice}</p>}
      {status === 'ready' && registrations.length === 0 && (
        <p className="event-state">You haven’t registered for any events yet.</p>
      )}
      {status === 'ready' && registrations.length > 0 && (
        <div className="registration-list">
          {registrations.map((registration) => {
            const event = registration.event
            const canCancel = registration.status === 'registered'
              && event && new Date(event.startAt) > new Date()
            return (
              <article className="registration-row" key={registration.id}>
                <div>
                  <Link to={`/events/${event?._id || ''}`} className="registration-event-title">
                    {event?.title || 'Event unavailable'}
                  </Link>
                  <p>
                    {event
                      ? `${new Date(event.startAt).toLocaleString()} · ${event.location}`
                      : 'Event details are no longer available'}
                  </p>
                  <p>Registered {new Date(registration.createdAt).toLocaleString()}</p>
                </div>
                <span className={`registration-status registration-status-${registration.status}`}>
                  {registration.status}
                </span>
                {canCancel && (
                  <button
                    className="button button-secondary button-small"
                    type="button"
                    onClick={() => handleCancel(registration)}
                    disabled={cancellingId === registration.id}
                  >
                    {cancellingId === registration.id ? 'Cancelling…' : 'Cancel'}
                  </button>
                )}
              </article>
            )
          })}
        </div>
      )}
      {errorMessage && status === 'ready' && <p className="form-notice form-notice-error" role="alert">{errorMessage}</p>}
    </section>
  )
}

export function NotFoundPage() {
  return (
    <section className="route-page not-found-page">
      <span className="auth-mark"><Compass size={23} /></span>
      <span className="eyebrow"><span className="eyebrow-dot" /> WRONG TURN?</span>
      <h1>This page isn't on the map.</h1>
      <p>Let's get you back to finding your next campus moment.</p>
      <Link className="button button-primary" to="/"><ArrowLeft size={16} /> Back to home</Link>
    </section>
  )
}
