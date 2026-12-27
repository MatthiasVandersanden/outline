import Automation from "~/models/Automation";
import type RootStore from "./RootStore";
import Store, { RPCAction } from "./base/Store";

/** Holds the automations of the collections that were opened. */
export default class AutomationsStore extends Store<Automation> {
  actions = [
    RPCAction.List,
    RPCAction.Create,
    RPCAction.Update,
    RPCAction.Delete,
  ];

  constructor(rootStore: RootStore) {
    super(rootStore, Automation);
  }

  /**
   * The loaded automations of a collection.
   *
   * @param collectionId the id of the collection.
   * @returns the automations, oldest first.
   */
  inCollection(collectionId: string): Automation[] {
    return this.orderedData
      .filter((automation) => automation.collectionId === collectionId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
}
