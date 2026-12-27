import styled from "styled-components";
import { s } from "@shared/styles";
import type { PreviewBlock } from "./previewBlocks";

interface Props {
  /** The blocks to draw, see `previewBlocks`. */
  blocks: PreviewBlock[];
}

/**
 * A small rendering of the start of a page, used as the cover of a card when
 * the document has no cover of its own. It is decoration: the card has the
 * title and the link.
 *
 * @param props the blocks of the page.
 * @returns the rendering, which scales with the width of its container.
 */
export function PagePreview({ blocks }: Props) {
  return (
    <Page aria-hidden>
      {blocks.map((block, index) => {
        switch (block.kind) {
          case "heading":
            return (
              <Heading key={index} $level={block.level ?? 1}>
                {block.text}
              </Heading>
            );
          case "item":
            return <Item key={index}>{block.text}</Item>;
          case "quote":
            return <Quote key={index}>{block.text}</Quote>;
          case "code":
            return <Code key={index}>{block.text}</Code>;
          case "notice":
            return <Notice key={index}>{block.text}</Notice>;
          case "image":
            return <img key={index} src={block.src} alt="" loading="lazy" />;
          case "table":
            return <Table key={index} />;
          case "rule":
            return <Rule key={index} />;
          default:
            return <Text key={index}>{block.text}</Text>;
        }
      })}
    </Page>
  );
}

// Sizes are in em and the font size follows the width of the card, so the
// page keeps its proportions at any card width.
const Page = styled.div`
  position: relative;
  height: 100%;
  padding: 1.6em 1.8em 0;
  overflow: hidden;
  font-size: 3.1cqw;
  line-height: 1.45;
  color: ${s("textSecondary")};
  background: ${s("background")};
  pointer-events: none;
  user-select: none;

  &::after {
    content: "";
    position: absolute;
    inset: auto 0 0;
    height: 35%;
    background: linear-gradient(transparent, ${s("background")});
  }

  img {
    display: block;
    max-width: 100%;
    max-height: 9em;
    margin: 0.5em 0;
    border-radius: 0.3em;
    object-fit: cover;
  }
`;

const Text = styled.p`
  margin: 0 0 0.5em;
`;

const Heading = styled.p<{ $level: number }>`
  margin: 0.2em 0 0.35em;
  font-weight: 600;
  font-size: ${(props) => (props.$level <= 1 ? 1.5 : props.$level === 2 ? 1.3 : 1.1)}em;
  line-height: 1.25;
  color: ${s("text")};
`;

const Item = styled.p`
  position: relative;
  margin: 0 0 0.25em;
  padding-inline-start: 1.2em;

  &::before {
    content: "";
    position: absolute;
    inset-inline-start: 0.3em;
    top: 0.55em;
    width: 0.35em;
    height: 0.35em;
    border-radius: 50%;
    background: currentColor;
  }
`;

const Quote = styled.p`
  margin: 0 0 0.5em;
  padding-inline-start: 0.8em;
  border-inline-start: 0.2em solid ${s("divider")};
`;

const Code = styled.p`
  margin: 0 0 0.5em;
  padding: 0.5em 0.7em;
  border-radius: 0.3em;
  background: ${s("backgroundSecondary")};
  font-family: ${s("fontFamilyMono")};
  font-size: 0.9em;
  white-space: nowrap;
  overflow: hidden;
`;

const Notice = styled.p`
  margin: 0 0 0.5em;
  padding: 0.5em 0.7em;
  border-inline-start: 0.2em solid ${s("accent")};
  border-radius: 0.3em;
  background: ${s("backgroundSecondary")};
`;

const Table = styled.div`
  height: 4.5em;
  margin: 0.3em 0 0.6em;
  border: 1px solid ${s("divider")};
  border-radius: 0.3em;
  background:
    linear-gradient(${s("backgroundSecondary")} 0 0) top / 100% 1.5em no-repeat,
    repeating-linear-gradient(
      transparent 0 calc(1.5em - 1px),
      ${s("divider")} calc(1.5em - 1px) 1.5em
    );
`;

const Rule = styled.hr`
  margin: 0.6em 0;
  border: 0;
  border-top: 1px solid ${s("divider")};
`;
