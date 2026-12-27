import type { DefaultTheme } from "styled-components";
import { css } from "styled-components";
import BlockBackground from "../marks/BlockBackground";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";

type Props = {
  theme: DefaultTheme;
};

const bookmark = EditorStyleHelper.bookmark;

/** The text blocks that can have a background color. */
const colorable = ":is(p, h1, h2, h3, h4, h5, h6)";

/** One rule per preset that sets the color of a block that has the mark. */
const blockBackgroundRules = BlockBackground.presetColors
  .map(
    (preset) => `
    ${colorable}:has([data-block-background="${preset.value}"]) {
      --block-background: var(${preset.variable}, ${preset.light});
    }`
  )
  .join("\n");

/**
 * Styles of the bookmark block and of blocks with a background color.
 */
export const bookmarkStyle = (props: Props) => css`
  /* Bookmark */

  a.${bookmark} {
    display: flex;
    align-items: stretch;
    margin: 0.75em 0;
    border: 1px solid ${props.theme.divider};
    border-radius: ${EditorStyleHelper.blockRadius};
    color: ${props.theme.text};
    font-weight: normal;
    text-decoration: none;
    overflow: hidden;
    cursor: var(--pointer);
    user-select: none;

    &:hover {
      background: ${props.theme.listItemHoverBackground};
      text-decoration: none;
    }

    &.ProseMirror-selectednode {
      outline: 2px solid ${props.theme.selected};
      outline-offset: 2px;
    }
  }

  .${bookmark}-text {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    justify-content: center;
    gap: 4px;
    min-width: 0;
    padding: 12px 14px;
  }

  .${bookmark}-title {
    font-size: 0.95em;
    font-weight: 500;
    line-height: 1.4;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .${bookmark}-description {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    color: ${props.theme.textSecondary};
    font-size: 0.85em;
    line-height: 1.4;
    overflow: hidden;
  }

  .${bookmark}-url {
    display: flex;
    align-items: center;
    gap: 6px;
    color: ${props.theme.textTertiary};
    font-size: 0.85em;
    line-height: 1.4;

    span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  img.${bookmark}-favicon {
    flex-shrink: 0;
    width: 16px;
    height: 16px;
    margin: 0;
    border-radius: 2px;
  }

  img.${bookmark}-image {
    flex: 0 0 30%;
    width: 30%;
    max-width: 240px;
    max-height: 120px;
    margin: 0;
    border-radius: 0;
    object-fit: cover;
  }

  @media (max-width: 480px) {
    img.${bookmark}-image {
      display: none;
    }
  }

  /* Block background */

  ${blockBackgroundRules}

  ${colorable}:has([data-block-background]) {
    background: var(--block-background);
    box-shadow: 0 0 0 4px var(--block-background);
    border-radius: 2px;
  }

  /* The block is painted, so the text itself is not. */
  [data-block-background] {
    background-color: transparent !important;
  }
`;
