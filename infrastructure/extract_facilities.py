"""Build the ODbL facilities snapshot from an OSM regional extract. Requires osmium and shapely."""
import argparse
import json
from collections import Counter
from pathlib import Path

import osmium
from shapely import Point, Polygon, STRtree
from shapely.geometry import shape

ROOT = Path(__file__).resolve().parents[1]
TAGS = {"amenity": {"cafe": "cafe", "fuel": "fuel", "parking": "parking"},
        "tourism": {"hotel": "hotel", "camp_site": "camp"}}


def extract(path):
    with osmium.io.Reader(str(path)) as reader:
        date = reader.header().get("osmosis_replication_timestamp")[:10]
    if not date:
        raise ValueError("Missing OSM snapshot date")
    boundaries = ROOT / "frontend-ui/public/bashkortostan-boundaries.geojson"
    features = json.loads(boundaries.read_text("utf-8"))["features"]
    polygons = [shape(f["geometry"]) for f in features]
    tree = STRtree(polygons)
    rows = []
    tags = [(key, tag) for key, values in TAGS.items() for tag in values]
    source = osmium.FileProcessor(str(path)).with_locations().with_filter(osmium.filter.TagFilter(*tags))
    for obj in source:
        if obj.is_relation():
            continue
        t = dict(obj.tags)
        kind = TAGS["amenity"].get(t.get("amenity")) or TAGS["tourism"].get(t.get("tourism"))
        if t.get("access", "yes") not in ("yes", "public", "permissive", "designated"):
            continue
        if any(t.get(k) in ("yes", "true", "1") for k in ("disused", "abandoned", "construction", "demolished")):
            continue
        if t.get("opening_hours") in ("off", "closed") or t.get("motor_vehicle") in ("private", "no"):
            continue
        name = t.get("name:ru") or t.get("name") or t.get("brand")
        if kind == "parking" and not (name or t.get("fee") or t.get("access") or t.get("addr:street")):
            continue
        if kind == "parking" and t.get("parking") in ("private", "garage_boxes", "carports"):
            continue
        if kind in ("hotel", "cafe") and not name:
            continue
        if obj.is_node():
            pt = Point(obj.lon, obj.lat)
            osm_type = "node"
        else:
            if not obj.is_closed() or len(obj.nodes) < 4 or not all(n.location.valid() for n in obj.nodes):
                continue
            area = Polygon([(n.lon, n.lat) for n in obj.nodes])
            if not area.is_valid:
                continue
            pt = area.representative_point()
            osm_type = "way"
        indices = tree.query(pt, predicate="within")
        if not len(indices) or not (51.5 <= pt.y <= 56.6 and 53 <= pt.x <= 60.01):
            continue
        region = features[min(indices, key=lambda i: polygons[i].area)]["properties"]["key"]
        address = ", ".join(x for x in [t.get("addr:city"), t.get("addr:street"), t.get("addr:housenumber")] if x)
        row = dict(osm=f"{osm_type}/{obj.id}", kind=kind, region=region, latitude=round(pt.y, 7),
                   longitude=round(pt.x, 7), name=name, address=address, hours=t.get("opening_hours"),
                   fee=t.get("fee") if t.get("fee") in ("yes", "no") else None)
        rows.append({key: value for key, value in row.items() if value})
    return {"credit": "© OpenStreetMap contributors · ODbL 1.0 · https://www.openstreetmap.org/copyright",
            "date": date, "items": sorted(rows, key=lambda r: r["osm"])}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pbf", type=Path)
    parser.add_argument("--out", type=Path, default=ROOT / "backend/tourism-service/data/facilities.json")
    args = parser.parse_args()
    snapshot = extract(args.pbf)
    rows = snapshot["items"]
    print(snapshot["date"], Counter(row["kind"] for row in rows), len({row["region"] for row in rows}), "territories")
    args.out.write_text(json.dumps(snapshot, ensure_ascii=False, indent=1) + "\n", "utf-8")
