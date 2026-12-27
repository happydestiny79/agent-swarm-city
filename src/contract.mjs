// Contract step: validate the compact tile and surface the missing-height flag.
// Writes out/contract.json. Nothing downstream invents a height silently.

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

export function contract(tile) {
  const errors = [];
  const warnings = [];
  const require = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  require(tile && typeof tile === "object", "tile is not an object");
  if (!tile?.meta) errors.push("meta missing");
  if (!Array.isArray(tile?.roads)) errors.push("roads missing");
  if (!Array.isArray(tile?.buildings)) errors.push("buildings missing");
  if (!Array.isArray(tile?.piers)) errors.push("piers missing");
  if (!Array.isArray(tile?.waters)) errors.push("waters missing");
  if (!Array.isArray(tile?.landuse)) errors.push("landuse missing");
  if (!Array.isArray(tile?.railways)) errors.push("railways missing");
  if (!Array.isArray(tile?.amenities)) errors.push("amenities missing");
  if (errors.length) return { ok: false, errors, warnings };

  const bbox = tile.meta.bbox;
  for (const key of ["min_lon", "min_lat", "max_lon", "max_lat"]) {
    if (typeof bbox?.[key] !== "number" || !Number.isFinite(bbox[key])) {
      errors.push(`meta.bbox.${key} missing`);
    }
  }
  if (bbox && bbox.min_lon >= bbox.max_lon) errors.push("bbox longitudes inverted");
  if (bbox && bbox.min_lat >= bbox.max_lat) errors.push("bbox latitudes inverted");

  const missingHeight = [];
  tile.buildings.forEach((b, i) => {
    if (!Array.isArray(b.coords) || b.coords.length < 3) {
      errors.push(`buildings[${i}] (${b.id}) needs a closed polygon with >=3 points`);
    }
    if (!Number.isFinite(b.height) || b.height <= 0) {
      errors.push(`buildings[${i}] (${b.id}) has invalid height ${b.height}`);
      missingHeight.push(b.id);
    }
    if (typeof b.guessed !== "boolean") {
      errors.push(`buildings[${i}] (${b.id}) missing guessed flag`);
    }
    if (b.guessed) missingHeight.push(b.id);
  });

  tile.roads.forEach((r, i) => {
    if (!Array.isArray(r.coords) || r.coords.length < 2) {
      errors.push(`roads[${i}] (${r.id}) needs >=2 points`);
    }
    if (typeof r.class !== "string" || !r.class) errors.push(`roads[${i}] (${r.id}) missing class`);
  });

  tile.landuse.forEach((l, i) => {
    if (!Array.isArray(l.coords) || l.coords.length < 3) {
      errors.push(`landuse[${i}] (${l.id}) needs a closed polygon with >=3 points`);
    }
    if (!["green", "urban", "other"].includes(l.group)) {
      errors.push(`landuse[${i}] (${l.id}) has invalid group ${l.group}`);
    }
    if (typeof l.kind !== "string" || !l.kind) errors.push(`landuse[${i}] (${l.id}) missing kind`);
  });

  tile.railways.forEach((r, i) => {
    if (!Array.isArray(r.coords) || r.coords.length < 2) {
      errors.push(`railways[${i}] (${r.id}) needs >=2 points`);
    }
    if (typeof r.class !== "string" || !r.class) errors.push(`railways[${i}] (${r.id}) missing class`);
  });

  tile.amenities.forEach((a, i) => {
    if (!Number.isFinite(a.x) || !Number.isFinite(a.z)) {
      errors.push(`amenities[${i}] (${a.id}) has invalid x/z`);
    }
    if (typeof a.kind !== "string" || !a.kind) errors.push(`amenities[${i}] (${a.id}) missing kind`);
  });

  const counts = tile.meta.counts ?? {};
  if (counts.roads !== tile.roads.length) warnings.push(`meta.counts.roads ${counts.roads} != ${tile.roads.length}`);
  if (counts.buildings !== tile.buildings.length) warnings.push(`meta.counts.buildings ${counts.buildings} != ${tile.buildings.length}`);
  if (counts.guessed_buildings !== missingHeight.length) warnings.push(`meta.counts.guessed_buildings ${counts.guessed_buildings} != ${missingHeight.length}`);
  if (counts.landuse !== tile.landuse.length) warnings.push(`meta.counts.landuse ${counts.landuse} != ${tile.landuse.length}`);
  if (counts.railway !== tile.railways.length) warnings.push(`meta.counts.railway ${counts.railway} != ${tile.railways.length}`);
  if (counts.amenities !== tile.amenities.length) warnings.push(`meta.counts.amenities ${counts.amenities} != ${tile.amenities.length}`);

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    missingHeight,
    missingHeightCount: missingHeight.length,
    counts: {
      roads: tile.roads.length,
      drivableRoads: tile.roads.filter((r) => r.drivable).length,
      buildings: tile.buildings.length,
      piers: tile.piers.length,
      waters: tile.waters.length,
      landuse: tile.landuse.length,
      railway: tile.railways.length,
      amenities: tile.amenities.length,
    },
  };
}

export function writeContract(tile, outFile = path.join(ROOT, "out/contract.json")) {
  const result = contract(tile);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, `${JSON.stringify(result, null, 2)}\n`);
  if (!result.ok) {
    console.error("contract failed:");
    for (const e of result.errors) console.error(` - ${e}`);
    process.exit(1);
  }
  console.log(
    `contract ok: ${result.counts.roads} roads, ${result.counts.buildings} buildings, ` +
      `${result.missingHeightCount} missing/guessed heights`
  );
  return result;
}