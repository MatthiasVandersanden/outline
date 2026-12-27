/** The side of a map tile in pixels. */
export const tileSize = 256;

/** The zoom levels that the map view offers. */
export const minZoom = 1;
export const maxZoom = 18;

/** A place as degrees of latitude and longitude. */
export interface Coordinates {
  /** The latitude in degrees. */
  lat: number;
  /** The longitude in degrees. */
  lng: number;
}

/** A position on the map of the whole world at one zoom level, in pixels. */
export interface WorldPoint {
  /** The distance from the left edge of the world. */
  x: number;
  /** The distance from the top edge of the world. */
  y: number;
}

// Web Mercator has no poles: the map ends at about 85 degrees.
const maxLatitude = 85.0511;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

/**
 * Project a place to the map of the world at a zoom level (Web Mercator).
 *
 * @param coordinates the place.
 * @param zoom the zoom level.
 * @returns the position in pixels.
 */
export function project(coordinates: Coordinates, zoom: number): WorldPoint {
  const size = tileSize * 2 ** zoom;
  const lat = clamp(coordinates.lat, -maxLatitude, maxLatitude);
  const sin = Math.sin((lat * Math.PI) / 180);

  return {
    x: ((coordinates.lng + 180) / 360) * size,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size,
  };
}

/**
 * Find the place at a position on the map of the world at a zoom level.
 *
 * @param point the position in pixels.
 * @param zoom the zoom level.
 * @returns the place.
 */
export function unproject(point: WorldPoint, zoom: number): Coordinates {
  const size = tileSize * 2 ** zoom;
  const n = Math.PI * (1 - (2 * point.y) / size);

  return {
    lat: clamp(
      (Math.atan(Math.sinh(n)) * 180) / Math.PI,
      -maxLatitude,
      maxLatitude
    ),
    lng: clamp((point.x / size) * 360 - 180, -180, 180),
  };
}

/**
 * Choose the center and the zoom level that show all places.
 *
 * @param places the places to show.
 * @param width the width of the map in pixels.
 * @param height the height of the map in pixels.
 * @returns the center and the zoom level. Without places, the whole world.
 */
export function fitPlaces(
  places: Coordinates[],
  width: number,
  height: number
): { center: Coordinates; zoom: number } {
  if (!places.length) {
    return { center: { lat: 20, lng: 0 }, zoom: minZoom };
  }

  const lats = places.map((place) => place.lat);
  const lngs = places.map((place) => place.lng);
  const north = Math.max(...lats);
  const south = Math.min(...lats);
  const east = Math.max(...lngs);
  const west = Math.min(...lngs);

  // Leave room for the pins at the edges. One place gets a town-sized view.
  const padding = 48;
  let zoom = places.length === 1 ? 12 : maxZoom - 2;
  for (; zoom > minZoom; zoom--) {
    const topLeft = project({ lat: north, lng: west }, zoom);
    const bottomRight = project({ lat: south, lng: east }, zoom);
    if (
      bottomRight.x - topLeft.x <= width - padding * 2 &&
      bottomRight.y - topLeft.y <= height - padding * 2
    ) {
      break;
    }
  }

  const a = project({ lat: north, lng: west }, zoom);
  const b = project({ lat: south, lng: east }, zoom);
  return {
    center: unproject({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, zoom),
    zoom,
  };
}
