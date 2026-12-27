import type Token from "markdown-it/lib/token.mjs";
import { WarningIcon, InfoIcon, StarredIcon, DoneIcon } from "outline-icons";
import { wrappingInputRule } from "prosemirror-inputrules";
import type {
  NodeSpec,
  Node as ProsemirrorNode,
  NodeType,
} from "prosemirror-model";
import type { Command, EditorState, Transaction } from "prosemirror-state";
import type { Primitive } from "utility-types";
import { validateColorHex } from "../../utils/color";
import toggleWrap from "../commands/toggleWrap";
import type { MarkdownSerializerState } from "../lib/markdown/serializer";
import { findParentNodeClosestToPos } from "../queries/findParentNode";
import noticesRule from "../rules/notices";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import type { ComponentProps } from "../types";
import Node from "./Node";

export enum NoticeTypes {
  Info = "info",
  Success = "success",
  Tip = "tip",
  Warning = "warning",
}

export default class Notice extends Node {
  /**
   * Get the class names of a notice.
   *
   * @param node the notice node.
   * @returns the class names.
   */
  static className(node: ProsemirrorNode) {
    return `${EditorStyleHelper.notice} ${node.attrs.style}${
      Notice.customColor(node) ? " custom-color" : ""
    }`;
  }

  /**
   * Get the custom color of a notice, if it has a valid one.
   *
   * @param node the notice node.
   * @returns the color as hex, or undefined.
   */
  static customColor(node: ProsemirrorNode): string | undefined {
    const color = node.attrs.color;
    return typeof color === "string" && validateColorHex(color)
      ? color
      : undefined;
  }

  /**
   * Get the inline style that sets the custom color of a notice.
   *
   * @param node the notice node.
   * @returns the style declaration, or undefined.
   */
  static colorStyle(node: ProsemirrorNode) {
    const color = Notice.customColor(node);
    return color ? `--notice-custom-color: ${color}` : undefined;
  }

  /**
   * Get the style object that sets the custom color of a notice.
   *
   * @param node the notice node.
   * @returns the style object, or undefined.
   */
  static colorVars(node: ProsemirrorNode): React.CSSProperties | undefined {
    const color = Notice.customColor(node);
    return color
      ? Object.fromEntries([["--notice-custom-color", color]])
      : undefined;
  }

  get name() {
    return "container_notice";
  }

  get rulePlugins() {
    return [noticesRule];
  }

  get schema(): NodeSpec {
    return {
      attrs: {
        style: {
          default: NoticeTypes.Info,
        },
        icon: {
          default: null,
          validate: "string|null",
        },
        color: {
          default: null,
          validate: "string|null",
        },
      },
      content:
        "(list | blockquote | hr | paragraph | heading | code_block | code_fence | attachment | table)+",
      group: "block",
      defining: true,
      draggable: false,
      parseDOM: [
        {
          tag: `div.${EditorStyleHelper.notice}`,
          preserveWhitespace: "full",
          contentElement: (node: HTMLDivElement) =>
            node.querySelector(`div.${EditorStyleHelper.noticeContent}`) ||
            node,
          getAttrs: (dom: HTMLDivElement) => ({
            style: dom.className.includes(NoticeTypes.Tip)
              ? NoticeTypes.Tip
              : dom.className.includes(NoticeTypes.Warning)
                ? NoticeTypes.Warning
                : dom.className.includes(NoticeTypes.Success)
                  ? NoticeTypes.Success
                  : undefined,
            icon: dom.dataset.icon || null,
            color: validateColorHex(dom.dataset.color ?? "")
              ? dom.dataset.color
              : null,
          }),
        },
        // Quill editor parsing
        {
          tag: "div.ql-hint",
          preserveWhitespace: "full",
          getAttrs: (dom: HTMLDivElement) => ({
            style: dom.dataset.hint,
          }),
        },
        // GitBook parsing
        {
          tag: "div.alert.theme-admonition",
          preserveWhitespace: "full",
          getAttrs: (dom: HTMLDivElement) => ({
            style: dom.className.includes(NoticeTypes.Warning)
              ? NoticeTypes.Warning
              : dom.className.includes(NoticeTypes.Success)
                ? NoticeTypes.Success
                : undefined,
          }),
        },
        // Confluence parsing
        {
          tag: "div.confluence-information-macro",
          preserveWhitespace: "full",
          getAttrs: (dom: HTMLDivElement) => ({
            style: dom.className.includes("confluence-information-macro-tip")
              ? NoticeTypes.Success
              : dom.className.includes("confluence-information-macro-note")
                ? NoticeTypes.Tip
                : dom.className.includes("confluence-information-macro-warning")
                  ? NoticeTypes.Warning
                  : undefined,
          }),
        },
      ],
      toDOM: (node) => [
        "div",
        {
          class: Notice.className(node),
          style: Notice.colorStyle(node),
          "data-icon": node.attrs.icon ?? undefined,
          "data-color": node.attrs.color ?? undefined,
        },
        ["div", { class: EditorStyleHelper.noticeContent }, 0],
      ],
    };
  }

  commands({ type }: { type: NodeType }) {
    return {
      container_notice: (attrs: Record<string, Primitive>) =>
        toggleWrap(type, attrs),
      info: (): Command => (state, dispatch) =>
        this.handleStyleChange(state, dispatch, NoticeTypes.Info),
      warning: (): Command => (state, dispatch) =>
        this.handleStyleChange(state, dispatch, NoticeTypes.Warning),
      success: (): Command => (state, dispatch) =>
        this.handleStyleChange(state, dispatch, NoticeTypes.Success),
      tip: (): Command => (state, dispatch) =>
        this.handleStyleChange(state, dispatch, NoticeTypes.Tip),
      setNoticeIcon:
        (attrs?: { icon?: string | null }): Command =>
        (state, dispatch) =>
          this.handleAttrChange(state, dispatch, { icon: attrs?.icon ?? null }),
      setNoticeColor:
        (attrs?: { color?: string | null }): Command =>
        (state, dispatch) =>
          this.handleAttrChange(state, dispatch, {
            color:
              attrs?.color && validateColorHex(attrs.color)
                ? attrs.color
                : null,
          }),
    };
  }

  handleAttrChange = (
    state: EditorState,
    dispatch: ((tr: Transaction) => void) | undefined,
    attrs: Record<string, Primitive>
  ): boolean => {
    const notice = findParentNodeClosestToPos(
      state.selection.$from,
      (node) => node.type === state.schema.nodes.container_notice
    );

    if (!notice) {
      return false;
    }

    dispatch?.(
      state.tr.setNodeMarkup(notice.pos, undefined, {
        ...notice.node.attrs,
        ...attrs,
      })
    );
    return true;
  };

  handleStyleChange = (
    state: EditorState,
    dispatch: ((tr: Transaction) => void) | undefined,
    style: NoticeTypes
  ): boolean => {
    const { tr, selection } = state;
    const { $from } = selection;
    const notice = findParentNodeClosestToPos(
      $from,
      (node) => node.type === state.schema.nodes.container_notice
    );

    if (!notice) {
      return false;
    }

    if (dispatch) {
      const transaction = tr.setNodeMarkup(notice.pos, undefined, {
        ...notice.node.attrs,
        style,
      });
      dispatch(transaction);
    }
    return true;
  };

  component = (props: ComponentProps) => {
    const { node } = props;

    let icon;
    if (node.attrs.icon) {
      icon = <span className="emoji">{node.attrs.icon}</span>;
    } else if (node.attrs.style === NoticeTypes.Tip) {
      icon = <StarredIcon />;
    } else if (node.attrs.style === NoticeTypes.Warning) {
      icon = <WarningIcon />;
    } else if (node.attrs.style === NoticeTypes.Success) {
      icon = <DoneIcon />;
    } else {
      icon = <InfoIcon />;
    }

    return (
      <div className={Notice.className(node)} style={Notice.colorVars(node)}>
        <div className={EditorStyleHelper.noticeIcon} contentEditable={false}>
          {icon}
        </div>
        <div
          className={EditorStyleHelper.noticeContent}
          ref={props.contentRef}
        />
      </div>
    );
  };

  inputRules({ type }: { type: NodeType }) {
    return [wrappingInputRule(/^:::$/, type)];
  }

  toMarkdown(state: MarkdownSerializerState, node: ProsemirrorNode) {
    // Separate writes, so that a list or quote delimiter also prefixes the opener.
    state.write("\n");
    state.write(
      ":::" +
        (node.attrs.style || "info") +
        (node.attrs.icon ? ` icon=${node.attrs.icon}` : "") +
        (node.attrs.color ? ` color=${node.attrs.color}` : "") +
        "\n"
    );
    state.renderContent(node);
    state.ensureNewLine();
    state.write(":::");
    state.closeBlock(node);
  }

  parseMarkdown() {
    return {
      block: "container_notice",
      getAttrs: (tok: Token) => {
        const [style, ...options] = tok.info.trim().split(/\s+/);
        const values = Object.fromEntries(
          options.map((option) => {
            const index = option.indexOf("=");
            return index === -1
              ? [option, ""]
              : [option.slice(0, index), option.slice(index + 1)];
          })
        );

        return {
          style,
          icon: values.icon || null,
          color: validateColorHex(values.color ?? "") ? values.color : null,
        };
      },
    };
  }
}
