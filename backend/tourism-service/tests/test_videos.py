import os
import unittest

os.environ.setdefault("DATABASE_URL", "sqlite://")

from fastapi import HTTPException
from pydantic import ValidationError

from app.videos import VideoInput, parse_source


class VideoTests(unittest.TestCase):
    def test_player_is_rebuilt_from_only_vk_fields(self):
        src = ('<iframe src="https://vkvideo.ru/video_ext.php?oid=-22&amp;id=44&amp;hash=test123'
               '&amp;hd=3&amp;autoplay=1" onload="unwanted()" allowfullscreen></iframe>')
        parsed = parse_source(src)
        self.assertEqual(parsed["player"], "https://vkvideo.ru/video_ext.php?oid=-22&id=44&hash=test123&hd=3")
        self.assertEqual(parsed["original"], "https://vkvideo.ru/video-22_44")

    def test_public_urls(self):
        for url in ("https://m.vk.com/video-22_44?t=5", "https://vk.ru/clip-22_44",
                    "https://vkvideo.ru/video-22_44", "https://vk.com/group?z=video-22_44%2Falbum"):
            with self.subTest(url=url):
                self.assertEqual(parse_source(url)["vk_id"], "-22_44")
        self.assertEqual(parse_source("https://vk.ru/clip-22_44")["original"], "https://vk.ru/clip-22_44")

    def test_reject_invalid_sources(self):
        for url in ("http://vk.ru/video-22_44", "https://vk.ru.evil.example/video-22_44",
                    "https://vk.ru@other.example/video-22_44", "javascript:alert(0)",
                    "https://vk.com/sledinakarte", "https://vkvideo.ru/video_ext.php?oid=2&id=NaN",
                    "<iframe src='https://example.org/video-22_44'></iframe>", "https://vk.com/clip0_0"):
            with self.subTest(url=url), self.assertRaises(HTTPException):
                parse_source(url)

    def test_defaults_and_limits(self):
        data = dict(source="https://vk.ru/clip-22_44", title="Торатау")
        self.assertFalse(VideoInput(**data).published)
        for patch in (dict(position=-1), dict(title="  "), dict(duration=0), dict(player="other")):
            with self.subTest(patch=patch), self.assertRaises(ValidationError):
                VideoInput(**(data | patch))
