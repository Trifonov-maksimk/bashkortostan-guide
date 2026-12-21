import asyncio
import unittest
from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch

import httpx

from app import weather


class WeatherTests(unittest.TestCase):
    now = datetime(2026, 12, 20, 20, 25, tzinfo=timezone.utc)
    sample = "2026/12/20 20:00\nUWUU 202000Z 31003MPS 9999 {} M21/M23 Q1033 TEMPO -SN RMK QBB120"

    def test_current_observations_ignore_forecast(self):
        for code, mode in [
            ("FEW004", "partly"), ("CAVOK", "clear"), ("BKN023", "cloudy"), ("OVC032", "overcast"),
            ("-SN OVC009", "snow"), ("+SHRA", "rain"), ("FZFG VV002", "fog"), ("BR", "fog"),
            ("RASN", "sleet"), ("TSRAGR", "storm"), ("SHGS", "hail"), ("-FZDZ", "rain"),
        ]:
            with self.subTest(code=code):
                result = weather.parse_report(self.sample.format(code), self.now)
                self.assertEqual(result["mode"], mode)
                self.assertEqual(result["temperature"], -21)

    def test_invalid_reports(self):
        report = self.sample.format("FEW002")
        for old, new in [("20:00", "17:00"), ("UWUU", "XXXX"), ("202000Z", "192000Z"),
                         ("M21/M23", "///"), ("FEW002", "NIL"), ("2026", "2028")]:
            with self.assertRaises(ValueError):
                weather.parse_report(report.replace(old, new), self.now)

    def test_cache_and_failure(self):
        async def check():
            now = datetime.now(timezone.utc)
            response = httpx.Response(200, request=httpx.Request("GET", weather.SOURCE),
                                      text=now.strftime("%Y/%m/%d %H:%M\nUWUU %d%H%MZ CAVOK 15/04"))
            with patch.object(weather, "_cached", None), patch.object(weather, "_next_refresh", 0), \
                    patch.object(httpx.AsyncClient, "get", new_callable=AsyncMock, return_value=response) as get:
                first, second = await asyncio.gather(weather.ufa_weather(), weather.ufa_weather())
                self.assertEqual(first["temperature"], 15)
                self.assertEqual(second, first)
                self.assertEqual(get.await_count, 1)
                get.side_effect = httpx.TimeoutException("offline")
                weather._next_refresh = 0
                self.assertEqual(await weather.ufa_weather(), first)
                weather._cached = None
                self.assertIsNone(await weather.ufa_weather())
                self.assertEqual(get.await_count, 2)
        asyncio.run(check())
