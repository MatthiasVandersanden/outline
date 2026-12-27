import { addDays } from "date-fns";
import { CrossIcon, DoneIcon } from "outline-icons";
import { toast } from "sonner";
import { createAction, createActionWithChildren } from "~/actions";
import { ActiveDocumentSection } from "~/actions/sections";
import { VerificationState } from "~/models/Document";

/** The periods after which a verification can expire, in days. */
const expiryDays = [7, 30, 90];

/**
 * Create an action that verifies the active document for a period.
 *
 * @param days the number of days until the verification expires, or null for
 * a verification that does not expire.
 * @returns the action.
 */
const verifyDocumentFactory = (days: number | null) =>
  createAction({
    name: ({ t }) =>
      days === null
        ? t("Indefinitely")
        : t("For {{ count }} days", { count: days }),
    analyticsName: "Verify document",
    section: ActiveDocumentSection,
    perform: async ({ activeDocumentId, stores, t }) => {
      const document = activeDocumentId
        ? stores.documents.get(activeDocumentId)
        : undefined;
      if (!document) {
        return;
      }

      try {
        await document.verify(days === null ? null : addDays(new Date(), days));
        toast.success(t("Page verified"));
      } catch {
        toast.error(t("The page could not be verified."));
      }
    },
  });

/**
 * Mark the active document as verified, so that readers know it is accurate.
 * The user that verifies owns keeping the document up to date, and is
 * notified when the verification expires.
 */
export const verifyDocument = createActionWithChildren({
  name: ({ activeDocumentId, stores, t }) => {
    const document = activeDocumentId
      ? stores.documents.get(activeDocumentId)
      : undefined;
    return document?.verificationState === VerificationState.None
      ? t("Verify page")
      : t("Verify page again");
  },
  analyticsName: "Verify document",
  section: ActiveDocumentSection,
  icon: <DoneIcon />,
  keywords: "verify verified approve trusted up to date",
  visible: ({ activeDocumentId, stores }) =>
    !!activeDocumentId &&
    !!stores.documents.get(activeDocumentId) &&
    !!stores.policies.abilities(activeDocumentId).verify,
  children: [...expiryDays, null].map(verifyDocumentFactory),
});

/**
 * Remove the verification of the active document.
 */
export const unverifyDocument = createAction({
  name: ({ t }) => t("Remove verification"),
  analyticsName: "Unverify document",
  section: ActiveDocumentSection,
  icon: <CrossIcon />,
  keywords: "unverify verified",
  visible: ({ activeDocumentId, stores }) => {
    if (!activeDocumentId) {
      return false;
    }
    const document = stores.documents.get(activeDocumentId);

    return (
      !!document &&
      document.verificationState !== VerificationState.None &&
      !!stores.policies.abilities(activeDocumentId).unverify
    );
  },
  perform: async ({ activeDocumentId, stores, t }) => {
    const document = activeDocumentId
      ? stores.documents.get(activeDocumentId)
      : undefined;
    if (!document) {
      return;
    }

    try {
      await document.unverify();
      toast.success(t("Verification removed"));
    } catch {
      toast.error(t("The verification could not be removed."));
    }
  },
});

/** The verification actions that are available in the command bar. */
export const rootVerificationActions = [verifyDocument, unverifyDocument];
