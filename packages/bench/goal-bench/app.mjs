// What the other scripts need to know about Larkmoor, our sample app: where it is, and what is in it.
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const { LARKMOOR_DIR, LARKMOOR_DATA } = process.env;
if (!LARKMOOR_DIR || !LARKMOOR_DATA) throw new Error("set LARKMOOR_DIR (a copy of the app, built with vite build) and LARKMOOR_DATA (a folder for its databases)");
export const DIR = resolve(LARKMOOR_DIR), TODAY = "2026-12-31"; // the answers hold for this day
const from = (path) => import(pathToFileURL(path).href);
export const load = (path) => from(join(DIR, path));
export const need = (name) => from(createRequire(join(DIR, "package.json")).resolve(name));
export const portOf = (lane) => 8160 + Number(lane);
mkdirSync(LARKMOOR_DATA, { recursive: true });
export const fileOf = (lane) => join(LARKMOOR_DATA, `lane-${Number(lane)}.db`);

/** Everything a visitor or the keeper can change. */
export const state = (db) => ({
  bookings: db.prepare("SELECT code, guest, date, telescope_id AS at, people, note FROM bookings ORDER BY id").all().map((r) => ({ ...r })),
  off: Object.fromEntries(db.prepare("SELECT date, called_off FROM nights WHERE called_off IS NOT NULL ORDER BY date").all().map((r) => [r.date, r.called_off])),
});
