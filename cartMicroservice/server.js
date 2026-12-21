import express from "express";
import dotenv from "dotenv"
import cors from "cors"
import cartRoute from "./routes/cartRoute.js"
import errorHandler from "./middleware/errorHandler.js";
import notFoundHandler from "./middleware/notFoundHandler.js";
import { order_consumer } from "./controllers/cartController.js";

const app = express();
app.use(express.json());
app.use(cors({ origin: "*" }));
dotenv.config();


app.get("/", (req, res) => {
    res.status(200).send("CART MICROSERVICE RUNNING SUCCESFULLY");
})

app.use("/api/cart", cartRoute);


// Error handler
app.use(notFoundHandler);
app.use(errorHandler);

const PORT = process.env.PORT
app.listen(PORT, async () => {
    console.log(`server running on PORT ${PORT}`);
    await order_consumer();
})