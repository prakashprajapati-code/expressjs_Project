
const sequelize = require('../models/index.js');

(async function DbConnction (){
  try {
    let res= await sequelize.sequelize.authenticate();

    console.log("Database Connected Sucessfully!");
  } catch (error) {
    console.log("Error in Database Connection", error);
  }
})();

