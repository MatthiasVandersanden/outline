import Router from "@koa/router";
import automationUpdater from "@server/commands/automationUpdater";
import automationValidator, {
  toStoredActions,
} from "@server/commands/automationValidator";
import auth from "@server/middlewares/authentication";
import { rateLimiter } from "@server/middlewares/rateLimiter";
import { transaction } from "@server/middlewares/transaction";
import validate from "@server/middlewares/validate";
import { Automation, Collection } from "@server/models";
import { authorize } from "@server/policies";
import { presentAutomation } from "@server/presenters";
import type { Context } from "@server/types";
import { RateLimiterStrategy } from "@server/utils/RateLimiter";
import pagination from "../middlewares/pagination";
import * as T from "./schema";

const router = new Router();

router.post(
  "automations.list",
  auth(),
  validate(T.AutomationsListSchema),
  pagination(),
  async (ctx: Context<T.AutomationsListReq>) => {
    const { user } = ctx.auth;
    const collection = await Collection.findByPkWithCtx(
      ctx,
      ctx.input.body.collectionId
    );

    // An automation names templates, documents and the user it acts as,
    // which is for those who manage the collection.
    authorize(user, "update", collection);

    const automations = await Automation.findAll({
      where: { collectionId: collection.id, teamId: user.teamId },
      order: [["createdAt", "ASC"]],
      offset: ctx.state.pagination.offset,
      limit: ctx.state.pagination.limit,
    });

    ctx.body = {
      pagination: ctx.state.pagination,
      data: automations.map(presentAutomation),
    };
  }
);

router.post(
  "automations.create",
  rateLimiter(RateLimiterStrategy.TwentyFivePerMinute),
  auth(),
  validate(T.AutomationsCreateSchema),
  transaction(),
  async (ctx: Context<T.AutomationsCreateReq>) => {
    const { collectionId, name, enabled, trigger, actions } = ctx.input.body;
    const { user } = ctx.auth;
    const collection = await Collection.findByPkWithCtx(ctx, collectionId);
    authorize(user, "update", collection);

    const validated = await automationValidator(ctx, {
      collection,
      trigger,
      actions,
    });
    const automation = await Automation.createWithCtx(ctx, {
      teamId: user.teamId,
      collectionId: collection.id,
      createdById: user.id,
      actorId: user.id,
      name,
      enabled: enabled ?? true,
      trigger: validated.trigger,
      actions: toStoredActions(validated.actions),
    });

    ctx.body = {
      data: presentAutomation(automation),
    };
  }
);

router.post(
  "automations.update",
  rateLimiter(RateLimiterStrategy.TwentyFivePerMinute),
  auth(),
  validate(T.AutomationsUpdateSchema),
  transaction(),
  async (ctx: Context<T.AutomationsUpdateReq>) => {
    const automation = await automationUpdater(ctx, ctx.input.body);

    ctx.body = {
      data: presentAutomation(automation),
    };
  }
);

router.post(
  "automations.delete",
  auth(),
  validate(T.AutomationsDeleteSchema),
  transaction(),
  async (ctx: Context<T.AutomationsDeleteReq>) => {
    const { user } = ctx.auth;
    const { transaction } = ctx;

    const automation = await Automation.findOne({
      where: { id: ctx.input.body.id, teamId: user.teamId },
      transaction,
      lock: transaction.LOCK.NO_KEY_UPDATE,
      rejectOnEmpty: true,
    });
    const collection = await Collection.findByPkWithCtx(
      ctx,
      automation.collectionId
    );
    authorize(user, "update", collection);

    await automation.destroyWithCtx(ctx);

    ctx.body = {
      success: true,
    };
  }
);

export default router;
