const { request } = require("express");
const joi = require("joi");
const bcryptjs = require("bcryptjs");
const jsontoken = require("jsonwebtoken");

const createScheam = joi.object({
  username: joi.string().min(3).max(30).required(),
  email: joi.string().email().required(),
  password: joi.string().min(4).max(10).required(),
});

const userloginSchema = joi.object({
  email: joi.string().email().required(),
  password: joi.string().required(),
});

const uservalidtion = {
  "/create/user": {
    schema: createScheam,
  },
  "/login": {
    schema: userloginSchema,
  },
};

function validation(req, res, next) {
  try {
    let urlpath = req.path;
    let valid = uservalidtion[urlpath].schema.validate(req.body);
    if (valid.error) {
      return res.status(400).json(valid.error.message);
    }
    next();
  } catch (e) {
    console.log(e);
  }
}

async function hashPassword(password) {
  try {
    return await bcryptjs.hash(password, 10);
  } catch (e) {
    console.log(e);
  }
}

async function validatePassword(password, hash) {
  try {
    return await bcryptjs.compare(password, hash);
  } catch (e) {
    console.log(e);
  }
}

async function validatejWt(req, res, next) {
  try {
    const token = req.headers.authorization.split("Bearer")[1].trim();

    let isvalid = await jsontoken.verify(token, process.env.JWT_SECRET, {
      algorithm: "HS256",
    });

    if (isvalid) {
      req.UserData = isvalid
      next();

    }
  } catch (e) {
    console.log(e);
    return res.status(400).json("Token is invalid");
  }
}




module.exports = {
  createScheam,
  validation,
  hashPassword,
  userloginSchema,
  validatePassword,
  validatejWt,
};
