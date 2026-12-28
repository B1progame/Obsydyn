import { describe, expect, it } from "vitest";
import { findOn, sortGames } from "./matchgame";
import type { Pc } from "../extras.svelte";

const pc = (device: string, online: boolean, games: Pc["data"]["games"]): Pc => ({ device, label: device, online, at: 0, data: { name: device, at: 0, allowStart: true, running: null, drives: [], downloads: [], games } });

describe("games on my own PC", () => {
  const pcs = [pc("off", false, [{ id: "steam:620", title: "Portal 2" }]), pc("on", true, [{ id: "native:a", title: "Portal 2", last: 9 }, { id: "epic:Sugar", title: "Rocket League", last: 20 }])];
  it("lists the most recently played first", () => {
    expect(sortGames(pcs).map((g) => g.n)).toEqual(["Rocket League", "Portal 2", "Portal 2"]);
  });
  it("matches by the store id before the name, and the started id is always my own", () => {
    expect(findOn(pcs, { n: "something else", k: "steam", i: "620" })?.game.id).toBe("steam:620");
    expect(findOn(pcs, { n: "portal 2", k: "gog", i: "1" })?.game.id).toBe("native:a");
    expect(findOn(pcs, { n: "Portal", k: "", i: "" })).toBeUndefined();
  });
});
