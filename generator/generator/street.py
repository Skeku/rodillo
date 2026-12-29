"""Streets with detail: which business is on each ground floor and which segments get their own ground, doorways and shop windows.

The villages the route crosses get detail. With `data/routes/<id>-streets.json`, only those meters: [[12050, 12700]]; empty, none.
Businesses come from OpenStreetMap and, where it is silent, from Overture Maps (CDLA Permissive 2.0, Apache 2.0 and CC0).
"""

import re
import unicodedata
from difflib import SequenceMatcher

import numpy as np
from scipy.spatial import cKDTree

NEARBY = 24.0  # meters from the journey to the facade
MIN_CONFIDENCE = 0.6  # minimum Overture confidence

# Trade: decides how the premises are drawn. The app reads the names: `TRADES` in app/src/world/groundFloors.ts.
TRADES = {
    "bar": "bar pub cafe restaurant fast_food coffee_shop tapas_bar wine_bar brewery sandwich_shop bar_and_grill_restaurant",
    "pharmacy": "pharmacy chemist",
    "bank": "bank bank_or_credit_union",
    "clothing": "clothes boutique fashion_accessories lingerie baby_goods clothing_store womens_clothing_store mens_clothing_store lingerie_store",
    "shoes": "shoes shoe_store shoe_repair",
    "haberdashery": "sewing tailor haberdashery wool fabric curtain bed mattress_store sewing_and_alterations",
    "bakery": "bakery pastry confectionery cupcake_shop dessert_shop",
    "supermarket": "supermarket convenience grocery frozen_food grocery_store",
    "fruit": "greengrocer produce_store",
    "food": "butcher seafood deli cheese wine alcohol butcher_shop fishmonger food_and_beverage_store liquor_store herb_and_spice_store",
    "hair": "hairdresser beauty cosmetics massage hair_salon beauty_salon cosmetics_and_fragrance_store",
    "barbershop": "barber",
    "office": "travel_agency estate_agent insurance lottery travel_service travel_agent real_estate_agent lottery_vendor driving_school auto_insurance dentist dental_clinic clinic veterinary veterinarian post_office optician eyewear_store",
    "books": "books stationery newsagent bookstore newspaper_and_magazines_store printing_service",
    "hardwareStore": "hardware doityourself paint agrarian hardware_store do_it_yourself_store building_supply_store",
    "appliances": "electronics appliance electrical mobile_phone computer appliance_store electronics_store mobile_phone_store",
    "shop": "gift florist jewelry variety_store furniture_store flowers_and_gifts_store watch_store jewelry_store bike_store gift_shop",
}
SOURCE_DIR = {k: g for g, v in TRADES.items() for k in v.split()}
# What the name says refines what the map says, which rarely tells a specialty bar from a plain one.
BY_NAME = {
    "bar": (("sidr", "cider"), ("chigre", "cider")),
    "hair": (("barber", "barbershop"), ("caballeros", "barbershop")),
    "clothing": (("mercer", "haberdashery"), ("calzad", "shoes"), ("zapat", "shoes")),
    "shop": (("librer", "books"), ("ferreter", "hardwareStore"), ("mercer", "haberdashery")),
    "supermarket": (("fruter", "fruit"), ("carnicer", "food"), ("pescader", "food")),
}


def trade(tags):
    a, s = tags.get("amenity"), tags.get("shop")
    if a in SOURCE_DIR:
        g = SOURCE_DIR[a]
    elif s and s not in ("no", "vacant"):
        g = SOURCE_DIR.get(s, "shop")
    else:
        g = "office" if tags.get("office") else "doorway" if tags.get("tourism") in ("hotel", "hostel", "guest_house") else "shop"
    n = _plain_text(str(tags.get("name", "")))
    return next((o for chunk, o in BY_NAME.get(g, ()) if chunk in n), g)


def _plain_text(t):
    t = unicodedata.normalize("NFD", t.lower())
    return re.sub(r"[^a-z0-9 ]", "", "".join(c for c in t if unicodedata.category(c) != "Mn")).strip()


GENERIC_WORDS = set(
    "bar cafe cafeteria restaurante sidreria panaderia peluqueria farmacia tienda hotel casa la el los las de del y banco vega valdemar supermercado supermercados market tienda tiendas modas moda bajo".split()
)
STOPWORDS = set("el los las la de del y".split())


def same_name(a, b):
    """«Sidrería El Molino» and «Restaurante El Molino» are the same place; any two bars are not."""
    a, b = _plain_text(a), _plain_text(b)
    if not a or not b:
        return False
    p, q = ({w for w in x.split() if w not in GENERIC_WORDS and len(w) > 1} for x in (a, b))
    return a == b or SequenceMatcher(None, a, b).ratio() > 0.8 or bool(p and q and (p <= q or q <= p))


def clean_name(t, villages=("Vega de Arriba", "Vega", "Valdemar", "Robledo", "Fresneda")):
    """The name as it would go on the sign, or nothing if it does not look like a business name: a listing with a suffix, a social media handle or a person's name."""
    t = re.split(r"\s[|·–—-]\s", " ".join((t or "").split()))[0]
    for p in villages:
        if len(t) > len(p) + 5 and t.lower().endswith(" " + p.lower()):
            t = re.sub(r"\s+(de|en)$", "", t[: -len(p) - 1])
    words = _plain_text(t).split()
    if not words or t == t.lower() and len(words) == 1 or len(words) >= 4 and not set(words) & (GENERIC_WORDS - STOPWORDS):
        return ""
    return t


def add_up(details, businesses, to_meters, segment):
    """Overture businesses along the segment that are not already on the map, in the same shape as the map ones."""
    near = cKDTree(segment)
    exists = []
    for e in details:
        t = e.get("tags", {})
        g = [e] if e["type"] == "node" else e.get("geometry") or []
        if g and t.get("name") and (t.get("shop") or t.get("amenity") or t.get("tourism") or t.get("office")):
            exists.append((t["name"], to_meters(g).mean(0)))
    out = []
    for n in sorted(businesses, key=lambda n: -n["confidence"]):
        g = SOURCE_DIR.get(n["category"] or "") or ("bar" if (n["category"] or "").endswith("_restaurant") else None)
        name = clean_name(n["name"])
        if not g or not name or n["confidence"] < MIN_CONFIDENCE or n["state"] not in (None, "open"):
            continue
        e = {"type": "node", "lon": n["lon"], "lat": n["lat"]}
        q = to_meters([e])[0]
        if near.query(q)[0] > 40 or any(np.hypot(*(q - o)) < 150 and same_name(name, m) for m, o in exists):
            continue
        exists.append((name, q))
        k = {"bar": {"amenity": "bar"}, "pharmacy": {"amenity": "pharmacy"}, "bank": {"amenity": "bank"}}.get(g, {"shop": n["category"]})
        out.append({**e, "tags": {"name": name, **k}})
    return out


def villages(centerline, plants, step, near=30.0, minimum=22, gap=90.0, short=80.0):
    """Segments of the journey between houses, in meters: where there is enough facade on both sides. Joins short gaps and ignores lone houses."""
    if not len(plants):
        return []
    q = np.concatenate(
        [np.linspace(a, b, max(1, int(np.hypot(*(b - a)) / 4)), endpoint=False) for p in plants for a, b in zip(p, np.roll(p, -1, 0))]
    )
    k, every = cKDTree(q), max(1, round(10 / step))
    yes = [i * every * step for i, v in enumerate(k.query_ball_point(centerline[::every], near, return_length=True)) if v >= minimum]
    out = []
    for m in yes:
        if out and m - out[-1][1] <= gap:
            out[-1][1] = m
        else:
            out.append([m, m])
    return [[float(a), float(b)] for a, b in out if b - a >= short]


def segment_of(ranges, centerline, step):
    """The journey points that fall within the requested segments."""
    m = np.arange(len(centerline)) * step
    return centerline[np.any([(m >= a) & (m <= b) for a, b in ranges], 0)] if ranges else centerline[:0]


def buildings(houses, segment):
    """Indices of the houses facing the segment."""
    if not len(segment):
        return set()
    k = cKDTree(segment)
    out = set()
    for i, c in enumerate(houses):
        p = c["footprint"]
        q = np.concatenate([np.linspace(a, b, max(2, int(np.hypot(*(b - a)) / 3) + 1)) for a, b in zip(p, np.roll(p, -1, 0))])
        if k.query(q)[0].min() < NEARBY:
            out.add(i)
    return out


def doorways(houses, indices, house_doors, near=3.0):
    """Takes each Catastro door to the wall it belongs on: the house's `doorways`, with its point on the wall and its number."""
    if not house_doors or not indices:
        return 0
    k, n = cKDTree(np.array([q["p"] for q in house_doors])), 0
    best = {}
    for i in indices:
        p = houses[i]["footprint"]
        c = p.mean(0)
        for j in k.query_ball_point(c, float(np.hypot(*(p - c).T).max()) + near):
            q = np.array(house_doors[j]["p"])
            for a, b, l in zip(p, np.roll(p, -1, 0), houses[i]["sides"]):
                extent = float(np.hypot(*(b - a)))
                if l not in "cl" or extent < 1.9:
                    continue
                u = float(np.clip((q - a) @ (b - a) / extent**2, min(0.5, 0.9 / extent), max(0.5, 1 - 0.9 / extent)))
                d = float(np.hypot(*(a + (b - a) * u - q))) + (0 if l == "c" else 1.0)
                if d < near and d < best.get(j, (np.inf,))[0]:
                    best[j] = (d, i, a + (b - a) * u)
    for j, (_, i, s) in sorted(best.items()):
        already = houses[i].setdefault("doorways", [])
        if all(np.hypot(*(s - o["p"])) > 1.9 for o in already):  # two records for the same door
            already.append({"p": s, "n": house_doors[j]["n"]})
            n += 1
    return n


def number_(shop_units, house_doors):
    """Adds the numbered doors to a house's premises. A hotel door already has its place under the sign: it only takes the number."""
    out = [dict(o) for o in shop_units]
    for q in house_doors:
        own_door = next(
            (o for o in out if o["g"] == "doorway" and "n" not in o and np.hypot(o["p"][0] - q["p"][0], o["p"][1] - q["p"][1]) < 5), None
        )
        if own_door:
            own_door["n"] = q["n"]
        else:
            out.append({"p": q["p"], "w": 1.5, "g": "doorway", "n": q["n"]})
    return out


def rest_on_street(houses, indices, segment, elevation, grade_line=None):
    """On a hillside a house rests wherever it has to, and its door onto the route ends up buried or in the air: here the ground floor is that of the segment's street.
    Next to the roadway the sidewalk wins, which sits at asphalt height (`grade_line`). Moves the whole house, with all its volumes."""
    if not len(segment):
        return
    k, climbs = cKDTree(segment), {}
    for i in indices:
        c = houses[i]
        p, h = c["footprint"], []
        for (a, b), l in zip(zip(p, np.roll(p, -1, 0)), c["sides"]):
            extent = float(np.hypot(*(b - a)))
            far = k.query((a + b) / 2)[0]
            if l != "c" or extent < 2 or far > NEARBY:
                continue
            n = np.array([(b - a)[1], -(b - a)[0]]) / extent
            q = np.linspace(a, b, max(2, int(extent / 2) + 1)) + n * 0.8
            v = np.asarray(elevation(q), float)
            if grade_line is not None:
                d, j = k.query(q)
                v = np.where(d < 7, np.maximum(v, grade_line[j] + 0.13), v)
            h.append((far, float(np.median(v))))
        if h:
            climbs[c["house"]] = min(
                climbs.get(c["house"], (np.inf, 0)), min(h)
            )  # the wall nearest the route, whichever volume it belongs to; the others may look out onto the hillside
    for c in houses:
        d = climbs.get(c.get("house"), (0, -np.inf))[1] - c["elevation"]
        if 0.35 < abs(d) < 4:
            c["elevation"] += d
