import base64
import ast
import hashlib
import io
import json
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

from app import vk_oauth


class VkOAuthTests(unittest.TestCase):
    def test_user_service_python_sources_parse(self):
        service_root = Path(__file__).resolve().parents[1]
        sources = service_root.rglob("*.py")
        for source in sources:
            with self.subTest(source=source.relative_to(service_root)):
                ast.parse(source.read_text(encoding="utf-8-sig"), filename=str(source))

    def test_pkce_pair_uses_s256_challenge(self):
        verifier, challenge = vk_oauth.create_pkce_pair()
        expected = base64.urlsafe_b64encode(
            hashlib.sha256(verifier.encode("ascii")).digest()
        ).rstrip(b"=").decode("ascii")

        self.assertEqual(challenge, expected)
        self.assertRegex(verifier, r"^[A-Za-z0-9_-]{43,128}$")

    def test_authorization_url_contains_pkce_and_callback(self):
        with patch.object(vk_oauth, "VK_ID_CLIENT_ID", "test-client"):
            with patch.object(
                vk_oauth,
                "VK_ID_REDIRECT_URI",
                "https://guide.example/auth/vk/callback",
            ):
                url = vk_oauth.build_authorization_url("state-value", "challenge")

        query = parse_qs(urlparse(url).query)
        self.assertEqual(urlparse(url).netloc, "id.vk.ru")
        self.assertEqual(query["response_type"], ["code"])
        self.assertEqual(query["client_id"], ["test-client"])
        self.assertEqual(query["redirect_uri"], ["https://guide.example/auth/vk/callback"])
        self.assertEqual(query["state"], ["state-value"])
        self.assertEqual(query["code_challenge"], ["challenge"])
        self.assertEqual(query["code_challenge_method"], ["s256"])

    def test_code_exchange_sends_verifier_and_device_id(self):
        response = io.BytesIO(json.dumps({"state": "state-value"}).encode("utf-8"))
        with patch.object(vk_oauth, "VK_ID_CLIENT_ID", "test-client"):
            with patch.object(vk_oauth, "VK_ID_REDIRECT_URI", "https://guide.example/callback"):
                with patch.object(vk_oauth, "urlopen", return_value=response) as open_url:
                    payload = vk_oauth.exchange_authorization_code(
                        code="auth-code",
                        device_id="device-value",
                        state="state-value",
                        verifier="verifier-value",
                    )

        request = open_url.call_args.args[0]
        query = parse_qs(urlparse(request.full_url).query)
        form = parse_qs(request.data.decode("utf-8"))
        self.assertEqual(payload["state"], "state-value")
        self.assertEqual(query["grant_type"], ["authorization_code"])
        self.assertEqual(query["client_id"], ["test-client"])
        self.assertEqual(query["redirect_uri"], ["https://guide.example/callback"])
        self.assertEqual(query["device_id"], ["device-value"])
        self.assertEqual(query["code_verifier"], ["verifier-value"])
        self.assertEqual(form["code"], ["auth-code"])


if __name__ == "__main__":
    unittest.main()
