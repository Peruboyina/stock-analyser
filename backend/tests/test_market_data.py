import unittest
from datetime import datetime, timezone
from unittest.mock import Mock, patch

from app import main


class MarketDataTests(unittest.TestCase):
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


if __name__ == "__main__":
    unittest.main()
