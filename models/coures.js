"use strict";
const { Model } = require("sequelize");
module.exports = (sequelize, DataTypes) => {
  class coures extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      coures.belongsToMany(models.students, {
        through: "student_courses",
        as: "enrolledStudents",
        foreignKey: "courseId",
      });
    }
  }
  coures.init(
    {
      name: DataTypes.STRING,
    },
    {
      sequelize,
      tableName: "coures",
      timestamps: true,
      underscored: true,
    },
  );
  return coures;
};
