import csv
import hashlib
import io
import json
import logging
import os
import re
import threading
import time
import xml.etree.ElementTree as ET
from datetime import date, datetime, time as datetime_time, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any, Literal, Optional
from urllib.parse import quote, urlencode, urlparse

import requests
from bs4 import BeautifulSoup
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv
from pydantic import BaseModel, Field
import yfinance as yf
import pandas as pd
from math import isfinite

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

app = FastAPI(title="Stock Intelligence AI API")
logger = logging.getLogger(__name__)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

NSE_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json, text/plain, */*",
    "Referer": "https://www.nseindia.com/",
}
BSE_HEADERS = {
    "User-Agent": NSE_HEADERS["User-Agent"],
    "Accept": "application/json, text/plain, */*",
    "Origin": "https://www.bseindia.com",
    "Referer": "https://www.bseindia.com/indices",
}
NSE_EQUITY_LIST_URL = "https://archives.nseindia.com/content/equities/EQUITY_L.csv"
NSE_ANNOUNCEMENTS_URL = "https://www.nseindia.com/api/corporate-announcements"
NSE_TRADING_HOLIDAYS_URL = "https://www.nseindia.com/api/holiday-master?type=trading"
NSE_LARGE_DEALS_URL = "https://www.nseindia.com/api/snapshot-capital-market-largedeal?index=largeDeals"
NSE_VARIATIONS_URL = "https://www.nseindia.com/api/live-analysis-variations"
NSE_INDICES_URL = "https://www.nseindia.com/api/allIndices"
NSE_FII_DII_FLOWS_URL = "https://www.nseindia.com/api/fiidiiTradeReact"
NSE_ANNOUNCEMENTS_PAGE = "https://www.nseindia.com/companies-listing/corporate-filings-announcements"
NSE_BULK_DEALS_PAGE = "https://www.nseindia.com/market-data/bulk-deal"
BSE_BULK_DEALS_PAGE = "https://www.bseindia.com/markets/equity/EQReports/Bulk_Deals"
BSE_BULK_DEALS_API = "https://api.bseindia.com/BseIndiaAPI/api/HomeBulkblockDealNew/w?scripcode="
BSE_SENSEX_API_URL = "https://api.bseindia.com/BseIndiaAPI/api/IndexSensexData1/w"
SCREENER_COMPANY_URL = "https://www.screener.in/company/"
MARKET_NEWS_RSS_URL = "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms"
DATA_CACHE: dict[str, tuple[float, Any]] = {}
DATA_CACHE_LOCK = threading.Lock()
DATA_REQUEST_LOCKS: dict[str, threading.Lock] = {}
INDIA_TIMEZONE = timezone(timedelta(hours=5, minutes=30))
MARKET_OPEN_TIME = datetime_time(9, 15)
MARKET_CLOSE_TIME = datetime_time(15, 30)
YAHOO_CHART_URL = "https://query1.finance.yahoo.com/v8/finance/chart/"
NEWS_SECTOR_KEYWORDS = {
    "Automobile": ("automobile", "auto sector", "car sales", "vehicle sales", "ev sales", "two-wheeler"),
    "Banks & Financials": ("bank", "banks", "lender", "lending", "rbi", "credit growth", "nbfc"),
    "Energy": ("crude oil", "oil prices", "renewable energy", "power sector", "energy", "natural gas"),
    "FMCG": ("fmcg", "consumer goods", "consumer staples"),
    "Information Technology": ("information technology", "it services", "software services", "artificial intelligence", "ai stocks"),
    "Metals": ("steel", "metal prices", "copper", "aluminium", "iron ore"),
    "Pharma & Healthcare": ("pharma", "pharmaceutical", "healthcare", "drug maker", "clinical trial"),
    "Telecom": ("telecom", "wireless", "5g spectrum", "mobile tariffs"),
}
NEWS_COMPANY_ALIASES = {
    "RELIANCE.NS": ("RELIANCE", "RELIANCE INDUSTRIES"),
    "TCS.NS": ("TCS", "TATA CONSULTANCY SERVICES"),
    "HDFCBANK.NS": ("HDFC BANK",),
    "INFY.NS": ("INFOSYS",),
    "ICICIBANK.NS": ("ICICI BANK",),
    "ITC.NS": ("ITC",),
    "SBIN.NS": ("SBI", "STATE BANK OF INDIA"),
    "BHARTIARTL.NS": ("BHARTI AIRTEL", "AIRTEL"),
    "LICI.NS": ("LIFE INSURANCE CORPORATION", "LIC"),
    "HINDUNILVR.NS": ("HINDUSTAN UNILEVER", "HUL"),
    "TATASTEEL.NS": ("TATA STEEL",),
    "TATAMOTORS.NS": ("TATA MOTORS",),
    "PAYTM.NS": ("PAYTM", "ONE 97 COMMUNICATIONS"),
    "MEDANTA.NS": ("MEDANTA", "GLOBAL HEALTH"),
}


class AskMeMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class AskMeRequest(BaseModel):
    question: str = Field(min_length=2, max_length=2000)
    history: list[AskMeMessage] = Field(default_factory=list)


ORDER_DISCLOSURE_PATTERN = re.compile(
    r"\bletter\s+of\s+(?:award|acceptance|intent)\b"
    r"|\baward\s+of\s+(?:(?:a|the)\s+)?(?:work\s+)?orders?\b"
    r"|\b(?:work|purchase|supply|project|service)\s+orders?\b.{0,120}"
    r"\b(?:received|awarded|secured|bagged|won)\b"
    r"|\b(?:received|awarded|secured|bagged|won)\b.{0,120}"
    r"\b(?:work|purchase|supply|project|service)?\s*orders?\b"
    r"|\bcontracts?\b.{0,100}\b(?:received|awarded|secured|bagged|won)\b"
    r"|\b(?:received|awarded|secured|bagged|won)\b.{0,100}\bcontracts?\b",
    re.IGNORECASE,
)
NON_COMMERCIAL_ORDER_PATTERN = re.compile(
    r"\b(?:court|tribunal|tax|gst|customs|sebi|regulatory|penalty|litigation|"
    r"legal|dispute|warning letter|orders passed)\b",
    re.IGNORECASE,
)
ORDER_VALUE_PATTERN = re.compile(
    r"(?:₹|INR\b|Rs\.?\s*)\s*([\d,]+(?:\.\d+)?)\s*"
    r"(crore|crores|cr|lakh|lakhs|million|mn|billion|bn)?\b",
    re.IGNORECASE,
)
POPULAR_STOCKS = [
    {"symbol": "RELIANCE.NS", "name": "Reliance Industries Ltd.", "sector": "Energy", "exchange": "NSE"},
    {"symbol": "TCS.NS", "name": "Tata Consultancy Services Ltd.", "sector": "Information Technology", "exchange": "NSE"},
    {"symbol": "HDFCBANK.NS", "name": "HDFC Bank Ltd.", "sector": "Financial Services", "exchange": "NSE"},
    {"symbol": "INFY.NS", "name": "Infosys Ltd.", "sector": "Information Technology", "exchange": "NSE"},
    {"symbol": "ICICIBANK.NS", "name": "ICICI Bank Ltd.", "sector": "Financial Services", "exchange": "NSE"},
    {"symbol": "ITC.NS", "name": "ITC Ltd.", "sector": "FMCG", "exchange": "NSE"},
    {"symbol": "SBIN.NS", "name": "State Bank of India", "sector": "Financial Services", "exchange": "NSE"},
    {"symbol": "BHARTIARTL.NS", "name": "Bharti Airtel Ltd.", "sector": "Telecom", "exchange": "NSE"},
    {"symbol": "LICI.NS", "name": "Life Insurance Corporation of India", "sector": "Financial Services", "exchange": "NSE"},
    {"symbol": "HINDUNILVR.NS", "name": "Hindustan Unilever Ltd.", "sector": "FMCG", "exchange": "NSE"},
    {"symbol": "TATASTEEL.NS", "name": "Tata Steel Ltd.", "sector": "Metals", "exchange": "NSE"},
    {"symbol": "TATAMOTORS.NS", "name": "Tata Motors Ltd.", "sector": "Automobile", "exchange": "NSE"},
]
SECTOR_STOCKS = {
    "Automobile": ["MARUTI", "M&M", "TATAMOTORS", "BAJAJ-AUTO", "EICHERMOT", "HEROMOTOCO"],
    "Banks & Financials": ["HDFCBANK", "ICICIBANK", "SBIN", "AXISBANK", "KOTAKBANK", "BAJFINANCE"],
    "Energy": ["RELIANCE", "ONGC", "NTPC", "POWERGRID", "COALINDIA", "BPCL"],
    "FMCG": ["ITC", "HINDUNILVR", "NESTLEIND", "TATACONSUM", "BRITANNIA", "DABUR"],
    "Information Technology": ["TCS", "INFY", "HCLTECH", "WIPRO", "TECHM", "LTIM"],
    "Metals": ["TATASTEEL", "JSWSTEEL", "HINDALCO", "VEDL", "NMDC", "JINDALSTEL"],
    "Pharma & Healthcare": ["SUNPHARMA", "DRREDDY", "CIPLA", "DIVISLAB", "APOLLOHOSP", "TORNTPHARM"],
    "Telecom": ["BHARTIARTL", "IDEA", "INDUSTOWER"],
}


def _get_nse_data(
    cache_key: str,
    url: str,
    cache_seconds: int,
    as_json: bool = True,
) -> Any:
    now = time.monotonic()
    with DATA_CACHE_LOCK:
        cached = DATA_CACHE.get(cache_key)
        if cached and cached[0] > now:
            return cached[1]
        request_lock = DATA_REQUEST_LOCKS.setdefault(cache_key, threading.Lock())

    with request_lock:
        with DATA_CACHE_LOCK:
            cached = DATA_CACHE.get(cache_key)
            if cached and cached[0] > time.monotonic():
                return cached[1]

        try:
            response = requests.get(url, headers=NSE_HEADERS, timeout=20)
            response.raise_for_status()
        except requests.RequestException as error:
            raise HTTPException(
                status_code=502,
                detail=f"NSE data is temporarily unavailable ({cache_key}).",
            ) from error

        if as_json:
            try:
                data = response.json()
            except ValueError as error:
                raise HTTPException(
                    status_code=502,
                    detail=f"NSE returned invalid data ({cache_key}).",
                ) from error
        else:
            data = response.text

        with DATA_CACHE_LOCK:
            DATA_CACHE[cache_key] = (time.monotonic() + cache_seconds, data)
    return data


def _get_cached_html(cache_key: str, url: str, cache_seconds: int) -> str:
    now = time.monotonic()
    with DATA_CACHE_LOCK:
        cached = DATA_CACHE.get(cache_key)
        if cached and cached[0] > now:
            return cached[1]

    try:
        response = requests.get(
            url,
            headers={"User-Agent": NSE_HEADERS["User-Agent"]},
            timeout=12,
        )
        response.raise_for_status()
    except requests.RequestException as error:
        raise HTTPException(
            status_code=502,
            detail=f"Quarterly shareholding data is temporarily unavailable ({cache_key}).",
        ) from error

    with DATA_CACHE_LOCK:
        DATA_CACHE[cache_key] = (time.monotonic() + cache_seconds, response.text)
    return response.text


def _is_indian_market_open(now: Optional[datetime] = None) -> bool:
    market_time = now or datetime.now(INDIA_TIMEZONE)
    return (
        market_time.weekday() < 5
        and MARKET_OPEN_TIME <= market_time.time() <= MARKET_CLOSE_TIME
    )


def _get_nse_trading_holidays() -> set[date]:
    payload = _get_nse_data("nse-trading-holidays", NSE_TRADING_HOLIDAYS_URL, 86400)
    holidays = payload.get("CM") if isinstance(payload, dict) else None
    if not isinstance(holidays, list):
        raise HTTPException(status_code=502, detail="NSE returned invalid trading-holiday data.")

    holiday_dates = set()
    for holiday in holidays:
        if not isinstance(holiday, dict) or not holiday.get("tradingDate"):
            continue
        try:
            holiday_dates.add(datetime.strptime(holiday["tradingDate"], "%d-%b-%Y").date())
        except ValueError:
            logger.warning("NSE returned an invalid trading-holiday date: %r", holiday["tradingDate"])
    return holiday_dates


def _is_nse_trading_day(day: date, holidays: set[date]) -> bool:
    return day.weekday() < 5 and day not in holidays


def _previous_nse_trading_day(day: date, holidays: set[date]) -> date:
    candidate = day - timedelta(days=1)
    for _ in range(366):
        if _is_nse_trading_day(candidate, holidays):
            return candidate
        candidate -= timedelta(days=1)
    raise HTTPException(status_code=502, detail="Unable to find the previous NSE trading day.")


def _market_announcement_window(
    now: datetime,
    holidays: set[date],
) -> tuple[datetime, datetime]:
    market_time = now
    if market_time.tzinfo is None:
        market_time = market_time.replace(tzinfo=INDIA_TIMEZONE)
    else:
        market_time = market_time.astimezone(INDIA_TIMEZONE)

    today = market_time.date()
    is_trading_day = _is_nse_trading_day(today, holidays)
    if is_trading_day and market_time.time() > MARKET_CLOSE_TIME:
        return (
            datetime.combine(today, MARKET_CLOSE_TIME, INDIA_TIMEZONE),
            market_time,
        )

    previous_day = _previous_nse_trading_day(today, holidays)
    window_start = datetime.combine(previous_day, MARKET_CLOSE_TIME, INDIA_TIMEZONE)
    if is_trading_day and market_time.time() >= MARKET_OPEN_TIME:
        window_end = datetime.combine(today, MARKET_OPEN_TIME, INDIA_TIMEZONE)
    else:
        window_end = market_time
    return window_start, window_end


def _parse_nse_announcement_time(announcement: dict[str, Any]) -> Optional[datetime]:
    for field in ("exchdisstime", "an_dt", "sort_date", "dt"):
        value = announcement.get(field)
        if not value:
            continue
        value = str(value).strip()
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            parsed = None
            for date_format in (
                "%d-%b-%Y %H:%M:%S",
                "%d-%b-%Y %H:%M",
                "%d%m%Y%H%M%S",
            ):
                try:
                    parsed = datetime.strptime(value, date_format)
                    break
                except ValueError:
                    continue
        if parsed is None:
            continue
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=INDIA_TIMEZONE)
        return parsed.astimezone(INDIA_TIMEZONE)
    return None


def _is_stale_market_data(as_of: Optional[str]) -> bool:
    if not _is_indian_market_open():
        return False
    if not as_of:
        return True

    try:
        quote_time = datetime.fromisoformat(as_of)
    except ValueError:
        try:
            quote_time = datetime.strptime(as_of, "%d-%b-%Y %H:%M")
        except ValueError:
            return True

    if quote_time.tzinfo is None:
        quote_time = quote_time.replace(tzinfo=INDIA_TIMEZONE)
    else:
        quote_time = quote_time.astimezone(INDIA_TIMEZONE)
    return datetime.now(INDIA_TIMEZONE) - quote_time > timedelta(minutes=5)


def _finite_float(value: Any) -> Optional[float]:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if isfinite(number) else None


def _get_yahoo_market_quote(symbol: str) -> dict[str, Any]:
    cache_key = f"yahoo-market-quote-{symbol}"
    now = time.monotonic()
    with DATA_CACHE_LOCK:
        cached = DATA_CACHE.get(cache_key)
        if cached and cached[0] > now:
            return cached[1]

    try:
        response = requests.get(
            f"{YAHOO_CHART_URL}{quote(symbol, safe='')}",
            params={"range": "1y", "interval": "1d", "events": "history"},
            headers={"User-Agent": NSE_HEADERS["User-Agent"]},
            timeout=12,
        )
        response.raise_for_status()
    except requests.RequestException as error:
        raise HTTPException(
            status_code=502,
            detail=f"Yahoo Finance quote is temporarily unavailable for {symbol}.",
        ) from error

    try:
        payload = response.json()
    except ValueError as error:
        raise HTTPException(
            status_code=502,
            detail=f"Yahoo Finance returned invalid quote data for {symbol}.",
        ) from error

    chart = payload.get("chart", {}) if isinstance(payload, dict) else {}
    results = chart.get("result") if isinstance(chart, dict) else None
    if not isinstance(results, list) or not results or not isinstance(results[0], dict):
        raise HTTPException(
            status_code=502,
            detail=f"Yahoo Finance has no current quote for {symbol}.",
        )

    result = results[0]
    metadata = result.get("meta") or {}
    indicators = result.get("indicators") or {}
    quote_history = (indicators.get("quote") or [{}])[0]
    timestamps = result.get("timestamp") or []
    closes = quote_history.get("close") or []
    highs = quote_history.get("high") or []
    lows = quote_history.get("low") or []
    volumes = quote_history.get("volume") or []
    valid_closes = []
    for timestamp, close in zip(timestamps, closes):
        close_price = _finite_float(close)
        if timestamp is not None and close_price is not None:
            valid_closes.append((timestamp, close_price))
    valid_highs = [value for value in (_finite_float(item) for item in highs) if value is not None]
    valid_lows = [value for value in (_finite_float(item) for item in lows) if value is not None]
    valid_volumes = []
    for item in volumes:
        normalized_volume = _finite_float(item)
        if normalized_volume is not None and normalized_volume >= 0:
            valid_volumes.append(int(normalized_volume))

    current_price = _finite_float(metadata.get("regularMarketPrice"))
    if current_price is None and valid_closes:
        current_price = valid_closes[-1][1]
    if current_price is None:
        raise HTTPException(
            status_code=502,
            detail=f"Yahoo Finance has no current price for {symbol}.",
        )

    change_percent = _finite_float(metadata.get("regularMarketChangePercent"))
    if change_percent is None and len(valid_closes) > 1 and valid_closes[-2][1]:
        change_percent = (current_price / valid_closes[-2][1] - 1) * 100

    previous_close = (
        current_price / (1 + change_percent / 100)
        if change_percent is not None and change_percent != -100
        else None
    )
    volume = metadata.get("regularMarketVolume")
    try:
        volume = int(volume) if volume is not None else None
    except (TypeError, ValueError):
        volume = None
    if volume is None and valid_volumes:
        volume = valid_volumes[-1]
    if volume is None:
        volume = next((int(value) for value in reversed(volumes) if value is not None), None)
    average_volume_20 = (
        sum(valid_volumes[-20:]) / len(valid_volumes[-20:])
        if valid_volumes
        else None
    )
    volume_ratio = volume / average_volume_20 if volume is not None and average_volume_20 else None
    closing_prices = [close for _, close in valid_closes]
    sma_50 = sum(closing_prices[-50:]) / 50 if len(closing_prices) >= 50 else None
    sma_200 = sum(closing_prices[-200:]) / 200 if len(closing_prices) >= 200 else None

    one_year_price = _finite_float(metadata.get("chartPreviousClose"))
    if one_year_price is None and valid_closes:
        one_year_price = valid_closes[0][1]
    one_year_timestamp = valid_closes[0][0] if valid_closes else None
    one_year_date = (
        datetime.fromtimestamp(one_year_timestamp, timezone.utc).date()
        if one_year_timestamp is not None
        else None
    )
    reference_date = datetime.now(INDIA_TIMEZONE).date() - timedelta(days=365)
    if one_year_date and one_year_date > reference_date + timedelta(days=7):
        one_year_price = None
        one_year_date = None
    quote_timestamp = metadata.get("regularMarketTime")
    if not isinstance(quote_timestamp, (int, float)) and valid_closes:
        quote_timestamp = valid_closes[-1][0]
    as_of = (
        datetime.fromtimestamp(quote_timestamp, timezone.utc)
        .astimezone(INDIA_TIMEZONE)
        .isoformat()
        if isinstance(quote_timestamp, (int, float))
        else None
    )
    quote_data = {
        "symbol": symbol,
        "price": round(current_price, 2),
        "currentPrice": round(current_price, 2),
        "previousClose": round(previous_close, 2) if previous_close is not None else None,
        "changePercent": round(change_percent, 2) if change_percent is not None else None,
        "volume": volume,
        "averageVolume20": round(average_volume_20, 2) if average_volume_20 is not None else None,
        "volumeRatio": round(volume_ratio, 2) if volume_ratio is not None else None,
        "yearHigh": round(max(valid_highs), 2) if valid_highs else None,
        "yearLow": round(min(valid_lows), 2) if valid_lows else None,
        "sma50": round(sma_50, 2) if sma_50 is not None else None,
        "sma200": round(sma_200, 2) if sma_200 is not None else None,
        "oneYearAgoPrice": round(one_year_price, 2) if one_year_price is not None else None,
        "oneYearAgoDate": one_year_date.isoformat() if one_year_date else None,
        "asOf": as_of,
        "isStale": _is_stale_market_data(as_of),
        "source": "Yahoo Finance",
    }
    with DATA_CACHE_LOCK:
        DATA_CACHE[cache_key] = (
            time.monotonic() + (45 if _is_indian_market_open() else 240),
            quote_data,
        )
    return quote_data


def _get_bse_sensex_quote() -> dict[str, Any]:
    cache_key = "bse-sensex-quote"
    now = time.monotonic()
    with DATA_CACHE_LOCK:
        cached = DATA_CACHE.get(cache_key)
        if cached and cached[0] > now:
            return cached[1]

    try:
        response = requests.get(BSE_SENSEX_API_URL, headers=BSE_HEADERS, timeout=12)
        response.raise_for_status()
    except requests.RequestException as error:
        raise HTTPException(
            status_code=502,
            detail="BSE Sensex data is temporarily unavailable.",
        ) from error

    try:
        payload = response.json()
    except ValueError as error:
        raise HTTPException(
            status_code=502,
            detail="BSE returned invalid Sensex data.",
        ) from error

    current_price = _finite_float(payload.get("LatestVal")) if isinstance(payload, dict) else None
    previous_close = _finite_float(payload.get("PrevClose")) if isinstance(payload, dict) else None
    if current_price is None or previous_close is None or previous_close <= 0:
        raise HTTPException(status_code=502, detail="BSE returned no current Sensex quote.")

    as_of = None
    current_date = payload.get("CurrDate")
    latest_time = payload.get("LatestTime")
    if isinstance(current_date, str) and isinstance(latest_time, str):
        try:
            quote_date = datetime.strptime(current_date, "%a %b %d %Y %H:%M:%S").date()
            quote_time = datetime.strptime(latest_time, "%H:%M").time()
            as_of = datetime.combine(quote_date, quote_time, INDIA_TIMEZONE).isoformat()
        except ValueError:
            logger.warning("BSE returned an invalid Sensex timestamp: %r %r", current_date, latest_time)

    quote_data = {
        "currentPrice": round(current_price, 2),
        "changePercent": round((current_price / previous_close - 1) * 100, 2),
        "asOf": as_of,
        "isStale": _is_stale_market_data(as_of),
    }
    with DATA_CACHE_LOCK:
        DATA_CACHE[cache_key] = (
            time.monotonic() + (30 if _is_indian_market_open() else 240),
            quote_data,
        )
    return quote_data


def _get_latest_quote(symbol: str) -> Optional[dict[str, float]]:
    quote_data = _get_yahoo_market_quote(symbol)
    if quote_data["isStale"]:
        raise HTTPException(
            status_code=502,
            detail=f"Yahoo Finance has no current quote for {symbol}.",
        )
    change_percent = quote_data["changePercent"]
    return {
        "price": quote_data["currentPrice"],
        "changePercent": change_percent if change_percent is not None else 0.0,
    }


def _normalize_nse_disclosed_deals(payload: dict[str, Any]) -> list[dict[str, Any]]:
    deal_lists = (
        ("BULK_DEALS_DATA", "Bulk deal"),
        ("BLOCK_DEALS_DATA", "Block deal"),
    )
    deals = []
    for field, deal_type in deal_lists:
        rows = payload.get(field)
        if not isinstance(rows, list):
            raise HTTPException(status_code=502, detail=f"NSE returned invalid {deal_type.lower()} data.")
        for row in rows:
            if not isinstance(row, dict):
                logger.warning("NSE returned an invalid row in %s", field)
                continue
            symbol = str(row.get("symbol") or "").strip().upper()
            client_name = str(row.get("clientName") or "").strip()
            side = str(row.get("buySell") or "").strip().upper()
            quantity = _finite_float(row.get("qty"))
            price = _finite_float(row.get("watp"))
            if not symbol or not client_name or side not in {"BUY", "SELL"} or quantity is None:
                logger.warning("NSE returned an incomplete disclosed deal row in %s", field)
                continue
            raw_date = str(row.get("date") or "").strip()
            try:
                trade_date = datetime.strptime(raw_date, "%d-%b-%Y").date().isoformat()
            except ValueError:
                trade_date = raw_date or None
            trade_time = (
                row.get("time")
                or row.get("tradeTime")
                or row.get("transactionTime")
            )
            deals.append({
                "symbol": f"{symbol}.NS",
                "company": row.get("name") or symbol,
                "clientName": client_name,
                "side": side,
                "dealType": deal_type,
                "quantity": int(quantity) if quantity.is_integer() else quantity,
                "price": price,
                "tradeValue": round(quantity * price, 2) if price is not None else None,
                "tradeDate": trade_date,
                "tradeTime": trade_time,
            })
    return deals


def _get_nse_disclosed_deals() -> dict[str, Any]:
    payload = _get_nse_data("nse-large-deals", NSE_LARGE_DEALS_URL, 60)
    if not isinstance(payload, dict):
        raise HTTPException(status_code=502, detail="NSE returned invalid bulk/block deal data.")
    return {
        "asOf": payload.get("as_on_date"),
        "items": _normalize_nse_disclosed_deals(payload),
    }


def _get_daily_bulk_block_deals() -> list[dict[str, Any]]:
    cache_key = f"bse-bulk-block-deals-{datetime.now(INDIA_TIMEZONE).date().isoformat()}"
    now = time.monotonic()
    with DATA_CACHE_LOCK:
        cached = DATA_CACHE.get(cache_key)
        if cached and cached[0] > now:
            return cached[1]

        headers = {
            "User-Agent": NSE_HEADERS["User-Agent"],
            "Accept": "application/json, text/plain, */*",
            "Referer": BSE_BULK_DEALS_PAGE,
            "Origin": "https://www.bseindia.com",
        }
        session = requests.Session()
        try:
            landing_page = session.get(BSE_BULK_DEALS_PAGE, headers=headers, timeout=20)
            landing_page.raise_for_status()
            response = session.get(BSE_BULK_DEALS_API, headers=headers, timeout=20)
            response.raise_for_status()
            payload = response.json()
        except (requests.RequestException, ValueError) as error:
            raise HTTPException(
                status_code=502,
                detail="BSE's daily bulk/block deal data is temporarily unavailable.",
            ) from error

        rows = payload.get("Table1") if isinstance(payload, dict) else None
        if not isinstance(rows, list):
            raise HTTPException(status_code=502, detail="BSE returned invalid bulk/block deal data.")

        today = datetime.now(INDIA_TIMEZONE).date().isoformat()
        deals = []
        for row in rows:
            timestamp = row.get("InstDttm") or row.get("PostGre_TimeStamp") or ""
            if timestamp and not str(timestamp).startswith(today):
                continue
            quantity = row.get("QTY")
            price = row.get("Rate")
            deals.append({
                "company": row.get("Security_Name") or "Unknown company",
                "scripCode": row.get("ScripCode"),
                "quantity": quantity,
                "price": price,
                "calculatedTradeValue": (
                    round(float(quantity) * float(price), 2)
                    if quantity is not None and price is not None
                    else None
                ),
                "turnover": row.get("TurnOver"),
                "publishedAt": timestamp,
                "dealType": "Bulk/block deal; BSE feed does not specify the category",
                "investorNamesAvailable": False,
                "sourceUrl": BSE_BULK_DEALS_PAGE,
            })
        DATA_CACHE[cache_key] = (time.monotonic() + 60, deals)
        return deals


def _get_shareholding_snapshot(symbol: str) -> dict[str, Any]:
    screener_symbol = symbol.removesuffix(".NS").removesuffix(".BO")
    url = f"{SCREENER_COMPANY_URL}{quote(screener_symbol, safe='')}/"
    html = _get_cached_html(f"shareholding-{screener_symbol}", url, 3600)
    section = BeautifulSoup(html, "html.parser").find("section", id="shareholding")
    table = section.find("table") if section else None
    if not table:
        raise HTTPException(
            status_code=502,
            detail=f"Quarterly shareholding data is not published for {screener_symbol}.",
        )

    headers = table.find_all("th")
    periods = [
        (header.get("data-date-key"), header.get_text(" ", strip=True))
        for header in headers[1:]
    ]
    today = datetime.now(INDIA_TIMEZONE).date()
    quarter_start_month = ((today.month - 1) // 3) * 3 + 1
    last_completed_quarter_end = (
        date(today.year, quarter_start_month, 1) - timedelta(days=1)
    )
    holdings: dict[str, list[tuple[str, float]]] = {"FIIs": [], "DIIs": []}
    for row in table.find_all("tr"):
        cells = row.find_all("td")
        if not cells:
            continue
        label = cells[0].get_text(" ", strip=True).upper()
        category = "FIIs" if label.startswith("FII") else "DIIs" if label.startswith("DII") else None
        if not category:
            continue

        for period, cell in zip(periods, cells[1:]):
            period_key = period[0] or period[1]
            try:
                if date.fromisoformat(period_key) > last_completed_quarter_end:
                    continue
            except ValueError:
                pass
            try:
                value = float(cell.get_text(strip=True).replace("%", ""))
            except ValueError:
                continue
            holdings[category].append((period_key, value))

    result: dict[str, Any] = {"symbol": symbol}
    for category in ("FIIs", "DIIs"):
        values = holdings[category]
        if len(values) < 2:
            raise HTTPException(
                status_code=502,
                detail=f"Quarterly {category} holdings are not available for {screener_symbol}.",
            )
        previous_period, previous_value = values[-2]
        latest_period, latest_value = values[-1]
        result[category.lower()] = {
            "latestQuarter": latest_period,
            "previousQuarter": previous_period,
            "holdingPercent": latest_value,
            "changePercentagePoints": round(latest_value - previous_value, 2),
        }
    return result


def _get_company_announcements(symbol: str, days: int = 7) -> list[dict[str, Any]]:
    end_date = datetime.now(INDIA_TIMEZONE).date()
    start_date = end_date - timedelta(days=days)
    url = f"{NSE_ANNOUNCEMENTS_URL}?{urlencode({
        'index': 'equities',
        'from_date': start_date.strftime('%d-%m-%Y'),
        'to_date': end_date.strftime('%d-%m-%Y'),
    })}"
    announcements = _get_nse_data(
        f"recent-announcements-{start_date.isoformat()}",
        url,
        300,
    )
    if not isinstance(announcements, list):
        raise HTTPException(status_code=502, detail="NSE returned invalid corporate announcements.")

    normalized_symbol = symbol.upper().removesuffix(".NS").removesuffix(".BO")
    items = []
    for announcement in announcements:
        if not isinstance(announcement, dict) or str(announcement.get("symbol", "")).upper() != normalized_symbol:
            continue
        attachment = announcement.get("attchmntFile")
        items.append({
            "date": announcement.get("an_dt") or announcement.get("sort_date"),
            "title": announcement.get("desc") or "Company filing",
            "summary": announcement.get("voiceSummary") or announcement.get("attchmntText") or "",
            "attachmentUrl": attachment if attachment and attachment != "-" else None,
        })
    return items


def _order_value(text: str) -> Optional[str]:
    match = ORDER_VALUE_PATTERN.search(text)
    if not match:
        return None
    amount = match.group(1)
    unit = (match.group(2) or "").strip()
    return f"₹{amount} {unit}".strip()


def _get_sector_constituents() -> dict[str, list[dict[str, str]]]:
    listed_stocks = _get_nse_equities()
    stocks_by_symbol = {
        stock["symbol"].removesuffix(".NS"): stock
        for stock in listed_stocks
    }
    return {
        sector: [
            {
                "symbol": f"{symbol}.NS",
                "name": stocks_by_symbol.get(symbol, {}).get("name", symbol),
            }
            for symbol in symbols
            if symbol in stocks_by_symbol
        ]
        for sector, symbols in SECTOR_STOCKS.items()
    }


def _get_nse_equities() -> list[dict[str, str]]:
    csv_data = _get_nse_data("equity-symbol-list", NSE_EQUITY_LIST_URL, 3600, as_json=False)
    stocks = []
    for row in csv.DictReader(io.StringIO(csv_data)):
        normalized = {key.strip(): (value or "").strip() for key, value in row.items() if key}
        if normalized.get("SERIES") != "EQ":
            continue

        symbol = normalized.get("SYMBOL")
        name = normalized.get("NAME OF COMPANY")
        if not symbol or not name:
            continue

        stocks.append({
            "symbol": f"{symbol}.NS",
            "name": name,
            "exchange": "NSE",
            "series": "EQ",
            "listingDate": normalized.get("DATE OF LISTING", ""),
            "isin": normalized.get("ISIN NUMBER", ""),
        })

    if not stocks:
        raise HTTPException(status_code=502, detail="NSE returned no listed EQ securities.")
    return stocks


def _get_market_news_feed() -> list[dict[str, Any]]:
    now = time.monotonic()
    with DATA_CACHE_LOCK:
        cached = DATA_CACHE.get("market-news-feed")
        if cached and cached[0] > now:
            return cached[1]

    try:
        response = requests.get(
            MARKET_NEWS_RSS_URL,
            headers={"User-Agent": NSE_HEADERS["User-Agent"]},
            timeout=15,
        )
        response.raise_for_status()
        root = ET.fromstring(response.content)
    except (requests.RequestException, ET.ParseError) as error:
        raise HTTPException(
            status_code=502,
            detail="The Economic Times market news feed is temporarily unavailable.",
        ) from error

    items = []
    for item in root.findall(".//item"):
        title = BeautifulSoup(item.findtext("title") or "", "html.parser").get_text(" ", strip=True)
        url = (item.findtext("link") or "").strip()
        if not title or urlparse(url).hostname != "economictimes.indiatimes.com":
            continue

        description = BeautifulSoup(
            item.findtext("description") or "",
            "html.parser",
        ).get_text(" ", strip=True)
        published_at = item.findtext("pubDate")
        try:
            published_at = parsedate_to_datetime(published_at).isoformat() if published_at else None
        except (TypeError, ValueError, OverflowError):
            published_at = None

        source = item.find("source")
        article = {
            "id": hashlib.sha256(url.encode("utf-8")).hexdigest(),
            "title": title,
            "source": source.text.strip() if source is not None and source.text else "The Economic Times",
            "url": url,
            "publishedAt": published_at,
            "summary": description[:1400],
        }
        items.append(article)
        with DATA_CACHE_LOCK:
            DATA_CACHE[f"market-news-article-{article['id']}"] = (
                time.monotonic() + 86400,
                article,
            )

    if not items:
        raise HTTPException(status_code=502, detail="The Economic Times returned no market news.")

    with DATA_CACHE_LOCK:
        DATA_CACHE["market-news-feed"] = (time.monotonic() + 300, items)
    return items


def _get_market_news_image(url: str) -> Optional[str]:
    cache_key = f"market-news-image-{hashlib.sha256(url.encode('utf-8')).hexdigest()}"
    now = time.monotonic()
    with DATA_CACHE_LOCK:
        cached = DATA_CACHE.get(cache_key)
        if cached and cached[0] > now:
            return cached[1]

    try:
        response = requests.get(
            url,
            headers={"User-Agent": NSE_HEADERS["User-Agent"]},
            timeout=10,
        )
        response.raise_for_status()
    except requests.RequestException as error:
        logger.warning("Unable to load market-news image metadata for %s: %s", url, error)
        image_url = None
    else:
        soup = BeautifulSoup(response.text, "html.parser")
        image_tag = soup.find("meta", property="og:image") or soup.find("meta", attrs={"name": "twitter:image"})
        image_url = image_tag.get("content") if image_tag else None
        if image_url and not image_url.startswith("https://"):
            image_url = None

    with DATA_CACHE_LOCK:
        DATA_CACHE[cache_key] = (time.monotonic() + 21600, image_url)
    return image_url


def _get_news_stock_names(symbols: list[str]) -> dict[str, str]:
    names = {stock["symbol"]: stock["name"] for stock in POPULAR_STOCKS}
    try:
        names.update({
            stock["symbol"]: stock["name"]
            for stock in _get_nse_equities()
            if stock["symbol"] in symbols
        })
    except HTTPException as error:
        logger.warning("Unable to load NSE names for watchlist news matching: %s", error.detail)
    return names


def _get_news_stock_matches(
    article: dict[str, Any],
    symbols: list[str],
    stock_names: dict[str, str],
) -> list[str]:
    searchable_text = f"{article['title']} {article['summary']}".upper()
    matches = []
    for symbol in symbols:
        aliases = set(NEWS_COMPANY_ALIASES.get(symbol, ()))
        aliases.add(symbol.removesuffix(".NS").removesuffix(".BO"))
        company_name = stock_names.get(symbol, "")
        if company_name:
            aliases.add(company_name.upper())
        if any(
            re.search(rf"(?<![A-Z0-9]){re.escape(alias)}(?![A-Z0-9])", searchable_text)
            for alias in aliases if alias
        ):
            matches.append(symbol)
    return matches


def _get_news_sector(article: dict[str, Any], matched_symbols: list[str]) -> Optional[str]:
    sector_by_symbol = {
        f"{symbol}.NS": sector
        for sector, sector_symbols in SECTOR_STOCKS.items()
        for symbol in sector_symbols
    }
    for symbol in matched_symbols:
        if symbol in sector_by_symbol:
            return sector_by_symbol[symbol]

    searchable_text = f"{article['title']} {article['summary']}".lower()
    return next(
        (
            sector
            for sector, keywords in NEWS_SECTOR_KEYWORDS.items()
            if any(keyword in searchable_text for keyword in keywords)
        ),
        None,
    )


def _decorate_market_news(
    article: dict[str, Any],
    matched_symbols: list[str],
    stock_names: dict[str, str],
    image: Optional[str],
) -> dict[str, Any]:
    sector = _get_news_sector(article, matched_symbols)
    potential_stocks = [
        f"{symbol}.NS"
        for symbol in SECTOR_STOCKS.get(sector, [])
        if f"{symbol}.NS" not in matched_symbols
    ][:4] if sector else []
    return {
        **article,
        "image": image,
        "relatedSymbols": [
            {"symbol": symbol, "name": stock_names.get(symbol, symbol.removesuffix(".NS"))}
            for symbol in matched_symbols
        ],
        "sectorImpact": sector,
        "potentialStocks": potential_stocks,
    }


def _get_intraday_movers(mode: str) -> dict[str, Any]:
    url = f"{NSE_VARIATIONS_URL}?{urlencode({'index': mode})}"
    payload = _get_nse_data(f"intraday-{mode}", url, 30)
    all_securities = payload.get("allSec") if isinstance(payload, dict) else None
    if not isinstance(all_securities, dict) or not isinstance(all_securities.get("data"), list):
        raise HTTPException(status_code=502, detail=f"NSE returned invalid {mode} data.")

    movers = []
    for row in all_securities["data"]:
        symbol = row.get("symbol")
        if not symbol or row.get("series") != "EQ":
            continue
        movers.append({
            "symbol": f"{symbol}.NS",
            "price": row.get("ltp"),
            "changePercent": row.get("perChange"),
            "volume": row.get("trade_quantity"),
            "turnover": row.get("turnover"),
        })
    return {
        "asOf": all_securities.get("timestamp"),
        "items": movers,
    }


def _is_new_order_announcement(announcement: dict[str, Any]) -> bool:
    text = " ".join(
        str(announcement.get(field) or "")
        for field in ("desc", "attchmntText")
    )
    return bool(
        ORDER_DISCLOSURE_PATTERN.search(text)
        and not NON_COMMERCIAL_ORDER_PATTERN.search(text)
    )


def _format_market_announcement(
    announcement: dict[str, Any],
    window_start: datetime,
    window_end: datetime,
) -> Optional[dict[str, Any]]:
    published_at = _parse_nse_announcement_time(announcement)
    if published_at is None or not window_start <= published_at <= window_end:
        return None

    symbol_code = str(announcement.get("symbol") or "").strip().upper()
    symbol = f"{symbol_code}.NS" if symbol_code else None
    headline = announcement.get("desc") or "Corporate announcement"
    details = announcement.get("attchmntText") or ""
    summary = announcement.get("voiceSummary") or details or headline
    is_order = _is_new_order_announcement(announcement)
    filing_text = " ".join(
        str(announcement.get(field) or "")
        for field in ("desc", "attchmntText", "voiceSummary")
    )
    attachment = announcement.get("attchmntFile")
    return {
        "symbol": symbol,
        "company": announcement.get("sm_name") or symbol_code or "Unknown company",
        "publishedAt": published_at.isoformat(),
        "headline": headline,
        "summary": summary,
        "details": details,
        "orderRelated": is_order,
        "orderBrief": summary if is_order else None,
        "orderValue": _order_value(filing_text) if is_order else None,
        "attachmentUrl": attachment if attachment and attachment != "-" else None,
        "source": "NSE",
    }


def _get_ask_stock_matches(question: str) -> list[dict[str, str]]:
    try:
        listed_stocks = _get_nse_equities()
    except HTTPException as error:
        logger.warning("Unable to load NSE names for Ask Me context: %s", error.detail)
        listed_stocks = POPULAR_STOCKS

    question_upper = question.upper()
    normalized_question = re.sub(r"[^A-Z0-9]+", " ", question_upper).strip()
    first_token_counts: dict[str, int] = {}
    for stock in listed_stocks:
        first_token = re.sub(r"[^A-Z0-9]+", " ", stock["name"].upper()).split()
        if first_token and len(first_token[0]) >= 5:
            first_token_counts[first_token[0]] = first_token_counts.get(first_token[0], 0) + 1

    exact_matches = []
    name_matches = []
    for stock in listed_stocks:
        symbol = stock["symbol"].upper()
        ticker = symbol.removesuffix(".NS").removesuffix(".BO")
        if re.search(rf"(?<![A-Z0-9]){re.escape(ticker)}(?![A-Z0-9])", question_upper):
            exact_matches.append(stock)
            continue

        aliases = set(NEWS_COMPANY_ALIASES.get(symbol, ()))
        aliases.add(stock["name"].upper())
        normalized_name = re.sub(
            r"\b(?:LIMITED|LTD|CORPORATION|CORP|COMPANY|CO)\b",
            " ",
            stock["name"].upper(),
        )
        aliases.add(normalized_name)
        first_token = re.sub(r"[^A-Z0-9]+", " ", stock["name"].upper()).split()
        if first_token and first_token_counts.get(first_token[0]) == 1:
            aliases.add(first_token[0])

        if any(
            re.search(rf"(?<![A-Z0-9]){re.escape(alias.strip())}(?![A-Z0-9])", question_upper)
            for alias in aliases if alias.strip()
        ):
            name_matches.append(stock)

    return (exact_matches + name_matches)[:3]


def _get_ask_market_context(question: str) -> dict[str, Any]:
    question_lower = question.lower()
    market_terms = (
        "market", "nifty", "sensex", "index", "indices", "gainer", "loser",
        "price", "quote", "volume", "stock", "stocks", "share", "shares",
        "company", "ticker", "nse", "bse",
    )
    known_symbol_mention = any(
        re.search(rf"(?<![A-Z0-9]){re.escape(alias)}(?![A-Z0-9])", question.upper())
        for aliases in NEWS_COMPANY_ALIASES.values()
        for alias in aliases
    )
    ticker_only_query = len(question.split()) <= 2 and question.strip() == question.strip().upper()
    if not any(term in question_lower for term in market_terms) and not known_symbol_mention and not ticker_only_query:
        return {}

    context: dict[str, Any] = {
        "asOf": datetime.now(INDIA_TIMEZONE).isoformat(),
        "scheduledMarketOpen": _is_indian_market_open(),
    }
    if any(term in question_lower for term in ("market", "nifty", "sensex", "index", "indices", "gainer", "loser")):
        try:
            context["indices"] = get_market_indices()["indices"][:8]
        except HTTPException as error:
            logger.warning("Unable to load index context for Ask Me: %s", error.detail)
            context["indicesUnavailable"] = error.detail
        try:
            context["topGainers"] = _get_intraday_movers("gainers")["items"][:5]
            context["topLosers"] = _get_intraday_movers("loosers")["items"][:5]
        except HTTPException as error:
            logger.warning("Unable to load intraday context for Ask Me: %s", error.detail)
            context["intradayUnavailable"] = error.detail

    if (
        any(term in question_lower for term in ("price", "quote", "volume", "stock", "stocks", "share", "shares", "company", "ticker", "nse", "bse"))
        or known_symbol_mention
        or ticker_only_query
    ):
        matching_stocks = _get_ask_stock_matches(question)
        quotes = []
        with ThreadPoolExecutor(max_workers=4) as executor:
            futures = {
                executor.submit(_get_yahoo_market_quote, stock["symbol"]): stock
                for stock in matching_stocks
            }
            for future, stock in futures.items():
                try:
                    quotes.append({
                        "name": stock["name"],
                        **future.result(),
                    })
                except HTTPException as error:
                    logger.warning("Unable to load Ask Me quote for %s: %s", stock["symbol"], error.detail)
                    quotes.append({
                        "symbol": stock["symbol"],
                        "name": stock["name"],
                        "unavailable": error.detail,
                    })
        context["stocks"] = quotes
    return context


@app.get("/")
def read_root():
    return {"status": "online", "message": "AI-Powered NSE & BSE Stock Intelligence API"}


@app.get("/api/stocks")
def get_stocks():
    return POPULAR_STOCKS


@app.get("/api/stocks/all")
def get_all_stocks():
    return _get_nse_equities()


@app.get("/api/stocks/quotes")
def get_stock_quotes(symbols: list[str] = Query(default=[], max_length=30)):
    normalized_symbols = list(dict.fromkeys(symbol.strip().upper() for symbol in symbols))
    if any(not re.fullmatch(r"[A-Z0-9&_-]{1,20}\.NS", symbol) for symbol in normalized_symbols):
        raise HTTPException(status_code=422, detail="Quotes require valid NSE symbols ending in .NS.")

    quotes_by_symbol = {}
    quote_errors = []
    quote_times = []
    with ThreadPoolExecutor(max_workers=8) as executor:
        futures = {
            executor.submit(_get_yahoo_market_quote, symbol): symbol
            for symbol in normalized_symbols
        }
        for future, symbol in futures.items():
            try:
                quote_data = future.result()
                if quote_data["asOf"]:
                    quote_times.append(quote_data["asOf"])
                if quote_data["isStale"]:
                    logger.warning("Market quote for %s is stale", symbol)
                    quote_errors.append({
                        "symbol": symbol,
                        "detail": "The latest quote is stale and is not shown as current.",
                    })
                else:
                    quotes_by_symbol[symbol] = quote_data
            except HTTPException as error:
                logger.warning("Unable to load market quote for %s: %s", symbol, error.detail)
                quote_errors.append({"symbol": symbol, "detail": error.detail})

    market_open = _is_indian_market_open()
    return {
        "source": "Yahoo Finance",
        "asOf": max(quote_times, default=None),
        "marketOpen": market_open,
        "refreshAfterSeconds": 60 if market_open else 300,
        "items": [quotes_by_symbol[symbol] for symbol in normalized_symbols if symbol in quotes_by_symbol],
        "quoteErrors": quote_errors,
    }


@app.post("/api/ask")
def ask_me(request: AskMeRequest):
    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not api_key:
        raise HTTPException(
            status_code=503,
            detail="Ask Me is not configured. Add OPENAI_API_KEY to backend/.env and restart the API.",
        )
    if len(request.history) > 12:
        raise HTTPException(status_code=422, detail="Ask Me accepts at most 12 previous chat messages.")

    model = os.getenv("OPENAI_MODEL", "gpt-4o-mini").strip()
    base_url = os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1").strip().rstrip("/")
    messages = [{
        "role": "system",
        "content": (
            "You are Ask Me, the market assistant for a stock research platform focused on Indian equities. "
            "Answer clearly and help explain financial concepts. Use supplied live market context only for "
            "current facts; never invent a current price, volume, or market move. If data is missing or stale, "
            "say so. Do not promise returns or provide personalized investment instructions. "
            "Return a JSON object with exactly two string fields: answer (a useful conversational response) "
            "and brief (a short plain-language summary of the user's query and its answer)."
        ),
    }]
    messages.extend(
        {"role": message.role, "content": message.content}
        for message in request.history[-12:]
    )
    messages.append({
        "role": "user",
        "content": (
            f"Current market context (JSON; may be empty): "
            f"{json.dumps(_get_ask_market_context(request.question), ensure_ascii=True)}\n\n"
            f"Question: {request.question.strip()}"
        ),
    })
    try:
        response = requests.post(
            f"{base_url}/chat/completions",
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            json={
                "model": model,
                "messages": messages,
                "temperature": 0.3,
                "max_tokens": 700,
                "response_format": {"type": "json_object"},
            },
            timeout=45,
        )
        response.raise_for_status()
    except requests.Timeout as error:
        logger.warning("Ask Me model request timed out.")
        raise HTTPException(status_code=504, detail="Ask Me timed out. Please try again.") from error
    except requests.HTTPError as error:
        status_code = error.response.status_code if error.response is not None else 502
        logger.warning("Ask Me model returned HTTP %s.", status_code)
        if status_code in (401, 403):
            detail = "The AI provider rejected the configured API key."
        elif status_code == 429:
            detail = "The AI provider rate limit was reached. Please try again shortly."
        else:
            detail = "The AI provider could not complete this request."
        raise HTTPException(status_code=502, detail=detail) from error
    except requests.RequestException as error:
        logger.warning("Ask Me could not connect to the AI provider: %s", error)
        raise HTTPException(status_code=502, detail="Ask Me could not connect to the AI provider.") from error

    try:
        provider_payload = response.json()
        content = provider_payload["choices"][0]["message"]["content"]
        answer_payload = json.loads(content)
    except (ValueError, KeyError, IndexError, TypeError) as error:
        raise HTTPException(
            status_code=502,
            detail="The AI provider returned an invalid Ask Me response.",
        ) from error
    if (
        not isinstance(answer_payload, dict)
        or not isinstance(answer_payload.get("answer"), str)
        or not answer_payload["answer"].strip()
        or not isinstance(answer_payload.get("brief"), str)
        or not answer_payload["brief"].strip()
    ):
        raise HTTPException(
            status_code=502,
            detail="The AI provider returned an incomplete Ask Me response.",
        )
    return {
        "answer": answer_payload["answer"].strip(),
        "brief": answer_payload["brief"].strip(),
        "model": model,
        "source": "OpenAI-compatible API",
    }


@app.get("/api/market/intraday")
def get_intraday_market():
    gainers = _get_intraday_movers("gainers")
    losers = _get_intraday_movers("loosers")
    return {
        "source": "NSE",
        "asOf": gainers["asOf"] or losers["asOf"],
        "gainers": gainers["items"],
        "losers": losers["items"],
    }


@app.get("/api/market/indices")
def get_market_indices():
    payload = _get_nse_data("all-indices", NSE_INDICES_URL, 30)
    if not isinstance(payload, dict) or not isinstance(payload.get("data"), list):
        raise HTTPException(status_code=502, detail="NSE returned invalid index data.")

    index_as_of = payload.get("timestamp")
    indices_stale = _is_stale_market_data(index_as_of)
    indices = [
        {
            "name": item.get("index"),
            "price": None if indices_stale else item.get("last"),
            "change": None if indices_stale else item.get("variation"),
            "changePercent": None if indices_stale else item.get("percentChange"),
            "asOf": index_as_of,
            "isStale": indices_stale,
            "source": "NSE",
        }
        for item in payload["data"]
        if isinstance(item, dict)
        and isinstance(item.get("index"), str)
        and item["index"].strip()
    ]

    try:
        sensex = _get_bse_sensex_quote()
    except HTTPException as error:
        logger.warning("Unable to retrieve the current BSE Sensex quote: %s", error.detail)
        sensex = None
    indices.insert(1, {
        "name": "BSE SENSEX",
        "price": sensex["currentPrice"] if sensex and not sensex["isStale"] else None,
        "change": None,
        "changePercent": sensex["changePercent"] if sensex and not sensex["isStale"] else None,
        "asOf": sensex["asOf"] if sensex else None,
        "isStale": sensex["isStale"] if sensex else _is_indian_market_open(),
        "source": "BSE",
    })
    return {
        "asOf": index_as_of,
        "indices": indices,
        "sensexAvailable": sensex is not None and not sensex["isStale"],
    }


@app.get("/api/market/institutional-flows")
def get_institutional_flows():
    payload = _get_nse_data("fii-dii-flows", NSE_FII_DII_FLOWS_URL, 300)
    if not isinstance(payload, list):
        raise HTTPException(status_code=502, detail="NSE returned invalid FII/DII flow data.")

    category_names = {
        "fii/fpi": "FII/FPI",
        "dii": "DII",
    }
    flows = []
    for item in payload:
        if not isinstance(item, dict):
            continue
        category = category_names.get(str(item.get("category", "")).strip().lower())
        if not category:
            continue
        try:
            buy_value = float(str(item["buyValue"]).replace(",", ""))
            sell_value = float(str(item["sellValue"]).replace(",", ""))
            net_value = float(str(item["netValue"]).replace(",", ""))
        except (KeyError, TypeError, ValueError) as error:
            raise HTTPException(
                status_code=502,
                detail="NSE returned invalid FII/DII flow values.",
            ) from error

        if not all(isfinite(value) for value in (buy_value, sell_value, net_value)):
            raise HTTPException(status_code=502, detail="NSE returned invalid FII/DII flow values.")

        flow_date = str(item.get("date") or item.get("tradeDate") or "")
        if not flow_date:
            raise HTTPException(status_code=502, detail="NSE returned FII/DII flows without a report date.")

        flows.append({
            "category": category,
            "date": flow_date,
            "buyValue": buy_value,
            "sellValue": sell_value,
            "netValue": net_value,
        })

    if not flows:
        raise HTTPException(status_code=502, detail="NSE returned no FII/DII cash-market flow records.")

    return {
        "source": "NSE provisional cash-market data",
        "sourceUrl": "https://www.nseindia.com/reports/fii-dii",
        "asOf": max((item["date"] for item in flows), default=""),
        "flows": flows,
    }


@app.get("/api/market/news")
def get_market_news(symbols: list[str] = Query(default=[], max_length=30)):
    normalized_symbols = list(dict.fromkeys(symbol.strip().upper() for symbol in symbols))
    if any(not re.fullmatch(r"[A-Z0-9&._-]{1,30}", symbol) for symbol in normalized_symbols):
        raise HTTPException(status_code=422, detail="Watchlist symbols contain an invalid value.")

    stock_names = _get_news_stock_names(normalized_symbols)
    watchlist_news = []
    market_news = []
    for article in _get_market_news_feed():
        matches = _get_news_stock_matches(article, normalized_symbols, stock_names)
        if matches:
            watchlist_news.append((article, matches))
        else:
            market_news.append((article, []))

    selected_articles = watchlist_news[:12] + market_news[:18]
    decorate = lambda entry: _decorate_market_news(entry[0], entry[1], stock_names, None)
    return {
        "source": "The Economic Times RSS",
        "asOf": datetime.now(INDIA_TIMEZONE).isoformat(),
        "refreshAfterSeconds": 300,
        "watchlist": [decorate(entry) for entry in watchlist_news[:12]],
        "market": [decorate(entry) for entry in market_news[:18]],
    }


@app.get("/api/market/news/{article_id}")
def get_market_news_article(
    article_id: str,
    symbols: list[str] = Query(default=[], max_length=30),
):
    if not re.fullmatch(r"[a-f0-9]{64}", article_id):
        raise HTTPException(status_code=404, detail="Market news article not found.")

    normalized_symbols = list(dict.fromkeys(symbol.strip().upper() for symbol in symbols))
    if any(not re.fullmatch(r"[A-Z0-9&._-]{1,30}", symbol) for symbol in normalized_symbols):
        raise HTTPException(status_code=422, detail="Watchlist symbols contain an invalid value.")

    article = None
    now = time.monotonic()
    with DATA_CACHE_LOCK:
        cached = DATA_CACHE.get(f"market-news-article-{article_id}")
        if cached and cached[0] > now:
            article = cached[1]
    if article is None:
        article = next(
            (item for item in _get_market_news_feed() if item["id"] == article_id),
            None,
        )
    if article is None:
        raise HTTPException(status_code=404, detail="Market news article is no longer in the current feed.")

    stock_names = _get_news_stock_names(normalized_symbols)
    matches = _get_news_stock_matches(article, normalized_symbols, stock_names)
    image = _get_market_news_image(article["url"])
    summary = article["summary"] or article["title"]
    key_points = [
        point.strip()
        for point in re.split(r"(?<=[.!?])\s+", summary)
        if point.strip()
    ][:4]
    return {
        **_decorate_market_news(article, matches, stock_names, image),
        "keyPoints": key_points or [summary],
        "impactDisclaimer": (
            "Sector and peer references are inferred from the headline and related listing; "
            "they are not claims made by the publisher or investment advice."
        ),
    }


@app.get("/api/market/sectors")
def get_market_sectors():
    return {
        "source": "NSE EQ directory; representative sector companies",
        "sectors": _get_sector_constituents(),
    }


@app.get("/api/market/institutional-holdings")
def get_institutional_holdings():
    symbols = [stock["symbol"] for stock in POPULAR_STOCKS[:8]]
    stock_names = {
        stock["symbol"]: stock["name"]
        for stock in _get_nse_equities()
    }
    snapshots = []
    unavailable = []

    with ThreadPoolExecutor(max_workers=10) as executor:
        futures = {
            executor.submit(_get_shareholding_snapshot, symbol): symbol
            for symbol in symbols
        }
        daily_deals_future = executor.submit(_get_daily_bulk_block_deals)
        nse_deals_future = executor.submit(_get_nse_disclosed_deals)
        for future, symbol in futures.items():
            try:
                snapshots.append(future.result())
            except HTTPException as error:
                unavailable.append({"symbol": symbol, "reason": error.detail})
            except Exception:
                logger.exception("Unable to load quarterly holdings for %s", symbol)
                unavailable.append({
                    "symbol": symbol,
                    "reason": "Quarterly holdings could not be loaded.",
                })

    fii_items = []
    dii_items = []
    for snapshot in snapshots:
        base = {
            "symbol": snapshot["symbol"],
            "company": stock_names.get(snapshot["symbol"], snapshot["symbol"]),
        }
        fii_items.append({**base, **snapshot["fiis"]})
        dii_items.append({**base, **snapshot["diis"]})

    try:
        daily_deals = daily_deals_future.result()
        daily_deals_status = {
            "available": True,
            "source": "BSE bulk/block deal feed",
            "sourceUrl": BSE_BULK_DEALS_PAGE,
            "nseSourceUrl": NSE_BULK_DEALS_PAGE,
            "message": (
                "BSE daily disclosures are shown separately from quarterly ownership changes. "
                "The available feed does not identify the buyer or seller."
                if daily_deals
                else "No BSE bulk/block deal records were returned for today."
            ),
            "items": daily_deals,
        }
    except HTTPException as error:
        daily_deals_status = {
            "available": False,
            "source": "BSE bulk/block deal feed",
            "sourceUrl": BSE_BULK_DEALS_PAGE,
            "nseSourceUrl": NSE_BULK_DEALS_PAGE,
            "message": error.detail,
            "items": [],
        }

    try:
        nse_deals = nse_deals_future.result()
        nse_deals_status = {
            "available": True,
            "source": "NSE bulk/block deal disclosures",
            "sourceUrl": NSE_BULK_DEALS_PAGE,
            "asOf": nse_deals["asOf"],
            "message": (
                "These are disclosed bulk/block deals, not a complete record of FII/DII trades. "
                "NSE reports the client and buy/sell side but does not classify each client as FII or DII; "
                "trade time is shown only when provided by the feed."
            ),
            "items": nse_deals["items"],
        }
    except HTTPException as error:
        nse_deals_status = {
            "available": False,
            "source": "NSE bulk/block deal disclosures",
            "sourceUrl": NSE_BULK_DEALS_PAGE,
            "asOf": None,
            "message": error.detail,
            "items": [],
        }

    return {
        "source": "Screener.in shareholding patterns for 8 tracked large-cap stocks",
        "sourceUrl": "https://www.screener.in/",
        "asOf": max(
            (item["latestQuarter"] for item in fii_items),
            default=None,
        ),
        "fiiBuying": sorted(
            fii_items,
            key=lambda item: item["changePercentagePoints"],
            reverse=True,
        ),
        "diiBuying": sorted(
            dii_items,
            key=lambda item: item["changePercentagePoints"],
            reverse=True,
        ),
        "unavailable": unavailable,
        "dailyDeals": daily_deals_status,
        "nseDeals": nse_deals_status,
    }


@app.get("/api/stocks/screener")
def screen_stocks(
    search: Optional[str] = Query(default=None),
    sector: Optional[str] = Query(default=None),
    min_price: Optional[float] = Query(default=None, alias="minPrice", ge=0),
    max_price: Optional[float] = Query(default=None, alias="maxPrice", ge=0),
):
    if min_price is not None and max_price is not None and min_price > max_price:
        raise HTTPException(status_code=422, detail="Minimum price cannot exceed maximum price.")

    all_stocks = _get_nse_equities()
    stocks_by_symbol = {
        stock["symbol"].removesuffix(".NS"): stock
        for stock in all_stocks
    }
    if sector and sector not in SECTOR_STOCKS:
        raise HTTPException(status_code=422, detail="Select a supported sector.")

    if sector:
        candidates = [
            stocks_by_symbol[symbol]
            for symbol in SECTOR_STOCKS[sector]
            if symbol in stocks_by_symbol
        ]
    elif search and search.strip():
        query = search.strip().lower()
        candidates = [
            stock for stock in all_stocks
            if query in stock["symbol"].lower() or query in stock["name"].lower()
        ]
        candidates.sort(
            key=lambda stock: (
                stock["symbol"].lower() != query,
                not stock["name"].lower().startswith(query),
                stock["name"],
            )
        )
    else:
        candidates = [
            stocks_by_symbol[stock["symbol"].removesuffix(".NS")]
            for stock in POPULAR_STOCKS
            if stock["symbol"].removesuffix(".NS") in stocks_by_symbol
        ]

    if search and search.strip() and sector:
        query = search.strip().lower()
        candidates = [
            stock for stock in candidates
            if query in stock["symbol"].lower() or query in stock["name"].lower()
        ]

    results = []
    quote_errors = []
    for stock in candidates[:12]:
        try:
            quote_data = _get_latest_quote(stock["symbol"])
        except Exception:
            logger.exception("Unable to load scanner quote for %s", stock["symbol"])
            quote_data = None
        if quote_data is None:
            quote_errors.append(stock["symbol"])
            continue
        price = quote_data["price"]
        if min_price is not None and price < min_price:
            continue
        if max_price is not None and price > max_price:
            continue
        results.append({
            "symbol": stock["symbol"],
            "name": stock["name"],
            "price": price,
            "changePercent": quote_data["changePercent"],
            "sector": sector or next(
                (
                    label for label, members in SECTOR_STOCKS.items()
                    if stock["symbol"].removesuffix(".NS") in members
                ),
                "Other",
            ),
        })

    return {
        "items": sorted(results, key=lambda item: item["changePercent"], reverse=True),
        "quoteErrors": quote_errors,
        "source": "Yahoo Finance quotes; NSE EQ directory",
    }


@app.get("/api/market/orders")
def get_today_order_announcements(report_date: Optional[date] = Query(default=None, alias="date")):
    report_date = report_date or datetime.now(INDIA_TIMEZONE).date()
    date_string = report_date.strftime("%d-%m-%Y")
    query = urlencode({
        "index": "equities",
        "from_date": date_string,
        "to_date": date_string,
    })
    url = f"{NSE_ANNOUNCEMENTS_URL}?{query}"
    announcements = _get_nse_data(f"announcements-{report_date.isoformat()}", url, 60)
    if not isinstance(announcements, list):
        raise HTTPException(status_code=502, detail="NSE returned invalid corporate announcements.")

    orders = []
    for announcement in announcements:
        if not isinstance(announcement, dict) or not _is_new_order_announcement(announcement):
            continue
        symbol = announcement.get("symbol")
        if not symbol:
            continue
        attachment = announcement.get("attchmntFile")
        filing_text = " ".join(
            str(announcement.get(field) or "")
            for field in ("desc", "attchmntText", "voiceSummary")
        )
        try:
            quote_data = _get_latest_quote(f"{symbol}.NS")
            quote_error = None if quote_data else "Current price is unavailable."
        except Exception:
            logger.exception("Unable to load order-announcement quote for %s", symbol)
            quote_data = None
            quote_error = "Current price is unavailable from the quote provider."
        orders.append({
            "symbol": f"{symbol}.NS",
            "company": announcement.get("sm_name") or symbol,
            "publishedAt": announcement.get("an_dt"),
            "headline": announcement.get("desc") or "Order-related announcement",
            "details": announcement.get("attchmntText") or announcement.get("desc") or "",
            "summary": announcement.get("voiceSummary") or "",
            "orderValue": _order_value(filing_text),
            "currentPrice": quote_data["price"] if quote_data else None,
            "priceChangePercent": quote_data["changePercent"] if quote_data else None,
            "priceError": quote_error,
            "attachmentUrl": attachment if attachment and attachment != "-" else None,
        })

    return {
        "date": report_date.isoformat(),
        "source": "NSE corporate announcements",
        "sourceUrl": NSE_ANNOUNCEMENTS_PAGE,
        "count": len(orders),
        "items": orders,
    }


@app.get("/api/market/announcements")
def get_market_announcements():
    now = datetime.now(INDIA_TIMEZONE)
    holidays = _get_nse_trading_holidays()
    window_start, window_end = _market_announcement_window(now, holidays)
    query = urlencode({
        "index": "equities",
        "from_date": window_start.strftime("%d-%m-%Y"),
        "to_date": window_end.strftime("%d-%m-%Y"),
    })
    announcements = _get_nse_data(
        f"market-announcements-{window_start.date().isoformat()}-{window_end.date().isoformat()}",
        f"{NSE_ANNOUNCEMENTS_URL}?{query}",
        60,
    )
    if not isinstance(announcements, list):
        raise HTTPException(status_code=502, detail="NSE returned invalid corporate announcements.")

    items = [
        item
        for announcement in announcements
        if isinstance(announcement, dict)
        for item in [_format_market_announcement(announcement, window_start, window_end)]
        if item is not None
    ]
    items.sort(key=lambda item: item["publishedAt"], reverse=True)
    return {
        "source": "NSE corporate announcements",
        "sourceUrl": NSE_ANNOUNCEMENTS_PAGE,
        "windowStart": window_start.isoformat(),
        "windowEnd": window_end.isoformat(),
        "count": len(items),
        "items": items,
    }


@app.get("/api/stock/{symbol}/updates")
def get_stock_updates(symbol: str):
    return {
        "symbol": symbol,
        "source": "NSE corporate announcements",
        "sourceUrl": NSE_ANNOUNCEMENTS_PAGE,
        "items": _get_company_announcements(symbol),
    }

@app.get("/api/stock/{symbol}")
def get_stock_detail(symbol: str):
    try:
        ticker = yf.Ticker(symbol)
        hist = ticker.history(period="6mo").dropna(
            subset=["Open", "High", "Low", "Close", "Volume"]
        )
        if hist.empty:
            raise HTTPException(status_code=404, detail="Stock data not found")

        info = ticker.info

        close_prices = hist['Close']
        sma_20 = close_prices.rolling(window=20).mean().iloc[-1]
        sma_50 = close_prices.rolling(window=50).mean().iloc[-1]
        sma_200 = close_prices.rolling(window=200).mean().iloc[-1] if len(close_prices) >= 200 else close_prices.mean()

        delta = close_prices.diff()
        gain = (delta.where(delta > 0, 0)).rolling(window=14).mean()
        loss = (-delta.where(delta < 0, 0)).rolling(window=14).mean()
        rs = gain / loss
        rsi = 100 - (100 / (1 + rs))
        current_rsi = rsi.iloc[-1] if not rsi.empty else 50.0
        if not isfinite(float(current_rsi)):
            current_rsi = 50.0

        current_vol = hist['Volume'].iloc[-1]
        avg_vol_20 = hist['Volume'].rolling(window=20).mean().iloc[-1]
        volume_ratio = current_vol / avg_vol_20 if avg_vol_20 > 0 else 1.0

        chart_data = []
        for date, row in hist.iterrows():
            chart_data.append({
                "date": date.strftime("%Y-%m-%d"),
                "open": round(row['Open'], 2),
                "high": round(row['High'], 2),
                "low": round(row['Low'], 2),
                "close": round(row['Close'], 2),
                "volume": int(row['Volume'])
            })

        current_price = round(close_prices.iloc[-1], 2)
        prev_close = round(close_prices.iloc[-2], 2) if len(close_prices) > 1 else current_price
        price_change = round(current_price - prev_close, 2)
        price_change_pct = round((price_change / prev_close) * 100, 2)

        roe = info.get("returnOnEquity")
        pe = info.get("trailingPE")
        pb = info.get("priceToBook")
        debt_to_equity = info.get("debtToEquity")
        roe_score = min(100, max(0, int(roe * 500))) if roe is not None else 50
        pe_score = min(100, max(0, 100 - int(abs(pe - 25) * 3))) if pe is not None else 50
        pb_score = min(100, max(0, 100 - int(pb * 20))) if pb is not None else 50
        debt_score = min(100, max(0, 100 - int(debt_to_equity * 1.5))) if debt_to_equity is not None else 50
        fin_score = round(roe_score * 0.4 + pe_score * 0.2 + pb_score * 0.2 + debt_score * 0.2, 1)
        tech_score = round(
            50 + (current_rsi - 50) * 0.5 + (volume_ratio - 1) * 10
        ) if isfinite(current_rsi) and isfinite(volume_ratio) else 50
        trend_score = round(min(100, max(0, 50 + (current_price / sma_50 - 1) * 100))) if sma_50 else 50
        valuation_score = round((pe_score + pb_score) / 2, 1)
        dividend_yield = info.get("dividendYield")
        if dividend_yield is not None:
            dividend_yield = float(dividend_yield)
            if 0 <= dividend_yield <= 1:
                dividend_yield *= 100

        if current_price > sma_50 and current_price > sma_200 and 45 <= current_rsi <= 70:
            recommendation = "Buy"
            recommendation_reason = "Price is above its 50- and 200-day averages, with RSI outside the overbought range."
        elif current_price < sma_50 and current_price < sma_200 and current_rsi < 45:
            recommendation = "Sell"
            recommendation_reason = "Price is below its 50- and 200-day averages and momentum is weak."
        else:
            recommendation = "Wait"
            recommendation_reason = "Trend and momentum indicators do not align for a clear directional signal."

        financial_results = []
        financial_results_error = None
        try:
            quarterly_financials = ticker.quarterly_financials
            if not quarterly_financials.empty:
                revenue_row = next(
                    (label for label in quarterly_financials.index if "total revenue" in str(label).lower()),
                    None,
                )
                profit_row = next(
                    (label for label in quarterly_financials.index if "net income" in str(label).lower()),
                    None,
                )
                operating_income_row = next(
                    (label for label in quarterly_financials.index if "operating income" in str(label).lower()),
                    None,
                )
                if revenue_row is not None and profit_row is not None:
                    for period in list(quarterly_financials.columns)[:4]:
                        revenue = quarterly_financials.loc[revenue_row, period]
                        profit = quarterly_financials.loc[profit_row, period]
                        if pd.isna(revenue) or pd.isna(profit):
                            continue
                        operating_income = (
                            quarterly_financials.loc[operating_income_row, period]
                            if operating_income_row is not None
                            else None
                        )
                        margin = (
                            f"{(operating_income / revenue) * 100:.1f}%"
                            if operating_income is not None and not pd.isna(operating_income) and revenue
                            else "—"
                        )
                        financial_results.append({
                            "quarter": period.strftime("%b %Y") if hasattr(period, "strftime") else str(period),
                            "revenue": f"₹{revenue / 10_000_000:,.0f} Cr",
                            "netProfit": f"₹{profit / 10_000_000:,.0f} Cr",
                            "margin": margin,
                        })
        except Exception:
            logger.exception("Unable to load quarterly financials for %s", symbol)
            financial_results_error = "Quarterly financial data is currently unavailable."

        return {
            "symbol": symbol,
            "shortName": info.get("shortName", symbol),
            "sector": info.get("sector", "Unknown"),
            "industry": info.get("industry", "Unknown"),
            "currentPrice": current_price,
            "priceChange": price_change,
            "priceChangePct": price_change_pct,
            "marketCap": info.get("marketCap"),
            "peRatio": pe,
            "pbRatio": pb,
            "dividendYield": dividend_yield,
            "roe": roe * 100 if roe is not None else None,
            "debtToEquity": debt_to_equity,
            "technicals": {
                "sma20": round(sma_20, 2) if not pd.isna(sma_20) else current_price,
                "sma50": round(sma_50, 2) if not pd.isna(sma_50) else current_price,
                "sma200": round(sma_200, 2) if not pd.isna(sma_200) else current_price,
                "rsi14": round(current_rsi, 2),
                "volumeRatio": round(volume_ratio, 2)
            },
            "scores": {
                "overall": round((fin_score * 0.4) + (tech_score * 0.4) + (trend_score * 0.2), 1),
                "financial": fin_score,
                "technical": tech_score,
                "momentum": trend_score,
                "valuation": valuation_score,
            },
            "recommendation": {
                "signal": recommendation,
                "reason": recommendation_reason,
            },
            "chartData": chart_data,
            "financialResults": financial_results,
            "financialResultsError": financial_results_error,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)