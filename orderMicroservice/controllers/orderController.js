import { prisma } from "../db/prisma.js"
import expressAsyncHandler from "express-async-handler";
import axios from "axios"
import { getChannel } from "../rabbitMq/rabbitMq.js";

const publishOrder = async (order_data) => {
    const channel = await getChannel();
    if (!channel) return;
    const queue = "order_created";
    await channel.assertQueue(queue, { durable: true });
    channel.sendToQueue(queue, Buffer.from(JSON.stringify({ order_created: true, userId: order_data.userId })), { persistent: true })
}

const fetchCartDetails = async (payload, req) => {
    try {
        const response = await axios.get(`${process.env.CART_BACKEND_URL}/api/cart`, {
            headers: {
                Authorization: req.headers.authorization
            }
        })
        return (response.data);
    } catch (error) {
        console.error(error.response?.data || error.message);
        throw error;
    }
}

const fetchOrders = expressAsyncHandler(async (req, res, next) => {
    const payload = req.user;

    const user_orders_arr = await prisma.order.findMany({
        where: {
            userId: payload.toString()
        },
        orderBy: {
            orderDate: 'desc',
        },
    });

    if (user_orders_arr.length > 0) {
        res.status(200).send(user_orders_arr);
    } else {
        res.status(400).send("unable to fetch orders")
    }


})

/*
schema of orders ->
userId
totalCost
orderDate
products field in schema

products -> array of objects
    products array object fields->

    productId ->object
        productId object fields->
            image
            name
            rating
            price
            keywords

    quantity
    deliveryDate


*/
const addOrder = expressAsyncHandler(async (req, res, next) => {
    const { delivery_dates_arr } = req.body;
    if (!Array.isArray(delivery_dates_arr)) {
        const err = new Error("delivery_dates_arr must be an array");
        err.status = 400;
        return next(err);
    }
    const payload = req.user;
    const cart = await fetchCartDetails(payload, req);
    if (!cart?.products || cart.products.length === 0) {
        const err = new Error("Cart is empty");
        err.status = 400;
        return next(err);
    }
    if (delivery_dates_arr.length < cart.products.length) {
        const err = new Error("delivery_dates_arr length does not match cart items");
        err.status = 400;
        return next(err);
    }
    let totalCost = 0;
    let orderDate = new Date();
    let productsArr = cart.products.map((cart_data, index) => {
        const productId = cart_data._id;
        totalCost += Number(cart_data.price) * Number(cart_data.quantity);
        return {
            productId: {
                id: productId,
                image: cart_data.image,
                name: cart_data.name,
                rating: cart_data.rating,
                price: cart_data.price,
                keywords: cart_data.keywords,
            },
            quantity: cart_data.quantity,
            deliveryDate: delivery_dates_arr[index]
        }
    })

    const final_data = {
        userId: payload.toString(),
        totalCost: totalCost,
        orderDate: orderDate,
        products: productsArr,
    }
    const newOrder = await prisma.order.create({
        data: final_data
    })
    if (newOrder) {
        try {
            // const response = await axios.delete(`${process.env.CART_BACKEND_URL}/api/cart/delete`, {
            //     headers: {
            //         Authorization: req.headers.authorization
            //     }
            // })
            await publishOrder(final_data);
            // return (response.data);
        } catch (error) {
            console.error(error.response?.data || error.message);
        }
        res.status(201).send(newOrder);
    } else {
        res.status(400).send("UNABLE TO CREATE ADD ORDER")
    }

})

export { fetchOrders, addOrder };