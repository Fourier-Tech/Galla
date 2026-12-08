let lastLocalMutationAt = 0;

/**
 * Records that the current browser tab performed a data mutation and updated
 * its local React state directly, preventing Pusher `data_updated` echoes from
 * triggering redundant `router.refresh()` full-page reloads.
 */
export function markLocalMutation() {
  lastLocalMutationAt = Date.now();
}

export function isRecentLocalMutation(windowMs = 6000): boolean {
  return Date.now() - lastLocalMutationAt < windowMs;
}
