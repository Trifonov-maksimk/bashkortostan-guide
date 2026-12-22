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
    def test_optimization_validates_permutation_and_checks_real_route(self, post):
        data = {"travel_mode": "auto", "points": [{"latitude": 54.7, "longitude": 56 + i / 10} for i in range(4)]}
        url = "/directions/optimize"
        request = httpx.Request("POST", "http://routing/optimized_route")

        def suggestion(order):
            return httpx.Response(200, request=request, json={"trip": {
                "locations": [{"original_index": i} for i in order]}})

        self.assertEqual(self.client.post(url, json={**data, "points": self.points}).status_code, 422)
        for bad in ([1, 0, 2, 3], [0, 1, 3, 2], [0, 1, 1, 3], [0, 2, 3]):
            post.return_value = suggestion(bad)
            self.assertEqual(self.client.post(url, json=data).status_code, 503)
        order = [0, 2, 1, 3]
        coords = [[56 + i / 10, 54.7] for i in order]
        route = dict(distance=300, duration=60, legs=[dict(distance=100, duration=20)] * 3,
                     geometry={"type": "LineString", "coordinates": coords})
        post.side_effect = [suggestion(order), httpx.Response(200, request=request, json={
            "routes": [route], "waypoints": [{"location": pt, "distance": 0} for pt in coords],
        })]
        self.assertEqual(self.client.post(url, json=data).json(), {"order": order, "duration": 60})
        self.assertEqual([p["lon"] for p in post.call_args.kwargs["json"]["locations"]], [p[0] for p in coords])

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
