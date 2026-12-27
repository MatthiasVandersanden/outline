import { cloneDeep } from "es-toolkit/compat";
import { observer } from "mobx-react";
import { SettingsIcon } from "outline-icons";
import { Node as ProsemirrorNode } from "prosemirror-model";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import styled from "styled-components";
import { EditorStyleHelper } from "@shared/editor/styles/EditorStyleHelper";
import type { ComponentProps } from "@shared/editor/types";
import { s } from "@shared/styles";
import type { PropertyDefinition, PropertyValues } from "@shared/types";
import { ProsemirrorDataHelper } from "@shared/utils/ProsemirrorDataHelper";
import { ProsemirrorHelper } from "@shared/utils/ProsemirrorHelper";
import type { ButtonAttrs } from "@shared/utils/button";
import {
  ButtonActionType,
  ButtonParent,
  sanitizeButtonAttrs,
} from "@shared/utils/button";
import { sanitizeUrl } from "@shared/utils/urls";
import NudeButton from "~/components/NudeButton";
import Tooltip from "~/components/Tooltip";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/primitives/Popover";
import useStores from "~/hooks/useStores";
import history from "~/utils/history";
import type { TemplateChoice } from "./ButtonSettings";
import { ButtonSettings } from "./ButtonSettings";
import type { ButtonNewDocument, ButtonRunContext } from "./runButtonActions";
import {
  blockedAction,
  runButtonActions,
  runnableActions,
} from "./runButtonActions";

const emptyDefinitions: PropertyDefinition[] = [];

type Props = ComponentProps & {
  /** The id of the document that the editor displays, if any. */
  documentId?: string;
};

/**
 * A button block. A click runs the steps of the button with the rights of
 * the user who clicks: the steps go through the same stores and API as the
 * rest of the app. A button with a step that the user may not run is
 * disabled as a whole, so that it never does half of its work.
 *
 * @param props the node view props and the id of the current document.
 * @returns the button, with its settings when the editor is editable.
 */
export const ButtonBlock = observer(function ButtonBlock_({
  node,
  view,
  getPos,
  isEditable,
  isSelected,
  documentId,
}: Props) {
  const { t } = useTranslation();
  const { auth, documents, collections, policies, templates } = useStores();
  const attrs = React.useMemo(
    () => sanitizeButtonAttrs(node.attrs),
    [node.attrs]
  );
  const [isRunning, setRunning] = React.useState(false);

  // State updates too late to stop the second click of a double click.
  const running = React.useRef(false);
  const [isSettingsOpen, setSettingsOpen] = React.useState(false);

  const { user } = auth;
  const document = documentId ? documents.get(documentId) : undefined;
  const collectionId = document?.collectionId ?? undefined;
  const collection = collectionId ? collections.get(collectionId) : undefined;
  const definitions = collection?.propertyDefinitions ?? emptyDefinitions;

  // A visitor of a public share has no user, and can only open links.
  const canDocument =
    user && document ? policies.abilities(document.id) : undefined;
  const canCollection =
    user && collection ? policies.abilities(collection.id) : undefined;
  const abilities = {
    canEdit: !!user && isEditable,
    canSetProperties: !!canDocument?.update && !document?.isLocked,
    canCreateChild:
      !!canDocument?.createChildDocument && !!canCollection?.createDocument,
    canCreateInCollection: !!canCollection?.createDocument,
  };

  const steps = runnableActions(attrs.actions);
  const blocked = blockedAction(attrs.actions, abilities);
  const usesTemplates = attrs.actions.some(
    (action) => "templateId" in action && !!action.templateId
  );

  React.useEffect(() => {
    if (user && (isSettingsOpen || usesTemplates)) {
      void templates.fetchAll.ifNeeded();
    }
  }, [user, isSettingsOpen, usesTemplates, templates]);

  const templateChoices: TemplateChoice[] = isSettingsOpen
    ? templates.alphabetical
        .filter(
          (template) =>
            template.isWorkspaceTemplate ||
            template.collectionId === collectionId
        )
        .map((template) => ({ id: template.id, title: template.displayTitle }))
    : [];

  const update = (next: ButtonAttrs) => {
    const pos = getPos();
    if (pos === undefined) {
      return;
    }
    view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...next }));
  };

  // The steps are stored in the document, which any of its editors can
  // change. A click must not copy a template that only the user who clicks
  // can read into a document of someone else.
  const loadTemplate = async (templateId: string) => {
    const template =
      templates.get(templateId) ?? (await templates.fetch(templateId));
    if (
      !template.isWorkspaceTemplate &&
      template.collectionId !== collectionId
    ) {
      throw new Error(
        t(
          "This button uses a template that does not belong to this collection."
        )
      );
    }
    return template;
  };

  const insertTemplate = async (templateId: string) => {
    const template = await loadTemplate(templateId);
    const pos = getPos();
    const current = pos === undefined ? null : view.state.doc.nodeAt(pos);
    if (!user || !template?.data || pos === undefined || !current) {
      throw new Error(t("The template could not be inserted."));
    }

    const data = cloneDeep(template.data);
    ProsemirrorHelper.replaceTemplateVariables(data, user);
    const content = ProsemirrorNode.fromJSON(view.state.schema, data).content;
    view.dispatch(view.state.tr.insert(pos + current.nodeSize, content));
  };

  const createDocument = async (input: ButtonNewDocument) => {
    if (!document || !collectionId) {
      throw new Error(t("The document could not be created."));
    }
    if (input.templateId) {
      await loadTemplate(input.templateId);
    }
    const parentDocumentId =
      input.parent === ButtonParent.Current ? document.id : undefined;
    const created = await documents.create(
      {
        collectionId,
        parentDocumentId,
        title: input.title,
        templateId: input.templateId,
        data: input.templateId ? undefined : ProsemirrorDataHelper.getEmpty(),
      },
      { publish: true }
    );
    collection?.addDocument(created, parentDocumentId);

    const filled = Object.fromEntries(
      Object.entries(input.properties).filter(([, value]) => value !== null)
    );
    if (Object.keys(filled).length) {
      await created.setProperties(filled);
    }
    return created.path;
  };

  const setProperties = async (values: PropertyValues) => {
    if (!document || document.isLocked) {
      throw new Error(t("The properties could not be saved."));
    }
    await document.setProperties(values);
  };

  const handleClick = async () => {
    if (running.current || blocked) {
      return;
    }
    if (steps.length === 0) {
      setSettingsOpen(isEditable);
      return;
    }

    const context: ButtonRunContext = {
      definitions,
      insertTemplate,
      createDocument,
      setProperties,
      openLink: (href) =>
        window.open(sanitizeUrl(href), "_blank", "noopener,noreferrer"),
      openDocument: (path) => history.push(path),
    };

    running.current = true;
    setRunning(true);
    try {
      await runButtonActions(attrs.actions, context);
      if (changes.length) {
        toast.success(t("The button finished its steps."), {
          description: changes.join(" "),
        });
      }
    } catch (err) {
      toast.error(
        err instanceof Error && err.message
          ? err.message
          : t("The button could not finish its steps.")
      );
    } finally {
      running.current = false;
      setRunning(false);
    }
  };

  // What a click changes, shown before the click and confirmed after it,
  // because the label of a button is free text.
  const changes = steps.flatMap((step) => {
    switch (step.type) {
      case ButtonActionType.InsertTemplate:
        return [t("Inserts a template in this document.")];
      case ButtonActionType.CreateDocument:
        return [t("Creates a document.")];
      case ButtonActionType.SetProperties:
        return [t("Changes properties of this document.")];
      default:
        return [];
    }
  });

  const reason = !blocked
    ? undefined
    : !user
      ? t("Sign in to use this button.")
      : blocked.type === ButtonActionType.InsertTemplate
        ? t("This button changes the document, which you cannot edit.")
        : blocked.type === ButtonActionType.CreateDocument
          ? t("You do not have permission to create documents here.")
          : t("You do not have permission to change this document.");

  const className = isSelected
    ? `${EditorStyleHelper.button} ProseMirror-selectednode`
    : EditorStyleHelper.button;

  return (
    <Wrapper className={className} contentEditable={false} data-interactive>
      <Tooltip content={reason ?? (changes.join(" ") || undefined)}>
        <Action
          type="button"
          $color={attrs.color}
          aria-disabled={!!blocked || isRunning}
          aria-busy={isRunning}
          onClick={handleClick}
        >
          {attrs.label || t("Button")}
        </Action>
      </Tooltip>
      {isEditable && (
        <Popover open={isSettingsOpen} onOpenChange={setSettingsOpen}>
          <Tooltip content={t("Button settings")}>
            <PopoverTrigger>
              <SettingsButton
                aria-label={t("Button settings")}
                $visible={isSettingsOpen || isSelected}
              >
                <SettingsIcon size={18} />
              </SettingsButton>
            </PopoverTrigger>
          </Tooltip>
          <PopoverContent
            aria-label={t("Button settings")}
            width={360}
            side="bottom"
            align="start"
            scrollable
          >
            <ButtonSettings
              attrs={attrs}
              definitions={definitions}
              templates={templateChoices}
              onChange={update}
            />
          </PopoverContent>
        </Popover>
      )}
    </Wrapper>
  );
});

const SettingsButton = styled(NudeButton)<{ $visible: boolean }>`
  color: ${s("textTertiary")};
  opacity: ${(props) => (props.$visible ? 1 : 0)};
  transition: opacity 100ms ease-in-out;

  &:hover,
  &:focus-visible {
    color: ${s("text")};
    opacity: 1;
  }
`;

const Wrapper = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  margin: 0.5em 0;

  &:hover ${SettingsButton} {
    opacity: 1;
  }
`;

const Action = styled.button<{ $color: string | null }>`
  max-width: 100%;
  min-height: 32px;
  padding: 4px 12px;
  overflow: hidden;
  border: 0;
  border-radius: 6px;
  background: ${(props) => props.$color ?? props.theme.accent};
  color: ${(props) => (props.$color ? props.theme.white : props.theme.accentText)};
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: var(--pointer);
  user-select: none;

  &:hover {
    filter: brightness(1.08);
  }

  &:focus-visible {
    outline: 2px solid ${s("accent")};
    outline-offset: 2px;
  }

  &[aria-disabled="true"] {
    opacity: 0.5;
    cursor: default;
    filter: none;
  }
`;
