import Foundation

struct Overrun: Equatable {
    let block: FlexibleBlock
    let minutes: Int
}

enum OverrunDetector {
    static let grace: TimeInterval = 5 * 60

    /// "Not marked done" is only a guess that the user overran, so the UI
    /// always offers "I finished" next to the new plan.
    static func detect(blocks: [FlexibleBlock], now: Date,
                       quietUntil: [String: Date] = [:]) -> Overrun? {
        guard let block = blocks
            .filter({ !$0.isDone && !$0.didNotFit && now > $0.end })
            .min(by: { ($0.start, $0.id) < ($1.start, $1.id) }),
              now.timeIntervalSince(block.end) >= grace,
              now >= (quietUntil[block.id] ?? .distantPast)
        else { return nil }
        return Overrun(block: block, minutes: Int(now.timeIntervalSince(block.end) / 60))
    }
}
