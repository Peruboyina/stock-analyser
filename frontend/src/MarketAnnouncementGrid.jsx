import React from 'react'
import { ExternalLink } from 'lucide-react'
import { Link } from 'react-router-dom'
import { formatAnnouncementDateTime } from './marketAnnouncementUtils'

const NSE_ANNOUNCEMENTS_URL = 'https://www.nseindia.com/companies-listing/corporate-filings-announcements'

const MarketAnnouncementGrid = ({ items, watchlist, sourceUrl }) => {
  const renderFiling = (filing, key) => {
    const filingUrl = filing.attachmentUrl || sourceUrl || NSE_ANNOUNCEMENTS_URL
    return (
      <div key={key} className="rounded-lg border border-gray-100 bg-white p-3">
        <p className="text-sm font-semibold leading-5 text-gray-800">{filing.headline}</p>
        <p className="mt-2 line-clamp-4 text-sm leading-5 text-gray-600">
          {filing.orderRelated ? `Order brief: ${filing.orderBrief || filing.summary}` : filing.summary}
        </p>
        {filing.orderRelated && (
          <p className="mt-2 text-xs font-semibold text-gray-700">
            Order value: {filing.orderValue || 'Not stated in filing'}
          </p>
        )}
        {filing.details && filing.details !== filing.summary && (
          <details className="mt-2 text-xs text-gray-500">
            <summary className="cursor-pointer font-semibold text-blue-700">Filing details</summary>
            <p className="mt-2 leading-5">{filing.details}</p>
          </details>
        )}
        <p className="mt-3 text-xs text-gray-400">
          {formatAnnouncementDateTime(filing.publishedAt)} IST
        </p>
        {!filing.attachmentUrl && (
          <p className="mt-1 text-[10px] text-gray-400">Direct filing link not supplied by NSE.</p>
        )}
        <a
          href={filingUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-3 inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-semibold text-blue-700 transition hover:bg-blue-50"
        >
          View filing <ExternalLink size={15} />
        </a>
      </div>
    )
  }

  return (
    <div className="market-announcement-grid grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
      {items.map((item) => {
        const filings = item.announcements || [item]
        const latest = filings[0]
        const isWatchlisted = watchlist.includes(item.symbol)
        return (
          <article
            key={`${item.symbol}-${item.company}`}
            className="flex min-w-0 flex-col rounded-xl border border-gray-100 bg-gray-50 p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                {item.symbol ? (
                  <Link
                    to={`/research/${item.symbol}`}
                    className="block truncate text-sm font-bold text-gray-900 hover:text-blue-700"
                    title={item.company}
                  >
                    {item.company}
                  </Link>
                ) : (
                  <p className="truncate text-sm font-bold text-gray-900" title={item.company}>{item.company}</p>
                )}
                {item.symbol && (
                  <p className="mt-1 text-xs font-medium text-gray-500">{item.symbol.replace(/\.NS$/, '')}</p>
                )}
              </div>
              {isWatchlisted && (
                <span className="shrink-0 rounded-full bg-blue-50 px-2 py-1 text-[10px] font-bold text-blue-700">
                  Watchlist
                </span>
              )}
            </div>
            {item.orderRelated && (
              <span className="mt-3 w-fit rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-bold text-amber-800">
                Order / contract
              </span>
            )}
            {filings.length > 1 && (
              <span className="mt-2 text-xs font-semibold text-gray-500">
                {filings.length} announcements
              </span>
            )}
            <div className="mt-3">{renderFiling(latest, `${latest.publishedAt}-${latest.headline}`)}</div>
            {filings.length > 1 && (
              <details className="mt-3">
                <summary className="cursor-pointer text-xs font-semibold text-blue-700">
                  View {filings.length - 1} more {filings.length === 2 ? 'filing' : 'filings'}
                </summary>
                <div className="mt-2 space-y-2">
                  {filings.slice(1).map((filing, index) =>
                    renderFiling(filing, `${filing.publishedAt}-${filing.headline}-${index}`)
                  )}
                </div>
              </details>
            )}
          </article>
        )
      })}
    </div>
  )
}

export default MarketAnnouncementGrid
