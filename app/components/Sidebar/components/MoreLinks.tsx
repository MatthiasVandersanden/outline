import { MoreIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { SlideDown } from "~/components/SlideDown";
import usePersistedState from "~/hooks/usePersistedState";
import SidebarLink from "./SidebarLink";

/** The key that the open state of the group is stored under. */
const expandedKey = "sidebar-more-expanded";

interface Props {
  /** The links of the group. */
  children: React.ReactNode;
}

/**
 * A group of sidebar links that are not needed every day, folded behind one
 * item. The group starts closed, and remembers whether the user opened it.
 *
 * @param props the links of the group.
 * @returns the item that opens the group, and the links while it is open.
 */
export function MoreLinks({ children }: Props) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = usePersistedState<boolean>(
    expandedKey,
    false
  );

  const handleToggle = React.useCallback(
    (event: React.MouseEvent<HTMLElement>) => {
      event.preventDefault();
      setExpanded(!expanded);
    },
    [expanded, setExpanded]
  );

  return (
    <>
      <SidebarLink
        icon={<MoreIcon />}
        label={t("More")}
        aria-expanded={expanded}
        expanded={expanded}
        onClick={handleToggle}
        onDisclosureClick={handleToggle}
      />
      <SlideDown open={expanded}>{children}</SlideDown>
    </>
  );
}
