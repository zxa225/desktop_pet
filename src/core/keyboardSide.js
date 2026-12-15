// Physical uiohook scan codes: resolve before display labels so Shift, CapsLock
// and input methods do not change which half of the keyboard was pressed.
const leftCodes = new Set([
  0x01, 0x02, 0x03, 0x04, 0x05, 0x06, // Escape, 1–5
  0x0f, 0x10, 0x11, 0x12, 0x13, 0x14, // Tab, Q–T
  0x3a, 0x1e, 0x1f, 0x20, 0x21, 0x22, // CapsLock, A–G
  0x2a, 0x2c, 0x2d, 0x2e, 0x2f, 0x30, // left Shift, Z–B
  0x29, 0x1d, 0x38, 0x0e5b, // backquote, left Ctrl/Alt/Meta
  0x3b, 0x3c, 0x3d, 0x3e, 0x3f, 0x40, // F1–F6
]);
const rightCodes = new Set([
  0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e,
  0x15, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x1b, 0x2b,
  0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x1c,
  0x31, 0x32, 0x33, 0x34, 0x35, 0x36,
  0x0e1d, 0x0e38, 0x0e5c,
  0x41, 0x42, 0x43, 0x44, 0x57, 0x58,
  0x45, 0x46, 0x37, 0x47, 0x48, 0x49, 0x4a, 0x4b,
  0x4c, 0x4d, 0x4e, 0x4f, 0x50, 0x51, 0x52, 0x53, 0x0e35, 0x0e1c,
  0x0e49, 0x0e51, 0x0e4f, 0x0e47, 0xe04b, 0xe048, 0xe04d, 0xe050, 0x0e52, 0x0e53,
  0xee4f, 0xee50, 0xee51, 0xee4b, 0xee4d, 0xee47, 0xee48, 0xee49, 0xee52, 0xee53,
]);
const leftLabels = new Set([
  ..."12345QWERTASDFGZXCVB`~!@#$%",
  "ESCAPE", "TAB", "CAPSLOCK", "BACKQUOTE", "SHIFT", "SHIFTLEFT",
  "CTRL", "CTRLLEFT", "CONTROLLEFT", "ALT", "ALTLEFT", "META", "METALEFT", "OSLEFT",
]);
const rightLabels = new Set([
  ..."67890YUIOPHJKLNM-_=+[]{}|;:',.<>/?^&*()", '"', "\\",
  "BACKSPACE", "ENTER", "RETURN", "DELETE", "INSERT", "HOME", "END", "PAGEUP", "PAGEDOWN",
  "ARROWLEFT", "ARROWRIGHT", "ARROWUP", "ARROWDOWN", "NUMLOCK", "SCROLLLOCK", "PRINTSCREEN",
  "MINUS", "EQUAL", "BRACKETLEFT", "BRACKETRIGHT", "BACKSLASH", "SEMICOLON", "QUOTE",
  "COMMA", "PERIOD", "SLASH", "SHIFTRIGHT", "CTRLRIGHT", "CONTROLRIGHT", "ALTRIGHT", "METARIGHT", "OSRIGHT",
]);

/** 0 = screen-left paw, 1 = screen-right paw; center/unknown keys use fallback. */
export function keyboardSide({ keycode, label } = {}, fallback = 0) {
  if (leftCodes.has(keycode)) return 0;
  if (rightCodes.has(keycode)) return 1;
  const name = (label || "").toUpperCase().replace(/^(KEY|DIGIT)(?=[A-Z0-9]$)/, "");
  if (leftLabels.has(name)) return 0;
  if (rightLabels.has(name) || name.startsWith("NUMPAD")) return 1;
  if (/^F([1-9]|1[0-2])$/.test(name)) return Number(name.slice(1)) <= 6 ? 0 : 1;
  return fallback;
}
