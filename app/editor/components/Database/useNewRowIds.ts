import * as React from "react";

/** How long a row counts as new, a little longer than it takes to fade in. */
const newDuration = 400;

/** Shared, so that a block without new rows gives the same set each time. */
const none: ReadonlySet<string> = new Set();

/**
 * Tell which rows of a database block were added while it is shown, so that
 * only those fade in. The rows that the block loads with are not new, and
 * neither are rows that a filter, a sort or another view brings back.
 *
 * @param ids the ids of all rows of the block, before the view filters them.
 * @param isLoaded whether the block has loaded its rows.
 * @returns the ids of the rows that were added a moment ago.
 */
export function useNewRowIds(
  ids: string[],
  isLoaded: boolean
): ReadonlySet<string> {
  const [known, setKnown] = React.useState<ReadonlySet<string>>(none);
  const [fresh, setFresh] = React.useState<ReadonlySet<string>>(none);
  const added = ids.filter((id) => !known.has(id));

  if (added.length) {
    setKnown(new Set([...known, ...added]));

    if (isLoaded) {
      setFresh(new Set([...fresh, ...added]));
    }
  }

  React.useEffect(() => {
    if (!fresh.size) {
      return;
    }
    const timeout = setTimeout(() => setFresh(none), newDuration);
    return () => clearTimeout(timeout);
  }, [fresh]);

  return fresh;
}
