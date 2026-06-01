
// require("dotenv/config");
// require("./db/dbconnection");
// // db/redis.js now exports the singleton client; requiring it initializes the connection
// require('./db/redis');

// const express = require("express");

// const userRoute = require("./route/user.route")

// const fs = require('fs')
// const {serveStatic} = require('./fun.js')




// const app = express();
// const PORT = 3000 || process.env.PORT;

// app.use(express.json());
// app.get("/", (req, res) => {
//   res.send("Hello Welcome to Express JS");
// });


// // export const serveStatic = async (c) => {
// //   const html = fs.readFileSync('index.html').toString();
 
// //   return c.body(html, 200);
// // };





// app.use(express.static("public"));

// app.use("/api/user", userRoute);
// app.use("/api/post", require("./route/post.route"));



// // app.post("/api/user", checkData, (req, res) => {
// //   const userData = req.body;
// //   console.log(userData);
// //   res.status(200).json({ sucess: true, data: userData });
// // });

// // app.post("/api/add/fruit", checkData, (req, res) => {
// //   // add new fruit in db
// //   const Data = req.body;

// //   console.log(Data);

// //   let name = Data.name.toLowerCase();

// //   if (!name)
// //     return res.status(400).json({ sucess: false, message: "Enter Vaild Data" });

// //   let Exists = db.find((a) => a == name);

// //   if (Exists)
// //     return res
// //       .status(400)
// //       .json({ sucess: false, message: "Fruits is already Exists" })
// //       .json({ sucess: false, message: "Fruits is already Exists" });

// //   db.push(name);

// //   res.status(200).json({
// //     sucess: true,
// //     message: "Fruit is addded sucessfully",
// //     data: db,
// //   });
// // });

// // app.get("/api/fruit", (req, res) => {
// //   res.status(200).json({
// //     sucess: true,
// //     message: "Data sucessFully Fetched!",
// //     data: db,
// //   });
// // });

// // app.delete("/api/fruits/:name", (req, res) => {
// //   const name = req.params.name.toLowerCase();

// //   db = db.find((d) => d == name && db.filter((b) => b !== name));
// //   if(!db) return res.status(400).json({ sucess: false, message: "Fruit is not Exists" });

// //   res.status(200).json({
// //     sucess: true,
// //     message: "Sucessfully Deleted Data!",
// //     data: db,
// //   });
// // });




// app.listen(PORT, () => {
//   try {
//     console.log(`Server is listing:${PORT}`);
//   } catch (err) {
//     console.log(err);
//   }
// });


const http =  require('http')

 console.log(http.createServer)

const server =  http.createServer((req,res) => 
{




})



server.listen(3000,()=>
{
  console.log("server is ruhnin")
})
