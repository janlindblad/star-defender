export const TEAM_COLORS = {
  red: "#ff5b5b",
  orange: "#ff9f43",
  yellow: "#ffe45c",
  green: "#4fffa0",
  cyan: "#45e5ef",
  blue: "#5b9dff",
  purple: "#bd83ff",
  pink: "#ff79c6",
} as const;

export type TeamColor = keyof typeof TEAM_COLORS;
export const DEFAULT_TEAM: TeamColor = "green";

export function isTeamColor(value: unknown): value is TeamColor {
  return typeof value === "string" && Object.hasOwn(TEAM_COLORS, value);
}
