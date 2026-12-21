"""Run exclusively in compose.test.yml with isolated Mailpit and disposable databases."""
import io
import re
import secrets
import time

import httpx
from PIL import Image

USERS = "http://users:8000"
PLACES = "http://places:8000"
AI = "http://assistant:8000"
MAIL = "http://mail:8025/api/v1"


def ready(url):
    for _ in range(30):
        try:
            if httpx.get(url, timeout=2).is_success:
                return
        except httpx.HTTPError:
            pass
        time.sleep(1)
    raise RuntimeError("Service did not start: " + url)


def account(name, admin=False):
    client = httpx.Client(timeout=8)
    credentials = {"email": name + "@example.org", "password": secrets.token_urlsafe(32) + "Aa1!"}
    endpoint = "/auth/bootstrap-admin" if admin else "/auth/register"
    result = client.post(USERS + endpoint, json=credentials, headers={"Origin": "http://localhost:5173"})
    assert result.status_code == 201, result.status_code
    assert client.post(USERS + "/auth/login", json=credentials).status_code == 403
    messages = httpx.get(MAIL + "/messages").raise_for_status().json()["messages"]
    message_id = next(m["ID"] for m in messages if m["To"][0]["Address"] == credentials["email"])
    body = httpx.get(MAIL + "/message/" + message_id).raise_for_status().json()["Text"]
    code = re.search(r"verify-email\?token=([\w-]+)", body).group(1)
    client.post(USERS + "/auth/verify-email", json={"token": code}).raise_for_status()
    login = client.post(USERS + "/auth/login", json=credentials).raise_for_status()
    return client, login.json()["access_token"]


def check():
    for endpoint in [USERS + "/health/database", PLACES + "/health/database", AI + "/health", MAIL + "/messages"]:
        ready(endpoint)
    admin, _ = account("moderator", admin=True)
    guest, token = account("visitor")
    # Different services share one origin behind Vite. Forward the session like the proxy.
    for client in (admin, guest):
        client.cookies.set("bashkortostan_session", client.cookies.get("bashkortostan_session"), domain="places.local")
    profile = guest.patch(USERS + "/users/me", json={"display_name": "Гость"}).raise_for_status()
    assert profile.json()["display_name"] == "Гость"
    assert guest.get(USERS + "/admin/users").status_code == 403
    assert guest.get(PLACES + "/admin/attractions").status_code == 403
    assert len(admin.get(USERS + "/admin/users").raise_for_status().json()) == 2
    place = admin.get(PLACES + "/admin/attractions").raise_for_status().json()[0]
    regions = guest.get(PLACES + "/regions").raise_for_status().json()
    assert len(regions) == 75 and len({r["map_key"] for r in regions if r["map_key"]}) == 63
    assert sum(r["region_type"] == "город" for r in regions) == 21
    # A district must have its own point even when its filter also returns child cities.
    covered = set()
    offset = 0
    while True:
        page = guest.get(PLACES + "/attractions", params={"limit": 100, "offset": offset}).raise_for_status().json()
        covered.update(p["region_id"] for p in page if p["coordinate_source"])
        offset += len(page)
        if len(page) < 100:
            break
    missing = [r["name"] for r in regions if r["id"] not in covered]
    assert not missing, missing
    by_name = {r["name"]: r for r in regions}
    district = by_name["Бирский район"]["id"]
    assert by_name["г. Бирск"]["parent_id"] == district
    birsk = guest.get(PLACES + "/attractions", params={"region_id": district}).raise_for_status().json()
    assert any(p["region"]["name"] == "г. Бирск" for p in birsk)
    routes = guest.get(PLACES + "/routes").raise_for_status().json()
    assert len(routes) >= 54
    assert sum(len(plan["stops"]) for plan in routes) >= 138
    route_regions = {stop["attraction"]["region_id"] for plan in routes for stop in plan["stops"]}
    assert {r["name"] for r in regions if r["id"] not in route_regions} == {"г. Межгорье"}
    for plan in routes:
        assert len(plan["stops"]) >= 2
        for pos, stop in enumerate(plan["stops"], 1):
            assert stop["position"] == pos and stop["attraction"]["coordinate_source"]
    route = routes[0]
    assert guest.get(f"{PLACES}/routes/{route['id']}").json() == route
    payload = {"name": "Новое место", "content": "Красивое место", "latitude": 54, "longitude": 56,
               "region_id": place["region_id"], "category_id": place["category_id"],
               "photos": ["https://example.org/photo.jpg"]}
    request = guest.post(PLACES + "/submissions/places", json=payload).raise_for_status().json()
    moderation = f"{PLACES}/admin/submissions/{request['id']}"
    assert not guest.get(PLACES + "/attractions", params={"q": payload["name"]}).json()
    assert guest.patch(moderation, json={"status": "approved"}).status_code == 403
    saved = admin.patch(moderation, json={"status": "approved"}).raise_for_status().json()["attraction"]
    assert saved["photos"] == payload["photos"]
    photo = io.BytesIO()
    Image.new("RGB", (120, 80), "green").save(photo, format="PNG")
    upload = {"content": photo.getvalue(), "headers": {"Content-Type": "image/png", "Origin": "http://localhost:5173"}}
    assert guest.post(PLACES + "/admin/photos", **upload).status_code == 403
    url = admin.post(PLACES + "/admin/photos", **upload).raise_for_status().json()["url"]
    assert url.startswith("/media/places/")
    image = httpx.get(PLACES + url).raise_for_status()
    assert image.headers["content-type"] == "image/webp"
    assert Image.open(io.BytesIO(image.content)).size == (120, 80)
    fields = {key: saved[key] for key in ("name", "slug", "short_description", "region_id", "category_id")}
    fields.update(image_url=url, photos=[*saved["photos"], url])
    admin.patch(f"{PLACES}/admin/attractions/{saved['id']}", json=fields).raise_for_status()
    published = guest.get(f"{PLACES}/attractions/{saved['id']}").raise_for_status().json()
    assert published["image_url"] == url and published["photos"] == fields["photos"]
    assert published["photo_credit"] is None
    reviews = f"{PLACES}/attractions/{saved['id']}/reviews"
    review = {"attraction_id": saved["id"], "content": "Отличное место", "rating": 5}
    comments = PLACES + "/submissions/comments"
    form = comments + "/with-photos"
    files = {"files": ("trip.png", photo.getvalue(), "image/png")}
    assert httpx.post(form, data=review, files=files).status_code == 401
    assert guest.post(form, data=review, files=files, headers={"Origin": "https://example.org"}).status_code == 403
    assert guest.post(form, data=review, files={"files": ("bad.png", b"wrong", "image/png")}).status_code == 422
    entry = guest.post(form, data=review, files=files).raise_for_status().json()
    image = PLACES + entry["photos"][0]
    assert httpx.get(image).status_code == 401
    assert guest.get(image).status_code == 200 and admin.get(image).status_code == 200
    assert guest.post(comments, json=review).status_code == 409
    assert guest.get(reviews).json()["total"] == 0
    admin.patch(f"{PLACES}/admin/submissions/{entry['id']}", json={"status": "approved"}).raise_for_status()
    assert guest.get(reviews).json()["average_rating"] == 5
    assert httpx.get(reviews).json()["reviews"][0]["photos"] == entry["photos"]
    assert httpx.get(image).headers["content-type"] == "image/webp"
    edit = f"{comments}/{entry['id']}"
    changes = {"content": "Отличный вид", "rating": 4}
    assert guest.patch(edit, json=changes).raise_for_status().json()["photos"] == entry["photos"]
    assert httpx.get(image).status_code == 401
    assert guest.patch(edit + "/with-photos", data={**changes, "keep": url}).status_code == 422
    assert guest.patch(edit + "/with-photos", data=changes).raise_for_status().json()["photos"] == []
    assert guest.get(image).status_code == 404
    guest.patch(edit + "/with-photos", data=changes, files=files).raise_for_status()
    admin.patch(f"{PLACES}/admin/submissions/{entry['id']}", json={"status": "rejected"}).raise_for_status()
    assert httpx.get(image).status_code == 401
    assert admin.delete(f"{comments}/{entry['id']}").status_code == 404
    guest.delete(f"{comments}/{entry['id']}").raise_for_status()
    assert guest.get(image).status_code == 404
    assert guest.get(reviews).json()["total"] == 0
    admin.delete(f"{PLACES}/admin/attractions/{saved['id']}").raise_for_status()
    assert guest.get(f"{PLACES}/attractions/{saved['id']}").status_code == 404
    answer = guest.post(AI + "/chat", json={"question": "Торатау"}).raise_for_status().json()
    assert "Модель недоступна" in answer["answer"] and answer["sources"][0]["slug"] == "toratau"
    assert guest.post(USERS + "/auth/logout").status_code == 204
    assert httpx.get(USERS + "/users/me", headers={"Authorization": "Bearer " + token}).status_code == 401
    assert guest.get(PLACES + "/submissions/mine").status_code == 401
    print("OK: PostgreSQL, email, sessions, roles, routes, moderation, ratings, archive, catalog fallback")


if __name__ == "__main__":
    check()
