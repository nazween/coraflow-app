/**
 * A small first-in, first-out lock for read-then-write work on one stored value (a list that several callers
 * add to). Tasks run one after the other; a task that throws does not stop the ones behind it.
 */
export function createLock(): <T>(task: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return function run<T>(task: () => Promise<T>): Promise<T> {
    const result = tail.then(task);
    tail = result.catch(() => undefined);
    return result;
  };
}
