import { PadlockIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { s } from "@shared/styles";
import { ShareValidation } from "@shared/validations";
import ButtonLarge from "~/components/ButtonLarge";
import Heading from "~/components/Heading";
import Input from "~/components/Input";
import PageTitle from "~/components/PageTitle";
import Text from "~/components/Text";
import { Background } from "~/scenes/Login/components/Background";
import { Centered } from "~/scenes/Login/components/Centered";
import { client } from "~/utils/ApiClient";
import { RateLimitExceededError } from "~/utils/errors";

interface Props {
  /** The id or URL slug of the share that is protected by a password. */
  shareId: string;
  /** Called after the password was accepted, to load the share again. */
  onUnlock: () => void;
}

/**
 * The screen that a visitor sees instead of a public share that is protected
 * by a password. Nothing of the share is loaded until the password is
 * accepted, so the screen shows no title or branding of the share.
 *
 * @param props the id of the share, and a callback for a correct password.
 * @returns the password form.
 */
export function PasswordGate({ shareId, onUnlock }: Props) {
  const { t } = useTranslation();
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string>();
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  const handleChange = React.useCallback(
    (ev: React.ChangeEvent<HTMLInputElement>) => {
      setPassword(ev.target.value);
      setError(undefined);
    },
    []
  );

  const handleSubmit = React.useCallback(
    async (ev: React.FormEvent<HTMLFormElement>) => {
      ev.preventDefault();
      if (!password) {
        return;
      }

      setIsSubmitting(true);
      try {
        await client.post("/shares.unlock", { id: shareId, password });
        onUnlock();
      } catch (err) {
        setError(
          err instanceof RateLimitExceededError
            ? t("Too many attempts. Wait a minute, then try again.")
            : t("The password is not correct.")
        );
      } finally {
        setIsSubmitting(false);
      }
    },
    [password, shareId, onUnlock, t]
  );

  return (
    <Background>
      <PageTitle title={t("Password required")} />
      <Centered as="form" onSubmit={handleSubmit} gap={12}>
        <PadlockIcon size={48} />
        <Heading as="h2" centered>
          {t("Password required")}
        </Heading>
        <Note>{t("Enter the password to view this page.")}</Note>
        <Field>
          <Input
            type="password"
            label={t("Password")}
            labelHidden
            placeholder={t("Password")}
            value={password}
            onChange={handleChange}
            maxLength={ShareValidation.maxPasswordLength}
            autoComplete="current-password"
            aria-invalid={!!error}
            margin={0}
            autoFocus
            required
          />
        </Field>
        {error && (
          <ErrorText role="alert" size="small">
            {error}
          </ErrorText>
        )}
        <ButtonLarge
          type="submit"
          disabled={!password || isSubmitting}
          fullwidth
        >
          {t("Continue")}
        </ButtonLarge>
      </Centered>
    </Background>
  );
}

const Field = styled.div`
  width: 100%;
`;

const Note = styled(Text).attrs({ size: "small" })`
  color: ${s("textSecondary")};
  text-align: center;
  margin: 0;
`;

const ErrorText = styled(Text)`
  color: ${s("danger")};
  text-align: center;
  margin: 0;
`;
