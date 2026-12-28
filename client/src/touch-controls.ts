import { WEAPON_DEFINITIONS, WEAPON_SLOTS, type WeaponType } from "@star-defender/shared";
import type { HoldTracker, TouchAction } from "./hold-tracker";

interface ControlSpec {
  action: TouchAction;
  label: string;
  title: string;
}

const CONTROLS: ControlSpec[] = [
  { action: "aimLeft", label: "⟲", title: "Rotate turrets or steer missile left (Z / J)" },
  { action: "thrust", label: "▲", title: "Thrust (W / ↑)" },
  { action: "aimRight", label: "⟳", title: "Rotate turrets or steer missile right (X / K)" },
  { action: "left", label: "◀", title: "Turn left (A / ←)" },
  { action: "fire", label: "FIRE", title: "Fire (Space)" },
  { action: "right", label: "▶", title: "Turn right (D / →)" },
  { action: "boost", label: "BOOST", title: "Boost (Shift)" },
];

/**
 * Fills each container with the on-screen flight controls (the same set on every sidebar).
 * Buttons are hold-to-activate: they stay active while a finger (or the mouse) is down on them,
 * and release when it lifts, is cancelled, or the pointer capture is lost.
 */
export function mountTouchControls(
  containers: Iterable<HTMLElement>,
  holds: HoldTracker,
  onChange: () => void,
  onWeapon: (weapon: WeaponType) => void,
): { weapon: WeaponType; button: HTMLButtonElement }[] {
  const weaponButtons: { weapon: WeaponType; button: HTMLButtonElement }[] = [];
  for (const container of containers) {
    container.classList.add("touch-controls");
    for (const spec of CONTROLS) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `touch-button touch-${spec.action}`;
      button.dataset.action = spec.action;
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
    for (const [index, weapon] of WEAPON_SLOTS.entries()) {
      const { label, description } = WEAPON_DEFINITIONS[weapon];
      const button = document.createElement("button");
      button.type = "button";
      button.className = "touch-button touch-weapon";
      button.append(String(index + 1), document.createElement("br"), label);
      button.title = description;
      button.setAttribute("aria-pressed", "false");
      button.disabled = true;
      button.addEventListener("click", (event) => {
        if (event.detail > 0) button.blur();
        onWeapon(weapon);
      });
      container.append(button);
      weaponButtons.push({ weapon, button });
    }
  }
  return weaponButtons;
}

/** Highlights the buttons whose action is currently held. */
export function showHeldControls(holds: HoldTracker): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>(".touch-button[data-action]")) {
    button.classList.toggle("active", holds.isHeld(button.dataset.action as TouchAction));
  }
}
