const WEB_MERCATOR_RADIUS = 6378137;
const MAX_MERCATOR_LAT = 85.0511287798066;

export function lngLatToWebMercator(
	lng: number,
	lat: number,
): [number, number] {
	const clampedLat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
	const x = (lng * Math.PI * WEB_MERCATOR_RADIUS) / 180;
	const latRad = (clampedLat * Math.PI) / 180;
	const y =
		Math.log(Math.tan(Math.PI / 4 + latRad / 2)) * WEB_MERCATOR_RADIUS;
	return [x, y];
}

export function boundsToWebMercatorBbox(
	bounds: readonly [number, number, number, number],
): [number, number, number, number] {
	const [west, south, east, north] = bounds;
	const [minX, minY] = lngLatToWebMercator(west, south);
	const [maxX, maxY] = lngLatToWebMercator(east, north);
	return [minX, minY, maxX, maxY];
}

export const SENTINEL_2_WATER_EVALSCRIPT = `//VERSION=3
function setup() {
  return {
    input: ["B03", "B08", "B11", "SCL", "dataMask"],
    output: { bands: 4, sampleType: "UINT8" }
  };
}

function evaluatePixel(sample) {
  if (sample.dataMask === 0) {
    return [0, 0, 0, 0];
  }
  const scl = sample.SCL;
  if (scl === 0 || scl === 1 || scl === 3 || scl === 8 || scl === 9 || scl === 10) {
    return [0, 0, 0, 0];
  }
  const mndwi = (sample.B03 - sample.B11) / (sample.B03 + sample.B11 + 1e-6);
  const ndwi = (sample.B03 - sample.B08) / (sample.B03 + sample.B08 + 1e-6);
  if (scl === 6 || mndwi > 0.15 || ndwi > 0.2) {
    return [2, 132, 199, 225];
  }
  if (mndwi > -0.05 || ndwi > 0.02) {
    return [56, 189, 248, 145];
  }
  return [0, 0, 0, 0];
}`;

export const SENTINEL_1_WATER_EVALSCRIPT = `//VERSION=3
function setup() {
  return {
    input: ["VV", "VH", "dataMask"],
    output: { bands: 4, sampleType: "UINT8" }
  };
}

function evaluatePixel(sample) {
  if (sample.dataMask === 0 || sample.VV <= 0) {
    return [0, 0, 0, 0];
  }
  const vvDb = 10 * Math.log10(sample.VV);
  const vhDb = sample.VH > 0 ? 10 * Math.log10(sample.VH) : -30;
  if (vvDb < -16.5 && vhDb < -22) {
    return [99, 102, 241, 220];
  }
  if (vvDb < -14.0 && vhDb < -19.5) {
    return [167, 139, 250, 140];
  }
  return [0, 0, 0, 0];
}`;
