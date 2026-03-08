/**
 * Load env before any other app code runs.
 * In ESM, static imports are hoisted, so this module must be the first import
 * in server.js so that process.env is set before email.js and other modules read it.
 */
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const nodeEnv = process.env.NODE_ENV || "development";

dotenv.config({ path: path.join(rootDir, ".env") });
dotenv.config({ path: path.join(rootDir, `.env.${nodeEnv}`) });
