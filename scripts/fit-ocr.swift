import Foundation
import Vision
import ImageIO

struct Token: Codable {
    let text: String
    let x: Double
    let y: Double
    let width: Double
    let height: Double
    let confidence: Float
}

guard CommandLine.arguments.count == 2 else { exit(2) }
let url = URL(fileURLWithPath: CommandLine.arguments[1])
guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
      let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let width = properties[kCGImagePropertyPixelWidth] as? Int,
      let height = properties[kCGImagePropertyPixelHeight] as? Int,
      width > 0, height > 0, width <= 10000, height <= 10000, width * height <= 25000000 else { exit(3) }
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false
request.recognitionLanguages = ["ko-KR", "en-US"]
do {
    try VNImageRequestHandler(url: url, options: [:]).perform([request])
    var tokens: [Token] = []
    let regex = try NSRegularExpression(pattern: "\\S+")
    for observation in request.results ?? [] {
        guard let candidate = observation.topCandidates(1).first else { continue }
        let s = candidate.string
        for match in regex.matches(in: s, range: NSRange(s.startIndex..., in: s)) {
            guard let range = Range(match.range, in: s), let box = try? candidate.boundingBox(for: range) else { continue }
            let r = box.boundingBox
            tokens.append(Token(text: String(s[range]), x: r.minX, y: r.midY, width: r.width, height: r.height, confidence: candidate.confidence))
        }
    }
    let data = try JSONEncoder().encode(Array(tokens.prefix(1200)))
    FileHandle.standardOutput.write(data)
} catch {
    FileHandle.standardError.write(Data("OCR failed\n".utf8)); exit(4)
}
