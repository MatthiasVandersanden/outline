import { observer } from "mobx-react";
import { EditIcon, PlusIcon, TrashIcon } from "outline-icons";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import styled from "styled-components";
import { s } from "@shared/styles";
import { AutomationDisabledReason } from "@shared/types";
import { toError } from "@shared/utils/error";
import { AutomationValidation } from "@shared/validations";
import type Automation from "~/models/Automation";
import type Collection from "~/models/Collection";
import type Document from "~/models/Document";
import Button from "~/components/Button";
import NudeButton from "~/components/NudeButton";
import Switch from "~/components/Switch";
import Text from "~/components/Text";
import usePolicy from "~/hooks/usePolicy";
import useStores from "~/hooks/useStores";
import Tooltip from "~/components/Tooltip";
import { AutomationEditor } from "./AutomationEditor";
import { useAutomationSummary } from "./useAutomationSummary";

/** What the dialog shows: the list, a new automation or one to change. */
type Screen = "list" | "new" | Automation;

interface Props {
  /** The collection whose automations are managed. */
  collection: Collection;
  /**
   * The document that the dialog was opened from, such as the page of a
   * database. It is offered as the place for documents that actions create.
   */
  document?: Document;
}

/**
 * Lists the automations of a collection. Users that can manage the collection
 * can add, change, switch on and off, and delete automations.
 *
 * @param props the collection and the document that the dialog belongs to.
 * @returns the content of the dialog.
 */
export const AutomationsDialog = observer(function AutomationsDialog_({
  collection,
  document,
}: Props) {
  const { t } = useTranslation();
  const { automations } = useStores();
  const can = usePolicy(collection);
  const [screen, setScreen] = useState<Screen>("list");
  const [isLoading, setLoading] = useState(true);
  const summarize = useAutomationSummary(collection.propertyDefinitions);
  const items = automations.inCollection(collection.id);

  useEffect(() => {
    let isCurrent = true;

    const load = async () => {
      try {
        await automations.fetchPage({ collectionId: collection.id });
      } catch (err) {
        toast.error(toError(err).message);
      } finally {
        if (isCurrent) {
          setLoading(false);
        }
      }
    };
    void load();

    return () => {
      isCurrent = false;
    };
  }, [automations, collection.id]);

  const handleToggle = async (automation: Automation, enabled: boolean) => {
    try {
      await automations.update({ id: automation.id, enabled });
    } catch (err) {
      toast.error(toError(err).message);
    }
  };

  const handleDelete = async (automation: Automation) => {
    try {
      await automation.delete();
      toast.success(t("Automation deleted"));
    } catch (err) {
      toast.error(toError(err).message);
    }
  };

  const handleClose = () => setScreen("list");

  if (screen !== "list") {
    return (
      <AutomationEditor
        collection={collection}
        document={document}
        automation={screen === "new" ? undefined : screen}
        onClose={handleClose}
      />
    );
  }

  const disabledText = (automation: Automation) => {
    if (automation.disabledReason === AutomationDisabledReason.Permission) {
      return t(
        "Switched off because the person it acts as can no longer do its actions."
      );
    }
    if (automation.disabledReason === AutomationDisabledReason.Invalid) {
      return t(
        "Switched off because a property, template or document it uses is gone."
      );
    }
    return undefined;
  };

  return (
    <Wrapper>
      <Text as="p" type="secondary">
        {t(
          "Automations change documents of this collection for you: when a property changes, when a document is published, or on a schedule. An automation acts as the person who set it up."
        )}
      </Text>
      {!isLoading && items.length === 0 && (
        <Text as="p" type="tertiary">
          {t("This collection has no automations yet.")}
        </Text>
      )}
      {items.length > 0 && (
        <List>
          {items.map((automation) => (
            <Item key={automation.id}>
              <Details>
                <Name>{automation.name}</Name>
                <Text type="tertiary" size="small">
                  {summarize(automation)}
                </Text>
                {disabledText(automation) && (
                  <Text type="danger" size="small">
                    {disabledText(automation)}
                  </Text>
                )}
              </Details>
              <Switch
                aria-label={t("Switch {{ name }} on or off", {
                  name: automation.name,
                })}
                checked={automation.enabled}
                disabled={!can.update}
                onChange={(checked) => handleToggle(automation, checked)}
              />
              {can.update && (
                <>
                  <Tooltip content={t("Edit automation")}>
                    <NudeButton
                      aria-label={t("Edit {{ name }}", {
                        name: automation.name,
                      })}
                      onClick={() => setScreen(automation)}
                    >
                      <EditIcon size={18} />
                    </NudeButton>
                  </Tooltip>
                  <Tooltip content={t("Delete automation")}>
                    <NudeButton
                      aria-label={t("Delete {{ name }}", {
                        name: automation.name,
                      })}
                      onClick={() => handleDelete(automation)}
                    >
                      <TrashIcon size={18} />
                    </NudeButton>
                  </Tooltip>
                </>
              )}
            </Item>
          ))}
        </List>
      )}
      {can.update && items.length < AutomationValidation.maxPerCollection && (
        <div>
          <Button icon={<PlusIcon />} onClick={() => setScreen("new")}>
            {t("New automation")}
          </Button>
        </div>
      )}
    </Wrapper>
  );
});

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

const List = styled.ul`
  margin: 0;
  padding: 0;
  list-style: none;
  border: 1px solid ${s("divider")};
  border-radius: 8px;
`;

const Item = styled.li`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  color: ${s("textTertiary")};

  & + & {
    border-top: 1px solid ${s("divider")};
  }
`;

const Details = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
`;

const Name = styled.span`
  overflow: hidden;
  color: ${s("text")};
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
`;
