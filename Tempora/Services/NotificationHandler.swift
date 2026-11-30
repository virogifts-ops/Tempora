import UserNotifications

final class NotificationHandler: NSObject, UNUserNotificationCenterDelegate {
    static let shared = NotificationHandler()
    static let category = "overrun"

    func register() {
        let center = UNUserNotificationCenter.current()
        center.delegate = self
        let done = UNNotificationAction(identifier: "done", title: "I'm done")
        let plan = UNNotificationAction(identifier: "plan", title: "Show new plan", options: .foreground)
        center.setNotificationCategories([UNNotificationCategory(
            identifier: Self.category, actions: [done, plan], intentIdentifiers: [])])
    }

    @MainActor
    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                didReceive response: UNNotificationResponse) async {
        if response.actionIdentifier == "done",
           let id = response.notification.request.content.userInfo["blockID"] as? String {
            await MarkDoneIntent.markDone(id)
        }
    }
}
