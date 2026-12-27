import type { AnyExtensionClass } from "@shared/editor/lib/types";
import Bookmark from "@shared/editor/nodes/Bookmark";
import Button from "@shared/editor/nodes/Button";
import Database from "@shared/editor/nodes/Database";
import BlockMenuExtension from "~/editor/extensions/BlockMenu";
import SyncedBlock from "@shared/editor/nodes/SyncedBlock";
import BookmarkExtension from "~/editor/extensions/Bookmark";
import ButtonExtension from "~/editor/extensions/Button";
import DatabaseExtension from "~/editor/extensions/Database";
import SyncedBlockExtension from "~/editor/extensions/SyncedBlock";
import ClipboardTextSerializer from "~/editor/extensions/ClipboardTextSerializer";
import CommentGutterExtension from "~/editor/extensions/CommentGutter";
import DiagramsExtension from "@shared/editor/extensions/Diagrams";
import DocumentMenuExtension from "~/editor/extensions/DocumentMenu";
import DragHandle from "~/editor/extensions/DragHandle";
import EmojiMenuExtension from "~/editor/extensions/EmojiMenu";
import FindAndReplaceExtension from "~/editor/extensions/FindAndReplace";
import HoverPreviewsExtension from "~/editor/extensions/HoverPreviews";
import { SuggestionToolbarExtension } from "~/editor/extensions/SuggestionToolbar";
import Keys from "~/editor/extensions/Keys";
import MentionMenuExtension from "~/editor/extensions/MentionMenu";
import PasteHandler from "~/editor/extensions/PasteHandler";
import PreventTab from "~/editor/extensions/PreventTab";
import BlockContextMenuExtension from "~/editor/extensions/BlockContextMenu";
import SelectionToolbarExtension from "~/editor/extensions/SelectionToolbar";
import SmartText from "~/editor/extensions/SmartText";
import TableFilterExtension from "~/editor/extensions/TableFilter";

type Nodes = AnyExtensionClass[];

/** Shared nodes that the app replaces with a version that has a view. */
const replacements = new Map<AnyExtensionClass, AnyExtensionClass>([
  [Bookmark, BookmarkExtension],
  [Button, ButtonExtension],
  [Database, DatabaseExtension],
  [SyncedBlock, SyncedBlockExtension],
]);

export const withUIExtensions = (nodes: Nodes) => [
  ...nodes.map((node) => replacements.get(node) ?? node),
  SmartText,
  PasteHandler,
  ClipboardTextSerializer,
  BlockMenuExtension,
  EmojiMenuExtension,
  MentionMenuExtension,
  DocumentMenuExtension,
  FindAndReplaceExtension,
  HoverPreviewsExtension,
  SuggestionToolbarExtension,
  SelectionToolbarExtension,
  BlockContextMenuExtension,
  TableFilterExtension,
  CommentGutterExtension,
  DiagramsExtension,
  DragHandle,
  // Order these default key handlers last
  PreventTab,
  Keys,
];
