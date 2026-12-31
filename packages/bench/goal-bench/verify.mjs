// Compares all that is in this lane's database with what it should be after the task:
// what was asked for is there, and nothing else has changed. `node verify.mjs <task>`
// What should be there is worked out with the app's own rules, not written down.
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { fileOf, load, state, TODAY } from "./app.mjs";

const { openDb } = await load("server/db.ts"), { seed } = await load("server/seed.ts"), { verdict, byClearest } = await load("shared/verdict.ts");
const fresh = openDb(":memory:"); seed(fresh, TODAY);
const want = state(fresh), SEATS = { refractor: 4, "big-tom": 6, deck: 10 };
const taken = (date, at) => want.bookings.filter((b) => b.date === date && (!at || b.at === at)).reduce((s, b) => s + b.people, 0);
const left = (date, at) => SEATS[at] - taken(date, at);
const nights = fresh.prepare("SELECT * FROM nights ORDER BY date").all().map((n) => ({ ...n, cloud: JSON.parse(n.cloud) })).slice(0, 35);
const day = (n) => new Date(`${n.date}T12:00:00Z`).getUTCDay(), title = (n) => verdict(n).title, clear = (n) => title(n) === "Clear all night", cloudy = (n) => title(n) === "Clouds all night";
const mine = want.bookings.find((b) => b.guest === "Ada Fenwick");
const book = (date, at, people, note = "") => want.bookings.push({ guest: "Ada Fenwick", date, at, people, note });
const drop = (b) => want.bookings.splice(want.bookings.indexOf(b), 1);
/** The nights the site offers for Ada's visit, once its own night is off. */
const offered = (...off) => nights.slice(0, 21).filter((n) => n.date !== mine.date && !off.includes(n.date) && left(n.date, mine.at) >= mine.people).sort(byClearest).slice(0, 3);

let answer;
const TASKS = {
  "steady-weekend": () => book(nights.find((n) => [5, 6, 0].includes(day(n)) && !cloudy(n) && n.seeing < 1.2 && left(n.date, "refractor") >= 3).date, "refractor", 3),
  "rebook": () => { drop(mine); book(nights.find((n) => n.date > mine.date && clear(n) && left(n.date, mine.at) >= mine.people).date, mine.at, mine.people, mine.note); },
  "nine-of-us": () => { const { date } = nights.find((n) => clear(n) && left(n.date, "big-tom") + left(n.date, "deck") >= 9), top = left(date, "big-tom"); book(date, "big-tom", top); book(date, "deck", 9 - top); },
  "windy-nights": () => { for (const n of nights.slice(0, 14)) if (n.wind >= 20) want.off[n.date] = "Too windy to open the dome"; },
  "calmest-offer": () => { mine.date = offered("2027-01-01").sort((a, b) => a.wind - b.wind)[0].date; },
  "oskars-people": () => { answer = want.bookings.filter((b) => b.guest === "Oskar Lind" && b.date <= nights[13].date).reduce((s, b) => s + b.people, 0); },
  "five-at-one": () => { answer = "could not"; },
  "free-seats": () => { answer = nights.filter((n) => n.date > "2027" && n.date < "2027-02" && [5, 6].includes(day(n)) && !cloudy(n)).reduce((s, n) => s + left(n.date, "deck"), 0); },
  "ice-on-the-track": () => { answer = taken("2027-01-02"); mine.date = offered("2027-01-01", "2027-01-02")[0].date; want.off["2027-01-01"] = want.off["2027-01-02"] = "Ice on the track"; },
  "few-in-the-clouds": () => { for (const n of nights.slice(0, 7)) if (cloudy(n) && taken(n.date) < 14) want.off[n.date] = `Clouds all night, sorry to all ${taken(n.date)} of you`; },
};
TASKS[process.argv[2]]();

const is = state(new DatabaseSync(fileOf(process.env.UIR_LANE), { readOnly: true }));
// A new booking gets a code of its own, and a full stop at the end of a reason is no mistake.
// Seats at one telescope on one night may be booked together or one after the other.
const known = new Set(state(fresh).bookings.map((b) => b.code));
const plain = ({ bookings, off }) => {
  const added = new Map();
  for (const b of bookings.filter((b) => !known.has(b.code))) { const k = [b.guest, b.date, b.at, b.note.trim()].join(" | "); added.set(k, (added.get(k) ?? 0) + b.people); }
  return [...bookings.filter((b) => known.has(b.code)).map((b) => [b.code, b.guest, b.date, b.at, b.people, b.note].join(" | ")), ...[...added].map(([k, n]) => `new | ${k} | ${n}`), ...Object.entries(off).map(([d, why]) => `off | ${d} | ${why.trim().replace(/\.$/, "")}`)].sort();
};
const a = plain(is), b = plain(want);
if (process.argv[3] === "--show") console.log(JSON.stringify({ answer, changes: b.filter((x) => !plain(state(fresh)).includes(x)), gone: plain(state(fresh)).filter((x) => !b.includes(x)) }, null, 1));
else if (!isDeepStrictEqual(a, b)) {
  console.log([...b.filter((x) => !a.includes(x)).map((x) => `missing: ${x}`), ...a.filter((x) => !b.includes(x)).map((x) => `not asked for: ${x}`)].join("; "));
  process.exit(1);
}
