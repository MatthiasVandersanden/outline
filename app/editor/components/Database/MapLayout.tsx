import { observer } from "mobx-react";
import { PlusIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import styled from "styled-components";
import { s } from "@shared/styles";
import type { PropertyDefinition } from "@shared/types";
import { PropertyType } from "@shared/types";
import type { LocationValue } from "@shared/utils/properties";
import { parseLocation } from "@shared/utils/properties";
import NudeButton from "~/components/NudeButton";
import env from "~/env";
import Tooltip from "~/components/Tooltip";
import { Empty } from "./Layouts";
import type { Coordinates } from "./mapProjection";
import {
  fitPlaces,
  maxZoom,
  minZoom,
  project,
  tileSize,
  unproject,
} from "./mapProjection";
import type { LayoutProps, Row } from "./types";

/** The height of the map in pixels. */
const mapHeight = 380;

const openStreetMapTiles = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

/**
 * The URL template of the map tiles: the one that the workspace configures,
 * if it is a secure URL with the three placeholders, or else OpenStreetMap.
 *
 * @returns the template and whether it is the default.
 */
function tileTemplate(): { url: string; isDefault: boolean } {
  const configured: unknown = env.MAP_TILE_URL;
  const isValid =
    typeof configured === "string" &&
    /^https:\/\/[^\s"'<>]+$/.test(configured) &&
    ["{z}", "{x}", "{y}"].every((part) => configured.includes(part));

  return isValid
    ? { url: configured, isDefault: false }
    : { url: openStreetMapTiles, isDefault: true };
}

/**
 * The property that places rows on a map: the one the view names, or else
 * the first place property.
 *
 * @param definitions the properties of the database.
 * @param propertyId the id of the property that the view names.
 * @returns the property, or undefined if the database has no place property.
 */
export function mapProperty(
  definitions: PropertyDefinition[],
  propertyId: string | undefined
): PropertyDefinition | undefined {
  const places = definitions.filter(
    (item) => item.type === PropertyType.Location
  );
  return places.find((item) => item.id === propertyId) ?? places[0];
}

/** A row with the place that it is shown at. */
interface Pin {
  /** The row. */
  row: Row;
  /** The place. */
  location: LocationValue;
}

interface TileMapProps {
  /** The rows that have a place. */
  pins: Pin[];
}

/** A map made of tiles that can be dragged and zoomed, with a pin per row. */
function TileMap({ pins }: TileMapProps) {
  const { t } = useTranslation();
  const tiles = tileTemplate();
  const [element, setElement] = React.useState<HTMLDivElement | null>(null);
  const [width, setWidth] = React.useState(0);
  const [camera, setCamera] = React.useState<{
    center: Coordinates;
    zoom: number;
  } | null>(null);
  const [selected, setSelected] = React.useState<string | null>(null);
  const drag = React.useRef<{ x: number; y: number } | null>(null);

  React.useEffect(() => {
    if (!element) {
      return;
    }
    // The observer also reports the size when it starts to observe.
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);

    return () => observer.disconnect();
  }, [element]);

  // The first view shows all pins. After that the user moves the map.
  const view =
    camera ??
    fitPlaces(
      pins.map((pin) => pin.location),
      width,
      mapHeight
    );
  const center = project(view.center, view.zoom);
  const left = center.x - width / 2;
  const top = center.y - mapHeight / 2;
  const tileCount = 2 ** view.zoom;

  const images: React.ReactNode[] = [];
  if (width > 0) {
    for (
      let x = Math.floor(left / tileSize);
      x * tileSize < left + width;
      x++
    ) {
      for (
        let y = Math.max(Math.floor(top / tileSize), 0);
        y * tileSize < top + mapHeight && y < tileCount;
        y++
      ) {
        // The world repeats to the east and the west.
        const column = ((x % tileCount) + tileCount) % tileCount;

        images.push(
          <Tile
            key={`${view.zoom}/${x}/${y}`}
            src={tiles.url
              .replace("{z}", String(view.zoom))
              .replace("{x}", String(column))
              .replace("{y}", String(y))}
            alt=""
            referrerPolicy="no-referrer"
            draggable={false}
            style={{ left: x * tileSize - left, top: y * tileSize - top }}
          />
        );
      }
    }
  }

  const zoomBy = (by: number) =>
    setCamera({
      center: view.center,
      zoom: Math.min(Math.max(view.zoom + by, minZoom), maxZoom),
    });

  const handlePointerMove = (event: React.PointerEvent) => {
    if (!drag.current) {
      return;
    }
    const dx = event.clientX - drag.current.x;
    const dy = event.clientY - drag.current.y;
    drag.current = { x: event.clientX, y: event.clientY };
    setCamera({
      center: unproject({ x: center.x - dx, y: center.y - dy }, view.zoom),
      zoom: view.zoom,
    });
  };

  return (
    <MapFrame
      ref={setElement}
      role="application"
      aria-label={t("Map")}
      onPointerDown={(event) => {
        if (
          event.target instanceof Element &&
          event.target.closest("button, a")
        ) {
          return;
        }
        drag.current = { x: event.clientX, y: event.clientY };
        event.currentTarget.setPointerCapture(event.pointerId);
        setSelected(null);
      }}
      onPointerMove={handlePointerMove}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onDoubleClick={() => zoomBy(1)}
    >
      {images}
      {pins.map(({ row, location }) => {
        const point = project(location, view.zoom);
        const isSelected = selected === row.id;

        return (
          <PinAnchor
            key={row.id}
            style={{ left: point.x - left, top: point.y - top }}
            $raised={isSelected}
          >
            <PinButton
              onClick={() => setSelected(isSelected ? null : row.id)}
              aria-label={row.title}
              aria-expanded={isSelected}
            />
            {isSelected && (
              <PinCard>
                <PinTitle to={row.document.path}>{row.title}</PinTitle>
                {location.name && <span>{location.name}</span>}
              </PinCard>
            )}
          </PinAnchor>
        );
      })}
      <ZoomButtons>
        <Tooltip content={t("Zoom in")}>
          <ZoomButton
            onClick={() => zoomBy(1)}
            disabled={view.zoom >= maxZoom}
            aria-label={t("Zoom in")}
          >
            <PlusIcon size={18} />
          </ZoomButton>
        </Tooltip>
        <Tooltip content={t("Zoom out")}>
          <ZoomButton
            onClick={() => zoomBy(-1)}
            disabled={view.zoom <= minZoom}
            aria-label={t("Zoom out")}
          >
            −
          </ZoomButton>
        </Tooltip>
      </ZoomButtons>
      {tiles.isDefault && (
        <Attribution
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noopener noreferrer"
        >
          © OpenStreetMap
        </Attribution>
      )}
    </MapFrame>
  );
}

/**
 * Shows the rows that have a place as pins on a map. The map tiles are
 * loaded by the browser from the tile server, OpenStreetMap by default.
 *
 * @param props the rows and the view.
 * @returns the map.
 */
export const MapLayout = observer(function MapLayout_(props: LayoutProps) {
  const { t } = useTranslation();
  const { rows, definitions, view } = props;
  const property = mapProperty(definitions, view.locationProperty);

  if (!property) {
    return (
      <Empty>
        {t(
          "A map needs a place property to position documents by. Add a place property to this database."
        )}
      </Empty>
    );
  }

  const pins = rows.flatMap((row) => {
    const location = parseLocation(row.properties[property.id]);
    return location ? [{ row, location }] : [];
  });

  return (
    <>
      <TileMap key={pins.length === 0 ? "empty" : "pins"} pins={pins} />
      {pins.length < rows.length && (
        <Note>
          {t(
            "Documents without a place are not on the map. Documents without a place: {{ number }}.",
            { number: rows.length - pins.length }
          )}
        </Note>
      )}
    </>
  );
});

const MapFrame = styled.div`
  position: relative;
  height: ${mapHeight}px;
  margin: 4px 0;
  border: 1px solid ${s("divider")};
  border-radius: 8px;
  background: ${s("backgroundSecondary")};
  overflow: hidden;
  cursor: grab;
  touch-action: none;

  &:active {
    cursor: grabbing;
  }
`;

const Tile = styled.img`
  position: absolute;
  width: ${tileSize}px;
  height: ${tileSize}px;
  max-width: none;
  user-select: none;
  pointer-events: none;
`;

const PinAnchor = styled.div<{ $raised: boolean }>`
  position: absolute;
  z-index: ${(props) => (props.$raised ? 2 : 1)};
`;

const PinButton = styled(NudeButton)`
  position: absolute;
  left: -9px;
  top: -9px;
  width: 18px;
  height: 18px;
  border: 3px solid ${s("white")};
  border-radius: 50%;
  background: ${s("accent")};
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);

  &:hover,
  &[aria-expanded="true"] {
    transform: scale(1.2);
  }
`;

const PinCard = styled.div`
  position: absolute;
  left: 0;
  bottom: 14px;
  display: flex;
  flex-direction: column;
  width: max-content;
  max-width: 220px;
  padding: 6px 10px;
  border-radius: 6px;
  background: ${s("menuBackground")};
  box-shadow: ${s("menuShadow")};
  color: ${s("textSecondary")};
  font-size: 13px;
  transform: translateX(-50%);
  cursor: default;
`;

const PinTitle = styled(Link)`
  font-weight: 600;

  && {
    color: ${s("text")};
  }

  &:hover {
    text-decoration: underline;
  }
`;

const ZoomButtons = styled.div`
  position: absolute;
  top: 8px;
  inset-inline-end: 8px;
  z-index: 3;
  display: flex;
  flex-direction: column;
  border-radius: 6px;
  background: ${s("menuBackground")};
  box-shadow: ${s("menuShadow")};
  overflow: hidden;
`;

const ZoomButton = styled(NudeButton)`
  width: 30px;
  height: 30px;
  color: ${s("text")};
  font-size: 18px;
  line-height: 30px;

  &:hover:not(:disabled) {
    background: ${s("listItemHoverBackground")};
  }

  &:disabled {
    color: ${s("textTertiary")};
    cursor: default;
  }
`;

const Attribution = styled.a`
  position: absolute;
  bottom: 0;
  inset-inline-end: 0;
  z-index: 3;
  padding: 1px 6px;
  border-start-start-radius: 4px;
  background: rgba(255, 255, 255, 0.8);
  font-size: 11px;

  && {
    color: #333;
  }
`;

const Note = styled.div`
  padding: 2px 6px;
  color: ${s("textTertiary")};
  font-size: 12px;
`;
