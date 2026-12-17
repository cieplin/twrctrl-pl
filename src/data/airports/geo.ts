export type Hemisphere = 'N' | 'S' | 'E' | 'W';

export function dmsToDeg(
  deg: number,
  min: number,
  sec: number,
  hemi: Hemisphere = 'N'
): number {
  const val = Math.abs(deg) + min / 60 + sec / 3600;
  return hemi === 'S' || hemi === 'W' ? -val : val;
}

export function parseDms(dms: string): number {
  const trimmed = dms.trim().toUpperCase();
  const match = trimmed.match(
    /^([+-]?\d+(?:\.\d+)?)\s*[°\s]\s*(\d+(?:\.\d+)?)\s*['′\s]\s*(\d+(?:\.\d+)?)\s*(?:["″]?\s*([NSEW]))?$/
  );
  if (!match) {
    const num = Number(trimmed);
    if (Number.isFinite(num)) return num;
    throw new Error(`Invalid DMS coordinate: "${dms}"`);
  }
  const d = Number(match[1]);
  const m = Number(match[2]);
  const s = Number(match[3]);
  const h = (match[4] as Hemisphere | undefined) ?? (d < 0 ? 'S' : 'N');
  return dmsToDeg(d, m, s, h);
}

export type Wgs84Projector = (
  latDmsOrDeg: string | number,
  lonDmsOrDeg: string | number
) => [number, number];

/**
 * Projects WGS-84 coordinates into local ENU meters (+X East, +Y North)
 * centered at the Airport Reference Point (ARP).
 */
export function createProjector(arpLatDeg: number, arpLonDeg: number): Wgs84Projector {
  const latRad = (arpLatDeg * Math.PI) / 180;
  const mPerDegLat =
    111132.954 - 559.822 * Math.cos(2 * latRad) + 1.175 * Math.cos(4 * latRad);
  const mPerDegLon =
    ((Math.PI / 180) * 6378137 * Math.cos(latRad)) /
    Math.sqrt(1 - 0.00669437999014 * Math.sin(latRad) ** 2);

  return (latDmsOrDeg: string | number, lonDmsOrDeg: string | number): [number, number] => {
    const lat = typeof latDmsOrDeg === 'number' ? latDmsOrDeg : parseDms(latDmsOrDeg);
    const lon = typeof lonDmsOrDeg === 'number' ? lonDmsOrDeg : parseDms(lonDmsOrDeg);
    const x = Math.round((lon - arpLonDeg) * mPerDegLon * 10) / 10;
    const y = Math.round((lat - arpLatDeg) * mPerDegLat * 10) / 10;
    return [x, y];
  };
}

export function lerp2D(
  a: [number, number],
  b: [number, number],
  t: number
): [number, number] {
  return [
    Math.round((a[0] + (b[0] - a[0]) * t) * 10) / 10,
    Math.round((a[1] + (b[1] - a[1]) * t) * 10) / 10,
  ];
}

export function offsetAlongHeading(
  pt: [number, number],
  headingDeg: number,
  distM: number
): [number, number] {
  const rad = (headingDeg * Math.PI) / 180;
  return [
    Math.round((pt[0] + Math.sin(rad) * distM) * 10) / 10,
    Math.round((pt[1] + Math.cos(rad) * distM) * 10) / 10,
  ];
}

export function lineIntersection2D(
  p1: [number, number],
  p2: [number, number],
  p3: [number, number],
  p4: [number, number]
): [number, number] | null {
  const a1 = p2[1] - p1[1];
  const b1 = p1[0] - p2[0];
  const c1 = a1 * p1[0] + b1 * p1[1];

  const a2 = p4[1] - p3[1];
  const b2 = p3[0] - p4[0];
  const c2 = a2 * p3[0] + b2 * p3[1];

  const det = a1 * b2 - a2 * b1;
  if (Math.abs(det) < 1e-6) return null;

  const x = (b2 * c1 - b1 * c2) / det;
  const y = (a1 * c2 - a2 * c1) / det;
  return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
}

export function projectPointOntoSegment(
  pt: [number, number],
  a: [number, number],
  b: [number, number]
): { point: [number, number]; t: number; dist: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) {
    return {
      point: [a[0], a[1]],
      t: 0,
      dist: Math.hypot(pt[0] - a[0], pt[1] - a[1]),
    };
  }
  const rawT = ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / lenSq;
  const t = Math.max(0, Math.min(1, rawT));
  const px = Math.round((a[0] + dx * t) * 10) / 10;
  const py = Math.round((a[1] + dy * t) * 10) / 10;
  return {
    point: [px, py],
    t,
    dist: Math.hypot(pt[0] - px, pt[1] - py),
  };
}
