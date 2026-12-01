// Wait until a time window in Maldives time (UTC+5) has opened, with enough of it left to work in.
//
//   node waitwindow.mjs <start HH:MM> <end HH:MM> <minutes that must remain>
//
// For production slices whose brief allows only the quiet hours. Prints one line every ten
// minutes while it waits. Exit 0 inside the window; 2 after 26 hours (it never got in).
import { emit, sleep } from "./lib.mjs";

const [startText, endText, minText] = process.argv.slice(2);
const toMinutes = (text) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text ?? "");
  if (!m) return Number.NaN;
  return Number(m[1]) * 60 + Number(m[2]);
};
const start = toMinutes(startText);
const end = toMinutes(endText);
const need = Number(minText ?? "0");
if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(need)) {
  console.error("usage: node waitwindow.mjs <start HH:MM> <end HH:MM> <minutes that must remain>");
  process.exit(2);
}

const CLOCK = new Intl.DateTimeFormat("en-GB", { timeZone: "Indian/Maldives", hour: "2-digit", minute: "2-digit", hour12: false });
const clock = (now) => CLOCK.format(now);

/** Minutes past midnight in Maldives, for a Date. */
function mvtMinutes(now) {
  const parts = Object.fromEntries(CLOCK.formatToParts(now).map((p) => [p.type, p.value]));
  return (Number(parts.hour) % 24) * 60 + Number(parts.minute);
}

const waitFrom = Date.now();
for (;;) {
  const now = new Date();
  const m = mvtMinutes(now);
  const inside = start < end ? m >= start && m < end : m >= start || m < end; // a window may cross midnight
  // Minutes until the window closes (the slice must also finish inside it).
  const left = inside ? (end - m + 1440) % 1440 : 0;
  if (inside && left >= need) {
    emit({ ok: true, waitedMinutes: Math.round((Date.now() - waitFrom) / 60_000), now: clock(now), window: [startText, endText] });
    process.exit(0);
  }
  if (Date.now() - waitFrom > 26 * 60 * 60_000) {
    emit({ ok: false, reason: "not inside the window after 26 hours", now: clock(now) });
    process.exit(2);
  }
  console.log(`waiting for the ${startText}-${endText} MVT window (now ${clock(now)} MVT, ${need} minutes must remain)`);
  await sleep(10 * 60_000);
}
