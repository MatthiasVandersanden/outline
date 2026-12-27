import Button from "@shared/editor/nodes/Button";
import type { ComponentProps } from "@shared/editor/types";
import { ButtonBlock } from "~/editor/components/Button/ButtonBlock";

/**
 * The button block with its interactive view, which runs the steps of the
 * button through the stores of the app.
 */
export default class ButtonExtension extends Button {
  component = (props: ComponentProps) => (
    <ButtonBlock {...props} documentId={this.editor.props.id} />
  );
}
