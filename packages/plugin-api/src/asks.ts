// What a plugin's `asks` and `contributes.requests` look like to the person and to a grant.
// Kept apart from manifest.ts (the validator) so the app's dialog, the Plugins pane and the
// grant store say them the same way. Pure TypeScript with erasable syntax, like the manifest.
import type { AskEntry, RequestContribution } from "./manifest.ts";

/** One ask as a grant records it: the other plugin's id and the request's id (neither holds a colon). */
export const askKey = (a: AskEntry): string => `${a.plugin}:${a.request}`;

/** One ask in the words the enable dialog shows. */
export const describeAsk = (a: AskEntry): string => `Ask ${a.plugin}: ${a.request}`;

/** One request a plugin answers, in the words the enable dialog shows. */
export const describeRequest = (r: RequestContribution): string => `Answer: ${r.title}`;

/** Everything under "Work with other plugins": each ask, then each request the plugin answers. */
export function pluginsItems(m: { asks: AskEntry[]; contributes: { requests: RequestContribution[] } }): string[] {
  return [...m.asks.map(describeAsk), ...m.contributes.requests.map(describeRequest)];
}
