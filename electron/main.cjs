const { app, BrowserWindow, Menu, protocol, shell } = require("electron");
const { extname, resolve, sep } = require("node:path");
const { readFile } = require("node:fs/promises");

const SCHEME = "lexical";
const DIST_ROOT = resolve(__dirname, "..", "dist");
const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".gz": "application/gzip",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: {
      corsEnabled: true,
      secure: true,
      standard: true,
      supportFetchAPI: true,
    },
  },
]);

function bundledAssetPath(requestUrl) {
  const url = new URL(requestUrl);
  if (url.host !== "app") return null;

  const pathname = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
  const assetPath = resolve(DIST_ROOT, `.${pathname}`);
  if (assetPath !== DIST_ROOT && !assetPath.startsWith(`${DIST_ROOT}${sep}`)) return null;
  return assetPath;
}

async function serveBundledAsset(request) {
  const assetPath = bundledAssetPath(request.url);
  if (!assetPath) return new Response("Not found", { status: 404 });

  try {
    const contents = await readFile(assetPath);
    const type = MIME_TYPES[extname(assetPath).toLowerCase()] || "application/octet-stream";
    return new Response(contents, { headers: { "Content-Type": type } });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

function createWindow() {
  const window = new BrowserWindow({
    backgroundColor: "#f4f6ff",
    height: 900,
    icon: resolve(__dirname, "..", "build", "icon.ico"),
    minHeight: 680,
    minWidth: 1040,
    show: false,
    title: "Lexical Labyrinth",
    width: 1440,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    const destination = new URL(url);
    if (destination.hostname === "www.google.com" && destination.pathname === "/search") {
      shell.openExternal(destination.toString());
    }
    return { action: "deny" };
  });

  window.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(`${SCHEME}://app/`)) {
      event.preventDefault();
      if (url.startsWith("https://")) shell.openExternal(url);
    }
  });

  window.once("ready-to-show", () => window.show());
  window.loadURL(`${SCHEME}://app/index.html`);
}

app.whenReady().then(() => {
  app.setAppUserModelId("com.lexicallabyrinth.desktop");
  Menu.setApplicationMenu(null);
  protocol.handle(SCHEME, serveBundledAsset);
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
