import SwiftUI
import WidgetKit

struct BlockEntry: TimelineEntry {
    let date: Date
    let block: FlexibleBlock?
    var isOver = false
}

struct BlockProvider: TimelineProvider {
    private var sample: FlexibleBlock {
        FlexibleBlock(id: "sample", title: "Deep work", estimatedDuration: 2700, priority: .must,
                      calendarEventId: "sample", scheduledStart: Date().addingTimeInterval(-900))
    }

    func placeholder(in context: Context) -> BlockEntry { BlockEntry(date: Date(), block: sample) }

    func getSnapshot(in context: Context, completion: @escaping (BlockEntry) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : entry(at: Date(), SharedStore.load()))
    }

    /// One entry per state change (block start or end). The bar animates by itself
    /// inside each entry, so there are no per-second reloads.
    func getTimeline(in context: Context, completion: @escaping (Timeline<BlockEntry>) -> Void) {
        let state = SharedStore.load()
        let now = Date()
        let boundaries = state.blocks.flatMap { [$0.start, $0.end] }.filter { $0 > now }
        let dates = [now] + Set(boundaries).sorted()
        let tomorrow = Calendar.current.startOfDay(for: now.addingTimeInterval(86_400))
        completion(Timeline(entries: dates.map { entry(at: $0, state) }, policy: .after(tomorrow)))
    }

    private func entry(at date: Date, _ state: DayState) -> BlockEntry {
        if let over = state.blocks.filter({ !$0.isDone && !$0.didNotFit && $0.end <= date })
            .min(by: { $0.start < $1.start }) {
            return BlockEntry(date: date, block: over, isOver: true)
        }
        return BlockEntry(date: date, block: state.currentBlock(at: date))
    }
}

struct TemporaWidgetView: View {
    let entry: BlockEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let block = entry.block {
                Text(block.title).font(.headline).lineLimit(2)
                if entry.isOver {
                    Text("Over since \(TimeFormatting.time(block.end))").font(.caption).foregroundStyle(.orange)
                } else {
                    ProgressView(timerInterval: block.interval, countsDown: true)
                }
            } else {
                Text("No flexible block now").font(.caption).foregroundStyle(.secondary)
            }
        }
        .containerBackground(.fill.tertiary, for: .widget)
    }
}

struct TemporaWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "TemporaWidget", provider: BlockProvider()) { TemporaWidgetView(entry: $0) }
            .configurationDisplayName("Current block")
            .description("How much of your current block is left.")
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
    }
}

@main
struct TemporaWidgetBundle: WidgetBundle {
    var body: some Widget {
        TemporaWidget()
        TemporaLiveActivity()
    }
}

#Preview(as: .systemSmall) {
    TemporaWidget()
} timeline: {
    BlockEntry(date: .now, block: FlexibleBlock(id: "p", title: "Deep work", estimatedDuration: 2700,
                                               priority: .must, calendarEventId: "p", scheduledStart: .now))
}
