import SwiftUI

struct TodayView: View {
    @EnvironmentObject private var model: AppModel
    private let tick = Timer.publish(every: 30, on: .main, in: .common).autoconnect()

    var body: some View {
        NavigationStack {
            List {
                if let message = model.errorMessage {
                    Text(message).foregroundStyle(.red)
                }
                if let proposal = model.state.proposedSchedule {
                    ReplanCardView(proposal: proposal)
                }
                if let block = model.state.currentBlock(at: Date()) {
                    Section("Now") {
                        VStack(alignment: .leading) {
                            Text(block.title).font(.headline)
                            ProgressView(timerInterval: block.interval, countsDown: true)
                            Button("Done") { Task { await model.markDone(block.id) } }
                                .buttonStyle(.bordered)
                        }
                    }
                }
                Section("Today · tap to make flexible") {
                    ForEach(model.events.sorted { $0.start < $1.start }) { row($0) }
                }
                Section {
                    DatePicker("Hard stop",
                               selection: Binding(get: { model.state.hardStop }, set: { model.setHardStop($0) }),
                               displayedComponents: .hourAndMinute)
                    NavigationLink("End-of-day summary") { SummaryView() }
                }
            }
            .navigationTitle("Tempora")
            .refreshable { await model.refresh() }
            .onReceive(tick) { _ in model.evaluate() }
        }
    }

    private func row(_ event: CalendarEvent) -> some View {
        let block = model.state.blocks.first { $0.id == event.id }
        return HStack {
            VStack(alignment: .leading) {
                Text(event.title).strikethrough(block?.isDone == true)
                Text(TimeFormatting.range(event.start, event.end))
                    .font(.caption).foregroundStyle(.secondary)
            }
            Spacer()
            if event.canBeFlexible {
                Menu(block?.priority.rawValue.capitalized ?? "Fixed") {
                    Button("Fixed") { Task { await model.tag(event.id, as: nil) } }
                    Button("Flexible: must") { Task { await model.tag(event.id, as: .must) } }
                    Button("Flexible: nice") { Task { await model.tag(event.id, as: .nice) } }
                }
            } else {
                Image(systemName: "lock.fill").foregroundStyle(.secondary)
                    .accessibilityLabel("Fixed")
            }
        }
    }
}

#Preview {
    var tags = SharedStore.tags
    for id in ["a", "b", "d", "e"] { tags[id] = .must }
    SharedStore.tags = tags
    let model = AppModel(calendar: MockCalendarService(), state: DayState())
    return TodayView().environmentObject(model).task { await model.refresh() }
}
