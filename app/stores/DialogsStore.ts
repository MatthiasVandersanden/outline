import { action, computed, makeObservable, observable } from "mobx";
import { v4 as uuidv4 } from "uuid";
import * as React from "react";

type DialogDefinition = {
  title: React.ReactNode;
  content: React.ReactNode;
  isOpen: boolean;
  style?: React.CSSProperties;
  width?: number | string;
  height?: number | string;
  onClose?: () => void;
};

type GuideDefinition = {
  title: string;
  content: React.ReactNode;
  isOpen: boolean;
};

/**
 * How long a modal stays in the stack after it is closed, in milliseconds. It
 * is a little longer than the animation that the modal closes with.
 */
export const modalCloseDelay = 200;

export default class DialogsStore {
  @observable.shallow
  guide: GuideDefinition | undefined = undefined;

  @observable.shallow
  modalStack = new Map<string, DialogDefinition>();

  constructor() {
    makeObservable(this);
  }

  /** The number of modals that are open, without the ones that are closing. */
  @computed
  get openModalCount(): number {
    let count = 0;
    for (const modal of this.modalStack.values()) {
      if (modal.isOpen) {
        count++;
      }
    }
    return count;
  }

  openGuide = ({
    title,
    content,
  }: {
    title: string;
    content: React.ReactNode;
  }) => {
    setTimeout(
      action(() => {
        this.guide = {
          title,
          content,
          isOpen: true,
        };
      }),
      0
    );
  };

  @action
  closeGuide = () => {
    if (this.guide) {
      this.guide.isOpen = false;
    }
  };

  openModal = ({
    id,
    title,
    content,
    replace,
    style,
    width,
    height,
    onClose,
  }: Omit<DialogDefinition, "isOpen"> & {
    id?: string;
    replace?: boolean;
  }) => {
    setTimeout(
      action(() => {
        let replaceId;
        if (replace) {
          replaceId = Array.from(this.modalStack.keys())[0];
          this.modalStack.clear();
        }

        this.modalStack.set(id ?? replaceId ?? uuidv4(), {
          title,
          content,
          style,
          width,
          height,
          isOpen: true,
          onClose,
        });
      }),
      0
    );
  };

  /**
   * Close a modal. The modal stays in the stack, closed, while it animates
   * out, and is removed after that. Closing a modal that is closing or that
   * is not in the stack does nothing.
   *
   * @param id the id of the modal.
   */
  @action
  closeModal = (id: string) => {
    const modal = this.modalStack.get(id);
    if (!modal?.isOpen) {
      return;
    }

    const closed = { ...modal, isOpen: false };
    this.modalStack.set(id, closed);

    setTimeout(
      action(() => {
        // A modal that was opened again with the same id stays.
        if (this.modalStack.get(id) === closed) {
          this.modalStack.delete(id);
        }
      }),
      modalCloseDelay
    );
  };

  @action
  closeAllModals = () => {
    this.modalStack.clear();
  };

  /**
   * Remove all open modals and the guide without calling their close handlers.
   */
  @action
  clear = () => {
    this.modalStack.clear();
    this.guide = undefined;
  };
}
