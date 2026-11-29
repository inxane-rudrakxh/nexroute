const { app, BrowserWindow, ipcMain, safeStorage, session } = require("electron");
const { fileURLToPath, pathToFileURL } = require("node:url");
const path = require("node:path");
const { createAccountClient } = require("./account.cjs");

const isDevelopment = !app.isPackaged && Boolean(process.env.NEXROUTE_DEV_URL);
const devUrl = isDevelopment ? new URL(process.env.NEXROUTE_DEV_URL) : null;
const appHtmlPath = path.resolve(app.getAppPath(), "dist/index.html");
const accountServiceUrl = process.env.NEXROUTE_API_URL ?? (isDevelopment ? "http://127.0.0.1:4174/" : undefined);
const hasSingleInstanceLock = app.requestSingleInstanceLock();
let mainWindow;
let accountClient;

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
  ipcMain.handle("account:signup", (event, credentials) => {
    assertTrustedSender(event);
    return accountClient.signUp(credentials);
  });
  ipcMain.handle("account:login", (event, credentials) => {
    assertTrustedSender(event);
    return accountClient.signIn(credentials);
  });
  ipcMain.handle("account:logout", (event) => {
    assertTrustedSender(event);
    return accountClient.signOut();
  });
  ipcMain.handle("account:delete", (event, password) => {
    assertTrustedSender(event);
    if (typeof password !== "string" || password.length > 128) {
      throw new Error("Enter your password to delete this account.");
    }
    return accountClient.deleteAccount(password);
  });
  ipcMain.handle("account:current", (event) => {
    assertTrustedSender(event);
    return accountClient.getAccount();
  });
  ipcMain.handle("plans:list", (event) => {
    assertTrustedSender(event);
    return accountClient.getPlans();
  });
  ipcMain.handle("plans:create", (event, input) => {
    assertTrustedSender(event);
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new Error("Project brief is invalid.");
    }
    return accountClient.createPlan(input);
  });
  ipcMain.handle("plans:delete", (event, planId) => {
    assertTrustedSender(event);
    return accountClient.deletePlan(planId);
  });
  ipcMain.handle("tools:catalog", (event) => {
    assertTrustedSender(event);
    return accountClient.getToolCatalog();
  });
  ipcMain.handle("tools:profiles", (event) => {
    assertTrustedSender(event);
    return accountClient.getToolProfiles();
  });
  ipcMain.handle("tools:profile-save", (event, input) => {
    assertTrustedSender(event);
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new Error("Tool profile is invalid.");
    }
    return accountClient.saveToolProfile(input.toolId, input.profile);
  });
  ipcMain.handle("tools:profile-delete", (event, toolId) => {
    assertTrustedSender(event);
    return accountClient.deleteToolProfile(toolId);
  });
  ipcMain.handle("settings:get", (event) => {
    assertTrustedSender(event);
    return accountClient.getSettings();
  });
  ipcMain.handle("settings:save", (event, preferences) => {
    assertTrustedSender(event);
    return accountClient.saveSettings(preferences);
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

  accountClient = createAccountClient({
    safeStorage,
    sessionPath: path.join(app.getPath("userData"), "account-session.json"),
    baseUrl: accountServiceUrl,
    allowInsecureLocalhost: isDevelopment,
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
