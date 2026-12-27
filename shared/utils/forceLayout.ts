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

/** The distance that a link pulls its nodes to. */
const linkLength = 110;

/** How strongly nodes push each other away. */
const repulsion = 6000;

/** How strongly a link pulls. */
const linkStrength = 0.08;

/** How strongly every node is pulled to the middle. */
const gravity = 0.012;

/** The part of its speed that a node keeps each step. */
const friction = 0.6;

/** The part of the energy that is left after each step. */
const cooling = 0.985;

/** The energy below which the layout is at rest. */
const restEnergy = 0.01;

/** The golden angle, which spreads the starting positions evenly. */
const goldenAngle = Math.PI * (3 - Math.sqrt(5));

/**
 * A small force-directed layout: nodes push each other away, links pull
 * their nodes together and everything is pulled to the middle. The starting
 * positions depend only on the order of the nodes, so the same graph always
 * gets the same layout.
 */
export class ForceLayout {
  /** The nodes with their current positions. */
  readonly nodes: LayoutNode[];

  /**
   * @param ids the ids of the nodes.
   * @param links the connections, links to unknown nodes are ignored.
   */
  constructor(ids: string[], links: LayoutLink[]) {
    this.nodes = ids.map((id, index) => {
      const radius = 12 * Math.sqrt(index + 0.5);
      const angle = index * goldenAngle;

      return {
        id,
        x: radius * Math.cos(angle),
        y: radius * Math.sin(angle),
        vx: 0,
        vy: 0,
        pinned: false,
      };
    });

    const indexes = new Map(ids.map((id, index) => [id, index]));
    this.pairs = links.flatMap((link) => {
      const source = indexes.get(link.source);
      const target = indexes.get(link.target);

      if (source === undefined || target === undefined || source === target) {
        return [];
      }
      const pair: readonly [number, number] = [source, target];
      return [pair];
    });
    this.degrees = ids.map(() => 0);
    for (const [source, target] of this.pairs) {
      this.degrees[source]++;
      this.degrees[target]++;
    }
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

  private readonly pairs: (readonly [number, number])[];

  private readonly degrees: number[];

  private energy = 1;

  private step(): void {
    const { nodes, energy } = this;
    const count = nodes.length;

    for (let i = 0; i < count; i++) {
      const a = nodes[i];

      for (let j = i + 1; j < count; j++) {
        const b = nodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let squared = dx * dx + dy * dy;

        // Nodes at the same place are pushed apart in a fixed direction.
        if (squared < 0.01) {
          dx = 0.1 * (((i + j) % 2) * 2 - 1);
          dy = 0.1;
          squared = dx * dx + dy * dy;
        }

        const force = (repulsion * energy) / squared;
        const distance = Math.sqrt(squared);
        const fx = (dx / distance) * force;
        const fy = (dy / distance) * force;
        a.vx -= fx;
        a.vy -= fy;
        b.vx += fx;
        b.vy += fy;
      }

      a.vx -= a.x * gravity * energy;
      a.vy -= a.y * gravity * energy;
    }

    for (const [source, target] of this.pairs) {
      const a = nodes[source];
      const b = nodes[target];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distance = Math.sqrt(dx * dx + dy * dy) || 0.1;

      // A node with many links is pulled less by each of them.
      const strength =
        (linkStrength * energy) /
        Math.min(this.degrees[source], this.degrees[target]);
      const pull = (distance - linkLength) * strength;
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
      node.x += node.vx;
      node.y += node.vy;
    }

    this.energy *= cooling;
  }
}
