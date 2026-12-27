import { observer } from "mobx-react";
import { CheckmarkIcon, PlusIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { s } from "@shared/styles";
import NudeButton from "~/components/NudeButton";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/primitives/Popover";
import useStores from "~/hooks/useStores";
import type Collection from "~/models/Collection";
import Tooltip from "~/components/Tooltip";

interface Props {
  /** The collection that the rows are created in. */
  collection: Collection;
  /** The id of the template that new rows of the view start from, if any. */
  templateId?: string;
  /** Adds a row, from a template if one is given. */
  onCreate: (templateId?: string) => Promise<void>;
  /** Sets the template that new rows start from, if the view can be changed. */
  onDefaultChange?: (templateId: string | undefined) => void;
}

/**
 * The "New" button of a database: adds an empty row, or a row from one of
 * the templates of the collection, and chooses the template that the "New"
 * buttons of the view use.
 *
 * @param props the collection and the handlers.
 * @returns the button with its menu.
 */
export const NewRowMenu = observer(function NewRowMenu_({
  collection,
  templateId,
  onCreate,
  onDefaultChange,
}: Props) {
  const { t } = useTranslation();
  const { templates } = useStores();
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      void templates.fetchAll.ifNeeded();
    }
  }, [templates, open]);

  const available = open
    ? templates.alphabetical.filter(
        (template) =>
          template.isWorkspaceTemplate ||
          template.collectionId === collection.id
      )
    : [];

  const create = (id?: string) => {
    setOpen(false);
    void onCreate(id);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip content={t("New document, empty or from a template")}>
        <PopoverTrigger>
          <Trigger aria-label={t("New document")}>
            <PlusIcon size={18} />
            {t("New")}
          </Trigger>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        aria-label={t("New document")}
        width={280}
        side="bottom"
        align="end"
        shrink
      >
        <Item onClick={() => create()}>{t("Empty document")}</Item>
        {available.length > 0 && <Heading>{t("Templates")}</Heading>}
        {available.map((template) => (
          <Row key={template.id}>
            <Item onClick={() => create(template.id)}>{template.title}</Item>
            {onDefaultChange && (
              <Tooltip content={t("Use for new documents in this view")}>
                <DefaultButton
                  aria-pressed={template.id === templateId}
                  aria-label={t("Use {{ title }} for new documents", template)}
                  onClick={() =>
                    onDefaultChange(
                      template.id === templateId ? undefined : template.id
                    )
                  }
                >
                  <CheckmarkIcon size={18} />
                </DefaultButton>
              </Tooltip>
            )}
          </Row>
        ))}
      </PopoverContent>
    </Popover>
  );
});

const Trigger = styled(NudeButton)`
  display: inline-flex;
  align-items: center;
  width: auto;
  height: 28px;
  padding: 0 8px 0 4px;
  border-radius: 4px;
  background: ${s("accent")};
  color: ${s("accentText")};
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
`;

const Row = styled.div`
  display: flex;
  align-items: center;
  padding-inline-end: 6px;
`;

const Item = styled(NudeButton)`
  display: block;
  flex: 1;
  min-width: 0;
  width: calc(100% - 12px);
  height: 30px;
  margin: 0 6px;
  padding: 0 8px;
  border-radius: 4px;
  color: ${s("textSecondary")};
  font-size: 14px;
  text-align: start;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  &:hover,
  &:focus-visible {
    background: ${s("listItemHoverBackground")};
    color: ${s("text")};
  }
`;

const DefaultButton = styled(NudeButton)`
  flex-shrink: 0;
  border-radius: 4px;
  color: ${s("textTertiary")};
  opacity: 0.4;

  &:hover {
    opacity: 1;
  }

  &[aria-pressed="true"] {
    color: ${s("accent")};
    opacity: 1;
  }
`;

const Heading = styled.div`
  padding: 8px 14px 2px;
  color: ${s("textTertiary")};
  font-size: 12px;
  font-weight: 500;
`;
