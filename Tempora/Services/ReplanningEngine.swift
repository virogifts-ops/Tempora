import Foundation

enum ReplanningEngine {
    /// Pure and deterministic.
    ///
    /// The *anchor* is the earliest unfinished block whose end is before `now`.
    /// `overrun = now - anchor.end`. Every later unfinished block moves later by
    /// `overrun` (never before `now` or on top of the previous block), jumping
    /// past fixed events. A block that would end after `hardStop` is marked
    /// `didNotFit` and keeps its original time; shorter later blocks may still fit.
    /// Order is preserved; priority does not reorder blocks in v1.
    static func replan(blocks: [FlexibleBlock],
                       fixedEvents: [FixedEvent],
                       now: Date,
                       hardStop: Date) -> [FlexibleBlock] {
        // Whole minutes, like calendar events: stray seconds must not push a block past a wall.
        let now = Date(timeIntervalSinceReferenceDate: (now.timeIntervalSinceReferenceDate / 60).rounded(.down) * 60)
        let ordered = blocks.sorted { ($0.start, $0.id) < ($1.start, $1.id) }
        guard let anchorIndex = ordered.firstIndex(where: {
            !$0.isDone && !$0.didNotFit && now > $0.end
        }) else { return ordered }

        let overrun = now.timeIntervalSince(ordered[anchorIndex].end)
        var result = ordered
        var cursor = now

        for i in ordered.indices.dropFirst(anchorIndex + 1) where !ordered[i].isDone && !ordered[i].didNotFit {
            let block = ordered[i]
            let earliest = max(block.start.addingTimeInterval(overrun), cursor)
            let start = firstFreeStart(from: earliest, duration: block.estimatedDuration, walls: fixedEvents)
            let end = start.addingTimeInterval(block.estimatedDuration)
            if end > hardStop {
                result[i].didNotFit = true
            } else {
                result[i].scheduledStart = start
                cursor = end
            }
        }
        return result
    }

    static func firstFreeStart(from earliest: Date, duration: TimeInterval, walls: [FixedEvent]) -> Date {
        var start = earliest
        for wall in walls.sorted(by: { $0.start < $1.start })
        where start < wall.end && start.addingTimeInterval(duration) > wall.start {
            start = wall.end
        }
        return start
    }
}
