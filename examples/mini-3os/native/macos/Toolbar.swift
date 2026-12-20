import SwiftUI

// Static fixture. The host supplies the state, command bus and picker.
struct Toolbar: View {
    var body: some View {
        HStack {
            AnchorPicker(icon: "AnchorGrid", selection: selection)
            Button(action: { dispatch(.export) }) {
                Text("Export")
                    .frame(minWidth: 120, minHeight: 36)
            }
            .help("Export the project")
            .disabled(clips.isEmpty)
        }
    }
}
