import amqp from 'amqplib';

const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://localhost:5672';

let connection = null;
let channel = null;

export async function getChannel() {
    if (channel) return channel;

    try {
        connection = await amqp.connect(RABBITMQ_URL);

        connection.on('error', (err) => {
            console.error('RabbitMQ connection error:', err.message);
        });

        connection.on('close', () => {
            console.warn('RabbitMQ connection closed. Reconnecting in 5s...');
            connection = null;
            channel = null;
            setTimeout(getChannel, 5000);
        });

        channel = await connection.createChannel();
        console.log('Connected to RabbitMQ');
        return channel;
    } catch (error) {
        console.error('Failed to connect to RabbitMQ:', error.message);
        setTimeout(getChannel, 5000);
    }
}