import fs from "node:fs";
import { extractShipSvgs } from "./ship-extract";

const sheet = new URL("../../assets/ship-concepts.svg", import.meta.url);
const sprite = new URL("../../assets/ship.svg", import.meta.url);
const turretDirectory = new URL("../../assets/turrets/", import.meta.url);

const extracted = extractShipSvgs(fs.readFileSync(sheet, "utf8"));
fs.writeFileSync(sprite, extracted.ship);
fs.mkdirSync(turretDirectory, { recursive: true });
for (const [id, turret] of Object.entries(extracted.turrets)) {
  fs.writeFileSync(new URL(`${id}.svg`, turretDirectory), turret.svg);
}
console.log("Updated assets/ship.svg and assets/turrets/*.svg from assets/ship-concepts.svg");
