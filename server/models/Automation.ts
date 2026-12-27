import type {
  InferAttributes,
  InferCreationAttributes,
  SaveOptions,
} from "sequelize";
import {
  AllowNull,
  BeforeCreate,
  BeforeSave,
  BelongsTo,
  Column,
  DataType,
  Default,
  ForeignKey,
  Length,
  Table,
} from "sequelize-typescript";
import type {
  AutomationAction,
  AutomationDisabledReason,
  AutomationTrigger,
} from "@shared/types";
import { AutomationTriggerType } from "@shared/types";
import { nextScheduledRun } from "@shared/utils/automations";
import { AutomationValidation } from "@shared/validations";
import { ValidationError } from "@server/errors";
import { LockHelper } from "@server/storage/LockHelper";
import Collection from "./Collection";
import Team from "./Team";
import User from "./User";
import IdModel from "./base/IdModel";

/**
 * A rule of a collection that does something to its documents when a property
 * changes, when a document is published or at a set time.
 */
@Table({ tableName: "automations", modelName: "automation" })
class Automation extends IdModel<
  InferAttributes<Automation>,
  Partial<InferCreationAttributes<Automation>>
> {
  @Length({
    min: 1,
    max: AutomationValidation.maxNameLength,
    msg: `name must be between 1 and ${AutomationValidation.maxNameLength} characters`,
  })
  @Column(DataType.STRING)
  name: string;

  /** Whether the automation runs. */
  @Default(true)
  @Column(DataType.BOOLEAN)
  enabled: boolean;

  /** What makes the automation run. */
  @Column(DataType.JSONB)
  trigger: AutomationTrigger;

  /** What the automation does, in order. */
  @Column(DataType.JSONB)
  actions: AutomationAction[];

  /** Why the server switched the automation off, if it did. */
  @AllowNull
  @Column(DataType.STRING)
  disabledReason: AutomationDisabledReason | null;

  /** When the automation last ran. */
  @AllowNull
  @Column(DataType.DATE)
  lastRunAt: Date | null;

  /** When a scheduled automation runs next, null for other triggers. */
  @AllowNull
  @Column(DataType.DATE)
  nextRunAt: Date | null;

  // associations

  @BelongsTo(() => Team, "teamId")
  team: Team;

  @ForeignKey(() => Team)
  @Column(DataType.UUID)
  teamId: string;

  @BelongsTo(() => Collection, "collectionId")
  collection: Collection;

  @ForeignKey(() => Collection)
  @Column(DataType.UUID)
  collectionId: string;

  @BelongsTo(() => User, "createdById")
  createdBy: User | null;

  @ForeignKey(() => User)
  @AllowNull
  @Column(DataType.UUID)
  createdById: string | null;

  /**
   * The user that the automation acts as: the last user who chose its trigger
   * or actions, or switched it on.
   */
  @BelongsTo(() => User, "actorId")
  actor: User | null;

  @ForeignKey(() => User)
  @AllowNull
  @Column(DataType.UUID)
  actorId: string | null;

  /**
   * Finds the automations of a collection that are switched on and have a
   * trigger of the given type.
   *
   * @param collectionId the id of the collection.
   * @param triggerType the type of trigger to find.
   * @returns the automations, oldest first.
   */
  static async findEnabled(
    collectionId: string,
    triggerType: AutomationTriggerType
  ): Promise<Automation[]> {
    return this.findAll({
      where: {
        collectionId,
        enabled: true,
        trigger: { type: triggerType },
      },
      order: [["createdAt", "ASC"]],
      limit: AutomationValidation.maxPerCollection,
    });
  }

  // hooks

  /**
   * Limits the number of automations of a collection.
   *
   * @param model the automation that is created.
   * @param options the options of the save, with the transaction.
   * @throws ValidationError when the collection has the maximum number.
   */
  @BeforeCreate
  static async checkLimit(model: Automation, options: SaveOptions) {
    const { transaction } = options;

    // Serialize concurrent creation for the collection, otherwise every
    // request can read the same count and pass the check.
    await LockHelper.acquire(
      model.sequelize,
      `automations:${model.collectionId}`,
      transaction
    );

    const count = await this.count({
      where: { collectionId: model.collectionId },
      transaction,
    });
    if (count >= AutomationValidation.maxPerCollection) {
      throw ValidationError(
        `A collection cannot have more than ${AutomationValidation.maxPerCollection} automations`
      );
    }
  }

  /**
   * Keeps the time of the next run in step with the schedule: it is set when
   * a schedule is switched on or changed, and cleared otherwise.
   *
   * @param model the automation that is saved.
   */
  @BeforeSave
  static setNextRunAt(model: Automation) {
    const { trigger } = model;

    if (!model.enabled || trigger.type !== AutomationTriggerType.Schedule) {
      model.nextRunAt = null;
      return;
    }
    if (
      !model.nextRunAt ||
      model.changed("trigger") ||
      model.changed("enabled")
    ) {
      model.nextRunAt = nextScheduledRun(trigger, new Date());
    }
  }
}

export default Automation;
