import React from 'react'

const MarketLoader = ({ label = 'Reading market activity…', compact = false }) => (
  <div
    role="status"
    aria-live="polite"
    className={`market-loader ${compact ? 'market-loader-compact' : ''}`}
  >
    <span className="market-loader-visual" aria-hidden="true">
      <span className="market-loader-chart">
        <span className="market-loader-bar" />
        <span className="market-loader-bar" />
        <span className="market-loader-bar" />
        <span className="market-loader-bar" />
        <span className="market-loader-bar" />
      </span>
    </span>
    <span className="market-loader-label">{label}</span>
  </div>
)

export default MarketLoader
