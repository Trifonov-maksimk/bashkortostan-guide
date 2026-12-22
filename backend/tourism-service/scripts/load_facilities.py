"""Add missing OSM records, preserving edits, manual additions and hidden facilities."""
import argparse
import json

from sqlalchemy import select

from app.database import SessionLocal
from app.facilities import FacilityData, SNAPSHOT
from app.models import Facility, Region


def load_facilities(db):
    snapshot = json.loads(SNAPSHOT.read_text("utf-8"))
    regions = {key: rid for key, rid in db.execute(select(Region.map_key, Region.id)) if key}
    existing = set(db.scalars(select(Facility.osm)))
    added = 0
    for row in snapshot["items"]:
        osm = row.pop("osm")
        region = regions.get(row.pop("region"))
        if not region or osm in existing:
            continue
        paid = {"yes": True, "no": False}.get(row.pop("fee", None))
        data = FacilityData(**row, region_id=region, observed=snapshot["date"], paid=paid,
                            source="https://www.openstreetmap.org/" + osm, active=True)
        db.add(Facility(osm=osm, **data.model_dump()))
        existing.add(osm)
        added += 1
    db.flush()
    return added


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    with SessionLocal() as session:
        apply = parser.parse_args().apply
        count = load_facilities(session)
        if apply:
            session.commit()
        print("Applied" if apply else "Preview", count)
