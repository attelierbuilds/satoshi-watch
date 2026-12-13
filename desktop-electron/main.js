const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  globalShortcut,
  nativeImage,
  shell,
  Notification,
} = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { startLocalServer } = require("./local-server");

const LOW_FEE_THRESHOLD_RAW = Number(process.env.SATOSHI_WATCH_LOW_FEE_THRESHOLD);
const LOW_FEE_THRESHOLD =
  Number.isFinite(LOW_FEE_THRESHOLD_RAW) && LOW_FEE_THRESHOLD_RAW >= 1 && LOW_FEE_THRESHOLD_RAW <= 500
    ? LOW_FEE_THRESHOLD_RAW
    : null;

let localOrigin = null;
let localServer = null;
let mainWindow = null;
let tray = null;
let tickerTimer = null;
let tickerInFlight = false;
let lastFeeNotifiedAt = 0;

function getStateFile() {
  return path.join(app.getPath("userData"), "window-state.json");
}

function loadWindowBounds() {
  try {
    const raw = fs.readFileSync(getStateFile(), "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && parsed.width >= 375 && parsed.height >= 640) {
      return parsed;
    }
  } catch {
    // Use default
  }
  return { width: 1280, height: 840 };
}

function saveWindowBounds() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    const bounds = mainWindow.getBounds();
    fs.writeFileSync(getStateFile(), JSON.stringify(bounds));
  } catch {
    // Ignore
  }
}

function isSafeExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function toggleWindow() {
  if (!mainWindow) {
    createWindow();
    return;
  }
  if (mainWindow.isVisible() && mainWindow.isFocused()) {
    mainWindow.hide();
  } else {
    mainWindow.show();
    mainWindow.focus();
  }
}

app.setName("Satoshi Watch");

function createAppMenu() {
  const isMac = process.platform === "darwin";
  const template = [
    ...(isMac
      ? [
          {
            label: "Satoshi Watch",
            submenu: [
              { role: "about", label: "About Satoshi Watch" },
              { type: "separator" },
              { role: "hide", label: "Hide Satoshi Watch" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              {
                label: "Quit Satoshi Watch",
                accelerator: "Cmd+Q",
                click: () => {
                  app.isQuitting = true;
                  app.quit();
                },
              },
            ],
          },
        ]
      : []),
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Window",
      submenu: [{ role: "minimize" }, { role: "zoom" }, { role: "close" }],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  const bounds = loadWindowBounds();
  mainWindow = new BrowserWindow({
    ...bounds,
    minWidth: 375,
    minHeight: 640,
    backgroundColor: "#000000",
    title: "Satoshi Watch",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    trafficLightPosition: { x: 16, y: 16 },
    icon: path.join(__dirname, "icon.png"),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.loadURL(localOrigin);

  mainWindow.webContents.on("did-finish-load", () => {
    if (process.platform === "darwin") {
      mainWindow.webContents.insertCSS(`
        header { -webkit-app-region: drag; }
        header a, header button, header input, header select, header [role="radiogroup"] { -webkit-app-region: no-drag; }
        header > div:first-child { padding-left: 88px !important; }
      `);
    }
  });

  mainWindow.webContents.on("will-navigate", (event, targetUrl) => {
    try {
      const parsed = new URL(targetUrl);
      if (parsed.origin !== localOrigin) {
        event.preventDefault();
        if (isSafeExternalUrl(targetUrl)) shell.openExternal(targetUrl);
      }
    } catch {
      event.preventDefault();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.on("moved", saveWindowBounds);
  mainWindow.on("resized", saveWindowBounds);

  mainWindow.on("close", (event) => {
    saveWindowBounds();
    if (!app.isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

async function refreshMenuBarTicker() {
  if (!tray || !localOrigin || tickerInFlight) return;
  tickerInFlight = true;
  try {
    const [snapRes, memRes] = await Promise.all([
      fetch(`${localOrigin}/api/btc/snapshot`, { signal: AbortSignal.timeout(8000) }).catch(() => null),
      fetch(`${localOrigin}/api/btc/mempool`, { signal: AbortSignal.timeout(8000) }).catch(() => null),
    ]);

    let price = null;
    let changePct = null;
    if (snapRes && snapRes.ok) {
      const snap = await snapRes.json();
      if (snap && typeof snap.price === "number") {
        price = snap.price;
        changePct = snap.change24hPct;
      }
    }

    let economyFee = null;
    if (memRes && memRes.ok) {
      const mem = await memRes.json();
      economyFee = mem?.fees?.economyFee ?? null;
    }

    if (price !== null) {
      const formatted = `$${Math.round(price).toLocaleString("en-US")}`;
      const feePart = economyFee !== null ? ` · ${economyFee} sat/vB` : "";
      if (process.platform === "darwin") {
        tray.setTitle(` ₿ ${formatted}${feePart}`);
      }
      const chStr =
        typeof changePct === "number"
          ? ` (${changePct >= 0 ? "+" : ""}${changePct.toFixed(1)}%)`
          : "";
      tray.setToolTip(`Satoshi Watch · BTC ${formatted}${chStr}${feePart}`);
    }

    if (
      LOW_FEE_THRESHOLD !== null &&
      economyFee !== null &&
      economyFee <= LOW_FEE_THRESHOLD &&
      Notification.isSupported() &&
      Date.now() - lastFeeNotifiedAt > 6 * 60 * 60 * 1000
    ) {
      lastFeeNotifiedAt = Date.now();
      new Notification({
        title: `Low Bitcoin Fees · ${economyFee} sat/vB`,
        body: `Economy fees dropped to ${economyFee} sat/vB.`,
      }).show();
    }
  } catch {
    // Quietly retry next cycle
  } finally {
    tickerInFlight = false;
  }
}

function createTray() {
  const icon = nativeImage
    .createFromPath(path.join(__dirname, "icon.png"))
    .resize({ width: 18, height: 18 });

  tray = new Tray(icon);
  tray.setToolTip("Satoshi Watch");

  const contextMenu = Menu.buildFromTemplate([
    { label: "Toggle Satoshi Watch (Cmd/Ctrl+Shift+B)", click: toggleWindow },
    {
      label: "Refresh Live Feed",
      click: () => {
        refreshMenuBarTicker();
        if (mainWindow) mainWindow.webContents.reload();
      },
    },
    { type: "separator" },
    {
      label: "Quit Satoshi Watch",
      click: () => {
        app.isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
  tray.on("click", toggleWindow);

  refreshMenuBarTicker();
  tickerTimer = setInterval(refreshMenuBarTicker, 20_000);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    const started = await startLocalServer();
    localServer = started.server;
    localOrigin = started.origin;

    if (process.platform === "darwin" && app.dock) {
      app.dock.setIcon(nativeImage.createFromPath(path.join(__dirname, "icon.png")));
    }

    createAppMenu();
    createWindow();
    createTray();
    globalShortcut.register("CommandOrControl+Shift+B", toggleWindow);

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      } else if (mainWindow) {
        mainWindow.show();
      }
    });
  });

  app.on("will-quit", () => {
    globalShortcut.unregisterAll();
  });

  app.on("before-quit", () => {
    app.isQuitting = true;
    saveWindowBounds();
    if (tickerTimer) clearInterval(tickerTimer);
    if (localServer) localServer.close();
  });

  app.on("window-all-closed", () => {
    // Keep menu-bar tray running until user clicks Quit
  });
}
