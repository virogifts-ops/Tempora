import ActivityKit
import AppIntents
import UserNotifications
import WidgetKit

/// "Done" button on the Live Activity. A LiveActivityIntent runs in the app's
/// process, so it works without opening the app.
struct MarkDoneIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Mark block done"

    @Parameter(title: "Block ID") var blockID: String

    init() {}
    init(blockID: String) { self.blockID = blockID }

    func perform() async throws -> some IntentResult {
        await Self.markDone(blockID)
        return .result()
    }

    static func markDone(_ id: String) async {
        var state = SharedStore.load()
        if let i = state.blocks.firstIndex(where: { $0.id == id }) { state.blocks[i].isDone = true }
        state.proposedSchedule = nil
        state.overrunMinutes = 0
        SharedStore.save(state)
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [id])
        for activity in Activity<BlockActivityAttributes>.activities where activity.attributes.blockID == id {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
        WidgetCenter.shared.reloadAllTimelines()
    }
}
