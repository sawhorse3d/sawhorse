// A long note as its first sentence, the rest folded under "Why?" (word for word: the text itself
// is never changed, only where it is shown).

/** A text as its first sentence and the rest (empty when it is one sentence). A sentence ends
 * at . ! or ? and a space before a capital letter or a quote, so 0.2756 in and 1/4 in do not split it. */
export function firstSentence(text: string): [string, string] {
  const at = text.search(/[.!?]["')]?\s+(?=["A-Z])/);
  if (at < 0) return [text, ""];
  const end = text.indexOf(" ", at);
  return [text.slice(0, end), text.slice(end + 1)];
}

/** The first sentence of `text` (then `after`, a short closing line that stays in view), the rest under Why?.
 * `testid` is on a wrapper holding both, so a reader of its text sees the whole note. */
export function FoldedNote({ text, after, testid }: { text: string; after?: string; testid?: string }) {
  const [first, rest] = firstSentence(text);
  return (
    <div data-testid={testid}>
      <p className="note">{after ? `${first} ${after}` : first}</p>
      {rest ? (
        <details>
          <summary>Why?</summary>
          <p className="note">{rest}</p>
        </details>
      ) : null}
    </div>
  );
}
