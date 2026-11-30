import SwiftUI
import UserNotifications

@MainActor
final class AppModel: ObservableObject {
    @Published var state: DayState
    @Published var events: [CalendarEvent] = []
    @Published var errorMessage: String?

    /// Swap for GoogleCalendarService() once it's implemented.
    private let calendar: CalendarService
    private var quietUntil: [String: Date] = [:]

    init(calendar: CalendarService = MockCalendarService(), state: DayState = SharedStore.load()) {
        self.calendar = calendar
        self.state = state
    }

    func requestNotifications() async {
        _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
        await AmbientService.sync(state)
    }

    func refresh() async {
        let saved = SharedStore.load() // picks up "Done" taps made outside the app
        state = saved
        do {
            events = try await calendar.events(on: Date())
            errorMessage = nil
            rebuild()
        } catch {
            errorMessage = error.localizedDescription
        }
        evaluate()
        await AmbientService.sync(state)
    }

    private func rebuild() {
        let tags = SharedStore.tags
        let old = Dictionary(state.blocks.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        state.blocks = events.compactMap { event in
            guard event.canBeFlexible, let priority = tags[event.id] else { return nil }
            var block = FlexibleBlock(id: event.id, title: event.title,
                                      estimatedDuration: event.end.timeIntervalSince(event.start),
                                      priority: priority, calendarEventId: event.id,
                                      calendarId: event.calendarId, scheduledStart: event.start)
            if let previous = old[event.id] {
                block.isDone = previous.isDone
                block.didNotFit = previous.didNotFit
                // Keep a locally extended length unless the event moved in the calendar.
                if previous.start == event.start { block.estimatedDuration = max(previous.estimatedDuration, block.estimatedDuration) }
            }
            return block
        }
        state.fixedEvents = events.filter { !$0.canBeFlexible || tags[$0.id] == nil }.map {
            FixedEvent(id: $0.id, title: $0.title, start: $0.start, end: $0.end, calendarId: $0.calendarId)
        }
    }

    /// Recomputes the proposal. Safe to call often.
    func evaluate(now: Date = Date()) {
        if let overrun = OverrunDetector.detect(blocks: state.blocks, now: now, quietUntil: quietUntil) {
            state.overrunMinutes = overrun.minutes
            state.proposedSchedule = ReplanningEngine.replan(
                blocks: state.blocks, fixedEvents: state.fixedEvents, now: now, hardStop: state.hardStop)
        } else {
            state.overrunMinutes = 0
            state.proposedSchedule = nil
        }
        SharedStore.save(state)
    }

    func accept(_ proposal: [FlexibleBlock]) async {
        let now = Date()
        let anchorID = OverrunDetector.detect(blocks: state.blocks, now: now)?.block.id
        do {
            for new in proposal {
                guard let i = state.blocks.firstIndex(where: { $0.id == new.id }) else { continue }
                if new.didNotFit {
                    state.blocks[i].didNotFit = true // the calendar event is left untouched
                } else if new.start != state.blocks[i].start {
                    try await calendar.move(eventId: new.calendarEventId, calendarId: new.calendarId,
                                            start: new.start, end: new.end)
                    state.blocks[i] = new
                    SharedStore.save(state) // keep successful writes if a later one fails
                }
            }
        } catch {
            errorMessage = "Some changes weren't saved: \(error.localizedDescription)"
            await refresh()
            return
        }
        // Stretch the overrunning block to now (locally), so the same minutes
        // are never applied twice. It's flagged again after the grace period.
        if let i = state.blocks.firstIndex(where: { $0.id == anchorID }) {
            state.blocks[i].estimatedDuration = now.timeIntervalSince(state.blocks[i].start)
        }
        EventLog.log(.replanAccepted)
        evaluate()
        await AmbientService.sync(state)
    }

    func dismiss() {
        if let id = OverrunDetector.detect(blocks: state.blocks, now: Date())?.block.id {
            quietUntil[id] = Date().addingTimeInterval(15 * 60)
        }
        EventLog.log(.replanDismissed)
        evaluate()
    }

    func markDone(_ id: String) async {
        await MarkDoneIntent.markDone(id)
        state = SharedStore.load()
        evaluate()
        await AmbientService.sync(state)
    }

    /// nil removes the flexible tag.
    func tag(_ id: String, as priority: FlexibleBlock.Priority?) async {
        SharedStore.tags[id] = priority
        await refresh()
    }

    func setHardStop(_ date: Date) {
        state.hardStop = date
        UserDefaults.standard.set(Calendar.current.dateComponents([.hour, .minute], from: date).hour! * 60
            + Calendar.current.component(.minute, from: date), forKey: "hardStopMinutes")
        evaluate()
    }

    /// Carries the chosen hard stop into each new day.
    func restoreHardStop() {
        guard let minutes = UserDefaults.standard.object(forKey: "hardStopMinutes") as? Int,
              let date = Calendar.current.date(bySettingHour: minutes / 60, minute: minutes % 60, second: 0, of: Date())
        else { return }
        state.hardStop = date
        SharedStore.save(state)
    }
}
