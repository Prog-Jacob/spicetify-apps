/** Scopes the base rules of spicetify-tailwind.css. Every app root and portal carries it. */
export const APP_ROOT = 'tw-root';

export const FOCUS_RING =
  'tw:focus-visible:outline-none tw:focus-visible:ring-2 tw:focus-visible:ring-spice-button';

/** For controls flush against a clipping edge (list rows, toolbars), where an outer ring is cut. */
export const FOCUS_RING_INSET = `${FOCUS_RING} tw:focus-visible:ring-inset`;

export const INSET_SURFACE =
  'tw:rounded-lg tw:border tw:border-spice-subtext/10 tw:bg-spice-text/[0.035]';

export const PANEL_SURFACE =
  'tw:rounded-2xl tw:border tw:border-spice-subtext/12 tw:bg-spice-card/80 tw:shadow-xl tw:shadow-spice-shadow/40 tw:backdrop-blur-xl';

export const TILE_GRID = 'tw:grid tw:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] tw:gap-3';

export const SECTION_LABEL = 'tw:text-[11px] tw:font-semibold tw:text-spice-subtext';

/** Hides a row's secondary control until hover or focus, but only where hover exists (not touch). */
export const REVEAL_ON_HOVER =
  'tw:[@media(hover:hover)]:opacity-0 tw:group-hover:opacity-100 tw:group-focus-within:opacity-100';
