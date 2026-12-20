// Static fixture for a Rust Win32 shell.
fn toolbar(win32: &mut Toolbar, clips: &[Clip]) {
    win32.anchor_picker(Icon::Text("↗"));
    win32.action_button("Export", Command::Export)
        .cursor(Cursor::Hand)
        .tooltip("Export the project")
        .enabled(!clips.is_empty());
}
