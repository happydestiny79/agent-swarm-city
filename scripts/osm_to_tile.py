#!/usr/bin/env python3
"""One OSM map extract -> compact local tile.json (meters, origin at SW corner).

Usage: python3 scripts/osm_to_tile.py <osm.xml> <data/tile.json> <min_lon> <min_lat> <max_lon> <max_lat>

The raw OSM XML is ODbL; the compact tile keeps the attribution in meta.
Only closed building/pier ways are treated as polygons. Relations are ignored
by design for this prototype (one tile, no multipolygon assembly).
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

    roads, buildings, piers, waters = [], [], [], []
    for w in root.findall("way"):
        t = tags(w)
        pts = coords(w)
        if len(pts) < 2:
            continue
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
        elif "building" in t and pts[0] == pts[-1]:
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
        elif t.get("natural") == "water" and pts[0] == pts[-1]:
            waters.append({"id": f"water_{w.get('id')}", "coords": pts[:-1]})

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
            },
        },
        "roads": roads,
        "buildings": buildings,
        "piers": piers,
        "waters": waters,
    }
    with open(out_path, "w") as f:
        json.dump(tile, f, separators=(",", ":"))
    print(
        f"tile: {len(roads)} roads ({tile['meta']['counts']['drivable_roads']} drivable), "
        f"{len(buildings)} buildings ({tile['meta']['counts']['guessed_buildings']} guessed), "
        f"{len(piers)} piers, {len(waters)} waters -> {out_path}"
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