import { useCallback, useEffect, useState } from 'react';

/** Asks again every `ms`, and at once when the question changes. */
export function usePoll<T>(ask: () => Promise<T>, key: string, ms: number) {
  const [data, setData] = useState<T>();
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let current = true;
    const load = () => ask().then((d) => { if (current) { setData(d); setFailed(false); } }, () => current && setFailed(true));
    void load();
    const timer = setInterval(load, ms);
    return () => { current = false; clearInterval(timer); };
    // `ask` is a new function on every render; `key` says when it asks something else.
  }, [key, ms, again]);
  return { data, failed, reload: useCallback(() => setAgain((n) => n + 1), []) };
}
