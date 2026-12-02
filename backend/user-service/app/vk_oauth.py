import base64
import hashlib
import json
import os
import secrets
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


VK_ID_CLIENT_ID = os.getenv("VK_ID_CLIENT_ID", "").strip()
VK_ID_REDIRECT_URI = os.getenv(
    "VK_ID_REDIRECT_URI", "http://localhost:8001/auth/vk/callback"
).strip()

VK_AUTHORIZE_URL = "https://id.vk.ru/authorize"
VK_TOKEN_URL = "https://id.vk.ru/oauth2/auth"
VK_USER_INFO_URL = "https://id.vk.ru/oauth2/user_info"


class VkProviderError(Exception):
    """An invalid response or failed request to VK ID."""


def create_pkce_pair() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(64)
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    return verifier, challenge


def create_state() -> str:
    return secrets.token_urlsafe(32)


def build_authorization_url(state: str, challenge: str) -> str:
    query = urlencode(
        {
            "response_type": "code",
            "client_id": VK_ID_CLIENT_ID,
            "redirect_uri": VK_ID_REDIRECT_URI,
            "state": state,
            "code_challenge": challenge,
            "code_challenge_method": "s256",
            "scope": "email",
        }
    )
    return f"{VK_AUTHORIZE_URL}?{query}"


def _post_form(url: str, form: dict[str, str], query: dict[str, str] | None = None) -> dict[str, Any]:
    if query:
        url = f"{url}?{urlencode(query)}"

    request = Request(
        url,
        data=urlencode(form).encode("utf-8"),
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )

    try:
        with urlopen(request, timeout=10) as response:
            payload = json.loads(response.read())
    except (HTTPError, URLError, TimeoutError, json.JSONDecodeError) as exc:
        raise VkProviderError("VK ID request failed") from exc

    if not isinstance(payload, dict) or payload.get("error"):
        raise VkProviderError("VK ID returned an invalid response")
    return payload


def exchange_authorization_code(
    *, code: str, device_id: str, state: str, verifier: str
) -> dict[str, Any]:
    return _post_form(
        VK_TOKEN_URL,
        {"code": code},
        {
            "grant_type": "authorization_code",
            "client_id": VK_ID_CLIENT_ID,
            "redirect_uri": VK_ID_REDIRECT_URI,
            "code_verifier": verifier,
            "device_id": device_id,
            "state": state,
        },
    )


def fetch_vk_user(access_token: str) -> dict[str, Any]:
    response = _post_form(
        VK_USER_INFO_URL,
        {"access_token": access_token},
        {"client_id": VK_ID_CLIENT_ID},
    )
    user = response.get("user")
    if not isinstance(user, dict):
        raise VkProviderError("VK ID did not return user information")
    return user
