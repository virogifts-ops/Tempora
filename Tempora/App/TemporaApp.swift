import SwiftUI

@main
struct TemporaApp: App {
    @StateObject private var model = AppModel()
    @Environment(\.scenePhase) private var scenePhase

    init() { NotificationHandler.shared.register() }

    var body: some Scene {
        WindowGroup {
            TodayView()
                .environmentObject(model)
                .task { await model.requestNotifications() }
        }
        .onChange(of: scenePhase) { _, phase in
            guard phase == .active else { return }
            Task {
                await model.refresh()
                model.restoreHardStop()
                model.evaluate()
            }
        }
    }
}
