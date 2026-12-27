import { observer } from "mobx-react";
import { CollapsedIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { s } from "@shared/styles";
import type { PropertyDefinition, PropertyValues } from "@shared/types";
import { PropertyType } from "@shared/types";
import type { RowGroup } from "@shared/utils/grouping";
import {
  emptyGroupKey,
  groupRows,
  valueForGroup,
} from "@shared/utils/grouping";
import { SlideDown } from "~/components/SlideDown";
import NudeButton from "~/components/NudeButton";
import { Chip } from "~/components/Properties/PropertyValueEditor";
import useStores from "~/hooks/useStores";
import useUserLocale from "~/hooks/useUserLocale";
import type { LayoutProps, Row } from "./types";

/** How a group of rows is shown: its name and, for options, its color. */
export interface GroupLabel {
  /** The name of the group. */
  name: string;
  /** The color of the option that the group stands for, if any. */
  color?: string;
}

/**
 * Get a function that names the groups of a property. Use it in an observer:
 * the names of users and documents come from the stores.
 *
 * @returns a function from a property and a group key to the label.
 */
export function useGroupLabel(): (
  definition: PropertyDefinition,
  key: string
) => GroupLabel {
  const { t } = useTranslation();
  const { users, documents } = useStores();
  const locale = useUserLocale();

  return (definition, key) => {
    if (key === emptyGroupKey) {
      return { name: t("No {{ name }}", definition) };
    }

    switch (definition.type) {
      case PropertyType.Select:
      case PropertyType.MultiSelect: {
        const option = definition.options?.find((item) => item.id === key);
        return { name: option?.name ?? t("Unknown"), color: option?.color };
      }
      case PropertyType.Checkbox:
        return { name: key === "true" ? t("Checked") : t("Unchecked") };
      case PropertyType.User:
      case PropertyType.CreatedBy:
      case PropertyType.UpdatedBy:
        return { name: users.get(key)?.name ?? t("Unknown user") };
      case PropertyType.Relation:
        return { name: documents.get(key)?.displayTitle ?? t("Untitled") };
      case PropertyType.Date:
      case PropertyType.CreatedAt:
      case PropertyType.UpdatedAt: {
        const date = new Date(`${key}-01T00:00:00`);
        return {
          name: Number.isNaN(date.getTime())
            ? key
            : date.toLocaleDateString(locale?.replace("_", "-"), {
                month: "long",
                year: "numeric",
              }),
        };
      }
      case PropertyType.UniqueId:
        return {
          name: definition.prefix ? `${definition.prefix}-${key}` : key,
        };
      default:
        return { name: key };
    }
  };
}

/**
 * The property that a view is grouped by, if it names one that exists.
 *
 * @param definitions the properties of the database.
 * @param propertyId the id that the view stores.
 * @returns the definition, or undefined.
 */
export function groupDefinition(
  definitions: PropertyDefinition[],
  propertyId: string | undefined
): PropertyDefinition | undefined {
  return propertyId
    ? definitions.find((definition) => definition.id === propertyId)
    : undefined;
}

/**
 * The property that splits the rows of a board or a chart into categories:
 * the one the view is grouped by, or else the first select property.
 *
 * @param definitions the properties of the database.
 * @param groupBy the id of the property that the view is grouped by.
 * @returns the property, or undefined if the database has none that fits.
 */
export function categoryProperty(
  definitions: PropertyDefinition[],
  groupBy: string | undefined
): PropertyDefinition | undefined {
  return (
    groupDefinition(definitions, groupBy) ??
    definitions.find((definition) => definition.type === PropertyType.Select)
  );
}

/**
 * The values that put a new row in a group.
 *
 * @param definition the property that is grouped by.
 * @param key the key of the group.
 * @returns the values, empty if rows cannot be put in the group.
 */
export function groupDefaults(
  definition: PropertyDefinition,
  key: string
): PropertyValues {
  const value = valueForGroup(definition, key);
  return value === undefined || value === null
    ? {}
    : { [definition.id]: value };
}

interface HeadingProps {
  /** The property that is grouped by. */
  definition: PropertyDefinition;
  /** The group. */
  group: RowGroup<Row>;
  /** Whether this is a group inside a group. */
  nested?: boolean;
  /** Whether the rows of the group are hidden. */
  collapsed: boolean;
  /** Shows or hides the rows of the group. */
  onToggle: () => void;
}

/** The heading of a group: a toggle, the name and the number of rows. */
const GroupHeading = observer(function GroupHeading_({
  definition,
  group,
  nested,
  collapsed,
  onToggle,
}: HeadingProps) {
  const label = useGroupLabel()(definition, group.key);

  return (
    <Heading $nested={!!nested}>
      <Toggle
        onClick={onToggle}
        aria-expanded={!collapsed}
        $collapsed={collapsed}
      >
        <CollapsedIcon size={18} />
        {label.color ? (
          <Chip $color={label.color}>{label.name}</Chip>
        ) : (
          <span>{label.name}</span>
        )}
      </Toggle>
      <Count>{group.rows.length}</Count>
    </Heading>
  );
});

interface GroupsProps {
  /** The layout that the groups are shown in. */
  layout: Pick<LayoutProps, "rows" | "definitions" | "view">;
  /**
   * Renders the rows of one group, or all rows if the view is not grouped.
   * `defaults` are the values that put a new row in the group.
   */
  children: (rows: Row[], defaults: PropertyValues) => React.ReactNode;
}

/**
 * Splits the rows of a view into its groups and sub-groups, each under a
 * heading that can be collapsed. A view that is not grouped renders its rows
 * as they are.
 *
 * @param props the layout and the function that renders rows.
 * @returns the groups.
 */
export const Groups = observer(function Groups_({
  layout,
  children,
}: GroupsProps) {
  const { rows, definitions, view } = layout;
  const [collapsed, setCollapsed] = React.useState<readonly string[]>([]);
  const groupBy = groupDefinition(definitions, view.groupBy);
  const subGroupBy = groupDefinition(definitions, view.subGroupBy);

  if (!groupBy) {
    return <>{children(rows, {})}</>;
  }

  const toggle = (id: string) =>
    setCollapsed((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id]
    );

  return (
    <>
      {groupRows(rows, groupBy).map((group) => {
        const defaults = groupDefaults(groupBy, group.key);
        const isCollapsed = collapsed.includes(group.key);

        return (
          <section key={group.key}>
            <GroupHeading
              definition={groupBy}
              group={group}
              collapsed={isCollapsed}
              onToggle={() => toggle(group.key)}
            />
            <SlideDown open={!isCollapsed}>
              {() =>
                !subGroupBy || subGroupBy.id === groupBy.id
                  ? children(group.rows, defaults)
                  : groupRows(group.rows, subGroupBy).map((sub) => {
                      const id = `${group.key}/${sub.key}`;

                      return (
                        <SubGroup key={sub.key}>
                          <GroupHeading
                            definition={subGroupBy}
                            group={sub}
                            nested
                            collapsed={collapsed.includes(id)}
                            onToggle={() => toggle(id)}
                          />
                          <SlideDown open={!collapsed.includes(id)}>
                            {() =>
                              children(sub.rows, {
                                ...defaults,
                                ...groupDefaults(subGroupBy, sub.key),
                              })
                            }
                          </SlideDown>
                        </SubGroup>
                      );
                    })
              }
            </SlideDown>
          </section>
        );
      })}
    </>
  );
});

const Heading = styled.div<{ $nested: boolean }>`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: ${(props) => (props.$nested ? "6px 0 2px" : "12px 0 4px")};
`;

const Toggle = styled(NudeButton)<{ $collapsed: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 2px;
  width: auto;
  height: 26px;
  padding-inline-end: 6px;
  border-radius: 4px;
  color: ${s("text")};
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;

  > svg {
    flex-shrink: 0;
    color: ${s("textTertiary")};
    transform: rotate(${(props) => (props.$collapsed ? "-90deg" : "0deg")});
    transition: transform 150ms ease-out;
  }

  [dir="rtl"] & > svg {
    transform: rotate(${(props) => (props.$collapsed ? "90deg" : "0deg")});
  }

  &:hover {
    background: ${s("backgroundSecondary")};
  }
`;

const Count = styled.span`
  color: ${s("textTertiary")};
  font-size: 13px;
`;

const SubGroup = styled.div`
  padding-inline-start: 20px;
`;
