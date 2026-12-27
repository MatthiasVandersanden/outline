import Database from "@shared/editor/nodes/Database";
import type { ComponentProps } from "@shared/editor/types";
import { DatabaseBlock } from "~/editor/components/Database/DatabaseBlock";

/**
 * The database block with its interactive view, which reads the documents
 * and the properties of the collection from the stores of the app.
 */
export default class DatabaseExtension extends Database {
  component = (props: ComponentProps) => (
    <DatabaseBlock {...props} documentId={this.editor.props.id} />
  );
}
