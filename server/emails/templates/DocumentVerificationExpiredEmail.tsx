import { NotificationEventType } from "@shared/types";
import { Document } from "@server/models";
import NotificationSettingsHelper from "@server/models/helpers/NotificationSettingsHelper";
import type { EmailProps } from "./BaseEmail";
import BaseEmail, { EmailMessageCategory } from "./BaseEmail";
import Body from "./components/Body";
import Button from "./components/Button";
import EmailTemplate from "./components/EmailLayout";
import Footer from "./components/Footer";
import Header from "./components/Header";
import Heading from "./components/Heading";

type InputProps = EmailProps & {
  userId: string;
  documentId: string;
  teamUrl: string;
};

type BeforeSend = {
  document: Document;
};

type Props = InputProps & BeforeSend;

/**
 * Email sent to the user that verified a document when the verification has
 * expired.
 */
export default class DocumentVerificationExpiredEmail extends BaseEmail<
  InputProps,
  BeforeSend
> {
  protected get category() {
    return EmailMessageCategory.Notification;
  }

  protected async beforeSend({ documentId, userId }: InputProps) {
    const document = await Document.unscoped().findByPk(documentId);

    // The email is not sent if the document was verified again, or by someone
    // else, since the notification was created.
    if (
      !document ||
      document.verifiedById !== userId ||
      !document.verifiedAt ||
      document.isVerified
    ) {
      return false;
    }

    return { document };
  }

  protected unsubscribeUrl({ userId }: InputProps) {
    return NotificationSettingsHelper.unsubscribeUrl(
      userId,
      NotificationEventType.VerificationExpired
    );
  }

  protected subject({ document }: Props) {
    return this.t(`The verification of “{{ documentTitle }}” has expired`, {
      documentTitle: document.displayTitle,
    });
  }

  protected preview(): string {
    return this.t("Review the document and verify it again");
  }

  protected renderAsText({ teamUrl, document }: Props): string {
    return `
${this.t(`The verification of “{{ documentTitle }}” has expired.`, { documentTitle: document.displayTitle })}

${this.t("Review the document and verify it again, so that readers know it is up to date.")}

${this.t("View Document")}: ${teamUrl}${document.path}
`;
  }

  protected render(props: Props) {
    const { document, teamUrl } = props;
    const documentUrl = `${teamUrl}${document.path}?ref=notification-email`;

    return (
      <EmailTemplate
        previewText={this.preview()}
        goToAction={{ url: documentUrl, name: this.t("View Document") }}
      >
        <Header />

        <Body>
          <Heading>{document.displayTitle}</Heading>
          <p>
            {this.t("The verification of the")}{" "}
            <a href={documentUrl}>{document.displayTitle}</a>{" "}
            {this.t("document has expired.")}
          </p>
          <p>
            {this.t(
              "Review the document and verify it again, so that readers know it is up to date."
            )}
          </p>
          <p>
            <Button href={documentUrl}>{this.t("View Document")}</Button>
          </p>
        </Body>

        <Footer
          unsubscribeUrl={this.unsubscribeUrl(props)}
          unsubscribeText={this.t("Unsubscribe from these emails")}
        />
      </EmailTemplate>
    );
  }
}
