import { observer } from "mobx-react";
import { CheckmarkIcon, CloseIcon } from "outline-icons";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import {
  parseSuggestionAttrs,
  SuggestionKind,
} from "@shared/editor/lib/suggestions";
import type { SuggestionResolution } from "@shared/editor/lib/suggestions";
import { depths, s } from "@shared/styles";
import { Avatar, AvatarSize } from "~/components/Avatar";
import NudeButton from "~/components/NudeButton";
import { Portal } from "~/components/Portal";
import Time from "~/components/Time";
import Tooltip from "~/components/Tooltip";
import useEventListener from "~/hooks/useEventListener";
import useStores from "~/hooks/useStores";

/** The space between the toolbar and the suggestion, in pixels. */
const offset = 6;

/** The space that the toolbar needs above the suggestion, in pixels. */
const height = 40;

/** The most that the toolbar can be wide, in pixels. */
const maxWidth = 320;

interface Props {
  /** The element of the suggestion that the toolbar is shown for, if any. */
  element: HTMLElement | null;
  /** Called to accept or reject the suggestion with the given id. */
  onResolve: (resolution: SuggestionResolution, id: string) => void;
  /** Called when the toolbar should be hidden. */
  onClose: () => void;
  /** Called when the pointer enters the toolbar. */
  onPointerEnter: () => void;
  /** Called when the pointer leaves the toolbar. */
  onPointerLeave: () => void;
}

/**
 * A small toolbar shown at a suggested change, with who suggested it and when,
 * and the buttons to accept or reject it.
 */
export const SuggestionToolbar = observer(function SuggestionToolbar_({
  element,
  onResolve,
  onClose,
  onPointerEnter,
  onPointerLeave,
}: Props) {
  const { t } = useTranslation();
  const { users } = useStores();
  const attrs = element?.isConnected
    ? parseSuggestionAttrs(
        element.dataset.suggestionId,
        element.dataset.userId,
        element.dataset.createdAt
      )
    : undefined;
  const userId = attrs?.userId;
  const user = userId ? users.get(userId) : undefined;

  useEffect(() => {
    if (userId && !users.get(userId)) {
      // The toolbar shows a fallback name if the author cannot be loaded.
      users.fetch(userId).catch(() => undefined);
    }
  }, [users, userId]);

  // The toolbar is positioned once, so it is hidden when the page moves.
  useEventListener("scroll", onClose, window, { capture: true });

  if (!element || !attrs) {
    return null;
  }

  const rect = element.getBoundingClientRect();
  const above = rect.top > height + offset;
  const kind =
    element.tagName === "DEL"
      ? SuggestionKind.Deletion
      : SuggestionKind.Insertion;

  return (
    <Portal toBody>
      <Wrapper
        role="toolbar"
        aria-label={t("Suggestion")}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        style={{
          top: above ? rect.top - offset : rect.bottom + offset,
          left: Math.max(
            offset,
            Math.min(rect.left, window.innerWidth - maxWidth - offset)
          ),
          transform: above ? "translateY(-100%)" : undefined,
        }}
      >
        {user && <Avatar model={user} size={AvatarSize.Small} />}
        <Details>
          <Author>{user?.name ?? t("Unknown author")}</Author>
          <Meta>
            {kind === SuggestionKind.Deletion
              ? t("Suggested deleting")
              : t("Suggested adding")}
            {attrs.createdAt && (
              <>
                {" · "}
                <Time dateTime={attrs.createdAt} addSuffix shorten />
              </>
            )}
          </Meta>
        </Details>
        <Tooltip content={t("Accept suggestion")}>
          <ActionButton
            aria-label={t("Accept suggestion")}
            onClick={() => onResolve("accept", attrs.id)}
          >
            <CheckmarkIcon />
          </ActionButton>
        </Tooltip>
        <Tooltip content={t("Reject suggestion")}>
          <ActionButton
            aria-label={t("Reject suggestion")}
            onClick={() => onResolve("reject", attrs.id)}
          >
            <CloseIcon />
          </ActionButton>
        </Tooltip>
      </Wrapper>
    </Portal>
  );
});

const Wrapper = styled.div`
  position: fixed;
  z-index: ${depths.editorToolbar};
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: ${maxWidth}px;
  padding: 4px 6px 4px 8px;
  border-radius: 8px;
  background: ${s("menuBackground")};
  box-shadow: ${s("menuShadow")};
  color: ${s("text")};
  font-size: 13px;
  line-height: 16px;
  user-select: none;
`;

const Details = styled.div`
  display: flex;
  flex-direction: column;
  min-width: 0;
  margin-inline-end: 4px;
`;

const Author = styled.span`
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const Meta = styled.span`
  color: ${s("textTertiary")};
  font-size: 12px;
  white-space: nowrap;
`;

const ActionButton = styled(NudeButton)`
  color: ${s("textSecondary")};
  border-radius: 4px;

  &:hover {
    color: ${s("text")};
    background: ${s("listItemHoverBackground")};
  }
`;
