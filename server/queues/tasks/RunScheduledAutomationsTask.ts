import { Op } from "sequelize";
import { AutomationTriggerType } from "@shared/types";
import { nextScheduledRun } from "@shared/utils/automations";
import { toError } from "@shared/utils/error";
import automationRunner from "@server/commands/automationRunner";
import Logger from "@server/logging/Logger";
import { Automation } from "@server/models";
import { sequelize } from "@server/storage/database";
import { TaskPriority } from "./base/BaseTask";
import type { Props } from "./base/CronTask";
import { CronTask, TaskInterval } from "./base/CronTask";

/**
 * Runs the scheduled automations whose time has come. Schedules are on the
 * hour, and this task runs every hour, so a run starts within the hour.
 */
export default class RunScheduledAutomationsTask extends CronTask {
  /**
   * Takes a due automation for this worker and moves its schedule to the next
   * run after now. However long the schedule was missed, the automation runs
   * once. A row that another worker holds or already moved is not taken.
   *
   * @param id the id of the automation.
   * @param now the time of the run.
   * @returns the automation, null if it is no longer due.
   */
  public static async claim(id: string, now: Date): Promise<Automation | null> {
    return sequelize.transaction(async (transaction) => {
      const automation = await Automation.findOne({
        where: { id, enabled: true, nextRunAt: { [Op.lte]: now } },
        transaction,
        lock: transaction.LOCK.NO_KEY_UPDATE,
        skipLocked: true,
      });
      if (
        !automation ||
        automation.trigger.type !== AutomationTriggerType.Schedule
      ) {
        return null;
      }

      automation.nextRunAt = nextScheduledRun(automation.trigger, now);
      await automation.save({ transaction });
      return automation;
    });
  }

  public async perform({ limit, partition }: Props) {
    const now = new Date();
    const due = await Automation.findAll({
      attributes: ["id"],
      where: {
        enabled: true,
        nextRunAt: { [Op.lte]: now },
        ...this.getPartitionWhereClause("id", partition),
      },
      order: [["nextRunAt", "ASC"]],
      limit,
    });

    for (const { id } of due) {
      // The schedule moves on before the actions run, so a failure skips this
      // run and does not repeat it.
      try {
        const automation = await RunScheduledAutomationsTask.claim(id, now);
        if (automation) {
          await automationRunner({ automation, now });
        }
      } catch (err) {
        Logger.error("Failed to run a scheduled automation", toError(err), {
          automationId: id,
        });
      }
    }
  }

  public get cron() {
    return {
      interval: TaskInterval.Hour,
    };
  }

  public get options() {
    return {
      attempts: 1,
      priority: TaskPriority.Background,
    };
  }
}
