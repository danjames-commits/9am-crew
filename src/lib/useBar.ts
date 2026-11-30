'use client';
import { useCallback, useEffect, useState } from 'react';
import { BARS } from './plates';

const KEY = 'bar-weight';
const EVENT = 'bar-weight-change';

function saved(): number | null {
  try {
    const b = Number(localStorage.getItem(KEY));
    return BARS.includes(b as (typeof BARS)[number]) ? b : null;
  } catch {
    return null;
  }
}

/**
 * The bar this member uses (45, 35 or 15 lb), remembered on this device. Every lift card
 * on the page shares it, so picking a bar on one block changes the blocks that carry on from it.
 */
export function useBar(): [number, (b: number) => void] {
  const [bar, setBarState] = useState<number>(45);
  useEffect(() => {
    const sync = () => {
      const b = saved();
      if (b != null) setBarState(b);
    };
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const setBar = useCallback((b: number) => {
    setBarState(b);
    try {
      localStorage.setItem(KEY, String(b));
    } catch {}
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [bar, setBar];
}
