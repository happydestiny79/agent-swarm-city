#!/usr/bin/env python3
"""One OSM map extract -> compact local tile.json (meters, origin at SW corner).

Usage: python3 scripts/osm_to_tile.py <osm.xml> <data/tile.json> <min_lon> <min_lat> <max_lon> <max_lat>

The raw OSM XML is ODbL; the compact tile keeps the attribution in meta.
Only closed building/pier/landuse/water ways are treated as polygons.
Railways are open ways. Amenities are tagged nodes. Relations are ignored by
design for this prototype (one tile, no multipolygon assembly).
"""
import json
import math
import sys
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

DRIVABLE = {
    "motorway", "motorway_link", "trunk", "trunk_link", "primary",
    "primary_link", "secondary", "secondary_link", "tertiary",
    "tertiary_link", "residential", "unclassified", "living_street",
    "service", "cycleway", "busway",
}
VISUAL_ONLY = {"footway", "steps", "pedestrian", "corridor", "path", "platform"}

GREEN_LANDUSE = {
    "grass", "forest", "meadow", "orchard", "vineyard", "recreation_ground",
    "garden", "village_green", "nature_reserve", "wood", "scrub", "heath",
    "grassland", "park", "playground", "pitch", "common", "reserve",
    "golf_course", "wetland",
}
URBAN_LANDUSE = {
    "residential", "commercial", "industrial", "retail", "warehouse",
    "railway", "construction", "military", "port", "landfill", "brownfield",
    "greenfield", "cemetery", "farm", "pool", "stadium",
}
RAILWAY_CLASSES = {"rail", "light_rail", "subway", "tram", "narrow_gauge"}
NON_LANDUSE = {
    "water", "mud", "beach", "cliff", "rock", "scree", "snow",
    "ice", "sand", "reservoir", "basin",
}


def landuse_group(kind):
    k = str(kind).lower()
    if k in NON_LANDUSE:
        return None
    if k in GREEN_LANDUSE:
        return "green"
    if k in URBAN_LANDUSE:
        return "urban"
    return "other"


def main(xml_path: str, out_path: str, min_lon: float, min_lat: float, max_lon: float, max_lat: float) -> None:
    root = ET.parse(xml_path).getroot()
    nodes = {
        n.get("id"): (float(n.get("lon")), float(n.get("lat")))
        for n in root.findall("node")
    }
    if not nodes:
        raise SystemExit("no nodes in extract")

    lat0 = (min_lat + max_lat) / 2
    m_per_lon = 111320.0 * math.cos(math.radians(lat0))
    m_per_lat = 110540.0

    def xy(lon: float, lat: float):
        return (
            round((lon - min_lon) * m_per_lon, 1),
            round((lat - min_lat) * m_per_lat, 1),
        )

    def coords(w):
        return [xy(*nodes[r.get("ref")]) for r in w.findall("nd") if r.get("ref") in nodes]

    def tags(w):
        return {e.get("k"): e.get("v") for e in w.findall("tag")}

    def height_of(t):
        h = t.get("height")
        if h:
            try:
                return round(float(h), 1), False
            except ValueError:
                pass
        levels = t.get("building:levels") or t.get("building:levels:rendered")
        if levels:
            try:
                return round(float(levels) * 3.0, 1), False
            except ValueError:
                pass
        return 10.0, True  # silent height: guessed, flagged

    roads, buildings, piers, waters, landuse, railways = [], [], [], [], [], []
    amenities = []
    for w in root.findall("way"):
        t = tags(w)
        pts = coords(w)
        if len(pts) < 2:
            continue
        closed = pts[0] == pts[-1]
        if "highway" in t:
            roads.append(
                {
                    "id": f"way_{w.get('id')}",
                    "class": t["highway"],
                    "drivable": t["highway"] in DRIVABLE,
                    "name": t.get("name"),
                    "coords": pts,
                }
            )
        elif "building" in t and closed:
            h, guessed = height_of(t)
            buildings.append(
                {
                    "id": f"bld_{w.get('id')}",
                    "coords": pts[:-1],
                    "height": h,
                    "guessed": guessed,
                    "levels": t.get("building:levels"),
                }
            )
        elif t.get("man_made") == "pier":
            piers.append({"id": f"pier_{w.get('id')}", "coords": pts})
        elif t.get("natural") == "water" and closed:
            waters.append({"id": f"water_{w.get('id')}", "coords": pts[:-1]})
        else:
            kind = t.get("landuse") or t.get("leisure") or t.get("natural")
            if closed and kind:
                group = landuse_group(kind)
                if group:
                    landuse.append(
                        {
                            "id": f"land_{w.get('id')}",
                            "coords": pts[:-1],
                            "kind": kind,
                            "group": group,
                        }
                    )
            if t.get("railway") in RAILWAY_CLASSES:
                railways.append(
                    {"id": f"rail_{w.get('id')}", "class": t["railway"], "coords": pts}
                )
    for n in root.findall("node"):
        t = tags(n)
        kind = t.get("amenity") or t.get("shop") or t.get("public_transport")
        if not kind:
            continue
        x, z = xy(float(n.get("lon")), float(n.get("lat")))
        amenities.append(
            {
                "id": f"node_{n.get('id')}",
                "kind": kind,
                "x": x,
                "z": z,
                "name": t.get("name"),
            }
        )

    tile = {
        "meta": {
            "source": "OpenStreetMap",
            "license": "ODbL",
            "attribution": "© OpenStreetMap contributors",
            "extract": xml_path,
            "extracted_at": datetime.now(timezone.utc).isoformat(),
            "bbox": {
                "min_lon": round(min_lon, 6),
                "min_lat": round(min_lat, 6),
                "max_lon": round(max_lon, 6),
                "max_lat": round(max_lat, 6),
            },
            "meters_per_deg_lon": round(m_per_lon, 1),
            "meters_per_deg_lat": m_per_lat,
            "counts": {
                "roads": len(roads),
                "drivable_roads": sum(1 for r in roads if r["drivable"]),
                "buildings": len(buildings),
                "guessed_buildings": sum(1 for b in buildings if b["guessed"]),
                "piers": len(piers),
                "waters": len(waters),
                "landuse": len(landuse),
                "railway": len(railways),
                "amenities": len(amenities),
            },
        },
        "roads": roads,
        "buildings": buildings,
        "piers": piers,
        "waters": waters,
        "landuse": landuse,
        "railways": railways,
        "amenities": amenities,
    }
    with open(out_path, "w") as f:
        json.dump(tile, f, separators=(",", ":"))
    print(
        f"tile: {len(roads)} roads ({tile['meta']['counts']['drivable_roads']} drivable), "
        f"{len(buildings)} buildings ({tile['meta']['counts']['guessed_buildings']} guessed), "
        f"{len(piers)} piers, {len(waters)} waters, "
        f"{len(landuse)} landuse, {len(railways)} railway, {len(amenities)} amenities -> {out_path}"
    )


if __name__ == "__main__":
    if len(sys.argv) != 7:
        raise SystemExit(
            "usage: osm_to_tile.py <osm.xml> <data/tile.json> "
            "<min_lon> <min_lat> <max_lon> <max_lat>"
        )
    main(
        sys.argv[1],
        sys.argv[2],
        float(sys.argv[3]),
        float(sys.argv[4]),
        float(sys.argv[5]),
        float(sys.argv[6]),
    )