import { previewBlocks } from "./previewBlocks";

const text = (value: string) => ({ type: "text", text: value });
const paragraph = (value: string) => ({
  type: "paragraph",
  content: [text(value)],
});
const attachment =
  "/api/attachments.redirect?id=5b2f6a0e-6c1c-4b0c-9a0b-3f0d1a2b3c4d";

describe("previewBlocks", () => {
  it("should reduce the content to simple blocks", () => {
    const blocks = previewBlocks({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [text("Pricing")] },
        paragraph("From 36 per month."),
        { type: "paragraph" },
        {
          type: "bullet_list",
          content: [
            { type: "list_item", content: [paragraph("One")] },
            { type: "list_item", content: [paragraph("Two")] },
          ],
        },
        { type: "container_notice", content: [paragraph("Note this.")] },
        { type: "table", content: [] },
        { type: "hr" },
      ],
    });

    expect(blocks).toEqual([
      { kind: "heading", text: "Pricing", level: 2 },
      { kind: "text", text: "From 36 per month." },
      { kind: "item", text: "One" },
      { kind: "item", text: "Two" },
      { kind: "notice", text: "Note this." },
      { kind: "table", text: "" },
      { kind: "rule", text: "" },
    ]);
  });

  it("should only show images that are safe to load", () => {
    const image = (src: string) => ({
      type: "paragraph",
      content: [{ type: "image", attrs: { src } }],
    });
    const blocks = previewBlocks({
      type: "doc",
      content: [image("http://insecure.example/a.png"), image(attachment)],
    });

    expect(blocks).toEqual([{ kind: "image", text: "", src: attachment }]);
  });

  it("should limit the blocks and the length of their text", () => {
    const blocks = previewBlocks(
      {
        type: "doc",
        content: Array.from({ length: 30 }, () => paragraph("a".repeat(500))),
      },
      5
    );

    expect(blocks).toHaveLength(5);
    expect(blocks[0].text).toHaveLength(160);
  });

  it("should return nothing for a document without content", () => {
    expect(previewBlocks(undefined)).toEqual([]);
    expect(
      previewBlocks({ type: "doc", content: [{ type: "paragraph" }] })
    ).toEqual([]);
  });
});
