import unittest
from unittest.mock import patch

from fastapi import HTTPException

from app.assistant import Question, chat


class AssistantTests(unittest.TestCase):
    places = [{"name": "Торатау", "slug": "toratau", "region": {"name": "Ишимбайский район"},
               "category": {"name": "Горы"}, "short_description": "Шихан"}]

    @patch("app.assistant.read_json", side_effect=[places, TimeoutError()])
    def test_offline_catalog(self, read):
        result = chat(Question(question="Торатау"))
        self.assertIn("Модель недоступна", result.answer)
        self.assertEqual([source.slug for source in result.sources], ["toratau"])

    @patch("app.assistant.read_json", return_value=places)
    def test_no_match_does_not_send_unrelated_places(self, read):
        result = chat(Question(question="Музеи"))
        self.assertEqual(result.sources, [])
        self.assertEqual(read.call_count, 1)

    @patch("app.assistant.read_json", side_effect=OSError())
    def test_missing_catalog(self, read):
        with self.assertRaises(HTTPException) as raised:
            chat(Question(question="Торатау"))
        self.assertEqual(raised.exception.status_code, 503)
