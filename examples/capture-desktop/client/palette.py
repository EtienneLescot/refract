"""A small Tk palette editor with deterministic in-memory test data."""

import re
import tkinter as tk
from tkinter import font


COLORS = {
    "Harbor": "#276B98", "Iris": "#805DB4", "Sandstone": "#D89D5D",
    "Petal": "#E688AC", "Tide": "#14918A", "Citrus": "#B6BA4D",
    "Slate": "#4C596A", "Clay": "#B85D46", "Pine": "#598877",
}
FAVORITES = {"Iris", "Tide", "Pine"}


def selection(settings):
    query = settings.get("query", "").casefold()
    names = [name for name in COLORS if query in name.casefold()
             and (not settings.get("favoritesOnly") or name in FAVORITES)]
    selected = settings["selected"]
    if not names and selected is None:
        return names, "#E5E9EE", "Try another search"
    if selected not in names:
        raise ValueError(f"{selected!r} is outside the visible palette")
    saved = COLORS[selected]
    draft = settings.get("draft", saved)
    if not re.fullmatch(r"#[a-fA-F0-9]{6}", draft):
        return names, saved, "Enter six hex digits"
    if draft != saved:
        return names, draft, "Unsaved changes"
    if settings.get("showRgb"):
        rgb = bytes.fromhex(saved[1:])
        return names, saved, f"RGB    {rgb[0]}    {rgb[1]}    {rgb[2]}"
    return names, saved, "Read only" if settings.get("locked") else "Saved"


def show(root, settings):
    names, color, message = selection(settings)
    selected = settings["selected"]
    width, height = settings["window"]
    x = max(0, (root.winfo_screenwidth() - width) // 2)
    y = max(0, (root.winfo_screenheight() - height) // 2)
    root.geometry(f"{width}x{height}+{x}+{y}")
    dark = settings.get("dark")
    paper, ink = ("#20222B", "#F4F4F9") if dark else ("#FFFFFF", "#1B2631")
    side, muted = ("#292C37", "#C6C9D6") if dark else ("#F2F4F7", "#55677A")
    root.configure(bg=paper)
    family = font.nametofont("TkDefaultFont").actual("family")

    def label(parent, text, size, weight="normal", fg=ink):
        return tk.Label(parent, text=text, anchor="w", fg=fg, bg=parent["bg"],
                        font=(family, -size, weight), bd=0, padx=0, pady=0)

    bar = tk.Frame(root, bg="#192B3E")
    bar.place(x=0, y=0, relwidth=1, height=60)
    label(bar, "Inkwell", 22, "bold", "#FFFFFF").pack(side="left", padx=22)
    title = "Favorites" if settings.get("favoritesOnly") else "Color library"
    label(bar, f"{title}   /   {len(names)}", 14, fg="#CBD7E9").pack(side="right", padx=22)

    left = 210 if width >= 600 else 0
    if left:
        library = tk.Frame(root, bg=side)
        library.place(x=0, y=60, width=left, height=height - 60)
        query = settings.get("query")
        heading = f'Search    “{query}”' if query else title
        label(library, heading, 14, "bold", muted).pack(anchor="w", padx=22, pady=18)
        for name in names:
            row = tk.Frame(library, bg=paper if name == selected else side, height=36)
            row.pack(fill="x", padx=10, pady=1)
            tk.Frame(row, bg=COLORS[name]).place(x=12, y=9, width=18, height=18)
            label(row, name, 14, "bold" if name == selected else "normal").place(x=43, y=8)

    pane = tk.Frame(root, bg=paper)
    pane.place(x=left + 24, y=84, width=width - left - 48, height=height - 108)
    preview = tk.Frame(pane, bg=color)
    preview.place(x=0, y=0, relwidth=1, relheight=1, height=-106)
    label(pane, selected or "No matching colors", 24, "bold").place(x=0, rely=1, y=-90)
    status = label(pane, message, 14, fg=muted)
    status.place(relx=1, rely=1, x=-2, y=-20, anchor="e")
    if selected is None:
        return

    entry = tk.Entry(pane, width=12, font=(family, -17), justify="center",
                     fg=ink, bg=side, insertbackground=ink, disabledbackground=side,
                     disabledforeground=muted, relief="flat", highlightthickness=1,
                     highlightbackground=muted)
    entry.insert(0, settings.get("draft", COLORS[selected]))
    entry.place(x=1, rely=1, y=-40, height=38, width=126)
    if settings.get("locked"):
        entry.configure(state="disabled")

    def edit(_event):
        _, updated, text = selection({**settings, "draft": entry.get()})
        preview.configure(bg=updated)
        status.configure(text=text)

    entry.bind("<KeyRelease>", edit)
    if "draft" in settings and color != settings["draft"]:
        status.configure(fg="#BE3647")
        entry.configure(highlightbackground="#BE3647")
