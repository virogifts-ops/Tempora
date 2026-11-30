import Foundation

struct DayState: Codable {
    var blocks: [FlexibleBlock] = []
    var fixedEvents: [FixedEvent] = []
    var overrunMinutes = 0
    var proposedSchedule: [FlexibleBlock]? = nil
    var hardStop = Calendar.current.date(bySettingHour: 19, minute: 0, second: 0, of: Date()) ?? Date()
    var day = Calendar.current.startOfDay(for: Date())

    /// The unfinished block covering `date`.
    func currentBlock(at date: Date) -> FlexibleBlock? {
        blocks.filter { !$0.isDone && !$0.didNotFit && $0.start <= date && date < $0.end }
            .min { $0.start < $1.start }
    }
}
