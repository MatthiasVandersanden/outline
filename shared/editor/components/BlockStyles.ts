import type { DefaultTheme } from "styled-components";
import { css } from "styled-components";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";

type Props = {
  theme: DefaultTheme;
  readOnly?: boolean;
};

/** The most tabs for which a rule that displays the active panel is made. */
const maxTabs = 10;

const activeTabRules = Array.from(
  { length: maxTabs },
  (_, index) => `
    .${EditorStyleHelper.tabsContent}[data-active="${index}"]
      > .${EditorStyleHelper.tab}:nth-child(${index + 1}) {
      display: block;
    }`
).join("\n");

/**
 * Styles of the layout and navigation blocks: table of contents, breadcrumbs,
 * audio, columns, tabs, footnotes, and custom notices.
 */
export const blockStyle = (props: Props) => css`
  counter-reset: footnote;

  /* Table of contents */

  .${EditorStyleHelper.tableOfContents} {
    margin: 0.75em 0;
    padding: 2px 0;
    border-radius: ${EditorStyleHelper.blockRadius};
    font-size: 0.95em;
    user-select: none;

    ol {
      list-style: none;
      margin: 0;
      padding: 0;
    }

    li {
      margin: 0;
    }

    a {
      display: block;
      padding: 3px 8px;
      border-radius: 4px;
      color: ${props.theme.textSecondary};
      text-decoration: underline;
      text-decoration-color: ${props.theme.divider};
      text-underline-offset: 3px;
      cursor: var(--pointer);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;

      &:hover {
        color: ${props.theme.text};
        background: ${props.theme.listItemHoverBackground};
      }
    }

    .empty {
      margin: 0;
      padding: 3px 8px;
      color: ${props.theme.textTertiary};
    }

    &.ProseMirror-selectednode {
      outline: 2px solid ${props.theme.selected};
      outline-offset: 2px;
    }
  }

  /* Breadcrumbs */

  .${EditorStyleHelper.breadcrumbs} {
    margin: 0.5em 0;
    border-radius: ${EditorStyleHelper.blockRadius};
    font-size: 0.9em;
    color: ${props.theme.textTertiary};
    user-select: none;

    ol {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      list-style: none;
      margin: 0;
      padding: 0;
    }

    li {
      display: inline-flex;
      align-items: center;
      margin: 0;
      min-width: 0;
    }

    li + li::before {
      content: "/";
      padding: 0 6px;
      color: ${props.theme.divider};
    }

    a,
    span[aria-current] {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 4px;
      border-radius: 4px;
      color: ${props.theme.textSecondary};
      text-decoration: none;
      font-weight: 500;
    }

    span[aria-current] {
      color: ${props.theme.text};
    }

    a:hover {
      background: ${props.theme.listItemHoverBackground};
      color: ${props.theme.text};
    }

    &.ProseMirror-selectednode {
      outline: 2px solid ${props.theme.selected};
      outline-offset: 2px;
    }
  }

  /* Audio */

  .${EditorStyleHelper.audio} {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin: 0.75em 0;
    padding: 10px 12px;
    border: 1px solid ${props.theme.divider};
    border-radius: ${EditorStyleHelper.blockRadius};
    background: ${props.theme.backgroundSecondary};

    .title {
      font-size: 0.9em;
      font-weight: 500;
      color: ${props.theme.textSecondary};
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    audio {
      display: block;
      width: 100%;
      height: 36px;
    }

    &.ProseMirror-selectednode {
      outline: 2px solid ${props.theme.selected};
    }
  }

  /* Columns */

  .${EditorStyleHelper.columns} {
    display: flex;
    gap: 24px;
    margin: 0.5em 0;

    > .${EditorStyleHelper.column} {
      flex: 1 1 0;
      min-width: 0;
      border-radius: 4px;

      > :first-child {
        margin-top: 0;
      }

      > :last-child {
        margin-bottom: 0;
      }
    }

    @media (max-width: 600px) {
      flex-direction: column;
      gap: 0.5em;
    }
  }

  ${
    props.readOnly
      ? ""
      : css`
          .${EditorStyleHelper.columns} > .${EditorStyleHelper.column} {
            box-shadow: 0 0 0 1px transparent;
            transition: box-shadow 100ms ease-in-out;
          }

          .${EditorStyleHelper.columns}:hover > .${EditorStyleHelper.column},
          .${EditorStyleHelper.columns}:focus-within
          > .${EditorStyleHelper.column} {
            box-shadow:
              0 0 0 8px ${props.theme.background},
              0 0 0 9px ${props.theme.divider};
          }
        `
  }

  /* Tabs */

  .${EditorStyleHelper.tabs} {
    margin: 0.75em 0;

    .${EditorStyleHelper.tabsBar} {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 2px;
      border-bottom: 1px solid ${props.theme.divider};
      margin-bottom: 0.75em;
      user-select: none;

      button {
        appearance: none;
        border: 0;
        background: none;
        font: inherit;
        color: ${props.theme.textTertiary};
        cursor: var(--pointer);
      }

      .tab-label {
        position: relative;
        padding: 6px 10px;
        margin-bottom: -1px;
        font-size: 0.9em;
        font-weight: 500;
        border-bottom: 2px solid transparent;
        border-radius: 4px 4px 0 0;
        outline: none;

        &:hover {
          color: ${props.theme.text};
        }

        &[aria-selected="true"] {
          color: ${props.theme.text};
          border-bottom-color: ${props.theme.text};
        }

        &[contenteditable="plaintext-only"] {
          cursor: text;
          background: ${props.theme.backgroundSecondary};
        }
      }

      .tab-action {
        width: 24px;
        height: 24px;
        line-height: 22px;
        border-radius: 4px;
        opacity: 0;
        transition: opacity 100ms ease-in-out;

        &:hover {
          background: ${props.theme.listItemHoverBackground};
          color: ${props.theme.text};
        }
      }
    }

    &:hover .tab-action,
    &:focus-within .tab-action {
      opacity: 1;
    }

    .${EditorStyleHelper.tab} {
      > :first-child {
        margin-top: 0;
      }

      /* Without a node view, such as in an export, every panel is shown
         below its title. */
      &::before {
        content: attr(data-title);
        display: block;
        font-weight: 600;
        margin: 0.75em 0 0.25em;
      }
    }

    .${EditorStyleHelper.tabsContent} > .${EditorStyleHelper.tab} {
      display: none;

      &::before {
        content: none;
      }
    }

    ${activeTabRules}
  }

  @media print {
    .${EditorStyleHelper.tabs} .${EditorStyleHelper.tabsBar} {
      display: none;
    }

    .${EditorStyleHelper.tabs} .${EditorStyleHelper.tabsContent}
    > .${EditorStyleHelper.tab} {
      display: block;

      &::before {
        content: attr(data-title);
      }
    }
  }

  /* Footnotes */

  sup.${EditorStyleHelper.footnote} {
    counter-increment: footnote;
    cursor: var(--pointer);
    color: ${props.theme.accent};
    font-weight: 500;
    padding: 0 1px;
    border-radius: 2px;

    &::after {
      content: counter(footnote);
    }

    &.ProseMirror-selectednode {
      outline: 2px solid ${props.theme.selected};
    }
  }

  ol.${EditorStyleHelper.footnotes} {
    margin: 2em 0 0;
    padding: 1em 0 0 1.75em;
    border-top: 1px solid ${props.theme.divider};
    font-size: 0.875em;
    color: ${props.theme.textSecondary};
    cursor: default;

    li {
      margin: 0.25em 0;
      padding-inline-start: 4px;
    }

    .text {
      outline: none;
      border-radius: 2px;
      white-space: pre-wrap;
      word-break: break-word;

      &[contenteditable] {
        cursor: text;
      }

      &:empty::before {
        content: attr(data-placeholder);
        color: ${props.theme.placeholder};
      }

      &:focus {
        color: ${props.theme.text};
        box-shadow:
          0 0 0 2px ${props.theme.background},
          0 0 0 3px ${props.theme.divider};
      }
    }

    .back {
      appearance: none;
      border: 0;
      background: none;
      padding: 0 4px;
      margin-inline-start: 4px;
      font: inherit;
      color: ${props.theme.textTertiary};
      cursor: var(--pointer);
      opacity: 0;
    }

    li:hover .back,
    .back:focus-visible {
      opacity: 1;
    }
  }

  /* Notices with a custom icon or color */

  .${EditorStyleHelper.notice} .${EditorStyleHelper.noticeIcon} .emoji {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    font-size: 18px;
    line-height: 1;
    font-family: ${props.theme.fontFamilyEmoji};
  }

  .${EditorStyleHelper.notice}.custom-color {
    background: color-mix(
      in srgb,
      var(--notice-custom-color) ${props.theme.isDark ? 18 : 10}%, transparent
    );
    border-color: color-mix(
      in srgb,
      var(--notice-custom-color) 35%,
      transparent
    );
    color: ${props.theme.text};

    --notice-background: color-mix(
      in srgb,
      var(--notice-custom-color) ${props.theme.isDark ? 18 : 10}%,
        ${props.theme.background}
    );
    --notice-divider: color-mix(
      in srgb,
      var(--notice-custom-color) 25%,
      ${props.theme.background}
    );

    a {
      color: ${props.theme.text};
    }

    .${EditorStyleHelper.noticeIcon} {
      color: var(--notice-custom-color);
    }
  }

  /* Table formulas and typed columns */

  .${EditorStyleHelper.tableFormula}:not(
  .${EditorStyleHelper.tableFormulaEditing}
  ) {
    > p {
      height: 0 !important;
      min-height: 0 !important;
      margin: 0 !important;
      padding: 0 !important;
      line-height: 0 !important;
      overflow: hidden;
      opacity: 0;
    }

    &::after {
      content: attr(data-result);
      display: block;
      font-variant-numeric: tabular-nums;
      text-align: end;
    }

    &.${EditorStyleHelper.tableCellInvalid}::after {
      color: ${props.theme.danger};
      font-size: 0.9em;
    }
  }

  .${EditorStyleHelper.tableFormulaEditing} > p {
    font-family: ${props.theme.fontFamilyMono};
    font-size: 0.9em;
  }

  .${EditorStyleHelper.tableCellNumber} {
    font-variant-numeric: tabular-nums;

    > p {
      text-align: end;
    }
  }

  .${EditorStyleHelper.tableCellDate} {
    font-variant-numeric: tabular-nums;
  }

  .${EditorStyleHelper.tableCellNumber}.${EditorStyleHelper.tableCellInvalid}:not(.${EditorStyleHelper.tableFormula}) > p,
  .${EditorStyleHelper.tableCellDate}.${EditorStyleHelper.tableCellInvalid}:not(.${EditorStyleHelper.tableFormula}) > p {
    text-decoration: underline wavy ${props.theme.danger};
    text-decoration-thickness: 1px;
    text-underline-offset: 3px;
  }

  .${EditorStyleHelper.tableCellCheckbox} {
    > p {
      height: 0 !important;
      min-height: 0 !important;
      margin: 0 !important;
      padding: 0 !important;
      line-height: 0 !important;
      overflow: hidden;
      opacity: 0;
    }

    .${EditorStyleHelper.tableCheckbox} {
      display: block;
      width: 16px;
      height: 16px;
      margin: 4px auto;
      accent-color: ${props.theme.accent};
      cursor: var(--pointer);
    }
  }
`;
