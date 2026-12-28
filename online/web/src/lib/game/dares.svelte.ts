import type { Dare } from "./dare";
/** the course that waits above the input, by chat */
export const dares = $state<Record<string, Dare | undefined>>({});
