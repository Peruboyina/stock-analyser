import React, { lazy, Suspense, useLayoutEffect, useState } from 'react'
import { BrowserRouter as Router, Routes, Route, NavLink, Navigate, useNavigate } from 'react-router-dom'
import { Analytics } from '@vercel/analytics/react'
import './App.css'
import {
  Activity,
  ArrowLeft,
  Bookmark,
  FileText,
  Filter,
  LayoutDashboard,
  MessageCircle,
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
const AskMe = lazy(() => import('./pages/AskMe'))

const AppShell = () => {
  const navigate = useNavigate()
  const [theme, setTheme] = useState(() => (
    localStorage.getItem('stock-intelligence-theme') === 'dark' ? 'dark' : 'light'
  ))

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

  return (
    <div className="app-shell flex min-h-screen font-sans text-gray-900">
      <aside className="app-sidebar fixed hidden h-full w-64 text-slate-300 lg:block">
        <div className="p-6">
          <div className="app-brand mb-8 flex items-center gap-2 text-white">
            <div className="rounded-lg bg-blue-600 p-1.5">
              <TrendingUp size={24} className="text-white" />
            </div>
            <span><strong>Market</strong><small>INTELLIGENCE</small></span>
          </div>
          <p className="app-nav-caption">Workspace</p>
          <nav className="app-sidebar-nav space-y-1">
            <NavLink
              to="/"
              end
              className={({ isActive }) => `group flex items-center gap-3 rounded-xl px-4 py-3 transition ${isActive ? 'bg-slate-800 text-white' : 'hover:bg-slate-800 hover:text-white'}`}
            >
              {({ isActive }) => (
                <>
                  <LayoutDashboard size={20} className={isActive ? 'text-blue-400' : 'group-hover:text-blue-400'} />
                  <span className="text-sm font-semibold">Dashboard</span>
                </>
              )}
            </NavLink>
            <NavLink
              to="/research"
              className={({ isActive }) => `group flex items-center gap-3 rounded-xl px-4 py-3 transition ${isActive ? 'bg-slate-800 text-white' : 'hover:bg-slate-800 hover:text-white'}`}
            >
              {({ isActive }) => (
                <>
                  <Search size={20} className={isActive ? 'text-blue-400' : 'group-hover:text-blue-400'} />
                  <span className="text-sm font-semibold">Stock Research</span>
                </>
              )}
            </NavLink>
            <NavLink
              to="/watchlist"
              className={({ isActive }) => `group flex items-center gap-3 rounded-xl px-4 py-3 transition ${isActive ? 'bg-slate-800 text-white' : 'hover:bg-slate-800 hover:text-white'}`}
            >
              {({ isActive }) => (
                <>
                  <Bookmark size={20} className={isActive ? 'text-blue-400' : 'group-hover:text-blue-400'} />
                  <span className="text-sm font-semibold">My Watchlist</span>
                </>
              )}
            </NavLink>
            <NavLink
              to="/scanner"
              className={({ isActive }) => `group flex items-center gap-3 rounded-xl px-4 py-3 transition ${isActive ? 'bg-slate-800 text-white' : 'hover:bg-slate-800 hover:text-white'}`}
            >
              {({ isActive }) => (
                <>
                  <Filter size={20} className={isActive ? 'text-blue-400' : 'group-hover:text-blue-400'} />
                  <span className="text-sm font-semibold">Stock Scanner</span>
                </>
              )}
            </NavLink>
            <NavLink
              to="/announcements"
              className={({ isActive }) => `group flex items-center gap-3 rounded-xl px-4 py-3 transition ${isActive ? 'bg-slate-800 text-white' : 'hover:bg-slate-800 hover:text-white'}`}
            >
              {({ isActive }) => (
                <>
                  <FileText size={20} className={isActive ? 'text-blue-400' : 'group-hover:text-blue-400'} />
                  <span className="text-sm font-semibold">Announcements</span>
                </>
              )}
            </NavLink>
            <NavLink
              to="/ask"
              className={({ isActive }) => `group flex items-center gap-3 rounded-xl px-4 py-3 transition ${isActive ? 'bg-slate-800 text-white' : 'hover:bg-slate-800 hover:text-white'}`}
            >
              {({ isActive }) => (
                <>
                  <MessageCircle size={20} className={isActive ? 'text-blue-400' : 'group-hover:text-blue-400'} />
                  <span className="text-sm font-semibold">Ask Me</span>
                </>
              )}
            </NavLink>
            <NavLink
              to="/news"
              className={({ isActive }) => `group flex items-center gap-3 rounded-xl px-4 py-3 transition ${isActive ? 'bg-slate-800 text-white' : 'hover:bg-slate-800 hover:text-white'}`}
            >
              {({ isActive }) => (
                <>
                  <Newspaper size={20} className={isActive ? 'text-blue-400' : 'group-hover:text-blue-400'} />
                  <span className="text-sm font-semibold">Market News</span>
                </>
              )}
            </NavLink>
          </nav>
        </div>
        <div className="absolute bottom-0 w-full p-6">
          <div className="app-sidebar-note rounded-2xl p-4">
            <p className="mb-1 text-xs font-bold uppercase tracking-widest text-slate-500">Built for open access</p>
            <p className="flex items-center gap-2 text-sm font-bold text-white">
              <Activity size={15} className="text-emerald-400" /> Public market data
            </p>
            <p className="mt-2 text-xs text-slate-400">No sign-in or broker connection</p>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col lg:ml-64">
        <header className="app-topbar sticky top-0 z-20 flex h-16 items-center justify-between px-5 md:px-8">
          <button
            type="button"
            onClick={goBack}
            className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-gray-600 transition hover:bg-gray-100 hover:text-gray-900"
            aria-label="Go back"
          >
            <ArrowLeft size={18} />
            <span className="hidden sm:inline">Back</span>
          </button>
          <div className="flex items-center gap-3">
            <span className="app-data-label hidden items-center gap-1.5 text-xs font-bold sm:flex">
              <Activity size={14} className="text-emerald-500" /> Public data · No broker
            </span>
            <button
              type="button"
              onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')}
              className="rounded-lg border border-gray-200 p-2 text-gray-600 transition hover:bg-gray-100 hover:text-gray-900"
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            >
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>
        </header>

        <nav
          aria-label="Primary navigation"
          className="app-mobile-nav grid grid-cols-2 gap-1 px-3 py-2 min-[360px]:grid-cols-3 lg:hidden"
        >
          {[
            { to: '/', label: 'Dashboard', Icon: LayoutDashboard, end: true },
            { to: '/research', label: 'Research', Icon: Search },
            { to: '/watchlist', label: 'Watchlist', Icon: Bookmark },
            { to: '/scanner', label: 'Screener', Icon: Filter },
            { to: '/announcements', label: 'Filings', Icon: FileText },
            { to: '/ask', label: 'Ask Me', Icon: MessageCircle },
            { to: '/news', label: 'News', Icon: Newspaper },
          ].map(({ to, label, Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => `inline-flex min-w-0 items-center justify-center gap-1.5 rounded-lg px-1.5 py-2.5 text-[11px] font-semibold transition min-[360px]:text-xs ${
                isActive ? 'bg-blue-50 text-blue-700' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon size={15} />
              {label}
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
              <Route path="/ask" element={<AskMe />} />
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
