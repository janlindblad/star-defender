import { TEAM_COLORS, WORLD_WIDTH, wrapDelta, type EnergyCoreState, type ShipState } from "@star-defender/shared";
import { interpolatePosition } from "./interpolation";

export function interpolateCore(previous: EnergyCoreState | undefined, core: EnergyCoreState, alpha: number, size = WORLD_WIDTH): EnergyCoreState {
  if (!previous || previous.storedAt !== core.storedAt) return core;
  return { ...core, pos: interpolatePosition(previous.pos, core.pos, alpha, size) };
}

export function drawCore(
  ctx: CanvasRenderingContext2D,
  core: EnergyCoreState,
  ships: ShipState[],
  camX: number,
  camY: number,
  time: number,
  size = WORLD_WIDTH,
): void {
  const x = wrapDelta(core.pos.x - camX, size);
  const y = wrapDelta(core.pos.y - camY, size);
  const carrier = ships.find((ship) => ship.id === core.carrierId && ship.hp > 0);
  const color = TEAM_COLORS[core.team];
  ctx.save();
  if (carrier) {
    const dx = wrapDelta(carrier.pos.x - core.pos.x, size);
    const dy = wrapDelta(carrier.pos.y - core.pos.y, size);
    const length = Math.hypot(dx, dy) || 1;
    const offsetX = -dy / length * 5;
    const offsetY = dx / length * 5;
    ctx.beginPath();
    ctx.moveTo(x + offsetX, y + offsetY);
    ctx.lineTo(x + dx + offsetX, y + dy + offsetY);
    ctx.moveTo(x - offsetX, y - offsetY);
    ctx.lineTo(x + dx - offsetX, y + dy - offsetY);
    ctx.lineWidth = 3;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  const pulse = 1 + 0.12 * Math.sin(time / 300);
  ctx.translate(x, y);
  ctx.shadowColor = color;
  ctx.shadowBlur = 20 * pulse;
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.35;
  ctx.beginPath();
  ctx.arc(0, 0, 24 * pulse, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.lineWidth = 3;
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.arc(0, 0, 16 * pulse, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(0, 0, 9 * pulse, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function canInteractWithCore(options: {
  playing: boolean;
  overlayOpen: boolean;
  repeat: boolean;
  modified: boolean;
  editable: boolean;
}): boolean {
  return options.playing && !options.overlayOpen && !options.repeat && !options.modified && !options.editable;
}

export function respawnMessage(powered: boolean | undefined, countdown: number | undefined): string {
  if (powered === false) return "Respawn unavailable: your base is unpowered";
  return countdown && countdown > 0 ? `Respawning in ${countdown} s` : "Waiting for a clear spawn at your base";
}
