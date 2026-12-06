// Lightweight setup for pure worker unit tests (no DB or Redis reset).
import { applyTestEnv } from "../../testing/test-env.js";

applyTestEnv({ createPhotoDir: false, unit: true });
