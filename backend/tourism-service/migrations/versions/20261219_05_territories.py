"""Connect the source SVG paths and the twelve cities inside districts to regions."""

import sqlalchemy as sa
from alembic import op

revision = "20261219_05"
down_revision = "20261219_04"
branch_labels = None
depends_on = None

DISTRICTS = """
Абзелиловский Альшеевский Архангельский Аскинский Аургазинский Баймакский
Бакалинский Балтачевский Белебеевский Белокатайский Белорецкий Бижбулякский
Бирский Благоварский Благовещенский Буздякский Бураевский Бурзянский
Гафурийский Давлекановский Дуванский Дюртюлинский Ермекеевский Зианчуринский
Зилаирский Иглинский Илишевский Ишимбайский Калтасинский Караидельский
Кармаскалинский Кигинский Краснокамский Кугарчинский Кушнаренковский
Куюргазинский Мелеузовский Мечетлинский Мишкинский Миякинский Нуримановский
Салаватский Стерлибашевский Стерлитамакский Татышлинский Туймазинский
Уфимский Учалинский Федоровский Хайбуллинский Чекмагушевский Чишминский
Шаранский Янаульский
""".split()
CITIES = "Агидель Кумертау Межгорье Нефтекамск Октябрьский Салават Сибай Стерлитамак Уфа".split()
IN_DISTRICT = {
    "Баймак": "Баймакский", "Белебей": "Белебеевский", "Белорецк": "Белорецкий",
    "Бирск": "Бирский", "Благовещенск": "Благовещенский", "Давлеканово": "Давлекановский",
    "Дюртюли": "Дюртюлинский", "Ишимбай": "Ишимбайский", "Мелеуз": "Мелеузовский",
    "Туймазы": "Туймазинский", "Учалы": "Учалинский", "Янаул": "Янаульский",
}


def upgrade():
    with op.batch_alter_table("regions") as batch:
        batch.add_column(sa.Column("map_key", sa.String(100)))
        batch.add_column(sa.Column("parent_id", sa.Integer()))
        batch.create_unique_constraint("uq_regions_map_key", ["map_key"])
        batch.create_foreign_key("fk_regions_parent", "regions", ["parent_id"], ["id"])

    db = op.get_bind()
    regions = sa.table("regions", *(sa.column(key) for key in
        ("id", "name", "region_type", "map_key", "parent_id", "description")))
    ids = {row.name: row.id for row in db.execute(sa.select(regions.c.id, regions.c.name))}
    for key in DISTRICTS + CITIES + list(IN_DISTRICT):
        district = key in DISTRICTS
        name = f"{key} район" if district else f"г. {key}"
        parent = IN_DISTRICT.get(key)
        values = dict(region_type="район" if district else "город",
                      map_key=None if parent else key,
                      parent_id=ids[f"{parent} район"] if parent else None)
        if name in ids:
            db.execute(regions.update().where(regions.c.id == ids[name]).values(**values))
        else:
            db.execute(regions.insert().values(name=name, **values))
            ids[name] = db.scalar(sa.select(regions.c.id).where(regions.c.name == name))


def downgrade():
    # Preserve region rows and all existing attraction/submission references.
    with op.batch_alter_table("regions") as batch:
        batch.drop_constraint("fk_regions_parent", type_="foreignkey")
        batch.drop_constraint("uq_regions_map_key", type_="unique")
        batch.drop_column("parent_id")
        batch.drop_column("map_key")
