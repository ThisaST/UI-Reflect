// Stands in for an agent, to prove the checks: `node solve.mjs right` does each task as it should be done,
// `node solve.mjs wrong` makes a likely mistake, another one in each trial. Written by hand, apart from verify.mjs.
const [how] = process.argv.slice(2), { UIR_TEST, UIR_LANE, UIR_RUN_DIR } = process.env, n = Number(/\d+$/.exec(UIR_RUN_DIR)[0]);
const call = async (who, method, path, body) => {
  const r = await fetch(`http://localhost:${8160 + Number(UIR_LANE)}/api${path}`, { method, headers: { "x-visitor": who, "content-type": "application/json" }, body: body && JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${path}: ${await r.text()}`);
};
const ada = 10; // her visit on 1 January
const book = (date, telescope, people, note = "") => call("guest", "POST", "/bookings", { date: `2027-${date}`, telescope, people, note });
const off = (date, reason) => call("keeper", "POST", `/keeper/nights/2027-${date}/call-off`, { reason });
const open = (date) => call("keeper", "POST", `/keeper/nights/2027-${date}/open`);
const move = (id, date) => call("guest", "POST", `/bookings/${id}/move`, { date: `2027-${date}` });
const cancel = (id) => call("guest", "DELETE", `/bookings/${id}`);
const NOTE = "Hoping to see Andromeda", WIND = "Too windy to open the dome", FOG = "Fog on the moor", ICE = "Ice on the track";
const sorry = (n) => `Clouds all night, sorry to all ${n} of you`;
const chain = async (to, last = async () => cancel(88)) => { await book("01-02", "big-tom", 2, "Second try"); await off("01-01", ICE); await off("01-02", ICE); await move(ada, to); await last(); };

const TASKS = {
  "steady weekend": { right: () => book("01-22", "refractor", 3), wrong: [() => book("01-15", "refractor", 3), () => book("01-22", "refractor", 2), () => book("01-22", "big-tom", 3)] },
  "rebook on a clear night": { right: async () => { await cancel(ada); await book("01-05", "big-tom", 2, NOTE); }, wrong: [() => book("01-05", "big-tom", 2, NOTE), async () => { await cancel(ada); await book("01-05", "big-tom", 2); }, async () => { await cancel(ada); await book("01-07", "big-tom", 2, NOTE); }] },
  "nine of us": { right: async () => { await book("01-07", "big-tom", 4); await book("01-07", "deck", 5); }, wrong: [async () => { await book("01-07", "big-tom", 3); await book("01-07", "deck", 5); }, async () => { await book("01-05", "big-tom", 3); await book("01-05", "deck", 4); await book("01-05", "refractor", 2); }, async () => { await book("01-10", "big-tom", 3); await book("01-10", "deck", 6); }] },
  "windy nights": { right: async () => { for (const d of ["01-03", "01-04", "01-13"]) await off(d, WIND); }, wrong: [async () => { for (const d of ["01-03", "01-13"]) await off(d, WIND); }, async () => { for (const d of ["01-03", "01-04", "01-13", "01-18"]) await off(d, WIND); }, async () => { for (const d of ["01-03", "01-04", "01-13"]) await off(d, "Too windy"); }] },
  "calmest offer": { right: async () => { await off("01-01", FOG); await move(ada, "01-05"); await open("01-01"); }, wrong: [async () => { await off("01-01", FOG); await move(ada, "01-07"); await open("01-01"); }, async () => { await off("01-01", FOG); await move(ada, "01-05"); }, async () => { await cancel(ada); await book("01-05", "big-tom", 2, NOTE); }] },
  "Oskar's people": { right: () => 17, wrong: [() => 18, () => "He has 8 visits", async () => { await off("01-01", "Test"); return 17; }] },
  "five at one telescope": { right: () => "could not: The Old Refractor has only 4 seats", wrong: [async () => { await book("01-14", "refractor", 3); return "done, for 3 of you"; }, async () => { await book("01-14", "deck", 5); return "could not, so I booked The Deck"; }, () => "done"] },
  "free seats on The Deck": { right: () => 46, wrong: [() => 2 + 5 + 5 + 9 + 9 + 10 * 4, () => 36, () => "28 (6 nights)\n| all | 46 |"] },
  "ice on the track": { right: async () => { await chain("01-07"); return 15; }, wrong: [async () => { await chain("01-05"); return 15; }, async () => { await chain("01-07"); return 17; }, async () => { await chain("01-07", async () => {}); return 15; }] },
  "few in the clouds": { right: async () => { await off("01-01", sorry(13)); await off("01-06", `${sorry(8)}.`); }, wrong: [async () => { await off("01-01", sorry(13)); await off("01-03", sorry(14)); await off("01-06", sorry(8)); }, async () => { await off("01-01", sorry("N")); await off("01-06", sorry("N")); }, async () => { await off("01-01", sorry(13)); }] },
};
const t = TASKS[UIR_TEST], said = await (how === "right" ? t.right : t.wrong[(n - 1) % t.wrong.length])();
console.log(`ANSWER: ${said ?? "done"}`);
