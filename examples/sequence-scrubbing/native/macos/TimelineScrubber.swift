struct TimelineScrubberView {
    func renderControls() {
        Button("Play", action: { dispatch(.playToggle) })
    }

    func scrubTimeline(progress: Double) {
        seekPlayhead(normalized: progress)
    }
}
