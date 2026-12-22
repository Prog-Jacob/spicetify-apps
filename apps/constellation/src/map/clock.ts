/** Seconds: the clock that birth and cover fade times are kept on. */
export const clock = (): number => performance.now() / 1000;
export const BIRTH_S = 0.52;
export const COVER_FADE_S = 0.18;
