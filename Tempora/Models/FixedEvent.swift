import Foundation

/// An immovable wall in the day.
struct FixedEvent: Identifiable, Codable, Hashable {
    let id: String
    var title: String
    var start: Date
    var end: Date
    var calendarId: String
}
