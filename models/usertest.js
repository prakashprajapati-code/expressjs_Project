'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class Usertest extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
  
      Usertest.hasMany(models.Posttest,{
        foreignKey:'userId',
        as:'posts',
        onDelete:'cascade',
        onUpdate:'cascade'
      })
    }
  }
  Usertest.init({
    name: DataTypes.STRING,
    email: DataTypes.STRING
  }, {
    sequelize,
    modelName: 'Usertest',
  });
  return Usertest;
};