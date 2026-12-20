import SwiftUI

struct NoteEditor: View {
    @AppStorage("note.draft") private var draft = ""
    @FocusState private var editing: Bool

    var body: some View {
        TextEditor(text: $draft)
            .accessibilityLabel("Note")
            .focused($editing)
            .toolbar {
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button(action: { editing = false }) {
                        Text("Done")
                            .frame(minWidth: 44, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                }
            }
    }
}
