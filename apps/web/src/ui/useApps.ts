import type { AppList } from '@lamplight/schema';
import { useEffect, useState } from 'react';
import { api } from '../api.ts';

/** The ports with a page. Asked again when containers come and go, and shortly while ports are being tried. */
export function useApps(what: string): { list?: AppList; failed: boolean } {
  const [list, setList] = useState<AppList>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let timer: number | undefined;
    let over = false;
    const ask = () => api.apps().then((next) => {
      if (over) return;
      setList(next);
      setFailed(false);
      if (next.checking) timer = window.setTimeout(ask, 1200);
    }, () => { if (!over) { setFailed(true); timer = window.setTimeout(ask, 5000); } });
    void ask();
    return () => { over = true; clearTimeout(timer); };
  }, [what]);
  return { list, failed };
}
