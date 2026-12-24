import fs from "node:fs";
import path from "node:path";
import { writeContract } from "../src/contract.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const tile = JSON.parse(fs.readFileSync(path.join(ROOT, "data/tile.json"), "utf8"));
writeContract(tile);