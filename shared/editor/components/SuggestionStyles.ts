import { transparentize } from "polished";
import type { DefaultTheme } from "styled-components";
import { css } from "styled-components";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";

interface Props {
  theme: DefaultTheme;
}

/**
 * The styles of suggested changes: content that is suggested to be added is
 * colored and underlined, content that is suggested to be removed is colored
 * and struck through.
 *
 * @param props the props of the editor, including the theme.
 * @returns the styles.
 */
export const suggestionStyle = (props: Props) => css`
  .${EditorStyleHelper.suggestionInsertion} {
    color: ${props.theme.accent};
    background: ${transparentize(0.9, props.theme.accent)};
    text-decoration: underline;
    text-decoration-color: ${transparentize(0.4, props.theme.accent)};
    text-underline-offset: 0.15em;
    border-radius: 2px;
  }

  .${EditorStyleHelper.suggestionDeletion} {
    color: ${props.theme.danger};
    background: ${transparentize(0.92, props.theme.danger)};
    text-decoration: line-through;
    text-decoration-color: ${transparentize(0.3, props.theme.danger)};
    border-radius: 2px;
  }

  .${EditorStyleHelper.suggestionInsertion} a,
  .${EditorStyleHelper.suggestionDeletion} a {
    color: inherit;
  }

  @media print {
    .${EditorStyleHelper.suggestionInsertion},
    .${EditorStyleHelper.suggestionDeletion} {
      background: none;
    }
  }
`;
