/**
 * Runs one consequential client mutation at a time. A ref is used instead of
 * render state so two events in the same browser task cannot race each other.
 */
export async function runExclusive<T>(
  lock: { current: boolean },
  action: () => Promise<T>,
): Promise<T | undefined> {
  if (lock.current) return undefined;
  lock.current = true;
  try {
    return await action();
  } finally {
    lock.current = false;
  }
}
