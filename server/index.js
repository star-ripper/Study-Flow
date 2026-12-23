const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const express = require("express");
const cors = require("cors");
const session = require("express-session");
const MongoStore = require("connect-mongo");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const fs = require("fs");
const crypto = require("crypto");
const multer = require("multer");
const ocrProvider = require("./ocr/pix2text.js");
const groqProvider = require("./ai/groq.js");
const pdfTextProvider = require("./ai/pdf-text.js");
const studyPackResponse = require("./ai/study-pack-response.js");

const load = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, "data", name), "utf8"));
const subjects = load("subjects.json");
const materials = load("materials.json");
const questions = load("questions.json");
const uploadsDirectory = path.join(__dirname, "uploads");
fs.mkdirSync(uploadsDirectory, { recursive: true });
const acceptedUploadMimeTypes = {
  ".pdf": ["application/pdf"],
  ".txt": ["text/plain"],
  ".doc": ["application/msword", "application/octet-stream"],
  ".docx": ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/octet-stream"],
  ".ppt": ["application/vnd.ms-powerpoint", "application/octet-stream"],
  ".pptx": ["application/vnd.openxmlformats-officedocument.presentationml.presentation", "application/octet-stream"],
  ".xls": ["application/vnd.ms-excel", "application/octet-stream"],
  ".xlsx": ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/octet-stream"],
  ".png": ["image/png"],
  ".jpg": ["image/jpeg"],
  ".jpeg": ["image/jpeg"],
  ".webp": ["image/webp"]
};
const uploadTypeError = "Upload a PDF, image, Word, PowerPoint, Excel, or text file.";
const ocrSupportedExtensions = new Set([".pdf", ".png", ".jpg", ".jpeg", ".webp"]);
const ocrWorkDirectory = path.join(uploadsDirectory, "ocr-work");
const ocrReviewThreshold = 0.75;
const uploadFile = multer({
  storage: multer.diskStorage({
    destination: uploadsDirectory,
    filename: (req, file, callback) => callback(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`)
  }),
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const acceptedMimeTypes = acceptedUploadMimeTypes[extension];
    const isAccepted = acceptedMimeTypes?.includes(file.mimetype) || false;
    callback(isAccepted ? null : new Error(uploadTypeError), isAccepted);
  }
});

const app = express();
const mongoUrl = process.env.MONGODB_URI;
const sessionSecret = process.env.SESSION_SECRET;
const intermediateGroups = ["Pre-Medical", "Pre-Engineering", "ICS", "I.Com", "FA", "General Science", "Other"];

if (!mongoUrl) {
  throw new Error("MONGODB_URI must be set in the server environment");
}
if (/<(?:db_username|db_password|cluster-host)>/.test(mongoUrl)) {
  throw new Error("Replace the MongoDB Atlas placeholders in server/.env with your Atlas database username, password, and cluster host.");
}
if (!sessionSecret || sessionSecret.length < 32) {
  throw new Error("SESSION_SECRET must contain at least 32 characters");
}

app.set("trust proxy", 1);
app.use(cors({
  origin: process.env.CLIENT_ORIGIN || "http://localhost:5173",
  credentials: true
}));
app.use(express.json({ limit: "1mb" }));
app.use((req, res, next) => {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    req.body = {};
  }
  next();
});
app.use(session({
  name: "studyflow.sid",
  secret: sessionSecret,
  resave: false,
  saveUninitialized: false,
  store: MongoStore.create({ mongoUrl, collectionName: "sessions" }),
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 1000 * 60 * 60 * 24 * 7
  }
}));

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ["user", "admin"], default: "user", required: true }
}, { timestamps: { createdAt: true, updatedAt: false } });

const materialSchema = new mongoose.Schema({
  module: { type: String, enum: ["study-flow", "pakistan-intermediate"], default: "study-flow", required: true },
  legacyId: { type: String, unique: true, sparse: true },
  subjectId: { type: Number, default: null },
  board: { type: String, default: "", trim: true, maxlength: 120 },
  grade: { type: String, enum: ["", "11", "12"], default: "" },
  studyGroup: { type: String, enum: ["", ...intermediateGroups], default: "" },
  subject: { type: String, default: "", trim: true, maxlength: 100 },
  chapter: { type: String, default: "", trim: true, maxlength: 120 },
  topic: { type: String, default: "", trim: true, maxlength: 120 },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  type: { type: String, required: true, enum: ["Notes", "Past Paper", "Slides", "Other"] },
  description: { type: String, required: true, trim: true, maxlength: 2000 },
  resourceUrl: { type: String, default: "" },
  storedFileName: { type: String, default: "" },
  fileName: { type: String, default: "" },
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  legacyUploader: { type: String, default: "" },
  status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending", required: true },
  rejectionReason: { type: String, default: "", maxlength: 500 }
}, { timestamps: true });
materialSchema.index({ module: 1, status: 1 });

const ocrBlockSchema = new mongoose.Schema({
  type: { type: String, required: true, maxlength: 40 },
  text: { type: String, default: "", maxlength: 20000 },
  latex: { type: String, default: "", maxlength: 12000 },
  confidence: { type: Number, min: 0, max: 1, default: null },
  position: [{ type: Number }],
  needsReview: { type: Boolean, default: false }
});

const ocrJobSchema = new mongoose.Schema({
  materialId: { type: mongoose.Schema.Types.ObjectId, ref: "Material", required: true, index: true },
  activeMaterialId: { type: mongoose.Schema.Types.ObjectId, ref: "Material", default: undefined },
  status: { type: String, enum: ["queued", "processing", "needs-review", "completed", "verified", "failed", "stale", "deleting"], default: "queued", required: true },
  provider: { type: String, default: "pix2text-local", required: true },
  requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  title: { type: String, default: "", maxlength: 120 },
  board: { type: String, default: "", maxlength: 120 },
  grade: { type: String, default: "", maxlength: 2 },
  subject: { type: String, default: "", maxlength: 100 },
  chapter: { type: String, default: "", maxlength: 120 },
  topic: { type: String, default: "", maxlength: 120 },
  studyPackStatus: { type: String, enum: ["not-started", "generating", "completed", "failed"], default: "not-started" },
  pageCount: { type: Number, default: 0 },
  error: { type: String, default: "", maxlength: 1500 },
  finishedAt: { type: Date, default: null }
}, { timestamps: true });
ocrJobSchema.index({ activeMaterialId: 1 }, { unique: true, sparse: true });
ocrJobSchema.index({ status: 1, createdAt: 1 });

const ocrPageSchema = new mongoose.Schema({
  jobId: { type: mongoose.Schema.Types.ObjectId, ref: "OcrJob", required: true },
  materialId: { type: mongoose.Schema.Types.ObjectId, ref: "Material", required: true },
  pageNumber: { type: Number, required: true, min: 1 },
  sourceImage: { type: Buffer, required: true },
  imageContentType: { type: String, default: "image/jpeg" },
  extractedText: { type: String, default: "", maxlength: 200000 },
  markdown: { type: String, default: "", maxlength: 200000 },
  confidenceScore: { type: Number, min: 0, max: 1, default: null },
  reviewStatus: { type: String, enum: ["ready", "needs-review", "verified"], default: "needs-review" },
  blocks: [ocrBlockSchema],
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  reviewedAt: { type: Date, default: null }
}, { timestamps: true });
ocrPageSchema.index({ jobId: 1, pageNumber: 1 }, { unique: true });

const learningContentSchema = new mongoose.Schema({
  materialId: { type: mongoose.Schema.Types.ObjectId, ref: "Material", required: true, index: true },
  jobId: { type: mongoose.Schema.Types.ObjectId, ref: "OcrJob", required: true, unique: true },
  title: { type: String, required: true, maxlength: 160 },
  summary: { type: String, required: true, maxlength: 1800 },
  sections: [{
    title: { type: String, required: true, maxlength: 120 },
    content: { type: String, required: true, maxlength: 4000 }
  }],
  keyPoints: [{ type: String, required: true, maxlength: 500 }],
  questions: [{
    question: { type: String, required: true, maxlength: 600 },
    options: [{ type: String, required: true, maxlength: 300 }],
    answerIndex: { type: Number, required: true, min: 0, max: 3 },
    explanation: { type: String, required: true, maxlength: 1200 }
  }],
  model: { type: String, required: true, maxlength: 100 },
  generatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }
}, { timestamps: true });
learningContentSchema.index({ materialId: 1, createdAt: -1 });

const pdfStudyPackSchema = new mongoose.Schema({
  materialId: { type: mongoose.Schema.Types.ObjectId, ref: "Material", required: true },
  materialVersion: { type: Date, required: true },
  status: { type: String, enum: ["generating", "completed", "failed"], required: true },
  error: { type: String, default: "", maxlength: 1500 },
  content: { type: mongoose.Schema.Types.Mixed, default: null },
  model: { type: String, default: "", maxlength: 100 },
  generatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }
}, { timestamps: true });
pdfStudyPackSchema.index({ materialId: 1, materialVersion: 1 }, { unique: true });

const subjectSchema = new mongoose.Schema({
  id: { type: Number, required: true, unique: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  topics: [{
    id: { type: Number, required: true },
    name: { type: String, required: true, trim: true, maxlength: 100 }
  }]
});

const User = mongoose.model("User", userSchema);
const Material = mongoose.model("Material", materialSchema);
const OcrJob = mongoose.model("OcrJob", ocrJobSchema);
const OcrPage = mongoose.model("OcrPage", ocrPageSchema);
const LearningContent = mongoose.model("LearningContent", learningContentSchema);
const PdfStudyPack = mongoose.model("PdfStudyPack", pdfStudyPackSchema);
const Subject = mongoose.model("Subject", subjectSchema);

const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const toPositiveInt = (value, fallback) => {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
};
const findSubject = (id) => subjects.find((subject) => subject.id === Number(id));
const isUploadedPdf = (material) => Boolean(
  material?.storedFileName && path.extname(material.storedFileName).toLowerCase() === ".pdf"
);
const publicUser = (user) => ({
  id: user._id.toString(),
  name: user.name,
  email: user.email,
  role: user.role
});
const materialView = (material, includeOwner = false) => ({
  id: material._id.toString(),
  module: material.module || "study-flow",
  subjectId: material.subjectId,
  board: material.board || "",
  grade: material.grade || "",
  studyGroup: material.studyGroup || "",
  subject: material.subject || "",
  chapter: material.chapter || "",
  topic: material.topic || "",
  title: material.title,
  type: material.type,
  uploader: material.uploadedBy?.name || material.legacyUploader || "Study Flow",
  description: material.description,
  resourceUrl: material.storedFileName ? `/api/materials/${material._id}/file` : material.resourceUrl || "",
  fileName: material.fileName || "",
  canGenerateTextStudyPack: isUploadedPdf(material),
  status: material.status,
  rejectionReason: material.rejectionReason || "",
  subjectName: material.module === "pakistan-intermediate"
    ? material.subject
    : findSubject(material.subjectId)?.name || "Unknown subject",
  ...(includeOwner && material.uploadedBy ? {
    owner: {
      name: material.uploadedBy.name,
      email: material.uploadedBy.email
    }
  } : {})
});

const learningContentView = (content, material, sourceType = "ocr") => {
  const generated = content.content || content;
  return {
    id: content._id.toString(),
    materialId: content.materialId.toString(),
    sourceType,
    title: generated.title,
    summary: generated.summary,
    sections: generated.sections,
    keyPoints: generated.keyPoints,
    questions: studyPackResponse.publicQuestions(generated.questions),
    createdAt: content.createdAt,
    material: material ? {
      title: material.title,
      board: material.board,
      grade: material.grade,
      subject: material.subject,
      chapter: material.chapter,
      topic: material.topic
    } : undefined
  };
};

const requestError = (message, statusCode) => Object.assign(new Error(message), { statusCode });

const claimPdfStudyPack = async (material, user) => {
  const source = { materialId: material._id, materialVersion: material.updatedAt };
  const existing = await PdfStudyPack.findOne(source);
  if (existing?.status === "completed") return { pack: existing, isExisting: true };
  if (existing?.status === "generating") {
    throw requestError("Study content for this PDF is already being generated. Refresh shortly.", 409);
  }
  if (existing?.status === "failed") {
    const claimed = await PdfStudyPack.findOneAndUpdate(
      { _id: existing._id, status: "failed" },
      { $set: { status: "generating", error: "", generatedBy: user._id } },
      { new: true }
    );
    if (!claimed) {
      throw requestError("Study content for this PDF is already being generated. Refresh shortly.", 409);
    }
    return { pack: claimed, isExisting: false };
  }

  try {
    const pack = await PdfStudyPack.create({
      ...source,
      status: "generating",
      generatedBy: user._id
    });
    return { pack, isExisting: false };
  } catch (error) {
    if (error.code !== 11000) throw error;
    const latest = await PdfStudyPack.findOne(source);
    if (latest?.status === "completed") return { pack: latest, isExisting: true };
    throw requestError("Study content for this PDF is already being generated. Refresh shortly.", 409);
  }
};

const generatePdfStudyPack = async (material, user) => {
  const { pack, isExisting } = await claimPdfStudyPack(material, user);
  if (isExisting) return { pack, created: false };

  try {
    const storedFileName = path.basename(material.storedFileName || "");
    if (!storedFileName || storedFileName !== material.storedFileName || path.extname(storedFileName).toLowerCase() !== ".pdf") {
      throw requestError("Study packs from PDF text are only available for uploaded PDFs.", 422);
    }
    const sourcePath = path.join(uploadsDirectory, storedFileName);
    const fileStats = await fs.promises.stat(sourcePath);
    if (fileStats.size > 20 * 1024 * 1024) {
      throw requestError("This PDF is larger than the 20 MB upload limit.", 413);
    }
    const pdfBytes = await fs.promises.readFile(sourcePath);
    const { sourceText } = await pdfTextProvider.extractPdfText(pdfBytes);
    const generated = await groqProvider.generateLearningContent({
      sourceText,
      metadata: {
        board: material.board,
        class: material.grade,
        subject: material.subject,
        chapter: material.chapter,
        topic: material.topic
      }
    });

    const stillCurrent = await Material.exists({
      _id: material._id,
      module: "pakistan-intermediate",
      status: "approved",
      storedFileName,
      updatedAt: material.updatedAt
    });
    if (!stillCurrent) {
      throw requestError("This PDF changed during generation. Refresh and use its current approved version.", 409);
    }

    pack.content = generated;
    pack.model = process.env.GROQ_MODEL?.trim() || groqProvider.DEFAULT_MODEL;
    pack.status = "completed";
    pack.error = "";
    await pack.save();
    return { pack, created: true };
  } catch (error) {
    if (error.code === "NO_SELECTABLE_PDF_TEXT") {
      await PdfStudyPack.deleteOne({ _id: pack._id, status: "generating" });
    } else {
      await PdfStudyPack.updateOne(
        { _id: pack._id, status: "generating" },
        { $set: { status: "failed", error: error.message.slice(0, 1500) } }
      );
    }
    throw error;
  }
};

const requireAuth = asyncRoute(async (req, res, next) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: "Please log in to access this resource." });
  }
  const user = await User.findById(req.session.userId);
  if (!user) {
    await new Promise((resolve, reject) => {
      req.session.destroy((error) => error ? reject(error) : resolve());
    });
    return res.status(401).json({ error: "Your session is no longer valid. Please log in again." });
  }
  req.user = user;
  next();
});

const requireAdmin = (req, res, next) => {
  if (req.user.role !== "admin") {
    return res.status(403).json({ error: "Administrator access is required." });
  }
  next();
};

const establishSession = (req, user) => new Promise((resolve, reject) => {
  req.session.regenerate((error) => {
    if (error) {
      reject(error);
      return;
    }
    req.session.userId = user._id.toString();
    req.session.save((saveError) => {
      if (saveError) {
        reject(saveError);
        return;
      }
      resolve();
    });
  });
});

const validateMaterialInput = (body, module = "study-flow") => {
  body = body || {};
  const subjectId = Number(body.subjectId);
  const board = typeof body.board === "string" ? body.board.trim() : "";
  const grade = typeof body.grade === "string" ? body.grade : "";
  const studyGroup = typeof body.studyGroup === "string" ? body.studyGroup : "";
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const chapter = typeof body.chapter === "string" ? body.chapter.trim() : "";
  const topic = typeof body.topic === "string" ? body.topic.trim() : "";
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const type = body.type;
  const resourceUrl = typeof body.resourceUrl === "string" ? body.resourceUrl.trim() : "";

  if (module === "study-flow" && (!Number.isInteger(subjectId) || !findSubject(subjectId))) {
    return { error: "Choose a valid subject." };
  }
  if (module === "pakistan-intermediate") {
    if (board.length < 2 || board.length > 120) {
      return { error: "Board name must be between 2 and 120 characters." };
    }
    if (!["11", "12"].includes(grade)) {
      return { error: "Choose class XI or XII." };
    }
    if (!intermediateGroups.includes(studyGroup)) {
      return { error: "Choose a valid study group." };
    }
    if (subject.length < 2 || subject.length > 100) {
      return { error: "Subject must be between 2 and 100 characters." };
    }
    if (chapter.length > 120 || topic.length > 120) {
      return { error: "Chapter and topic names must be 120 characters or fewer." };
    }
  } else if (module !== "study-flow") {
    return { error: "Choose a valid module." };
  }
  if (title.length < 2 || title.length > 120) {
    return { error: "Title must be between 2 and 120 characters." };
  }
  if (!["Notes", "Past Paper", "Slides", "Other"].includes(type)) {
    return { error: "Choose a valid material type." };
  }
  if (description.length < 5 || description.length > 2000) {
    return { error: "Description must be between 5 and 2000 characters." };
  }
  if (resourceUrl.length > 2048) {
    return { error: "PDF links must be 2048 characters or fewer." };
  }
  if (resourceUrl) {
    try {
      const url = new URL(resourceUrl);
      if (url.protocol !== "https:" || !/\.pdf$/i.test(url.pathname)) {
        return { error: "Resource links must be HTTPS links to a PDF file." };
      }
    } catch {
      return { error: "Enter a valid HTTPS PDF link." };
    }
  }

  return {
    value: module === "pakistan-intermediate"
      ? { module, subjectId: null, board, grade, studyGroup, subject, chapter, topic, title, type, description, resourceUrl }
      : { module, subjectId, board: "", grade: "", studyGroup: "", subject: "", chapter: "", topic: "", title, type, description, resourceUrl }
  };
};

const processOcrJob = async (job) => {
  const jobDirectory = path.join(ocrWorkDirectory, job._id.toString());
  try {
    const material = await Material.findById(job.materialId);
    if (!material?.storedFileName) {
      throw new Error("The original uploaded file is no longer available.");
    }
    const storedFileName = path.basename(material.storedFileName);
    if (storedFileName !== material.storedFileName || !ocrSupportedExtensions.has(path.extname(storedFileName).toLowerCase())) {
      throw new Error("The original file is not supported by local OCR.");
    }
    const sourcePath = path.join(uploadsDirectory, storedFileName);
    await fs.promises.access(sourcePath, fs.constants.R_OK);
    await fs.promises.mkdir(jobDirectory, { recursive: true });

    const result = await ocrProvider.recognize(sourcePath, jobDirectory);
    const maxPages = Number(process.env.OCR_MAX_PAGES) || 200;
    if (!Array.isArray(result.pages) || result.pages.length === 0 || result.pages.length > maxPages) {
      throw new Error(`OCR worker must return between 1 and ${maxPages} pages.`);
    }

    const pageDocuments = await Promise.all(result.pages.map(async (page) => {
      const pageNumber = Number(page.pageNumber);
      const expectedPreview = `page-${String(pageNumber).padStart(3, "0")}.jpg`;
      if (!Number.isInteger(pageNumber) || pageNumber < 1 || page.previewFile !== expectedPreview) {
        throw new Error("OCR worker returned an invalid page reference.");
      }
      const imagePath = path.join(jobDirectory, expectedPreview);
      const imageData = await fs.promises.readFile(imagePath);
      if (!imageData.length || imageData.length > 8 * 1024 * 1024) {
        throw new Error(`OCR preview for page ${pageNumber} is empty or too large.`);
      }
      if (!Array.isArray(page.blocks) || page.blocks.length > 1000) {
        throw new Error(`OCR worker returned invalid blocks for page ${pageNumber}.`);
      }
      const blocks = page.blocks.map((block) => {
        const confidence = Number.isFinite(block.confidence) && block.confidence >= 0 && block.confidence <= 1
          ? block.confidence
          : null;
        const type = typeof block.type === "string" ? block.type.slice(0, 40) : "unknown";
        const text = typeof block.text === "string" ? block.text.slice(0, 20000) : "";
        const latex = typeof block.latex === "string" ? block.latex.slice(0, 12000) : "";
        const needsReview = type === "formula" || confidence === null || confidence < ocrReviewThreshold;
        return {
          type,
          text,
          latex,
          confidence,
          position: Array.isArray(block.position) ? block.position.slice(0, 8).map(Number).filter(Number.isFinite) : [],
          needsReview
        };
      });
      const confidences = blocks.map((block) => block.confidence).filter((value) => value !== null);
      const confidenceScore = Number.isFinite(page.confidence) && page.confidence >= 0 && page.confidence <= 1
        ? page.confidence
        : confidences.length ? confidences.reduce((sum, value) => sum + value, 0) / confidences.length : null;
      const reviewStatus = "needs-review";
      return {
        jobId: job._id,
        materialId: material._id,
        pageNumber,
        sourceImage: imageData,
        imageContentType: "image/jpeg",
        extractedText: typeof page.extractedText === "string" ? page.extractedText.slice(0, 200000) : "",
        markdown: typeof page.markdown === "string" ? page.markdown.slice(0, 200000) : "",
        confidenceScore,
        reviewStatus,
        blocks
      };
    }));

    await OcrPage.deleteMany({ jobId: job._id });
    await OcrPage.insertMany(pageDocuments);
    const needsReview = pageDocuments.some((page) => page.reviewStatus === "needs-review");
    await OcrJob.updateOne(
      { _id: job._id, status: "processing" },
      {
        $set: { status: needsReview ? "needs-review" : "completed", pageCount: pageDocuments.length, finishedAt: new Date(), error: "" },
        $unset: { activeMaterialId: "" }
      }
    );
  } catch (error) {
    console.error(`OCR job ${job._id} failed:`, error);
    await OcrPage.deleteMany({ jobId: job._id });
    await OcrJob.updateOne(
      { _id: job._id, status: "processing" },
      {
        $set: { status: "failed", error: String(error.message || error).slice(0, 1500), finishedAt: new Date() },
        $unset: { activeMaterialId: "" }
      }
    );
  } finally {
    await fs.promises.rm(jobDirectory, { recursive: true, force: true });
  }
};

let ocrQueueBusy = false;
const startOcrQueue = () => {
  const interval = setInterval(async () => {
    if (ocrQueueBusy) return;
    ocrQueueBusy = true;
    try {
      const job = await OcrJob.findOneAndUpdate(
        { status: "queued" },
        { $set: { status: "processing", error: "" } },
        { new: true, sort: { createdAt: 1 } }
      );
      if (job) await processOcrJob(job);
    } catch (error) {
      console.error("Could not run the local OCR queue:", error);
    } finally {
      ocrQueueBusy = false;
    }
  }, 1000);
  interval.unref();
};

app.get("/api/auth/me", requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

app.post("/api/auth/register", asyncRoute(async (req, res) => {
  const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
  const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const password = typeof req.body.password === "string" ? req.body.password : "";

  if (name.length < 2 || name.length > 80) {
    return res.status(400).json({ error: "Name must be between 2 and 80 characters." });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return res.status(400).json({ error: "Enter a valid email address." });
  }
  if (password.length < 8 || password.length > 72) {
    return res.status(400).json({ error: "Password must be between 8 and 72 characters." });
  }
  if (await User.exists({ email })) {
    return res.status(409).json({ error: "An account with this email already exists." });
  }

  const user = await User.create({
    name,
    email,
    passwordHash: await bcrypt.hash(password, 12),
    role: "user"
  });
  await establishSession(req, user);
  res.status(201).json({ user: publicUser(user) });
}));

app.post("/api/auth/login", asyncRoute(async (req, res) => {
  const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const password = typeof req.body.password === "string" ? req.body.password : "";
  const user = await User.findOne({ email }).select("+passwordHash");
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ error: "Email or password is incorrect." });
  }
  await establishSession(req, user);
  res.json({ user: publicUser(user) });
}));

app.post("/api/auth/logout", (req, res, next) => {
  req.session.destroy((error) => {
    if (error) {
      return next(error);
    }
    res.clearCookie("studyflow.sid", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production"
    });
    res.json({ message: "Logged out." });
  });
});

app.get("/api/subjects", asyncRoute(async (req, res) => {
  const list = await Subject.find().sort({ id: 1 }).lean();
  res.json(list.map(({ _id, __v, ...subject }) => subject));
}));

app.post("/api/admin/subjects", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
  const topicNames = Array.isArray(req.body.topics)
    ? req.body.topics.map((topic) => typeof topic === "string" ? topic.trim() : "").filter(Boolean)
    : [];
  if (name.length < 2 || name.length > 100) {
    return res.status(400).json({ error: "Subject name must be between 2 and 100 characters." });
  }
  if (topicNames.length > 30 || topicNames.some((topic) => topic.length > 100)) {
    return res.status(400).json({ error: "Add up to 30 topics, each 100 characters or fewer." });
  }
  const duplicate = await Subject.find().select("name").lean();
  if (duplicate.some((subject) => subject.name.toLowerCase() === name.toLowerCase())) {
    return res.status(409).json({ error: "A subject with this name already exists." });
  }
  const latest = await Subject.findOne().sort({ id: -1 }).select("id").lean();
  const id = (latest?.id || 0) + 1;
  const subject = await Subject.create({
    id,
    name,
    topics: topicNames.map((topic, index) => ({ id: id * 100 + index + 1, name: topic }))
  });
  subjects.push({ id: subject.id, name: subject.name, topics: subject.topics });
  res.status(201).json({ id: subject.id, name: subject.name, topics: subject.topics });
}));

app.get("/api/subjects/:id", asyncRoute(async (req, res) => {
  const subject = await Subject.findOne({ id: Number(req.params.id) }).lean();
  if (!subject) {
    return res.status(404).json({ error: "Subject not found" });
  }
  const { _id, __v, ...publicSubject } = subject;
  res.json(publicSubject);
}));

app.get("/api/materials", asyncRoute(async (req, res) => {
  const limit = Math.min(toPositiveInt(req.query.limit, 4), 10);
  const page = toPositiveInt(req.query.page, 1);
  const query = { status: "approved", module: { $ne: "pakistan-intermediate" } };

  if (req.query.subjectId) {
    if (!findSubject(req.query.subjectId)) {
      return res.status(404).json({ error: "Subject not found" });
    }
    query.subjectId = Number(req.query.subjectId);
  }

  const list = (await Material.find(query).populate("uploadedBy", "name").sort({ createdAt: 1 })).map(materialView);
  const totalPages = Math.max(Math.ceil(list.length / limit), 1);
  if (page > totalPages) {
    return res.status(404).json({ error: "Page not found" });
  }
  res.json({
    items: list.slice((page - 1) * limit, page * limit),
    page,
    totalPages
  });
}));

app.get("/api/intermediate/materials", asyncRoute(async (req, res) => {
  const limit = Math.min(toPositiveInt(req.query.limit, 8), 20);
  const page = toPositiveInt(req.query.page, 1);
  const query = { module: "pakistan-intermediate", status: "approved" };
  for (const field of ["board", "grade", "studyGroup", "subject"]) {
    if (typeof req.query[field] === "string" && req.query[field].trim()) {
      query[field] = req.query[field].trim();
    }
  }

  const [list, total, boards, availableSubjects] = await Promise.all([
    Material.find(query).populate("uploadedBy", "name").sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Material.countDocuments(query),
    Material.distinct("board", { module: "pakistan-intermediate", status: "approved" }),
    Material.distinct("subject", { module: "pakistan-intermediate", status: "approved" })
  ]);
  const totalPages = Math.max(Math.ceil(total / limit), 1);
  if (page > totalPages) {
    return res.status(404).json({ error: "Page not found." });
  }
  const pageItems = list.map((material) => materialView(material));
  const materialIds = pageItems.map((material) => material.id);
  const recentJobs = materialIds.length
    ? await OcrJob.find({ materialId: { $in: materialIds } }).sort({ createdAt: -1 }).select("materialId status studyPackStatus").lean()
    : [];
  const recentPdfPacks = materialIds.length
    ? await PdfStudyPack.find({ materialId: { $in: materialIds } }).sort({ createdAt: -1 }).lean()
    : [];
  const latestJobByMaterial = new Map();
  for (const job of recentJobs) {
    const materialId = job.materialId.toString();
    if (!latestJobByMaterial.has(materialId)) latestJobByMaterial.set(materialId, job);
  }
  const latestPdfPackByMaterial = new Map();
  for (const pack of recentPdfPacks) {
    const materialId = pack.materialId.toString();
    if (!latestPdfPackByMaterial.has(materialId)) latestPdfPackByMaterial.set(materialId, pack);
  }
  const verifiedJobIds = [...latestJobByMaterial.values()]
    .filter((job) => job.status === "verified")
    .map((job) => job._id);
  const generatedJobs = verifiedJobIds.length
    ? await LearningContent.find({ jobId: { $in: verifiedJobIds } }).select("jobId").lean()
    : [];
  const generatedJobIds = new Set(generatedJobs.map((item) => item.jobId.toString()));
  const rawMaterialById = new Map(list.map((material) => [material._id.toString(), material]));

  res.json({
    items: pageItems.map((material) => {
      const job = latestJobByMaterial.get(material.id);
      const rawMaterial = rawMaterialById.get(material.id);
      const pdfPack = latestPdfPackByMaterial.get(material.id);
      if (pdfPack && new Date(pdfPack.materialVersion).getTime() === rawMaterial.updatedAt.getTime()) {
        const studyPackStatus = pdfPack.status === "completed" ? "generated" : pdfPack.status;
        return { ...material, studyPackStatus };
      }
      if (job?.status !== "verified") {
        return { ...material, studyPackStatus: material.canGenerateTextStudyPack ? "ready" : "unavailable" };
      }
      if (generatedJobIds.has(job._id.toString())) return { ...material, studyPackStatus: "generated" };
      return {
        ...material,
        studyPackStatus: material.canGenerateTextStudyPack
          ? "ready"
          : job.studyPackStatus === "generating" ? "generating" : job.studyPackStatus === "failed" ? "failed" : "ready"
      };
    }),
    page,
    totalPages,
    options: {
      boards: boards.filter(Boolean).sort((a, b) => a.localeCompare(b)),
      subjects: availableSubjects.filter(Boolean).sort((a, b) => a.localeCompare(b))
    }
  });
}));

app.get("/api/intermediate/study-packs", asyncRoute(async (req, res) => {
  const [ocrPacks, pdfPacks] = await Promise.all([
    LearningContent.find().sort({ createdAt: -1 }).limit(100).lean(),
    PdfStudyPack.find({ status: "completed" }).sort({ createdAt: -1 }).limit(100).lean()
  ]);
  if (!ocrPacks.length && !pdfPacks.length) return res.json({ items: [] });

  const materialIds = [...new Set([...ocrPacks, ...pdfPacks].map((pack) => pack.materialId.toString()))];
  const [materialsForPacks, recentJobs] = await Promise.all([
    Material.find({
      _id: { $in: materialIds },
      module: "pakistan-intermediate",
      status: "approved"
    }).select("title board grade subject chapter topic status module updatedAt").lean(),
    OcrJob.find({ materialId: { $in: materialIds } }).sort({ createdAt: -1 }).select("materialId status").lean()
  ]);
  const approvedById = new Map(materialsForPacks.map((material) => [material._id.toString(), material]));
  const latestJobByMaterial = new Map();
  for (const job of recentJobs) {
    const materialId = job.materialId.toString();
    if (!latestJobByMaterial.has(materialId)) latestJobByMaterial.set(materialId, job);
  }

  const validOcrPacks = ocrPacks
    .filter((pack) => {
        const materialId = pack.materialId.toString();
        return approvedById.has(materialId)
          && latestJobByMaterial.get(materialId)?._id.toString() === pack.jobId.toString()
          && latestJobByMaterial.get(materialId)?.status === "verified";
    })
    .map((pack) => ({ pack, sourceType: "ocr" }));
  const validPdfPacks = pdfPacks
    .filter((pack) => {
      const material = approvedById.get(pack.materialId.toString());
      return material && new Date(pack.materialVersion).getTime() === material.updatedAt.getTime();
    })
    .map((pack) => ({ pack, sourceType: "pdf-text" }));
  const newestPackByMaterial = new Map();
  for (const item of [...validOcrPacks, ...validPdfPacks].sort((a, b) => b.pack.createdAt - a.pack.createdAt)) {
    const materialId = item.pack.materialId.toString();
    if (!newestPackByMaterial.has(materialId)) newestPackByMaterial.set(materialId, item);
  }
  res.json({
    items: [...newestPackByMaterial.values()].map(({ pack, sourceType }) =>
      learningContentView(pack, approvedById.get(pack.materialId.toString()), sourceType))
  });
}));

app.post("/api/intermediate/materials/:id/study-pack", requireAuth, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ error: "Intermediate material not found." });
  }
  const material = await Material.findOne({
    _id: req.params.id,
    module: "pakistan-intermediate",
    status: "approved"
  }).lean();
  if (!material) return res.status(404).json({ error: "Approved intermediate material not found." });

  if (isUploadedPdf(material)) {
    try {
      const { pack, created } = await generatePdfStudyPack(material, req.user);
      return res.status(created ? 201 : 200).json(learningContentView(pack, material, "pdf-text"));
    } catch (error) {
      if (error.code === "NO_SELECTABLE_PDF_TEXT") {
        // Continue to the verified OCR path below for scanned PDFs.
      } else if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
      else {
        console.error(`PDF study pack generation failed for material ${material._id}:`, error);
        return res.status(500).json({ error: "Study content could not be generated or saved. Please try again." });
      }
    }
  }
  if (!material.storedFileName && material.resourceUrl) {
    return res.status(422).json({ error: "Study packs currently support uploaded PDFs, not PDF links." });
  }

  const job = await OcrJob.findOne({ materialId: material._id }).sort({ createdAt: -1 });
  if (!job || job.status !== "verified") {
    return res.status(409).json({ error: "An administrator must finish verifying the latest OCR pages before study content can be generated." });
  }

  const existingContent = await LearningContent.findOne({ jobId: job._id }).lean();
  if (existingContent) return res.json(learningContentView(existingContent, material));

  const claimedJob = await OcrJob.findOneAndUpdate(
    {
      _id: job._id,
      status: "verified",
      $or: [
        { studyPackStatus: { $in: ["not-started", "failed"] } },
        { studyPackStatus: { $exists: false } }
      ]
    },
    { $set: { studyPackStatus: "generating" } },
    { new: true }
  );
  if (!claimedJob) {
    const latestContent = await LearningContent.findOne({ jobId: job._id }).lean();
    if (latestContent) return res.json(learningContentView(latestContent, material));
    return res.status(409).json({ error: "Study content for this resource is already being generated. Refresh shortly." });
  }

  try {
    const pages = await OcrPage.find({ jobId: job._id }).sort({ pageNumber: 1 }).select("pageNumber markdown extractedText reviewStatus").lean();
    if (pages.length !== job.pageCount || pages.some((page) => page.reviewStatus !== "verified")) {
      throw Object.assign(new Error("Every OCR page must be verified before study content can be generated."), { statusCode: 409 });
    }
    const sourcePages = pages
      .map((page) => ({ pageNumber: page.pageNumber, content: (page.markdown || page.extractedText || "").trim() }))
      .filter((page) => page.content);
    if (!sourcePages.length) {
      throw Object.assign(new Error("No recognized text or formulas are available in the verified OCR pages."), { statusCode: 422 });
    }
    const sourceText = sourcePages.map((page) => `Page ${page.pageNumber}\n${page.content}`).join("\n\n");
    const generated = await groqProvider.generateLearningContent({
      sourceText,
      metadata: {
        board: job.board,
        class: job.grade,
        subject: job.subject,
        chapter: job.chapter,
        topic: job.topic
      }
    });

    const stillCurrent = await OcrJob.exists({
      _id: job._id,
      status: "verified",
      studyPackStatus: "generating"
    });
    if (!stillCurrent) {
      throw Object.assign(new Error("This OCR source changed during generation. Refresh and use its current verified version."), { statusCode: 409 });
    }

    const content = await LearningContent.create({
      materialId: material._id,
      jobId: job._id,
      ...generated,
      model: process.env.GROQ_MODEL?.trim() || groqProvider.DEFAULT_MODEL,
      generatedBy: req.user._id
    });
    const finalized = await OcrJob.updateOne(
      { _id: job._id, status: "verified", studyPackStatus: "generating" },
      { $set: { studyPackStatus: "completed" } }
    );
    if (finalized.modifiedCount !== 1) {
      await LearningContent.deleteOne({ _id: content._id });
      throw Object.assign(new Error("This OCR source changed during generation. Refresh and use its current verified version."), { statusCode: 409 });
    }
    res.status(201).json(learningContentView(content, material));
  } catch (error) {
    await OcrJob.updateOne(
      { _id: job._id, status: "verified", studyPackStatus: "generating" },
      { $set: { studyPackStatus: "failed" } }
    );
    if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
    console.error(`Study pack generation failed for OCR job ${job._id}:`, error);
    res.status(500).json({ error: "Study content could not be saved. Please try again." });
  }
}));

app.post("/api/intermediate/study-packs/:id/questions/:questionIndex/check", asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ error: "Study pack not found." });
  }
  const questionIndex = Number(req.params.questionIndex);
  if (!Number.isInteger(questionIndex) || questionIndex < 0) {
    return res.status(400).json({ error: "Invalid question index." });
  }
  if (!Number.isInteger(req.body?.choice) || req.body.choice < 0 || req.body.choice > 3) {
    return res.status(400).json({ error: "Choose one of the four answer options." });
  }
  const sourceType = req.body.sourceType;
  if (!["ocr", "pdf-text"].includes(sourceType)) {
    return res.status(400).json({ error: "Invalid study-pack source." });
  }

  let pack;
  let material;
  if (sourceType === "pdf-text") {
    pack = await PdfStudyPack.findOne({ _id: req.params.id, status: "completed" }).lean();
    if (!pack) return res.status(404).json({ error: "Study pack not found." });
    material = await Material.findOne({
      _id: pack.materialId,
      module: "pakistan-intermediate",
      status: "approved"
    }).select("updatedAt").lean();
    if (!material || material.updatedAt.getTime() !== new Date(pack.materialVersion).getTime()) {
      return res.status(404).json({ error: "Study pack not found." });
    }
  } else {
    pack = await LearningContent.findById(req.params.id).lean();
    if (!pack) return res.status(404).json({ error: "Study pack not found." });
    material = await Material.findOne({
      _id: pack.materialId,
      module: "pakistan-intermediate",
      status: "approved"
    }).select("title board grade subject chapter topic").lean();
    const latestJob = await OcrJob.findOne({ materialId: pack.materialId }).sort({ createdAt: -1 }).select("_id status").lean();
    if (!material || latestJob?.status !== "verified" || latestJob._id.toString() !== pack.jobId.toString()) {
      return res.status(404).json({ error: "Study pack not found." });
    }
  }

  const questions = sourceType === "pdf-text" ? pack.content?.questions : pack.questions;
  const question = questions?.[questionIndex];
  if (!question) return res.status(404).json({ error: "Question not found." });
  res.json(studyPackResponse.answerQuestion(question, req.body.choice));
}));

app.get("/api/my/materials", requireAuth, asyncRoute(async (req, res) => {
  const list = await Material.find({ uploadedBy: req.user._id }).populate("uploadedBy", "name").sort({ updatedAt: -1 });
  res.json(list.map(materialView));
}));

const submitMaterial = (module) => asyncRoute(async (req, res) => {
  const { value, error } = validateMaterialInput(req.body, module);
  if (error) {
    if (req.file) await fs.promises.unlink(req.file.path).catch(() => {});
    return res.status(400).json({ error });
  }
  if (req.file && value.resourceUrl) {
    await fs.promises.unlink(req.file.path).catch(() => {});
    return res.status(400).json({ error: "Choose a PDF file or a PDF link, not both." });
  }
  const material = await Material.create({
    ...value,
    ...(req.file ? { storedFileName: req.file.filename, fileName: path.basename(req.file.originalname) } : {}),
    uploadedBy: req.user._id,
    status: "pending",
    rejectionReason: ""
  });
  res.status(201).json(materialView(await material.populate("uploadedBy", "name email")));
});

app.post("/api/materials", requireAuth, uploadFile.single("file"), submitMaterial("study-flow"));
app.post("/api/intermediate/materials", requireAuth, uploadFile.single("file"), submitMaterial("pakistan-intermediate"));

app.patch("/api/materials/:id", requireAuth, uploadFile.single("file"), asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ error: "Material not found." });
  }
  const material = await Material.findById(req.params.id);
  if (!material) {
    return res.status(404).json({ error: "Material not found." });
  }
  if (req.user.role !== "admin" && material.uploadedBy?.toString() !== req.user._id.toString()) {
    return res.status(403).json({ error: "You can only edit materials you submitted." });
  }
  if (await OcrJob.exists({ materialId: material._id, status: { $in: ["queued", "processing"] } })) {
    if (req.file) await fs.promises.unlink(req.file.path).catch(() => {});
    return res.status(409).json({ error: "Wait for local OCR to finish before editing this material." });
  }

  const { value, error } = validateMaterialInput(req.body, material.module || "study-flow");
  if (error) {
    if (req.file) await fs.promises.unlink(req.file.path).catch(() => {});
    return res.status(400).json({ error });
  }
  if (req.file && value.resourceUrl) {
    await fs.promises.unlink(req.file.path).catch(() => {});
    return res.status(400).json({ error: "Choose a PDF file or a PDF link, not both." });
  }
  const previousFile = material.storedFileName;
  Object.assign(material, value, { status: "pending", rejectionReason: "" });
  if (req.file) {
    material.storedFileName = req.file.filename;
    material.fileName = path.basename(req.file.originalname);
  } else if (value.resourceUrl && previousFile) {
    material.storedFileName = "";
    material.fileName = "";
  }
  await material.save();
  await OcrJob.updateMany(
    { materialId: material._id, status: { $in: ["needs-review", "completed", "verified", "failed"] } },
    { $set: { status: "stale" }, $unset: { activeMaterialId: "" } }
  );
  await Promise.all([
    LearningContent.deleteMany({ materialId: material._id }),
    PdfStudyPack.deleteMany({ materialId: material._id })
  ]);
  if ((req.file || value.resourceUrl) && previousFile) await fs.promises.unlink(path.join(uploadsDirectory, previousFile)).catch(() => {});
  res.json(materialView(await material.populate("uploadedBy", "name email")));
}));

app.delete("/api/materials/:id", requireAuth, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ error: "Material not found." });
  }
  const material = await Material.findById(req.params.id);
  if (!material) {
    return res.status(404).json({ error: "Material not found." });
  }
  if (req.user.role !== "admin" && material.uploadedBy?.toString() !== req.user._id.toString()) {
    return res.status(403).json({ error: "You can only delete materials you submitted." });
  }
  if (await OcrJob.exists({ materialId: material._id, status: { $in: ["queued", "processing"] } })) {
    return res.status(409).json({ error: "Wait for local OCR to finish before deleting this material." });
  }
  if (material.storedFileName) await fs.promises.unlink(path.join(uploadsDirectory, material.storedFileName)).catch(() => {});
  const ocrJobs = await OcrJob.find({ materialId: material._id }).select("_id").lean();
  await OcrPage.deleteMany({ jobId: { $in: ocrJobs.map((job) => job._id) } });
  await OcrJob.deleteMany({ materialId: material._id });
  await Promise.all([
    LearningContent.deleteMany({ materialId: material._id }),
    PdfStudyPack.deleteMany({ materialId: material._id })
  ]);
  await material.deleteOne();
  res.status(204).end();
}));

app.get("/api/admin/materials/pending", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const pending = await Material.find({ status: "pending" })
    .populate("uploadedBy", "name email")
    .sort({ createdAt: 1 });
  res.json(pending.map((material) => materialView(material, true)));
}));

app.get("/api/admin/ocr", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const [materialsWithFiles, jobs] = await Promise.all([
    Material.find({ status: "approved", storedFileName: { $ne: "" } })
      .populate("uploadedBy", "name")
      .sort({ updatedAt: -1 })
      .limit(100),
    OcrJob.find()
      .populate("materialId", "title module board grade studyGroup subject chapter topic")
      .populate("requestedBy", "name")
      .sort({ createdAt: -1 })
      .limit(30)
      .lean()
  ]);
  const eligibleMaterials = materialsWithFiles.filter((material) =>
    ocrSupportedExtensions.has(path.extname(material.storedFileName).toLowerCase())
  );
  res.json({
    materials: eligibleMaterials.map((material) => materialView(material)),
    jobs: jobs.map(({ _id, materialId, requestedBy, ...job }) => ({
      id: _id.toString(),
      ...job,
      material: materialId ? {
        id: materialId._id.toString(),
        title: materialId.title,
        module: materialId.module,
        board: materialId.board,
        grade: materialId.grade,
        studyGroup: materialId.studyGroup,
        subject: materialId.subject,
        chapter: materialId.chapter,
        topic: materialId.topic
      } : null,
      requestedBy: requestedBy?.name || "Administrator"
    }))
  });
}));

app.post("/api/admin/materials/:id/ocr", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ error: "Material not found." });
  }
  const material = await Material.findById(req.params.id);
  if (!material || material.status !== "approved") {
    return res.status(404).json({ error: "Approved material not found." });
  }
  const extension = path.extname(material.storedFileName || "").toLowerCase();
  if (!material.storedFileName || !ocrSupportedExtensions.has(extension)) {
    return res.status(400).json({ error: "Local OCR requires an uploaded PDF or image file." });
  }

  try {
    const job = await OcrJob.create({
      materialId: material._id,
      activeMaterialId: material._id,
      requestedBy: req.user._id,
      title: material.title,
      board: material.board,
      grade: material.grade,
      subject: material.module === "pakistan-intermediate"
        ? material.subject
        : findSubject(material.subjectId)?.name || "",
      chapter: material.chapter,
      topic: material.topic
    });
    await LearningContent.deleteMany({ materialId: material._id });
    res.status(202).json({ id: job._id.toString(), status: job.status });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ error: "OCR is already queued or running for this material." });
    }
    throw error;
  }
}));

app.get("/api/admin/ocr/jobs/:id", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ error: "OCR job not found." });
  }
  const job = await OcrJob.findById(req.params.id).lean();
  if (!job) {
    return res.status(404).json({ error: "OCR job not found." });
  }
  const pages = await OcrPage.find({ jobId: job._id }).sort({ pageNumber: 1 }).select("-sourceImage").lean();
  res.json({
    job: {
      id: job._id.toString(),
      materialId: job.materialId.toString(),
      status: job.status,
      provider: job.provider,
      title: job.title,
      board: job.board,
      grade: job.grade,
      subject: job.subject,
      chapter: job.chapter,
      topic: job.topic,
      pageCount: job.pageCount,
      error: job.error,
      createdAt: job.createdAt,
      finishedAt: job.finishedAt
    },
    pages: pages.map((page) => ({
      ...page,
      id: page._id.toString(),
      jobId: page.jobId.toString(),
      materialId: page.materialId.toString(),
      imageUrl: `/api/admin/ocr/pages/${page._id}/image`
    }))
  });
}));

app.delete("/api/admin/ocr/jobs/:id", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ error: "OCR job not found." });
  }

  const job = await OcrJob.findOneAndUpdate(
    {
      _id: req.params.id,
      status: { $in: ["needs-review", "completed", "verified", "failed", "stale"] },
      studyPackStatus: { $ne: "generating" }
    },
    { $set: { status: "deleting" } }
  );
  if (!job) {
    const existingJob = await OcrJob.findById(req.params.id).select("status studyPackStatus").lean();
    if (!existingJob) {
      return res.status(404).json({ error: "OCR job not found." });
    }
    return res.status(409).json({ error: "Only finished OCR jobs can be deleted, and their study content must not be generating." });
  }

  try {
    await Promise.all([
      OcrPage.deleteMany({ jobId: job._id }),
      LearningContent.deleteMany({ jobId: job._id })
    ]);
    const deletedJob = await OcrJob.deleteOne({ _id: job._id, status: "deleting" });
    if (deletedJob.deletedCount !== 1) {
      throw Object.assign(new Error("OCR job changed while deleting; refresh and try again."), { statusCode: 409 });
    }
  } catch (error) {
    await OcrJob.updateOne({ _id: job._id, status: "deleting" }, { $set: { status: job.status } });
    if (error.statusCode) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    throw error;
  }

  res.json({ message: "OCR job and its saved results were deleted." });
}));

app.get("/api/admin/ocr/pages/:id/image", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ error: "OCR page image not found." });
  }
  const page = await OcrPage.findById(req.params.id).select("sourceImage imageContentType");
  if (!page?.sourceImage) {
    return res.status(404).json({ error: "OCR page image not found." });
  }
  res.set("Cache-Control", "private, no-store");
  res.type(page.imageContentType).send(page.sourceImage);
}));

app.patch("/api/admin/ocr/pages/:id/review", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ error: "OCR page not found." });
  }
  const page = await OcrPage.findById(req.params.id);
  if (!page) {
    return res.status(404).json({ error: "OCR page not found." });
  }
  if (await OcrJob.exists({ _id: page.jobId, status: "stale" })) {
    return res.status(409).json({ error: "This OCR result belongs to an outdated material version and cannot be verified." });
  }
  if (!Array.isArray(req.body.blocks) || req.body.blocks.length !== page.blocks.length) {
    return res.status(400).json({ error: "Provide every OCR block when verifying a page." });
  }
  const submittedIds = new Set();
  for (const submitted of req.body.blocks) {
    const blockId = typeof submitted.id === "string" ? submitted.id : "";
    const block = page.blocks.id(blockId);
    if (!block || submittedIds.has(blockId)) {
      return res.status(400).json({ error: "OCR block identifiers are invalid." });
    }
    const text = typeof submitted.text === "string" ? submitted.text.trim() : "";
    const latex = typeof submitted.latex === "string" ? submitted.latex.trim() : "";
    if (text.length > 20000 || latex.length > 12000 || (block.type === "formula" && !latex)) {
      return res.status(400).json({ error: "OCR text or formula is invalid or too long." });
    }
    submittedIds.add(blockId);
    block.text = text;
    block.latex = latex;
    block.needsReview = false;
  }
  page.extractedText = page.blocks
    .filter((block) => ["text", "title", "table"].includes(block.type))
    .map((block) => block.text)
    .filter(Boolean)
    .join("\n");
  page.markdown = page.blocks.map((block) => {
    if (block.type === "formula") return `$$\n${block.latex}\n$$`;
    if (block.type === "title") return `## ${block.text}`;
    if (block.type === "figure") return "[Figure or diagram; see the original page image]";
    return block.text;
  }).filter(Boolean).join("\n\n");
  page.reviewStatus = "verified";
  page.reviewedBy = req.user._id;
  page.reviewedAt = new Date();
  await page.save();

  const reviewPages = await OcrPage.find({ jobId: page.jobId }).select("reviewStatus").lean();
  const hasPendingReview = reviewPages.some((reviewPage) => reviewPage.reviewStatus === "needs-review");
  const hasManualVerification = reviewPages.some((reviewPage) => reviewPage.reviewStatus === "verified");
  const updatedJob = await OcrJob.updateOne(
    { _id: page.jobId, status: { $ne: "deleting" } },
    { $set: { status: hasPendingReview ? "needs-review" : hasManualVerification ? "verified" : "completed" } }
  );
  if (updatedJob.matchedCount !== 1) {
    return res.status(409).json({ error: "This OCR job is being deleted; refresh the page." });
  }
  res.json({ message: "OCR page verified.", reviewStatus: page.reviewStatus });
}));

app.get("/api/admin/ocr/jobs/:id/quiz-source", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ error: "OCR job not found." });
  }
  const job = await OcrJob.findById(req.params.id).lean();
  if (!job) {
    return res.status(404).json({ error: "OCR job not found." });
  }
  if (!["completed", "verified"].includes(job.status)) {
    return res.status(409).json({ error: "Verify all flagged OCR pages before using them as quiz source." });
  }
  const pages = await OcrPage.find({ jobId: job._id, reviewStatus: { $in: ["ready", "verified"] } })
    .sort({ pageNumber: 1 })
    .select("pageNumber extractedText markdown confidenceScore blocks")
    .lean();
  res.json({
    materialId: job.materialId.toString(),
    category: {
      board: job.board,
      grade: job.grade,
      subject: job.subject,
      chapter: job.chapter,
      topic: job.topic
    },
    pages: pages.map((page) => ({
      pageNumber: page.pageNumber,
      extractedText: page.extractedText,
      markdown: page.markdown,
      confidenceScore: page.confidenceScore,
      formulas: page.blocks.filter((block) => block.type === "formula").map((block) => block.latex)
    }))
  });
}));

app.patch("/api/admin/materials/:id/approve", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ error: "Material not found." });
  }
  const material = await Material.findById(req.params.id);
  if (!material) {
    return res.status(404).json({ error: "Material not found." });
  }
  material.status = "approved";
  material.rejectionReason = "";
  await material.save();
  res.json(materialView(await material.populate("uploadedBy", "name email")));
}));

app.patch("/api/admin/materials/:id/reject", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ error: "Material not found." });
  }
  const reason = typeof req.body.reason === "string" ? req.body.reason.trim() : "";
  if (reason.length < 5 || reason.length > 500) {
    return res.status(400).json({ error: "A rejection reason of 5 to 500 characters is required." });
  }
  const material = await Material.findById(req.params.id);
  if (!material) {
    return res.status(404).json({ error: "Material not found." });
  }
  material.status = "rejected";
  material.rejectionReason = reason;
  await material.save();
  res.json(materialView(await material.populate("uploadedBy", "name email")));
}));

app.get("/api/materials/:id/file", asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).json({ error: "File not found." });
  }
  const material = await Material.findById(req.params.id);
  if (!material?.storedFileName) {
    return res.status(404).json({ error: "File not found." });
  }
  if (material.status !== "approved") {
    if (!req.session.userId) return res.status(401).json({ error: "Please log in to access this file." });
    const user = await User.findById(req.session.userId);
    const isOwner = material.uploadedBy?.toString() === user?._id.toString();
    if (!user || (!isOwner && user.role !== "admin")) {
      return res.status(403).json({ error: "You do not have access to this file." });
    }
  }
  res.download(path.join(uploadsDirectory, material.storedFileName), material.fileName || "study-material.pdf");
}));

app.get("/api/quiz", (req, res) => {
  if (!findSubject(req.query.subjectId)) {
    return res.status(404).json({ error: "Subject not found" });
  }
  const count = Math.min(toPositiveInt(req.query.count, 5), 10);
  const picked = questions
    .filter((question) => question.subjectId === Number(req.query.subjectId))
    .sort(() => Math.random() - 0.5)
    .slice(0, count)
    .map(({ id, topicId, question, options }) => ({ id, topicId, question, options }));
  if (picked.length === 0) {
    return res.status(409).json({ error: "This subject has no quiz questions yet. Add questions before starting a quiz." });
  }
  res.json(picked);
});

app.get("/api/questions/:id/check", (req, res) => {
  const question = questions.find((item) => item.id === Number(req.params.id));
  if (!question) {
    return res.status(404).json({ error: "Question not found" });
  }
  const choice = Number(req.query.choice);
  if (!Number.isInteger(choice) || choice < 0 || choice >= question.options.length) {
    return res.status(400).json({ error: "Invalid choice" });
  }
  res.json({
    correct: choice === question.answer,
    correctIndex: question.answer,
    explanation: question.explanation
  });
});

app.use((req, res) => res.status(404).json({ error: "Route not found" }));
app.use((error, req, res, next) => {
  console.error(error);
  if (error instanceof multer.MulterError) {
    const message = error.code === "LIMIT_FILE_SIZE" ? "Files must be 20 MB or smaller." : "Upload one file at a time.";
    return res.status(400).json({ error: message });
  }
  if (error.message === uploadTypeError) {
    return res.status(400).json({ error: uploadTypeError });
  }
  if (error.code === 11000) {
    return res.status(409).json({ error: "An account with this email already exists." });
  }
  if (error.name === "ValidationError") {
    return res.status(400).json({ error: "Submitted information is invalid." });
  }
  res.status(500).json({ error: "An unexpected server error occurred." });
});

async function migrateLegacyMaterials() {
  await Promise.all(materials.map((material) => Material.updateOne(
    { legacyId: String(material.id) },
    {
      $setOnInsert: {
        legacyId: String(material.id),
        subjectId: material.subjectId,
        title: material.title,
        type: material.type,
        description: material.description,
        resourceUrl: "",
        uploadedBy: null,
        legacyUploader: material.uploader,
        status: "approved",
        rejectionReason: ""
      }
    },
    { upsert: true }
  )));
}

async function bootstrapAdmin() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email && !password) {
    console.warn("ADMIN_EMAIL and ADMIN_PASSWORD are unset; no administrator was bootstrapped.");
    return;
  }
  if (!email || !password || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 72) {
    throw new Error("Set a valid ADMIN_EMAIL and an ADMIN_PASSWORD of 12 to 72 characters.");
  }
  const existing = await User.findOne({ email });
  if (existing) {
    if (existing.role !== "admin") {
      throw new Error("ADMIN_EMAIL belongs to a non-admin account; choose a dedicated administrator email.");
    }
    return;
  }
  await User.create({
    name: "Study Flow Admin",
    email,
    passwordHash: await bcrypt.hash(password, 12),
    role: "admin"
  });
  console.log(`Bootstrapped administrator account for ${email}`);
}

async function start() {
  await mongoose.connect(mongoUrl);
  await Promise.all([
    User.init(),
    Material.init(),
    OcrJob.init(),
    OcrPage.init(),
    LearningContent.init(),
    PdfStudyPack.init(),
    Subject.init()
  ]);
  await OcrJob.updateMany({ status: "processing" }, { $set: { status: "queued" } });
  await OcrJob.updateMany(
    { status: "verified", studyPackStatus: "generating" },
    { $set: { studyPackStatus: "failed" } }
  );
  await PdfStudyPack.updateMany(
    { status: "generating" },
    { $set: { status: "failed", error: "Generation was interrupted. Try again." } }
  );
  await Promise.all(subjects.map((subject) => Subject.updateOne(
    { id: subject.id },
    { $setOnInsert: subject },
    { upsert: true }
  )));
  const existingSubjects = await Subject.find().sort({ id: 1 }).lean();
  subjects.splice(0, subjects.length, ...existingSubjects.map(({ _id, __v, ...subject }) => subject));
  await migrateLegacyMaterials();
  await bootstrapAdmin();
  await fs.promises.mkdir(ocrWorkDirectory, { recursive: true });
  const port = Number(process.env.PORT) || 3001;
  app.listen(port, () => {
    startOcrQueue();
    console.log(`Study Flow API running on http://localhost:${port}`);
  });
}

start().catch((error) => {
  console.error("Could not start Study Flow API:", error);
  process.exitCode = 1;
});
