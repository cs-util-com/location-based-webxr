/**
 * Runs a part's clean-up without letting it free an object that was only lent
 * to it.
 *
 * @see spare-dispose.ts.md
 */
export function spareDispose(
  lent: { dispose: () => void },
  cleanUp: () => void,
): void {
  const own = Object.getOwnPropertyDescriptor(lent, "dispose");
  lent.dispose = () => undefined;
  try {
    cleanUp();
  } finally {
    if (own === undefined) Reflect.deleteProperty(lent, "dispose");
    else Object.defineProperty(lent, "dispose", own);
  }
}
