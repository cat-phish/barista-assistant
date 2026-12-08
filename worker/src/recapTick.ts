// The quarter-hourly recap tick (docs/api/notifications.md §1b, "Recaps"):
// recap notifications, then Your Year in Coffee's freezes and its push
// (docs/api/recaps.md §11c). Each part runs even when one before it threw,
// so a failing recap can't stop 7 December's freezes, or the other way round.
import { processRecapTick, type RecapTickResult } from "./recaps.js";
import { processYearFreeze, processYearInCoffeePush } from "./yearFreeze.js";

const parts = { recaps: processRecapTick, freeze: processYearFreeze, push: processYearInCoffeePush };

export async function runRecapTick(now: Date = new Date(), run: typeof parts = parts): Promise<RecapTickResult> {
  const out = { sent: 0, failed: 0 };
  const attempt = async <T>(label: string, work: () => Promise<T>): Promise<T | null> => {
    try {
      return await work();
    } catch (err) {
      out.failed++;
      console.error(`${label} failed: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  };
  const recaps = await attempt("Recap tick", () => run.recaps(now));
  if (recaps) {
    out.sent += recaps.sent;
    out.failed += recaps.failed;
  }
  const year = await attempt("Year in Coffee freeze", () => run.freeze(now));
  if (year && (year.frozen || year.failed)) console.log(`Year in Coffee: ${year.frozen} frozen${year.failed ? `, ${year.failed} failed` : ""}`);
  const pushed = await attempt("Year in Coffee push", () => run.push(now));
  if (pushed) {
    out.sent += pushed.sent;
    out.failed += pushed.failed;
  }
  return out;
}
