import { useState } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import {
  ArrowDownRight,
  ArrowRight,
  CalendarDays,
  GraduationCap,
  Menu,
  PartyPopper,
  Sparkles,
  UsersRound,
  X,
} from 'lucide-react'
import { FeaturedEvents } from './Events.jsx'
import { AdminDashboardPage } from './AdminDashboard.jsx'
import {
  AboutPage,
  DashboardPage,
  EventDetailsPage,
  EventsPage,
  LoginPage,
  NotFoundPage,
  RegisterPage,
  VerifyEmailPage,
} from './RoutePages.jsx'
import { getApiErrorMessage } from './api/client.js'
import { useSession } from './auth/useSession.js'
import './App.css'

function Logo() {
  return (
    <Link className="brand" to="/" aria-label="CampusConnect home">
      <span className="brand-mark" aria-hidden="true">
        <GraduationCap size={22} strokeWidth={2.2} />
      </span>
      <span>campus<span className="brand-accent">connect</span></span>
    </Link>
  )
}

function Navigation() {
  const [menuOpen, setMenuOpen] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const [loggingOut, setLoggingOut] = useState(false)
  const { user, logout } = useSession()

  const closeMenu = () => setMenuOpen(false)

  async function handleLogout() {
    setLogoutError('')
    setLoggingOut(true)
    try {
      await logout()
      closeMenu()
    } catch (error) {
      setLogoutError(getApiErrorMessage(error, 'Could not log out. Please try again.'))
    } finally {
      setLoggingOut(false)
    }
  }

  return (
    <header className="site-header">
      <nav className="nav-shell" aria-label="Main navigation">
        <Logo />
        <button
          className="menu-toggle"
          type="button"
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={menuOpen}
          aria-controls="primary-navigation"
          onClick={() => setMenuOpen(!menuOpen)}
        >
          {menuOpen ? <X size={22} /> : <Menu size={22} />}
        </button>
        <div
          className={`nav-content${menuOpen ? ' nav-content-open' : ''}`}
          id="primary-navigation"
        >
          <div className="nav-links">
            <NavLink className={({ isActive }) => `nav-link${isActive ? ' nav-link-active' : ''}`} to="/" end onClick={closeMenu}>Home</NavLink>
            <NavLink className={({ isActive }) => `nav-link${isActive ? ' nav-link-active' : ''}`} to="/events" onClick={closeMenu}>Explore Events</NavLink>
            <NavLink className={({ isActive }) => `nav-link${isActive ? ' nav-link-active' : ''}`} to="/about" onClick={closeMenu}>About</NavLink>
          </div>
          <div className="nav-actions">
            {user ? (
              <>
                <Link className="login-link" to={user.role === 'admin' ? '/admin' : '/dashboard'} onClick={closeMenu}>
                  {user.role === 'admin' ? 'Admin dashboard' : 'My dashboard'}
                </Link>
                <button className="button button-small button-primary" type="button" onClick={handleLogout} disabled={loggingOut}>
                  {loggingOut ? 'Logging out…' : 'Log out'}
                </button>
              </>
            ) : (
              <>
                <Link className="login-link" to="/login" onClick={closeMenu}>Student login</Link>
                <Link className="login-link" to="/admin/login" onClick={closeMenu}>Admin login</Link>
                <Link className="button button-small button-primary" to="/register" onClick={closeMenu}>
                  Register <ArrowRight size={15} />
                </Link>
              </>
            )}
          </div>
        </div>
      </nav>
      {logoutError && <p className="navigation-error" role="alert">{logoutError}</p>}
    </header>
  )
}

function HeroArtwork() {
  return (
    <div className="hero-artwork" aria-label="A preview of campus events" role="img">
      <div className="art-glow" />
      <div className="orbit orbit-one" />
      <div className="orbit orbit-two" />
      <div className="hero-note note-top"><Sparkles size={15} /> Find your people</div>
      <div className="hero-event-card">
        <div className="hero-event-image">
          <span className="image-sun" />
          <span className="image-stage" />
          <span className="image-crowd crowd-one" />
          <span className="image-crowd crowd-two" />
          <span className="image-crowd crowd-three" />
          <span className="image-crowd crowd-four" />
          <span className="image-crowd crowd-five" />
          <span className="image-spotlight" />
        </div>
        <div className="hero-event-info">
          <span className="event-pill"><span /> Happening soon</span>
          <strong>Good things happen together.</strong>
          <span className="hero-event-meta"><CalendarDays size={14} /> Your next campus moment</span>
        </div>
      </div>
      <div className="hero-note note-bottom"><UsersRound size={16} /> Your next campus moment awaits</div>
      <div className="art-sticker"><PartyPopper size={22} /></div>
    </div>
  )
}

function HeroSection() {
  return (
    <section className="hero-section" id="home">
      <div className="hero-copy">
        <span className="eyebrow"><span className="eyebrow-dot" /> YOUR CAMPUS, MORE CONNECTED</span>
        <h1>Discover What&apos;s Happening <span>on Campus</span></h1>
        <p className="hero-description">
          From can&apos;t-miss festivals to the club you didn&apos;t know you needed.
          Find your people, try something new, and make campus yours.
        </p>
        <div className="hero-actions">
          <Link className="button button-primary" to="/events">
            Explore events <ArrowRight size={17} />
          </Link>
          <Link className="button button-secondary" to="/register">
            Get started <ArrowDownRight size={17} />
          </Link>
        </div>
        <div className="student-proof">
          <div className="avatar-stack" aria-hidden="true">
            <span className="avatar avatar-one">J</span>
            <span className="avatar avatar-two">M</span>
            <span className="avatar avatar-three">A</span>
            <span className="avatar avatar-four">S</span>
          </div>
          <span><strong>Good company starts here.</strong><br />Join students making the most of campus.</span>
        </div>
      </div>
      <HeroArtwork />
      <div className="hero-bottom-line"><span /> GOOD TIMES ARE CLOSER THAN YOU THINK <span /></div>
    </section>
  )
}

function AboutSection() {
  return (
    <section className="about-section" id="about">
      <div className="about-content section-shell">
        <span className="eyebrow eyebrow-light"><span className="eyebrow-dot" /> A CAMPUS THAT FEELS LIKE YOURS</span>
        <div className="about-row">
          <h2>There's more to college than what's on your syllabus.</h2>
          <div>
            <p>
              CampusConnect brings the people, places, and moments that make
              campus life unforgettable into one easy place.
            </p>
            <Link className="button button-light" to="/register">
              Find your people <ArrowRight size={16} />
            </Link>
          </div>
        </div>
        <div className="about-stats">
          <div><UsersRound size={19} /><strong>One campus</strong><span>Endless ways to connect</span></div>
          <div><CalendarDays size={19} /><strong>Every week</strong><span>Something worth showing up for</span></div>
          <div><Sparkles size={19} /><strong>All you</strong><span>Your next chapter starts here</span></div>
        </div>
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-main section-shell">
        <div className="footer-brand">
          <Logo />
          <p>Campus life is better together.<br />Go find your thing.</p>
        </div>
        <div className="footer-links">
          <div><strong>Discover</strong><Link to="/events">Explore events</Link><Link to="/about">About us</Link></div>
          <div><strong>Your account</strong><Link to="/login">Student log in</Link><Link to="/admin/login">Admin log in</Link><Link to="/register">Get started</Link></div>
          <div><strong>Say hello</strong><a href="mailto:hello@campusconnect.edu">Contact us</a><Link to="/about">For campus clubs</Link></div>
        </div>
      </div>
      <div className="footer-bottom section-shell">
        <span>© 2026 CampusConnect. Made for campus life.</span>
        <span>Show up. Find your people. <span className="footer-heart">♥</span></span>
      </div>
    </footer>
  )
}

function App() {
  return (
    <>
      <Navigation />
      <main>
        <Routes>
          <Route
            path="/"
            element={
              <>
                <HeroSection />
                <FeaturedEvents />
                <AboutSection />
              </>
            }
          />
          <Route path="/events" element={<EventsPage />} />
          <Route path="/events/:eventId" element={<EventDetailsPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/login" element={<LoginPage role="student" />} />
          <Route path="/admin/login" element={<LoginPage role="admin" />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route
            path="/dashboard"
            element={
              <RequireRole role="student">
                <DashboardPage />
              </RequireRole>
            }
          />
          <Route
            path="/admin"
            element={
              <RequireRole role="admin">
                <AdminDashboardPage />
              </RequireRole>
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
      <Footer />
    </>
  )
}

function RequireRole({ role, children }) {
  const { user, status } = useSession()
  const location = useLocation()

  if (status === 'loading') {
    return <p className="session-loading" role="status">Checking your account…</p>
  }
  if (status === 'error') {
    return <p className="session-loading" role="alert">
      Could not check your session. Check that the CampusConnect API is running, then refresh.
    </p>
  }
  if (!user) {
    return <Navigate to={role === 'admin' ? '/admin/login' : '/login'} replace state={{ from: location }} />
  }
  if (user.role !== role) {
    return <Navigate to={user.role === 'admin' ? '/admin' : '/dashboard'} replace />
  }

  return children
}

export default App
