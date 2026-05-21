const models = require("../models/index.js");

const { Posttest } = models;

async function getallpost(req, res) {
  let response = await Posttest.findAll();
  return response;
}


module.exports = {getallpost}