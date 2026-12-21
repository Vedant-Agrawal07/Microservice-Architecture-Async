import client from "../db/redisConnect.js";
import expressAsyncHandler from "express-async-handler"
import axios from "axios"
import { getChannel } from "../rabbitMq/rabbitMq.js";

const order_consumer = async () => {
    const channel = await getChannel();
    if (!channel) return;
    const queue = "order_created";
    await channel.assertQueue(queue, { durable: true });
    channel.consume(queue, async (msg) => {
        const { order_created, userId } = JSON.parse(msg.content.toString());
        if (order_created && userId) {
            await clearCartByUserId(userId);
        }
        //    console.log('Received order:', data);


        channel.ack(msg);
    })
}

const clearCartByUserId = async (userId) => {
    return await client.del(userId.toString());
}

const productDataFetch = (async (productIdList) => {
    try {
        const response = await axios.get(`${process.env.PRODUCT_BACKEND_URL}/api/product/productList`, {
            params: { productIdArr: productIdList.join(",") },
        })
        return (response.data.productDataArr);
    } catch (error) {
        console.error(error.response?.data || error.message);
        throw error;
    }
})

const updatedCartReturn = async (payload, res, next) => {
    const newCart = await client.hGetAll(payload);
    if (!newCart?.products) {
        return res.status(200).send({ products: [] });
    }
    const cartProductArr = JSON.parse(newCart.products);
    if (cartProductArr.length === 0) {
        return res.status(200).send({ products: [] });
    }
    let productIdArr = [];
    cartProductArr.forEach(product => (
        productIdArr.push(product.productId)
    ))
    let productDataArr = await productDataFetch(productIdArr);

    productDataArr = productDataArr.map(productData => {
        const cartProduct = cartProductArr.find(cartProductData => cartProductData.productId.toString() === productData._id.toString());
        return ({
            ...productData,
            quantity: cartProduct.quantity,
            deliveryOptionId: cartProduct.deliveryOptionId
        })
    })
    let cart_final = { products: productDataArr };

    if (cart_final) {
        res.status(201).send(cart_final);
    } else {
        const err = new Error("UNABLE TO ADD TO CART");
        err.status = 401;
        return next(err);
    }
}

const fetchCart = expressAsyncHandler(async (req, res, next) => {
    const payload = (req.user).toString();

    try {
        await updatedCartReturn(payload, res, next);
    } catch (error) {
        throw new Error("server error");
    }
});

const addToCart = expressAsyncHandler(async (req, res, next) => {
    const { productId, quantity } = req.body;
    const qty = Number(quantity);
    if (!productId || !Number.isFinite(qty) || qty <= 0) {
        const err = new Error("Valid productId and quantity are required");
        err.status = 400;
        return next(err);
    }
    const payload = (req.user).toString();

    // check for existing cart
    const existingCart = await client.hGetAll(payload);

    if (Object.keys(existingCart).length > 0 && existingCart.products) {

        let productArr = JSON.parse(existingCart.products);

        // check if thsi product is already in the cart or not
        let existingProduct = productArr.find((product) => (product.productId.toString() === productId.toString()));

        if (existingProduct) {
            existingProduct.quantity = Number(existingProduct.quantity) + qty;;
            await client.hSet(payload, { products: JSON.stringify(productArr) });
        }

        // product doesnt exist in the cart
        else {

            let newProduct = {
                productId: productId,
                quantity: qty,
                deliveryOptionId: "1"
            }

            productArr.push(newProduct);

            await client.hSet(payload, { products: JSON.stringify(productArr) });
        }

    }
    // else create a new cart
    else {
        // fetch product data from product id


        let productArr = [{ productId: productId, quantity: qty, deliveryOptionId: "1" }];

        let redisProductArr = JSON.stringify(productArr);

        await client.hSet(payload, { products: redisProductArr });
    }
    await updatedCartReturn(payload, res, next);

})

const deleteCart = expressAsyncHandler(async (req, res, next) => {
    const payload = (req.user).toString();
    const deletedCart = await client.del(payload);
    if (deletedCart) {
        res.status(200).send("CART DELETED");
    } else {
        const err = new Error("Unable to delete cart");
        err.status = 400;
        return next(err);
    }
})

const removeProductFromCart = expressAsyncHandler(async (req, res, next) => {
    const { productId } = req.body;
    const payload = (req.user).toString();
    const existingCart = await client.hGetAll(payload);
    if (!existingCart?.products) {
        return res.status(200).send({ products: [] });
    }
    try {
        let productArr = JSON.parse(existingCart.products);

        let updatedProductArr = productArr.filter((product) => (product.productId.toString() != productId.toString()));

        let redisProductArr = JSON.stringify(updatedProductArr);

        await client.hSet(payload, { products: redisProductArr });

        await updatedCartReturn(payload, res, next);

    } catch (error) {
        res.status(401).send("UNABLE TO REMOVE PRODUCT")
    }
})

const updateQuantity = expressAsyncHandler(async (req, res, next) => {

    const { productId, quantity } = req.body;
    const qty = Number(quantity);
    if (!productId || !Number.isFinite(qty) || qty <= 0) {
        const err = new Error("Valid productId and quantity are required");
        err.status = 400;
        return next(err);
    }
    const payload = (req.user).toString();

    const existingCart = await client.hGetAll(payload);
    if (!existingCart?.products) {
        const err = new Error("Cart not found");
        err.status = 404;
        return next(err);
    }
    try {
        let productArr = JSON.parse(existingCart.products);

        let existingProduct = productArr.find((product) => (product.productId.toString() === productId.toString()));
        if (!existingProduct) {
            const err = new Error("Product not found in cart");
            err.status = 404;
            return next(err);
        }
        existingProduct.quantity = qty;

        let redisProductArr = JSON.stringify(productArr);

        await client.hSet(payload, { products: redisProductArr });

        await updatedCartReturn(payload, res, next);

    } catch (error) {
        res.status(401).send("UNABLE TO UPDATE PRODUCT QUANTITY")
    }
})

const updateDelivery = expressAsyncHandler(async (req, res, next) => {
    const { productId, optionId } = req.body;
    if (!productId || !optionId) {
        const err = new Error("productId and optionId are required");
        err.status = 400;
        return next(err);
    }
    const payload = (req.user).toString();

    const existingCart = await client.hGetAll(payload);
    if (!existingCart?.products) {
        const err = new Error("Cart not found");
        err.status = 404;
        return next(err);
    }
    try {
        let productArr = JSON.parse(existingCart.products);

        let existingProduct = productArr.find((product) => (product.productId.toString() === productId.toString()));
        if (!existingProduct) {
            const err = new Error("Product not found in cart");
            err.status = 404;
            return next(err);
        }
        existingProduct.deliveryOptionId = optionId;

        let redisProductArr = JSON.stringify(productArr);

        await client.hSet(payload, { products: redisProductArr });

        await updatedCartReturn(payload, res, next);

    } catch (error) {
        res.status(401).send("UNABLE TO UPDATE PRODUCT DELIVERY OPTION ID")
    }
})

export { fetchCart, addToCart, removeProductFromCart, deleteCart, updateDelivery, updateQuantity, order_consumer };