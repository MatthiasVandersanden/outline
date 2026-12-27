import { observer } from "mobx-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import styled from "styled-components";
import { colorPalette } from "@shared/constants";
import { s } from "@shared/styles";
import { AttachmentPreset } from "@shared/types";
import {
  coverColorPrefix,
  coverDefaultPosition,
  parseCover,
} from "@shared/utils/cover";
import type Document from "~/models/Document";
import Button from "~/components/Button";
import Flex from "~/components/Flex";
import Input from "~/components/Input";
import NudeButton from "~/components/NudeButton";
import Text from "~/components/Text";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/primitives/Popover";
import { uploadFile } from "~/utils/files";

interface PickerProps {
  /** The document to choose a cover for. */
  document: Document;
  /** The element that opens the picker. */
  children: React.ReactElement;
}

/**
 * A popover to choose the cover of a document: a color, an uploaded image, or
 * an image from a link.
 *
 * @param props the document and the trigger element.
 * @returns the trigger with its popover.
 */
export const CoverPicker = observer(function CoverPicker_({
  document,
  children,
}: PickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = React.useState(false);
  const [link, setLink] = React.useState("");
  const [isUploading, setUploading] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const save = React.useCallback(
    async (coverImage: string | null) => {
      try {
        await document.save(
          coverImage
            ? { coverImage, coverPosition: coverDefaultPosition }
            : { coverImage }
        );
        setOpen(false);
        setLink("");
      } catch {
        toast.error(t("The cover could not be saved."));
      }
    },
    [document, t]
  );

  const handleFileChange = React.useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (!file) {
        return;
      }

      setUploading(true);
      try {
        const attachment = await uploadFile(file, {
          name: file.name,
          documentId: document.id,
          preset: AttachmentPreset.DocumentAttachment,
        });
        await save(attachment.url);
      } catch {
        toast.error(t("The image could not be uploaded."));
      } finally {
        setUploading(false);
      }
    },
    [document.id, save, t]
  );

  const handleUploadClick = React.useCallback(() => {
    fileRef.current?.click();
  }, []);

  const handleLinkChange = React.useCallback(
    (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setLink(event.currentTarget.value);
    },
    []
  );

  const handleLinkSubmit = React.useCallback(
    (event: React.FormEvent) => {
      event.preventDefault();
      const value = link.trim();
      if (parseCover(value)?.type !== "image") {
        toast.error(t("Enter a link to an image that starts with https://."));
        return;
      }
      void save(value);
    },
    [link, save, t]
  );

  const handleRemove = React.useCallback(() => {
    void save(null);
  }, [save]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger>{children}</PopoverTrigger>
      <PopoverContent
        aria-label={t("Cover")}
        width={288}
        side="bottom"
        align="start"
      >
        <Flex column gap={12}>
          <div>
            <Label type="tertiary" size="xsmall" weight="bold">
              {t("Color")}
            </Label>
            <Swatches role="group" aria-label={t("Color")}>
              {colorPalette.map((color) => (
                <Swatch
                  key={color}
                  aria-label={color}
                  style={{ background: color }}
                  onClick={() => void save(`${coverColorPrefix}${color}`)}
                />
              ))}
            </Swatches>
          </div>
          <div>
            <Label type="tertiary" size="xsmall" weight="bold">
              {t("Image")}
            </Label>
            <Button
              neutral
              fullwidth
              disabled={isUploading}
              onClick={handleUploadClick}
            >
              {isUploading ? `${t("Uploading")}…` : t("Upload an image")}
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={handleFileChange}
            />
          </div>
          <form onSubmit={handleLinkSubmit}>
            <Input
              type="text"
              label={t("Image link")}
              labelHidden
              placeholder={t("Paste a link to an image…")}
              value={link}
              onChange={handleLinkChange}
              margin={0}
              flex
            />
          </form>
          {document.coverImage && (
            <Button neutral fullwidth onClick={handleRemove}>
              {t("Remove cover")}
            </Button>
          )}
        </Flex>
      </PopoverContent>
    </Popover>
  );
});

interface Props {
  /** The document to show the cover of. */
  document: Document;
  /** Whether the user can change the cover. */
  canUpdate: boolean;
}

/**
 * The cover of a document, a banner across the top of the page. A user that
 * can update the document can change, reposition, or remove the cover.
 *
 * @param props the document, and whether its cover can be changed.
 * @returns the banner, or null if the document has no cover.
 */
export const DocumentCover = observer(function DocumentCover_({
  document,
  canUpdate,
}: Props) {
  const { t } = useTranslation();
  const cover = parseCover(document.coverImage);
  const [draft, setDraft] = React.useState<number | null>(null);
  const [failedUrl, setFailedUrl] = React.useState<string | null>(null);
  const drag = React.useRef<{ y: number; position: number } | null>(null);
  const isRepositioning = draft !== null;
  const position = draft ?? document.coverPosition ?? coverDefaultPosition;

  const handleReposition = React.useCallback(() => {
    setDraft(document.coverPosition ?? coverDefaultPosition);
  }, [document]);

  const handleCancel = React.useCallback(() => {
    setDraft(null);
  }, []);

  const handleSavePosition = React.useCallback(async () => {
    if (draft === null) {
      return;
    }
    try {
      await document.save({ coverPosition: Math.round(draft) });
    } catch {
      toast.error(t("The cover could not be saved."));
    } finally {
      setDraft(null);
    }
  }, [document, draft, t]);

  const handlePointerDown = React.useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      // The image and the hint ignore the pointer, so any other target is a
      // control inside the banner.
      if (draft === null || event.target !== event.currentTarget) {
        return;
      }
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { y: event.clientY, position: draft };
    },
    [draft]
  );

  const handlePointerMove = React.useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!drag.current) {
        return;
      }

      // Dragging down shows more of the top of the image.
      const height = event.currentTarget.offsetHeight || 1;
      const delta = ((event.clientY - drag.current.y) / height) * 50;
      setDraft(Math.min(100, Math.max(0, drag.current.position - delta)));
    },
    []
  );

  const handlePointerUp = React.useCallback(() => {
    drag.current = null;
  }, []);

  const handleImageError = React.useCallback(() => {
    if (cover?.type === "image") {
      setFailedUrl(cover.url);
    }
  }, [cover]);

  if (!cover) {
    return null;
  }

  return (
    <Banner
      data-cover={cover.type}
      $repositioning={isRepositioning}
      style={cover.type === "color" ? { background: cover.color } : undefined}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {cover.type === "image" && failedUrl !== cover.url && (
        <Image
          src={cover.url}
          alt=""
          draggable={false}
          style={{ objectPosition: `center ${position}%` }}
          onError={handleImageError}
        />
      )}
      {isRepositioning && (
        <Hint aria-live="polite">{t("Drag the image to reposition it.")}</Hint>
      )}
      {canUpdate && (
        <Controls $visible={isRepositioning}>
          {isRepositioning ? (
            <>
              <ControlButton onClick={handleSavePosition}>
                {t("Save position")}
              </ControlButton>
              <ControlButton onClick={handleCancel}>
                {t("Cancel")}
              </ControlButton>
            </>
          ) : (
            <>
              <CoverPicker document={document}>
                <ControlButton>{t("Change cover")}</ControlButton>
              </CoverPicker>
              {cover.type === "image" && (
                <ControlButton onClick={handleReposition}>
                  {t("Reposition")}
                </ControlButton>
              )}
            </>
          )}
        </Controls>
      )}
    </Banner>
  );
});

const Controls = styled(Flex)<{ $visible: boolean }>`
  position: absolute;
  right: 16px;
  bottom: 12px;
  gap: 1px;
  border-radius: 6px;
  overflow: hidden;
  opacity: ${(props) => (props.$visible ? 1 : 0)};
  transition: opacity 100ms ease-in-out;
  box-shadow: ${s("menuShadow")};

  &:focus-within {
    opacity: 1;
  }
`;

const Banner = styled.div<{ $repositioning: boolean }>`
  position: relative;
  flex-shrink: 0;
  width: 100%;
  height: clamp(140px, 26vh, 280px);
  background: ${s("backgroundSecondary")};
  overflow: hidden;
  cursor: ${(props) => (props.$repositioning ? "ns-resize" : "default")};
  touch-action: ${(props) => (props.$repositioning ? "none" : "auto")};
  user-select: none;

  &:hover ${Controls} {
    opacity: 1;
  }

  @media print {
    height: 140px;
    print-color-adjust: exact;
  }
`;

const Image = styled.img`
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
`;

const Hint = styled.div`
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  padding: 4px 10px;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.5);
  color: #fff;
  font-size: 13px;
  pointer-events: none;
`;

const ControlButton = styled(NudeButton)`
  width: auto;
  height: 28px;
  padding: 0 10px;
  border-radius: 0;
  background: ${s("menuBackground")};
  color: ${s("textSecondary")};
  font-size: 13px;
  font-weight: 500;

  &:hover {
    color: ${s("text")};
  }
`;

const Label = styled(Text)`
  display: block;
  margin-bottom: 6px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
`;

const Swatches = styled.div`
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 8px;
`;

const Swatch = styled(NudeButton)`
  width: 100%;
  height: 28px;
  border-radius: 6px;
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.1);

  &:hover {
    transform: scale(1.06);
  }
`;
