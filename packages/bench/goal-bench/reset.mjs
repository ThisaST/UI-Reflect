// Puts this lane's database back to the first day, while the app runs.
import { DatabaseSync } from "node:sqlite";
import { fileOf, load, TODAY } from "./app.mjs";

const { seed } = await load("server/seed.ts"), db = new DatabaseSync(fileOf(process.env.UIR_LANE));
db.exec("PRAGMA busy_timeout = 5000; BEGIN IMMEDIATE; DELETE FROM moves; DELETE FROM bookings; DELETE FROM nights; DELETE FROM sqlite_sequence");
seed(db, TODAY);
db.exec("COMMIT");
