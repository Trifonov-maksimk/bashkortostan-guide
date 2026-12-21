"""Current observations from the Ufa airport station. Ignore trend forecasts."""
import asyncio
import re
from datetime import datetime, timedelta, timezone
from time import monotonic

import httpx
from fastapi import APIRouter

router = APIRouter()
SOURCE = "https://tgftp.nws.noaa.gov/data/observations/metar/stations/UWUU.TXT"
MAX_AGE = timedelta(minutes=90)
WEATHER_GROUP = re.compile(
    r"(?:[-+]|VC)?(?:MI|PR|BC|DR|BL|SH|TS|FZ)?"
    r"(?:DZ|RA|SN|SG|IC|PL|GR|GS|UP|BR|FG|FU|VA|DU|SA|HZ|PY|PO|SQ|FC|SS|DS)+"
)
_lock = asyncio.Lock()
_cached = None
_next_refresh = 0.0


def scene(tokens: list[str]) -> str:
    phenomena = [group for group in tokens if WEATHER_GROUP.fullmatch(group) or group in ("TS", "VCTS")]
    if any("TS" in group for group in phenomena):
        return "storm"
    if any(code in group for group in phenomena for code in ("GR", "GS", "PL")):
        return "hail"
    snow = any("SN" in group or "SG" in group for group in phenomena)
    rain = any("RA" in group or "DZ" in group for group in phenomena)
    if snow:
        return "sleet" if rain else "snow"
    if rain:
        return "rain"
    if any(code in group for group in phenomena for code in ("FG", "BR", "HZ")):
        return "fog"
    for cover, mode in (("OVC", "overcast"), ("VV", "overcast"), ("BKN", "cloudy"),
                        ("SCT", "partly"), ("FEW", "partly")):
        if any(re.fullmatch(cover + r"(?:\d{3}|///)(?:TCU|CB|///)?", group) for group in tokens):
            return mode
    if set(tokens).intersection({"CAVOK", "NSC", "NCD", "SKC", "CLR"}):
        return "clear"
    raise ValueError("Missing sky condition")


def parse_report(text: str, now: datetime) -> dict:
    header, report = text.strip().split("\n", 1)
    observed = datetime.strptime(header.strip(), "%Y/%m/%d %H:%M").replace(tzinfo=timezone.utc)
    if not -timedelta(minutes=5) <= now - observed <= MAX_AGE:
        raise ValueError("Observation outside time window")
    tokens = re.split(r"\s+(?:TEMPO|BECMG|NOSIG|RMK|PROB\d\d)\b", report, maxsplit=1)[0].rstrip("=").split()
    if tokens[:1] in (["METAR"], ["SPECI"]):
        tokens.pop(0)
    if tokens[:2] != ["UWUU", observed.strftime("%d%H%MZ")]:
        raise ValueError("Wrong station or timestamp")
    for token in tokens:
        match = re.fullmatch(r"(M?\d{2})/(?:M?\d{2}|//)?", token)
        if match:
            return {"mode": scene(tokens), "temperature": int(match[1].replace("M", "-")),
                    "observed_at": observed.isoformat()}
    raise ValueError("Missing temperature")


@router.get("/weather/ufa", tags=["Погода"])
async def ufa_weather() -> dict | None:
    global _cached, _next_refresh
    async with _lock:
        if monotonic() >= _next_refresh:
            try:
                async with httpx.AsyncClient(timeout=5) as client:
                    response = await client.get(SOURCE)
                    response.raise_for_status()
                _cached = parse_report(response.text, datetime.now(timezone.utc))
                _next_refresh = monotonic() + 600
            except (httpx.HTTPError, ValueError):
                _next_refresh = monotonic() + 120
        if _cached and datetime.now(timezone.utc) - datetime.fromisoformat(_cached["observed_at"]) <= MAX_AGE:
            return _cached
        return None
