const { app, BrowserWindow, ipcMain, safeStorage, session, shell } = require("electron");
const { fileURLToPath, pathToFileURL } = require("node:url");
const path = require("node:path");
const { createPlanner } = require("./core.cjs");
const { createGeminiPlanner } = require("./gemini.cjs");
const { createMistralPlanner } = require("./mistral.cjs");
const { createProviderKeyStore } = require("./secrets.cjs");

const providerConfig = Object.freeze({
  gemini: { label: "Gemini", keyPage: "https://aistudio.google.com/api-keys" },
  mistral: { label: "Mistral", keyPage: "https://console.mistral.ai/api-keys/" },
});

const isDevelopment = !app.isPackaged && Boolean(process.env.NEXROUTE_DEV_URL);
const devUrl = isDevelopment ? new URL(process.env.NEXROUTE_DEV_URL) : null;
const appHtmlPath = path.resolve(app.getAppPath(), "dist/index.html");
const hasSingleInstanceLock = app.requestSingleInstanceLock();
let mainWindow;
let planner;
let providerKeyStores;
let aiPlanners;

if (isDevelopment && (devUrl.origin !== "http://127.0.0.1:5173" || devUrl.pathname !== "/")) {
  throw new Error("NexRoute development renderer must use its local Vite origin.");
}

app.setName("NexRoute");
if (!hasSingleInstanceLock) app.quit();

if (process.platform === "win32") {
  app.setAppUserModelId("dev.nexroute.desktop");
}

app.on("second-instance", () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

function expectedAppUrl() {
  return isDevelopment ? devUrl.href : pathToFileURL(appHtmlPath).href;
}

function isTrustedUrl(value) {
  try {
    const candidate = new URL(value);
    if (isDevelopment) {
      return candidate.origin === devUrl.origin && candidate.pathname === "/";
    }
    return candidate.protocol === "file:" && path.resolve(fileURLToPath(candidate)) === appHtmlPath;
  } catch {
    return false;
  }
}

function assertTrustedSender(event) {
  if (
    !mainWindow ||
    event.sender !== mainWindow.webContents ||
    event.senderFrame !== mainWindow.webContents.mainFrame ||
    !isTrustedUrl(event.senderFrame.url)
  ) {
    throw new Error("Request rejected: untrusted application frame.");
  }
}

function registerHandlers() {
  ipcMain.handle("plans:list", (event) => {
    assertTrustedSender(event);
    return planner.getPlans();
  });
  ipcMain.handle("plans:create", (event, input) => {
    assertTrustedSender(event);
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new Error("Project brief is invalid.");
    }
    if (typeof input.provider !== "string" || !Object.hasOwn(providerConfig, input.provider)) {
      throw new Error("Choose a supported AI provider.");
    }
    return planner.createPlan(input.idea, input.daysAvailable, input.provider);
  });
  ipcMain.handle("plans:delete", (event, planId) => {
    assertTrustedSender(event);
    return planner.deletePlan(planId);
  });
  ipcMain.handle("providers:status", async (event) => {
    assertTrustedSender(event);
    const statuses = {};
    for (const [provider, store] of Object.entries(providerKeyStores)) {
      statuses[provider] = { configured: Boolean(await store.get()) };
    }
    return statuses;
  });
  ipcMain.handle("providers:key-save", (event, input) => {
    assertTrustedSender(event);
    if (
      !input ||
      typeof input !== "object" ||
      Array.isArray(input) ||
      input.consent !== true ||
      typeof input.provider !== "string" ||
      !Object.hasOwn(providerConfig, input.provider)
    ) {
      throw new Error("Choose a supported provider and accept its data-use notice before saving a key.");
    }
    return providerKeyStores[input.provider].save(input.apiKey).then(() => ({ configured: true }));
  });
  ipcMain.handle("providers:key-remove", async (event, provider) => {
    assertTrustedSender(event);
    if (typeof provider !== "string" || !Object.hasOwn(providerConfig, provider)) {
      throw new Error("Choose a supported AI provider.");
    }
    await providerKeyStores[provider].remove();
    return { configured: false };
  });
  ipcMain.handle("providers:open-key-page", (event, provider) => {
    assertTrustedSender(event);
    if (typeof provider !== "string" || !Object.hasOwn(providerConfig, provider)) {
      throw new Error("Choose a supported AI provider.");
    }
    return shell.openExternal(providerConfig[provider].keyPage);
  });
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 850,
    minHeight: 640,
    title: "NexRoute",
    backgroundColor: "#08090a",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: !app.isPackaged,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!isTrustedUrl(url)) event.preventDefault();
  });
  mainWindow.webContents.on("will-attach-webview", (event) => event.preventDefault());
  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  const page = expectedAppUrl();
  if (isDevelopment) {
    mainWindow.loadURL(page);
  } else {
    mainWindow.loadFile(appHtmlPath);
  }
}

app.whenReady().then(() => {
  if (!hasSingleInstanceLock) return;
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });

  const userDataPath = app.getPath("userData");
  providerKeyStores = {
    gemini: createProviderKeyStore({
      safeStorage,
      storePath: path.join(userDataPath, "gemini-api-key.json"),
      providerName: "Gemini",
    }),
    mistral: createProviderKeyStore({
      safeStorage,
      storePath: path.join(userDataPath, "mistral-api-key.json"),
      providerName: "Mistral",
    }),
  };
  aiPlanners = {
    gemini: createGeminiPlanner({ getApiKey: () => providerKeyStores.gemini.get() }),
    mistral: createMistralPlanner({ getApiKey: () => providerKeyStores.mistral.get() }),
  };
  planner = createPlanner({
    storePath: path.join(app.getPath("userData"), "plans.json"),
    aiGenerator: (idea, daysAvailable, provider) => aiPlanners[provider](idea, daysAvailable),
  });
  registerHandlers();
  createMainWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
