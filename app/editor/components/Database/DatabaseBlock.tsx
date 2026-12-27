import { observer } from "mobx-react";
import { PlusIcon, SettingsIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import styled from "styled-components";
import { v4 as uuidv4 } from "uuid";
import { EditorStyleHelper } from "@shared/editor/styles/EditorStyleHelper";
import type { ComponentProps } from "@shared/editor/types";
import { s } from "@shared/styles";
import type {
  DatabaseView,
  PropertyDefinition,
  PropertyValues,
} from "@shared/types";
import { DatabaseViewType, PropertyType } from "@shared/types";
import { ProsemirrorDataHelper } from "@shared/utils/ProsemirrorDataHelper";
import type { DatabaseAttrs } from "@shared/utils/database";
import {
  DatabaseScope,
  createView,
  sanitizeDatabaseAttrs,
} from "@shared/utils/database";
import { applyView } from "@shared/utils/properties";
import { PropertyValidation } from "@shared/validations";
import NudeButton from "~/components/NudeButton";
import { rollupValueFor } from "~/components/Properties/propertyTypes";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/primitives/Popover";
import useStores from "~/hooks/useStores";
import { FormLayout, GalleryLayout, ListLayout, TableLayout } from "./Layouts";
import type { Choice } from "./ViewControls";
import {
  FiltersEditor,
  PropertiesEditor,
  SortsEditor,
  ViewSettings,
  useViewTypeNames,
} from "./ViewControls";
import type { LayoutProps, Row } from "./types";

/** The documents loaded for one block, in pages of `pageSize`. */
const maxPages = 5;
const pageSize = 100;

const emptyDefinitions: PropertyDefinition[] = [];

type Props = ComponentProps & {
  /** The id of the document that the editor displays, if any. */
  documentId?: string;
};

/**
 * A database block: the documents nested in the current document, or all
 * documents of its collection, as rows with their properties. Each saved
 * view has its own layout, filters, sorts and visible properties.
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
  const { documents, collections, policies, users } = useStores();
  const typeNames = useViewTypeNames();
  const stored = React.useMemo(
    () => sanitizeDatabaseAttrs(node.attrs),
    [node.attrs]
  );
  const [local, setLocal] = React.useState<DatabaseAttrs | null>(null);
  const attrs = isEditable ? stored : (local ?? stored);
  const [activeId, setActiveId] = React.useState(attrs.views[0].id);
  const [isAddingView, setAddingView] = React.useState(false);
  const activeView =
    attrs.views.find((item) => item.id === activeId) ?? attrs.views[0];

  const document = documentId ? documents.get(documentId) : undefined;
  const collectionId = document?.collectionId ?? undefined;
  const collection = collectionId ? collections.get(collectionId) : undefined;
  const can = collection ? policies.abilities(collection.id) : undefined;
  const canManage = !!can?.update;
  const canCreate = !!can?.createDocument;
  const definitions = collection?.propertyDefinitions ?? emptyDefinitions;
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

  // Load the documents that are the rows, a page at a time.
  React.useEffect(() => {
    if (!documentId || !collectionId) {
      return;
    }
    let cancelled = false;

    const load = async () => {
      for (let page = 0; page < maxPages && !cancelled; page++) {
        const results = await documents.fetchPage({
          collectionId,
          ...(scope === DatabaseScope.Children
            ? { parentDocumentId: documentId }
            : {}),
          limit: pageSize,
          offset: page * pageSize,
        });
        if (results.length < pageSize) {
          return;
        }
      }
    };
    load().catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [documents, documentId, collectionId, scope]);

  const candidates = !document
    ? []
    : scope === DatabaseScope.Children
      ? document.childDocuments
      : collectionId
        ? documents.publishedInCollection(collectionId)
        : [];

  const rows: Row[] = candidates
    .filter((item) => item.id !== documentId && !!item.publishedAt)
    .map((item) => {
      const properties: PropertyValues = { ...item.properties };
      for (const definition of definitions) {
        if (definition.type === PropertyType.Rollup) {
          properties[definition.id] =
            rollupValueFor(definition, item.properties, documents) ?? null;
        }
      }
      return {
        id: item.id,
        title: item.displayTitle,
        updatedAt: item.updatedAt,
        properties,
        document: item,
      };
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
    .slice(0, pageSize)
    .join(",");

  React.useEffect(() => {
    for (const id of missingRelated ? missingRelated.split(",") : []) {
      void documents.fetch(id).catch(() => undefined);
    }
  }, [documents, missingRelated]);

  const visibleRows = applyView(rows, definitions, activeView);
  const columns = definitions.filter(
    (definition) => !activeView.hidden.includes(definition.id)
  );

  const choicesFor = (definition: PropertyDefinition): Choice[] | undefined => {
    const used = () => [
      ...new Set(
        rows.flatMap((row) => {
          const value = row.document.properties[definition.id];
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

  const handleCreate = async (title = "", values?: PropertyValues) => {
    if (!document || !collectionId) {
      return;
    }
    try {
      const parentDocumentId =
        scope === DatabaseScope.Children ? document.id : undefined;
      const created = await documents.create(
        {
          collectionId,
          parentDocumentId,
          title,
          data: ProsemirrorDataHelper.getEmpty(),
        },
        { publish: true }
      );
      collection?.addDocument(created, parentDocumentId);

      const filled = Object.fromEntries(
        Object.entries(values ?? {}).filter(([, value]) => value !== null)
      );
      if (Object.keys(filled).length) {
        await created.setProperties(filled);
      }
    } catch {
      toast.error(t("The document could not be created."));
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
      views: [...attrs.views, createView(id, typeNames[type], type)],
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

  const layout: LayoutProps | undefined = collection
    ? {
        rows: visibleRows,
        columns,
        collection,
        canManage,
        canCreate,
        onCreate: handleCreate,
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
      <Toolbar>
        <Tabs role="tablist" aria-label={t("Views")}>
          {attrs.views.map((item) => (
            <Tab
              key={item.id}
              role="tab"
              aria-selected={item.id === activeView.id}
              $active={item.id === activeView.id}
              onClick={() => setActiveId(item.id)}
            >
              {item.name}
            </Tab>
          ))}
          <Popover open={isAddingView} onOpenChange={setAddingView}>
            <PopoverTrigger>
              <ToolButton aria-label={t("Add view")}>
                <PlusIcon size={18} />
              </ToolButton>
            </PopoverTrigger>
            <PopoverContent
              aria-label={t("Add view")}
              width={180}
              side="bottom"
              align="start"
              shrink
            >
              {Object.values(DatabaseViewType).map((type) => (
                <MenuButton key={type} onClick={() => handleAddView(type)}>
                  {typeNames[type]}
                </MenuButton>
              ))}
            </PopoverContent>
          </Popover>
        </Tabs>
        <Tools>
          {activeView.type !== DatabaseViewType.Form && (
            <>
              <Popover>
                <PopoverTrigger>
                  <ToolButton $active={activeView.filters.length > 0}>
                    {t("Filter")}
                    {activeView.filters.length > 0 &&
                      ` · ${activeView.filters.length}`}
                  </ToolButton>
                </PopoverTrigger>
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
                <PopoverTrigger>
                  <ToolButton $active={activeView.sorts.length > 0}>
                    {t("Sort")}
                    {activeView.sorts.length > 0 &&
                      ` · ${activeView.sorts.length}`}
                  </ToolButton>
                </PopoverTrigger>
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
              <PopoverTrigger>
                <ToolButton>{t("Properties")}</ToolButton>
              </PopoverTrigger>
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
            <PopoverTrigger>
              <ToolButton aria-label={t("View settings")}>
                <SettingsIcon size={18} />
              </ToolButton>
            </PopoverTrigger>
            <PopoverContent
              aria-label={t("View settings")}
              width={280}
              side="bottom"
              align="end"
            >
              <ViewSettings
                key={activeView.id}
                view={activeView}
                scope={scope}
                canDelete={attrs.views.length > 1}
                onChange={updateView}
                onScopeChange={(next) => update({ ...attrs, scope: next })}
                onDelete={handleDeleteView}
              />
            </PopoverContent>
          </Popover>
        </Tools>
      </Toolbar>
      {!layout ? (
        <Notice>
          {t(
            "A database shows the documents of a collection. Publish this document to a collection to use it."
          )}
        </Notice>
      ) : activeView.type === DatabaseViewType.List ? (
        <ListLayout {...layout} />
      ) : activeView.type === DatabaseViewType.Gallery ? (
        <GalleryLayout {...layout} />
      ) : activeView.type === DatabaseViewType.Form ? (
        <FormLayout {...layout} />
      ) : (
        <TableLayout {...layout} />
      )}
      {layout && activeView.type !== DatabaseViewType.Form && (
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
  margin: 0.75em 0;
  padding: 4px 0 6px;
  border-top: 1px solid ${s("divider")};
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

const Toolbar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 12px;
  padding: 2px 0 4px;
`;

const Tabs = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
  min-width: 0;
`;

const Tools = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;

  @media print {
    display: none;
  }
`;

const Tab = styled(NudeButton)<{ $active: boolean }>`
  width: auto;
  height: 28px;
  padding: 0 8px;
  border-radius: 4px;
  color: ${(props) => (props.$active ? s("text") : s("textTertiary"))};
  background: ${(props) =>
    props.$active ? s("backgroundSecondary") : "transparent"};
  font-size: 14px;
  font-weight: ${(props) => (props.$active ? 600 : 500)};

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
  color: ${(props) => (props.$active ? s("accent") : s("textTertiary"))};
  font-size: 13px;
  font-weight: 500;

  &:hover,
  &[aria-expanded="true"] {
    background: ${s("backgroundSecondary")};
    color: ${(props) => (props.$active ? s("accent") : s("textSecondary"))};
  }
`;

const MenuButton = styled(NudeButton)`
  display: block;
  width: calc(100% - 12px);
  height: 30px;
  margin: 0 6px;
  padding: 0 8px;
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

const Count = styled.div`
  padding: 6px 6px 0;
  color: ${s("textTertiary")};
  font-size: 12px;
`;
