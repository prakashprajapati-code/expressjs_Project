const { where, uuidv4  } = require("sequelize");
const models = require("../models/index.js");
const { userCache, productCache } = require("../cache/cache");

const { Usertest, Posttest, coures, students, Author, Book } = models;

// ── Cache Keys ───────────────────────────────────────────────────────────────
const KEYS = {
  ALL_USERS:   "all-users",
  ALL_AUTHORS: "all-authors",
  user: (id)   => `user:${id}`,
};

async function getalluser(req, res) {
  // 1. Cache check
  const cached = await userCache.getKey(KEYS.ALL_USERS);
  if (cached) return cached;                        // CACHE HIT

  // 2. DB fetch
  const response = await Usertest.findAll();

  // 3. Store in cache
  await userCache.setKey(KEYS.ALL_USERS, response);

  return response;
}

async function getuserid(req, res) {
  const id = req.body.id;
  const cacheKey = KEYS.user(id);

  // 1. Cache check
  const cached = await userCache.getKey(cacheKey);
  if (cached) return cached;                        // CACHE HIT

  // 2. DB fetch
  const resposense = await Usertest.findOne({
    where: { id },
    include: [{ model: Posttest, as: "posts" }],
  });

  // 3. Store in cache (only cache if found)
  if (resposense) await userCache.setKey(cacheKey, resposense);

  return resposense;
}

async function getallauthor(req, res) {
  // 1. Cache check
  const cached = await productCache.getKey(KEYS.ALL_AUTHORS);
  if (cached) return cached;                        // CACHE HIT

  // 2. DB fetch
  const response = await Author.findAll({
    include: [{ model: Book, as: "books" }],
  });

  // 3. Store in cache
  await productCache.setKey(KEYS.ALL_AUTHORS, response);

  return response;
}

async function addbook(req, res) {
  const response = await Book.create({
    id: uuidv4,
    title: req.body.title,
  });

  // Invalidate author list — books are nested under authors
  await productCache.deleteKey(KEYS.ALL_AUTHORS);

  return response;
}

async function addauthor(req, res) {
  const response = await Author.create({
    id: uuidv4,
    name: req.body.name,
    email: req.body.email,
  });

  // Invalidate author list so next GET fetches fresh data
  await productCache.deleteKey(KEYS.ALL_AUTHORS);

  return response;
}

module.exports = { getalluser, getuserid, getallauthor, addbook, addauthor, KEYS };

