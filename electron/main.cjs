const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  screen,
  ipcMain,
  nativeImage,
} = require("electron");
const path = require("path");

/** @type {BrowserWindow | null} */
let win = null;
/** @type {Tray | null} */
let tray = null;

const PRELOAD = path.join(__dirname, "preload.cjs");

const APP_ICON = path.join(__dirname, "..", "assets", "app-icon.png");

function createWindow() {
  const display = screen.getPrimaryDisplay();
  const { width, height } = display.workAreaSize;
  const { x, y } = display.workArea;

  win = new BrowserWindow({
    x,
    y,
    width,
    height,
    icon: APP_ICON,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: true,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  win.setAlwaysOnTop(true, "screen-saver");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.webContents.on("console-message", (_e, level, message, line, sourceId) => {
    if (level >= 2) console.error("[renderer]", message, sourceId, line);
  });
  win.webContents.on("did-fail-load", (_e, code, desc, url) => {
    console.error("did-fail-load", code, desc, url);
  });

  win.loadFile(path.join(__dirname, "..", "src", "index.html"));

  win.on("closed", () => {
    win = null;
  });
}

function buildTrayMenu() {
  return Menu.buildFromTemplate([
    {
      label: "出场",
      submenu: [
        {
          label: "只叫小傻子",
          click: () => win?.webContents.send("pet:command", { type: "presence", value: "solo_xiaoshazi" }),
        },
        {
          label: "只叫肯肯",
          click: () => win?.webContents.send("pet:command", { type: "presence", value: "solo_kenken" }),
        },
        {
          label: "两只都来",
          click: () => win?.webContents.send("pet:command", { type: "presence", value: "duo" }),
        },
      ],
    },
    {
      label: "形象",
      submenu: [
        {
          label: "Q 版",
          click: () => win?.webContents.send("pet:command", { type: "style", value: "q" }),
        },
        {
          label: "真 3D",
          click: () => win?.webContents.send("pet:command", { type: "style", value: "realistic3d" }),
        },
      ],
    },
    {
      label: "尺寸",
      submenu: [
        {
          label: "小",
          type: "radio",
          checked: true,
          click: () => win?.webContents.send("pet:command", { type: "size", value: "small" }),
        },
        {
          label: "中",
          type: "radio",
          checked: false,
          click: () => win?.webContents.send("pet:command", { type: "size", value: "medium" }),
        },
        {
          label: "大",
          type: "radio",
          checked: false,
          click: () => win?.webContents.send("pet:command", { type: "size", value: "large" }),
        },
      ],
    },
    {
      label: "互动",
      submenu: [
        {
          label: "喂猫粮（小傻子抢粮）",
          click: () => win?.webContents.send("pet:command", { type: "feed", value: "food" }),
        },
        {
          label: "喂零食",
          click: () => win?.webContents.send("pet:command", { type: "feed", value: "snack" }),
        },
        {
          label: "肯肯用猫砂桶",
          click: () => win?.webContents.send("pet:command", { type: "litter" }),
        },
        { type: "separator" },
        {
          label: "肯肯背后偷袭",
          click: () => win?.webContents.send("pet:command", { type: "duo", value: "ambush" }),
        },
        {
          label: "贴贴互相舔毛",
          click: () => win?.webContents.send("pet:command", { type: "duo", value: "groom" }),
        },
        {
          label: "对峙轻拍",
          click: () => win?.webContents.send("pet:command", { type: "duo", value: "confront" }),
        },
        { type: "separator" },
        {
          label: "一起舔毛",
          click: () => win?.webContents.send("pet:command", { type: "pose", value: "groom" }),
        },
        {
          label: "一起翻肚皮",
          click: () => win?.webContents.send("pet:command", { type: "pose", value: "belly" }),
        },
      ],
    },
    { type: "separator" },
    {
      label: "安静模式",
      type: "checkbox",
      checked: false,
      click: (item) =>
        win?.webContents.send("pet:command", { type: "quiet", value: item.checked }),
    },
    { type: "separator" },
    {
      label: "退出桌宠",
      click: () => app.quit(),
    },
  ]);
}

function createTray() {
  let image = nativeImage.createFromPath(APP_ICON);
  if (!image.isEmpty()) {
    image = image.resize({ width: 16, height: 16, quality: "best" });
  }
  tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image);
  tray.setToolTip("小傻子 & 肯肯");
  tray.setContextMenu(buildTrayMenu());
  tray.on("double-click", () => {
    if (!win) return;
    if (win.isVisible()) win.focus();
    else win.show();
  });
}

app.whenReady().then(() => {
  createWindow();
  createTray();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

ipcMain.on("pet:set-ignore-mouse", (_event, ignore) => {
  if (!win) return;
  // 保留穿透时仍可点到猫：由渲染层自己决定；全局忽略时配合 forward
  win.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
});

ipcMain.on("pet:show-menu", () => {
  tray?.popUpContextMenu(buildTrayMenu());
});
