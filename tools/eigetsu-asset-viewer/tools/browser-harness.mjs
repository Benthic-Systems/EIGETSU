// SPDX-License-Identifier: GPL-3.0-only
// Shared headless-Chromium helpers for browser-driven viewer checks and tools.
// The test suite and tools/model-sheet.mjs both drive the viewer through the
// Chrome DevTools Protocol with no external packages.
import {spawn} from "node:child_process";
import {access, readFile} from "node:fs/promises";
import path from "node:path";
import {setTimeout as delay} from "node:timers/promises";

export async function findChromium() {
  if (process.env.CHROMIUM_PATH) {
    await access(process.env.CHROMIUM_PATH);
    return process.env.CHROMIUM_PATH;
  }
  const roots = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const candidates = roots.flatMap(root => [
    path.join(root, "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(root, "Google", "Chrome", "Application", "chrome.exe"),
    path.join(root, "BraveSoftware", "Brave-Browser", "Application", "brave.exe")
  ]);
  candidates.push("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge");
  for (const dir of (process.env.PATH || "").split(path.delimiter).filter(Boolean)) {
    for (const name of ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "microsoft-edge"]) {
      candidates.push(path.join(dir, name));
    }
  }
  for (const candidate of candidates) {
    try { await access(candidate); return candidate; } catch {}
  }
  throw new Error("Install Edge, Chrome or Chromium, or set CHROMIUM_PATH to its executable.");
}

export async function waitFor(check, label, timeout = 15000) {
  const end = Date.now() + timeout;
  do {
    const value = await check();
    if (value) return value;
    await delay(50);
  } while (Date.now() < end);
  throw new Error("Timed out waiting for " + label + ".");
}

export async function connectCDP(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, {once:true});
    socket.addEventListener("error", () => reject(new Error("Cannot connect to Chromium.")), {once:true});
  });
  let id = 0;
  const pending = new Map();
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    const item = pending.get(message.id);
    if (!item) return;
    pending.delete(message.id);
    clearTimeout(item.timer);
    if (message.error) item.reject(new Error(message.error.message));
    else item.resolve(message.result);
  });
  socket.addEventListener("close", () => {
    for (const item of pending.values()) {
      clearTimeout(item.timer);
      item.reject(new Error("Chromium disconnected."));
    }
    pending.clear();
  });
  return {
    call(method, params = {}, sessionId) {
      return new Promise((resolve, reject) => {
        const requestId = ++id;
        const timer = setTimeout(() => {
          pending.delete(requestId);
          reject(new Error("CDP timeout: " + method));
        }, 10000);
        pending.set(requestId, {resolve, reject, timer});
        socket.send(JSON.stringify({id:requestId, method, params, ...(sessionId ? {sessionId} : {})}));
      });
    },
    close() { socket.close(); }
  };
}

// Start a headless browser for an isolated profile and return its CDP endpoint.
// Callers own the profile directory and must close the browser when done.
export async function launchChromium(executable, profile, {args = []} = {}) {
  const browser = spawn(executable, [
    "--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
    "--disable-background-networking", "--disable-component-update", "--disable-default-apps",
    "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0",
    "--user-data-dir=" + profile, ...args, "about:blank"
  ], {stdio:["ignore", "ignore", "pipe"], windowsHide:true});
  let stderr = "", spawnError = null;
  browser.stderr.on("data", chunk => { stderr = (stderr + chunk.toString()).slice(-2000); });
  browser.on("error", error => { spawnError = error; });
  const exited = new Promise(resolve => { browser.once("exit", resolve); browser.once("error", resolve); });
  const endpoint = await waitFor(async () => {
    if (spawnError) throw spawnError;
    // Windows launchers can exit successfully before the browser writes its
    // debugging port. Keep waiting for DevToolsActivePort in that case.
    if ((browser.exitCode !== null && browser.exitCode !== 0) || browser.signalCode !== null) {
      throw new Error("Chromium exited before starting: " + stderr);
    }
    try {
      const [port, route] = (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).trim().split(/\r?\n/);
      return /^\d+$/.test(port) && route?.startsWith("/devtools/browser/") ?
        "ws://127.0.0.1:" + port + route : false;
    } catch { return false; }
  }, "Chromium debugging endpoint", 20000);
  return {browser, endpoint, exited, stderr:() => stderr};
}
