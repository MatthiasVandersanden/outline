import { colorPalette } from "@shared/constants";
import { TargetIcon, ZoomInIcon, ZoomOutIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { s } from "@shared/styles";
import type { GraphEdge, GraphNode } from "@shared/types";
import { GraphEdgeType } from "@shared/types";
import { ForceLayout } from "@shared/utils/forceLayout";
import NudeButton from "~/components/NudeButton";
import Tooltip from "~/components/Tooltip";
import useMediaQuery from "~/hooks/useMediaQuery";

/** The zoom above which every node shows its title. */
const labelZoom = 2.2;

/** The smallest and the largest zoom. */
const minZoom = 0.1;
const maxZoom = 4;

/** How far the pointer may move, in pixels, for a press to count as a click. */
const clickDistance = 4;

/** How the graph is moved and scaled inside its frame. */
interface View {
  /** The horizontal offset in pixels. */
  x: number;
  /** The vertical offset in pixels. */
  y: number;
  /** The scale. */
  k: number;
}

/** What a pointer that is down is doing. */
interface Gesture {
  /** The node that is dragged, undefined while the background is dragged. */
  nodeId?: string;
  /** Where the pointer went down. */
  startX: number;
  startY: number;
  /** Where the pointer was last. */
  lastX: number;
  lastY: number;
  /** Whether the pointer moved further than a click allows. */
  moved: boolean;
}

interface Props {
  /** The documents to draw. */
  nodes: GraphNode[];
  /** The connections to draw, each between two of the documents. */
  edges: GraphEdge[];
  /** Text that the titles of highlighted documents contain. */
  query: string;
  /** The id of the document that the graph is drawn around, if any. */
  centerId?: string;
  /** Called with the document that is clicked. */
  onOpen: (node: GraphNode) => void;
}

/**
 * Draws documents as dots and their connections as lines, laid out so that
 * connected documents are close together. The graph can be panned, zoomed
 * and its dots dragged. It is a picture for assistive technology, which gets
 * the same documents as a list from the scene.
 *
 * @param props the documents, the connections and the handlers.
 * @returns the graph with its zoom controls.
 */
export function GraphCanvas({ nodes, edges, query, centerId, onOpen }: Props) {
  const { t } = useTranslation();
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [frame, setFrame] = React.useState<SVGSVGElement | null>(null);
  const [size, setSize] = React.useState({ width: 800, height: 600 });
  const [view, setView] = React.useState<View>({ x: 0, y: 0, k: 1 });
  const [, setVersion] = React.useState(0);
  const [hoveredId, setHoveredId] = React.useState<string>();
  const gestures = React.useRef(new Map<number, Gesture>());
  const pinch = React.useRef<number | undefined>(undefined);
  const hasMoved = React.useRef(false);

  const layout = React.useMemo(
    () =>
      new ForceLayout(
        nodes.map((node) => node.id),
        edges
      ),
    [nodes, edges]
  );
  const positions = new Map(layout.nodes.map((node) => [node.id, node]));

  // In a graph of one collection the color tells which top-level document a
  // document is nested in, as the color of the collection would say nothing.
  const sectionColors = React.useMemo(() => {
    const colors = new Map<string, string>();
    if (new Set(nodes.map((node) => node.collectionId)).size > 1) {
      return colors;
    }

    const byId = new Map(nodes.map((node) => [node.id, node]));
    const roots: string[] = [];
    for (const node of nodes) {
      let root = node;
      for (let depth = 0; depth < 20; depth++) {
        const parent = root.parentDocumentId
          ? byId.get(root.parentDocumentId)
          : undefined;
        if (!parent) {
          break;
        }
        root = parent;
      }
      if (!roots.includes(root.id)) {
        roots.push(root.id);
      }
      colors.set(
        node.id,
        colorPalette[roots.indexOf(root.id) % colorPalette.length]
      );
    }
    return colors;
  }, [nodes]);

  const neighbors = React.useMemo(() => {
    const map = new Map<string, Set<string>>();
    const add = (from: string, to: string) => {
      const set = map.get(from) ?? new Set<string>();
      set.add(to);
      map.set(from, set);
    };
    for (const edge of edges) {
      add(edge.source, edge.target);
      add(edge.target, edge.source);
    }
    return map;
  }, [edges]);

  const fit = React.useCallback(() => {
    const bounds = layout.bounds();
    const padding = 60;
    const width = Math.max(bounds.maxX - bounds.minX, 1);
    const height = Math.max(bounds.maxY - bounds.minY, 1);
    const k = Math.min(
      1.5,
      Math.max(
        minZoom,
        Math.min(
          (size.width - padding * 2) / width,
          (size.height - padding * 2) / height
        )
      )
    );

    setView({
      k,
      x: size.width / 2 - ((bounds.minX + bounds.maxX) / 2) * k,
      y: size.height / 2 - ((bounds.minY + bounds.maxY) / 2) * k,
    });
  }, [layout, size]);

  // The frame is measured, as the graph is drawn in its pixels.
  React.useEffect(() => {
    if (!frame) {
      return;
    }
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, [frame]);

  // A new graph starts in the middle, whatever the last one was moved to.
  React.useEffect(() => {
    hasMoved.current = false;
  }, [layout]);

  // The layout runs a few steps each frame until it is at rest. The graph
  // follows it, until the user moves the graph themselves.
  React.useEffect(() => {
    let request = 0;
    const stepsPerFrame = layout.nodes.length > 400 ? 1 : 3;

    const run = () => {
      const isMoving = layout.tick(reducedMotion ? 40 : stepsPerFrame);

      if (!reducedMotion || !isMoving) {
        if (!hasMoved.current && gestures.current.size === 0) {
          fit();
        }
        setVersion((version) => version + 1);
      }
      if (isMoving) {
        request = requestAnimationFrame(run);
      }
    };
    request = requestAnimationFrame(run);

    return () => cancelAnimationFrame(request);
  }, [layout, fit, reducedMotion]);

  const zoomAt = React.useCallback(
    (factor: number, originX: number, originY: number) => {
      hasMoved.current = true;
      setView((current) => {
        const k = Math.min(maxZoom, Math.max(minZoom, current.k * factor));
        const ratio = k / current.k;

        return {
          k,
          x: originX - (originX - current.x) * ratio,
          y: originY - (originY - current.y) * ratio,
        };
      });
    },
    []
  );

  // The wheel listener must not be passive, so that the page does not scroll.
  React.useEffect(() => {
    if (!frame) {
      return;
    }
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const box = frame.getBoundingClientRect();
      zoomAt(
        Math.exp(-event.deltaY * 0.0015),
        event.clientX - box.left,
        event.clientY - box.top
      );
    };
    frame.addEventListener("wheel", handleWheel, { passive: false });
    return () => frame.removeEventListener("wheel", handleWheel);
  }, [frame, zoomAt]);

  const restart = () => {
    layout.reheat();
    setVersion((version) => version + 1);
  };

  const handlePointerDown = (event: React.PointerEvent, nodeId?: string) => {
    event.stopPropagation();
    frame?.setPointerCapture(event.pointerId);
    gestures.current.set(event.pointerId, {
      nodeId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      moved: false,
    });

    const node = nodeId ? positions.get(nodeId) : undefined;
    if (node) {
      node.pinned = true;
    }
  };

  const handlePointerMove = (event: React.PointerEvent) => {
    const gesture = gestures.current.get(event.pointerId);
    if (!gesture) {
      return;
    }
    const dx = event.clientX - gesture.lastX;
    const dy = event.clientY - gesture.lastY;
    gesture.lastX = event.clientX;
    gesture.lastY = event.clientY;
    gesture.moved ||=
      Math.hypot(
        event.clientX - gesture.startX,
        event.clientY - gesture.startY
      ) > clickDistance;

    // Two pointers zoom by the change of the distance between them.
    if (gestures.current.size === 2) {
      const [first, second] = [...gestures.current.values()];
      const distance = Math.hypot(
        first.lastX - second.lastX,
        first.lastY - second.lastY
      );
      const box = frame?.getBoundingClientRect();
      if (pinch.current && box) {
        zoomAt(
          distance / pinch.current,
          (first.lastX + second.lastX) / 2 - box.left,
          (first.lastY + second.lastY) / 2 - box.top
        );
      }
      pinch.current = distance;
      return;
    }

    const node = gesture.nodeId ? positions.get(gesture.nodeId) : undefined;
    if (node) {
      node.x += dx / view.k;
      node.y += dy / view.k;
      restart();
      return;
    }
    if (gesture.moved) {
      hasMoved.current = true;
      setView((current) => ({
        ...current,
        x: current.x + dx,
        y: current.y + dy,
      }));
    }
  };

  const handlePointerUp = (event: React.PointerEvent) => {
    const gesture = gestures.current.get(event.pointerId);
    gestures.current.delete(event.pointerId);
    pinch.current = undefined;
    if (!gesture?.nodeId) {
      return;
    }

    const position = positions.get(gesture.nodeId);
    if (position) {
      position.pinned = false;
    }
    const node = nodes.find((item) => item.id === gesture.nodeId);
    if (node && !gesture.moved && event.type === "pointerup") {
      onOpen(node);
      return;
    }
    restart();
  };

  const search = query.trim().toLocaleLowerCase();
  const isMatch = (node: GraphNode) =>
    !!search && node.title.toLocaleLowerCase().includes(search);
  const hovered = hoveredId ? neighbors.get(hoveredId) : undefined;
  const isLit = (id: string) =>
    !hoveredId || id === hoveredId || !!hovered?.has(id);

  return (
    <Frame>
      <Svg
        ref={setFrame}
        role="img"
        aria-label={t("Graph of {{ count }} documents and their links", {
          count: nodes.length,
        })}
        onPointerDown={(event) => handlePointerDown(event)}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {edges.map((edge) => {
            const from = positions.get(edge.source);
            const to = positions.get(edge.target);
            if (!from || !to) {
              return null;
            }

            return (
              <Edge
                key={`${edge.type}:${edge.source}:${edge.target}`}
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                $type={edge.type}
                $dimmed={
                  !!hoveredId &&
                  edge.source !== hoveredId &&
                  edge.target !== hoveredId
                }
                strokeWidth={1.2 / view.k}
              />
            );
          })}
          {nodes.map((node) => {
            const position = positions.get(node.id);
            if (!position) {
              return null;
            }
            const degree = neighbors.get(node.id)?.size ?? 0;
            const radius = 3 + Math.min(8, Math.sqrt(degree) * 1.2);
            const matches = isMatch(node);
            const isCenter = node.id === centerId;
            const lit = isLit(node.id) && (!search || matches);
            const labelled =
              view.k * (1 + degree / 10) >= labelZoom ||
              matches ||
              isCenter ||
              (!!hoveredId && isLit(node.id));

            return (
              <Node
                key={node.id}
                transform={`translate(${position.x} ${position.y})`}
                $dimmed={!lit}
                onPointerDown={(event) => handlePointerDown(event, node.id)}
                onPointerEnter={() => setHoveredId(node.id)}
                onPointerLeave={() => setHoveredId(undefined)}
              >
                {(matches || isCenter) && (
                  <Ring r={radius + 4} strokeWidth={2 / view.k} />
                )}
                <Dot
                  r={radius}
                  style={{
                    fill: sectionColors.get(node.id) ?? node.color ?? undefined,
                  }}
                  strokeWidth={1.5 / view.k}
                />
                {labelled && (
                  <Label
                    y={radius + 12 / view.k}
                    fontSize={12 / view.k}
                    strokeWidth={3 / view.k}
                  >
                    {node.title || t("Untitled")}
                  </Label>
                )}
              </Node>
            );
          })}
        </g>
      </Svg>
      <Controls>
        <Tooltip content={t("Zoom in")} side="left">
          <Control
            aria-label={t("Zoom in")}
            onClick={() => zoomAt(1.3, size.width / 2, size.height / 2)}
          >
            <ZoomInIcon />
          </Control>
        </Tooltip>
        <Tooltip content={t("Zoom out")} side="left">
          <Control
            aria-label={t("Zoom out")}
            onClick={() => zoomAt(1 / 1.3, size.width / 2, size.height / 2)}
          >
            <ZoomOutIcon />
          </Control>
        </Tooltip>
        <Tooltip content={t("Fit the graph to the screen")} side="left">
          <Control
            aria-label={t("Fit the graph to the screen")}
            onClick={() => {
              hasMoved.current = false;
              fit();
            }}
          >
            <TargetIcon />
          </Control>
        </Tooltip>
      </Controls>
    </Frame>
  );
}

const Frame = styled.div`
  position: relative;
  height: calc(100vh - 230px);
  min-height: 360px;
  border: 1px solid ${s("divider")};
  border-radius: 8px;
  background: ${s("backgroundSecondary")};
  overflow: hidden;
`;

const Svg = styled.svg`
  display: block;
  width: 100%;
  height: 100%;
  cursor: grab;
  touch-action: none;
  user-select: none;

  &:active {
    cursor: grabbing;
  }
`;

const Edge = styled.line<{ $type: GraphEdgeType; $dimmed: boolean }>`
  stroke: ${(props) =>
    props.$type === GraphEdgeType.Relation ? s("accent") : s("textTertiary")};
  stroke-dasharray: ${(props) =>
    props.$type === GraphEdgeType.Parent ? "4 4" : "none"};
  opacity: ${(props) => (props.$dimmed ? 0.08 : 0.4)};
  transition: opacity 150ms ease;

  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`;

const Node = styled.g<{ $dimmed: boolean }>`
  cursor: pointer;
  opacity: ${(props) => (props.$dimmed ? 0.15 : 1)};
  transition: opacity 150ms ease;

  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`;

const Dot = styled.circle`
  fill: ${s("textSecondary")};
  stroke: ${s("backgroundSecondary")};
`;

const Ring = styled.circle`
  fill: none;
  stroke: ${s("accent")};
`;

// The label is outlined in the background color, so that lines do not cross
// its letters.
const Label = styled.text`
  fill: ${s("text")};
  stroke: ${s("backgroundSecondary")};
  paint-order: stroke;
  text-anchor: middle;
  pointer-events: none;
`;

const Controls = styled.div`
  position: absolute;
  inset-inline-end: 12px;
  bottom: 12px;
  display: flex;
  flex-direction: column;
  border: 1px solid ${s("divider")};
  border-radius: 8px;
  background: ${s("background")};
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
`;

const Control = styled(NudeButton)`
  width: 32px;
  height: 32px;
  color: ${s("textSecondary")};

  &:hover {
    color: ${s("text")};
  }
`;
