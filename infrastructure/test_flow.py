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


def check_events(admin, guest, regions):
    public = PLACES + "/events"
    editor = PLACES + "/admin/events"
    assert guest.get(editor).status_code == 403
    initial = admin.get(editor).raise_for_status().json()
    assert len(initial) == 7 and sum(bool(e["attraction"]) for e in initial) == 6
    museum = next(e for e in initial if e["category"] == "exhibition")
    filters = {"region_id": museum["region_id"], "attraction_id": museum["attraction_id"], "category": "exhibition"}
    for day, count in [("2026-10-27", 1), ("2026-12-28", 0), ("2027-02-21", 1), ("2027-02-22", 0)]:
        assert len(guest.get(public, params=dict(filters, day=day)).raise_for_status().json()) == count
    data = {k: v for k, v in museum.items() if k not in ("id", "attraction", "region")}
    data.update(name="Тест выставки", status="draft", checked="2020-01-01")
    assert guest.post(editor, json=data).status_code == 403
    assert admin.post(editor, json=data, headers={"Origin": "https://example.com"}).status_code == 403
    for change in (dict(end_date="2026-10-26"), dict(source="http://example.com"),
                   dict(region_id=regions["г. Бирск"]["id"]), dict(checked="2099-01-01")):
        assert admin.post(editor, json=dict(data, **change)).status_code == 422
    key = "/" + str(admin.post(editor, json=data).raise_for_status().json()["id"])
    assert guest.get(public + key).status_code == 404
    for status in ("published", "cancelled", "draft"):
        admin.patch(editor + key, json=dict(data, status=status)).raise_for_status()
        result = guest.get(public + key)
        if status == "draft":
            assert result.status_code == 404
        else:
            assert result.raise_for_status().json()["status"] == status
    birsk = dict(data, status="published", region_id=regions["г. Бирск"]["id"], attraction_id=None)
    admin.patch(editor + key, json=birsk).raise_for_status()
    params = dict(day="2026-10-27", region_id=regions["Бирский район"]["id"])
    assert [e["name"] for e in guest.get(public, params=params).raise_for_status().json()] == [data["name"]]


def check_facilities(guest, admin, regions):
    public = PLACES + "/facilities"
    editor = PLACES + "/admin/facilities"
    assert guest.get(editor).status_code == 403
    data = guest.get(public).raise_for_status().json()
    snapshot = guest.get(public + "/snapshot").raise_for_status().json()
    assert len(data) == len(snapshot["items"]) and len(data) > 0
    assert {f["kind"] for f in data} == {"hotel", "cafe", "camp", "parking", "fuel"}
    assert len({f["region_id"] for f in data}) == 63
    body = dict(kind="cafe", name="Тестовая кофейня", region_id=regions["г. Бирск"]["id"],
                latitude=55.42, longitude=55.53, source="https://example.org/", observed="2024-04-01")
    assert guest.post(editor, json=body).status_code == 403
    assert admin.post(editor, json=body, headers={"Origin": "https://example.org"}).status_code == 403
    for patch in (dict(latitude=0), dict(kind="test"), dict(region_id=999999),
                  dict(source="http://example.org"), dict(observed="2999-01-01"), dict(osm="node/1")):
        assert admin.post(editor, json=dict(body, **patch)).status_code == 422
    record = admin.post(editor, json=body).raise_for_status().json()
    key = "/" + str(record["id"])
    assert guest.get(public + key).status_code == 404
    assert guest.patch(editor + key, json=body).status_code == 403
    admin.patch(editor + key, json=dict(body, active=True)).raise_for_status()
    filters = dict(kind="cafe", region_id=regions["Бирский район"]["id"])
    found = guest.get(public, params=filters).raise_for_status().json()
    assert all(f["kind"] == "cafe" for f in found)
    assert guest.get(public + key).raise_for_status().json() in found
    admin.patch(editor + key, json=body).raise_for_status()
    assert guest.get(public + key).status_code == 404


def check_videos(guest, admin, place, cover):
    path = PLACES + "/admin/videos"
    listing = PLACES + "/videos"
    draft = dict(title="Маршрут выходного дня", source="https://vk.ru/clip-12_34", featured=True,
                 attraction_id=place["id"], cover=cover, duration=78, position=1)
    assert httpx.get(path).status_code == 401
    assert guest.post(path, json=draft).status_code == 403
    assert admin.post(path, json=draft, headers={"Origin": "https://example.org"}).status_code == 403
    for patch in (dict(source="https://example.org/video-12_34"), dict(attraction_id=999999),
                  dict(region_id=999999), dict(cover="/media/places/missing.webp")):
        assert admin.post(path, json={**draft, **patch}).status_code == 422
    frame = admin.post(path + "/preview", json={"source": draft["source"]}).raise_for_status().json()
    created = admin.post(path, json=draft).raise_for_status().json()
    assert created["player"] == frame["player"] and created["place"]["id"] == place["id"]
    assert not httpx.get(listing).json() and len(admin.get(path).json()) == 1
    assert admin.post(path, json=dict(draft, source="https://vkvideo.ru/video-12_34")).status_code == 409
    key = path + "/" + str(created["id"])
    live = dict(draft, source=frame["player"], published=True)
    result = admin.patch(key, json=live).raise_for_status().json()
    assert result["original"] == draft["source"] and result["region"]["id"] == place["region_id"]
    other = admin.post(path, json=dict(title="Другой ролик", source="https://vk.com/video-12_35",
                       region_id=place["region_id"], published=True, portrait=False)).raise_for_status().json()
    assert httpx.get(listing).json() == [other, result]
    assert httpx.get(listing + "?featured=true").json() == [result]
    assert httpx.get(listing + "?attraction_id=" + str(place["id"])).json() == [result]
    assert guest.delete(key).status_code == 403
    admin.delete(path + "/" + str(other["id"])).raise_for_status()
    admin.patch(key, json=draft).raise_for_status()
    assert not httpx.get(listing).json()
    admin.patch(key, json=live).raise_for_status()


def check_notices(writer, reader, story, post, feed, sub):
    path = PLACES + "/notifications"
    reports = PLACES + "/feedback"
    queue = PLACES + "/admin/feedback"
    assert httpx.get(path).status_code == 401 and httpx.get(reports).status_code == 401
    assert writer.get(queue).status_code == 403
    inbox = writer.get(path).raise_for_status().json()
    subscriptions = [n for n in inbox["items"] if n["category"] == "follows"]
    assert len(subscriptions) == 1 and inbox["unread"] == writer.get(path + "/count").json()["unread"]
    read = path + "/" + str(subscriptions[0]["id"]) + "/read"
    assert reader.patch(read).status_code == 404
    writer.patch(read).raise_for_status()
    assert writer.get(path + "/count").json()["unread"] == inbox["unread"] - 1
    assert writer.patch(path + "/settings", json=dict(follows="false")).status_code == 422
    writer.patch(path + "/settings", json=dict(follows=False)).raise_for_status()
    reader.delete(sub).raise_for_status()
    reader.post(sub).raise_for_status()
    assert len([n for n in writer.get(path).json()["items"] if n["category"] == "follows"]) == 1
    form = dict(kind="story", target=story["id"], reason="Проверка рассказа")
    assert writer.post(reports, json=form).status_code == 422
    first = reader.post(reports, json=form).raise_for_status().json()
    assert reader.post(reports, json=form).status_code == 409
    assert first in reader.get(reports).json() and first not in writer.get(reports).json()
    decision = queue + "/" + str(first["id"])
    assert writer.patch(decision, json=dict(status="approved")).status_code == 403
    assert reader.get(queue).json()["items"][0]["current"]["value"] == story["body"]
    reader.patch(decision, json=dict(status="approved")).raise_for_status()
    assert not reader.get(feed).json()
    assert writer.post(post, json={"body": "Обновление"}).status_code == 403
    reader.patch(decision, json=dict(status="restored")).raise_for_status()
    assert reader.get(feed).json() == [story]
    writer.delete(post).raise_for_status()
    writer.post(post, json=dict(body=story["body"])).raise_for_status()
    writer.post(post, json=dict(body=story["body"] + "!")).raise_for_status()
    updated = reader.get(path + "?unread=true").json()
    assert sum(n["category"] == "stories" for n in updated["items"]) == 1
    # A second publication while the inbox is open must survive "read all".
    writer.delete(post).raise_for_status()
    writer.post(post, json=dict(body=story["body"])).raise_for_status()
    reader.patch(path + "/read?through=" + str(updated["items"][0]["id"])).raise_for_status()
    latest = reader.get(path + "?unread=true").json()
    assert latest["unread"] == 1 and latest["items"][0]["category"] == "stories"
    reader.patch(path + "/settings", json=dict(stories=False)).raise_for_status()
    writer.delete(post).raise_for_status()
    writer.post(post, json=dict(body=story["body"])).raise_for_status()
    assert reader.get(path + "?unread=true").json()["items"] == latest["items"]
    reader.patch(path + "/read?through=" + str(latest["items"][0]["id"])).raise_for_status()
    assert reader.get(path + "/count").json()["unread"] == 0


def check_feedback(guest, admin, saved, review, reviews):
    url = PLACES + "/feedback"
    queue = PLACES + "/admin/feedback"
    form = dict(kind="correction", target=saved["id"], field="opening_hours", proposed="10–18", reason="Стенд у входа")
    assert guest.post(url, json=form, headers={"Origin":"https://example.org"}).status_code == 403
    for patch in (dict(field="is_active"), dict(field="website_url", proposed="javascript:alert(1)"),
                  dict(field="coordinates", proposed="0,0")):
        assert guest.post(url, json=dict(form, **patch)).status_code == 422
    correction = guest.post(url, json=form).raise_for_status().json()
    other = admin.post(url, json=dict(form, proposed="10–16")).raise_for_status().json()
    decision = queue + "/" + str(correction["id"])
    admin.patch(decision, json=dict(status="approved", note="Проверено")).raise_for_status()
    public = PLACES + "/attractions/by-slug/" + saved["slug"]
    assert httpx.get(public).json()["opening_hours"] == "10–18"
    assert admin.patch(decision, json=dict(status="approved")).status_code == 409
    stale = queue + "/" + str(other["id"])
    assert admin.patch(stale, json=dict(status="approved")).status_code == 409
    admin.patch(stale, json=dict(status="rejected")).raise_for_status()
    assert guest.get(url).json()[0]["note"] == "Проверено"
    report = admin.post(url, json=dict(kind="review", target=review["id"], reason="Тест отзыва")).raise_for_status().json()
    admin.patch(queue + "/" + str(report["id"]), json=dict(status="approved")).raise_for_status()
    assert not httpx.get(reviews).json()["total"]
    admin.patch(PLACES + "/admin/submissions/" + str(review["id"]), json=dict(status="approved")).raise_for_status()


def check_community(writer, reader, visit):
    root = PLACES + "/community"
    me, directory, feed = root + "/me", root + "/profiles", root + "/feed"
    post = root + f"/stories/{visit}"
    story = {"body": "Прогулка по городу"}
    assert httpx.get(me).status_code == 401 and httpx.get(feed).status_code == 401
    assert not writer.get(me).json()["profile"] and not httpx.get(directory).json()
    assert writer.post(post, json=story).status_code == 403
    data = dict(name="Следопыт", public=False, about="Люблю прогулки")
    assert writer.patch(me, json=data, headers={"Origin": "https://example.org"}).status_code == 403
    writer.patch(me, json=data).raise_for_status()
    slug = writer.get(me).json()["profile"]["slug"]
    url, sub = directory + "/" + slug, root + "/subscriptions/" + slug
    assert httpx.get(url).status_code == 404 and reader.post(sub).status_code == 404
    writer.patch(me, json=dict(data, public=True)).raise_for_status()
    assert writer.post(sub).status_code == 422
    writer.post(post, json=story).raise_for_status()
    assert not reader.get(feed).json()
    reader.post(sub).raise_for_status()
    reader.post(sub).raise_for_status()
    assert len(reader.get(me).json()["following"]) == 1
    posts = reader.get(feed).raise_for_status().json()
    assert len(posts) == 1 and posts[0]["body"] == story["body"]
    assert set(posts[0]) == {"id", "body", "created_at", "author", "place", "slug"}
    assert set(posts[0]["author"]) == {"slug", "name", "about"}
    assert httpx.get(url).json()["stories"] == posts
    assert reader.delete(post).status_code == 404
    reader.patch(me, json=dict(name="Читатель", public=True)).raise_for_status()
    assert reader.post(post, json=story).status_code == 404
    writer.post(post, json=dict(body="Вечерняя прогулка")).raise_for_status()
    updated = reader.get(feed).json()
    assert len(updated) == 1 and updated[0]["id"] == posts[0]["id"] and updated[0]["body"] == "Вечерняя прогулка"
    assert httpx.get(root + "/stories?offset=1").json() == []
    writer.patch(me, json=data).raise_for_status()
    assert httpx.get(url).status_code == 404 and not reader.get(feed).json()
    assert not httpx.get(root + "/stories").json()
    writer.patch(me, json=dict(data, public=True)).raise_for_status()
    assert reader.get(feed).json() == updated
    check_notices(writer, reader, updated[0], post, feed, sub)
    reader.delete(sub).raise_for_status()
    assert not reader.get(feed).json()
    writer.delete(post).raise_for_status()
    assert not httpx.get(url).json()["stories"]
    writer.post(post, json=story).raise_for_status()


def check_progress(owner, member, link, place):
    path = link + "/progress"
    assert httpx.get(path).status_code == 401
    cloud = member.get(path).raise_for_status().json()
    assert cloud["state"] is None
    stop = dict(id="one", name="Остановка", day=0, point=None, place=place, region=None, status="visited",
                visited="2025-01-11", diary=True, minutes=40)
    cost = dict(id="cost", cost=32551, category="fuel", payer=1, date_paid="2025-01-11", note="Бензин")
    state = dict(name="Моя поездка", mode="auto", started="2025-01-11", finished=None, paused=False, day=0,
                 days=2, plan_revision=2, stops=[stop], people=["Я", "Друг"], expenses=[cost], badges=[],
                 amounts=dict(fuel=300, tickets=0, lodging=0, meals=0, other=0), budget=5000)
    data = dict(uid=cloud["uid"], revision=0, mutation="18ca45b5-e49c-460b-b5fb-a25b34146a54", state=state)
    assert owner.patch(path, json=data).status_code == 403
    assert member.patch(path, json=data, headers={"Origin": "https://example.org"}).status_code == 403
    for bad in [dict(track=[]), dict(day=2), dict(expenses=[dict(cost, payer=2)]),
                dict(expenses=[dict(cost, cost=-1)]), dict(stops=[stop, stop]), dict(stops=[dict(stop, visited=None)])]:
        assert member.patch(path, json=dict(data, state=dict(state, **bad))).status_code == 422
    result = member.patch(path, json=data).raise_for_status().json()
    assert result["state"] == state and result["revision"] == 1
    assert member.patch(path, json=data).json() == result
    assert member.get(path).json() == result and owner.get(path).json()["state"] is None
    data.update(mutation="18ca45b5-e49c-460b-b5fb-a25b34146a55", state=dict(state, finished="2025-01-11"))
    assert member.patch(path, json=data).status_code == 409
    assert member.patch(path, json=dict(data, revision=1)).raise_for_status().json()["revision"] == 2
    entries = member.get(PLACES + "/traveler/visits").json()
    assert len([r for r in entries if r["attraction_id"] == place and r["visited_on"] == "2025-01-11"]) == 1


def check_access(owner, member, link, plan, selection):
    base = link + "/members"
    join = PLACES + "/journeys/access/join"
    invite = owner.post(base, json=dict(role="viewer")).raise_for_status().json()
    grant = base + "/" + str(invite["id"])
    form = dict(token=invite["token"], alias="Спутник")
    assert invite["token"] not in owner.get(base).text
    assert httpx.post(join, json=form).status_code == 401
    assert owner.post(join, json=form).status_code == 409
    assert member.post(join, json=form).raise_for_status().json()["role"] == "viewer"
    assert any(n["category"] == "journeys" for n in owner.get(PLACES + "/notifications").json()["items"])
    assert member.post(join, json=form).status_code == 404
    assert member.get(link).json()["role"] == "viewer"
    assert member.get(PLACES + "/journeys").json()[0]["role"] == "viewer"
    assert member.post(base, json=dict(role="editor")).status_code == 404
    assert member.delete(link + "?revision=2").status_code == 404
    edit = dict(revision=2, plan=plan)
    assert member.patch(link, json=edit).status_code == 403
    check_progress(owner, member, link, selection["visits"][0]["place_id"])
    member.post(link + "/journal", json=dict(selection, notes="Только мне")).raise_for_status()
    assert any("Только мне" in r["notes"] for r in member.get(PLACES + "/traveler/visits").json())
    assert "Только мне" not in owner.get(PLACES + "/traveler/visits").text
    owner.patch(grant, json=dict(role="editor")).raise_for_status()
    assert member.patch(link, json=edit).raise_for_status().json()["role"] == "editor"
    assert owner.patch(link, json=edit).status_code == 409
    owner.patch(grant, json=dict(role="viewer")).raise_for_status()
    assert member.patch(link, json=dict(edit, revision=3)).status_code == 403
    owner.delete(grant).raise_for_status()
    assert member.get(link + "/progress").status_code == 404
    assert member.get(link).status_code == 404
    for accept in (False, True):
        new = owner.post(base, json=dict(role="editor")).raise_for_status().json()
        if accept:
            member.post(join, json=dict(form, token=new["token"])).raise_for_status()
            member.delete(link + "/membership").raise_for_status()
        else:
            owner.delete(base + "/" + str(new["id"])).raise_for_status()
            assert member.post(join, json=dict(form, token=new["token"])).status_code == 404
        assert member.get(link).status_code == 404


def check_journeys(guest, admin, place):
    url = PLACES + "/journeys"
    stop = dict(title="Музей", minutes=60, place_id=place)
    day = dict(time="09:00", stops=[stop])
    data = dict(name="Два дня", start="2025-01-08", people=2, mode="auto", budget=5000, draft=True,
                days=[day, day], checklist=[dict(title="Вода", done=False)],
                costs=dict(consumption=8, litre=60, room=1000, meals=500, other=100))
    assert httpx.get(url).status_code == 401
    assert guest.post(url, json=data, headers={"Origin": "https://example.org"}).status_code == 403
    for bad in [dict(user_id=3), dict(days=[]), dict(people=0), dict(budget=-1),
                dict(days=[dict(day, stops=[dict(stop, place_id=2147483647)])])]:
        assert guest.post(url, json={**data, **bad}).status_code == 422
    saved = guest.post(url, json=data).raise_for_status().json()
    link = url + "/" + str(saved["id"])
    journal = link + "/journal"
    assert guest.get(link).json() == saved and saved in guest.get(url).json()
    assert not admin.get(url).json() and admin.get(link).status_code == 404
    assert admin.delete(link + "?revision=1").status_code == 404
    selection = dict(revision=1, visits=[dict(day=1, place_id=place)], notes="Впечатления")
    assert guest.post(journal, json=selection).status_code == 422
    edit = dict(revision=1, plan=dict(data, draft=False))
    assert admin.patch(link, json=edit).status_code == 404
    assert guest.patch(link, json=edit).raise_for_status().json()["revision"] == 2
    assert guest.patch(link, json=edit).status_code == 409
    assert guest.delete(link + "?revision=1").status_code == 409
    selection["revision"] = 2
    assert admin.post(journal, json=selection).status_code == 404
    assert guest.post(journal, json=dict(selection, visits=[dict(day=2, place_id=place)])).status_code == 422
    assert guest.post(journal, json=selection).raise_for_status().json()["added"] == 1
    assert guest.post(journal, json=dict(selection, notes="Заменить")).json()["existing"] == 1
    check_access(guest, admin, link, edit["plan"], selection)
    guest.delete(link + "?revision=3").raise_for_status()
    assert not guest.get(url).json()
    diary = guest.get(PLACES + "/traveler/visits").raise_for_status().json()
    assert any(row["visited_on"] == "2025-01-09" and row["notes"] == "Два дня\nВпечатления" for row in diary)
    assert place in guest.get(PLACES + "/traveler").json()["visited"]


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
    profile_url = USERS + "/users/me"
    guest.patch(profile_url, json={"display_name": "Гость", "preferred_navigator": "2gis"}).raise_for_status()
    assert guest.get(profile_url).json()["preferred_navigator"] == "2gis"
    assert admin.get(profile_url).json()["preferred_navigator"] is None
    assert guest.patch(profile_url, json={"display_name": "Гость", "preferred_navigator": "other"}).status_code == 422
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
    check_events(admin, guest, by_name)
    check_facilities(guest, admin, by_name)
    assert len(routes) >= 54
    assert next(p for p in routes if p["slug"] == "ufa-old-town")["travel_mode"] == "pedestrian"
    assert next(p for p in routes if p["slug"] == "shikhans")["travel_mode"] == "auto"
    assert sum(len(plan["stops"]) for plan in routes) >= 138
    route_regions = {stop["attraction"]["region_id"] for plan in routes for stop in plan["stops"]}
    assert {r["name"] for r in regions if r["id"] not in route_regions} == {"г. Межгорье"}
    for plan in routes:
        assert len(plan["stops"]) >= 2
        for pos, stop in enumerate(plan["stops"], 1):
            assert stop["position"] == pos and stop["attraction"]["coordinate_source"]
    route = routes[0]
    assert guest.get(f"{PLACES}/routes/{route['id']}").json() == route
    stops = [{"attraction_id": s["attraction"]["id"]} for s in route["stops"]]
    stops[0]["visit_minutes"] = 45
    pin = {"latitude": 54.71, "longitude": 55.95, "name": "Старт", "visit_minutes": 0, "source": "geolocation"}
    private = {"name": "Выходные", "travel_mode": "auto", "stops": [pin, stops[0]]}
    trips = PLACES + "/my-routes"
    assert httpx.get(trips).status_code == 401
    assert guest.post(trips, json={**private, "user_id": 1}).status_code == 422
    assert guest.post(trips, json={**private, "stops": [pin, pin]}).status_code == 422
    assert guest.post(trips, json={**private, "stops": [pin, {"attraction_id": 999999}]}).status_code == 422
    for value in (-1, 1441, 1.5):
        assert guest.post(trips, json={**private, "stops": [{**pin, "visit_minutes": value}, stops[0]]}).status_code == 422
    trip = guest.post(trips, json=private).raise_for_status().json()
    assert [s["visit_minutes"] for s in trip["stops"]] == [0, 45]
    assert trip["stops"][0]["source"] == "geolocation"
    url = f"{trips}/{trip['id']}"
    assert guest.get(trips).json() == [trip] and guest.get(url).json() == trip
    assert admin.get(trips).json() == [] and admin.get(url).status_code == 404
    travel = PLACES + "/traveler"
    assert httpx.get(travel).status_code == 401
    mark = f"{travel}/marks/trips/{trip['id']}"
    done = dict(field="completed", value=True)
    assert admin.patch(mark, json=done).status_code == 404
    guest.patch(mark, json=done).raise_for_status()
    assert guest.get(travel).json()["routes"][0]["completed"]
    assert admin.patch(url, json=private).status_code == 404 and admin.delete(url).status_code == 404
    assert len(guest.get(PLACES + "/routes").json()) == len(routes)
    private.update(travel_mode="pedestrian", stops=stops[::-1])
    updated = guest.patch(url, json=private).raise_for_status().json()
    assert updated["travel_mode"] == "pedestrian" and updated["stops"][0]["attraction_id"] == stops[-1]["attraction_id"]
    assert guest.delete(url).status_code == 204 and guest.get(url).status_code == 404
    public = dict(private, description="Прогулка по городу", difficulty="лёгкий")
    publish = PLACES + "/admin/routes"
    assert guest.post(publish, json=public).status_code == 403
    assert admin.post(publish, json={**public, "stops": [pin, stops[0]]}).status_code == 422
    new_id = admin.post(publish, json=public).raise_for_status().json()["id"]
    assert guest.patch(f"{publish}/{new_id}", json=public).status_code == 403
    admin.patch(f"{publish}/{new_id}", json={**public, "stops": stops}).raise_for_status()
    published = guest.get(f"{PLACES}/routes/{new_id}").raise_for_status().json()
    assert published["stops"][0]["visit_minutes"] == 45
    assert [s["attraction"]["id"] for s in published["stops"]] == [s["attraction_id"] for s in stops]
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
    check_videos(guest, admin, saved, url)
    image = httpx.get(PLACES + url).raise_for_status()
    assert image.headers["content-type"] == "image/webp"
    assert Image.open(io.BytesIO(image.content)).size == (120, 80)
    fields = {key: saved[key] for key in ("name", "slug", "short_description", "region_id", "category_id")}
    fields.update(image_url=url, photos=[*saved["photos"], url])
    edit_place = f"{PLACES}/admin/attractions/{saved['id']}"
    for invalid in ({"closed_months": [13]}, {"children": "maybe"}, {"source": "javascript:alert()"},
                    {"checked": "2026-02-30"}, {"checked": "2099-01-01"}, {"closed_days": [-1]}):
        assert admin.patch(edit_place, json={**fields, "visit_info": invalid}).status_code == 422
    fields["visit_info"] = dict(children="limited", closed_days=[0], equipment="Фонарь", difficulty="easy")
    assert admin.patch(edit_place, json={**fields, "parking_latitude": 54}).status_code == 422
    access = dict(parking_latitude=54.01, parking_longitude=56.02, trailhead_latitude=54.03, trailhead_longitude=56.04)
    admin.patch(edit_place, json={**fields, **access}).raise_for_status()
    assert admin.patch(edit_place, json={**fields, "trailhead_longitude": None}).status_code == 422
    for mode, kind in (("auto", "parking"), ("pedestrian", "trailhead")):
        point = dict(pin, latitude=access[kind + "_latitude"], longitude=access[kind + "_longitude"])
        test_plan = dict(private, travel_mode=mode, stops=[point, {"attraction_id": saved["id"]}])
        assert guest.post(trips, json=test_plan).status_code == 422
    admin.patch(f"{PLACES}/admin/attractions/{saved['id']}", json=fields).raise_for_status()
    published = guest.get(f"{PLACES}/attractions/{saved['id']}").raise_for_status().json()
    assert all(published[k] == v for k, v in access.items())
    assert all(published["visit_info"][k] == v for k, v in fields["visit_info"].items())
    assert published["image_url"] == url and published["photos"] == fields["photos"]
    assert published["photo_credit"] is None
    reviews = f"{PLACES}/attractions/{saved['id']}/reviews"
    review = {"attraction_id": saved["id"], "content": "Отличное место", "rating": 5}
    comments = PLACES + "/submissions/comments"
    form = comments + "/with-photos"
    files = {"files": ("trip.png", photo.getvalue(), "image/png")}
    diary = travel + "/visits"
    passport = travel + "?passport=true"
    favorite = dict(field="favorite", value=True)
    route_mark = f"{travel}/marks/routes/{route['id']}"
    guest.patch(route_mark, json=favorite).raise_for_status()
    guest.patch(route_mark, json=done).raise_for_status()
    assert len(guest.get(travel).json()["routes"]) == 1
    assert guest.get(travel).json()["routes"][0]["favorite"]
    point = next(p for p in birsk if p["region"]["name"] == "г. Бирск")
    mark = f"{travel}/marks/places/{point['id']}"
    assert guest.patch(mark, json=favorite, headers={"Origin": "https://example.org"}).status_code == 403
    guest.patch(mark, json=favorite).raise_for_status()
    guest.patch(mark, json=dict(field="wanted", value=True)).raise_for_status()
    assert guest.get(travel).json()["wanted"] == [point["id"]]
    assert not admin.get(travel).json()["favorites"]
    data = dict(attraction_id=point["id"], visited_on="2025-06-10", notes="Мой дневник", rating=4)
    for bad in [dict(user_id=1), dict(rating=6), dict(visited_on="2999-01-01"), dict(keep=url)]:
        assert guest.post(diary, data={**data, **bad}).status_code == 422
    assert guest.post(diary, data=data, files={"files": ("bad.png", b"bad", "image/png")}).status_code == 422
    first = guest.post(diary, data=data, files=files).raise_for_status().json()["id"]
    check_community(guest, admin, first)
    assert guest.post(diary, data=data).status_code == 409
    edit_visit = f"{diary}/{first}"
    snapshot = guest.get(passport).raise_for_status().json()
    assert snapshot["favorites"] == snapshot["visited"] == [point["id"]] and not snapshot["wanted"]
    assert snapshot["passport"]["cities"] == snapshot["passport"]["districts"] == 1
    assert district in snapshot["passport"]["regions"] and snapshot["passport"]["published_photos"] == 0
    assert not admin.get(diary).json() and not admin.get(passport).json()["visited"]
    attachment = guest.get(diary).json()[0]["photos"][0]
    assert httpx.get(PLACES + attachment).status_code == 401
    assert admin.get(PLACES + attachment).status_code == 404
    assert guest.get(PLACES + attachment).headers["cache-control"] == "private, no-store"
    assert admin.patch(edit_visit, data=data).status_code == admin.delete(edit_visit).status_code == 404
    guest.patch(edit_visit, data={**data, "keep": attachment, "notes": "Снова в Бирске"}).raise_for_status()
    assert guest.get(diary).json()[0]["notes"] == "Снова в Бирске"
    assert guest.post(diary, data={**data, "visited_on": "2025-06-11", "keep": attachment}).status_code == 422
    second = guest.post(diary, data={**data, "visited_on": "2025-06-11"}).raise_for_status().json()["id"]
    assert len(guest.get(diary).json()) == 2 and len(guest.get(travel).json()["visited"]) == 1
    guest.delete(edit_visit).raise_for_status()
    assert guest.get(PLACES + attachment).status_code == 404
    guest.delete(f"{diary}/{second}").raise_for_status()
    assert not guest.get(passport).json()["visited"]
    guest.patch(mark, json=dict(field="favorite", value=False)).raise_for_status()
    assert not guest.get(travel).json()["favorites"]
    for stop in next(r for r in routes if r["slug"] == "shikhans")["stops"]:
        guest.post(diary, data={**data, "attraction_id": stop["attraction"]["id"]}).raise_for_status()
    assert guest.get(passport).json()["passport"]["shikhans"] == 3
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
    assert guest.get(passport).json()["passport"]["published_photos"] == 1
    assert httpx.get(reviews).json()["reviews"][0]["photos"] == entry["photos"]
    check_feedback(guest, admin, saved, entry, reviews)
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
    assert not httpx.get(PLACES + "/videos").raise_for_status().json()
    assert guest.get(f"{PLACES}/attractions/{saved['id']}").status_code == 404
    answer = guest.post(AI + "/chat", json={"question": "Торатау"}).raise_for_status().json()
    assert "Модель недоступна" in answer["answer"] and answer["sources"][0]["slug"] == "toratau"
    assert not httpx.get(PLACES + "/community/stories").json()
    check_journeys(guest, admin, point["id"])
    assert guest.post(USERS + "/auth/logout").status_code == 204
    assert httpx.get(USERS + "/users/me", headers={"Authorization": "Bearer " + token}).status_code == 401
    assert guest.get(PLACES + "/submissions/mine").status_code == 401
    print("OK: PostgreSQL, notifications, feedback, videos, community, invitations, sessions, roles, facilities, journeys, events, routes, moderation, ratings, archive, catalog fallback")


if __name__ == "__main__":
    check()
