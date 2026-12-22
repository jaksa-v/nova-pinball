// Draws the picture behind the icons in the disk image's window.
// usage: swift backdrop.swift out.png scale [note]
import AppKit

let args = CommandLine.arguments, scale = CGFloat(Double(args[2])!), size = NSSize(width: 640, height: 400)
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size.width * scale), pixelsHigh: Int(size.height * scale), bitsPerSample: 8,
                           samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
rep.size = size
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
func rgb(_ hex: Int) -> NSColor { NSColor(deviceRed: CGFloat(hex >> 16) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: 1) }

// Everything sits in the top 320 points, because some people's Finder windows have a tab bar and a path bar.
// The table's sunburst, in tints pale enough for the Finder's black labels.
rgb(0xf3efe6).setFill(); NSRect(origin: .zero, size: size).fill()
let hub = NSPoint(x: 320, y: 250)
for i in 0..<12 {
    let ray = NSBezierPath(); ray.move(to: hub)
    ray.appendArc(withCenter: hub, radius: 600, startAngle: CGFloat(i) * 30 + 7.5, endAngle: CGFloat(i) * 30 + 22.5); ray.close()
    rgb(i % 2 == 0 ? 0xdcebea : 0xe0e2f2).setFill(); ray.fill()
}

// The arrow from the app to Applications: the neon, pink to blue.
let arrow = NSBezierPath()
arrow.move(to: NSPoint(x: 262, y: 250)); arrow.line(to: NSPoint(x: 376, y: 250))
arrow.move(to: NSPoint(x: 354, y: 272)); arrow.line(to: NSPoint(x: 376, y: 250)); arrow.line(to: NSPoint(x: 354, y: 228))
let cg = NSGraphicsContext.current!.cgContext
cg.saveGState()
cg.addPath(arrow.cgPath); cg.setLineWidth(9); cg.setLineCap(.round); cg.setLineJoin(.round); cg.replacePathWithStrokedPath(); cg.clip()
NSGradient(starting: rgb(0xff2f7e), ending: rgb(0x1f9dff))!.draw(in: NSRect(x: 255, y: 220, width: 130, height: 60), angle: 0)
cg.restoreGState()

func write(_ text: String, _ font: NSFont, _ color: NSColor, top: CGFloat, height: CGFloat) {
    let style = NSMutableParagraphStyle(); style.alignment = .center; style.lineSpacing = 3
    NSAttributedString(string: text, attributes: [.font: font, .foregroundColor: color, .paragraphStyle: style])
        .draw(with: NSRect(x: 50, y: size.height - top - height, width: 540, height: height), options: .usesLineFragmentOrigin)
}
write("Drag Nova Pinball into Applications", .systemFont(ofSize: 22, weight: .bold), rgb(0x1a2150), top: 26, height: 30)
if args.count > 3 { write(args[3], .systemFont(ofSize: 13), rgb(0x3b4168), top: 270, height: 50) }
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: args[1]))
