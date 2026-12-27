import { observable } from "mobx";
import type {
  AutomationAction,
  AutomationDisabledReason,
  AutomationTrigger,
} from "@shared/types";
import type AutomationsStore from "~/stores/AutomationsStore";
import Collection from "./Collection";
import Model from "./base/Model";
import Field from "./decorators/Field";
import Relation from "./decorators/Relation";

/**
 * A rule of a collection that does something to its documents when a property
 * changes, when a document is published or at a set time.
 */
export default class Automation extends Model {
  static modelName = "Automation";

  constructor(fields: Record<string, unknown>, store: AutomationsStore) {
    super(fields, store);
    this.initialize(fields);
  }

  store: AutomationsStore;

  /** The id of the collection that the automation belongs to. */
  @Field
  collectionId: string;

  /** The collection that the automation belongs to. */
  @Relation(() => Collection, { onDelete: "cascade" })
  collection?: Collection;

  /** The name shown to users. */
  @Field
  @observable
  name: string;

  /** Whether the automation runs. */
  @Field
  @observable
  enabled: boolean;

  /** What makes the automation run. */
  @Field
  @observable.ref
  trigger: AutomationTrigger;

  /** What the automation does, in order. */
  @Field
  @observable.ref
  actions: AutomationAction[];

  /** Why the server switched the automation off, if it did. */
  @observable
  disabledReason: AutomationDisabledReason | null;

  /** When the automation last ran, as an ISO date. */
  @observable
  lastRunAt: string | null;

  /** When a scheduled automation runs next, as an ISO date. */
  @observable
  nextRunAt: string | null;

  /** The id of the user that the automation acts as. */
  @observable
  actorId: string | null;
}
