import React, { useEffect, useState } from 'react'
import axios from 'axios'
import { ArrowLeft, ArrowRight, Clock3, ExternalLink, Newspaper, TrendingUp } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { API_BASE_URL } from '../api'
import MarketLoader from '../MarketLoader'

const WATCHLIST_KEY = 'stock-intelligence-watchlist'

const readWatchlist = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(WATCHLIST_KEY) || '[]')
    return Array.isArray(saved)
      ? [...new Set(saved.filter((symbol) => typeof symbol === 'string'))]
      : []
  } catch (error) {
    console.error('Unable to read the watchlist from local storage.', error)
    return []
  }
}

const getErrorMessage = (error, fallback) => (
  error.response?.data?.detail || error.message || fallback
)

const formatPublishedAt = (value) => {
  if (!value) return 'Publication time unavailable'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date)
}

const NewsImage = ({ article, className = '' }) => {
  const [imageFailed, setImageFailed] = useState(false)
  const label = article.relatedSymbols?.[0]?.symbol?.replace(/\.NS$/, '') || 'MARKET'

  return (
    <div className={`relative flex aspect-[16/9] items-center justify-center overflow-hidden bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-900 ${className}`}>
      {article.image && !imageFailed ? (
        <img
          src={article.image}
          alt=""
          loading="lazy"
          onError={() => setImageFailed(true)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <div className="flex flex-col items-center gap-2 text-blue-100">
          <TrendingUp size={36} />
          <span className="text-xs font-bold tracking-[0.2em]">{label}</span>
        </div>
      )}
      <span className="absolute bottom-3 left-3 rounded-md bg-slate-950/75 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-white">
        {article.image && !imageFailed ? article.source : 'Market update'}
      </span>
    </div>
  )
}

const NewsCard = ({ article }) => (
  <article className="group flex h-full flex-col overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-lg">
    <Link to={`/news/${article.id}`} className="block overflow-hidden">
      <NewsImage article={article} className="transition duration-500 group-hover:scale-[1.02]" />
    </Link>
    <div className="flex flex-1 flex-col p-4">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="max-w-[55%] truncate rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
          {article.source}
        </span>
        <time className="inline-flex shrink-0 items-center gap-1 text-gray-500">
          <Clock3 size={12} /> {formatPublishedAt(article.publishedAt)}
        </time>
      </div>
      <Link to={`/news/${article.id}`} className="mt-3 line-clamp-3 text-base font-bold leading-6 text-gray-900 transition group-hover:text-blue-700">
        {article.title}
      </Link>
      <p className="mt-2 line-clamp-4 text-sm leading-6 text-gray-600">
        {article.summary || 'Open the story to read the publisher’s latest update.'}
      </p>
      {article.relatedSymbols?.length > 0 && (
        <div className="mt-3">
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-500">Watchlist matches</p>
          <div className="flex flex-wrap gap-1.5">
            {article.relatedSymbols.map(({ name, symbol }) => (
              <Link
                key={symbol}
                to={`/research/${encodeURIComponent(symbol)}`}
                className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100"
              >
                {name}
              </Link>
            ))}
          </div>
        </div>
      )}
      {article.sectorImpact && (
        <div className="mt-3 rounded-lg border border-indigo-100 bg-indigo-50 p-3 text-xs leading-5 text-indigo-950">
          <span className="font-bold">Potential sector read-through · inferred: </span>
          {article.sectorImpact}
          {article.potentialStocks?.length > 0 && (
            <span className="mt-1 block font-semibold">
              Names to watch: {article.potentialStocks.map((symbol) => symbol.replace(/\.NS$/, '')).join(', ')}
            </span>
          )}
        </div>
      )}
      <Link
        to={`/news/${article.id}`}
        className="mt-auto inline-flex items-center gap-1 pt-4 text-sm font-bold text-blue-700 hover:text-blue-900"
      >
        Open briefing <ArrowRight size={15} />
      </Link>
    </div>
  </article>
)

const MarketNews = () => {
  const { articleId } = useParams()
  const [watchlist, setWatchlist] = useState(readWatchlist)
  const [feedState, setFeedState] = useState({ watchlistKey: null, feed: null, loading: true, error: '' })
  const [articleState, setArticleState] = useState({ articleId: null, article: null, error: '' })
  const watchlistKey = watchlist.join(',')
  const currentFeed = feedState.watchlistKey === watchlistKey
    ? feedState
    : { feed: null, loading: true, error: '' }
  const feed = currentFeed.feed || { market: [], watchlist: [], source: '' }
  const feedLoading = currentFeed.loading
  const feedError = currentFeed.error
  const currentArticle = articleState.articleId === articleId
    ? articleState
    : { article: null, error: '', loading: true }
  const article = currentArticle.article
  const articleLoading = currentArticle.loading
  const articleError = currentArticle.error

  useEffect(() => {
    const syncWatchlist = () => setWatchlist(readWatchlist())
    window.addEventListener('storage', syncWatchlist)
    return () => window.removeEventListener('storage', syncWatchlist)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const symbols = watchlistKey ? watchlistKey.split(',') : []

    if (articleId) {
      const params = new URLSearchParams()
      symbols.forEach((symbol) => params.append('symbols', symbol))

      axios.get(
        `${API_BASE_URL}/api/market/news/${encodeURIComponent(articleId)}?${params.toString()}`,
        { signal: controller.signal }
      )
        .then(({ data }) => setArticleState({ articleId, article: data, error: '' }))
        .catch((error) => {
          if (!axios.isCancel(error)) {
            setArticleState({
              articleId,
              article: null,
              error: getErrorMessage(error, 'Unable to load this news story.'),
            })
          }
        })

      return () => controller.abort()
    }

    const params = new URLSearchParams()
    symbols.forEach((symbol) => params.append('symbols', symbol))
    const query = params.toString()

    const loadFeed = () => {
      axios.get(`${API_BASE_URL}/api/market/news${query ? `?${query}` : ''}`, {
        signal: controller.signal,
      })
        .then(({ data }) => {
          if (!Array.isArray(data.market) || !Array.isArray(data.watchlist)) {
            throw new Error('The market news feed returned an unexpected response.')
          }
          setFeedState({ watchlistKey, feed: data, loading: false, error: '' })
        })
        .catch((error) => {
          if (!axios.isCancel(error)) {
            setFeedState({
              watchlistKey,
              feed: null,
              loading: false,
              error: getErrorMessage(error, 'Unable to load market news.'),
            })
          }
        })
    }

    loadFeed()
    const refreshTimer = window.setInterval(loadFeed, 300000)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') loadFeed()
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.clearInterval(refreshTimer)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      controller.abort()
    }
  }, [articleId, watchlistKey])

  if (articleId) {
    if (articleLoading) {
      return <MarketLoader label="Loading the news story…" />
    }
    if (articleError || !article) {
      return (
        <section className="rounded-2xl border border-gray-100 bg-white p-8 text-center">
          <p className="text-sm text-red-700">{articleError || 'This news story is unavailable.'}</p>
          <Link to="/news" className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-blue-700">
            <ArrowLeft size={16} /> Back to market news
          </Link>
        </section>
      )
    }

    return (
      <article className="mx-auto max-w-4xl space-y-6">
        <Link to="/news" className="inline-flex items-center gap-2 text-sm font-semibold text-blue-700 hover:text-blue-900">
          <ArrowLeft size={17} /> Back to market news
        </Link>
        <header className="space-y-3">
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-blue-700">
            <Newspaper size={15} /> {article.source}
          </p>
          <h1 className="text-2xl font-extrabold leading-tight text-gray-900 md:text-4xl">{article.title}</h1>
          <time className="block text-sm text-gray-500">{formatPublishedAt(article.publishedAt)}</time>
        </header>

        <NewsImage article={article} className="rounded-2xl" />

        <section className="rounded-2xl border border-gray-100 bg-white p-5 md:p-7">
          <h2 className="text-lg font-bold text-gray-900">Story summary</h2>
          <p className="mt-3 whitespace-pre-line text-sm leading-7 text-gray-700">
            {article.summary || 'The publisher has not provided a summary for this story.'}
          </p>
          <a
            href={article.url}
            target="_blank"
            rel="noreferrer"
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-700"
          >
            Read full story at source <ExternalLink size={15} />
          </a>
        </section>

        {(article.relatedSymbols?.length > 0 || article.sectorImpact) && (
          <section className="rounded-2xl border border-gray-100 bg-white p-5 md:p-7">
            <h2 className="text-lg font-bold text-gray-900">Related stocks and sector</h2>
            {article.relatedSymbols?.length > 0 && (
              <p className="mt-3 text-sm text-gray-700">
                Watchlist matches: {article.relatedSymbols.map(({ name, symbol }) => `${name} (${symbol.replace(/\.NS$/, '')})`).join(', ')}
              </p>
            )}
            {article.sectorImpact && (
              <div className="mt-3 rounded-xl bg-blue-50 p-4 text-sm leading-6 text-blue-900">
                <p><span className="font-bold">Potential sector read-through (inferred): </span>{article.sectorImpact}</p>
                {article.potentialStocks?.length > 0 && (
                  <p className="mt-2">
                    Potential names to watch: {article.potentialStocks.map((symbol) => symbol.replace(/\.NS$/, '')).join(', ')}
                  </p>
                )}
                <p className="mt-2 text-xs">{article.impactDisclaimer}</p>
              </div>
            )}
          </section>
        )}

        <section className="rounded-2xl border border-gray-100 bg-white p-5 md:p-7">
          <h2 className="text-lg font-bold text-gray-900">Main points</h2>
          <ul className="mt-4 space-y-3">
            {article.keyPoints?.map((point, index) => (
              <li key={`${index}-${point}`} className="flex gap-3 text-sm leading-6 text-gray-700">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-800">
                  {index + 1}
                </span>
                {point}
              </li>
            ))}
          </ul>
        </section>
      </article>
    )
  }

  return (
    <div className="space-y-7">
      <section className="relative isolate overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-950 via-blue-950 to-slate-900 p-6 text-white shadow-lg md:p-8">
        <div aria-hidden="true" className="absolute -right-20 -top-28 -z-10 h-72 w-72 rounded-full border-[36px] border-white/5" />
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-3xl">
            <p className="inline-flex items-center gap-2 rounded-full border border-blue-300/20 bg-blue-300/10 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-blue-100">
              <Newspaper size={14} /> Publisher-sourced updates
            </p>
            <h1 className="mt-4 text-3xl font-extrabold tracking-tight md:text-4xl">Market news & briefings</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300">
              Follow current market headlines, updates relevant to your watchlist, and clearly labeled sector context.
            </p>
            <p className="mt-4 text-xs text-blue-200">
              Refreshes every 5 minutes <span className="mx-1 text-blue-400">·</span> {feed.source || 'The Economic Times RSS'}
            </p>
          </div>
          <div className="grid min-w-64 grid-cols-2 gap-3">
            <div className="rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Market stories</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{feedLoading ? '—' : feed.market.length}</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Watchlist matches</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{feedLoading ? '—' : feed.watchlist.length}</p>
            </div>
          </div>
        </div>
      </section>

      {feedError && (
        <p role="alert" className="rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-red-700">
          {feedError}
        </p>
      )}

      <div className="grid items-start gap-7 xl:grid-cols-2">
        <section className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-gray-900">Watchlist briefing</h2>
              <p className="mt-1 text-sm text-gray-500">Recent stories that mention your saved stocks.</p>
            </div>
            <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-800">
              {feedLoading ? '…' : feed.watchlist.length}
            </span>
          </div>
          {feedLoading ? (
            <div className="rounded-xl border border-gray-100 bg-white p-3">
              <MarketLoader compact label="Loading watchlist news…" />
            </div>
          ) : watchlist.length === 0 ? (
            <p className="rounded-xl border border-dashed border-gray-300 bg-white p-6 text-sm text-gray-500">
              Add stocks to My Watchlist to see matching news here.
            </p>
          ) : feed.watchlist.length === 0 ? (
            <p className="rounded-xl border border-gray-100 bg-white p-6 text-sm leading-6 text-gray-500">
              No current headlines in this feed matched your watchlist. Check back after the next refresh.
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {feed.watchlist.map((item) => <NewsCard key={item.id} article={item} />)}
            </div>
          )}
        </section>

        <section className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-gray-900">Market headlines</h2>
              <p className="mt-1 text-sm text-gray-500">Other current stories from this publisher feed.</p>
            </div>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">
              {feedLoading ? '…' : feed.market.length}
            </span>
          </div>
          {feedLoading ? (
            <div className="rounded-xl border border-gray-100 bg-white p-3">
              <MarketLoader compact label="Loading market news…" />
            </div>
          ) : feed.market.length === 0 && !feedError ? (
            <p className="rounded-xl border border-gray-100 bg-white p-6 text-sm text-gray-500">No other market headlines are available right now.</p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {feed.market.map((item) => <NewsCard key={item.id} article={item} />)}
            </div>
          )}
        </section>
      </div>

      <p className="text-xs leading-5 text-gray-500">
        News summaries and images are supplied by the publisher. Sector and peer references are inferred and do not indicate guaranteed price movement or investment advice.
      </p>
    </div>
  )
}

export default MarketNews
