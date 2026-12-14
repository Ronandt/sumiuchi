import { useCallback, useLayoutEffect, useRef } from 'react';

//same identity every render but always runs the latest closure, so memo'd children can skip renders
export function useStableHandler<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const ref = useRef(fn);
  useLayoutEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args: A) => ref.current(...args), []);
}
