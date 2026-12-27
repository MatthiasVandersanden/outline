"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        "automations",
        {
          id: {
            type: Sequelize.UUID,
            allowNull: false,
            primaryKey: true,
          },
          teamId: {
            type: Sequelize.UUID,
            allowNull: false,
            onDelete: "cascade",
            references: { model: "teams" },
          },
          collectionId: {
            type: Sequelize.UUID,
            allowNull: false,
            onDelete: "cascade",
            references: { model: "collections" },
          },
          createdById: {
            type: Sequelize.UUID,
            allowNull: true,
            onDelete: "set null",
            references: { model: "users" },
          },
          actorId: {
            type: Sequelize.UUID,
            allowNull: true,
            onDelete: "set null",
            references: { model: "users" },
          },
          name: {
            type: Sequelize.STRING,
            allowNull: false,
          },
          enabled: {
            type: Sequelize.BOOLEAN,
            allowNull: false,
            defaultValue: true,
          },
          trigger: {
            type: Sequelize.JSONB,
            allowNull: false,
          },
          actions: {
            type: Sequelize.JSONB,
            allowNull: false,
          },
          disabledReason: {
            type: Sequelize.STRING,
            allowNull: true,
          },
          lastRunAt: {
            type: Sequelize.DATE,
            allowNull: true,
          },
          nextRunAt: {
            type: Sequelize.DATE,
            allowNull: true,
          },
          createdAt: {
            type: Sequelize.DATE,
            allowNull: false,
          },
          updatedAt: {
            type: Sequelize.DATE,
            allowNull: false,
          },
        },
        { transaction }
      );
      await queryInterface.addIndex("automations", ["collectionId"], {
        name: "automations_collection_id",
        transaction,
      });
      await queryInterface.addIndex("automations", ["nextRunAt"], {
        name: "automations_next_run_at",
        where: { enabled: true, nextRunAt: { [Sequelize.Op.ne]: null } },
        transaction,
      });
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("automations");
  },
};
