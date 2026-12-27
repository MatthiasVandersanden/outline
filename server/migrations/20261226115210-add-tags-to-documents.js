"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("documents", "tags", {
      type: Sequelize.ARRAY(Sequelize.STRING),
      allowNull: false,
      defaultValue: [],
    });
    await queryInterface.addIndex("documents", ["tags"], {
      name: "documents_tags",
      using: "gin",
    });
  },

  async down(queryInterface) {
    await queryInterface.removeIndex("documents", "documents_tags");
    await queryInterface.removeColumn("documents", "tags");
  },
};
