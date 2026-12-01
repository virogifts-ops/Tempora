<img src="docs/icon-192.png" width="96" alt="Tempora logo">

# Tempora

An ADHD time-awareness co-pilot. Not a planner, to-do list or calendar replacement.

## Thesis
Time blindness turns a careful calendar into fiction by mid-day. Tempora is an ambient layer over the calendar you already use: it keeps the current block visible, and when you run over, offers a new plan for the rest of the day.

## MVP scope
1. **Ambient surface:** Lock Screen Live Activity, Dynamic Island and widgets, using system-animated progress bars.
2. **Overrun detection:** a flexible block not marked done 5 minutes after its end is treated as an overrun.
3. **One-tap re-plan:** Accept, Adjust or Not now. Fixed events never move.

Not in v1: AI task breakdown, Android, capacity-based routines, drag-and-drop, social features.

## Web app
**https://virogifts-ops.github.io/Tempora/** (source in `docs/`). On iPhone: Safari → Share → Add to Home Screen.

Add events by hand or try the sample day. It has a progress bar, Done, overrun detection and Accept / Adjust / Not now. Data stays on the device and events clear each new day. Optional sound alert while open. For alerts when closed or locked, it creates a calendar (.ics) file with an alert at the end of each unfinished flexible block; it does not update after changes. It has no Google Calendar sync, push notifications, Lock Screen Live Activity or widgets.

The sections below describe the native iOS project.

## Run it
Needs Xcode 15 or later; iOS 17 or later.

1. Open `Tempora.xcodeproj`.
2. Replace `com.example.tempora` with your own bundle ID on both targets (widget: `<yours>.widgets`).
3. Set your signing team on both targets.
4. Use one App Group everywhere: both targets share `Tempora/Tempora.entitlements`; match it in `Utilities/SharedStore.swift`.
5. Run. A mock day appears. Mark events flexible from the list.

**Status:** this code has not been compiled or run yet. Expect to fix some build errors on first open.
The mock day is rebuilt around the current time on each cold launch.

## What iOS allows
"Without opening an app" has limits when there is no server:
- The app can't count on running at the moment a block ends. It computes the plan when opened.
- A local notification, 5 minutes after block end, offers **I'm done** or **Show new plan**.
- The Live Activity uses `staleDate` to switch to "Time's up". Test this on a real device, including after force-quitting.
- The app starts Live Activities only while it's in the foreground, so the next block's activity does not appear until you open the app. iOS also limits how long an activity stays live. Automatic starts would need extra work, such as push-to-start with a server.
- Widgets have an entry at each block start and end; iOS controls exactly when they redraw.
- Calendar changes made elsewhere are picked up when the app is opened or pulled to refresh.

## Re-planning rules
`overrun = now - end` of the earliest unfinished, expired block. Later blocks move by that amount, never into the past or each other, and jump past fixed events. A block ending after the hard stop is "did not fit" and its calendar event is left unchanged; a shorter later one may still fit. Order is kept; must/nice is stored but doesn't reorder yet. After Accept, the overrunning block is extended locally to now so minutes aren't counted twice.

Changes from the brief: `FlexibleBlock` has `scheduledStart` (required for placement), and calendar writes should use `events.patch` rather than `events.update`, which replaces the whole event.

## Connect Google Calendar
1. In Google Cloud Console, create a project and enable the **Google Calendar API**.
2. Configure the OAuth consent screen and add yourself as a test user.
3. Create an **iOS** OAuth client ID for your bundle ID.
4. Add GoogleSignIn-iOS with Swift Package Manager (or use `ASWebAuthenticationSession` with PKCE), including the redirect URL scheme.
5. Request the `https://www.googleapis.com/auth/calendar.events` scope.
6. Complete the TODOs in `Services/CalendarService.swift`.
7. In `App/AppModel.swift`, change the default service to `GoogleCalendarService()`.

v1 writes only single, non-recurring events. Check Google's OAuth verification requirements before public release. Never commit tokens or client secrets.

## Validation metric
Success: the user accepts at least one re-plan a day without abandoning the app. `replanAccepted` and `replanDismissed` are logged on device only; today's counts appear in the summary. Days with no overrun produce no proposal, and retention isn't measured by these two events.

## Name
"Tempora" is a working name: other App Store apps already use it. Check App Store and trademark availability before launch.
