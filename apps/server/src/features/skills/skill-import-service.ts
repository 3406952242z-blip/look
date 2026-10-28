/**
 * Skill Import Service
 *
 * Parses and imports skills from external sources (GitHub repos, npm tarballs).
 * Skills follow the agentskills.io standard: a directory containing SKILL.md
 * (YAML frontmatter + markdown body) plus optional scripts/, references/, assets/.
 *
 * @module skill-import-service
 */

import yaml from "js-yaml";
import { Parser as TarParser } from "tar";

// ── Types ─────────────────────────────────────────────────────────────────

/** Parsed YAML frontmatter from SKILL.md */
export interface SkillManifest {
  name: string;
  description: string;
  license?: string;
  version?: string;
  author?: string;
  metadata?: Record<string, unknown>;
}

/** A single file included with the skill (scripts/, references/, assets/) */
export interface ImportedSkillFile {
  /** Relative path within the skill directory, e.g. "scripts/analyze.py" */
  filePath: string;
  /** Raw text content */
  content: string;
  /** Detected MIME type based on extension */
  mimeType: string;
}

/** Complete imported skill ready for persistence */
export interface ImportedSkill {
  manifest: SkillManifest;
  /** Full raw SKILL.md content (frontmatter + body) */
  skillContent: string;
  /** Associated files in scripts/, references/, assets/ */
  files: ImportedSkillFile[];
  /** Original URL the skill was imported from */
  sourceUrl: string;
}

/** Classification of an import URL */
export type ImportSourceType = "github" | "npm-tarball" | "zip" | "unknown";

// ── Error Types ───────────────────────────────────────────────────────────

export class SkillImportError extends Error {
  readonly code:
    | "manifest_not_found"
    | "manifest_parse_error"
    | "manifest_validation_error"
    | "github_fetch_error"
    | "tarball_extract_error"
    | "unsupported_source";

  constructor(code: SkillImportError["code"], message: string) {
    super(message);
    this.name = "SkillImportError";
    this.code = code;
  }
}

// ── MIME Type Detection ───────────────────────────────────────────────────

const EXTENSION_MIME_MAP: Record<string, string> = {
  ".py": "text/x-python",
  ".js": "text/javascript",
  ".ts": "text/typescript",
  ".tsx": "text/typescript",
  ".jsx": "text/javascript",
  ".sh": "text/x-shellscript",
  ".bash": "text/x-shellscript",
  ".zsh": "text/x-shellscript",
  ".md": "text/markdown",
  ".json": "application/json",
  ".yaml": "text/yaml",
  ".yml": "text/yaml",
  ".toml": "text/toml",
  ".xml": "application/xml",
  ".html": "text/html",
  ".css": "text/css",
  ".sql": "text/x-sql",
  ".r": "text/x-r",
  ".rb": "text/x-ruby",
  ".go": "text/x-go",
  ".rs": "text/x-rust",
  ".java": "text/x-java",
  ".kt": "text/x-kotlin",
  ".swift": "text/x-swift",
  ".c": "text/x-c",
  ".cpp": "text/x-c++",
  ".h": "text/x-c",
  ".txt": "text/plain",
  ".csv": "text/csv",
  ".env": "text/plain",
};

/** Binary extensions that should be skipped during text-based import */
const BINARY_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".bmp",
  ".ico",
  ".webp",
  ".svg",
  ".pdf",
  ".zip",
  ".tar",
  ".gz",
  ".tgz",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".eot",
  ".exe",
  ".dll",
  ".so",
  ".dylib",
  ".bin",
  ".wasm",
  ".mp3",
  ".mp4",
  ".wav",
  ".avi",
  ".mov",
]);

function detectMimeType(filePath: string): string {
  const ext = filePath.slice(filePath.lastIndexOf(".")).toLowerCase();
  return EXTENSION_MIME_MAP[ext] ?? "text/plain";
}

function isBinaryFile(filePath: string): boolean {
  const ext = filePath.slice(filePath.lastIndexOf(".")).toLowerCase();
  return BINARY_EXTENSIONS.has(ext);
}

// ── Frontmatter Parser ────────────────────────────────────────────────────

/**
 * Parse YAML frontmatter from SKILL.md content.
 *
 * Expects the file to start with `---` followed by YAML, then `---` to close.
 * Everything after the closing `---` is the markdown body.
 *
 * @throws SkillImportError if frontmatter is missing or invalid
 */
export function parseSkillManifest(skillMdContent: string): SkillManifest {
  const trimmed = skillMdContent.trimStart();

  if (!trimmed.startsWith("---")) {
    throw new SkillImportError(
      "manifest_parse_error",
      "Invalid SKILL.md: missing YAML frontmatter (file must start with '---')",
    );
  }

  // Find the closing --- (skip the opening one)
  const closingIndex = trimmed.indexOf("\n---", 3);
  if (closingIndex === -1) {
    throw new SkillImportError(
      "manifest_parse_error",
      "Invalid SKILL.md: missing closing '---' for YAML frontmatter",
    );
  }

  const yamlBlock = trimmed.slice(3, closingIndex).trim();
  if (!yamlBlock) {
    throw new SkillImportError(
      "manifest_parse_error",
      "Invalid SKILL.md: empty YAML frontmatter block",
    );
  }

  let parsed: unknown;
  try {
    parsed = yaml.load(yamlBlock);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new SkillImportError(
      "manifest_parse_error",
      `Invalid SKILL.md: YAML parse error - ${message}`,
    );
  }

  if (!parsed || typeof parsed !== "object") {
    throw new SkillImportError(
      "manifest_parse_error",
      "Invalid SKILL.md: frontmatter must be a YAML mapping",
    );
  }

  const raw = parsed as Record<string, unknown>;

  // Validate required fields
  if (!raw.name || typeof raw.name !== "string") {
    throw new SkillImportError(
      "manifest_validation_error",
      "Invalid SKILL.md frontmatter: missing required field 'name'",
    );
  }
  if (!raw.description || typeof raw.description !== "string") {
    throw new SkillImportError(
      "manifest_validation_error",
      "Invalid SKILL.md frontmatter: missing required field 'description'",
    );
  }

  const manifest: SkillManifest = {
    name: raw.name,
    description: raw.description,
  };

  // Only assign optional fields when present (exactOptionalPropertyTypes)
  if (typeof raw.license === "string") manifest.license = raw.license;
  if (typeof raw.version === "string") manifest.version = raw.version;
  if (typeof raw.author === "string") manifest.author = raw.author;
  if (isPlainObject(raw.metadata)) {
    manifest.metadata = raw.metadata as Record<string, unknown>;
  }

  return manifest;
}

// ── URL Type Detection ────────────────────────────────────────────────────

/**
 * Detect the import source type from a URL string.
 *
 * - GitHub: matches github.com/{owner}/{repo}
 * - npm tarball: ends with .tgz/.tar.gz, or contains registry.npmjs.org
 * - zip: ends with .zip or .skill
 * - unknown: anything else
 */
export function detectImportSource(url: string): ImportSourceType {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "unknown";
  }

  const hostname = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname.toLowerCase();

  // GitHub detection
  if (hostname === "github.com" || hostname === "www.github.com") {
    return "github";
  }

  // npm tarball detection
  if (hostname === "registry.npmjs.org") {
    return "npm-tarball";
  }
  if (pathname.endsWith(".tgz") || pathname.endsWith(".tar.gz")) {
    return "npm-tarball";
  }

  // ZIP detection (future support)
  if (pathname.endsWith(".zip") || pathname.endsWith(".skill")) {
    return "zip";
  }

  return "unknown";
}

// ── GitHub Importer ───────────────────────────────────────────────────────

/** Parsed components from a GitHub URL */
interface GitHubUrlInfo {
  owner: string;
  repo: string;
  /** Optional path within the repo, e.g. "skills/my-skill" */
  path: string;
  /** Branch/ref extracted from the URL, e.g. "main" */
  ref: string | null;
}

/** GitHub Contents API response item */
interface GitHubContentItem {
  name: string;
  path: string;
  type: "file" | "dir" | "symlink" | "submodule";
  download_url: string | null;
  size: number;
}

/**
 * Parse a GitHub URL into its constituent parts.
 *
 * Supported formats:
 * - https://github.com/owner/repo
 * - https://github.com/owner/repo/tree/main/path/to/skill
 * - https://github.com/owner/repo/tree/branch/path
 */
function parseGitHubUrl(url: string): GitHubUrlInfo {
  const parsed = new URL(url);
  const segments = parsed.pathname.split("/").filter((s) => s.length > 0);

  if (segments.length < 2) {
    throw new SkillImportError(
      "github_fetch_error",
      `Invalid GitHub URL: expected github.com/{owner}/{repo}, got: ${url}`,
    );
  }

  const owner = segments[0]!;
  const repo = segments[1]!.replace(/\.git$/, "");

  // Default: root of the repo, no specific ref
  let ref: string | null = null;
  let path = "";

  // Handle /tree/{ref}/... or /blob/{ref}/... patterns
  if (
    segments.length >= 4 &&
    (segments[2] === "tree" || segments[2] === "blob")
  ) {
    ref = segments[3]!;
    path = segments.slice(4).join("/");
  } else if (segments.length > 2) {
    // Fallback: treat remaining segments as a path
    path = segments.slice(2).join("/");
  }

  return { owner, repo, ref, path };
}

/**
 * Fetch a resource from the GitHub API with rate-limit awareness.
 *
 * @throws SkillImportError on non-2xx responses
 */
async function githubApiFetch(url: string): Promise<Response> {
  console.log(`[skill-import] GitHub API request: ${url}`);

  const response = await fetch(url, {
    headers: {
      Accept: "application/vnd.github.v3+json",
      "User-Agent": "Loomic-Skill-Importer/1.0",
    },
  });

  if (!response.ok) {
    // Provide helpful messages for common error codes
    const rateLimitRemaining = response.headers.get("x-ratelimit-remaining");
    if (response.status === 403 && rateLimitRemaining === "0") {
      const resetTime = response.headers.get("x-ratelimit-reset");
      const resetDate = resetTime
        ? new Date(Number(resetTime) * 1000).toISOString()
        : "unknown";
      throw new SkillImportError(
        "github_fetch_error",
        `GitHub API rate limit exceeded. Resets at ${resetDate}. Consider using a GitHub token.`,
      );
    }

    if (response.status === 404) {
      throw new SkillImportError(
        "github_fetch_error",
        `GitHub repository or path not found: ${url}`,
      );
    }

    throw new SkillImportError(
      "github_fetch_error",
      `Failed to fetch GitHub repository: HTTP ${response.status} ${response.statusText}`,
    );
  }

  return response;
}

/**
 * List directory contents using the GitHub Contents API.
 */
async function listGitHubDirectory(
  owner: string,
  repo: string,
  path: string,
  ref: string | null,
): Promise<GitHubContentItem[]> {
  const encodedPath = path
    ? `/${encodeURIComponent(path).replace(/%2F/g, "/")}`
    : "";
  let apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents${encodedPath}`;
  if (ref) {
    apiUrl += `?ref=${encodeURIComponent(ref)}`;
  }

  const response = await githubApiFetch(apiUrl);
  const data: unknown = await response.json();

  if (!Array.isArray(data)) {
    // Single file response — wrap as array for consistent handling
    return [data as GitHubContentItem];
  }

  return data as GitHubContentItem[];
}

/**
 * Download a file's text content from its download_url.
 */
/**
 * raw.githubusercontent.com is blackholed on some networks (connect timeouts,
 * no cross-address fallback in undici). The same bytes are served by jsDelivr's
 * GitHub mirror, so every download can fall back to it.
 */
function jsDelivrMirror(rawUrl: string): string | null {
  const match = rawUrl.match(
    /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/,
  );
  if (!match) return null;
  const [, owner, repo, ref, filePath] = match;
  return `https://cdn.jsdelivr.net/gh/${owner}/${repo}@${ref}/${filePath}`;
}

/** Directive names that never carry skill payload. */
const SKIP_IMPORT_DIRS = new Set([
  "node_modules",
  ".git",
  ".github",
  "dist",
  "build",
  "coverage",
  "__pycache__",
  "vendor",
  ".venv",
  "venv",
]);

const MAX_IMPORT_FILES = 80;
const MAX_IMPORT_FILE_BYTES = 512 * 1024;
const MAX_IMPORT_TOTAL_BYTES = 8 * 1024 * 1024;

type ImportBudget = { files: number; bytes: number };

const DOWNLOAD_TIMEOUT_MS = 12_000;
const PROBE_TIMEOUT_MS = 3_000;

/**
 * One reachability check per process. When raw.githubusercontent.com is
 * blackholed, trying it first for every file would burn a full timeout each
 * time — a 27-file skill then takes minutes and the client gives up.
 */
let rawHostReachable: boolean | null = null;

async function isRawHostReachable(): Promise<boolean> {
  if (rawHostReachable !== null) return rawHostReachable;
  try {
    const response = await fetch("https://raw.githubusercontent.com/", {
      method: "HEAD",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    rawHostReachable = response.status > 0;
  } catch {
    rawHostReachable = false;
  }
  console.log(
    `[skill-import] raw.githubusercontent.com reachable: ${rawHostReachable}`,
  );
  return rawHostReachable;
}

async function downloadGitHubFile(downloadUrl: string): Promise<string> {
  const mirror = jsDelivrMirror(downloadUrl);
  const rawFirst = await isRawHostReachable();
  const attempts = mirror
    ? rawFirst
      ? [downloadUrl, mirror]
      : [mirror, downloadUrl]
    : [downloadUrl];
  const failures: string[] = [];

  for (const url of attempts) {
    const host = (() => {
      try {
        return new URL(url).host;
      } catch {
        return url;
      }
    })();
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "Loomic-Skill-Importer/1.0" },
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      });
      if (response.ok) return await response.text();
      failures.push(`${host} HTTP ${response.status}`);
      if (response.status === 404) break;
    } catch (error) {
      failures.push(`${host} ${(error as Error).message}`);
    }
  }

  throw new SkillImportError(
    "github_fetch_error",
    `Could not download ${downloadUrl} (${failures.join("; ")}). Retry the import.`,
  );
}

/**
 * Recursively collect files from a GitHub directory that match
 * the allowed subdirectory pattern (scripts/, references/, assets/).
 */
/**
 * Recursively collect a skill's files from every subdirectory, skipping vendored
 * noise and enforcing ImportBudget. Directory names are not prescribed: real
 * skills park payload under canvas-fonts/, themes/, templates/…
 * (skill_files_file_path_check was relaxed for this in migration 20261028120000;
 * it still refuses absolute paths and traversal, so only relative paths are built).
 */
async function collectGitHubFiles(
  owner: string,
  repo: string,
  basePath: string,
  ref: string | null,
  parentRelative: string,
  budget: ImportBudget,
): Promise<ImportedSkillFile[]> {
  const items = await listGitHubDirectory(owner, repo, basePath, ref);
  const files: ImportedSkillFile[] = [];
  const downloads: {
    relativePath: string;
    downloadUrl: string;
    name: string;
  }[] = [];

  for (const item of items) {
    const relativePath = parentRelative
      ? `${parentRelative}/${item.name}`
      : item.name;

    if (item.type === "file") {
      if (isBinaryFile(item.name)) {
        continue;
      }
      if (!item.download_url) {
        console.warn(`[skill-import] No download URL for file: ${item.path}`);
        continue;
      }
      if (
        budget.files + downloads.length >= MAX_IMPORT_FILES ||
        budget.bytes >= MAX_IMPORT_TOTAL_BYTES
      ) {
        console.warn(
          `[skill-import] Import budget reached, skipping ${relativePath}`,
        );
        continue;
      }
      downloads.push({
        relativePath,
        downloadUrl: item.download_url,
        name: item.name,
      });
    } else if (item.type === "dir") {
      if (SKIP_IMPORT_DIRS.has(item.name.toLowerCase())) continue;
      const nested = await collectGitHubFiles(
        owner,
        repo,
        item.path,
        ref,
        relativePath,
        budget,
      );
      files.push(...nested);
    }
  }

  // Fetch this directory's files 8 at a time — sequential downloads dominated
  // import time on skills with 20+ files.
  for (let i = 0; i < downloads.length; i += 8) {
    const batch = downloads.slice(i, i + 8);
    const results = await Promise.all(
      batch.map(async (entry) => {
        try {
          return {
            ...entry,
            content: await downloadGitHubFile(entry.downloadUrl),
          };
        } catch (error) {
          console.warn(
            `[skill-import] Skipping ${entry.relativePath}: ${(error as Error).message}`,
          );
          return null;
        }
      }),
    );

    for (const result of results) {
      if (!result) continue;
      if (result.content.length > MAX_IMPORT_FILE_BYTES) {
        console.warn(
          `[skill-import] Skipping oversized file: ${result.relativePath} (${result.content.length} bytes)`,
        );
        continue;
      }
      budget.files += 1;
      budget.bytes += result.content.length;
      files.push({
        filePath: result.relativePath,
        content: result.content,
        mimeType: detectMimeType(result.name),
      });
    }
  }

  return files;
}

/**
 * Import a skill from a GitHub repository URL.
 *
 * Supports URLs pointing to:
 * - A repo root containing SKILL.md
 * - A subdirectory within a repo containing SKILL.md
 *
 * Downloads SKILL.md and all files under scripts/, references/, assets/.
 */
export async function importFromGitHub(
  repoUrl: string,
): Promise<ImportedSkill> {
  const { owner, repo, path, ref } = parseGitHubUrl(repoUrl);
  console.log(
    `[skill-import] Importing from GitHub: ${owner}/${repo} path="${path}" ref="${ref ?? "default"}"`,
  );

  // Step 1: List the target directory contents
  const contents = await listGitHubDirectory(owner, repo, path, ref);

  // Step 2: Find SKILL.md
  const skillMdItem = contents.find(
    (item) => item.type === "file" && item.name.toUpperCase() === "SKILL.MD",
  );

  if (!skillMdItem?.download_url) {
    throw new SkillImportError(
      "manifest_not_found",
      `SKILL.md not found in repository: ${owner}/${repo}/${path}`,
    );
  }

  const skillContent = await downloadGitHubFile(skillMdItem.download_url);
  const manifest = parseSkillManifest(skillContent);

  console.log(
    `[skill-import] Parsed manifest: name="${manifest.name}" version="${manifest.version ?? "unversioned"}"`,
  );

  // Step 3: Collect files from every subdirectory, skipping vendored noise and
  // enforcing the caps in ImportBudget. Directory names are not prescribed —
  // real skills park their payload under canvas-fonts/, themes/, templates/…
  // The matching relaxation of skill_files_file_path_check is migration
  // 20261028120000_widen_skill_files_paths.sql (applied 2026-10-28); the
  // constraint still refuses traversal and absolute paths, so keep collecting
  // relative paths only.
  const files: ImportedSkillFile[] = [];
  const budget: ImportBudget = { files: 0, bytes: 0 };
  const skippedDirs: string[] = [];

  for (const item of contents) {
    if (item.type !== "dir") continue;
    if (SKIP_IMPORT_DIRS.has(item.name.toLowerCase())) {
      skippedDirs.push(item.name);
      continue;
    }

    const dirFiles = await collectGitHubFiles(
      owner,
      repo,
      item.path,
      ref,
      item.name,
      budget,
    );
    files.push(...dirFiles);
  }

  // Root-level companion files (LICENSE.txt, test_cases.md, scripts that sit
  // next to SKILL.md). They used to be dropped: only subdirectories were walked,
  // so licence provenance and test fixtures never reached the database.
  for (const item of contents) {
    if (item.type !== "file" || !item.download_url) continue;
    if (item.name.toUpperCase() === "SKILL.MD") continue;
    if (isBinaryFile(item.name)) continue;
    if (
      budget.files >= MAX_IMPORT_FILES ||
      budget.bytes >= MAX_IMPORT_TOTAL_BYTES
    ) {
      break;
    }
    try {
      const content = await downloadGitHubFile(item.download_url);
      if (content.length > MAX_IMPORT_FILE_BYTES) continue;
      budget.files += 1;
      budget.bytes += content.length;
      files.push({
        filePath: item.name,
        content,
        mimeType: detectMimeType(item.name),
      });
    } catch (error) {
      console.warn(
        `[skill-import] Skipping root file ${item.name}: ${(error as Error).message}`,
      );
    }
  }

  if (skippedDirs.length > 0) {
    console.log(
      `[skill-import] Skipped vendored directories: ${skippedDirs.join(", ")}`,
    );
  }

  console.log(
    `[skill-import] GitHub import complete: ${files.length} files collected from ${owner}/${repo}`,
  );

  return {
    manifest,
    skillContent,
    files,
    sourceUrl: repoUrl,
  };
}

// ── Tarball Importer ──────────────────────────────────────────────────────

/** In-memory file extracted from a tarball */
interface TarballEntry {
  /** Path within the tarball (after stripping the root prefix) */
  path: string;
  /** Raw text content */
  content: string;
}

/**
 * Extract text files from a .tgz/.tar.gz tarball in memory.
 *
 * npm tarballs typically have a `package/` prefix on all paths;
 * this is automatically detected and stripped.
 */
async function extractTarballEntries(buffer: Buffer): Promise<TarballEntry[]> {
  return new Promise((resolve, reject) => {
    const entries: TarballEntry[] = [];
    let rootPrefix: string | null = null;

    const parser = new TarParser({
      // Let tar auto-detect gzip compression
      onReadEntry(entry) {
        const entryPath = entry.path;

        // Skip directories
        if (entry.type === "Directory") {
          // Detect root prefix from first directory (e.g. "package/")
          if (rootPrefix === null && entryPath.endsWith("/")) {
            rootPrefix = entryPath;
          }
          entry.resume();
          return;
        }

        // Only process regular files
        if (entry.type !== "File") {
          entry.resume();
          return;
        }

        // Collect the entry's data chunks
        const chunks: Buffer[] = [];
        entry.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
        });
        entry.on("end", () => {
          const fullContent = Buffer.concat(chunks);

          // Detect root prefix from first file if we haven't seen a directory
          if (rootPrefix === null) {
            const firstSlash = entryPath.indexOf("/");
            if (firstSlash !== -1) {
              rootPrefix = entryPath.slice(0, firstSlash + 1);
            }
          }

          entries.push({
            path: entryPath,
            content: fullContent.toString("utf-8"),
          });
        });
      },
    });

    parser.on("error", (err: Error) => {
      reject(
        new SkillImportError(
          "tarball_extract_error",
          `Failed to extract tarball: ${err.message}`,
        ),
      );
    });

    parser.on("end", () => {
      // Strip root prefix from all paths if one was detected
      if (rootPrefix) {
        for (const entry of entries) {
          if (entry.path.startsWith(rootPrefix)) {
            entry.path = entry.path.slice(rootPrefix.length);
          }
        }
      }

      resolve(entries);
    });

    // Feed the buffer into the parser
    parser.write(buffer);
    parser.end();
  });
}

/**
 * Import a skill from a .tgz/.tar.gz URL (typically an npm tarball).
 *
 * Downloads the tarball, extracts SKILL.md, and collects files under
 * scripts/, references/, assets/.
 */
export async function importFromTarballUrl(
  url: string,
): Promise<ImportedSkill> {
  console.log(`[skill-import] Downloading tarball: ${url}`);

  const response = await fetch(url, {
    headers: { "User-Agent": "Loomic-Skill-Importer/1.0" },
  });

  if (!response.ok) {
    throw new SkillImportError(
      "tarball_extract_error",
      `Failed to download tarball: HTTP ${response.status} ${response.statusText} for ${url}`,
    );
  }

  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  console.log(
    `[skill-import] Tarball downloaded: ${(buffer.length / 1024).toFixed(1)} KB, extracting...`,
  );

  const entries = await extractTarballEntries(buffer);

  // Find SKILL.md (case-insensitive, at the root level after prefix stripping)
  const skillMdEntry = entries.find((e) => e.path.toUpperCase() === "SKILL.MD");

  // Also look for SKILL.md in subdirectories (multi-skill packages like skills/xxx/SKILL.md)
  const nestedSkillMd = !skillMdEntry
    ? entries.find((e) => /\/SKILL\.MD$/i.test(e.path))
    : null;

  // Fallback: use README.md + package.json when no SKILL.md exists
  const readmeEntry = entries.find((e) => e.path.toUpperCase() === "README.MD");
  const pkgJsonEntry = entries.find((e) => e.path === "package.json");

  const effectiveSkillMd = skillMdEntry ?? nestedSkillMd;

  let manifest: SkillManifest;
  let skillContent: string;

  if (effectiveSkillMd) {
    manifest = parseSkillManifest(effectiveSkillMd.content);
    skillContent = effectiveSkillMd.content;
  } else if (pkgJsonEntry) {
    // Fallback: build manifest from package.json + use README as content
    let pkgJson: Record<string, unknown>;
    try {
      pkgJson = JSON.parse(pkgJsonEntry.content) as Record<string, unknown>;
    } catch {
      throw new SkillImportError(
        "manifest_parse_error",
        `Failed to parse package.json in tarball: ${url}`,
      );
    }
    const pkgName = (pkgJson.name as string) ?? "unknown-skill";
    const shortName = pkgName.replace(/^@[^/]+\//, ""); // strip scope
    manifest = {
      name: shortName,
      description: (pkgJson.description as string) ?? "Imported from npm",
    };
    if (pkgJson.version) manifest.version = pkgJson.version as string;
    if (pkgJson.license) manifest.license = pkgJson.license as string;
    if (typeof pkgJson.author === "string") manifest.author = pkgJson.author;
    else if (
      pkgJson.author &&
      typeof (pkgJson.author as any).name === "string"
    ) {
      manifest.author = (pkgJson.author as any).name;
    }

    // Use README.md as skill content, or a minimal placeholder
    skillContent =
      readmeEntry?.content ?? `# ${shortName}\n\n${manifest.description}`;

    console.log(
      `[skill-import] No SKILL.md found, using package.json + README.md fallback for "${shortName}"`,
    );
  } else {
    throw new SkillImportError(
      "manifest_not_found",
      `Neither SKILL.md nor package.json found in tarball: ${url}`,
    );
  }

  console.log(
    `[skill-import] Parsed tarball manifest: name="${manifest.name}" version="${manifest.version ?? "unversioned"}"`,
  );

  // Collect files from allowed subdirectories
  const ALLOWED_DIR_PATTERN = /^(scripts|references|assets)\//i;

  const files: ImportedSkillFile[] = entries
    .filter((entry) => {
      // Must be in an allowed subdirectory
      if (!ALLOWED_DIR_PATTERN.test(entry.path)) return false;
      // Must not be binary
      if (isBinaryFile(entry.path)) return false;
      return true;
    })
    .map((entry) => ({
      filePath: entry.path,
      content: entry.content,
      mimeType: detectMimeType(entry.path),
    }));

  console.log(
    `[skill-import] Tarball import complete: ${files.length} files collected from ${url}`,
  );

  return {
    manifest,
    skillContent,
    files,
    sourceUrl: url,
  };
}

// ── Main Entry Point ──────────────────────────────────────────────────────

/**
 * Import a skill from a URL. Automatically detects the source type and
 * delegates to the appropriate importer.
 *
 * @param url GitHub repo URL or tarball URL
 * @returns Parsed skill with manifest, content, and associated files
 * @throws SkillImportError for all import failures
 *
 * @example
 * ```ts
 * const skill = await importSkillFromUrl("https://github.com/user/repo/tree/main/skills/my-skill");
 * console.log(skill.manifest.name); // "my-skill"
 * ```
 */
export async function importSkillFromUrl(url: string): Promise<ImportedSkill> {
  const source = detectImportSource(url);

  console.log(
    `[skill-import] Import requested: url="${url}" detected="${source}"`,
  );

  switch (source) {
    case "github":
      return importFromGitHub(url);

    case "npm-tarball":
      return importFromTarballUrl(url);

    case "zip":
      // TODO: Implement ZIP support when needed
      throw new SkillImportError(
        "unsupported_source",
        "ZIP import is not yet supported. Use a GitHub URL or npm tarball (.tgz) instead.",
      );

    case "unknown":
      throw new SkillImportError(
        "unsupported_source",
        `Unsupported import URL format: ${url}. Supported: GitHub repos, npm tarballs (.tgz/.tar.gz)`,
      );
  }
}

// ── Utilities ─────────────────────────────────────────────────────────────

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
