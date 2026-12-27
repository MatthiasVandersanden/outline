import { TrashIcon } from "outline-icons";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import EventBoundary from "@shared/components/EventBoundary";
import { deleteBlock } from "@shared/editor/commands/duplicateBlock";
import { buildSelectionContext } from "@shared/editor/lib/buildSelectionContext";
import { closeHistory } from "@shared/editor/lib/closeHistory";
import { MenuItemGroup, type MenuItem } from "@shared/editor/types";
import { toMenuItems } from "~/components/Menu/transformer";
import { Menu, MenuContent, MenuTrigger } from "~/components/primitives/Menu";
import { MenuProvider } from "~/components/primitives/Menu/MenuContext";
import formattingMenuItems from "../menus/formatting";
import { mapMenuItems } from "../menus/mapMenuItems";
import { useEditor } from "./EditorContext";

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
 * actions that work on the block as a whole: turning it into another type,
 * its color, copying a link to it, duplicating it and deleting it.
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

    return mapMenuItems(
      [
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
      ],
      commands,
      view,
      state
    );

    // The items are resolved against the editor state at the moment the menu
    // opens, recomputing on every transaction would rebuild the open menu.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [position]);

  if (!position) {
    return null;
  }

  return (
    <MenuProvider variant="dropdown">
      <Menu
        open
        onOpenChange={(open) => {
          if (!open) {
            onClose();
          }
        }}
      >
        <MenuTrigger>
          <Anchor aria-hidden tabIndex={-1} style={position} />
        </MenuTrigger>
        <MenuContent align="start" aria-label={t("Block options")}>
          <EventBoundary>{toMenuItems(items)}</EventBoundary>
        </MenuContent>
      </Menu>
    </MenuProvider>
  );
}

// The menu hangs from an invisible point where the pointer was.
const Anchor = styled.button`
  position: fixed;
  width: 1px;
  height: 1px;
  padding: 0;
  border: 0;
  opacity: 0;
  pointer-events: none;
`;
