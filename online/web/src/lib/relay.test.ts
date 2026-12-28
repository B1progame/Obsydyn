import { describe, expect, it } from "vitest";
import { addBytes, perLease, readStats } from "./relay";

const pair = (id: string, local: string, remote: string, bytes: number, nominated = true) =>
  ({ id, type: "candidate-pair", localCandidateId: local, remoteCandidateId: remote, bytesSent: bytes, bytesReceived: bytes, nominated, state: "succeeded" });
const cand = (id: string, candidateType: string) => ({ id, candidateType, type: "local-candidate" });

describe("relay figures", () => {
  it("counts only paths over one's own relay, and sees a relay at either end", () => {
    const mine = readStats([cand("l", "relay"), cand("r", "host"), pair("p", "l", "r", 10)]);
    expect(mine).toEqual({ paths: [["p", 20]], relayed: true });
    const theirs = readStats([cand("l", "srflx"), cand("r", "relay"), pair("p", "l", "r", 10)]);
    expect(theirs).toEqual({ paths: [], relayed: true });
    expect(readStats([cand("l", "host"), cand("r", "host"), pair("p", "l", "r", 10)]).relayed).toBe(false);
  });

  it("sums growth over paths and never counts backwards", () => {
    const s = { bytes: 0, seen: new Map<string, number>() };
    addBytes(s, [["a", 100]]);
    addBytes(s, [["a", 150], ["b", 40]]);
    addBytes(s, [["a", 10]]);
    expect(s.bytes).toBe(190);
  });

  it("splits the bytes between renewals", () => {
    expect(perLease([{ id: "x", from: 0 }, { id: "y", from: 70 }], 100)).toEqual([{ id: "x", bytes: 70 }, { id: "y", bytes: 30 }]);
  });
});
