"""Import reviewed events once, preserving subsequent editorial changes."""
import argparse

from sqlalchemy import select

from app.database import SessionLocal
from app.events import EventData
from app.models import Attraction, Event, Region

VENUES = {
    "museum": ("г. Уфа", "national-museum-ufa", "Национальный музей Республики Башкортостан",
               "https://museumrb.ru/novosti/vozvrashhenie-legendy-mamontjonok-ljuba-snova-edet-v-ufu/"),
    "drama": ("г. Стерлитамак", "russkiy-dramaticheskiy-teatr", "Русский драматический театр, ул. Худайбердина, 18",
              "https://rusdramteatr.ru/repertuar/novogodnij-kalendar"),
    "hall": ("г. Уфа", None, "ГКЗ «Башкортостан», ул. Ленина, 50",
             "https://gasorb.ru/affiche/zakrytie-viii-zimnego-festivalya-venskiy-vecher/"),
    "opera": ("г. Уфа", "opera-ufa", "Башкирский театр оперы и балета, Большой зал",
              "https://bashopera.ru/affiche/yanvar-2027/"),
}

PROGRAM = [
    ("lyuba-2026", "museum", "exhibition", "2026-10-27", None, "40 000 лет и зим. Долгий сон мамонтёнка Любы",
     "В центре выставки — мамонтёнок Люба. Экспозиция рассказывает, как его нашли в тундре и что учёные узнали о жизни мамонтов.",
     {"end_date": "2027-02-21", "closed_days": [0]}),
    ("queen-20261226", "drama", "theatre", "2026-12-26", "14:00", "Снежная королева",
     "Дневной спектакль о путешествии Герды за Каем. В новогодней программе театра есть и другие показы сказки.", {}),
    ("vienna-2026", "hall", "festival", "2026-12-30", "19:00", "Венский вечер",
     "Государственный академический симфонический оркестр Башкортостана завершает VIII Зимний фестиваль. В программе — вальсы Иоганна Штрауса.", {}),
    ("ship-20270104", "opera", "theatre", "2027-01-04", "12:00", "Летучий корабль",
     "Музыкальная сказка о Забаве и Иване на музыку Максима Дунаевского. Для зрителей от шести лет.", {}),
    ("adventures-20270105", "opera", "theatre", "2027-01-05", "15:00", "Новогодние приключения Маши и Вити",
     "Маша и Витя отправляются на поиски Снегурочки. В спектакле звучит музыка Геннадия Гладкова. Возрастная отметка 6+.", {}),
    ("nutcracker-20270106", "opera", "theatre", "2027-01-06", "12:00", "Щелкунчик",
     "Дневной показ балета Петра Чайковского о рождественской ночи, оживших игрушках и Мышином короле. Для зрителей от шести лет.", {}),
    ("christmas-20270115", "drama", "concert", "2027-01-15", "19:00", "Волшебное Рождество в театре",
     "Вечерний праздничный концерт в Русском драматическом театре Стерлитамака. В календаре театра указан и второй концерт 16 января.", {}),
]


def load_events(db):
    existing = set(db.scalars(select(Event.import_key)))
    count = 0
    for key, location, category, start, at, name, description, options in PROGRAM:
        if key in existing:
            continue
        city, slug, venue, source = VENUES[location]
        region = db.scalar(select(Region).where(Region.name == city))
        if not region:
            continue
        place = None
        if slug:
            place = db.scalar(select(Attraction).filter_by(slug=slug, region_id=region.id, is_active=True))
            if not place:
                continue
        data = EventData(name=name, category=category, description=description, start_date=start,
                         end_date=options.get("end_date", start), closed_days=options.get("closed_days", []),
                         start_time=at, region_id=region.id, attraction_id=place.id if place else None,
                         venue=venue, source=source, checked="2026-12-23", status="published")
        db.add(Event(import_key=key, **data.model_dump()))
        count += 1
    db.flush()
    return count


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    with SessionLocal() as session:
        apply = parser.parse_args().apply
        count = load_events(session)
        if apply:
            session.commit()
        print("Applied" if apply else "Preview", count)
