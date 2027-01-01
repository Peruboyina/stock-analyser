import json
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from unittest.mock import Mock, patch

from app import main


class MarketDataTests(unittest.TestCase):
    def test_independent_nse_cache_fetches_run_concurrently(self):
        response = Mock()
        response.json.return_value = {"data": []}
        activity = {"active": 0, "maximum": 0}
        activity_lock = threading.Lock()

        def fetch(*args, **kwargs):
            with activity_lock:
                activity["active"] += 1
                activity["maximum"] = max(activity["maximum"], activity["active"])
            time.sleep(0.05)
            with activity_lock:
                activity["active"] -= 1
            return response

        with (
            patch.object(main.requests, "get", side_effect=fetch),
            patch.dict(main.DATA_CACHE, {}, clear=True),
            ThreadPoolExecutor(max_workers=2) as executor,
        ):
            list(executor.map(
                lambda cache_key: main._get_nse_data(cache_key, "https://nse.example.test", 60),
                ["independent-a", "independent-b"],
            ))

        self.assertEqual(activity["maximum"], 2)

    def test_concurrent_nse_requests_for_same_key_share_cached_fetch(self):
        response = Mock()
        response.json.return_value = {"data": []}
        with (
            patch.object(main.requests, "get", return_value=response) as request,
            patch.dict(main.DATA_CACHE, {}, clear=True),
            ThreadPoolExecutor(max_workers=2) as executor,
        ):
            list(executor.map(
                lambda _: main._get_nse_data("shared-key", "https://nse.example.test", 60),
                range(2),
            ))

        self.assertEqual(request.call_count, 1)

    def test_announcement_window_covers_weekend_and_exchange_holiday(self):
        now = datetime(2026, 1, 27, 8, 0, tzinfo=main.INDIA_TIMEZONE)
        holidays = {date(2026, 1, 26)}

        window_start, window_end = main._market_announcement_window(now, holidays)

        self.assertEqual(window_start, datetime(2026, 1, 23, 15, 30, tzinfo=main.INDIA_TIMEZONE))
        self.assertEqual(window_end, now)

    def test_market_calendar_excludes_weekends_and_exchange_holidays(self):
        holiday = date(2027, 1, 4)
        with patch.object(main, "_get_nse_trading_holidays", return_value={holiday}):
            weekend = main.get_market_calendar(date(2027, 1, 2))
            exchange_holiday = main.get_market_calendar(holiday)

        self.assertFalse(weekend["isTradingDay"])
        self.assertFalse(exchange_holiday["isTradingDay"])
        self.assertFalse(weekend["marketOpen"])

    def test_announcement_format_includes_order_details_and_excludes_out_of_window(self):
        window_start = datetime(2026, 1, 23, 15, 30, tzinfo=main.INDIA_TIMEZONE)
        window_end = datetime(2026, 1, 26, 9, 15, tzinfo=main.INDIA_TIMEZONE)
        announcement = {
            "symbol": "TESTCO",
            "sm_name": "Test Company",
            "exchdisstime": "24-Jan-2026 10:15:00",
            "desc": "Received a work order worth Rs. 25 crore",
            "attchmntText": "Order execution over six months.",
            "attchmntFile": "https://example.com/filing.pdf",
        }

        formatted = main._format_market_announcement(announcement, window_start, window_end)
        outside_window = main._format_market_announcement(
            {**announcement, "exchdisstime": "26-Jan-2026 10:15:00"},
            window_start,
            window_end,
        )

        self.assertIsNotNone(formatted)
        self.assertEqual(formatted["symbol"], "TESTCO.NS")
        self.assertEqual(formatted["publishedAt"], "2026-01-24T10:15:00+05:30")
        self.assertTrue(formatted["orderRelated"])
        self.assertEqual(formatted["orderValue"], "₹25 crore")
        self.assertEqual(formatted["attachmentUrl"], "https://example.com/filing.pdf")
        self.assertIsNone(outside_window)

    def test_nse_deals_normalize_side_quantity_value_and_missing_time(self):
        deals = main._normalize_nse_disclosed_deals({
            "BULK_DEALS_DATA": [{
                "symbol": "TESTCO",
                "name": "Test Company",
                "clientName": "Example Fund",
                "buySell": "BUY",
                "qty": "1250",
                "watp": "80.5",
                "date": "24-Jan-2026",
            }],
            "BLOCK_DEALS_DATA": [],
        })

        self.assertEqual(len(deals), 1)
        self.assertEqual(deals[0]["side"], "BUY")
        self.assertEqual(deals[0]["quantity"], 1250)
        self.assertEqual(deals[0]["tradeValue"], 100625.0)
        self.assertEqual(deals[0]["tradeDate"], "2026-01-24")
        self.assertIsNone(deals[0]["tradeTime"])

    def test_quote_uses_last_market_timestamp_when_provider_time_is_missing(self):
        timestamp = int(datetime.now(timezone.utc).timestamp())
        response = Mock()
        response.json.return_value = {
            "chart": {
                "result": [{
                    "meta": {
                        "regularMarketPrice": 100,
                        "regularMarketChangePercent": 1,
                        "chartPreviousClose": 80,
                        "regularMarketVolume": 1000,
                    },
                    "timestamp": [timestamp],
                    "indicators": {"quote": [{"close": [100], "volume": [1000]}]},
                }],
            },
        }
        expected_as_of = (
            datetime.fromtimestamp(timestamp, timezone.utc)
            .astimezone(main.INDIA_TIMEZONE)
            .isoformat()
        )

        with (
            patch.object(main.requests, "get", return_value=response),
            patch.object(main, "_is_stale_market_data", return_value=False),
            patch.dict(main.DATA_CACHE, {}, clear=True),
        ):
            quote = main._get_yahoo_market_quote("TIMESTAMPTEST.NS")

        self.assertEqual(quote["asOf"], expected_as_of)

    def test_quote_includes_year_range_trend_and_volume_metrics(self):
        now = int(datetime.now(timezone.utc).timestamp())
        timestamps = [now - (204 - index) * 86400 for index in range(205)]
        closes = [float(value) for value in range(1, 206)]
        volumes = [value * 100 for value in range(1, 206)]
        response = Mock()
        response.json.return_value = {
            "chart": {
                "result": [{
                    "meta": {
                        "regularMarketPrice": 205,
                        "regularMarketChangePercent": 1,
                        "chartPreviousClose": 1,
                        "regularMarketVolume": 100000,
                        "regularMarketOpen": 202,
                        "regularMarketDayHigh": 208,
                        "regularMarketDayLow": 198,
                        "regularMarketTime": now,
                    },
                    "timestamp": timestamps,
                    "indicators": {
                        "quote": [{
                            "close": closes,
                            "high": [value + 2 for value in closes],
                            "low": [value - 2 for value in closes],
                            "volume": volumes,
                        }],
                    },
                }],
            },
        }

        with (
            patch.object(main.requests, "get", return_value=response),
            patch.object(main, "_is_stale_market_data", return_value=False),
            patch.dict(main.DATA_CACHE, {}, clear=True),
        ):
            quote = main._get_yahoo_market_quote("RANGE_TEST.NS")

        self.assertEqual(quote["yearHigh"], 207)
        self.assertEqual(quote["yearLow"], -1)
        self.assertEqual(quote["open"], 202)
        self.assertEqual(quote["high"], 208)
        self.assertEqual(quote["low"], 198)
        self.assertEqual(quote["close"], 205)
        self.assertEqual(quote["sma50"], 180.5)
        self.assertEqual(quote["sma200"], 105.5)
        self.assertEqual(quote["averageVolume20"], 19550)
        self.assertEqual(quote["volumeRatio"], 5.12)

    def test_all_time_price_range_uses_and_caches_monthly_history(self):
        ticker = Mock()
        ticker.history.return_value = main.pd.DataFrame({
            "High": [20.0, 35.5, 29.0],
            "Low": [10.0, 18.0, 12.5],
        })

        with (
            patch.object(main.yf, "Ticker", return_value=ticker) as ticker_factory,
            patch.dict(main.DATA_CACHE, {}, clear=True),
        ):
            first_result = main._get_stock_all_time_range("RANGETEST.NS")
            second_result = main._get_stock_all_time_range("RANGETEST.NS")

        self.assertEqual(first_result, {"allTimeHigh": 35.5, "allTimeLow": 10.0})
        self.assertEqual(second_result, first_result)
        ticker_factory.assert_called_once_with("RANGETEST.NS")
        ticker.history.assert_called_once_with(
            period="max",
            interval="1mo",
            auto_adjust=False,
        )

    def test_stock_price_range_requires_nse_symbol(self):
        with patch.object(main, "_get_stock_all_time_range") as get_range:
            with self.assertRaises(main.HTTPException):
                main.get_stock_price_range("INVALID")

        get_range.assert_not_called()

    def test_stale_stock_quotes_are_not_returned_as_current(self):
        stale_quote = {
            "symbol": "RELIANCE.NS",
            "currentPrice": 100,
            "asOf": "2000-01-01T09:15:00+05:30",
            "isStale": True,
        }

        with (
            patch.object(main, "_get_yahoo_market_quote", return_value=stale_quote),
            patch.object(main, "_is_indian_market_open", return_value=True),
        ):
            response = main.get_stock_quotes(["RELIANCE.NS"])

        self.assertEqual(response["items"], [])
        self.assertEqual(response["asOf"], stale_quote["asOf"])
        self.assertEqual(response["quoteErrors"][0]["symbol"], "RELIANCE.NS")
        self.assertEqual(response["refreshAfterSeconds"], 60)

    def test_stock_detail_skips_incomplete_history_candles(self):
        history = main.pd.DataFrame(
            {
                "Open": [10.0, 11.0, float("nan")],
                "High": [11.0, 12.0, float("nan")],
                "Low": [9.0, 10.0, float("nan")],
                "Close": [10.5, 11.5, float("nan")],
                "Volume": [1000, 1200, 0],
            },
            index=main.pd.date_range("2026-12-28", periods=3),
        )
        ticker = Mock()
        ticker.history.return_value = history
        ticker.info = {}
        ticker.quarterly_financials = main.pd.DataFrame()

        with patch.object(main.yf, "Ticker", return_value=ticker):
            result = main.get_stock_detail("TEST.NS")

        self.assertEqual(result["currentPrice"], 11.5)
        self.assertEqual(len(result["chartData"]), 2)
        json.dumps(result, allow_nan=False)

    def test_stock_quotes_keep_slow_refresh_when_market_is_closed(self):
        with patch.object(main, "_is_indian_market_open", return_value=False):
            response = main.get_stock_quotes([])

        self.assertEqual(response["refreshAfterSeconds"], 300)

    def test_bse_sensex_quote_uses_exchange_value_and_timestamp(self):
        response = Mock()
        response.json.return_value = {
            "CurrDate": "Thu Dec 24 2026 09:00:59",
            "PrevClose": "82965.33",
            "LatestVal": "82721.30",
            "LatestTime": "09:21",
        }

        with (
            patch.object(main.requests, "get", return_value=response),
            patch.object(main, "_is_stale_market_data", return_value=False),
            patch.object(main, "_is_indian_market_open", return_value=True),
            patch.dict(main.DATA_CACHE, {}, clear=True),
        ):
            quote = main._get_bse_sensex_quote()

        self.assertEqual(quote["currentPrice"], 82721.3)
        self.assertEqual(quote["asOf"], "2026-12-24T09:21:00+05:30")
        self.assertFalse(quote["isStale"])

    def test_stale_indices_do_not_publish_old_prices(self):
        nse_payload = {
            "timestamp": "01-Jan-2000 09:15",
            "data": [{
                "index": "NIFTY 50",
                "last": 100,
                "variation": 1,
                "percentChange": 1,
            }],
        }
        stale_sensex = {
            "currentPrice": 100,
            "changePercent": 1,
            "asOf": "2000-01-01T09:15:00+05:30",
            "isStale": True,
        }

        with (
            patch.object(main, "_get_nse_data", return_value=nse_payload),
            patch.object(main, "_is_stale_market_data", return_value=True),
            patch.object(main, "_get_bse_sensex_quote", return_value=stale_sensex),
        ):
            response = main.get_market_indices()

        indices_by_name = {item["name"]: item for item in response["indices"]}
        self.assertIsNone(indices_by_name["NIFTY 50"]["price"])
        self.assertIsNone(indices_by_name["BSE SENSEX"]["price"])
        self.assertTrue(indices_by_name["BSE SENSEX"]["isStale"])
        self.assertFalse(response["sensexAvailable"])

    def test_market_indices_include_all_nse_indices_for_dashboard(self):
        sector_names = [
            "INDIA VIX",
            "NIFTY BANK",
            "NIFTY AUTO",
            "NIFTY FMCG",
            "NIFTY METAL",
            "NIFTY ENERGY",
            "NIFTY REALTY",
            "NIFTY 50 EQUAL WEIGHT",
        ]
        nse_payload = {
            "timestamp": "29-Dec-2026 10:00",
            "data": [
                {
                    "index": name,
                    "last": 100,
                    "variation": 1,
                    "percentChange": 1,
                }
                for name in sector_names
            ],
        }

        with (
            patch.object(main, "_get_nse_data", return_value=nse_payload),
            patch.object(main, "_is_stale_market_data", return_value=False),
            patch.object(main, "_get_bse_sensex_quote", return_value=None),
        ):
            response = main.get_market_indices()

        actual_names = {item["name"] for item in response["indices"]}
        self.assertTrue(set(sector_names).issubset(actual_names))

    def test_market_news_feed_does_not_fetch_each_article_page_for_images(self):
        article = {
            "id": "news-test",
            "title": "Market update",
            "summary": "Market news summary",
            "url": "https://economictimes.indiatimes.com/markets/example",
            "source": "Economic Times",
        }

        with (
            patch.object(main, "_get_market_news_feed", return_value=[article]),
            patch.object(main, "_get_news_stock_names", return_value={}),
            patch.object(main, "_get_market_news_image", side_effect=AssertionError("unexpected image request")),
        ):
            response = main.get_market_news(symbols=[])

        self.assertEqual(len(response["market"]), 1)
        self.assertIsNone(response["market"][0]["image"])

    def test_institutional_holdings_limits_scrapes_to_tracked_large_caps(self):
        def snapshot(symbol):
            return {
                "symbol": symbol,
                "fiis": {"latestQuarter": "2026-09-30", "changePercentagePoints": 0.5},
                "diis": {"latestQuarter": "2026-09-30", "changePercentagePoints": 0.2},
            }

        with (
            patch.object(main, "_get_nse_equities", return_value=[]),
            patch.object(main, "_get_shareholding_snapshot", side_effect=snapshot) as snapshot_mock,
            patch.object(main, "_get_daily_bulk_block_deals", return_value=[]),
            patch.object(main, "_get_nse_disclosed_deals", return_value={"asOf": None, "items": []}),
        ):
            response = main.get_institutional_holdings()

        self.assertEqual(snapshot_mock.call_count, 8)
        self.assertEqual(len(response["fiiBuying"]), 8)

    def test_institutional_flows_normalize_official_cash_market_records(self):
        payload = [
            {
                "category": "DII",
                "date": "29-Dec-2026",
                "buyValue": "12,345.67",
                "sellValue": "11,234.56",
                "netValue": "1,111.11",
            },
            {
                "category": "FII/FPI",
                "date": "29-Dec-2026",
                "buyValue": "9,876.54",
                "sellValue": "10,987.65",
                "netValue": "-1,111.11",
            },
        ]

        with patch.object(main, "_get_nse_data", return_value=payload):
            response = main.get_institutional_flows()

        self.assertEqual(response["asOf"], "29-Dec-2026")
        self.assertEqual([item["category"] for item in response["flows"]], ["DII", "FII/FPI"])
        self.assertEqual(response["flows"][0]["buyValue"], 12345.67)
        self.assertEqual(response["flows"][1]["netValue"], -1111.11)

    def test_institutional_flows_reject_malformed_cash_values(self):
        with (
            patch.object(main, "_get_nse_data", return_value=[{
                "category": "DII",
                "date": "29-Dec-2026",
                "buyValue": "unknown",
                "sellValue": "10",
                "netValue": "-10",
            }]),
            self.assertRaises(main.HTTPException) as error,
        ):
            main.get_institutional_flows()

        self.assertEqual(error.exception.status_code, 502)


if __name__ == "__main__":
    unittest.main()
