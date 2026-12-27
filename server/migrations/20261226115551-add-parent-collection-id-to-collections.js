"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("collections", "parentCollectionId", {
      type: Sequelize.UUID,
      allowNull: true,
      references: {
        model: "collections",
      },
      onDelete: "SET NULL",
    });
    await queryInterface.addIndex("collections", ["parentCollectionId"]);
  },

  async down(queryInterface) {
    await queryInterface.removeIndex("collections", ["parentCollectionId"]);
    await queryInterface.removeColumn("collections", "parentCollectionId");
  },
};
