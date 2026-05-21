"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("student_courses", {
      studentId: {
        type: Sequelize.INTEGER,
        references: {
          model: "students",
          key: "id",
        },
        onUpdate:"CASCADE",
        onDelete:"CASCADE",
      },
      courseId :{
           type: Sequelize.INTEGER,
        references: {
          model: "coures",
          key: "id",
        },
        onUpdate:"CASCADE",
        onDelete:"CASCADE",
      }
    });
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.dropTable("student_courses");
  },
};
