import ActivityKit
import Foundation
import UserNotifications
import WidgetKit

/// Keeps the widget, Live Activity and block-end notifications in step with the day.
@MainActor
enum AmbientService {
    static func sync(_ state: DayState) async {
        WidgetCenter.shared.reloadAllTimelines()
        await scheduleNotifications(state)
        await syncLiveActivity(state)
    }

    private static func syncLiveActivity(_ state: DayState) async {
        let now = Date()
        // Keep an overrunning block on screen until it is resolved.
        let block = OverrunDetector.detect(blocks: state.blocks, now: now)?.block ?? state.currentBlock(at: now)
        var found = false
        for activity in Activity<BlockActivityAttributes>.activities {
            guard let block, activity.attributes.blockID == block.id, !found else {
                await activity.end(nil, dismissalPolicy: .immediate)
                continue
            }
            found = true
            let content = content(for: block)
            if activity.content.state != content.state { await activity.update(content) }
        }
        // iOS only lets the app *start* an activity this way while in the foreground.
        if !found, let block, block.end > now, ActivityAuthorizationInfo().areActivitiesEnabled {
            _ = try? Activity.request(attributes: BlockActivityAttributes(blockID: block.id),
                                      content: content(for: block), pushType: nil)
        }
    }

    private static func content(for block: FlexibleBlock) -> ActivityContent<BlockActivityAttributes.ContentState> {
        // staleDate lets the Live Activity switch to its "time's up" look at block end.
        ActivityContent(state: .init(title: block.title, start: block.start, end: block.end),
                        staleDate: block.end)
    }

    private static func scheduleNotifications(_ state: DayState) async {
        let center = UNUserNotificationCenter.current()
        center.removeAllPendingNotificationRequests()
        for block in state.blocks where !block.isDone && !block.didNotFit {
            let delay = block.end.addingTimeInterval(OverrunDetector.grace).timeIntervalSinceNow
            guard delay > 0 else { continue }
            let note = UNMutableNotificationContent()
            note.title = "\(block.title) has run past its time"
            note.body = "Finished? If not, see the rest of your day."
            note.sound = .default
            note.categoryIdentifier = NotificationHandler.category
            note.userInfo = ["blockID": block.id]
            try? await center.add(UNNotificationRequest(
                identifier: block.id, content: note,
                trigger: UNTimeIntervalNotificationTrigger(timeInterval: delay, repeats: false)))
        }
    }
}
