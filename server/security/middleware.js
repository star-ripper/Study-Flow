const helmet = require("helmet");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const mongoSanitize = require("express-mongo-sanitize");
const { z } = require("zod");

const createCorsMiddleware = () => {
  const allowedOrigin = (process.env.CLIENT_ORIGIN || "http://localhost:5173").trim();
  if (allowedOrigin === "*") {
    throw new Error("CLIENT_ORIGIN cannot be a wildcard '*'. Specify an explicit frontend origin.");
  }
  return cors({
    origin: (origin, callback) => {
      if (!origin || origin === allowedOrigin) {
        callback(null, true);
        return;
      }
      callback(Object.assign(new Error("Origin not allowed by CORS policy."), { statusCode: 403 }));
    },
    credentials: true
  });
};

const createHelmetMiddleware = () => helmet({
  crossOriginResourcePolicy: { policy: "same-site" }
});

const createMongoSanitizeMiddleware = () => mongoSanitize({
  allowDots: false
});

const createAuthRateLimiter = () => rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_LIMIT_MAX) || 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({
      error: "Too many authentication attempts. Please try again later."
    });
  }
});

const validateRequest = (schemas) => (req, res, next) => {
  try {
    if (schemas.params) {
      const parsed = schemas.params.safeParse(req.params);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid route parameters." });
      }
      req.params = parsed.data;
    }
    if (schemas.query) {
      const parsed = schemas.query.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid query parameters." });
      }
      req.query = parsed.data;
    }
    if (schemas.body) {
      const parsed = schemas.body.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || "Submitted information is invalid." });
      }
      req.body = parsed.data;
    }
    next();
  } catch (error) {
    next(error);
  }
};

const objectIdString = z.string().regex(/^[a-fA-F0-9]{24}$/, "Invalid resource identifier.");

const authSchemas = {
  register: z.object({
    name: z.string({ required_error: "Name must be between 2 and 80 characters." })
      .trim()
      .min(2, "Name must be between 2 and 80 characters.")
      .max(80, "Name must be between 2 and 80 characters."),
    email: z.string({ required_error: "Enter a valid email address." })
      .trim()
      .toLowerCase()
      .max(254, "Enter a valid email address.")
      .email("Enter a valid email address."),
    password: z.string({ required_error: "Password must be between 8 and 72 characters." })
      .min(8, "Password must be between 8 and 72 characters.")
      .max(72, "Password must be between 8 and 72 characters."),
    confirmation: z.string().optional()
  }),
  login: z.object({
    email: z.string({ required_error: "Enter a valid email address." })
      .trim()
      .toLowerCase()
      .max(254, "Enter a valid email address.")
      .email("Enter a valid email address."),
    password: z.string({ required_error: "Password is required." })
      .min(1, "Password is required.")
      .max(72, "Password must be 72 characters or fewer.")
  })
};

const subjectSchemas = {
  create: z.object({
    name: z.string({ required_error: "Subject name must be between 2 and 100 characters." })
      .trim()
      .min(2, "Subject name must be between 2 and 100 characters.")
      .max(100, "Subject name must be between 2 and 100 characters."),
    topics: z.array(
      z.string().trim().max(100, "Add up to 30 topics, each 100 characters or fewer.")
    ).max(30, "Add up to 30 topics, each 100 characters or fewer.").optional().default([])
  }),
  idParam: z.object({
    id: z.coerce.number().int("Invalid subject identifier.").positive("Invalid subject identifier.")
  })
};

const rejectSchema = z.object({
  reason: z.string({ required_error: "Provide a rejection reason between 5 and 500 characters." })
    .trim()
    .min(5, "Provide a rejection reason between 5 and 500 characters.")
    .max(500, "Provide a rejection reason between 5 and 500 characters.")
});

const createGlobalSafeErrorHandler = ({ uploadTypeError, multer }) => (error, req, res, next) => {
  console.error(error);
  if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
    return res.status(400).json({ error: "Malformed JSON request payload." });
  }
  if (error instanceof multer.MulterError) {
    const message = error.code === "LIMIT_FILE_SIZE" ? "Files must be 20 MB or smaller." : "Upload one file at a time.";
    return res.status(400).json({ error: message });
  }
  if (error.message === uploadTypeError) {
    return res.status(400).json({ error: uploadTypeError });
  }
  if (error.code === 11000) {
    return res.status(409).json({ error: "A record with this unique value already exists." });
  }
  if (error.name === "ValidationError" || error.name === "CastError") {
    return res.status(400).json({ error: "Submitted information is invalid." });
  }
  if (error.statusCode && error.statusCode < 500) {
    return res.status(error.statusCode).json({ error: error.message });
  }
  res.status(500).json({ error: "An unexpected server error occurred." });
};

module.exports = {
  createCorsMiddleware,
  createHelmetMiddleware,
  createMongoSanitizeMiddleware,
  createAuthRateLimiter,
  validateRequest,
  objectIdString,
  authSchemas,
  subjectSchemas,
  rejectSchema,
  createGlobalSafeErrorHandler
};
