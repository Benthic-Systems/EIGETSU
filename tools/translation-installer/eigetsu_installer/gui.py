"""EIGETSU local synthetic preview. All archive writes stay in a demo session."""
import argparse
import base64
import json
from pathlib import Path
import queue
import shutil
import threading
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

from . import theme
from .adapter import manager
from .packs import MAX_BYTES, demo_pack, parse_json, validate_pack
from .session import create_session, check_session


class InstallerWindow:
    def __init__(self, root, session, smoke=False, screenshots=None, initial_theme=None, initial_pack=None):
        self.root = root
        self.session = check_session(session)
        self.manager = manager(self.session)
        self.smoke = smoke
        self.screenshots = screenshots
        self.events = queue.Queue()
        self.busy = False
        self.state = None
        self.smoke_complete = False
        self.smoke_error = None
        self.packs = [demo_pack()]
        if initial_pack is not None:
            self.packs.append(initial_pack)
        self.theme_var = tk.StringVar(value=initial_theme or "System")
        self.pack_var = tk.StringVar()
        self.status_var = tk.StringVar()
        self.detail_var = tk.StringVar()
        self.preview_var = tk.StringVar()
        self.progress = tk.DoubleVar()
        root.title("EIGETSU · Translation Installer")
        root.geometry("820x600")
        root.minsize(720, 550)
        root.protocol("WM_DELETE_WINDOW", self.close)
        self.build()
        self.apply_theme()
        self.refresh()
        root.after(80, self.poll)
        if smoke:
            root.after(400, self.smoke_install)

    def build(self):
        r = self.root
        self.banner = tk.Frame(r, padx=24, pady=14)
        self.banner.pack(fill="x")
        self.moon = tk.Canvas(self.banner, width=42, height=42, highlightthickness=0)
        self.moon.pack(side="left", padx=(0, 12))
        self.brand = tk.Label(self.banner, text="EIGETSU", font=("Georgia", 27, "bold"))
        self.brand.pack(side="left")
        self.theme_box = ttk.Combobox(self.banner, textvariable=self.theme_var,
            values=("System", "First Light", "Last Light"), state="readonly", width=13)
        self.theme_box.pack(side="right")
        self.theme_box.bind("<<ComboboxSelected>>", lambda _: self.apply_theme())
        self.rule = tk.Frame(r, height=2)
        self.rule.pack(fill="x")
        self.body = ttk.Frame(r, padding=(24, 16))
        self.body.pack(fill="both", expand=True)
        self.body.columnconfigure(0, weight=1)
        self.body.rowconfigure(2, weight=1)
        ttk.Label(self.body, text="Translation Installer  /  Fate · Samurai Remnant",
                  style="Title.TLabel").grid(row=0, column=0, sticky="w", pady=(0, 12))
        self.game = ttk.Frame(self.body, style="Panel.TFrame", padding=14)
        self.game.grid(row=1, column=0, sticky="ew", pady=(0, 10))
        ttk.Label(self.game, text="01  GAME PROFILE", style="Panel.TLabel").pack(anchor="w")
        ttk.Label(self.game, text="Synthetic fixture · fixture-v1", style="PanelTitle.TLabel").pack(anchor="w", pady=4)
        ttk.Label(self.game, text="Real game builds are unavailable in this preview.",
                  style="Muted.TLabel").pack(anchor="w")
        self.pack_panel = ttk.Frame(self.body, style="Panel.TFrame", padding=14)
        self.pack_panel.grid(row=2, column=0, sticky="nsew", pady=(0, 10))
        self.pack_panel.columnconfigure(0, weight=1)
        ttk.Label(self.pack_panel, text="02  LANGUAGE PACK", style="Panel.TLabel").grid(row=0, column=0, sticky="w")
        self.combo = ttk.Combobox(self.pack_panel, textvariable=self.pack_var, state="readonly")
        self.combo.grid(row=1, column=0, sticky="ew", pady=6)
        self.combo.bind("<<ComboboxSelected>>", lambda _: self.preview())
        self.import_button = ttk.Button(self.pack_panel, text="Open pack…", command=self.open_pack)
        self.import_button.grid(row=1, column=1, padx=(10, 0))
        ttk.Label(self.pack_panel, textvariable=self.preview_var, style="Muted.TLabel",
                  wraplength=650).grid(row=2, column=0, columnspan=2, sticky="w")
        self.status_panel = ttk.Frame(self.body, style="Panel.TFrame", padding=14)
        self.status_panel.grid(row=3, column=0, sticky="ew")
        self.status_panel.columnconfigure(0, weight=1)
        ttk.Label(self.status_panel, text="03  INSTALLATION", style="Panel.TLabel").grid(row=0, column=0, sticky="w")
        ttk.Label(self.status_panel, textvariable=self.status_var, style="PanelTitle.TLabel").grid(row=1, column=0, sticky="w", pady=4)
        ttk.Progressbar(self.status_panel, variable=self.progress, maximum=100).grid(row=2, column=0, sticky="ew")
        ttk.Label(self.status_panel, textvariable=self.detail_var, style="Muted.TLabel",
                  wraplength=650).grid(row=3, column=0, sticky="w", pady=4)
        buttons = ttk.Frame(self.status_panel, style="Panel.TFrame")
        buttons.grid(row=4, column=0, sticky="e")
        self.recover_button = ttk.Button(buttons, text="Recover", command=self.recover)
        self.recover_button.pack(side="left", padx=4)
        self.remove_button = ttk.Button(buttons, text="Uninstall", command=self.uninstall)
        self.remove_button.pack(side="left", padx=4)
        self.install_button = ttk.Button(buttons, text="Install", style="Action.TButton", command=self.install)
        self.install_button.pack(side="left", padx=4)
        self.footer = ttk.Label(r, text="OFFLINE PREVIEW  ·  Fictional data only  ·  No release pack",
                                padding=(24, 8))
        self.footer.pack(fill="x")
        self.update_combo()

    def apply_theme(self):
        name = self.theme_var.get()
        if name == "System":
            name = theme.system_theme()
        c = theme.palettes()[name]
        self.root.configure(bg=c["surface-canvas"])
        self.banner.configure(bg=c["surface-chrome"])
        self.brand.configure(bg=c["surface-chrome"], fg=c["text-on-chrome"])
        self.moon.configure(bg=c["surface-chrome"])
        self.moon.delete("all")
        if not hasattr(self, "moon_image"):
            self.moon_image = tk.PhotoImage(data=base64.b64encode(theme.moon_png(42)))
        self.moon.create_image(0, 0, image=self.moon_image, anchor="nw")
        self.rule.configure(bg=c["accent-warm"])
        style = ttk.Style(self.root)
        style.theme_use("clam")
        style.configure(".", background=c["surface-canvas"], foreground=c["text-primary"], font=("Segoe UI", 10))
        style.configure("Panel.TFrame", background=c["surface-panel"], borderwidth=1, relief="solid")
        style.configure("Panel.TLabel", background=c["surface-panel"], foreground=c["text-secondary"], font=("Segoe UI", 9, "bold"))
        style.configure("PanelTitle.TLabel", background=c["surface-panel"], foreground=c["text-primary"], font=("Georgia", 16, "bold"))
        style.configure("Title.TLabel", font=("Georgia", 15))
        style.configure("Muted.TLabel", background=c["surface-panel"], foreground=c["text-secondary"])
        style.configure("TButton", padding=(12, 8), background=c["surface-raised"])
        style.configure("Action.TButton", padding=(18, 8), background=c["action-fill"], foreground=c["action-text"])
        style.map("Action.TButton", background=[("active", c["action-fill-hover"]), ("disabled", c["surface-raised"])],
                  foreground=[("disabled", c["text-secondary"])])
        style.configure("TCombobox", fieldbackground=c["surface-sunken"], background=c["surface-raised"],
                        foreground=c["text-primary"], arrowcolor=c["text-primary"])
        style.map("TCombobox", fieldbackground=[("readonly", c["surface-sunken"])],
                  foreground=[("readonly", c["text-primary"])],
                  selectbackground=[("readonly", c["selected-fill"])],
                  selectforeground=[("readonly", c["selected-text"])])
        style.configure("Horizontal.TProgressbar", background=c["accent-warm"])

    def update_combo(self):
        self.combo.configure(values=[f"Spanish · {p['id']} · {p['version']} · synthetic" for p in self.packs])
        self.combo.current(len(self.packs) - 1)
        self.preview()

    def selected(self):
        i = self.combo.current()
        return self.packs[i] if 0 <= i < len(self.packs) else None

    def preview(self):
        p = self.selected()
        self.preview_var.set(f"Compatible with fixture-v1 · {len(p['entries'])} verified dialogue rows · local preview"
                             if p else "Select a valid preview pack.")
        if hasattr(self, "install_button"):
            self.buttons()

    def open_pack(self):
        path = filedialog.askopenfilename(parent=self.root, title="Open a synthetic preview pack",
                                          filetypes=[("Preview JSON", "*.json *.eipack")])
        if not path:
            return
        try:
            with open(path, "rb") as f:
                pack = validate_pack(parse_json(f.read(MAX_BYTES + 1)))
            self.packs.append(pack)
            self.update_combo()
        except (OSError, ValueError, TypeError) as exc:
            messagebox.showerror("Pack unavailable", str(exc), parent=self.root)

    def refresh(self):
        try:
            self.state = self.manager.status()
            state = self.state["state"]
            pending = self.state.get("recovery_needed", False)
            self.status_var.set("Recovery required" if pending else {
                "clean": "Original fixture files", "installed": "Spanish preview installed",
                "unknown": "Unrecognized archive · changes blocked"}[state])
            self.detail_var.set("Use Recover to reconcile the interrupted operation." if pending else
                {"clean": "Ready to install. The original will be backed up and verified.",
                 "installed": f"Installed {self.state.get('pack_id', '')} · {self.state.get('version', '')}. Verified backup available.",
                 "unknown": "Preserve the session and backup for manual review."}[state])
        except (OSError, ValueError, RuntimeError) as exc:
            self.state = None
            self.status_var.set("Status unavailable")
            self.detail_var.set(str(exc))
        self.buttons()

    def buttons(self):
        state = self.state or {}
        pending = state.get("recovery_needed", False)
        def enable(widget, value):
            widget.configure(state="normal" if value else "disabled")
        enable(self.install_button, not self.busy and not pending and state.get("state") == "clean" and self.selected() is not None)
        enable(self.remove_button, not self.busy and not pending and state.get("state") == "installed")
        enable(self.recover_button, not self.busy and pending)
        enable(self.import_button, not self.busy)
        self.combo.configure(state="disabled" if self.busy else "readonly")

    def run(self, operation, fn):
        if self.busy:
            return
        self.busy = True
        self.progress.set(0)
        self.buttons()
        def progress(percent, message):
            self.events.put(("progress", percent, message))
        def work():
            try:
                fn(progress)
                self.events.put(("done", operation))
            except (OSError, ValueError, RuntimeError, OverflowError) as exc:
                self.events.put(("error", str(exc)))
            except Exception as exc:
                self.events.put(("error", f"Operation failed: {exc}"))
        threading.Thread(target=work, daemon=False).start()

    def install(self):
        p = self.selected()
        if not p or self.busy:
            return
        if self.smoke or messagebox.askyesno("Install synthetic preview",
                "Install the selected Spanish preview into this disposable fixture? A verified backup will be kept.", parent=self.root):
            self.run("install", lambda progress: self.manager.install(p, progress))

    def uninstall(self):
        if self.smoke or messagebox.askyesno("Restore original",
                "Restore the verified original fixture archive?", parent=self.root):
            self.run("uninstall", self.manager.uninstall)

    def recover(self):
        self.run("recover", lambda _: self.manager.recover())

    def poll(self):
        try:
            while True:
                event = self.events.get_nowait()
                if event[0] == "progress":
                    self.progress.set(event[1])
                    self.detail_var.set(event[2])
                else:
                    self.busy = False
                    self.refresh()
                    if event[0] == "error":
                        self.detail_var.set(event[1])
                        if self.smoke:
                            self.smoke_error = event[1]
                            self.root.destroy()
                            return
                        messagebox.showerror("Operation could not finish", event[1], parent=self.root)
                    elif self.smoke:
                        if event[1] == "install":
                            if self.state.get("state") != "installed":
                                raise RuntimeError("GUI installation did not complete.")
                            self.theme_var.set("Last Light")
                            self.apply_theme()
                            self.capture("last-light-installed")
                            self.root.after(150, self.uninstall)
                        elif event[1] == "uninstall":
                            if self.state.get("state") != "clean":
                                raise RuntimeError("GUI restoration did not complete.")
                            self.smoke_complete = True
                            print("GUI_SMOKE_PASS", flush=True)
                            self.root.after(150, self.root.destroy)
        except queue.Empty:
            pass
        self.root.after(80, self.poll)

    def capture(self, name):
        if not self.screenshots:
            return
        from .capture import capture_window
        capture_window(self.root, self.screenshots / (name + ".png"))

    def smoke_install(self):
        try:
            self.capture("first-light")
            self.install()
        except Exception as exc:
            print("GUI_SMOKE_ERROR", exc, flush=True)
            self.root.destroy()

    def close(self):
        if self.busy:
            messagebox.showinfo("Operation in progress", "Wait for the operation to finish.", parent=self.root)
            return
        self.root.destroy()


def main():
    parser = argparse.ArgumentParser(description="EIGETSU synthetic installer preview")
    parser.add_argument("--session", type=Path, help="Resume an existing synthetic temporary session")
    parser.add_argument("--pack", type=Path, help="Open a local synthetic preview pack")
    parser.add_argument("--smoke", action="store_true", help="Exercise GUI install and uninstall on a new fixture")
    parser.add_argument("--screenshots", type=Path, help="New screenshot directory for smoke testing (Pillow required)")
    args = parser.parse_args()
    if args.smoke and args.session:
        parser.error("--smoke always creates a new synthetic session")
    if args.screenshots and (not args.smoke or not args.screenshots.is_dir()):
        parser.error("--screenshots requires --smoke and an existing directory")
    pack = None
    if args.pack:
        with args.pack.open("rb") as f:
            pack = validate_pack(parse_json(f.read(MAX_BYTES + 1)))
    session = check_session(args.session) if args.session else create_session()
    print(f"Synthetic session: {session}", flush=True)
    root = tk.Tk()
    window = InstallerWindow(root, session, args.smoke, args.screenshots,
                             "First Light" if args.smoke else None, pack)
    if args.smoke:
        def callback_error(kind, value, traceback):
            window.smoke_error = str(value)
            print("GUI_SMOKE_ERROR", value, flush=True)
            root.destroy()
        root.report_callback_exception = callback_error
        def timeout():
            window.smoke_error = "GUI smoke timed out."
            root.destroy()
        root.after(30000, timeout)
    root.mainloop()
    if args.smoke:
        if not window.smoke_complete:
            raise SystemExit(window.smoke_error or "GUI smoke did not finish.")
        # Only this invocation's newly created, restored synthetic session is removed.
        check_session(session)
        if window.manager.status()["state"] == "clean":
            shutil.rmtree(session)


if __name__ == "__main__":
    main()
