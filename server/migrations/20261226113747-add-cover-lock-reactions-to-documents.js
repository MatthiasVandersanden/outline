"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        "documents",
        "coverImage",
        {
          type: Sequelize.TEXT,
          allowNull: true,
        },
        { transaction }
      );
      await queryInterface.addColumn(
        "documents",
        "coverPosition",
        {
          type: Sequelize.INTEGER,
          allowNull: true,
        },
        { transaction }
      );
      await queryInterface.addColumn(
        "documents",
        "lockedAt",
        {
          type: Sequelize.DATE,
          allowNull: true,
        },
        { transaction }
      );
      await queryInterface.addColumn(
        "documents",
        "lockedById",
        {
          type: Sequelize.UUID,
          allowNull: true,
          references: {
            model: "users",
          },
          onDelete: "SET NULL",
        },
        { transaction }
      );
      await queryInterface.addColumn(
        "documents",
        "reactions",
        {
          type: Sequelize.JSONB,
          allowNull: true,
        },
        { transaction }
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.removeColumn("documents", "reactions", {
        transaction,
      });
      await queryInterface.removeColumn("documents", "lockedById", {
        transaction,
      });
      await queryInterface.removeColumn("documents", "lockedAt", {
        transaction,
      });
      await queryInterface.removeColumn("documents", "coverPosition", {
        transaction,
      });
      await queryInterface.removeColumn("documents", "coverImage", {
        transaction,
      });
    });
  },
};
