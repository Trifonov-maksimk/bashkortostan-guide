import os
import unittest
from unittest.mock import patch

os.environ.setdefault("DATABASE_URL", "sqlite://")

import httpx
from fastapi.testclient import TestClient

from app.main import app


class DirectionsTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.points = [{"latitude": 54.7, "longitude": 56.1}, {"latitude": 54.72, "longitude": 56.0}]

    def calculate(self, points, mode="auto"):
        return self.client.post("/directions", json={"travel_mode": mode, "points": points})

    def test_rejects_bad_points_before_routing(self):
        p = self.points[0]
        for points in ([p], [p, p], self.points * 8, [p, {**p, "latitude": 70}]):
            self.assertEqual(self.calculate(points).status_code, 422)
        self.assertEqual(self.calculate(self.points, "fly").status_code, 422)

    @patch("app.itineraries.httpx.AsyncClient.post")
    def test_geojson_order_and_mode(self, post):
        coords = [[56.1, 54.7], [56.06, 54.73], [56.0, 54.72]]
        leg = {"distance": 9000, "duration": 6800}
        route = dict(leg, legs=[leg], geometry={"type": "LineString", "coordinates": coords})
        post.return_value = httpx.Response(200, request=httpx.Request("POST", "http://routing/route"), json={
            "routes": [route], "waypoints": [{"location": pt, "distance": 0} for pt in coords[::2]],
        })
        response = self.calculate(self.points, "pedestrian")
        self.assertEqual(response.json()["route"], route)
        payload = post.call_args.kwargs["json"]
        self.assertEqual(payload["costing"], "pedestrian")
        self.assertEqual(payload["locations"][0]["lon"], 56.1)

    @patch("app.itineraries.httpx.AsyncClient.post")
    def test_long_walk_joins_only_connected_legs(self, post):
        def segment(start, end):
            leg = {"distance": 1000, "duration": 650}
            return httpx.Response(200, request=httpx.Request("POST", "http://routing/route"), json={
                "routes": [dict(leg, legs=[leg], geometry={"type": "LineString", "coordinates": [start, end]})],
                "waypoints": [{"location": p, "distance": 0} for p in (start, end)],
            })

        over_limit = httpx.Response(400, json={"code": "DistanceExceeded"})
        a, b, c = [56.1, 54.7], [56.0, 54.72], [56.2, 54.8]
        points = [*self.points, {"latitude": c[1], "longitude": c[0]}]
        post.side_effect = [over_limit, segment(a, b), segment(b, c)]
        path = self.calculate(points, "pedestrian").json()["route"]
        self.assertEqual(path["geometry"]["coordinates"], [a, b, c])
        self.assertEqual((path["distance"], path["duration"]), (2000, 1300))
        post.side_effect = [over_limit, segment(a, b), segment(a, c)]
        self.assertEqual(self.calculate(points, "pedestrian").status_code, 422)

    @patch("app.itineraries.httpx.AsyncClient.post")
    def test_no_straight_line_fallback(self, post):
        post.return_value = httpx.Response(400)
        self.assertEqual(self.calculate(self.points).status_code, 422)
        post.return_value = httpx.Response(200, json={"routes": []}, request=httpx.Request("POST", "http://routing/route"))
        self.assertEqual(self.calculate(self.points).status_code, 503)
        post.side_effect = httpx.ReadTimeout("timed out")
        self.assertEqual(self.calculate(self.points).status_code, 503)
