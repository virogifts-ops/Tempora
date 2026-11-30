import Foundation

struct CalendarEvent: Identifiable, Codable, Hashable {
    let id: String
    var calendarId: String
    var title: String
    var start: Date
    var end: Date
    /// Recurring or read-only events can't be tagged flexible in v1.
    var canBeFlexible: Bool
}

protocol CalendarService {
    func events(on day: Date) async throws -> [CalendarEvent]
    func move(eventId: String, calendarId: String, start: Date, end: Date) async throws
}

/// In-memory sample day so the app runs with no Google account.
final class MockCalendarService: CalendarService {
    private var store: [CalendarEvent]

    init(now: Date = Date()) { store = Self.sample(now: now) }

    func events(on day: Date) async throws -> [CalendarEvent] { store }

    func move(eventId: String, calendarId: String, start: Date, end: Date) async throws {
        guard let i = store.firstIndex(where: { $0.id == eventId }) else { return }
        store[i].start = start
        store[i].end = end
    }

    static func sample(now: Date) -> [CalendarEvent] {
        let now = Date(timeIntervalSinceReferenceDate: (now.timeIntervalSinceReferenceDate / 60).rounded(.down) * 60)
        func event(_ id: String, _ title: String, _ from: Double, _ to: Double, _ flexible: Bool) -> CalendarEvent {
            CalendarEvent(id: id, calendarId: "primary", title: title,
                          start: now.addingTimeInterval(from * 60), end: now.addingTimeInterval(to * 60),
                          canBeFlexible: flexible)
        }
        return [event("a", "Deep work", -20, 25, true),
                event("b", "Email catch-up", 25, 55, true),
                event("c", "Team call", 60, 90, false),
                event("d", "Write report", 90, 150, true),
                event("e", "Tidy desk", 150, 170, true)]
    }
}

/// Stub. Plug in your own credentials; see README "Connect Google Calendar".
final class GoogleCalendarService: CalendarService {
    enum ServiceError: LocalizedError {
        case notImplemented
        var errorDescription: String? { "Google Calendar isn't connected yet. See the README." }
    }

    func events(on day: Date) async throws -> [CalendarEvent] {
        // TODO: OAuth. Use GoogleSignIn-iOS (or ASWebAuthenticationSession + PKCE).
        //       Scope: https://www.googleapis.com/auth/calendar.events
        //       Keep tokens in the Keychain, never in UserDefaults or the repo.
        // TODO: GET https://www.googleapis.com/calendar/v3/calendars/primary/events
        //       ?singleEvents=true&orderBy=startTime&timeMin=<RFC3339>&timeMax=<RFC3339>
        //       Follow nextPageToken.
        // TODO: Skip cancelled, all-day (start.date) and "transparent" (free) events.
        // TODO: canBeFlexible = recurringEventId == nil && the user can edit the event.
        throw ServiceError.notImplemented
    }

    func move(eventId: String, calendarId: String, start: Date, end: Date) async throws {
        // TODO: PATCH .../calendars/{calendarId}/events/{eventId}
        //       body: {"start":{"dateTime":...},"end":{"dateTime":...}}
        //       Use events.patch: events.update replaces the whole event, so any
        //       field you leave out can be lost. Percent-encode both IDs.
        // TODO: Handle 401 (refresh token), 403/429 (back off), 404/410 (event gone).
        throw ServiceError.notImplemented
    }
}
