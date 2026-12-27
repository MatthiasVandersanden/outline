import styled from "styled-components";
import { s } from "@shared/styles";

/** Form controls of one setting, side by side, wrapping on narrow screens. */
export const Row = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;

  > * {
    flex: 1 1 140px;
    min-width: 0;
    margin: 0;
  }
`;

/** A frame that gives a property value editor the look of an input. */
export const ValueBox = styled.div`
  display: flex;
  align-items: center;
  min-height: 32px;
  padding: 2px 8px;
  border: 1px solid ${s("inputBorder")};
  border-radius: 4px;
  background: ${s("background")};
`;

/** One part of the automation form, "When" or "Do". */
export const Section = styled.section`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border: 1px solid ${s("divider")};
  border-radius: 8px;
`;

/** The heading of a part of the automation form. */
export const SectionLabel = styled.h3`
  margin: 0;
  color: ${s("textTertiary")};
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
`;
