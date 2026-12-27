import { t } from "i18next";
import { ExpandedIcon, PaletteIcon, SmileyIcon } from "outline-icons";
import { colorPalette } from "@shared/constants";
import { NoticeTypes } from "@shared/editor/nodes/Notice";
import { findParentNode } from "@shared/editor/queries/findParentNode";
import type { MenuItem, SelectionContext } from "@shared/editor/types";
import CircleIcon from "~/components/Icons/CircleIcon";
import { DottedCircleIcon } from "~/components/Icons/DottedCircleIcon";
import { NoticeIcon } from "~/editor/components/NoticeIcon";

/** Emoji offered as the icon of a notice. */
const noticeEmoji = [
  "💡",
  "📌",
  "✅",
  "⚠️",
  "❗",
  "❓",
  "🔥",
  "⭐",
  "📝",
  "🚧",
  "🔒",
  "🎯",
  "📣",
  "🧪",
  "🐛",
  "💬",
];

/**
 * Returns menu items for the notice/callout selection toolbar.
 *
 * @param ctx - the current selection context.
 * @returns an array of menu items.
 */
export default function noticeMenuItems(ctx: SelectionContext): MenuItem[] {
  const notice = findParentNode(
    (node) => node.type === ctx.schema.nodes.container_notice
  )(ctx.selection);
  const currentStyle: NoticeTypes =
    notice?.node.attrs.style ?? NoticeTypes.Info;

  const currentIcon: string | null = notice?.node.attrs.icon ?? null;
  const currentColor: string | null = notice?.node.attrs.color ?? null;

  const mapping = {
    [NoticeTypes.Info]: t("Info notice"),
    [NoticeTypes.Warning]: t("Warning notice"),
    [NoticeTypes.Success]: t("Success notice"),
    [NoticeTypes.Tip]: t("Tip notice"),
  };

  return [
    {
      name: "container_notice",
      visible: !ctx.readOnly,
      label: mapping[currentStyle],
      icon: <ExpandedIcon />,
      children: [
        {
          name: NoticeTypes.Info,
          icon: <NoticeIcon type={NoticeTypes.Info} />,
          label: t("Info notice"),
          active: () => currentStyle === NoticeTypes.Info,
        },
        {
          name: NoticeTypes.Success,
          icon: <NoticeIcon type={NoticeTypes.Success} />,
          label: t("Success notice"),
          active: () => currentStyle === NoticeTypes.Success,
        },
        {
          name: NoticeTypes.Warning,
          icon: <NoticeIcon type={NoticeTypes.Warning} />,
          label: t("Warning notice"),
          active: () => currentStyle === NoticeTypes.Warning,
        },
        {
          name: NoticeTypes.Tip,
          icon: <NoticeIcon type={NoticeTypes.Tip} />,
          label: t("Tip notice"),
          active: () => currentStyle === NoticeTypes.Tip,
        },
      ],
    },
    {
      name: "setNoticeIcon",
      visible: !ctx.readOnly,
      tooltip: t("Icon"),
      icon: currentIcon ? (
        <span className="emoji">{currentIcon}</span>
      ) : (
        <SmileyIcon />
      ),
      children: [
        {
          name: "setNoticeIcon",
          label: t("Default"),
          icon: <NoticeIcon type={currentStyle} />,
          active: () => !currentIcon,
          attrs: { icon: null },
        },
        ...noticeEmoji.map((emoji) => ({
          name: "setNoticeIcon",
          label: emoji,
          skipIcon: true,
          active: () => currentIcon === emoji,
          attrs: { icon: emoji },
        })),
      ],
    },
    {
      name: "setNoticeColor",
      visible: !ctx.readOnly,
      tooltip: t("Color"),
      icon: currentColor ? (
        <CircleIcon retainColor color={currentColor} />
      ) : (
        <PaletteIcon />
      ),
      children: [
        {
          name: "setNoticeColor",
          label: t("Default"),
          icon: <DottedCircleIcon retainColor color="transparent" />,
          active: () => !currentColor,
          attrs: { color: null },
        },
        ...colorPalette.map((color) => ({
          name: "setNoticeColor",
          label: color,
          icon: <CircleIcon retainColor color={color} />,
          active: () => currentColor === color,
          attrs: { color },
        })),
      ],
    },
  ];
}
