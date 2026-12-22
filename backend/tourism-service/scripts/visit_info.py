"""Fill only untouched visitor information. Preview by default."""
import argparse

from sqlalchemy import select

from app.database import SessionLocal
from app.models import Attraction
from app.schemas import VisitInfo


REVIEWED = {
    "national-museum-ufa": {
        "ticket_price": "400 ₽ (взрослый)",
        "opening_hours": "Вт–пт и вс 11:00–18:00, сб 11:00–20:00. Касса закрывается за час до окончания работы.",
        "visit_info": dict(children="yes", mobility="limited", closed_days=[0],
                           restrictions="По понедельникам музей закрыт. Условия доступности исторического здания уточните у музея.",
                           source="https://museumrb.ru/chasto-zadavaemye-voprosy/"),
    },
    "sterlitamakskiy-istoriko-kraevedcheskiy-muzey": {
        "ticket_price": "150 ₽ (взрослый)",
        "visit_info": dict(children="yes", source="https://museumstr.ru/"),
    },
    "shulgan-tash": {
        "visit_info": dict(children="limited", pets="no", mobility="limited",
                           equipment="Тёплая кофта, вода и перекус для ребёнка.",
                           restrictions="Пеший участок до пещеры около 2 км. Маленьких детей в пещере несут на руках. "
                                        "Возможность проезда для маломобильных посетителей уточните у заповедника.",
                           source="https://shulgan-tash.ru/news/my-podgotovili-perechen-sovetov-dlya-posetiteley"),
    },
}


def supplement(db):
    count = 0
    for item in db.scalars(select(Attraction).where(Attraction.slug.in_(REVIEWED),
                                                    Attraction.visit_info.is_(None)).with_for_update()):
        values = REVIEWED[item.slug]
        item.visit_info = VisitInfo(checked="2026-12-22", **values["visit_info"]).model_dump(exclude_none=True)
        for field in ("ticket_price", "opening_hours"):
            if field in values and getattr(item, field) is None:
                setattr(item, field, values[field])
        count += 1
    return count


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    with SessionLocal() as session:
        updated = supplement(session)
        if parser.parse_args().apply:
            session.commit()
        print("Visitor information:", updated)
