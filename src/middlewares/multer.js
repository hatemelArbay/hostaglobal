import multer from "multer";

// Store files in memory to send directly to Cloudinary
const storage = multer.memoryStorage();

// Configure multer with file size limits
export const upload = multer({ 
  storage,
  limits: {
    fileSize: 100 * 1024 * 1024, // 100MB limit per file (for videos)
    files: 50 // Maximum 50 files total (20 images + 10 videos + 10 legal papers + 10 building images)
  },
  fileFilter: (req, file, cb) => {
    // Accept all file types (you can add validation here if needed)
    cb(null, true);
  }
});
