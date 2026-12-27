/** A point that the layout moves. */
export interface LayoutNode {
  /** The id of the node. */
  id: string;
  /** The horizontal position. */
  x: number;
  /** The vertical position. */
  y: number;
  /** The horizontal speed. */
  vx: number;
  /** The vertical speed. */
  vy: number;
  /** Whether the node keeps its position, for example while it is dragged. */
  pinned: boolean;
}

/** A connection that pulls two nodes together. */
export interface LayoutLink {
  /** The id of the node at one end. */
  source: string;
  /** The id of the node at the other end. */
  target: string;
}

/** The rectangle that holds all nodes of a layout. */
export interface LayoutBounds {
  /** The smallest horizontal position. */
  minX: number;
  /** The smallest vertical position. */
  minY: number;
  /** The largest horizontal position. */
  maxX: number;
  /** The largest vertical position. */
  maxY: number;
}

/** The strengths of the forces of a layout. */
export interface ForceSettings {
  /** How strongly every node is pulled to the middle. */
  center: number;
  /** How strongly nodes push each other away. */
  repel: number;
  /** How strongly a link pulls. */
  link: number;
  /** The distance that a link pulls its nodes to. */
  distance: number;
}

/** The forces of a layout that was given none. */
export const defaultForces: ForceSettings = {
  center: 0.012,
  repel: 6000,
  link: 0.08,
  distance: 110,
};

/**
 * The number of nodes above which the push between nodes is approximated:
 * nodes that are far away are then pushed by as a group.
 */
export const exactRepulsionLimit = 300;

/**
 * How far away a group of nodes must be, as its size divided by the
 * distance, to push as one. A larger value is faster and less exact.
 */
export const defaultTheta = 0.9;

/** The deepest that the tree of groups goes, for nodes at the same place. */
const maxTreeDepth = 24;

/** The part of its speed that a node keeps each step. */
const friction = 0.6;

/** The part of the energy that is left after each step. */
const cooling = 0.985;

/** The farthest that a node moves in one step. */
const maxSpeed = 200;

/** The energy below which the layout is at rest. */
const restEnergy = 0.01;

/** The golden angle, which spreads the starting positions evenly. */
const goldenAngle = Math.PI * (3 - Math.sqrt(5));

/** A point that pushes other points away. */
export interface PushPoint {
  /** The horizontal position. */
  x: number;
  /** The vertical position. */
  y: number;
}

/**
 * How hard every point is pushed by all others. Each pair pushes with the
 * strength divided by the square of the distance.
 *
 * @param points the points.
 * @param strength how strongly two points push each other away.
 * @param theta zero to add up every pair, more to let groups of points that
 * are far away push as one, see `defaultTheta`.
 * @param out where to write the result, a new array if not given.
 * @returns the horizontal and the vertical push of each point, in turn.
 */
export function repulsion(
  points: readonly PushPoint[],
  strength: number,
  theta = 0,
  out = new Float64Array(points.length * 2)
): Float64Array {
  out.fill(0);

  if (theta > 0) {
    approximateRepulsion(points, strength, theta, out);
    return out;
  }
  const count = points.length;

  for (let i = 0; i < count; i++) {
    const a = points[i];

    for (let j = i + 1; j < count; j++) {
      const b = points[j];
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let squared = dx * dx + dy * dy;

      // Points at the same place are pushed apart in a fixed direction.
      if (squared < 0.01) {
        dx = 0.1 * (((i + j) % 2) * 2 - 1);
        dy = 0.1;
        squared = dx * dx + dy * dy;
      }

      const force = strength / squared;
      const distance = Math.sqrt(squared);
      const fx = (dx / distance) * force;
      const fy = (dy / distance) * force;
      out[i * 2] -= fx;
      out[i * 2 + 1] -= fy;
      out[j * 2] += fx;
      out[j * 2 + 1] += fy;
    }
  }
  return out;
}

/**
 * A small force-directed layout: nodes push each other away, links pull
 * their nodes together and everything is pulled to the middle. The starting
 * positions depend only on the order of the nodes, so the same graph always
 * gets the same layout.
 */
export class ForceLayout {
  /**
   * Places the nodes at their starting positions.
   *
   * @param ids the ids of the nodes.
   * @param links the connections, links to unknown nodes are ignored.
   */
  constructor(ids: string[], links: LayoutLink[]) {
    this.setNodes(ids);
    this.setLinks(links);
    this.energy = 1;
  }

  /** The nodes with their current positions. */
  get nodes(): readonly LayoutNode[] {
    return this.items;
  }

  /**
   * Replaces the nodes. A node that the layout already has keeps its
   * position, so that a graph that changes continues from where it was.
   * The connections are removed: call `setLinks` after this.
   *
   * @param ids the ids of the nodes.
   */
  setNodes(ids: string[]): void {
    const previous = new Map(this.items.map((node) => [node.id, node]));

    this.items = ids.map((id, index) => {
      const radius = 12 * Math.sqrt(index + 0.5);
      const angle = index * goldenAngle;

      return (
        previous.get(id) ?? {
          id,
          x: radius * Math.cos(angle),
          y: radius * Math.sin(angle),
          vx: 0,
          vy: 0,
          pinned: false,
        }
      );
    });
    this.indexes.clear();
    this.items.forEach((node, index) => this.indexes.set(node.id, index));
    this.setLinks([]);
  }

  /**
   * Replaces the connections. The nodes keep their positions, so the layout
   * changes from where it is. Call `reheat` to let the nodes move to the new
   * connections.
   *
   * @param links the connections, links to unknown nodes are ignored.
   */
  setLinks(links: LayoutLink[]): void {
    this.pairs = links.flatMap((link) => {
      const source = this.indexes.get(link.source);
      const target = this.indexes.get(link.target);

      if (source === undefined || target === undefined || source === target) {
        return [];
      }
      const pair: readonly [number, number] = [source, target];
      return [pair];
    });
    this.degrees = this.nodes.map(() => 0);
    for (const [source, target] of this.pairs) {
      this.degrees[source]++;
      this.degrees[target]++;
    }
  }

  /**
   * Changes the strengths of the forces and gives the layout energy, so that
   * the nodes move to where the new forces put them.
   *
   * @param forces the strengths to change, the others stay as they are.
   */
  setForces(forces: Partial<ForceSettings>): void {
    const next = { ...this.forces };

    for (const key of forceKeys) {
      const value = forces[key];

      if (value !== undefined && Number.isFinite(value) && value >= 0) {
        next[key] = value;
      }
    }
    this.forces = next;
    this.reheat();
  }

  /**
   * Moves all nodes toward or away from the middle, for example to let the
   * graph unfold from a small start.
   *
   * @param factor what the distance of each node to the middle is multiplied by.
   */
  scale(factor: number): void {
    if (!Number.isFinite(factor) || factor <= 0) {
      return;
    }

    for (const node of this.nodes) {
      node.x *= factor;
      node.y *= factor;
    }
  }

  /**
   * The number of connections of each node, in the order of the nodes.
   *
   * @returns the numbers, which must not be changed.
   */
  get degreeOf(): readonly number[] {
    return this.degrees;
  }

  /**
   * The node with an id.
   *
   * @param id the id of the node.
   * @returns the node, or undefined if the layout has none with the id.
   */
  node(id: string): LayoutNode | undefined {
    const index = this.indexes.get(id);
    return index === undefined ? undefined : this.nodes[index];
  }

  /**
   * Keeps a node where it is, for example while it is dragged.
   *
   * @param id the id of the node.
   */
  pin(id: string): void {
    const node = this.node(id);
    if (node) {
      node.pinned = true;
    }
  }

  /**
   * Lets a node move with the layout again.
   *
   * @param id the id of the node.
   */
  unpin(id: string): void {
    const node = this.node(id);
    if (node) {
      node.pinned = false;
    }
  }

  /**
   * Moves a node by hand and gives the layout energy, so that the other nodes
   * follow.
   *
   * @param id the id of the node.
   * @param dx the horizontal distance.
   * @param dy the vertical distance.
   */
  move(id: string, dx: number, dy: number): void {
    const node = this.node(id);
    if (!node) {
      return;
    }
    node.x += dx;
    node.y += dy;
    this.reheat();
  }

  /** Whether the nodes still move. */
  get isMoving(): boolean {
    return this.energy >= restEnergy && this.nodes.length > 1;
  }

  /**
   * Moves the nodes a number of steps, or until they are at rest.
   *
   * @param steps the most steps to take.
   * @returns whether the nodes still move.
   */
  tick(steps = 1): boolean {
    for (let step = 0; step < steps && this.isMoving; step++) {
      this.step();
    }
    return this.isMoving;
  }

  /** Gives the layout energy again, after a node was moved by hand. */
  reheat(): void {
    this.energy = Math.max(this.energy, 0.3);
  }

  /**
   * The rectangle that holds all nodes.
   *
   * @returns the bounds, all zero for a layout without nodes.
   */
  bounds(): LayoutBounds {
    if (!this.nodes.length) {
      return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    }

    const xs = this.nodes.map((node) => node.x);
    const ys = this.nodes.map((node) => node.y);

    return {
      minX: Math.min(...xs),
      minY: Math.min(...ys),
      maxX: Math.max(...xs),
      maxY: Math.max(...ys),
    };
  }

  private items: LayoutNode[] = [];

  private readonly indexes = new Map<string, number>();

  private pairs: (readonly [number, number])[] = [];

  private degrees: number[] = [];

  private energy = 1;

  private forces: ForceSettings = defaultForces;

  private pushes = new Float64Array(0);

  private step(): void {
    const { nodes, energy, forces } = this;
    const count = nodes.length;

    if (this.pushes.length !== count * 2) {
      this.pushes = new Float64Array(count * 2);
    }
    const pushes = repulsion(
      nodes,
      forces.repel * energy,
      count > exactRepulsionLimit ? defaultTheta : 0,
      this.pushes
    );

    for (let i = 0; i < count; i++) {
      const node = nodes[i];
      node.vx += pushes[i * 2] - node.x * forces.center * energy;
      node.vy += pushes[i * 2 + 1] - node.y * forces.center * energy;
    }

    for (const [source, target] of this.pairs) {
      const a = nodes[source];
      const b = nodes[target];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distance = Math.sqrt(dx * dx + dy * dy) || 0.1;

      // A node with many links is pulled less by each of them.
      const strength =
        (forces.link * energy) /
        Math.min(this.degrees[source], this.degrees[target]);
      const pull = (distance - forces.distance) * strength;
      const fx = (dx / distance) * pull;
      const fy = (dy / distance) * pull;
      a.vx += fx;
      a.vy += fy;
      b.vx -= fx;
      b.vy -= fy;
    }

    for (const node of nodes) {
      if (node.pinned) {
        node.vx = 0;
        node.vy = 0;
        continue;
      }
      node.vx *= friction;
      node.vy *= friction;

      // Nodes that start close together push each other very hard, the limit
      // keeps one step from throwing them far out of the graph.
      const speed = Math.hypot(node.vx, node.vy);
      if (speed > maxSpeed) {
        node.vx *= maxSpeed / speed;
        node.vy *= maxSpeed / speed;
      }
      node.x += node.vx;
      node.y += node.vy;
    }

    this.energy *= cooling;
  }
}

/** A square part of the plane and the points in it. */
interface Cell {
  /** The middle of the square. */
  cx: number;
  cy: number;
  /** Half the length of a side. */
  half: number;
  /** The number of points in the square. */
  mass: number;
  /** The sum of the positions of the points, for their center. */
  sumX: number;
  sumY: number;
  /** The quarters of the square, if it is divided. */
  children?: (Cell | undefined)[];
  /** The indexes of the points, if it is not divided. */
  members: number[];
}

function approximateRepulsion(
  points: readonly PushPoint[],
  strength: number,
  theta: number,
  out: Float64Array
): void {
  const count = points.length;

  if (count < 2) {
    return;
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }

  const root: Cell = {
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    half: Math.max(maxX - minX, maxY - minY) / 2 + 1,
    mass: 0,
    sumX: 0,
    sumY: 0,
    members: [],
  };

  for (let index = 0; index < count; index++) {
    insert(root, points, index, 0);
  }

  // A stack instead of recursion, as this runs for every point every step.
  const stack: Cell[] = [];

  for (let index = 0; index < count; index++) {
    const point = points[index];
    stack.push(root);

    for (let cell = stack.pop(); cell; cell = stack.pop()) {
      const dx = cell.sumX / cell.mass - point.x;
      const dy = cell.sumY / cell.mass - point.y;
      const squared = dx * dx + dy * dy;
      const size = cell.half * 2;

      if (cell.children && size * size >= theta * theta * squared) {
        for (const child of cell.children) {
          if (child) {
            stack.push(child);
          }
        }
        continue;
      }

      if (cell.children) {
        // Far enough away: all points of the square push as one.
        const force = (strength * cell.mass) / squared;
        const distance = Math.sqrt(squared);
        out[index * 2] -= (dx / distance) * force;
        out[index * 2 + 1] -= (dy / distance) * force;
        continue;
      }

      for (const other of cell.members) {
        if (other === index) {
          continue;
        }
        let ox = points[other].x - point.x;
        let oy = points[other].y - point.y;
        let apart = ox * ox + oy * oy;

        // The same fixed direction as when every pair is added up.
        if (apart < 0.01) {
          const sign = other > index ? 1 : -1;
          ox = sign * 0.1 * (((index + other) % 2) * 2 - 1);
          oy = sign * 0.1;
          apart = ox * ox + oy * oy;
        }
        const force = strength / apart;
        const distance = Math.sqrt(apart);
        out[index * 2] -= (ox / distance) * force;
        out[index * 2 + 1] -= (oy / distance) * force;
      }
    }
  }
}

function insert(
  cell: Cell,
  points: readonly PushPoint[],
  index: number,
  depth: number
): void {
  const point = points[index];
  cell.mass++;
  cell.sumX += point.x;
  cell.sumY += point.y;

  if (!cell.children) {
    cell.members.push(index);

    if (cell.members.length === 1 || depth >= maxTreeDepth) {
      return;
    }

    // The square holds two points now, so it is divided and both move down.
    const members = cell.members;
    cell.members = [];
    cell.children = [undefined, undefined, undefined, undefined];

    for (const member of members) {
      insertBelow(cell, points, member, depth);
    }
    return;
  }
  insertBelow(cell, points, index, depth);
}

function insertBelow(
  cell: Cell,
  points: readonly PushPoint[],
  index: number,
  depth: number
): void {
  if (!cell.children) {
    return;
  }
  const point = points[index];
  const east = point.x >= cell.cx ? 1 : 0;
  const south = point.y >= cell.cy ? 1 : 0;
  const quarter = east + south * 2;
  const half = cell.half / 2;
  const child: Cell = cell.children[quarter] ?? {
    cx: cell.cx + (east ? half : -half),
    cy: cell.cy + (south ? half : -half),
    half,
    mass: 0,
    sumX: 0,
    sumY: 0,
    members: [],
  };
  cell.children[quarter] = child;
  insert(child, points, index, depth + 1);
}

const forceKeys = ["center", "repel", "link", "distance"] as const;
