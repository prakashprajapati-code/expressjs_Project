"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.bulkInsert("Authors", [
      {
        id: 1,
        name: "Author1",
        email: "a1@mail.com",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 2,
        name: "Author2",
        email: "a2@mail.com",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    await queryInterface.bulkInsert("Books", [
      { id: 1, title: "Book1", createdAt: new Date(), updatedAt: new Date() },
      { id: 2, title: "Book2", createdAt: new Date(), updatedAt: new Date() },
    ]);

    await queryInterface.bulkInsert("author_books", [
      {
        authorId: 1,
        bookId: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        authorId: 1,
        bookId: 2,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        authorId: 2,
        bookId: 2,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.bulkDelete("author_books", null, {});
    await queryInterface.bulkDelete("Books", null, {});
    await queryInterface.bulkDelete("Authors", null, {});
  },
};
