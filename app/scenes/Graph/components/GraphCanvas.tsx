import { TargetIcon, ZoomInIcon, ZoomOutIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { s } from "@shared/styles";
import type { GraphEdge, GraphNode } from "@shared/types";
import { GraphEdgeType } from "@shared/types";
import { ForceLayout } from "@shared/utils/forceLayout";
import { metaDisplay } from "@shared/utils/keyboard";
import {
  labelDegree,
  neighborsOf,
  nodeRadius,
  sectionColors,
} from "~/scenes/Graph/graph";
import NudeButton from "~/components/NudeButton";
import Tooltip from "~/components/Tooltip";
import useMediaQuery from "~/hooks/useMediaQuery";

/** The smallest and the largest zoom. */
const minZoom = 0.1;
const maxZoom = 4;

/** How far the pointer may move, in pixels, for a press to count as a click. */
const clickDistance = 4;

/** How long the hint about zooming shows, in milliseconds. */
const hintDuration = 3000;

/** The middle button of a mouse. */
const middleButton = 1;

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
  /** Whether a click opens the document in a new tab. */
  newTab: boolean;
}

/** A line of the graph and the documents at its ends. */
interface DrawnEdge {
  /** The line. */
  element: SVGLineElement;
  /** The id of the document at one end. */
  source: string;
  /** The id of the document at the other end. */
  target: string;
}

/**
 * The key of a connection, which is one of its kind between two documents.
 *
 * @param edge the connection.
 * @returns the key.
 */
const edgeKey = (edge: GraphEdge) =>
  `${edge.type}:${edge.source}:${edge.target}`;

interface Props {
  /** The documents to draw. */
  nodes: GraphNode[];
  /** The connections to draw, each between two of the documents. */
  edges: GraphEdge[];
  /** Text that the titles of highlighted documents contain. */
  query: string;
  /** The id of the document that the graph is drawn around, if any. */
  centerId?: string;
  /** Called with the document that is clicked, and whether in a new tab. */
  onOpen: (node: GraphNode, newTab: boolean) => void;
}

interface LineProps {
  /** The connection. */
  edge: GraphEdge;
  /** Hands the line to the graph, which moves it, and takes it back. */
  onElement: (edge: GraphEdge, element: SVGLineElement | null) => void;
}

/** One connection. The graph sets its ends each time the layout moves. */
const GraphLine = React.memo(function GraphLine_({
  edge,
  onElement,
}: LineProps) {
  const handleRef = React.useCallback(
    (element: SVGLineElement | null) => onElement(edge, element),
    [edge, onElement]
  );

  return <Edge ref={handleRef} $type={edge.type} />;
});

interface DotProps {
  /** The document. */
  node: GraphNode;
  /** The title to show. */
  title: string;
  /** The radius of the dot. */
  radius: number;
  /** The color of the dot, if it is not the default. */
  color: string | undefined;
  /** Whether the document is faded, as it does not match the search. */
  dimmed: boolean;
  /** Whether the title shows without hovering. */
  labelled: boolean;
  /** Whether the dot has a ring around it. */
  ringed: boolean;
  /** Hands the element to the graph, which moves it, and takes it back. */
  onElement: (id: string, element: SVGGElement | null) => void;
  /** Called when a pointer goes down on the dot. */
  onDown: (event: React.PointerEvent, id: string) => void;
  /** Called when a pointer enters the dot. */
  onEnter: (id: string) => void;
  /** Called when a pointer leaves the dot. */
  onLeave: (id: string) => void;
}

/** One document. The graph sets its position each time the layout moves. */
const GraphDot = React.memo(function GraphDot_({
  node,
  title,
  radius,
  color,
  dimmed,
  labelled,
  ringed,
  onElement,
  onDown,
  onEnter,
  onLeave,
}: DotProps) {
  const { id } = node;
  const handleRef = React.useCallback(
    (element: SVGGElement | null) => onElement(id, element),
    [id, onElement]
  );
  const handleDown = React.useCallback(
    (event: React.PointerEvent) => onDown(event, id),
    [id, onDown]
  );
  const handleEnter = React.useCallback(() => onEnter(id), [id, onEnter]);
  const handleLeave = React.useCallback(() => onLeave(id), [id, onLeave]);

  return (
    <Node
      ref={handleRef}
      $dimmed={dimmed}
      data-labelled={labelled ? "" : undefined}
      onPointerDown={handleDown}
      onPointerEnter={handleEnter}
      onPointerLeave={handleLeave}
    >
      {ringed && <Ring r={radius + 4} />}
      <Dot r={radius} style={color ? { fill: color } : undefined} />
      <Label y={radius}>{title}</Label>
    </Node>
  );
});

/**
 * Draws documents as dots and their connections as lines, laid out so that
 * connected documents are close together. The graph can be panned, zoomed
 * and its dots dragged. It is a picture for assistive technology, which gets
 * the same documents as a list from the scene.
 *
 * The layout moves many times a second. React renders the dots and the lines
 * once, and the positions, the highlight of the hovered document and the
 * zoom are written to the elements directly.
 *
 * @param props the documents, the connections and the handlers.
 * @returns the graph with its zoom controls.
 */
export function GraphCanvas({ nodes, edges, query, centerId, onOpen }: Props) {
  const { t } = useTranslation();
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [frame, setFrame] = React.useState<SVGSVGElement | null>(null);
  const [group, setGroup] = React.useState<SVGGElement | null>(null);
  const [size, setSize] = React.useState({ width: 800, height: 600 });
  const [view, setView] = React.useState<View>({ x: 0, y: 0, k: 1 });
  const [hoveredId, setHoveredId] = React.useState<string>();
  const [showsHint, setShowsHint] = React.useState(false);
  const gestures = React.useRef(new Map<number, Gesture>());
  const pinch = React.useRef<number | undefined>(undefined);
  const hasMoved = React.useRef(false);
  const hasHinted = React.useRef(false);
  const request = React.useRef(0);
  const zoom = React.useRef(view.k);
  const nodeElements = React.useRef(new Map<string, SVGGElement>());
  const edgeElements = React.useRef(new Map<string, DrawnEdge>());

  // The layout is of the documents. The connections are set on it below, so
  // that hiding a kind of connection keeps every document where it is.
  const layout = React.useMemo(
    () =>
      new ForceLayout(
        nodes.map((node) => node.id),
        []
      ),
    [nodes]
  );
  const nodesById = React.useMemo(
    () => new Map(nodes.map((node) => [node.id, node])),
    [nodes]
  );
  const colors = React.useMemo(() => sectionColors(nodes), [nodes]);
  const neighbors = React.useMemo(() => neighborsOf(edges), [edges]);

  const paint = React.useCallback(() => {
    for (const node of layout.nodes) {
      nodeElements.current
        .get(node.id)
        ?.setAttribute("transform", `translate(${node.x} ${node.y})`);
    }

    for (const { element, source, target } of edgeElements.current.values()) {
      const from = layout.node(source);
      const to = layout.node(target);
      if (!from || !to) {
        continue;
      }
      element.setAttribute("x1", String(from.x));
      element.setAttribute("y1", String(from.y));
      element.setAttribute("x2", String(to.x));
      element.setAttribute("y2", String(to.y));
    }
  }, [layout]);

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
    const x = size.width / 2 - ((bounds.minX + bounds.maxX) / 2) * k;
    const y = size.height / 2 - ((bounds.minY + bounds.maxY) / 2) * k;

    setView((current) =>
      current.k === k && current.x === x && current.y === y
        ? current
        : { k, x, y }
    );
  }, [layout, size]);

  // The layout runs a few steps each frame until it is at rest, and can be
  // started again at any time. The graph follows it, until the user moves the
  // graph themselves.
  const startLoop = React.useCallback(() => {
    if (request.current) {
      return;
    }
    const stepsPerFrame = layout.nodes.length > 400 ? 1 : 3;

    const run = () => {
      request.current = 0;
      const isMoving = layout.tick(reducedMotion ? 40 : stepsPerFrame);

      if (!reducedMotion || !isMoving) {
        if (!hasMoved.current && gestures.current.size === 0) {
          fit();
        }
        paint();
      }
      if (isMoving) {
        request.current = requestAnimationFrame(run);
      }
    };
    request.current = requestAnimationFrame(run);
  }, [layout, fit, paint, reducedMotion]);

  // Handlers and effects that do not change with the loop start the latest.
  const startLatest = React.useRef(startLoop);

  React.useEffect(() => {
    startLatest.current = startLoop;
    startLoop();

    return () => {
      cancelAnimationFrame(request.current);
      request.current = 0;
    };
  }, [startLoop]);

  // A new graph starts in the middle, whatever the last one was moved to.
  React.useEffect(() => {
    hasMoved.current = false;
  }, [layout]);

  React.useEffect(() => {
    layout.setLinks(edges);
    layout.reheat();
    startLatest.current();
  }, [layout, edges]);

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

  // The widths of lines and the size of titles divide by the zoom, so that
  // they stay the same on the screen without rendering every dot again.
  React.useLayoutEffect(() => {
    zoom.current = view.k;
    if (!group) {
      return;
    }
    group.setAttribute(
      "transform",
      `translate(${view.x} ${view.y}) scale(${view.k})`
    );
    group.style.setProperty("--graph-zoom", String(view.k));
  }, [group, view]);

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

  // The wheel scrolls the page, and zooms the graph with Ctrl or Cmd held. A
  // pinch on a trackpad arrives as a wheel with Ctrl. The listener must not
  // be passive, so that the browser does not zoom the page then.
  React.useEffect(() => {
    if (!frame) {
      return;
    }
    let timeout: ReturnType<typeof setTimeout> | undefined;

    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) {
        if (!hasHinted.current) {
          hasHinted.current = true;
          setShowsHint(true);
          timeout = setTimeout(() => setShowsHint(false), hintDuration);
        }
        return;
      }

      event.preventDefault();
      const box = frame.getBoundingClientRect();
      zoomAt(
        Math.exp(-event.deltaY * 0.0015),
        event.clientX - box.left,
        event.clientY - box.top
      );
    };
    frame.addEventListener("wheel", handleWheel, { passive: false });

    return () => {
      frame.removeEventListener("wheel", handleWheel);
      clearTimeout(timeout);
    };
  }, [frame, zoomAt]);

  // The hovered document and the documents around it are marked on their
  // elements, and a style fades the rest.
  React.useEffect(() => {
    if (!hoveredId) {
      return;
    }
    const lit: Element[] = [];

    for (const id of [hoveredId, ...(neighbors.get(hoveredId) ?? [])]) {
      const element = nodeElements.current.get(id);
      if (element) {
        lit.push(element);
      }
    }
    for (const { element, source, target } of edgeElements.current.values()) {
      if (source === hoveredId || target === hoveredId) {
        lit.push(element);
      }
    }
    for (const element of lit) {
      element.setAttribute("data-lit", "");
    }

    return () => {
      for (const element of lit) {
        element.removeAttribute("data-lit");
      }
    };
  }, [hoveredId, neighbors]);

  const handleNodeElement = React.useCallback(
    (id: string, element: SVGGElement | null) => {
      if (element) {
        nodeElements.current.set(id, element);
      } else {
        nodeElements.current.delete(id);
      }
    },
    []
  );

  const handleEdgeElement = React.useCallback(
    (edge: GraphEdge, element: SVGLineElement | null) => {
      if (element) {
        edgeElements.current.set(edgeKey(edge), {
          element,
          source: edge.source,
          target: edge.target,
        });
      } else {
        edgeElements.current.delete(edgeKey(edge));
      }
    },
    []
  );

  const handleDown = React.useCallback(
    (event: React.PointerEvent, nodeId?: string) => {
      // The primary button drags, the middle one opens a document in a new
      // tab. Other buttons keep what the browser does with them.
      const opensTab = event.button === middleButton && !!nodeId;
      if (event.pointerType === "mouse" && event.button !== 0 && !opensTab) {
        return;
      }

      event.stopPropagation();
      if (opensTab) {
        // The middle button would start scrolling the page otherwise.
        event.preventDefault();
      }
      frame?.setPointerCapture(event.pointerId);
      gestures.current.set(event.pointerId, {
        nodeId,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        moved: false,
        newTab: opensTab,
      });

      if (nodeId) {
        layout.pin(nodeId);
        setHoveredId(nodeId);
      }
    },
    [frame, layout]
  );

  const handleFrameDown = React.useCallback(
    (event: React.PointerEvent) => handleDown(event),
    [handleDown]
  );

  // While a pointer is down, the pointer is captured and the dots under it
  // change as they move. The highlight stays on the dot that is dragged.
  const handleEnter = React.useCallback((id: string) => {
    if (gestures.current.size === 0) {
      setHoveredId(id);
    }
  }, []);

  const handleLeave = React.useCallback((id: string) => {
    if (gestures.current.size === 0) {
      setHoveredId((current) => (current === id ? undefined : current));
    }
  }, []);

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

    if (gesture.nodeId) {
      layout.move(gesture.nodeId, dx / zoom.current, dy / zoom.current);

      // The dot follows the pointer at once, also when the layout is not
      // drawn while it moves, for users that prefer reduced motion.
      paint();
      startLoop();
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

    layout.unpin(gesture.nodeId);
    const node = nodesById.get(gesture.nodeId);
    if (node && !gesture.moved && event.type === "pointerup") {
      onOpen(node, gesture.newTab || event.ctrlKey || event.metaKey);
      return;
    }
    layout.reheat();
    startLoop();
  };

  const handleZoomIn = () => zoomAt(1.3, size.width / 2, size.height / 2);
  const handleZoomOut = () => zoomAt(1 / 1.3, size.width / 2, size.height / 2);
  const handleFit = () => {
    hasMoved.current = false;
    fit();
  };

  const search = query.trim().toLocaleLowerCase();
  const leastDegree = labelDegree(view.k);
  const untitled = t("Untitled");

  const lines = React.useMemo(
    () =>
      edges.map((edge) => (
        <GraphLine
          key={edgeKey(edge)}
          edge={edge}
          onElement={handleEdgeElement}
        />
      )),
    [edges, handleEdgeElement]
  );

  const dots = React.useMemo(
    () =>
      nodes.map((node) => {
        const degree = neighbors.get(node.id)?.size ?? 0;
        const matches =
          !!search && node.title.toLocaleLowerCase().includes(search);
        const isCenter = node.id === centerId;

        return (
          <GraphDot
            key={node.id}
            node={node}
            title={node.title || untitled}
            radius={nodeRadius(degree)}
            color={colors.get(node.id) ?? node.color ?? undefined}
            dimmed={!!search && !matches}
            labelled={degree >= leastDegree || matches || isCenter}
            ringed={matches || isCenter}
            onElement={handleNodeElement}
            onDown={handleDown}
            onEnter={handleEnter}
            onLeave={handleLeave}
          />
        );
      }),
    [
      nodes,
      neighbors,
      colors,
      search,
      centerId,
      leastDegree,
      untitled,
      handleNodeElement,
      handleDown,
      handleEnter,
      handleLeave,
    ]
  );

  // Dots and lines that were just added get their place before they show.
  React.useLayoutEffect(() => {
    paint();
  }, [paint, dots, lines]);

  return (
    <Frame>
      <Svg
        ref={setFrame}
        role="img"
        aria-label={t(
          "Graph of documents and their connections. Documents: {{ number }}.",
          { number: nodes.length }
        )}
        data-hovering={hoveredId ? "" : undefined}
        onPointerDown={handleFrameDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <g ref={setGroup}>
          {lines}
          {dots}
        </g>
      </Svg>
      {showsHint && (
        <Hint role="status">
          {t("Hold {{ key }} to zoom.", { key: metaDisplay })}
        </Hint>
      )}
      <Controls>
        <Tooltip content={t("Zoom in")} side="left">
          <Control aria-label={t("Zoom in")} onClick={handleZoomIn}>
            <ZoomInIcon />
          </Control>
        </Tooltip>
        <Tooltip content={t("Zoom out")} side="left">
          <Control aria-label={t("Zoom out")} onClick={handleZoomOut}>
            <ZoomOutIcon />
          </Control>
        </Tooltip>
        <Tooltip content={t("Fit the graph to the screen")} side="left">
          <Control
            aria-label={t("Fit the graph to the screen")}
            onClick={handleFit}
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

const Edge = styled.line<{ $type: GraphEdgeType }>`
  stroke: ${(props) =>
    props.$type === GraphEdgeType.Relation ? s("accent") : s("textTertiary")};
  stroke-width: calc(1.2px / var(--graph-zoom, 1));
  stroke-dasharray: ${(props) =>
    props.$type === GraphEdgeType.Parent ? "4 4" : "none"};
  opacity: 0.4;
  transition: opacity 150ms ease;

  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`;

const Dot = styled.circle`
  fill: ${s("textSecondary")};
  stroke: ${s("backgroundSecondary")};
  stroke-width: calc(1.5px / var(--graph-zoom, 1));
`;

const Ring = styled.circle`
  fill: none;
  stroke: ${s("accent")};
  stroke-width: calc(2px / var(--graph-zoom, 1));
`;

// The label is outlined in the background color, so that lines do not cross
// its letters. It hangs a fixed distance on the screen below its dot.
const Label = styled.text`
  display: none;
  fill: ${s("text")};
  stroke: ${s("backgroundSecondary")};
  stroke-width: calc(3px / var(--graph-zoom, 1));
  font-size: calc(12px / var(--graph-zoom, 1));
  transform: translateY(calc(12px / var(--graph-zoom, 1)));
  paint-order: stroke;
  text-anchor: middle;
  pointer-events: none;
`;

const Node = styled.g<{ $dimmed: boolean }>`
  cursor: pointer;
  opacity: ${(props) => (props.$dimmed ? 0.15 : 1)};
  transition: opacity 150ms ease;

  &[data-labelled] ${Label} {
    display: inline;
  }

  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`;

// While a document is hovered, all but it and the documents around it fade,
// and those show their titles.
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

  &[data-hovering] ${Node}:not([data-lit]) {
    opacity: 0.15;
  }

  &[data-hovering] ${Edge}:not([data-lit]) {
    opacity: 0.08;
  }

  &[data-hovering] ${Node}[data-lit] ${Label} {
    display: inline;
  }
`;

const Hint = styled.div`
  position: absolute;
  inset-inline-start: 50%;
  bottom: 16px;
  transform: translateX(-50%);
  padding: 4px 10px;
  border-radius: 6px;
  background: ${s("tooltipBackground")};
  color: ${s("tooltipText")};
  font-size: 13px;
  pointer-events: none;

  [dir="rtl"] & {
    transform: translateX(50%);
  }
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
