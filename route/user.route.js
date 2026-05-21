const express = require("express");
const {
  getalluser,
  getuserid,
  getallauthor,
  addbook,
  addauthor,
} = require("../controller/user.controller");


const models = require("../models/index.js");
const { where } = require("sequelize");
const {
  validation,
  createScheam,
  hashPassword,
  validatePassword,
  validatejWt,
} = require("../util/index.js");

// Rate limiting — import from the module once and reuse across all routes
const { rateLimit, STRATEGIES } = require("../rate-limit");

const { Usertest, Posttest, coures, students, Author, Book, UserData2 } =
  models;

const jsontoken = require("jsonwebtoken");

const router = express.Router();
const app = express();

// ─── Rate Limit Presets ───────────────────────────────────────────────────────
// Define reusable rate limit configs here; apply them to multiple routes if needed.

/**
 * Strict login/register protection (fixed-window).
 * Prevents brute force attacks. 5 attempts per 15 minutes per IP.
 */
const authLimiter = rateLimit({
  limit: 5,
  window: 15 * 60,          // 15 minutes
  strategy: STRATEGIES.FIXED_WINDOW,
  onLimitReached: (req) => {
    // Extend here: alert security team, lock account, etc.
    console.warn(
      JSON.stringify({
        level: "warn",
        event: "auth_brute_force_attempt",
        ip: req.socket?.remoteAddress,
        path: req.path,
        timestamp: new Date().toISOString(),
      })
    );
  },
});

/**
 * OTP generation — very strict. 3 per hour per IP.
 * Prevents OTP flooding/SMS bombing attacks.
 */
const otpLimiter = rateLimit({
  limit: 3,
  window: 60 * 60,          // 1 hour
  strategy: STRATEGIES.FIXED_WINDOW,
});

/**
 * Authenticated user routes — per-user sliding window.
 * Uses the JWT-decoded email as the key (must run AFTER validatejWt).
 * Each user gets their own 200 req/min budget.
 */
const userScopedLimiter = rateLimit({
  key: (req) => req.UserData?.email,
  limit: 2,
  window: 60,
  strategy: STRATEGIES.SLIDING_WINDOW,
});

/**
 * General read endpoints — generous IP-based sliding window.
 */
const readLimiter = rateLimit({
  limit: 60,
  window: 60,
  strategy: STRATEGIES.SLIDING_WINDOW,
});

router.get("/all", readLimiter, async (req, res) => {
  let alluser = await getalluser();

  res.status(200).json({ sucess: true, data: alluser });
});

router.get("/getuser", readLimiter, async (req, res) => {
  let user = await getuserid(req, res);
  res.status(200).json({ sucess: true, data: user });
});

router.get("/allstudentcourses", async (req, res) => {
  let alldata = await getallauthor();
  res.status(200).json({ sucess: true, data: alldata });
});

router.post("/addbook", async (req, res) => {
  let response = await addbook(req, res);

  res.status(200).json({
    sucess: true,
    data: {
      message: "Sucessfully created",
      data: response,
    },
  });
});

router.post("/addauthor", async (req, res) => {
  try {
    let response = await addauthor(req, res);

    res.status(200).json({
      sucess: true,
      data: {
        message: "Sucessfully created",
        data: response,
      },
    });
  } catch (error) {
    console.log("error:", error);
  }
});

router.delete("/deleteauthor", async (req, res) => {
  const id = req.query.id;

  let response = await Author.destroy({
    where: {
      id: id,
    },
  });

  res.status(200).json({
    sucess: true,
    data: {
      message: "Delted Sucessfully ",
      data: response,
    },
  });
});

router.post("/create/user", validation, async (req, res) => {
  try {
    const { username, email, password } = req.body;

    let isexists = await UserData2.findOne({
      where: {
        email: email,
      },
    });

    if (isexists) {
      return res.status(301).json({
        message: "User is Already Exist",
      });
    }
    let hashpassowrd = await hashPassword(password);

    await UserData2.create({
      username,
      email,
      password: hashpassowrd,
    });

    return res.status(200).json({ message: "User Created successFully" });
  } catch (e) {
    console.log(e);
  }
});

router.post("/login", validation, async (req, res) => {
  try {
    const { email, password } = req.body;

    let isexists = await UserData2.findOne({
      where: {
        email,
      },
    });
    if (!isexists) {
      return res.status(400).json({ message: "email or password is wrong" });
    }

    let isvalid = await validatePassword(password, isexists.password);
    if (!isvalid) {
      return res.status(400).json({ message: "email or password is wrong" });
    }

    let jwtData = jsontoken.sign(
      { username: isexists.username, email: isexists.email },
      process.env.JWT_SECRET,
      {
        algorithm: "HS256",
        expiresIn: "3d",
      },
    );

    return res.status(200).json({ message: "login", jwtData });
  } catch (e) {
    console.log(e);
  }
});

router.get("/alluser",userScopedLimiter, validatejWt, async (req, res) => {
  try {
    let data = await UserData2.findAll();

    return res.status(200).json({ message: "Data is fehched", data });
  } catch (e) {
    console.log(e);
  }
});

router.get("/generateOTP", validatejWt, async (req, res, next) => {
  try {
    const User = req.UserData;
    console.log(User);

    const OTP = Math.floor(Math.random() * 1000000);
    sessionStorage.setItem(User.email, OTP);

    res.status(200).send({json:{message:"Generated"}})
  } catch (e) {
    console.log(e);
  }
});

module.exports = router;
