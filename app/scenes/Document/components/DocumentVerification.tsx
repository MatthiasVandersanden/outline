import { format as formatDate } from "date-fns";
import { observer } from "mobx-react";
import { DoneIcon, WarningIcon } from "outline-icons";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { s } from "@shared/styles";
import { dateLocale } from "@shared/utils/date";
import type Document from "~/models/Document";
import { VerificationState } from "~/models/Document";
import { Separator } from "~/components/HeaderMeta";
import Tooltip from "~/components/Tooltip";
import useUserLocale from "~/hooks/useUserLocale";

interface Props {
  /** The document to show the verification of. */
  document: Document;
}

/**
 * A badge in the meta line of a document that tells readers that the document
 * is verified, by whom and until when, or that the verification has expired.
 *
 * @param props the document.
 * @returns the badge with a leading separator, or null if the document was
 * never verified.
 */
export const DocumentVerification = observer(function DocumentVerification_({
  document,
}: Props) {
  const { t } = useTranslation();
  const locale = dateLocale(useUserLocale());
  const state = document.verificationState;

  if (state === VerificationState.None) {
    return null;
  }

  const name = document.verifiedBy?.name;
  const expiresAt = document.verificationExpiresAt
    ? formatDate(new Date(document.verificationExpiresAt), "PP", { locale })
    : undefined;

  if (state === VerificationState.Expired) {
    return (
      <>
        <Separator />
        <Tooltip
          content={
            name
              ? t(
                  "The verification by {{ name }} expired on {{ date }}. The page may be out of date.",
                  { name, date: expiresAt }
                )
              : t(
                  "The verification expired on {{ date }}. The page may be out of date.",
                  { date: expiresAt }
                )
          }
        >
          <Badge>
            <WarningIcon size={18} />
            {t("Verification expired")}
          </Badge>
        </Tooltip>
      </>
    );
  }

  const verifiedBy = name
    ? t("Verified by {{ name }}", { name })
    : t("Verified");

  return (
    <>
      <Separator />
      <Tooltip
        content={
          expiresAt
            ? t("{{ verifiedBy }} until {{ date }}", {
                verifiedBy,
                date: expiresAt,
              })
            : verifiedBy
        }
      >
        <Badge $verified>
          <DoneIcon size={18} />
          {t("Verified")}
        </Badge>
      </Tooltip>
    </>
  );
});

const Badge = styled.span<{ $verified?: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 2px;
  color: ${(props) => (props.$verified ? s("accent") : "inherit")};
  font-weight: ${(props) => (props.$verified ? 500 : "inherit")};
  cursor: default;
`;
