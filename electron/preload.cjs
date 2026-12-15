const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("petBridge", {
  setIgnoreMouse: (ignore) => ipcRenderer.send("pet:set-ignore-mouse", ignore),
  showMenu: () => ipcRenderer.send("pet:show-menu"),
  getSettings: () => ipcRenderer.invoke("pet:get-settings"),
  onCommand: (handler) => {
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on("pet:command", listener);
    return () => ipcRenderer.removeListener("pet:command", listener);
  },
  onLinkageInput: (handler) => {
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on("pet:linkage-input", listener);
    return () => ipcRenderer.removeListener("pet:linkage-input", listener);
  },
});
