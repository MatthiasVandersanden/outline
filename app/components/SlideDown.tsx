import * as React from "react";
import styled from "styled-components";

/** How long the content takes to slide open or closed, in milliseconds. */
const duration = 180;

interface Props {
  /** Whether the content is shown. */
  open: boolean;
  /** The content that slides open and closed. */
  children: React.ReactNode;
}

/**
 * Content that slides open and closed. The content is not rendered while it
 * is closed, and nothing moves for users that prefer reduced motion.
 *
 * @param props whether the content is shown, and the content.
 * @returns the sliding content, or null while it is closed.
 */
export function SlideDown({ open, children }: Props) {
  const [isRendered, setRendered] = React.useState(open);
  const [isExpanded, setExpanded] = React.useState(open);
  const [isSettled, setSettled] = React.useState(open);

  React.useEffect(() => {
    if (!open) {
      setExpanded(false);
      setSettled(false);
      const timeout = setTimeout(() => setRendered(false), duration);
      return () => clearTimeout(timeout);
    }

    setRendered(true);

    // The closed state has to be painted once for the transition to run.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setExpanded(true));
    });
    const timeout = setTimeout(() => setSettled(true), duration + 50);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
    };
  }, [open]);

  if (!isRendered) {
    return null;
  }

  return (
    <Slide $expanded={isExpanded}>
      <Content $clipped={!isSettled}>{children}</Content>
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
