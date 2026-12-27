import { observer } from "mobx-react";
import { DisconnectedIcon } from "outline-icons";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { depths, s } from "@shared/styles";
import Fade from "~/components/Fade";
import Tooltip from "~/components/Tooltip";
import useStores from "~/hooks/useStores";

/**
 * A small label that is shown while the server cannot be reached, and that
 * explains what still works. Renders nothing while the app is online.
 *
 * @returns the label, or null while online.
 */
export const OfflineIndicator = observer(function OfflineIndicator() {
  const { connectivity } = useStores();
  const { t } = useTranslation();

  if (!connectivity.isOffline) {
    return null;
  }

  return (
    <Fade>
      <Tooltip
        content={
          <Centered>
            <strong>{t("You are offline")}</strong>
            <br />
            {t(
              "Documents that you opened before on this device can still be read. Changes to the text of a document are saved on this device and sent when you are back online. Other changes need a connection."
            )}
          </Centered>
        }
        side="top"
      >
        <Label role="status" tabIndex={0}>
          <DisconnectedIcon size={20} />
          {t("Offline")}
        </Label>
      </Tooltip>
    </Fade>
  );
});

const Label = styled.div`
  position: fixed;
  bottom: 12px;
  left: 50%;
  transform: translateX(-50%);
  z-index: ${depths.toasts};
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 2px 10px 2px 6px;
  border-radius: 16px;
  background: ${s("backgroundTertiary")};
  color: ${s("textSecondary")};
  font-size: 14px;
  font-weight: 500;
  cursor: default;
  user-select: none;

  @media print {
    display: none;
  }
`;

const Centered = styled.div`
  max-width: 260px;
  text-align: center;
`;
