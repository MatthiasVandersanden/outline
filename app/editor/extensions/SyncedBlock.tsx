import SyncedBlock from "@shared/editor/nodes/SyncedBlock";
import type { ComponentProps } from "@shared/editor/types";
import { SyncedBlock as SyncedBlockView } from "~/editor/components/SyncedBlock";

/**
 * The synced block with its view, which reads the source document from the
 * stores of the app.
 */
export default class SyncedBlockExtension extends SyncedBlock {
  component = (props: ComponentProps) => (
    <SyncedBlockView {...props} documentId={this.editor.props.id} />
  );
}
