export type LayoutName = "sidebars" | "strip" | "footer";

/**
 * Fixed sizes, in CSS pixels, that the page layouts are built from. They are handed to the stylesheet as
 * custom properties so that the code choosing a layout and the CSS drawing it always agree.
 */
export const LAYOUT_SIZES = {
  /** Narrowest a sidebar (info above its control cluster) may be. */
  sidebar: 190,
  /** Height of a panel holding one control cluster. */
  controls: 200,
  /** Height of the row holding the pilot and ship info panels when they are not in a sidebar. */
  info: 240,
  /** Narrowest an info panel may be in the bottom strip. */
  infoWidth: 160,
  /** Least height the compact footer (pilot info beside one control cluster) needs under the game view. */
  footer: 150,
  /** Never shrink the game view below this. */
  minGame: 120,
} as const;

export interface LayoutChoice {
  layout: LayoutName;
  /** Side length of the square game view. */
  side: number;
}

/**
 * Picks the arrangement that gives the largest square game view for a window of this size:
 *
 * - sidebars: game view in the middle, info and controls in a left and a right sidebar (wide windows);
 * - strip: game view on top, a bottom strip with a control cluster in each corner and the info between them
 *   (near-square windows);
 * - footer: game view on top; below it one compact row with the pilot info beside a single control cluster. The ship
 *   info is not shown there but opens on top of everything from a button (phones, and any window where it wins).
 *
 * The largest game view always wins. Ties go to sidebars, then strip, then footer.
 */
export function chooseLayout(width: number, height: number): LayoutChoice {
  const { sidebar, controls, info, infoWidth, footer, minGame } = LAYOUT_SIZES;
  const candidates: LayoutChoice[] = [{ layout: "sidebars", side: Math.min(height, width - 2 * sidebar) }];
  if (width >= 2 * sidebar + 2 * infoWidth) {
    candidates.push({ layout: "strip", side: Math.min(width, height - Math.max(info, controls)) });
  }
  candidates.push({ layout: "footer", side: Math.min(width, height - footer) });

  let best = candidates[0];
  for (const candidate of candidates) if (candidate.side > best.side) best = candidate;
  return { layout: best.layout, side: Math.max(minGame, Math.floor(best.side)) };
}

/** Applies the best layout for the current window to the page container, and keeps it up to date. */
export function watchLayout(app: HTMLElement, onChange?: (choice: LayoutChoice) => void): void {
  const style = app.style;
  style.setProperty("--sidebar-w", `${LAYOUT_SIZES.sidebar}px`);
  style.setProperty("--controls-h", `${LAYOUT_SIZES.controls}px`);
  style.setProperty("--info-h", `${LAYOUT_SIZES.info}px`);
  const apply = () => {
    const choice = chooseLayout(window.innerWidth, window.innerHeight);
    app.dataset.layout = choice.layout;
    style.setProperty("--side", `${choice.side}px`);
    onChange?.(choice);
  };
  window.addEventListener("resize", apply);
  window.addEventListener("orientationchange", apply);
  apply();
}
