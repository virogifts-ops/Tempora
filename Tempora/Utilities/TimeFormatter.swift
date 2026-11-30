import Foundation

enum TimeFormatting {
    static func time(_ date: Date) -> String { date.formatted(date: .omitted, time: .shortened) }
    static func range(_ a: Date, _ b: Date) -> String { "\(time(a)) – \(time(b))" }
}
