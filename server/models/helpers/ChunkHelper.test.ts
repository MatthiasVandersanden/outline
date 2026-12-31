import { PropertyType } from "@shared/types";
import { parser } from "@server/editor";
import { ChunkHelper, ChunkSource } from "./ChunkHelper";
import { DocumentHelper } from "./DocumentHelper";

describe("ChunkHelper", () => {
  describe("fromDocument", () => {
    it("splits a document at headings with their path and anchor", () => {
      const node = parser.parse(
        "Intro text\n\n## Pricing\n\nPrices are yearly.\n\n### Discounts\n\nResellers get 20%.\n\n## Support\n\nEmail us."
      );
      const chunks = ChunkHelper.fromDocument(node);

      expect(chunks.map((chunk) => [chunk.heading, chunk.text])).toEqual([
        [null, "Intro text"],
        ["Pricing", "Prices are yearly."],
        ["Pricing › Discounts", "Resellers get 20%."],
        ["Support", "Email us."],
      ]);
      expect(chunks.map((chunk) => chunk.anchor)).toEqual([
        null,
        "h-pricing",
        "h-discounts",
        "h-support",
      ]);
      expect(chunks.every((c) => c.source === ChunkSource.Document)).toBe(true);
    });

    it("uses the same anchors as getAnchorContent for duplicate headings", () => {
      const markdown = "## Notes\n\nFirst\n\n## Notes\n\nSecond";
      const node = parser.parse(markdown);
      const chunks = ChunkHelper.fromDocument(node);

      expect(chunks[1].anchor).toEqual("h-notes-1");
      expect(
        DocumentHelper.getAnchorContent(node.toJSON(), chunks[1].anchor ?? "")
      ).toContain("Second");
    });

    it("keeps chunks under the maximum length", () => {
      const paragraph = "word ".repeat(200).trim();
      const node = parser.parse(
        Array.from({ length: 10 }, () => paragraph).join("\n\n")
      );
      const chunks = ChunkHelper.fromDocument(node);

      expect(chunks.length).toBeGreaterThan(1);
      for (const chunk of chunks) {
        expect(chunk.text.length).toBeLessThanOrEqual(ChunkHelper.maxLength);
      }
    });

    it("returns no chunks for an empty document", () => {
      expect(ChunkHelper.fromDocument(parser.parse(""))).toEqual([]);
    });
  });

  describe("splitText", () => {
    it("splits long text at word boundaries with overlap", () => {
      const words = Array.from({ length: 1000 }, (_, i) => `w${i}`);
      const parts = ChunkHelper.splitText(words.join(" "));

      expect(parts.length).toBeGreaterThan(1);
      for (const part of parts) {
        expect(part.length).toBeLessThanOrEqual(ChunkHelper.maxLength);
        expect(part.split(" ").every((word) => /^w\d+$/.test(word))).toBe(true);
      }

      // Each part starts with words that the previous part ended with.
      const firstWordOfSecond = parts[1].split(" ")[0];
      expect(parts[0].split(" ")).toContain(firstWordOfSecond);
      expect(parts[parts.length - 1].endsWith("w999")).toBe(true);
    });

    it("splits text without spaces", () => {
      const parts = ChunkHelper.splitText("x".repeat(4000));
      expect(parts.join("").length).toBeGreaterThanOrEqual(4000);
      for (const part of parts) {
        expect(part.length).toBeLessThanOrEqual(ChunkHelper.maxLength);
      }
    });
  });

  describe("fromComments", () => {
    it("creates a chunk per comment with its author", () => {
      const chunks = ChunkHelper.fromComments([
        { id: "c1", text: "Looks good", authorName: "Jan" },
        { id: "c2", text: "  " },
      ]);

      expect(chunks).toEqual([
        {
          source: ChunkSource.Comment,
          sourceId: "c1",
          heading: "Comment by Jan",
          anchor: null,
          text: "Looks good",
        },
      ]);
    });
  });

  describe("fromProperties", () => {
    it("formats property values and skips calculated ones", () => {
      const chunks = ChunkHelper.fromProperties(
        [
          {
            id: "p1",
            name: "Status",
            type: PropertyType.Select,
            options: [{ id: "o1", name: "Active", color: "#000" }],
          },
          { id: "p2", name: "Owner", type: PropertyType.User },
          { id: "p3", name: "Paid", type: PropertyType.Checkbox },
          {
            id: "p4",
            name: "Ticket",
            type: PropertyType.UniqueId,
            prefix: "T-",
          },
          { id: "p5", name: "Office", type: PropertyType.Location },
          { id: "p6", name: "Related", type: PropertyType.Relation },
          { id: "p7", name: "Total", type: PropertyType.Formula },
          { id: "p8", name: "Notes", type: PropertyType.Text },
        ],
        {
          p1: "o1",
          p2: ["u1"],
          p3: true,
          p4: 12,
          p5: "51.05,3.72 Ghent office",
          p6: ["d1"],
          p7: 3,
          p8: "",
        },
        new Map([["u1", "Jan"]])
      );

      expect(chunks).toHaveLength(1);
      expect(chunks[0].source).toEqual(ChunkSource.Properties);
      expect(chunks[0].text).toEqual(
        "Status: Active\nOwner: Jan\nPaid: Yes\nTicket: T-12\nOffice: Ghent office"
      );
    });

    it("returns no chunks without values", () => {
      expect(
        ChunkHelper.fromProperties(
          [{ id: "p1", name: "Status", type: PropertyType.Text }],
          {},
          new Map()
        )
      ).toEqual([]);
    });
  });

  describe("hash", () => {
    it("changes with the model and the input", () => {
      const hash = ChunkHelper.hash("bge-m3", "text");
      expect(hash).toHaveLength(64);
      expect(ChunkHelper.hash("bge-m3", "text")).toEqual(hash);
      expect(ChunkHelper.hash("other", "text")).not.toEqual(hash);
      expect(ChunkHelper.hash("bge-m3", "text2")).not.toEqual(hash);
    });
  });
});
