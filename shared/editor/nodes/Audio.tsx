import type Token from "markdown-it/lib/token.mjs";
import type {
  NodeSpec,
  NodeType,
  Node as ProsemirrorNode,
} from "prosemirror-model";
import type { Command } from "prosemirror-state";
import type { Primitive } from "utility-types";
import { sanitizeUrl } from "../../utils/urls";
import toggleWrap from "../commands/toggleWrap";
import type { MarkdownSerializerState } from "../lib/markdown/serializer";
import { getDisplayUrl } from "../lib/uploadPlaceholder";
import attachmentsRule from "../rules/links";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import type { ComponentProps } from "../types";
import Node from "./Node";

/**
 * A block that plays an uploaded audio file.
 */
export default class Audio extends Node {
  get name() {
    return "audio";
  }

  get rulePlugins() {
    return [attachmentsRule];
  }

  get schema(): NodeSpec {
    return {
      attrs: {
        id: {
          default: null,
        },
        src: {
          default: null,
        },
        title: {
          default: null,
          validate: "string|null",
        },
      },
      group: "block",
      selectable: true,
      draggable: false,
      defining: true,
      atom: true,
      parseDOM: [
        {
          priority: 100,
          tag: "audio",
          getAttrs: (dom: HTMLAudioElement) => ({
            id: dom.id,
            title: dom.getAttribute("title"),
            src: dom.getAttribute("src"),
          }),
        },
      ],
      toDOM: (node) => [
        "div",
        { class: EditorStyleHelper.audio },
        [
          "audio",
          {
            id: node.attrs.id,
            src: sanitizeUrl(node.attrs.src),
            title: node.attrs.title,
            controls: true,
          },
        ],
      ],
      leafText: (node) => node.attrs.title,
    };
  }

  component = ({ node, isSelected, view }: ComponentProps) => (
    <div
      contentEditable={false}
      className={
        isSelected
          ? `${EditorStyleHelper.audio} ProseMirror-selectednode`
          : EditorStyleHelper.audio
      }
    >
      {node.attrs.title ? (
        <span className="title">{node.attrs.title}</span>
      ) : null}
      <audio
        src={sanitizeUrl(getDisplayUrl(view.state, node.attrs.src))}
        title={node.attrs.title ?? undefined}
        preload="metadata"
        controls
      />
    </div>
  );

  commands({ type }: { type: NodeType }) {
    return {
      audio: (attrs: Record<string, Primitive>) => toggleWrap(type, attrs),
      deleteAudio: (): Command => (state, dispatch) => {
        dispatch?.(state.tr.deleteSelection());
        return true;
      },
    };
  }

  toMarkdown(state: MarkdownSerializerState, node: ProsemirrorNode) {
    // Separate writes, so that a list or quote delimiter also prefixes the opener.
    state.write("\n");
    state.write(`[${node.attrs.title ?? ""} audio](${node.attrs.src})`);
    state.closeBlock(node);
  }

  parseMarkdown() {
    return {
      node: "audio",
      getAttrs: (tok: Token) => ({
        src: tok.attrGet("src"),
        title: tok.attrGet("title"),
      }),
    };
  }
}
