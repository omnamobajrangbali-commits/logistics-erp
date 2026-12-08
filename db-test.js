
require("dotenv").config();

const { Pool } = require("pg");

const pool = new Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD
});

async function testDatabase() {
    try {
        const result = await pool.query(
            "SELECT current_database(), version();"
        );

        console.log("DATABASE CONNECTED SUCCESSFULLY!");
        console.log("Database:", result.rows[0].current_database);
        console.log("PostgreSQL:", result.rows[0].version);

    } catch (error) {
        console.error("DATABASE CONNECTION FAILED:");
        console.error(error.message);

    } finally {
        await pool.end();
    }
}

testDatabase();
