pub fn render_controls() {
    button("Play", || dispatch_play_toggle());
}

pub fn scrub_timeline(progress: f64) {
    seek_playhead(progress);
}
