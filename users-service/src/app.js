import express from "express";
import userRoutes from "./modules/users/user.routes.js";
import { authenticate } from "./middlewares/auth/auth.middleware.js";

import client from "prom-client";

const app = express();

/*
=================================
PROMETHEUS
=================================
*/

const register = new client.Registry();

client.collectDefaultMetrics({
    register
});

const httpRequestDuration = new client.Histogram({
    name: "users_http_request_duration_seconds",
    help: "Duracion de requests HTTP del servicio users",
    labelNames: ["method", "route", "status"],
    buckets: [0.1, 0.5, 1, 2, 5]
});

register.registerMetric(httpRequestDuration);

app.use((req, res, next) => {

    const end = httpRequestDuration.startTimer();

    res.on("finish", () => {

        end({
            method: req.method,
            route: req.route?.path || req.path,
            status: res.statusCode
        });

    });

    next();
});

app.get("/metrics", async (req, res) => {

    res.set("Content-Type", register.contentType);

    res.end(await register.metrics());

});

/*
=================================
FIN PROMETHEUS
=================================
*/

app.use(express.json({ limit: "20mb" }));
app.use(express.urlencoded({ extended: true, limit: "20mb" }));

app.get("/", (req, res) => {
    return res.status(200).json({
        status: "success",
        message: "Users service is running"
    });
});

app.use("/users", authenticate, userRoutes);

app.use((err, req, res, next) => {

    const status = err.status || 500;
    const message = err.message || "Internal server error";

    return res.status(status).json({
        status: "error",
        message,
        ...(process.env.NODE_ENV === "development" && {
            stack: err.stack
        })
    });

});

export default app;