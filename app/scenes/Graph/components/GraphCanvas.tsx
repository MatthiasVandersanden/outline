import { TargetIcon, ZoomInIcon, ZoomOutIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled, { useTheme } from "styled-components";
import { s } from "@shared/styles";
import type { GraphEdge, GraphNode } from "@shared/types";
import { GraphEdgeType } from "@shared/types";
import type { LayoutNode } from "@shared/utils/forceLayout";
import { ForceLayout } from "@shared/utils/forceLayout";
import type { GraphSettings, GraphView } from "~/scenes/Graph/graph";
import {
  forcesOf,
  labelOpacity,
  maxZoom,
  minZoom,
  neighborsOf,
  nodeRadius,
  sectionColors,
  zoomAt,
} from "~/scenes/Graph/graph";
import NudeButton from "~/components/NudeButton";
import Tooltip from "~/components/Tooltip";
import useMediaQuery from "~/hooks/useMediaQuery";

/** How far the pointer may move, in pixels, for a press to count as a click. */
const clickDistance = 4;

/** The buttons of a mouse. */
const primaryButton = 0;
const middleButton = 1;

/** How long a document takes to fade when another is hovered, in milliseconds. */
const fadeDuration = 150;

/** The space that is kept free around a graph that is fitted, in pixels. */
const fitPadding = 60;

/** How much of the graph is smaller at the start, before it unfolds. */
const introScale = 0.25;

/** The steps that bring a layout to rest at once, for reduced motion. */
const restSteps = 320;

/** How far an arrow key moves the graph, in pixels. */
const panStep = 48;

/** How much a zoom button or key changes the scale. */
const zoomStep = 1.3;

/** The longest title that is drawn. */
const maxTitle = 42;

/** The kinds of connection in the order that they are drawn. */
const edgeTypes = [
  GraphEdgeType.Parent,
  GraphEdgeType.Link,
  GraphEdgeType.Relation,
];

/** A document as it is drawn. */
interface DrawnNode {
  /** The document. */
  node: GraphNode;
  /** Its place in the layout. */
  place: LayoutNode;
  /** The title to draw. */
  title: string;
  /** The radius of the dot at a zoom of one. */
  radius: number;
  /** The color of the dot. */
  color: string;
  /** The number of connections. */
  degree: number;
  /** Whether the title contains the text that is searched for. */
  matches: boolean;
}

/** A connection as it is drawn. */
interface DrawnEdge {
  /** The documents at its ends. */
  from: DrawnNode;
  to: DrawnNode;
  /** What the connection stands for. */
  type: GraphEdgeType;
}

/** Everything that drawing a frame needs, built when the props change. */
interface Model {
  /** The documents. */
  nodes: DrawnNode[];
  /** The connections. */
  edges: DrawnEdge[];
  /** The ids of the documents that each document is connected to. */
  neighbors: Map<string, Set<string>>;
  /** The id of the document that the graph is drawn around, if any. */
  centerId?: string;
  /** Whether a text is searched for. */
  hasQuery: boolean;
  /** The settings of the user. */
  settings: GraphSettings;
  /** The colors of the theme. */
  colors: {
    text: string;
    line: string;
    accent: string;
    halo: string;
    font: string;
  };
}

/** What a pointer that is down is doing. */
interface Gesture {
  /** The document that is dragged, undefined while the graph is dragged. */
  target?: DrawnNode;
  /** The button that is down. */
  button: number;
  /** Where the pointer went down. */
  startX: number;
  startY: number;
  /** Where the pointer was last. */
  lastX: number;
  lastY: number;
  /** Whether the pointer moved further than a click allows. */
  moved: boolean;
}

/** The document that is hovered and how far the others have faded. */
interface Hover {
  /** The document that is hovered, or that was hovered last while fading. */
  target?: DrawnNode;
  /** Whether a document is hovered now. */
  active: boolean;
  /** How far the others have faded, from 0 to 1. */
  amount: number;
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
  /** How the graph looks and moves. */
  settings: GraphSettings;
  /** Called with the document that is clicked, and whether in a new tab. */
  onOpen: (node: GraphNode, newTab: boolean) => void;
  /** Boxes that lie over the graph, such as the legend. */
  children?: React.ReactNode;
}

/**
 * Draws documents as dots and their connections as lines on a canvas. The
 * dots are placed by a simulation that keeps running while the graph is
 * touched: a dot that is dragged pulls its neighbors along. The graph zooms
 * with the wheel, toward the pointer, and is moved by dragging its background
 * or with the arrow keys.
 *
 * The canvas is a picture to assistive technology. The scene offers the same
 * documents as a list of links.
 *
 * @param props the documents, the connections, the settings and the handler.
 * @returns the graph.
 */
export function GraphCanvas({
  nodes,
  edges,
  query,
  centerId,
  settings,
  onOpen,
  children,
}: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const untitled = t("Untitled");

  // The simulation lives as long as the component: when the documents or the
  // connections change, the dots continue from where they are.
  const [layout] = React.useState(() => new ForceLayout([], []));

  // The elements are state, so that effects run when they are there, and
  // refs, through which they are sized and given a cursor.
  const [frame, setFrame] = React.useState<HTMLDivElement | null>(null);
  const [canvas, setCanvas] = React.useState<HTMLCanvasElement | null>(null);
  const frameElement = React.useRef<HTMLDivElement | null>(null);
  const canvasElement = React.useRef<HTMLCanvasElement | null>(null);

  const handleFrame = React.useCallback((element: HTMLDivElement | null) => {
    frameElement.current = element;
    setFrame(element);
  }, []);

  const handleCanvas = React.useCallback(
    (element: HTMLCanvasElement | null) => {
      canvasElement.current = element;
      setCanvas(element);
    },
    []
  );

  const model = React.useRef<Model | undefined>(undefined);
  const view = React.useRef<GraphView>({ x: 0, y: 0, k: 1 });
  const size = React.useRef({ width: 0, height: 0 });
  const hover = React.useRef<Hover>({ active: false, amount: 0 });
  const gesture = React.useRef<Gesture | undefined>(undefined);
  const request = React.useRef<number | undefined>(undefined);
  const lastTime = React.useRef(0);
  const isFitted = React.useRef(true);
  const hasUnfolded = React.useRef(false);
  const structure = React.useRef<
    { nodes: GraphNode[]; edges: GraphEdge[] } | undefined
  >(undefined);

  /** The view that shows the whole graph in the middle of the frame. */
  const fitView = React.useCallback((): GraphView => {
    const { width, height } = size.current;
    const bounds = layout.bounds();
    const spanX = Math.max(bounds.maxX - bounds.minX, 1);
    const spanY = Math.max(bounds.maxY - bounds.minY, 1);
    const k = Math.min(
      Math.max(
        Math.min(
          (width - fitPadding * 2) / spanX,
          (height - fitPadding * 2) / spanY,
          1.6
        ),
        minZoom
      ),
      maxZoom
    );

    return {
      x: width / 2 - ((bounds.minX + bounds.maxX) / 2) * k,
      y: height / 2 - ((bounds.minY + bounds.maxY) / 2) * k,
      k,
    };
  }, [layout]);

  const draw = React.useCallback(() => {
    const context = canvas?.getContext("2d");
    const current = model.current;

    if (!canvas || !context || !current) {
      return;
    }
    paint(context, current, {
      view: view.current,
      hover: hover.current,
      width: size.current.width,
      height: size.current.height,
      ratio: window.devicePixelRatio || 1,
    });
  }, [canvas]);

  /**
   * Moves everything that moves by one frame.
   *
   * @param elapsed the time since the last frame in milliseconds.
   * @returns whether another frame is needed.
   */
  const advance = React.useCallback(
    (elapsed: number): boolean => {
      let isBusy = reducedMotion ? layout.tick(restSteps) : layout.tick();

      const state = hover.current;
      const goal = state.active ? 1 : 0;

      if (state.amount !== goal) {
        const change = reducedMotion ? 1 : elapsed / fadeDuration;
        state.amount =
          goal > state.amount
            ? Math.min(goal, state.amount + change)
            : Math.max(goal, state.amount - change);
        isBusy = true;
      }

      if (isFitted.current && size.current.width > 0) {
        const goalView = fitView();
        const now = view.current;
        const ease = reducedMotion ? 1 : 0.14;
        const next = {
          x: now.x + (goalView.x - now.x) * ease,
          y: now.y + (goalView.y - now.y) * ease,
          k: now.k + (goalView.k - now.k) * ease,
        };
        const isClose =
          Math.abs(goalView.x - next.x) < 0.5 &&
          Math.abs(goalView.y - next.y) < 0.5 &&
          Math.abs(goalView.k - next.k) < 0.002;
        view.current = isClose ? goalView : next;
        isBusy = isBusy || !isClose;
      }
      return isBusy;
    },
    [layout, fitView, reducedMotion]
  );

  // The loop only runs while something moves. Anything that changes the
  // picture calls `start`, which is cheap while the loop is running.
  const start = React.useCallback(() => {
    if (request.current !== undefined) {
      return;
    }
    lastTime.current = performance.now();

    const loop = (time: number) => {
      const elapsed = Math.min(time - lastTime.current, 64);
      lastTime.current = time;
      const isBusy = advance(elapsed);
      draw();
      request.current = isBusy ? requestAnimationFrame(loop) : undefined;
    };
    request.current = requestAnimationFrame(loop);
  }, [advance, draw]);

  React.useEffect(
    () => () => {
      if (request.current !== undefined) {
        cancelAnimationFrame(request.current);
        request.current = undefined;
      }
    },
    [start]
  );

  // Bring the simulation and the things to draw in line with the props.
  React.useEffect(() => {
    const previous = structure.current;
    const hasNewNodes = previous?.nodes !== nodes;
    const hasNewEdges = previous?.edges !== edges;
    structure.current = { nodes, edges };

    if (hasNewNodes) {
      layout.setNodes(nodes.map((node) => node.id));
    }

    if (hasNewNodes || hasNewEdges) {
      layout.setLinks(edges);
      layout.reheat();
    }

    // The first graph unfolds from a small start in the middle.
    if (!hasUnfolded.current && nodes.length) {
      hasUnfolded.current = true;

      if (!reducedMotion) {
        layout.scale(introScale);
      }
    }

    const sections = sectionColors(nodes);
    const needle = query.trim().toLowerCase();
    const degrees = layout.degreeOf;
    const drawn = new Map<string, DrawnNode>();

    nodes.forEach((node, index) => {
      const place = layout.node(node.id);

      if (!place) {
        return;
      }
      const title = node.title || untitled;
      const degree = degrees[index] ?? 0;

      drawn.set(node.id, {
        node,
        place,
        title:
          title.length > maxTitle ? `${title.slice(0, maxTitle - 1)}…` : title,
        radius: nodeRadius(degree, settings.nodeSize),
        color: sections.get(node.id) ?? node.color ?? theme.textTertiary,
        degree,
        matches: !!needle && title.toLowerCase().includes(needle),
      });
    });

    model.current = {
      nodes: [...drawn.values()],
      edges: edges.flatMap((edge) => {
        const from = drawn.get(edge.source);
        const to = drawn.get(edge.target);
        return from && to ? [{ from, to, type: edge.type }] : [];
      }),
      neighbors: neighborsOf(edges),
      centerId,
      hasQuery: !!needle,
      settings,
      colors: {
        text: theme.text,
        line: theme.textTertiary,
        accent: theme.accent,
        halo: theme.backgroundSecondary,
        font: theme.fontFamily,
      },
    };

    // A document that is gone can no longer be hovered or dragged.
    const hovered = hover.current.target;
    if (hovered && !drawn.has(hovered.node.id)) {
      hover.current = { active: false, amount: 0 };
    }

    // Nor does a drag go on: its document may be gone as well.
    const dragged = gesture.current?.target;
    if (dragged) {
      layout.unpin(dragged.node.id);
    }
    gesture.current = undefined;
    start();
  }, [
    layout,
    nodes,
    edges,
    query,
    centerId,
    settings,
    theme,
    untitled,
    reducedMotion,
    start,
  ]);

  const { centerForce, repelForce, linkForce, linkDistance } = settings;

  React.useEffect(() => {
    layout.setForces(
      forcesOf({ centerForce, repelForce, linkForce, linkDistance })
    );
    start();
  }, [layout, centerForce, repelForce, linkForce, linkDistance, start]);

  // The frame fills the height that is left in the window, and the canvas
  // has as many pixels as the frame has on the screen.
  React.useEffect(() => {
    if (!frame || !canvas) {
      return;
    }

    const handleWindowResize = () => {
      const element = frameElement.current;

      if (element) {
        const top = element.getBoundingClientRect().top + window.scrollY;
        const height = Math.max(320, window.innerHeight - top - 24);
        element.style.height = `${height}px`;
      }
    };

    const observer = new ResizeObserver(() => {
      const element = canvasElement.current;

      if (!element) {
        return;
      }
      const ratio = window.devicePixelRatio || 1;
      const width = frame.clientWidth;
      const height = frame.clientHeight;
      const wasEmpty = size.current.width === 0;
      size.current = { width, height };
      element.width = Math.round(width * ratio);
      element.height = Math.round(height * ratio);

      // The first size has no view to ease from.
      if (wasEmpty && width > 0) {
        view.current = fitView();
      }
      draw();
      start();
    });

    handleWindowResize();
    observer.observe(frame);
    window.addEventListener("resize", handleWindowResize);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", handleWindowResize);
    };
  }, [frame, canvas, fitView, draw, start]);

  /** The position of a pointer in the frame. */
  const pointOf = React.useCallback(
    (event: { clientX: number; clientY: number }) => {
      const rect = canvas?.getBoundingClientRect();
      return {
        x: event.clientX - (rect?.left ?? 0),
        y: event.clientY - (rect?.top ?? 0),
      };
    },
    [canvas]
  );

  /** The document under a point of the frame, the one drawn last first. */
  const nodeAt = React.useCallback(
    (x: number, y: number): DrawnNode | undefined => {
      const drawn = model.current?.nodes ?? [];
      const { x: left, y: top, k } = view.current;

      for (let index = drawn.length - 1; index >= 0; index--) {
        const item = drawn[index];
        const reach = Math.max(screenRadius(item.radius, k), 6) + 3;
        const dx = item.place.x * k + left - x;
        const dy = item.place.y * k + top - y;

        if (dx * dx + dy * dy <= reach * reach) {
          return item;
        }
      }
      return undefined;
    },
    []
  );

  const setHovered = React.useCallback(
    (target: DrawnNode | undefined) => {
      const state = hover.current;

      if (target) {
        hover.current = { target, active: true, amount: state.amount };
      } else if (state.active) {
        hover.current = { ...state, active: false };
      }

      if (canvasElement.current) {
        canvasElement.current.style.cursor = target
          ? "pointer"
          : gesture.current
            ? "grabbing"
            : "grab";
      }
      start();
    },
    [start]
  );

  const zoomBy = React.useCallback(
    (factor: number, x?: number, y?: number) => {
      isFitted.current = false;
      view.current = zoomAt(
        view.current,
        x ?? size.current.width / 2,
        y ?? size.current.height / 2,
        factor
      );
      start();
    },
    [start]
  );

  const panBy = React.useCallback(
    (dx: number, dy: number) => {
      isFitted.current = false;
      view.current = {
        ...view.current,
        x: view.current.x + dx,
        y: view.current.y + dy,
      };
      start();
    },
    [start]
  );

  // The wheel zooms toward the pointer, as the graph fills what is left of
  // the window and there is nothing to scroll to. A sideways or shifted
  // wheel moves the graph. React listens passively, so this is bound by hand.
  React.useEffect(() => {
    if (!canvas) {
      return;
    }

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      const dx = event.deltaX * unit;
      const dy = event.deltaY * unit;

      if (!event.ctrlKey && (event.shiftKey || Math.abs(dx) > Math.abs(dy))) {
        panBy(event.shiftKey && !dx ? -dy : -dx, event.shiftKey ? 0 : -dy);
        return;
      }
      const point = pointOf(event);

      // A pinch on a trackpad arrives as a wheel with the control key.
      const speed = event.ctrlKey ? 0.01 : 0.0015;
      zoomBy(Math.exp(-dy * speed), point.x, point.y);
    };

    canvas.addEventListener("wheel", handleWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", handleWheel);
  }, [canvas, panBy, zoomBy, pointOf]);

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== primaryButton && event.button !== middleButton) {
      return;
    }
    const point = pointOf(event);
    const target = nodeAt(point.x, point.y);

    // A middle click on the background is left to the browser.
    if (event.button === middleButton && !target) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.focus({ preventScroll: true });
    gesture.current = {
      target,
      button: event.button,
      startX: point.x,
      startY: point.y,
      lastX: point.x,
      lastY: point.y,
      moved: false,
    };

    if (target && event.button === primaryButton) {
      layout.pin(target.node.id);
    }
    setHovered(target);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const point = pointOf(event);
    const active = gesture.current;

    if (!active) {
      if (event.pointerType !== "touch") {
        setHovered(nodeAt(point.x, point.y));
      }
      return;
    }
    const dx = point.x - active.lastX;
    const dy = point.y - active.lastY;
    active.lastX = point.x;
    active.lastY = point.y;

    if (
      !active.moved &&
      Math.hypot(point.x - active.startX, point.y - active.startY) >
        clickDistance
    ) {
      active.moved = true;
    }

    if (!active.moved || active.button !== primaryButton) {
      return;
    }

    if (active.target) {
      // The neighbors follow through the simulation, which this reheats.
      // The view stops following the graph, or it would move under the hand.
      isFitted.current = false;
      layout.move(
        active.target.node.id,
        dx / view.current.k,
        dy / view.current.k
      );
      start();
      return;
    }
    panBy(dx, dy);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const active = gesture.current;
    gesture.current = undefined;

    if (!active) {
      return;
    }

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const { target } = active;

    if (target) {
      // A dot that was dragged floats back, unless Shift keeps it in place.
      if (!(active.moved && event.shiftKey)) {
        layout.unpin(target.node.id);
      }
      layout.reheat();

      if (!active.moved && event.type === "pointerup") {
        onOpen(
          target.node,
          active.button === middleButton || event.metaKey || event.ctrlKey
        );
      }
    }
    const point = pointOf(event);
    setHovered(
      event.pointerType === "touch" ? undefined : nodeAt(point.x, point.y)
    );
  };

  const handlePointerLeave = () => {
    if (!gesture.current) {
      setHovered(undefined);
    }
  };

  // Keeps the middle button from starting the scrolling of the browser.
  const handleMouseDown = (event: React.MouseEvent) => {
    if (event.button === middleButton) {
      event.preventDefault();
    }
  };

  const handleFit = React.useCallback(() => {
    isFitted.current = true;
    start();
  }, [start]);

  const handleZoomIn = React.useCallback(() => zoomBy(zoomStep), [zoomBy]);

  const handleZoomOut = React.useCallback(() => zoomBy(1 / zoomStep), [zoomBy]);

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }

    switch (event.key) {
      case "ArrowLeft":
        panBy(panStep, 0);
        break;
      case "ArrowRight":
        panBy(-panStep, 0);
        break;
      case "ArrowUp":
        panBy(0, panStep);
        break;
      case "ArrowDown":
        panBy(0, -panStep);
        break;
      case "+":
      case "=":
        handleZoomIn();
        break;
      case "-":
        handleZoomOut();
        break;
      case "0":
        handleFit();
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  return (
    <Frame ref={handleFrame}>
      <Canvas
        ref={handleCanvas}
        role="img"
        tabIndex={0}
        aria-label={t(
          "Graph of documents and their connections. Documents: {{ number }}. Use the arrow keys to move it, and plus and minus to zoom.",
          { number: nodes.length }
        )}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        onMouseDown={handleMouseDown}
        onKeyDown={handleKeyDown}
      />
      {children}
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

/**
 * The radius of a dot on the screen. Dots grow with the zoom, but less than
 * the distances between them, so that a graph that is zoomed out stays
 * readable and one that is zoomed in is not all dots.
 */
function screenRadius(radius: number, zoom: number): number {
  return Math.max(1.5, radius * Math.min(Math.pow(zoom, 0.75), 3));
}

/** Where and how a frame is drawn. */
interface PaintState {
  view: GraphView;
  hover: Hover;
  width: number;
  height: number;
  ratio: number;
}

function paint(
  context: CanvasRenderingContext2D,
  model: Model,
  state: PaintState
): void {
  const { view, hover, width, height, ratio } = state;
  const { settings, colors } = model;
  const focus = hover.amount > 0 ? hover.target : undefined;
  const near = focus ? model.neighbors.get(focus.node.id) : undefined;
  const fade = focus ? hover.amount : 0;
  const thickness = 0.5 + settings.linkThickness * 1.5;
  const x = (item: DrawnNode) => item.place.x * view.k + view.x;
  const y = (item: DrawnNode) => item.place.y * view.k + view.y;

  // The model is rebuilt when the props change, so the hovered document is
  // told by its id, not by the object.
  const focusId = focus?.node.id;
  const isFocus = (item: DrawnNode) => item.node.id === focusId;
  const isLit = (item: DrawnNode) => isFocus(item) || !!near?.has(item.node.id);

  /** How visible a document is: faded by the hover and by the search. */
  const alphaOf = (item: DrawnNode) =>
    (isLit(item) ? 1 : 1 - 0.85 * fade) *
    (model.hasQuery && !item.matches ? 0.25 : 1);

  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  context.lineCap = "round";

  // Lines of one kind are drawn as one path, which is what keeps a large
  // graph fast. The lines of the hovered document are drawn again on top.
  for (const type of edgeTypes) {
    context.beginPath();

    for (const edge of model.edges) {
      if (edge.type === type) {
        context.moveTo(x(edge.from), y(edge.from));
        context.lineTo(x(edge.to), y(edge.to));
      }
    }
    context.setLineDash(type === GraphEdgeType.Parent ? [4, 4] : []);
    context.lineWidth = thickness;
    context.strokeStyle =
      type === GraphEdgeType.Relation ? colors.accent : colors.line;
    context.globalAlpha =
      (type === GraphEdgeType.Parent ? 0.35 : 0.5) *
      (1 - 0.85 * fade) *
      (model.hasQuery ? 0.5 : 1);
    context.stroke();
  }
  context.setLineDash([]);

  if (settings.showArrows && view.k > 0.35) {
    context.beginPath();

    for (const edge of model.edges) {
      if (edge.type !== GraphEdgeType.Parent) {
        arrow(context, x(edge.from), y(edge.from), x(edge.to), y(edge.to), {
          gap: screenRadius(edge.to.radius, view.k) + 1,
          length: 4 + thickness * 2,
        });
      }
    }
    context.fillStyle = colors.line;
    context.globalAlpha = 0.6 * (1 - 0.85 * fade) * (model.hasQuery ? 0.5 : 1);
    context.fill();
  }

  if (focus) {
    context.beginPath();

    for (const edge of model.edges) {
      if (isFocus(edge.from) || isFocus(edge.to)) {
        context.moveTo(x(edge.from), y(edge.from));
        context.lineTo(x(edge.to), y(edge.to));

        if (settings.showArrows && edge.type !== GraphEdgeType.Parent) {
          arrow(context, x(edge.from), y(edge.from), x(edge.to), y(edge.to), {
            gap: screenRadius(edge.to.radius, view.k) + 1,
            length: 5 + thickness * 2,
          });
        }
      }
    }
    context.lineWidth = thickness + 0.75;
    context.strokeStyle = colors.accent;
    context.fillStyle = colors.accent;
    context.globalAlpha = fade;
    context.stroke();
    context.fill();
  }

  for (const item of model.nodes) {
    const radius = screenRadius(item.radius, view.k);
    const left = x(item);
    const top = y(item);

    if (
      left < -radius ||
      top < -radius ||
      left > width + radius ||
      top > height + radius
    ) {
      continue;
    }
    context.globalAlpha = alphaOf(item);
    context.beginPath();
    context.arc(left, top, radius, 0, Math.PI * 2);
    context.fillStyle = item.color;
    context.fill();

    const isCenter = item.node.id === model.centerId;

    // A ring marks the document that the graph is drawn around, the one
    // that is hovered and, thinner, those that are kept in place.
    const isRinged = isCenter || isFocus(item);

    if (isRinged || item.place.pinned) {
      context.beginPath();
      context.arc(left, top, radius + 3, 0, Math.PI * 2);
      context.lineWidth = isRinged ? 2 : 1;
      context.strokeStyle = isRinged ? colors.accent : colors.line;

      if (!isCenter && isFocus(item)) {
        context.globalAlpha = fade;
      }
      context.stroke();
    }
  }

  context.textAlign = "center";
  context.textBaseline = "top";
  context.lineJoin = "round";
  context.lineWidth = 3;
  context.strokeStyle = colors.halo;
  context.fillStyle = colors.text;
  const normalFont = `500 12px ${colors.font}`;
  context.font = normalFont;

  for (const item of model.nodes) {
    const lit = isLit(item);
    const shown = Math.max(
      labelOpacity(view.k, item.degree, settings.textFade),
      lit ? fade : 0,
      item.matches || item.node.id === model.centerId ? 1 : 0
    );
    const alpha = shown * alphaOf(item);

    if (alpha < 0.03) {
      continue;
    }
    const left = x(item);
    const top = y(item) + screenRadius(item.radius, view.k) + 4;

    if (left < -120 || top < -20 || left > width + 120 || top > height) {
      continue;
    }
    context.globalAlpha = alpha;

    if (isFocus(item)) {
      context.font = `600 12px ${colors.font}`;
    }

    // The halo keeps a title readable over the lines behind it.
    context.strokeText(item.title, left, top);
    context.fillText(item.title, left, top);

    if (isFocus(item)) {
      context.font = normalFont;
    }
  }
  context.globalAlpha = 1;
}

/** The size of an arrow and how far its point stays from the end. */
interface ArrowShape {
  gap: number;
  length: number;
}

/** Adds the head of an arrow that points at the end of a line to the path. */
function arrow(
  context: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  shape: ArrowShape
): void {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const distance = Math.hypot(dx, dy);

  if (distance < shape.gap + shape.length) {
    return;
  }
  const ux = dx / distance;
  const uy = dy / distance;
  const tipX = toX - ux * shape.gap;
  const tipY = toY - uy * shape.gap;
  const baseX = tipX - ux * shape.length;
  const baseY = tipY - uy * shape.length;
  const half = shape.length * 0.45;

  context.moveTo(tipX, tipY);
  context.lineTo(baseX - uy * half, baseY + ux * half);
  context.lineTo(baseX + uy * half, baseY - ux * half);
  context.closePath();
}

const Frame = styled.div`
  position: relative;
  height: calc(100vh - 250px);
  min-height: 320px;
  margin-bottom: 24px;
  border: 1px solid ${s("divider")};
  border-radius: 8px;
  background: ${s("backgroundSecondary")};
  overflow: hidden;
`;

const Canvas = styled.canvas`
  display: block;
  width: 100%;
  height: 100%;
  cursor: grab;
  touch-action: none;
  user-select: none;
  outline: none;

  &:focus-visible {
    outline: 2px solid ${s("accent")};
    outline-offset: -2px;
    border-radius: 8px;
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
