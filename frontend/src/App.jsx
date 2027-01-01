import React, { lazy, Suspense, useLayoutEffect, useState } from 'react'
import { BrowserRouter as Router, Routes, Route, NavLink, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Analytics } from '@vercel/analytics/react'
import './App.css'
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  ClipboardList,
  FileText,
  Filter,
  LayoutDashboard,
  Landmark,
  Moon,
  Newspaper,
  Search,
  Sun,
  TrendingUp,
} from 'lucide-react'
import MarketLoader from './MarketLoader'

const Dashboard = lazy(() => import('./pages/Dashboard'))
const StockResearch = lazy(() => import('./pages/StockResearch'))
const Watchlist = lazy(() => import('./pages/Watchlist'))
const MarketAnnouncements = lazy(() => import('./pages/MarketAnnouncements'))
const Scanner = lazy(() => import('./pages/Scanner'))
const MarketNews = lazy(() => import('./pages/MarketNews'))
const TodayStory = lazy(() => import('./pages/TodayStory'))
const InstitutionalFlows = lazy(() => import('./pages/InstitutionalFlows'))
const Report = lazy(() => import('./pages/Report'))

const NAV_GROUPS = [
  {
    label: 'Overview',
    items: [
      { to: '/', label: 'Market dashboard', mobileLabel: 'Markets', Icon: LayoutDashboard, end: true },
    ],
  },
  {
    label: 'Market activity',
    items: [
      { to: '/scanner', label: 'Stock screener', mobileLabel: 'Screener', Icon: Filter },
      { to: '/flows', label: 'FII / DII tracker', mobileLabel: 'Flows', Icon: Landmark },
      { to: '/report', label: 'Daily report', mobileLabel: 'Report', Icon: ClipboardList },
      { to: '/news', label: 'Market news', mobileLabel: 'News', Icon: Newspaper },
      { to: '/announcements', label: 'Company filings', mobileLabel: 'Filings', Icon: FileText },
    ],
  },
  {
    label: 'Research',
    items: [
      { to: '/research', label: 'Stock research', mobileLabel: 'Research', Icon: Search },
      { to: '/watchlist', label: 'Watchlist', mobileLabel: 'Watchlist', Icon: Bookmark },
    ],
  },
  {
    label: 'Tools',
    items: [
      { to: '/today-story', label: 'Today Story', mobileLabel: 'Story', Icon: Activity },
    ],
  },
]

const AppShell = () => {
  const navigate = useNavigate()
  const location = useLocation()
  const [theme, setTheme] = useState(() => (
    localStorage.getItem('stock-intelligence-theme') === 'dark' ? 'dark' : 'light'
  ))
  const [symbolSearch, setSymbolSearch] = useState('')
  const pageTitle = location.pathname.startsWith('/research')
    ? 'Stock research'
    : NAV_GROUPS.flatMap((group) => group.items)
      .find((item) => item.to !== '/' && location.pathname.startsWith(item.to))?.label
      || 'Market dashboard'

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('stock-intelligence-theme', theme)
  }, [theme])

  const goBack = () => {
    if (window.history.state?.idx > 0) {
      navigate(-1)
    } else {
      navigate('/')
    }
  }

  const searchStock = (event) => {
    event.preventDefault()
    const symbol = symbolSearch.trim().toUpperCase()
    if (!symbol) return
    navigate(`/research/${encodeURIComponent(symbol.includes('.') ? symbol : `${symbol}.NS`)}`)
    setSymbolSearch('')
  }

  return (
    <div className="app-shell flex min-h-screen font-sans">
      <aside className="app-sidebar fixed hidden h-full w-64 lg:block">
        <div className="p-6">
          <div className="app-brand mb-8 flex items-center gap-2">
            <div className="rounded-lg bg-blue-600 p-1.5">
              <TrendingUp size={24} className="text-white" />
            </div>
            <span><strong>Market</strong><small>INTELLIGENCE</small></span>
          </div>
          <nav className="app-sidebar-nav" aria-label="Workspace">
            {NAV_GROUPS.map((group) => (
              <div className="app-nav-group" key={group.label}>
                <p className="app-nav-caption">{group.label}</p>
                <div className="app-nav-links">
                  {group.items.map(({ to, label, Icon, end }) => (
                    <NavLink
                      key={to}
                      to={to}
                      end={end}
                      className={({ isActive }) => `app-nav-link group ${isActive ? 'is-active' : ''}`}
                    >
                      <Icon size={18} />
                      <span>{label}</span>
                    </NavLink>
                  ))}
                </div>
              </div>
            ))}
          </nav>
        </div>
        <div className="app-sidebar-footer p-6">
          <div className="app-sidebar-note rounded-2xl p-4">
            <p className="app-sidebar-note-kicker mb-1 text-xs font-bold uppercase tracking-widest">Open market workspace</p>
            <p className="app-sidebar-note-title flex items-center gap-2 text-sm font-bold">
              <Activity size={15} className="text-emerald-400" /> Public market data
            </p>
            <p className="app-sidebar-note-copy mt-2 text-xs">No sign-in or broker connection</p>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col lg:ml-64">
        <header className="app-topbar sticky top-0 z-20">
          <div className="app-topbar-context">
            <button type="button" onClick={goBack} className="app-back-button" aria-label="Go back">
              <ArrowLeft size={18} />
            </button>
            <div>
              <span className="app-topbar-kicker">INDIAN MARKETS</span>
              <strong>{pageTitle}</strong>
            </div>
          </div>
          <form className="app-symbol-search" role="search" onSubmit={searchStock}>
            <Search size={17} aria-hidden="true" />
            <label className="sr-only" htmlFor="global-stock-search">Search an NSE stock symbol</label>
            <input
              id="global-stock-search"
              value={symbolSearch}
              onChange={(event) => setSymbolSearch(event.target.value)}
              placeholder="Search NSE symbol · RELIANCE"
              autoComplete="off"
            />
            <button type="submit" aria-label="Search stock">
              <ArrowRight size={16} />
            </button>
          </form>
          <div className="app-topbar-actions">
            <span className="app-data-label hidden items-center gap-1.5 text-xs font-bold sm:flex">
              <Activity size={14} className="text-emerald-500" /> NSE · BSE DATA
            </span>
            <button
              type="button"
              onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')}
              className="app-theme-button"
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            >
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>
        </header>

        <nav
          aria-label="Primary navigation"
          className="app-mobile-nav lg:hidden"
        >
          {NAV_GROUPS.flatMap((group) => group.items).map(({ to, mobileLabel, Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => `app-mobile-link ${isActive ? 'is-active' : ''}`}
            >
              <Icon size={15} />
              <span>{mobileLabel}</span>
            </NavLink>
          ))}
        </nav>

        <main className="app-main mx-auto w-full min-w-0 max-w-7xl p-4 sm:p-5 md:p-8">
          <Suspense fallback={<MarketLoader label="Loading page…" />}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/research" element={<StockResearch theme={theme} />} />
              <Route path="/research/:symbol" element={<StockResearch theme={theme} />} />
              <Route path="/watchlist" element={<Watchlist />} />
              <Route path="/announcements" element={<MarketAnnouncements />} />
              <Route path="/scanner" element={<Scanner />} />
              <Route path="/flows" element={<InstitutionalFlows />} />
              <Route path="/report" element={<Report />} />
              <Route path="/today-story" element={<TodayStory />} />
              <Route path="/ask" element={<Navigate to="/today-story" replace />} />
              <Route path="/news" element={<MarketNews />} />
              <Route path="/news/:articleId" element={<MarketNews />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </main>
      </div>
    </div>
  )
}

const App = () => (
  <Router>
    <AppShell />
    <Analytics />
  </Router>
)

export default App
