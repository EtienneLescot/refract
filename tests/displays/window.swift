import AppKit

// The AppKit fixture owns the window and publishes its own number.
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 400, height: 300),
                      styleMask: [.titled], backing: .buffered, defer: false)
window.title = "Refract test window"
window.backgroundColor = NSColor(srgbRed: 0.1, green: 0.7, blue: 0.4, alpha: 1)
window.center()
window.orderFrontRegardless()
window.display()
try String(window.windowNumber).write(toFile: CommandLine.arguments[1],
                                       atomically: true, encoding: .utf8)
app.run()
