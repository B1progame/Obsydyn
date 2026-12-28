import { app, setDraft } from "../state.svelte";
import { goHash, hashNow } from "../route.svelte";
import { i18n, t } from "../i18n.svelte";
import { dares } from "./dares.svelte";
import { dareWords, isDare, type DareGame } from "./dare";

export const gameName = (g: DareGame) => (g === "jet" ? "Redline" : g === "pendel" ? t("pendel.name") : g === "orbit" ? "Orbit" : "Flow");

/** Opens the chat with a friend, with the words and the course ready. Sending stays with the person. */
export function challenge(friend: string, game: DareGame, points: number | string, seed?: number) {
  const now = app.drafts[friend] ?? "";
  dares[friend] = { game, seed: seed ? String(seed) : "" };
  // what somebody typed stays; the words of an earlier run give way to the new score
  if (!now.trim() || isDare(now)) setDraft(friend, dareWords(i18n.lang, gameName(game), points));
  goHash("#/chats/" + friend);
  let tries = 0;
  const focus = () => {
    const box = document.querySelector<HTMLTextAreaElement>(".composer textarea");
    if (box) box.focus();
    else if (++tries < 40 && hashNow() === "#/chats/" + friend) setTimeout(focus, 100);
  };
  setTimeout(focus, 100);
}
