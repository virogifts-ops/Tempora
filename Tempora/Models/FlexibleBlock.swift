import Foundation

struct FlexibleBlock: Identifiable, Codable, Hashable {
    enum Priority: String, Codable, CaseIterable { case must, nice }

    let id: String
    var title: String
    var estimatedDuration: TimeInterval
    var priority: Priority
    var calendarEventId: String
    var calendarId: String = "primary"
    /// Not in the original brief's model, but the engine can't place a block without it.
    var scheduledStart: Date
    var isDone = false
    var didNotFit = false

    var start: Date { scheduledStart }
    var end: Date { scheduledStart.addingTimeInterval(estimatedDuration) }
    var interval: ClosedRange<Date> { start...max(start, end) }
}
