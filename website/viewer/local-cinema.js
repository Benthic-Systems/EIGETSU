 // SPDX-License-Identifier: GPL-3.0-only
// Local-only cinematic transport. Media is selected explicitly and never uploaded.
export function createLocalCinema(root, storage = globalThis.localStorage) {
  const q = id => root.querySelector("#" + id);
  const video = q("movie-video"), dock = q("local-cinema-dock");
  const roles = ["Dialogue", "Effects", "Music"];
  const tracks = new Map();
  let active = false, source = null, muted = false, volume = 1, mode = "unified";
  try {
    const p = JSON.parse(storage?.getItem("eigetsu.local-cinema.v1") || "{}");
    if (p.mode === "classic") mode = "classic";
    if (Number.isFinite(p.volume)) volume = Math.min(1, Math.max(0, p.volume));
    muted = p.muted === true;
  } catch {}
  function save() {
    try { storage?.setItem("eigetsu.local-cinema.v1", JSON.stringify({mode, volume, muted})); } catch {}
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
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const slider = q("local-cinema-seek");
    slider.max = String(Math.max(0.01, duration));
    slider.disabled = !duration;
    slider.value = String(video.currentTime || 0);
    q("local-cinema-time").textContent = (video.currentTime || 0).toFixed(1) + " / " + duration.toFixed(1) + " s";
    q("local-cinema-play").textContent = video.paused ? "Play" : "Pause";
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
  }
  function clearTracks() {
    for (const t of tracks.values()) {
      t.audio.pause(); t.audio.removeAttribute("src"); t.audio.load(); URL.revokeObjectURL(t.url);
    }
    tracks.clear(); q("local-cinema-tracks").replaceChildren();
    for (const input of root.querySelectorAll("[data-cinema-track]")) input.value = "";
  }
  function close() {
    active = false; source = null; video.pause(); clearTracks();
    dock.hidden = true; q("local-cinema-options").hidden = true;
    q("local-cinema-settings").hidden = true;
    q("local-cinema-transcript").value = "";
    q("local-cinema-lines").textContent = "";
    q("local-cinema-disclosure").open = false;
    status(""); video.controls = true;
  }
  function open(identity) {
    if (active && source === identity) return;
    close(); active = true; source = identity;
    setMode(mode); refresh();
    status("Choose optional local audio or enter an untimed transcript in Settings.");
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
    toggle.addEventListener("change", () => { t.enabled = toggle.checked; levels(); align(!video.paused); settingsStatus(role + " updated."); });
    gain.addEventListener("input", () => { t.volume = Number(gain.value) / 100; levels(); settingsStatus(role + " volume updated."); });
    row.append(toggle, document.createTextNode(role + " · " + file.name), gain);
    q("local-cinema-tracks").append(row); levels(); align(!video.paused);
  }
  for (const input of root.querySelectorAll("[data-cinema-track]"))
    input.addEventListener("change", () => renderTrack(input.dataset.cinemaTrack, input.files[0]));
  q("local-cinema-mode").addEventListener("change", e => setMode(e.target.value));
  q("local-cinema-play").addEventListener("click", () => {
    if (video.paused) video.play().catch(() => status("Playback is unavailable. Check the local file."));
    else video.pause();
  });
  q("local-cinema-restart").addEventListener("click", () => { video.currentTime = 0; align(!video.paused); });
  for (const [id, delta] of [["back", -5], ["forward", 5]])
    q("local-cinema-" + id).addEventListener("click", () => {
      video.currentTime = Math.max(0, Math.min(Number.isFinite(video.duration) ? video.duration : 0, video.currentTime + delta));
      align(!video.paused); refresh();
    });
  q("local-cinema-seek").addEventListener("input", e => {
    video.currentTime = Number(e.target.value); align(!video.paused); refresh();
  });
  q("local-cinema-mute").addEventListener("click", () => { muted = !muted; levels(); save(); settingsStatus(muted ? "Muted." : "Unmuted."); });
  q("local-cinema-volume").addEventListener("input", e => { volume = Number(e.target.value) / 100; levels(); save(); settingsStatus("Volume updated."); });
  q("local-cinema-settings-button").addEventListener("click", () => {
    const panel = q("local-cinema-settings"); panel.hidden = !panel.hidden;
    q("local-cinema-settings-button").setAttribute("aria-expanded", String(!panel.hidden));
  });
  q("local-cinema-fullscreen").addEventListener("click", async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await root.requestFullscreen();
    } catch { status("Fullscreen is unavailable in this browser."); }
  });
  q("local-cinema-transcript").addEventListener("input", e => {
    q("local-cinema-lines").textContent = e.target.value.slice(0, 20000);
  });
  for (const event of ["timeupdate", "loadedmetadata", "durationchange", "seeked", "ratechange", "play", "pause", "ended"]) {
    video.addEventListener(event, () => {
      if (!active) return;
      refresh(); align(!video.paused && !video.ended);
    });
  }
  return {open, close};
}
