import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const srcDir = path.join(root, "src");
const distDir = path.join(root, "dist");
const zipPath = path.join(root, "craigslist-alerts.zip");

const FILES = [
  "manifest.json",
  "background.js",
  "content.js",
  "popup.html",
  "popup.css",
  "popup.js",
];

function rm(target) {
  fs.rmSync(target, { recursive: true, force: true });
}

function copyFile(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dest = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(src, dest);
    else copyFile(src, dest);
  }
}

function clean() {
  rm(distDir);
  rm(zipPath);
}

function buildDist() {
  clean();
  fs.mkdirSync(distDir, { recursive: true });

  for (const file of FILES) {
    const from = path.join(srcDir, file);
    if (!fs.existsSync(from)) {
      throw new Error(`Missing source file: src/${file}`);
    }
    copyFile(from, path.join(distDir, file));
  }

  const iconsFrom = path.join(srcDir, "icons");
  if (!fs.existsSync(iconsFrom)) {
    throw new Error("Missing source folder: src/icons");
  }
  copyDir(iconsFrom, path.join(distDir, "icons"));

  const libFrom = path.join(srcDir, "lib");
  if (fs.existsSync(libFrom)) {
    copyDir(libFrom, path.join(distDir, "lib"));
  }
}

function zipDist() {
  rm(zipPath);

  // Prefer PowerShell Compress-Archive on Windows; fall back to best-effort.
  if (process.platform === "win32") {
    const ps = `
      Compress-Archive -Path '${distDir.replace(/'/g, "''")}\\*' -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force
    `;
    execFileSync(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps],
      { stdio: "inherit" }
    );
    return;
  }

  // Unix: use zip if available
  try {
    execFileSync("zip", ["-r", zipPath, "."], { cwd: distDir, stdio: "inherit" });
  } catch {
    console.warn("zip CLI not found; dist/ was built but .zip was not created.");
  }
}

const cleanOnly = process.argv.includes("--clean-only");
if (cleanOnly) {
  clean();
  console.log("Cleaned dist/ and zip.");
  process.exit(0);
}

buildDist();
zipDist();

console.log("Build complete:");
console.log(`  ${distDir}`);
console.log(`  ${zipPath}`);
console.log("Load unpacked: choose the dist/ folder in chrome://extensions");
