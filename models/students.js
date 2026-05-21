"use strict";
const { Model } = require("sequelize");
module.exports = (sequelize, DataTypes) => {
  class students extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      students.belongsToMany(models.coures, {
        through: "student_courses",
        as: "enrolledCourses",
        foreignKey: "studentId",
      });
    }
  }
  students.init(
    {
      name: DataTypes.STRING,
      email: DataTypes.STRING,
      address: DataTypes.STRING,
      division: DataTypes.STRING,
    },
    {
      sequelize,
      tableName: "students",
      timestamps: true,
      underscored: true,
    },
  );
  return students;
};
