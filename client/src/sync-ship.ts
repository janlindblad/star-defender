import fs from "node:fs";
import { extractShipSvg } from "./ship-extract";

const sheet = new URL("../../assets/ship-concepts.svg", import.meta.url);
const sprite = new URL("../../assets/ship.svg", import.meta.url);

fs.writeFileSync(sprite, extractShipSvg(fs.readFileSync(sheet, "utf8")));
console.log("Updated assets/ship.svg from assets/ship-concepts.svg");
