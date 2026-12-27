import { Observer } from "mobx-react";
import * as React from "react";
import styled from "styled-components";

/** How long the content takes to slide open or closed, in milliseconds. */
const duration = 180;

/**
 * Where the content is in its life: not rendered, rendered but still closed
 * for one paint, sliding open, open, or sliding closed.
 */
type Phase = "closed" | "entering" | "opening" | "open" | "closing";

interface Props {
  /** Whether the content is shown. */
  open: boolean;
  /**
   * The content that slides open and closed. Pass a function for content that
   * is expensive to build: it is not called while the content is closed. The
   * function is observed, so it may read from the stores.
   */
  children: React.ReactNode | (() => React.ReactNode);
}

/**
 * Content that slides open and closed. The content is not rendered while it
 * is closed, it cannot be reached while it slides closed, and nothing moves
 * for users that prefer reduced motion.
 *
 * @param props whether the content is shown, and the content.
 * @returns the sliding content, or null while it is closed.
 */
export function SlideDown({ open, children }: Props) {
  const [phase, setPhase] = React.useState<Phase>(open ? "open" : "closed");
  const [wasOpen, setWasOpen] = React.useState(open);

  if (wasOpen !== open) {
    setWasOpen(open);

    if (open) {
      setPhase(phase === "closing" ? "opening" : "entering");
    } else if (phase !== "closed") {
      setPhase("closing");
    }
  }

  React.useEffect(() => {
    if (phase === "entering") {
      // The closed state has to be painted once for the transition to run.
      let frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => setPhase("opening"));
      });
      return () => cancelAnimationFrame(frame);
    }

    if (phase === "opening") {
      const timeout = setTimeout(() => setPhase("open"), duration + 50);
      return () => clearTimeout(timeout);
    }

    if (phase === "closing") {
      const timeout = setTimeout(() => setPhase("closed"), duration);
      return () => clearTimeout(timeout);
    }

    return undefined;
  }, [phase]);

  if (phase === "closed") {
    return null;
  }

  return (
    <Slide
      $expanded={phase === "opening" || phase === "open"}
      inert={phase === "closing"}
    >
      <Content $clipped={phase !== "open"}>
        {typeof children === "function" ? (
          <Observer>{() => <>{children()}</>}</Observer>
        ) : (
          children
        )}
      </Content>
    </Slide>
  );
}

const Slide = styled.div<{ $expanded: boolean }>`
  display: grid;
  grid-template-rows: ${(props) => (props.$expanded ? "1fr" : "0fr")};
  opacity: ${(props) => (props.$expanded ? 1 : 0)};
  transition:
    grid-template-rows ${duration}ms ease,
    opacity ${duration}ms ease;

  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`;

// Open content is not clipped, so that focus rings and shadows show whole.
const Content = styled.div<{ $clipped: boolean }>`
  min-width: 0;
  min-height: 0;
  overflow: ${(props) => (props.$clipped ? "hidden" : "visible")};
`;
