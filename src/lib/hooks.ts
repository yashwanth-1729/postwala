"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

const never = () => () => {};

/** False on the server and while the page wakes up, true afterwards. */
export const useHydrated = (): boolean => useSyncExternalStore(never, () => true, () => false);

/** The time now, renewed every `ms`. */
export function useNow(ms: number): number {
  const [now, setNow] = useState(() => (typeof window === "undefined" ? 0 : Date.now()));
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}
