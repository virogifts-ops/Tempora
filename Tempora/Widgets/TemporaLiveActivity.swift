import ActivityKit
import SwiftUI
import WidgetKit

struct TemporaLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: BlockActivityAttributes.self) { context in
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text(context.state.title).font(.headline).lineLimit(1)
                    Spacer()
                    doneButton(context.attributes.blockID)
                }
                status(context)
            }
            .padding()
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { Text(context.state.title).lineLimit(1) }
                DynamicIslandExpandedRegion(.trailing) { doneButton(context.attributes.blockID) }
                DynamicIslandExpandedRegion(.bottom) { status(context) }
            } compactLeading: {
                Image(systemName: context.isStale ? "exclamationmark.circle" : "hourglass")
            } compactTrailing: {
                countdown(context).frame(maxWidth: 52)
            } minimal: {
                Image(systemName: context.isStale ? "exclamationmark.circle" : "hourglass")
            }
        }
    }

    @ViewBuilder
    private func status(_ context: ActivityViewContext<BlockActivityAttributes>) -> some View {
        if context.isStale {
            Text("Time's up. Tap to see your new plan.").foregroundStyle(.orange)
        } else {
            ProgressView(timerInterval: range(context), countsDown: true)
        }
    }

    @ViewBuilder
    private func countdown(_ context: ActivityViewContext<BlockActivityAttributes>) -> some View {
        if context.isStale {
            Text("Over")
        } else {
            Text(timerInterval: range(context), countsDown: true).monospacedDigit()
        }
    }

    private func range(_ context: ActivityViewContext<BlockActivityAttributes>) -> ClosedRange<Date> {
        context.state.start...max(context.state.start, context.state.end)
    }

    private func doneButton(_ id: String) -> some View {
        Button("Done", intent: MarkDoneIntent(blockID: id)).buttonStyle(.bordered)
    }
}
