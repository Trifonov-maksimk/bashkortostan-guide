"""Read-only verification against the running local Vite proxy."""
import json
from pathlib import Path
from urllib.request import build_opener, ProxyHandler
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
HTTP = build_opener(ProxyHandler({}))


def read(path):
    with HTTP.open("http://127.0.0.1:5173" + path, timeout=15) as response:
        return response.read()


def api(path):
    return json.loads(read("/tourism-api" + path))


def places(query=""):
    result = []
    while True:
        page = api(f"/attractions?limit=100&offset={len(result)}{query}")
        result.extend(page)
        if len(page) < 100:
            return result


def check_boundaries(keys, cities):
    path = "/bashkortostan-boundaries.geojson"
    content = read(path)
    assert content == (ROOT / "frontend-ui/public" / path[1:]).read_bytes()
    data = json.loads(content)
    assert data["type"] == "FeatureCollection"
    features = data["features"]
    assert len({feature["id"] for feature in features}) == len(features) == len(keys)
    assert {feature["properties"]["key"] for feature in features} == keys
    assert {f["properties"]["key"] for f in features if "center" in f["properties"]} == cities
    for feature in features:
        geometry = feature["geometry"]
        assert geometry["type"] in ("Polygon", "MultiPolygon")
        polygons = geometry["coordinates"]
        if geometry["type"] == "Polygon":
            polygons = [polygons]
        assert polygons
        for polygon in polygons:
            assert polygon
            for ring in polygon:
                assert len(ring) >= 4 and ring[0] == ring[-1], feature["id"]
                assert all(53 <= lon <= 60.01 and 51.5 <= lat <= 56.6 for lon, lat in ring), feature["id"]


def check():
    svg = ElementTree.fromstring(read("/bashkortostan-regions.svg"))
    keys = {node.get("id") for node in svg.findall(".//{*}path[@id]")}
    keys -= {"polyline2801", "polyline2994", "path13", "path8483"}
    regions = api("/regions")
    mapped = [r["map_key"] for r in regions if r["map_key"]]
    assert len(mapped) == len(keys) == 63 and set(mapped) == keys
    districts = {r["id"] for r in regions if r["region_type"] == "район"}
    cities = [r for r in regions if r["region_type"] == "город"]
    assert len(districts) == 54 and len(cities) == 21
    assert sum(c["parent_id"] in districts and not c["map_key"] for c in cities) == 12
    check_boundaries(keys, {c["map_key"] for c in cities if c["map_key"]})
    catalog = places()
    assert len({p["id"] for p in catalog}) == len(catalog)
    direct = {p["region_id"] for p in catalog if p["coordinate_source"]}
    for region in regions:
        rid = region["id"]
        assert rid in direct, f"No directly assigned sourced place in {region['name']}"
        expected = {p["id"] for p in catalog if rid in (p["region_id"], p["region"]["parent_id"])}
        assert {p["id"] for p in places(f"&region_id={rid}")} == expected, region["name"]

    covers = set()
    galleries = gallery_photos = 0
    verified = total_points = 0
    for item in catalog:
        slug = item["slug"]
        if item["latitude"] is not None and item["longitude"] is not None:
            total_points += 1
        if item["coordinate_source"]:
            assert 51.5 <= item["latitude"] <= 56.6 and 53 <= item["longitude"] <= 59.8, slug
            verified += 1
        cover = item["photo_credit"]
        if cover:
            assert cover["url"] == item["image_url"], slug
            covers.add(cover["url"])
        elif item["image_url"]:
            assert not item["image_url"].startswith("/places/commons/"), slug
        photos = list(dict.fromkeys(item["photos"] or []))
        frames = item["gallery_credits"]
        expected = [url for url in photos if url != item["image_url"] and url.startswith("/places/commons/")]
        assert [frame["url"] for frame in frames] == expected, slug
        galleries += len(set(photos + [item["image_url"]]) - {None}) > 1
        gallery_photos += len(frames)
        for credit in ([cover] if cover else []) + frames:
            path = credit["url"]
            assert path.startswith("/places/commons/"), slug
            assert credit["source"].startswith("https://commons.wikimedia.org/wiki/File:"), path
            assert credit["author"] and credit["license"] and credit["license_url"].startswith("https://"), path
            content = read(path)
            if path.endswith(".webp"):
                assert content.startswith(b"RIFF") and content[8:12] == b"WEBP", path
            else:
                assert content.startswith(b"\xff\xd8") and content.rstrip(b"\r\n").endswith(b"\xff\xd9"), path
            assert content == (ROOT / "frontend-ui/public" / path[1:]).read_bytes()
    routes = api("/routes")
    stops = 0
    for route in routes:
        assert route == api(f"/routes/{route['id']}")
        for index, stop in enumerate(route["stops"], 1):
            point = stop["attraction"]
            assert index == stop["position"] and point["coordinate_source"], route["slug"]
            assert point == api(f"/attractions/by-slug/{point['slug']}"), point["slug"]
            stops += 1
    print(f"{len(regions)} territories, {len(direct)} with sourced places, {len(keys)} matching SVG and GeoJSON features")
    print(f"{len(catalog)} places, {len(covers)} local covers, {verified}/{total_points} sourced points")
    print(f"{galleries} galleries, {gallery_photos} credited gallery photos")
    print(f"{len(routes)} routes, {stops} stops")


if __name__ == "__main__":
    check()
