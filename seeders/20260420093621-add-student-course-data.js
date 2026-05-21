"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.bulkInsert("students", [
      {
        id: 1,
        name: "Prakash",
        email: "prakash@gmail.com",
        address: "Surat",
        division: "A",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 2,
        name: "Kushal",
        email: "kushal@gmail.com",
        address: "Ahmedabad",
        division: "B",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    // 2️⃣ Insert courses (your table is "coures")
    await queryInterface.bulkInsert("coures", [
      {
        id: 1,
        name: "Math",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 2,
        name: "Science",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);


       // 3️⃣ Insert into join table
    await queryInterface.bulkInsert('student_courses', [
      {
        studentId: 1,
        courseId: 1,
      },
      {
        studentId: 1,
        courseId: 2,
      },
      {
        studentId: 2,
        courseId: 2,
      }
    ]);
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.bulkDelete('student_courses', null, {});
    await queryInterface.bulkDelete('coures', null, {});
    await queryInterface.bulkDelete('students', null, {});
  },
};
