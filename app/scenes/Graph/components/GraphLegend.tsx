import { CollapsedIcon, ExpandedIcon } from "outline-icons";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { s } from "@shared/styles";
import { GraphEdgeType } from "@shared/types";
import NudeButton from "~/components/NudeButton";

/** The most colors that the legend lists. */
const maxEntries = 10;

/** A color of the graph and what it stands for. */
export interface LegendItem {
  /** The id of the document or collection. */
  id: string;
  /** The color. */
  color: string;
  /** The title of the document or the name of the collection. */
  label: string;
}

interface Props {
  /** The colors and what they stand for. */
  items: LegendItem[];
  /** The kinds of connection that the graph shows. */
  edgeTypes: GraphEdgeType[];
  /** Whether the box is open. */
  open: boolean;
  /** Called to open or close the box. */
  onToggle: () => void;
}

/**
 * A small box over the graph that tells what the colors of the dots and the
 * styles of the lines stand for. It can be closed to a single line.
 *
 * @param props the colors, the kinds of connection and the open state.
 * @returns the box.
 */
export function GraphLegend({ items, edgeTypes, open, onToggle }: Props) {
  const { t } = useTranslation();
  const names: Record<GraphEdgeType, string> = {
    [GraphEdgeType.Link]: t("Link in the text"),
    [GraphEdgeType.Parent]: t("Nesting"),
    [GraphEdgeType.Relation]: t("Relation"),
  };
  const shown = items.slice(0, maxEntries);

  return (
    <Box>
      <Toggle onClick={onToggle} aria-expanded={open}>
        {open ? <ExpandedIcon size={18} /> : <CollapsedIcon size={18} />}
        {t("Legend")}
      </Toggle>
      {open && (
        <List>
          {shown.map((item) => (
            <li key={item.id}>
              <Dot style={{ background: item.color }} aria-hidden />
              <span>{item.label}</span>
            </li>
          ))}
          {items.length > shown.length && (
            <li>
              <Dot aria-hidden />
              <span>
                {t("Others: {{ number }}", {
                  number: items.length - shown.length,
                })}
              </span>
            </li>
          )}
          {edgeTypes.map((type) => (
            <li key={type}>
              <Line $type={type} aria-hidden />
              <span>{names[type]}</span>
            </li>
          ))}
        </List>
      )}
    </Box>
  );
}

const Box = styled.div`
  position: absolute;
  inset-inline-start: 12px;
  bottom: 12px;
  max-width: 240px;
  padding: 4px;
  border: 1px solid ${s("divider")};
  border-radius: 8px;
  background: ${s("background")};
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
  color: ${s("textSecondary")};
  font-size: 13px;
`;

const Toggle = styled(NudeButton)`
  display: flex;
  align-items: center;
  gap: 2px;
  width: auto;
  height: 24px;
  padding-inline-end: 8px;
  color: ${s("textSecondary")};
  font-size: 13px;
  font-weight: 500;
`;

const List = styled.ul`
  margin: 4px 0 2px;
  padding: 0 8px;
  list-style: none;

  li {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    line-height: 22px;
  }

  span:last-child {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

const Dot = styled.span`
  flex-shrink: 0;
  width: 10px;
  height: 10px;
  margin: 0 4px;
  border-radius: 50%;
  background: ${s("textTertiary")};
`;

// A short line in the style of the connections of its kind.
const Line = styled.span<{ $type: GraphEdgeType }>`
  flex-shrink: 0;
  width: 18px;
  border-top: 2px
    ${(props) => (props.$type === GraphEdgeType.Parent ? "dashed" : "solid")}
    ${(props) =>
      props.$type === GraphEdgeType.Relation ? s("accent") : s("textTertiary")};
`;
