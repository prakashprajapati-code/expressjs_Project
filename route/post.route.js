const express = require("express");
const { getallpost } = require("../controller/post.controller");

const router = express.Router();

router.get("/allpost", async (req, res) => {
  let allpost = await getallpost();

  res.status(200).json({ sucess: true, data: allpost });
});

module.exports = router;
