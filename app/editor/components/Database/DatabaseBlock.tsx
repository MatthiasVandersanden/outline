import { findLastIndex } from "es-toolkit/compat";
import { observer } from "mobx-react";
import { PlusIcon, SettingsIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import styled, { css } from "styled-components";
import { v4 as uuidv4 } from "uuid";
import { EditorStyleHelper } from "@shared/editor/styles/EditorStyleHelper";
import type { ComponentProps } from "@shared/editor/types";
import { s } from "@shared/styles";
import type { DatabaseView, PropertyDefinition } from "@shared/types";
import { DatabaseViewType, PropertyType } from "@shared/types";
import type { DatabaseAttrs } from "@shared/utils/database";
import { createView, sanitizeDatabaseAttrs } from "@shared/utils/database";
import { applyView } from "@shared/utils/properties";
import { PropertyValidation } from "@shared/validations";
import { AutomationsDialog } from "~/components/Automations/AutomationsDialog";
import NudeButton from "~/components/NudeButton";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/primitives/Popover";
import useStores from "~/hooks/useStores";
import Tooltip from "~/components/Tooltip";
import { BoardLayout } from "./BoardLayout";
import { CalendarLayout } from "./CalendarLayout";
import { TimelineLayout } from "./TimelineLayout";
import { ChartLayout } from "./ChartLayout";
import { FeedLayout } from "./FeedLayout";
import { FormLayout, GalleryLayout, ListLayout, TableLayout } from "./Layouts";
import { MapLayout } from "./MapLayout";
import { NewRowMenu } from "./NewRowMenu";
import type { Choice } from "./ViewControls";
import {
  FiltersEditor,
  PropertiesEditor,
  SortsEditor,
  ViewSettings,
  ViewTypeIcon,
  useViewTypeNames,
} from "./ViewControls";
import type { LayoutProps } from "./types";
import { migrateTimelineView } from "./timelineView";
import { useDatabaseRows } from "./useDatabaseRows";
import { useNewRowIds } from "./useNewRowIds";
import {
  defaultHiddenProperties,
  initialRowCount,
  isLimitedView,
  limitRows,
  rowCountStep,
} from "./viewDefaults";

/** The layout component of each kind of view. */
const layouts: Record<DatabaseViewType, React.ComponentType<LayoutProps>> = {
  [DatabaseViewType.Table]: TableLayout,
  [DatabaseViewType.List]: ListLayout,
  [DatabaseViewType.Gallery]: GalleryLayout,
  [DatabaseViewType.Form]: FormLayout,
  [DatabaseViewType.Board]: BoardLayout,
  [DatabaseViewType.Calendar]: CalendarLayout,
  [DatabaseViewType.Timeline]: TimelineLayout,
  [DatabaseViewType.Chart]: ChartLayout,
  [DatabaseViewType.Feed]: FeedLayout,
  [DatabaseViewType.Map]: MapLayout,
};

/** The related documents fetched at once for the rollups of a block. */
const maxRelatedFetched = 100;

type Props = ComponentProps & {
  /** The id of the document that the editor displays, if any. */
  documentId?: string;
};

/**
 * A database block: the documents nested in the current document, in another
 * document (a linked view) or all documents of the collection, as rows with
 * their properties. Each saved view has its own layout, filters, sorts,
 * grouping and visible properties.
 *
 * Changes to the views are stored in the block when the editor is editable.
 * A reader can still switch, filter and sort, which is then not saved.
 *
 * @param props the node view props and the id of the current document.
 * @returns the database block.
 */
export const DatabaseBlock = observer(function DatabaseBlock_({
  node,
  view,
  getPos,
  isEditable,
  isSelected,
  documentId,
}: Props) {
  const { t } = useTranslation();
  const { documents, policies, users, dialogs } = useStores();
  const typeNames = useViewTypeNames();
  const stored = React.useMemo(() => {
    // A timeline view from before timelines could be grouped is read in
    // the shape of today, and is stored in it with the next change.
    const sanitized = sanitizeDatabaseAttrs(node.attrs);
    return { ...sanitized, views: sanitized.views.map(migrateTimelineView) };
  }, [node.attrs]);
  const [local, setLocal] = React.useState<DatabaseAttrs | null>(null);
  const attrs = isEditable ? stored : (local ?? stored);
  const [activeId, setActiveId] = React.useState(attrs.views[0].id);
  const [isAddingView, setAddingView] = React.useState(false);

  // The number of rows that each view shows, raised by "Show more".
  const [limits, setLimits] = React.useState<Record<string, number>>({});
  const activeView =
    attrs.views.find((item) => item.id === activeId) ?? attrs.views[0];

  const {
    collection,
    definitions,
    rows,
    isSourceMissing,
    isLoaded,
    childRows,
    createRow,
  } = useDatabaseRows(attrs, documentId);
  const newRowIds = useNewRowIds(
    rows.map((row) => row.id),
    isLoaded
  );
  const can = collection ? policies.abilities(collection.id) : undefined;
  const canManage = !!can?.update;
  const canCreate = !!can?.createDocument;
  const { scope } = attrs;

  const update = React.useCallback(
    (next: DatabaseAttrs) => {
      if (!isEditable) {
        setLocal(next);
        return;
      }
      const pos = getPos();
      if (pos === undefined) {
        return;
      }
      view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...next }));
    },
    [isEditable, getPos, view]
  );

  const updateView = (patch: Partial<DatabaseView>) =>
    update({
      ...attrs,
      views: attrs.views.map((item) =>
        item.id === activeView.id ? { ...item, ...patch } : item
      ),
    });

  // A rollup needs the related documents, which may be outside the rows.
  const missingRelated = [
    ...new Set(
      definitions
        .filter((d) => d.type === PropertyType.Rollup && d.rollup)
        .flatMap((d) =>
          rows.flatMap((row) => {
            const ids = row.document.properties[d.rollup?.relationId ?? ""];
            return Array.isArray(ids) ? ids : [];
          })
        )
        .filter((id) => !documents.get(id))
    ),
  ]
    .slice(0, maxRelatedFetched)
    .join(",");

  React.useEffect(() => {
    for (const id of missingRelated ? missingRelated.split(",") : []) {
      void documents.fetch(id).catch(() => undefined);
    }
  }, [documents, missingRelated]);

  const visibleRows = applyView(rows, definitions, activeView);
  const rowLimit = limits[activeView.id] ?? initialRowCount;
  const isLimited = isLimitedView(activeView.type);
  const limited = isLimited
    ? limitRows(visibleRows, rowLimit)
    : { rows: visibleRows, hiddenCount: 0 };

  // A row that was added a moment ago raises the limit when it lands past it,
  // so that it does not seem lost.
  if (limited.hiddenCount && newRowIds.size) {
    const last = findLastIndex(visibleRows, (row) => newRowIds.has(row.id));

    if (last >= rowLimit) {
      setLimits({ ...limits, [activeView.id]: last + 1 });
    }
  }
  const columns = definitions.filter(
    (definition) => !activeView.hidden.includes(definition.id)
  );

  const choicesFor = (definition: PropertyDefinition): Choice[] | undefined => {
    const used = () => [
      ...new Set(
        rows.flatMap((row) => {
          const value = row.properties[definition.id];
          return Array.isArray(value)
            ? value
            : typeof value === "string"
              ? [value]
              : [];
        })
      ),
    ];

    switch (definition.type) {
      case PropertyType.Select:
      case PropertyType.MultiSelect:
        return (definition.options ?? []).map((option) => ({
          value: option.id,
          label: option.name,
        }));
      case PropertyType.User:
      case PropertyType.CreatedBy:
      case PropertyType.UpdatedBy:
        return used().map((id) => ({
          value: id,
          label: users.get(id)?.name ?? t("Unknown user"),
        }));
      case PropertyType.Relation:
        return used().map((id) => ({
          value: id,
          label: documents.get(id)?.displayTitle ?? t("Untitled"),
        }));
      default:
        return undefined;
    }
  };

  const handleAddView = (type: DatabaseViewType) => {
    if (attrs.views.length >= PropertyValidation.maxViews) {
      toast.error(t("This database has the most views it can have."));
      return;
    }
    const id = uuidv4().replace(/-/g, "").slice(0, 10);
    update({
      ...attrs,
      views: [
        ...attrs.views,
        {
          ...createView(id, typeNames[type], type),
          hidden: defaultHiddenProperties(definitions.map((item) => item.id)),
        },
      ],
    });
    setActiveId(id);
    setAddingView(false);
  };

  const handleDeleteView = () => {
    const views = attrs.views.filter((item) => item.id !== activeView.id);
    if (!views.length) {
      return;
    }
    update({ ...attrs, views });
    setActiveId(views[0].id);
  };

  const handleShowMore = () => {
    setLimits({ ...limits, [activeView.id]: rowLimit + rowCountStep });
  };

  const handleAutomations = () => {
    if (!collection) {
      return;
    }
    dialogs.openModal({
      title: t("Automations"),
      content: (
        <AutomationsDialog
          collection={collection}
          document={documentId ? documents.get(documentId) : undefined}
        />
      ),
    });
  };

  const Layout = layouts[activeView.type];
  const layout: LayoutProps | undefined = collection
    ? {
        rows: limited.rows,
        columns,
        definitions,
        view: activeView,
        collection,
        canManage,
        canCreate,
        onCreate: (row) =>
          createRow({ templateId: activeView.templateId, ...row }),
        onViewChange: isEditable ? updateView : undefined,
        newRowIds,
        childRows,
      }
    : undefined;

  return (
    <Wrapper
      className={
        isSelected
          ? `${EditorStyleHelper.database} ProseMirror-selectednode`
          : EditorStyleHelper.database
      }
      contentEditable={false}
      data-interactive
    >
      <Toolbar $single={attrs.views.length === 1}>
        <Tabs
          role="tablist"
          aria-label={t("Views")}
          $single={attrs.views.length === 1}
        >
          {attrs.views.map((item) => (
            <Tab
              key={item.id}
              role="tab"
              aria-selected={item.id === activeView.id}
              $active={item.id === activeView.id}
              onClick={() => setActiveId(item.id)}
            >
              <ViewTypeIcon type={item.type} />
              {item.name}
            </Tab>
          ))}
          <Quiet>
            <Popover open={isAddingView} onOpenChange={setAddingView}>
              <Tooltip content={t("Add a view")}>
                <PopoverTrigger>
                  <ToolButton aria-label={t("Add view")}>
                    <PlusIcon size={18} />
                  </ToolButton>
                </PopoverTrigger>
              </Tooltip>
              <PopoverContent
                aria-label={t("Add view")}
                width={180}
                side="bottom"
                align="start"
                shrink
              >
                {Object.values(DatabaseViewType).map((type) => (
                  <MenuButton key={type} onClick={() => handleAddView(type)}>
                    <ViewTypeIcon type={type} />
                    {typeNames[type]}
                  </MenuButton>
                ))}
              </PopoverContent>
            </Popover>
          </Quiet>
        </Tabs>
        <Tools>
          <Quiet
            $pinned={
              activeView.filters.length > 0 || activeView.sorts.length > 0
            }
          >
            {activeView.type !== DatabaseViewType.Form && (
              <>
                <Popover>
                  <Tooltip content={t("Show only the documents that match")}>
                    <PopoverTrigger>
                      <ToolButton $active={activeView.filters.length > 0}>
                        {t("Filter")}
                        {activeView.filters.length > 0 &&
                          ` · ${activeView.filters.length}`}
                      </ToolButton>
                    </PopoverTrigger>
                  </Tooltip>
                  <PopoverContent
                    aria-label={t("Filter")}
                    width={440}
                    side="bottom"
                    align="end"
                  >
                    <FiltersEditor
                      filters={activeView.filters}
                      definitions={definitions}
                      choicesFor={choicesFor}
                      onChange={(filters) => updateView({ filters })}
                    />
                  </PopoverContent>
                </Popover>
                <Popover>
                  <Tooltip content={t("Change the order of the documents")}>
                    <PopoverTrigger>
                      <ToolButton $active={activeView.sorts.length > 0}>
                        {t("Sort")}
                        {activeView.sorts.length > 0 &&
                          ` · ${activeView.sorts.length}`}
                      </ToolButton>
                    </PopoverTrigger>
                  </Tooltip>
                  <PopoverContent
                    aria-label={t("Sort")}
                    width={340}
                    side="bottom"
                    align="end"
                  >
                    <SortsEditor
                      sorts={activeView.sorts}
                      definitions={definitions}
                      onChange={(sorts) => updateView({ sorts })}
                    />
                  </PopoverContent>
                </Popover>
              </>
            )}
            {collection && (
              <Popover>
                <Tooltip
                  content={t("Choose the properties that this view shows")}
                >
                  <PopoverTrigger>
                    <ToolButton>{t("Properties")}</ToolButton>
                  </PopoverTrigger>
                </Tooltip>
                <PopoverContent
                  aria-label={t("Properties")}
                  width={260}
                  side="bottom"
                  align="end"
                >
                  <PropertiesEditor
                    hidden={activeView.hidden}
                    definitions={definitions}
                    collection={collection}
                    canManage={canManage}
                    onChange={(hidden) => updateView({ hidden })}
                  />
                </PopoverContent>
              </Popover>
            )}
            <Popover>
              <Tooltip content={t("View settings")}>
                <PopoverTrigger>
                  <ToolButton aria-label={t("View settings")}>
                    <SettingsIcon size={18} />
                  </ToolButton>
                </PopoverTrigger>
              </Tooltip>
              <PopoverContent
                aria-label={t("View settings")}
                width={280}
                side="bottom"
                align="end"
              >
                <ViewSettings
                  key={activeView.id}
                  view={activeView}
                  definitions={definitions}
                  scope={scope}
                  sourceTitle={
                    attrs.sourceId
                      ? documents.get(attrs.sourceId)?.displayTitle
                      : undefined
                  }
                  documentId={documentId}
                  canDelete={attrs.views.length > 1}
                  onChange={updateView}
                  onScopeChange={(next, sourceId) =>
                    update({ views: attrs.views, scope: next, sourceId })
                  }
                  onDelete={handleDeleteView}
                  onAutomations={
                    collection && canManage ? handleAutomations : undefined
                  }
                />
              </PopoverContent>
            </Popover>
          </Quiet>
          {collection && canCreate && (
            <NewRowMenu
              collection={collection}
              templateId={activeView.templateId}
              onCreate={(templateId) => createRow({ templateId })}
              onDefaultChange={
                isEditable
                  ? (templateId) => updateView({ templateId })
                  : undefined
              }
            />
          )}
        </Tools>
      </Toolbar>
      {isSourceMissing ? (
        <Notice>
          {t(
            "The document that this view is linked to was deleted, or you do not have access to it."
          )}
        </Notice>
      ) : !layout ? (
        <Notice>
          {t(
            "A database shows the documents of a collection. Publish this document to a collection to use it."
          )}
        </Notice>
      ) : (
        <Layout key={activeView.id} {...layout} />
      )}
      {layout && !isSourceMissing && limited.hiddenCount > 0 && (
        <ShowMore onClick={handleShowMore}>
          {t("Show more ({{ number }} not shown)", {
            number: limited.hiddenCount,
          })}
        </ShowMore>
      )}
      {layout &&
        !isSourceMissing &&
        activeView.type !== DatabaseViewType.Form && (
          <Count>
            {t("{{ count }} document", { count: visibleRows.length })}
            {visibleRows.length !== rows.length &&
              ` · ${t("{{ count }} hidden by filters", {
                count: rows.length - visibleRows.length,
              })}`}
          </Count>
        )}
    </Wrapper>
  );
});

const Wrapper = styled.div`
  margin: 1em 0;
  padding: 0 0 6px;
  border-radius: 4px;
  cursor: default;
  user-select: none;

  &.ProseMirror-selectednode {
    outline: 2px solid ${s("selected")};
    outline-offset: 4px;
  }

  input,
  select {
    user-select: text;
  }
`;

const Toolbar = styled.div<{ $single: boolean }>`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0 12px;
  margin-bottom: 8px;
  border-bottom: 1px solid ${s("divider")};
  transition: border-color 150ms ease;

  ${(props) =>
    props.$single &&
    css`
      border-bottom-color: transparent;

      ${Wrapper}:hover &,
      ${Wrapper}:focus-within & {
        border-bottom-color: ${s("divider")};
      }

      @media (hover: none) {
        border-bottom-color: ${s("divider")};
      }
    `}
`;

// The tab of the only view of a database says nothing new, so it stays out of
// sight until the pointer or the focus is on the database.
const Tabs = styled.div<{ $single: boolean }>`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
  min-width: 0;

  ${(props) =>
    props.$single &&
    css`
      > [role="tab"] {
        opacity: 0;
        transition: opacity 150ms ease;
      }

      ${Wrapper}:hover & > [role="tab"],
      ${Wrapper}:focus-within & > [role="tab"] {
        opacity: 1;
      }

      @media (hover: none) {
        > [role="tab"] {
          opacity: 1;
        }
      }
    `}
`;

const Tools = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;

  @media print {
    display: none;
  }
`;

// The controls that are not needed to read a view stay out of sight until
// the pointer or the focus is on the database, or until one of them is in
// use.
const Quiet = styled.div<{ $pinned?: boolean }>`
  display: flex;
  align-items: center;
  gap: 2px;
  opacity: ${(props) => (props.$pinned ? 1 : 0)};
  transition: opacity 150ms ease;

  ${Wrapper}:hover &,
  ${Wrapper}:focus-within &,
  &:has([aria-expanded="true"]) {
    opacity: 1;
  }

  @media (hover: none) {
    opacity: 1;
  }
`;

// The tab of the view that is shown is underlined, the way the tabs of a
// page are.
const Tab = styled(NudeButton)<{ $active: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  width: auto;
  height: 36px;
  margin-bottom: -1px;
  padding: 0 8px 0 4px;
  border-bottom: 2px solid
    ${(props) => (props.$active ? s("text") : "transparent")};
  border-radius: 0;
  color: ${(props) => (props.$active ? s("text") : s("textTertiary"))};
  font-size: 14px;
  font-weight: 500;
  transition: color 100ms ease;

  &:hover {
    color: ${s("text")};
  }
`;

const ToolButton = styled(NudeButton)<{ $active?: boolean }>`
  display: inline-flex;
  align-items: center;
  width: auto;
  height: 28px;
  padding: 0 6px;
  border-radius: 4px;
  color: ${(props) => (props.$active ? s("accent") : s("textSecondary"))};
  font-size: 13px;
  font-weight: 500;

  &:hover,
  &[aria-expanded="true"] {
    background: ${s("backgroundSecondary")};
    color: ${(props) => (props.$active ? s("accent") : s("textSecondary"))};
  }
`;

const MenuButton = styled(NudeButton)`
  display: flex;
  align-items: center;
  gap: 6px;
  width: calc(100% - 12px);
  height: 30px;
  margin: 0 6px;
  padding: 0 6px;
  border-radius: 4px;
  color: ${s("textSecondary")};
  font-size: 14px;
  text-align: start;

  &:hover,
  &:focus-visible {
    background: ${s("listItemHoverBackground")};
    color: ${s("text")};
  }
`;

const Notice = styled.div`
  padding: 16px 8px;
  color: ${s("textTertiary")};
  font-size: 14px;
`;

const ShowMore = styled(NudeButton)`
  width: auto;
  height: 28px;
  margin-top: 4px;
  padding: 0 8px;
  border-radius: 4px;
  color: ${s("textSecondary")};
  font-size: 13px;
  font-weight: 500;

  &:hover {
    background: ${s("backgroundSecondary")};
    color: ${s("text")};
  }

  @media print {
    display: none;
  }
`;

const Count = styled.div`
  padding: 6px 6px 0;
  color: ${s("textTertiary")};
  font-size: 12px;
`;
