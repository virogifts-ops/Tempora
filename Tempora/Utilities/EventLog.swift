import Foundation

/// Local-only metrics. Nothing leaves the device.
enum EventLog {
    enum Name: String, Codable { case replanAccepted, replanDismissed }
    struct Entry: Codable { let name: Name; let date: Date }
    private static let key = "eventLog"

    static var entries: [Entry] {
        guard let data = UserDefaults.standard.data(forKey: key) else { return [] }
        return (try? JSONDecoder().decode([Entry].self, from: data)) ?? []
    }

    static func log(_ name: Name) {
        let all = entries + [Entry(name: name, date: Date())]
        UserDefaults.standard.set(try? JSONEncoder().encode(all), forKey: key)
    }

    static func countToday(_ name: Name) -> Int {
        entries.filter { $0.name == name && Calendar.current.isDateInToday($0.date) }.count
    }
}
