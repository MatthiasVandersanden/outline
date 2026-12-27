import { uniqueId } from "es-toolkit/compat";
import { observer } from "mobx-react";
import { QuestionMarkIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { s } from "@shared/styles";
import { ShareValidation } from "@shared/validations";
import type Share from "~/models/Share";
import Button from "~/components/Button";
import Input from "~/components/Input";
import NudeButton from "~/components/NudeButton";
import Switch from "~/components/Switch";
import Text from "~/components/Text";
import Tooltip from "~/components/Tooltip";
import { HStack } from "~/components/primitives/HStack";
import { ListItem } from "./ListItem";
import { showErrorToast } from "./toasts";

interface Props {
  /** The share to protect with a password. */
  share: Share;
  /** Called after the password was set, changed or removed. */
  onChange: () => void;
}

/**
 * A row in the settings of a public share that protects the link with a
 * password. Turning the switch on reveals a field for the password, turning it
 * off removes the password.
 *
 * @param props the share and a callback for changes.
 * @returns the row, and the password field while a password is being entered.
 */
export const SharePasswordSetting = observer(function SharePasswordSetting_({
  share,
  onChange,
}: Props) {
  const { t } = useTranslation();
  const [isEditing, setIsEditing] = React.useState(false);
  const [password, setPassword] = React.useState("");
  const [isSaving, setIsSaving] = React.useState(false);
  const switchId = React.useMemo(() => uniqueId("share-password-"), []);
  const isValid = password.length >= ShareValidation.minPasswordLength;

  const save = React.useCallback(
    async (value: string | null) => {
      setIsSaving(true);
      try {
        await share.setPassword(value);
        setIsEditing(false);
        setPassword("");
        onChange();
      } catch (err) {
        showErrorToast(err);
      } finally {
        setIsSaving(false);
      }
    },
    [share, onChange]
  );

  const handleSwitchChange = React.useCallback(
    (checked: boolean) => {
      if (checked) {
        setIsEditing(true);
        return;
      }

      setIsEditing(false);
      setPassword("");
      if (share.hasPassword) {
        void save(null);
      }
    },
    [share, save]
  );

  const handleEdit = React.useCallback(() => {
    setIsEditing(true);
  }, []);

  const handlePasswordChange = React.useCallback(
    (ev: React.ChangeEvent<HTMLInputElement>) => {
      setPassword(ev.target.value);
    },
    []
  );

  const handleSubmit = React.useCallback(
    (ev: React.FormEvent<HTMLFormElement>) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (isValid) {
        void save(password);
      }
    },
    [isValid, password, save]
  );

  return (
    <>
      <ListItem
        title={
          <SwitchLabel htmlFor={switchId}>
            {t("Password")}&nbsp;
            <Tooltip
              content={t(
                "Visitors must enter the password before they can view the shared page"
              )}
            >
              <NudeButton size={18} aria-label={t("More information")}>
                <QuestionMarkIcon size={18} />
              </NudeButton>
            </Tooltip>
          </SwitchLabel>
        }
        actions={
          <HStack spacing={8}>
            {share.hasPassword && !isEditing && (
              <ChangeButton type="button" onClick={handleEdit}>
                {t("Change")}
              </ChangeButton>
            )}
            <Switch
              id={switchId}
              checked={share.hasPassword || isEditing}
              onChange={handleSwitchChange}
              disabled={isSaving}
              width={26}
              height={14}
            />
          </HStack>
        }
      />
      {isEditing && (
        <form onSubmit={handleSubmit}>
          <HStack spacing={8} style={{ marginBottom: 4 }}>
            <Input
              type="password"
              label={share.hasPassword ? t("New password") : t("Password")}
              labelHidden
              placeholder={
                share.hasPassword ? t("New password") : t("Password")
              }
              value={password}
              onChange={handlePasswordChange}
              autoComplete="new-password"
              minLength={ShareValidation.minPasswordLength}
              maxLength={ShareValidation.maxPasswordLength}
              margin={0}
              autoFocus
              flex
            />
            <Button type="submit" disabled={!isValid || isSaving} neutral>
              {t("Save")}
            </Button>
          </HStack>
          <Text as="p" size="xsmall" type="tertiary">
            {t("At least {{ count }} characters.", {
              count: ShareValidation.minPasswordLength,
            })}
          </Text>
        </form>
      )}
    </>
  );
});

const SwitchLabel = styled.label`
  display: flex;
  align-items: center;
  color: ${s("textSecondary")};
  cursor: var(--pointer);
`;

const ChangeButton = styled.button`
  background: none;
  border: 0;
  padding: 0;
  color: ${s("textTertiary")};
  font-size: 13px;
  cursor: var(--pointer);

  &:hover {
    color: ${s("text")};
    text-decoration: underline;
  }
`;
