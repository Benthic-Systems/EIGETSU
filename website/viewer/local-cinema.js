 // SPDX-License-Identifier: GPL-3.0-only
// Local-only cinematic transport. Media is selected explicitly and never uploaded.
import {createWishCaptionController} from "./wish-captions.js";
export function createLocalCinema(root, storage = globalThis.localStorage) {
  const q = id => root.querySelector("#" + id);
  const video = q("movie-video"), dock = q("local-cinema-dock");
  const overlay = q("local-cinema-overlay");
  const stage = root.querySelector(".local-cinema-stage");
  const roles = ["Dialogue", "Effects", "Music"];
  const tracks = new Map();
  let active = false, source = null, movieFile = null, muted = false, volume = 1, mode = "unified";
  let idleTimer = null, controlsVisible = true, autoLinkCaptions = true, autoCaptionRequest = 0;
  const captionController = createWishCaptionController({video, output:q("local-cinema-caption"), status:q("local-cinema-caption-status")});
  try {
    const p = JSON.parse(storage?.getItem("eigetsu.local-cinema.v1") || "{}");
    if (p.mode === "classic") mode = "classic";
    if (Number.isFinite(p.volume)) volume = Math.min(1, Math.max(0, p.volume));
    muted = p.muted === true;
    if (p.autoLinkCaptions === false) autoLinkCaptions = false;
  } catch {}
  function save() {
    try { storage?.setItem("eigetsu.local-cinema.v1", JSON.stringify({mode, volume, muted, autoLinkCaptions})); } catch {}
  }
  let statusTimer = null;
  function status(text) {
    if (statusTimer !== null) clearTimeout(statusTimer);
    statusTimer = null;
    q("local-cinema-status").textContent = text;
  }
  function settingsStatus(text) {
    status(text);
    statusTimer = setTimeout(() => { statusTimer = null; q("local-cinema-status").textContent = ""; }, 4000);
  }
  function levels() {
    video.volume = mode === "classic" ? 1 : volume; video.muted = mode === "classic" ? false : muted;
    for (const t of tracks.values()) {
      t.audio.volume = volume * t.volume;
      t.audio.muted = muted || !t.enabled || mode === "classic";
    }
    q("local-cinema-mute").textContent = muted ? "Unmute" : "Mute";
    q("local-cinema-mute").setAttribute("aria-label", muted ? "Unmute" : "Mute");
    q("local-cinema-volume").value = String(Math.round(volume * 100));
    const auto = q("local-cinema-caption-autolink"); if (auto) auto.checked = !!autoLinkCaptions;
  }
  function align(play = false) {
    for (const t of tracks.values()) {
      if (!active || mode === "classic" || !t.enabled) { t.audio.pause(); continue; }
      if (t.audio.playbackRate !== video.playbackRate) {
        try { t.audio.playbackRate = video.playbackRate; } catch {}
      }
      // A shorter track must stay ended until the video seeks back into it.
      if (Number.isFinite(t.audio.duration) && video.currentTime >= t.audio.duration) {
        t.audio.pause(); continue;
      }
      if (t.audio.ended || t.audio.currentTime >= t.audio.duration || Math.abs(t.audio.currentTime - video.currentTime) > 0.12) {
        try { t.audio.currentTime = video.currentTime; } catch {}
      }
      if (play && !video.paused && t.audio.paused) {
        t.audio.play().catch(() => { if (active) status("A local audio track could not play."); });
      } else if (!play) t.audio.pause();
    }
  }
  function refresh() {
    captionController.render();
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const slider = q("local-cinema-seek");
    slider.max = String(Math.max(0.01, duration));
    slider.disabled = !duration;
    slider.value = String(video.currentTime || 0);
    q("local-cinema-time").textContent = (video.currentTime || 0).toFixed(1) + " / " + duration.toFixed(1) + " s";
    q("local-cinema-play").textContent = video.paused ? "Play" : "Pause";
  }
  function settingsOpen() {
    return !q("local-cinema-settings").hidden;
  }
  function setControlsVisible(visible) {
    controlsVisible = !!visible;
    if (overlay?.dataset) overlay.dataset.visible = String(controlsVisible);
    if (stage?.dataset) stage.dataset.controlsVisible = String(controlsVisible && active && mode !== "classic");
  }
  function clearIdle() {
    if (idleTimer !== null) { clearTimeout(idleTimer); idleTimer = null; }
  }
  function scheduleIdle() {
    clearIdle();
    if (!active || mode === "classic") return;
    if (video.paused || video.ended || settingsOpen()) { setControlsVisible(true); return; }
    // Keep controls visible while keyboard focus is inside the overlay/settings.
    const ae = root.ownerDocument?.activeElement;
    if (ae && (dock?.contains(ae) || q("local-cinema-settings")?.contains(ae))) { setControlsVisible(true); return; }
    idleTimer = setTimeout(() => { idleTimer = null; if (!video.paused && !video.ended && !settingsOpen()) setControlsVisible(false); }, 1800);
  }
  function revealControls() {
    if (!active || mode === "classic") return;
    setControlsVisible(true);
    scheduleIdle();
  }
  function syncOverlay() {
    if (!active || mode === "classic") { clearIdle(); setControlsVisible(true); if(stage?.dataset) stage.dataset.controlsVisible="false"; return; }
    setControlsVisible(true);
    scheduleIdle();
  }
  function setMode(next) {
    mode = next === "classic" ? "classic" : "unified";
    root.classList.toggle("classic-mode", mode === "classic");
    dock.hidden = !active || mode === "classic";
    q("local-cinema-options").hidden = !active;
    q("local-cinema-mode").value = mode;
    video.controls = mode === "classic";
    q("local-cinema-settings").hidden = true;
    levels(); align(!video.paused); save();
    syncOverlay();
  }
  function clearTracks() {
    for (const t of tracks.values()) {
      t.audio.pause(); t.audio.removeAttribute("src"); t.audio.load(); URL.revokeObjectURL(t.url);
    }
    tracks.clear(); q("local-cinema-tracks").replaceChildren();
    for (const input of root.querySelectorAll("[data-cinema-track]")) input.value = "";
  }
  function close() {
    active = false; source = null; movieFile = null; autoCaptionRequest++; video.pause(); clearTracks();
    captionController.cancel("Timed captions cleared.");
    q("local-cinema-caption-file").value = "";
    q("local-cinema-caption-toggle").checked = false;
    q("local-cinema-caption-toggle").disabled = true;
    dock.hidden = true; q("local-cinema-options").hidden = true;
    q("local-cinema-settings").hidden = true;
    q("local-cinema-transcript").value = "";
    q("local-cinema-lines").textContent = "";
    q("local-cinema-disclosure").open = false;
    status(""); video.controls = true;
    clearIdle(); setControlsVisible(true); if(stage?.dataset) stage.dataset.controlsVisible="false";
  }
  function open(identity, options = {}) {
    if (active && source === identity && !options.force) return;
    close(); active = true; source = identity; movieFile = identity && typeof identity.arrayBuffer === "function" ? identity : null;
    q("local-cinema-caption-status").textContent = movieFile
      ? "Choose a local dialogue archive for English timed captions."
      : "Timed captions need the original local movie file.";
    setMode(mode); refresh();
    status("Choose optional local audio or enter an untimed transcript in Settings.");
    maybeAutoLinkCaptions(options);
  }

  async function maybeAutoLinkCaptions(options = {}) {
    const req = ++autoCaptionRequest;
    const toggle = q("local-cinema-caption-toggle");
    const isLive = () => req === autoCaptionRequest && active && movieFile && autoLinkCaptions;
    if (!autoLinkCaptions) return;
    if (!movieFile || typeof options.findCaptionArchive !== "function") return;
    // Non-blocking: do not await in open(); this runs after open returns.
    try {
      q("local-cinema-caption-status").textContent = "Checking connected folder for verified A Wish captions…";
      const archive = await options.findCaptionArchive({isLive});
      if (!isLive()) return;
      if (!archive) {
        if (q("local-cinema-caption-status").textContent === "Checking connected folder for verified A Wish captions…")
          q("local-cinema-caption-status").textContent = "No verified A Wish caption archive auto-linked. Choose a local dialogue archive manually.";
        return;
      }
      if (!isLive()) return;
      const result = await captionController.load(movieFile, archive);
      if (!isLive()) return;
      if (result.status === "observed") {
        toggle.disabled = false; toggle.checked = true;
        q("local-cinema-caption-status").textContent = "English timed captions auto-linked from verified local archive (observed runtime; ±" + (result.uncertaintySeconds ?? 0.06) + " s).";
      } else if (result.status === "archive-mismatch" || result.status === "movie-mismatch") {
        q("local-cinema-caption-status").textContent = "Verified auto-link failed identity check. Choose a local dialogue archive manually.";
      }
    } catch {
      if (isLive()) q("local-cinema-caption-status").textContent = "Could not auto-link captions. Choose a local dialogue archive manually.";
    }
  }
  function renderTrack(role, file) {
    const prior = tracks.get(role);
    if (prior) {
      prior.audio.pause(); prior.audio.removeAttribute("src"); prior.audio.load();
      URL.revokeObjectURL(prior.url); tracks.delete(role);
    }
    root.querySelector('[data-cinema-row="' + role + '"]')?.remove();
    if (!file) return;
    if (file.size > 256 * 1024 * 1024 || !file.type.startsWith("audio/")) {
      status("Choose an audio file up to 256 MiB."); return;
    }
    const url = URL.createObjectURL(file), audio = new Audio(url);
    const t = {audio, url, enabled: true, volume: 1}; tracks.set(role, t);
    const row = document.createElement("label"); row.dataset.cinemaRow = role;
    const toggle = document.createElement("input"); toggle.type = "checkbox"; toggle.checked = true;
    const gain = document.createElement("input"); gain.type = "range"; gain.min = "0"; gain.max = "100"; gain.value = "100";
    gain.setAttribute("aria-label", role + " volume");
    toggle.addEventListener("change", () => { t.enabled = toggle.checked; levels(); align(!video.paused); settingsStatus(role + " updated."); revealControls(); });
    gain.addEventListener("input", () => { t.volume = Number(gain.value) / 100; levels(); settingsStatus(role + " volume updated."); revealControls(); });
    row.append(toggle, document.createTextNode(role + " · " + file.name), gain);
    q("local-cinema-tracks").append(row); levels(); align(!video.paused);
  }
  for (const input of root.querySelectorAll("[data-cinema-track]"))
    input.addEventListener("change", () => { renderTrack(input.dataset.cinemaTrack, input.files[0]); revealControls(); });
  q("local-cinema-mode").addEventListener("change", e => { setMode(e.target.value); revealControls(); });
  const autoCaptionToggle = q("local-cinema-caption-autolink");
  if (autoCaptionToggle) {
    autoCaptionToggle.checked = !!autoLinkCaptions;
    autoCaptionToggle.addEventListener("change", e => { autoLinkCaptions = !!e.target.checked; save(); revealControls(); });
  }
  q("local-cinema-caption-file").addEventListener("change", async e => {
    revealControls();
    const archive = e.target.files?.[0];
    const toggle = q("local-cinema-caption-toggle");
    toggle.checked = false; toggle.disabled = true;
    if (!archive) { captionController.cancel("Choose a local dialogue archive for English timed captions."); return; }
    if (!movieFile) { captionController.cancel("Timed captions need the original local movie file."); return; }
    const result = await captionController.load(movieFile, archive);
    if (result.status === "observed") { toggle.disabled = false; toggle.checked = true; }
  });
  q("local-cinema-caption-toggle").addEventListener("change", e => {
    revealControls();
    captionController.setEnabled(e.target.checked);
    if (!e.target.checked) q("local-cinema-caption-status").textContent = "Timed captions off.";
  });
  q("local-cinema-play").addEventListener("click", () => {
    revealControls();
    if (video.paused) video.play().catch(() => status("Playback is unavailable. Check the local file."));
    else video.pause();
  });
  q("local-cinema-restart").addEventListener("click", () => { revealControls(); video.currentTime = 0; align(!video.paused); captionController.render(); });
  for (const [id, delta] of [["back", -5], ["forward", 5]])
    q("local-cinema-" + id).addEventListener("click", () => {
      revealControls();
      video.currentTime = Math.max(0, Math.min(Number.isFinite(video.duration) ? video.duration : 0, video.currentTime + delta));
      align(!video.paused); captionController.render(); refresh();
    });
  q("local-cinema-seek").addEventListener("input", e => {
    revealControls();
    video.currentTime = Number(e.target.value); align(!video.paused); captionController.render(); refresh();
  });
  q("local-cinema-mute").addEventListener("click", () => { revealControls(); muted = !muted; levels(); save(); settingsStatus(muted ? "Muted." : "Unmuted."); });
  q("local-cinema-volume").addEventListener("input", e => { revealControls(); volume = Number(e.target.value) / 100; levels(); save(); settingsStatus("Volume updated."); });
  q("local-cinema-settings-button").addEventListener("click", () => {
    revealControls();
    const panel = q("local-cinema-settings"); panel.hidden = !panel.hidden;
    q("local-cinema-settings-button").setAttribute("aria-expanded", String(!panel.hidden));
    syncOverlay();
  });
  q("local-cinema-fullscreen").addEventListener("click", async () => {
    revealControls();
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await root.requestFullscreen();
    } catch { status("Fullscreen is unavailable in this browser."); }
  });
  q("local-cinema-transcript").addEventListener("input", e => {
    q("local-cinema-lines").textContent = e.target.value.slice(0, 20000);
  });
  // Reveal on pointer/focus/touch while in cinematic mode.
  const on = (target, type, fn, opts) => target?.addEventListener?.(type, fn, opts);
  for (const type of ["pointermove","pointerdown","touchstart","mousemove"]) {
    on(root, type, revealControls, {passive:true});
  }
  on(root, "focusin", revealControls);
  on(root, "keydown", revealControls);
  on(root, "mouseleave", () => { if (!video.paused && !settingsOpen()) scheduleIdle(); });
  for (const event of ["timeupdate", "loadedmetadata", "durationchange", "seeked", "ratechange", "play", "pause", "ended"]) {
    video.addEventListener(event, () => {
      if (!active) return;
      refresh(); align(!video.paused && !video.ended);
      if (event === "pause" || event === "ended") { setControlsVisible(true); clearIdle(); }
      else if (event === "play") scheduleIdle();
      else if (!controlsVisible && !video.paused) { /* keep hidden while idle */ }
    });
  }
  return {open, close};
}
