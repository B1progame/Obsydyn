// Timed wake-ups kept in a person's own Hub (Durable Object storage and its alarm): the daily cron is far too
// coarse for "half an hour before". Only an id and a time are kept here.
type Storage = Pick<DurableObjectStorage, "get" | "put" | "delete" | "list" | "getAlarm" | "setAlarm">;

const PREFIX = "rem:";
const MAX = 60;

/** `at` 0 or in the past removes the reminder. */
export async function setReminder(storage: Storage, id: string, at: number, now = Date.now()): Promise<void> {
  if (!(at > now)) { await storage.delete(PREFIX + id); return; }
  const have = await storage.list<number>({ prefix: PREFIX });
  if (!have.has(PREFIX + id) && have.size >= MAX) return;
  await storage.put(PREFIX + id, at);
  const next = await storage.getAlarm();
  if (!next || next > at) await storage.setAlarm(at);
}

/** Fires what is due, once. Returns the earliest time still waiting, or 0. */
export async function runReminders(storage: Storage, fire: (id: string) => Promise<void>, now = Date.now()): Promise<number> {
  let next = 0;
  for (const [key, at] of await storage.list<number>({ prefix: PREFIX })) {
    if (at > now) { next = next ? Math.min(next, at) : at; continue; }
    await storage.delete(key);
    try { await fire(key.slice(PREFIX.length)); } catch (e) { console.error("reminder", e instanceof Error ? e.message : "failed"); }
  }
  return next;
}
