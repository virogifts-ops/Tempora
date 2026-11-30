import Foundation

/// State shared by the app and widget extension through an App Group.
enum SharedStore {
    /// Change this to match the App Group on both targets.
    static let appGroup = "group.com.example.tempora"
    private static var defaults: UserDefaults { UserDefaults(suiteName: appGroup) ?? .standard }

    static func load() -> DayState {
        guard let data = defaults.data(forKey: "day"),
              let state = try? JSONDecoder().decode(DayState.self, from: data),
              Calendar.current.isDateInToday(state.day)
        else { return DayState() }
        return state
    }

    static func save(_ state: DayState) {
        if let data = try? JSONEncoder().encode(state) { defaults.set(data, forKey: "day") }
    }

    /// Event id -> priority, for events the user tagged as flexible.
    static var tags: [String: FlexibleBlock.Priority] {
        get {
            (defaults.dictionary(forKey: "tags") as? [String: String] ?? [:])
                .compactMapValues(FlexibleBlock.Priority.init(rawValue:))
        }
        set { defaults.set(newValue.mapValues(\.rawValue), forKey: "tags") }
    }
}
