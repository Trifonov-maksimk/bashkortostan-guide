"""Read-only smoke test of routing through Vite and the local Valhalla graph."""
import json
import math
from urllib.request import Request

from check_catalog import HTTP, api


def check():
    plans = api("/routes")
    assert plans
    counts = {"auto": 0, "pedestrian": 0}
    for plan in plans:
        for mode in counts:
            points = []
            for stop in plan["stops"]:
                place = stop["attraction"]
                prefix = "parking_" if mode == "auto" else "trailhead_"
                if place.get(prefix + "latitude") is None:
                    prefix = ""
                points.append({k: place[prefix + k] for k in ("latitude", "longitude")})
            data = json.dumps({"points": points, "travel_mode": mode}).encode()
            request = Request("http://127.0.0.1:5173/tourism-api/directions", data,
                              {"Content-Type": "application/json"})
            with HTTP.open(request, timeout=20) as response:
                result = json.load(response)
            route = result["route"]
            assert len(route["legs"]) == len(points) - 1
            assert len(result["waypoints"]) == len(points)
            for field in ("distance", "duration"):
                assert route[field] > 0 and abs(route[field] - sum(leg[field] for leg in route["legs"])) < 1
            line = route["geometry"]["coordinates"]
            assert len(line) >= 2 and route["geometry"]["type"] == "LineString"
            assert all(52 < lon < 61 and 51 < lat < 57 for lon, lat in line)
            for index in (0, -1):
                # Shape and waypoint coordinates are rounded independently to six decimals.
                assert math.dist(line[index], result["waypoints"][index]["location"]) <= 0.0000015
            counts[mode] += 1
    print(len(plans), "itineraries", counts)


if __name__ == "__main__":
    check()
