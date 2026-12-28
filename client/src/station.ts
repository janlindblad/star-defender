export function unlitStationSvg(svg: string): string {
  return svg.replace("</defs>", '<style>.station-light { display: none; }</style></defs>');
}

export function stationLightsOn(powered: boolean | undefined): boolean {
  return powered !== false;
}
