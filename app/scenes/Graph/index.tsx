import { observer } from "mobx-react";
import queryString from "query-string";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useHistory, useLocation } from "react-router-dom";
import styled from "styled-components";
import { s } from "@shared/styles";
import type { DocumentGraph, GraphNode } from "@shared/types";
import { GraphEdgeType, maxGraphDepth } from "@shared/types";
import CollectionFilter from "~/scenes/Search/components/CollectionFilter";
import Empty from "~/components/Empty";
import FilterOptions from "~/components/FilterOptions";
import Heading from "~/components/Heading";
import { NetworkIcon } from "~/components/Icons/NetworkIcon";
import InputSearch from "~/components/InputSearch";
import NudeButton from "~/components/NudeButton";
import Scene from "~/components/Scene";
import Text from "~/components/Text";
import Tooltip from "~/components/Tooltip";
import useStores from "~/hooks/useStores";
import { GraphCanvas } from "~/scenes/Graph/components/GraphCanvas";
import { centerNode } from "~/scenes/Graph/graph";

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
 * of one collection or of the documents around one document.
 *
 * @returns the scene.
 */
export const Graph = observer(function Graph_() {
  const { t } = useTranslation();
  const { documents } = useStores();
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
  const [hidden, setHidden] = React.useState<readonly GraphEdgeType[]>([]);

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

  const edges = React.useMemo(
    () => (graph?.edges ?? []).filter((edge) => !hidden.includes(edge.type)),
    [graph, hidden]
  );
  const nodes = graph?.nodes;
  const center = React.useMemo(
    () => (documentId && nodes ? centerNode(nodes, documentId) : undefined),
    [nodes, documentId]
  );

  const typeNames: Record<GraphEdgeType, string> = {
    [GraphEdgeType.Link]: t("Links"),
    [GraphEdgeType.Parent]: t("Nesting"),
    [GraphEdgeType.Relation]: t("Relations"),
  };
  const typeHelp: Record<GraphEdgeType, string> = {
    [GraphEdgeType.Link]: t("One document links to the other in its text."),
    [GraphEdgeType.Parent]: t("One document is nested under the other."),
    [GraphEdgeType.Relation]: t(
      "A relation property of one document holds the other."
    ),
  };

  const handleParams = (next: Record<string, string | number | undefined>) => {
    history.replace({
      pathname: location.pathname,
      search: queryString.stringify(
        { ...queryString.parse(location.search), ...next },
        { skipEmptyString: true }
      ),
    });
  };

  const handleToggle = (type: GraphEdgeType) => {
    setHidden((current) =>
      current.includes(type)
        ? current.filter((item) => item !== type)
        : [...current, type]
    );
  };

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
        <Legend role="group" aria-label={t("Connections to show")}>
          {edgeTypes.map((type) => (
            <Tooltip key={type} content={typeHelp[type]}>
              <LegendButton
                aria-pressed={!hidden.includes(type)}
                onClick={() => handleToggle(type)}
              >
                <Swatch $type={type} aria-hidden />
                {typeNames[type]}
              </LegendButton>
            </Tooltip>
          ))}
        </Legend>
      </Toolbar>
      {hasFailed ? (
        <Empty>{t("The graph could not be loaded.")}</Empty>
      ) : !nodes ? (
        <Empty>{t("Loading…")}</Empty>
      ) : !nodes.length ? (
        <Empty>{t("There are no documents to show here yet.")}</Empty>
      ) : (
        <>
          <GraphCanvas
            nodes={nodes}
            edges={edges}
            query={query}
            centerId={center?.id}
            onOpen={handleOpen}
          />
          <Text as="p" type="tertiary" size="small">
            {t("Documents: {{ documents }}. Connections: {{ connections }}.", {
              documents: nodes.length,
              connections: edges.length,
            })}
            {graph?.truncated && (
              <>
                {" "}
                {t(
                  "Only the most recently updated documents are shown. Choose a collection to see fewer."
                )}
              </>
            )}
          </Text>
          <Details>
            <summary>{t("Documents in this graph")}</summary>
            <ul>
              {nodes.map((node) => (
                <li key={node.id}>
                  <Link to={node.url}>{node.title || t("Untitled")}</Link>
                </li>
              ))}
            </ul>
          </Details>
        </>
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

const Legend = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-inline-start: auto;
`;

const LegendButton = styled(NudeButton)`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  width: auto;
  height: 28px;
  padding: 0 8px;
  border-radius: 4px;
  color: ${s("textSecondary")};
  font-size: 14px;
  transition: opacity 150ms ease;

  &[aria-pressed="false"] {
    opacity: 0.45;
    text-decoration: line-through;
  }

  &:hover {
    background: ${s("backgroundSecondary")};
  }
`;

// A short line in the style of the connections of its kind.
const Swatch = styled.span<{ $type: GraphEdgeType }>`
  width: 18px;
  border-top: 2px
    ${(props) => (props.$type === GraphEdgeType.Parent ? "dashed" : "solid")}
    ${(props) =>
      props.$type === GraphEdgeType.Relation ? s("accent") : s("textTertiary")};
`;

const ScopeLink = styled(Link)`
  color: ${s("textSecondary")};
  font-size: 14px;
  font-weight: 500;

  &:hover {
    color: ${s("text")};
  }
`;

const Details = styled.details`
  margin: 8px 0 24px;
  color: ${s("textSecondary")};
  font-size: 14px;

  summary {
    cursor: var(--pointer);
  }

  ul {
    margin: 8px 0 0;
    padding-inline-start: 20px;
    columns: 3 220px;
  }

  a {
    color: ${s("text")};
  }
`;

export default Graph;
