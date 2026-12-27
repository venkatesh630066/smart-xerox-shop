
const express = require("express");
const cors = require("cors");
const multer = require("multer");
const path = require("path");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
require("dotenv").config();

const { createClient } = require("@supabase/supabase-js");

// Required environment variables
const requiredEnv = [
    "SUPABASE_URL",
    "SUPABASE_SECRET_KEY",
    "ADMIN_USERNAME",
    "ADMIN_PASSWORD_HASH",
    "JWT_SECRET"
];

for (const key of requiredEnv) {
    if (!process.env[key]) {
        throw new Error(`Missing environment variable: ${key}`);
    }
}

const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SECRET_KEY
);

const BUCKET = "customer-files";
const app = express();
const PORT = process.env.PORT || 5000;

const ONE_HOUR = 60 * 60 * 1000;
const UPLOAD_CONCURRENCY = 3;

app.use(cors());
app.use(express.json());

// Allowed file formats
const allowed = [
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "text/csv",
    "application/csv",
    "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "text/plain",
    "application/rtf",
    "text/rtf",
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
    "image/bmp",
    "image/tiff",
    "image/heic",
    "image/heif"
];

// Temporary disk storage
const TEMP_UPLOAD_DIR = path.join(
    os.tmpdir(),
    "smart-xerox-uploads"
);

fs.mkdirSync(TEMP_UPLOAD_DIR, { recursive: true });

const upload = multer({
    storage: multer.diskStorage({
        destination: (req, file, cb) => {
            cb(null, TEMP_UPLOAD_DIR);
        },
        filename: (req, file, cb) => {
            cb(
                null,
                crypto.randomUUID() +
                path.extname(file.originalname).toLowerCase()
            );
        }
    }),
    limits: {
        fileSize: 50 * 1024 * 1024,
        fieldSize: 64 * 1024
    },
    fileFilter: (req, file, cb) => {
        if (allowed.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error("This file format is not supported"));
        }
    }
});

// Authentication middleware
function verifyAdmin(req, res, next) {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({
            success: false,
            message: "Please login first"
        });
    }

    const token = authHeader.split(" ")[1];

    try {
        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        );

        if (decoded.role !== "admin") {
            return res.sendStatus(403);
        }

        next();
    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired login. Please login again."
        });
    }
}

// Delete expired cloud files
async function deleteExpiredFiles() {
    try {
        const now = new Date().toISOString();

        const { data: expired, error } = await supabase
            .from("customer_files")
            .select("id, file_path")
            .lte("expires_at", now);

        if (error) throw error;
        if (!expired || expired.length === 0) return;

        const paths = expired.map(file => file.file_path);

        const { error: storageError } = await supabase
            .storage
            .from(BUCKET)
            .remove(paths);

        if (storageError) throw storageError;

        const ids = expired.map(file => file.id);

        const { error: dbError } = await supabase
            .from("customer_files")
            .delete()
            .in("id", ids);

        if (dbError) throw dbError;

        console.log("Expired cloud files deleted:", ids.length);

    } catch (error) {
        console.error("Cloud cleanup error:", error.message);
    }
}

// Home
app.get("/", (req, res) => {
    res.send("Smart Xerox Shop Backend is Running!");
});

// Test
app.get("/api/test", (req, res) => {
    res.json({
        success: true,
        message: "Smart Xerox Backend Connected Successfully!"
    });
});

// Admin login
app.post("/api/login", async (req, res) => {
    try {
        const { username, password } = req.body || {};

        if (
            typeof username !== "string" ||
            typeof password !== "string"
        ) {
            return res.status(400).json({
                success: false,
                message: "Username and password required"
            });
        }

        const validUsername =
            username === process.env.ADMIN_USERNAME;

        const validPassword = await bcrypt.compare(
            password,
            process.env.ADMIN_PASSWORD_HASH
        );

        if (!validUsername || !validPassword) {
            return res.status(401).json({
                success: false,
                message: "Incorrect username or password"
            });
        }

        const token = jwt.sign(
            { role: "admin" },
            process.env.JWT_SECRET,
            { expiresIn: "2h" }
        );

        return res.json({
            success: true,
            message: "Login successful",
            token
        });

    } catch (error) {
        console.error("Login error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Login error"
        });
    }
});

// Customer upload
app.post(
    "/api/upload",
    upload.array("documents"),
    async (req, res) => {

        const uploadedPaths = [];
        const savedIds = [];

        try {
            if (!req.files || req.files.length === 0) {
                return res.status(400).json({
                    success: false,
                    message: "Please select files"
                });
            }

            const customerRegId = (
                typeof req.body.customerRegId === "string"
                    ? req.body.customerRegId
                    : ""
            ).trim();

            if (!customerRegId) {
                return res.status(400).json({
                    success: false,
                    message: "Registration ID is required"
                });
            }

            if (customerRegId.length > 50) {
                return res.status(400).json({
                    success: false,
                    message: "Registration ID is too long"
                });
            }

            await deleteExpiredFiles();

            const savedFiles = [];
            const batchId = crypto.randomUUID();

            // Process one file
            async function processFile(file) {

                const ext = path.extname(
                    file.originalname
                ).toLowerCase();

                const filePath = crypto.randomUUID() + ext;

                const fileBuffer = await fs.promises.readFile(
                    file.path
                );

                // Upload to Supabase
                const { error: storageError } = await supabase
                    .storage
                    .from(BUCKET)
                    .upload(filePath, fileBuffer, {
                        contentType: file.mimetype,
                        upsert: false
                    });

                if (storageError) {
                    throw storageError;
                }

                uploadedPaths.push(filePath);

                const uploadedAt = new Date();

                const expiresAt = new Date(
                    uploadedAt.getTime() + ONE_HOUR
                );

                // Save database record
                const { data, error: dbError } = await supabase
                    .from("customer_files")
                    .insert({
                        file_name: file.originalname,
                        file_path: filePath,
                        uploaded_at: uploadedAt.toISOString(),
                        expires_at: expiresAt.toISOString(),
                        batch_id: batchId,
                        customer_reg_id: customerRegId
                    })
                    .select()
                    .single();

                if (dbError) {
                    throw dbError;
                }

                savedIds.push(data.id);

                savedFiles.push({
                    id: data.id,
                    name: data.file_name
                });
            }

            // Upload 3 files at a time
            for (
                let i = 0;
                i < req.files.length;
                i += UPLOAD_CONCURRENCY
            ) {

                const currentBatch = req.files.slice(
                    i,
                    i + UPLOAD_CONCURRENCY
                );

                const results = await Promise.allSettled(
                    currentBatch.map(file => processFile(file))
                );

                const failed = results.find(
                    result => result.status === "rejected"
                );

                if (failed) {
                    throw failed.reason;
                }
            }

            console.log(
                "Upload successful:",
                savedFiles.length,
                "files"
            );

            return res.json({
                success: true,
                message: "Documents uploaded successfully!",
                batchId: batchId,
                customerRegId: customerRegId,
                files: savedFiles
            });

        } catch (error) {
            console.error("Upload error:", error.message);

            // Roll back cloud files
            if (uploadedPaths.length > 0) {
                const { error: rollbackStorageError } =
                    await supabase.storage
                        .from(BUCKET)
                        .remove(uploadedPaths);

                if (rollbackStorageError) {
                    console.error(
                        "Storage rollback error:",
                        rollbackStorageError.message
                    );
                }
            }

            // Roll back database records
            if (savedIds.length > 0) {
                const { error: rollbackDbError } = await supabase
                    .from("customer_files")
                    .delete()
                    .in("id", savedIds);

                if (rollbackDbError) {
                    console.error(
                        "Database rollback error:",
                        rollbackDbError.message
                    );
                }
            }

            return res.status(500).json({
                success: false,
                message: "Upload failed. Please try again."
            });

        } finally {
            // Clean temporary files
            await Promise.all(
                (req.files || []).map(file =>
                    fs.promises
                        .unlink(file.path)
                        .catch(() => {})
                )
            );
        }
    }
);

// Admin: View uploaded files
app.get("/api/files", verifyAdmin, async (req, res) => {
    try {
        await deleteExpiredFiles();

        const { data, error } = await supabase
            .from("customer_files")
            .select("*")
            .gt("expires_at", new Date().toISOString())
            .order("uploaded_at", { ascending: false });

        if (error) throw error;

        const files = data.map(file => ({
            id: file.id,
            name: file.file_name,
            uploadedAt: file.uploaded_at,
            expiresAt: file.expires_at,
            batchId: file.batch_id,
            customerRegId: file.customer_reg_id,
            downloadUrl:
                `/api/download/${encodeURIComponent(file.id)}`
        }));

        return res.json({
            success: true,
            files
        });

    } catch (error) {
        console.error("Load files error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Could not load files"
        });
    }
});

// Admin: Download file
app.get(
    "/api/download/:id",
    verifyAdmin,
    async (req, res) => {
        try {
            const { data: file, error: dbError } = await supabase
                .from("customer_files")
                .select("*")
                .eq("id", req.params.id)
                .single();

            if (dbError || !file) {
                return res.status(404).json({
                    success: false,
                    message: "File not found"
                });
            }

            if (
                new Date(file.expires_at).getTime() <= Date.now()
            ) {
                return res.status(410).json({
                    success: false,
                    message: "This file has expired"
                });
            }

            const { data, error } = await supabase.storage
                .from(BUCKET)
                .download(file.file_path);

            if (error) throw error;

            const buffer = Buffer.from(
                await data.arrayBuffer()
            );

            const safeName = file.file_name.replace(
                /["\r\n\\]/g,
                "_"
            );

            res.setHeader(
                "Content-Type",
                data.type || "application/octet-stream"
            );

            res.setHeader(
                "Content-Disposition",
                `attachment; filename="${safeName}"`
            );

            return res.send(buffer);

        } catch (error) {
            console.error("Download error:", error.message);

            return res.status(500).json({
                success: false,
                message: "Could not download file"
            });
        }
    }
);

// Admin: Delete file
app.delete(
    "/api/files/:id",
    verifyAdmin,
    async (req, res) => {
        try {
            const { data: file, error: dbError } = await supabase
                .from("customer_files")
                .select("*")
                .eq("id", req.params.id)
                .single();

            if (dbError || !file) {
                return res.status(404).json({
                    success: false,
                    message: "File not found"
                });
            }

            const { error: storageError } = await supabase
                .storage
                .from(BUCKET)
                .remove([file.file_path]);

            if (storageError) throw storageError;

            const { error } = await supabase
                .from("customer_files")
                .delete()
                .eq("id", file.id);

            if (error) throw error;

            return res.json({
                success: true,
                message: "File deleted successfully"
            });

        } catch (error) {
            console.error("Delete error:", error.message);

            return res.status(500).json({
                success: false,
                message: "Delete failed"
            });
        }
    }
);

// Error handling
app.use((err, req, res, next) => {
    console.error("Server error:", err.message);

    const statusCode =
        err instanceof multer.MulterError ? 400 : 400;

    return res.status(statusCode).json({
        success: false,
        message: err.message || "Something went wrong"
    });
});

// Start server
app.listen(PORT, async () => {
    console.log(`Server running at http://localhost:${PORT}`);

    try {
        const { data, error } = await supabase.storage.listBuckets();

        if (error) {
            console.error(
                "Supabase connection failed:",
                error.message
            );
        } else {
            console.log("Supabase connected successfully!");

            console.log(
                "Buckets:",
                data.map(bucket => bucket.name)
            );
        }

        await deleteExpiredFiles();

        // Cleanup every five minutes
        setInterval(deleteExpiredFiles, 5 * 60 * 1000);

    } catch (error) {
        console.error(
            "Server startup check failed:",
            error.message
        );
    }
});
