/** The on-screen controls a player can hold down. */
export const TOUCH_ACTIONS = ["thrust", "left", "right", "fire", "aimLeft", "aimRight", "boost"] as const;
export type TouchAction = (typeof TOUCH_ACTIONS)[number];

/**
 * Tracks which controls are held and by which pointer (finger or mouse button), so the same control
 * can exist on both sidebars and several fingers can press different controls at once.
 * A control counts as held while at least one pointer is holding it.
 */
export class HoldTracker {
  private holds = new Map<number, Set<TouchAction>>();

  constructor(private onChange: () => void = () => {}) {}

  press(action: TouchAction, pointerId: number): void {
    const actions = this.holds.get(pointerId) ?? new Set<TouchAction>();
    if (actions.has(action)) return;
    actions.add(action);
    this.holds.set(pointerId, actions);
    this.onChange();
  }

  /** Releases everything held by this pointer. */
  release(pointerId: number): void {
    if (this.holds.delete(pointerId)) this.onChange();
  }

  clear(): void {
    if (this.holds.size === 0) return;
    this.holds.clear();
    this.onChange();
  }

  isHeld(action: TouchAction): boolean {
    for (const actions of this.holds.values()) if (actions.has(action)) return true;
    return false;
  }
}
