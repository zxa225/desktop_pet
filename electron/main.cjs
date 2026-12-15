const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  screen,
  ipcMain,
  nativeImage,
} = require("electron");
const fs = require("fs");
const path = require("path");

/** @type {BrowserWindow | null} */
let win = null;
/** @type {Tray | null} */
let tray = null;

/** Tray/menu UI state — must persist across rebuilds of the context menu. */
const menuState = {
  presence: "duo",
  style: "q",
  catSize: "small",
  quiet: false,
  linkage: false,
  /** @type {"xiaoshazi"|"kenken"} */
  linkageActor: "xiaoshazi",
};

const SETTINGS_KEYS = ["presence", "style", "catSize", "quiet", "linkage", "linkageActor"];

function settingsPath() {
  return path.join(app.getPath("userData"), "settings.json");
}

function loadSettings() {
  try {
    const raw = fs.readFileSync(settingsPath(), "utf8");
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") return;
    if (data.presence === "solo_xiaoshazi" || data.presence === "solo_kenken" || data.presence === "duo") {
      menuState.presence = data.presence;
    }
    if (data.style === "q" || data.style === "realistic3d") {
      menuState.style = data.style;
    }
    if (data.catSize === "small" || data.catSize === "medium" || data.catSize === "large") {
      menuState.catSize = data.catSize;
    }
    if (typeof data.quiet === "boolean") menuState.quiet = data.quiet;
    if (typeof data.linkage === "boolean") menuState.linkage = data.linkage;
    if (data.linkageActor === "xiaoshazi" || data.linkageActor === "kenken") {
      menuState.linkageActor = data.linkageActor;
    }
  } catch {
    // First launch or corrupt file — keep defaults.
  }
}

function saveSettings() {
  try {
    const data = {};
    for (const key of SETTINGS_KEYS) data[key] = menuState[key];
    fs.writeFileSync(settingsPath(), `${JSON.stringify(data, null, 2)}\n`, "utf8");
  } catch (err) {
    console.error("[settings] save failed:", err?.message || err);
  }
}

function snapshotSettings() {
  const data = {};
  for (const key of SETTINGS_KEYS) data[key] = menuState[key];
  return data;
}

const PRELOAD = path.join(__dirname, "preload.cjs");
const APP_ICON = path.join(__dirname, "..", "assets", "app-icon.png");

/** @type {import("uiohook-napi").uIOhook | null} */
let uhook = null;
/** @type {Record<number, string>} */
let keyLabels = {};
let hookRunning = false;
let lastMouseSendAt = 0;

try {
  const mod = require("uiohook-napi");
  uhook = mod.uIOhook;
  const UiohookKey = mod.UiohookKey || {};
  for (const [name, code] of Object.entries(UiohookKey)) {
    if (typeof code === "number" && keyLabels[code] == null) {
      keyLabels[code] = name;
    }
  }
} catch (err) {
  console.error("[linkage] uiohook-napi unavailable:", err?.message || err);
}

function sendCommand(cmd) {
  let dirty = false;
  if (cmd?.type === "presence") {
    menuState.presence = cmd.value;
    dirty = true;
  }
  if (cmd?.type === "style") {
    menuState.style = cmd.value;
    dirty = true;
  }
  if (cmd?.type === "size") {
    menuState.catSize = cmd.value;
    dirty = true;
  }
  if (cmd?.type === "quiet") {
    menuState.quiet = Boolean(cmd.value);
    dirty = true;
  }
  if (cmd?.type === "linkage") {
    menuState.linkage = Boolean(cmd.value);
    dirty = true;
    if (menuState.linkage) {
      startLinkageHook();
    } else {
      stopLinkageHook();
    }
  }
  if (cmd?.type === "linkageActor") {
    menuState.linkageActor = cmd.value === "kenken" ? "kenken" : "xiaoshazi";
    dirty = true;
  }
  if (dirty) saveSettings();
  win?.webContents.send("pet:command", cmd);
  refreshTrayMenu();
}

function refreshTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(buildTrayMenu());
}

function windowClientPoint(screenX, screenY) {
  if (!win) return { x: screenX, y: screenY };
  const b = win.getBounds();
  return { x: screenX - b.x, y: screenY - b.y };
}

function emitLinkage(payload) {
  if (!menuState.linkage || !win || win.isDestroyed()) return;
  win.webContents.send("pet:linkage-input", payload);
}

function startLinkageHook() {
  if (!uhook || hookRunning) return;
  try {
    uhook.removeAllListeners("mousemove");
    uhook.removeAllListeners("mousedown");
    uhook.removeAllListeners("mouseup");
    uhook.removeAllListeners("keydown");
    uhook.removeAllListeners("keyup");

    uhook.on("mousemove", (e) => {
      const now = Date.now();
      if (now - lastMouseSendAt < 16) return;
      lastMouseSendAt = now;
      const p = windowClientPoint(e.x, e.y);
      emitLinkage({ kind: "mousemove", x: p.x, y: p.y });
    });
    uhook.on("mousedown", (e) => {
      const p = windowClientPoint(e.x, e.y);
      emitLinkage({ kind: "mousedown", x: p.x, y: p.y, button: e.button });
    });
    uhook.on("mouseup", (e) => {
      const p = windowClientPoint(e.x, e.y);
      emitLinkage({ kind: "mouseup", x: p.x, y: p.y, button: e.button });
    });
    uhook.on("keydown", (e) => {
      emitLinkage({
        kind: "keydown",
        keycode: e.keycode,
        label: keyLabels[e.keycode] || null,
      });
    });
    uhook.on("keyup", (e) => {
      emitLinkage({ kind: "keyup", keycode: e.keycode });
    });

    uhook.start();
    hookRunning = true;
  } catch (err) {
    console.error("[linkage] hook start failed:", err?.message || err);
    hookRunning = false;
  }
}

function stopLinkageHook() {
  if (!uhook || !hookRunning) {
    hookRunning = false;
    return;
  }
  try {
    uhook.stop();
    uhook.removeAllListeners("mousemove");
    uhook.removeAllListeners("mousedown");
    uhook.removeAllListeners("mouseup");
    uhook.removeAllListeners("keydown");
    uhook.removeAllListeners("keyup");
  } catch (err) {
    console.error("[linkage] hook stop failed:", err?.message || err);
  }
  hookRunning = false;
}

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

  win.webContents.on("did-finish-load", () => {
    if (menuState.linkage) startLinkageHook();
  });

  win.loadFile(path.join(__dirname, "..", "src", "index.html"));

  win.on("closed", () => {
    win = null;
  });
}

function buildTrayMenu() {
  if (menuState.linkage) {
    return Menu.buildFromTemplate([
      {
        label: "外设联动",
        type: "checkbox",
        checked: true,
        click: (item) => {
          if (!item.checked) sendCommand({ type: "linkage", value: false });
          else refreshTrayMenu();
        },
      },
      {
        label: "联动角色",
        submenu: [
          {
            label: "小傻子",
            type: "radio",
            checked: menuState.linkageActor === "xiaoshazi",
            click: () => sendCommand({ type: "linkageActor", value: "xiaoshazi" }),
          },
          {
            label: "肯肯",
            type: "radio",
            checked: menuState.linkageActor === "kenken",
            click: () => sendCommand({ type: "linkageActor", value: "kenken" }),
          },
        ],
      },
      { type: "separator" },
      {
        label: "关闭联动",
        click: () => sendCommand({ type: "linkage", value: false }),
      },
      {
        label: "退出桌宠",
        click: () => app.quit(),
      },
    ]);
  }

  return Menu.buildFromTemplate([
    {
      label: "出场",
      submenu: [
        {
          label: "只叫小傻子",
          type: "radio",
          checked: menuState.presence === "solo_xiaoshazi",
          click: () => sendCommand({ type: "presence", value: "solo_xiaoshazi" }),
        },
        {
          label: "只叫肯肯",
          type: "radio",
          checked: menuState.presence === "solo_kenken",
          click: () => sendCommand({ type: "presence", value: "solo_kenken" }),
        },
        {
          label: "两只都来",
          type: "radio",
          checked: menuState.presence === "duo",
          click: () => sendCommand({ type: "presence", value: "duo" }),
        },
      ],
    },
    {
      label: "形象",
      submenu: [
        {
          label: "Q 版",
          type: "radio",
          checked: menuState.style === "q",
          click: () => sendCommand({ type: "style", value: "q" }),
        },
        {
          label: "真 3D",
          type: "radio",
          checked: menuState.style === "realistic3d",
          click: () => sendCommand({ type: "style", value: "realistic3d" }),
        },
      ],
    },
    {
      label: "尺寸",
      submenu: [
        {
          label: "小",
          type: "radio",
          checked: menuState.catSize === "small",
          click: () => sendCommand({ type: "size", value: "small" }),
        },
        {
          label: "中",
          type: "radio",
          checked: menuState.catSize === "medium",
          click: () => sendCommand({ type: "size", value: "medium" }),
        },
        {
          label: "大",
          type: "radio",
          checked: menuState.catSize === "large",
          click: () => sendCommand({ type: "size", value: "large" }),
        },
      ],
    },
    {
      label: "互动",
      submenu: [
        {
          label: "喂猫粮（小傻子抢粮）",
          click: () => sendCommand({ type: "feed", value: "food" }),
        },
        {
          label: "喂零食",
          click: () => sendCommand({ type: "feed", value: "snack" }),
        },
        {
          label: "肯肯用猫砂桶",
          click: () => sendCommand({ type: "litter" }),
        },
        { type: "separator" },
        {
          label: "肯肯背后偷袭",
          click: () => sendCommand({ type: "duo", value: "ambush" }),
        },
        {
          label: "贴贴互相舔毛",
          click: () => sendCommand({ type: "duo", value: "groom" }),
        },
        {
          label: "对峙轻拍",
          click: () => sendCommand({ type: "duo", value: "confront" }),
        },
        { type: "separator" },
        {
          label: "一起舔毛",
          click: () => sendCommand({ type: "pose", value: "groom" }),
        },
        {
          label: "一起翻肚皮",
          click: () => sendCommand({ type: "pose", value: "belly" }),
        },
      ],
    },
    { type: "separator" },
    {
      label: "外设联动",
      type: "checkbox",
      checked: menuState.linkage,
      click: (item) => sendCommand({ type: "linkage", value: item.checked }),
    },
    {
      label: "安静模式",
      type: "checkbox",
      checked: menuState.quiet,
      click: (item) => sendCommand({ type: "quiet", value: item.checked }),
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
  loadSettings();
  createWindow();
  createTray();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("before-quit", () => {
  stopLinkageHook();
});

app.on("window-all-closed", () => {
  stopLinkageHook();
  if (process.platform !== "darwin") app.quit();
});

ipcMain.handle("pet:get-settings", () => snapshotSettings());

ipcMain.on("pet:set-ignore-mouse", (_event, ignore) => {
  if (!win) return;
  // 保留穿透时仍可点到猫：由渲染层自己决定；全局忽略时配合 forward
  win.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
});

ipcMain.on("pet:show-menu", () => {
  // Rebuild from menuState so quiet/size/style/presence checkmarks match reality.
  tray?.popUpContextMenu(buildTrayMenu());
});
