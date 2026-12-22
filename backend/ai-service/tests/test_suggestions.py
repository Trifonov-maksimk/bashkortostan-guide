import unittest
from unittest.mock import patch

from pydantic import ValidationError

from app.assistant import Question, chat, plan
from app.suggestions import Preferences, candidates, generate, price, today

START = dict(latitude=54.72, longitude=55.94)


def prefs(**values):
    return Preferences(**dict(dict(origin=START, day=today().isoformat()), **values))


def place(i, **fields):
    return {**dict(id=i, name="Музей " + str(i), slug="p" + str(i), latitude=54.72 + .01*i,
                   longitude=55.94, category={"name": "Культура"}, region_id=i, region={"name": "г. Уфа"}), **fields}


def route(mode, points):
    return {"route": {"duration": 1200, "distance": 9000}, "waypoints": [{"distance": 4} for p in points]}


class SuggestionsTests(unittest.TestCase):
    def test_closures_and_access(self):
        items = [place(1, visit_info={"closed_months": [today().month]}),
                 place(2, visit_info={"closed_days": [today().weekday()]}),
                 place(3, visit_info={"pets": "no"}), place(4, visit_info={"difficulty": "hard"}),
                 place(5, visit_info={"mobility": "no"}), place(6, visit_info={"children": "no"}),
                 place(7, latitude=None), place(8, is_active=False), place(9)]
        found = candidates(items, prefs(pets=True, mobility=True, party="family"))
        self.assertEqual([s["id"] for s in found], [9])
        self.assertEqual(len(found[0]["warnings"]), 4)

    def test_personalization_and_budget(self):
        items = [place(1), place(2, ticket_price="400 ₽ (взрослый)"), place(3), place(4)]
        found = candidates(items, prefs(visited=[1], favorites=[4], budget=390))
        self.assertEqual([s["id"] for s in found], [4, 3])
        self.assertIn("В вашем избранном", found[0]["reasons"])
        self.assertEqual(price("Бесплатно"), 0)
        self.assertIsNone(price("от 100 ₽"))
        self.assertEqual(price("400 ₽ (взрослый)"), 400)
        self.assertEqual(candidates(items, prefs(interests=["nature"])), [])

    def test_time_and_price_across_all_stops(self):
        items = [place(i, ticket_price="200 ₽") for i in range(1, 7)]
        for options in (dict(budget=300), dict(minutes=70)):
            results = generate(items, prefs(**options), route)
            self.assertEqual([len(r["stops"]) for r in results], [1, 1, 1])
        self.assertFalse(generate(items, prefs(minutes=60), route))
        self.assertFalse(generate(items, prefs(), lambda *_: None))

    @patch("app.assistant.road", side_effect=route)
    @patch("app.assistant.catalog_places")
    def test_chat_plans_without_model(self, catalog, road):
        catalog.return_value = [place(0, slug="gostiny-dvor-ufa"), place(1), place(2)]
        result = chat(Question(question="Хочу поехать из Уфы на выходных в музеи на 4 часа"))
        self.assertEqual(len(result.sources), 2)
        self.assertIn("4 ч", result.answer)
        self.assertEqual(road.call_args.args[1][0], road.call_args.args[1][-1])
        self.assertEqual(result.trip["routes"][0]["seconds"], 1200)
        self.assertTrue(plan(prefs(return_home=False))["routes"])
        self.assertNotEqual(road.call_args.args[1][0], road.call_args.args[1][-1])

    @patch("app.assistant.road", side_effect=route)
    @patch("app.assistant.catalog_places")
    def test_named_trip_never_substitutes_a_different_place(self, catalog, road):
        catalog.return_value = [place(0, slug="gostiny-dvor-ufa"), place(1), place(2, name="Шихан Торатау")]
        answer = chat(Question(question="Построй маршрут из Уфы на Торатау на 3,5 часа в одну сторону"))
        self.assertEqual([s.name for s in answer.sources], ["Шихан Торатау"])
        self.assertFalse(answer.trip["return_home"])
        self.assertIn("3,5 ч", answer.answer)
        road.return_value = None
        road.side_effect = None
        self.assertIsNone(chat(Question(question="Маршрут из Уфы до Торатау")).trip)

    def test_bad_inputs(self):
        for data in (dict(day="2027-02-30"), dict(day="2000-01-01"), dict(minutes=-2), dict(user_id=2),
                     dict(budget=-1), dict(origin=dict(latitude=1, longitude=2))):
            with self.assertRaises(ValidationError):
                prefs(**data)
