import { observer } from "mobx-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled, { useTheme } from "styled-components";
import { s } from "@shared/styles";
import type { ChartConfig } from "@shared/types";
import { ChartAggregate, ChartType } from "@shared/types";
import { chartPoints, groupRows } from "@shared/utils/grouping";
import NudeButton from "~/components/NudeButton";
import { formatNumber } from "~/components/Properties/PropertyValueEditor";
import { categoryProperty, useGroupLabel } from "./Groups";
import { Empty } from "./Layouts";
import type { LayoutProps } from "./types";

/** The chart that a view shows until it is configured. */
export const defaultChart: ChartConfig = {
  type: ChartType.Bar,
  aggregate: ChartAggregate.Count,
};

/**
 * The colors of the slices of a donut, in a fixed order, for the light and
 * the dark theme. Adjacent colors stay apart for color-blind readers.
 */
const sliceColors = {
  light: [
    "#257de0",
    "#f47230",
    "#00b894",
    "#f2a600",
    "#ee7fac",
    "#008a17",
    "#6a4ce2",
  ],
  dark: [
    "#338ced",
    "#e76624",
    "#00a888",
    "#d28e05",
    "#e24d8b",
    "#0aac23",
    "#9887ef",
  ],
};

/** The size of the drawing in SVG units. It scales to the width it gets. */
const width = 640;
const height = 260;
const plot = { top: 20, right: 12, bottom: 34, left: 44 };

/** The widest a bar gets, so that few bars do not become blocks. */
const maxBarWidth = 48;

/** One category of a chart, ready to draw. */
interface Datum {
  /** The key of the group. */
  key: string;
  /** The name of the group. */
  name: string;
  /** The number that the mark shows. */
  value: number;
  /** The color of the mark, for the charts that color by category. */
  color: string;
}

/**
 * Round the top of an axis up to a number that divides into even steps.
 *
 * @param max the largest value of the chart.
 * @returns the top of the axis and the values of its grid lines.
 */
export function axisTicks(max: number): number[] {
  if (max <= 0) {
    return [0, 1];
  }
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step =
    [1, 2, 5]
      .map((factor) => factor * power)
      .find((candidate) => candidate >= rough) ?? power * 10;
  const top = Math.ceil(max / step) * step;

  return Array.from({ length: Math.round(top / step) + 1 }, (_, index) =>
    Number((index * step).toPrecision(12))
  );
}

const truncate = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

interface PlotProps {
  /** The categories, in order. */
  data: Datum[];
  /** The index of the category under the pointer, if any. */
  active: number | null;
  /** Sets the category under the pointer. */
  onActive: (index: number | null) => void;
}

// The marks start at zero, so a negative value is drawn as none. Its number
// is still shown in the label and in the table.
const drawn = (datum: Datum) => Math.max(datum.value, 0);

/** Bars or a line over a shared value axis. */
function AxisPlot({
  data,
  active,
  onActive,
  line,
}: PlotProps & { line: boolean }) {
  const ticks = axisTicks(Math.max(...data.map(drawn)));
  const top = ticks[ticks.length - 1];
  const innerWidth = width - plot.left - plot.right;
  const innerHeight = height - plot.top - plot.bottom;
  const band = innerWidth / data.length;
  const barWidth = Math.min(band * 0.6, maxBarWidth);
  const x = (index: number) => plot.left + band * (index + 0.5);
  const y = (value: number) => plot.top + innerHeight * (1 - value / top);
  const labelLength = Math.max(Math.floor(band / 7), 3);

  // A label on every mark only while there is room for them.
  const withValues = data.length <= 12;

  return (
    <>
      {ticks.map((tick) => (
        <g key={tick}>
          <GridLine
            x1={plot.left}
            x2={width - plot.right}
            y1={y(tick)}
            y2={y(tick)}
          />
          <AxisText x={plot.left - 8} y={y(tick)} dy="0.32em" textAnchor="end">
            {formatNumber(tick)}
          </AxisText>
        </g>
      ))}
      {line && (
        <LinePath
          points={data
            .map((datum, index) => `${x(index)},${y(drawn(datum))}`)
            .join(" ")}
        />
      )}
      {data.map((datum, index) => (
        <g key={datum.key}>
          {line ? (
            <Marker
              cx={x(index)}
              cy={y(drawn(datum))}
              r={active === index ? 6 : 4}
            />
          ) : (
            <Bar
              d={barPath(
                x(index) - barWidth / 2,
                y(drawn(datum)),
                barWidth,
                y(0) - y(drawn(datum))
              )}
              $dimmed={active !== null && active !== index}
            />
          )}
          {withValues && (
            <ValueText x={x(index)} y={y(drawn(datum)) - 8} textAnchor="middle">
              {formatNumber(datum.value)}
            </ValueText>
          )}
          <AxisText
            x={x(index)}
            y={height - plot.bottom + 18}
            textAnchor="middle"
          >
            {truncate(datum.name, labelLength)}
          </AxisText>

          {/* The whole band is the target, not only the mark. */}
          <rect
            x={plot.left + band * index}
            y={plot.top}
            width={band}
            height={innerHeight}
            fill="transparent"
            onMouseEnter={() => onActive(index)}
            onMouseLeave={() => onActive(null)}
          >
            <title>{`${datum.name}: ${formatNumber(datum.value)}`}</title>
          </rect>
        </g>
      ))}
    </>
  );
}

// A bar that is rounded at its top and square on the baseline.
function barPath(x: number, y: number, w: number, h: number): string {
  const radius = Math.min(4, w / 2, h);
  return [
    `M${x},${y + h}`,
    `V${y + radius}`,
    `Q${x},${y} ${x + radius},${y}`,
    `H${x + w - radius}`,
    `Q${x + w},${y} ${x + w},${y + radius}`,
    `V${y + h}`,
    "Z",
  ].join(" ");
}

/** A ring with one slice for each category. */
function DonutPlot({ data, active, onActive }: PlotProps) {
  const total = data.reduce((sum, datum) => sum + drawn(datum), 0);
  const hovered = active === null ? undefined : data[active];
  const cx = height / 2;
  const cy = height / 2;
  const outer = height / 2 - 12;
  const inner = outer * 0.62;

  // Each slice starts where the slices before it end, from twelve o'clock.
  const sweeps = data.map((datum) =>
    total ? (drawn(datum) / total) * Math.PI * 2 : 0
  );
  const starts = sweeps.map(
    (_, index) =>
      -Math.PI / 2 + sweeps.slice(0, index).reduce((sum, item) => sum + item, 0)
  );

  const point = (radius: number, at: number) =>
    `${cx + radius * Math.cos(at)},${cy + radius * Math.sin(at)}`;

  return (
    <>
      {data.map((datum, index) => {
        const sweep = sweeps[index];
        if (!sweep) {
          return null;
        }
        const from = starts[index];

        // A full ring cannot be drawn as one arc.
        const to = from + Math.min(sweep, Math.PI * 2 - 0.0001);
        const large = sweep > Math.PI ? 1 : 0;

        return (
          <Slice
            key={datum.key}
            d={[
              `M${point(outer, from)}`,
              `A${outer},${outer} 0 ${large} 1 ${point(outer, to)}`,
              `L${point(inner, to)}`,
              `A${inner},${inner} 0 ${large} 0 ${point(inner, from)}`,
              "Z",
            ].join(" ")}
            fill={datum.color}
            $dimmed={active !== null && active !== index}
            onMouseEnter={() => onActive(index)}
            onMouseLeave={() => onActive(null)}
          >
            <title>{`${datum.name}: ${formatNumber(datum.value)}`}</title>
          </Slice>
        );
      })}
      <TotalText x={cx} y={cy} textAnchor="middle" dy="0.1em">
        {formatNumber(hovered ? hovered.value : total)}
      </TotalText>
      <AxisText x={cx} y={cy + 22} textAnchor="middle">
        {hovered ? truncate(hovered.name, 18) : ""}
      </AxisText>
    </>
  );
}

/**
 * Shows one number for each group of rows as a bar chart, a line chart or a
 * donut. The number is the count of the rows, or the sum or average of a
 * number property. The same numbers can be read as a table.
 *
 * @param props the rows and the view.
 * @returns the chart.
 */
export const ChartLayout = observer(function ChartLayout_(props: LayoutProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const label = useGroupLabel();
  const { rows, definitions, view } = props;
  const [active, setActive] = React.useState<number | null>(null);
  const [asTable, setAsTable] = React.useState(false);
  const config = view.chart ?? defaultChart;
  const property = categoryProperty(definitions, view.groupBy);

  if (!property) {
    return (
      <Empty>
        {t(
          "A chart needs a property to split the documents by. Add a select property, or choose one under Group in the view settings."
        )}
      </Empty>
    );
  }

  const palette = theme.isDark ? sliceColors.dark : sliceColors.light;
  const named = chartPoints(groupRows(rows, property), config).map((point) => ({
    ...point,
    ...label(property, point.key),
  }));

  // A donut reads up to seven slices. The smallest ones become one slice.
  const isDonut = config.type === ChartType.Donut;
  const largest =
    isDonut && named.length > palette.length
      ? new Set(
          [...named]
            .sort((a, b) => b.value - a.value)
            .slice(0, palette.length - 1)
            .map((point) => point.key)
        )
      : undefined;
  const kept = named.filter((point) => !largest || largest.has(point.key));
  const rest = named.filter((point) => largest && !largest.has(point.key));
  const data: Datum[] = kept.map((point, index) => ({
    key: point.key,
    name: point.name,
    value: point.value,
    color: palette[index % palette.length],
  }));
  if (rest.length) {
    data.push({
      key: "\u0000other",
      name: t("Other"),
      value: rest.reduce((sum, point) => sum + point.value, 0),
      color: theme.textTertiary,
    });
  }

  if (!data.length) {
    return <Empty>{t("No documents to show.")}</Empty>;
  }

  const measure =
    config.aggregate === ChartAggregate.Count || !config.valueProperty
      ? t("Documents")
      : (definitions.find((item) => item.id === config.valueProperty)?.name ??
        t("Value"));
  const total = data.reduce((sum, datum) => sum + datum.value, 0);

  return (
    <Wrapper>
      <Caption>
        <span>
          {t("{{ measure }} by {{ name }}", { measure, ...property })}
        </span>
        <TableToggle
          onClick={() => setAsTable(!asTable)}
          aria-pressed={asTable}
        >
          {asTable ? t("Show chart") : t("Show as table")}
        </TableToggle>
      </Caption>
      {asTable ? (
        <DataTable>
          <thead>
            <tr>
              <th scope="col">{property.name}</th>
              <th scope="col">{measure}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((datum) => (
              <tr key={datum.key}>
                <th scope="row">{datum.name}</th>
                <td>{formatNumber(datum.value)}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      ) : (
        <Figure>
          <svg
            viewBox={`0 0 ${isDonut ? height : width} ${height}`}
            role="img"
            aria-label={t("{{ measure }} by {{ name }}", {
              measure,
              ...property,
            })}
            style={isDonut ? { maxWidth: height } : undefined}
          >
            {isDonut ? (
              <DonutPlot data={data} active={active} onActive={setActive} />
            ) : (
              <AxisPlot
                data={data}
                active={active}
                onActive={setActive}
                line={config.type === ChartType.Line}
              />
            )}
          </svg>
          {isDonut && (
            <Legend>
              {data.map((datum, index) => (
                <LegendItem
                  key={datum.key}
                  onMouseEnter={() => setActive(index)}
                  onMouseLeave={() => setActive(null)}
                >
                  <Swatch style={{ background: datum.color }} />
                  <LegendName>{datum.name}</LegendName>
                  <LegendValue>
                    {formatNumber(datum.value)}
                    {total > 0 &&
                      ` · ${Math.round((datum.value / total) * 100)}%`}
                  </LegendValue>
                </LegendItem>
              ))}
            </Legend>
          )}
        </Figure>
      )}
    </Wrapper>
  );
});

const Wrapper = styled.div`
  padding: 4px 4px 8px;
`;

const Caption = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 2px 8px;
  color: ${s("textSecondary")};
  font-size: 13px;
  font-weight: 500;
`;

const TableToggle = styled(NudeButton)`
  width: auto;
  height: 24px;
  padding: 0 6px;
  border-radius: 4px;
  color: ${s("textTertiary")};
  font-size: 12px;
  line-height: 20px;

  &:hover {
    background: ${s("backgroundSecondary")};
    color: ${s("textSecondary")};
  }

  @media print {
    display: none;
  }
`;

const Figure = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 24px;

  svg {
    flex: 1 1 240px;
    min-width: 0;
    overflow: visible;
  }
`;

const GridLine = styled.line`
  stroke: ${s("divider")};
  stroke-width: 1;
`;

const AxisText = styled.text`
  fill: ${s("textTertiary")};
  font-size: 11px;
`;

const ValueText = styled.text`
  fill: ${s("textSecondary")};
  font-size: 11px;
  font-weight: 500;
`;

const TotalText = styled.text`
  fill: ${s("text")};
  font-size: 28px;
  font-weight: 600;
`;

const Bar = styled.path<{ $dimmed: boolean }>`
  fill: ${s("accent")};
  opacity: ${(props) => (props.$dimmed ? 0.45 : 1)};
  transition: opacity 100ms ease-out;
`;

const LinePath = styled.polyline`
  fill: none;
  stroke: ${s("accent")};
  stroke-width: 2;
  stroke-linejoin: round;
  stroke-linecap: round;
`;

const Marker = styled.circle`
  fill: ${s("accent")};
  stroke: ${s("background")};
  stroke-width: 2;
`;

const Slice = styled.path<{ $dimmed: boolean }>`
  stroke: ${s("background")};
  stroke-width: 2;
  opacity: ${(props) => (props.$dimmed ? 0.45 : 1)};
  transition: opacity 100ms ease-out;
`;

const Legend = styled.ul`
  flex: 1 1 200px;
  margin: 0;
  padding: 0;
  list-style: none;
`;

const LegendItem = styled.li`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 0;
  color: ${s("text")};
  font-size: 13px;
`;

const Swatch = styled.span`
  flex-shrink: 0;
  width: 10px;
  height: 10px;
  border-radius: 2px;
`;

const LegendName = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const LegendValue = styled.span`
  color: ${s("textSecondary")};
  font-variant-numeric: tabular-nums;
`;

const DataTable = styled.table`
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;

  th,
  td {
    padding: 6px 8px;
    border-bottom: 1px solid ${s("divider")};
    text-align: start;
    font-weight: 400;
  }

  thead th {
    color: ${s("textTertiary")};
    font-weight: 500;
  }

  td {
    font-variant-numeric: tabular-nums;
  }
`;
