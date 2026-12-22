import { useState } from 'react';

/** `value`, or the last one from before `hold` came on. */
export const useHeld = <T>(value: T, hold: boolean): T => {
  const [held, setHeld] = useState(value);
  if (!hold && held !== value) setHeld(value);
  return hold ? held : value;
};
