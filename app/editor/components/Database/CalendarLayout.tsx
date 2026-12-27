import { observer } from "mobx-react";
import { BackIcon, NextIcon, PlusIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import styled from "styled-components";
import { s } from "@shared/styles";
import type { PropertyDefinition } from "@shared/types";
import { PropertyType } from "@shared/types";
import NudeButton from "~/components/NudeButton";
import useStores from "~/hooks/useStores";
import useUserLocale from "~/hooks/useUserLocale";
import Tooltip from "~/components/Tooltip";
import { Empty } from "./Layouts";
import type { LayoutProps, Row } from "./types";

/** The data that a dragged entry carries: the id of the row. */
const dragType = "application/x-outline-database-entry";

/** The most entries shown in one day before the rest is counted. */
const maxEntriesPerDay = 4;

const dateTypes = new Set<PropertyType>([
  PropertyType.Date,
  PropertyType.CreatedAt,
  PropertyType.UpdatedAt,
]);

const pad = (value: number) => String(value).padStart(2, "0");

const toDay = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/**
 * The days shown for a month: whole weeks from Monday to Sunday that cover
 * the month.
 *
 * @param year the year.
 * @param month the month, counted from zero.
 * @returns the days as dates.
 */
export function monthDays(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const last = new Date(year, month + 1, 0);
  const total = Math.ceil((offset + last.getDate()) / 7) * 7;

  return Array.from(
    { length: total },
    (_, index) => new Date(year, month, 1 - offset + index)
  );
}

/**
 * The property that places rows on a calendar: the one the view names, or
 * else the first date property.
 *
 * @param definitions the properties of the database.
 * @param propertyId the id of the property that the view names.
 * @returns the property, or undefined if the database has no date property.
 */
export function calendarProperty(
  definitions: PropertyDefinition[],
  propertyId: string | undefined
): PropertyDefinition | undefined {
  const dates = definitions.filter((item) => dateTypes.has(item.type));
  return dates.find((item) => item.id === propertyId) ?? dates[0];
}

/**
 * Shows the rows on the days of a month, by a date property. Dragging a row
 * to another day changes its date, and a day can get a new row.
 *
 * @param props the rows, the view and the handlers.
 * @returns the calendar.
 */
export const CalendarLayout = observer(function CalendarLayout_(
  props: LayoutProps
) {
  const { t } = useTranslation();
  const { policies } = useStores();
  const locale = useUserLocale()?.replace("_", "-");
  const { rows, definitions, view, canCreate, onCreate } = props;
  const property = calendarProperty(definitions, view.dateProperty);
  const [month, setMonth] = React.useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [target, setTarget] = React.useState<string | null>(null);

  if (!property) {
    return (
      <Empty>
        {t(
          "A calendar needs a date property to place documents by. Add a date property to this database."
        )}
      </Empty>
    );
  }

  const canSetDate = property.type === PropertyType.Date;
  const byDay = new Map<string, Row[]>();
  for (const row of rows) {
    const value = row.properties[property.id];
    if (typeof value !== "string" || !value) {
      continue;
    }

    // A time is shown on the day it falls on for the viewer.
    const day = value.length > 10 ? toDay(new Date(value)) : value;
    const entries = byDay.get(day);
    if (entries) {
      entries.push(row);
    } else {
      byDay.set(day, [row]);
    }
  }

  const days = monthDays(month.year, month.month);
  const today = toDay(new Date());
  const shift = (by: number) => {
    const next = new Date(month.year, month.month + by, 1);
    setMonth({ year: next.getFullYear(), month: next.getMonth() });
  };

  const handleDrop = (event: React.DragEvent, day: string) => {
    event.preventDefault();
    setTarget(null);
    const row = rows.find(
      (item) => item.id === event.dataTransfer.getData(dragType)
    );
    if (!row || row.properties[property.id] === day) {
      return;
    }
    row.document.setProperty(property.id, day).catch(() => {
      toast.error(t("The property could not be saved."));
    });
  };

  return (
    <div>
      <Header>
        <MonthName>
          {new Date(month.year, month.month, 1).toLocaleDateString(locale, {
            month: "long",
            year: "numeric",
          })}
        </MonthName>
        <Tooltip content={t("Previous month")}>
          <NavButton onClick={() => shift(-1)} aria-label={t("Previous month")}>
            <BackIcon size={18} />
          </NavButton>
        </Tooltip>
        <Tooltip content={t("Go to this month")}>
          <TodayButton
            onClick={() => {
              const now = new Date();
              setMonth({ year: now.getFullYear(), month: now.getMonth() });
            }}
          >
            {t("Today")}
          </TodayButton>
        </Tooltip>
        <Tooltip content={t("Next month")}>
          <NavButton onClick={() => shift(1)} aria-label={t("Next month")}>
            <NextIcon size={18} />
          </NavButton>
        </Tooltip>
      </Header>
      <Grid role="grid" aria-label={property.name}>
        {days.slice(0, 7).map((date) => (
          <Weekday key={date.getDay()} role="columnheader">
            {date.toLocaleDateString(locale, { weekday: "short" })}
          </Weekday>
        ))}
        {days.map((date) => {
          const day = toDay(date);
          const entries = byDay.get(day) ?? [];

          return (
            <Day
              key={day}
              role="gridcell"
              $outside={date.getMonth() !== month.month}
              $target={target === day}
              onDragOver={(event) => {
                if (canSetDate && event.dataTransfer.types.includes(dragType)) {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  setTarget(day);
                }
              }}
              onDragLeave={() => setTarget(null)}
              onDrop={(event) => handleDrop(event, day)}
            >
              <DayHeading>
                {canCreate && canSetDate && (
                  <Tooltip content={t("New document on this day")}>
                    <AddButton
                      onClick={() =>
                        onCreate({ values: { [property.id]: day } })
                      }
                      aria-label={t("New document on {{ date }}", {
                        date: date.toLocaleDateString(locale),
                      })}
                    >
                      <PlusIcon size={16} />
                    </AddButton>
                  </Tooltip>
                )}
                <DayNumber $today={day === today}>{date.getDate()}</DayNumber>
              </DayHeading>
              {entries.slice(0, maxEntriesPerDay).map((row) => (
                <EntryItem
                  key={row.id}
                  draggable={
                    canSetDate &&
                    !!policies.abilities(row.id).update &&
                    !row.document.isLocked
                  }
                  onDragStart={(event) => {
                    event.dataTransfer.setData(dragType, row.id);
                    event.dataTransfer.effectAllowed = "move";
                  }}
                >
                  <Entry
                    to={row.document.path}
                    title={row.title}
                    draggable={false}
                  >
                    {row.title}
                  </Entry>
                </EntryItem>
              ))}
              {entries.length > maxEntriesPerDay && (
                <More>
                  {t("{{ count }} more", {
                    count: entries.length - maxEntriesPerDay,
                  })}
                </More>
              )}
            </Day>
          );
        })}
      </Grid>
    </div>
  );
});

const Header = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 6px 4px;
`;

const MonthName = styled.span`
  flex: 1;
  color: ${s("text")};
  font-size: 15px;
  font-weight: 600;
  text-transform: capitalize;
`;

const NavButton = styled(NudeButton)`
  width: 28px;
  height: 28px;
  border-radius: 4px;
  color: ${s("textSecondary")};

  &:hover {
    background: ${s("backgroundSecondary")};
  }
`;

const TodayButton = styled(NavButton)`
  width: auto;
  padding: 0 8px;
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
`;

const Grid = styled.div`
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  border-top: 1px solid ${s("divider")};
  border-inline-start: 1px solid ${s("divider")};
`;

const Weekday = styled.div`
  padding: 4px 6px;
  border-bottom: 1px solid ${s("divider")};
  border-inline-end: 1px solid ${s("divider")};
  color: ${s("textTertiary")};
  font-size: 12px;
  font-weight: 500;
  text-align: end;
  text-transform: capitalize;
`;

const AddButton = styled(NudeButton)`
  width: 20px;
  height: 20px;
  border-radius: 4px;
  color: ${s("textTertiary")};
  opacity: 0;

  &:hover,
  &:focus-visible {
    background: ${s("backgroundSecondary")};
    opacity: 1;
  }
`;

const Day = styled.div<{ $outside: boolean; $target: boolean }>`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  min-height: 96px;
  padding: 4px;
  border-bottom: 1px solid ${s("divider")};
  border-inline-end: 1px solid ${s("divider")};
  background: ${(props) =>
    props.$target
      ? s("listItemHoverBackground")
      : props.$outside
        ? s("backgroundSecondary")
        : "transparent"};

  &:hover ${AddButton} {
    opacity: 1;
  }
`;

const DayHeading = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
  min-height: 22px;
`;

const DayNumber = styled.span<{ $today: boolean }>`
  min-width: 22px;
  height: 22px;
  padding: 0 4px;
  border-radius: 11px;
  background: ${(props) => (props.$today ? s("accent") : "transparent")};
  color: ${(props) => (props.$today ? s("accentText") : s("textSecondary"))};
  font-size: 12px;
  font-weight: 500;
  line-height: 22px;
  text-align: center;
`;

// The item is dragged and not the link, because a browser only lets a
// dragged link be copied or linked, never moved.
const EntryItem = styled.div`
  min-width: 0;
`;

const Entry = styled(Link)`
  display: block;
  padding: 2px 6px;
  border-radius: 4px;
  background: ${s("backgroundTertiary")};
  font-size: 12px;
  font-weight: 500;
  line-height: 18px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  && {
    color: ${s("text")};
  }

  &:hover {
    background: ${s("listItemHoverBackground")};
  }
`;

const More = styled.span`
  padding: 0 6px;
  color: ${s("textTertiary")};
  font-size: 12px;
`;
