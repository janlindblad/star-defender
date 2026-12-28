import type { HoldTracker, TouchAction } from "./hold-tracker";

interface ControlSpec {
  action: TouchAction;
  label: string;
  title: string;
  /** Layout slot, so both sidebars look the same. */
  area: string;
}

const CONTROLS: ControlSpec[] = [
  { action: "aimLeft", label: "⟲", title: "Rotate turrets or steer missile left (Z / J)", area: "al" },
  { action: "thrust", label: "▲", title: "Thrust (W / ↑)", area: "th" },
  { action: "aimRight", label: "⟳", title: "Rotate turrets or steer missile right (X / K)", area: "ar" },
  { action: "left", label: "◀", title: "Turn left (A / ←)", area: "tl" },
  { action: "fire", label: "FIRE", title: "Fire (Space)", area: "fi" },
  { action: "right", label: "▶", title: "Turn right (D / →)", area: "tr" },
  { action: "boost", label: "BOOST", title: "Boost (S / ↓)", area: "bo" },
];

/**
 * Fills each container with the on-screen flight controls (the same set on every sidebar).
 * Buttons are hold-to-activate: they stay active while a finger (or the mouse) is down on them,
 * and release when it lifts, is cancelled, or the pointer capture is lost.
 */
export function mountTouchControls(containers: Iterable<HTMLElement>, holds: HoldTracker, onChange: () => void): void {
  for (const container of containers) {
    container.classList.add("touch-controls");
    for (const spec of CONTROLS) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `touch-button touch-${spec.action}`;
      button.dataset.action = spec.action;
      button.style.gridArea = spec.area;
      button.textContent = spec.label;
      button.title = spec.title;
      button.setAttribute("aria-label", spec.title);
      button.tabIndex = -1;

      button.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        try {
          button.setPointerCapture(e.pointerId);
        } catch {
          // Some synthetic pointers cannot be captured; the press still counts until pointerup/cancel.
        }
        holds.press(spec.action, e.pointerId);
        onChange();
      });
      const release = (e: PointerEvent) => {
        holds.release(e.pointerId);
        onChange();
      };
      button.addEventListener("pointerup", release);
      button.addEventListener("pointercancel", release);
      button.addEventListener("lostpointercapture", release);
      // Keep a long press from opening the context menu or selecting text on touch devices.
      button.addEventListener("contextmenu", (e) => e.preventDefault());
      container.append(button);
    }
  }
}

/** Highlights the buttons whose action is currently held. */
export function showHeldControls(holds: HoldTracker): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>(".touch-button")) {
    button.classList.toggle("active", holds.isHeld(button.dataset.action as TouchAction));
  }
}
