import { t } from "i18next";
import type { Node as ProsemirrorNode } from "prosemirror-model";
import { TextSelection } from "prosemirror-state";
import type {
  EditorView,
  NodeView,
  ViewMutationRecord,
} from "prosemirror-view";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import { maxTabs } from "./Tab";

/** The tabs node views of each editor, to follow the selection. */
const views = new WeakMap<EditorView, Set<TabsView>>();

/**
 * Show the tab that holds the selection in every tabs container of an editor.
 *
 * @param view the editor view.
 */
export function syncTabsViews(view: EditorView) {
  views.get(view)?.forEach((tabsView) => tabsView.syncSelection());
}

/**
 * Node view of a tabs container. It renders a label for each tab, and displays
 * the panel of the active tab only. The active tab is not saved in the
 * document, so each reader chooses their own.
 */
export class TabsView implements NodeView {
  dom: HTMLDivElement;
  contentDOM: HTMLDivElement;
  private bar: HTMLDivElement;
  private node: ProsemirrorNode;
  private view: EditorView;
  private getPos: () => number | undefined;
  private active = 0;
  private rendered: string | undefined;

  constructor(
    node: ProsemirrorNode,
    view: EditorView,
    getPos: () => number | undefined
  ) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;

    this.dom = document.createElement("div");
    this.dom.className = EditorStyleHelper.tabs;

    this.bar = document.createElement("div");
    this.bar.className = EditorStyleHelper.tabsBar;
    this.bar.contentEditable = "false";
    this.bar.setAttribute("role", "tablist");
    this.bar.addEventListener("mousedown", this.handleBarMouseDown);

    this.contentDOM = document.createElement("div");
    this.contentDOM.className = EditorStyleHelper.tabsContent;

    this.dom.appendChild(this.bar);
    this.dom.appendChild(this.contentDOM);

    let registered = views.get(view);
    if (!registered) {
      registered = new Set();
      views.set(view, registered);
    }
    registered.add(this);

    this.render();
  }

  update(node: ProsemirrorNode) {
    if (node.type !== this.node.type) {
      return false;
    }

    this.node = node;
    this.active = Math.min(this.active, node.childCount - 1);
    this.render();
    return true;
  }

  /**
   * Activate the tab that holds the head of the selection, if the selection
   * is in this container.
   */
  syncSelection() {
    const pos = this.getPos();
    if (pos === undefined) {
      return;
    }

    const { head } = this.view.state.selection;
    if (head <= pos || head >= pos + this.node.nodeSize) {
      return;
    }

    let offset = pos + 1;
    for (let index = 0; index < this.node.childCount; index++) {
      const size = this.node.child(index).nodeSize;
      if (head >= offset && head < offset + size) {
        this.activate(index);
        return;
      }
      offset += size;
    }
  }

  stopEvent(event: Event) {
    return event.target instanceof Node && this.bar.contains(event.target);
  }

  ignoreMutation(mutation: ViewMutationRecord) {
    // The active tab is set as an attribute of the content element. The editor
    // must not read it as an edit, as it would then reset the selection.
    if (mutation.type === "attributes" && mutation.target === this.contentDOM) {
      return true;
    }
    return !this.contentDOM.contains(mutation.target);
  }

  destroy() {
    views.get(this.view)?.delete(this);
  }

  private activate(index: number) {
    if (index === this.active) {
      return;
    }
    this.active = index;
    this.render();
  }

  private render() {
    this.contentDOM.dataset.active = String(this.active);

    // The view is also updated when only decorations change, such as when the
    // block is hovered. The labels must then stay in place, as replacing one
    // between its mousedown and mouseup would lose the click.
    const titles: string[] = [];
    this.node.forEach((tab) => titles.push(String(tab.attrs.title)));
    const signature = JSON.stringify([titles, this.active, this.view.editable]);
    if (signature === this.rendered) {
      return;
    }
    this.rendered = signature;
    this.bar.replaceChildren();

    this.node.forEach((tab, _offset, index) => {
      const label = document.createElement("button");
      label.type = "button";
      label.className = "tab-label";
      label.setAttribute("role", "tab");
      label.setAttribute("aria-selected", String(index === this.active));
      label.textContent = tab.attrs.title || t("Untitled");
      label.addEventListener("click", () => this.handleSelect(index));

      if (this.view.editable) {
        label.title = t("Double-click to rename");
        label.addEventListener("dblclick", () =>
          this.handleRename(index, label)
        );
      }

      this.bar.appendChild(label);
    });

    if (!this.view.editable) {
      return;
    }

    if (this.node.childCount > 1) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "tab-action";
      remove.textContent = "−";
      remove.title = t("Delete tab");
      remove.setAttribute("aria-label", t("Delete tab"));
      remove.addEventListener("click", this.handleRemove);
      this.bar.appendChild(remove);
    }

    if (this.node.childCount < maxTabs) {
      const add = document.createElement("button");
      add.type = "button";
      add.className = "tab-action";
      add.textContent = "+";
      add.title = t("Add tab");
      add.setAttribute("aria-label", t("Add tab"));
      add.addEventListener("click", this.handleAdd);
      this.bar.appendChild(add);
    }
  }

  /**
   * Get the position of a tab in the document.
   *
   * @param index the index of the tab.
   * @returns the position before the tab, or undefined if the view is gone.
   */
  private tabPos(index: number) {
    const pos = this.getPos();
    if (pos === undefined) {
      return undefined;
    }

    let offset = pos + 1;
    for (let i = 0; i < index; i++) {
      offset += this.node.child(i).nodeSize;
    }
    return offset;
  }

  /**
   * Keep the focus and the selection in the editor when a control in the bar
   * is pressed, as the browser would otherwise move the caret next to the bar.
   * A label that is being renamed handles the event itself.
   */
  private handleBarMouseDown = (event: MouseEvent) => {
    const target = event.target;
    if (target instanceof HTMLElement && target.isContentEditable) {
      return;
    }
    event.preventDefault();
  };

  private handleSelect = (index: number) => {
    this.activate(index);

    // Move the cursor into the tab, so that typing continues there.
    const pos = this.tabPos(index);
    if (pos === undefined || !this.view.editable) {
      return;
    }

    const { state } = this.view;
    this.view.dispatch(
      state.tr.setSelection(TextSelection.near(state.doc.resolve(pos + 1)))
    );

    // The click moved the focus to the label.
    this.view.focus();
  };

  private handleRename = (index: number, label: HTMLButtonElement) => {
    const original = this.node.child(index).attrs.title;
    label.contentEditable = "plaintext-only";
    label.focus();
    label.ownerDocument.getSelection()?.selectAllChildren(label);

    const commit = () => {
      label.removeEventListener("blur", commit);
      label.removeEventListener("keydown", handleKeyDown);
      label.contentEditable = "false";

      const title = (label.textContent ?? "").replace(/\s+/g, " ").trim();
      const pos = this.tabPos(index);
      if (pos === undefined || !title || title === original) {
        this.rendered = undefined;
        this.render();
        return;
      }

      this.view.dispatch(
        this.view.state.tr.setNodeAttribute(pos, "title", title)
      );
      this.view.focus();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Enter") {
        event.preventDefault();
        commit();
      }
      if (event.key === "Escape") {
        event.preventDefault();
        label.textContent = original;
        commit();
      }

      // A space would otherwise activate the button.
      event.stopPropagation();
    };

    label.addEventListener("blur", commit);
    label.addEventListener("keydown", handleKeyDown);
    label.addEventListener("keyup", (event) => {
      if (label.isContentEditable) {
        event.preventDefault();
      }
    });
  };

  private handleAdd = () => {
    const pos = this.getPos();
    const { schema } = this.view.state;
    const index = this.node.childCount;
    const tab = schema.nodes.tab.createAndFill({
      title: t("Tab {{ number }}", { number: index + 1 }),
    });
    if (pos === undefined || !tab) {
      return;
    }

    const insertAt = pos + this.node.nodeSize - 1;
    const tr = this.view.state.tr.insert(insertAt, tab);
    this.active = index;
    this.view.dispatch(
      tr.setSelection(TextSelection.near(tr.doc.resolve(insertAt + 1)))
    );
    this.view.focus();
  };

  private handleRemove = () => {
    const pos = this.tabPos(this.active);
    if (pos === undefined || this.node.childCount < 2) {
      return;
    }

    const size = this.node.child(this.active).nodeSize;
    this.active = Math.max(0, this.active - 1);
    this.view.dispatch(this.view.state.tr.delete(pos, pos + size));
    this.view.focus();
  };
}
