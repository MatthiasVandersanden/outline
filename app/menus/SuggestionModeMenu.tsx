import { observer } from "mobx-react";
import { EditIcon, HighlightIcon } from "outline-icons";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { createAction } from "~/actions";
import { ActiveDocumentSection } from "~/actions/sections";
import Button from "~/components/Button";
import { useDocumentContext } from "~/components/DocumentContext";
import { DropdownMenu } from "~/components/Menu/DropdownMenu";
import { useMenuAction } from "~/hooks/useMenuAction";

interface Props {
  /** Whether there is only room for the icon of the mode. */
  isCompact?: boolean;
}

/**
 * The switch in the header of a document between editing it directly and
 * suggesting changes that others review.
 */
export const SuggestionModeMenu = observer(function SuggestionModeMenu_({
  isCompact,
}: Props) {
  const { t } = useTranslation();
  const context = useDocumentContext();
  const { isSuggesting, setSuggesting } = context;

  const actions = useMemo(
    () => [
      createAction({
        name: t("Editing"),
        section: ActiveDocumentSection,
        icon: <EditIcon />,
        selected: !isSuggesting,
        perform: () => setSuggesting(false),
      }),
      createAction({
        name: t("Suggesting"),
        section: ActiveDocumentSection,
        icon: <HighlightIcon />,
        selected: isSuggesting,
        perform: () => setSuggesting(true),
      }),
    ],
    [t, isSuggesting, setSuggesting]
  );
  const rootAction = useMenuAction(actions);
  const label = isSuggesting ? t("Suggesting") : t("Editing");

  return (
    <DropdownMenu action={rootAction} align="end" ariaLabel={t("Editing mode")}>
      <Button
        icon={isSuggesting ? <HighlightIcon /> : <EditIcon />}
        aria-label={isCompact ? label : undefined}
        neutral
        disclosure
      >
        {isCompact ? null : label}
      </Button>
    </DropdownMenu>
  );
});
