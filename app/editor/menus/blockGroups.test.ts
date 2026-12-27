import type { MenuItem } from "@shared/editor/types";
import { basicBlockItems } from "./blockGroups";

const separator: MenuItem = { name: "separator" };
const heading = (level: number): MenuItem => ({
  name: "heading",
  attrs: { level },
});

describe("basicBlockItems", () => {
  it("keeps the basic blocks in the order of the menu", () => {
    const items: MenuItem[] = [
      heading(1),
      heading(2),
      heading(3),
      heading(4),
      separator,
      { name: "bullet_list" },
      { name: "video" },
      { name: "table" },
    ];

    expect(basicBlockItems(items)).toEqual([
      heading(1),
      heading(2),
      heading(3),
      separator,
      { name: "bullet_list" },
      { name: "table" },
    ]);
  });

  it("keeps only the first variant of a block", () => {
    const info: MenuItem = {
      name: "container_notice",
      attrs: { style: "info" },
    };
    const warning: MenuItem = {
      name: "container_notice",
      attrs: { style: "warning" },
    };

    expect(basicBlockItems([info, warning])).toEqual([info]);
  });

  it("drops the separators of groups without a basic block", () => {
    const items: MenuItem[] = [
      separator,
      { name: "image" },
      separator,
      { name: "database" },
      separator,
      { name: "tabs" },
      separator,
    ];

    expect(basicBlockItems(items)).toEqual([{ name: "image" }]);
  });

  it("returns nothing when no block is basic", () => {
    expect(basicBlockItems([{ name: "database" }, separator])).toEqual([]);
  });
});
