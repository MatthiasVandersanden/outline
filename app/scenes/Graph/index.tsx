import { observer } from "mobx-react";
import { BulletedListIcon, CloseIcon } from "outline-icons";
import queryString from "query-string";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useHistory, useLocation } from "react-router-dom";
import styled from "styled-components";
import { s } from "@shared/styles";
import type { DocumentGraph, GraphNode } from "@shared/types";
import { GraphEdgeType, maxGraphDepth } from "@shared/types";
import Button from "~/components/Button";
import CollectionFilter from "~/scenes/Search/components/CollectionFilter";
import Empty from "~/components/Empty";
import FilterOptions from "~/components/FilterOptions";
import Heading from "~/components/Heading";
import { NetworkIcon } from "~/components/Icons/NetworkIcon";
import InputSearch from "~/components/InputSearch";
import NudeButton from "~/components/NudeButton";
import Scene from "~/components/Scene";
import Text from "~/components/Text";
import useStores from "~/hooks/useStores";
import usePersistedState from "~/hooks/usePersistedState";
import { GraphCanvas } from "~/scenes/Graph/components/GraphCanvas";
import type { LegendItem } from "~/scenes/Graph/components/GraphLegend";
import { GraphLegend } from "~/scenes/Graph/components/GraphLegend";
import { GraphSettingsPopover } from "~/scenes/Graph/components/GraphSettingsPopover";
import type { GraphSettings } from "~/scenes/Graph/graph";
import {
  centerNode,
  defaultGraphSettings,
  graphSettingsKey,
  sanitizeGraphSettings,
  sectionColors,
  sectionLegend,
  visibleGraph,
} from "~/scenes/Graph/graph";

/** The kinds of connection, in the order of the legend. */
const edgeTypes = [
  GraphEdgeType.Link,
  GraphEdgeType.Parent,
  GraphEdgeType.Relation,
];

/** The graph that was loaded, or the failure to load it, for one request. */
interface Loaded {
  /** The parameters that the graph was requested with. */
  key: string;
  /** The graph, undefined if it could not be loaded. */
  graph?: DocumentGraph;
}

/**
 * Shows the documents that the user can read as a graph: every document is a
 * dot, and a line connects two documents that link to each other, that are
 * nested or that are related by a property. The graph is of the workspace,
 * of one collection or of the documents around one document. It fills the
 * window, the same documents are also offered as a list.
 *
 * @returns the scene.
 */
export const Graph = observer(function Graph_() {
  const { t } = useTranslation();
  const { documents, collections } = useStores();
  const history = useHistory();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const collectionId = params.get("collectionId") || undefined;
  const documentId = params.get("documentId") || undefined;
  const depth = Math.min(
    Math.max(Number(params.get("depth")) || 1, 1),
    maxGraphDepth
  );
  const key = JSON.stringify([collectionId, documentId, depth]);

  const [loaded, setLoaded] = React.useState<Loaded>();
  const [query, setQuery] = React.useState("");
  const [showsList, setShowsList] = React.useState(false);
  const [stored, setStored] = usePersistedState<GraphSettings>(
    graphSettingsKey,
    defaultGraphSettings
  );
  const settings = React.useMemo(() => sanitizeGraphSettings(stored), [stored]);

  React.useEffect(() => {
    let isCurrent = true;

    documents
      .fetchGraph(
        documentId
          ? { documentId, depth }
          : collectionId
            ? { collectionId }
            : {}
      )
      .then((graph) => {
        if (isCurrent) {
          setLoaded({ key, graph });
        }
      })
      .catch(() => {
        if (isCurrent) {
          setLoaded({ key });
        }
      });

    return () => {
      isCurrent = false;
    };
  }, [documents, collectionId, documentId, depth, key]);

  // A graph that was loaded for other parameters is not shown: the scene
  // says that it is loading until the graph that was asked for is there.
  const current = loaded?.key === key ? loaded : undefined;
  const graph = current?.graph;
  const hasFailed = !!current && !graph;

  const center = React.useMemo(
    () =>
      documentId && graph ? centerNode(graph.nodes, documentId) : undefined,
    [graph, documentId]
  );
  const { showLinks, showNesting, showRelations, showOrphans } = settings;
  const visible = React.useMemo(
    () =>
      graph
        ? visibleGraph(
            graph.nodes,
            graph.edges,
            {
              ...defaultGraphSettings,
              showLinks,
              showNesting,
              showRelations,
              showOrphans,
            },
            center?.id
          )
        : undefined,
    [graph, center, showLinks, showNesting, showRelations, showOrphans]
  );
  const nodes = visible?.nodes;

  // What the colors of the dots stand for: the top-level documents in a
  // graph of one collection, the collections otherwise.
  const sections = React.useMemo(
    () => (nodes ? sectionLegend(nodes, sectionColors(nodes)) : []),
    [nodes]
  );
  const collectionIds = React.useMemo(
    () => [
      ...new Set(
        (nodes ?? []).flatMap((node) =>
          node.collectionId ? [node.collectionId] : []
        )
      ),
    ],
    [nodes]
  );
  const titles = new Map((nodes ?? []).map((node) => [node.id, node.title]));
  const legend: LegendItem[] = sections.length
    ? sections.map((entry) => ({
        ...entry,
        label: titles.get(entry.id) || t("Untitled"),
      }))
    : collectionIds.flatMap((id) => {
        const collection = collections.get(id);
        return collection?.color
          ? [{ id, color: collection.color, label: collection.name }]
          : [];
      });
  const shownTypes = edgeTypes.filter(
    (type) =>
      (type === GraphEdgeType.Link && showLinks) ||
      (type === GraphEdgeType.Parent && showNesting) ||
      (type === GraphEdgeType.Relation && showRelations)
  );

  const handleParams = (next: Record<string, string | number | undefined>) => {
    history.replace({
      pathname: location.pathname,
      search: queryString.stringify(
        { ...queryString.parse(location.search), ...next },
        { skipEmptyString: true }
      ),
    });
  };

  const handleSettings = React.useCallback(
    (changes: Partial<GraphSettings>) =>
      setStored((previous) => ({
        ...sanitizeGraphSettings(previous),
        ...changes,
      })),
    [setStored]
  );

  const handleLegend = React.useCallback(
    () => handleSettings({ showLegend: !settings.showLegend }),
    [handleSettings, settings.showLegend]
  );

  const handleList = React.useCallback(
    () => setShowsList((shows) => !shows),
    []
  );

  const handleOpen = React.useCallback(
    (node: GraphNode, newTab: boolean) => {
      if (newTab) {
        window.open(node.url, "_blank", "noopener,noreferrer");
        return;
      }
      history.push(node.url);
    },
    [history]
  );

  const title = center
    ? t("Graph of {{ title }}", { title: center.title || t("Untitled") })
    : t("Graph");

  return (
    <Scene icon={<NetworkIcon />} title={t("Graph")} textTitle={title} wide>
      <Heading>{title}</Heading>
      <Toolbar>
        <InputSearch
          placeholder={t("Find a document in the graph")}
          aria-label={t("Find a document in the graph")}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          short
        />
        {documentId ? (
          <>
            <FilterOptions
              options={Array.from({ length: maxGraphDepth }, (_, index) => ({
                key: String(index + 1),
                label: t("Distance: {{ number }}", { number: index + 1 }),
              }))}
              selectedKeys={[String(depth)]}
              onSelect={(key) => handleParams({ depth: key ?? 1 })}
              defaultLabel={t("Distance")}
            />
            <ScopeLink to={{ pathname: location.pathname }}>
              {t("Show all documents")}
            </ScopeLink>
          </>
        ) : (
          <CollectionFilter
            collectionId={collectionId}
            onSelect={(key) => handleParams({ collectionId: key })}
          />
        )}
        <End>
          {visible && (
            <Text type="tertiary" size="small">
              {t(
                "Documents: {{ documents }}. Connections: {{ connections }}.",
                {
                  documents: visible.nodes.length,
                  connections: visible.edges.length,
                }
              )}
              {graph?.truncated && (
                <>
                  {" "}
                  {t(
                    "Only the most recently updated documents are shown. Choose a collection to see fewer."
                  )}
                </>
              )}
            </Text>
          )}
          <Button
            icon={<BulletedListIcon />}
            aria-pressed={showsList}
            onClick={handleList}
            neutral
          >
            {t("List")}
          </Button>
          <GraphSettingsPopover settings={settings} onChange={handleSettings} />
        </End>
      </Toolbar>
      {hasFailed ? (
        <Empty>{t("The graph could not be loaded.")}</Empty>
      ) : !visible || !nodes ? (
        <Empty>{t("Loading…")}</Empty>
      ) : !nodes.length ? (
        <Empty>{t("There are no documents to show here yet.")}</Empty>
      ) : (
        <GraphCanvas
          key={key}
          nodes={nodes}
          edges={visible.edges}
          query={query}
          centerId={center?.id}
          settings={settings}
          onOpen={handleOpen}
        >
          {showsList ? (
            <ListPanel aria-label={t("Documents in this graph")}>
              <ListHeader>
                {t("Documents in this graph")}
                <NudeButton
                  aria-label={t("Close the list")}
                  onClick={handleList}
                >
                  <CloseIcon size={20} />
                </NudeButton>
              </ListHeader>
              <ul>
                {nodes.map((node) => (
                  <li key={node.id}>
                    <Link to={node.url}>{node.title || t("Untitled")}</Link>
                  </li>
                ))}
              </ul>
            </ListPanel>
          ) : (
            <GraphLegend
              items={legend}
              edgeTypes={shownTypes}
              open={settings.showLegend}
              onToggle={handleLegend}
            />
          )}
        </GraphCanvas>
      )}
    </Scene>
  );
});

const Toolbar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
`;

const End = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-inline-start: auto;
`;

const ScopeLink = styled(Link)`
  color: ${s("textSecondary")};
  font-size: 14px;
  font-weight: 500;

  &:hover {
    color: ${s("text")};
  }
`;

// The list lies over the start of the graph and scrolls on its own.
const ListPanel = styled.nav`
  position: absolute;
  inset-block: 0;
  inset-inline-start: 0;
  width: min(300px, 80%);
  padding: 8px 12px 12px;
  border-inline-end: 1px solid ${s("divider")};
  background: ${s("background")};
  overflow-y: auto;
  font-size: 14px;

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  a {
    display: block;
    padding: 3px 0;
    color: ${s("text")};
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;

    &:hover {
      text-decoration: underline;
    }
  }
`;

const ListHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 4px;
  color: ${s("textSecondary")};
  font-weight: 500;
`;

export default Graph;
