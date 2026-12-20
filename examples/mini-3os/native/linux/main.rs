// Static fixture for a Rust GTK4 shell.
fn toolbar(row: &gtk::Box, clips: &[Clip]) {
    row.append(&anchor_picker("anchor-grid-symbolic"));
    let button = gtk::Button::with_label("Export");
    button.set_tooltip_text(Some("Export the project"));
    button.set_sensitive(!clips.is_empty());
    button.connect_clicked(|_| dispatch(Command::Export));
    row.append(&button);
}
