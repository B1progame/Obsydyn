import { describe, expect, it } from "vitest";
import { GAME_NAME, gameOf, parseGame, readExtras, wire } from "../media/payload";

describe("a game on my PC in a message", () => {
  it("travels as exactly name, kind and id", () => {
    const sent = wire("Portal 2. Playing too?", { pg: { n: "Portal 2", k: "steam", i: "620", exe: "C:/x.exe" } as never, nc: true }, { to: "a" });
    expect(sent).toMatchObject({ pg: { n: "Portal 2", k: "steam", i: "620" }, nc: 1 });
    expect(Object.keys((sent as { pg: object }).pg)).toEqual(["n", "k", "i"]);
    expect(readExtras(sent, 0)).toEqual({ pg: { n: "Portal 2", k: "steam", i: "620" }, nc: true });
  });
  it("keeps nothing else a stranger puts in", () => {
    expect(parseGame({ n: "A", k: "steam", i: "1", url: "https://x", cmd: "del", path: "C:/" })).toEqual({ n: "A", k: "steam", i: "1" });
  });
  it("drops what does not check out", () => {
    for (const bad of [null, 7, "x", [], {}, { n: 5 }, { n: "" }, { n: "\u202e\u0000" }, { n: "a".repeat(401) },
      { n: "A", k: "exe", i: "1" }, { n: "A", k: "__proto__", i: "1" }, { n: "A", k: "steam", i: "1 -applaunch" }, { n: "A", k: "steam", i: 620 },
      { n: "A", k: "epic", i: "../x" }, { n: "A", k: "epic", i: "com.epic://run" }, { n: "A", k: "gog", i: "a" }, { n: "A", k: "steam" }]) expect(parseGame(bad)).toBeUndefined();
  });
  it("cuts a long name and takes the unseen signs out", () => {
    expect(parseGame({ n: "a\u202eb\nc" + "d".repeat(200), k: "" })!.n).toBe("abc" + "d".repeat(GAME_NAME - 3));
  });
  it("never lets an id of another source leave: it can hold a file name", () => {
    expect(gameOf("native:C:\\Users\\me\\game.exe", "Mine")).toEqual({ n: "Mine", k: "", i: "" });
    expect(gameOf("epic:Sugar", "Rocket League")).toEqual({ n: "Rocket League", k: "epic", i: "Sugar" });
  });
});
