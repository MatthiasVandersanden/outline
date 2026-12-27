import { CopyIcon, TrashIcon } from "outline-icons";
import type { EditorState } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import styled from "styled-components";
import { s } from "@shared/styles";
import EventBoundary from "@shared/components/EventBoundary";
import { deleteBlock } from "@shared/editor/commands/duplicateBlock";
import { buildSelectionContext } from "@shared/editor/lib/buildSelectionContext";
import { closeHistory } from "@shared/editor/lib/closeHistory";
import { MenuItemGroup, type MenuItem } from "@shared/editor/types";
import { toMenuItems } from "~/components/Menu/transformer";
import { Menu, MenuContent, MenuTrigger } from "~/components/primitives/Menu";
import { MenuProvider } from "~/components/primitives/Menu/MenuContext";
import { useEditor } from "~/editor/components/EditorContext";
import formattingMenuItems from "~/editor/menus/formatting";
import { mapMenuItems } from "~/editor/menus/mapMenuItems";

/**
 * The commands of the toolbar that the menu offers besides its submenus. The
 * buttons for one type of block are left out, as "Turn into" has them all.
 */
const blockActions = new Set(["copyBlockLink", "duplicateBlock"]);

/** A place in the window, in pixels from its top left corner. */
export interface MenuPosition {
  /** The distance from the left of the window. */
  left: number;
  /** The distance from the top of the window. */
  top: number;
}

/** A range of the document, as positions. */
interface Range {
  /** The position before the range. */
  from: number;
  /** The position after the range. */
  to: number;
}

/**
 * The range of the block that the cursor is in. It is the range that deleting
 * the block removes, so that copying, cutting and deleting agree on what one
 * block is.
 *
 * @param state the editor state.
 * @returns the range, or undefined if the cursor is not in a block.
 */
function blockRange(state: EditorState): Range | undefined {
  const ranges: Range[] = [];
  deleteBlock()(state, (tr) => {
    tr.mapping.maps[0]?.forEach((from, to) => ranges.push({ from, to }));
  });
  return ranges[0];
}

/**
 * Put the block that the cursor is in on the clipboard, as rich text where
 * the browser allows it and as plain text otherwise.
 *
 * @param view the editor view.
 * @returns whether the block is on the clipboard.
 */
async function copyBlock(view: EditorView): Promise<boolean> {
  const range = blockRange(view.state);
  if (!range) {
    return false;
  }

  const { dom, text } = view.serializeForClipboard(
    view.state.doc.slice(range.from, range.to)
  );

  try {
    if (typeof ClipboardItem === "undefined" || !navigator.clipboard.write) {
      await navigator.clipboard.writeText(text);
      return true;
    }

    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([dom.innerHTML], { type: "text/html" }),
        "text/plain": new Blob([text], { type: "text/plain" }),
      }),
    ]);
    return true;
  } catch {
    return false;
  }
}

interface Props {
  /** Where the menu opens, undefined while it is closed. */
  position: MenuPosition | undefined;
  /** Whether the text runs from right to left. */
  rtl: boolean;
  /** Whether the document is a template. */
  isTemplate: boolean;
  /** Called when the menu closes. */
  onClose: () => void;
}

/**
 * The menu that opens with a right-click on a block of the editor. It has the
 * actions that work on the block as a whole: cutting, copying and pasting,
 * turning it into another type, its color, copying a link to it, duplicating
 * it and deleting it.
 *
 * @param props the position of the menu and the context of the editor.
 * @returns the menu, or null while it is closed.
 */
export function BlockContextMenu({
  position,
  rtl,
  isTemplate,
  onClose,
}: Props) {
  const { t } = useTranslation();
  const { commands, view } = useEditor();

  const items = useMemo(() => {
    if (!position) {
      return [];
    }

    const { state } = view;
    const ctx = buildSelectionContext(state, {
      readOnly: false,
      isTemplate,
      rtl,
    });

    // The toolbar shows these as icons with a tooltip, a menu needs a label.
    const blockItems: MenuItem[] = formattingMenuItems(ctx)
      .filter(
        (item) =>
          item.group === MenuItemGroup.block &&
          (!!item.children || (!!item.name && blockActions.has(item.name)))
      )
      .map((item) => ({
        ...item,
        label: item.children ? item.tooltip : (item.label ?? item.tooltip),
      }));

    const failed = () => toast.error(t("The clipboard could not be used."));

    return mapMenuItems(
      [
        {
          name: "cutBlock",
          label: t("Cut"),
          onClick: async () => {
            const { doc } = view.state;
            const range = blockRange(view.state);
            if (!range || !(await copyBlock(view))) {
              failed();
              return;
            }

            // The block is only deleted from the document it was copied from.
            if (view.state.doc !== doc) {
              return;
            }
            closeHistory(view);
            view.dispatch(
              view.state.tr.delete(range.from, range.to).scrollIntoView()
            );
            view.focus();
          },
        },
        {
          name: "copyBlock",
          label: t("Copy"),
          icon: <CopyIcon />,
          onClick: async () => {
            if (!(await copyBlock(view))) {
              failed();
            }
          },
        },
        {
          name: "pasteBlock",
          label: t("Paste"),
          // Not every browser lets a page read the clipboard.
          visible: typeof navigator.clipboard?.readText === "function",
          onClick: async () => {
            try {
              const text = await navigator.clipboard.readText();
              if (text) {
                closeHistory(view);
                view.pasteText(text);
              }
              view.focus();
            } catch {
              failed();
            }
          },
        },
        { name: "separator" },
        ...blockItems,
        { name: "separator" },
        {
          name: "deleteBlock",
          label: t("Delete"),
          icon: <TrashIcon />,
          dangerous: true,
          onClick: () => {
            closeHistory(view);
            deleteBlock()(view.state, view.dispatch);
            view.focus();
          },
        },
        { name: "separator" },
        { content: <Hint>{t("Hold Shift for the browser menu.")}</Hint> },
      ],
      commands,
      view,
      state
    );

    // The items are resolved against the editor state at the moment the menu
    // opens, recomputing on every transaction would rebuild the open menu.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [position]);

  const handleOpenChange = useCallback(
    (open: boolean) => {
      if (!open) {
        onClose();
      }
    },
    [onClose]
  );

  // Focus goes back to the text, not to the invisible anchor of the menu.
  const handleCloseAutoFocus = useCallback(
    (event: Event) => {
      event.preventDefault();
      view.focus();
    },
    [view]
  );

  if (!position) {
    return null;
  }

  // The context variant of the menu opens only from a right-click on its own
  // trigger element. Here the editor decides whether the menu opens, and the
  // blocks are not React elements that a trigger can wrap. So the menu is a
  // controlled dropdown that hangs from an invisible point at the pointer.
  return (
    <MenuProvider variant="dropdown">
      <Menu open onOpenChange={handleOpenChange}>
        <MenuTrigger>
          <Anchor
            tabIndex={-1}
            aria-label={t("Block options")}
            style={position}
          />
        </MenuTrigger>
        <MenuContent
          align="start"
          aria-label={t("Block options")}
          onCloseAutoFocus={handleCloseAutoFocus}
        >
          <EventBoundary>{toMenuItems(items)}</EventBoundary>
        </MenuContent>
      </Menu>
    </MenuProvider>
  );
}

// Visually hidden, and not reachable with the Tab key or the pointer.
const Anchor = styled.button`
  position: fixed;
  width: 1px;
  height: 1px;
  padding: 0;
  border: 0;
  opacity: 0;
  pointer-events: none;
`;

const Hint = styled.div`
  padding: 4px 12px 2px;
  color: ${s("textTertiary")};
  font-size: 12px;
  user-select: none;
`;
